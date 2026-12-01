import {
  BloomEffect,
  DepthOfFieldEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import * as THREE from 'three';

export interface PostProcessingPipeline {
  render: (frameDt: number) => void;
  setSize: (width: number, height: number) => void;
  dispose: () => void;
}

export function createPostProcessing(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  focusTarget: THREE.Vector3,
): PostProcessingPipeline {
  const composer = new EffectComposer(renderer, {
    frameBufferType: THREE.HalfFloatType,
  });

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const dofEffect = new DepthOfFieldEffect(camera, {
    focusRange: 4.5,
    bokehScale: 2.1,
    resolutionScale: 0.5,
  });
  dofEffect.target = focusTarget;

  const bloomEffect = new BloomEffect({
    luminanceThreshold: 0.9,
    luminanceSmoothing: 0.16,
    intensity: 0.72,
    mipmapBlur: true,
  });

  const vignetteEffect = new VignetteEffect({
    offset: 0.35,
    darkness: 0.55,
  });

  const toneMappingEffect = new ToneMappingEffect({
    mode: ToneMappingMode.ACES_FILMIC,
  });

  const effectPass = new EffectPass(
    camera,
    dofEffect,
    bloomEffect,
    vignetteEffect,
    toneMappingEffect,
  );
  composer.addPass(effectPass);

  return {
    render: (frameDt: number): void => {
      composer.render(frameDt);
    },
    setSize: (width: number, height: number): void => {
      composer.setSize(Math.max(1, width), Math.max(1, height), false);
    },
    dispose: (): void => {
      composer.dispose();
    },
  };
}
