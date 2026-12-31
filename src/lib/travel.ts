/**
 * Getting about. Two things are worked out here:
 *   - where a place found in play belongs: inside the one the group is in, or
 *     beside it (a square outside the tavern is in the town, not the tavern);
 *   - the stops on the way between places that are apart on their map. A stop
 *     is drawn by weight from the world's landmarks (its own, or the built-in
 *     ones), put on a square between the two, and stays there.
 */
import type { Chat, GameEvent, ID, Landmark, LandmarkKind, Location, MapCell, Travel, World } from "../types";
import { isInterior } from "./climate";
import { freeCellNear, layout, lineage, placesOn } from "./map";
import { chatPlaces } from "./scene";

// ---------------------------------------------------------------------------
// Landmarks
// ---------------------------------------------------------------------------

export const LANDMARK_KINDS: { key: LandmarkKind; label: string; about: string; tell: string }[] = [
  { key: "landmark", label: "Landmark", about: "An ordinary thing by the road", tell: "an ordinary spot by the road. Keep it plain: weathered, quiet, nothing magical, nobody important, no mystery to solve" },
  { key: "stopover", label: "Stopover", about: "Somewhere to rest, trade or meet someone", tell: "a modest place where travellers stop, with a few ordinary people about. Nothing dramatic" },
  { key: "dungeon", label: "Dungeon", about: "A way in to somewhere dangerous", tell: "the way in to somewhere old and dangerous, seen from outside. Hint at what may be in there by one or two signs; don't say what it is" },
];
export const landmarkKind = (key: LandmarkKind) => LANDMARK_KINDS.find((k) => k.key === key) ?? LANDMARK_KINDS[0];

export const STOPS: { key: Travel["stops"]; label: string; about: string }[] = [
  { key: "none", label: "Straight there", about: "The group arrives in one go, however far it is." },
  { key: "one", label: "One stop", about: "The first journey between two places finds one landmark, about halfway. It joins the two, and later journeys pass it by." },
  { key: "every", label: "Every square", about: "The group goes one square at a time, and each square between has a landmark of its own. Every journey." },
];

const built = (id: string, name: string, hint: string, weight: number, kind: LandmarkKind = "landmark", maps?: Landmark["maps"]): Landmark => ({ id: `lm-${id}`, name, hint, weight, kind, ...(maps && { maps }) });
/** What worlds without a list of their own use. */
export const BUILT_IN_LANDMARKS: Landmark[] = [
  built("bridge", "Wooden Bridge", "Over a stream, a gully or a dry bed", 10),
  built("crossroads", "Crossroads", "With a signpost, or what's left of one", 10),
  built("milestone", "Old Milestone", "Worn lettering, a distance nobody measures by now", 8),
  built("stones", "Standing Stones", "A few, some fallen", 6),
  built("watchtower", "Watchtower Ruins", "The lower floor still stands", 6),
  built("shrine", "Wayside Shrine", "Small offerings, not all of them old", 8),
  built("farm", "Abandoned Farmstead", "A roof half gone, a field growing over", 7),
  built("tree", "Lone Tree", "Big enough to shelter under", 7),
  built("ford", "Shallow Ford", "Wheel ruts on both banks", 6),
  built("cart", "Broken Cart", "Stripped of anything useful", 6),
  built("well", "Roadside Well", "Rope, bucket, cold water", 7),
  built("hill", "Bare Hilltop", "A long view both ways", 7),
  built("camp", "Travellers' Camp", "A fire ring, a wagon or two", 5, "stopover"),
  built("inn", "Roadside Inn", "Few rooms, plain food", 4, "stopover", ["world"]),
  built("cave", "Cave Mouth", "Cold air coming out", 2, "dungeon"),
  built("mine", "Abandoned Mine", "The props have held so far", 1.5, "dungeon"),
  built("barrow", "Old Barrow", "The entrance stone has been moved", 1, "dungeon"),
];
export const isBuiltIn = (l: Landmark) => l.id.startsWith("lm-");

/** How journeys go in a world: its own settings, or the usual. */
export const travelOf = (world: World | undefined): Required<Travel> => ({ stops: world?.travel?.stops ?? "one", landmarks: world?.travel?.landmarks ?? BUILT_IN_LANDMARKS });

