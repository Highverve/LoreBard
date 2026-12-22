import { useMemo, useRef, useState } from "react";
import { ChevronRight, CloudSun, Loader2, MapPin, Plus, RotateCcw, Sparkles, Square, Thermometer, X } from "lucide-react";
import type { Climate, ID, TempScale, WeatherEffect, WeatherType, World, WorldClimate, YearCurve } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { calendarOf, dateLabel, dayMinutes, timeOfDayLabel } from "../lib/calendar";
import { BASE_CLIMATES, climateFor, climateFrom, climateOf, feelOf, isNight, plainLook, regionsOf, sharesAt, skyAt, winterOf } from "../lib/climate";
import { curveRange, fromSeasons, yearValue } from "../lib/curves";
import { generateClimate, generateOneClimate, generateWeather, withClimate } from "../lib/climategen";
import { BEHAVIORS, hasScene } from "../lib/particles";
import { degrees, fromScale, scaleOf, spanFromScale, spanToScale, tidy, toScale } from "../lib/temperature";
import { NumberField } from "./NumberField";
import { ConfirmButton, DeleteIcon, TextArea, TextInput } from "./form";
import { YearGraph, niceTicks } from "./YearGraph";
import { WeatherCanvas, WeatherIcon, weatherTint } from "./WeatherLayer";

type Page = "regions" | "climates" | "weather";

