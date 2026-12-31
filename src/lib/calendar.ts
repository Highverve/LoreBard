/**
 * Calendars and the clock. Time is one number everywhere: minutes since the
 * start of year 1 (negative before it). A world's calendar decides how that
 * number reads: its year's segments (months, seasons, and parts inside them),
 * weekdays, named parts of the day, eras and moons.
 */
import type { Calendar, CalendarSegment, Chat, GameEvent, ID, Location, Moon, World } from "../types";
import { newId } from "./defaults";
import { layout, lineage, placesOn } from "./map";

const MONTHS: [string, number][] = [
  ["January", 31],
  ["February", 28],
  ["March", 31],
  ["April", 30],
  ["May", 31],
  ["June", 30],
  ["July", 31],
  ["August", 31],
  ["September", 30],
  ["October", 31],
  ["November", 30],
  ["December", 31],
];

/** Dawn, morning, afternoon, evening and night, at the usual hours of a 24-hour day. */
export const defaultDayParts = () => [
  { id: newId(), name: "Dawn", start: 5 },
  { id: newId(), name: "Morning", start: 7 },
  { id: newId(), name: "Afternoon", start: 12 },
  { id: newId(), name: "Evening", start: 18 },
  { id: newId(), name: "Night", start: 21 },
];

/** A familiar calendar: twelve months, a seven-day week, one moon. Worlds without their own use it. */
export function defaultCalendar(): Calendar {
  const cal: Calendar = {
    // The same ids every time: weather chances and holidays are kept by them.
    segments: MONTHS.map(([name, days]) => ({ id: name.toLowerCase(), name, days })),
    weekdays: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
    hoursPerDay: 24,
    dayParts: defaultDayParts(),
    eras: [],
    moons: [{ id: "moon", name: "The Moon", cycle: 29.5, offset: 0 }],
    present: 0,
    timeScale: 1,
    shortRest: 60,
    longRest: 480,
  };
  return { ...cal, present: toTime(cal, { year: 1000, day: 120, minute: 9 * 60 }) };
}

let fallback: Calendar | undefined;
/** The world's calendar, or the default one. */
export const calendarOf = (world?: World): Calendar => world?.calendar ?? (fallback ??= defaultCalendar());

// ---------------------------------------------------------------------------
// Lengths
// ---------------------------------------------------------------------------

/** A segment's length: its parts' days added up, or its own. */
export const segmentDays = (s: CalendarSegment): number => (s.parts?.length ? s.parts.reduce((n, p) => n + segmentDays(p), 0) : Math.max(1, Math.round(s.days)));
export const yearDays = (cal: Calendar) => Math.max(1, cal.segments.reduce((n, s) => n + segmentDays(s), 0));
export const dayMinutes = (cal: Calendar) => Math.max(1, Math.round(cal.hoursPerDay * 60));
export const yearMinutes = (cal: Calendar) => yearDays(cal) * dayMinutes(cal);

/** Gives every segment with parts the length of its parts, so `days` is always right. */
export function tidySegments(segments: CalendarSegment[]): CalendarSegment[] {
  return segments.map((s) => (s.parts?.length ? { ...s, parts: tidySegments(s.parts), days: segmentDays(s) } : { ...s, parts: undefined, days: segmentDays(s) }));
}

// ---------------------------------------------------------------------------
// Reading a time
// ---------------------------------------------------------------------------

export interface DateParts {
  /** Absolute year: 1 is the first year. */
  year: number;
  /** Day of the year, from 0. */
  day: number;
  /** Minute of the day, from 0. */
  minute: number;
}

const mod = (n: number, m: number) => ((n % m) + m) % m;

export function dateOf(cal: Calendar, time: number): DateParts {
  const ym = yearMinutes(cal);
  const year = Math.floor(time / ym) + 1;
  const inYear = mod(time, ym);
  const dm = dayMinutes(cal);
  return { year, day: Math.floor(inYear / dm), minute: Math.floor(inYear % dm) };
}

export function toTime(cal: Calendar, d: DateParts): number {
  return (d.year - 1) * yearMinutes(cal) + d.day * dayMinutes(cal) + d.minute;
}

/** Days since the first day of year 1. */
export const dayNumber = (cal: Calendar, time: number) => Math.floor(time / dayMinutes(cal));

