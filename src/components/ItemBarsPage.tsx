import { useMemo, useState } from "react";
import { Gauge, Plus, RotateCcw, X } from "lucide-react";
import type { ItemBar, ItemKind, Rules, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { ITEM_KINDS, itemsForWorld } from "../lib/items";
import { ITEM_BARS, effectDoes, rulesOf, signed } from "../lib/rules";
import { Field } from "./form";
import { NumberField } from "./NumberField";
import { changeRules, RuleCard } from "./RulesView";
import { TagsInput, Tick } from "./ruleParts";

const EMPTY: Record<ItemBar["empty"], string> = { broken: "Broken", gone: "Gone", turns: "Turns into…", nothing: "Empty until refilled", bursts: "Goes off" };
const COSTS = [["use", "Used"], ["hit", "Lands a blow"], ["struck", "Wearer is hit"]] as const;

/** Where the item's own name goes in what it turns into. */
const ITS_NAME = /\{item\}/i;

/** A bar in a line: "30, +10 each rarity · −1 lands a blow · at 0 broken · weapon, armor". */
function line(b: ItemBar): string {
  const who = [...(b.kinds ?? []), ...(b.tags ?? [])];
  return [
    b.off && "Off",
    `${b.max}${b.finer ? `, ${signed(`${b.finer}`)} each rarity` : ""}`,
    ...COSTS.flatMap(([k, label]) => (b[k] ? [`${signed(`-${b[k]}`)} ${label.toLowerCase()}`] : [])),
    b.drift?.amount && `${signed(`${b.drift.amount}`)} ${b.drift.hours === 1 ? "each hour" : `every ${b.drift.hours} hours`}${b.held ? " in use" : ""}`,
    b.round && `${signed(`${b.round}`)} each round${b.held ? " in use" : ""}`,
    `at 0: ${b.empty === "turns" ? `turns into ${b.turns?.replace(ITS_NAME, "…").trim() || "?"}` : EMPTY[b.empty].toLowerCase()}`,
    who.length ? who.join(", ") : "only items that say so",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Bars on items: durability, portions, charges. */
export function ItemBarsPage({ world }: { world: World }) {
  const rules = rulesOf(world);
  const bars = rules.itemBars ?? [];
  const items = useStore((s) => s.items);
  const names = useMemo(() => itemsForWorld(Object.values(items), world.id).map((i) => i.name).sort(), [items, world.id]);
  const [open, setOpen] = useState<string | null>(null);
  const change = (fn: (l: ItemBar[]) => ItemBar[]) => changeRules(world.id, (r) => ({ ...r, itemBars: fn(r.itemBars ?? []) }));
  const missing = ITEM_BARS.filter((b) => !bars.some((x) => x.key === b.key));
  return (
    <div className="space-y-2">
      <div className="flex items-center">
        <h2 className="label">Item bars</h2>
        <button
          className="btn-ghost ml-auto"
          onClick={() => {
            const key = `item_${newId().slice(0, 8)}`;
            change((l) => [...l, { key, name: "New bar", max: 10, color: "#38bdf8", use: 1, empty: "nothing" }]);
            setOpen(key);
          }}
        >
          <Plus size={14} /> Bar
        </button>
      </div>
      {bars.map((b) => (
        <RuleCard
          key={b.key}
          open={open === b.key}
          onToggle={() => setOpen(open === b.key ? null : b.key)}
          icon={<Gauge size={15} style={{ color: b.color, opacity: b.off ? 0.4 : 1 }} />}
          name={b.name}
          line={line(b)}
          onDelete={() => change((l) => l.filter((x) => x.key !== b.key))}
        >
          <Form bar={b} rules={rules} names={names} onChange={(p) => change((l) => l.map((x) => (x.key === b.key ? { ...x, ...p } : x)))} />
        </RuleCard>
      ))}
      {missing.length > 0 && (
        <button className="btn-ghost text-xs" onClick={() => change((l) => [...l, ...missing])}>
          <RotateCcw size={12} /> Bring back {missing.length === 1 ? missing[0].name : `${missing.length} built-in bars`}
        </button>
      )}
    </div>
  );
}

function Form({ bar: b, rules, names, onChange }: { bar: ItemBar; rules: Rules; /** What this world's items are called. */ names: string[]; onChange: (p: Partial<ItemBar>) => void }) {
  const lasting = rules.effects.filter((e) => e.lasts !== "once");
  const marks = b.marks ?? [];
  return (
    <>
      <Tick on={!b.off} onChange={(v) => onChange({ off: !v || undefined })} label="Used in this world" />
      <div className="flex flex-wrap items-end gap-3">
        <input type="color" value={b.color} title="Bar color" onChange={(e) => onChange({ color: e.target.value })} className="mb-1 size-7 shrink-0 cursor-pointer rounded-md border-0 bg-transparent p-0" />
        <Field label="Name" className="w-44">
          <input className="field" value={b.name} onChange={(e) => onChange({ name: e.target.value })} />
        </Field>
        <Field label="What it means" className="min-w-56 flex-1">
          <input className="field" value={b.text ?? ""} onChange={(e) => onChange({ text: e.target.value || undefined })} />
        </Field>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Highest" className="w-20">
          <NumberField className="field" integer min={1} max={9999} value={b.max} onChange={(max) => onChange({ max, ...(b.start !== undefined && b.start > max && { start: max }) })} />
        </Field>
        <Field label="Each rarity" className="w-24">
          <NumberField className="field" integer min={0} max={999} value={b.finer ?? 0} onChange={(n) => onChange({ finer: n || undefined })} />
        </Field>
        <Field label="Starts at">
          <div className="flex gap-2">
            <select className="field w-28" value={b.start === undefined ? "full" : "at"} onChange={(e) => onChange({ start: e.target.value === "full" ? undefined : Math.ceil(b.max / 2) })}>
              <option value="full">Full</option>
              <option value="at">At…</option>
            </select>
            {b.start !== undefined && <NumberField className="field w-20" integer min={1} max={b.max} value={b.start} onChange={(start) => onChange({ start })} />}
          </div>
        </Field>
      </div>
      <Field label="Which items">
        <div className="space-y-2">
          <div className="flex flex-wrap gap-4 capitalize">
            {ITEM_KINDS.map((k) => (
              <Tick key={k} label={k} on={!!b.kinds?.includes(k)} onChange={(v) => { const kinds = v ? [...(b.kinds ?? []), k] : (b.kinds ?? []).filter((x) => x !== k); onChange({ kinds: kinds.length ? kinds : undefined }); }} />
            ))}
          </div>
          <TagsInput value={b.tags ?? []} rules={rules} onChange={(tags) => onChange({ tags: tags.length ? tags : undefined })} />
        </div>
      </Field>
      <Field label="Goes down when">
        <div className="flex flex-wrap gap-3">
          {COSTS.map(([k, label]) => (
            <label key={k} className="flex items-center gap-2 text-sm text-muted">
              {label}
              <NumberField className="field w-16 py-1" integer min={0} max={999} value={b[k] ?? 0} onChange={(n) => onChange({ [k]: n || undefined })} />
            </label>
          ))}
        </div>
      </Field>
      <Field label="As time passes">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <select className="field w-40" value={!b.drift?.amount ? "still" : b.drift.amount < 0 ? "down" : "up"} onChange={(e) => onChange({ drift: e.target.value === "still" ? undefined : { amount: (e.target.value === "down" ? -1 : 1) * Math.abs(b.drift?.amount || 1), hours: b.drift?.hours || 24 } })}>
            <option value="still">Stays the same</option>
            <option value="down">Goes down</option>
            <option value="up">Goes up</option>
          </select>
          {!!b.drift?.amount && (
            <>
              by
              <NumberField className="field w-20" integer min={1} max={9999} value={Math.abs(b.drift.amount)} onChange={(n) => onChange({ drift: { ...b.drift!, amount: Math.sign(b.drift!.amount) * n } })} />
              every
              <NumberField className="field w-20" integer min={1} max={999} value={b.drift.hours} onChange={(hours) => onChange({ drift: { ...b.drift!, hours } })} />
              {b.drift.hours === 1 ? "hour" : "hours"}
            </>
          )}
          <label className="flex items-center gap-2">
            Each round
            <NumberField className="field w-16 py-1" integer min={-999} max={999} value={b.round ?? 0} onChange={(n) => onChange({ round: n || undefined })} />
          </label>
          {(!!b.drift?.amount || !!b.round) && <Tick on={!!b.held} onChange={(v) => onChange({ held: v || undefined })} label="Only in use" title="While it's on. What can't be turned on: while worn or held." />}
        </div>
      </Field>
      <Field label="At zero">
        <div className="flex flex-wrap items-center gap-3">
          <select className="field w-48" value={b.empty} onChange={(e) => onChange({ empty: e.target.value as ItemBar["empty"], ...(e.target.value === "turns" && !b.turns && { turns: "Spoiled {item}" }) })}>
            {Object.entries(EMPTY).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          {b.empty === "turns" && <TurnsInto value={b.turns ?? ""} names={names} onChange={(turns) => onChange({ turns })} />}
          <Tick on={!!b.repair} onChange={(v) => onChange({ repair: v || undefined })} label="Can be repaired" />
        </div>
      </Field>
      <Field label="When it gets low or high">
        <div className="space-y-2">
          {marks.map((m, i) => {
            const set = (p: Partial<typeof m>) => onChange({ marks: marks.map((x, n) => (n === i ? { ...x, ...p } : x)) });
            const effect = lasting.find((e) => e.id === m.effect);
            return (
              <div key={i} className="flex flex-wrap items-center gap-2 text-sm text-muted">
                At
                <NumberField className="field w-20 py-1" integer min={0} max={100} value={m.at} onChange={(at) => set({ at })} />%
                <select className="field w-28 px-2 py-1" value={m.side} onChange={(e) => set({ side: e.target.value as "below" })}>
                  <option value="below">or below</option>
                  <option value="above">or above</option>
                </select>
                <select className="field w-32 px-2 py-1 capitalize" aria-label="Kind of item" value={m.kind ?? ""} onChange={(e) => set({ kind: (e.target.value || undefined) as ItemKind | undefined })}>
                  <option value="">Any item</option>
                  {ITEM_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
                <select className="field w-44 px-2 py-1" aria-label="Effect" value={m.effect} onChange={(e) => set({ effect: e.target.value })}>
                  {!effect && <option value={m.effect}>(an effect that's gone)</option>}
                  {lasting.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name || "Unnamed"}
                    </option>
                  ))}
                </select>
                <span className="min-w-0 flex-1 truncate text-xs">{effect && effectDoes(effect, rules)}</span>
                <button className="icon-btn size-7" title="Remove" onClick={() => onChange({ marks: marks.length > 1 ? marks.filter((_, n) => n !== i) : undefined })}>
                  <X size={13} />
                </button>
              </div>
            );
          })}
          {lasting.length > 0 && (
            <button className="btn-ghost text-xs" onClick={() => onChange({ marks: [...marks, { at: 25, side: "below", effect: lasting[0].id }] })}>
              <Plus size={12} /> Level
            </button>
          )}
        </div>
      </Field>
    </>
  );
}

/** Its own name with words around it, or another item altogether. */
export function TurnsInto({ value, names, start = "Spoiled {item}", onChange }: { value: string; names: string[]; /** What "New name" starts out as. */ start?: string; onChange: (v: string) => void }) {
  const own = ITS_NAME.test(value);
  const [before = "", after = ""] = own ? value.split(ITS_NAME) : [value];
  // One space joins each part to the name; any more were typed.
  const pre = before.replace(/ $/, "");
  const post = after.replace(/^ /, "");
  const join = (a: string, z: string) => `${a ? `${a} ` : ""}{item}${z ? ` ${z}` : ""}`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select className="field w-36" aria-label="Turns into" value={own ? "own" : "other"} onChange={(e) => onChange(e.target.value === "own" ? start : "")}>
        <option value="own">New name</option>
        <option value="other">Another item</option>
      </select>
      {own ? (
        <>
          <input className="field w-28" aria-label="Before its name" value={pre} onChange={(e) => onChange(join(e.target.value, post))} />
          <span className="rounded-lg bg-ember/10 px-2 py-1 text-xs text-ember">Item's name</span>
          <input className="field w-28" aria-label="After its name" value={post} onChange={(e) => onChange(join(pre, e.target.value))} />
        </>
      ) : (
        <>
          <input className="field w-52" aria-label="Item" list="turns-into-items" value={value} placeholder="Ash" onChange={(e) => onChange(e.target.value)} />
          <datalist id="turns-into-items">
            {names.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </>
      )}
    </div>
  );
}
