/** The pieces rules are put together from, shared by the Rules tab, the item dialog and the character sheet. */
import { useState } from "react";
import { ChevronDown, Plus, X } from "lucide-react";
import type { ActionUses, BarChange, Effect, EffectUse, Rules, Spell } from "../types";
import { newId } from "../lib/defaults";
import { attributeOf, attributesOf, barName, cleanAmount, effectDoes, effectLasts, effectOf, forTarget, lengthText, stays } from "../lib/rules";
import { canGo, goesOn } from "../lib/enchant";
import { MONSTER_TYPES } from "../lib/monsters";
import { useStore } from "../store";
import { NumberField } from "./NumberField";
import { Field } from "./form";

export interface BarOption {
  key: string;
  name: string;
}

/** HP, the world's bars, the usual ones, and whatever else is given, each once. */
export function barOptions(rules: Rules, extra: BarOption[] = []): BarOption[] {
  const out = new Map<string, string>([["hp", "HP"]]);
  for (const b of [...extra, ...rules.bars]) out.set(b.key, b.name);
  for (const key of ["mana", "stamina"]) if (!out.has(key)) out.set(key, barName(key));
  return [...out].map(([key, name]) => ({ key, name }));
}

/** "+10", "-5" or dice. Kept when you leave the box; something that isn't one goes back to what it was. */
export function AmountInput({ value, onChange, className = "w-20", title }: { value: string; onChange: (v: string) => void; className?: string; title?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const bad = draft !== null && !!draft.trim() && !cleanAmount(draft);
  const commit = () => {
    const v = draft === null ? undefined : cleanAmount(draft);
    if (v && v !== value) onChange(v);
    setDraft(null);
  };
  return (
    <input
      className={`field shrink-0 px-2 font-mono text-xs ${bad ? "!border-blood/60" : ""} ${className}`}
      value={draft ?? value}
      placeholder="+10"
      title={bad ? "Write it like +10, -5 or +2d4" : (title ?? "How much: +10, -5, or dice like +2d4")}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setDraft(null);
      }}
    />
  );
}

export const addBtn = "inline-flex items-center gap-1 rounded-full border border-dashed border-white/15 px-2.5 py-1 text-xs text-muted transition hover:border-white/30 hover:text-parchment";

/** Any number of bars, each with how much it changes. For an action (`of`), whose bar it is too. */
export function BarChanges({ value, onChange, options, start = "+10", add = "Bar", of }: { of?: Pick<Spell, "effect">; value: BarChange[]; onChange: (v: BarChange[]) => void; options: BarOption[]; /** The amount a new one starts with. */ start?: string; add?: string }) {
  const free = options.filter((o) => !value.some((b) => b.key === o.key));
  const set = (i: number, p: Partial<BarChange>) => onChange(value.map((b, n) => (n === i ? { ...b, ...p } : b)));
  return (
    <div className="flex flex-wrap items-center gap-2">
      {value.map((b, i) => (
        <span key={i} className="flex items-center gap-1 rounded-xl bg-white/3 p-1">
          <AmountInput value={b.amount} onChange={(amount) => set(i, { amount })} />
          <select className="field w-32 px-2 py-1" value={b.key} onChange={(e) => set(i, { key: e.target.value })}>
            {!options.some((o) => o.key === b.key) && <option value={b.key}>{barName(b.key)} (no such bar)</option>}
            {options
              .filter((o) => o.key === b.key || !value.some((x) => x.key === o.key))
              .map((o) => (
                <option key={o.key} value={o.key}>
                  {o.name}
                </option>
              ))}
          </select>
          {of && (
            <select className="field w-28 px-2 py-1" aria-label="Whose bar" value={forTarget(of, b) ? "target" : "user"} onChange={(e) => set(i, { on: e.target.value as BarChange["on"] })}>
              <option value="user">User</option>
              <option value="target">Target</option>
            </select>
          )}
          <button className="icon-btn size-6" title="Remove" onClick={() => onChange(value.filter((_, n) => n !== i))}>
            <X size={12} />
          </button>
        </span>
      ))}
      {free.length > 0 && (
        <button className={addBtn} onClick={() => onChange([...value, { key: (start.startsWith("-") ? (free.find((o) => o.key !== "hp") ?? free[0]) : free[0]).key, amount: start }])}>
          <Plus size={11} /> {add}
        </button>
      )}
    </div>
  );
}