/** Which segment a day of the year falls in, outermost first, each with the day within it (from 0). */
export function segmentPath(cal: Calendar, day: number): { segment: CalendarSegment; day: number }[] {
  const path: { segment: CalendarSegment; day: number }[] = [];
  let list = cal.segments;
  let d = day;
  while (list.length) {
    let found: CalendarSegment | undefined;
    for (const s of list) {
      const len = segmentDays(s);
      if (d < len) {
        found = s;
        break;
      }
      d -= len;
    }
    if (!found) break;
    path.push({ segment: found, day: d });
    list = found.parts ?? [];
  }
  return path;
}

/** Every innermost segment of the year with the day it starts on, labelled with its outer ones ("Winter › Frostmoot"). */
export function yearLeaves(cal: Calendar): { seg: CalendarSegment; label: string; start: number; days: number }[] {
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

/** Whether two calendars lay out the year and day the same: same segments, lengths and hours. */
export function sameLayout(a: Calendar, b: Calendar): boolean {
  const key = (c: Calendar) => {
    const walk = (list: CalendarSegment[]): string => list.map((s) => `${s.id}:${segmentDays(s)}${s.parts?.length ? `(${walk(s.parts)})` : ""}`).join(",");
    return `${c.hoursPerDay}|${walk(c.segments)}`;
  };
  return key(a) === key(b);
}

/**
 * The same date on a reshaped calendar. Times are minutes since year 1, so a
 * shorter month or day would otherwise move every date (a whole year's worth
 * in a few centuries). Keeps the year, the month or season it falls in and the
 * day within it (or the nearest day there is), and the hour.
 */
export function carryDate(from: Calendar, to: Calendar, time: number): number {
  if (sameLayout(from, to)) return time;
  const d = dateOf(from, time);
  const path = segmentPath(from, d.day);
  const leaf = path[path.length - 1];
  let day = Math.min(d.day, yearDays(to) - 1);
  if (leaf) {
    const start = segmentStart(to, leaf.segment.id);
    const seg = start === undefined ? undefined : segmentPath(to, start).find((p) => p.segment.id === leaf.segment.id)?.segment;
    if (start !== undefined && seg) day = start + Math.min(leaf.day, segmentDays(seg) - 1);
  }
  return toTime(to, { year: d.year, day, minute: Math.min(d.minute, dayMinutes(to) - 1) });
}

/** The first day of the year a segment starts on (searched at every depth). */
export function segmentStart(cal: Calendar, id: ID): number | undefined {
  const walk = (list: CalendarSegment[], from: number): number | undefined => {
    let at = from;
    for (const s of list) {
      if (s.id === id) return at;
      const inner = s.parts?.length ? walk(s.parts, at) : undefined;
      if (inner !== undefined) return inner;
      at += segmentDays(s);
    }
    return undefined;
  };
  return walk(cal.segments, 0);
}

export const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

/** The year as written: "TA 412", "412 AR", or just "412". */
export function yearLabel(cal: Calendar, year: number): string {
  const era = [...cal.eras].sort((a, b) => b.start - a.start).find((e) => e.start <= year);
  if (!era) {
    // Before the first era: counted back from it.
    const first = [...cal.eras].sort((a, b) => a.start - b.start)[0];
    const name = first && (first.short.trim() || first.name.trim());
    return name ? `${(first.start - year).toLocaleString("en")} before ${name}` : `${year}`;
  }
  const n = year - era.start + 1;
  const tag = era.short.trim() || era.name.trim();
  if (!tag) return `${n}`;
  return era.before ? `${tag} ${n}` : `${n} ${tag}`;
}

/** The era a year falls in, if any. */
export const eraOf = (cal: Calendar, year: number) => [...cal.eras].sort((a, b) => b.start - a.start).find((e) => e.start <= year);

export const weekdayOf = (cal: Calendar, time: number) => (cal.weekdays.length ? cal.weekdays[mod(dayNumber(cal, time), cal.weekdays.length)] : undefined);

/** The named part of the day a minute falls in. Before the first part starts, it's still the last one (night). */
export function dayPartOf(cal: Calendar, minute: number) {
  const parts = [...cal.dayParts].sort((a, b) => a.start - b.start);
  if (!parts.length) return undefined;
  const hour = minute / 60;
  return [...parts].reverse().find((p) => p.start <= hour) ?? parts[parts.length - 1];
}

/** "14:05" on a day of any length. */
export function clockLabel(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = Math.floor(minute % 60);
  return `${h}:${String(m).padStart(2, "0")}`;
}

/** "3rd of Frostmoot" (with its season when the segment sits inside one: "3rd of Frostmoot, Winter"). */
export function dayLabel(cal: Calendar, day: number): string {
  const path = segmentPath(cal, day);
  const inner = path[path.length - 1];
  if (!inner) return `Day ${day + 1}`;
  const outer = path.length > 1 ? `, ${path[0].segment.name}` : "";
  return `${ordinal(inner.day + 1)} of ${inner.segment.name}${outer}`;
}

/** "Tuesday, 3rd of Frostmoot, TA 412". */
export function dateLabel(cal: Calendar, time: number): string {
  const d = dateOf(cal, time);
  const wd = weekdayOf(cal, time);
  return `${wd ? `${wd}, ` : ""}${dayLabel(cal, d.day)}, ${yearLabel(cal, d.year)}`;
}

/** "Evening (19:30)". */
export function timeOfDayLabel(cal: Calendar, time: number): string {
  const { minute } = dateOf(cal, time);
  const part = dayPartOf(cal, minute);
  return part ? `${part.name} (${clockLabel(minute)})` : clockLabel(minute);
}

// ---------------------------------------------------------------------------
// Moons
// ---------------------------------------------------------------------------

export const MOON_PHASES = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"] as const;

/** How far through its cycle a moon is (0 new, 0.5 full) and the phase's name. */
export function moonPhase(cal: Calendar, moon: Moon, time: number): { at: number; name: (typeof MOON_PHASES)[number] } {
  const cycle = Math.max(1, moon.cycle);
  const days = time / dayMinutes(cal) + moon.offset;
  const at = mod(days, cycle) / cycle;
  return { at, name: MOON_PHASES[Math.floor(mod(at * 8 + 0.5, 8))] };
}

/** "the Pale Lady is a waxing gibbous; Ruin is full" */
export function moonsLabel(cal: Calendar, time: number): string {
  return cal.moons
    .map((m) => {
      const p = moonPhase(cal, m, time).name;
      return `${m.name}: ${p.toLowerCase()}`;
    })
    .join("; ");
}

// ---------------------------------------------------------------------------
// Spans
// ---------------------------------------------------------------------------

/** "40 minutes", "3 hours", "2 days". */
export function spanLabel(cal: Calendar, minutes: number): string {
  const dm = dayMinutes(cal);
  if (minutes >= dm * 1.5) {
    const d = Math.round(minutes / dm);
    return `${d} day${d === 1 ? "" : "s"}`;
  }
  if (minutes >= 90 || (minutes >= 60 && minutes % 60 === 0)) {
    const h = Math.round(minutes / 60);
    return `${h} hour${h === 1 ? "" : "s"}`;
  }
  const m = Math.max(1, Math.round(minutes));
  return `${m} minute${m === 1 ? "" : "s"}`;
}

/** Minutes from `time` until the next start of a part of the day (tomorrow's if today's has begun). */
export function untilDayPart(cal: Calendar, time: number, partId: ID): number | undefined {
  const part = cal.dayParts.find((p) => p.id === partId);
  if (!part) return undefined;
  const { minute } = dateOf(cal, time);
  const start = Math.round(part.start * 60);
  const wait = start - minute;
  return wait > 0 ? wait : wait + dayMinutes(cal);
}

// ---------------------------------------------------------------------------
// The clock of an adventure
// ---------------------------------------------------------------------------

/** Minutes a message takes by itself (talk, a look around), before the world's time scale. */
export const TALK_MINUTES: Record<string, number> = { user: 1, character: 1, narrator: 3, system: 0 };

/** The time in an adventure after its first `upto` messages: its start, plus each message's own time and the time its events pass. */
export function chatTime(chat: Chat, world: World | undefined, upto = chat.messages.length): number {
  let t = chat.startTime ?? calendarOf(world).present;
  for (const m of chat.messages.slice(0, upto)) {
    t += m.minutes ?? 0;
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) if (e.type === "time") t += e.minutes;
  }
  return t;
}

