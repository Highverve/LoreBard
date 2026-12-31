import type { InsightRules, World } from "../types";
import { insightRules } from "../lib/strangers";
import { NumberField } from "./NumberField";
import { Tick } from "./ruleParts";
import { changeRules } from "./RulesView";

const TIERS: { key: "some" | "much" | "all"; label: string; shows: string }[] = [
  { key: "some", label: "Decent", shows: "Bars, worn items, level and occupation" },
  { key: "much", label: "Good", shows: "Name, attributes, armor class, coins, XP" },
  { key: "all", label: "High", shows: "Actions, everything carried" },
];

/** What a look at someone new tells: a world's own thresholds. */
export function StrangersPage({ world }: { world: World }) {
  const s = insightRules(world.rules);
  const set = (p: Partial<InsightRules>) => changeRules(world.id, (r) => ({ ...r, insight: { ...insightRules(r), ...p } }));
  return (
    <section className="space-y-4 rounded-2xl border border-white/5 bg-ink-950/30 p-4 text-sm text-muted">
      <Tick on={s.on} onChange={(on) => set({ on })} label="Hide what isn't known" />
      <table className={`text-left ${s.on ? "" : "opacity-40"}`}>
        <thead>
          <tr className="text-xs">
            <th className="pr-6 pb-1 font-normal">Roll</th>
            <th className="pr-6 pb-1 font-normal">From</th>
            <th className="pb-1 font-normal">Shows</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="py-1 pr-6 text-parchment">Low</td>
            <td />
            <td className="py-1">Portrait, awareness, health in words, relationship</td>
          </tr>
          {TIERS.map((t) => (
            <tr key={t.key}>
              <td className="py-1 pr-6 text-parchment">{t.label}</td>
              <td className="py-1 pr-6">
                <NumberField className="field w-20 py-1" aria-label={`${t.label} roll`} integer min={-20} max={60} disabled={!s.on} value={s[t.key]} onChange={(n) => set({ [t.key]: n })} />
              </td>
              <td className="py-1">{t.shows}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={`flex items-center gap-2 ${s.on ? "" : "opacity-40"}`}>
        Look again after
        <NumberField className="field w-20 py-1" aria-label="Hours until another look" integer min={0} max={9999} disabled={!s.on} value={s.hours} onChange={(hours) => set({ hours })} />
        {s.hours === 1 ? "hour" : "hours"}
      </div>
    </section>
  );
}
