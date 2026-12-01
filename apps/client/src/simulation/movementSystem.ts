import type { TransformComponent } from '../engine/components';
import type { EcsSystem, World } from '../engine/ecs';
import type { InputSnapshot } from '../engine/input';

export interface WalkableGrid {
  width: number;
  height: number;
  tileSize: number;
  originX: number;
  originZ: number;
  walkable: Uint8Array;
}

export function createMovementSystem(
  getInput: () => InputSnapshot,
  getWalkableGrid?: () => WalkableGrid | null,
): EcsSystem {
  return (world: World, dt: number): void => {
    const allTransforms = world.query('transform');
    for (let i = 0; i < allTransforms.length; i++) {
      const id = allTransforms[i];
      if (id === undefined) {
        continue;
      }
      const transform = world.getComponent(id, 'transform');
      if (transform !== undefined) {
        transform.prevX = transform.x;
        transform.prevY = transform.y;
        transform.prevZ = transform.z;
      }
    }

    const input = getInput();
    const players = world.query('transform', 'velocity', 'playerControlled');
    for (let i = 0; i < players.length; i++) {
      const id = players[i];
      if (id === undefined) {
        continue;
      }
      const transform = world.getComponent(id, 'transform');
      const velocity = world.getComponent(id, 'velocity');
      const player = world.getComponent(id, 'playerControlled');
      if (transform === undefined || velocity === undefined || player === undefined) {
        continue;
      }

      const speed = input.dashHeld
        ? player.moveSpeed * player.dashSpeedMultiplier
        : player.moveSpeed;
      velocity.maxSpeed = speed;
      velocity.vx = input.moveX * speed;
      velocity.vz = input.moveZ * speed;

      if (input.moveX < -0.01) {
        transform.facing = -1;
      } else if (input.moveX > 0.01) {
        transform.facing = 1;
      }
    }

    const grid = getWalkableGrid?.() ?? null;
    const movers = world.query('transform', 'velocity');
    for (let i = 0; i < movers.length; i++) {
      const id = movers[i];
      if (id === undefined) {
        continue;
      }
      const transform = world.getComponent(id, 'transform');
      const velocity = world.getComponent(id, 'velocity');
      if (transform === undefined || velocity === undefined) {
        continue;
      }

      let vx = velocity.vx;
      let vz = velocity.vz;
      const speedSq = vx * vx + vz * vz;
      if (velocity.maxSpeed > 0 && speedSq > velocity.maxSpeed * velocity.maxSpeed) {
        const scale = velocity.maxSpeed / Math.sqrt(speedSq);
        vx *= scale;
        vz *= scale;
      }

      const collider = world.getComponent(id, 'collider');
      const checkGrid = grid !== null && collider !== undefined && !collider.isStatic;

      transform.x += vx * dt;
      if (checkGrid) resolveGridAxis(transform, collider.radius, grid, 'x');

      transform.y += velocity.vy * dt;

      transform.z += vz * dt;
      if (checkGrid) resolveGridAxis(transform, collider.radius, grid, 'z');
    }

    resolveStaticCollisions(world);

    if (grid !== null) {
      const colliders = world.query('transform', 'collider');
      for (let i = 0; i < colliders.length; i++) {
        const id = colliders[i];
        if (id === undefined) continue;
        const transform = world.getComponent(id, 'transform');
        const collider = world.getComponent(id, 'collider');
        if (transform !== undefined && collider !== undefined && !collider.isStatic) {
          resolveGridAxis(transform, collider.radius, grid, 'x');
          resolveGridAxis(transform, collider.radius, grid, 'z');
        }
      }
    }
  };
}

function isSolidTile(grid: WalkableGrid, col: number, row: number): boolean {
  if (col < 0 || col >= grid.width || row < 0 || row >= grid.height) return true;
  return (grid.walkable[row * grid.width + col] ?? 0) === 0;
}

function resolveGridAxis(transform: TransformComponent, radius: number, grid: WalkableGrid, axis: 'x' | 'z'): void {
  const ts = grid.tileSize;
  const minCol = Math.floor((transform.x - radius - grid.originX) / ts);
  const maxCol = Math.floor((transform.x + radius - grid.originX) / ts);
  const minRow = Math.floor((transform.z - radius - grid.originZ) / ts);
  const maxRow = Math.floor((transform.z + radius - grid.originZ) / ts);

  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      if (!isSolidTile(grid, col, row)) continue;
      const minX = grid.originX + col * ts;
      const maxX = minX + ts;
      const minZ = grid.originZ + row * ts;
      const maxZ = minZ + ts;

      const closestX = Math.max(minX, Math.min(transform.x, maxX));
      const closestZ = Math.max(minZ, Math.min(transform.z, maxZ));
      const dx = transform.x - closestX;
      const dz = transform.z - closestZ;
      if (dx * dx + dz * dz >= radius * radius) continue;

      if (axis === 'x') {
        if (Math.abs(dz) >= radius - 1e-4) continue;
        const maxDx = Math.sqrt(Math.max(0, radius * radius - dz * dz));
        const centerX = (minX + maxX) * 0.5;
        const pushLeft = transform.prevX !== transform.x ? transform.prevX < centerX : transform.x < centerX;
        transform.x = pushLeft ? minX - maxDx : maxX + maxDx;
      } else {
        if (Math.abs(dx) >= radius - 1e-4) continue;
        const maxDz = Math.sqrt(Math.max(0, radius * radius - dx * dx));
        const centerZ = (minZ + maxZ) * 0.5;
        const pushUp = transform.prevZ !== transform.z ? transform.prevZ < centerZ : transform.z < centerZ;
        transform.z = pushUp ? minZ - maxDz : maxZ + maxDz;
      }
    }
  }
}

function resolveStaticCollisions(world: World): void {
  const colliders = world.query('transform', 'collider');
  for (let i = 0; i < colliders.length; i++) {
    const dynamicId = colliders[i];
    if (dynamicId === undefined) {
      continue;
    }
    const dynTransform = world.getComponent(dynamicId, 'transform');
    const dynCollider = world.getComponent(dynamicId, 'collider');
    if (dynTransform === undefined || dynCollider === undefined || dynCollider.isStatic) {
      continue;
    }

    for (let j = 0; j < colliders.length; j++) {
      if (i === j) {
        continue;
      }
      const otherId = colliders[j];
      if (otherId === undefined) {
        continue;
      }
      const otherTransform = world.getComponent(otherId, 'transform');
      const otherCollider = world.getComponent(otherId, 'collider');
      if (otherTransform === undefined || otherCollider === undefined || !otherCollider.isStatic) {
        continue;
      }

      const dx = dynTransform.x - otherTransform.x;
      const dz = dynTransform.z - otherTransform.z;
      const minDist = dynCollider.radius + otherCollider.radius;
      const distSq = dx * dx + dz * dz;

      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = minDist - dist;
          dynTransform.x += (dx / dist) * push;
          dynTransform.z += (dz / dist) * push;
        } else {
          dynTransform.x += minDist;
        }
      }
    }
  }
}
