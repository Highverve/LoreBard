/**
 * Forks: a new adventure that starts as a copy of another up to one message.
 *
 * HP, items, quests and the clock are replayed from the messages, so cutting
 * the messages is enough for them. Who is where is kept on the chat as it is
 * now, so when anyone moved, came or went after the message, that part is
 * played again from the start up to it.
 */
import type { Character, Chat, GameEvent, ID, Message, World } from "../types";
import { newId } from "./defaults";
import { isMonsterCharacter } from "./monsters";
import { applySceneEvents, chatPlaces, findCrowd, isGone, withGone, withoutGone } from "./scene";

const textOf = (m: Message) => m.swipes[m.activeSwipe]?.content ?? "";
const eventsOf = (m: Message): GameEvent[] => m.swipes[m.activeSwipe]?.events ?? [];
/** Events that change the chat itself rather than being replayed (see applySceneEvents). */
const changesScene = (e: GameEvent) => e.type === "move" || e.type === "scene" || e.type === "crowd" || e.type === "hours" || e.type === "monster" || e.type === "place";

/** Game lines that record a change made to the chat directly. */
const GONE = /^(.+) (?:is gone|slips away)\.$/;
const PROMOTED = /^(.+) is (.+), and is now a saved character of /;

/** How the adventure stood before its first message. Adventures from before this was kept get their best guess. */
function startOf(chat: Chat, characters: Record<ID, Character>, world?: World): NonNullable<Chat["start"]> {
  if (chat.start) return chat.start;
  // Whoever first shows up by entering (or was made into a character along the way) wasn't there at the start.
  const first = new Map<ID, string>();
  for (const m of chat.messages) for (const s of m.swipes) for (const e of s.events ?? []) if (e.type === "scene" && !first.has(e.characterId)) first.set(e.characterId, e.change);
  const group = chat.participants
    .filter((p) => !p.monster && (p.characterId === chat.playerCharacterId || (first.get(p.characterId) !== "enter" && (characters[p.characterId]?.createdAt ?? 0) <= chat.createdAt)))
    .map((p) => p.characterId);
  let locationId = chat.currentLocationId;
  if (chat.messages.some((m) => eventsOf(m).some((e) => e.type === "move"))) {
    // The narrator was asked to open the story at a place, by name.
    const opening = chat.messages.find((m) => m.instruction?.startsWith("Open the story at "))?.instruction ?? "";
    const named = chatPlaces(chat, world)
      .filter((l) => l.name && opening.startsWith(`Open the story at ${l.name}`))
      .sort((a, b) => b.name.length - a.name.length)[0];
    locationId = named?.id ?? world?.startingLocationId ?? locationId;
  }
  return { locationId, whereabouts: chat.whereabouts ?? {}, group };
}

/** The chat's scene (where everyone is, the crowd, creatures, places found) as it was after `kept`, its first messages. */
function sceneAt(chat: Chat, kept: Message[], characters: Record<ID, Character>, world?: World): Chat {
  const start = startOf(chat, characters, world);
  const known = new Map(chat.participants.map((p) => [p.characterId, p]));
  let c: Chat = {
    ...chat,
    currentLocationId: start.locationId,
    whereabouts: { ...start.whereabouts },
    participants: start.group.flatMap((id) => {
      const p = known.get(id);
      return p ? [{ ...p, status: "group" as const, borrowedFrom: undefined }] : [];
    }),
    crowd: [],
    monsters: [],
    places: [],
    gone: [],
  };
  for (const id of start.group) c.whereabouts![id] = start.locationId;

  for (const m of kept) {
    // Speaks without having entered: a background figure since made into a character. They're here from now on.
    // A creature whose coming was taken back isn't.
    if (m.role === "character" && m.characterId && !c.participants.some((p) => p.characterId === m.characterId) && characters[m.characterId] && !isMonsterCharacter(characters[m.characterId]))
      c = applySceneEvents(c, [{ type: "scene", change: "enter", characterId: m.characterId }], characters);
    c = applySceneEvents(c, eventsOf(m), characters);
    if (m.role !== "system") continue;
    for (const e of eventsOf(m)) if (e.type === "monster") c = withoutGone(c, e.instance.sheet.name);
    const gone = textOf(m).match(GONE)?.[1];
    if (gone) {
      c = withGone(c, gone);
      const ids = new Set((c.monsters ?? []).filter((i) => i.name === gone).map((i) => i.id));
      c.participants = c.participants.map((p) => (p.monster && ids.has(p.characterId) ? { ...p, status: "away" } : p));
    }
  }

  // Sent away without a line in the story: no telling when, so they stay gone.
  const said = chat.messages.map((m) => (m.role === "system" ? textOf(m).match(GONE)?.[1] : undefined)).filter((x): x is string => !!x);
  for (const g of chat.gone ?? []) if (!isGone({ ...chat, gone: said }, g)) c = withGone(c, g);

  // Background figures who are characters by now aren't also figures.
  for (const m of chat.messages) {
    const [, label, name] = (m.role === "system" && textOf(m).match(PROMOTED)) || [];
    if (!label || !c.participants.some((p) => characters[p.characterId]?.name === name)) continue;
    const figure = findCrowd(c.crowd ?? [], label);
    if (figure) c.crowd = c.crowd!.filter((x) => x !== figure);
  }
  // The same figures, creatures and places keep their ids and pictures.
  c.crowd = c.crowd!.map((x) => {
    const now = findCrowd(chat.crowd ?? [], x.name);
    const spoke = kept.find((m) => m.crowdId && m.speakerName && findCrowd([x], m.speakerName));
    return { ...x, id: spoke?.crowdId ?? now?.id ?? x.id, portrait: now?.portrait };
  });
  c.monsters = c.monsters!.map((i) => chat.monsters?.find((x) => x.id === i.id) ?? i);
  c.places = c.places!.filter((l) => !world?.locations.some((x) => x.id === l.id)).map((l) => chat.places?.find((x) => x.id === l.id) ?? l);
  c.participants = c.participants.map((p) => {
    const was = known.get(p.characterId);
    return was ? { ...p, turnMode: was.turnMode, state: was.state } : p;
  });
  return c;
}

