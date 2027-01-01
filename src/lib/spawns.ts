/**
 * What turns up by itself: how strong it can be in a place, which creatures
 * live there, and the chances. The game rolls it as the group arrives, comes
 * back after some hours, travels or lies down to rest; the story only tells it.
 */
import type { Chat, Density, Difficulty, Homes, ID, Location, Monster, PlaceThreat, SpawnRules, Threat, World } from "../types";
import { assists, EASED } from "./assist";
import { calendarOf, chatTime } from "./calendar";
import { climateFor, climateOf, isInterior, isNight } from "./climate";
import { lineage } from "./map";
import { difficultyOf, shiftedThreat } from "./difficulty";
import { THREATS, isPeaceful, threatOf } from "./monsters";
import { populationOf } from "./population";
import { rulesOf } from "./rules";
import { chatPlaces, isGone } from "./scene";

export const DEFAULT_SPAWNS: SpawnRules = {
  chances: { harmless: 30, minion: 20, standard: 12, elite: 5, boss: 2, legendary: 1 },
  hours: 6,
  stays: { harmless: 1, minion: 2, standard: 4, elite: 8, boss: 12, legendary: 24 },
  ambush: true,
  travel: true,
  dark: true,
  times: { travel: 125, long: 50, short: 25, night: 150 },
  quiet: 6,
};
export const spawnRules = (world: Pick<World, "rules"> | undefined): SpawnRules => ({ ...DEFAULT_SPAWNS, ...world?.rules?.spawns, chances: { ...DEFAULT_SPAWNS.chances, ...world?.rules?.spawns?.chances }, stays: { ...DEFAULT_SPAWNS.stays, ...world?.rules?.spawns?.stays }, times: { ...DEFAULT_SPAWNS.times, ...world?.rules?.spawns?.times } });

export const DENSITIES: { key: Density; label: string; times: number; /** Added to the most that come at once. */ more: number }[] = [
  { key: "low", label: "Low", times: 0.5, more: -1 },
  { key: "normal", label: "Normal", times: 1, more: 0 },
  { key: "high", label: "High", times: 2, more: 1 },
  { key: "top", label: "Very high", times: 4, more: 2 },
];
export const isDensity = (x: unknown): x is Density => DENSITIES.some((d) => d.key === x);

export const PLACE_THREATS: { key: PlaceThreat; label: string }[] = [
  // Spelled out: this file and lib/monsters are loaded in either order.
  { key: "none", label: "None" },
  { key: "harmless", label: "Harmless" },
  { key: "minion", label: "Minion" },
  { key: "standard", label: "Standard" },
  { key: "elite", label: "Elite" },
  { key: "boss", label: "Boss" },
  { key: "legendary", label: "Legendary" },
];
export const isPlaceThreat = (x: unknown): x is PlaceThreat => PLACE_THREATS.some((t) => t.key === x);
const rankOf = (t: PlaceThreat) => PLACE_THREATS.findIndex((x) => x.key === t);

/** The strongest that can turn up in a place: its own, or that of the nearest place around it that has one. Undefined: nobody has said, so nothing is rolled or kept out. */
export const threatAt = (places: Location[], id: ID | undefined): PlaceThreat | undefined => lineage(places, id).find((l) => l.threat)?.threat;
export const densityAt = (places: Location[], id: ID | undefined): Density => lineage(places, id).find((l) => l.density)?.density ?? "normal";

