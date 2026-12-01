import * as THREE from 'three';
import type { EntityId, World } from '../engine/ecs';
import type { SpriteAtlasProvider } from './procedural/pixelSpriteBaker';

export interface RenderSyncSystem {
  sync: (world: World, camera: THREE.Camera, alpha: number, elapsedSec: number) => void;
  reset: () => void;
  dispose: () => void;
}

interface BillboardRecord {
  spriteKey: string;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  geometry: THREE.PlaneGeometry;
  material: THREE.MeshStandardMaterial;
}

export function createRenderSyncSystem(
  scene: THREE.Scene,
  atlas: SpriteAtlasProvider,
): RenderSyncSystem {
  const billboards = new Map<EntityId, BillboardRecord>();
  const lights = new Map<EntityId, THREE.PointLight>();

  const removeBillboard = (id: EntityId): void => {
    const rec = billboards.get(id);
    if (rec === undefined) {
      return;
    }
    scene.remove(rec.mesh);
    rec.geometry.dispose();
    rec.material.dispose();
    billboards.delete(id);
  };

  const removeLight = (id: EntityId): void => {
    const light = lights.get(id);
    if (light === undefined) {
      return;
    }
    scene.remove(light);
    light.dispose();
    lights.delete(id);
  };

  const getOrCreateBillboard = (id: EntityId, spriteKey: string): BillboardRecord | undefined => {
    const existing = billboards.get(id);
    if (existing !== undefined) {
      if (existing.spriteKey === spriteKey) {
        return existing;
      }
      removeBillboard(id);
    }

    const baked = atlas.getSprite(spriteKey);
    if (baked === undefined) {
      return undefined;
    }

    const aspect = baked.width / baked.height;
    const geometry = new THREE.PlaneGeometry(aspect, 1);
    const material = new THREE.MeshStandardMaterial({
      map: baked.albedo,
      normalMap: baked.normal,
      alphaTest: 0.5,
      transparent: false,
      side: THREE.DoubleSide,
      roughness: 0.75,
      metalness: 0.1,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);

    const record: BillboardRecord = { spriteKey, mesh, geometry, material };
    billboards.set(id, record);
    return record;
  };

  const syncBillboards = (world: World, camera: THREE.Camera, alpha: number, elapsedSec: number): void => {
    const activeIds = new Set<EntityId>();
    const entities = world.query('transform', 'spriteVisual');

    for (let i = 0; i < entities.length; i++) {
      const id = entities[i];
      if (id === undefined) {
        continue;
      }
      const transform = world.getComponent(id, 'transform');
      const visual = world.getComponent(id, 'spriteVisual');
      if (transform === undefined || visual === undefined) {
        continue;
      }

      const rec = getOrCreateBillboard(id, visual.spriteKey);
      if (rec === undefined) {
        continue;
      }
      activeIds.add(id);

      const ix = transform.prevX + (transform.x - transform.prevX) * alpha;
      const iy = transform.prevY + (transform.y - transform.prevY) * alpha;
      const iz = transform.prevZ + (transform.z - transform.prevZ) * alpha;

      const velocity = world.getComponent(id, 'velocity');
      const speedSq = velocity !== undefined ? velocity.vx * velocity.vx + velocity.vz * velocity.vz : 0;
      const isMoving = speedSq > 0.04;
      const walkBob = isMoving ? Math.abs(Math.sin(elapsedSec * 12 + visual.bobPhase)) * 0.055 : 0;
      const walkTilt = isMoving ? Math.sin(elapsedSec * 12 + visual.bobPhase) * 0.075 : 0;
      const idleBreath = !isMoving && velocity !== undefined ? Math.sin(elapsedSec * 2.4 + visual.bobPhase) * 0.025 : 0;

      const scaleY = visual.scale * (1 + idleBreath);
      rec.mesh.position.set(ix, iy + scaleY * 0.5 + walkBob, iz);

      const yaw = Math.atan2(camera.position.x - ix, camera.position.z - iz);
      rec.mesh.rotation.set(0, yaw, visual.tiltZ + walkTilt);
      rec.mesh.scale.set(transform.facing * visual.scale, scaleY, 1);

      if (visual.flashTimer > 0) {
        rec.material.emissive.setHex(visual.flashColorHex ?? 0xffffff);
        rec.material.emissiveIntensity = 1.4;
      } else {
        rec.material.emissive.setHex(0x000000);
        rec.material.emissiveIntensity = 0;
      }
    }

    for (const id of Array.from(billboards.keys())) {
      if (!activeIds.has(id)) {
        removeBillboard(id);
      }
    }
  };

  const syncLights = (world: World, alpha: number, elapsedSec: number): void => {
    const activeIds = new Set<EntityId>();
    const entities = world.query('transform', 'lightEmitter');

    for (let i = 0; i < entities.length; i++) {
      const id = entities[i];
      if (id === undefined) {
        continue;
      }
      const transform = world.getComponent(id, 'transform');
      const emitter = world.getComponent(id, 'lightEmitter');
      if (transform === undefined || emitter === undefined) {
        continue;
      }
      activeIds.add(id);

      let light = lights.get(id);
      if (light === undefined) {
        light = new THREE.PointLight(emitter.colorHex, emitter.baseIntensity, emitter.distance, 2);
        light.castShadow = false;
        scene.add(light);
        lights.set(id, light);
      } else {
        light.color.setHex(emitter.colorHex);
        light.distance = emitter.distance;
      }

      const ix = transform.prevX + (transform.x - transform.prevX) * alpha;
      const iy = transform.prevY + (transform.y - transform.prevY) * alpha;
      const iz = transform.prevZ + (transform.z - transform.prevZ) * alpha;
      light.position.set(ix, iy + 0.95, iz);

      const waveA = Math.sin(elapsedSec * emitter.flickerSpeed + id * 1.73);
      const waveB = Math.sin(elapsedSec * emitter.flickerSpeed * 2.13 + id * 0.91);
      light.intensity = Math.max(
        0.5,
        emitter.baseIntensity + waveA * emitter.flickerAmount + waveB * (emitter.flickerAmount * 0.35),
      );
    }

    for (const id of Array.from(lights.keys())) {
      if (!activeIds.has(id)) {
        removeLight(id);
      }
    }
  };

  const clearAll = (): void => {
    for (const id of Array.from(billboards.keys())) {
      removeBillboard(id);
    }
    for (const id of Array.from(lights.keys())) {
      removeLight(id);
    }
  };

  return {
    sync: (world: World, camera: THREE.Camera, alpha: number, elapsedSec: number): void => {
      syncBillboards(world, camera, alpha, elapsedSec);
      syncLights(world, alpha, elapsedSec);
    },
    reset: clearAll,
    dispose: clearAll,
  };
}
