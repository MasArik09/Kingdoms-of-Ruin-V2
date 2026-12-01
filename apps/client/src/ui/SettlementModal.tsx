import { useEffect, useMemo } from 'react';
import sharedBuildings from '@shared/buildings.json';
import sharedItems from '@shared/items.json';
import { useCharacterStore } from '../bridge/characterStore';

type ResourceMap = Record<string, number | undefined>;
type EffectsMap = Record<string, boolean | number | undefined>;

interface BuildingLevelDef { level: number; cost: ResourceMap; effects: EffectsMap; }
interface BuildingDef { id: string; name: string; maxLevel: number; description: string; levels: BuildingLevelDef[]; }
interface ItemDef {
  id: string;
  name: string;
  category: string;
  description: string;
  stats?: Record<string, number | undefined>;
  recipe?: { stationId: string; stationLevel: number; outputQty: number; ingredients: ResourceMap; };
}

const BUILDINGS = sharedBuildings.buildings as unknown as BuildingDef[];
const ITEMS = sharedItems.items as unknown as ItemDef[];
const BUILDING_BY_ID = new Map(BUILDINGS.map((b) => [b.id, b]));
const ITEM_NAME_BY_ID = new Map(ITEMS.map((item) => [item.id, item.name]));
const WORKBENCH_RECIPES = ITEMS.filter((item): item is ItemDef & { recipe: NonNullable<ItemDef['recipe']> } => item.recipe?.stationId === 'workbench');

const EFFECT_LABELS: ReadonlyArray<readonly [string, (val: boolean | number) => string]> = [
  ['timberPerRun', (v) => `+${v} Timber / run`],
  ['ashenHerbPerRun', (v) => `+${v} Ashen Herb / run`],
  ['maxHpBonus', (v) => `+${v} Max HP`],
  ['opensDungeonPortal', () => 'Opens Shattered Crypt Portal'],
  ['restoresVitals', () => 'Restores Vitals in Outpost'],
  ['enablesCrafting', () => 'Unlocks Equipment & Salve Crafting'],
  ['enablesStorage', () => 'Reinforced Stash Access'],
];

function formatEffects(effects: EffectsMap): string[] {
  const lines: string[] = [];
  for (const [key, formatter] of EFFECT_LABELS) {
    const val = effects[key];
    if (val !== undefined && val !== false) lines.push(formatter(val));
  }
  return lines;
}

function hasResources(cost: ResourceMap, counts: Map<string, number>): boolean {
  for (const [id, need] of Object.entries(cost)) {
    if (need !== undefined && (counts.get(id) ?? 0) < need) return false;
  }
  return true;
}

function CostBadges({ cost, counts }: { cost: ResourceMap; counts: Map<string, number> }) {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {Object.entries(cost).map(([itemId, need]) => {
        if (need === undefined) return null;
        const have = counts.get(itemId) ?? 0;
        const enough = have >= need;
        return (
          <span
            key={itemId}
            className={`rounded-sm border px-2 py-0.5 font-mono text-[11px] tabular-nums ${
              enough ? 'border-[#263042] bg-[#0B0E14]/80 text-[#E8E6DF]' : 'border-[#DC2626]/70 bg-[#0B0E14]/90 text-[#DC2626]'
            }`}
          >
            {ITEM_NAME_BY_ID.get(itemId) ?? itemId}: {have}/{need}
          </span>
        );
      })}
    </div>
  );
}

