import { useMemo, useState } from "react";
import { ChevronDown, Moon as MoonIcon, PartyPopper, RefreshCw } from "lucide-react";
import type { Calendar, Holiday, World } from "../types";
import { useStore } from "../store";
import { calendarOf, dateOf, dayNumber, segmentDays, yearDays, yearLeaves } from "../lib/calendar";
import { holidayWhen, inDaysLabel, inOrder, nextStart, startedOn } from "../lib/culture";
import { generateHolidays, replaceHoliday } from "../lib/culturegen";
import { newId } from "../lib/defaults";
import { MakeBar, PlaceTags, placeNames, useCultureRun } from "./cultureParts";
import type { CultureRunner } from "./HistoryPage";
import { NumberField } from "./NumberField";
import { DeleteIcon, Field, TextArea } from "./form";

/** A world's holidays, the next first, and which one is open. */
function useHolidayList(world: World) {
  const cal = calendarOf(world);
  const holidays = world.holidays ?? [];
  const today = dayNumber(cal, cal.present);
  const [open, setOpen] = useState<string | null>(null);
  // Days until each comes round; one under way comes first.
  const wait = (h: Holiday) => (startedOn(cal, h, today) !== undefined ? 0 : (nextStart(cal, h, today) ?? Infinity) - today);
  const listed = [...holidays].sort((a, b) => wait(a) - wait(b) || a.name.localeCompare(b.name));
  // While one is open it stays put, however its date is changed.
  const [order, setOrder] = useState<string[] | null>(null);
  const shown = open && order ? [...listed].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)) : listed;
  return {
    open,
    wait,
    listed,
    shown,
    toggle: (id: string) => {
      setOrder(shown.map((h) => h.id));
      setOpen(open === id ? null : id);
    },
    /** Opens a new one at the top. */
    openFirst: (id: string) => {
      setOrder([id, ...shown.map((h) => h.id)]);
      setOpen(id);
    },
  };
}

/** The Holidays page of the Culture tab: the year with its holidays on it, and each one to edit, the next first. */
export function HolidaysPage({ world }: { world: World }) {
  const saveWorld = useStore((s) => s.saveWorld);
  const settings = useStore((s) => s.settings);
  const cal = calendarOf(world);
  const holidays = world.holidays ?? [];
  const run = useCultureRun();
  const list = useHolidayList(world);
  const { listed, wait } = list;
  const save = (l: Holiday[]) => saveWorld({ ...useStore.getState().worlds[world.id], holidays: l });
  const make = (count: number, idea: string) =>
    run.start(count === 1 ? "Writing a holiday…" : "Writing the holidays…", async (signal) => {
      const made = await generateHolidays({ settings, world, count, idea, signal });
      if (signal.aborted) return;
      save([...(useStore.getState().worlds[world.id].holidays ?? []), ...made]);
      if (count === 1 && made[0]) list.openFirst(made[0].id);
    });

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <MakeBar
        run={run}
        title={listed.length ? (wait(listed[0]) === 0 ? "Kept today" : "Next") : "Holidays"}
        line={listed.length ? `${listed[0].name || "Unnamed"}${wait(listed[0]) > 0 ? `, ${inDaysLabel(wait(listed[0]))}` : ""}` : "None yet"}
        note="Adventures show a card when one is kept where they are, and the people there know it."
        many={{ label: holidays.length ? "Generate 4 more" : "Generate 6 holidays", count: holidays.length ? 4 : 6 }}
        placeholder="An idea: a night when nobody may speak…"
        onMake={make}
        addLabel="Holiday"
        onAdd={() => {
          const h: Holiday = { id: newId(), name: "New holiday", description: "", day: dateOf(cal, cal.present).day, days: 1 };
          save([...holidays, h]);
          list.openFirst(h.id);
        }}
      />
      <HolidayCards world={world} list={list} run={run} />
    </div>
  );
}

/** The holidays with their own list state, for the world generator. */
export function HolidayList({ world, run }: { world: World; run: CultureRunner }) {
  return <HolidayCards world={world} list={useHolidayList(world)} run={run} />;
}

