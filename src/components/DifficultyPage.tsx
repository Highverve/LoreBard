import { Fragment } from "react";
import { ChevronLeft, ChevronRight, Copy, Plus, RotateCcw, Star } from "lucide-react";
import type { DeathRules, Difficulty, ID, Rules, World } from "../types";
import { DEFAULT_DIFFICULTIES, difficultiesOf, newDifficulty, usualDifficulty } from "../lib/difficulty";
import { rulesOf } from "../lib/rules";
import { NumberField } from "./NumberField";
import { ConfirmButton, DeleteIcon } from "./form";
import { changeRules } from "./RulesView";

type Numeric = { [K in keyof Difficulty]-?: Difficulty[K] extends number ? K : never }[keyof Difficulty];
type Row = { key: Numeric; label: string; title?: string; /** Still counts where nobody fights. */ calm?: boolean } & ({ unit?: "%"; min: number; max: number } | { picks: [number, string][] } | { slide: true });

const percent = { unit: "%" as const, min: 0, max: 1000 };
const ROWS: { title: string; rows: Row[] }[] = [
  {
    title: "Foes",
    rows: [
      { key: "hp", label: "HP", title: "Of creatures, as they turn up", ...percent, min: 1 },
      { key: "damage", label: "Damage", title: "At least 1 a hit", ...percent },
      { key: "hit", label: "To hit", min: -20, max: 20 },
      { key: "heavy", label: "Attacks", title: "Which ones they pick, when they have several", picks: [[-2, "Lightest"], [-1, "Lighter"], [0, "Any"], [1, "Heavier"], [2, "Heaviest"]] },
      { key: "tactics", label: "Targets", title: "Whom they go for", picks: [[-1, "Random"], [0, "By instinct"], [1, "Weakest"]] },
      { key: "flee", label: "Fleeing", picks: [[1, "Often"], [0, "Normal"], [-1, "Rarely"], [-2, "Never"]] },
    ],
  },
  {
    title: "Encounters",
    rows: [
      { key: "spawns", label: "Spawn chance", ...percent },
      { key: "ambush", label: "Ambush chance", title: "On the road and at rest", ...percent },
      { key: "enhanced", label: "Enhanced", title: "How often one stands out from its kind. 0: never, and no titles", ...percent },
      { key: "equipped", label: "Equipped", title: "How often one has gear on it", ...percent },
      { key: "watch", label: "Watchfulness", title: "Added to their rolls to notice you", min: -20, max: 20, calm: true },
      { key: "strange", label: "Strangers", title: "Taken off your rolls to make out people and creatures", min: -20, max: 20, calm: true },
      { key: "steal", label: "Stealing", title: "Added to what it takes to steal from someone", min: -20, max: 20, calm: true },
      { key: "group", label: "Group size", title: "Added when several can come at once", min: -10, max: 10 },
      { key: "threat", label: "Threat", title: "Steps up or down for the strongest creature a place can have. Safe places stay safe", min: -4, max: 4 },
      { key: "dark", label: "Threat at night", title: "Added to it after dark", min: -4, max: 4 },
    ],
  },
  {
    title: "You",
    rows: [
      { key: "xp", label: "XP", ...percent, calm: true },
      { key: "loot", label: "Loot", title: "Containers and the slain", ...percent, calm: true },
      { key: "checks", label: "Checks", title: "Added to the rolls of you and your group", min: -20, max: 20, calm: true },
      { key: "assist", label: "Assistance", title: "How often what you lack turns up, and fewer foes come where you're outmatched. 0%: never", slide: true, calm: true },
    ],
  },
];
const DEATHS: [DeathRules["mode"], string][] = [["out", "Knocked out"], ["back", "Checkpoint"], ["dead", "Permanent"]];

