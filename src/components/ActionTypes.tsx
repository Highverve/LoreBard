import { useState } from "react";
import { BookOpen, Footprints, Hammer, MessageCircle, Plus, RotateCcw, Shapes, Sparkles, Swords, type LucideIcon } from "lucide-react";
import type { Ability, ActionType, Rules, Spell, World } from "../types";
import { newId } from "../lib/defaults";
import { typeOf, typesOf } from "../lib/actiontypes";
import { attributeName, attributeOf, attributesOf, rulesOf } from "../lib/rules";
import { ConfirmButton, Field } from "./form";
import { Tick } from "./ruleParts";
import { RuleCard, changeRules } from "./RulesView";

const ICONS: Record<string, LucideIcon> = { magic: Sparkles, technique: Swords, social: MessageCircle, physical: Footprints, knowledge: BookOpen, craft: Hammer };
export const iconOf = (t: ActionType) => ICONS[t.key] ?? Shapes;

/** What sort of action it is. "Guess" goes by its words. */
export function TypeSelect({ spell, rules, onChange, className = "" }: { spell: Spell; rules: Rules; onChange: (type: string | undefined) => void; className?: string }) {
  const all = typesOf(rules);
  const own = all.some((t) => t.key === spell.type) ? spell.type! : "";
  return (
    <select className={`field ${className}`} title="Its type: how it's told, what it's rolled with and how it's resisted. A world's types are under Rules." value={own} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">Guess: {typeOf({ ...spell, type: undefined }, rules).name}</option>
      {all.map((t) => (
        <option key={t.key} value={t.key}>
          {t.name || "Unnamed"}
        </option>
      ))}
    </select>
  );
}

/** "Rolled with Charisma, resisted by Wisdom". */
function typeLine(t: ActionType, rules: Rules) {
  const names = [...new Set(t.abilities.map((a) => attributeName(a, rules)))];
  return [names.length ? `Rolled with ${names.join(" or ")}` : "Rolled with whatever fits", t.resist && `resisted by ${attributeName(t.resist, rules)}`, t.check && "a check when nobody resists", t.slow && "not in a fight"].filter(Boolean).join(", ");
}

export function ActionTypesPage({ world }: { world: World }) {
  const rules = rulesOf(world);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-ember/15 bg-ember/5 p-4">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] uppercase tracking-wider text-muted">Action types</div>
          <div className="font-display text-lg text-parchment">{rules.actionTypes?.length ? `${rules.actionTypes.length} of its own` : "The built-in six"}</div>
          <div className="text-xs text-muted">What sort of thing each action is, so that talking someone round isn't told like a spell. Rename these, change how they work, or add others. An action's own settings come first.</div>
        </div>
        <button
          className="btn-ghost"
          onClick={() => {
            const t: ActionType = { key: `type_${newId().slice(0, 8)}`, name: "New type", verb: "uses", text: "", abilities: [] };
            changeRules(world.id, (r) => ({ ...r, actionTypes: [...typesOf(r), t] }));
            setOpen(t.key);
          }}
        >
          <Plus size={14} /> Type
        </button>
        {!!rules.actionTypes?.length && (
          <ConfirmButton onConfirm={() => changeRules(world.id, (r) => ({ ...r, actionTypes: undefined }))} confirmLabel="Click again to go back to the built-in six">
            <RotateCcw size={13} /> Built-in six
          </ConfirmButton>
        )}
      </div>
      <ActionTypeList world={world} open={open} setOpen={setOpen} />
    </>
  );
}

export function ActionTypeList({ world, open, setOpen }: { world: World; open: string | null; setOpen: (key: string | null) => void }) {
  const rules = rulesOf(world);
  const all = typesOf(rules);
  const change = (fn: (l: ActionType[]) => ActionType[]) => changeRules(world.id, (r) => ({ ...r, actionTypes: fn(typesOf(r)) }));
  const update = (key: string, p: Partial<ActionType>) => change((l) => l.map((t) => (t.key === key ? { ...t, ...p } : t)));
  return (
    <div className="space-y-2">
      {all.map((t) => {
        const Icon = iconOf(t);
        // The built-in ones speak of the classic six, which a world's own attributes stand in for.
        const rolled = new Set(t.abilities.map((a) => attributeOf(a, rules)?.key ?? a));
        const toggle = (key: Ability) => update(t.key, { abilities: rolled.has(key) ? [...rolled].filter((k) => k !== key) : [...rolled, key] });
        const uses = rules.actions.filter((a) => typeOf(a, rules).key === t.key).length;
        return (
          <RuleCard
            key={t.key}
            open={open === t.key}
            onToggle={() => setOpen(open === t.key ? null : t.key)}
            icon={<Icon size={15} />}
            name={t.name}
            line={typeLine(t, rules)}
            side={uses > 0 && <span className="shrink-0 rounded-full border border-white/10 px-2 py-0.5 text-[11px] text-muted">{uses} {uses === 1 ? "action" : "actions"}</span>}
            onDelete={all.length > 1 ? () => change((l) => l.filter((x) => x.key !== t.key)) : undefined}
          >
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Name" className="w-52">
                <input className="field" value={t.name} onChange={(e) => update(t.key, { name: e.target.value })} />
              </Field>
              <Field label="How it's told" className="w-36">
                <input className="field" value={t.verb} placeholder="uses" title={`Bram ${t.verb || "uses"} …`} onChange={(e) => update(t.key, { verb: e.target.value })} />
              </Field>
              <Field label="Usually resisted with" className="w-48">
                <select className="field" value={(t.resist && attributeOf(t.resist, rules)?.key) ?? ""} onChange={(e) => update(t.key, { resist: e.target.value || undefined })}>
                  <option value="">Goes by the action</option>
                  {attributesOf(rules).map((a) => (
                    <option key={a.key} value={a.key}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="What it is" hint="For whoever tells the story: what using one looks like, and what it isn't.">
              <input className="field" value={t.text} placeholder="Breaking into machines and networks, nothing magical" onChange={(e) => update(t.key, { text: e.target.value })} />
            </Field>
            <Field label="Rolled with" hint="The best of these. None: whatever fits what resists it.">
              <div className="flex flex-wrap gap-1.5">
                {attributesOf(rules).map((a) => (
                  <button key={a.key} onClick={() => toggle(a.key)} className={`rounded-full border px-2.5 py-0.5 text-xs transition ${rolled.has(a.key) ? "border-ember/30 bg-ember/10 text-ember" : "border-white/8 text-muted hover:text-parchment"}`}>
                    {a.name}
                  </button>
                ))}
              </div>
            </Field>
            <div className="space-y-1.5">
              <Tick on={!!t.check} onChange={(v) => update(t.key, { check: v || undefined })} label="It can fail even when nobody resists: a check against 10" />
              <Tick on={!t.slow} onChange={(v) => update(t.key, { slow: v ? undefined : true })} label="Can be used in a fight" title="Healing and attacks always can" />
            </div>
          </RuleCard>
        );
      })}
    </div>
  );
}