/** Which map a journey crosses: the world's, or one inside a land. */
const mapKind = (depth: number) => (depth === 0 ? ("world" as const) : ("land" as const));

/** Draws a landmark for a road: by weight, among those that belong there. Ones this adventure has met come up less. */
export function drawLandmark(world: World, depth: number, touches: Set<ID>, met: ID[], random = Math.random): Landmark | undefined {
  const pool = travelOf(world)
    .landmarks.filter((l) => l.weight > 0 && l.name.trim())
    .filter((l) => !l.maps?.length || l.maps.includes(mapKind(depth)))
    .filter((l) => {
      const ids = l.placeIds?.filter((id) => world.locations.some((p) => p.id === id)) ?? [];
      return !ids.length || ids.some((id) => touches.has(id));
    })
    .map((l) => ({ l, w: l.weight / (1 + 3 * met.filter((id) => id === l.id).length) }));
  let at = random() * pool.reduce((n, x) => n + x.w, 0);
  for (const x of pool) if ((at -= x.w) < 0) return x.l;
  return pool[pool.length - 1]?.l;
}

// ---------------------------------------------------------------------------
// Stops on the way
// ---------------------------------------------------------------------------

/** The stretch of road a stop is on: the places at its two ends. */
type Pair = { from: ID; to: ID };
/** Always the same way round, so the way there and the way back cross the same squares. */
const pairOf = (a: ID, b: ID): Pair => (a < b ? { from: a, to: b } : { from: b, to: a });
const joins = (p: Pair | undefined, a: ID, b: ID) => !!p && ((p.from === a && p.to === b) || (p.from === b && p.to === a));

/** The squares strictly between two, in order. */
export function squaresBetween(p: MapCell, q: MapCell): MapCell[] {
  const n = Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y));
  return Array.from({ length: Math.max(0, n - 1) }, (_, i) => ({ x: Math.round(p.x + ((q.x - p.x) * (i + 1)) / n), y: Math.round(p.y + ((q.y - p.y) * (i + 1)) / n) }));
}
const same = (a: MapCell, b: MapCell) => a.x === b.x && a.y === b.y;

export interface Stop {
  /** A place already there, or the square for a new one. */
  place?: Location;
  cell?: MapCell;
  between: Pair;
  /** The map it's on. */
  parentId?: ID;
  depth: number;
  /** The places the road touches, with those around them: what decides which landmarks fit. */
  touches: Set<ID>;
  /** Stops still ahead, this one included. */
  left: number;
}

/** Where a journey stops next, or undefined when it goes straight there (it's near, inside, or already joined by a stop). */
export function nextStop(chat: Chat, world: World | undefined, toId: ID): Stop | undefined {
  if (!world) return undefined;
  const { stops } = travelOf(world);
  if (stops === "none") return undefined;
  const all = chatPlaces(chat, world);
  // From a spot on the road: the stops there would have been.
  const spot = all.find((l) => l.id === chat.currentLocationId)?.between;
  if (spot?.spot && all.some((l) => l.id === spot.from)) return nextStop({ ...chat, currentLocationId: spot.from }, world, toId);
  const places = all.filter((l) => !l.between?.spot);
  const up = lineage(places, chat.currentLocationId).reverse();
  const down = lineage(places, toId).reverse();
  let depth = 0;
  while (depth < up.length && depth < down.length && up[depth].id === down[depth].id) depth++;
  const a = up[depth];
  const b = down[depth];
  // In and out of a place, or across a town or a building: too near for stops.
  if (!a || !b || depth > 1) return undefined;
  const parent = depth ? up[depth - 1] : undefined;
  if (parent && isInterior(places, parent.id)) return undefined;

  const level = placesOn(places, parent?.id);
  const at = layout(level);
  const cellOf = (id: ID) => at.get(id);
  const ca = cellOf(a.id);
  const cb = cellOf(b.id);
  if (!ca || !cb) return undefined;
  const on = (c: MapCell) => level.find((l) => same(cellOf(l.id)!, c));
  const touches = new Set<ID>([a.id, b.id, ...up.slice(0, depth).map((l) => l.id)]);
  const base = { parentId: parent?.id, depth, touches };

  if (stops === "one") {
    // Already on this road, or it has its stop: straight on.
    if (a.between?.from === b.id || a.between?.to === b.id || b.between?.from === a.id || b.between?.to === a.id) return undefined;
    if (level.some((l) => joins(l.between, a.id, b.id))) return undefined;
    // Two stops on the same road.
    if (a.between && b.between && joins(a.between, b.between.from, b.between.to)) return undefined;
    const way = squaresBetween(ca, cb);
    const cell = way.map((c, i) => ({ c, off: Math.abs(i - (way.length - 1) / 2) })).filter((x) => !on(x.c)).sort((x, y) => x.off - y.off)[0]?.c;
    return cell && { ...base, cell, between: pairOf(a.id, b.id), left: 1 };
  }

  // Every square: the next one along the road between its two ends.
  let pair = a.between && (a.between.from === b.id || a.between.to === b.id) && cellOf(a.between.from) && cellOf(a.between.to) ? a.between : pairOf(a.id, b.id);
  const road = (p: Pair) => [cellOf(p.from)!, ...squaresBetween(cellOf(p.from)!, cellOf(p.to)!), cellOf(p.to)!];
  let way = road(pair);
  if (!way.some((c) => same(c, ca))) {
    // An end was moved since: a new road from here.
    pair = pairOf(a.id, b.id);
    way = road(pair);
  }
  const from = way.findIndex((c) => same(c, ca));
  const to = way.findIndex((c) => same(c, cb));
  const cell = way[from + Math.sign(to - from)];
  if (from < 0 || to < 0 || !cell || same(cell, cb)) return undefined;
  const place = on(cell);
  return { ...base, ...(place ? { place } : { cell }), between: pair, left: Math.abs(to - from) - 1 };
}

