/**
 * Who is where. A chat's scene is made of:
 *   - the player's character (always in the group),
 *   - the group: companions who travel with the player,
 *   - characters present in the scene who stay behind when the player moves,
 *   - the crowd: unnamed background figures, not saved as characters.
 * Characters of a world (its "cast") each have whereabouts in the chat, set once
 * at creation from their usual haunts and then moved by the story.
 */
import { isGroup } from "./alike";
import { usualDifficulty } from "./difficulty";
import { rulesOf } from "./rules";
import type { Character, Chat, CrowdMember, GameEvent, ID, Location, Participant, Road, SceneStatus, World } from "../types";
import { layout, nearestRoads, placesOn } from "./map";
import { newId, participantFrom } from "./defaults";
import { monsterCharacter } from "./monsters";

export const isPresent = (p: Participant) => p.status === "group" || p.status === "scene";
export const presentParticipants = (chat: Chat) => chat.participants.filter(isPresent);
export const participant = (chat: Chat, id: ID) => chat.participants.find((p) => p.characterId === id);

/** Every place in this chat: the world map plus places discovered in play. */
export const chatPlaces = (chat: Chat, world?: World): Location[] => [...(world?.locations ?? []), ...(chat.places ?? [])];
export const placeOf = (chat: Chat, world: World | undefined, id?: ID) => (id ? chatPlaces(chat, world).find((l) => l.id === id) : undefined);
/**
 * The world's roads plus roads for places discovered in this chat: a stop on
 * the way between two places has the road between them run through it; any
 * other joins its map's road network at the nearest place. Ids are made from the two ends,
 * so the same roads come out every time (and keeping a place keeps them).
 */
export function chatRoads(chat: Chat, world?: World): Road[] {
  const found = (chat.places ?? []).filter((l) => !l.between?.spot);
  let roads = [...(world?.roads ?? [])];
  if (!found.length) return roads;
  const all = chatPlaces(chat, world).filter((l) => !l.between?.spot);
  const isFound = new Set(found.map((l) => l.id));
  const done = new Set<string>();
  for (const stop of found) {
    const chain = roadThrough(all, stop);
    if (chain.length < 3 || done.has(`${chain[0]} ${chain[chain.length - 1]}`)) continue;
    done.add(`${chain[0]} ${chain[chain.length - 1]}`);
    // It replaces any road straight between two on it.
    roads = roads.filter((r) => !(chain.includes(r.from) && chain.includes(r.to)));
    roads.push(...chain.slice(1).map((to, i) => ({ id: `found:${chain[i]}:${to}`, from: chain[i], to })));
  }
  for (const parent of new Set(found.map((l) => l.parentId))) {
    const level = placesOn(all, parent);
    const added = nearestRoads(level, roads, () => "").filter((r) => isFound.has(r.from) || isFound.has(r.to));
    roads.push(...added.map((r) => ({ ...r, id: `found:${r.from}:${r.to}` })));
  }
  return roads;
}

/** The road a stop is on, end to end: the place it starts from, its stops in order, and the place it goes to. */
export function roadThrough(places: Location[], stop: Location): ID[] {
  const b = stop.between;
  if (!b) return [];
  const level = placesOn(places, stop.parentId);
  const at = layout(level);
  const from = at.get(b.from);
  if (!from || !at.has(b.to)) return [];
  const far = (l: Location) => Math.hypot(at.get(l.id)!.x - from.x, at.get(l.id)!.y - from.y);
  const stops = level.filter((l) => l.between?.from === b.from && l.between.to === b.to).sort((x, y) => far(x) - far(y));
  return [b.from, ...stops.map((l) => l.id), b.to];
}