/** The year with its holidays on it, and a card for each: click one to edit it, or have another written in its place. */
function HolidayCards({ world, list, run }: { world: World; list: ReturnType<typeof useHolidayList>; run: CultureRunner }) {
  const saveWorld = useStore((s) => s.saveWorld);
  const settings = useStore((s) => s.settings);
  const cal = calendarOf(world);
  const { open, shown, wait, toggle } = list;
  const [redoing, setRedoing] = useState<string | null>(null);
  // Always onto the world as it is by then: a card can be edited while another is being written.
  const change = (fn: (l: Holiday[]) => Holiday[]) => {
    const w = useStore.getState().worlds[world.id];
    if (w) saveWorld({ ...w, holidays: fn(w.holidays ?? []), updatedAt: Date.now() });
  };
  const update = (id: string, patch: Partial<Holiday>) => change((l) => l.map((h) => (h.id === id ? { ...h, ...patch } : h)));
  const redo = (h: Holiday) => {
    setRedoing(h.id);
    void run
      .start(`Replacing ${h.name || "the holiday"}…`, async (signal) => {
        const made = await replaceHoliday(settings, useStore.getState().worlds[world.id], h, signal);
        if (!signal.aborted) change((l) => l.map((x) => (x.id === h.id ? made : x)));
      })
      .finally(() => setRedoing(null));
  };
  return (
    <div className="space-y-4">
      <YearStrip cal={cal} holidays={world.holidays ?? []} open={open} onPick={(id) => {
        if (open !== id) toggle(id);
        requestAnimationFrame(() => document.getElementById(`holiday-${id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
      }} />
      <div className="space-y-2">
        {shown.map((h) => {
          const days = wait(h);
          const event = world.history?.find((e) => e.id === h.eventId);
          return (
            <section key={h.id} id={`holiday-${h.id}`} className={`rounded-2xl border bg-ink-950/30 ${open === h.id ? "border-ember/25" : "border-white/5"}`}>
              <div className="flex items-center">
                <button className="flex min-w-0 flex-1 items-center gap-3 py-3 pr-1 pl-4 text-left" onClick={() => toggle(h.id)}>
                  <span className={`flex size-8 shrink-0 items-center justify-center rounded-full ${days === 0 ? "bg-ember/25 text-ember" : "bg-white/5 text-muted"}`}>{h.moon ? <MoonIcon size={15} /> : <PartyPopper size={15} />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-display text-lg leading-tight text-parchment">{h.name || "Unnamed"}</span>
                    <span className="block truncate text-xs text-muted">
                      {holidayWhen(cal, h)} · {placeNames(world, h.placeIds) || "Everywhere"}
                      {event ? ` · Remembers ${event.title}` : ""}
                    </span>
                    {open !== h.id && h.description && <span className="mt-1 line-clamp-2 block text-sm text-parchment/75">{h.description}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-muted">{Number.isFinite(days) ? inDaysLabel(days) : "never"}</span>
                  <ChevronDown size={15} className={`shrink-0 text-muted transition ${open === h.id ? "rotate-180" : ""}`} />
                </button>
                <button className="icon-btn mr-2 shrink-0" title="Write a different holiday in its place" disabled={!!run.running} onClick={() => redo(h)}>
                  <RefreshCw size={13} className={redoing === h.id ? "animate-spin text-ember" : ""} />
                </button>
              </div>
              {open === h.id && (
                <div className="space-y-4 border-t border-white/5 px-4 py-4">
                  <div className="flex items-end gap-3">
                    <Field label="Name" className="flex-1">
                      <input className="field" value={h.name} onChange={(e) => update(h.id, { name: e.target.value })} />
                    </Field>
                    <DeleteIcon className="icon-btn mb-1" title="Delete this holiday" onConfirm={() => change((l) => l.filter((x) => x.id !== h.id))} />
                  </div>
                  <WhenInput cal={cal} holiday={h} onChange={(patch) => update(h.id, patch)} />
                  <Field label="What people do" hint="What you'd see walking down the street that day, and why they keep it. The narrator and characters are told this.">
                    <TextArea serif minRows={2} value={h.description} onChange={(description) => update(h.id, { description })} placeholder="Lanterns are hung in every window, and nobody speaks until they burn out…" />
                  </Field>
                  <Field label="Kept in" hint="A place keeps it with everywhere inside it.">
                    <PlaceTags world={world} ids={h.placeIds} onChange={(placeIds) => update(h.id, { placeIds })} />
                  </Field>
                  {!!world.history?.length && (
                    <Field label="Remembers">
                      <select className="field w-auto max-w-full" value={event ? event.id : ""} onChange={(e) => update(h.id, { eventId: e.target.value || undefined })}>
                        <option value="">Nothing in its history</option>
                        {inOrder(world.history).map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.title || "Unnamed"}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** A day of the year, or a moon's phase, and how many days it lasts. */
function WhenInput({ cal, holiday: h, onChange }: { cal: Calendar; holiday: Holiday; onChange: (p: Partial<Holiday>) => void }) {
  const leaves = useMemo(() => yearLeaves(cal), [cal]);
  const at = Math.max(0, leaves.findIndex((l) => h.day >= l.start && h.day < l.start + l.days));
  const leaf = leaves[at];
  return (
    <Field label="When">
      <div className="flex flex-wrap items-center gap-1.5">
        <select
          className="field w-auto"
          value={h.moon ? `${h.moon.phase}:${h.moon.id}` : "date"}
          onChange={(e) => {
            const [phase, id] = e.target.value.split(/:(.*)/);
            onChange({ moon: id ? { id, phase: phase as "full" | "new" } : undefined });
          }}
        >
          <option value="date">Every year on</option>
          {cal.moons.flatMap((m) =>
            (["full", "new"] as const).map((phase) => (
              <option key={phase + m.id} value={`${phase}:${m.id}`}>
                Every {phase} moon{cal.moons.length > 1 ? ` of ${m.name}` : ""}
              </option>
            )),
          )}
          {h.moon && !cal.moons.some((m) => m.id === h.moon!.id) && <option value={`${h.moon.phase}:${h.moon.id}`}>A moon that’s gone</option>}
        </select>
        {!h.moon && leaf && (
          <>
            <NumberField className="field w-16 tabular-nums" title="Day" min={1} max={leaf.days} integer value={h.day - leaf.start + 1} onChange={(n) => onChange({ day: leaf.start + n - 1 })} />
            <span className="text-sm text-muted">of</span>
            <select className="field w-auto" value={at} onChange={(e) => onChange({ day: leaves[Number(e.target.value)].start + Math.min(h.day - leaf.start, leaves[Number(e.target.value)].days - 1) })}>
              {leaves.map((l, i) => (
                <option key={l.seg.id} value={i}>
                  {l.label}
                </option>
              ))}
            </select>
          </>
        )}
        <span className="ml-2 text-sm text-muted">for</span>
        <NumberField className="field w-16 tabular-nums" title="How many days it lasts" min={1} max={h.moon ? 7 : Math.min(60, yearDays(cal))} integer value={h.days} onChange={(days) => onChange({ days })} />
        <span className="text-sm text-muted">day{h.days === 1 ? "" : "s"}</span>
      </div>
    </Field>
  );
}

/** The year end to end, with its holidays where they fall and a line for the present. */
export function YearStrip({ cal, holidays, open, onPick }: { cal: Calendar; holidays: Holiday[]; open?: string | null; onPick?: (id: string) => void }) {
  const yd = yearDays(cal);
  const pct = (d: number) => `${(d / yd) * 100}%`;
  const now = dateOf(cal, cal.present).day;
  // Every time a moon's holiday comes round this year.
  const first = dayNumber(cal, cal.present) - now;
  const marks = holidays.flatMap((h) => {
    const out: { h: Holiday; day: number }[] = [];
    for (let d = nextStart(cal, h, first); d !== undefined && d < first + yd; d = nextStart(cal, h, d + 1)) out.push({ h, day: d - first });
    return out;
  });
  return (
    <div className="rounded-2xl border border-white/5 bg-ink-950/30 px-4 pt-3 pb-3">
      <div className="relative h-7">
        {marks.map(({ h, day }) => (
          <button
            key={`${h.id}-${day}`}
            disabled={!onPick}
            title={`${h.name}: ${holidayWhen(cal, h)}`}
            onClick={() => onPick?.(h.id)}
            className={`absolute bottom-0.5 min-w-2.5 -translate-x-1 rounded-full ring-2 ring-ink-950 transition enabled:hover:scale-125 ${h.moon ? "h-1.5 bg-arcane/60" : "h-2.5 bg-ember"} ${open === h.id ? "!bg-parchment" : ""}`}
            style={{ left: pct(day), width: pct(Math.min(h.days, yd - day)) }}
          />
        ))}
      </div>
      <div className="relative flex overflow-hidden rounded-md">
        {cal.segments.map((s, i) => (
          <div key={s.id} className={`truncate border-r border-ink-950 px-1.5 py-1 text-[11px] text-muted last:border-r-0 ${i % 2 ? "bg-white/4" : "bg-white/7"}`} style={{ width: pct(segmentDays(s)) }} title={`${s.name}, ${segmentDays(s)} days`}>
            {s.name}
          </div>
        ))}
        <div className="absolute inset-y-0 w-0.5 bg-parchment/70" style={{ left: pct(now) }} title="The present" />
      </div>
    </div>
  );
}
