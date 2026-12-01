import sharedCombat from '@shared/combat_constants.json';
import sharedEnemies from '@shared/enemies.json';
import sharedItems from '@shared/items.json';
import type { TransformComponent } from '../engine/components';
import type { EcsSystem, World } from '../engine/ecs';
import type { WalkableGrid } from './movementSystem';

export interface CombatSystemOptions {
  isDungeonActive: () => boolean;
  getWalkableGrid: () => WalkableGrid | null;
  consumeAttackPressed: () => boolean;
  consumeDashPressed: () => boolean;
  onSyncVitals: (hp: number, maxHp: number, stamina: number, maxStamina: number) => void;
  onEnemyKilled: (drops: Record<string, number>, notice: string) => void;
  onDefeated: () => void;
}

const ATTACK_STAMINA_COST = 12;
const ATTACK_COOLDOWN_SEC = 0.28;
const STAMINA_REGEN_PER_SEC = 28;
const STAMINA_REGEN_DELAY_SEC = 0.45;
const DASH_IFRAMES_SEC = Math.max(0.28, sharedCombat.dash.iFramesMs / 1000);
const DASH_DURATION_SEC = sharedCombat.dash.durationMs / 1000;
const DASH_COOLDOWN_SEC = sharedCombat.dash.cooldownMs / 1000;
const HIT_STOP_SEC = sharedCombat.meleeCombo.hitStopMs / 1000;
const MELEE_ARC_COS = Math.cos((sharedCombat.meleeCombo.arcDegrees * Math.PI) / 360);

const ENEMY_LOOT_MAP = new Map(sharedEnemies.enemies.map((e) => [e.id, e.lootTable]));
const ITEM_NAME_MAP = new Map(sharedItems.items.map((item) => [item.id, item.name]));

function isWalkableAt(grid: WalkableGrid | null, x: number, z: number): boolean {
  if (grid === null) return true;
  const col = Math.floor((x - grid.originX) / grid.tileSize);
  const row = Math.floor((z - grid.originZ) / grid.tileSize);
  if (col < 0 || col >= grid.width || row < 0 || row >= grid.height) return false;
  return (grid.walkable[row * grid.width + col] ?? 0) === 1;
}

function stepDashSafely(
  transform: TransformComponent,
  radius: number,
  dx: number,
  dz: number,
  grid: WalkableGrid | null,
): void {
  const canOccupy = (x: number, z: number): boolean =>
    isWalkableAt(grid, x - radius, z - radius) &&
    isWalkableAt(grid, x + radius, z - radius) &&
    isWalkableAt(grid, x - radius, z + radius) &&
    isWalkableAt(grid, x + radius, z + radius);

  const steps = 4;
  const stepX = dx / steps;
  const stepZ = dz / steps;
  for (let i = 0; i < steps; i++) {
    if (canOccupy(transform.x + stepX, transform.z)) transform.x += stepX;
    if (canOccupy(transform.x, transform.z + stepZ)) transform.z += stepZ;
  }
}

function rollEnemyLoot(enemyDefId: string, rollSeed: number): { drops: Record<string, number>; notice: string } {
  const table = ENEMY_LOOT_MAP.get(enemyDefId) ?? [];
  let state = (rollSeed * 1664525 + 1013904223) >>> 0;
  const nextRand = (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };

  const drops: Record<string, number> = {};
  for (const entry of table) {
    if (nextRand() <= entry.chance) {
      const qty = entry.minQty + Math.floor(nextRand() * (entry.maxQty - entry.minQty + 1));
      drops[entry.itemId] = (drops[entry.itemId] ?? 0) + qty;
    }
  }
  if (Object.keys(drops).length === 0 && table[0] !== undefined) {
    drops[table[0].itemId] = table[0].minQty;
  }

  const summary = Object.entries(drops)
    .map(([id, qty]) => `+${qty} ${ITEM_NAME_MAP.get(id) ?? id}`)
    .join(', ');
  return { drops, notice: summary !== '' ? `Looted ${summary}` : 'Enemy vanquished' };
}

