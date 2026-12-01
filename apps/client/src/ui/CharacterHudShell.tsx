import sharedBuildings from '@shared/buildings.json';
import { useAuthStore } from '../bridge/authStore';
import { useCharacterStore } from '../bridge/characterStore';
import { DungeonHudOverlay } from './DungeonHudOverlay';
import { SettlementModal } from './SettlementModal';

const BUILDING_NAMES = new Map(sharedBuildings.buildings.map((b) => [b.id, b.name]));

function getCategoryStyle(category: string): string {
  switch (category) {
    case 'weapon':
      return 'border-[#E6A145]/45 text-[#E6A145]';
    case 'armor':
      return 'border-[#4CE0D2]/40 text-[#4CE0D2]';
    case 'consumable':
      return 'border-[#3FA37C]/45 text-[#3FA37C]';
    default:
      return 'border-[#263042] text-[#8C96A8]';
  }
}

export function CharacterHudShell() {
  const character = useCharacterStore((s) => s.character);
  const inventoryItems = useCharacterStore((s) => s.inventoryItems);
  const settlementState = useCharacterStore((s) => s.settlementState);
  const activeZone = useCharacterStore((s) => s.activeZone);
  const activeDungeonSeed = useCharacterStore((s) => s.activeDungeonSeed);
  const hoveredPlotId = useCharacterStore((s) => s.hoveredPlotId);
  const selectedPlotId = useCharacterStore((s) => s.selectedPlotId);
  const isLoading = useCharacterStore((s) => s.isLoading);
  const charError = useCharacterStore((s) => s.error);

  const isSubmitting = useAuthStore((s) => s.isSubmitting);
  const logout = useAuthStore((s) => s.logout);

  const hoveredBuilding =
    hoveredPlotId !== null ? settlementState?.buildings.find((b) => b.plotId === hoveredPlotId) : undefined;
  const interactLabel =
    hoveredPlotId === 'dungeon_exit'
      ? 'Return to Settlement'
      : hoveredPlotId === 'dungeon_chest'
        ? 'Open Reliquary'
        : hoveredBuilding !== undefined
          ? `${BUILDING_NAMES.get(hoveredBuilding.buildingId) ?? hoveredBuilding.buildingId} (Lv ${hoveredBuilding.level})`
          : hoveredPlotId !== null
            ? `Build on ${hoveredPlotId.replace('plot_', 'Plot ')}`
            : '';

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4">
      <div className="flex items-start justify-between gap-4">
        <section
          aria-label="Character Badge and Starter Inventory"
          className="pointer-events-auto w-80 rounded-sm border border-[#263042] bg-[#141923]/90 p-3.5 backdrop-blur-md"
        >
          <div className="flex items-center justify-between border-b border-[#263042] pb-2">
            <div>
              <h2 className="font-display text-sm font-semibold tracking-wider text-[#E8E6DF]">
                {character?.name ?? 'Loading Survivor...'}
              </h2>
              <p className="font-mono text-[11px] tabular-nums text-[#8C96A8]">
                XP {character?.xp ?? 0}
              </p>
            </div>
            <span className="rounded-sm border border-[#E6A145]/50 bg-[#0B0E14]/80 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-[#E6A145]">
              LV {character?.level ?? 1}
            </span>
          </div>

          <dl className="mt-2.5 grid grid-cols-3 gap-2 text-center font-mono text-xs tabular-nums">
            <div className="rounded-sm border border-[#263042] bg-[#0B0E14]/70 py-1.5">
              <dt className="text-[10px] text-[#8C96A8]">VIT</dt>
              <dd className="font-semibold text-[#E8E6DF]">{character?.stats.vitality ?? '—'}</dd>
            </div>
            <div className="rounded-sm border border-[#263042] bg-[#0B0E14]/70 py-1.5">
              <dt className="text-[10px] text-[#8C96A8]">STR</dt>
              <dd className="font-semibold text-[#E8E6DF]">{character?.stats.strength ?? '—'}</dd>
            </div>
            <div className="rounded-sm border border-[#263042] bg-[#0B0E14]/70 py-1.5">
              <dt className="text-[10px] text-[#8C96A8]">AGI</dt>
              <dd className="font-semibold text-[#E8E6DF]">{character?.stats.agility ?? '—'}</dd>
            </div>
          </dl>

          <div className="mt-3 border-t border-[#263042] pt-2.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#8C96A8]">
                Starter Inventory
              </span>
              <span className="font-mono text-[10px] tabular-nums text-[#8C96A8]">
                {inventoryItems.length} slots
              </span>
            </div>

            {charError !== null ? (
              <p className="mt-2 rounded-sm border border-[#DC2626] bg-[#0B0E14]/85 px-2 py-1.5 font-mono text-[11px] text-[#DC2626]">
                {charError}
              </p>
            ) : isLoading && inventoryItems.length === 0 ? (
              <p className="mt-2 font-mono text-[11px] text-[#8C96A8]">Loading stash...</p>
            ) : inventoryItems.length === 0 ? (
              <p className="mt-2 font-mono text-[11px] text-[#8C96A8]">Inventory empty.</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {inventoryItems.map((item) => (
                  <li
                    key={item.id}
                    title={item.description}
                    className="flex items-center justify-between rounded-sm border border-[#263042] bg-[#0B0E14]/75 px-2.5 py-1.5"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-sm border px-1.5 py-0.5 font-mono text-[9px] uppercase ${getCategoryStyle(item.category)}`}
                      >
                        {item.category}
                      </span>
                      <span className="text-xs font-medium text-[#E8E6DF]">{item.name}</span>
                    </div>
                    <span className="font-mono text-xs font-semibold tabular-nums text-[#E6A145]">
                      ×{item.quantity}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <aside
          aria-label="Session Controls"
          className="pointer-events-auto flex items-center gap-3 rounded-sm border border-[#263042] bg-[#141923]/90 px-3.5 py-2 backdrop-blur-md"
        >
          <div className="text-right">
            <p className={`font-display text-xs tracking-wider ${activeZone === 'dungeon' ? 'text-[#4CE0D2]' : 'text-[#E6A145]'}`}>
              {activeZone === 'dungeon' ? 'SHATTERED CRYPT' : 'SANCTUARY OUTPOST'}
            </p>
            <p className="font-mono text-[10px] text-[#8C96A8]">
              {activeZone === 'dungeon' && activeDungeonSeed !== null ? `Seed #${activeDungeonSeed}` : 'Cloud Save Active'}
            </p>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => {
              void logout();
            }}
            className="cursor-pointer rounded-sm border border-[#263042] bg-[#0B0E14]/85 px-3 py-1.5 font-mono text-xs text-[#E8E6DF] transition-colors hover:border-[#E6A145] hover:text-[#E6A145] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? 'Signing Out...' : 'Sign Out'}
          </button>
        </aside>
      </div>

      {hoveredPlotId !== null && selectedPlotId === null && (
        <div className="flex justify-center pb-3">
          <div className="flex items-center gap-2 rounded-sm border border-[#263042] bg-[#141923]/92 px-3.5 py-1.5 backdrop-blur-md">
            <kbd className="rounded-sm border border-[#E6A145]/60 bg-[#0B0E14] px-1.5 py-0.5 font-mono text-xs font-semibold text-[#E6A145]">
              E
            </kbd>
            <span className="font-mono text-xs tracking-wide text-[#E8E6DF]">
              Interact • {interactLabel}
            </span>
          </div>
        </div>
      )}

      {activeZone === 'dungeon' && <DungeonHudOverlay />}
      {selectedPlotId !== null && <SettlementModal />}
    </div>
  );
}