/** The chat with its scene as it stood at one of its messages, for looking back at that moment. */
export function sceneAtMessage(chat: Chat, at: number, characters: Record<ID, Character>, world?: World): Chat {
  const messages = chat.messages.slice(0, at + 1);
  // Nobody came or went since: the scene is as it is now, changes made by hand included.
  const scene = chat.messages.slice(at + 1).some((m) => eventsOf(m).some(changesScene)) ? sceneAt(chat, messages, characters, world) : chat;
  return { ...scene, messages };
}

const scenesIn = (c: Chat) => JSON.stringify(c.messages.flatMap((m) => eventsOf(m).filter(changesScene)));

/**
 * The adventure after its messages changed (one deleted, another version of it
 * shown): what the old ones did to where everyone is gets undone. The scene is
 * played through both ways, and only what differs is touched, so changes made
 * by hand stay.
 */
export function resettle(was: Chat, now: Chat, characters: Record<ID, Character>, world?: World): Chat {
  if (scenesIn(was) === scenesIn(now)) return now;
  const start = startOf(was, characters, world);
  const a = sceneAt({ ...was, start }, was.messages, characters, world);
  // Someone made into a character stays one, also when the line that says so is taken out: no double of them comes back.
  const made = was.messages.filter((m) => m.role === "system" && PROMOTED.test(textOf(m)) && !now.messages.some((x) => x.id === m.id));
  const b = sceneAt({ ...now, start, messages: [...now.messages, ...made] }, now.messages, characters, world);
  const c: Chat = { ...now, whereabouts: { ...now.whereabouts } };
  if (a.currentLocationId === c.currentLocationId) c.currentLocationId = b.currentLocationId;

  const added = <T extends { id: ID }>(from: T[] | undefined, other: T[] | undefined) => (from ?? []).filter((x) => !(other ?? []).some((y) => y.id === x.id));
  const places = new Set(added(a.places, b.places).map((l) => l.id));
  c.places = [...(c.places ?? []).filter((l) => !places.has(l.id) || l.id === c.currentLocationId), ...added(added(b.places, a.places), c.places)];
  const beasts = new Set(added(a.monsters, b.monsters).map((i) => i.id));
  c.monsters = [...(c.monsters ?? []).filter((i) => !beasts.has(i.id)), ...added(added(b.monsters, a.monsters), c.monsters)];

  const one = (x: Chat, id: ID) => x.participants.find((p) => p.characterId === id);
  c.participants = c.participants.flatMap((p) => {
    const [before, after] = [one(a, p.characterId), one(b, p.characterId)];
    if (before && !after && p.characterId !== c.playerCharacterId) return [];
    return before && after && before.status === p.status && after.status !== p.status ? [{ ...p, status: after.status }] : [p];
  });
  c.participants.push(...b.participants.filter((p) => !one(a, p.characterId) && !one(c, p.characterId)));
  for (const id of new Set([...Object.keys(a.whereabouts ?? {}), ...Object.keys(b.whereabouts ?? {})]))
    if (a.whereabouts?.[id] === c.whereabouts![id]) c.whereabouts![id] = b.whereabouts?.[id];

  const figure = (x: Chat, m: { name: string; locationId?: ID }) => x.crowd!.find((y) => y.name === m.name && y.locationId === m.locationId) ?? x.crowd!.find((y) => y.name === m.name);
  c.crowd = (c.crowd ?? []).flatMap((m) => {
    const [before, after] = [figure(a, m), figure(b, m)];
    if (before && !after) return [];
    if (!before || !after) return [m];
    return [{ ...m, ...(before.locationId === m.locationId && { locationId: after.locationId }), ...(before.details.join("|") === m.details.join("|") && { details: after.details }), ...(before.off === m.off && { off: after.off, hours: after.hours }) }];
  });
  // Someone since made into a character isn't a figure again.
  for (const m of b.crowd!) if (!figure(a, m) && !figure(c, m)) c.crowd.push(m);
  return c;
}

