/**
 * Writes a world's history and holidays from its lore. The model says how many
 * years ago and names the month or moon; the dates are worked out here.
 */
import { nameGuide } from "./names";
import type { HistoryEvent, Holiday, Settings, World } from "../types";
import { calendarOf, dateOf, segmentDays, yearDays, yearLeaves } from "./calendar";
import { agoLabel, eventWhen, holidayWhen, inOrder } from "./culture";
import { newId } from "./defaults";
import { completeJSON } from "./llm";
import { loreOf } from "./lore";
import { placesOn } from "./map";
import { withFeel } from "./worldgen";

const str = { type: "string" } as const;
const int = { type: "integer" } as const;
const clamp = (n: unknown, lo: number, hi: number, fallback: number) => (typeof n === "number" && Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : fallback);
const EVERYWHERE = "the whole world";
const NOTHING = "nothing";

/** Its regions, and what is right inside them, as far as a prompt has room. */
const placesFor = (w: World) => {
  const top = placesOn(w.locations, undefined);
  return [...top, ...top.flatMap((l) => placesOn(w.locations, l.id))].slice(0, 40);
};
const enumOf = (names: string[]) => ({ type: "string", enum: [...new Set(names)] });
const placeIds = (w: World, name: string | undefined) => {
  const id = placesFor(w).find((l) => l.name === name)?.id;
  return id ? [id] : undefined;
};
const aboutWorld = (w: World) =>
  [
    `## World: ${w.name}\n${withFeel(w).description}`,
    loreOf(w) && `## Lore\n${loreOf(w).slice(0, 4000)}`,
    w.locations.length > 0 && `## Places\n${placesFor(w).map((l) => `- ${l.name}: ${l.description.slice(0, 140)}`).join("\n")}`,
    !!w.names?.length && `## How people are named (when you name someone new)\n${nameGuide(w.names, w.locations)}`,
  ]
    .filter(Boolean)
    .join("\n\n");
const historyLines = (w: World) => {
  const cal = calendarOf(w);
  const now = dateOf(cal, cal.present).year;
  return inOrder(w.history ?? []).map((e) => `- ${e.title} (${agoLabel(e.year, now)}): ${e.text.slice(0, 160)}`).join("\n");
};

export interface CultureAsk {
  settings: Settings;
  world: World;
  count: number;
  /** What to write about; empty = whatever the lore suggests. */
  idea?: string;
  /** Titles or names not to write again (one being replaced). */
  avoid?: string[];
  signal?: AbortSignal;
}

