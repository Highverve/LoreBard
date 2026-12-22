/**
 * Writes a world's climates and weather. The model says which built-in climate
 * each region is most like, how much warmer or colder, and what weather only
 * this world has; the numbers for the year come from lib/climate.ts.
 */
import { loreOf } from "./lore";
import type { Climate, Location, Settings, WeatherEffect, WeatherType, World, WorldClimate, YearCurve, YearWave } from "../types";
import { calendarOf } from "./calendar";
import { BASE_CLIMATES, builtInWeathers, climateFrom, climateOf, guessBase, plainLook, regionsOf, winterOf } from "./climate";
import { fromSeasons } from "./curves";
import { newId } from "./defaults";
import { completeJSON } from "./llm";
import { BEHAVIORS } from "./particles";
import { withFeel } from "./worldgen";

const str = { type: "string" } as const;
const int = { type: "integer" } as const;
const OFTEN = { never: 0, rare: 2, some: 7, often: 16 } as const;
type Often = keyof typeof OFTEN;
const often = { type: "string", enum: Object.keys(OFTEN) } as const;
const clamp = (n: unknown, lo: number, hi: number, fallback: number) => (typeof n === "number" && Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : fallback);

/** How a weather's chance moves through the year, in words the model can pick from. */
const COMES = { gently: "gentle", suddenly: "steps", "in pulses": "pulses", building: "saw", erratically: "chaotic" } as const satisfies Record<string, YearWave>;
type Comes = keyof typeof COMES;

/** "Tide-Song Climate" → "Tide-Song": the page says what it is. */
const plainName = (s?: string) => s?.trim().replace(/\s+climates?$/i, "");

/** What the pictures behind the story can show, in words the model can pick from. */
const EFFECT_HELP: Record<WeatherEffect, string> = {
  none: "nothing, and no sky",
  clear: "nothing falls",
  clouds: "drifting clouds",
  fog: "mist",
  rain: "rain",
  storm: "driving rain",
  snow: "snow",
  hail: "hail",
  dust: "blowing sand or dust",
  ash: "slowly falling ash",
  embers: "sparks rising",
  leaves: "leaves and petals on the wind",
  motes: "glowing magic motes",
  heat: "shimmering heat",
};
const effectLine = Object.entries(EFFECT_HELP).map(([k, v]) => `${k} (${v})`).join(", ");

interface RawWeather {
  name: string;
  description: string;
  effect: WeatherEffect;
  color: string;
  lightning: boolean;
  degrees: number;
  winter: Often;
  spring: Often;
  summer: Often;
  autumn: Often;
  comes: Comes;
}
/** Its chance through the year. */
const chanceOf = (r: RawWeather, winter: number): YearCurve => fromSeasons([OFTEN[r.winter] ?? 0, OFTEN[r.spring] ?? 0, OFTEN[r.summer] ?? 0, OFTEN[r.autumn] ?? 0], winter, COMES[r.comes]);
const weatherProps = {
  name: str,
  description: str,
  effect: { type: "string", enum: Object.keys(BEHAVIORS) },
  color: str,
  lightning: { type: "boolean" },
  degrees: int,
  winter: often,
  spring: often,
  summer: often,
  autumn: often,
  comes: { type: "string", enum: Object.keys(COMES) },
} as const;
const weatherAsk = `name (1-3 words, as people there call it), description (one sentence: what it's like to be out in it, what it does), effect = how it is drawn: ${effectLine}; color = a CSS hex color for what falls or drifts; lightning = true if it flashes; degrees = how much it warms (+) or cools (-) the air in °C (-15 to 15); winter, spring, summer, autumn = how common it is then (never, rare, some, often); comes = how that changes through the year: gently (like the seasons; most weather), suddenly (starts and stops on a day), in pulses (comes and goes, like a tide), building (more and more, then gone), erratically (no pattern; wild magic).`;

