/**
 * What you know of the people and creatures you meet. At first sight you roll
 * to make them out: how it goes decides what their card shows, and whether you
 * learn their name. Until then they go by what anyone can see ("Human woman",
 * "Scarred beast"), for you and for the writer alike. What you know only
 * grows. Nothing is kept per character: the looks are events in the adventure.
 */
import type { Character, Chat, GameEvent, ID, InsightRules, Rules, Threat, World } from "../types";
import { formerLabels, genderIn } from "./alike";
import { raceOf } from "./body";
import { ageAt, calendarOf, chatTime } from "./calendar";
import { callName } from "./callname";
import { roll as dice } from "./dice";
import { difficultyOf } from "./difficulty";
import { genderOf } from "./looks";
import { abilityMod, isDead, isDown, type States } from "./mechanics";
import { lineage } from "./map";
import { isMonsterCharacter } from "./monsters";
import { asTheyAre, rulesOf } from "./rules";
import { chatPlaces, isPresent } from "./scene";

export type Glimpse = Extract<GameEvent, { type: "glimpse" }>;
export type Depth = 0 | 1 | 2 | 3;

export const DEFAULT_INSIGHT: InsightRules = { on: true, some: 8, much: 14, all: 19, hours: 8 };
export const insightRules = (rules: Pick<Rules, "insight"> | undefined): InsightRules => ({ ...DEFAULT_INSIGHT, ...rules?.insight });

/** How much harder the dangerous ones are to make out. */
const HARDER: Record<Threat, number> = { harmless: -4, minion: -2, standard: 0, elite: 2, boss: 4, legendary: 6 };
/** Everybody knows a rat. */
const COMMON: Threat[] = ["harmless", "minion"];
/** Rulers are known by name wherever they go. */
const FAMED = /\b(king|queen|prince|princess|emperor|empress)\b/i;

export interface Known {
  id: ID;
  name: string;
  depth: Depth;
  named: boolean;
  /** What they go by until their name is known, as on a card: "Human woman". */
  label: string;
  ac: boolean;
  /** Actions of theirs you have seen, by name. */
  acts: string[];
  /** The last look at them: which message it came with. */
  looked?: number;
}

const eventsAt = (chat: Chat, i: number) => chat.messages[i].swipes[chat.messages[i].activeSwipe]?.events ?? [];
const textAt = (chat: Chat, i: number) => chat.messages[i].swipes[chat.messages[i].activeSwipe]?.content ?? "";
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const safe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const word = (s: string, flags = "u") => new RegExp(`(?<![\\p{L}\\p{N}])${safe(s)}(?![\\p{L}\\p{N}])`, flags);

/** What anyone can see: a race and a man or woman, or what sort of creature it is and what sets it apart. */
function looksLike(c: Character, chat: Chat, world: World | undefined): string {
  const beast = chat.monsters?.find((m) => m.id === c.id);
  if (beast) {
    const apart = beast.name.toLowerCase().endsWith(beast.sheet.name.toLowerCase()) ? beast.name.slice(0, -beast.sheet.name.length).trim() : "";
    return cap(`${apart} ${(beast.sheet.type || "creature").toLowerCase()}`.trim());
  }
  const before = formerLabels(chat).find((f) => f.name === c.name)?.label;
  if (before) return cap(before);
  const tag = genderIn(c.tags.map((t) => t.toLowerCase()));
  const g = tag ? (tag === "woman" ? "female" : "male") : genderOf(`${c.description} ${c.personality}`);
  const age = c.born === undefined ? undefined : ageAt(calendarOf(world), c.born, chatTime(chat, world));
  const young = age !== undefined && age < 14;
  return cap(`${raceOf(c, rulesOf(world)).name.toLowerCase()} ${g === "female" ? (young ? "girl" : "woman") : g === "male" ? (young ? "boy" : "man") : young ? "child" : "person"}`);
}