/** A name as the story might write it: no article, no number ("the Prismatic Hare 2" → "prismatic hare"). */
const bareName = (s: string) => s.toLowerCase().replace(/^\s*(the|a|an)\s+/, "").replace(/\s+\d+$/, "").replace(/s$/, "").trim();
/** Whether a name is one of those you dismissed from this chat. */
export function isGone(chat: Chat, name: string): boolean {
  const n = bareName(name);
  return n.length > 2 && (chat.gone ?? []).some((g) => {
    const b = bareName(g);
    return b === n || (b.length > 3 && n.includes(b)) || (n.length > 3 && b.includes(n));
  });
}
export const withGone = (chat: Chat, name: string): Chat => (isGone(chat, name) ? chat : { ...chat, gone: [...(chat.gone ?? []), name.replace(/\s+\d+$/, "")] });
export const withoutGone = (chat: Chat, name: string): Chat => ({ ...chat, gone: (chat.gone ?? []).filter((g) => !isGone({ ...chat, gone: [g] }, name)) });

export const isDiscovered = (chat: Chat, id?: ID) => !!id && (chat.places ?? []).some((l) => l.id === id);

const titleCase = (s: string) => s.replace(/\b([a-z])([a-z']*)/g, (w, a: string, b: string) => (/^(of|the|a|an|in|on|at|to|and)$/.test(w) ? w : a.toUpperCase() + b));

/** Which part of something it is, no name of its own: "Level 3", "North Wing", "Eastern Island". */
const PART = /^(the\s+)?((level|deck|floor|sector|district|zone|section|block|room|unit|bay|area)\s+\S+|(north|south|east|west|upper|lower|inner|outer|central|middle)(ern)?\s+\S+)$/i;

/**
 * A place's own name, without what it lies in: "Eastern Island - Textile
 * Quarter" and "Textile Quarter, Eastern Island" are both the Textile Quarter.
 */
export function shortPlace(raw: string, around?: string): string {
  const bare = (s: string) => s.toLowerCase().replace(/^(the|an?)\s+/, "").trim();
  let s = raw.trim().replace(/\s*\([^)]*\)\s*$/, "");
  const cut = (sep: RegExp, last: boolean) => {
    const parts = s.split(sep).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) return;
    const own = parts.filter((p) => !PART.test(p) && (!around || bare(p) !== bare(around)));
    const from = own.length ? own : parts;
    s = last ? from[from.length - 1] : from[0];
  };
  cut(/\s+[-\u2013\u2014|>/]+\s+|\s*[\u2013\u2014]\s*|:\s+/, true);
  // "Lock, Stock and Barrel" is all one name.
  if (!/\b(and|or)\b|&/i.test(s)) cut(/,\s+/, false);
  if (around) {
    const holder = bare(around).replace(/[^\p{L}\p{N} ]/gu, ".");
    s = s.replace(new RegExp(`\\s+(in|at|within|inside)\\s+(the\\s+)?${holder}$`, "iu"), "");
  }
  return s || raw.trim();
}

/** The place some words mean: by its name, whole or in part ("the quarter", for the Textile Quarter), or by what a newly found place was told to be. */
export function meantPlace(places: Location[], words: string): Location | undefined {
  const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\b(the|an?|of|at|in|on)\b/g, " ").replace(/\s+/g, " ").trim();
  const mine = bare(shortPlace(words));
  if (mine.length < 3) return undefined;
  const whole = places.find((l) => bare(l.name) === mine);
  if (whole) return whole;
  const part = places.filter((l) => ` ${bare(l.name)} `.includes(` ${mine} `) || (bare(l.name).length > 5 && ` ${mine} `.includes(` ${bare(l.name)} `)));
  return part.length === 1 ? part[0] : undefined;
}

/**
 * A readable name for a newly discovered place. Bare directions become places
 * ("upstairs" -> "Upstairs Room", "outside" -> "Outside the Gilded Wyrm").
 */
export function placeName(raw: string, from?: Location): string {
  return tidyName(shortPlace(raw, from?.name), from);
}

