/**
 * Writes a world's calendar: what its year is divided into, its week, the
 * parts of its day, its eras and its moons, all named to fit the world. The
 * model names things and picks rough sizes; the numbers are checked here.
 */
import { loreOf } from "./lore";
import type { Calendar, CalendarSegment, Character, Era, Settings, World } from "../types";
import { completeJSON } from "./llm";
import { newId } from "./defaults";
import { withFeel } from "./worldgen";
import { bornYearsBefore, calendarOf, defaultDayParts, tidySegments, toTime, yearDays } from "./calendar";

const str = { type: "string" } as const;
const int = { type: "integer" } as const;
const clamp = (n: unknown, lo: number, hi: number, fallback: number) => (typeof n === "number" && Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : fallback);

interface RawCalendar {
  segments: { name: string; days: number; parts: { name: string; days: number }[] }[];
  weekdays: string[];
  hoursPerDay: number;
  dayParts: { name: string; hour: number }[];
  eras: { name: string; short: string; before: boolean; years: number }[];
  presentYearOfEra: number;
  moons: { name: string; cycleDays: number; color: string }[];
}

const MOON_COLORS = ["#e8e4d8", "#c9d6ff", "#ffb4a2", "#b8f2c8", "#e0b0ff"];

/** Names used twice, among months, weekdays or parts of the day. */
const repeats = (r: RawCalendar) => {
  const twice = (names: string[]) => names.length !== new Set(names.map((n) => n?.trim().toLowerCase())).size;
  const flat = (r.segments ?? []).flatMap((s) => [s.name, ...(s.parts ?? []).map((p) => p.name)]);
  return twice(flat) || twice(r.weekdays ?? []) || twice((r.dayParts ?? []).map((p) => p.name));
};

export async function generateCalendar(settings: Settings, world: World, signal?: AbortSignal): Promise<Calendar> {
  // The model sometimes starts its list of months over: asked again, up to twice.
  let res = await askCalendar(settings, world, signal);
  for (let i = 0; i < 2 && repeats(res); i++) res = await askCalendar(settings, world, signal);
  return toCalendar(res, world);
}

async function askCalendar(settings: Settings, world: World, signal?: AbortSignal): Promise<RawCalendar> {
  const w = withFeel(world);
  return completeJSON<RawCalendar>({
    profile: settings.chatModel,
    signal,
    schemaName: "calendar",
    maxTokens: 1400,
    temperature: 0.9,
    schema: {
      type: "object",
      properties: {
        segments: {
          type: "array",
          minItems: 2,
          maxItems: 16,
          items: {
            type: "object",
            properties: {
              name: str,
              days: int,
              parts: { type: "array", maxItems: 6, items: { type: "object", properties: { name: str, days: int }, required: ["name", "days"] } },
            },
            required: ["name", "days", "parts"],
          },
        },
        weekdays: { type: "array", minItems: 3, maxItems: 10, items: str },
        hoursPerDay: int,
        dayParts: { type: "array", minItems: 3, maxItems: 8, items: { type: "object", properties: { name: str, hour: int }, required: ["name", "hour"] } },
        eras: {
          type: "array",
          minItems: 1,
          maxItems: 4,
          items: { type: "object", properties: { name: str, short: str, before: { type: "boolean" }, years: int }, required: ["name", "short", "before", "years"] },
        },
        presentYearOfEra: int,
        moons: { type: "array", maxItems: 3, items: { type: "object", properties: { name: str, cycleDays: int, color: str }, required: ["name", "cycleDays", "color"] } },
      },
      required: ["segments", "weekdays", "hoursPerDay", "dayParts", "eras", "presentYearOfEra", "moons"],
    },
    messages: [
      {
        role: "system",
        content: `You design the calendar of a roleplay world: how its people count days, weeks, the year and the ages. Everything is named in the world's own style and fits its lore and naming. Not the real-world months or weekdays. Every name is used once: no month, weekday or part of the day repeats another.
- segments: what the year is divided into, in order through the year. Pick what suits this world: about 12 months of ~30 days; or 4-6 seasons; or seasons that each hold a few months (then each season's parts are its months, and the season's days are theirs added up). parts = [] when a segment isn't divided. The year totals roughly 300-420 days.
- weekdays: the days of the week, 5-10 of them, in order.
- hoursPerDay: 24, unless the world's lore clearly says its days are longer or shorter.
- dayParts: 4-7 named parts of the day with the hour each starts (0 to hoursPerDay-1), in order: something like dawn, morning, midday, evening, night, in the world's words.
- eras: 1-3 ages of history, oldest first, as the lore suggests. name ("The Age of Ash"), short (an abbreviation written with the year, like "AA"), before (true if the abbreviation goes before the number: "AA 412"), years = how long it lasted (the last, current era: its years so far).
- presentYearOfEra: the year it is now in the current era.
- moons: the world's moons (most worlds have 1; 0 if it has none; 2-3 only if the lore calls for it). cycleDays = days from full moon to full moon (8-60). color = a CSS hex color for its light.`,
      },
      {
        role: "user",
        content: [`## World: ${w.name}\n${w.description}`, loreOf(w) && `## Lore\n${loreOf(w).slice(0, 3500)}`].filter(Boolean).join("\n\n"),
      },
    ],
  });
}