/** What the story would call someone who goes by their looks: "Human woman 2" → "woman". */
export const plainNoun = (label: string) => label.match(/\b(woman|man|girl|boy|child|person)(?: \d+)?$/i)?.[1].toLowerCase();
/** Everything someone has gone by in this adventure before they had a name. */
export const looksOf = (chat: Chat, id: ID): string[] => [...new Set(chat.messages.flatMap((_, i) => eventsAt(chat, i).flatMap((e) => (e.type === "glimpse" ? e.seen.filter((s) => s.id === id).map((s) => s.as) : []))))];

/** "Human woman", or "Human woman 2" when someone goes by that already. */
function freeLabel(base: string, taken: Set<string>): string {
  let label = base;
  for (let n = 2; taken.has(label.toLowerCase()); n++) label = `${base} ${n}`;
  taken.add(label.toLowerCase());
  return label;
}

const kept = new WeakMap<Chat, { characters: unknown; world: unknown; out: Map<ID, Known> }>();
const NOBODY = new Map<ID, Known>();

/** Everyone in this adventure of whom something is still unknown. Those not in it are known through and through. */
export function strangersIn(chat: Chat | undefined, characters: Record<ID, Character>, world: World | undefined): Map<ID, Known> {
  // Begun before there was any of this: whoever is in it has been met.
  if (!chat?.met || !chat.playerCharacterId || !insightRules(world?.rules).on) return NOBODY;
  const hit = kept.get(chat);
  if (hit && hit.characters === characters && hit.world === world) return hit.out;
  const out = findStrangers(chat, characters, world);
  kept.set(chat, { characters, world, out });
  return out;
}

function findStrangers(chat: Chat, characters: Record<ID, Character>, world: World | undefined): Map<ID, Known> {
  const met = new Set([...chat.met!, chat.playerCharacterId!, ...(chat.start?.group ?? [])]);
  const list = chat.participants.filter((p) => p.status !== "group" && !met.has(p.characterId) && characters[p.characterId]);
  if (!list.length) return NOBODY;
  const at = new Map<ID, Known>(list.map((p) => [p.characterId, { id: p.characterId, name: characters[p.characterId].name, depth: 0, named: false, label: "", ac: false, acts: [] }]));
  const struck = new Map<string, number>();
  for (let i = 0; i < chat.messages.length; i++) {
    const m = chat.messages[i];
    const act = m.swipes[m.activeSwipe]?.plan?.action ?? m.action;
    if (act?.kind === "cast") at.get(act.actor)?.acts.push(act.spell);
    for (const e of eventsAt(chat, i)) {
      // Someone who has been in the group has no secrets of this sort.
      if (e.type === "scene" && e.change === "join") at.delete(e.characterId);
      else if (e.type === "roll") {
        const who = e.label.match(/ (?:vs|attacks) (.+?) \(AC \d+\)/)?.[1];
        if (who) struck.set(who, (struck.get(who) ?? 0) + 1);
      } else if (e.type === "glimpse")
        for (const s of e.seen) {
          const k = at.get(s.id);
          if (!k) continue;
          if (!k.label && s.as) k.label = s.as;
          if (s.depth !== undefined) k.depth = Math.max(k.depth, s.depth) as Depth;
          if (s.named) k.named = true;
          if (e.how === "look") k.looked = i;
        }
    }
  }
  // Who knows one goblin knows a goblin.
  const kind = (id: ID) => chat.monsters?.find((m) => m.id === id)?.sheet;
  const kinds = new Set([...at.values()].flatMap((k) => (k.named && kind(k.id) ? [kind(k.id)!.name.toLowerCase()] : [])));
  for (const k of at.values()) {
    const sheet = kind(k.id);
    if (sheet && (kinds.has(sheet.name.toLowerCase()) || COMMON.includes(sheet.threat))) k.named = true;
    // A few blows tell how hard they are to hit.
    k.ac = k.depth >= 2 || (struck.get(k.name) ?? 0) >= 3;
    if (k.depth >= 3 && k.named) at.delete(k.id);
  }
  const taken = new Set([...at.values()].flatMap((k) => (k.label ? [k.label.toLowerCase()] : [])));
  for (const k of at.values()) if (!k.label) k.label = freeLabel(looksLike(characters[k.id], chat, world), taken);
  return at;
}

