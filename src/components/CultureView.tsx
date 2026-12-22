import { useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, CalendarDays, Cake, Clock, Hourglass, Loader2, Moon as MoonIcon, Plus, RotateCcw, Sparkles, Split, Square, X } from "lucide-react";
import type { Calendar, CalendarSegment, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import {
  calendarOf,
  dateLabel,
  dayPartOf,
  defaultCalendar,
  moonPhase,
  segmentDays,
  tidySegments,
  timeOfDayLabel,
  yearDays,
  yearLabel,
  dateOf,
  MOON_PHASES,
} from "../lib/calendar";
import { generateCalendar, guessBirthdays } from "../lib/timegen";
import { worldCast } from "../lib/scene";
import { DateInput } from "./DateInput";
import { ConfirmButton } from "./form";

type Page = "time" | "holidays" | "history";
const PAGES: { key: Page; label: string; soon?: boolean }[] = [
  { key: "time", label: "Time" },
  { key: "holidays", label: "Holidays", soon: true },
  { key: "history", label: "History", soon: true },
];

/** The Culture tab: how each world lives. For now its calendar and clock; holidays and history come later. */
export function CultureView() {
  const worlds = useStore((s) => s.worlds);
  const worldList = useMemo(() => Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name)), [worlds]);
  // Picked in the sidebar's world list.
  const worldId = useStore((s) => (s.view.kind === "culture" ? s.view.worldId : undefined));
  const [page, setPage] = useState<Page>("time");
  const world = (worldId && worlds[worldId]) || worldList[0];

  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-white/6 px-6 py-4">
        <h1 className="font-display text-2xl text-parchment">Culture{world ? `: ${world.name}` : ""}</h1>
        <p className="text-sm text-muted">How each world lives: how it counts its days and years, and later its holidays and history.</p>
      </header>
      <div className="flex gap-1 px-6 pt-3">
        {PAGES.map((p) => (
          <button
            key={p.key}
            disabled={p.soon}
            title={p.soon ? `${p.label}: coming soon` : undefined}
            onClick={() => setPage(p.key)}
            className={`rounded-lg px-3 py-1.5 text-sm transition disabled:cursor-default disabled:opacity-35 ${page === p.key ? "bg-white/8 text-parchment" : "text-muted enabled:hover:text-parchment"}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {!world ? <p className="text-sm text-muted">Create a world first, in the Worlds tab.</p> : page === "time" && <TimePage key={world.id} world={world} />}
      </div>
    </div>
  );
}

function Card({ icon, title, note, action, children }: { icon: React.ReactNode; title: string; note?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-white/5 bg-ink-950/30 p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-display text-lg text-ember">
            {icon} {title}
          </h3>
          {note && <p className="text-xs text-muted">{note}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

const iconBtn = "icon-btn size-7 disabled:opacity-30";

function TimePage({ world }: { world: World }) {
  const saveWorld = useStore((s) => s.saveWorld);
  const saveCharacter = useStore((s) => s.saveCharacter);
  const characters = useStore((s) => s.characters);
  const settings = useStore((s) => s.settings);
  const cal = calendarOf(world);
  const own = !!world.calendar;
  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const save = (patch: Partial<Calendar>) => saveWorld({ ...world, calendar: { ...cal, ...patch } });
  const unborn = worldCast(characters, world.id).filter((c) => c.born === undefined && !c.tags.includes("monster"));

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
  const generate = () =>
    run("Writing the calendar…", async (signal) => {
      const made = await generateCalendar(settings, world, signal);
      if (signal.aborted) return;
      // Keep the time settings already chosen.
      saveWorld({ ...useStore.getState().worlds[world.id], calendar: { ...made, timeScale: cal.timeScale, shortRest: cal.shortRest, longRest: cal.longRest } });
    });
  const birthdays = () =>
    run(`Working out ${unborn.length} ages…`, async (signal) => {
      await guessBirthdays(settings, world, unborn, signal, (done) => done.forEach(saveCharacter));
    });

  const now = cal.present;
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {/* The present and the tools */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-ember/15 bg-ember/5 p-4">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] uppercase tracking-wider text-muted">The present{own ? "" : " (default calendar)"}</div>
          <div className="font-display text-lg text-parchment">{dateLabel(cal, now)}</div>
          <div className="text-xs text-muted">
            {timeOfDayLabel(cal, now)}
            {cal.moons.length > 0 && ` · ${cal.moons.map((m) => `${m.name}: ${moonPhase(cal, m, now).name.toLowerCase()}`).join(" · ")}`}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {running ? (
            <>
              <span className="flex items-center gap-2 text-sm text-muted">
                <Loader2 size={14} className="animate-spin text-ember" /> {running}
              </span>
              <button className="btn-ghost" onClick={() => abort.current?.abort()}>
                <Square size={13} /> Stop
              </button>
            </>
          ) : (
            <>
              <button className="btn-ghost border border-ember/25 text-ember" onClick={generate} title="Write a calendar for this world from its lore: months or seasons, week, day, eras and moons">
                <Sparkles size={14} /> {own ? "Generate again" : "Generate a calendar"}
              </button>
              {unborn.length > 0 && (
                <button className="btn-ghost" onClick={birthdays} title="Read each character's age off their description and give them a birthday">
                  <Cake size={14} /> Birthdays for {unborn.length}
                </button>
              )}
              {own && (
                <ConfirmButton onConfirm={() => saveWorld({ ...world, calendar: undefined })} confirmLabel="Click again to reset">
                  <RotateCcw size={13} /> Reset
                </ConfirmButton>
              )}
            </>
          )}
        </div>
        {error && <p className="w-full text-xs text-rose-300">{error}</p>}
      </div>

      <Card icon={<Clock size={16} />} title="The present" note="The date the world as made stands at. New adventures start here unless you pick another.">
        <DateInput cal={cal} value={cal.present} onChange={(present) => save({ present })} time />
      </Card>

      <Card
        icon={<CalendarDays size={16} />}
        title="The year"
        note={`${yearDays(cal)} days. Divide it any way: months, seasons, seasons of months.`}
        action={
          <button className="btn-ghost text-xs" onClick={() => save({ segments: [...cal.segments, { id: newId(), name: "New segment", days: 30 }] })}>
            <Plus size={13} /> Segment
          </button>
        }
      >
        <SegmentList list={cal.segments} onChange={(segments) => save({ segments: tidySegments(segments) })} depth={0} />
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card
          icon={<CalendarDays size={16} />}
          title="The week"
          note={`${cal.weekdays.length} days, running on through the year.`}
          action={
            <button className="btn-ghost text-xs" onClick={() => save({ weekdays: [...cal.weekdays, "New day"] })}>
              <Plus size={13} /> Day
            </button>
          }
        >
          <div className="space-y-1.5">
            {cal.weekdays.map((d, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <span className="w-5 text-right text-xs tabular-nums text-muted">{i + 1}</span>
                <input className="field flex-1" value={d} onChange={(e) => save({ weekdays: cal.weekdays.map((x, j) => (j === i ? e.target.value : x)) })} />
                <button className={iconBtn} disabled={cal.weekdays.length <= 1} onClick={() => save({ weekdays: cal.weekdays.filter((_, j) => j !== i) })} title="Remove">
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
        </Card>

        <Card
          icon={<Clock size={16} />}
          title="The day"
          note="Named parts of the day, each from its hour until the next."
          action={
            <button className="btn-ghost text-xs" onClick={() => save({ dayParts: [...cal.dayParts, { id: newId(), name: "New part", start: 0 }].sort((a, b) => a.start - b.start) })}>
              <Plus size={13} /> Part
            </button>
          }
        >
          <label className="mb-2 flex items-center gap-2 text-sm text-muted">
            Hours in a day
            <input
              type="number"
              className="field w-20 tabular-nums"
              min={6}
              max={100}
              value={cal.hoursPerDay}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                if (n >= 6 && n <= 100) save({ hoursPerDay: n });
              }}
            />
          </label>
          <div className="space-y-1.5">
            {cal.dayParts.map((p) => (
              <div key={p.id} className="flex items-center gap-1.5">
                <input className="field flex-1" value={p.name} onChange={(e) => save({ dayParts: cal.dayParts.map((x) => (x.id === p.id ? { ...x, name: e.target.value } : x)) })} />
                <span className="text-xs text-muted">from</span>
                <input
                  type="number"
                  className="field w-20 tabular-nums"
                  min={0}
                  max={cal.hoursPerDay - 0.5}
                  step={0.5}
                  value={p.start}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n >= 0 && n < cal.hoursPerDay) save({ dayParts: cal.dayParts.map((x) => (x.id === p.id ? { ...x, start: n } : x)).sort((a, b) => a.start - b.start) });
                  }}
                />
                <button className={iconBtn} disabled={cal.dayParts.length <= 1} onClick={() => save({ dayParts: cal.dayParts.filter((x) => x.id !== p.id) })} title="Remove">
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
          <DayStrip cal={cal} />
        </Card>
      </div>

      <Card
        icon={<Hourglass size={16} />}
        title="Eras"
        note="How years are written. The latest era that has begun names the year; its years count from 1."
        action={
          <button
            className="btn-ghost text-xs"
            onClick={() => save({ eras: [...cal.eras, { id: newId(), name: "New era", short: "", start: dateOf(cal, cal.present).year, before: false }] })}
          >
            <Plus size={13} /> Era
          </button>
        }
      >
        {cal.eras.length === 0 ? (
          <p className="text-sm text-muted">None: years are plain numbers ({dateOf(cal, cal.present).year}).</p>
        ) : (
          <div className="space-y-1.5">
            <div className="grid grid-cols-[1fr_6rem_7rem_8rem_1.75rem] gap-1.5 text-[11px] uppercase tracking-wider text-muted">
              <span>Name</span>
              <span>Short</span>
              <span>Begins in year</span>
              <span>Written</span>
              <span />
            </div>
            {[...cal.eras]
              .sort((a, b) => a.start - b.start)
              .map((e) => {
                const upd = (patch: Partial<typeof e>) => save({ eras: cal.eras.map((x) => (x.id === e.id ? { ...x, ...patch } : x)) });
                return (
                  <div key={e.id} className="grid grid-cols-[1fr_6rem_7rem_8rem_1.75rem] items-center gap-1.5">
                    <input className="field" value={e.name} onChange={(ev) => upd({ name: ev.target.value })} />
                    <input className="field" value={e.short} placeholder="e.g. TA" onChange={(ev) => upd({ short: ev.target.value })} />
                    <input
                      type="number"
                      className="field tabular-nums"
                      value={e.start}
                      onChange={(ev) => {
                        const n = Math.round(Number(ev.target.value));
                        if (Number.isFinite(n)) upd({ start: n });
                      }}
                    />
                    <select className="field" value={e.before ? "before" : "after"} onChange={(ev) => upd({ before: ev.target.value === "before" })}>
                      <option value="before">{`${e.short || e.name || "TA"} 412`}</option>
                      <option value="after">{`412 ${e.short || e.name || "TA"}`}</option>
                    </select>
                    <button className={iconBtn} onClick={() => save({ eras: cal.eras.filter((x) => x.id !== e.id) })} title="Remove">
                      <X size={13} />
                    </button>
                  </div>
                );
              })}
            <p className="pt-1 text-xs text-muted">This year is written {yearLabel(cal, dateOf(cal, cal.present).year)}. Year numbers are counted from the first year of the oldest reckoning.</p>
          </div>
        )}
      </Card>

      <Card
        icon={<MoonIcon size={16} />}
        title="Moons"
        note="Each waxes and wanes on its own cycle."
        action={
          <button className="btn-ghost text-xs" onClick={() => save({ moons: [...cal.moons, { id: newId(), name: "New moon", cycle: 29, offset: 0, color: "#e8e4d8" }] })}>
            <Plus size={13} /> Moon
          </button>
        }
      >
        {cal.moons.length === 0 ? (
          <p className="text-sm text-muted">This world has no moon.</p>
        ) : (
          <div className="space-y-2">
            {cal.moons.map((m) => {
              const upd = (patch: Partial<typeof m>) => save({ moons: cal.moons.map((x) => (x.id === m.id ? { ...x, ...patch } : x)) });
              const phase = moonPhase(cal, m, cal.present);
              return (
                <div key={m.id} className="flex flex-wrap items-center gap-2">
                  <MoonDisc at={phase.at} color={m.color ?? "#e8e4d8"} />
                  <input className="field w-44" value={m.name} onChange={(e) => upd({ name: e.target.value })} />
                  <input type="color" className="h-8 w-9 cursor-pointer rounded border border-white/10 bg-transparent" value={m.color ?? "#e8e4d8"} onChange={(e) => upd({ color: e.target.value })} title="Its light" />
                  <span className="text-xs text-muted">cycle</span>
                  <input
                    type="number"
                    className="field w-20 tabular-nums"
                    min={1}
                    step={0.5}
                    value={m.cycle}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (n >= 1) upd({ cycle: n });
                    }}
                  />
                  <span className="text-xs text-muted">days</span>
                  <select
                    className="field w-auto"
                    title="Its phase in the present; the rest of time follows from it"
                    value={Math.floor(((phase.at * 8 + 0.5) % 8 + 8) % 8)}
                    onChange={(e) => {
                      // Shift the cycle so the present shows the phase picked.
                      const want = Number(e.target.value) / 8;
                      upd({ offset: (((m.offset + (want - phase.at) * m.cycle) % m.cycle) + m.cycle) % m.cycle });
                    }}
                  >
                    {MOON_PHASES.map((p, i) => (
                      <option key={p} value={i}>
                        Now: {p.toLowerCase()}
                      </option>
                    ))}
                  </select>
                  <button className={iconBtn} onClick={() => save({ moons: cal.moons.filter((x) => x.id !== m.id) })} title="Remove">
                    <X size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card icon={<Hourglass size={16} />} title="Time passing" note="The game keeps the clock: talk takes a minute or so, travel follows the map, rests take their set time.">
        <div className="grid gap-4 md:grid-cols-[1fr_auto_auto]">
          <div>
            <div className="mb-1 flex items-center justify-between text-sm">
              <span className="text-muted">Time scale</span>
              <span className="tabular-nums text-parchment">×{cal.timeScale.toFixed(2)}</span>
            </div>
            <input type="range" min={0.25} max={4} step={0.25} value={cal.timeScale} onChange={(e) => save({ timeScale: Number(e.target.value) })} className="w-full accent-[var(--color-ember)]" />
            <p className="text-xs text-muted">Multiplies talk, exploring and travel. Rests and "until evening" stay as they are.</p>
          </div>
          <label className="text-sm text-muted">
            Short rest
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                className="field w-20 tabular-nums"
                min={5}
                value={cal.shortRest}
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value));
                  if (n >= 1) save({ shortRest: n });
                }}
              />
              minutes
            </div>
          </label>
          <label className="text-sm text-muted">
            Long rest
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                className="field w-20 tabular-nums"
                min={1}
                step={0.5}
                value={cal.longRest / 60}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (n > 0) save({ longRest: Math.round(n * 60) });
                }}
              />
              hours
            </div>
          </label>
        </div>
      </Card>

      {!own && (
        <p className="text-center text-xs text-muted">
          This world uses the default calendar. Change anything above, or generate one, and it gets its own.{" "}
          <button className="text-ember hover:underline" onClick={() => saveWorld({ ...world, calendar: { ...defaultCalendar(), present: cal.present } })}>
            Make it its own as it is
          </button>
        </p>
      )}
    </div>
  );
}

/** One list of segments (the year's, or a segment's parts), with their parts beneath. */
function SegmentList({ list, onChange, depth }: { list: CalendarSegment[]; onChange: (l: CalendarSegment[]) => void; depth: number }) {
  const upd = (id: string, patch: Partial<CalendarSegment>) => onChange(list.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const move = (i: number, by: number) => {
    const next = [...list];
    const [s] = next.splice(i, 1);
    next.splice(i + by, 0, s);
    onChange(next);
  };
  return (
    <div className={depth ? "mt-1.5 space-y-1.5 border-l border-white/8 pl-4" : "space-y-1.5"}>
      {list.map((s, i) => {
        const parted = !!s.parts?.length;
        return (
          <div key={s.id}>
            <div className="flex items-center gap-1.5">
              <input className="field flex-1" value={s.name} onChange={(e) => upd(s.id, { name: e.target.value })} />
              <input
                type="number"
                className="field w-20 tabular-nums disabled:opacity-60"
                min={1}
                disabled={parted}
                title={parted ? "The days of its parts, added up" : "Days"}
                value={segmentDays(s)}
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value));
                  if (n >= 1) upd(s.id, { days: n });
                }}
              />
              <span className="w-8 text-xs text-muted">days</span>
              {depth < 2 && (
                <button
                  className={iconBtn}
                  title={parted ? "Add a part" : "Divide into parts"}
                  onClick={() => {
                    if (parted) upd(s.id, { parts: [...s.parts!, { id: newId(), name: "New part", days: 10 }] });
                    else {
                      const half = Math.max(1, Math.floor(segmentDays(s) / 2));
                      upd(s.id, { parts: [{ id: newId(), name: `${s.name} I`, days: half }, { id: newId(), name: `${s.name} II`, days: Math.max(1, segmentDays(s) - half) }] });
                    }
                  }}
                >
                  {parted ? <Plus size={13} /> : <Split size={13} />}
                </button>
              )}
              <button className={iconBtn} disabled={i === 0} onClick={() => move(i, -1)} title="Earlier">
                <ArrowUp size={13} />
              </button>
              <button className={iconBtn} disabled={i === list.length - 1} onClick={() => move(i, 1)} title="Later">
                <ArrowDown size={13} />
              </button>
              <button className={iconBtn} disabled={depth === 0 && list.length <= 1} onClick={() => onChange(list.filter((x) => x.id !== s.id))} title="Remove">
                <X size={13} />
              </button>
            </div>
            {parted && <SegmentList list={s.parts!} depth={depth + 1} onChange={(parts) => upd(s.id, { parts: parts.length ? parts : undefined, days: segmentDays(s) })} />}
          </div>
        );
      })}
    </div>
  );
}

/** The day as a strip, coloured by its parts. */
function DayStrip({ cal }: { cal: Calendar }) {
  const hours = Math.max(1, Math.round(cal.hoursPerDay));
  // Coloured by where in the day each part starts, whatever it's called.
  const tint = (start: number | undefined) => {
    const f = (start ?? 0) / cal.hoursPerDay;
    if (f < 0.18 || f >= 0.85) return "bg-indigo-950";
    if (f < 0.3) return "bg-amber-300/50";
    if (f < 0.68) return "bg-amber-100/40";
    return "bg-orange-700/60";
  };
  return (
    <div className="mt-3">
      <div className="flex h-3 overflow-hidden rounded-full border border-white/8">
        {Array.from({ length: hours }, (_, h) => (
          <div key={h} className={`flex-1 ${tint(dayPartOf(cal, h * 60)?.start)}`} title={`${h}:00 · ${dayPartOf(cal, h * 60)?.name ?? ""}`} />
        ))}
      </div>
      <div className="mt-0.5 flex justify-between text-[10px] tabular-nums text-muted">
        <span>0:00</span>
        <span>{Math.round(hours / 2)}:00</span>
        <span>{hours}:00</span>
      </div>
    </div>
  );
}

/** A moon drawn at its phase: lit from the right while waxing, from the left while waning. */
export function MoonDisc({ at, color, size = 22 }: { at: number; color: string; size?: number }) {
  const r = size / 2;
  // How lit, 0..1, and which side.
  const lit = (1 - Math.cos(at * 2 * Math.PI)) / 2;
  const waxing = at < 0.5;
  const rx = Math.abs(1 - 2 * lit) * r;
  const sweepOuter = waxing ? 1 : 0;
  const inner = lit < 0.5 ? (waxing ? 0 : 1) : waxing ? 1 : 0;
  const d = `M ${r} 0 A ${r} ${r} 0 0 ${sweepOuter} ${r} ${size} A ${rx} ${r} 0 0 ${inner} ${r} 0`;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0">
      <circle cx={r} cy={r} r={r - 0.5} fill="#15131c" stroke="rgba(255,255,255,0.12)" />
      {lit > 0.02 && <path d={d} fill={color} />}
    </svg>
  );
}

/** A calendar at a glance: the year, week, day, eras, moons and the present. */
export function CalendarSummary({ cal }: { cal: Calendar }) {
  const row = (label: string, body: React.ReactNode) => (
    <div className="grid grid-cols-[6rem_1fr] gap-3 py-1.5">
      <div className="text-[11px] uppercase tracking-wider text-muted">{label}</div>
      <div className="text-sm text-parchment/90">{body}</div>
    </div>
  );
  return (
    <div className="divide-y divide-white/5">
      {row(
        "The present",
        <>
          {dateLabel(cal, cal.present)} <span className="text-muted">· {timeOfDayLabel(cal, cal.present)}</span>
        </>,
      )}
      {row(
        `Year · ${yearDays(cal)} days`,
        <div className="flex flex-wrap gap-1">
          {cal.segments.map((s) => (
            <span key={s.id} className="rounded-md bg-white/5 px-1.5 py-0.5 text-xs">
              {s.name} <span className="text-muted">{segmentDays(s)}</span>
              {s.parts?.length ? <span className="text-muted"> ({s.parts.map((p) => p.name).join(", ")})</span> : null}
            </span>
          ))}
        </div>,
      )}
      {row("Week", cal.weekdays.join(", "))}
      {row(`Day · ${cal.hoursPerDay} h`, cal.dayParts.map((p) => `${p.name} ${p.start}:00`).join(" · "))}
      {row("Eras", cal.eras.length ? [...cal.eras].sort((a, b) => a.start - b.start).map((e) => `${e.name}${e.short ? ` (${e.short})` : ""} from year ${e.start}`).join("; ") : "None")}
      {row(
        "Moons",
        cal.moons.length ? (
          <div className="flex flex-wrap items-center gap-3">
            {cal.moons.map((m) => (
              <span key={m.id} className="flex items-center gap-1.5">
                <MoonDisc at={moonPhase(cal, m, cal.present).at} color={m.color ?? "#e8e4d8"} size={16} /> {m.name} <span className="text-xs text-muted">{m.cycle} days</span>
              </span>
            ))}
          </div>
        ) : (
          "None"
        ),
      )}
    </div>
  );
}
