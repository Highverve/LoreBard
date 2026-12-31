/**
 * Gathering: trees, veins, shelves and whatever else in a place gives
 * something to those who work at it. A type says how it goes (tools, roll,
 * time, how often), a spot says what one of them gives and where it's found.
 * Places draw theirs from the world's spots by chance, once; nobody makes one
 * up in play. What comes of trying is worked out in lib/mechanics.ts.
 */
import type { CatalogItem, GameEvent, Gathering, GatherSpot, GatherType, ID, Item, Location, Rarity, Rules, Thing, World } from "../types";
import { calendarOf, dayMinutes } from "./calendar";
import { isInterior, ROOFED } from "./climate";
import { newId } from "./defaults";
import { RARITIES, rarityOf } from "./items";
import { says } from "./loot";
import { lineage } from "./map";
import type { Pack } from "./recipes";
import { attributeOf, catalogOf, itemRules } from "./rules";
import { HABITATS } from "./spawns";
import type { ThingNow } from "./things";
import { weaponKind } from "./weapons";

// ---------------------------------------------------------------------------
// A world's gathering
// ---------------------------------------------------------------------------

export const GATHER_TYPES: GatherType[] = [
  { key: "tree", name: "Tree", words: ["tree", "sapling", "oak", "pine", "birch", "willow"], tools: ["axe", "saw", "hatchet"], ability: "str", dc: 12, step: 1, fails: true, minutes: 30, chances: [3, 5], regrows: 7, where: "outdoors", tables: [], gives: "its wood, sometimes its seed, fruit, twigs or leaves", often: 100 },
  { key: "vein", name: "Vein", words: ["vein", "ore", "rock", "deposit", "outcrop"], tools: ["pickaxe", "blunt force", "explosive"], ability: "str", dc: 14, step: 1, fails: true, minutes: 30, chances: [3, 5], regrows: 0, where: "anywhere", tables: [{ id: "gemstones", chance: 5 }], gives: "an ore, stone or crystal", often: 100 },
  { key: "herbs", name: "Herb Patch", words: ["patch", "herb", "flower", "shrub", "bush", "mushroom", "moss"], tools: [], ability: "wis", dc: 10, step: 1, fails: true, minutes: 30, chances: [2, 4], regrows: 3, where: "outdoors", tables: [], gives: "a herb, flower, mushroom, fruit or vegetable, sometimes its seeds", often: 100 },
  { key: "fishing", name: "Fishing Spot", words: ["fishing", "fish", "shoal"], tools: ["fishing rod", "fishing pole", "fishing net", "harpoon"], ability: "wis", dc: 12, step: 1, fails: true, minutes: 30, chances: [3, 5], regrows: 1, where: "outdoors", tables: [], gives: "a fish or shellfish, sometimes another one", often: 100 },
  { key: "books", name: "Bookshelves", words: ["bookshelf", "bookshelves", "bookcase", "shelves", "archive"], tools: [], ability: "int", dc: 12, step: 1, fails: true, minutes: 30, chances: [2, 3], regrows: 0, where: "indoors", tables: [{ id: "writings", chance: 100 }], gives: "a book or a scroll", often: 100 },
  { key: "scrap", name: "Scrap Heap", words: ["scrap", "wreck", "junk", "debris", "rubble"], tools: [], ability: "int", dc: 12, step: 1, fails: true, minutes: 30, chances: [2, 4], regrows: 0, where: "anywhere", tables: [], gives: "scrap metal, broken parts or cloth", often: 100 },
];

export const gatheringOf = (world: Pick<World, "gathering"> | undefined): Gathering => ({ types: world?.gathering?.types ?? GATHER_TYPES, spots: world?.gathering?.spots ?? [] });

