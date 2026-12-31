import { Fragment, useState } from "react";
import { RotateCcw } from "lucide-react";
import type { Density, Homes, Location, Monster, PlaceThreat, SpawnRules, World } from "../types";
import { climateOf } from "../lib/climate";
import { THREATS, threatOf } from "../lib/monsters";
import { rulesOf } from "../lib/rules";
import { DEFAULT_SPAWNS, DENSITIES, HABITATS, PLACE_THREATS, densityAt, homesText, spawnRules, threatAt } from "../lib/spawns";
import { LocationTreePicker } from "./LocationTreePicker";
import { NumberField } from "./NumberField";
import { ConfirmButton, Field } from "./form";
import { Tick } from "./ruleParts";
import { changeRules } from "./RulesView";

/** How strong what turns up in a place can be, and how often it does. Until picked, as the place around it. */
export function PlaceDanger({ places, loc, onChange }: { places: Location[]; loc: Location; onChange: (p: Pick<Location, "threat" | "density">) => void }) {
  const others = places.map((l) => (l.id === loc.id ? { ...l, threat: undefined, density: undefined } : l));
  const around = threatAt(others, loc.id);
  const here = loc.threat ?? around;
  return (
    <>
      <select className={`field w-40 ${here && here !== "none" ? threatOf(here).text : ""}`} aria-label="Threat" title="The strongest creature that turns up here" value={loc.threat ?? ""} onChange={(e) => onChange({ threat: (e.target.value || undefined) as PlaceThreat | undefined })}>
        <option value="">Threat: {around ? PLACE_THREATS.find((t) => t.key === around)!.label.toLowerCase() : "not set"}</option>
        {PLACE_THREATS.map((t) => (
          <option key={t.key} value={t.key}>
            {t.key === "none" ? "No threat" : t.label}
          </option>
        ))}
      </select>
      {here && here !== "none" && (
        <select className="field w-40" aria-label="Density" title="How often creatures turn up here" value={loc.density ?? ""} onChange={(e) => onChange({ density: (e.target.value || undefined) as Density | undefined })}>
          <option value="">Density: {DENSITIES.find((d) => d.key === densityAt(others, loc.id))!.label.toLowerCase()}</option>
          {DENSITIES.map((d) => (
            <option key={d.key} value={d.key}>
              {d.label}
            </option>
          ))}
        </select>
      )}
    </>
  );
}

const pill = (on: boolean) => `rounded-full border px-2.5 py-1 text-xs transition ${on ? "border-ember/50 bg-ember/10 text-parchment" : "border-white/10 text-muted hover:border-white/30"}`;
const without = <T,>(list: T[] | undefined, x: T) => { const l = (list ?? []).filter((y) => y !== x); return l.length ? l : undefined; };

/** Where a creature lives, and when it's about. */
export function HomesField({ monster: m, world, onChange }: { monster: Monster; world?: World; onChange: (p: Pick<Monster, "homes" | "active">) => void }) {
  const h = m.homes ?? {};
  const set = (p: Partial<Homes>) => onChange({ homes: { ...h, ...p } });
  const own = (h.kinds ?? []).filter((k) => !HABITATS.some((x) => x.key === k));
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const words = [...new Set(draft.split(",").map((w) => w.trim().toLowerCase()).filter(Boolean))];
    const kinds = [...(h.kinds ?? []).filter((k) => !own.includes(k)), ...words];
    set({ kinds: kinds.length ? kinds : undefined });
    setDraft(null);
  };
  const climates = world ? climateOf(world).climates : [];
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-4">
        <Tick on={!!h.anywhere} onChange={(v) => set({ anywhere: v || undefined })} label="Anywhere" />
        <select className="field w-36" aria-label="When it's about" value={m.active ?? ""} onChange={(e) => onChange({ active: (e.target.value || undefined) as Monster["active"] })}>
          <option value="">Day and night</option>
          <option value="day">Day</option>
          <option value="night">Night</option>
        </select>
        <span className="text-xs text-parchment/75">{homesText(m, world)}</span>
      </div>
      {!h.anywhere && (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            {HABITATS.map((x) => {
              const on = !!h.kinds?.includes(x.key);
              return (
                <button key={x.key} type="button" aria-pressed={on} className={pill(on)} onClick={() => set({ kinds: on ? without(h.kinds, x.key) : [...(h.kinds ?? []), x.key] })}>
                  {x.label}
                </button>
              );
            })}
            <input className="field w-44 px-2.5 py-1 text-xs" placeholder="Other words…" title="Looked for in a place's name and description" value={draft ?? own.join(", ")} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
          </div>
          {climates.length > 0 && (
            <Field label="Climates">
              <div className="flex flex-wrap gap-1.5">
                {climates.map((c) => {
                  const on = !!h.climates?.includes(c.id);
                  return (
                    <button key={c.id} type="button" aria-pressed={on} className={pill(on)} onClick={() => set({ climates: on ? without(h.climates, c.id) : [...(h.climates ?? []), c.id] })}>
                      {c.name}
                    </button>
                  );
                })}
              </div>
            </Field>
          )}
          {!!world?.locations.length && (
            <Field label="Places">
              <LocationTreePicker locations={world.locations} selected={(h.placeIds ?? []).filter((id) => world.locations.some((l) => l.id === id))} onChange={(ids) => { const all = [...(h.placeIds ?? []).filter((id) => !world.locations.some((l) => l.id === id)), ...ids]; set({ placeIds: all.length ? all : undefined }); }} />
            </Field>
          )}
        </>
      )}
    </div>
  );
}

