import sharedCombat from '@shared/combat_constants.json';
import sharedEnemies from '@shared/enemies.json';
import sharedItems from '@shared/items.json';
import type { ApiPlacedBuildingDTO, ApiStatsDTO } from '../bridge/apiClient';
import type { EntityId, World } from '../engine/ecs';
import { type DungeonLayout, generateShatteredCrypt } from './dungeonGenerator';

const TORCH_COORDS: ReadonlyArray<readonly [number, number]> = [
  [-3.6, -3.6], [3.6, -3.6], [-3.6, 3.6], [3.6, 3.6],
];
const PILLAR_COORDS: ReadonlyArray<readonly [number, number]> = [
  [-5.8, -2.5], [5.8, -2.5], [-5.8, 2.5], [5.8, 2.5], [-2.5, -5.8], [2.5, -5.8],
];
const PLOT_COORDS: ReadonlyArray<readonly [string, number, number]> = [
  ['plot_1', 0, -4.8], ['plot_2', 4.8, 0], ['plot_3', -4.8, 0], ['plot_4', 0, 4.8],
];

const ENEMY_DEF_BY_ID = new Map(sharedEnemies.enemies.map((e) => [e.id, e]));
const ITEM_ATTACK_MAP = new Map<string, number>(
  sharedItems.items
    .filter((i): i is typeof i & { stats: { attackPower: number } } => 'stats' in i && i.stats !== undefined && 'attackPower' in i.stats)
    .map((i) => [i.id, i.stats.attackPower]),
);

export interface PlayerLoadoutConfig {
  stats?: ApiStatsDTO | null;
  ownedItemIds?: ReadonlySet<string>;
}

export interface SettlementZoneState {
  playerId: EntityId;
  plotEntities: Map<string, EntityId>;
  spawnX: number;
  spawnZ: number;
}

export interface DungeonZoneState {
  playerId: EntityId;
  layout: DungeonLayout;
  spawnX: number;
  spawnZ: number;
  maxHp: number;
  maxStamina: number;
  enemyCount: number;
}

function spawnPlayer(world: World, x: number, z: number, moveSpeed = 4.8): EntityId {
  const playerId = world.createEntity();
  world.setComponent(playerId, 'transform', { x, y: 0, z, prevX: x, prevY: 0, prevZ: z, facing: 1 });
  world.setComponent(playerId, 'velocity', { vx: 0, vy: 0, vz: 0, maxSpeed: moveSpeed });
  world.setComponent(playerId, 'playerControlled', { moveSpeed, dashSpeedMultiplier: 1.0 });
  world.setComponent(playerId, 'collider', { radius: 0.42, isStatic: false });
  world.setComponent(playerId, 'spriteVisual', {
    spriteKey: 'player_survivor', scale: 1.55, flashTimer: 0, tiltZ: 0, bobPhase: 0,
  });
  return playerId;
}

function spawnTorch(world: World, x: number, z: number, bobPhase: number, baseIntensity = 4.8): void {
  const torchId = world.createEntity();
  world.setComponent(torchId, 'transform', { x, y: 0, z, prevX: x, prevY: 0, prevZ: z, facing: 1 });
  world.setComponent(torchId, 'collider', { radius: 0.36, isStatic: true });
  world.setComponent(torchId, 'spriteVisual', {
    spriteKey: 'torch_brazier', scale: 1.35, flashTimer: 0, tiltZ: 0, bobPhase,
  });
  world.setComponent(torchId, 'lightEmitter', {
    colorHex: 0xe6a145, baseIntensity, distance: 11, flickerSpeed: 6.5, flickerAmount: 0.85,
  });
}

export function syncSettlementPlots(
  world: World,
  plotEntities: Map<string, EntityId>,
  buildings: readonly ApiPlacedBuildingDTO[],
): void {
  const byPlot = new Map(buildings.map((b) => [b.plotId, b]));
  for (const [plotId, entityId] of plotEntities) {
    const placed = byPlot.get(plotId);
    const visual = world.getComponent(entityId, 'spriteVisual');
    const interactable = world.getComponent(entityId, 'interactable');
    if (visual !== undefined) {
      visual.spriteKey = placed !== undefined ? placed.buildingId : 'empty_plot';
      visual.scale = placed !== undefined ? 2.05 : 1.75;
    }
    if (interactable !== undefined) {
      interactable.label = placed !== undefined ? `${placed.buildingId} (Lv ${placed.level})` : 'Empty Plot';
    }
    if (placed !== undefined) {
      const colorHex = placed.buildingId === 'rift_gate' ? 0x4ce0d2 : 0xe6a145;
      world.setComponent(entityId, 'lightEmitter', {
        colorHex, baseIntensity: 2.3, distance: 6.5, flickerSpeed: 4.5, flickerAmount: 0.35,
      });
    } else {
      world.removeComponent(entityId, 'lightEmitter');
    }
  }
}

