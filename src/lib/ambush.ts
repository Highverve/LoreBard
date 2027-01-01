/**
 * What comes upon the group: on the road, or as they rest. The game rolls it,
 * and who sees whom first; the story only tells it. An ambush on the way
 * happens at a spot of its own, with the rest of the way still to go.
 */
import type { Character, Chat, GameEvent, ID, Location, Monster, World } from "../types";
import { awarenessOf } from "./awareness";
import { groupLevel } from "./assist";
import { calendarOf, chatTime, timeEvent, travelMinutes } from "./calendar";
import { isInterior, isNight } from "./climate";
import { SPOT, fightOf } from "./combat";
import { newId } from "./defaults";
import { stealthOf } from "./enhance";
import { freeCellNear, layout, lineage, placesOn } from "./map";
import { abilityMod, contest, isDown, turnUp, type ResolveContext, type States } from "./mechanics";
import { isMonsterCharacter, isPeaceful, withMonsters } from "./monsters";
import { applySceneEvents, chatPlaces, isPresent, placeOf } from "./scene";
import { ambushChance, rollAmbush, spawnRules, threatAt, whereNow, type AmbushHow } from "./spawns";
import { nextStop, type Stop } from "./travel";

/** Minutes on the road after which the chance is at its full. */
const FULL = 240;
/** Shorter ways than this are walked in peace. */
const SHORTEST = 10;
/** What sleep takes from the one who might notice something, and what being on watch adds. */
const ASLEEP = -5;
const ON_WATCH = 3;
/** How much of a night's rest someone on watch gets. */
export const WATCH_REST = 0.5;

type Spawn = Extract<GameEvent, { type: "spawn" }>;
const eventsOf = (chat: Chat, i: number) => chat.messages[i]?.swipes[chat.messages[i].activeSwipe]?.events ?? [];

/** The group: whoever travels and rests together. */
export const groupOf = (chat: Chat, characters: Record<ID, Character>, states: States): Character[] =>
  chat.participants
    .filter((p) => p.status !== "dead" && (p.characterId === chat.playerCharacterId || p.status === "group"))
    .map((p) => characters[p.characterId])
    .filter((c) => !!c && !isMonsterCharacter(c) && !!states[c.id] && !isDown(c, states[c.id]));

/** Who keeps watch over a rest, if anyone. Nobody does alone: they have to sleep. */
export function watchOver(chat: Chat, characters: Record<ID, Character>, states: States, who = chat.watch): Character | undefined {
  const group = groupOf(chat, characters, states);
  return group.length > 1 ? group.find((c) => c.id === who) : undefined;
}

/** Whether something came upon them so lately that they have a breather. */
export function breather(chat: Chat, world: World | undefined, at: number): boolean {
  const { quiet } = spawnRules(world);
  if (!quiet) return false;
  for (let i = chat.messages.length - 1; i >= 0; i--) if (eventsOf(chat, i).some((e) => e.type === "spawn" && e.ambush)) return at - chatTime(chat, world, i + 1) < quiet * 60;
  return false;
}

/** Those who came, and who saw whom first: the most watchful of the group against how well they hide. */
export function metBy(ctx: ResolveContext, came: GameEvent[], how: AmbushHow, placeId: ID, found: string, watch?: Character): GameEvent[] {
  const foes = came.flatMap((e) => (e.type === "monster" ? [e.instance] : []));
  const all = withMonsters({ ...ctx.chat, monsters: foes }, ctx.characters);
  const wis = (c: Character) => abilityMod(c.stats.abilities.wis ?? 10);
  const eyes = watch ?? groupOf(ctx.chat, ctx.characters, ctx.states).sort((a, b) => wis(b) - wis(a))[0];
  const rolled: GameEvent[] = [];
  const first = foes[0] && all[foes[0].id];
  // What it adds to staying unseen, as the attribute would.
  const quiet = first && { ...first, stats: { ...first.stats, abilities: { ...first.stats.abilities, dex: (first.stats.abilities.dex ?? 10) + 2 * stealthOf({ monsters: foes }, first.id) } } };
  const seen = !!eyes && !!quiet && contest(eyes, "wis", quiet, "dex", SPOT, rolled, ctx, how !== "long" ? 0 : watch ? ON_WATCH : ASLEEP);
  return [{ type: "spawn", placeId, found, ambush: seen ? "seen" : "caught" }, ...came, ...rolled];
}

// ---------------------------------------------------------------------------
// On the road
// ---------------------------------------------------------------------------

/** One stretch of a journey: to the next stop, or all the way. */
interface Stretch {
  from: Location;
  /** Where it ends: a stop still unnamed counts too. */
  to: Location;
  /** Where the journey goes. */
  goal: Location;
  minutes: number;
}