const NOTHING_SET: Omit<GatherType, "key" | "name"> = { words: [], tools: [], ability: "wis", dc: 12, step: 1, fails: true, minutes: 30, chances: [3, 5], regrows: 0, where: "anywhere", tables: [], gives: "", often: 100 };
export const newGatherType = (): GatherType => ({ key: `gather_${newId().slice(0, 8)}`, name: "New type", ...NOTHING_SET });
export const newSpot = (type: string): GatherSpot => ({ id: newId(), type, name: "", description: "", gives: [], placeIds: [], chance: 30, createdAt: Date.now() });

const rank = (r: Rarity | undefined) => Math.max(0, RARITIES.findIndex((x) => x.key === rarityOf(r).key));

/** Set on an object that has a spot's name but isn't one. */
export const NO_SPOT = "none";
/** What an object gives, when it's a place to gather: as it was put there, or by the name of one of the world's spots. */
export function spotOf(t: Pick<Thing, "name" | "spot">, g: Gathering): { spot: GatherSpot; type: GatherType } | undefined {
  const spot = t.spot ? g.spots.find((s) => s.id === t.spot) : g.spots.find((s) => s.name.trim() && s.name.trim().toLowerCase() === t.name.trim().toLowerCase());
  const type = spot && g.types.find((x) => x.key === spot.type);
  return spot && type && { spot, type };
}

/** The rarest of what it always gives: its ore, not the twig that comes with it. */
export function spotRarity(spot: GatherSpot, catalog: CatalogItem[]): Rarity {
  const main = catalog.find((i) => i.id === spot.gives[0]?.itemId);
  return rarityOf(main?.rarity).key;
}
export const gatherDc = (spot: GatherSpot, type: GatherType, catalog: CatalogItem[]) => spot.dc ?? type.dc + type.step * rank(spotRarity(spot, catalog));
export const gatherAbility = (type: GatherType, rules: Rules) => attributeOf(type.ability, rules)?.key ?? type.ability;

// ---------------------------------------------------------------------------
// Chances
// ---------------------------------------------------------------------------

/** How often it gives something before it's bare, when the object doesn't say. */
export const mostGoes = (t: Pick<Thing, "goes">, type: GatherType) => t.goes ?? Math.max(1, Math.round((type.chances[0] + type.chances[1]) / 2));
/** What's left of it at this time: it has all grown back once so many days went by since the last go. */
export function goesLeft(t: ThingNow, type: GatherType, now: number, world: World | undefined): number {
  const most = mostGoes(t.thing, type);
  if (!t.used || (type.regrows > 0 && t.usedAt !== undefined && now - t.usedAt >= type.regrows * dayMinutes(calendarOf(world)))) return most;
  return Math.max(0, most - t.used);
}
export const PICKED_CLEAN = "Picked clean";

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

/** Tools that go by many names. */
const MEANS: [RegExp, RegExp][] = [
  [/^blunt force$/i, /(hammer|maul|\bmace|\bclub|cudgel|flail|morning ?star|crowbar|sledge|truncheon|baton|\bbat)s?\b/i],
  [/^explosives?$/i, /\b(bombs?|grenades?|dynamite|explosives?|blasting|powder ?kegs?|black ?powder|gunpowder|c4|detonators?|mining charges?)\b/i],
];
const PICK = /(pick ?axe|\bpick|mattock)s?\b/i;
const AXE = /(axe|\bax|hatchet|tomahawk)s?\b/i;

/** Whether an item will do as this tool: by its name, its tags or the kind of weapon it is. */
export function isTool(i: Item, tool: string, rules: Rules): boolean {
  if (i.veiled === "all" || i.out) return false;
  const word = tool.trim();
  if (!word) return false;
  // A pickaxe fells no tree, and an axe breaks no rock.
  if (/^pick ?axes?$|^picks?$/i.test(word)) return PICK.test(i.name);
  if (/^axes?$|^hatchets?$/i.test(word)) return AXE.test(i.name) && !PICK.test(i.name);
  const tags = itemRules(i).tags ?? [];
  if (says(i.name, word) || tags.some((t) => t.trim().toLowerCase() === word.toLowerCase())) return true;
  const more = MEANS.find(([w]) => w.test(word));
  if (more) return more[1].test(i.name) || more[1].test(tags.join(", "));
  return i.kind === "weapon" && says(weaponKind(i, rules).name, word);
}
/** Gone once it's used: a bomb, not a hammer. */
export const goesUp = (i: Item) => MEANS[1][1].test(i.name) && !PICK.test(i.name);