/** Only so many uses before a rest, and what each kind of rest gives back. A creature's come back when a fight ends. */
export function UsesInput({ value, onChange, fight = false }: { value: ActionUses | undefined; onChange: (v: ActionUses | undefined) => void; fight?: boolean }) {
  if (!value)
    return (
      <button className={addBtn} onClick={() => onChange({ max: fight ? 1 : 3 })}>
        <Plus size={11} /> Limit
      </button>
    );
  const back = (key: "short" | "long", label: string, usual: number) => (
    <label className="flex items-center gap-1.5 text-xs text-muted">
      {label}
      <NumberField className="field w-16 px-2 py-1 tabular-nums" min={0} max={100} integer aria-label={`${label}: percent back`} value={value[key] ?? usual} onChange={(n) => onChange({ ...value, [key]: n })} />%
    </label>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <span className="flex items-center gap-1.5 text-xs text-muted">
        <NumberField className="field w-14 px-2 py-1 tabular-nums" min={1} max={99} integer aria-label="Most uses" value={value.max} onChange={(max) => onChange({ ...value, max })} />
        {fight && "per fight"}
      </span>
      {!fight && back("short", "Short rest", 0)}
      {!fight && back("long", "Long rest", 100)}
      <button className="icon-btn size-6" title="No limit" onClick={() => onChange(undefined)}>
        <X size={12} />
      </button>
    </div>
  );
}

const WHEN: Record<EffectUse["when"], string> = { use: "When used", hit: "When a blow lands", worn: "While worn or held", on: "While on" };
const OWN = "own";
export const blankEffect = (name: string): Effect => ({ id: newId(), name, text: "", lasts: { n: 3, unit: "rounds" } });

