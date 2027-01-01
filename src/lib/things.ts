/**
 * Objects: the things standing in a place that can be opened, broken, lit or
 * taken, and what lies about loose. A place lists its own (Location.things);
 * what became of them in an adventure is replayed from its messages, like HP,
 * so undoing a message puts the lid back on the chest.
 *
 * Only the world, a first arrival and the story's own words (the narrator's
 * and the characters') make objects. The player's never do: what they add to a
 * scene comes out of their pack.
 */
import { meantPlace } from "./scene";
import type { Ability, CatalogItem, Chat, GameEvent, ID, Item, Location, LootTable, MonsterInstance, Thing, Ware, World } from "../types";
import { extraLoot } from "./enhance";
import { gatheringOf, gathersAt, spotOf } from "./gathering";
import { joined, without } from "./itembars";
import { fitOf, guessFit } from "./body";
import { goingOwners, lessOwners, moreOwners, ownedBy } from "./owners";
import { copyFields, rarityOf } from "./items";
import { RESOURCE, between, containerTable, rollItems, tableFor, words4, worldLoot } from "./loot";
import { carriesThings } from "./monsters";
import { rulesOf } from "./rules";
import { chatPlaces } from "./scene";
import { asLeft } from "./unknown";

export type ThingEvent = Extract<GameEvent, { type: "thing" }>;

/** What's in or on something, or lies on the ground of a place. */
export interface Hold {
  items: Ware[];
  coins: number;
}

/** An object as it stands now. */
export interface ThingNow {
  thing: Thing;
  placeId: ID;
  open: boolean;
  locked: boolean;
  /** A botched try jammed the lock: only a key or force opens it now. */
  jammed: boolean;
  lit: boolean;
  /** Durability left; undefined = can't be broken. */
  left?: number;
  broken: boolean;
  /** Taken along, or gone from the story. */
  gone: boolean;
  state?: string;
  /** What's in it is settled (drawn, or set by hand). */
  filled: boolean;
  /** Goes had at it since it was whole, and when the last one was (lib/gathering.ts). */
  used?: number;
  usedAt?: number;
}

export interface SceneThings {
  things: ThingNow[];
  holds: Record<ID, Hold>;
  /** Places that were given their objects on arrival. */
  furnished: Set<ID>;
}

const GROUND = "ground:";
const BODY = "body:";
/** What lies loose in a place. */
export const groundOf = (placeId: ID | undefined): ID => `${GROUND}${placeId ?? ""}`;
/** What a dead character has on them. */
export const bodyOf = (characterId: ID): ID => `${BODY}${characterId}`;
export const isGround = (hold: ID) => hold.startsWith(GROUND);
/** The character whose body this is, if it's one. */
export const bodyIn = (hold: ID): ID | undefined => (hold.startsWith(BODY) ? hold.slice(BODY.length) : undefined);

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function startOf(thing: Thing, placeId: ID): ThingNow {
  const locked = !!thing.opens && !!thing.lock;
  return {
    thing,
    placeId,
    locked,
    open: !thing.opens || (!!thing.open && !locked),
    jammed: false,
    lit: thing.light === "lit",
    left: thing.durability,
    broken: false,
    gone: false,
    state: thing.state,
    filled: !thing.holds || !!thing.contents,
  };
}

function start(scene: SceneThings, thing: Thing, placeId: ID) {
  if (scene.things.some((t) => t.thing.id === thing.id)) return;
  scene.things.push(startOf(thing, placeId));
  if (thing.holds) scene.holds[thing.id] = { items: (thing.contents ?? []).map((w) => ({ ...w })), coins: thing.contents ? (thing.coins ?? 0) : 0 };
}

