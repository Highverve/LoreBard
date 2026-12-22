/**
 * Climates and weather. Each region of a world has a climate: how likely each
 * weather type is through the year, and how warm it is. The weather at any
 * moment follows from the time, the region and the adventure's seed alone, so
 * undoing, rewriting or forking an adventure never leaves it wrong, and a
 * region's weather carries on while the group is elsewhere. What the player
 * and the story see of it are `sky` events on messages, added when it changes.
 */
import type { Calendar, Chat, Climate, GameEvent, ID, Location, ThroughYear, WeatherLook, WeatherType, World, WorldClimate } from "../types";
import { calendarOf, chatTime, dateOf, dayMinutes, dayPartOf, segmentDays, segmentPath, yearDays } from "./calendar";
import { lineage } from "./map";
import { chatPlaces } from "./scene";
import { degrees, scaleOf } from "./temperature";

export type SkyEvent = Extract<GameEvent, { type: "sky" }>;

/** A temperature change this big (°C) is worth a card by itself. */
const BIG_SHIFT = 8;

// ---------------------------------------------------------------------------
// Through the year
// ---------------------------------------------------------------------------

const mod = (n: number, m: number) => ((n % m) + m) % m;

/** Where the middle of each top-level segment falls in the year, 0-1. */
export function midpoints(cal: Calendar): { id: ID; at: number }[] {
  const year = yearDays(cal);
  let day = 0;
  return cal.segments.map((s) => {
    const len = segmentDays(s);
    const at = (day + len / 2) / year;
    day += len;
    return { id: s.id, at };
  });
}

/**
 * A value at a point of the year (0-1): straight lines between the middles of
 * the segments listed, around the turn of the year too.
 */
export function throughYear(values: ThroughYear | undefined, cal: Calendar, at: number): number {
  const known = midpoints(cal).filter((m) => values?.[m.id] !== undefined);
  if (!known.length) return 0;
  if (known.length === 1) return values![known[0].id];
  let next = known.findIndex((m) => m.at > at);
  if (next < 0) next = 0;
  const a = known[mod(next - 1, known.length)];
  const b = known[next];
  const gap = mod(b.at - a.at, 1);
  const t = gap ? mod(at - a.at, 1) / gap : 0;
  return values![a.id] + (values![b.id] - values![a.id]) * t;
}

const yearPoint = (cal: Calendar, time: number) => {
  const d = dateOf(cal, time);
  return (d.day + d.minute / dayMinutes(cal)) / yearDays(cal);
};

// ---------------------------------------------------------------------------
// Built-in weather and climates
// ---------------------------------------------------------------------------

export const plainLook = (effect: WeatherLook["effect"], patch: Partial<WeatherLook> = {}): WeatherLook => ({ effect, amount: 1, speed: 1, size: 1, angle: 0, variability: 0.5, haze: 0, flashes: 0, ...patch });

