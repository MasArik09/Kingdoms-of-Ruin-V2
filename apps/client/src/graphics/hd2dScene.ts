import * as THREE from 'three';
import type { PbrTextureLibrary } from './procedural/pbrTextures';

export interface Hd2dSceneController {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  lookTarget: THREE.Vector3;
  updateCameraAndLights: (targetX: number, targetZ: number, frameDt: number) => void;
  resize: (width: number, height: number) => void;
  dispose: () => void;
}

const OBSIDIAN_BG = 0x0b0e14;
const CAMERA_OFFSET = new THREE.Vector3(0, 7.6, 9.1);
const LIGHT_OFFSET = new THREE.Vector3(-7, 13, 6);

function configureTiledTextures(
  albedo: THREE.CanvasTexture,
  roughness: THREE.CanvasTexture,
  normal: THREE.CanvasTexture,
  repeatX: number,
  repeatY: number,
): void {
  albedo.repeat.set(repeatX, repeatY);
  roughness.repeat.set(repeatX, repeatY);
  normal.repeat.set(repeatX, repeatY);
}

export function createHd2dScene(
  canvas: HTMLCanvasElement,
  gl: WebGL2RenderingContext,
  pbrLibrary: PbrTextureLibrary,
): Hd2dSceneController {
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    context: gl,
    antialias: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(width, height, false);
  renderer.setClearColor(OBSIDIAN_BG, 1);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(OBSIDIAN_BG);
  scene.fog = new THREE.FogExp2(OBSIDIAN_BG, 0.032);

  const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 80);
  const lookTarget = new THREE.Vector3(0, 0.65, 0);
  camera.position.copy(lookTarget).add(CAMERA_OFFSET);
  camera.lookAt(lookTarget);

  const hemiLight = new THREE.HemisphereLight(0x3b4b6b, OBSIDIAN_BG, 0.55);
  scene.add(hemiLight);

  const moonLight = new THREE.DirectionalLight(0x6b84b5, 1.1);
  moonLight.position.copy(lookTarget).add(LIGHT_OFFSET);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(2048, 2048);
  moonLight.shadow.camera.near = 1;
  moonLight.shadow.camera.far = 36;
  moonLight.shadow.camera.left = -12;
  moonLight.shadow.camera.right = 12;
  moonLight.shadow.camera.top = 12;
  moonLight.shadow.camera.bottom = -12;
  moonLight.shadow.bias = -0.0005;
  moonLight.shadow.normalBias = 0.02;
  scene.add(moonLight);
  scene.add(moonLight.target);

  configureTiledTextures(
    pbrLibrary.obsidianStone.albedo,
    pbrLibrary.obsidianStone.roughness,
    pbrLibrary.obsidianStone.normal,
    14,
    14,
  );
  const groundGeo = new THREE.PlaneGeometry(42, 42);
  const groundMat = new THREE.MeshStandardMaterial({
    map: pbrLibrary.obsidianStone.albedo,
    roughnessMap: pbrLibrary.obsidianStone.roughness,
    normalMap: pbrLibrary.obsidianStone.normal,
    roughness: 0.9,
    metalness: 0.08,
  });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);

  configureTiledTextures(
    pbrLibrary.mossyRuins.albedo,
    pbrLibrary.mossyRuins.roughness,
    pbrLibrary.mossyRuins.normal,
    4,
    4,
  );
  const courtyardGeo = new THREE.CircleGeometry(7.2, 48);
  const courtyardMat = new THREE.MeshStandardMaterial({
    map: pbrLibrary.mossyRuins.albedo,
    roughnessMap: pbrLibrary.mossyRuins.roughness,
    normalMap: pbrLibrary.mossyRuins.normal,
    roughness: 0.92,
    metalness: 0.06,
  });
  const courtyardMesh = new THREE.Mesh(courtyardGeo, courtyardMat);
  courtyardMesh.rotation.x = -Math.PI / 2;
  courtyardMesh.position.y = 0.004;
  courtyardMesh.receiveShadow = true;
  scene.add(courtyardMesh);

  return {
    renderer,
    scene,
    camera,
    lookTarget,
    updateCameraAndLights: (targetX: number, targetZ: number, frameDt: number): void => {
      const blend = 1 - Math.exp(-8 * Math.min(frameDt, 0.1));
      lookTarget.x += (targetX - lookTarget.x) * blend;
      lookTarget.z += (targetZ - lookTarget.z) * blend;

      camera.position.copy(lookTarget).add(CAMERA_OFFSET);
      camera.lookAt(lookTarget);

      moonLight.position.copy(lookTarget).add(LIGHT_OFFSET);
      moonLight.target.position.copy(lookTarget);
      moonLight.target.updateMatrixWorld();
    },
    resize: (nextWidth: number, nextHeight: number): void => {
      const safeW = Math.max(1, nextWidth);
      const safeH = Math.max(1, nextHeight);
      camera.aspect = safeW / safeH;
      camera.updateProjectionMatrix();
      renderer.setSize(safeW, safeH, false);
    },
    dispose: (): void => {
      groundGeo.dispose();
      groundMat.dispose();
      courtyardGeo.dispose();
      courtyardMat.dispose();
      moonLight.shadow.map?.dispose();
      renderer.dispose();
    },
  };
}
