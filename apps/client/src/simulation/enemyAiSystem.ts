import type { EcsSystem, World } from '../engine/ecs';

function spawnAshBolt(world: World, x: number, z: number, dirX: number, dirZ: number, speed: number, damage: number): void {
  const id = world.createEntity();
  world.setComponent(id, 'transform', {
    x: x + dirX * 0.45,
    y: 0,
    z: z + dirZ * 0.45,
    prevX: x + dirX * 0.45,
    prevY: 0,
    prevZ: z + dirZ * 0.45,
    facing: dirX < 0 ? -1 : 1,
  });
  world.setComponent(id, 'velocity', { vx: dirX * speed, vy: 0, vz: dirZ * speed, maxSpeed: speed });
  world.setComponent(id, 'projectile', { owner: 'enemy', damage, ttl: 2.2, radius: 0.3 });
  world.setComponent(id, 'spriteVisual', {
    spriteKey: 'ash_bolt', scale: 0.72, flashTimer: 0, tiltZ: 0, bobPhase: 0,
  });
  world.setComponent(id, 'lightEmitter', {
    colorHex: 0xff9b3d, baseIntensity: 1.8, distance: 4.5, flickerSpeed: 10, flickerAmount: 0.25,
  });
}

export function createEnemyAiSystem(isDungeonActive: () => boolean): EcsSystem {
  return (world: World, dt: number): void => {
    if (!isDungeonActive()) return;

    const playerId = world.query('transform', 'playerControlled', 'health', 'combatStats', 'spriteVisual')[0];
    if (playerId === undefined) return;

    const pTransform = world.getComponent(playerId, 'transform');
    const pHealth = world.getComponent(playerId, 'health');
    const pCombat = world.getComponent(playerId, 'combatStats');
    const pVisual = world.getComponent(playerId, 'spriteVisual');
    if (pTransform === undefined || pHealth === undefined || pCombat === undefined || pVisual === undefined) return;

    const enemies = world.query('transform', 'velocity', 'enemyAI', 'health', 'spriteVisual');
    const frozen = pHealth.current <= 0 || pCombat.hitStopTimer > 0;

    for (let i = 0; i < enemies.length; i++) {
      const id = enemies[i];
      if (id === undefined) continue;
      const transform = world.getComponent(id, 'transform');
      const velocity = world.getComponent(id, 'velocity');
      const ai = world.getComponent(id, 'enemyAI');
      const visual = world.getComponent(id, 'spriteVisual');
      if (transform === undefined || velocity === undefined || ai === undefined || visual === undefined) continue;

      if (frozen) {
        velocity.vx = 0;
        velocity.vz = 0;
        continue;
      }

      const dx = pTransform.x - transform.x;
      const dz = pTransform.z - transform.z;
      const dist = Math.hypot(dx, dz);
      const dirX = dist > 0.001 ? dx / dist : 1;
      const dirZ = dist > 0.001 ? dz / dist : 0;

      if (ai.state === 'idle') {
        velocity.vx = 0;
        velocity.vz = 0;
        if (dist <= ai.aggroRadius) ai.state = 'chase';
        continue;
      }

      if (ai.state === 'recover') {
        velocity.vx = 0;
        velocity.vz = 0;
        ai.stateTimer -= dt;
        if (ai.stateTimer <= 0) ai.state = 'chase';
        continue;
      }

      if (ai.state === 'telegraph') {
        velocity.vx = 0;
        velocity.vz = 0;
        ai.dirX = dirX;
        ai.dirZ = dirZ;
        transform.facing = dirX < 0 ? -1 : 1;
        ai.stateTimer -= dt;
        visual.flashColorHex = 0xdc2626;
        visual.flashTimer = Math.max(visual.flashTimer, 0.04);

        if (ai.stateTimer <= 0) {
          if (ai.archetype === 'melee_rusher') {
            if (dist <= ai.attackRange + 0.35 && pHealth.invulnTimer <= 0) {
              pHealth.current = Math.max(0, pHealth.current - ai.damage);
              pHealth.invulnTimer = 0.35;
              pVisual.flashColorHex = 0xffffff;
              pVisual.flashTimer = 0.14;
            }
            ai.state = 'recover';
            ai.stateTimer = 0.5;
          } else {
            spawnAshBolt(world, transform.x, transform.z, ai.dirX, ai.dirZ, ai.projectileSpeed, ai.damage);
            ai.state = 'recover';
            ai.stateTimer = 0.95;
          }
        }
        continue;
      }

      // 'chase' state
      transform.facing = dirX < 0 ? -1 : 1;
      if (ai.archetype === 'melee_rusher') {
        if (dist <= ai.attackRange) {
          velocity.vx = 0;
          velocity.vz = 0;
          ai.state = 'telegraph';
          ai.stateTimer = ai.telegraphDuration;
          visual.flashColorHex = 0xdc2626;
          visual.flashTimer = ai.telegraphDuration;
        } else {
          velocity.maxSpeed = ai.moveSpeed;
          velocity.vx = dirX * ai.moveSpeed;
          velocity.vz = dirZ * ai.moveSpeed;
        }
      } else {
        if (dist > ai.preferredRange + 0.9) {
          velocity.maxSpeed = ai.moveSpeed;
          velocity.vx = dirX * ai.moveSpeed;
          velocity.vz = dirZ * ai.moveSpeed;
        } else if (dist < ai.preferredRange - 1.3) {
          velocity.maxSpeed = ai.moveSpeed;
          velocity.vx = -dirX * ai.moveSpeed * 0.85;
          velocity.vz = -dirZ * ai.moveSpeed * 0.85;
        } else if (dist <= ai.attackRange) {
          velocity.vx = 0;
          velocity.vz = 0;
          ai.state = 'telegraph';
          ai.stateTimer = ai.telegraphDuration;
          visual.flashColorHex = 0xdc2626;
          visual.flashTimer = ai.telegraphDuration;
        }
      }
    }
  };
}