/** The levels of difficulty a world has to choose from, side by side. */
export function DifficultyPage({ world }: { world: World }) {
  const rules = rulesOf(world);
  const all = difficultiesOf(rules);
  const usual = usualDifficulty(rules).id;
  const save = (fn: (all: Difficulty[]) => Difficulty[]) => changeRules(world.id, (r) => ({ ...r, difficulties: fn(difficultiesOf(r)) }));
  const set = (id: ID, p: Partial<Difficulty>) => save((l) => l.map((d) => (d.id === id ? { ...d, ...p } : d)));
  const move = (i: number, by: number) => save((l) => { const next = [...l]; const [d] = next.splice(i, 1); next.splice(i + by, 0, d); return next; });
  const cell = "px-1.5 py-1";
  const field = "field w-full min-w-24 px-2 py-1 text-sm";
  return (
    <section className="space-y-4 rounded-2xl border border-white/5 bg-ink-950/30 p-4">
      <div className="flex items-center gap-2">
        <h4 className="font-display text-lg text-parchment">Levels of difficulty</h4>
        <span className="ml-auto flex gap-2">
          {!!rules.difficulties && JSON.stringify(all) !== JSON.stringify(DEFAULT_DIFFICULTIES) && (
            <ConfirmButton onConfirm={() => changeRules(world.id, (r) => ({ ...r, difficulties: undefined }))} confirmLabel="Click again to go back to the usual">
              <RotateCcw size={13} /> The usual
            </ConfirmButton>
          )}
          <button className="btn-ghost" onClick={() => save((l) => [...l, newDifficulty()])}>
            <Plus size={14} /> Level
          </button>
        </span>
      </div>
      <div className="overflow-x-auto pb-2">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th />
              {all.map((d, i) => (
                <th key={d.id} className={`${cell} font-normal`}>
                  <div className="flex items-center justify-between text-muted">
                    <button className={`icon-btn p-1 ${d.id === usual ? "text-ember" : ""}`} aria-pressed={d.id === usual} title={d.id === usual ? "New adventures start on this" : "Start new adventures on this"} onClick={() => save((l) => l.map((x) => ({ ...x, usual: x.id === d.id || undefined })))}>
                      <Star size={13} fill={d.id === usual ? "currentColor" : "none"} />
                    </button>
                    <button className="icon-btn p-1" title="Move left" disabled={!i} onClick={() => move(i, -1)}>
                      <ChevronLeft size={13} />
                    </button>
                    <button className="icon-btn p-1" title="Move right" disabled={i === all.length - 1} onClick={() => move(i, 1)}>
                      <ChevronRight size={13} />
                    </button>
                    <button className="icon-btn p-1" title={`Copy ${d.name}`} onClick={() => save((l) => [...l.slice(0, i + 1), newDifficulty(d), ...l.slice(i + 1)])}>
                      <Copy size={13} />
                    </button>
                    <DeleteIcon className="icon-btn p-1" size={13} title={`Delete ${d.name}`} disabled={all.length < 2} onConfirm={() => save((l) => l.filter((x) => x.id !== d.id))} />
                  </div>
                  <input className={`${field} mt-1 font-display text-base`} aria-label="Name" value={d.name} onChange={(e) => set(d.id, { name: e.target.value })} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="pr-3 text-muted">Combat</td>
              {all.map((d) => (
                <td key={d.id} className={cell}>
                  <select className={field} aria-label={`${d.name}: combat`} value={d.combat ? "on" : "off"} onChange={(e) => set(d.id, { combat: e.target.value === "on" })}>
                    <option value="on">On</option>
                    <option value="off">Off</option>
                  </select>
                </td>
              ))}
            </tr>
            {ROWS.map((g) => (
              <Fragment key={g.title}>
                <tr>
                  <td colSpan={all.length + 1} className="pt-4 pb-1 text-[11px] font-semibold tracking-wider text-muted uppercase">
                    {g.title}
                  </td>
                </tr>
                {g.rows.map((r) => (
                  <tr key={r.key}>
                    <td className="pr-3 whitespace-nowrap text-muted" title={r.title}>
                      {r.label}
                    </td>
                    {all.map((d) => {
                      const off = !d.combat && !r.calm;
                      const name = `${d.name}: ${r.label.toLowerCase()}`;
                      return (
                        <td key={d.id} className={`${cell} ${off ? "opacity-35" : ""}`}>
                          {"picks" in r ? (
                            <select className={field} aria-label={name} disabled={off} value={d[r.key]} onChange={(e) => set(d.id, { [r.key]: Number(e.target.value) })}>
                              {r.picks.map(([n, label]) => (
                                <option key={n} value={n}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          ) : "slide" in r ? (
                            <span className="flex items-center gap-2 text-xs text-muted">
                              <input type="range" className="w-full min-w-16 accent-amber-500" aria-label={name} disabled={off} min={0} max={100} step={5} value={d[r.key]} onChange={(e) => set(d.id, { [r.key]: Number(e.target.value) })} />
                              <span className="w-9 text-right tabular-nums">{d[r.key]}%</span>
                            </span>
                          ) : (
                            <span className="flex items-center gap-1 text-xs text-muted">
                              <NumberField className={field} aria-label={name} disabled={off} integer min={r.min} max={r.max} value={d[r.key]} onChange={(n) => set(d.id, { [r.key]: n })} />
                              <span className="w-3">{r.unit}</span>
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
            <tr>
              <td className="pr-3 text-muted">Death</td>
              {all.map((d) => (
                <td key={d.id} className={cell}>
                  <select className={field} aria-label={`${d.name}: death`} value={d.death ?? ""} onChange={(e) => set(d.id, { death: (e.target.value || undefined) as Difficulty["death"] })}>
                    <option value="">As the world</option>
                    {DEATHS.map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Picks one of a world's levels. */
export function DifficultySelect({ rules, value, onChange, className }: { rules: Rules; value: ID; onChange: (id: ID) => void; className: string }) {
  return (
    <select className={className} aria-label="Difficulty" title="Difficulty" value={value} onChange={(e) => onChange(e.target.value)}>
      {difficultiesOf(rules).map((d) => (
        <option key={d.id} value={d.id} className="bg-ink-900 text-parchment">
          {d.name || "Unnamed"}
        </option>
      ))}
    </select>
  );
}
