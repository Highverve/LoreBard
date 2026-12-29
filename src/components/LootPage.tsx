import { Plus, RotateCcw } from "lucide-react";
import type { Loot, LootTable, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { FINER, FRESH, LEANS, OTHER, worldLoot } from "../lib/loot";
import { THREATS } from "../lib/monsters";
import { ConfirmButton, DeleteIcon } from "./form";
import { NumberField } from "./NumberField";

const FRESH_LABELS: Record<Loot["fresh"], string> = { never: "Never", rarely: "Rarely", sometimes: "Sometimes", often: "Often" };

/** From and to. The other end gives way, so the first never passes the second. */
function Range({ label, value, max, onChange }: { label: string; value: [number, number]; max: number; onChange: (v: [number, number]) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-muted">
      {label}
      <NumberField integer min={0} max={max} className="field w-16 px-2 py-1 text-center" aria-label={`${label}, from`} value={value[0]} onChange={(n) => onChange([n, Math.max(n, value[1])])} />
      –
      <NumberField integer min={0} max={max} className="field w-16 px-2 py-1 text-center" aria-label={`${label}, to`} value={value[1]} onChange={(n) => onChange([Math.min(n, value[0]), n])} />
    </label>
  );
}

/** The Loot page of the Items tab: how much turns up in a world's containers, on its creatures and with its merchants. */
export function LootPage({ world }: { world: World }) {
  const saveWorld = useStore((s) => s.saveWorld);
  const loot = worldLoot(world);
  const change = (p: Partial<Loot> | undefined) => {
    const w = useStore.getState().worlds[world.id];
    if (w) saveWorld({ ...w, loot: p && { ...w.loot, ...p }, updatedAt: Date.now() });
  };
  const update = (id: string, p: Partial<LootTable>) => change({ tables: loot.tables.map((t) => (t.id === id ? { ...t, ...p } : t)) });
  const card = "rounded-2xl border border-white/5 bg-ink-950/30 px-4 py-3";
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="label">Containers</h2>
        {loot.tables.map((t) => (
          <div key={t.id} className={`space-y-2.5 ${card}`}>
            <div className="flex items-center gap-2">
              <input className="field w-44 shrink-0" aria-label="Name" value={t.name} onChange={(e) => update(t.id, { name: e.target.value })} />
              {t.id === OTHER ? (
                <span className="flex-1" />
              ) : (
                <input className="field min-w-0 flex-1" aria-label="Containers" title="Containers with one of these words in their name" placeholder="chest, crate, locker" value={t.words} onChange={(e) => update(t.id, { words: e.target.value })} />
              )}
              {t.id !== OTHER && <DeleteIcon onConfirm={() => change({ tables: loot.tables.filter((x) => x.id !== t.id) })} />}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <Range label="Items" max={12} value={t.items} onChange={(items) => update(t.id, { items })} />
              <Range label="Coins" max={9999} value={t.coins} onChange={(coins) => update(t.id, { coins })} />
              <select className="field w-28 px-2 py-1 text-xs" aria-label="Quality" title="Chance of better than common" value={t.finer} onChange={(e) => update(t.id, { finer: Number(e.target.value) })}>
                {FINER.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
              <div className="flex flex-wrap gap-1.5">
                {LEANS.map((k) => {
                  const on = !!t.kinds?.includes(k);
                  const next = on ? t.kinds!.filter((x) => x !== k) : [...(t.kinds ?? []), k];
                  return (
                    <button key={k} aria-pressed={on} title={on ? "Mostly this" : undefined} onClick={() => update(t.id, { kinds: next.length ? next : undefined })} className={`rounded-full border px-2.5 py-1 text-xs capitalize transition ${on ? "border-ember/50 bg-ember/10 text-parchment" : "border-white/8 text-muted hover:text-parchment"}`}>
                      {k}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ))}
        <button
          className="btn-ghost"
          onClick={() => {
            const made: LootTable = { id: newId(), name: "New table", words: "", items: [1, 2], coins: [0, 10], finer: 1 };
            // Before the last one, which is for what fits nowhere else.
            change({ tables: [...loot.tables.filter((t) => t.id !== OTHER), made, ...loot.tables.filter((t) => t.id === OTHER)] });
          }}
        >
          <Plus size={14} /> Table
        </button>
      </section>

      <section className="space-y-2">
        <h2 className="label">Creatures</h2>
        <div className={`grid grid-cols-[1fr_auto_auto] items-center gap-x-4 gap-y-2 ${card}`}>
          <span />
          <span className="text-center text-xs text-muted">Items</span>
          <span className="text-center text-xs text-muted">Coins</span>
          {THREATS.map((t) => {
            const now = loot.creatures[t.key];
            const set = (p: Partial<typeof now>) => change({ creatures: { ...loot.creatures, [t.key]: { ...now, ...p } } });
            return (
              <div key={t.key} className="contents">
                <span className={`text-sm ${t.text}`}>{t.label}</span>
                <NumberField min={0} max={12} step={0.1} className="field w-20 px-2 py-1 text-center" aria-label={`${t.label}: items`} title="On average" value={now.items} onChange={(items) => set({ items })} />
                <NumberField integer min={0} max={9999} className="field w-20 px-2 py-1 text-center" aria-label={`${t.label}: coins`} title="On average, at level 1" value={now.coins} onChange={(coins) => set({ coins })} />
              </div>
            );
          })}
        </div>
      </section>

      <section className={`flex flex-wrap items-center gap-x-8 gap-y-3 ${card}`}>
        <label className="flex items-center gap-2 text-sm">
          Merchant wares
          <NumberField integer min={0} max={40} className="field w-20 px-2 py-1 text-center" value={loot.wares} onChange={(wares) => change({ wares })} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          New items
          <select className="field w-32 px-2 py-1" title="How often something found is newly made up. It joins this world's items." value={loot.fresh} onChange={(e) => change({ fresh: e.target.value as Loot["fresh"] })}>
            {(Object.keys(FRESH) as Loot["fresh"][]).map((k) => (
              <option key={k} value={k}>
                {FRESH_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        {world.loot && (
          <span className="ml-auto">
            <ConfirmButton onConfirm={() => change(undefined)} confirmLabel="Click again to reset">
              <RotateCcw size={13} /> Reset
            </ConfirmButton>
          </span>
        )}
      </section>
    </div>
  );
}