const veiled = new WeakMap<Map<ID, Known>, Record<ID, Character>>();
const behind = new WeakMap<Record<ID, Character>, Record<ID, Character>>();
/** The characters as you may see them named. For showing only: the engine goes by the real ones. */
export function asSeen(chat: Chat | undefined, characters: Record<ID, Character>, world: World | undefined): Record<ID, Character> {
  const all = strangersIn(chat, characters, world);
  const hidden = [...all.values()].filter((k) => !k.named);
  if (!hidden.length) return characters;
  const hit = veiled.get(all);
  if (hit && behind.get(hit) === characters) return hit;
  const out = { ...characters, ...Object.fromEntries(hidden.map((k) => [k.id, { ...characters[k.id], name: k.label }])) };
  veiled.set(all, out);
  behind.set(out, characters);
  return out;
}
/** The real ones behind those `asSeen` gave out. */
export const asTheyReallyAre = (characters: Record<ID, Character>) => behind.get(characters) ?? characters;

// ---------------------------------------------------------------------------
// Names in a text
// ---------------------------------------------------------------------------

export interface Faces {
  any: boolean;
  /** Names nobody has given yet, taken out of a text. */
  hide: (text: string) => string;
  /** The same in the story's own words: what someone says aloud stays. */
  seen: (text: string) => string;
  /** The name behind "the human woman"; anything else as it is. */
  real: (name: string) => string;
  /** A text with the real names in it. */
  told: (text: string) => string;
  /** The same, for reading whom someone means: "the woman" too, where only one can be meant. */
  meant: (text: string) => string;
}
const same = (s: string) => s;
const OPEN: Faces = { any: false, hide: same, seen: same, real: same, told: same, meant: same };
const SPOKEN = /("[^"]*(?:"|$)|“[^”]*(?:”|$))/;
const bare = (s: string) => s.trim().toLowerCase().replace(/^(the|an?)\s+/, "");

/** The parts of a name someone could be called by, longest first. */
const partsOf = (name: string) => [...new Set([callName(name), ...(name.match(/\p{Lu}[\p{L}'’-]{2,}/gu) ?? [])])].filter((p) => p !== name && p.length > 2 && !/^(The|Of|Von|Van|Der|De)$/.test(p));

export function facesOf(strangers: Map<ID, Known>, characters: Record<ID, Character>, chat: Chat): Faces {
  const all = [...strangers.values()];
  const guarded = all.filter((k) => !k.ac);
  // What a creature is known as is part of its name.
  const titles = all.flatMap((k) => (k.depth < 2 ? (chat.monsters?.find((m) => m.id === k.id)?.title ?? []) : []));
  const hidden = all.filter((k) => !k.named);
  if (!guarded.length && !hidden.length && !titles.length) return OPEN;
  const ac = guarded.length ? new RegExp(`(${guarded.map((k) => safe(k.name)).sort((a, b) => b.length - a.length).join("|")}) \\(AC \\d+\\)`, "g") : undefined;
  const plain = (t: string) => titles.reduce((s, x) => s.split(` This one has a name for itself: ${x}.`).join("").split(`, ${x},`).join(""), ac ? t.replace(ac, "$1") : t);
  if (!hidden.length && !titles.length) return { ...OPEN, any: true, hide: plain };
  // A family name someone else here is known by gives nobody away.
  const open = new Set(chat.participants.filter((p) => !hidden.some((k) => k.id === p.characterId)).flatMap((p) => (characters[p.characterId] && !p.monster ? (characters[p.characterId].name.match(/[\p{L}'’-]+/gu) ?? []) : [])));
  const places = new Set((chat.places ?? []).flatMap((l) => l.name.match(/[\p{L}'’-]+/gu) ?? []));
  const by = new Map<string, string>();
  for (const k of hidden) by.set(k.name, k.label);
  for (const k of hidden) if (!isMonsterCharacter(characters[k.id])) for (const p of partsOf(k.name)) if (!open.has(p) && !places.has(p) && !by.has(p)) by.set(p, k.label);
  // Creatures are written of in small letters, and in numbers.
  const kinds = new Map<string, string>();
  for (const k of hidden) {
    const beast = chat.monsters?.find((m) => m.id === k.id);
    if (!beast) continue;
    const plain = beast.sheet.type || "creature";
    // One of its kind is a beast; the scarred one is the scarred beast.
    for (const [n, label] of [[k.name, k.label], [beast.sheet.name, plain]] as const) {
      const low = n.toLowerCase();
      if (!kinds.has(low)) kinds.set(low, label);
      if (!kinds.has(`${low}s`)) kinds.set(`${low}s`, `${label.replace(/ \d+$/, "")}s`);
    }
  }
  // What it calls itself, for those not yet made out.
  for (const k of all) {
    const title = k.depth < 2 ? chat.monsters?.find((m) => m.id === k.id)?.title : undefined;
    if (title) kinds.set(title.toLowerCase().replace(/^the\s+/, ""), k.named ? k.name : k.label);
  }
  const alts = (list: Iterable<string>) => [...list].sort((a, b) => b.length - a.length).map(safe).join("|");
  const swap = (re: RegExp, find: (n: string) => string | undefined) => (text: string) =>
    text.replace(re, (whole: string, _art: string | undefined, n: string, at: number) => {
      const label = find(n);
      if (!label) return whole;
      const starts = /(?:^|\n|[.!?…]["”*]*\s+|["“*])[\s#•\-*]*$/.test(text.slice(Math.max(0, at - 12), at));
      return `${starts ? "The" : "the"} ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
    });
  const names = !by.size ? same : swap(new RegExp(`(?<![\\p{L}\\p{N}])((?:[Tt]he|[Aa]n?)\\s+)?(${alts(by.keys())})(?![\\p{L}\\p{N}])`, "gu"), (n) => by.get(n));
  const beasts = kinds.size ? swap(new RegExp(`(?<![\\p{L}\\p{N}])((?:the|an?)\\s+)?(${alts(kinds.keys())})(?![\\p{L}\\p{N}])`, "giu"), (n) => kinds.get(n.toLowerCase())) : same;
  const hide = (t: string) => beasts(names(plain(t)));
  const reals = new Map(hidden.map((k) => [k.label.toLowerCase(), k.name]));
  const labels = !reals.size ? /(?!)/g : new RegExp(`(?<![\\p{L}\\p{N}])(?:the\\s+|an?\\s+)?(${alts(reals.keys())})(?![\\p{L}\\p{N}])`, "giu");
  const told = (t: string) => t.replace(labels, (whole, n: string) => reals.get(n.toLowerCase()) ?? whole);
  // "The woman", when no one else here could be meant by it.
  const here = hidden.filter((k) => chat.participants.some((p) => p.characterId === k.id && isPresent(p)));
  const others = (chat.crowd ?? []).filter((m) => m.locationId === chat.currentLocationId).map((m) => m.name.toLowerCase());
  const nouns = here.flatMap((k) => {
    const n = plainNoun(k.label);
    return n && here.filter((o) => plainNoun(o.label) === n).length === 1 && !others.some((o) => word(n, "iu").test(o)) ? [[word(`the ${n}`, "giu"), k.name] as const] : [];
  });
  return {
    any: true,
    meant: (t) => nouns.reduce((s, [re, name]) => s.replace(re, name), told(t)),
    hide,
    seen: (t) => t.split(SPOKEN).map((part, i) => (i % 2 ? part : hide(part))).join(""),
    real: (n) => reals.get(bare(n)) ?? n,
    told,
  };
}

// ---------------------------------------------------------------------------
// Learning about them
// ---------------------------------------------------------------------------

/** Whether a text of the story names them. */
const names = (text: string, c: Character, kind?: string) => (kind ? word(kind, "iu").test(text) || word(`${kind}s`, "iu").test(text) : word(c.name).test(text) || word(callName(c.name)).test(text));

/** Told of before they were ever seen: in the story, or as part of a quest. */
function heardOf(chat: Chat, c: Character, kind?: string): boolean {
  if (chat.scenario && names(chat.scenario, c, kind)) return true;
  return chat.messages.some((m, i) => {
    if (m.role !== "user" && names(m.characterId === c.id ? spokenIn(textAt(chat, i)) : textAt(chat, i), c, kind)) return true;
    return eventsAt(chat, i).some((e) => e.type === "quest" && names(JSON.stringify(e), c, kind));
  });
}
const spokenIn = (text: string) => text.split(SPOKEN).filter((_, i) => i % 2).join(" ");

/** They live near each other: the same place, or one inside the other. */
function neighbors(a: Character, b: Character, chat: Chat, world: World | undefined): boolean {
  const places = chatPlaces(chat, world);
  const homes = (c: Character) => c.homes?.find((h) => h.worldId === world?.id)?.locationIds ?? [];
  const [x, y] = [homes(a), homes(b)];
  return x.some((id) => y.some((o) => id === o || lineage(places, id)[1]?.id === o || lineage(places, o)[1]?.id === id));
}

interface LookContext {
  chat: Chat;
  characters: Record<ID, Character>;
  world?: World;
  states: States;
}

/** Your roll to make out these: all of them with one look. */
function look(ctx: LookContext, me: Character, list: Known[], first: boolean): Glimpse {
  const { chat, characters, world, states } = ctx;
  const rules = rulesOf(world);
  const r = insightRules(rules);
  const mod = abilityMod(asTheyAre(me, states[me.id]).stats.abilities.wis ?? 10);
  const roll = dice("1d20").total;
  const group = chat.participants.filter((p) => p.status === "group" && p.characterId !== me.id).flatMap((p) => characters[p.characterId] ?? []);
  return {
    type: "glimpse",
    actorId: me.id,
    how: "look",
    roll,
    mod,
    total: roll + mod,
    seen: list.map((k) => {
      const c = characters[k.id];
      const sheet = chat.monsters?.find((m) => m.id === k.id)?.sheet;
      const got = roll + mod - difficultyOf(chat, rules).strange - (sheet ? HARDER[sheet.threat] : 0);
      let depth: Depth = got >= r.all ? 3 : got >= r.much ? 2 : got >= r.some ? 1 : 0;
      const friend = sheet || !first ? undefined : [me, ...group].find((g) => neighbors(g, c, chat, world));
      const known = !!friend || (first && !sheet && FAMED.test(c.name));
      // Someone you know, you know what they do.
      if (known && depth < 1) depth = 1;
      depth = Math.max(depth, k.depth) as Depth;
      const named = k.named || depth >= 2 || known || (first && heardOf(chat, c, sheet?.name));
      return { id: k.id, name: k.name, as: k.label, depth, ...(named && { named: true }), ...(friend && friend.id !== me.id && { by: callName(friend.name) }) };
    }),
  };
}

const watcher = ({ chat, characters, states }: LookContext) => {
  const me = characters[chat.playerCharacterId ?? ""];
  return me && states[me.id] && !isDown(me, states[me.id]) ? me : undefined;
};

/** The first look at whoever is here and hasn't been looked at. */
export function firstLook(ctx: LookContext): Glimpse | undefined {
  const me = watcher(ctx);
  const here = new Set(ctx.chat.participants.filter((p) => isPresent(p) && !isDead(ctx.states[p.characterId])).map((p) => p.characterId));
  const list = me ? [...strangersIn(ctx.chat, ctx.characters, ctx.world).values()].filter((k) => k.looked === undefined && here.has(k.id)) : [];
  return me && list.length ? look(ctx, me, list, true) : undefined;
}

/** Story minutes until another look at them may tell more; 0: now. Undefined: there is nothing to look for. */
export function nextLook(chat: Chat, characters: Record<ID, Character>, world: World | undefined, id: ID): number | undefined {
  const k = strangersIn(chat, characters, world).get(id);
  if (!k || k.looked === undefined || !chat.participants.some((p) => p.characterId === id && isPresent(p))) return undefined;
  return Math.max(0, chatTime(chat, world, k.looked + 1) + insightRules(world?.rules).hours * 60 - chatTime(chat, world));
}

export function anotherLook(ctx: LookContext, id: ID): Glimpse | undefined {
  const me = watcher(ctx);
  const k = strangersIn(ctx.chat, ctx.characters, ctx.world).get(id);
  return me && k && nextLook(ctx.chat, ctx.characters, ctx.world, id) === 0 ? look(ctx, me, [k], false) : undefined;
}

const INTRODUCES = /\b(introduc\w*|names?|named|call(?:s|ed)?|known as)\b/i;
/** Names that came up in what was just told: said aloud, or given in the telling. */
export function namesGiven(chat: Chat, characters: Record<ID, Character>, world: World | undefined, i: number): Glimpse | undefined {
  const m = chat.messages[i];
  if (!m || m.role === "user" || m.role === "system" || !chat.playerCharacterId) return undefined;
  const text = textAt(chat, i);
  const said = spokenIn(text);
  const rest = text.split(SPOKEN).filter((_, n) => !(n % 2)).join(" ");
  // The narrator goes by what you know, so a name there is one the story gives. Others tell of people by the names they have for them.
  const told = m.role === "narrator" ? rest : rest.split(/(?<=[.!?…])\s+/).filter((s) => INTRODUCES.test(s)).join(" ");
  const seen = [...strangersIn(chat, characters, world).values()].filter((k) => {
    const c = characters[k.id];
    const kind = chat.monsters?.find((x) => x.id === k.id)?.sheet.name;
    return !k.named && chat.participants.some((p) => p.characterId === k.id && isPresent(p)) && (names(said, c, kind) || names(told, c, kind));
  });
  return seen.length ? { type: "glimpse", actorId: chat.playerCharacterId, how: "told", seen: seen.map((k) => ({ id: k.id, name: k.name, as: k.label, named: true })) } : undefined;
}

/** Everyone an adventure begun before there were strangers has had in it. */
export const metSoFar = (chat: Chat): ID[] => [...new Set([...chat.participants.map((p) => p.characterId), ...chat.messages.flatMap((m) => m.characterId ?? [])])];

// ---------------------------------------------------------------------------
// In words
// ---------------------------------------------------------------------------

/** How someone holds up, without the numbers. */
export const holdsUp = (now: number, max: number): string => {
  const left = max > 0 ? now / max : 1;
  return left > 0.85 ? "Healthy" : left > 0.5 ? "Wounded" : left > 0.2 ? "Badly wounded" : "Near death";
};

const small = (s: string) => `the ${s.charAt(0).toLowerCase()}${s.slice(1)}`;
export function glimpseText(e: Glimpse): string {
  if (e.how === "told") return e.seen.filter((s) => s.named).map((s) => `${cap(small(s.as))} is ${s.name}`).join("; ");
  if (e.seen.length > 1) return `Looks over ${e.seen.length} strangers`;
  const s = e.seen[0];
  if (!s) return "";
  if (s.by) return `${s.by} knows ${s.name}`;
  const who = s.named ? s.name : small(s.as);
  return `Can tell ${["little", "something", "a lot", "everything"][s.depth ?? 0]} about ${who}`;
}
