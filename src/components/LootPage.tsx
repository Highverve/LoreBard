import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Plus, RotateCcw, X } from "lucide-react";
import type { Loot, LootRow, LootTable, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { RARITIES, rarityOf } from "../lib/items";
import { FRESH, KINDS_LOOTED, newTable, worldLoot } from "../lib/loot";
import { THREATS, threatOf } from "../lib/monsters";
import { ConfirmButton, DeleteIcon } from "./form";
import { TagInput } from "./LibraryEntryDialog";
import { NumberField } from "./NumberField";

type For = LootTable["for"];
const FORS: Record<For, { label: string; all: string; any: string; tags: string; hint: string }> = {
  container: { label: "Container", all: "Containers", any: "Any other container", tags: "Found in", hint: "Container names, e.g. chest, crate, locked" },
  creature: { label: "Creature", all: "Creatures", any: "Any other creature", tags: "Left by", hint: "Creature names or types, e.g. goblin, undead" },
  merchant: { label: "Merchant", all: "Merchants", any: "Any other merchant", tags: "Sold by", hint: "Trades, e.g. smith, tavern" },
};
const FRESH_LABELS: Record<Loot["fresh"], string> = { never: "Never", rarely: "Rarely", sometimes: "Sometimes", often: "Often" };

/** From and to. The other end gives way, so the first never passes the second. */
function Range({ label, value, max, onChange }: { label: string; value: [number, number]; max: number; onChange: (v: [number, number]) => void }) {
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted">
      <NumberField integer min={0} max={max} className="field w-16 px-2 py-1 text-center" aria-label={`${label}, from`} value={value[0]} onChange={(n) => onChange([n, Math.max(n, value[1])])} />
      –
      <NumberField integer min={0} max={max} className="field w-16 px-2 py-1 text-center" aria-label={`${label}, to`} value={value[1]} onChange={(n) => onChange([Math.min(n, value[0]), n])} />
    </span>
  );
}

function Picks<T extends string>({ all, value, onChange }: { all: { key: T; label: string }[]; value: T[] | undefined; onChange: (v: T[] | undefined) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map(({ key, label }) => {
        const on = !!value?.includes(key);
        const next = on ? value!.filter((x) => x !== key) : [...(value ?? []), key];
        return (
          <button key={key} aria-pressed={on} onClick={() => onChange(next.length ? next : undefined)} className={`rounded-full border px-2.5 py-1 text-xs capitalize transition ${on ? "border-ember/50 bg-ember/10 text-parchment" : "border-white/8 text-muted hover:text-parchment"}`}>
            {label}
          </button>
        );
      })}
    </div>
  );
}

const span = ([a, b]: [number, number]) => (a === b ? `${a}` : `${a}–${b}`);

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_1fr] items-start gap-3">
      <span className="pt-1.5 text-xs text-muted">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function TableCard({ table: t, open, onOpen, onChange, onMove, onDelete }: { table: LootTable; open: boolean; onOpen: () => void; onChange: (p: Partial<LootTable>) => void; onMove: (by: -1 | 1) => void; onDelete: () => void }) {
  const words = FORS[t.for];
  const setRow = (i: number, p: Partial<LootRow>) => onChange({ rows: t.rows.map((r, n) => (n === i ? { ...r, ...p } : r)) });
  const free = RARITIES.find((r) => !t.rows.some((x) => x.rarity === r.key));
  const who = [...(t.for === "creature" ? (t.threats ?? []).map((x) => threatOf(x).label) : []), ...t.tags].join(", ") || words.any;
  return (
    <div className="rounded-2xl border border-white/5 bg-ink-950/30">
      <div className="flex items-center gap-1 pr-3">
        <button aria-expanded={open} onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-left">
          <ChevronDown size={14} className={`shrink-0 text-muted transition-transform ${open ? "" : "-rotate-90"}`} />
          <span className="w-32 shrink-0 truncate text-sm">{t.name || "Unnamed"}</span>
          <span className="w-20 shrink-0 text-xs text-muted">{words.label}</span>
          <span className="min-w-0 flex-1 truncate text-xs text-muted">{who}</span>
          <span className="flex shrink-0 gap-2 text-xs">
            {t.rows.map((r, i) => (
              <span key={i} className={rarityOf(r.rarity).text} title={`${rarityOf(r.rarity).label}: ${span(r.items)}, ${r.chance}%`}>
                {r.chance >= 100 ? span(r.items) : r.items[1] === 1 ? `${r.chance}%` : `${span(r.items)} (${r.chance}%)`}
              </span>
            ))}
          </span>
        </button>
        <button className="icon-btn size-6" title="Move up" onClick={() => onMove(-1)}>
          <ChevronUp size={13} />
        </button>
        <button className="icon-btn size-6" title="Move down" onClick={() => onMove(1)}>
          <ChevronDown size={13} />
        </button>
        <DeleteIcon onConfirm={onDelete} />
      </div>
      {open && (
        <div className="space-y-3 border-t border-white/5 px-4 py-3">
          <Line label="Name">
            <div className="flex gap-2">
              <input className="field min-w-0 flex-1" aria-label="Name" value={t.name} onChange={(e) => onChange({ name: e.target.value })} />
              <select className="field w-36" aria-label="Type" value={t.for} onChange={(e) => onChange({ for: e.target.value as For, threats: undefined })}>
                {(Object.keys(FORS) as For[]).map((k) => (
                  <option key={k} value={k}>
                    {FORS[k].label}
                  </option>
                ))}
              </select>
            </div>
          </Line>
          <Line label={words.tags}>
            <TagInput tags={t.tags} onChange={(tags) => onChange({ tags })} suggestions={[]} placeholder={words.hint} />
          </Line>
          {t.for === "creature" && (
            <Line label="Threat">
              <Picks all={THREATS.map((x) => ({ key: x.key, label: x.label }))} value={t.threats} onChange={(threats) => onChange({ threats })} />
            </Line>
          )}
          <Line label="Only">
            <Picks all={KINDS_LOOTED.map((k) => ({ key: k, label: k }))} value={t.kinds} onChange={(kinds) => onChange({ kinds })} />
          </Line>
          <Line label="Items">
            <div className="space-y-1.5">
              {t.rows.map((r, i) => (
                <div key={i} className="flex flex-wrap items-center gap-3">
                  <select className={`field w-32 px-2 py-1 text-xs ${rarityOf(r.rarity).text}`} aria-label="Rarity" value={r.rarity} onChange={(e) => setRow(i, { rarity: e.target.value as LootRow["rarity"] })}>
                    {RARITIES.map((x) => (
                      <option key={x.key} value={x.key}>
                        {x.label}
                      </option>
                    ))}
                  </select>
                  <Range label="Items" max={40} value={r.items} onChange={(items) => setRow(i, { items })} />
                  <span className="flex items-center gap-1.5 text-xs text-muted">
                    <NumberField min={0} max={100} className="field w-16 px-2 py-1 text-center" aria-label="Chance" title="Chance" value={r.chance} onChange={(chance) => setRow(i, { chance })} />%
                  </span>
                  <button className="icon-btn size-6" title="Remove" onClick={() => onChange({ rows: t.rows.filter((_, n) => n !== i) })}>
                    <X size={12} />
                  </button>
                </div>
              ))}
              <button className="btn-ghost px-2 py-1 text-xs" onClick={() => onChange({ rows: [...t.rows, { rarity: free?.key ?? "common", items: [1, 1], chance: 25 }] })}>
                <Plus size={12} /> Rarity
              </button>
            </div>
          </Line>
          {t.for !== "merchant" && (
            <Line label="Coins">
              <span title="At level 1; more later" className="inline-block">
                <Range label="Coins" max={9999} value={t.coins} onChange={(coins) => onChange({ coins })} />
              </span>
            </Line>
          )}
        </div>
      )}
    </div>
  );
}

