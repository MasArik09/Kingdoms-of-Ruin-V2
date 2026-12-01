import * as THREE from 'three';
import { type DungeonLayout, tileToWorld } from '../simulation/dungeonGenerator';
import type { PbrTextureLibrary } from './procedural/pbrTextures';

export interface CryptMeshBuild {
  group: THREE.Group;
  dispose: () => void;
}

const WALL_HEIGHT = 2.05;

function scaleGeometryUv(geometry: THREE.BufferGeometry, scaleX: number, scaleY: number): void {
  const uv = geometry.getAttribute('uv');
  if (!(uv instanceof THREE.BufferAttribute)) {
    return;
  }
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * scaleX, uv.getY(i) * scaleY);
  }
  uv.needsUpdate = true;
}

function hasWalkableWithin(layout: DungeonLayout, col: number, row: number, radius: number): boolean {
  const minR = Math.max(0, row - radius);
  const maxR = Math.min(layout.height - 1, row + radius);
  const minC = Math.max(0, col - radius);
  const maxC = Math.min(layout.width - 1, col + radius);
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      if ((layout.walkable[r * layout.width + c] ?? 0) === 1) {
        return true;
      }
    }
  }
  return false;
}

export function buildCryptMesh(layout: DungeonLayout, pbrLibrary: PbrTextureLibrary): CryptMeshBuild {
  const group = new THREE.Group();
  group.name = `shattered_crypt_${layout.seed}`;

  const floorCoords: Array<{ x: number; z: number }> = [];
  const wallCoords: Array<{ x: number; z: number }> = [];

  for (let row = 0; row < layout.height; row++) {
    for (let col = 0; col < layout.width; col++) {
      const worldPt = tileToWorld(col, row, layout.originX, layout.originZ, layout.tileSize);
      if ((layout.walkable[row * layout.width + col] ?? 0) === 1) {
        floorCoords.push(worldPt);
      } else if (hasWalkableWithin(layout, col, row, 2)) {
        wallCoords.push(worldPt);
      }
    }
  }

  const ts = layout.tileSize;
  const floorGeo = new THREE.PlaneGeometry(ts, ts);
  floorGeo.rotateX(-Math.PI / 2);
  scaleGeometryUv(floorGeo, 0.25, 0.25);

  const floorMat = new THREE.MeshStandardMaterial({
    map: pbrLibrary.mossyRuins.albedo,
    roughnessMap: pbrLibrary.mossyRuins.roughness,
    normalMap: pbrLibrary.mossyRuins.normal,
    roughness: 0.92,
    metalness: 0.06,
  });

  const floorMesh = new THREE.InstancedMesh(floorGeo, floorMat, Math.max(1, floorCoords.length));
  floorMesh.receiveShadow = true;
  const dummy = new THREE.Object3D();

  for (let i = 0; i < floorCoords.length; i++) {
    const pt = floorCoords[i];
    if (pt === undefined) continue;
    dummy.position.set(pt.x, 0, pt.z);
    dummy.updateMatrix();
    floorMesh.setMatrixAt(i, dummy.matrix);
  }
  floorMesh.count = floorCoords.length;
  floorMesh.instanceMatrix.needsUpdate = true;
  group.add(floorMesh);

  const wallGeo = new THREE.BoxGeometry(ts, WALL_HEIGHT, ts);
  scaleGeometryUv(wallGeo, 1 / 14, 1 / 14);

  const wallMat = new THREE.MeshStandardMaterial({
    map: pbrLibrary.obsidianStone.albedo,
    roughnessMap: pbrLibrary.obsidianStone.roughness,
    normalMap: pbrLibrary.obsidianStone.normal,
    roughness: 0.88,
    metalness: 0.1,
  });

  const wallMesh = new THREE.InstancedMesh(wallGeo, wallMat, Math.max(1, wallCoords.length));
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;

  for (let i = 0; i < wallCoords.length; i++) {
    const pt = wallCoords[i];
    if (pt === undefined) continue;
    dummy.position.set(pt.x, WALL_HEIGHT * 0.5, pt.z);
    dummy.updateMatrix();
    wallMesh.setMatrixAt(i, dummy.matrix);
  }
  wallMesh.count = wallCoords.length;
  wallMesh.instanceMatrix.needsUpdate = true;
  group.add(wallMesh);

  return {
    group,
    dispose: () => {
      group.removeFromParent();
      floorMesh.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      wallMesh.dispose();
      wallGeo.dispose();
      wallMat.dispose();
    },
  };
}