/** The land a place on the world's own map stands for: a stop between two belongs to the one behind it. */
const landOf = (places: Location[], x: Location, other: Location) => (x.between ? places.find((l) => l.id === (x.between!.from === other.id ? x.between!.to : x.between!.from)) : x);

/** The spot a share of the way along. Undefined where nothing could come of it: under one roof, or from nowhere. */
function spotOn(places: Location[], { from, to, goal, minutes }: Stretch, share: number): Location | undefined {
  const up = lineage(places, from.id).reverse();
  const down = lineage(places, goal.id).reverse();
  let i = 0;
  while (i < up.length && i < down.length && up[i].id === down[i].id) i++;
  const [a, b, around] = [up[i], down[i], up[i - 1] as Location | undefined];
  if (around && isInterior(places, around.id)) return undefined;
  let parent = around;
  if (!parent && a && b) {
    // Between two lands: in the nearer one, or the one that has a danger set.
    const near = share < 0.5 ? [landOf(places, a, b), landOf(places, b, a)] : [landOf(places, b, a), landOf(places, a, b)];
    parent = near.find((l) => l && threatAt(places, l.id)) ?? near[0];
  }
  if (!parent) return undefined;
  const level = placesOn(places.filter((l) => !l.between?.spot), parent.id);
  const at = layout(level);
  const [p, q] = [a && at.get(a.id), at.get(to.id) ?? to.map ?? (b && at.get(b.id))];
  const cell = around && p && q ? freeCellNear(level, { x: Math.round(p.x + (q.x - p.x) * share), y: Math.round(p.y + (q.y - p.y) * share) }) : freeCellNear(level, p ?? { x: 0, y: 0 });
  const known = places.some((l) => l.id === to.id) && to.name ? to : goal;
  return {
    id: newId(),
    name: `On the way to ${goal.name}`,
    description: `Somewhere on the way between ${from.name} and ${known.name}.`,
    parentId: parent.id,
    map: cell,
    interior: false,
    between: { from: from.id, to: known.id, landmarkId: "", kind: "landmark", spot: { gone: Math.max(1, Math.round(minutes * share)), toward: goal.id } },
  };
}

/** The end of the next stretch: a stop already there, one still to be made, or the goal. */
const endOf = (stop: Stop | undefined, goal: Location): Location => stop?.place ?? (stop?.cell ? { id: "ahead", name: "", description: "", parentId: stop.parentId, map: stop.cell, between: { ...stop.between, landmarkId: "", kind: "landmark" } } : goal);

/** As if the group stood there. */
const standing = (chat: Chat, spot: Location): Chat => ({ ...chat, places: [...(chat.places ?? []), spot], currentLocationId: spot.id });

/** How much of the usual chance a stretch has: it grows with the time on the road. */
const lengthShare = (minutes: number) => (minutes < SHORTEST ? 0 : Math.min(1, minutes / FULL));

/**
 * Rolls the way to the next stop, or to the goal. Undefined: they get there.
 * Otherwise what happens instead: they come as far as a spot on the way, and
 * something is there. A stretch that was broken once is quiet from there on.
 */
export function waylaid(ctx: ResolveContext, goal: Location, stop?: Stop, random = Math.random): GameEvent[] | undefined {
  const { chat, world } = ctx;
  const places = chatPlaces(chat, world);
  const from = placeOf(chat, world, chat.currentLocationId);
  if (!world || !from || from.between?.spot || fightOf(chat)) return undefined;
  const to = endOf(stop, goal);
  const cal = calendarOf(world);
  const minutes = travelMinutes(places.includes(to) ? places : [...places, to], from.id, to.id, cal);
  const share = 0.15 + random() * 0.7;
  const spot = spotOn(places, { from, to, goal, minutes }, share);
  if (!spot) return undefined;
  const there = standing(chat, spot);
  const moment = (ctx.now ?? chatTime(chat, world)) + minutes * share;
  const at = whereNow(there, world, ctx.bestiary ?? [], moment, groupLevel(ctx));
  if (!at || breather(chat, world, moment)) return undefined;
  const rolled = rollAmbush(at, "travel", lengthShare(minutes));
  if (!rolled) return undefined;
  const move: GameEvent = { type: "move", locationId: spot.id, locationName: spot.name, discovered: spot, toward: { id: goal.id, name: goal.name } };
  // Those who stay behind don't count among what is there.
  const then = { ...ctx, chat: applySceneEvents(chat, [move], ctx.characters) };
  const came = turnUp(then, rolled);
  if (!came.length) return undefined;
  return [move, timeEvent(spot.between!.spot!.gone, `on the way to ${goal.name}`), ...metBy(then, came, "travel", spot.id, rolled.sheet.name)];
}

export type Risk = "Low" | "Medium" | "High";
export const riskOf = (chance: number): Risk | undefined => (chance < 0.005 ? undefined : chance < 0.1 ? "Low" : chance < 0.3 ? "Medium" : "High");

