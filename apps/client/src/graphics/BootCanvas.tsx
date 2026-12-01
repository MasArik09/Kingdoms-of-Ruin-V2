import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { type ZoneId, useCharacterStore } from '../bridge/characterStore';
import { useDungeonStore } from '../bridge/dungeonStore';
import { World, type EntityId } from '../engine/ecs';
import { FixedLoop } from '../engine/fixedLoop';
import { InputTracker } from '../engine/input';
import { createCombatSystem } from '../simulation/combatSystem';
import { createEnemyAiSystem } from '../simulation/enemyAiSystem';
import { createInteractionSystem } from '../simulation/interactionSystem';
import { createMovementSystem, type WalkableGrid } from '../simulation/movementSystem';
import { spawnDungeonZone, spawnSettlementZone, syncSettlementPlots } from '../simulation/zoneManager';
import { type CryptMeshBuild, buildCryptMesh } from './cryptMeshBuilder';
import { createHd2dScene } from './hd2dScene';
import { createPostProcessing } from './postProcessing';
import { bakePbrTextureLibrary } from './procedural/pbrTextures';
import { createDungeonSpriteAtlas } from './procedural/dungeonSprites';
import { ProceduralSpriteAtlas } from './procedural/pixelSpriteBaker';
import { createSettlementSpriteAtlas } from './procedural/settlementSprites';
import { createRenderSyncSystem } from './renderSyncSystem';