/** The journey under way, if the group stands at a stop on it: where it's going. */
export function journeyOf(chat: Chat): { id: ID; name: string } | undefined {
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const m = chat.messages[i];
    const e = (m.swipes[m.activeSwipe]?.events ?? []).filter((x): x is Extract<GameEvent, { type: "move" }> => x.type === "move").pop();
    if (e) return e.locationId === chat.currentLocationId ? e.toward : undefined;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Where a new place belongs
// ---------------------------------------------------------------------------

/** Never inside a building, whatever it was seen from. */
const STREET = /\b(outside|square|plaza|street|road|lane|alley|bridge|field|forest|woods?|docks?|harbou?r|river|hills?|village|town|city|district|quarter)\b/i;
/** Part of whatever it was reached from. */
const ROOM = /\b(room|upstairs|downstairs|cellar|basement|attic|kitchen|pantry|chamber|stairs?|stairwell|corridor|hallway|landing|balcony|roof|rooftop|lower level|upper level|floor|closet|corner|booth|alcove|cell|study|office|storeroom|privy|wing)\b/i;

/** The innermost of these that isn't under a roof; undefined = the world's own map. */
const outOf = (places: Location[], id: ID | undefined) => lineage(places, id).find((l) => !isInterior(places, l.id))?.id;

/** The place a new one is inside of, from its name and where the group was (for when the model isn't asked). */
export function guessInside(places: Location[], hereId: ID | undefined, name: string): ID | undefined {
  const here = places.find((l) => l.id === hereId);
  if (!here) return undefined;
  if (ROOM.test(name) && !/^outside\b/i.test(name)) return here.id;
  if (isInterior(places, here.id)) return outOf(places, here.id);
  // In the open: a land or a town holds it; a square or a landmark has it for a neighbour.
  if (!here.parentId ? !here.between : places.some((l) => l.parentId === here.id)) return here.id;
  return here.parentId;
}

/** The model's answer, unless it puts a street inside a building. */
export function checkInside(places: Location[], insideId: ID | undefined, name: string): ID | undefined {
  return insideId && STREET.test(name) && !ROOM.test(name) && isInterior(places, insideId) ? outOf(places, insideId) : insideId;
}

/** A place found in play, put on its map: next to where the group was when that's on the same map. */
export function foundPlace(places: Location[], hereId: ID | undefined, place: { id: ID; name: string; description: string }, insideId: ID | undefined): Location {
  const level = placesOn(places, insideId);
  const beside = lineage(places, hereId).find((l) => level.includes(l));
  return { ...place, parentId: insideId, ...(beside && { map: freeCellNear(level, layout(level).get(beside.id)!) }) };
}