/** What the way to a place holds: the chance that something comes upon them, and whether it's dark on the way. */
export function roadAhead(chat: Chat, world: World | undefined, bestiary: Monster[], goalId: ID, /** The level of the group. */ group?: number): { chance: number; dark?: "now" | "later" } {
  const places = chatPlaces(chat, world);
  const goal = places.find((l) => l.id === goalId);
  const here = places.find((l) => l.id === chat.currentLocationId);
  if (!world || !goal || !here || here.id === goal.id) return { chance: 0 };
  const cal = calendarOf(world);
  const start = chatTime(chat, world);
  const whole = travelMinutes(places, here.id, goal.id, cal);
  const stretches = Math.min(24, (nextStop(chat, world, goal.id)?.left ?? 0) + 1);
  const from = (here.between?.spot && places.find((l) => l.id === here.between!.from)) || here;
  let quiet = 1;
  const each = whole / stretches;
  for (let i = here.between?.spot ? 1 : 0; i < stretches; i++) {
    const samples = [0.25, 0.5, 0.75].map((s) => {
      const at = whole * ((i + s) / stretches);
      const spot = breather(chat, world, start + at) ? undefined : spotOn(places, { from, to: goal, goal, minutes: whole }, (i + s) / stretches);
      const there = spot && whereNow(standing(chat, spot), world, bestiary, start + at, group);
      return there ? ambushChance(there, "travel", lengthShare(each)) : 0;
    });
    quiet *= 1 - samples.reduce((n, x) => n + x, 0) / samples.length;
  }
  const step = Math.max(1, Math.min(30, whole));
  const later = Array.from({ length: Math.min(200, Math.floor(whole / step)) }, (_, i) => start + (i + 1) * step).some((t) => isNight(cal, t));
  const dark = isNight(cal, start) ? "now" : later ? "later" : undefined;
  return { chance: 1 - quiet, ...(dark && { dark }) };
}

// ---------------------------------------------------------------------------
// What came of it
// ---------------------------------------------------------------------------

/** What came upon the group with the latest message, if anything did. */
export function comeUpon(chat: Chat | undefined): { ids: ID[]; seen: boolean; by?: ID; road: boolean } | undefined {
  if (!chat) return undefined;
  const events = eventsOf(chat, chat.messages.length - 1);
  const spawn = events.find((e): e is Spawn => e.type === "spawn" && !!e.ambush);
  const ids = spawn ? events.flatMap((e) => (e.type === "monster" ? [e.instance.id] : [])) : [];
  if (!spawn || !ids.length) return undefined;
  const look = events.find((e): e is Extract<GameEvent, { type: "contest" }> => e.type === "contest" && e.label === SPOT);
  return { ids, seen: spawn.ambush === "seen", by: look?.actorId, road: events.some((e) => e.type === "move") };
}

/** Creatures here that could be fought and haven't noticed you, when none of them has. `passing`: they came upon the group, and will be gone again; `goal`: where the road goes on to; `back`: where it came from. */
export function unawares(chat: Chat, characters: Record<ID, Character>, states: States): { ids: ID[]; /** By a roll of yours. */ hidden?: boolean; passing?: boolean; goal?: ID; back?: ID } | undefined {
  if (fightOf(chat)) return undefined;
  const now = awarenessOf(chat);
  const up = (id: ID) => chat.participants.some((p) => p.characterId === id && isPresent(p)) && !!characters[id] && !!states[id] && !isDown(characters[id], states[id]);
  const met = metLately(chat)?.filter(({ id }) => up(id));
  const wild = (chat.monsters ?? []).filter((m) => up(m.id) && (met?.some((x) => x.id === m.id) || !isPeaceful(m.sheet))).map((m) => m.id);
  if (!wild.length || wild.some((id) => now.of(id) !== "unaware")) return undefined;
  if (!met?.length) return { ids: wild, ...(now.sneaking && { hidden: true }) };
  const between = chat.places?.find((l) => l.id === chat.currentLocationId)?.between;
  return { ids: wild, passing: true, ...(between?.spot && { goal: between.spot.toward, back: between.from }) };
}

/** Those that came upon the group here, on the road or at rest, and were seen in time. */
function metLately(chat: Chat): { id: ID }[] | undefined {
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const events = eventsOf(chat, i);
    const spawn = events.find((e): e is Spawn => e.type === "spawn" && !!e.ambush);
    if (spawn) {
      return spawn.ambush === "seen" && spawn.placeId === chat.currentLocationId ? events.flatMap((e) => (e.type === "monster" ? [{ id: e.instance.id }] : [])) : undefined;
    }
    if (events.some((e) => e.type === "combat" || e.type === "move")) return undefined;
  }
  return undefined;
}