/** The effects an item or action brings: which, when, on whom, and only if what. */
export function EffectUses({ value, onChange, rules, action = false, carried = false, plain = false, odds = false, name }: { /** How often it comes can be set. */ odds?: boolean; /** Always, and on whoever it happens to: nothing to pick there. Defects can be picked too. */ plain?: boolean; /** On a thing nobody puts on: having it is enough. */ carried?: boolean; value: EffectUse[]; onChange: (v: EffectUse[]) => void; rules: Rules; /** On an action, which has no "worn" or "blow lands". */ action?: boolean; /** The thing's name, for an effect of its own. */ name: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const set = (i: number, p: Partial<EffectUse>) => onChange(value.map((u, n) => (n === i ? { ...u, ...p } : u)));
  /** What it can be, and what it already is. */
  const listed = (u: EffectUse) => {
    const l = u.curse ? (rules.defects ?? []) : plain ? [...rules.effects, ...(rules.defects ?? [])] : rules.effects;
    const now = u.is ? undefined : effectOf(u, rules);
    return now && !l.some((x) => x.id === now.id) ? [now, ...l] : l;
  };
  const pick = (id: string, u?: EffectUse): Partial<EffectUse> => (id === OWN ? { effect: OWN, lasts: undefined, is: u?.is ?? { ...blankEffect(name || "Its effect"), lasts: action ? { n: 3, unit: "rounds" } : "cured" } } : { effect: id, is: undefined });
  return (
    <div className="space-y-2">
      {value.map((u, i) => {
        const e = effectOf(u, rules);
        const usual = (rules.effects.find((x) => x.id === u.effect) ?? (plain ? rules.defects?.find((x) => x.id === u.effect) : undefined))?.lasts;
        return (
          <div key={i} className="space-y-2 rounded-xl bg-white/3 p-2">
            <div className="flex flex-wrap items-center gap-2">
              <select className="field w-40 px-2 py-1" value={u.is ? OWN : u.effect} onChange={(ev) => { set(i, pick(ev.target.value, u)); if (ev.target.value === OWN) setOpen(i); }}>
                {!e && <option value={u.effect}>(an effect that's gone)</option>}
                {listed(u).map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name || "Unnamed"}
                  </option>
                ))}
                <option value={OWN}>Its own…</option>
              </select>
              {u.curse && <span className="text-xs text-rose-300" title="Holds while worn or held. Hidden until it's found out.">Defect</span>}
              {!action && !u.curse && (
                <select className="field w-40 px-2 py-1" value={u.when} onChange={(ev) => set(i, { when: ev.target.value as EffectUse["when"] })}>
                  {Object.entries(WHEN).map(([k, label]) => (
                    <option key={k} value={k}>
                      {carried && k === "worn" ? "While carried" : label}
                    </option>
                  ))}
                </select>
              )}
              {!stays(u.when) && !plain && (
                <select className="field w-36 px-2 py-1" value={u.self ? "self" : "them"} onChange={(ev) => set(i, { self: ev.target.value === "self" || undefined })}>
                  <option value="them">On the target</option>
                  <option value="self">On the user</option>
                </select>
              )}
              {!plain && <input className="field min-w-24 flex-1 px-2 py-1" value={u.only ?? ""} placeholder="Always, or only if: the wearer is Celestine" title="Left empty, it always works. Written in, the model answers yes or no to it in play." onChange={(ev) => set(i, { only: ev.target.value || undefined })} />}
              {odds && (
                <label className="flex items-center gap-1.5 text-xs text-muted">
                  <NumberField className="field w-20 py-1" aria-label="Chance" integer min={1} max={100} value={u.chance ?? 100} onChange={(n) => set(i, { chance: n < 100 ? n : undefined })} />%
                </label>
              )}
              <button className={`icon-btn size-7 ${plain ? "ml-auto" : ""}`} title="Remove" onClick={() => onChange(value.filter((_, n) => n !== i))}>
                <X size={13} />
              </button>
            </div>
            {e && (
              <div className="flex flex-wrap items-center gap-2 px-1 text-xs text-muted">
                <span className="min-w-40 flex-1">
                  {effectDoes(e, rules)}
                  {!stays(u.when) && ` · ${effectLasts(e, rules)}`}
                </span>
                {!u.is && !stays(u.when) && usual && usual !== "once" && (
                  <LengthInput small value={u.lasts} usual={usual} onChange={(lasts) => set(i, { lasts })} />
                )}
                {u.is && (
                  <button className="flex items-center gap-1 text-ember hover:underline" onClick={() => setOpen(open === i ? null : i)}>
                    {open === i ? "Done" : "Change what it does"} <ChevronDown size={12} className={open === i ? "rotate-180" : ""} />
                  </button>
                )}
              </div>
            )}
            {u.is && open === i && (
              <div className="border-t border-white/5 p-2 pt-3">
                <EffectForm effect={u.is} onChange={(is) => set(i, { is })} rules={rules} worn={stays(u.when)} />
              </div>
            )}
          </div>
        );
      })}
      <button className={addBtn} onClick={() => onChange([...value, { when: action ? "use" : "use", ...(rules.effects[0] ? { effect: rules.effects[0].id } : { effect: OWN, ...pick(OWN) }) }])}>
        <Plus size={11} /> Effect
      </button>
      {!action && (
        <button className={`${addBtn} ml-2`} title="Something wrong with it, hidden until it's found out" onClick={() => onChange([...value, { when: "worn", curse: true, ...(rules.defects?.[0] ? { effect: rules.defects[0].id } : { effect: OWN, ...pick(OWN) }) }])}>
          <Plus size={11} /> Defect
        </button>
      )}
    </div>
  );
}

