import { useMemo } from "react";
import type { Calendar, CalendarSegment } from "../types";
import { dateOf, dayMinutes, dayPartOf, segmentDays, toTime } from "../lib/calendar";

/** Every innermost segment of the year with the day it starts on, labelled with its outer ones ("Winter › Frostmoot"). */
function leaves(cal: Calendar): { seg: CalendarSegment; label: string; start: number; days: number }[] {
  const out: { seg: CalendarSegment; label: string; start: number; days: number }[] = [];
  const walk = (list: CalendarSegment[], from: number, path: string[]) => {
    let at = from;
    for (const s of list) {
      if (s.parts?.length) walk(s.parts, at, [...path, s.name]);
      else out.push({ seg: s, label: [...path, s.name].join(" › "), start: at, days: segmentDays(s) });
      at += segmentDays(s);
    }
  };
  walk(cal.segments, 0, []);
  return out;
}

/**
 * A date (and, with `time`, an hour) on a world's calendar: era, year, the
 * month or season, the day, and the part of the day. `value` is minutes since
 * year 1.
 */
export function DateInput({ cal, value, onChange, time = false, yearOnly = false }: { cal: Calendar; value: number; onChange: (v: number) => void; time?: boolean; yearOnly?: boolean }) {
  const d = dateOf(cal, value);
  const list = useMemo(() => leaves(cal), [cal]);
  const eras = useMemo(() => [...cal.eras].sort((a, b) => a.start - b.start), [cal.eras]);
  const era = [...eras].reverse().find((e) => e.start <= d.year);
  const leafIndex = Math.max(0, list.findIndex((l) => d.day >= l.start && d.day < l.start + l.days));
  const leaf = list[leafIndex];
  const set = (p: Partial<typeof d>) => onChange(toTime(cal, { ...d, ...p }));
  const hours = Math.max(1, Math.round(cal.hoursPerDay));
  const dayM = dayMinutes(cal);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {eras.length > 0 && (
        <select className="field w-auto" value={era?.id ?? ""} onChange={(e) => {
          const to = eras.find((x) => x.id === e.target.value);
          if (to) set({ year: to.start + (era ? d.year - era.start : 0) });
        }}>
          {!era && <option value="">Before {eras[0].name}</option>}
          {eras.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      )}
      <input
        type="number"
        className="field w-24 tabular-nums"
        title="Year"
        value={era ? d.year - era.start + 1 : d.year}
        onChange={(e) => {
          const n = Math.round(Number(e.target.value));
          if (Number.isFinite(n)) set({ year: era ? era.start + n - 1 : n });
        }}
      />
      {!yearOnly && (
        <>
          <select className="field w-auto" value={leafIndex} onChange={(e) => {
            const to = list[Number(e.target.value)];
            if (to) set({ day: to.start + Math.min(d.day - (leaf?.start ?? 0), to.days - 1) });
          }}>
            {list.map((l, i) => (
              <option key={l.seg.id} value={i}>
                {l.label}
              </option>
            ))}
          </select>
          <input
            type="number"
            className="field w-16 tabular-nums"
            title="Day"
            min={1}
            max={leaf?.days}
            value={d.day - (leaf?.start ?? 0) + 1}
            onChange={(e) => {
              const n = Math.round(Number(e.target.value));
              if (Number.isFinite(n) && leaf) set({ day: leaf.start + Math.max(0, Math.min(leaf.days - 1, n - 1)) });
            }}
          />
        </>
      )}
      {time && (
        <select className="field w-auto" title="Hour" value={Math.floor(d.minute / 60)} onChange={(e) => set({ minute: Math.min(dayM - 1, Number(e.target.value) * 60) })}>
          {Array.from({ length: hours }, (_, h) => (
            <option key={h} value={h}>
              {h}:00 · {dayPartOf(cal, h * 60)?.name ?? ""}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