export function BootCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;

    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (gl === null) {
      setWebglError('WebGL2 context is unavailable on this browser.');
      return;
    }

    const pbrLibrary = bakePbrTextureLibrary();
    const spriteAtlas = createDungeonSpriteAtlas(createSettlementSpriteAtlas(new ProceduralSpriteAtlas()));
    const inputTracker = new InputTracker();
    const world = new World();
    const sceneCtrl = createHd2dScene(canvas, gl, pbrLibrary);
    const courtyardMeshes = sceneCtrl.scene.children.filter((obj): obj is THREE.Mesh => obj instanceof THREE.Mesh);
    const postFx = createPostProcessing(sceneCtrl.renderer, sceneCtrl.scene, sceneCtrl.camera, sceneCtrl.lookTarget);
    const renderSync = createRenderSyncSystem(sceneCtrl.scene, spriteAtlas);

    let activePlayerId: EntityId = 0;
    let activePlotEntities = new Map<string, EntityId>();
    let activeGrid: WalkableGrid | null = null;
    let cryptMesh: CryptMeshBuild | null = null;

    const applyZone = (zone: ZoneId, seed: number | null): void => {
      cryptMesh?.dispose();
      cryptMesh = null;
      renderSync.reset();

      if (zone === 'dungeon' && seed !== null) {
        for (const mesh of courtyardMeshes) mesh.visible = false;
        const charState = useCharacterStore.getState();
        const ownedItemIds = new Set(charState.inventoryItems.filter((i) => i.quantity > 0).map((i) => i.itemDefId));
        const dz = spawnDungeonZone(world, seed, { stats: charState.character?.stats, ownedItemIds });
        useDungeonStore.getState().initRun(dz.maxHp, dz.maxStamina, dz.enemyCount);
        activePlayerId = dz.playerId;
        activePlotEntities = new Map();
        activeGrid = dz.layout;
        cryptMesh = buildCryptMesh(dz.layout, pbrLibrary);
        sceneCtrl.scene.add(cryptMesh.group);
        sceneCtrl.lookTarget.set(dz.spawnX, 0.65, dz.spawnZ);
        sceneCtrl.updateCameraAndLights(dz.spawnX, dz.spawnZ, 0);
      } else {
        useDungeonStore.getState().resetDungeon();
        for (const mesh of courtyardMeshes) mesh.visible = true;
        const buildings = useCharacterStore.getState().settlementState?.buildings ?? [];
        const sz = spawnSettlementZone(world, buildings);
        activePlayerId = sz.playerId;
        activePlotEntities = sz.plotEntities;
        activeGrid = null;
        sceneCtrl.lookTarget.set(sz.spawnX, 0.65, sz.spawnZ);
        sceneCtrl.updateCameraAndLights(sz.spawnX, sz.spawnZ, 0);
      }
    };

    const isDungeon = (): boolean => useCharacterStore.getState().activeZone === 'dungeon';
    world.addSystem(createEnemyAiSystem(isDungeon));
    world.addSystem(createMovementSystem(() => inputTracker.consumeSnapshot(), () => activeGrid));
    world.addSystem(
      createCombatSystem({
        isDungeonActive: isDungeon,
        getWalkableGrid: () => activeGrid,
        consumeAttackPressed: () => inputTracker.consumeAttackPressed(),
        consumeDashPressed: () => inputTracker.consumeDashPressed(),
        onSyncVitals: (hp, maxHp, stam, maxStam) => useDungeonStore.getState().syncVitals(hp, maxHp, stam, maxStam),
        onEnemyKilled: (drops, notice) => useDungeonStore.getState().addLoot(drops, notice, true),
        onDefeated: () => useDungeonStore.getState().setDefeated(),
      }),
    );
    world.addSystem(
      createInteractionSystem({
        consumeInteractPressed: () => inputTracker.consumeInteractPressed(),
        onHoverPlotChange: (plotId) => useCharacterStore.getState().setHoveredPlotId(plotId),
        onInteractPlot: (plotId) => {
          if (plotId === 'dungeon_exit') {
            useCharacterStore.getState().returnToSettlement();
            return;
          }
          if (plotId === 'dungeon_chest') {
            for (const chestId of world.query('chest', 'interactable', 'spriteVisual')) {
              const chest = world.getComponent(chestId, 'chest');
              const inter = world.getComponent(chestId, 'interactable');
              const vis = world.getComponent(chestId, 'spriteVisual');
              if (chest !== undefined && inter?.plotId === 'dungeon_chest' && !chest.opened && vis !== undefined) {
                chest.opened = true;
                vis.spriteKey = 'chest_open';
                world.removeComponent(chestId, 'interactable');
                world.removeComponent(chestId, 'lightEmitter');
                useCharacterStore.getState().setHoveredPlotId(null);
                useDungeonStore.getState().addLoot(
                  { ruin_stone: 3, iron_shard: 2, ashen_herb: 2 },
                  'Reliquary Opened: +3 Ruin Stone, +2 Iron Shard, +2 Ashen Herb',
                );
              }
            }
            return;
          }
          useCharacterStore.getState().openPlotModal(plotId);
        },
      }),
    );

    const initialState = useCharacterStore.getState();
    applyZone(initialState.activeZone, initialState.activeDungeonSeed);

    const unsubscribeStore = useCharacterStore.subscribe((state, prevState) => {
      if (state.activeZone !== prevState.activeZone || state.activeDungeonSeed !== prevState.activeDungeonSeed) {
        applyZone(state.activeZone, state.activeDungeonSeed);
        return;
      }
      if (state.activeZone === 'settlement' && state.settlementState?.buildings !== prevState.settlementState?.buildings) {
        syncSettlementPlots(world, activePlotEntities, state.settlementState?.buildings ?? []);
      }
    });

    const handleResize = (): void => {
      sceneCtrl.resize(window.innerWidth, window.innerHeight);
      postFx.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    const startMs = performance.now();
    let lastRenderMs = startMs;

    const loop = new FixedLoop({
      onFixedUpdate: (dt: number): void => {
        world.step(dt);
      },
      onRender: (alpha: number): void => {
        const nowMs = performance.now();
        const frameDt = Math.max(0.0001, (nowMs - lastRenderMs) * 0.001);
        lastRenderMs = nowMs;
        const elapsedSec = (nowMs - startMs) * 0.001;

        const playerTransform = world.getComponent(activePlayerId, 'transform');
        if (playerTransform !== undefined) {
          const targetX = playerTransform.prevX + (playerTransform.x - playerTransform.prevX) * alpha;
          const targetZ = playerTransform.prevZ + (playerTransform.z - playerTransform.prevZ) * alpha;
          sceneCtrl.updateCameraAndLights(targetX, targetZ, frameDt);
        }

        renderSync.sync(world, sceneCtrl.camera, alpha, elapsedSec);
        postFx.render(frameDt);
      },
    });
    loop.start();

    return () => {
      loop.stop();
      unsubscribeStore();
      cryptMesh?.dispose();
      useCharacterStore.getState().setHoveredPlotId(null);
      window.removeEventListener('resize', handleResize);
      inputTracker.dispose();
      renderSync.dispose();
      postFx.dispose();
      sceneCtrl.dispose();
      spriteAtlas.dispose();
      pbrLibrary.dispose();
      world.clear();
    };
  }, []);

  if (webglError !== null) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-[#0B0E14] text-[#8C96A8]">
        <p className="rounded-sm border border-[#263042] bg-[#141923] px-4 py-3 font-mono text-xs">{webglError}</p>
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      aria-label="Kingdoms of Ruin HD-2D WebGL2 Viewport"
      className="fixed inset-0 block h-screen w-screen"
    />
  );
}
