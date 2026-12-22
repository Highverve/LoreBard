/**
 * A world's history and holidays. Both sit on its calendar: an event on a year
 * (sometimes a day of it), a holiday on a day of the year or a moon's phase.
 * What an adventure is told of them follows its own clock and place: what is
 * kept there today, and only what has already happened by then.
 */
import type { Calendar, Chat, GameEvent, HistoryEvent, Holiday, ID, Location, World } from "../types";
import { calendarOf, carryDate, chatTime, dateOf, dayLabel, dayNumber, moonPhase, toTime, yearDays, yearLabel, dayMinutes } from "./calendar";
import { skyText } from "./climate";
import { lineage } from "./map";
import { chatPlaces } from "./scene";

export type HolidayEvent = Extract<GameEvent, { type: "holiday" }>;

const mod = (n: number, m: number) => ((n % m) + m) % m;
const PHASE = { new: 0, full: 0.5 } as const;

// ---------------------------------------------------------------------------
// Holidays
// ---------------------------------------------------------------------------

/** Days from the start of day `day` until a moon reaches a phase (under 1: it does so that day). Undefined for a moon that's gone. */
function untilPhase(cal: Calendar, moon: NonNullable<Holiday["moon"]>, day: number): number | undefined {
  const m = cal.moons.find((x) => x.id === moon.id);
  if (!m) return undefined;
  return mod(PHASE[moon.phase] - moonPhase(cal, m, day * dayMinutes(cal)).at, 1) * Math.max(1, m.cycle);
}

/** The next day (counted from year 1) a holiday begins, on `from` or after. */
export function nextStart(cal: Calendar, h: Holiday, from: number): number | undefined {
  if (h.moon) {
    const wait = untilPhase(cal, h.moon, from);
    return wait === undefined ? undefined : from + Math.floor(wait);
  }
  const yd = yearDays(cal);
  return from + mod(Math.min(h.day, yd - 1) - from, yd);
}

/** The day a holiday under way on `day` began, or undefined when it isn't on. */
export function startedOn(cal: Calendar, h: Holiday, day: number): number | undefined {
  const start = nextStart(cal, h, day - Math.max(1, h.days) + 1);
  return start !== undefined && start <= day ? start : undefined;
}

/** Whether something tied to places reaches here. Tied to none (or only to places since deleted): it's the whole world's. */
function reaches(placeIds: ID[] | undefined, places: Location[], here: ID | undefined): boolean {
  const tied = placeIds?.filter((id) => places.some((l) => l.id === id)) ?? [];
  if (!tied.length) return true;
  return lineage(places, here).some((l) => tied.includes(l.id));
}

export interface HolidayOn {
  holiday: Holiday;
  /** The day it began, counted from year 1. */
  start: number;
  /** Which day of it this is, from 1. */
  nth: number;
}

/** The holidays under way at a time and place. */
export function holidaysOn(world: World | undefined, time: number, places: Location[], here: ID | undefined): HolidayOn[] {
  if (!world?.holidays?.length) return [];
  const cal = calendarOf(world);
  const day = dayNumber(cal, time);
  return world.holidays.flatMap((holiday) => {
    const start = holiday.name.trim() && reaches(holiday.placeIds, places, here) ? startedOn(cal, holiday, day) : undefined;
    return start === undefined ? [] : [{ holiday, start, nth: day - start + 1 }];
  });
}

/** The holidays that begin after today, soonest first, with the days until each. */
export function holidaysAhead(world: World | undefined, time: number, places: Location[], here: ID | undefined, within = Infinity): { holiday: Holiday; inDays: number }[] {
  if (!world?.holidays?.length) return [];
  const cal = calendarOf(world);
  const day = dayNumber(cal, time);
  return world.holidays
    .filter((h) => h.name.trim() && reaches(h.placeIds, places, here))
    .flatMap((holiday) => {
      const start = nextStart(cal, holiday, day + 1);
      return start !== undefined && start - day <= within ? [{ holiday, inDays: start - day }] : [];
    })
    .sort((a, b) => a.inDays - b.inDays);
}

