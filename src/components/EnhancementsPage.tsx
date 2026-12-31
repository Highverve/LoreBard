import { useState } from "react";
import { Plus, RotateCcw, Sparkles } from "lucide-react";
import type { Enhancement, EnhanceRules, EquipRules, ID, Threat, World } from "../types";
import { newId } from "../lib/defaults";
import { DEFAULT_EQUIPPED, equippedRules } from "../lib/arms";
import { DEFAULT_ENHANCED, enhancedRules, enhancementDoes, newEnhancement } from "../lib/enhance";
import { MONSTER_TYPES, THREATS } from "../lib/monsters";
import { attributeOf, attributesOf, rulesOf } from "../lib/rules";
import { NumberField } from "./NumberField";
import { RuleCard, changeRules } from "./RulesView";
import { ConfirmButton, Field } from "./form";
import { EffectUses, Tick } from "./ruleParts";

const NUMBERS: { key: "hp" | "damage" | "armor" | "hit" | "sneak" | "heals"; label: string; unit?: string; min: number; max: number; title?: string }[] = [
  { key: "hp", label: "HP", unit: "%", min: -90, max: 900, title: "Added to its kind's" },
  { key: "damage", label: "Damage", unit: "%", min: -90, max: 900, title: "Added to its kind's" },
  { key: "heals", label: "Heals", unit: "%", min: 0, max: 100, title: "Of its HP, each round of a fight" },
  { key: "armor", label: "Armor", min: -20, max: 20 },
  { key: "hit", label: "To hit", min: -20, max: 20 },
  { key: "sneak", label: "Stealth", min: -20, max: 20 },
];
const pill = (on: boolean) => `rounded-full border px-2.5 py-1 text-xs transition ${on ? "border-ember/50 bg-ember/10 text-parchment" : "border-white/10 text-muted hover:border-white/30"}`;

/** Titles, written with commas. Kept when you leave the box. */
function Titles({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className="field"
      placeholder="the Unbroken, the Last…"
      value={draft ?? value.join(", ")}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null) onChange([...new Set(draft.split(",").map((t) => t.trim()).filter(Boolean))]);
        setDraft(null);
      }}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
  );
}

/** Picks from a list, where all of them is the same as no limit. */
function Which<T extends string>({ all, picked, onChange }: { all: { key: T; label: string }[]; picked: T[]; onChange: (v: T[] | undefined) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map(({ key, label }) => {
        const on = picked.includes(key);
        const next = all.map((x) => x.key).filter((k) => (k === key ? !on : picked.includes(k)));
        return (
          <button key={key} type="button" aria-pressed={on} disabled={on && picked.length === 1} className={pill(on)} onClick={() => onChange(next.length === all.length ? undefined : next)}>
            {label}
          </button>
        );
      })}
    </div>
  );
}

