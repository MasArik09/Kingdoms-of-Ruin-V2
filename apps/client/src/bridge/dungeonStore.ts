import { create } from 'zustand';

export type DungeonRunOutcome = 'active' | 'defeated';

interface DungeonStoreState {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  runLoot: Record<string, number>;
  enemiesRemaining: number;
  runOutcome: DungeonRunOutcome;
  lastLootNotice: string | null;
  initRun: (maxHp: number, maxStamina: number, enemiesRemaining: number) => void;
  syncVitals: (hp: number, maxHp: number, stamina: number, maxStamina: number) => void;
  addLoot: (drops: Record<string, number>, notice: string | null, enemyDefeated?: boolean) => void;
  setDefeated: () => void;
  resetDungeon: () => void;
}

export const useDungeonStore = create<DungeonStoreState>((set, get) => ({
  hp: 120,
  maxHp: 120,
  stamina: 100,
  maxStamina: 100,
  runLoot: {},
  enemiesRemaining: 0,
  runOutcome: 'active',
  lastLootNotice: null,

  initRun: (maxHp, maxStamina, enemiesRemaining) => {
    const safeHp = Math.max(1, Math.round(maxHp));
    const safeStam = Math.max(1, Math.round(maxStamina));
    set({
      hp: safeHp,
      maxHp: safeHp,
      stamina: safeStam,
      maxStamina: safeStam,
      runLoot: {},
      enemiesRemaining: Math.max(0, enemiesRemaining),
      runOutcome: 'active',
      lastLootNotice: null,
    });
  },

  syncVitals: (hp, maxHp, stamina, maxStamina) => {
    const qHp = Math.max(0, Math.round(hp));
    const qMaxHp = Math.max(1, Math.round(maxHp));
    const qStam = Math.max(0, Math.round(stamina));
    const qMaxStam = Math.max(1, Math.round(maxStamina));
    const state = get();
    if (
      state.hp === qHp &&
      state.maxHp === qMaxHp &&
      state.stamina === qStam &&
      state.maxStamina === qMaxStam
    ) {
      return;
    }
    set({ hp: qHp, maxHp: qMaxHp, stamina: qStam, maxStamina: qMaxStam });
  },

  addLoot: (drops, notice, enemyDefeated = false) => {
    const state = get();
    const nextLoot = { ...state.runLoot };
    let addedAny = false;
    for (const [itemId, qty] of Object.entries(drops)) {
      if (qty > 0) {
        nextLoot[itemId] = (nextLoot[itemId] ?? 0) + qty;
        addedAny = true;
      }
    }
    const nextEnemies = enemyDefeated ? Math.max(0, state.enemiesRemaining - 1) : state.enemiesRemaining;
    if (!addedAny && nextEnemies === state.enemiesRemaining && notice === null) {
      return;
    }
    set({
      runLoot: nextLoot,
      enemiesRemaining: nextEnemies,
      lastLootNotice: notice ?? state.lastLootNotice,
    });
  },

  setDefeated: () => {
    if (get().runOutcome === 'defeated') {
      return;
    }
    set({ hp: 0, runOutcome: 'defeated' });
  },

  resetDungeon: () => {
    set({
      hp: 120,
      maxHp: 120,
      stamina: 100,
      maxStamina: 100,
      runLoot: {},
      enemiesRemaining: 0,
      runOutcome: 'active',
      lastLootNotice: null,
    });
  },
}));