/** The Loot page of the Items tab: a world's loot tables. */
export function LootPage({ world }: { world: World }) {
  const saveWorld = useStore((s) => s.saveWorld);
  const [show, setShow] = useState<For | "all">("all");
  const [open, setOpen] = useState<string | null>(null);
  const loot = worldLoot(world);
  const change = (fn: ((l: Loot) => Partial<Loot>) | undefined) => {
    const w = useStore.getState().worlds[world.id];
    if (!w) return;
    // Whole, so what was kept the old way is replaced.
    const now = worldLoot(w);
    saveWorld({ ...w, loot: fn && { ...now, ...fn(now) }, updatedAt: Date.now() });
  };
  const tables = (fn: (l: LootTable[]) => LootTable[]) => change((l) => ({ tables: fn(l.tables) }));
  /** Past the next one of its type, wherever that is in the whole list. */
  const move = (id: string, by: -1 | 1) =>
    tables((l) => {
      const at = l.findIndex((t) => t.id === id);
      let to = at + by;
      while (l[to] && l[to].for !== l[at].for) to += by;
      if (!l[to]) return l;
      const out = [...l];
      [out[at], out[to]] = [out[to], out[at]];
      return out;
    });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="label mr-2">Tables</h2>
        {(["all", "container", "creature", "merchant"] as const).map((k) => (
          <button key={k} aria-pressed={show === k} onClick={() => setShow(k)} className={`rounded-full border px-2.5 py-1 text-xs transition ${show === k ? "border-ember/50 bg-ember/10 text-parchment" : "border-white/8 text-muted hover:text-parchment"}`}>
            {k === "all" ? "All" : FORS[k].all}
          </button>
        ))}
        <button
          className="btn-ghost ml-auto"
          onClick={() => {
            const t = newTable(newId(), show === "all" ? "container" : show);
            // Last of its type: while it has no tags, it takes nothing from the others.
            tables((l) => {
              const at = l.map((x) => x.for).lastIndexOf(t.for) + 1 || l.length;
              return [...l.slice(0, at), t, ...l.slice(at)];
            });
            setOpen(t.id);
          }}
        >
          <Plus size={14} /> Table
        </button>
      </div>
      <div className="space-y-2">
        {loot.tables
          .filter((t) => show === "all" || t.for === show)
          .map((t) => (
            <TableCard key={t.id} table={t} open={open === t.id} onOpen={() => setOpen(open === t.id ? null : t.id)} onChange={(p) => tables((l) => l.map((x) => (x.id === t.id ? { ...x, ...p } : x)))} onMove={(by) => move(t.id, by)} onDelete={() => tables((l) => l.filter((x) => x.id !== t.id))} />
          ))}
      </div>
      <div className="flex items-center gap-2 text-sm">
        New items
        <select className="field w-32 px-2 py-1" title="How often something found is newly made up. It joins this world's items." value={loot.fresh} onChange={(e) => change(() => ({ fresh: e.target.value as Loot["fresh"] }))}>
          {(Object.keys(FRESH) as Loot["fresh"][]).map((k) => (
            <option key={k} value={k}>
              {FRESH_LABELS[k]}
            </option>
          ))}
        </select>
        {world.loot && (
          <span className="ml-auto">
            <ConfirmButton onConfirm={() => change(undefined)} confirmLabel="Click again to reset">
              <RotateCcw size={13} /> Reset
            </ConfirmButton>
          </span>
        )}
      </div>
    </div>
  );
}