export const WEATHERS: WeatherType[] = [
  { id: "clear", name: "Clear", description: "An open sky, bright by day and starry by night.", temp: 1, look: plainLook("clear") },
  { id: "clouds", name: "Scattered clouds", description: "Clouds drift over, light and shade by turns.", temp: 0, look: plainLook("clouds", { amount: 0.6 }) },
  { id: "overcast", name: "Overcast", description: "A low gray lid of cloud and flat light.", temp: -2, look: plainLook("clouds", { amount: 1.3, haze: 0.25 }) },
  { id: "mist", name: "Mist", description: "Mist hangs low; anything far off is a shape in the gray, and sounds are muffled.", temp: -2, look: plainLook("fog", { haze: 0.3 }) },
  { id: "drizzle", name: "Drizzle", description: "A fine rain that beads on cloth and slicks the stones.", temp: -2, look: plainLook("rain", { amount: 0.5, speed: 0.7, size: 0.7, haze: 0.15 }) },
  { id: "rain", name: "Rain", description: "Steady rain: puddles, mud, wet clothes and dripping eaves.", temp: -4, look: plainLook("rain", { angle: 8, haze: 0.15 }) },
  { id: "downpour", name: "Downpour", description: "Rain in sheets; gutters run over and it is hard to see or talk across a street.", temp: -4, look: plainLook("rain", { amount: 1.9, speed: 1.2, size: 1.2, angle: 6, haze: 0.3 }) },
  { id: "storm", name: "Thunderstorm", description: "Driving rain, wind and lightning, with thunder close behind.", temp: -5, look: plainLook("storm", { angle: 20, variability: 0.9, haze: 0.3, flashes: 0.6 }) },
  { id: "wind", name: "Strong wind", description: "A hard wind that tugs at cloaks and hoods, flattens grass and rattles shutters.", temp: -3, look: plainLook("leaves", { speed: 1.4, variability: 0.9 }) },
  { id: "snow", name: "Snow", description: "Snow falls and settles; footsteps are soft and tracks show.", temp: -3, look: plainLook("snow", { angle: 6 }) },
  { id: "blizzard", name: "Blizzard", description: "Blinding, wind-driven snow. Travel is dangerous and bare skin aches.", temp: -8, look: plainLook("snow", { amount: 2, speed: 2.6, angle: 55, variability: 0.9, haze: 0.45 }) },
  { id: "hail", name: "Hail", description: "Hailstones rattle on roofs and sting anyone without cover.", temp: -5, look: plainLook("hail", { angle: 8, haze: 0.15 }) },
  { id: "heat", name: "Heat haze", description: "Still, heavy heat; the air shimmers over the ground.", temp: 6, look: plainLook("heat") },
  { id: "dust", name: "Dust storm", description: "Wind thick with grit that stings the eyes and hides the way.", temp: 1, look: plainLook("dust", { haze: 0.4 }) },
  { id: "still", name: "Still air", description: "No sky here, and no weather: the air barely moves.", temp: 0, look: plainLook("none") },
];

/** Values for winter, spring, summer and autumn. */
type Seasons = [number, number, number, number];
interface BaseClimate {
  key: string;
  name: string;
  description: string;
  temps: Seasons;
  swing: number;
  chances: Record<ID, Seasons>;
  /** Region names and descriptions it suits. */
  words: RegExp;
}