/** The Climate tab: one world's climates, the weather in them, and which region has which. */
export function ClimateView() {
  const worlds = useStore((s) => s.worlds);
  const worldId = useStore((s) => (s.view.kind === "climate" ? s.view.worldId : undefined));
  const [page, setPage] = useState<Page>("regions");
  const world = (worldId && worlds[worldId]) || Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name))[0];
  const wc = world && climateOf(world);
  const pages: { key: Page; label: string; count: number }[] = wc
    ? [
        { key: "regions", label: "Regions", count: regionsOf(world).length },
        { key: "climates", label: "Climates", count: wc.climates.length },
        { key: "weather", label: "Weather", count: wc.weathers.length },
      ]
    : [];
  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-white/6 px-6 py-4">
        <h1 className="font-display text-2xl text-parchment">Climate{world ? `: ${world.name}` : ""}</h1>
        <p className="text-sm text-muted">How warm each region is and what weather it gets through the year. Adventures roll their weather from this.</p>
      </header>
      <div className="flex gap-1 px-6 pt-3">
        {pages.map((p) => (
          <button key={p.key} onClick={() => setPage(p.key)} className={`rounded-lg px-3 py-1.5 text-sm transition ${page === p.key ? "bg-white/8 text-parchment" : "text-muted hover:text-parchment"}`}>
            {p.label} <span className="text-xs text-muted tabular-nums">{p.count}</span>
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {world ? <Pages key={world.id} world={world} page={page} setPage={setPage} /> : <p className="text-sm text-muted">Create a world first, in the Worlds tab.</p>}
      </div>
    </div>
  );
}

/** Runs one model job at a time, with Stop and an error line. */
function useJob() {
  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const run = async (label: string, job: (signal: AbortSignal) => Promise<void>) => {
    const ctrl = new AbortController();
    abort.current = ctrl;
    setRunning(label);
    setError(null);
    try {
      await job(ctrl.signal);
    } catch (err) {
      if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(null);
    }
  };
  return { running, error, run, stop: () => abort.current?.abort() };
}

function Pages({ world, page, setPage }: { world: World; page: Page; setPage: (p: Page) => void }) {
  const settings = useStore((s) => s.settings);
  const scale = scaleOf(world, settings.appearance.temperature);
  const wc = climateOf(world);
  const cal = calendarOf(world);
  const job = useJob();
  // From the store, not this render's copy: a generator may finish after other edits.
  const save = (fn: (wc: WorldClimate, w: World) => WorldClimate) => {
    const st = useStore.getState();
    const w = st.worlds[world.id];
    if (w) st.saveWorld({ ...w, climate: fn(climateOf(w), w) });
  };
  const [idea, setIdea] = useState("");
  const [open, setOpen] = useState<ID | null>(null);

  const setClimate = (id: ID, patch: Partial<Climate>) => save((c) => ({ ...c, climates: c.climates.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const setWeather = (id: ID, patch: Partial<WeatherType>) => save((c) => ({ ...c, weathers: c.weathers.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const addClimate = (key: string) => {
    const base = BASE_CLIMATES.find((b) => b.key === key);
    const made: Climate = base ? { ...climateFrom(base, cal), id: newId() } : { id: newId(), name: "New climate", description: "", temps: fromSeasons([2, 11, 20, 11], winterOf(cal)), swing: 8, chances: { clear: { points: [{ at: 0.25, value: 10 }, { at: 0.75, value: 10 }] } } };
    save((c) => withClimate(c, made));
    setOpen(made.id);
  };
  const generateNew = () =>
    page === "climates"
      ? job.run("Making a climate…", async (signal) => {
          const made = await generateOneClimate(settings, world, idea, undefined, signal);
          if (signal.aborted) return;
          save((c) => withClimate(c, made));
          setOpen(made.id);
          setIdea("");
        })
      : job.run("Making weather…", async (signal) => {
          const { weather, chances } = await generateWeather(settings, world, idea, signal);
          if (signal.aborted) return;
          save((c) => ({ ...c, weathers: [...c.weathers, weather], climates: c.climates.map((x) => (chances[x.id] ? { ...x, chances: { ...x.chances, [weather.id]: chances[x.id] } } : x)) }));
          setOpen(weather.id);
          setIdea("");
        });

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-ember/15 bg-ember/5 p-4">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] uppercase tracking-wider text-muted">{world.climate ? "This world’s climates" : "Built-in climates, picked from the regions’ names"}</div>
          <div className="text-sm text-parchment">{wc.climates.map((c) => c.name).join(", ")}</div>
        </div>
        {job.running ? (
          <>
            <span className="flex items-center gap-2 text-sm text-muted">
              <Loader2 size={14} className="animate-spin text-ember" /> {job.running}
            </span>
            <button className="btn-ghost" onClick={job.stop}>
              <Square size={13} /> Stop
            </button>
          </>
        ) : (
          <>
            <button
              className="btn-ghost border border-ember/25 text-ember"
              title="Give every region a climate that fits it, and the world some weather of its own (replaces the climates and weather here)"
              onClick={() =>
                job.run("Setting the climates…", async (signal) => {
                  const made = await generateClimate(settings, world, signal);
                  if (!signal.aborted) save(() => made);
                })
              }
            >
              <Sparkles size={14} /> {world.climate ? "Generate again" : "Generate climates"}
            </button>
            {world.climate && (
              <ConfirmButton onConfirm={() => useStore.getState().saveWorld({ ...world, climate: undefined })} confirmLabel="Click again to go back to the built-in climates">
                <RotateCcw size={13} /> Reset
              </ConfirmButton>
            )}
          </>
        )}
        {job.error && <p className="w-full text-xs text-rose-300">{job.error}</p>}
      </div>

      {page === "regions" && (
        <>
          <section className="grid gap-4 rounded-2xl border border-white/5 bg-ink-950/30 p-4 md:grid-cols-2">
            <label className="flex items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="block text-sm">Weather checks per day</span>
                <span className="block text-xs text-muted">How often the weather is rolled for.</span>
              </span>
              <NumberField className="field w-20 text-center" integer min={1} max={24} value={wc.checksPerDay} onChange={(checksPerDay) => save((c) => ({ ...c, checksPerDay }))} />
            </label>
            <label className="flex items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="block text-sm">Chance it stays as it is</span>
                <span className="block text-xs text-muted">At each check, before rolling anew.</span>
              </span>
              <input type="range" min={0} max={0.9} step={0.05} className="w-28 accent-amber-500" value={wc.hold} onChange={(e) => save((c) => ({ ...c, hold: Number(e.target.value) }))} />
              <span className="w-9 text-right text-xs text-muted tabular-nums">{Math.round(wc.hold * 100)}%</span>
            </label>
          </section>
          <ScaleCard world={world} />
          <Regions world={world} wc={wc} scale={scale} onPick={(region, id) => save((c) => ({ ...c, regions: { ...c.regions, [region]: id } }))} onOpen={(id) => (setOpen(id), setPage("climates"))} />
        </>
      )}

      {page !== "regions" && (
        <div className="flex flex-wrap items-center gap-2">
          <input className="field min-w-48 flex-1" value={idea} onChange={(e) => setIdea(e.target.value)} placeholder={page === "climates" ? "An idea for a climate (or leave it to the model)" : "An idea for weather, like “ash from the burning mountain” (or leave it to the model)"} />
          <button className="btn-ghost border border-ember/25 text-ember" disabled={!!job.running} onClick={generateNew}>
            <Sparkles size={14} /> {page === "climates" ? "Generate a climate" : "Generate weather"}
          </button>
          {page === "climates" ? (
            <select className="field w-44" value="" onChange={(e) => e.target.value && addClimate(e.target.value)} title="Add a climate">
              <option value="">+ Add climate…</option>
              {BASE_CLIMATES.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.name}
                </option>
              ))}
              <option value="blank">An empty one</option>
            </select>
          ) : (
            <button
              className="btn-primary"
              onClick={() => {
                const made: WeatherType = { id: newId(), name: "New weather", description: "", temp: 0, look: plainLook("rain") };
                save((c) => ({ ...c, weathers: [...c.weathers, made] }));
                setOpen(made.id);
              }}
            >
              <Plus size={14} /> Add weather
            </button>
          )}
        </div>
      )}

      {page === "climates" &&
        wc.climates.map((c) => (
          <ClimateCard
            key={c.id}
            world={world}
            wc={wc}
            climate={c}
            scale={scale}
            open={open === c.id}
            onToggle={() => setOpen(open === c.id ? null : c.id)}
            onChange={(p) => setClimate(c.id, p)}
            onRemove={
              wc.climates.length > 1
                ? () => save((x) => ({ ...x, climates: x.climates.filter((y) => y.id !== c.id), regions: Object.fromEntries(Object.entries(x.regions).filter(([, id]) => id !== c.id)) }))
                : undefined
            }
          />
        ))}

      {page === "weather" &&
        wc.weathers.map((t) => (
          <WeatherCard
            key={t.id}
            type={t}
            scale={scale}
            usedIn={wc.climates.filter((c) => c.chances[t.id]?.points.some((p) => p.value > 0)).map((c) => c.name)}
            open={open === t.id}
            onToggle={() => setOpen(open === t.id ? null : t.id)}
            onChange={(p) => setWeather(t.id, p)}
            onRemove={
              wc.weathers.length > 1
                ? () =>
                    save((x) => ({
                      ...x,
                      weathers: x.weathers.filter((y) => y.id !== t.id),
                      climates: x.climates.map((c) => ({ ...c, chances: Object.fromEntries(Object.entries(c.chances).filter(([id]) => id !== t.id)) })),
                    }))
                : undefined
            }
          />
        ))}
    </div>
  );
}

/** Which scale this world's temperatures are shown on: the one from Settings, or one of its own. */
function ScaleCard({ world }: { world: World }) {
  const setting = useStore((s) => s.settings.appearance.temperature);
  const own = world.temperature;
  const set = (temperature: TempScale | undefined) => {
    const st = useStore.getState();
    const w = st.worlds[world.id];
    if (w) st.saveWorld({ ...w, temperature });
  };
  const scale = scaleOf(world, setting);
  const examples: [string, number][] = [
    ["a freezing night", -9],
    ["a cool morning", 11],
    ["a warm day", 25],
    ["body heat", 37],
  ];
  return (
    <section className="rounded-2xl border border-white/5 bg-ink-950/30 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-48 flex-1">
          <div className="text-sm">Temperature scale</div>
          <div className="text-xs text-muted">How this world’s people measure heat. °F or °C is chosen in Settings → Appearance.</div>
        </div>
        <div className="flex gap-1 rounded-lg bg-ink-950/60 p-1">
          {[false, true].map((custom) => (
            <button
              key={String(custom)}
              onClick={() => custom !== !!own && set(custom ? { suffix: `°${world.name.replace(/^the\s+/i, "").charAt(0).toUpperCase() || "X"}`, freezing: 0, boiling: 100 } : undefined)}
              className={`rounded-md px-3 py-1 text-sm transition ${custom === !!own ? "bg-white/10 text-ember" : "text-muted hover:text-parchment"}`}
            >
              {custom ? "Its own" : `From Settings (°${setting})`}
            </button>
          ))}
        </div>
      </div>
      {own && (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="flex flex-col text-xs text-muted">
            Water freezes at
            <NumberField className="field mt-1 w-28" value={own.freezing} onChange={(freezing) => freezing !== own.boiling && set({ ...own, freezing })} />
          </label>
          <label className="flex flex-col text-xs text-muted">
            Water boils at
            <NumberField className="field mt-1 w-28" value={own.boiling} onChange={(boiling) => boiling !== own.freezing && set({ ...own, boiling })} />
          </label>
          <label className="flex flex-col text-xs text-muted">
            Written after the number
            <input className="field mt-1 w-28" maxLength={16} value={own.suffix} onChange={(e) => set({ ...own, suffix: e.target.value })} placeholder="°T" />
          </label>
          <p className="min-w-48 flex-1 text-xs text-muted">{examples.map(([what, c]) => `${what} ${degrees(c, scale)}`).join(" · ")}</p>
        </div>
      )}
    </section>
  );
}

function Regions({ world, wc, scale, onPick, onOpen }: { world: World; wc: WorldClimate; scale: TempScale; onPick: (region: ID, climate: ID) => void; onOpen: (climate: ID) => void }) {
  const cal = calendarOf(world);
  const regions = regionsOf(world);
  // A few days on from the present, to get a feel for each region's weather.
  const days = [0, 1, 2, 3, 4];
  if (!regions.length) return <p className="text-sm text-muted">No regions yet: they’re the top-level places in the Places tab. Until then the first climate is used.</p>;
  return (
    <section className="rounded-2xl border border-white/5 bg-ink-950/30 p-4">
      <h3 className="flex items-center gap-2 font-display text-lg text-ember">
        <MapPin size={16} /> Regions
      </h3>
      <p className="mb-3 text-xs text-muted">
        Each top-level place and everything in it has one climate. On the right: five days of what it could be like from {dateLabel(cal, cal.present)}, {timeOfDayLabel(cal, cal.present).toLowerCase()}. Every adventure rolls its own.
      </p>
      <div className="divide-y divide-white/5">
        {regions.map((l) => {
          const climate = climateFor(wc, l.id);
          return (
            <div key={l.id} data-region={l.id} className="flex flex-wrap items-center gap-3 py-2.5">
              <span className="min-w-32 flex-1 truncate text-sm text-parchment">{l.name}</span>
              <select className="field w-48" value={climate?.id} onChange={(e) => onPick(l.id, e.target.value)}>
                {wc.climates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button className="icon-btn size-7" title={`Open ${climate?.name}`} onClick={() => climate && onOpen(climate.id)}>
                <ChevronRight size={14} />
              </button>
              <div className="flex gap-1">
                {days.map((d) => {
                  const time = cal.present + d * dayMinutes(cal);
                  const sky = skyAt(world, "preview", l.id, time);
                  return (
                    sky && (
                      <div key={d} className="w-13 rounded-lg bg-white/3 py-1 text-center" title={`${dateLabel(cal, time)}: ${sky.weather.name}, ${feelOf(sky.temp)}`}>
                        <span className="flex justify-center">
                          <WeatherIcon look={sky.weather.look} size={15} night={isNight(cal, time)} />
                        </span>
                        <span className="text-[11px] tabular-nums text-muted">{degrees(sky.temp, scale)}</span>
                      </div>
                    )
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** The year from left to right, each slice split by how likely each weather is. */
function YearStrip({ wc, climate }: { wc: WorldClimate; climate: Climate }) {
  const slices = useMemo(() => {
    const n = 60;
    return Array.from({ length: n }, (_, i) => {
      const shares = new Map(sharesAt(wc, climate, (i + 0.5) / n).map((s) => [s.weather.id, s.share]));
      return wc.weathers.map((w) => ({ w, share: shares.get(w.id) ?? 0 }));
    });
  }, [wc, climate]);
  // Weather drawn alike has the same color: later ones are dimmer.
  const dim = (w: WeatherType) => Math.max(0.3, 0.85 - 0.25 * wc.weathers.filter((x) => weatherTint(x.look) === weatherTint(w.look)).findIndex((x) => x.id === w.id));
  return (
    <div className="flex h-14 overflow-hidden rounded-lg bg-white/3" role="img" aria-label={`Weather through the year in ${climate.name}`}>
      {slices.map((s, i) => (
        <div key={i} className="flex flex-1 flex-col">
          {s.map(({ w, share }) => share > 0 && <div key={w.id} title={`${w.name}: ${Math.round(share * 100)}%`} style={{ height: `${share * 100}%`, background: weatherTint(w.look), opacity: dim(w) }} />)}
        </div>
      ))}
    </div>
  );
}

function ClimateCard({
  world,
  wc,
  climate,
  scale,
  open,
  onToggle,
  onChange,
  onRemove,
}: {
  world: World;
  wc: WorldClimate;
  climate: Climate;
  scale: TempScale;
  open: boolean;
  onToggle: () => void;
  onChange: (p: Partial<Climate>) => void;
  onRemove?: () => void;
}) {
  const cal = calendarOf(world);
  // While a line is dragged it's only changed here, and saved when let go.
  const [draft, setDraft] = useState<Climate | null>(null);
  const c = draft ?? climate;
  const [picked, setPicked] = useState<ID | null>(null);
  const inIt = regionsOf(world).filter((l) => climateFor(wc, l.id)?.id === c.id);
  const shown = wc.weathers.filter((w) => c.chances[w.id]);
  const others = wc.weathers.filter((w) => !c.chances[w.id]);
  const [low, high] = curveRange(c.temps);
  const weather = shown.find((w) => w.id === picked);
  const setTemps = (temps: YearCurve) => ({ ...c, temps });
  const setChance = (id: ID, curve: YearCurve) => ({ ...c, chances: { ...c.chances, [id]: curve } });
  const keep = (next: Climate) => {
    setDraft(null);
    onChange({ temps: next.temps, chances: next.chances });
  };
  const warmth = weather ? tidy(spanToScale(weather.temp, scale)) : 0;
  return (
    <section data-climate={c.id} className="rounded-2xl border border-white/5 bg-ink-950/30 p-4">
      <div className="flex items-start gap-3">
        <button className="flex min-w-0 flex-1 items-start gap-2 text-left" onClick={onToggle}>
          <ChevronRight size={16} className={`mt-1 shrink-0 text-muted transition ${open ? "rotate-90" : ""}`} />
          <span className="min-w-0">
            <span className="block font-display text-lg text-parchment">{c.name}</span>
            <span className="block text-xs text-muted">{c.description}</span>
            <span className="mt-0.5 block text-[11px] text-muted/80">
              {degrees(low, scale)} to {degrees(high, scale)} · {inIt.length ? inIt.map((l) => l.name).join(", ") : "no region has it"}
            </span>
          </span>
        </button>
        {onRemove && <DeleteIcon onConfirm={onRemove} title={`Delete ${c.name} (its regions get the first climate)`} />}
      </div>
      <div className="mt-3">
        <YearStrip wc={wc} climate={c} />
      </div>
      {open && (
        <div className="mt-4 space-y-5">
          <div className="grid gap-3 md:grid-cols-[1fr_9rem]">
            <TextInput value={c.name} onChange={(name) => onChange({ name })} placeholder="Name" />
            <label className="flex items-center gap-2 text-xs text-muted" title="Degrees between the coldest and the warmest hour of a day: the band around the temperature line">
              Day and night
              <NumberField className="field w-16 text-center" min={0} value={tidy(Math.abs(spanToScale(c.swing, scale)))} onChange={(n) => onChange({ swing: Math.min(80, Math.abs(spanFromScale(n, scale))) })} />
            </label>
          </div>
          <TextArea minRows={1} value={c.description} onChange={(description) => onChange({ description })} placeholder="Its weather through the year, in a sentence" />

          <div>
            <h4 className="mb-1 flex items-center gap-1.5 text-sm text-parchment">
              <Thermometer size={14} className="text-ember" /> Temperature
              {weather && warmth !== 0 && (
                <span className="text-xs text-muted">
                  · dashed: with {weather.name.toLowerCase()} ({warmth > 0 ? "+" : ""}
                  {warmth}°)
                </span>
              )}
            </h4>
            <YearGraph
              cal={cal}
              height={170}
              lines={[{ id: "temp", name: "Temperature", color: "#f59e0b", curve: c.temps }]}
              selected="temp"
              band={c.swing / 2}
              ghost={weather && weather.temp ? { color: weatherTint(weather.look), value: (at) => yearValue(c.temps, at) + weather.temp } : undefined}
              snap={0.5}
              ticks={(lo, hi) => niceTicks(toScale(lo, scale), toScale(hi, scale)).map((n) => ({ at: fromScale(n, scale), label: `${tidy(n)}°` }))}
              readout={(at) => {
                const t = yearValue(c.temps, at);
                return [
                  { color: "#f59e0b", value: degrees(t, scale), label: `${degrees(t - c.swing / 2, scale)} to ${degrees(t + c.swing / 2, scale)} in a day` },
                  ...(weather && weather.temp ? [{ color: weatherTint(weather.look), value: degrees(t + weather.temp, scale), label: `with ${weather.name.toLowerCase()}` }] : []),
                ];
              }}
              field={{ label: scale.suffix.trim(), show: (v) => tidy(toScale(v, scale)), read: (n) => fromScale(n, scale) }}
              onDraft={(_, curve) => setDraft(setTemps(curve))}
              onCommit={(_, curve) => keep(setTemps(curve))}
            />
          </div>

          <div>
            <h4 className="mb-1.5 text-sm text-parchment">How likely each weather is</h4>
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              {shown.map((w) => (
                <span key={w.id} className={`flex items-center rounded-lg border text-xs transition ${picked === w.id ? "border-white/20 bg-white/10 text-parchment" : "border-white/6 text-muted hover:text-parchment"}`}>
                  <button className="flex items-center gap-1.5 py-1 pr-1.5 pl-2" aria-pressed={picked === w.id} title={picked === w.id ? "Show them all" : `Shape its line`} onClick={() => setPicked(picked === w.id ? null : w.id)}>
                    <LineKey {...lineStyle(shown, w)} /> <WeatherIcon look={w.look} size={13} /> {w.name}
                  </button>
                  {picked === w.id && (
                    <button
                      className="pr-1.5 text-muted hover:text-rose-300"
                      title={`No ${w.name.toLowerCase()} here`}
                      onClick={() => {
                        setPicked(null);
                        keep({ ...c, chances: Object.fromEntries(Object.entries(c.chances).filter(([id]) => id !== w.id)) });
                      }}
                    >
                      <X size={12} />
                    </button>
                  )}
                </span>
              ))}
              {others.length > 0 && (
                <select
                  className="field w-32 py-1 text-xs"
                  value=""
                  onChange={(e) => {
                    if (!e.target.value) return;
                    keep(setChance(e.target.value, { points: [{ at: 0.25, value: 6 }, { at: 0.75, value: 6 }] }));
                    setPicked(e.target.value);
                  }}
                >
                  <option value="">+ Weather…</option>
                  {others.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <YearGraph
              cal={cal}
              height={230}
              floor={0}
              lines={shown.map((w) => ({ id: w.id, name: w.name, curve: c.chances[w.id], ...lineStyle(shown, w) }))}
              selected={picked}
              onSelect={setPicked}
              snap={0.5}
              ticks={(lo, hi) => niceTicks(lo, hi).map((n) => ({ at: n, label: String(tidy(n)) }))}
              readout={(at) => sharesAt(wc, c, at).map((s) => ({ color: weatherTint(s.weather.look), value: s.share < 0.01 ? "<1%" : `${Math.round(s.share * 100)}%`, label: s.weather.name, strong: s.weather.id === picked }))}
              field={{ label: "How likely", show: (v) => tidy(v), read: (n) => Math.max(0, n) }}
              onDraft={(id, curve) => setDraft(setChance(id, curve))}
              onCommit={(id, curve) => keep(setChance(id, curve))}
            />
            <p className="mt-2 text-xs text-muted">Each line is weighed against the others: twice as high is twice as likely. Point at the graph to see what that comes to on a day.</p>
          </div>
        </div>
      )}
    </section>
  );
}

/** A weather's line on the graph: its color, and dashes where another weather has the same one. */
function lineStyle(all: WeatherType[], w: WeatherType): { color: string; dash?: string } {
  const color = weatherTint(w.look);
  const same = all.filter((x) => weatherTint(x.look) === color).findIndex((x) => x.id === w.id);
  return { color, dash: [undefined, "7 4", "2 4", "10 4 2 4"][same % 4] };
}
const LineKey = ({ color, dash }: { color: string; dash?: string }) => (
  <svg width="18" height="4" className="shrink-0" aria-hidden>
    <line x1="1" x2="17" y1="2" y2="2" stroke={color} strokeWidth="2" strokeLinecap="round" strokeDasharray={dash} />
  </svg>
);

function Tune({ label, value, min, max, step = 0.05, shown, onChange }: { label: string; value: number; min: number; max: number; step?: number; shown: string; onChange: (n: number) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs">
      <span className="w-20 shrink-0 text-muted">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1 accent-amber-500" />
      <span className="w-10 text-right text-muted tabular-nums">{shown}</span>
    </label>
  );
}

function WeatherCard({ type: t, scale, usedIn, open, onToggle, onChange, onRemove }: { type: WeatherType; scale: TempScale; usedIn: string[]; open: boolean; onToggle: () => void; onChange: (p: Partial<WeatherType>) => void; onRemove?: () => void }) {
  const look = t.look;
  const set = (p: Partial<WeatherType["look"]>) => onChange({ look: { ...look, ...p } });
  const warmth = tidy(spanToScale(t.temp, scale));
  return (
    <section data-weather-type={t.id} className="rounded-2xl border border-white/5 bg-ink-950/30 p-4">
      <div className="flex items-start gap-3">
        <button className="flex min-w-0 flex-1 items-start gap-3 text-left" onClick={onToggle}>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full" style={{ background: `${weatherTint(look)}1f` }}>
            <WeatherIcon look={look} size={18} />
          </span>
          <span className="min-w-0">
            <span className="block text-sm text-parchment">
              {t.name} <span className="text-xs text-muted tabular-nums">{warmth ? `${warmth > 0 ? "+" : ""}${warmth}°` : ""}</span>
            </span>
            <span className="block text-xs text-muted">{t.description}</span>
            <span className="mt-0.5 block text-[11px] text-muted/80">{usedIn.length ? usedIn.join(", ") : "In no climate yet: add it to one on the Climates page"}</span>
          </span>
        </button>
        {onRemove && <DeleteIcon onConfirm={onRemove} title={`Delete ${t.name}`} />}
      </div>
      {open && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <TextInput value={t.name} onChange={(name) => onChange({ name })} placeholder="Name" />
            <TextArea minRows={2} value={t.description} onChange={(description) => onChange({ description })} placeholder="What it’s like to be out in. The narrator and characters are told this." />
            <label className="flex items-center justify-between gap-2 text-xs text-muted">
              Warms or cools the air by ({scale.suffix.trim()})
              <NumberField className="field w-20 text-center" value={warmth} onChange={(n) => onChange({ temp: spanFromScale(n, scale) })} />
            </label>
            <div className="relative h-40 overflow-hidden rounded-xl border border-white/8 bg-gradient-to-b from-ink-850 to-ink-950">
              {hasScene(look) ? <WeatherCanvas look={look} /> : <div className="flex h-full items-center justify-center text-xs text-muted">Nothing is drawn</div>}
            </div>
          </div>
          <div className="space-y-2.5">
            <label className="flex items-center gap-2 text-xs">
              <span className="w-20 shrink-0 text-muted">Looks like</span>
              <select className="field flex-1" value={look.effect} onChange={(e) => set({ effect: e.target.value as WeatherEffect, color: undefined })}>
                {(Object.keys(BEHAVIORS) as WeatherEffect[]).map((k) => (
                  <option key={k} value={k}>
                    {BEHAVIORS[k].label}
                  </option>
                ))}
              </select>
            </label>
            <Tune label="Amount" value={look.amount} min={0} max={3} shown={`${look.amount.toFixed(1)}×`} onChange={(amount) => set({ amount })} />
            <Tune label="Speed" value={look.speed} min={0.1} max={3} shown={`${look.speed.toFixed(1)}×`} onChange={(speed) => set({ speed })} />
            <Tune label="Size" value={look.size} min={0.3} max={3} shown={`${look.size.toFixed(1)}×`} onChange={(size) => set({ size })} />
            <Tune label="Angle" value={look.angle} min={-80} max={80} step={1} shown={`${look.angle}°`} onChange={(angle) => set({ angle })} />
            <Tune label="Variability" value={look.variability} min={0} max={1.5} shown={`${Math.round(look.variability * 100)}%`} onChange={(variability) => set({ variability })} />
            <Tune label="Haze" value={look.haze} min={0} max={1} shown={`${Math.round(look.haze * 100)}%`} onChange={(haze) => set({ haze })} />
            <Tune label="Lightning" value={look.flashes} min={0} max={1} shown={look.flashes ? `${Math.round(look.flashes * 100)}%` : "none"} onChange={(flashes) => set({ flashes })} />
            <div className="flex items-center gap-2 text-xs">
              <span className="w-20 shrink-0 text-muted">Color</span>
              <input type="color" className="h-7 w-12 cursor-pointer rounded bg-transparent" value={look.color ?? BEHAVIORS[look.effect].color} onChange={(e) => set({ color: e.target.value })} />
              {look.color && (
                <button className="btn-ghost text-xs" onClick={() => set({ color: undefined })}>
                  Its own
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/** Each region and its climate at a glance, for the world generator. */
export function ClimateSummary({ world }: { world: World }) {
  const scale = scaleOf(world, useStore((s) => s.settings.appearance.temperature));
  const wc = climateOf(world);
  const used = wc.climates.filter((c) => regionsOf(world).some((l) => climateFor(wc, l.id)?.id === c.id) || !regionsOf(world).length);
  const own = wc.weathers.filter((w) => !["clear", "clouds", "overcast", "mist", "drizzle", "rain", "downpour", "storm", "wind", "snow", "blizzard", "hail", "heat", "dust", "still"].includes(w.id));
  return (
    <div className="space-y-4">
      {used.map((c) => {
        const [low, high] = curveRange(c.temps);
        return (
          <div key={c.id}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm text-parchment">{c.name}</span>
              <span className="text-xs text-muted tabular-nums">
                {degrees(low, scale)} to {degrees(high, scale)}
              </span>
            </div>
            <p className="mb-1.5 text-xs text-muted">
              {c.description} <span className="text-muted/70">({regionsOf(world).filter((l) => climateFor(wc, l.id)?.id === c.id).map((l) => l.name).join(", ")})</span>
            </p>
            <YearStrip wc={wc} climate={c} />
          </div>
        );
      })}
      {own.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-muted">
            <CloudSun size={13} /> Its own weather
          </div>
          {own.map((w) => (
            <p key={w.id} className="flex items-start gap-2 text-xs text-parchment/80">
              <WeatherIcon look={w.look} size={14} />
              <span>
                <b className="font-semibold">{w.name}</b>: {w.description}
              </span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
