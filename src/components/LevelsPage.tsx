import { RotateCcw } from "lucide-react";
import type { BarGrowth, LevelRules, Rules, World, XpRules } from "../types";
import { DEFAULT_LEVELS, DEFAULT_XP, growthText, levelRules, xpRules, xpToNext } from "../lib/levels";
import { attributeOf, attributesOf, rulesOf } from "../lib/rules";
import { THREATS } from "../lib/monsters";
import { QUEST_TIERS } from "../lib/quests";
import { NumberField } from "./NumberField";
import { ConfirmButton, Field } from "./form";
import { changeRules } from "./RulesView";

const PACES: Record<LevelRules["pace"], string> = { fast: "Faster", even: "Same", slow: "Slower" };

const XP_PARTS: { title: string; of: [keyof XpRules, string][] }[] = [
  { title: "Foes", of: THREATS.map((t) => [t.key, t.label]) },
  { title: "Quests", of: [...QUEST_TIERS.map((t): [keyof XpRules, string] => [t.key, t.label]), ["step", "Each step"]] },
  { title: "Exploring", of: [["place", "New place"], ["hard", "Hard try"], ["found", "Find or lore"]] },
];

/** How levels work in a world: how far and how fast, the points they bring, and how bars grow. */
export function LevelsPage({ world }: { world: World }) {
  const rules = rulesOf(world);
  const l = levelRules(rules);
  const set = (p: Partial<LevelRules>) => changeRules(world.id, (r) => ({ ...r, levels: { ...r.levels, ...p } }));
  const xp = xpRules(rules);
  // Only what differs from the usual is kept.
  const setXp = (k: keyof XpRules, n: number) => {
    const { [k]: _, ...rest } = l.xp ?? {};
    const next: Partial<XpRules> = n === DEFAULT_XP[k] ? rest : { ...rest, [k]: n };
    set({ xp: Object.keys(next).length ? next : undefined });
  };
  const setBar = (key: string, grows: BarGrowth | undefined) => changeRules(world.id, (r) => ({ ...r, bars: r.bars.map((b) => (b.key === key ? { ...b, grows } : b)) }));
  const own = JSON.stringify(l) !== JSON.stringify(DEFAULT_LEVELS);
  const total = Array.from({ length: l.cap - 1 }, (_, i) => xpToNext(i + 1, rules)).reduce((n, x) => n + x, 0);
  const shown = [...new Set([1, 2, 5, 10, 15, 20, 30, 50, l.cap - 1])].filter((n) => n >= 1 && n < l.cap).sort((a, b) => a - b);
  return (
    <div className="space-y-4">
      <section className="space-y-4 rounded-2xl border border-white/5 bg-ink-950/30 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Highest level" className="w-28">
            <NumberField className="field" integer min={1} max={100} value={l.cap} onChange={(cap) => set({ cap })} />
          </Field>
          <Field label="First Level Up XP" className="w-36">
            <NumberField className="field" integer min={1} max={100000} value={l.first} onChange={(first) => set({ first })} />
          </Field>
          <Field label="Later levels" className="w-36">
            <select className="field" value={l.pace} onChange={(e) => set({ pace: e.target.value as LevelRules["pace"] })}>
              {Object.entries(PACES).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          {own && (
            <ConfirmButton onConfirm={() => changeRules(world.id, (r) => ({ ...r, levels: undefined }))} confirmLabel="Click again to go back to the usual">
              <RotateCcw size={13} /> The usual
            </ConfirmButton>
          )}
        </div>
        {l.cap > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
            XP needed:
            {shown.map((n) => (
              <span key={n} className="rounded-full border border-white/8 px-2 py-0.5 tabular-nums">
                {n} to {n + 1}: <span className="text-parchment">{xpToNext(n, rules).toLocaleString()}</span>
              </span>
            ))}
            <span>{total.toLocaleString()} in all</span>
          </div>
        )}
      </section>

      <section className="space-y-3 rounded-2xl border border-white/5 bg-ink-950/30 p-4">
        <h4 className="font-display text-lg text-parchment">XP rewards</h4>
        {XP_PARTS.map((p) => (
          <div key={p.title} className="flex flex-wrap items-end gap-3">
            <span className="w-20 pb-2.5 text-sm text-muted">{p.title}</span>
            {p.of.map(([k, label]) => (
              <Field key={k} label={label} className="w-24">
                <NumberField className="field" integer min={0} max={100000} value={xp[k]} onChange={(n) => setXp(k, n)} />
              </Field>
            ))}
          </div>
        ))}
      </section>

      <section className="space-y-3 rounded-2xl border border-white/5 bg-ink-950/30 p-4">
        <h4 className="font-display text-lg text-parchment">Attribute points</h4>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <NumberField className="field w-20" integer min={0} max={20} value={l.points} onChange={(points) => set({ points })} />
          {l.points === 1 ? "point" : "points"} every
          <NumberField className="field w-20" integer min={1} max={100} value={l.every} onChange={(every) => set({ every })} />
          {l.every === 1 ? "level" : "levels"}, up to
          <NumberField className="field w-20" integer min={1} max={99} value={l.top} onChange={(top) => set({ top })} />
          in one attribute
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-white/5 bg-ink-950/30 p-4">
        <h4 className="font-display text-lg text-parchment">Skill points</h4>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <NumberField className="field w-20" integer min={0} max={20} value={l.skills} onChange={(skills) => set({ skills })} />
          {l.skills === 1 ? "point" : "points"} every
          <NumberField className="field w-20" integer min={1} max={100} value={l.skillEvery} onChange={(skillEvery) => set({ skillEvery })} />
          {l.skillEvery === 1 ? "level" : "levels"}, up to rank
          <NumberField className="field w-20" integer min={0} max={20} value={l.ranks} onChange={(ranks) => set({ ranks })} />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          Learning an action costs
          <NumberField className="field w-20" integer min={1} max={99} value={l.learnCost} onChange={(learnCost) => set({ learnCost })} />
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-white/5 bg-ink-950/30 p-4">
        <h4 className="font-display text-lg text-parchment">What each level adds to the bars</h4>
        <GrowthRow name="HP" grows={l.hp} rules={rules} onChange={(hp) => set({ hp: hp ?? DEFAULT_LEVELS.hp })} />
        {rules.bars.map((b) => (
          <GrowthRow key={b.key} name={b.name || "Unnamed"} color={b.color} grows={b.grows} rules={rules} tenth onChange={(g) => setBar(b.key, g)} />
        ))}
      </section>
    </div>
  );
}