export const timeEvent = (minutes: number, reason: string): GameEvent => ({ type: "time", minutes: Math.max(0, Math.round(minutes)), reason });

// ---------------------------------------------------------------------------
// Travel
// ---------------------------------------------------------------------------

/** Minutes to cross one square of a map, by how deep the map is: the world map, a region's, a town's, a building's. */
export const CELL_MINUTES = [240, 20, 3, 0.5];
/** The same for a world, which can have its own. */
export const squareMinutes = (cal: Calendar | undefined, depth: number) => {
  const d = Math.min(Math.max(0, depth), CELL_MINUTES.length - 1);
  return cal?.squares?.[d] ?? CELL_MINUTES[d];
};

/**
 * How long it takes to get from one place to another, by the world's own pace:
 * across the map they share (square by square, as the crow flies), plus a
 * little for going in and out of places on the way.
 */
export function travelMinutes(places: Location[], fromId: ID | undefined, toId: ID, cal: Calendar): number {
  // From a spot where a journey broke off: the rest of the way, or what was walked so far and on from there.
  const road = places.find((l) => l.id === fromId)?.between;
  if (road?.spot && places.some((l) => l.id === road.from)) {
    const { gone, toward } = road.spot;
    if (toId === road.from) return gone;
    const whole = travelMinutes(places, road.from, toId, cal);
    const ahead = toId === road.to || toId === toward || (!!places.find((l) => l.id === toId)?.between && travelMinutes(places, toId, toward, cal) < travelMinutes(places, road.from, toward, cal));
    return ahead ? Math.max(1, whole - gone) : gone + whole;
  }
  const cellMinutes = (depth: number) => squareMinutes(cal, depth);
  const up = lineage(places, fromId).reverse(); // outermost first
  const down = lineage(places, toId).reverse();
  let i = 0;
  while (i < up.length && i < down.length && up[i].id === down[i].id) i++;
  // i = depth of the map where the two ways part; the places on it are up[i] and down[i].
  let minutes = 0;
  const a = up[i];
  const b = down[i];
  if (a && b) {
    const level = placesOn(places, i === 0 ? undefined : up[i - 1].id);
    const at = layout(level);
    const pa = at.get(a.id);
    const pb = at.get(b.id);
    const cells = pa && pb ? Math.max(1, Math.hypot(pa.x - pb.x, pa.y - pb.y)) : 1;
    minutes += cells * cellMinutes(i);
  } else if (a || b) {
    // Straight into a place inside this one, or out to the one around it.
    minutes += cellMinutes(i);
  }
  // Going out of the places you're in, and into the ones on the other side.
  for (let d = i + 1; d < up.length; d++) minutes += cellMinutes(d);
  for (let d = i + 1; d < down.length; d++) minutes += cellMinutes(d);
  return Math.max(1, Math.round(minutes * cal.timeScale));
}