/** The tool to use here, out of the packs: theirs first, and nothing that blows up while there's another. */
export function toolFor(type: GatherType, packs: Pack[], rules: Rules): { who: ID; item: Item; word: string } | undefined {
  const all = packs.flatMap(({ who, items }) => items.flatMap((item) => {
    const n = type.tools.findIndex((w) => isTool(item, w, rules));
    return item.quantity > 0 && n >= 0 ? [{ who, item, word: type.tools[n] }] : [];
  }));
  return all.find((x) => !goesUp(x.item)) ?? all[0];
}
/** "a pickaxe, blunt force or an explosive", short: "pickaxe, blunt force or explosive". */
export const toolText = (tools: string[]) => (tools.length > 1 ? `${tools.slice(0, -1).join(", ")} or ${tools[tools.length - 1]}` : (tools[0] ?? "nothing"));

// ---------------------------------------------------------------------------
// Where they are
// ---------------------------------------------------------------------------

export const MOST_SPOTS = 2;

const CAVE = () => HABITATS.find((h) => h.key === "caves")!.words;
/** Under the ground rather than in a building: by its name, else its description, else what it's part of. */
function isCave(places: Location[], place: Location): boolean {
  for (const l of [place, ...lineage(places, place.id).filter((x) => x.id !== place.id)]) {
    // Out under the sky again: whatever this is, it was built there.
    if (l !== place && !isInterior(places, l.id)) return false;
    if (CAVE().test(l.name)) return true;
    if (ROOFED.test(l.name)) return false;
    if (CAVE().test(l.description ?? "")) return true;
  }
  return false;
}
/** Shelves in an archive: a building named for a type that's found indoors. */
const namedFor = (type: GatherType, place: Location) => type.where === "indoors" && type.words.some((w) => says(place.name, w));

/** Whether there's anything to gather in a place while nobody has said: outside, in caves, and in a building only what was put there or what it's named for. */
export function gathersByItself(world: Pick<World, "gathering"> | undefined, places: Location[], place: Location): boolean {
  if (!isInterior(places, place.id) || isCave(places, place)) return true;
  const g = gatheringOf(world);
  return g.spots.some((s) => s.placeIds.includes(place.id)) || !!place.things?.some((t) => spotOf(t, g)) || g.types.some((t) => namedFor(t, place));
}
export const gathersAt = (world: Pick<World, "gathering"> | undefined, places: Location[], place: Location): boolean => place.gathers ?? gathersByItself(world, places, place);

/** Whether a spot can be in a place: it's ticked, or lies in one that is and has the right roof over it. None ticked: anywhere. */
export function canBeAt(spot: GatherSpot, type: GatherType, places: Location[], place: Location): boolean {
  if (place.gathers === false) return false;
  if (spot.placeIds.includes(place.id)) return true;
  const known = spot.placeIds.filter((id) => places.some((l) => l.id === id));
  // All its places are gone: it doesn't turn up everywhere for that.
  if (spot.placeIds.length && !lineage(places, place.id).some((l) => known.includes(l.id))) return false;
  const roof = isInterior(places, place.id);
  if (type.where !== "anywhere" && (type.where === "indoors") !== roof) return false;
  // Nobody asked for it in there: no ore in a tavern, and no shelves in a cave.
  return !!place.gathers || !roof || (type.where === "indoors" ? namedFor(type, place) : isCave(places, place));
}
export const spotChance = (spot: GatherSpot, type: GatherType) => Math.max(0, Math.min(100, (spot.chance * type.often) / 100));