export function spawnSettlementZone(world: World, buildings: readonly ApiPlacedBuildingDTO[]): SettlementZoneState {
  world.clear();
  const playerId = spawnPlayer(world, 0, 0);
  TORCH_COORDS.forEach(([tx, tz], i) => spawnTorch(world, tx, tz, i * 1.1));

  for (const [px, pz] of PILLAR_COORDS) {
    const pillarId = world.createEntity();
    world.setComponent(pillarId, 'transform', { x: px, y: 0, z: pz, prevX: px, prevY: 0, prevZ: pz, facing: 1 });
    world.setComponent(pillarId, 'collider', { radius: 0.55, isStatic: true });
    world.setComponent(pillarId, 'spriteVisual', {
      spriteKey: 'ruin_pillar', scale: 2.1, flashTimer: 0, tiltZ: 0, bobPhase: 0,
    });
  }

  const plotEntities = new Map<string, EntityId>();
  for (const [plotId, px, pz] of PLOT_COORDS) {
    const plotEntityId = world.createEntity();
    world.setComponent(plotEntityId, 'transform', { x: px, y: 0, z: pz, prevX: px, prevY: 0, prevZ: pz, facing: 1 });
    world.setComponent(plotEntityId, 'collider', { radius: 0.6, isStatic: true });
    world.setComponent(plotEntityId, 'interactable', { plotId, radius: 2.1, label: 'Empty Plot' });
    world.setComponent(plotEntityId, 'spriteVisual', {
      spriteKey: 'empty_plot', scale: 1.75, flashTimer: 0, tiltZ: 0, bobPhase: 0,
    });
    plotEntities.set(plotId, plotEntityId);
  }

  syncSettlementPlots(world, plotEntities, buildings);
  return { playerId, plotEntities, spawnX: 0, spawnZ: 0 };
}