/** The climates that ship with LoreBard. The first is for regions nothing else fits. */
export const BASE_CLIMATES: BaseClimate[] = [
  {
    key: "temperate",
    name: "Temperate",
    description: "Four clear seasons: cold winters with some snow, mild wet springs, warm summers.",
    temps: [1, 11, 21, 11],
    swing: 8,
    chances: { clear: [20, 25, 40, 20], clouds: [18, 25, 25, 20], overcast: [25, 14, 8, 20], mist: [8, 6, 2, 14], drizzle: [4, 12, 5, 12], rain: [5, 14, 9, 16], storm: [0, 3, 9, 2], wind: [6, 5, 2, 8], snow: [16, 0, 0, 0], blizzard: [3, 0, 0, 0] },
    words: /\b(fields?|valley|vale|heartland|meadows?|downs)\b/,
  },
  {
    key: "forest",
    name: "Deep forest",
    description: "Damp and sheltered under the trees: mist, drip and green shade.",
    temps: [3, 11, 19, 11],
    swing: 6,
    chances: { clear: [15, 20, 32, 16], clouds: [18, 24, 28, 18], overcast: [22, 14, 8, 18], mist: [18, 16, 10, 24], drizzle: [8, 14, 9, 12], rain: [8, 14, 11, 14], storm: [0, 2, 7, 1], snow: [12, 0, 0, 0] },
    words: /\b(forests?|woods?|woodlands?|wildwood|groves?|thicket|viridis|verdant|canopy)\b/,
  },
  {
    key: "coastal",
    name: "Coastal",
    description: "Mild all year, with sea winds, fog banks and quick changes.",
    temps: [6, 11, 19, 14],
    swing: 5,
    chances: { clear: [16, 24, 38, 22], clouds: [20, 26, 26, 22], overcast: [20, 14, 8, 16], mist: [10, 14, 10, 12], drizzle: [10, 10, 4, 10], rain: [14, 8, 5, 12], storm: [6, 2, 4, 6], wind: [14, 10, 6, 14], snow: [2, 0, 0, 0] },
    words: /\b(coasts?|coastal|sea|seas|ocean|harbou?r|ports?|portus|bay|isles?|islands?|archipelago|shores?|cape|gulf|cliffs)\b/,
  },
  {
    key: "alpine",
    name: "Mountain",
    description: "Thin, cold air; snow for much of the year and storms that come over the ridges without warning.",
    temps: [-10, -1, 9, 0],
    swing: 10,
    chances: { clear: [20, 24, 36, 24], clouds: [14, 18, 24, 18], overcast: [14, 14, 8, 16], mist: [6, 10, 8, 10], rain: [0, 6, 12, 5], storm: [0, 2, 8, 1], hail: [0, 4, 4, 2], wind: [14, 14, 8, 14], snow: [28, 16, 1, 16], blizzard: [16, 4, 0, 5] },
    words: /\b(mountains?|peaks?|alps?|highlands?|summit|ridges?|crags?|spires?|heights)\b/,
  },
  {
    key: "arctic",
    name: "Frozen north",
    description: "Snow and ice all year, bitter winds, a brief thaw in summer.",
    temps: [-26, -14, 2, -12],
    swing: 6,
    chances: { clear: [26, 28, 34, 22], clouds: [14, 20, 28, 20], overcast: [12, 14, 18, 18], mist: [4, 8, 14, 8], wind: [14, 12, 8, 14], snow: [24, 22, 6, 28], blizzard: [18, 8, 0, 10], drizzle: [0, 0, 6, 0] },
    words: /\b(arctic|frozen|ice|icy|tundra|glaciers?|frost\w*|polar|snow\w*|winter\w*|north(ern)? wastes?)\b/,
  },
  {
    key: "arid",
    name: "Desert",
    description: "Scorching days, cold nights and hardly any rain.",
    temps: [13, 24, 34, 25],
    swing: 18,
    chances: { clear: [60, 54, 46, 56], clouds: [18, 12, 4, 12], heat: [0, 12, 34, 10], wind: [12, 12, 6, 12], dust: [6, 12, 10, 8], rain: [4, 1, 0, 1], storm: [0, 1, 1, 1] },
    words: /\b(deserts?|dunes?|sands?|arid|wastes?|wastelands?|badlands|sun-?scorched|solarium|barren|drylands?)\b/,
  },
  {
    key: "steppe",
    name: "Grassland",
    description: "Wide, windy and dry: hot summers, hard winters, great skies.",
    temps: [-3, 11, 25, 11],
    swing: 13,
    chances: { clear: [28, 30, 44, 32], clouds: [20, 24, 20, 22], overcast: [16, 10, 4, 12], wind: [16, 18, 10, 20], rain: [2, 10, 6, 8], storm: [0, 5, 10, 2], heat: [0, 0, 8, 0], dust: [0, 2, 4, 2], snow: [14, 1, 0, 1], blizzard: [5, 0, 0, 0] },
    words: /\b(steppes?|prairies?|savannah?|grasslands?|plains?|plateau|moors?)\b/,
  },
  {
    key: "tropical",
    name: "Tropical",
    description: "Hot and humid all year, with a season of heavy rains.",
    temps: [25, 27, 29, 27],
    swing: 7,
    chances: { clear: [40, 26, 14, 26], clouds: [30, 26, 18, 26], overcast: [8, 10, 12, 10], mist: [6, 6, 4, 6], rain: [8, 14, 18, 14], downpour: [2, 10, 22, 10], storm: [2, 6, 14, 8], heat: [6, 8, 2, 4] },
    words: /\b(jungles?|tropic\w*|rainforests?|monsoon)\b/,
  },
  {
    key: "swamp",
    name: "Marshland",
    description: "Wet and close, with fog that lies on the water till noon.",
    temps: [4, 13, 24, 14],
    swing: 6,
    chances: { clear: [12, 16, 24, 14], clouds: [16, 20, 22, 18], overcast: [22, 16, 12, 18], mist: [26, 20, 14, 26], drizzle: [12, 12, 8, 12], rain: [10, 14, 14, 12], storm: [0, 3, 9, 2], snow: [4, 0, 0, 0] },
    words: /\b(swamps?|marsh\w*|bogs?|fens?|mires?|bayou|wetlands?)\b/,
  },
  {
    key: "underground",
    name: "Underground",
    description: "Beneath the earth: no sky, no seasons, the same cool air all year.",
    temps: [11, 11, 11, 11],
    swing: 0,
    chances: { still: [1, 1, 1, 1] },
    words: /\b(caves?|caverns?|caverna|underground|underdark|depths|undercity|mines?|tunnels?)\b/,
  },
];