/** The spots that may turn up in a place, each with its chance. */
export function spotsFor(g: Gathering, places: Location[], place: Location): { spot: GatherSpot; type: GatherType; chance: number }[] {
  return g.spots.flatMap((spot) => {
    const type = g.types.find((t) => t.key === spot.type);
    const chance = type ? spotChance(spot, type) : 0;
    return type && chance > 0 && spot.name.trim() && canBeAt(spot, type, places, place) ? [{ spot, type, chance }] : [];
  });
}

/** An object of a spot. */
export const thingOfSpot = (spot: GatherSpot, type: GatherType, id: ID = newId()): Thing => ({ id, name: spot.name.trim(), text: spot.description.split(/(?<=[.!?])\s/)[0].trim(), spot: spot.id, goes: Math.max(1, type.chances[0] + Math.floor(Math.random() * (type.chances[1] - type.chances[0] + 1))) });

/** Rolls what there is to gather in a place: at most two, of different sorts if it can be. */
export function rollSpots(world: Pick<World, "gathering">, places: Location[], place: Location, had: Thing[] = []): Thing[] {
  const got = spotsFor(gatheringOf(world), places, place)
    .filter((s) => Math.random() * 100 < s.chance)
    .map((s) => ({ ...s, at: Math.random() }))
    .sort((a, b) => a.at - b.at);
  const first = got.filter((s, n) => got.findIndex((x) => x.type === s.type) === n);
  return [...first, ...got.filter((s) => !first.includes(s))].slice(0, MOST_SPOTS).map((s) => had.find((t) => t.spot === s.spot.id) ?? thingOfSpot(s.spot, s.type));
}

/** Rolls spots for places that have their objects already. `anew`: also where there are some, which go. */
export function placeSpots(world: World, anew = false): World {
  const isSpot = (t: Thing) => !!t.spot && t.spot !== NO_SPOT;
  return {
    ...world,
    locations: world.locations.map((l) => {
      if (l.between || !l.things?.length || (!anew && l.things.some(isSpot))) return l;
      const rest = l.things.filter((t) => !isSpot(t));
      const spots = rollSpots(world, world.locations, l, l.things.filter(isSpot));
      return spots.length || rest.length !== l.things.length ? { ...l, things: [...spots, ...rest] } : l;
    }),
    updatedAt: Date.now(),
  };
}

export interface TypeShare {
  type: GatherType;
  /** Of all there is to gather in the world, in percent. */
  share: number;
  /** About how many places have one, by the chances as they're set now. */
  places: number;
  /** How many there are at the moment. */
  now: number;
}
/** How much of each type the world has, going by the chances and by how many places they count for. */
export function shares(world: World): { list: TypeShare[]; places: number; all: number } {
  const g = gatheringOf(world);
  const places = world.locations.filter((l) => !l.between);
  const sums = new Map<string, number>();
  for (const l of places) {
    const here = spotsFor(g, world.locations, l);
    const total = here.reduce((n, s) => n + s.chance / 100, 0);
    // No more than two come of it, however many could.
    const fit = Math.min(1, MOST_SPOTS / Math.max(total, 0.001));
    for (const s of here) sums.set(s.type.key, (sums.get(s.type.key) ?? 0) + (s.chance / 100) * fit);
  }
  const all = [...sums.values()].reduce((n, x) => n + x, 0);
  const there = world.locations.flatMap((l) => l.things ?? []).flatMap((t) => (t.spot ? (spotOf(t, g)?.type.key ?? []) : []));
  return {
    places: places.length,
    all,
    list: g.types.map((type) => ({ type, share: all ? ((sums.get(type.key) ?? 0) / all) * 100 : 0, places: sums.get(type.key) ?? 0, now: there.filter((k) => k === type.key).length })),
  };
}

