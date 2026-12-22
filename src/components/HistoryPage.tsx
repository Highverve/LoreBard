import { Fragment, useMemo, useState } from "react";
import { ChevronDown, EyeOff, RefreshCw } from "lucide-react";
import type { HistoryEvent, World } from "../types";
import { useStore } from "../store";
import { calendarOf, dateOf, eraOf, toTime, yearLabel } from "../lib/calendar";
import { agoLabel, eventWhen, inOrder } from "../lib/culture";
import { generateHistory, replaceEvent } from "../lib/culturegen";
import { newId } from "../lib/defaults";
import { MakeBar, PlaceTags, placeNames, useCultureRun } from "./cultureParts";
import { DateInput } from "./DateInput";
import { DeleteIcon, Field, TextArea } from "./form";

/** The History page of the Culture tab: the world's past on a line, era by era, oldest first. */
export function HistoryPage({ world }: { world: World }) {
  const saveWorld = useStore((s) => s.saveWorld);
  const settings = useStore((s) => s.settings);
  const cal = calendarOf(world);
  const events = useMemo(() => inOrder(world.history ?? []), [world.history]);
  const now = dateOf(cal, cal.present).year;
  const run = useCultureRun();
  const [open, setOpen] = useState<string | null>(null);

  const save = (list: HistoryEvent[]) => saveWorld({ ...useStore.getState().worlds[world.id], history: list });
  const make = (count: number, idea: string) =>
    run.start(count === 1 ? "Writing an event…" : "Writing its history…", async (signal) => {
      const made = await generateHistory({ settings, world, count, idea, signal });
      if (signal.aborted) return;
      save([...(useStore.getState().worlds[world.id].history ?? []), ...made]);
      if (count === 1 && made[0]) setOpen(made[0].id);
    });

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <MakeBar
        run={run}
        title="The present"
        line={yearLabel(cal, now)}
        note="The narrator and characters know what had happened by the time of their adventure, and more about what happened where they are."
        many={{ label: events.length ? "Generate 4 more" : "Generate 8 events", count: events.length ? 4 : 8 }}
        placeholder="An idea: the night the river ran backwards…"
        onMake={make}
        addLabel="Event"
        onAdd={() => {
          const e: HistoryEvent = { id: newId(), title: "New event", text: "", year: now };
          save([...events, e]);
          setOpen(e.id);
        }}
      />
      {events.length === 0 && !run.running && <p className="text-sm text-muted">Nothing on the timeline yet. The Lore tab’s entries stay as they are; events here have a date, so the game knows how long ago they were.</p>}
      <Timeline world={world} open={open} setOpen={setOpen} run={run} />
    </div>
  );
}

/** What a list of cards needs of whatever is running: whether it is, and a way to start something. */
export interface CultureRunner {
  running: string | null;
  start: (label: string, job: (signal: AbortSignal) => Promise<void>) => Promise<void>;
}