export function applyThing(scene: SceneThings, e: GameEvent) {
  if (e.type === "gather" && e.change === "go") {
    const t = scene.things.find((x) => x.thing.id === e.thingId);
    if (t) Object.assign(t, { used: e.used, usedAt: e.at });
    return;
  }
  if (e.type !== "thing") return;
  if (e.change === "add") {
    if (e.arrival) scene.furnished.add(e.placeId);
    if (e.placeId) for (const t of e.things) start(scene, t, e.placeId);
    return;
  }
  if (e.change === "hold") {
    // Broken things hold nothing: what goes in or out of one lies on the floor around it.
    const wreck = scene.things.find((x) => x.thing.id === e.holdId && x.broken);
    const h = (scene.holds[wreck ? groundOf(wreck.placeId) : e.holdId] ??= { items: [], coins: 0 });
    h.coins = Math.max(0, h.coins + (e.coins ?? 0));
    for (const w of e.items) {
      const has = h.items.find((x) => same(x.name, w.name));
      if (has && (has.pieces || w.pieces)) has.pieces = w.quantity < 0 ? without(has, -w.quantity, w.pieces) : joined(has, w.quantity, w.pieces);
      if (has) {
        const owners = w.quantity < 0 ? lessOwners(has.owners, w.owners ?? goingOwners(has, -w.quantity), has.quantity + w.quantity) : moreOwners(has.owners, w.owners);
        if (owners) has.owners = owners;
        else delete has.owners;
        has.quantity += w.quantity;
      } else if (w.quantity > 0) h.items.push({ ...w });
    }
    h.items = h.items.filter((x) => x.quantity > 0);
    const t = e.fill && scene.things.find((x) => x.thing.id === e.holdId);
    if (t) t.filled = true;
    return;
  }
  const t = scene.things.find((x) => x.thing.id === e.thingId);
  if (!t) return;
  if (e.open !== undefined) t.open = e.open;
  if (e.locked !== undefined) t.locked = e.locked;
  if (e.jammed) t.jammed = true;
  if (e.lit !== undefined) t.lit = e.lit;
  if (e.gone !== undefined) t.gone = e.gone;
  if (e.state !== undefined) t.state = e.state || undefined;
  if (e.hurt && t.left !== undefined) t.left = Math.max(0, t.left - e.hurt);
  if (e.broken || t.left === 0) Object.assign(t, { broken: true, open: false, locked: false, lit: false, left: t.left === undefined ? undefined : 0 });
  if (t.broken || (t.gone && e.how !== "taken")) spillOut(scene, t);
}

/** What was in it lies on the floor now. */
function spillOut(scene: SceneThings, t: ThingNow) {
  const h = scene.holds[t.thing.id];
  if (!h || (!h.items.length && !h.coins)) return;
  delete scene.holds[t.thing.id];
  applyThing(scene, { type: "thing", change: "hold", holdId: groundOf(t.placeId), items: h.items, coins: h.coins });
}

/** A place found after this message that its words already named ("Try the textile quarter over there"). */
function foundSince(chat: Chat, m: Chat["messages"][number]): Location | undefined {
  const text = m.swipes[m.activeSwipe]?.content.toLowerCase() ?? "";
  const later = chat.messages.slice(chat.messages.indexOf(m) + 1).flatMap((x) => x.swipes[x.activeSwipe]?.events ?? []);
  return later.flatMap((e) => (e.type === "move" && e.discovered ? [e.discovered] : [])).find((l) => l.name.length > 3 && text.includes(l.name.toLowerCase().replace(/^the\s+/, "")));
}

/** Every object of the adventure as it stands before message `upto` (default: now), and what lies where. */
export function deriveThings(chat: Chat, world: World | undefined, upto = chat.messages.length): SceneThings {
  const scene: SceneThings = { things: [], holds: {}, furnished: new Set() };
  const places = chatPlaces(chat, world);
  for (const l of places) for (const t of l.things ?? []) start(scene, t, l.id);
  for (const m of chat.messages.slice(0, upto)) for (const e of m.swipes[m.activeSwipe]?.events ?? []) {
    // Heard of before its place was on the map: it stands there now.
    const place = e.type === "thing" && e.change === "add" && !e.placeId && e.where ? (meantPlace(places, e.where) ?? foundSince(chat, m)) : undefined;
    applyThing(scene, place ? { ...e, placeId: place.id } as GameEvent : e);
  }
  // Nothing to gather where there shouldn't be any, whatever turned up there before.
  const g = gatheringOf(world);
  if (g.spots.length) scene.things = scene.things.filter((t) => {
    const place = spotOf(t.thing, g) && places.find((l) => l.id === t.placeId);
    return !place || gathersAt(world, places, place);
  });
  return scene;
}