function GrowthRow({ name, color, grows, rules, tenth, onChange }: { name: string; color?: string; grows: BarGrowth | undefined; rules: Rules; tenth?: boolean; onChange: (g: BarGrowth | undefined) => void }) {
  const kind = !grows ? "tenth" : !grows.add && !grows.by ? "none" : "set";
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted" title={`Each level adds ${growthText(grows, rules)}`}>
      <span className="flex w-36 items-center gap-2 truncate text-parchment">
        <span className="size-2 shrink-0 rounded-full" style={{ background: color ?? "#f43f5e" }} /> {name}
      </span>
      <select className="field w-44" aria-label={`How ${name} grows`} value={kind} onChange={(e) => onChange(e.target.value === "tenth" ? undefined : e.target.value === "none" ? { add: 0 } : { add: 2 })}>
        {tenth && <option value="tenth">10% of max</option>}
        <option value="set">Custom amount</option>
        <option value="none">Nothing</option>
      </select>
      {kind === "set" && (
        <>
          <NumberField className="field w-20" integer min={grows!.by ? 0 : 1} max={999} value={grows!.add} onChange={(add) => onChange({ ...grows!, add })} />
          plus
          <select className="field w-52" aria-label={`What adds to ${name}`} value={(grows!.by && attributeOf(grows!.by, rules)?.key) ?? ""} onChange={(e) => onChange({ add: grows!.add || (e.target.value ? 0 : 1), by: e.target.value || undefined })}>
            <option value="">Nothing</option>
            {attributesOf(rules).map((a) => (
              <option key={a.key} value={a.key}>
                {a.name} modifier
              </option>
            ))}
          </select>
        </>
      )}
    </div>
  );
}