/** A world's events as cards, era by era: click one to edit it, or have another written in its place. Their order is their years'. */
export function Timeline({ world, open, setOpen, run }: { world: World; open: string | null; setOpen: (id: string | null) => void; run: CultureRunner }) {
  const saveWorld = useStore((s) => s.saveWorld);
  const settings = useStore((s) => s.settings);
  const cal = calendarOf(world);
  const events = useMemo(() => inOrder(world.history ?? []), [world.history]);
  const now = dateOf(cal, cal.present).year;
  const [redoing, setRedoing] = useState<string | null>(null);
  // Always onto the world as it is by then: a card can be edited while another is being written.
  const change = (fn: (list: HistoryEvent[]) => HistoryEvent[]) => {
    const w = useStore.getState().worlds[world.id];
    if (w) saveWorld({ ...w, history: fn(w.history ?? []), updatedAt: Date.now() });
  };
  const update = (id: string, patch: Partial<HistoryEvent>) => {
    change((l) => l.map((e) => (e.id === id ? { ...e, ...patch } : e)));
    // A new year can move it: keep it in sight.
    if ("year" in patch) requestAnimationFrame(() => document.getElementById(`event-${id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  };
  const redo = (e: HistoryEvent) => {
    setRedoing(e.id);
    void run
      .start(`Replacing ${e.title || "the event"}…`, async (signal) => {
        const made = await replaceEvent(settings, useStore.getState().worlds[world.id], e, signal);
        if (!signal.aborted) change((l) => l.map((x) => (x.id === e.id ? made : x)));
      })
      .finally(() => setRedoing(null));
  };

  return (
    <div className="relative pl-6">
      {events.length > 0 && <div className="absolute top-2 bottom-2 left-[7px] w-px bg-white/10" />}
      {events.map((e, i) => {
        const era = eraOf(cal, e.year);
        const newEra = i === 0 || eraOf(cal, events[i - 1].year)?.id !== era?.id;
        const holidays = world.holidays?.filter((h) => h.eventId === e.id) ?? [];
        return (
          <Fragment key={e.id}>
            {newEra && cal.eras.length > 0 && <h3 className={`pb-2 font-display text-lg text-ember ${i ? "pt-4" : ""}`}>{era?.name ?? "Before the eras"}</h3>}
            <section id={`event-${e.id}`} className={`group relative mb-2 rounded-2xl border bg-ink-950/30 ${open === e.id ? "border-ember/25" : "border-white/5"}`}>
              <span className={`absolute top-5 -left-[23px] size-3 rounded-full ring-4 ring-ink-900 ${e.year > now ? "bg-muted" : e.secret ? "bg-arcane" : "bg-ember"}`} />
              <div className="flex items-start">
                <button className="flex min-w-0 flex-1 items-start gap-3 py-3 pr-1 pl-4 text-left" onClick={() => setOpen(open === e.id ? null : e.id)}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-muted">
                      {eventWhen(cal, e)} · {agoLabel(e.year, now)}
                      {placeNames(world, e.placeIds) && ` · ${placeNames(world, e.placeIds)}`}
                    </span>
                    <span className="flex items-center gap-2 font-display text-lg leading-tight text-parchment">
                      {e.title || "Unnamed"}
                      {e.secret && (
                        <span className="flex items-center gap-1 rounded-md bg-arcane/15 px-1.5 py-0.5 font-sans text-[11px] text-violet-200" title="Only the narrator is told">
                          <EyeOff size={11} /> Secret
                        </span>
                      )}
                    </span>
                    {open !== e.id && e.text && <span className="mt-1 block text-sm text-parchment/75">{e.text}</span>}
                    {holidays.length > 0 && <span className="mt-1 block text-xs text-muted">Remembered on {holidays.map((h) => h.name).join(", ")}</span>}
                  </span>
                  <ChevronDown size={15} className={`mt-1 shrink-0 text-muted transition ${open === e.id ? "rotate-180" : ""}`} />
                </button>
                <button className="icon-btn mt-2 mr-2 shrink-0" title="Write a different event in its place" disabled={!!run.running} onClick={() => redo(e)}>
                  <RefreshCw size={13} className={redoing === e.id ? "animate-spin text-ember" : ""} />
                </button>
              </div>
              {open === e.id && <EventFields world={world} event={e} onChange={(p) => update(e.id, p)} onDelete={() => change((l) => l.filter((x) => x.id !== e.id))} />}
            </section>
          </Fragment>
        );
      })}
    </div>
  );
}

function EventFields({ world, event: e, onChange, onDelete }: { world: World; event: HistoryEvent; onChange: (p: Partial<HistoryEvent>) => void; onDelete: () => void }) {
  const cal = calendarOf(world);
  const at = (year: number, day = 0) => toTime(cal, { year, day, minute: 0 });
  return (
    <div className="space-y-4 border-t border-white/5 px-4 py-4">
      <div className="flex items-end gap-3">
        <Field label="Title" className="flex-1">
          <input className="field" value={e.title} onChange={(ev) => onChange({ title: ev.target.value })} />
        </Field>
        <DeleteIcon className="icon-btn mb-1" title="Delete this event" onConfirm={onDelete} />
      </div>
      <div className="flex flex-wrap gap-x-8 gap-y-4">
        <Field label="When">
          <DateInput
            cal={cal}
            value={at(e.year, e.day)}
            yearOnly={e.day === undefined}
            onChange={(t) => {
              const d = dateOf(cal, t);
              // One that went on keeps its length.
              onChange({ year: d.year, ...(e.day !== undefined && { day: d.day }), ...(e.endYear !== undefined && { endYear: e.endYear + d.year - e.year }) });
            }}
          />
          <label className="mt-1.5 flex w-fit items-center gap-1.5 text-xs text-muted">
            <input type="checkbox" className="accent-amber-500" checked={e.day !== undefined} onChange={(ev) => onChange({ day: ev.target.checked ? 0 : undefined })} /> The day is known
          </label>
        </Field>
        <Field label="Until">
          {e.endYear === undefined ? (
            <button className="btn-ghost text-xs" onClick={() => onChange({ endYear: e.year + 1 })}>
              Over within the year. Make it longer
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <DateInput cal={cal} value={at(e.endYear)} yearOnly onChange={(t) => onChange({ endYear: Math.max(e.year + 1, dateOf(cal, t).year) })} />
              <button className="btn-ghost text-xs" onClick={() => onChange({ endYear: undefined })}>
                Within the year
              </button>
            </div>
          )}
        </Field>
      </div>
      <Field label="What happened" hint="And what it left behind that can still be seen or felt.">
        <TextArea serif minRows={2} value={e.text} onChange={(text) => onChange({ text })} />
      </Field>
      <Field label="Where" hint="Told in full in adventures there; elsewhere people know its first sentence.">
        <PlaceTags world={world} ids={e.placeIds} onChange={(placeIds) => onChange({ placeIds })} />
      </Field>
      <label className="flex w-fit items-start gap-2 text-sm text-parchment">
        <input type="checkbox" className="mt-1 accent-violet-500" checked={!!e.secret} onChange={(ev) => onChange({ secret: ev.target.checked || undefined })} />
        <span>
          Secret
          <span className="block text-xs text-muted">Characters don’t know it. The narrator does, where it happened, and leaves signs of it to be found.</span>
        </span>
      </label>
    </div>
  );
}
