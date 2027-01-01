/**
 * Who has noticed you. Everyone in the scene is unaware of the one you play,
 * suspicious, or aware. People see you coming, unless you sneak; creatures
 * haven't noticed you until you do something in the open. The dice are kept as
 * events, and the rest follows from the messages, so it all replays.
 */
import type { Character, Chat, GameEvent, ID, Message, Notice, World } from "../types";
import { groupOf } from "./ambush";
import { calendarOf, chatTime } from "./calendar";
import { chatSky, isInterior, isNight } from "./climate";
import { fightOf } from "./combat";
import { roleOf } from "./crowdroles";
import { difficultyOf } from "./difficulty";
import { isOn } from "./itembars";
import { abilityMod, isDown, type States } from "./mechanics";
import { isMonsterCharacter } from "./monsters";
import { populationOf } from "./population";
import { asTheyAre, rulesOf } from "./rules";
import { chatPlaces, crowdHere, isPresent, placeOf } from "./scene";

export type SneakEvent = Extract<GameEvent, { type: "sneak" }>;

/** A miss by this much or less only makes them suspicious. */
const NARROW = 4;
/** Someone suspicious goes back to what they were doing after so many turns of yours, or this long. */
const CALM_TURNS = 3;
const CALM_MINUTES = 30;
/** Nobody sneaks for longer than this: a journey, a night's rest. */
const TOO_LONG = 60;

export interface Awareness {
  /** Sneaking now, with the others of the group or alone. */
  sneaking?: { group: boolean };
  of: (id: ID) => Notice;
  /** Whether it was settled for them, here. */
  rolled: (id: ID) => boolean;
  /** You pressed the button for it already, and have done nothing since. */
  tried: boolean;
}

const textOf = (m: Message) => m.swipes[m.activeSwipe]?.content ?? "";

/** The story brings a creature in, and it has its eye on them already. */
const NOTICES =
  /\b(?:you|your|yours|the group|the party)\b[^.!?]*\b(?:charg|lung|leap|pounc|attack|snarl|growl|hiss|roar|bar(?:es|ing) (?:its|their|his|her)|block|stalk|circl|approach|advanc|rush|spring|glar|star(?:e|es|ing)\b|eye(?:s|ing)? (?:lock|fix|meet|on|narrow|follow)|locks? (?:eyes|on)|notic|spot|sees\b|scent|smell|turns? (?:to|toward))|\b(?:charg|lung|leap|pounc|attack|snarl|growl|hiss|roar|block|stalk|circl|approach|advanc|rush|spring|glar|star(?:e|es|ing)\b|eyes? (?:lock|fix|meet|on|narrow|follow)|locks? (?:eyes|on)|notic|spot|sees\b|scent|smell|turns? (?:to|toward)|com(?:es?|ing) (?:at|for|toward))[^.!?]*\b(?:you|your|yours|the group|the party)\b/i;