function EnhancementForm({ e, world, onChange }: { e: Enhancement; world: World; onChange: (p: Partial<Enhancement>) => void }) {
  const rules = rulesOf(world);
  const setAbility = (key: string, n: number) => {
    const next = { ...Object.fromEntries(Object.entries(e.abilities ?? {}).filter(([k]) => attributeOf(k, rules)?.key !== key)), [key]: n };
    if (!n) delete next[key];
    onChange({ abilities: Object.keys(next).length ? next : undefined });
  };
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Name" className="w-44">
          <input className="field" value={e.name} onChange={(ev) => onChange({ name: ev.target.value })} />
        </Field>
        <Field label="Look" className="min-w-56 flex-1">
          <input className="field" value={e.text} placeholder="How it shows. The narrator reads this." onChange={(ev) => onChange({ text: ev.target.value })} />
        </Field>
        <input type="color" aria-label="Color" title="Color" className="mb-1 h-7 w-10 cursor-pointer rounded bg-transparent" value={e.color} onChange={(ev) => onChange({ color: ev.target.value })} />
      </div>
      <div className="flex flex-wrap gap-3">
        {NUMBERS.map((n) => (
          <Field key={n.key} label={`${n.label}${n.unit ? ` ${n.unit}` : ""}`} className="w-24">
            <NumberField className="field" title={n.title} integer min={n.min} max={n.max} value={e[n.key] ?? 0} onChange={(v) => onChange({ [n.key]: v || undefined })} />
          </Field>
        ))}
      </div>
      <Field label="Attributes">
        <div className="flex flex-wrap gap-3">
          {attributesOf(rules).map((a) => (
            <label key={a.key} className="flex items-center gap-1.5 text-xs text-muted" title={a.name}>
              {a.short}
              <NumberField className="field w-16 py-1" integer min={-20} max={20} value={Object.entries(e.abilities ?? {}).find(([k]) => attributeOf(k, rules)?.key === a.key)?.[1] ?? 0} onChange={(n) => setAbility(a.key, n)} />
            </label>
          ))}
        </div>
      </Field>
      <div className="flex flex-wrap gap-5">
        <Tick on={!!e.fearless} onChange={(v) => onChange({ fearless: v || undefined })} label="Never flees" />
        <Tick on={!!e.preys} onChange={(v) => onChange({ preys: v || undefined })} label="Targets the weakest" />
      </div>
      <Field label="On a hit">
        <EffectUses action plain odds value={e.effects ?? []} rules={rules} name={e.name} onChange={(l) => onChange({ effects: l.length ? l.map((u) => ({ ...u, when: "hit" as const })) : undefined })} />
      </Field>
      <Field label="Types">
        <Which all={MONSTER_TYPES.map((t) => ({ key: t, label: t }))} picked={(e.types?.length ? e.types : MONSTER_TYPES).filter((t) => !e.not?.includes(t))} onChange={(types) => onChange({ types, not: undefined })} />
      </Field>
      <Field label="Threats">
        <Which all={THREATS.filter((t) => t.key !== "harmless").map((t) => ({ key: t.key, label: t.label }))} picked={e.threats?.length ? e.threats : THREATS.filter((t) => t.key !== "harmless").map((t) => t.key)} onChange={(threats) => onChange({ threats })} />
      </Field>
      <Field label="Titles">
        <Titles value={e.titles ?? []} onChange={(titles) => onChange({ titles: titles.length ? titles : undefined })} />
      </Field>
    </>
  );
}