/** "Fork 2: Ilarya…", or "Fork 2.1: Ilarya…" for a fork of that one: the next free number under its adventure. */
function forkTitle(chat: Chat, siblings: { title: string }[]): string {
  const [, own, rest] = chat.title.match(/^Fork ([\d.]+): (.*)$/s) ?? [];
  const under = own ? `${own}.` : "";
  const used = siblings.map((c) => {
    const n = c.title.match(/^Fork ([\d.]+): /)?.[1];
    return n?.startsWith(under) ? parseInt(n.slice(under.length), 10) || 0 : 0;
  });
  return `Fork ${under}${Math.max(0, ...used) + 1}: ${rest ?? chat.title}`;
}

/** A copy of the adventure up to and including a message, as a fork of it. Null if the message isn't there. */
export function buildFork(chat: Chat, messageId: ID, o: { characters: Record<ID, Character>; world?: World; siblings: { title: string }[] }): Chat | null {
  const at = chat.messages.findIndex((m) => m.id === messageId);
  if (at < 0) return null;
  const kept = chat.messages.slice(0, at + 1);
  const later = chat.messages.slice(at + 1);

  const moved = later.some(
    (m) => m.swipes.some((s) => s.events?.some(changesScene)) || (m.role === "system" && (GONE.test(textOf(m)) || PROMOTED.test(textOf(m)))),
  );
  let c: Chat = moved ? sceneAt(chat, kept, o.characters, o.world) : { ...chat };

  // Who was being played then: their last line up to here (only if there are later ones; else it's who you play now).
  if (later.some((m) => m.role === "user")) {
    const player = [...kept].reverse().find((m) => m.role === "user" && m.characterId)?.characterId;
    if (player && player !== c.playerCharacterId && c.participants.some((p) => p.characterId === player))
      c = { ...c, playerCharacterId: player, participants: c.participants.map((p) => (p.characterId === player ? { ...p, status: "group", borrowedFrom: undefined } : p)) };
  }

  // Memories the DM wrote from the messages kept. Older ones don't say which, but they were written before the next message.
  const place = new Map(chat.messages.map((m, i) => [m.id, i]));
  const until = later[0]?.createdAt ?? Infinity;
  const memories = (chat.memories ?? []).filter((m) => {
    const upto = m.upto === undefined ? undefined : place.get(m.upto);
    return upto === undefined ? m.createdAt < until : upto <= at;
  });
  const mark = chat.memoriesUpto ? (place.get(chat.memoriesUpto) ?? -1) : -1;

  // Messages get ids of their own, so work on one adventure never shows in the other.
  const ids = new Map(kept.map((m) => [m.id, newId()]));
  // Days told by then come along; one the fork cuts into is told anew.
  const chronicle = (chat.chronicle ?? []).flatMap((d) => (ids.has(d.first) && ids.has(d.last) ? [{ ...d, id: newId(), first: ids.get(d.first)!, last: ids.get(d.last)! }] : []));
  const now = Date.now();
  return {
    ...c,
    id: newId(),
    title: forkTitle(chat, o.siblings),
    forkOf: chat.id,
    weatherSeed: chat.weatherSeed ?? chat.id,
    messages: kept.map((m) => ({ ...m, id: ids.get(m.id)! })),
    memories: memories.map((m) => ({ ...m, id: newId(), upto: m.upto && ids.get(m.upto) })),
    chronicle,
    chronicleToday: undefined,
    // Past the fork, the DM reads on from the last passage it had written memories from.
    memoriesUpto: mark < 0 ? undefined : ids.get(chat.messages[Math.min(mark, at)].id),
    createdAt: now,
    updatedAt: now,
  };
}