/**
 * Which season (0 winter, 1 spring, 2 summer, 3 autumn, and between) a point
 * of the year is in. `coldest` names the middle of winter; without it the
 * segments' names are read for it, then a year of a few seasons is taken to
 * start with spring and one of months in midwinter.
 */
function seasonAt(cal: Calendar, coldest?: ID): (at: number) => number {
  const mids = midpoints(cal);
  const find = (re: RegExp) => mids.find((m) => re.test(cal.segments.find((s) => s.id === m.id)?.name ?? ""));
  let winter = mids.find((m) => m.id === coldest)?.at ?? find(/winter|midwinter/i)?.at;
  if (winter === undefined) {
    const summer = find(/summer/i)?.at;
    if (summer !== undefined) winter = mod(summer + 0.5, 1);
  }
  if (winter === undefined) winter = find(/frost|snow|\bice|frozen|january/i)?.at;
  if (winter === undefined) winter = cal.segments.length <= 6 ? (mids[mids.length - 1]?.at ?? 0) : (mids[0]?.at ?? 0);
  return (at) => mod(at - winter!, 1) * 4;
}

const seasonValue = (s: Seasons, season: number) => {
  const i = Math.floor(season) % 4;
  return s[i] + (s[(i + 1) % 4] - s[i]) * (season - Math.floor(season));
};

/** A built-in climate as entries on a calendar. `warmth` shifts its temperatures. */
export function climateFrom(base: BaseClimate, cal: Calendar, coldest?: ID, warmth = 0): Climate {
  const season = seasonAt(cal, coldest);
  const mids = midpoints(cal);
  const spread = (s: Seasons, whole: (n: number) => number = Math.round): ThroughYear => Object.fromEntries(mids.map((m) => [m.id, whole(seasonValue(s, season(m.at)))]));
  return {
    id: base.key,
    name: base.name,
    description: base.description,
    temps: spread(base.temps.map((t) => t + warmth) as Seasons),
    swing: base.swing,
    chances: Object.fromEntries(Object.entries(base.chances).map(([id, s]) => [id, spread(s)])),
  };
}

/** Values like "often in winter" spread over a calendar, for weather made by the generator. */
export function seasonSpread(cal: Calendar, s: Seasons, coldest?: ID): ThroughYear {
  const season = seasonAt(cal, coldest);
  return Object.fromEntries(midpoints(cal).map((m) => [m.id, Math.round(seasonValue(s, season(m.at)) * 10) / 10]));
}

/** The built-in climate a region's name, then its description, sounds like. */
export function guessBase(l: Pick<Location, "name" | "description">): BaseClimate {
  for (const text of [l.name, l.description]) {
    const t = (text ?? "").toLowerCase();
    // The one named first: "a port below the mountains" is a port.
    const hits = BASE_CLIMATES.map((b) => ({ b, at: t.search(b.words) })).filter((h) => h.at >= 0);
    if (hits.length) return hits.reduce((a, b) => (b.at < a.at ? b : a)).b;
  }
  return BASE_CLIMATES[0];
}

export const regionsOf = (world: World) => world.locations.filter((l) => !l.parentId);

/** The weather types a set of climates uses, as fresh copies of the built-in ones. */
export const builtInWeathers = (climates: Climate[]): WeatherType[] => WEATHERS.filter((w) => climates.some((c) => w.id in c.chances)).map((w) => ({ ...w, look: { ...w.look } }));

/** Built-in climates picked from the regions' names and descriptions. */
export function defaultClimate(world: World): WorldClimate {
  const cal = calendarOf(world);
  const regions = regionsOf(world).map((l) => ({ id: l.id, base: guessBase(l) }));
  const used = BASE_CLIMATES.filter((b, i) => regions.some((r) => r.base === b) || (i === 0 && !regions.length));
  const climates = used.map((b) => climateFrom(b, cal));
  return { checksPerDay: 1, hold: 0.35, climates, weathers: builtInWeathers(climates), regions: Object.fromEntries(regions.map((r) => [r.id, r.base.key])) };
}