export function createCombatSystem(options: CombatSystemOptions): EcsSystem {
  let aimX = 1;
  let aimZ = 0;
  let killCounter = 0;

  return (world: World, dt: number): void => {
    const attackPressed = options.consumeAttackPressed();
    const dashPressed = options.consumeDashPressed();

    const visuals = world.query('spriteVisual');
    for (let i = 0; i < visuals.length; i++) {
      const id = visuals[i];
      if (id === undefined) continue;
      const visual = world.getComponent(id, 'spriteVisual');
      if (visual !== undefined) {
        visual.flashTimer = Math.max(0, visual.flashTimer - dt);
        visual.tiltZ *= 0.78;
      }
    }

    if (!options.isDungeonActive()) return;

    const playerId = world.query('transform', 'velocity', 'playerControlled', 'combatStats', 'health', 'collider', 'spriteVisual')[0];
    if (playerId === undefined) return;

    const transform = world.getComponent(playerId, 'transform');
    const velocity = world.getComponent(playerId, 'velocity');
    const player = world.getComponent(playerId, 'playerControlled');
    const combat = world.getComponent(playerId, 'combatStats');
    const health = world.getComponent(playerId, 'health');
    const collider = world.getComponent(playerId, 'collider');
    const visual = world.getComponent(playerId, 'spriteVisual');
    if (!transform || !velocity || !player || !combat || !health || !collider || !visual) return;

    if (health.current <= 0) {
      player.moveSpeed = 0;
      velocity.vx = 0;
      velocity.vz = 0;
      options.onDefeated();
      return;
    }

    if (combat.hitStopTimer > 0) {
      combat.hitStopTimer = Math.max(0, combat.hitStopTimer - dt);
      return;
    }

    health.invulnTimer = Math.max(0, health.invulnTimer - dt);
    combat.attackCooldown = Math.max(0, combat.attackCooldown - dt);
    combat.dashCooldown = Math.max(0, combat.dashCooldown - dt);
    combat.staminaRegenDelay = Math.max(0, combat.staminaRegenDelay - dt);

    const speed = Math.hypot(velocity.vx, velocity.vz);
    if (speed > 0.2) {
      aimX = velocity.vx / speed;
      aimZ = velocity.vz / speed;
    } else if (aimX === 0 && aimZ === 0) {
      aimX = transform.facing;
    }

    if (dashPressed && combat.dashCooldown <= 0 && combat.dashTimer <= 0 && combat.stamina >= sharedCombat.dash.staminaCost) {
      combat.stamina -= sharedCombat.dash.staminaCost;
      combat.staminaRegenDelay = STAMINA_REGEN_DELAY_SEC;
      combat.dashTimer = DASH_DURATION_SEC;
      combat.dashCooldown = DASH_COOLDOWN_SEC;
      health.invulnTimer = Math.max(health.invulnTimer, DASH_IFRAMES_SEC);
      combat.dashDirX = aimX;
      combat.dashDirZ = aimZ;
      visual.flashColorHex = 0x4ce0d2;
      visual.flashTimer = DASH_DURATION_SEC;
    }

    const grid = options.getWalkableGrid();
    if (combat.dashTimer > 0) {
      combat.dashTimer = Math.max(0, combat.dashTimer - dt);
      const activeBase = speed > 0.2 ? player.moveSpeed : 0;
      const boostSpeed = Math.max(0, player.moveSpeed * sharedCombat.dash.speedMultiplier - activeBase);
      stepDashSafely(transform, collider.radius, combat.dashDirX * boostSpeed * dt, combat.dashDirZ * boostSpeed * dt, grid);
    } else if (combat.staminaRegenDelay <= 0) {
      combat.stamina = Math.min(combat.maxStamina, combat.stamina + STAMINA_REGEN_PER_SEC * dt);
    }

    if (attackPressed && combat.attackCooldown <= 0 && combat.stamina >= ATTACK_STAMINA_COST) {
      combat.stamina -= ATTACK_STAMINA_COST;
      combat.staminaRegenDelay = STAMINA_REGEN_DELAY_SEC;
      combat.attackCooldown = ATTACK_COOLDOWN_SEC;
      visual.tiltZ = transform.facing * -0.28;

      let hitAny = false;
      const enemies = world.query('transform', 'enemyAI', 'health', 'spriteVisual');
      for (let i = 0; i < enemies.length; i++) {
        const enemyId = enemies[i];
        if (enemyId === undefined) continue;
        const eTransform = world.getComponent(enemyId, 'transform');
        const eAi = world.getComponent(enemyId, 'enemyAI');
        const eHealth = world.getComponent(enemyId, 'health');
        const eVisual = world.getComponent(enemyId, 'spriteVisual');
        if (!eTransform || !eAi || !eHealth || !eVisual) continue;

        const dx = eTransform.x - transform.x;
        const dz = eTransform.z - transform.z;
        const dist = Math.hypot(dx, dz);
        if (dist > combat.attackRange + 0.45) continue;
        const dot = dist > 0.001 ? (dx / dist) * aimX + (dz / dist) * aimZ : 1;
        if (dist > 0.85 && dot < MELEE_ARC_COS) continue;

        hitAny = true;
        eHealth.current -= combat.attackDamage;
        eVisual.flashColorHex = 0xffffff;
        eVisual.flashTimer = 0.12;
        if (eHealth.current <= 0) {
          killCounter += 1;
          const loot = rollEnemyLoot(eAi.enemyDefId, enemyId * 31 + killCounter);
          options.onEnemyKilled(loot.drops, loot.notice);
          world.destroyEntity(enemyId);
        }
      }
      if (hitAny) combat.hitStopTimer = HIT_STOP_SEC;
    }

    const projectiles = world.query('transform', 'projectile');
    for (let i = 0; i < projectiles.length; i++) {
      const projId = projectiles[i];
      if (projId === undefined) continue;
      const pt = world.getComponent(projId, 'transform');
      const proj = world.getComponent(projId, 'projectile');
      if (!pt || !proj) continue;

      proj.ttl -= dt;
      if (proj.ttl <= 0 || !isWalkableAt(grid, pt.x, pt.z)) {
        world.destroyEntity(projId);
        continue;
      }
      if (proj.owner === 'enemy' && Math.hypot(pt.x - transform.x, pt.z - transform.z) <= proj.radius + collider.radius) {
        world.destroyEntity(projId);
        if (health.invulnTimer <= 0) {
          health.current = Math.max(0, health.current - proj.damage);
          health.invulnTimer = 0.35;
          visual.flashColorHex = 0xffffff;
          visual.flashTimer = 0.14;
        }
      }
    }

    if (health.current <= 0) {
      health.current = 0;
      player.moveSpeed = 0;
      velocity.vx = 0;
      velocity.vz = 0;
      options.onDefeated();
    } else {
      options.onSyncVitals(health.current, health.max, combat.stamina, combat.maxStamina);
    }
  };
}