/** The same for anything with a name: capitals, no "to the" before it, no "by the docks" after it. */
export function tidyName(raw: string, from?: Location): string {
  let s = raw.trim().replace(/^(to|into|towards?|inside|onto)\s+/i, "").replace(/[.!]+$/, "");
  const bare = s.toLowerCase().replace(/^the\s+/, "");
  const fromName = from?.name.replace(/^the\s+/i, "the ") ?? "";
  const directions: Record<string, string> = {
    upstairs: "Upstairs Room",
    "up stairs": "Upstairs Room",
    downstairs: "Downstairs Room",
    below: "Lower Level",
    "back room": "Back Room",
    back: "Back Room",
    outside: fromName ? `Outside ${fromName}` : "Outside",
    outdoors: fromName ? `Outside ${fromName}` : "Outside",
    street: "The Street",
    "the street": "The Street",
    roof: fromName ? `Roof of ${fromName}` : "Rooftop",
    rooftop: fromName ? `Roof of ${fromName}` : "Rooftop",
  };
  if (directions[bare]) s = directions[bare];
  // "Guild House at the Eastern Edge of the Markets" is the Guild House.
  s = s.replace(/^(\S+(?:\s+\S+)+?)\s+(?:at|on|near|by|along)\s+the\s+.+$/i, (all, head: string) => (/^(the|an?)\s+\S+$/i.test(head) ? all : head));
  s = titleCase(s);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Characters who live in a world (listed in their homes). */
export function worldCast(characters: Record<ID, Character>, worldId: ID | undefined): Character[] {
  if (!worldId) return [];
  return Object.values(characters).filter((c) => c.homes?.some((h) => h.worldId === worldId));
}

const pick = <T,>(xs: T[]): T | undefined => xs[Math.floor(Math.random() * xs.length)];

/** Where a character is likely to be in a world: one of their haunts, else anywhere in it. */
function initialWhereabouts(c: Character, world: World): ID | undefined {
  const haunts = (c.homes?.find((h) => h.worldId === world.id)?.locationIds ?? []).filter((id) => world.locations.some((l) => l.id === id));
  return pick(haunts) ?? pick(world.locations)?.id;
}

export interface NewStory {
  world?: World;
  locationId?: ID;
  /** Who the player plays. Unset = picked at random from the world's cast. */
  playerId?: ID;
  /** Characters with the player at the start (they join the group). */
  companionIds: ID[];
  scenario?: string;
  /** When it begins (minutes since year 1 on the world's calendar). Unset = the world's present. */
  startTime?: number;
  xpRate?: number;
  /** Unset: the world's usual one. */
  difficulty?: ID;
}

/**
 * Builds a new chat. Every character in the world's cast gets whereabouts
 * once, here; the player and chosen companions start together.
 */
export function buildChat(opts: NewStory, characters: Record<ID, Character>): Chat {
  const { world } = opts;
  const cast = world ? worldCast(characters, world.id) : [];
  const pool = cast.length ? cast : Object.values(characters);
  const companions = opts.companionIds.map((id) => characters[id]).filter(Boolean);
  const player =
    (opts.playerId && characters[opts.playerId]) ||
    pick(pool.filter((c) => !opts.companionIds.includes(c.id))) ||
    pick(pool);
  if (!player) throw new Error("There are no characters to play. Create one first.");

  const whereabouts: Record<ID, ID | undefined> = {};
  if (world) for (const c of cast) whereabouts[c.id] = initialWhereabouts(c, world);

  // Start where the player chose, else where the player character usually is, else the world's start.
  const locationId = opts.locationId || (world ? whereabouts[player.id] : undefined) || world?.startingLocationId || world?.locations[0]?.id;
  const together = [player, ...companions.filter((c) => c.id !== player.id)];
  for (const c of together) whereabouts[c.id] = locationId;

  const now = Date.now();
  return {
    id: newId(),
    title: world ? `${player.name} · ${world.name}` : player.name,
    worldId: world?.id,
    currentLocationId: locationId,
    playerCharacterId: player.id,
    participants: together.map((c) => participantFrom(c, companions.length === 1 ? "always" : "contextual", "group")),
    whereabouts,
    crowd: [],
    scenario: opts.scenario?.trim() || undefined,
    startTime: opts.startTime,
    ...(opts.xpRate && opts.xpRate !== 1 && { xpRate: opts.xpRate }),
    difficulty: opts.difficulty ?? usualDifficulty(rulesOf(world)).id,
    start: { locationId, whereabouts: { ...whereabouts }, group: together.map((c) => c.id) },
    met: [],
    messages: [],
    notes: "",
    createdAt: now,
    updatedAt: now,
  };
}

/** A crowd label's core: no article, no "(at the gate)" note, singular. "The Guards (at gate)" → "guard". */
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/^\s*(the|a|an|one of the|another)\s+/, "")
    .replace(/\b(\w{3,}?)(es|s)\b(?!')/g, (w, stem: string, end: string) => (/(ss|us|is)$/.test(w) ? w : end === "es" && /(ch|sh|x|ss)$/.test(stem) ? stem : stem + (end === "es" ? "e" : "")))
    .replace(/\s+/g, " ")
    .trim();
/** The same name for a figure, whatever its article, case or number. */
export const sameName = (a: string, b: string) => !!norm(a) && norm(a) === norm(b);
/** "The well-dressed merchant" is someone of their own, not the "Merchants" around them; a bare "merchant" may be any of those. */
export const findCrowd = (crowd: CrowdMember[], name: string) => {
  const q = norm(name);
  if (!q) return undefined;
  return crowd.find((m) => norm(m.name) === q) ?? crowd.find((m) => isGroup(m.name) === isGroup(name) && (norm(m.name).includes(q) || q.includes(norm(m.name))));
};

const factWords = (s: string) => new Set((s.toLowerCase().match(/\p{L}{4,}/gu) ?? []).map((w) => w.slice(0, 5)));
/** How much of a fact is already told by another: 0 to 1. */
export function toldBy(fact: string, by: string): number {
  const words = [...factWords(fact)];
  const known = factWords(by);
  return words.length ? words.filter((w) => known.has(w)).length / words.length : 0;
}
/** What a new note about a figure adds: not what is noted about them already, nor what is known of someone else here. */
export function newFacts(crowd: CrowdMember[], name: string, detail: string): string {
  const me = findCrowd(crowd, name);
  const mine = me?.details.join(" ") ?? "";
  const others = crowd.filter((m) => m !== me).flatMap((m) => m.details);
  return detail
    .split(/\s*;\s*/)
    .filter((f) => f && (/^(named|name is|called|goes by)\b/i.test(f) || (toldBy(f, mine) < 0.75 && !(factWords(f).size >= 4 && others.some((d) => toldBy(f, d) >= 0.75)))))
    .join("; ");
}

/** Crowd members at the player's location (crowd from places the player left stays there). */
export const crowdHere = (chat: Chat) => (chat.crowd ?? []).filter((m) => !m.off && (!m.locationId || m.locationId === chat.currentLocationId));

/**
 * Applies location, scene and crowd events to a chat. These describe who is
 * where, so they live on the chat itself rather than being replayed.
 */
export function applySceneEvents(chat: Chat, events: GameEvent[], characters: Record<ID, Character>): Chat {
  let c: Chat = { ...chat, participants: [...chat.participants], whereabouts: { ...(chat.whereabouts ?? {}) }, crowd: [...(chat.crowd ?? [])] };
  const setStatus = (id: ID, status: SceneStatus) => {
    c.participants = c.participants.map((p) => (p.characterId === id ? { ...p, status } : p));
  };

  for (const e of events) {
    if (e.type === "move") {
      const from = c.currentLocationId;
      if (from === e.locationId) continue;
      for (const l of [e.around, e.discovered]) if (l && !(c.places ?? []).some((x) => x.id === l.id)) c.places = [...(c.places ?? []), l];
      c.currentLocationId = e.locationId;
      for (const p of c.participants) {
        // The group travels with the player; everyone else present stays where they were.
        if (p.status === "group") c.whereabouts![p.characterId] = e.locationId;
        else if (p.status === "scene") {
          c.whereabouts![p.characterId] = from;
          setStatus(p.characterId, "away");
        }
        // Someone met before who went on ahead to this place is here when the player arrives.
        else if (p.status === "away" && c.whereabouts![p.characterId] === e.locationId) setStatus(p.characterId, "scene");
      }
    } else if (e.type === "scene") {
      if (e.characterId === c.playerCharacterId) continue;
      const existing = participant(c, e.characterId);
      switch (e.change) {
        case "enter":
          if (existing) {
            if (existing.status === "away") setStatus(e.characterId, "scene");
          } else if (characters[e.characterId]) {
            c.participants.push(participantFrom(characters[e.characterId], "contextual", "scene"));
          }
          c.whereabouts![e.characterId] = c.currentLocationId;
          break;
        case "leave":
          if (e.discovered && !(c.places ?? []).some((l) => l.id === e.discovered!.id)) c.places = [...(c.places ?? []), e.discovered];
          if (existing) setStatus(e.characterId, "away");
          c.whereabouts![e.characterId] = e.locationId;
          break;
        case "join":
          if (existing && existing.status !== "dead") setStatus(e.characterId, "group");
          break;
        case "part":
          if (existing?.status === "group") setStatus(e.characterId, "scene");
          break;
        case "die":
          // Not applied here: death is replayed from the messages (see applyEvent), so it can be undone.
          break;
      }
    } else if (e.type === "monster") {
      if ((c.monsters ?? []).some((i) => i.id === e.instance.id)) continue;
      c.monsters = [...(c.monsters ?? []), e.instance];
      c.participants.push({ ...participantFrom(monsterCharacter(e.instance), "always", "scene"), monster: true });
    } else if (e.type === "place") {
      if (!(c.places ?? []).some((l) => l.id === e.place.id)) c.places = [...(c.places ?? []), e.place];
    } else if (e.type === "hours") {
      c.crowd = c.crowd!.map((m) => {
        if (m.locationId !== e.placeId) return m;
        const hours = m.hours ?? e.was;
        return { ...m, hours, off: hours !== e.now && !e.keep.some((n) => sameName(n, m.name) || m.details.includes(`known before as "${n}"`)) };
      });
    } else if (e.type === "crowd") {
      const near = c.crowd!.filter((m) => !m.locationId || m.locationId === c.currentLocationId);
      let member = e.own ? near.find((m) => sameName(m.name, e.name)) : e.comes === undefined ? findCrowd(c.crowd!, e.name) : (findCrowd(near, e.name) ?? (e.comes ? findCrowd(c.crowd!, e.name) : undefined));
      if (member && e.comes && member.locationId !== c.currentLocationId) {
        const moved = { ...member, locationId: c.currentLocationId };
        c.crowd = c.crowd!.map((m) => (m === member ? moved : m));
        member = moved;
      }
      // Someone of the other half of the day turns up after all.
      if (member?.off && e.change !== "leave") {
        const about = { ...member, off: false };
        c.crowd = c.crowd!.map((m) => (m === member ? about : m));
        member = about;
      }
      if (e.change === "leave") {
        if (member) c.crowd = c.crowd!.filter((m) => m !== member);
      } else if (member) {
        // "add" for someone already here, or a new detail about them.
        // "named Mara": the serving woman now goes by her name (the old label stays as a detail).
        const named = e.detail?.match(/^(?:[Nn]amed|[Nn]ame is|[Cc]alled|[Gg]oes by)\s+(\p{Lu}[\p{L}'-]*(?:\s+\p{Lu}[\p{L}'-]*){0,2})\.?$/u)?.[1] ?? e.as;
        if (named && norm(named) !== norm(member.name)) {
          c.crowd = c.crowd!.map((m) => (m === member ? { ...m, name: named, details: [...m.details, `known before as "${m.name}"`, ...(e.as && e.detail && !m.details.includes(e.detail) ? [e.detail] : [])], ...(e.as && e.tags && { tags: e.tags }) } : m));
        } else if (e.detail && !member.details.includes(e.detail)) {
          c.crowd = c.crowd!.map((m) => (m === member ? { ...m, details: [...m.details, e.detail!] } : m));
        }
      } else {
        c.crowd!.push({ id: newId(), name: e.name, details: e.detail ? [e.detail] : [], tags: e.tags, locationId: c.currentLocationId, createdAt: Date.now() });
      }
    }
  }
  return c;
}

/** Default for Settings.promoteAfter: how often the player deals with a crowd member before they're saved as a character. */
export const PROMOTE_AFTER = 3;
