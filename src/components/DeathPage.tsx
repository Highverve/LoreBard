import { RotateCcw } from "lucide-react";
import type { DeathRules, ItemKind, World } from "../types";
import { DEFAULT_DEATH, deathRules } from "../lib/death";
import { rulesOf } from "../lib/rules";
import { Range } from "./Amounts";
import { NumberField } from "./NumberField";
import { ConfirmButton, Field } from "./form";
import { EffectUses, Tick } from "./ruleParts";
import { changeRules } from "./RulesView";

const MODES: { key: DeathRules["mode"]; label: string }[] = [
  { key: "out", label: "Knocked out" },
  { key: "back", label: "Checkpoint" },
  { key: "dead", label: "Permanent" },
];
const KINDS: { key: ItemKind; label: string }[] = [
  { key: "weapon", label: "Weapons" },
  { key: "armor", label: "Armor" },
  { key: "consumable", label: "Consumables" },
  { key: "misc", label: "Misc" },
];

function Percent({ label, value, min = 0, onChange }: { label: string; value: number; min?: number; onChange: (n: number) => void }) {
  return (
    <Field label={label}>
      <span className="flex items-center gap-1.5 text-xs text-muted">
        <NumberField className="field w-20" aria-label={label} integer min={min} max={100} value={value} onChange={onChange} />%
      </span>
    </Field>
  );
}

const chip = (on: boolean) => `rounded-lg px-2.5 py-1 text-xs transition ${on ? "bg-ember/20 text-ember" : "bg-white/4 text-muted hover:text-parchment"}`;

/** What going down does in a world, and what it costs. */
export function DeathPage({ world }: { world: World }) {
  const d = deathRules(world);
  const set = (p: Partial<DeathRules>) => changeRules(world.id, (r) => ({ ...r, death: { ...r.death, ...p } }));
  const card = "space-y-4 rounded-2xl border border-white/5 bg-ink-950/30 p-4";
  return (
    <>
      <section className={card}>
        <div className="flex flex-wrap items-center gap-2">
          {MODES.map((m) => (
            <button key={m.key} aria-pressed={d.mode === m.key} onClick={() => set({ mode: m.key })} className={`rounded-xl px-4 py-2 text-sm transition ${d.mode === m.key ? "bg-ember/20 text-ember" : "bg-white/4 text-muted hover:text-parchment"}`}>
              {m.label}
            </button>
          ))}
          {!!rulesOf(world).death && JSON.stringify(d) !== JSON.stringify(DEFAULT_DEATH) && (
            <span className="ml-auto">
              <ConfirmButton onConfirm={() => changeRules(world.id, (r) => ({ ...r, death: undefined }))} confirmLabel="Click again to go back to the usual">
                <RotateCcw size={13} /> The usual
              </ConfirmButton>
            </span>
          )}
        </div>
        {d.mode !== "back" && (
          <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
            <Percent label="Starting HP" min={1} value={d.health} onChange={(health) => set({ health })} />
            <Field label="Hours lost">
              <Range label="Hours lost" value={d.hours} max={999} onChange={(hours) => set({ hours })} />
            </Field>
            {d.mode === "dead" && <Percent label="Companions die" value={d.companions} onChange={(companions) => set({ companions })} />}
          </div>
        )}
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Tick on={d.helpYou} onChange={(helpYou) => set({ helpYou })} label="Companions get you up" title="At 1 HP, once a fight is won or when you go down outside one" />
          <Tick on={d.helpThem} onChange={(helpThem) => set({ helpThem })} label="Fallen companions get up" title="At 1 HP, once a fight is won" />
        </div>
      </section>
      {d.mode === "out" && (
        <>
          <section className={card}>
            <h4 className="font-display text-lg text-parchment">Losses</h4>
            <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
              <Percent label="Coins" value={d.coins} onChange={(coins) => set({ coins })} />
              <Percent label="XP" value={d.xp} onChange={(xp) => set({ xp })} />
              <Percent label="Gear wear" value={d.wear} onChange={(wear) => set({ wear })} />
              <Field label="Items">
                <Range label="Items" value={d.items} max={99} onChange={(items) => set({ items })} />
              </Field>
              <Field label="Stack lost %">
                <Range label="Stack lost" value={d.stack} max={100} onChange={(stack) => set({ stack })} />
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button className={chip(!d.kinds.length)} aria-pressed={!d.kinds.length} onClick={() => set({ kinds: [] })}>
                Any kind
              </button>
              {KINDS.map((k) => {
                const on = d.kinds.includes(k.key);
                return (
                  <button key={k.key} className={chip(on)} aria-pressed={on} onClick={() => set({ kinds: on ? d.kinds.filter((x) => x !== k.key) : [...d.kinds, k.key] })}>
                    {k.label}
                  </button>
                );
              })}
              <span className="ml-3">
                <Tick on={d.worn} onChange={(worn) => set({ worn })} label="Equipped too" />
              </span>
            </div>
          </section>
          <section className={card}>
            <h4 className="font-display text-lg text-parchment">Effects</h4>
            <EffectUses value={d.effects} rules={rulesOf(world)} action plain name="Weakened by the fall" onChange={(effects) => set({ effects })} />
          </section>
        </>
      )}
    </>
  );
}
