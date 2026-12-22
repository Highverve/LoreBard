/**
 * Map grids. Every level has its own map: the world's map holds the top-level
 * places, and each place's map holds the places inside it. A place keeps its
 * cell on its parent's map; places without one are put on the first free cell
 * in a spiral out from the middle, in list order, so the layout is stable.
 */
import type { ID, Location, MapCell, Road } from "../types";

/** Size of one map square, in pixels at 100% zoom. */
export const CELL = 112;

const key = (c: MapCell) => `${c.x},${c.y}`;

/** Places on the map of `parentId` (undefined = the world map). A place whose parent is gone counts as top level. */
export function placesOn(places: Location[], parentId: ID | undefined): Location[] {
  const ids = new Set(places.map((l) => l.id));
  return places.filter((l) => (parentId ? l.parentId === parentId : !l.parentId || !ids.has(l.parentId)));
}

/** The map a place sits on: its parent's id, or undefined for the world map. */
export function levelOf(places: Location[], id: ID | undefined): ID | undefined {
  const loc = places.find((l) => l.id === id);
  return loc?.parentId && places.some((l) => l.id === loc.parentId) ? loc.parentId : undefined;
}

/** A place and its parents, innermost first. */
export function lineage(places: Location[], id: ID | undefined): Location[] {
  const out: Location[] = [];
  let loc = places.find((l) => l.id === id);
  while (loc && !out.includes(loc)) {
    out.push(loc);
    loc = places.find((l) => l.id === loc!.parentId);
  }
  return out;
}

/** Cells of a ring around the middle: ring 0 is the middle itself. */
function* spiral(): Generator<MapCell> {
  yield { x: 0, y: 0 };
  for (let r = 1; r < 200; r++) {
    // Clockwise from the top-left corner of the ring, so new places grow outwards evenly.
    for (let x = -r; x < r; x++) yield { x, y: -r };
    for (let y = -r; y < r; y++) yield { x: r, y };
    for (let x = r; x > -r; x--) yield { x, y: r };
    for (let y = r; y > -r; y--) yield { x: -r, y };
  }
}

/**
 * Where each place on a level sits: its saved cell, or (when it has none, or
 * shares a cell with an earlier place) the free cell nearest the middle.
 */
export function layout(level: Location[]): Map<ID, MapCell> {
  const at = new Map<ID, MapCell>();
  const taken = new Set<string>();
  for (const l of level) {
    if (l.map && !taken.has(key(l.map))) {
      at.set(l.id, l.map);
      taken.add(key(l.map));
    }
  }
  const free = spiral();
  for (const l of level) {
    if (at.has(l.id)) continue;
    let c = free.next().value!;
    while (taken.has(key(c))) c = free.next().value!;
    at.set(l.id, c);
    taken.add(key(c));
  }
  return at;
}

/** The free cell nearest to another one on a level, the squares right beside it first. */
export function freeCellNear(level: Location[], cell: MapCell): MapCell {
  const taken = new Set([...layout(level).values()].map(key));
  const near: MapCell[] = [];
  for (const c of spiral()) {
    if (Math.max(Math.abs(c.x), Math.abs(c.y)) > 40) break;
    const at = { x: cell.x + c.x, y: cell.y + c.y };
    if (!taken.has(key(at))) near.push(at);
    if (near.length > 12) break;
  }
  const far = (c: MapCell) => Math.hypot(c.x - cell.x, c.y - cell.y);
  return near.sort((a, b) => far(a) - far(b))[0] ?? cell;
}

/** Puts more room between a level's places (twice as far apart), or less. Returns them with their cells saved. */
export function spreadMap(level: Location[], apart: boolean): Location[] {
  const at = layout(level);
  if (apart) return level.map((l) => ({ ...l, map: { x: at.get(l.id)!.x * 2, y: at.get(l.id)!.y * 2 } }));
  // Closer: halved from the middle out; one whose square is taken goes to the nearest free one.
  const out: Location[] = [];
  for (const l of [...level].sort((a, b) => Math.hypot(at.get(a.id)!.x, at.get(a.id)!.y) - Math.hypot(at.get(b.id)!.x, at.get(b.id)!.y))) {
    const to = { x: Math.round(at.get(l.id)!.x / 2), y: Math.round(at.get(l.id)!.y / 2) };
    out.push({ ...l, map: out.some((o) => key(o.map!) === key(to)) ? freeCellNear(out, to) : to });
  }
  return out;
}

/**
 * Moves a place to a cell on its level. A place already there swaps into the
 * moved place's old cell. Returns every place on the level with its cell saved,
 * so the layout stays put from now on.
 */
export function moveOnMap(level: Location[], id: ID, to: MapCell): Location[] {
  const at = layout(level);
  const from = at.get(id);
  if (!from) return level;
  const other = level.find((l) => l.id !== id && key(at.get(l.id)!) === key(to));
  return level.map((l) => ({ ...l, map: l.id === id ? to : l.id === other?.id ? from : at.get(l.id)! }));
}

/** Roads whose two ends are both on this level. */
export function roadsOn(roads: Road[] | undefined, level: Location[]): Road[] {
  const ids = new Set(level.map((l) => l.id));
  return (roads ?? []).filter((r) => ids.has(r.from) && ids.has(r.to));
}

/** Adds a road between two places, or removes it if they're already joined. */
export function toggleRoad(roads: Road[] | undefined, a: ID, b: ID, newId: () => ID): Road[] {
  const list = roads ?? [];
  const has = list.find((r) => (r.from === a && r.to === b) || (r.from === b && r.to === a));
  return has ? list.filter((r) => r !== has) : [...list, { id: newId(), from: a, to: b }];
}

/**
 * Roads that join every place on a level to its nearest neighbour, so all of
 * them are connected by the shortest roads overall (a minimum spanning tree on
 * the grid). Places already joined, directly or through other roads, get none.
 */
export function nearestRoads(level: Location[], roads: Road[] | undefined, newId: () => ID): Road[] {
  if (level.length < 2) return [];
  const at = layout(level);
  const ids = level.map((l) => l.id);
  // Groups already joined by roads count as one.
  const group = new Map(ids.map((id) => [id, id]));
  const find = (id: ID): ID => (group.get(id) === id ? id : find(group.get(id)!));
  const join = (a: ID, b: ID) => group.set(find(a), find(b));
  for (const r of roadsOn(roads, level)) join(r.from, r.to);
  const dist = (a: ID, b: ID) => Math.hypot(at.get(a)!.x - at.get(b)!.x, at.get(a)!.y - at.get(b)!.y);
  const pairs: [ID, ID, number][] = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) pairs.push([ids[i], ids[j], dist(ids[i], ids[j])]);
  pairs.sort((a, b) => a[2] - b[2]);
  const out: Road[] = [];
  for (const [a, b] of pairs) {
    if (find(a) === find(b)) continue;
    join(a, b);
    out.push({ id: newId(), from: a, to: b });
  }
  return out;
}

