import type { PocketRules, World } from "../types";
import { RARITIES } from "../lib/items";
import { pocketRules } from "../lib/pockets";
import { NumberField } from "./NumberField";
import { changeRules } from "./RulesView";

const MORE: { key: Exclude<keyof PocketRules, "rarity">; label: string; title?: string }[] = [
  { key: "coins", label: "Coins" },
  { key: "worn", label: "Worn or held", title: "Added" },
  { key: "more", label: "Each more", title: "Added for every thing taken before, in the same place" },
  { key: "unaware", label: "Unaware", title: "Taken off" },
  { key: "suspicious", label: "Suspicious", title: "Taken off" },
  { key: "hours", label: "On guard (hours)", title: "How long someone who caught you can't be stolen from" },
];
const SIGN: Partial<Record<keyof PocketRules, string>> = { worn: "+", more: "+", unaware: "−", suspicious: "−" };

/** What it takes to steal something, by what it is and how. */
export function StealingPage({ world }: { world: World }) {
  const p = pocketRules(world.rules);
  const set = (change: Partial<PocketRules>) => changeRules(world.id, (r) => ({ ...r, pockets: { ...pocketRules(r), ...change } }));
  const row = (label: string, value: number, onChange: (n: number) => void, sign = "", title?: string) => (
    <label key={label} title={title} className="flex items-center gap-2">
      <span className="w-28 text-parchment">{label}</span>
      <span className="w-2 text-right">{sign}</span>
      <NumberField className="field w-20 py-1" aria-label={label} integer min={0} max={99} value={value} onChange={onChange} />
    </label>
  );
  return (
    <section className="rounded-2xl border border-white/5 bg-ink-950/30 p-4 text-sm text-muted">
      <h4 className="mb-3 font-display text-lg text-parchment">Difficulty to steal</h4>
      <div className="flex flex-wrap gap-x-12 gap-y-4">
        <div className="space-y-2">{RARITIES.map((r) => row(r.label, p.rarity[r.key], (n) => set({ rarity: { ...p.rarity, [r.key]: n } })))}</div>
        <div className="space-y-2">{MORE.map((m) => row(m.label, p[m.key], (n) => set({ [m.key]: n }), SIGN[m.key], m.title))}</div>
      </div>
    </section>
  );
}