/** The prompt for a spot's picture: the thing as it stands there. */
export function spotPrompt(s: Pick<GatherSpot, "name" | "description" | "picture">): string {
  const looks = s.picture?.trim() || `${s.name}, ${s.description}`;
  return ["game icon", looks.replace(/[.!?,]+$/, ""), "the whole of it, centered, (on a plain dark background:1.2), soft rim light"].join(", ");
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

type Go = Extract<GameEvent, { type: "gather"; change: "go" }>;
export const isGo = (e: GameEvent): e is Go => e.type === "gather" && e.change === "go";
export const GATHERED = "gathered";

/** What came of all these goes, the same things together. */
export function haul(events: GameEvent[]): { name: string; quantity: number }[] {
  const out = new Map<string, number>();
  for (const e of events) if (e.type === "item" && e.reason === GATHERED) out.set(e.itemName, (out.get(e.itemName) ?? 0) + e.delta);
  return [...out].map(([name, quantity]) => ({ name, quantity }));
}

const together = (l: { name: string; quantity: number }[]) => l.map((i) => (i.quantity > 1 ? `${i.quantity} ${i.name}` : i.name)).join(", ");

/** One go, in the game log. */
export function goText(who: string, e: Go): string {
  const bare = e.left <= 0 ? `. The ${e.name} is picked clean` : "";
  if (!e.won) return `${who} gets nothing out of the ${e.name}${bare}`;
  return `${who} ${e.items.length ? `gathers ${together(e.items)} from` : "finds nothing of use at"} the ${e.name}${bare}`;
}

/** All the goes of one message, for the storyteller: "3 tries, 1 in vain: 4 Mithril Ore, Emerald. The vein is picked clean". */
export function goesText(events: GameEvent[]): string {
  const goes = events.filter(isGo);
  const last = goes[goes.length - 1];
  if (!last) return "";
  const lost = goes.filter((e) => !e.won).length;
  const got = haul(events);
  return `${goes.length === 1 ? "one try" : `${goes.length} tries`}${lost ? `, ${lost === goes.length ? "all" : lost} in vain` : ""}: ${got.length ? `they now carry ${together(got)} from it` : "nothing came of it"}. ${last.left ? "There is more to be had there" : "It is picked clean"}`;
}

/** What the storyteller is told of a spot that stands here. */
export function spotBrief(t: ThingNow, world: World | undefined, now: number): string {
  const it = spotOf(t.thing, gatheringOf(world));
  if (!it || t.broken) return "";
  const names = it.spot.gives.flatMap((x) => catalogOf({ catalogId: x.itemId })?.name ?? []);
  const what = names.length ? `${names.slice(0, 4).join(", ")} can be gathered from it` : "Things can be gathered from it";
  return goesLeft(t, it.type, now, world) > 0 ? `${what}, by whoever sets to work on it: the game says what they get.` : "It is picked clean: there is nothing left to gather for now.";
}

/** The plainest words of someone setting to work on something. */
export const GATHERS = /\b(gather\w*|min(?:e|es|ing)|chop\w*|fell(?:s|ing)?|cut(?:s|ting)?|pick\w*|harvest\w*|reap\w*|fish(?:es|ing)?|cast\w*|dig\w*|forag\w*|collect\w*|pluck\w*|strip\w*|saw\w*|hew\w*|hack\w*|break\w*|blast\w*|smash\w*|swing\w*|strik\w*|hammer\w*|search\w*|brows\w*|look\w* (?:through|over|for)|go(?:es)? through|scour\w*|rummag\w*|scaveng\w*|salvag\w*|quarr\w*|excavat\w*|tap\w*|uproot\w*|work\w*|take|takes|get|grab\w*)\b/i;
/** Words that leave no doubt, even without saying at what. */
export const PLAINLY = /\b(gather\w*|min(?:e|es|ing)|chop\w*|harvest\w*|fish(?:es|ing)?|forag\w*|scaveng\w*|salvag\w*|quarr\w*)\b/i;