const defaults = new WeakMap<World, WorldClimate>();
/** The world's climate, or the default one for its regions. */
export function climateOf(world: World): WorldClimate {
  if (world.climate) return world.climate;
  let made = defaults.get(world);
  if (!made) defaults.set(world, (made = defaultClimate(world)));
  return made;
}

/**
 * The world with another calendar. Weather chances and temperatures are kept
 * by month or season; on a calendar with all new ones they're read off the old year at the same point.
 */
export function withCalendar(world: World, calendar: Calendar | undefined): World {
  const next = { ...world, calendar };
  const before = calendarOf(world);
  const after = calendarOf(next);
  if (!world.climate || after.segments.some((s) => before.segments.some((x) => x.id === s.id))) return next;
  const mids = midpoints(after);
  const carry = (v: ThroughYear, digits: number): ThroughYear => {
    if (!Object.keys(v).length) return {};
    const k = 10 ** digits;
    return Object.fromEntries(mids.map((m) => [m.id, Math.round(throughYear(v, before, m.at) * k) / k]));
  };
  return {
    ...next,
    climate: {
      ...world.climate,
      climates: world.climate.climates.map((c) => ({ ...c, temps: carry(c.temps, 0), chances: Object.fromEntries(Object.entries(c.chances).map(([id, v]) => [id, carry(v, 1)])) })),
    },
  };
}

// ---------------------------------------------------------------------------
// The weather at a time
// ---------------------------------------------------------------------------