// ---------------------------------------------------------------------------
// Birthdays and age
// ---------------------------------------------------------------------------

/** Whole years between a birth and a time. */
export const ageAt = (cal: Calendar, born: number, time: number) => Math.max(0, Math.floor((time - born) / yearMinutes(cal)));

/** A birth `years` years before `time`, on a random day of that year. */
export function bornYearsBefore(cal: Calendar, time: number, years: number): number {
  const day = Math.floor(Math.random() * yearDays(cal));
  const then = dateOf(cal, time);
  const year = then.year - years - (day > then.day ? 1 : 0);
  return toTime(cal, { year, day, minute: 0 });
}

/** Ages for the generators' rough age words. */
export function yearsForAge(word: string): number {
  const w = word.toLowerCase();
  const r = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));
  if (/child|kid/.test(w)) return r(8, 13);
  if (/teen|young adult|youth/.test(w)) return r(17, 24);
  if (/middle/.test(w)) return r(40, 58);
  if (/old|elder|aged/.test(w)) return r(60, 80);
  if (/young/.test(w)) return r(18, 26);
  return r(25, 39);
}

/** A birthday is today: same day of the year. */
export const isBirthday = (cal: Calendar, born: number, time: number) => dateOf(cal, born).day === dateOf(cal, time).day;