/** Kinds of place a creature can live in, and the words that tell them. Anything else typed is its own word. */
export const HABITATS: { key: string; label: string; words: RegExp }[] = [
  { key: "forest", label: "Forest", words: /\b(forests?|woods?|woodlands?|\w+wood|groves?|jungles?|thickets?|glades?|copse|canopy)\b/i },
  { key: "plains", label: "Plains", words: /\b(plains?|fields?|meadows?|grasslands?|steppes?|prairies?|farm(land|stead)?s?|moors?|heath|hills?|savannah?|pastures?)\b/i },
  { key: "mountains", label: "Mountains", words: /\b(mountains?|peaks?|cliffs?|ridges?|summits?|crags?|highlands?|canyons?|gorges?|ravines?|pass)\b/i },
  { key: "caves", label: "Caves", words: /\b(caves?|caverns?|caverna|grottos?|grottoes|mines?|tunnels?|burrows?|lairs?|dens?|underground|underdark|chasms?|abyss)\b/i },
  { key: "water", label: "Water", words: /\b(rivers?|lakes?|seas?|oceans?|coasts?|shores?|beach(es)?|reefs?|isles?|islands?|archipelago|harbou?rs?|docks?|bays?|lagoons?|streams?|ponds?|waterfalls?|tidal|underwater|sunken|depths)\b/i },
  { key: "swamp", label: "Swamp", words: /\b(swamps?|marsh(es)?|bogs?|fens?|mires?|wetlands?|bayous?)\b/i },
  { key: "desert", label: "Desert", words: /\b(deserts?|dunes?|sands?|wastes?|wastelands?|badlands?|barrens?|salt flats?)\b/i },
  { key: "snow", label: "Snow", words: /\b(snow\w*|ice|icy|glaciers?|tundra|frost\w*|frozen|arctic)\b/i },
  { key: "ruins", label: "Ruins", words: /\b(ruins?|ruined|abandoned|derelict|forgotten|collapsed|crumbling|toppled|remnants?|wrecks?|wreckage|battlefields?)\b/i },
  { key: "crypts", label: "Crypts", words: /\b(crypts?|tombs?|graves?|graveyards?|cemeter(y|ies)|catacombs?|mausoleums?|barrows?|necropolis|ossuar(y|ies)|burial)\b/i },
  { key: "dungeons", label: "Dungeons", words: /\b(dungeons?|labyrinths?|maze|vaults?|prisons?|keeps?|fortress(es)?|strongholds?|citadels?|undercroft|oubliette)\b/i },
  { key: "sewers", label: "Sewers", words: /\b(sewers?|cellars?|basements?|drains?|undercity|ducts?|vents?)\b/i },
  { key: "roads", label: "Roads", words: /\b(roads?|trails?|paths?|bridges?|crossings?|crossroads|highways?|camps?|wayside|outposts?)\b/i },
  { key: "towns", label: "Towns", words: /\b(towns?|cit(y|ies)|villages?|streets?|markets?|quarters?|districts?|squares?|plazas?|alleys?|gates?|slums?|ports?|stations?|settlements?)\b/i },
];
const kindsIn = (text: string) => HABITATS.filter((h) => h.words.test(text)).map((h) => h.key);