/** Words a bar can go by, like "food". Written with commas. */
export function TagsInput({ value, onChange, rules }: { value: string[]; onChange: (v: string[]) => void; rules: Rules }) {
  const [draft, setDraft] = useState<string | null>(null);
  const known = [...new Set(["food", "drink", "alcohol", ...rules.bars.flatMap((b) => (b.tags ?? []).map((t) => t.tag)), ...(rules.itemActions ?? []).flatMap((a) => a.tags ?? [])])].filter((t) => t && !value.includes(t));
  const commit = () => {
    if (draft !== null) onChange([...new Set(draft.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))]);
    setDraft(null);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input className="field w-56" value={draft ?? value.join(", ")} placeholder="food, drink…" onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      {known.map((t) => (
        <button key={t} className={addBtn} onClick={() => onChange([...value, t])}>
          <Plus size={11} /> {t}
        </button>
      ))}
    </div>
  );
}

const num = (n: number) => n || undefined;

/** How long something holds. With `usual`, it can also be left to how long that usually is. */
function LengthInput({ value, onChange, usual, small }: { value?: Effect["lasts"]; onChange: (v: Effect["lasts"] | undefined) => void; usual?: Effect["lasts"]; small?: boolean }) {
  const size = small ? "px-2 py-1 text-xs" : "";
  return (
    <span className="flex items-center gap-2">
      {value && typeof value !== "string" && <NumberField className={`field w-16 ${size}`} integer min={1} max={999} value={value.n} onChange={(n) => onChange({ ...value, n })} />}
      <select
        className={`field w-44 ${size}`}
        value={!value ? "" : typeof value === "string" ? value : value.unit}
        onChange={(ev) => {
          const v = ev.target.value;
          const from = value ?? usual;
          onChange(!v ? undefined : v === "once" || v === "cured" ? v : { n: from && typeof from !== "string" ? from.n : 3, unit: v as "rounds" });
        }}
      >
        {usual && <option value="">as usual: {lengthText(usual)}</option>}
        <option value="rounds">rounds</option>
        <option value="minutes">minutes</option>
        <option value="hours">hours</option>
        <option value="days">days</option>
        <option value="cured">until cured</option>
        {!usual && <option value="once">happens at once</option>}
      </select>
    </span>
  );
}