/** The same number between 0 and 1 for the same words. */
function chanceFor(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function climateFor(wc: WorldClimate, regionId: ID | undefined): Climate | undefined {
  return wc.climates.find((c) => c.id === wc.regions[regionId ?? ""]) ?? wc.climates[0];
}

/** Each weather type's share (adding up to 1) at a point of the year, most likely first. */
export function sharesAt(wc: WorldClimate, climate: Climate, cal: Calendar, at: number): { weather: WeatherType; share: number }[] {
  const list = wc.weathers.map((weather) => ({ weather, share: Math.max(0, throughYear(climate.chances[weather.id], cal, at)) })).filter((x) => x.share > 0);
  const total = list.reduce((n, x) => n + x.share, 0);
  return list.map((x) => ({ ...x, share: x.share / total })).sort((a, b) => b.share - a.share);
}

/** The latest roll at or before a time. Rolls come at uneven hours, once in each stretch of the day. */
function lastRoll(seed: string, step: number, time: number): number {
  const i = Math.floor(time / step);
  return time >= rollTime(seed, step, i) ? i : i - 1;
}
const rollTime = (seed: string, step: number, i: number) => (i + 0.1 + chanceFor(`${seed}|when|${i}`) * 0.8) * step;

export interface Sky {
  regionId?: ID;
  weather: WeatherType;
  /** °C */
  temp: number;
  part: string;
  season: string;
  /** When this weather was rolled. */
  since: number;
}

/** Plain rain on a day well below freezing falls as snow, and snow on a mild one as rain. */
function asItFalls(w: WeatherType, dayTemp: number, wc: WorldClimate): WeatherType {
  const to = w.look.effect === "rain" && dayTemp <= -2 ? "snow" : w.id === "snow" && dayTemp >= 5 ? "rain" : undefined;
  return (to && wc.weathers.find((x) => x.id === to)) || w;
}

/** The weather in a region at a time. The same every time it's asked for. */
export function skyAt(world: World, seed: string, regionId: ID | undefined, time: number): Sky | undefined {
  const wc = climateOf(world);
  const climate = climateFor(wc, regionId);
  if (!climate) return undefined;
  const cal = calendarOf(world);
  const step = dayMinutes(cal) / Math.max(1, wc.checksPerDay);
  const key = `${seed}|${regionId ?? ""}`;
  // Back past the rolls that left things as they were, to the one that chose this weather.
  let i = lastRoll(key, step, time);
  for (let n = 0; n < 60 && chanceFor(`${key}|hold|${i}`) < wc.hold; n++) i--;
  const since = rollTime(key, step, i);
  const shares = sharesAt(wc, climate, cal, yearPoint(cal, since));
  let pick = chanceFor(`${key}|what|${i}`);
  const rolled = (shares.find((s) => (pick -= s.share) < 0) ?? shares[0])?.weather ?? WEATHERS[0];
  const dayTemp = (at: number) => throughYear(climate.temps, cal, yearPoint(cal, at)) + (climate.swing ? (chanceFor(`${key}|temp|${i}`) - 0.5) * 4 : 0);
  const weather = asItFalls(rolled, dayTemp(since) + rolled.temp, wc);

  const { day, minute } = dateOf(cal, time);
  // Warmest in mid-afternoon, coldest before dawn; and no two days quite alike.
  const hour = minute / dayMinutes(cal);
  const temp =
    dayTemp(time) + weather.temp + (climate.swing / 2) * Math.cos((hour - 0.62) * 2 * Math.PI);
  return { regionId, weather, temp: Math.round(temp), part: dayPartOf(cal, minute)?.name ?? "", season: segmentPath(cal, day)[0]?.segment.name ?? "", since };
}

/** "cold", "mild": how a temperature (in °C) feels. */
export function feelOf(c: number): string {
  if (c <= -18) return "bitterly cold";
  if (c <= -5) return "freezing hard";
  if (c <= 2) return "freezing";
  if (c <= 9) return "cold";
  if (c <= 15) return "cool";
  if (c <= 22) return "mild";
  if (c <= 28) return "warm";
  if (c <= 35) return "hot";
  return "scorching";
}

// ---------------------------------------------------------------------------
// In an adventure
// ---------------------------------------------------------------------------

const ROOFED =
  /\b(inn|tavern|alehouse|taproom|pub|hall|halls|house|manor|room|chamber|cellar|basement|crypt|tomb|catacombs?|caves?|caverns?|caverna|mines?|tunnels?|dungeon|undercroft|vault|sewers?|library|archives?|temple|shrine|chapel|cathedral|church|sanctum|keep|castle|palace|prison|gaol|jail|shop|store|smithy|forge|workshop|cottage|hut|cabin|lodge|brothel|bathhouse|kitchen|barracks|theat(?:er|re)|guildhall|warehouse|tower|laboratory|observatory|study|bedroom|attic|underground|parlou?r|apothecary|bakery|emporium|infirmary|grotto|sanctuary|academy|foundr(?:y|ies)|galler(?:y|ies)|school|hospice)\b/i;
const OPEN = /\b(outside|street|square|plaza|market|courtyard|yard|garden|roof|rooftop|gate|bridge|docks?|harbou?r|pier|road|path|trail|field|camp|forest|woods?|shore|beach|cliffs?|ruins|graveyard|cemetery|city|town|village|district|quarter)\b/i;

/**
 * Interior (under a roof or the ground) or exterior: as set on the place, as
 * its name suggests, or as the place it's inside. Weather only reaches
 * exteriors, so anything it does (what is drawn, what it does to people and gear) asks this first.
 */
export function isInterior(places: Location[], id: ID | undefined): boolean {
  for (const l of lineage(places, id)) {
    if (l.interior !== undefined) return l.interior;
    // The last word that says is the one that counts: "Tavern Courtyard" is a courtyard, "Garden House" a house.
    const words = l.name.split(/\s+(?:of|in|at|near|above|below|under|by)\s+/i)[0].split(/[^A-Za-z']+/).reverse();
    for (const w of words) {
      if (OPEN.test(w)) return false;
      if (ROOFED.test(w)) return true;
    }
  }
  return false;
}

const seedOf = (chat: Chat) => chat.weatherSeed ?? chat.id;
const regionOf = (chat: Chat, world: World) => lineage(chatPlaces(chat, world), chat.currentLocationId).pop()?.id;

/** The latest sky event among an adventure's first `upto` messages. */
function lastSky(chat: Chat, upto = chat.messages.length): SkyEvent | undefined {
  for (let i = upto - 1; i >= 0; i--) {
    const m = chat.messages[i];
    const e = (m.swipes[m.activeSwipe]?.events ?? []).filter((x): x is SkyEvent => x.type === "sky").pop();
    if (e) return e;
  }
  return undefined;
}

/** The weather in an adventure: what its latest card said, or (before any card) what it works out to be. */
export function chatSky(chat: Chat, world: World | undefined, upto = chat.messages.length): Sky | undefined {
  if (!world) return undefined;
  const now = skyAt(world, seedOf(chat), regionOf(chat, world), chatTime(chat, world, upto));
  const last = lastSky(chat, upto);
  if (!last || !now) return now;
  const known = climateOf(world).weathers.find((w) => w.id === last.weatherId);
  return known ? { ...now, weather: known } : now;
}

/**
 * What has changed in the sky since the adventure's last card: the weather, a
 * new part of the day, a new month or season, or a big change in temperature. Null if nothing has.
 */
export function skyChange(chat: Chat, world: World | undefined): SkyEvent | null {
  if (!world) return null;
  const at = chatTime(chat, world);
  const regionId = regionOf(chat, world);
  const now = skyAt(world, seedOf(chat), regionId, at);
  if (!now) return null;
  const last = lastSky(chat);
  const event = { type: "sky" as const, at, regionId, weatherId: now.weather.id, weather: now.weather.name, temp: now.temp, part: now.part, season: now.season };
  if (!last) return { ...event, changed: ["opening"] };
  const changed: SkyEvent["changed"] = [];
  // Only a roll since then (or another region) changes the weather, not an edited climate.
  const rolled = regionId !== last.regionId || now.since > last.at || !climateOf(world).weathers.some((w) => w.id === last.weatherId);
  const shifted = rolled && now.weather.id !== last.weatherId;
  if (shifted) changed.push("weather");
  else Object.assign(event, { weatherId: last.weatherId, weather: last.weather });
  if (now.part !== last.part) changed.push("part");
  if (now.season !== last.season) changed.push("season");
  if (Math.abs(now.temp - last.temp) >= BIG_SHIFT) changed.push("temp");
  if (!changed.length) return null;
  return { ...event, changed, ...(shifted && regionId === last.regionId && { from: last.weather }), ...(now.temp !== last.temp && { tempFrom: last.temp }) };
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * A sky event in words, for the story: "It is now evening. The weather changes
 * from clear to rain. It is cold." No degrees: the story speaks of how it feels.
 */
export function skyText(e: SkyEvent): string {
  if (e.changed.includes("opening")) return `${[e.part, e.season].filter(Boolean).join(", ")}. The weather: ${lower(e.weather)}, ${feelOf(e.temp)}.`;
  const out: string[] = [];
  if (e.changed.includes("season")) out.push(`${e.season} begins.`);
  if (e.changed.includes("part") && e.part) out.push(`It is now ${lower(e.part)}.`);
  if (e.changed.includes("weather")) out.push(e.from ? `The weather changes from ${lower(e.from)} to ${lower(e.weather)}.` : `The weather here: ${lower(e.weather)}.`);
  if (e.changed.includes("temp") && e.tempFrom !== undefined) out.push(`It has turned ${e.temp < e.tempFrom ? "colder" : "warmer"}: ${feelOf(e.temp)}.`);
  else if (e.changed.includes("weather")) out.push(`It is ${feelOf(e.temp)}.`);
  return out.join(" ");
}

/** The weather for a prompt: what it is, what it's like, and whether the group is out in it. */
export function skyBriefing(chat: Chat, world: World | undefined, upto: number, unit: "C" | "F"): string {
  const sky = chatSky(chat, world, upto);
  if (!sky) return "";
  const scale = scaleOf(world, unit);
  const inside = isInterior(chatPlaces(chat, world), chat.currentLocationId);
  const d = sky.weather.description.trim();
  return (
    `${inside ? "Weather outside" : "Weather"}: ${lower(sky.weather.name)}, ${feelOf(sky.temp)} (${degrees(sky.temp, scale)}${world?.temperature ? `; water freezes at ${degrees(0, scale)} and boils at ${degrees(100, scale)} on this world's scale` : ""}).${d ? ` ${d}` : ""}\n` +
    (inside ? "They are under cover: the weather is at most heard, or seen through a window or door. " : "They are out in it: let it touch light, sound, clothing, footing and mood, briefly and without repeating it every time. ") +
    "The game decides the weather: don't change it yourself."
  );
}

/** Whether it's dark: roughly the last sixth and the first quarter of the day. */
export function isNight(cal: Calendar, time: number): boolean {
  const at = dateOf(cal, time).minute / dayMinutes(cal);
  return at < 0.23 || at > 0.85;
}