/** New events for a world's timeline (its own aren't included). */
export async function generateHistory({ settings, world, count, idea = "", avoid = [], signal }: CultureAsk): Promise<HistoryEvent[]> {
  const cal = calendarOf(world);
  const now = dateOf(cal, cal.present).year;
  const eras = [...cal.eras].sort((a, b) => a.start - b.start);
  const eraLines = eras.map((e, i) => {
    const end = eras[i + 1]?.start;
    return `- ${e.name}: began ${now - e.start} years ago${end !== undefined ? `, ended ${now - end} years ago` : ", still going"}`;
  });
  const have = world.history ?? [];
  const one = count === 1;
  const res = await completeJSON<{ events: { title: string; yearsAgo: number; lasted: number; place: string; secret: boolean; text: string }[] }>({
    profile: settings.chatModel,
    signal,
    schemaName: "history",
    maxTokens: 200 + count * 170,
    temperature: 0.85,
    schema: {
      type: "object",
      properties: {
        events: {
          type: "array",
          minItems: count,
          maxItems: count,
          items: {
            type: "object",
            properties: { title: str, yearsAgo: int, lasted: int, place: enumOf([EVERYWHERE, ...placesFor(world).map((l) => l.name)]), secret: { type: "boolean" }, text: str },
            required: ["title", "yearsAgo", "lasted", "place", "secret", "text"],
          },
        },
      },
      required: ["events"],
    },
    messages: [
      {
        role: "system",
        content: `You write the timeline of a roleplay world: ${one ? "one event" : `${count} events`} that made it what it is, true to its lore. Keep the lore's own names, causes and ages; add what it leaves out, never contradict it.
${one ? "" : "- Spread them: a few from long ago, several within living memory (under 80 years), one or two from the last few years that people still argue about. A mix of kinds: wars, foundings, disasters, discoveries, betrayals, reigns, a crime, a miracle. Some small and local.\n"}- title: 2-5 words, as people there call it ("The Drowning of Vell").
- yearsAgo: how many years before the present it happened (0 = this year). Match the eras: what began an era happened when that era began.
- lasted: how many years it went on (0 for something over within the year).
- place: where it happened.
- secret: true only when almost nobody alive knows it happened, or how it really went${one ? "" : " (one of them, two at most)"}.
- text: 2-3 plain sentences: what happened, who did it, and what it left behind that can still be seen or felt. Don't repeat the date.`,
      },
      {
        role: "user",
        content: [
          aboutWorld(world),
          eraLines.length > 0 && `## Eras\n${eraLines.join("\n")}`,
          have.length > 0 && `## Already on the timeline (don't repeat; you can follow from them)\n${historyLines(world)}`,
          avoid.length > 0 && `## Turned down (write about something else entirely)\n${avoid.map((a) => `- ${a}`).join("\n")}`,
          idea.trim() && `## Asked for\n${idea.trim()}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
  });
  const taken = new Set([...have.map((e) => e.title), ...avoid].map((t) => t.trim().toLowerCase()));
  return (res.events ?? []).flatMap((e): HistoryEvent[] => {
    const title = e.title?.trim();
    if (!title || taken.has(title.toLowerCase())) return [];
    taken.add(title.toLowerCase());
    const year = now - clamp(e.yearsAgo, 0, 100000, 50);
    const lasted = clamp(e.lasted, 0, 100000, 0);
    return [{ id: newId(), title, text: e.text?.trim() ?? "", year, ...(lasted > 0 && { endYear: year + lasted }), placeIds: placeIds(world, e.place), ...(e.secret && { secret: true }) }];
  });
}

/** New holidays for a world (its own aren't included). */
export async function generateHolidays({ settings, world, count, idea = "", avoid = [], signal }: CultureAsk): Promise<Holiday[]> {
  const cal = calendarOf(world);
  const leaves = yearLeaves(cal);
  const moons = cal.moons.flatMap((m) => (["full", "new"] as const).map((phase) => ({ label: `every ${phase} moon of ${m.name}`, moon: { id: m.id, phase } })));
  // A holiday everyone keeps can't remember what nobody knows.
  const known = inOrder(world.history ?? []).filter((e) => !e.secret && e.title.trim());
  const have = world.holidays ?? [];
  const one = count === 1;
  const res = await completeJSON<{ holidays: { name: string; when: string; day: number; lasts: number; place: string; remembers: string; description: string }[] }>({
    profile: settings.chatModel,
    signal,
    schemaName: "holidays",
    maxTokens: 200 + count * 150,
    temperature: 0.9,
    schema: {
      type: "object",
      properties: {
        holidays: {
          type: "array",
          minItems: count,
          maxItems: count,
          items: {
            type: "object",
            properties: {
              name: str,
              when: enumOf([...leaves.map((l) => l.label), ...moons.map((m) => m.label)]),
              day: int,
              lasts: int,
              place: enumOf([EVERYWHERE, ...placesFor(world).map((l) => l.name)]),
              remembers: enumOf([NOTHING, ...known.map((e) => e.title)]),
              description: str,
            },
            required: ["name", "when", "day", "lasts", "place", "remembers", "description"],
          },
        },
      },
      required: ["holidays"],
    },
    messages: [
      {
        role: "system",
        content: `You write the holidays of a roleplay world: ${one ? "one holiday" : `${count} holidays`} its people keep, growing out of its lore, beliefs, seasons, work and history. Not real-world holidays under new names.
${one ? "" : "- Vary them: a feast, a day of mourning or silence, one for the harvest or the thaw, one of games or masks, one with a rule nobody dares break. Some solemn, some rowdy. Spread them through the year.\n"}- name: 1-4 words, as people there call it.
- when: the part of the year it falls in${moons.length ? `, or a moon's phase for one kept every month${one ? "" : " (one at most)"}` : ""}. Fit it to the season.
- day: the day within that part, from 1. Any day will do: not always the 1st or the 15th.
- lasts: how many days (usually 1; a great festival 2-7).
- place: "${EVERYWHERE}" when everyone keeps it, or the place that does${one ? "" : " (two or three belong to one place)"}.
- remembers: the past event it marks, or "${NOTHING}".
- description: 2 plain sentences: what people do, eat, wear or avoid that day, in things you could see walking down the street, and why they keep it.`,
      },
      {
        role: "user",
        content: [
          aboutWorld(world),
          `## The year, in order\n${leaves.map((l) => `- ${l.label}: ${segmentDays(l.seg)} days`).join("\n")}`,
          known.length > 0 && `## Its history\n${known.map((e) => `- ${e.title} (${eventWhen(cal, e)}): ${e.text.slice(0, 160)}`).join("\n")}`,
          have.length > 0 && `## Holidays it has (don't repeat)\n${have.map((h) => `- ${h.name} (${holidayWhen(cal, h)}): ${h.description.slice(0, 120)}`).join("\n")}`,
          avoid.length > 0 && `## Turned down (write about something else entirely)\n${avoid.map((a) => `- ${a}`).join("\n")}`,
          idea.trim() && `## Asked for\n${idea.trim()}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
  });
  const taken = new Set([...have.map((h) => h.name), ...avoid].map((t) => t.trim().toLowerCase()));
  return (res.holidays ?? []).flatMap((h): Holiday[] => {
    const name = h.name?.trim();
    if (!name || taken.has(name.toLowerCase())) return [];
    taken.add(name.toLowerCase());
    const leaf = leaves.find((l) => l.label === h.when) ?? leaves[0];
    const moon = moons.find((m) => m.label === h.when)?.moon;
    const eventId = known.find((e) => e.title === h.remembers)?.id;
    const day = moon ? 0 : Math.min(yearDays(cal) - 1, leaf.start + clamp(h.day, 1, leaf.days, 1) - 1);
    return [{ id: newId(), name, description: h.description?.trim() ?? "", day, days: clamp(h.lasts, 1, moon ? 3 : 14, 1), ...(moon && { moon }), placeIds: placeIds(world, h.place), ...(eventId && { eventId }) }];
  });
}

const AGAIN = "It came back the same as before. Try again.";

/** A different event in the place of one; the rest of the timeline is told and stays. */
export async function replaceEvent(settings: Settings, world: World, event: HistoryEvent, signal?: AbortSignal): Promise<HistoryEvent> {
  const [made] = await generateHistory({ settings, world: { ...world, history: world.history?.filter((e) => e.id !== event.id) }, count: 1, avoid: [event.title], signal });
  if (!made) throw new Error(AGAIN);
  return made;
}

/** A different holiday in the place of one. */
export async function replaceHoliday(settings: Settings, world: World, holiday: Holiday, signal?: AbortSignal): Promise<Holiday> {
  const [made] = await generateHolidays({ settings, world: { ...world, holidays: world.holidays?.filter((h) => h.id !== holiday.id) }, count: 1, avoid: [holiday.name], signal });
  if (!made) throw new Error(AGAIN);
  return made;
}
