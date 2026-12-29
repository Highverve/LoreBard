import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Plus, RotateCcw, Wand2, X } from "lucide-react";
import type { CatalogItem, ItemKind, Loot, LootFilter, LootRow, LootTable, Rarity, Rules, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { FITS, fitLabel, racesOf } from "../lib/body";
import { itemsForWorld, RARITIES, rarityOf } from "../lib/items";
import { fits, FRESH, KINDS_LOOTED, newTable, wants, worldLoot } from "../lib/loot";
import { THREATS, threatOf } from "../lib/monsters";
import { attributesOf, rulesOf } from "../lib/rules";
import { CURSE_CHANCE, curseHours, sightOf } from "../lib/unknown";
import { weaponKindsOf } from "../lib/weapons";
import { ConfirmButton, DeleteIcon } from "./form";
import { GenerateItemsDialog } from "./GenerateItemsDialog";
import { ItemIconBox } from "./ItemDialog";
import { ItemPickerDialog } from "./ItemPickerDialog";
import { TagInput } from "./LibraryEntryDialog";
import { NumberField } from "./NumberField";

type For = LootTable["for"];
const FORS: Record<For, { label: string; all: string; any: string; tags: string; hint: string }> = {
  container: { label: "Container", all: "Containers", any: "Any other container", tags: "Found in", hint: "Container names, e.g. chest, crate, locked" },
  creature: { label: "Creature", all: "Creatures", any: "Any other creature", tags: "Left by", hint: "Creature names or types, e.g. goblin, undead" },
  merchant: { label: "Merchant", all: "Merchants", any: "Any other merchant", tags: "Sold by", hint: "Trades, e.g. smith, tavern" },
};
const FRESH_LABELS: Record<Loot["fresh"], string> = { never: "Never", rarely: "Rarely", sometimes: "Sometimes", often: "Often" };

const SIGHTS = [8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 24, 26, 28, 30];
/** What Intelligence recognizes each rarity on sight. */
function Sight({ world, onChange }: { world: World; onChange: (v: NonNullable<Loot["sight"]>) => void }) {
  const now = sightOf(world);
  const name = attributesOf(rulesOf(world)).find((a) => a.as.includes("int"))?.name ?? "Intelligence";
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      <span title="Someone in the group with this much knows what a found item is at once. Anyone else can inspect it.">Recognized with {name}</span>
      {RARITIES.map((r) => (
        <label key={r.key} className="flex items-center gap-1.5 text-xs">
          <span className={r.text}>{r.label}</span>
          <select className="field w-24 px-2 py-1" value={now[r.key] ?? "never"} onChange={(e) => onChange({ ...world.loot?.sight, [r.key]: e.target.value === "never" ? null : Number(e.target.value) })}>
            <option value={0}>Always</option>
            {SIGHTS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
            <option value="never">Never</option>
          </select>
        </label>
      ))}
    </div>
  );
}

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

function Chance({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted">
      <NumberField min={0} max={100} className="field w-16 px-2 py-1 text-center" aria-label="Chance" title="Chance" value={value} onChange={onChange} />%
    </span>
  );
}

/** One line of what a table draws from: a kind, narrowed by its type and by words. */
function FilterLine({ filter: f, rules, onChange, onRemove }: { filter: LootFilter; rules: Rules; onChange: (f: LootFilter) => void; onRemove: () => void }) {
  const types =
    f.kind === "weapon"
      ? weaponKindsOf(rules).map((k) => ({ key: k.key, label: k.name }))
      : f.kind === "armor" || f.kind === "misc"
        ? [...new Set([...FITS.map((x) => x.key), ...racesOf(rules).flatMap((r) => r.slots.map((x) => x.fits))])].map((key) => ({ key, label: fitLabel(key) }))
        : [];
  return (
    <div className="flex items-start gap-2">
      <select className="field w-32 shrink-0 px-2 text-xs" aria-label="Kind" value={f.kind ?? ""} onChange={(e) => onChange({ words: f.words, ...(e.target.value && { kind: e.target.value as ItemKind }) })}>
        <option value="">Any kind</option>
        {KINDS_LOOTED.map((k) => (
          <option key={k} value={k}>
            {k[0].toUpperCase() + k.slice(1)}
          </option>
        ))}
      </select>
      {types.length > 0 && (
        <select className="field w-36 shrink-0 px-2 text-xs" aria-label="Type" value={f.type ?? ""} onChange={(e) => onChange({ ...f, type: e.target.value || undefined })}>
          <option value="">Any type</option>
          {f.type && !types.some((x) => x.key === f.type) && <option value={f.type}>{fitLabel(f.type)}</option>}
          {types.map((x) => (
            <option key={x.key} value={x.key}>
              {x.label}
            </option>
          ))}
        </select>
      )}
      <div className="min-w-0 flex-1">
        <TagInput tags={f.words} onChange={(words) => onChange({ ...f, words })} suggestions={[]} placeholder="Any name, or words in it" />
      </div>
      <button className="icon-btn mt-2 size-6 shrink-0" title="Remove" onClick={onRemove}>
        <X size={12} />
      </button>
    </div>
  );
}

/** How many of the world's items a table can draw, by rarity. */
type Count = Map<Rarity, number>;
/** The rarities a table wants more of than there are. */
const short = (t: LootTable, count: Count) => t.rows.filter((r) => r.chance > 0 && r.items[1] > (count.get(r.rarity) ?? 0));

function TableCard({ table: t, world, catalog, count, onGenerate, open, onOpen, onChange, onMove, onDelete }: { table: LootTable; world: World; catalog: CatalogItem[]; count: Count; onGenerate: () => void; open: boolean; onOpen: () => void; onChange: (p: Partial<LootTable>) => void; onMove: (by: -1 | 1) => void; onDelete: () => void }) {
  const words = FORS[t.for];
  const setRow = (i: number, p: Partial<LootRow>) => onChange({ rows: t.rows.map((r, n) => (n === i ? { ...r, ...p } : r)) });
  const rules = rulesOf(world);
  const [picking, setPicking] = useState(false);
  const from = t.from ?? [];
  const extras = t.extras ?? [];
  const setFrom = (l: LootFilter[]) => onChange({ from: l.length ? l : undefined });
  const setExtras = (l: NonNullable<LootTable["extras"]>) => onChange({ extras: l.length ? l : undefined });
  const lacks = short(t, count);
  const none = t.rows.length > 0 && !extras.length && ![...count.values()].some(Boolean);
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
          {none && <span className="shrink-0 text-xs text-amber-300">No items fit</span>}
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
          <Line label="Items from">
            <div className="space-y-1.5">
              {from.map((f, i) => (
                <FilterLine key={i} filter={f} rules={rules} onChange={(x) => setFrom(from.map((y, n) => (n === i ? x : y)))} onRemove={() => setFrom(from.filter((_, n) => n !== i))} />
              ))}
              <div className="flex items-center gap-2">
                {!from.length && <span className="py-1.5 text-xs text-muted">All items</span>}
                <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setFrom([...from, { words: [] }])}>
                  <Plus size={12} /> Filter
                </button>
              </div>
            </div>
          </Line>
          <Line label="Fits">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {RARITIES.filter((r) => count.get(r.key) || t.rows.some((x) => x.rarity === r.key)).map((r) => (
                <span key={r.key} className={lacks.some((x) => x.rarity === r.key) ? "text-amber-300" : r.text} title={lacks.some((x) => x.rarity === r.key) ? "Fewer than the table asks for" : undefined}>
                  {count.get(r.key) ?? 0} {r.label.toLowerCase()}
                </span>
              ))}
              <button className="btn-ghost px-2 py-1 text-xs" onClick={onGenerate}>
                <Wand2 size={12} /> Generate
              </button>
            </div>
          </Line>
          <Line label="Rarity">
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
                  <Chance value={r.chance} onChange={(chance) => setRow(i, { chance })} />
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
          <Line label="Specific">
            <div className="space-y-1.5">
              {extras.map((x) => {
                const i = catalog.find((c) => c.id === x.itemId);
                const set = (p: Partial<typeof x>) => setExtras(extras.map((y) => (y.itemId === x.itemId ? { ...y, ...p } : y)));
                return (
                  <div key={x.itemId} className="flex flex-wrap items-center gap-3">
                    <span className={`flex w-56 min-w-0 items-center gap-2 text-xs ${i ? rarityOf(i.rarity).text : "text-muted"}`}>
                      <ItemIconBox icon={i?.icon} size={24} />
                      <span className="truncate" title={i?.name}>{i?.name ?? "Item is gone"}</span>
                    </span>
                    <Range label="Amount" max={999} value={x.items} onChange={(items) => set({ items })} />
                    <Chance value={x.chance} onChange={(chance) => set({ chance })} />
                    <button className="icon-btn size-6" title="Remove" onClick={() => setExtras(extras.filter((y) => y.itemId !== x.itemId))}>
                      <X size={12} />
                    </button>
                  </div>
                );
              })}
              <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setPicking(true)}>
                <Plus size={12} /> Item
              </button>
              <ItemPickerDialog
                open={picking}
                onClose={() => setPicking(false)}
                worldId={world.id}
                have={Object.fromEntries(extras.map((x) => [x.itemId, x.items[1]]))}
                onPick={(i) => {
                  const has = extras.some((x) => x.itemId === i.id);
                  setExtras(has ? extras.map((x) => (x.itemId === i.id ? { ...x, items: [x.items[0], x.items[1] + 1] } : x)) : [...extras, { itemId: i.id, items: [1, 1], chance: 100 }]);
                }}
              />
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
  const loot = useMemo(() => worldLoot(world), [world]);
  const items = useStore((s) => s.items);
  const [making, setMaking] = useState<{ on: boolean; table?: LootTable }>({ on: false });
  const rules = rulesOf(world);
  const catalog = useMemo(() => itemsForWorld(Object.values(items), world.id), [items, world.id]);
  const counts = useMemo(
    () =>
      new Map(
        loot.tables.map((t) => {
          const n: Count = new Map();
          for (const i of catalog) if (fits(i, t, rules)) n.set(i.rarity, (n.get(i.rarity) ?? 0) + 1);
          return [t.id, n];
        }),
      ),
    [loot, catalog, rules],
  );
  /** What the generator starts with for a table: what it draws from, and the first rarity it's short of. */
  const start = useMemo(() => {
    const t = making.table;
    if (!t) return undefined;
    const lack = short(t, counts.get(t.id) ?? new Map())[0];
    const kinds = new Set((t.from ?? []).map((f) => f.kind));
    const what = wants(t, rules);
    return {
      direction: `${t.for === "merchant" ? "Goods sold by" : t.for === "creature" ? "Things left by" : "Things found in"}: ${t.name}${what ? `. Only: ${what}. Where words are given, use one of them in the name` : ""}`,
      count: Math.max(5, lack?.items[1] ?? 0),
      rarity: lack?.rarity,
      kind: kinds.size === 1 ? [...kinds][0] : undefined,
    };
    // Only when it's opened: what's saved from it changes the counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [making]);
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
            <TableCard key={t.id} table={t} world={world} catalog={catalog} count={counts.get(t.id)!} onGenerate={() => setMaking({ on: true, table: t })} open={open === t.id} onOpen={() => setOpen(open === t.id ? null : t.id)} onChange={(p) => tables((l) => l.map((x) => (x.id === t.id ? { ...x, ...p } : x)))} onMove={(by) => move(t.id, by)} onDelete={() => tables((l) => l.filter((x) => x.id !== t.id))} />
          ))}
      </div>
      <GenerateItemsDialog open={making.on} onClose={() => setMaking((m) => ({ ...m, on: false }))} defaultWorldId={world.id} start={start} fits={(d) => !making.table || fits(d, making.table, rules)} />
      <Sight world={world} onChange={(sight) => change(() => ({ sight }))} />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        New items
        <select className="field w-32 px-2 py-1" title="How often something found is newly made up. It joins this world's items." value={loot.fresh} onChange={(e) => change(() => ({ fresh: e.target.value as Loot["fresh"] }))}>
          {(Object.keys(FRESH) as Loot["fresh"][]).map((k) => (
            <option key={k} value={k}>
              {FRESH_LABELS[k]}
            </option>
          ))}
        </select>
        <span className="ml-4" title="How many Rare or finer finds have one of the defects in Rules > Effects. Shops never sell them.">
          Finds with a defect
        </span>
        <NumberField min={0} max={100} className="field w-16 px-2 py-1 text-center" aria-label="Finds with a defect" value={loot.curses ?? CURSE_CHANCE} onChange={(curses) => change(() => ({ curses }))} />%
        <span className="ml-4" title="Hours the item is worn or held before its defect shows by itself">
          Defect shows after
        </span>
        <NumberField integer min={1} max={9999} className="field w-20 px-2 py-1 text-center" aria-label="Defect shows after" value={curseHours(world)} onChange={(h) => change(() => ({ curseHours: h }))} />
        hours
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