/** What a good search turned up, in the game log. */
export const FOUND = "Found";
export const SEARCHES = /\b(search\w*|track\w* down|hunt\w* for|rummag\w*|look\w* (?:for|through|under|behind|around|among|inside)|comb\w* through|sift\w*|scour\w*|dig\w* (?:through|around)|feel\w* (?:for|around|along)|check\w* (?:for|behind|under|the))\b/i;

/**
 * What a successful search of a place turns up, lying there to be taken. Once
 * for each place, so searching again brings nothing, unless a quest wants
 * something from here (`sought`).
 */
export function turnsUp(a: { chat: Chat; place: Location | undefined; events: GameEvent[]; done: string; catalog: CatalogItem[]; level: number; sought: boolean; world?: World; /** What the game has them find instead, when it helps. */ help?: () => Ware | undefined }): GameEvent[] {
  const { chat, place, events } = a;
  const you = chat.playerCharacterId;
  if (!place || !SEARCHES.test(a.done) || events.some((e) => e.type === "move" || (e.type === "item" && e.delta > 0) || (e.type === "thing" && e.change === "hold"))) return [];
  if (!events.some((e) => e.type === "roll" && e.actorId === you && /^(Perception|Investigation)\b.* vs DC \d+: success/.test(e.label))) return [];
  const ground = groundOf(place.id);
  if (!a.sought && chat.messages.some((m) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "thing" && e.change === "hold" && e.holdId === ground && e.reason === FOUND))) return [];
  const help = a.help?.();
  const items = help ? [help] : asLeft(drawItems({ catalog: a.catalog, level: a.level, about: `${place.name} ${place.description} ${a.done}`, count: a.sought ? 2 : 1, luck: 1.2 }), a.world);
  const coins = items.length ? 0 : 2 + Math.floor(Math.random() * 4) * a.level;
  return [{ type: "thing", change: "hold", holdId: ground, items, ...(coins && { coins }), reason: FOUND }];
}

/** The objects still in a place. */
export const thingsAt = (scene: SceneThings, placeId: ID | undefined) => scene.things.filter((t) => t.placeId === placeId && !t.gone);

/** The dead who fell in this place, by character id (creatures leave their things on the ground instead). */
export function bodiesAt(chat: Chat, placeId: ID | undefined, isDead: (id: ID) => boolean): ID[] {
  const fell = new Map<ID, ID | undefined>();
  for (const m of chat.messages) for (const e of m.swipes[m.activeSwipe]?.events ?? []) if (e.type === "scene" && e.change === "die") fell.set(e.characterId, e.locationId);
  return chat.participants.filter((p) => !p.monster && p.characterId !== chat.playerCharacterId && !!placeId && fell.get(p.characterId) === placeId && isDead(p.characterId)).map((p) => p.characterId);
}

/** The short words an object's state is told in: "locked", "lit", "2/3". */
export function stateWords(t: ThingNow): string[] {
  const out: string[] = [];
  if (t.broken) out.push("Broken");
  else {
    if (t.thing.opens) out.push(t.locked ? (t.jammed ? "Lock jammed" : "Locked") : t.open ? "Open" : "Closed");
    if (t.thing.light) out.push(t.lit ? "Lit" : "Unlit");
  }
  if (t.state) out.push(t.state);
  return out;
}

const DEEDS = ["open", "search", "close", "pick", "break", "light", "douse", "take"] as const;
/** What can be done with an object. "search" looks through something that's open already. */
export type Deed = (typeof DEEDS)[number];

