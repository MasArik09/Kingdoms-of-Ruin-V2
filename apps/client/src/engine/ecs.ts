import type { ComponentName, ComponentRegistry } from './components';

export type EntityId = number;
export type EcsSystem = (world: World, dt: number) => void;

type ComponentStores = {
  [K in ComponentName]: Map<EntityId, ComponentRegistry[K]>;
};

export class World {
  private nextEntityId = 1;
  private readonly recycledIds: EntityId[] = [];
  private readonly aliveEntities = new Set<EntityId>();
  private readonly systems: EcsSystem[] = [];
  private readonly stores: ComponentStores = {
    transform: new Map(),
    velocity: new Map(),
    spriteVisual: new Map(),
    playerControlled: new Map(),
    collider: new Map(),
    lightEmitter: new Map(),
    interactable: new Map(),
    health: new Map(),
    combatStats: new Map(),
    enemyAI: new Map(),
    projectile: new Map(),
    chest: new Map(),
  };

  createEntity(): EntityId {
    const recycled = this.recycledIds.pop();
    const id = recycled !== undefined ? recycled : this.nextEntityId++;
    this.aliveEntities.add(id);
    return id;
  }

  destroyEntity(id: EntityId): void {
    if (!this.aliveEntities.delete(id)) {
      return;
    }
    this.stores.transform.delete(id);
    this.stores.velocity.delete(id);
    this.stores.spriteVisual.delete(id);
    this.stores.playerControlled.delete(id);
    this.stores.collider.delete(id);
    this.stores.lightEmitter.delete(id);
    this.stores.interactable.delete(id);
    this.stores.health.delete(id);
    this.stores.combatStats.delete(id);
    this.stores.enemyAI.delete(id);
    this.stores.projectile.delete(id);
    this.stores.chest.delete(id);
    this.recycledIds.push(id);
  }

  isAlive(id: EntityId): boolean {
    return this.aliveEntities.has(id);
  }

  setComponent<K extends ComponentName>(id: EntityId, name: K, data: ComponentRegistry[K]): void {
    if (!this.aliveEntities.has(id)) {
      return;
    }
    this.stores[name].set(id, data);
  }

  getComponent<K extends ComponentName>(id: EntityId, name: K): ComponentRegistry[K] | undefined {
    return this.stores[name].get(id);
  }

  hasComponent<K extends ComponentName>(id: EntityId, name: K): boolean {
    return this.stores[name].has(id);
  }

  removeComponent<K extends ComponentName>(id: EntityId, name: K): void {
    this.stores[name].delete(id);
  }

  query<K extends ComponentName>(...names: K[]): EntityId[] {
    if (names.length === 0) {
      return Array.from(this.aliveEntities);
    }

    const firstKey = names[0];
    if (firstKey === undefined) {
      return [];
    }

    let smallestStore: Map<EntityId, unknown> = this.stores[firstKey];
    for (let i = 1; i < names.length; i++) {
      const key = names[i];
      if (key === undefined) {
        continue;
      }
      const candidate = this.stores[key];
      if (candidate.size < smallestStore.size) {
        smallestStore = candidate;
      }
    }

    const matches: EntityId[] = [];
    for (const id of smallestStore.keys()) {
      if (!this.aliveEntities.has(id)) {
        continue;
      }
      let hasAll = true;
      for (let i = 0; i < names.length; i++) {
        const key = names[i];
        if (key === undefined || !this.stores[key].has(id)) {
          hasAll = false;
          break;
        }
      }
      if (hasAll) {
        matches.push(id);
      }
    }

    return matches;
  }

  addSystem(system: EcsSystem): void {
    this.systems.push(system);
  }

  step(dt: number): void {
    for (let i = 0; i < this.systems.length; i++) {
      const system = this.systems[i];
      if (system !== undefined) {
        system(this, dt);
      }
    }
  }

  clear(): void {
    this.aliveEntities.clear();
    this.recycledIds.length = 0;
    this.stores.transform.clear();
    this.stores.velocity.clear();
    this.stores.spriteVisual.clear();
    this.stores.playerControlled.clear();
    this.stores.collider.clear();
    this.stores.lightEmitter.clear();
    this.stores.interactable.clear();
    this.stores.health.clear();
    this.stores.combatStats.clear();
    this.stores.enemyAI.clear();
    this.stores.projectile.clear();
    this.stores.chest.clear();
    this.nextEntityId = 1;
  }
}