/** Everything an effect does, how long, and how often. */
export function EffectForm({ effect: e, onChange, rules, worn = false, shared = false }: { /** In the world's list, for many things to bring on. */ shared?: boolean; effect: Effect; onChange: (e: Effect) => void; rules: Rules; /** Holds for as long as something is worn: no length to set. */ worn?: boolean }) {
  const patch = (p: Partial<Effect>) => onChange({ ...e, ...p });
  const kind = typeof e.lasts === "string" ? e.lasts : e.lasts.unit;
  const attributes = attributesOf(rules);
  const setAbility = (key: string, n: number) => {
    // The built-in effects name the classic six: whatever stands in for one here takes its place.
    const next = { ...Object.fromEntries(Object.entries(e.abilities ?? {}).filter(([k]) => attributeOf(k, rules)?.key !== key)), [key]: n };
    if (!n) delete next[key];
    patch({ abilities: Object.keys(next).length ? next : undefined });
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Name" className="w-44">
          <input className="field" value={e.name} onChange={(ev) => patch({ name: ev.target.value })} />
        </Field>
        <Field label="Note for the story" className="min-w-56 flex-1">
          <input className="field" value={e.text} placeholder="How it shows on them, or what it means. The model reads this." title="A note alone is enough: with no numbers below, the effect is whatever the story makes of it" onChange={(ev) => patch({ text: ev.target.value })} />
        </Field>
        {shared && canGo(e).length > 1 && (
          <Field label="Enchants">
            <select className="field" value={goesOn(e)} title="What it can be put on for good. A weapon brings what harms on whoever it hits." onChange={(ev) => patch({ enchants: ev.target.value as Effect["enchants"] })}>
              {canGo(e).map((g) => (
                <option key={g} value={g}>
                  {{ none: "Nothing", weapon: "Weapons", worn: "Armor, jewelry", any: "Both" }[g]}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="It is">
          <select className="field" value={e.good ? "good" : "bad"} onChange={(ev) => patch({ good: ev.target.value === "good" || undefined, enchants: undefined })}>
            <option value="bad">Harmful</option>
            <option value="good">Helpful</option>
          </select>
        </Field>
      </div>

      {!worn && (
        <Field label={shared ? "Usually lasts" : "Lasts"} hint={shared ? "An item or action that brings it on can set its own length. This one is for when it doesn't, or the story brings it on." : undefined}>
          <div className="flex flex-wrap items-center gap-2">
            <LengthInput value={e.lasts} onChange={(lasts) => lasts && patch({ lasts, ...(lasts === "once" && { every: undefined }) })} />
            {kind !== "once" && (
              <>
                <select className="field w-60" value={(e.shake && attributeOf(e.shake, rules)?.key) ?? ""} title="Each round they roll d20 and this attribute; 12 or more ends it" onChange={(ev) => patch({ shake: ev.target.value || undefined })}>
                  <option value="">Can't be shaken off</option>
                  {attributes.map((a) => (
                    <option key={a.key} value={a.key}>
                      {a.name} shakes it off
                    </option>
                  ))}
                </select>
                <Tick on={!!e.breaks} onChange={(v) => patch({ breaks: v || undefined })} label="Ends when hurt" />
              </>
            )}
          </div>
        </Field>
      )}

      {!worn && <Tick on={!!e.lifts} onChange={(v) => patch({ lifts: v || undefined })} label="Removes defects" />}
      {!worn && e.lifts && (
        <select className="field w-44 px-2 py-1" aria-label="Whose defects" title="One item: only one whose defect is known" value={e.liftsAll ? "all" : ""} onChange={(ev) => patch({ liftsAll: ev.target.value === "all" || undefined })}>
          <option value="">One item</option>
          <option value="all">Everything carried</option>
        </select>
      )}

      {!worn && !!rules.itemBars?.length && (
        <Field label="Repairs or refills">
          <div className="flex flex-wrap items-center gap-2">
            <select className="field w-44 px-2 py-1" aria-label="Item bar" value={e.restores?.key ?? ""} onChange={(ev) => patch({ restores: ev.target.value ? { key: ev.target.value, amount: e.restores?.amount ?? 10 } : undefined })}>
              <option value="">Nothing</option>
              {rules.itemBars.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.name}
                </option>
              ))}
            </select>
            {e.restores && <NumberField className="field w-20 py-1" integer min={1} max={9999} value={e.restores.amount} onChange={(amount) => patch({ restores: { ...e.restores!, amount } })} />}
          </div>
        </Field>
      )}

      <Field label="Changes bars">
        <div className="flex flex-wrap items-center gap-2">
          <BarChanges value={e.bars ?? []} onChange={(bars) => patch({ bars: bars.length ? bars : undefined, ...(!bars.length && { every: undefined }) })} options={barOptions(rules)} start={e.good ? "+1d4" : "-1d4"} />
          {!!e.bars?.length && kind !== "once" && (
            <select className="field w-40 px-2 py-1" value={e.every ?? ""} onChange={(ev) => patch({ every: (ev.target.value || undefined) as Effect["every"] })}>
              <option value="">as it starts</option>
              <option value="round">each round</option>
              <option value="hour">each hour</option>
              <option value="day">each day</option>
            </select>
          )}
        </div>
      </Field>

      {kind !== "once" && (
        <>
          <Field label="While it holds">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["Armor", e.armor, (n: number) => patch({ armor: num(n) }), "Harder or easier to hit"],
                  ["To hit", e.hit, (n: number) => patch({ hit: num(n) }), "Their own attack rolls"],
                  ["Damage", e.damage, (n: number) => patch({ damage: num(n) }), "What their blows do"],
                  ...attributes.map((a) => [a.short, Object.entries(e.abilities ?? {}).filter(([k]) => attributeOf(k, rules)?.key === a.key).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))[0]?.[1], (n: number) => setAbility(a.key, n), a.name] as const),
                ] as [string, number | undefined, (n: number) => void, string][]
              ).map(([label, value, set, title]) => (
                <label key={title} className={`w-20 rounded-xl border px-2 py-1.5 text-center ${value ? "border-ember/30 bg-ember/5" : "border-white/5 bg-ink-950/40"}`} title={title}>
                  <span className="block truncate text-[11px] uppercase tracking-wider text-muted">{label}</span>
                  <NumberField className="w-full bg-transparent text-center tabular-nums outline-none" integer min={-20} max={20} value={value ?? 0} onChange={set} />
                </label>
              ))}
            </div>
          </Field>
          <Field label="Helps with" hint="Added to their checks and contests, but only when the model says the roll is about this. A minus hinders.">
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
              <NumberField className="field w-20" integer min={-10} max={10} value={e.helps?.amount ?? 0} onChange={(amount) => patch({ helps: amount || e.helps?.with ? { with: e.helps?.with ?? "", amount } : undefined })} />
              on rolls about
              <input className="field min-w-56 flex-1" value={e.helps?.with ?? ""} placeholder="deciphering ancient texts" onChange={(ev) => patch({ helps: ev.target.value || e.helps?.amount ? { with: ev.target.value, amount: e.helps?.amount || (ev.target.value ? 2 : 0) } : undefined })} />
            </div>
          </Field>
          <div className="flex flex-wrap gap-4">
            <Tick on={!!e.held} onChange={(v) => patch({ held: v || undefined })} label="Can't act in a fight" />
            <Tick on={!!e.calm} onChange={(v) => patch({ calm: v || undefined })} label="Won't strike whoever did it" />
            <Tick on={!!e.speech} onChange={(v) => patch({ speech: v ? [] : undefined })} label="Understands creatures" title="On a creature: everyone understands it" />
            {worn && <Tick on={!!e.stuck} onChange={(v) => patch({ stuck: v || undefined })} label="Can't be taken off" />}
          </div>
          {e.speech && <CreatureTypes picked={e.speech} onChange={(speech) => patch({ speech })} />}
        </>
      )}
    </div>
  );
}

/** Types of creature, the bestiary's own among them. None picked: all of them. */
function CreatureTypes({ picked, onChange }: { picked: string[]; onChange: (v: string[]) => void }) {
  const monsters = useStore((s) => s.monsters);
  const all = [...new Set([...MONSTER_TYPES, ...Object.values(monsters).map((m) => m.type.trim()).filter(Boolean), ...picked])];
  const on = (t: string) => !picked.length || picked.includes(t);
  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map((t) => {
        const next = all.filter((x) => (x === t ? !on(t) : on(x)));
        return (
          <button key={t} type="button" aria-pressed={on(t)} disabled={!next.length} className={`rounded-full border px-2.5 py-1 text-xs transition ${on(t) ? "border-ember/50 bg-ember/10 text-parchment" : "border-white/10 text-muted hover:border-white/30"}`} onClick={() => onChange(next.length === all.length ? [] : next)}>
            {t}
          </button>
        );
      })}
    </div>
  );
}

export function Tick({ on, onChange, label, title }: { on: boolean; onChange: (v: boolean) => void; label: string; title?: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm text-parchment/85" title={title}>
      <input type="checkbox" className="accent-amber-500" checked={on} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}