function toCalendar(r: RawCalendar, world: World): Calendar {
  const base = calendarOf(world);
  const seg = (x: { name: string; days: number }): CalendarSegment => ({ id: newId(), name: x.name?.trim() || "Unnamed", days: clamp(x.days, 1, 200, 30) });
  let segments: CalendarSegment[] = (r.segments ?? [])
    .filter((s) => s.name?.trim())
    .map((s) => {
      const parts = (s.parts ?? []).filter((p) => p.name?.trim()).map(seg);
      return parts.length >= 2 ? { ...seg(s), parts } : seg(s);
    });
  segments = tidySegments(segments);
  if (segments.length < 2) segments = base.segments;
  const hoursPerDay = clamp(r.hoursPerDay, 12, 48, 24);
  const parts = (r.dayParts ?? [])
    .filter((p) => p.name?.trim())
    .map((p) => ({ id: newId(), name: p.name.trim(), start: clamp(p.hour, 0, hoursPerDay - 1, 0) }))
    .sort((a, b) => a.start - b.start)
    .filter((p, i, list) => i === 0 || p.start !== list[i - 1].start);
  // Eras end to end, the first from year 1.
  const eras: Era[] = [];
  let start = 1;
  for (const e of (r.eras ?? []).filter((x) => x.name?.trim())) {
    eras.push({ id: newId(), name: e.name.trim(), short: e.short?.trim().slice(0, 8) ?? "", before: !!e.before, start });
    start += clamp(e.years, 1, 100000, 500);
  }
  const current = eras[eras.length - 1];
  const yearOfEra = clamp(r.presentYearOfEra, 1, 100000, 100);
  const presentYear = current ? current.start + yearOfEra - 1 : yearOfEra;
  const cal: Calendar = {
    ...base,
    segments,
    weekdays: (r.weekdays ?? []).map((d) => d?.trim()).filter(Boolean).slice(0, 10),
    hoursPerDay,
    dayParts: parts.length >= 3 ? parts : defaultDayParts(),
    eras,
    moons: (r.moons ?? [])
      .filter((m) => m.name?.trim())
      .slice(0, 3)
      .map((m, i) => {
        const cycle = clamp(m.cycleDays, 8, 60, 29);
        return { id: newId(), name: m.name.trim(), cycle, offset: Math.floor(Math.random() * cycle), color: /^#[0-9a-f]{6}$/i.test(m.color ?? "") ? m.color : MOON_COLORS[i] };
      }),
  };
  if (cal.weekdays.length < 3) cal.weekdays = base.weekdays;
  // The present: a day of the year by chance, mid-morning.
  const morning = cal.dayParts.find((p) => p.start >= hoursPerDay * 0.25 && p.start <= hoursPerDay * 0.45)?.start ?? Math.round(hoursPerDay * 0.375);
  cal.present = toTime(cal, { year: presentYear, day: Math.floor(Math.random() * yearDays(cal)), minute: Math.round(morning * 60) });
  return cal;
}

/**
 * Birthdays for characters without one: their ages read off their
 * descriptions (a batch at a time), then a birth date that many years before
 * the world's present, on a day of the year by chance.
 */
export async function guessBirthdays(settings: Settings, world: World, people: Character[], signal?: AbortSignal, onBatch?: (done: Character[]) => void): Promise<Character[]> {
  const cal = calendarOf(world);
  const out: Character[] = [];
  for (let i = 0; i < people.length; i += 20) {
    const batch = people.slice(i, i + 20);
    const res = await completeJSON<{ ages: { name: string; age: number }[] }>({
      profile: settings.chatModel,
      signal,
      schemaName: "ages",
      maxTokens: 60 + batch.length * 25,
      temperature: 0.3,
      schema: {
        type: "object",
        properties: { ages: { type: "array", items: { type: "object", properties: { name: { type: "string", enum: batch.map((c) => c.name) }, age: int }, required: ["name", "age"] } } },
        required: ["ages"],
      },
      messages: [
        {
          role: "system",
          content: "Give each character's age in whole years, as their description shows or suggests (\"grey-bearded\" is old, \"a girl of twelve\" is 12). Where nothing says, pick what fits their role. Every character, once.",
        },
        { role: "user", content: batch.map((c) => `- ${c.name} (${c.stats.className}): ${c.description.slice(0, 400)}`).join("\n") },
      ],
    });
    const done = batch.map((c) => {
      const age = res.ages?.find((a) => a.name === c.name)?.age;
      return { ...c, born: bornYearsBefore(cal, cal.present, clamp(age, 1, 5000, 30)), updatedAt: Date.now() };
    });
    out.push(...done);
    onBatch?.(done);
  }
  return out;
}