/** "3rd of Frostmoot, 2 days", "Every full Pale Lady". */
export function holidayWhen(cal: Calendar, h: Holiday): string {
  const span = h.days > 1 ? `, ${h.days} days` : "";
  if (!h.moon) return `${dayLabel(cal, Math.min(h.day, yearDays(cal) - 1))}${span}`;
  const m = cal.moons.find((x) => x.id === h.moon!.id);
  return m ? `Every ${h.moon.phase} moon${cal.moons.length > 1 ? ` of ${m.name}` : ""}${span}` : "Its moon is gone";
}

export const inDaysLabel = (n: number) => (n <= 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

/** Cards for the holidays under way that this adventure hasn't had one for yet. */
export function holidayChange(chat: Chat, world: World | undefined): HolidayEvent[] {
  if (!world?.holidays?.length) return [];
  const at = chatTime(chat, world);
  const told = new Set(chat.messages.flatMap((m) => m.swipes[m.activeSwipe]?.events ?? []).flatMap((e) => (e.type === "holiday" ? [`${e.holidayId}:${e.start}`] : [])));
  return holidaysOn(world, at, chatPlaces(chat, world), chat.currentLocationId)
    .filter((o) => !told.has(`${o.holiday.id}:${o.start}`))
    .map((o) => ({ type: "holiday", holidayId: o.holiday.id, name: o.holiday.name, about: o.holiday.description, start: o.start, nth: o.nth, days: o.holiday.days }));
}

const sentence = (s: string) => (s.trim() && !/[.!?…"]$/.test(s.trim()) ? `${s.trim()}.` : s.trim());

/** A holiday card in words, for the story. */
export const holidayText = (e: HolidayEvent) => `Today is ${e.name}${e.days > 1 ? ` (day ${e.nth} of ${e.days})` : ""}. ${sentence(e.about)}`.trim();

/** What the world around them just did, in words: a turn in the sky, or a holiday. Empty for other events. */
export const turnText = (e: GameEvent) => (e.type === "sky" ? skyText(e) : e.type === "holiday" ? holidayText(e) : "");

/** The holidays for a prompt: what is kept here today, and what is near. */
export function holidayBriefing(chat: Chat, world: World | undefined, time: number): string {
  const places = chatPlaces(chat, world);
  const today = holidaysOn(world, time, places, chat.currentLocationId);
  const soon = holidaysAhead(world, time, places, chat.currentLocationId, 7)
    .filter((x) => !today.some((t) => t.holiday.id === x.holiday.id))
    .slice(0, 2);
  return [
    ...today.map(({ holiday: h, nth }) => `Today is a holiday here: ${h.name}${h.days > 1 ? ` (day ${nth} of ${h.days})` : ""}. ${sentence(h.description)} People keep it; let it show where it fits.`),
    ...soon.map(({ holiday: h, inDays }) => `Coming up: ${h.name}, ${inDaysLabel(inDays)}. ${sentence(h.description)}`),
  ].join("\n");
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

/** Oldest first; within a year, those without a day come first. */
export const inOrder = (events: HistoryEvent[]) => [...events].sort((a, b) => a.year - b.year || (a.day ?? -1) - (b.day ?? -1));

/** "TA 412", "TA 412 to TA 420", "3rd of Frostmoot, TA 412". */
export const eventWhen = (cal: Calendar, e: HistoryEvent) =>
  `${e.day === undefined ? "" : `${dayLabel(cal, Math.min(e.day, yearDays(cal) - 1))}, `}${yearLabel(cal, e.year)}${e.endYear !== undefined && e.endYear > e.year ? ` to ${yearLabel(cal, e.endYear)}` : ""}`;

/** How long ago, from a year: "38 years ago", "this year". */
export const agoLabel = (year: number, now: number) => {
  const n = now - year;
  return n === 0 ? "this year" : n === 1 ? "last year" : n > 0 ? `${n} years ago` : n === -1 ? "next year" : `in ${-n} years`;
};

/** Whether an event has begun by a time. */
const happened = (cal: Calendar, e: HistoryEvent, time: number) => {
  const now = dateOf(cal, time);
  return e.year < now.year || (e.year === now.year && (e.day === undefined || e.day <= now.day));
};

/** A text's first sentence, cut short if it runs on. */
const gist = (s: string) => {
  const first = /^[\s\S]*?[.!?…](?=\s|$)/.exec(s.trim())?.[0] ?? s.trim();
  return first.length > 220 ? `${first.slice(0, 220).replace(/\s+\S*$/, "")}…` : first;
};

/** The history for a prompt: a sentence for each event that has happened, told in full where it was here or just came up. Secrets are the narrator's alone. */
export function historyBriefing(world: World | undefined, time: number, places: Location[], here: ID | undefined, recent: string, narrator: boolean): string {
  if (!world?.history?.length) return "";
  const cal = calendarOf(world);
  const now = dateOf(cal, time).year;
  const line = lineage(places, here).map((l) => l.id);
  const said = recent.toLowerCase();
  const near = (e: HistoryEvent) => {
    const title = e.title.toLowerCase().replace(/^(the|a|an)\s+/, "").trim();
    return (title.length > 3 && said.includes(title)) || !!e.placeIds?.some((id) => line.includes(id));
  };
  const known = inOrder(world.history).filter((e) => e.title.trim() && happened(cal, e, time) && (narrator || !e.secret));
  // The nearest to the moment in full, a handful at most; the rest in a sentence, so nobody has to make up what they were.
  const full = new Set(known.filter(near).slice(-5));
  const lines = known
    .filter((e) => full.has(e) || !e.secret)
    .slice(-16)
    .map((e) => {
      const over = e.endYear === undefined || e.endYear <= e.year ? "" : e.endYear <= now ? `, ending ${agoLabel(e.endYear, now)}` : ", and still going on";
      return `- ${e.title} (${eventWhen(cal, e)}; ${agoLabel(e.year, now)}${over})${e.text.trim() ? `: ${full.has(e) ? sentence(e.text) : gist(e.text)}` : ""}${e.secret ? " SECRET: almost nobody knows this. Never state it outright; at most, leave signs to be found." : ""}`;
    });
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// When the calendar changes
// ---------------------------------------------------------------------------

type Culture = Pick<World, "holidays" | "history">;

/** History and holidays on a calendar whose year was reshaped: each keeps its month or season and the day in it. */
export function carryCulture(from: Calendar, to: Calendar, w: Culture): Culture {
  const day = (d: number) => dateOf(to, carryDate(from, to, toTime(from, { year: 1, day: Math.min(d, yearDays(from) - 1), minute: 0 }))).day;
  return {
    ...(w.holidays && { holidays: w.holidays.map((h) => ({ ...h, day: day(h.day) })) }),
    ...(w.history && { history: w.history.map((e) => (e.day === undefined ? e : { ...e, day: day(e.day) })) }),
  };
}

/** History and holidays on a wholly new calendar: events stay as many years before the present, days as far through the year. */
export function rebaseCulture(from: Calendar, to: Calendar, w: Culture): Culture {
  const years = dateOf(to, to.present).year - dateOf(from, from.present).year;
  const day = (d: number) => Math.min(yearDays(to) - 1, Math.floor((d / yearDays(from)) * yearDays(to)));
  const moon = (m: Holiday["moon"]): Holiday["moon"] => {
    const now = m && (to.moons.find((x) => x.id === m.id) ?? to.moons[from.moons.findIndex((x) => x.id === m.id)] ?? to.moons[0]);
    return now && { ...m!, id: now.id };
  };
  return {
    ...(w.holidays && { holidays: w.holidays.map((h) => ({ ...h, day: day(h.day), moon: moon(h.moon) })) }),
    ...(w.history && {
      history: w.history.map((e) => ({ ...e, year: e.year + years, ...(e.endYear !== undefined && { endYear: e.endYear + years }), ...(e.day !== undefined && { day: day(e.day) }) })),
    }),
  };
}