function toWeather(r: RawWeather): WeatherType {
  const effect = r.effect in BEHAVIORS ? r.effect : "clear";
  return {
    id: newId(),
    name: r.name?.trim() || "Strange weather",
    description: r.description?.trim() ?? "",
    temp: clamp(r.degrees, -20, 20, 0),
    look: plainLook(effect, { flashes: r.lightning ? 0.5 : 0, haze: effect === "ash" || effect === "storm" ? 0.2 : 0, ...(/^#[0-9a-f]{6}$/i.test(r.color ?? "") && { color: r.color }) }),
  };
}

const aboutWorld = (w: World, lore = 2500) => [`## World: ${w.name}\n${withFeel(w).description}`, loreOf(w) && `## Lore\n${loreOf(w).slice(0, lore)}`].filter(Boolean).join("\n\n");
const baseLine = BASE_CLIMATES.map((b) => `${b.key}: ${b.description}`).join("\n");
const segmentNames = (w: World) => calendarOf(w).segments.map((s) => s.name);

/** Every region's climate, and the weather only this world has. */
export async function generateClimate(settings: Settings, world: World, signal?: AbortSignal): Promise<WorldClimate> {
  const cal = calendarOf(world);
  const regions = regionsOf(world);
  const before = climateOf(world);
  const climates: Climate[] = [];
  const own: WeatherType[] = [];
  const assigned: Record<string, string> = {};
  let coldest: string | undefined;

  // A dozen regions at a time; the first call also sets the seasons and the world's own weather.
  for (let i = 0; i < Math.max(1, regions.length); i += 12) {
    const batch = regions.slice(i, i + 12);
    const first = i === 0;
    const names = batch.map((l) => l.name);
    const res = await completeJSON<{
      coldest?: string;
      regions: { place: string; like: string; name: string; description: string; warmth: number }[];
      weathers?: (RawWeather & { places: string[] })[];
    }>({
      profile: settings.chatModel,
      signal,
      schemaName: "climates",
      maxTokens: 500 + batch.length * 90 + 400,
      temperature: 0.8,
      schema: {
        type: "object",
        properties: {
          ...(first && { coldest: { type: "string", enum: [...new Set(segmentNames(world))] } }),
          regions: {
            type: "array",
            minItems: batch.length,
            maxItems: batch.length,
            items: {
              type: "object",
              properties: { place: names.length ? { type: "string", enum: names } : str, like: { type: "string", enum: BASE_CLIMATES.map((b) => b.key) }, name: str, description: str, warmth: int },
              required: ["place", "like", "name", "description", "warmth"],
            },
          },
          ...(first && {
            weathers: {
              type: "array",
              minItems: 1,
              maxItems: 3,
              items: { type: "object", properties: { ...weatherProps, places: { type: "array", items: names.length ? { type: "string", enum: names } : str } }, required: [...Object.keys(weatherProps), "places"] },
            },
          }),
        },
        required: first ? ["coldest", "regions", "weathers"] : ["regions"],
      },
      messages: [
        {
          role: "system",
          content: `You set the climates of a roleplay world, region by region, from its lore and places.
${first ? `- coldest: the part of the year that is the middle of winter, or the coldest there is, going by its name.\n` : ""}- regions: every region once. place = its name. like = the built-in climate nearest to it. name = a short name for its climate in the world's own style (1-3 words, without the word "climate"; the same name for regions that share one). description = one sentence on its weather through the year. warmth = degrees °C to add to the built-in climate's temperatures (-12 to 12, usually 0).
${first ? `- weathers: 1-3 kinds of weather found only in this world, that follow from its lore or a region's nature (ash from a volcano, singing wind, rain that glows). Not plain rain, snow or fog: those are there already. ${weatherAsk} places = the regions it happens in.\n` : ""}
## Built-in climates
${baseLine}`,
        },
        {
          role: "user",
          content: [aboutWorld(world), `## The year\n${segmentNames(world).join(", ")}`, `## Regions\n${batch.map((l) => `- ${l.name}: ${l.description.slice(0, 260)}`).join("\n") || "(none yet)"}`].join("\n\n"),
        },
      ],
    });
    if (first) coldest = cal.segments.find((s) => s.name === res.coldest)?.id;
    for (const l of batch) {
      const r = res.regions?.find((x) => x.place === l.name);
      const base = BASE_CLIMATES.find((b) => b.key === r?.like) ?? guessBase(l);
      const name = plainName(r?.name) || base.name;
      let climate = climates.find((c) => c.name.toLowerCase() === name.toLowerCase());
      if (!climate) {
        climate = { ...climateFrom(base, cal, coldest, clamp(r?.warmth, -12, 12, 0)), id: newId(), name, description: r?.description?.trim() || base.description };
        climates.push(climate);
      }
      assigned[l.id] = climate.id;
    }
    for (const raw of res.weathers ?? []) {
      if (!raw.name?.trim()) continue;
      const weather = toWeather(raw);
      own.push(weather);
      const chances = chanceOf(raw, winterOf(cal, coldest));
      for (const id of new Set(batch.filter((l) => raw.places?.includes(l.name)).map((l) => assigned[l.id]))) {
        const c = climates.find((x) => x.id === id);
        if (c) c.chances[weather.id] = chances;
      }
    }
  }
  if (!climates.length) climates.push(climateFrom(BASE_CLIMATES[0], cal, coldest));
  return { checksPerDay: before.checksPerDay, hold: before.hold, climates, weathers: [...builtInWeathers(climates), ...own], regions: assigned };
}

/** One new kind of weather, and how often each climate has it. */
export async function generateWeather(settings: Settings, world: World, idea: string, signal?: AbortSignal): Promise<{ weather: WeatherType; chances: Record<string, YearCurve> }> {
  const wc = climateOf(world);
  const names = [...new Set(wc.climates.map((c) => c.name))];
  const r = await completeJSON<RawWeather & { climates: string[] }>({
    profile: settings.chatModel,
    signal,
    schemaName: "weather",
    maxTokens: 350,
    temperature: 0.95,
    schema: { type: "object", properties: { ...weatherProps, climates: { type: "array", minItems: 1, items: { type: "string", enum: names } } }, required: [...Object.keys(weatherProps), "climates"] },
    messages: [
      { role: "system", content: `You invent one kind of weather for a roleplay world that follows from its lore, lands or magic, unlike those it has. ${weatherAsk} climates = which of its climates have it.` },
      {
        role: "user",
        content: [aboutWorld(world), `## Its climates\n${wc.climates.map((c) => `- ${c.name}: ${c.description}`).join("\n")}`, `## Weather it has\n${wc.weathers.map((w) => w.name).join(", ")}`, idea.trim() && `## Asked for\n${idea.trim()}`].filter(Boolean).join("\n\n"),
      },
    ],
  });
  const weather = toWeather(r);
  const spread = chanceOf(r, winterOf(calendarOf(world)));
  return { weather, chances: Object.fromEntries(wc.climates.filter((c) => r.climates?.includes(c.name)).map((c) => [c.id, spread])) };
}

/** One new climate, for a region if given. */
export async function generateOneClimate(settings: Settings, world: World, idea: string, region?: Location, signal?: AbortSignal): Promise<Climate> {
  const wc = climateOf(world);
  const r = await completeJSON<{ like: string; name: string; description: string; warmth: number }>({
    profile: settings.chatModel,
    signal,
    schemaName: "climate",
    maxTokens: 220,
    temperature: 0.95,
    schema: { type: "object", properties: { like: { type: "string", enum: BASE_CLIMATES.map((b) => b.key) }, name: str, description: str, warmth: int }, required: ["like", "name", "description", "warmth"] },
    messages: [
      {
        role: "system",
        content: `You add one climate to a roleplay world, unlike those it has. like = the built-in climate nearest to it; name = 1-3 words in the world's style, without the word "climate"; description = one sentence on its weather through the year; warmth = degrees °C to add to the built-in one's temperatures (-12 to 12).\n\n## Built-in climates\n${baseLine}`,
      },
      {
        role: "user",
        content: [aboutWorld(world), `## Climates it has\n${wc.climates.map((c) => `- ${c.name}: ${c.description}`).join("\n")}`, region && `## It is for this region\n${region.name}: ${region.description}`, idea.trim() && `## Asked for\n${idea.trim()}`].filter(Boolean).join("\n\n"),
      },
    ],
  });
  const base = BASE_CLIMATES.find((b) => b.key === r.like) ?? BASE_CLIMATES[0];
  return { ...climateFrom(base, calendarOf(world), undefined, clamp(r.warmth, -12, 12, 0)), id: newId(), name: plainName(r.name) || base.name, description: r.description?.trim() || base.description };
}

/** Adds a climate with any built-in weather it needs that the world doesn't have. */
export function withClimate(wc: WorldClimate, climate: Climate): WorldClimate {
  const missing = builtInWeathers([climate]).filter((w) => !wc.weathers.some((x) => x.id === w.id));
  return { ...wc, climates: [...wc.climates, climate], weathers: [...wc.weathers, ...missing] };
}