/** What kind of place it is: by its name, or its description where the name tells nothing, and by what lies around it under the same sky or roof. */
export function kindsOf(places: Location[], place: Location): Set<string> {
  // A spot on a road is named for its two ends, and is neither.
  const own = place.between?.spot ? kindsIn(places.find((l) => l.id === place.parentId)?.description ?? "") : kindsIn(place.name);
  const roof = isInterior(places, place.id);
  const around = lineage(places, place.id).filter((l) => l.id !== place.id && isInterior(places, l.id) === roof);
  const out = new Set([...(own.length ? own : kindsIn(place.description)), ...around.flatMap((l) => kindsIn(l.name)), ...(place.between ? ["roads"] : [])]);
  // Nothing says what it is: as whatever it lies in, so that a dangerous place doesn't stay empty.
  if (!out.size) for (const l of lineage(places, place.id).slice(1)) for (const k of kindsIn(l.name).length ? kindsIn(l.name) : kindsIn(l.description)) out.add(k);
  return out;
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hasHome = (h: Homes | undefined) => !!h && !!(h.anywhere || h.placeIds?.length || h.climates?.length || h.kinds?.length);

/** Whether a creature lives in a place: everything set about its home has to fit. Undefined: nobody has said where it lives. */
export function livesIn(m: Pick<Monster, "homes">, world: World, places: Location[], place: Location): boolean | undefined {
  const h = m.homes;
  if (!h || !hasHome(h)) return undefined;
  if (h.anywhere) return true;
  const line = lineage(places, place.id);
  // Places of another world it is used in say nothing here.
  const ids = (h.placeIds ?? []).filter((id) => places.some((l) => l.id === id));
  if (h.placeIds?.length && !ids.length && !h.climates?.length && !h.kinds?.length) return false;
  if (ids.length && !line.some((l) => ids.includes(l.id))) return false;
  if (h.climates?.length) {
    const climate = climateFor(climateOf(world), line[line.length - 1]?.id);
    if (!climate || !h.climates.includes(climate.id)) return false;
    // Weather doesn't come indoors, and neither does what lives by it alone.
    if (!h.kinds?.length && !ids.length && isInterior(places, place.id)) return false;
  }
  if (h.kinds?.length) {
    const kinds = kindsOf(places, place);
    const text = `${place.name} ${place.description} ${line.slice(1).map((l) => l.name).join(" ")}`;
    if (!h.kinds.some((k) => (HABITATS.some((x) => x.key === k) ? kinds.has(k) : new RegExp(`\\b${escaped(k)}`, "i").test(text)))) return false;
  }
  return true;
}
export const isUp = (m: Pick<Monster, "active">, night: boolean) => !m.active || (m.active === "night") === night;

/** Where it lives, in a line. */
export function homesText(m: Pick<Monster, "homes" | "active">, world?: World): string {
  const h = m.homes;
  const when = m.active === "night" ? "at night" : m.active === "day" ? "by day" : "";
  if (!h || !hasHome(h)) return "Nowhere by itself";
  const parts = [
    h.kinds?.map((k) => HABITATS.find((x) => x.key === k)?.label ?? k).join(", "),
    world && h.climates?.length ? climateOf(world).climates.filter((c) => h.climates!.includes(c.id)).map((c) => c.name).join(", ") : "",
    h.placeIds?.map((id) => world?.locations.find((l) => l.id === id)?.name).filter(Boolean).join(", "),
  ];
  return [h.anywhere ? "Anywhere" : parts.filter(Boolean).join(" · ") || "Elsewhere", when].filter(Boolean).join(", ");
}

export interface Whereabouts {
  world: World;
  places: Location[];
  place: Location;
  bestiary: Monster[];
  night: boolean;
  /** Sent away by the player, so it stays away. */
  gone?: (name: string) => boolean;
  /** The adventure's difficulty. */
  level: Difficulty;
  /** The level of the group, when it counts. */
  group?: number;
}
/** The worst that can turn up here, with the difficulty counted in. */
const worstAt = (at: Whereabouts): PlaceThreat | undefined => {
  const t = threatAt(at.places, at.place.id);
  return t && shiftedThreat(t, at.level, at.night);
};

/** What can turn up in a place now, weakest first. */
export function dwellers(at: Whereabouts): Monster[] {
  const { world, places, place, bestiary, night, gone } = at;
  const most = worstAt(at);
  if (!most || most === "none") return [];
  return bestiary.filter((m) => m.name.trim() && !gone?.(m.name) && rankOf(m.threat) <= rankOf(most) && isUp(m, night) && livesIn(m, world, places, place)).sort((a, b) => rankOf(a.threat) - rankOf(b.threat));
}

/** The chance of each threat in a place, in percent; nothing where none of it lives there. `ambush`: of coming upon the group. */
export function chancesAt(at: Whereabouts, ambush = false): { threat: Threat; chance: number }[] {
  const there = new Set(dwellers(at).map((m) => m.threat));
  const { chances } = spawnRules(at.world);
  const times = DENSITIES.find((d) => d.key === densityAt(at.places, at.place.id))!.times;
  return THREATS.filter((t) => there.has(t.key)).map((t) => ({ threat: t.key, chance: Math.min(100, chances[t.key] * times * (t.key === "harmless" ? 1 : (ambush ? at.level.ambush : at.level.spawns) / 100)) }));
}

/** The most of each threat about at once, at normal density. The mighty are alone everywhere. */
export const GROUPS: Record<Threat, number> = { harmless: 3, minion: 4, standard: 3, elite: 2, boss: 1, legendary: 1 };

/** Rolls what turns up, and how many creatures the place then holds in all: the strongest first, and the first that comes is all that does. `ambush`: only what would attack. */
export function rollSpawn(at: Whereabouts, { ambush = false, times = 1 } = {}): { sheet: Monster; count: number } | undefined {
  const pool = dwellers(at).filter((m) => !ambush || !isPeaceful(m));
  for (const { threat, chance } of chancesAt(at, ambush).reverse()) {
    const of = pool.filter((m) => m.threat === threat);
    if (!of.length || Math.random() * 100 >= chance * times) continue;
    const most = GROUPS[threat] === 1 ? 1 : Math.max(1, GROUPS[threat] + DENSITIES.find((d) => d.key === densityAt(at.places, at.place.id))!.more);
    return { sheet: of[Math.floor(Math.random() * of.length)], count: 1 + Math.floor(Math.random() * most) };
  }
  return undefined;
}

/** Where the story is, for the rolls. Undefined where nobody has said how dangerous it is. */
export function whereNow(chat: Chat, world: World | undefined, bestiary: Monster[], now: number, group?: number): Whereabouts | undefined {
  const places = chatPlaces(chat, world);
  const place = places.find((l) => l.id === chat.currentLocationId);
  if (!world || !place || !threatAt(places, place.id)) return undefined;
  return { world, places, place, bestiary, night: isNight(calendarOf(world), now), gone: (name) => isGone(chat, name), level: difficultyOf(chat, rulesOf(world)), group };
}

/** Indoors with people about: nothing comes upon those who stay there. */
export const isSheltered = (at: Whereabouts) => isInterior(at.places, at.place.id) && populationOf(at.place).most > 2;

/** When a place last rolled, in the story's time; at the start of the story for the place it starts in. */
export function lastRoll(chat: Chat, world: World | undefined, placeId: ID): number | undefined {
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const m = chat.messages[i];
    if (m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "spawn" && e.placeId === placeId)) return chatTime(chat, world, i + 1);
  }
  return chat.start?.locationId === placeId ? chatTime(chat, world, 0) : undefined;
}