export function spawnDungeonZone(world: World, seed: number, loadout: PlayerLoadoutConfig = {}): DungeonZoneState {
  world.clear();
  const layout = generateShatteredCrypt(seed);
  const f = sharedCombat.derivedFormulas;
  const stats = loadout.stats ?? sharedCombat.baseStats;
  const owned = loadout.ownedItemIds ?? new Set<string>();
  const weaponBonus = owned.has('iron_blade')
    ? (ITEM_ATTACK_MAP.get('iron_blade') ?? 15)
    : owned.has('rusty_sword')
      ? (ITEM_ATTACK_MAP.get('rusty_sword') ?? 8)
      : 0;

  const maxHp = Math.round(f.baseMaxHp + stats.vitality * f.hpPerVitality);
  const maxStamina = Math.round(f.baseMaxStamina + stats.agility * f.staminaPerAgility);
  const attackDamage = Math.round(f.baseAttackPower + stats.strength * f.attackPerStrength + weaponBonus);
  const moveSpeed = f.baseMoveSpeed + stats.agility * f.moveSpeedPerAgility;

  const playerId = spawnPlayer(world, layout.playerSpawn.x, layout.playerSpawn.z, moveSpeed);
  world.setComponent(playerId, 'health', { current: maxHp, max: maxHp, invulnTimer: 0 });
  world.setComponent(playerId, 'combatStats', {
    attackDamage, attackRange: sharedCombat.meleeCombo.range, attackCooldown: 0,
    stamina: maxStamina, maxStamina, staminaRegenDelay: 0,
    dashTimer: 0, dashCooldown: 0, dashDirX: 1, dashDirZ: 0, hitStopTimer: 0,
  });

  const exitId = world.createEntity();
  const { x: ex, z: ez } = layout.exitPortal;
  world.setComponent(exitId, 'transform', { x: ex, y: 0, z: ez, prevX: ex, prevY: 0, prevZ: ez, facing: 1 });
  world.setComponent(exitId, 'collider', { radius: 0.6, isStatic: true });
  world.setComponent(exitId, 'interactable', { plotId: 'dungeon_exit', radius: 2.1, label: 'Return to Settlement' });
  world.setComponent(exitId, 'spriteVisual', { spriteKey: 'rift_gate', scale: 2.05, flashTimer: 0, tiltZ: 0, bobPhase: 0 });
  world.setComponent(exitId, 'lightEmitter', {
    colorHex: 0x4ce0d2, baseIntensity: 2.8, distance: 7.5, flickerSpeed: 4.5, flickerAmount: 0.45,
  });

  const chestId = world.createEntity();
  const { x: cx, z: cz } = layout.treasurePoint;
  world.setComponent(chestId, 'transform', { x: cx, y: 0, z: cz, prevX: cx, prevY: 0, prevZ: cz, facing: 1 });
  world.setComponent(chestId, 'collider', { radius: 0.55, isStatic: true });
  world.setComponent(chestId, 'chest', { opened: false });
  world.setComponent(chestId, 'interactable', { plotId: 'dungeon_chest', radius: 2.0, label: 'Open Reliquary' });
  world.setComponent(chestId, 'spriteVisual', { spriteKey: 'treasure_chest', scale: 1.5, flashTimer: 0, tiltZ: 0, bobPhase: 0 });
  world.setComponent(chestId, 'lightEmitter', {
    colorHex: 0xe6a145, baseIntensity: 1.9, distance: 5.5, flickerSpeed: 3.5, flickerAmount: 0.25,
  });

  let enemyCount = 0;
  layout.enemySpawns.forEach((pt, idx) => {
    const enemyKey = (idx + seed) % 3 === 2 ? 'ash_acolyte' : 'crypt_stalker';
    const def = ENEMY_DEF_BY_ID.get(enemyKey);
    if (def === undefined) return;
    enemyCount += 1;
    const eid = world.createEntity();
    world.setComponent(eid, 'transform', { x: pt.x, y: 0, z: pt.z, prevX: pt.x, prevY: 0, prevZ: pt.z, facing: -1 });
    world.setComponent(eid, 'velocity', { vx: 0, vy: 0, vz: 0, maxSpeed: def.moveSpeed });
    world.setComponent(eid, 'collider', { radius: 0.4, isStatic: false });
    world.setComponent(eid, 'spriteVisual', { spriteKey: def.id, scale: 1.55, flashTimer: 0, tiltZ: 0, bobPhase: idx * 0.7 });
    world.setComponent(eid, 'health', { current: def.maxHp, max: def.maxHp, invulnTimer: 0 });
    world.setComponent(eid, 'enemyAI', {
      enemyDefId: def.id as 'crypt_stalker' | 'ash_acolyte',
      archetype: def.archetype as 'melee_rusher' | 'ranged_caster',
      state: 'idle',
      stateTimer: 0,
      aggroRadius: def.aggroRadius,
      attackRange: def.attackRange,
      preferredRange: 'preferredRange' in def && def.preferredRange !== undefined ? def.preferredRange : 2.0,
      moveSpeed: def.moveSpeed,
      telegraphDuration: def.id === 'crypt_stalker' ? 0.35 : 0.45,
      damage: def.damage,
      lungeSpeed: 'lungeSpeed' in def && def.lungeSpeed !== undefined ? def.lungeSpeed : 7.5,
      projectileSpeed: 'projectileSpeed' in def && def.projectileSpeed !== undefined ? def.projectileSpeed : 7.5,
      dirX: -1,
      dirZ: 0,
    });
  });

  layout.torchSpawns.forEach((pt, idx) => {
    if (Math.hypot(pt.x - layout.playerSpawn.x, pt.z - layout.playerSpawn.z) >= 1.3 && Math.hypot(pt.x - ex, pt.z - ez) >= 1.3) {
      spawnTorch(world, pt.x, pt.z, idx * 0.9, 4.4);
    }
  });

  return { playerId, layout, spawnX: layout.playerSpawn.x, spawnZ: layout.playerSpawn.z, maxHp, maxStamina, enemyCount };
}