const AMBUSHES: { on: "travel" | "ambush" | "dark"; title: string; fields: { key: keyof SpawnRules["times"]; label?: string; title: string }[] }[] = [
  { on: "travel", title: "Travelling", fields: [{ key: "travel", title: "Of the spawn chance there, once on the road for 4 hours" }] },
  { on: "ambush", title: "Resting", fields: [{ key: "long", label: "Long", title: "Of the spawn chance there" }, { key: "short", label: "Short", title: "Of the spawn chance there" }] },
  { on: "dark", title: "Night", fields: [{ key: "night", title: "Of the chance by day" }] },
];

/** How often creatures turn up by themselves in a world. */
export function SpawnsPage({ world }: { world: World }) {
  const s = spawnRules(world);
  const set = (p: Partial<SpawnRules>) => changeRules(world.id, (r) => ({ ...r, spawns: { ...r.spawns, ...p } }));
  return (
    <section className="space-y-4 rounded-2xl border border-white/5 bg-ink-950/30 p-4">
      <div className="flex items-center">
        <h4 className="font-display text-lg text-parchment">Spawn chances</h4>
        {!!rulesOf(world).spawns && JSON.stringify(s) !== JSON.stringify(DEFAULT_SPAWNS) && (
          <span className="ml-auto">
            <ConfirmButton onConfirm={() => changeRules(world.id, (r) => ({ ...r, spawns: undefined }))} confirmLabel="Click again to go back to the usual">
              <RotateCcw size={13} /> The usual
            </ConfirmButton>
          </span>
        )}
      </div>
      <table className="text-sm">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="pr-4 pb-1.5 font-normal">Threat</th>
            {DENSITIES.map((d) => (
              <th key={d.key} className="pr-5 pb-1.5 font-normal">
                {d.label}
              </th>
            ))}
            <th className="pb-1.5 font-normal" title="How long it stays about after turning up. 0: for good">
              Stays
            </th>
          </tr>
        </thead>
        <tbody>
          {THREATS.map((t) => (
            <tr key={t.key}>
              <td className={`pr-4 py-1 ${t.text}`}>{t.label}</td>
              {DENSITIES.map((d) => (
                <td key={d.key} className="pr-5 py-1 tabular-nums text-muted">
                  {d.key === "normal" ? (
                    <span className="flex items-center gap-1">
                      <NumberField className="field w-16 py-1" aria-label={`${t.label} chance`} min={0} max={100} value={s.chances[t.key]} onChange={(n) => set({ chances: { ...s.chances, [t.key]: n } })} />%
                    </span>
                  ) : (
                    `${Math.min(100, Math.round(s.chances[t.key] * d.times * 10) / 10)}%`
                  )}
                </td>
              ))}
              <td className="py-1 text-muted">
                <span className="flex items-center gap-1">
                  <NumberField className="field w-20 py-1" aria-label={`${t.label} stays`} integer min={0} max={99999} value={s.stays[t.key]} onChange={(n) => set({ stays: { ...s.stays, [t.key]: n } })} />
                  {s.stays[t.key] ? "hours" : "for good"}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted">
        <span className="flex items-center gap-2">
          New roll every
          <NumberField className="field w-20" integer min={0} max={9999} value={s.hours} onChange={(hours) => set({ hours })} />
          {s.hours === 1 ? "hour" : "hours"}
        </span>
      </div>
      <div className="space-y-2 border-t border-white/5 pt-4">
        <h4 className="pb-1 font-display text-lg text-parchment">Ambushes</h4>
        <div className="grid w-fit grid-cols-[auto_auto_auto] items-center gap-x-5 gap-y-2 text-sm text-muted">
          {AMBUSHES.map((a) => (
            <Fragment key={a.title}>
              <Tick on={s[a.on]} onChange={(v) => set({ [a.on]: v })} label={a.title} />
              {a.fields.map((f) => (
                <label key={f.key} className={`flex items-center justify-end gap-1.5 ${s[a.on] ? "" : "opacity-40"} ${a.fields.length === 1 ? "col-start-2" : ""}`} title={f.title}>
                  {f.label}
                  <NumberField className="field w-20 py-1" aria-label={`${a.title} ${f.label ?? ""}`.trim()} integer min={0} max={1000} disabled={!s[a.on]} value={s.times[f.key]} onChange={(n) => set({ times: { ...s.times, [f.key]: n } })} />%
                </label>
              ))}
              {a.fields.length === 1 && <span />}
            </Fragment>
          ))}
        </div>
        <div className="flex items-center gap-2 pt-1 text-sm text-muted">
          Breather after one
          <NumberField className="field w-20" integer min={0} max={9999} value={s.quiet} onChange={(quiet) => set({ quiet })} />
          {s.quiet === 1 ? "hour" : "hours"}
        </div>
      </div>
    </section>
  );
}
