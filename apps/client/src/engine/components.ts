export interface TransformComponent {
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  facing: 1 | -1;
}

export interface VelocityComponent {
  vx: number;
  vy: number;
  vz: number;
  maxSpeed: number;
}

export interface SpriteVisualComponent {
  spriteKey: string;
  scale: number;
  flashTimer: number;
  flashColorHex?: number;
  tiltZ: number;
  bobPhase: number;
}

export interface PlayerControlledComponent {
  moveSpeed: number;
  dashSpeedMultiplier: number;
}

export interface ColliderComponent {
  radius: number;
  isStatic: boolean;
}

export interface LightEmitterComponent {
  colorHex: number;
  baseIntensity: number;
  distance: number;
  flickerSpeed: number;
  flickerAmount: number;
}

export interface InteractableComponent {
  plotId: string;
  radius: number;
  label: string;
}

export interface HealthComponent {
  current: number;
  max: number;
  invulnTimer: number;
}

export interface CombatStatsComponent {
  attackDamage: number;
  attackRange: number;
  attackCooldown: number;
  stamina: number;
  maxStamina: number;
  staminaRegenDelay: number;
  dashTimer: number;
  dashCooldown: number;
  dashDirX: number;
  dashDirZ: number;
  hitStopTimer: number;
}

export interface EnemyAIComponent {
  enemyDefId: 'crypt_stalker' | 'ash_acolyte';
  archetype: 'melee_rusher' | 'ranged_caster';
  state: 'idle' | 'chase' | 'telegraph' | 'recover';
  stateTimer: number;
  aggroRadius: number;
  attackRange: number;
  preferredRange: number;
  moveSpeed: number;
  telegraphDuration: number;
  damage: number;
  lungeSpeed: number;
  projectileSpeed: number;
  dirX: number;
  dirZ: number;
}

export interface ProjectileComponent {
  owner: 'enemy' | 'player';
  damage: number;
  ttl: number;
  radius: number;
}

export interface ChestComponent {
  opened: boolean;
}

export interface ComponentRegistry {
  transform: TransformComponent;
  velocity: VelocityComponent;
  spriteVisual: SpriteVisualComponent;
  playerControlled: PlayerControlledComponent;
  collider: ColliderComponent;
  lightEmitter: LightEmitterComponent;
  interactable: InteractableComponent;
  health: HealthComponent;
  combatStats: CombatStatsComponent;
  enemyAI: EnemyAIComponent;
  projectile: ProjectileComponent;
  chest: ChestComponent;
}

export type ComponentName = keyof ComponentRegistry;