/** What can set a creature apart from its kind, and how often it does. */
export function EnhancementsPage({ world }: { world: World }) {
  const rules = rulesOf(world);
  const r = enhancedRules(rules);
  const [open, setOpen] = useState<ID | null>(null);
  const set = (fn: (r: EnhanceRules) => Partial<EnhanceRules>) => changeRules(world.id, (x) => ({ ...x, enhanced: { ...x.enhanced, ...fn(enhancedRules(x)) } }));
  const gear = equippedRules(rules);
  const setGear = (k: keyof EquipRules, threat: Threat, n: number) => changeRules(world.id, (x) => ({ ...x, equipped: { ...x.equipped, [k]: { ...equippedRules(x)[k], [threat]: n } } }));
  const update = (id: ID, p: Partial<Enhancement>) => set((x) => ({ list: x.list.map((e) => (e.id === id ? { ...e, ...p } : e)) }));
  const missing = DEFAULT_ENHANCED.list.filter((e) => !r.list.some((x) => x.id === e.id));
  return (
    <>
      <section className="space-y-4 rounded-2xl border border-white/5 bg-ink-950/30 p-4">
        <div className="flex items-center">
          <h4 className="font-display text-lg text-parchment">Creatures that stand out</h4>
          {(JSON.stringify(r) !== JSON.stringify(DEFAULT_ENHANCED) || JSON.stringify(gear) !== JSON.stringify(DEFAULT_EQUIPPED)) && (
            <span className="ml-auto">
              <ConfirmButton onConfirm={() => changeRules(world.id, (x) => ({ ...x, enhanced: undefined, equipped: undefined }))} confirmLabel="Click again to go back to the usual">
                <RotateCcw size={13} /> The usual
              </ConfirmButton>
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-start gap-x-12 gap-y-4">
          <table className="text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="pr-6 pb-1.5 font-normal">Threat</th>
                <th className="pr-6 pb-1.5 font-normal" title="Bosses and legendaries can have a second one, at half the chance">Enhanced</th>
                <th className="pr-6 pb-1.5 font-normal">Title</th>
                <th className="pr-6 pb-1.5 font-normal" title="Has a weapon, armor or other gear from this world on it">Equipped</th>
                <th className="pb-1.5 font-normal" title="Each piece of that gear is upgraded or enchanted">Better gear</th>
              </tr>
            </thead>
            <tbody>
              {THREATS.filter((t) => t.key !== "harmless").map((t) => (
                <tr key={t.key}>
                  <td className={`pr-6 py-1 ${t.text}`}>{t.label}</td>
                  {(["chances", "titles"] as const).map((k) => (
                    <td key={k} className="pr-6 py-1 text-muted">
                      <span className="flex items-center gap-1">
                        <NumberField className="field w-20 py-1" aria-label={`${t.label} ${k === "titles" ? "title" : "enhanced"}`} min={0} max={100} value={r[k][t.key]} onChange={(n) => set((x) => ({ [k]: { ...x[k], [t.key]: n } }))} />%
                      </span>
                    </td>
                  ))}
                  {(["chances", "improved"] as const).map((k) => (
                    <td key={`gear:${k}`} className="pr-6 py-1 text-muted">
                      <span className="flex items-center gap-1">
                        <NumberField className="field w-20 py-1" aria-label={`${t.label} ${k === "chances" ? "equipped" : "better gear"}`} min={0} max={100} value={gear[k][t.key]} onChange={(n) => setGear(k, t.key, n)} />%
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="min-w-56 flex-1 space-y-3">
            <div className="flex gap-3">
              {(["xp", "loot"] as const).map((k) => (
                <Field key={k} label={k === "xp" ? "Extra XP %" : "Extra loot %"} className="w-28">
                  <NumberField className="field" title="For each enhancement" integer min={0} max={1000} value={r[k]} onChange={(n) => set(() => ({ [k]: n }))} />
                </Field>
              ))}
            </div>
            <Field label="Titles for any">
              <Titles value={r.names} onChange={(names) => set(() => ({ names }))} />
            </Field>
          </div>
        </div>
      </section>
      <div className="space-y-2">
        <div className="flex items-center">
          <h2 className="label">Enhancements</h2>
          <button
            className="btn-ghost ml-auto"
            onClick={() => {
              const e = newEnhancement(newId());
              set((x) => ({ list: [e, ...x.list] }));
              setOpen(e.id);
            }}
          >
            <Plus size={14} /> Enhancement
          </button>
        </div>
        {r.list.map((e) => (
          <RuleCard key={e.id} open={open === e.id} onToggle={() => setOpen(open === e.id ? null : e.id)} icon={<Sparkles size={15} style={{ color: e.color }} />} name={e.name} line={enhancementDoes(e, rules)} onDelete={() => set((x) => ({ list: x.list.filter((y) => y.id !== e.id) }))}>
            <EnhancementForm e={e} world={world} onChange={(p) => update(e.id, p)} />
          </RuleCard>
        ))}
        {missing.length > 0 && (
          <button className="btn-ghost text-xs" onClick={() => set((x) => ({ list: [...x.list, ...missing] }))}>
            <RotateCcw size={12} /> Bring back {missing.length === 1 ? `the built-in ${missing[0].name}` : `${missing.length} built-in enhancements`}
          </button>
        )}
      </div>
    </>
  );
}