/** What can be done with it as it stands. */
export function deedsFor(t: ThingNow): Deed[] {
  const x = t.thing;
  const out: Deed[] = [];
  if (t.gone || t.broken) return out;
  if (t.open && x.holds) out.push("search");
  if (!t.open) out.push("open");
  if (t.locked && !t.jammed) out.push("pick");
  if (t.open && x.opens) out.push("close");
  if (x.light) out.push(t.lit ? "douse" : "light");
  if (x.takes) out.push("take");
  if (x.durability) out.push("break");
  return out;
}

/** How hard a blow has to be to tell on it: sturdier things have more durability and turn more blows. */
export const breakDc = (x: Thing) => Math.min(18, 8 + (x.durability ?? 1));

/** The roll a deed takes, if any. */
export function deedRoll(x: Thing, deed: Deed): { ability: Ability; label: string; dc: number } | undefined {
  if (deed === "pick") return { ability: "dex", label: `Pick the lock of the ${x.name}`, dc: x.lock ?? 12 };
  if (deed === "break") return { ability: "str", label: `Break the ${x.name}`, dc: breakDc(x) };
  return undefined;
}

/** "the Iron Chest", but "Mira's Trunk". */
export const theThing = (name: string) => (/^(the|a|an)\s|['’]s\b/i.test(name) ? name : `the ${name}`);

/** The game-log line for a deed. */
export function deedText(who: string, t: Thing, deed: Deed, weapon?: string): string {
  const it = theThing(t.name);
  switch (deed) {
    case "open":
      return `${who} opens ${it}.`;
    case "search":
      return `${who} looks through ${it}.`;
    case "close":
      return `${who} closes ${it}.`;
    case "pick":
      return `${who} works at the lock of ${it}.`;
    case "break":
      return `${who} tries to break ${it}${weapon ? ` with the ${weapon}` : ""}.`;
    case "light":
      return `${who} lights ${it}.`;
    case "douse":
      return `${who} puts out ${it}.`;
    case "take":
      return `${who} takes ${it}.`;
  }
}

// ---------------------------------------------------------------------------
// Finding what's meant
// ---------------------------------------------------------------------------

const PLAIN = new Set("the a an of in on at to with and his her their my your some old small large big".split(" "));
export const wordsOf = (s: string) => (s.toLowerCase().match(/[a-z']+/g) ?? []).filter((w) => w.length > 2 && !PLAIN.has(w)).map((w) => w.replace(/(?<!s)s$/, ""));

/** The one of these a name in the story means: by its whole name, else by its last word ("the chest"), when only one fits. */
export function named<T>(list: T[], name: string, nameOf: (x: T) => string): T | undefined {
  const exact = list.find((x) => same(nameOf(x), name.replace(/^(the|a|an)\s+/i, "")));
  if (exact) return exact;
  const want = wordsOf(name);
  if (!want.length) return undefined;
  const all = list.filter((x) => {
    const have = wordsOf(nameOf(x));
    return want.every((w) => have.includes(w)) || (have.length > 0 && have.every((w) => want.includes(w)));
  });
  if (all.length) return all.length === 1 ? all[0] : undefined;
  const last = list.filter((x) => wordsOf(nameOf(x)).slice(-1)[0] === want[want.length - 1]);
  return last.length === 1 ? last[0] : undefined;
}

/** Something by this name to be picked up here: loose on the ground, in something open, or an object that can be carried off. */
export function findHere(scene: SceneThings, placeId: ID | undefined, name: string): { hold: ID; item: Ware } | { thing: ThingNow } | undefined {
  const here = thingsAt(scene, placeId);
  const holds = [groundOf(placeId), ...here.filter((t) => t.open && t.thing.holds).map((t) => t.thing.id)];
  const found = named(holds.flatMap((hold) => (scene.holds[hold]?.items ?? []).map((item) => ({ hold, item }))), name, (x) => x.item.name);
  if (found) return found;
  const thing = named(here.filter((t) => t.thing.takes && !t.broken), name, (t) => t.thing.name);
  return thing && { thing };
}

const CLOTHES = /^(?:(?:the|a|an|some|all|her|his|their|its|my|your|pile|set|of|own|both|other|spare|folded|discarded|fallen|scattered|new|fresh|clean|rest)\s+)*(?:clothes|clothing|garments?|outfits?|attire|apparel|wardrobe)$/i;
const ALL_OF_IT = /^(?:(?:the|some|all|her|his|their|its|my|your|pile|of|own|both|other|discarded|fallen|scattered|rest)\s+)*(?:things|items|belongings|possessions|stuff|gear|effects|equipment)$/i;
/** Said of clothes in general, none in particular. */
export const isClothes = (said: string) => CLOTHES.test(said.trim());
/** "The clothes", "her things": what lies loose here that the words mean without naming it. Theirs, if some of it is. */
export function looseMeant(scene: SceneThings, placeId: ID | undefined, said: string, who: ID): { hold: ID; item: Ware }[] {
  const hold = groundOf(placeId);
  const loose = (scene.holds[hold]?.items ?? []).map((item) => ({ hold, item }));
  const fit = guessFit(said, "misc");
  const all = ALL_OF_IT.test(said.trim()) ? loose : isClothes(said) ? loose.filter((x) => x.item.kind === "armor") : fit ? loose.filter((x) => x.item.kind === "armor" && fitOf(x.item) === fit) : [];
  const theirs = all.filter((x) => ownedBy(x.item, who));
  const meant = theirs.length ? theirs : all;
  // "A cloak" is one of them: only where there's no telling apart.
  return fit && !isClothes(said) && meant.length > 1 ? [] : meant;
}

const PICKS = /(?<!\b(?:you|not|never|didn't|don't|(?:refus|declin|want|ask|tell|told|need|hesitat|hop|plan|try|tri|fail|unable|order|expect|wait)\w*\s(?:\w+\s)?to)\s(?:\w+\s)?)\b(?:pick(?:s|ed|ing)?|gather(?:s|ed|ing)?|collect(?:s|ed|ing)?|retriev(?:es|ed|ing)|snatch(?:es|ed|ing)?|scoop(?:s|ed|ing)?|grab(?:s|bed|bing)?|tak(?:es|ing)|took|recover(?:s|ed|ing)?|reclaim(?:s|ed|ing)?)\b([^.!?;"]{0,70})/giu;
const DRESSES = /(?<!\b(?:you|not|never|didn't|don't|(?:refus|declin|want|ask|tell|told|need|hesitat|hop|plan|try|tri|fail|unable|order|expect|wait)\w*\s(?:\w+\s)?to)\s(?:\w+\s)?)\b(?:(?:put(?:s|ting)?|pull(?:s|ed|ing)?|slip(?:s|ped|ping)?|throw(?:s|ing)?|tug(?:s|ged|ging)?)\b[^.!?;"]{0,40}?\b(?:on|into|over (?:her|his|their|its) (?:head|shoulders))|(?:chang|step|climb|shrug|wriggl|struggl)\w* into|wrap(?:s|ped|ping)?\b[^.!?;"]{0,30}? around (?:her|him|them|it)sel\w+|(?:gets?|got|getting) dressed|dress(?:es|ed|ing) (?:her|him|them|it)sel\w+|dresses|dons?|donn(?:ed|ing))\b[^.!?;"]{0,50}/iu;
const GENERAL = /\b(?:clothes|clothing|garments?|outfits?|attire|apparel)\b/i;
const BELONGINGS = /\b(?:things|belongings|possessions)\b/i;
/**
 * What someone's own doings pick up of what lies loose here: by name, or "her
 * clothes", "them". And whether they put on what is theirs as well.
 */
export function picksUp(scene: SceneThings, placeId: ID | undefined, done: string, who: ID, others: string[] = []): { items: Ware[]; dresses: boolean } {
  // "Lyra watches as Mira gathers her clothes": that is Mira's doing.
  const own = (at: number) => {
    const before = done.slice(0, at).split(/[.!?;]/).pop()!.replace(/\b(?:where|that|which|what)\s+\p{L}+/giu, "");
    return !others.some((n) => new RegExp(`(?<![\\p{L}])${n.replace(/[^\p{L} '-]/gu, ".")}(?![\\p{L}'’])`, "iu").test(before));
  };
  const loose = scene.holds[groundOf(placeId)]?.items ?? [];
  const items = new Set<Ware>();
  for (const m of done.matchAll(PICKS)) {
    if (!own(m.index)) continue;
    const after = m[1];
    // "Gathers the robe from where the staff lies": only the robe.
    const what = after.replace(/\b(?:from|where|while|without|with|before|as)\b.*$/i, "");
    const named = loose.filter((i) => wordsOf(i.name).length > 0 && new RegExp(`(?<![\\p{L}])${wordsOf(i.name).slice(-1)[0]}(?![\\p{L}])`, "iu").test(what));
    const general = GENERAL.test(what) ? looseMeant(scene, placeId, "the clothes", who) : BELONGINGS.test(what) ? looseMeant(scene, placeId, "the things", who) : /^\s*(?:up\s+)?(?:it|them|both)\b/i.test(what) ? looseMeant(scene, placeId, "the things", who).filter((x) => ownedBy(x.item, who)) : [];
    for (const i of general.length ? general.map((x) => x.item) : named.length > 1 ? named.filter((i) => ownedBy(i, who) || wordsOf(i.name).every((w) => what.toLowerCase().includes(w))) : named) items.add(i);
  }
  const worn = DRESSES.exec(done);
  const on = worn && own(worn.index) ? worn[0] : undefined;
  // "Slips into the crowd" is no clothing.
  const clothing = !!on && (!/\binto\b/i.test(on) || GENERAL.test(on) || /\binto (?:it|them)\b/i.test(on) || [...items].some((i) => on.toLowerCase().includes(wordsOf(i.name).slice(-1)[0] ?? "?")));
  return { items: [...items], dresses: clothing && !/\b(?:cloak|boots|gloves|hat)\b/i.test(on) };
}

/** Where loose coins can be had here. */
export const coinsHere = (scene: SceneThings, placeId: ID | undefined): ID | undefined =>
  [groundOf(placeId), ...thingsAt(scene, placeId).filter((t) => t.open && t.thing.holds).map((t) => t.thing.id)].find((h) => (scene.holds[h]?.coins ?? 0) > 0);

const LEFT = /\b(drop\w*|toss\w*|thr(?:ow|ew)\w*|(?:set|put|puts|sets|la(?:y|ys|id)|lies) (?:it |them )?(?:down|aside|on|in|into|inside|back)|put|left behind|leaves? behind|discard\w*|falls?|fell|let go|flung|flings?|stow\w*|stash\w*|places?d?|deposit\w*|sheds?)\b/i;
const SPENT = /\b(destroy\w*|shatter\w*|torn|tear\w*|burn\w*|broken?|crush\w*|smash\w*|giv\w*|gave|hand(?:s|ed)?|sold|sell\w*|paid|pay\w*|dr[aiu]nk\w*|used?|eat\w*|ate|stolen|steal\w*|take[ns]?|consum\w*)\b/i;
/** Whether something lost, by how it was lost, is still lying there. */
export const isLeft = (how: string) => LEFT.test(how) && !SPENT.test(how);

// ---------------------------------------------------------------------------
// Loot
// ---------------------------------------------------------------------------

const rand = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));
/** The level from which a rarity turns up in loot at all. */
export const FROM_LEVEL = { common: 1, uncommon: 1, rare: 2, very_rare: 6, legendary: 12, artifact: 17 } as const;

/**
 * Things drawn from the world's catalog: common ones often, rarer ones more
 * as the level rises, and those that suit what they're found in or on first.
 * `suits`: only what shares a word with it (a wolf carries no sword, but may leave a wolf pelt).
 */
export function drawItems({ catalog, level, about, count, luck = 1 }: { catalog: CatalogItem[]; level: number; about: string; count: number; luck?: number }): Ware[] {
  const near = words4(about);
  const pool = catalog
    .filter((i) => i.kind !== "quest" && level >= FROM_LEVEL[i.rarity])
    .map((i) => {
      const echoes = [...words4(`${i.name} ${i.description}`)].some((w) => near.has(w));
      const fine = i.rarity === "common" ? 1 : (0.5 + level / 10) * luck;
      return { i, w: rarityOf(i.rarity).weight * fine * (echoes ? 3 : 1) };
    })
    .filter((p) => p.w > 0);
  const out: Ware[] = [];
  while (out.length < count && pool.length) {
    let r = Math.random() * pool.reduce((s, p) => s + p.w, 0);
    const k = pool.findIndex((p) => (r -= p.w) <= 0);
    const { i } = pool.splice(k < 0 ? pool.length - 1 : k, 1)[0];
    out.push({ ...copyFields(i), quantity: i.kind === "consumable" ? rand(1, 2) : 1 });
  }
  return out;
}

/** Coins grow with the level of whoever finds them, or had them. */
const richer = (level: number) => (1 + level) / 2;

const asFound = (i: CatalogItem) => (i.kind === "consumable" ? rand(1, 2) : 1);

/** What's in something nobody has looked into yet, by the world's loot tables. */
export function drawContents(thing: Thing, place: Location | undefined, catalog: CatalogItem[], level: number, world?: Pick<World, "loot" | "rules">, luck = 1): Hold {
  const table = containerTable(thing, worldLoot(world).tables);
  if (!table) return { items: [], coins: 0 };
  const about = `${thing.name} ${thing.text} ${place?.name ?? ""} ${place?.description ?? ""}`;
  return { items: asLeft(rollItems(table, catalog, about, { rules: rulesOf(world), luck, many: asFound }), world), coins: Math.round(between(table.coins) * richer(level) * luck) };
}

/** What a slain creature leaves on the ground: what it still carried, what its body leaves, and what its loot table adds. */
export function drawSpoils(m: MonsterInstance, place: Location | undefined, catalog: CatalogItem[], world?: Pick<World, "loot" | "rules" | "crafting">, left: { items: Item[]; coins: number } = { items: [], coins: 0 }, luck = 1): Hold {
  const s = m.sheet;
  luck *= extraLoot(m, rulesOf(world));
  const table = tableFor("creature", `${s.name}, ${s.type}`, worldLoot(world).tables, s.threat ?? "standard");
  const ware = (i: Item): Ware => ({ ...wareFields(i), quantity: i.quantity });
  // Its own hide is no riddle; what it had on it may be.
  const own = [...(m.remains ?? []).map(ware), ...left.items.filter((i) => i.quantity > 0).flatMap((i) => {
    const [it] = asLeft([ware(i)], world, true);
    // What it fought with was there for all to see. Whether something is wrong with it wasn't.
    return [i.fitted !== undefined && it.veiled === "all" ? { ...it, veiled: "curse" as const } : it];
  })];
  if (!table) return { items: own, coins: left.coins };
  // An animal has no purse, and leaves only what's of itself.
  const carries = carriesThings(s);
  const had = new Set([...(s.carries ?? []).map((x) => x.itemId)]);
  // Nor does anything leave the hide of something else, unless its table asks for such things.
  const more = catalog.filter((i) => !had.has(i.id) && (!!table.from?.length || !i.tags?.includes(RESOURCE)));
  const about = `${s.name} ${s.type} ${carries ? `${s.description} ${place?.name ?? ""}` : ""}`;
  const roll = (from: LootTable) => rollItems(from, more, about, { suits: !carries, rules: rulesOf(world), luck, many: asFound });
  let found = roll(table);
  // One with a name for itself never leaves nothing.
  if (m.title && luck > 0 && !own.length && !found.length) {
    found = roll({ ...table, rows: table.rows.map((r) => ({ ...r, chance: 100, items: [Math.max(1, r.items[0]), Math.max(1, r.items[1])] as [number, number] })) }).slice(0, 1);
    const body = !found.length && (s.carries ?? []).map((x) => catalog.find((i) => i.id === x.itemId)).find((i) => !!i);
    if (body) found = [{ ...copyFields(body), quantity: 1 }];
  }
  return { items: [...own, ...asLeft(found, world)], coins: left.coins + (carries ? Math.round(between(table.coins) * richer(s.level) * luck) : 0) };
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** "Rope, 2 Healing Draughts and 12 coins"; "nothing" for nothing. */
export function holdText(h: { items: { name: string; quantity: number }[]; coins?: number }): string {
  const parts = h.items.map((i) => (Math.abs(i.quantity) > 1 ? `${Math.abs(i.quantity)} × ${i.name}` : i.name));
  const coins = Math.abs(h.coins ?? 0);
  if (coins) parts.push(`${coins} coin${coins === 1 ? "" : "s"}`);
  return parts.length ? (parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`) : "nothing";
}

/** The same for the storyteller, who has to know that Terra's Whisper is a scroll. */
const toldText = (h: Hold) => {
  const brief = (i: Hold["items"][number]) => (i.veiled === "all" ? "" : (i.description ?? "").split(/(?<=[.!?])\s/)[0].split(/\s+/).slice(0, 9).join(" ").replace(/[.,;:]+$/, ""));
  return holdText({ ...h, items: h.items.map((i, n) => ({ ...i, name: n < 6 && brief(i) ? `${i.name} (${brief(i)})` : i.name })) });
};

export function describeThing(e: ThingEvent): string {
  if (e.change === "add" && e.where) return `Heard of: ${e.things.map((t) => t.name).join(", ")} (${e.where})`;
  if (e.change === "add") return e.arrival || e.still ? "" : `${e.things.map((t) => t.name).join(", ")} ${e.things.length === 1 ? "is" : "are"} here`;
  if (e.change === "hold") return e.reason ? `${e.reason}: ${holdText(e)}` : "";
  const it = e.name;
  if (e.broken) return `${it} is broken${e.spill ? `. On the floor now: ${e.spill}` : ""}`;
  if (e.hurt) return `${it} loses ${e.hurt} durability (${e.left} left)`;
  if (e.gone) return e.how === "taken" ? "" : `${it} is gone`;
  if (e.jammed) return `${it}: the lock is jammed`;
  if (e.locked === false) return `${it} is unlocked${e.how ? ` with the ${e.how}` : ""}${e.open ? " and open" : ""}`;
  if (e.open !== undefined) return `${it} is ${e.open ? "open" : "closed"}`;
  if (e.lit !== undefined) return `${it} is ${e.lit ? "lit" : "out"}`;
  if (e.state !== undefined) return e.state ? `${it}: ${e.state.toLowerCase()}` : "";
  return "";
}

/** What stands and lies here, for the story: the storyteller keeps to it. */
export function thingBriefing(scene: SceneThings, placeId: ID | undefined, also: (t: ThingNow) => string = () => ""): string {
  const here = thingsAt(scene, placeId);
  const lines = here.slice(0, 12).map((t) => {
    const state = [...stateWords(t).map((w) => w.toLowerCase()), !t.broken && t.left !== undefined && t.left < (t.thing.durability ?? 0) ? "damaged" : ""].filter(Boolean).join(", ");
    const inside = !t.thing.holds || t.broken ? "" : !t.open ? " Nobody knows yet what's inside: don't say." : t.filled ? ` It holds ${toldText(scene.holds[t.thing.id] ?? { items: [] })}. Nothing else of worth is in it.` : " Nobody has looked through it yet.";
    const more = also(t);
    return `- ${t.thing.name}${state ? ` (${state})` : ""}${t.thing.text ? `: ${t.thing.text.replace(/\.?$/, ".")}` : more ? "." : ""}${inside}${more && ` ${more}`}`;
  });
  const loose = scene.holds[groundOf(placeId)];
  if (loose && (loose.items.length || loose.coins)) lines.push(`- Lying about: ${holdText(loose)}.`);
  return lines.join("\n");
}

/** The fields an item keeps when it changes hands. */
export const wareFields = ({ id: _i, quantity: _q, equipped: _e, at: _a, own: _o, yes: _y, fitted: _f, ...rest }: Partial<Item> & { own?: boolean }) => rest as Omit<Item, "id" | "quantity">;