/** The creatures of this story that have been about for as long as their kind stays. */
export function outstayed(chat: Chat, world: World | undefined, now: number): Set<ID> {
  const { stays } = spawnRules(world);
  const out = new Set<ID>();
  chat.messages.forEach((m, i) => {
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) {
      if (e.type !== "monster") continue;
      const hours = stays[e.instance.sheet.threat];
      if (hours && now - chatTime(chat, world, i + 1) >= hours * 60) out.add(e.instance.id);
    }
  });
  return out;
}
/** Why a creature is gone that has been about for long enough. */
export const MOVED_ON = "moved on";

/** What the group is doing as something may come upon it. */
export type AmbushHow = "travel" | "long" | "short";
/** What that makes of a place's chances. Nothing comes for those asleep in a house with people about. */
function ambushTimes(at: Whereabouts, how: AmbushHow): number {
  const s = spawnRules(at.world);
  if (!at.level.combat || !(how === "travel" ? s.travel : s.ambush) || (how !== "travel" && isSheltered(at))) return 0;
  return (s.times[how] / 100) * (at.night && s.dark ? s.times.night / 100 : 1);
}
/** Whether the group isn't up to what the place is known for. */
export function outmatched(at: Whereabouts): boolean {
  const worst = worstAt(at);
  return at.group !== undefined && !!worst && worst !== "none" && worst !== "harmless" && at.group < threatOf(worst).level[0];
}
/** What comes upon the group, if anything. `share`: how much of the chance there is, 0-1. */
export function rollAmbush(at: Whereabouts, how: AmbushHow, share = 1): { sheet: Monster; count: number } | undefined {
  const times = ambushTimes(at, how) * share * (outmatched(at) && assists(at.level) ? EASED : 1);
  return times ? rollSpawn(at, { ambush: true, times }) : undefined;
}
/** The chance that anything does, 0-1. */
export function ambushChance(at: Whereabouts, how: AmbushHow, share = 1): number {
  const times = ambushTimes(at, how) * share;
  const come = new Set(dwellers(at).filter((m) => !isPeaceful(m)).map((m) => m.threat));
  const chance = (x: number) => 1 - chancesAt(at, true).reduce((n, c) => (come.has(c.threat) ? n * (1 - Math.min(1, (c.chance * x) / 100)) : n), 1);
  if (!times) return 0;
  const helped = outmatched(at) ? Math.min(1, at.level.assist / 100) : 0;
  return helped * chance(times * EASED) + (1 - helped) * chance(times);
}

/**
 * Whether a creature the story brings in can be here: "yes", "no", or the
 * strongest it can be. `sheet`: the one it is, when the world has it.
 */
export function mayCome(at: Whereabouts, sheet: Monster | undefined, threat: Threat = "standard"): "yes" | "no" | Threat {
  const most = worstAt(at)!;
  if ((sheet?.threat ?? threat) === "harmless") return "yes";
  if (most === "none" || most === "harmless") return "no";
  if (!sheet) return rankOf(threat) > rankOf(most) ? most : "yes";
  return rankOf(sheet.threat) <= rankOf(most) && livesIn(sheet, at.world, at.places, at.place) !== false ? "yes" : "no";
}

/** What the writer is told about it. */
export function spawnBriefing(at: Whereabouts): string {
  const most = worstAt(at)!;
  const names = dwellers(at).slice(-10).map((m) => m.name);
  const known = "the ones already in this story";
  if (most === "none" || most === "harmless") return `Nothing dangerous lives here.${names.length ? ` Only ${names.join(", ")}.` : ""} Bring in no hostile creature besides ${known}.`;
  return `${names.length ? `What lives here: ${names.join(", ")}. ` : ""}The game decides when something turns up. Bring in a creature yourself only when the story truly calls for it, and then ${names.length ? "one of these" : `nothing worse than ${threatOf(most).label.toLowerCase()}`}, besides ${known}.`;
}
