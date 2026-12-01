import { create } from 'zustand';
import sharedItems from '@shared/items.json';
import {
  type ApiCharacterDTO,
  type ApiInventoryItemDTO,
  type ApiSettlementStateDTO,
  getCharacterProfile,
  postBuildStructure,
  postCraftItem,
  postUpgradeStructure,
} from './apiClient';

export interface InventoryItemView {
  id: string;
  itemDefId: string;
  name: string;
  category: string;
  description: string;
  quantity: number;
}

interface ItemDefinitionMeta {
  id: string;
  name: string;
  category: string;
  description: string;
}

export type ZoneId = 'settlement' | 'dungeon';

interface CharacterStoreState {
  character: ApiCharacterDTO | null;
  inventoryItems: InventoryItemView[];
  settlementState: ApiSettlementStateDTO | null;
  activeZone: ZoneId;
  activeDungeonSeed: number | null;
  hoveredPlotId: string | null;
  selectedPlotId: string | null;
  isLoading: boolean;
  isMutating: boolean;
  error: string | null;
  mutationError: string | null;
  fetchCharacter: () => Promise<void>;
  setHoveredPlotId: (plotId: string | null) => void;
  openPlotModal: (plotId: string) => void;
  closePlotModal: () => void;
  clearMutationError: () => void;
  enterDungeon: (seed?: number) => void;
  returnToSettlement: () => void;
  buildStructure: (plotId: string, buildingId: string) => Promise<void>;
  upgradeStructure: (plotId: string) => Promise<void>;
  craftItem: (itemId: string) => Promise<void>;
  reset: () => void;
}

const itemCatalogMap = new Map<string, ItemDefinitionMeta>(
  sharedItems.items.map((item) => [
    item.id,
    {
      id: item.id,
      name: item.name,
      category: item.category,
      description: item.description,
    },
  ]),
);

function mapInventoryItem(item: ApiInventoryItemDTO): InventoryItemView {
  const meta = itemCatalogMap.get(item.itemDefId);
  return {
    id: item.id,
    itemDefId: item.itemDefId,
    name: meta?.name ?? item.itemDefId,
    category: meta?.category ?? 'unknown',
    description: meta?.description ?? '',
    quantity: item.quantity,
  };
}

export const useCharacterStore = create<CharacterStoreState>((set, get) => {
  const runMutation = async (task: () => Promise<void>): Promise<void> => {
    if (get().isMutating) {
      return;
    }
    set({ isMutating: true, mutationError: null });
    try {
      await task();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Settlement operation failed.';
      set({ isMutating: false, mutationError: message });
    }
  };

  return {
    character: null,
    inventoryItems: [],
    settlementState: null,
    activeZone: 'settlement',
    activeDungeonSeed: null,
    hoveredPlotId: null,
    selectedPlotId: null,
    isLoading: false,
    isMutating: false,
    error: null,
    mutationError: null,

    fetchCharacter: async () => {
      set({ isLoading: true, error: null });
      try {
        const profile = await getCharacterProfile();
        set({
          character: profile.character,
          inventoryItems: profile.inventoryItems.map(mapInventoryItem),
          settlementState: profile.settlementState,
          isLoading: false,
          error: null,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Unable to load character profile.';
        set({
          isLoading: false,
          error: message,
        });
        throw err;
      }
    },

    setHoveredPlotId: (plotId) => {
      if (get().hoveredPlotId !== plotId) {
        set({ hoveredPlotId: plotId });
      }
    },

    openPlotModal: (plotId) => {
      const state = get();
      if (state.character === null || state.selectedPlotId !== null) {
        return;
      }
      set({ selectedPlotId: plotId, mutationError: null });
    },

    closePlotModal: () => {
      set({ selectedPlotId: null, mutationError: null });
    },

    clearMutationError: () => {
      set({ mutationError: null });
    },

    enterDungeon: (seed) => {
      const resolvedSeed = (seed ?? (Math.floor(Math.random() * 0x7fffffff) + 1)) >>> 0;
      set({
        activeZone: 'dungeon',
        activeDungeonSeed: resolvedSeed,
        selectedPlotId: null,
        hoveredPlotId: null,
        mutationError: null,
      });
    },

    returnToSettlement: () => {
      set({
        activeZone: 'settlement',
        activeDungeonSeed: null,
        selectedPlotId: null,
        hoveredPlotId: null,
        mutationError: null,
      });
    },

    buildStructure: async (plotId, buildingId) => {
      await runMutation(async () => {
        const res = await postBuildStructure(plotId, buildingId);
        set({
          settlementState: res.settlementState,
          inventoryItems: res.inventoryItems.map(mapInventoryItem),
          isMutating: false,
          mutationError: null,
        });
      });
    },

    upgradeStructure: async (plotId) => {
      await runMutation(async () => {
        const res = await postUpgradeStructure(plotId);
        set({
          settlementState: res.settlementState,
          inventoryItems: res.inventoryItems.map(mapInventoryItem),
          isMutating: false,
          mutationError: null,
        });
      });
    },

    craftItem: async (itemId) => {
      await runMutation(async () => {
        const res = await postCraftItem(itemId);
        set({
          inventoryItems: res.inventoryItems.map(mapInventoryItem),
          isMutating: false,
          mutationError: null,
        });
      });
    },

    reset: () => {
      set({
        character: null,
        inventoryItems: [],
        settlementState: null,
        activeZone: 'settlement',
        activeDungeonSeed: null,
        hoveredPlotId: null,
        selectedPlotId: null,
        isLoading: false,
        isMutating: false,
        error: null,
        mutationError: null,
      });
    },
  };
});