const NOT_YET = /\b(?:hasn't|haven't|has not|have not|not yet|without|unaware|doesn't|don't|does not|do not|hasn’t|haven’t|doesn’t|don’t)\b/i;
export const comesAtThem = (text: string, name: string) => {
  const word = name.toLowerCase().match(/[\p{L}'-]+/gu)?.pop()?.replace(/s$/, "") ?? "";
  const all = text.split(/(?<=[.!?])\s+/);
  const from = all.findIndex((s) => word && s.toLowerCase().includes(word));
  return from >= 0 && all.slice(from, from + 3).some((s) => NOTICES.test(s) && !NOT_YET.test(s));
};

/** Who has noticed the one you play, after the messages up to `upto`. */
export function awarenessOf(chat: Chat, upto = chat.messages.length): Awareness {
  const beasts = new Set((chat.monsters ?? []).map((m) => m.id));
  const known = new Map<ID, { now: Notice; turns: number }>();
  let sneaking: Awareness["sneaking"];
  /** You did something in the open here: every creature about has seen it. */
  let open = false;
  let tried = false;
  const set = (id: ID, now: Notice) => known.set(id, { now, turns: 0 });
  const seen = () => {
    open = true;
    for (const id of known.keys()) set(id, "aware");
  };
  const calm = (turns: number) => {
    for (const [id, k] of known) if (k.now === "suspicious" && (k.turns += turns) >= CALM_TURNS) set(id, "unaware");
  };

  for (const m of chat.messages.slice(0, upto)) {
    const events = m.swipes[m.activeSwipe]?.events ?? [];
    const beast = !!m.characterId && beasts.has(m.characterId);
    // A hand in a pocket shows itself only when it's caught.
    const act = m.role === "user" || (m.role === "system" && !!(m.turn || m.action) && m.action?.kind !== "steal" && m.action?.kind !== "pocket") || (m.role === "character" && !beast && !m.crowdId);
    if (act && !sneaking && !events.some((e) => e.type === "sneak")) seen();
    if (act && sneaking && m.role !== "character") calm(1);
    if (act && m.role !== "character") tried = false;
    // Whoever turns on you knows you're there.
    if (beast) set(m.characterId!, "aware");
    for (const e of events) {
      if (e.type === "sneak") {
        if (!e.on) {
          sneaking = undefined;
          seen();
          if (m.role === "system") tried = true;
          continue;
        }
        if (!sneaking) open = false;
        sneaking = { group: !!e.group };
        if (m.role === "system") tried = true;
        // Someone still suspicious is on their way to calming down all the same.
        for (const w of e.watch ?? []) if (w.now !== "suspicious" || known.get(w.id)?.now !== "suspicious") set(w.id, w.now);
      } else if (e.type === "caught") set(e.actorId, "aware");
      else if (e.type === "notice") e.ids.forEach((id) => set(id, e.now));
      else if (e.type === "move") {
        known.clear();
        open = false;
      } else if (e.type === "time") {
        if (e.minutes >= CALM_MINUTES) calm(CALM_TURNS);
        if (e.minutes >= TOO_LONG) sneaking = undefined;
      } else if (e.type === "monster") {
        const caught = events.some((x) => x.type === "spawn" && x.ambush === "caught");
        const told = m.role === "narrator" && !events.some((x) => x.type === "spawn") && comesAtThem(textOf(m), e.instance.sheet.name);
        set(e.instance.id, caught || told ? "aware" : "unaware");
      } else if (e.type === "scene" && e.change === "enter") {
        known.delete(e.characterId);
        if (beasts.has(e.characterId)) set(e.characterId, "unaware");
      } else if (e.type === "combat") {
        if (e.change === "start") {
          sneaking = undefined;
          if (!e.unseen) open = true;
        }
        if ((e.change === "start" && !e.unseen) || e.change === "join") e.ids?.forEach((id) => set(id, "aware"));
      }
    }
  }
  return {
    sneaking,
    tried,
    rolled: (id) => known.has(id),
    of: (id) => known.get(id)?.now ?? (sneaking ? "unaware" : beasts.has(id) && !open ? "unaware" : "aware"),
  };
}

// ---------------------------------------------------------------------------
// The roll
// ---------------------------------------------------------------------------

/** Something that helps or hinders a roll. */
export interface Odd {
  n: number;
  why: string;
}

const HEAVY = /\b(?:full plate|plate ?mail|plate armou?r|splint|banded|heavy|power armou?r|exo-?suit|platemail)\b/i;
const MEDIUM = /\b(?:chain ?(?:mail|shirt)?|scale ?mail|ring ?mail|mail|half[- ]plate|plate|breastplate|cuirass|brigandine|lamellar|riot)\b/i;
/** Places that are dark by day too. */
const GLOOM = /\b(?:caves?|cavern\w*|cellar|crypt|tomb|catacombs?|mines?|tunnels?|sewers?|dungeon|undercroft|vault|attic|vents?|maintenance)\b/i;
const HIDES_YOU = new Set(["fog", "rain", "storm", "snow", "hail", "dust", "ash"]);

export interface SneakContext {
  chat: Chat;
  characters: Record<ID, Character>;
  world?: World;
  states: States;
}

/** What armor they wear weighs against it. */
function clatter(c: Character, states: States): Odd | undefined {
  const worn = (states[c.id]?.inventory ?? []).filter((i) => i.kind === "armor" && i.equipped && !i.out);
  const heavy = worn.find((i) => HEAVY.test(i.name));
  const medium = heavy ?? worn.find((i) => MEDIUM.test(i.name));
  return medium && { n: heavy ? -4 : -2, why: medium.name };
}

/** What the place and the hour do for someone who would rather not be seen. */
export function cover({ chat, world, states }: SneakContext, movers: Character[]): Odd[] {
  const places = chatPlaces(chat, world);
  const place = placeOf(chat, world, chat.currentLocationId);
  const inside = isInterior(places, place?.id);
  const out: Odd[] = [];
  const dark = (!inside && isNight(calendarOf(world), chatTime(chat, world))) || (!!place && GLOOM.test(place.name));
  const lit = movers.some((c) => states[c.id]?.inventory.some((i) => i.pieces?.some(isOn)));
  if (dark) out.push(lit ? { n: -2, why: "carrying a light" } : { n: 2, why: "darkness" });
  const sky = inside ? undefined : chatSky(chat, world)?.weather;
  if (sky && HIDES_YOU.has(sky.look.effect)) out.push({ n: 2, why: sky.name.toLowerCase() });
  if (place && populationOf(place).most >= 6 && crowdHere(chat).length > 1) out.push({ n: 2, why: "the bustle" });
  return out;
}

/** The one whose step gives them away: you, or the worst of the group. */
function stepOf(ctx: SneakContext, group: boolean, extra: Odd[]): { c: Character; mod: number; odds: Odd[] } | undefined {
  const me = ctx.characters[ctx.chat.playerCharacterId ?? ""];
  if (!me) return undefined;
  const all = group ? groupOf(ctx.chat, ctx.characters, ctx.states) : [me];
  const movers = all.length ? all : [me];
  const own = (c: Character) => {
    const armor = clatter(c, ctx.states);
    return { c, armor, n: abilityMod(asTheyAre(c, ctx.states[c.id]).stats.abilities.dex ?? 10) + (armor?.n ?? 0) };
  };
  const worst = movers.map(own).sort((a, b) => a.n - b.n)[0];
  const level = difficultyOf(ctx.chat, rulesOf(ctx.world));
  const others = Math.min(4, movers.length - 1);
  const odds = [worst.armor, ...cover(ctx, movers), others > 0 && { n: -others, why: "company" }, level.checks && { n: level.checks, why: level.name }, ...extra].filter((o): o is Odd => !!o);
  return { c: worst.c, odds, mod: worst.n + odds.reduce((n, o) => n + (o === worst.armor ? 0 : o.n), 0) };
}

/** Everyone here who could notice them, with what they add to it. */
export function watchersOf({ chat, characters, world, states }: SneakContext): { id: ID; name: string; mod: number }[] {
  const rules = rulesOf(world);
  const more = difficultyOf(chat, rules).watch;
  const sheets = chat.participants
    .filter((p) => isPresent(p) && p.status === "scene" && p.characterId !== chat.playerCharacterId)
    .map((p) => characters[p.characterId])
    .filter((c) => !!c && !!states[c.id] && !isDown(c, states[c.id]));
  return [
    ...sheets.map((c) => {
      const asleep = states[c.id].conditions.some((x) => /\b(asleep|sleeping|unconscious|blind(ed)?)\b/i.test(x));
      return { id: c.id, name: c.name, mod: abilityMod(asTheyAre(c, states[c.id]).stats.abilities.wis ?? 10) + more + (asleep ? -5 : 0) };
    }),
    ...crowdHere(chat).map((m) => ({ id: m.id, name: m.name, mod: roleOf(m, rules).watch + more })),
  ];
}

const d20 = () => 1 + Math.floor(Math.random() * 20);

/** What a roll makes of someone, by how far they beat yours. */
export function noticed(was: Notice, by: number, beast: boolean): Notice {
  if (by <= 0) return was === "aware" ? (beast ? "suspicious" : "unaware") : was;
  // Once more, and they know.
  return by <= NARROW && was !== "suspicious" ? "suspicious" : "aware";
}

/** One roll of yours against everyone about (or only `ids`), each of them for themselves. */
export function sneakRoll(ctx: SneakContext, how: { group: boolean; ids?: ID[]; not?: ID[]; odds?: Odd[]; was?: Awareness }, roll = d20): SneakEvent {
  const was = how.was ?? awarenessOf(ctx.chat);
  const step = stepOf(ctx, how.group, how.odds ?? []);
  const watchers = watchersOf(ctx).filter((w) => (!how.ids || how.ids.includes(w.id)) && !how.not?.includes(w.id));
  const base: SneakEvent = { type: "sneak", on: true, ...(how.group && { group: true }), actorId: step?.c.id ?? ctx.chat.playerCharacterId ?? "" };
  if (!step || !watchers.length) return base;
  const mine = roll();
  const total = mine + step.mod;
  return {
    ...base,
    roll: mine,
    mod: step.mod,
    total,
    ...(step.odds.length && { odds: step.odds }),
    watch: watchers.map((w) => {
      const r = roll();
      const before = was.of(w.id);
      return { id: w.id, name: w.name, roll: r, mod: w.mod, total: r + w.mod, was: before, now: noticed(before, r + w.mod - total, isMonsterCharacter(ctx.characters[w.id])) };
    }),
  };
}

/** Those a roll gave them away to. */
export const caughtBy = (e: GameEvent | undefined): ID[] => (e?.type === "sneak" ? (e.watch ?? []).filter((w) => w.now === "aware" && w.was !== "aware").map((w) => w.id) : []);

// ---------------------------------------------------------------------------
// What your words do
// ---------------------------------------------------------------------------

const STARTS =
  /\b(?:sneak(?:s|ing)?(?! (?:a|an|another|one|some|attack))|creep(?:s|ing)?|tiptoe(?:s|ing)?|skulk(?:s|ing)?|slink(?:s|ing)?|prowl(?:s|ing)?|stealthily|unseen|unnoticed|undetected|out of sight|(?:keep|stick|stay)(?:s|ing)? (?:to|in) the shadows?|hid(?:e|es|ing) (?:myself|ourselves|himself|herself|themself|themselves|behind|in|inside|under|beneath|among|from)|(?:duck|crouch)(?:s|es|ing)? (?:behind|out of|into the (?:shadow|dark)))\b/i;
const STOPS = /\b(?:stop(?:s|ping)? (?:sneaking|hiding|creeping)|no longer (?:sneak|hid)\w*|(?:come|step|walk)(?:s|ing)? out (?:of|from|into the open)|reveal(?:s|ing)? (?:myself|ourselves|himself|herself|themself|themselves)|show(?:s|ing)? (?:myself|ourselves|himself|herself|themself)|into the open|in plain (?:sight|view))\b/i;
const LOUD = /\b(?:shout|yell|scream|call(?:s|ing)? out|cr(?:y|ies|ying) out|bellow|roar|holler|cheer|sing(?:s|ing)?\b)/i;
const HUSHED = /\b(?:whisper|murmur|mutter|mouth(?:s|ing)?\b|under (?:my|his|her|their) breath|quietly|softly|in a low voice|hushed)/i;
const RISKY =
  /\b(?:clos(?:er|e in)|toward|towards|approach\w*|past|across|through|inside|into|follow\w*|climb\w*|jump\w*|run(?:s|ning)?|dash\w*|open\w*|unlock\w*|pick\w*|grab\w*|tak(?:e|es|ing)|steal\w*|snatch\w*|swip\w*|lift\w*|pocket\w*|push\w*|pull\w*|mov(?:e|es|ing)|step\w*|walk\w*|cross\w*|slip\w*|reach\w*|throw\w*|toss\w*|search\w*|rummag\w*|break\w*|sneak\w*|creep\w*|tiptoe\w*)\b/i;
const TOGETHER = /\b(?:we|us|our|ourselves|together|everyone|all of us|the group|the party)\b/i;

export type Move = { does: "start" | "risk" | "stop"; group?: boolean; odds: Odd[] } | undefined;

/** What your words mean for staying unseen. `tried`: a try at it was read from them some other way. */
export function readSneak({ said, done }: { said: string; done: string }, now: Awareness, names: string[], tried = false): Move {
  const hides = STARTS.test(done);
  const group = TOGETHER.test(done);
  if (!now.sneaking) return (tried || hides) && !STOPS.test(done) ? { does: "start", group, odds: [] } : undefined;
  if (STOPS.test(done)) return { does: "stop", odds: [] };
  if (said) {
    const hushed = HUSHED.test(done);
    const spoken = said.toLowerCase();
    // Speaking to someone who doesn't know they're there tells them.
    if (!hushed && (LOUD.test(done) || names.some((n) => spoken.includes(n.toLowerCase())))) return { does: "stop", odds: [] };
    return { does: "risk", odds: [hushed ? { n: -1, why: "a whisper" } : { n: -4, why: "talking" }] };
  }
  // (Lying low where they are is no new risk, whatever else it was read as.)
  if (hides || RISKY.test(done)) return { does: "risk", odds: /\b(?:run|dash|sprint|hurr)/i.test(done) ? [{ n: -3, why: "haste" }] : [{ n: -1, why: "moving" }] };
  return undefined;
}

/** What the writer is told: who doesn't know they're there. Undefined where everyone does. */
export function awareBriefing(chat: Chat, characters: Record<ID, Character>, name: string): string | undefined {
  if (fightOf(chat) || !chat.playerCharacterId) return undefined;
  const now = awarenessOf(chat);
  const here = [
    ...chat.participants.filter((p) => isPresent(p) && p.status === "scene" && p.characterId !== chat.playerCharacterId && characters[p.characterId]).map((p) => ({ id: p.characterId, name: characters[p.characterId].name })),
    ...crowdHere(chat).map((m) => ({ id: m.id, name: m.name })),
  ];
  if (!now.sneaking && !here.some((h) => now.of(h.id) !== "aware")) return undefined;
  const line = { unaware: `has NOT noticed ${name}, and goes on as before`, suspicious: `is suspicious: heard or glimpsed something, but doesn't know what or who`, aware: `knows ${name} is there` };
  const others = chat.participants.some((p) => p.status === "group" && p.characterId !== chat.playerCharacterId);
  return (
    (now.sneaking ? `${name} is sneaking${now.sneaking.group ? ", and so is the whole group" : others ? " alone; their companions keep back, out of the way" : ""}.\n` : "") +
    here.map((h) => `- ${h.name} ${line[now.of(h.id)]}.`).join("\n") +
    `\nThe dice decide who notices, never you. Whoever hasn't noticed ${name} does not look at, speak to or react to them; what they do and say among themselves can be overheard.`
  );
}
