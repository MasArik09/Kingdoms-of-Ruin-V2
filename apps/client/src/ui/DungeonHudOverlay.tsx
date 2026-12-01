import sharedItems from '@shared/items.json';
import { useCharacterStore } from '../bridge/characterStore';
import { useDungeonStore } from '../bridge/dungeonStore';

const ITEM_NAMES = new Map(sharedItems.items.map((item) => [item.id, item.name]));

export function DungeonHudOverlay() {
  const hp = useDungeonStore((s) => s.hp);
  const maxHp = useDungeonStore((s) => s.maxHp);
  const stamina = useDungeonStore((s) => s.stamina);
  const maxStamina = useDungeonStore((s) => s.maxStamina);
  const runLoot = useDungeonStore((s) => s.runLoot);
  const enemiesRemaining = useDungeonStore((s) => s.enemiesRemaining);
  const runOutcome = useDungeonStore((s) => s.runOutcome);
  const lastLootNotice = useDungeonStore((s) => s.lastLootNotice);
  const returnToSettlement = useCharacterStore((s) => s.returnToSettlement);

  const hpPct = Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));
  const stamPct = Math.max(0, Math.min(100, (stamina / Math.max(1, maxStamina)) * 100));
  const lootEntries = Object.entries(runLoot);

  return (
    <>
      <section
        aria-label="Dungeon Combat Vitals and Run Satchel"
        className="pointer-events-auto fixed bottom-4 left-4 z-10 w-80 rounded-sm border border-[#263042] bg-[#141923]/92 p-3.5 backdrop-blur-md"
      >
        <div className="flex items-center justify-between border-b border-[#263042] pb-2">
          <span className="font-display text-xs font-semibold tracking-wider text-[#E6A145]">
            CRYPT DELVE
          </span>
          <span className="font-mono text-[11px] tabular-nums text-[#8C96A8]">
            Hostiles: <strong className="text-[#E8E6DF]">{enemiesRemaining}</strong>
          </span>
        </div>

        <div className="mt-2.5 space-y-2">
          <div>
            <div className="flex justify-between font-mono text-[11px] tabular-nums">
              <span className="text-[#8C96A8]">HP</span>
              <span className="text-[#E8E6DF]">{hp} / {maxHp}</span>
            </div>
            <div className="mt-1 h-2 w-full overflow-hidden rounded-sm border border-[#263042] bg-[#0B0E14]">
              <div className="h-full bg-[#B8333E] transition-[width] duration-75" style={{ width: `${hpPct}%` }} />
            </div>
          </div>

          <div>
            <div className="flex justify-between font-mono text-[11px] tabular-nums">
              <span className="text-[#8C96A8]">STAMINA</span>
              <span className="text-[#E8E6DF]">{stamina} / {maxStamina}</span>
            </div>
            <div className="mt-1 h-2 w-full overflow-hidden rounded-sm border border-[#263042] bg-[#0B0E14]">
              <div className="h-full bg-[#3FA37C] transition-[width] duration-75" style={{ width: `${stamPct}%` }} />
            </div>
          </div>
        </div>

        <div className="mt-3 border-t border-[#263042] pt-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#8C96A8]">Run Satchel</span>
            <span className="font-mono text-[10px] tabular-nums text-[#8C96A8]">{lootEntries.length} types</span>
          </div>
          {lootEntries.length === 0 ? (
            <p className="mt-1 font-mono text-[11px] text-[#8C96A8]">No loot gathered yet.</p>
          ) : (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {lootEntries.map(([itemId, qty]) => (
                <span key={itemId} className="rounded-sm border border-[#263042] bg-[#0B0E14]/85 px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#E8E6DF]">
                  {ITEM_NAMES.get(itemId) ?? itemId} <span className="text-[#E6A145]">×{qty}</span>
                </span>
              ))}
            </div>
          )}
          {lastLootNotice !== null && (
            <p className="mt-2 truncate font-mono text-[10px] text-[#4CE0D2]" title={lastLootNotice}>
              {lastLootNotice}
            </p>
          )}
        </div>

        <p className="mt-2.5 border-t border-[#263042] pt-2 font-mono text-[10px] text-[#8C96A8]">
          [J / LMB] Strike • [Space / Shift] Dash • [E] Interact
        </p>
      </section>

      {runOutcome === 'defeated' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Run Defeated"
          className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#0B0E14]/85 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-sm border border-[#DC2626] bg-[#141923] p-6 text-center shadow-2xl">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#DC2626]">Shattered Crypt</p>
            <h2 className="mt-1 font-display text-xl font-semibold tracking-wider text-[#E8E6DF]">
              FALLEN IN THE CRYPT
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#8C96A8]">
              The crypt claims your strength. Return to the Sanctuary Outpost to recover at the Rift Gate.
            </p>
            {lootEntries.length > 0 && (
              <div className="mt-3 flex flex-wrap justify-center gap-1.5 rounded-sm border border-[#263042] bg-[#0B0E14]/80 p-2.5">
                {lootEntries.map(([itemId, qty]) => (
                  <span key={itemId} className="font-mono text-[11px] text-[#E6A145]">
                    {ITEM_NAMES.get(itemId) ?? itemId} ×{qty}
                  </span>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={returnToSettlement}
              className="mt-4 w-full cursor-pointer rounded-sm bg-[#E6A145] px-4 py-2 font-display text-xs font-semibold tracking-wider text-[#0B0E14] transition-colors hover:bg-[#C99A5B]"
            >
              RETURN TO SETTLEMENT
            </button>
          </div>
        </div>
      )}
    </>
  );
}