export function SettlementModal() {
  const selectedPlotId = useCharacterStore((s) => s.selectedPlotId);
  const settlementState = useCharacterStore((s) => s.settlementState);
  const inventoryItems = useCharacterStore((s) => s.inventoryItems);
  const isMutating = useCharacterStore((s) => s.isMutating);
  const mutationError = useCharacterStore((s) => s.mutationError);
  const closePlotModal = useCharacterStore((s) => s.closePlotModal);
  const enterDungeon = useCharacterStore((s) => s.enterDungeon);
  const buildStructure = useCharacterStore((s) => s.buildStructure);
  const upgradeStructure = useCharacterStore((s) => s.upgradeStructure);
  const craftItem = useCharacterStore((s) => s.craftItem);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closePlotModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closePlotModal]);

  const inventoryCounts = useMemo(
    () => new Map(inventoryItems.map((item) => [item.itemDefId, item.quantity])),
    [inventoryItems],
  );

  if (selectedPlotId === null) return null;
  const placed = settlementState?.buildings.find((b) => b.plotId === selectedPlotId);
  const buildingDef = placed !== undefined ? BUILDING_BY_ID.get(placed.buildingId) : undefined;
  const currentLevelDef = placed !== undefined && buildingDef !== undefined ? buildingDef.levels[placed.level - 1] : undefined;
  const nextLevelDef = placed !== undefined && buildingDef !== undefined ? buildingDef.levels[placed.level] : undefined;
  const isMaxLevel = placed !== undefined && buildingDef !== undefined && placed.level >= buildingDef.maxLevel;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settlement Construction and Crafting"
      onClick={(e) => { if (e.target === e.currentTarget) closePlotModal(); }}
      className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#0B0E14]/80 p-4 backdrop-blur-xs"
    >
      <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-sm border border-[#263042] bg-[#141923] p-5 shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-[#263042] pb-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#8C96A8]">
              Sanctuary Outpost • {selectedPlotId.replace('plot_', 'Plot ')}
            </p>
            <h2 className="mt-1 font-display text-lg font-semibold tracking-wider text-[#E6A145]">
              {buildingDef !== undefined ? buildingDef.name : 'Unclaimed Courtyard Plot'}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {placed !== undefined && buildingDef !== undefined && (
              <span className="rounded-sm border border-[#E6A145]/50 bg-[#0B0E14]/80 px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-[#E6A145]">
                LV {placed.level} / {buildingDef.maxLevel}
              </span>
            )}
            <button type="button" onClick={closePlotModal} className="cursor-pointer rounded-sm border border-[#263042] bg-[#0B0E14]/85 px-2.5 py-1 font-mono text-xs text-[#8C96A8] transition-colors hover:border-[#E6A145] hover:text-[#E8E6DF]">
              Close [Esc]
            </button>
          </div>
        </header>

        {mutationError !== null && (
          <div role="alert" className="mt-3 rounded-sm border border-[#DC2626] bg-[#0B0E14]/90 px-3 py-2 font-mono text-xs text-[#DC2626]">
            {mutationError}
          </div>
        )}

        {placed === undefined || buildingDef === undefined ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {BUILDINGS.map((def) => {
              const lv1 = def.levels[0];
              if (lv1 === undefined) return null;
              const canBuild = !isMutating && hasResources(lv1.cost, inventoryCounts);
              return (
                <article key={def.id} className="flex flex-col justify-between rounded-sm border border-[#263042] bg-[#0B0E14]/75 p-3.5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold tracking-wide text-[#E8E6DF]">{def.name}</h3>
                      <span className="font-mono text-[10px] text-[#8C96A8]">MAX LV {def.maxLevel}</span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#8C96A8]">{def.description}</p>
                    <p className="mt-2 font-mono text-[10px] text-[#E6A145]">{formatEffects(lv1.effects).join(' • ')}</p>
                    <CostBadges cost={lv1.cost} counts={inventoryCounts} />
                  </div>
                  <button type="button" disabled={!canBuild} onClick={() => { void buildStructure(selectedPlotId, def.id); }} className="mt-3 w-full cursor-pointer rounded-sm bg-[#E6A145] px-3 py-1.5 font-display text-xs font-semibold tracking-wider text-[#0B0E14] transition-colors hover:bg-[#C99A5B] disabled:cursor-not-allowed disabled:bg-[#263042] disabled:text-[#8C96A8]">
                    {isMutating ? 'CONSTRUCTING...' : `BUILD ${def.name.toUpperCase()}`}
                  </button>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <section className="rounded-sm border border-[#263042] bg-[#0B0E14]/70 p-3.5">
              <p className="text-xs leading-relaxed text-[#E8E6DF]">{buildingDef.description}</p>
              {currentLevelDef !== undefined && (
                <p className="mt-2 font-mono text-[11px] text-[#3FA37C]">
                  Active Bonus: {formatEffects(currentLevelDef.effects).join(' • ')}
                </p>
              )}
              {placed.buildingId === 'rift_gate' && (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[#4CE0D2]/40 bg-[#141923] px-3 py-2">
                  <div>
                    <span className="font-mono text-xs text-[#4CE0D2]">Rift Portal Stabilized • Vitals Restored</span>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#8C96A8]">Tier {placed.level}</p>
                  </div>
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => enterDungeon()}
                    className="cursor-pointer rounded-sm bg-[#4CE0D2] px-3 py-1.5 font-display text-xs font-semibold tracking-wider text-[#0B0E14] transition-colors hover:bg-[#E6A145] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    ENTER SHATTERED CRYPT
                  </button>
                </div>
              )}
            </section>

            <section className="rounded-sm border border-[#263042] bg-[#0B0E14]/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-mono text-xs uppercase tracking-wider text-[#8C96A8]">Structure Upgrade</h3>
                {isMaxLevel ? (
                  <span className="rounded-sm border border-[#E6A145]/60 bg-[#141923] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#E6A145]">Max Level</span>
                ) : (
                  <span className="font-mono text-[11px] text-[#E6A145]">Next: Level {placed.level + 1}</span>
                )}
              </div>
              {!isMaxLevel && nextLevelDef !== undefined && (
                <>
                  <p className="mt-1.5 font-mono text-[11px] text-[#8C96A8]">Upgrade Effect: {formatEffects(nextLevelDef.effects).join(' • ')}</p>
                  <CostBadges cost={nextLevelDef.cost} counts={inventoryCounts} />
                  <button type="button" disabled={isMutating || !hasResources(nextLevelDef.cost, inventoryCounts)} onClick={() => { void upgradeStructure(selectedPlotId); }} className="mt-3 cursor-pointer rounded-sm bg-[#E6A145] px-4 py-1.5 font-display text-xs font-semibold tracking-wider text-[#0B0E14] transition-colors hover:bg-[#C99A5B] disabled:cursor-not-allowed disabled:bg-[#263042] disabled:text-[#8C96A8]">
                    {isMutating ? 'UPGRADING...' : `UPGRADE TO LV ${placed.level + 1}`}
                  </button>
                </>
              )}
            </section>

            {placed.buildingId === 'workbench' && (
              <section className="rounded-sm border border-[#263042] bg-[#0B0E14]/70 p-3.5">
                <h3 className="font-mono text-xs uppercase tracking-wider text-[#E6A145]">Workbench Crafting</h3>
                <div className="mt-2.5 space-y-2.5">
                  {WORKBENCH_RECIPES.map((item) => {
                    const hasStation = placed.level >= item.recipe.stationLevel;
                    const canCraft = !isMutating && hasStation && hasResources(item.recipe.ingredients, inventoryCounts);
                    return (
                      <div key={item.id} className="flex flex-col justify-between gap-3 rounded-sm border border-[#263042] bg-[#141923]/80 p-3 sm:flex-row sm:items-center">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-display text-sm font-semibold text-[#E8E6DF]">{item.name}</span>
                            <span className="rounded-sm border border-[#263042] px-1.5 py-0.5 font-mono text-[9px] uppercase text-[#8C96A8]">{item.category}</span>
                            <span className={`font-mono text-[10px] ${hasStation ? 'text-[#3FA37C]' : 'text-[#DC2626]'}`}>Workbench Lv {item.recipe.stationLevel}</span>
                          </div>
                          <p className="mt-1 text-xs text-[#8C96A8]">{item.description}</p>
                          <CostBadges cost={item.recipe.ingredients} counts={inventoryCounts} />
                        </div>
                        <button type="button" disabled={!canCraft} onClick={() => { void craftItem(item.id); }} className="shrink-0 cursor-pointer rounded-sm bg-[#E6A145] px-4 py-2 font-display text-xs font-semibold tracking-wider text-[#0B0E14] transition-colors hover:bg-[#C99A5B] disabled:cursor-not-allowed disabled:bg-[#263042] disabled:text-[#8C96A8]">
                          {isMutating ? 'CRAFTING...' : 'CRAFT'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
