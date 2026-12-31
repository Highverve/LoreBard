/**
 * Going down: when it's more than a wound, what it costs, and where you come
 * round. The game settles all of it; the narrator tells how you got there.
 */
import type { Character, Chat, DeathRules, GameEvent, ID, Item, Location, Losses, ParticipantState, World } from "../types";
import { barredBy } from "./access";
import { calendarOf, chatTime, dayMinutes, travelMinutes } from "./calendar";
import { fightOf } from "./combat";
import { difficultyOf } from "./difficulty";
import { canDrop } from "./itemactions";
import { barsOn, changeItemBar, handed } from "./itembars";
import { HP, applyEvent, barMax, deriveStates, isDead, resourceDef, resourceDefs, resourceEvent, type States } from "./mechanics";
import { isMonsterCharacter } from "./monsters";
import { marksOf, rulesFor, rulesOf } from "./rules";
import { chatPlaces, isPresent } from "./scene";
import { PLACE_THREATS, threatAt } from "./spawns";
import { groundOf, wareFields } from "./things";
import { boundTo } from "./unknown";

export const DEFAULT_DEATH: DeathRules = {
  mode: "out",
  health: 25,
  hours: [3, 7],
  coins: 25,
  xp: 10,
  items: [1, 3],
  stack: [50, 70],
  worn: false,
  kinds: [],
  wear: 0,
  effects: [],
  companions: 25,
  helpYou: true,
  helpThem: true,
};
/** With an adventure, what its difficulty says of it counts first. */
export const deathRules = (world: Pick<World, "rules"> | undefined, chat?: Pick<Chat, "difficulty">): DeathRules => {
  const mode = chat && difficultyOf(chat, rulesOf(world)).death;
  return { ...DEFAULT_DEATH, ...world?.rules?.death, ...(mode && { mode }) };
};

type FightEnd = Extract<GameEvent, { type: "combat" }>;
export type DeathEvent = Extract<GameEvent, { type: "death" }>;

const eventsAt = (chat: Chat, i: number) => chat.messages[i]?.swipes[chat.messages[i].activeSwipe]?.events ?? [];
/** Out of HP, or dead. Being knocked senseless by a spell is not this. */
export const atZero = (c: Character | undefined, st: ParticipantState | undefined) => !!c && !!st && !!resourceDef(c, HP) && ((st.resources[HP] ?? 1) <= 0 || isDead(st));
/** A fight that was for their lives, not to take or to teach. */
export const toTheDeath = (e: FightEnd) => !e.intent || e.intent.aim === "kill";

const lastDeath = (chat: Chat): { e: DeathEvent; at: number } | undefined => {
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const e = eventsAt(chat, i).filter((x): x is DeathEvent => x.type === "death").pop();
    if (e) return { e, at: i };
  }
  return undefined;
};
/** You went down and nothing has come of it yet: what the screen shows. */
export function deathNow(chat: Chat, characters: Record<ID, Character>): { e: DeathEvent; at: number } | undefined {
  const d = lastDeath(chat);
  if (!d || d.e.change !== "fall" || d.e.actorId !== chat.playerCharacterId) return undefined;
  return atZero(characters[d.e.actorId], deriveStates(chat, characters)[d.e.actorId]) ? d : undefined;
}
/** The adventure was ended there. */
export const isOver = (chat: Chat | undefined): boolean => !!chat && lastDeath(chat)?.e.change === "end";

export interface Fall {
  /** The message they went down on, and the one before which none of it had begun. */
  at: number;
  from: number;
  end?: FightEnd;
  /** What did it: "Goblin Raider: Cleaver". */
  by?: string;
}

/** Whether you are down in a way that has to be settled: not while a fight goes on, nor when it was never about your life. */
export function fallOf(chat: Chat, characters: Record<ID, Character>): Fall | undefined {
  const me = chat.playerCharacterId;
  if (!me || !characters[me] || !chat.participants.some((p) => p.characterId === me) || fightOf(chat)) return undefined;
  const states = deriveStates(chat, characters, 0);
  let at: number | undefined;
  let by: string | undefined;
  chat.messages.forEach((m, i) => {
    for (const e of eventsAt(chat, i)) {
      applyEvent(states, e, characters);
      if (!atZero(characters[me], states[me])) at = undefined;
      else if (at === undefined) {
        at = i;
        const foe = m.characterId && m.characterId !== me ? characters[m.characterId]?.name : undefined;
        const how = "actorId" in e && e.actorId === me && "reason" in e ? e.reason : undefined;
        by = [foe, how && how !== foe ? how : undefined].filter(Boolean).join(": ") || undefined;
      }
    }
  });
  if (at === undefined || deathNow(chat, characters) || isOver(chat)) return undefined;
  let start: number | undefined;
  for (let i = 0; i < chat.messages.length; i++)
    for (const e of eventsAt(chat, i)) {
      if (e.type !== "combat") continue;
      if (e.change === "start") start = i;
      // The fight they went down in: over at or after that, begun before.
      else if (e.change === "end" && i >= at && start !== undefined) {
        if (start > at) return { at, from: beginOf(chat, at), by };
        return toTheDeath(e) ? { at, from: beginOf(chat, start), end: e, by } : undefined;
      }
    }
  return { at, from: beginOf(chat, at), by };
}
/** The message a stretch of story began with: your own words that led to it belong to it. */
function beginOf(chat: Chat, i: number): number {
  let n = i;
  while (n > 1 && chat.messages[n].role !== "user" && chat.messages[n - 1].role === "user") n--;
  return Math.max(n, Math.min(1, chat.messages.length - 1));
}

/** Who still stands and can get you up. After a fight that was won anyone who was on your side will do, else only your companions. */
export function helperOf(chat: Chat, characters: Record<ID, Character>, states: States, end?: FightEnd): Character | undefined {
  const able = (id: ID) => characters[id] && states[id] && !atZero(characters[id], states[id]) && !states[id].conditions.some((x) => /^(dead|unconscious)$/i.test(x));
  return chat.participants
    .filter((p) => p.characterId !== chat.playerCharacterId && isPresent(p) && !p.monster && able(p.characterId) && (p.status === "group" || end?.outcome === "victory"))
    .sort((a, b) => Number(b.status === "group") - Number(a.status === "group"))
    .map((p) => characters[p.characterId])[0];
}

/** Back on their feet at 1 HP, those the rules let up once a fight to the death was won. */
export function helpedUp(chat: Chat, characters: Record<ID, Character>, states: States, end: FightEnd, rules: DeathRules): GameEvent[] {
  if (end.outcome !== "victory" || !toTheDeath(end)) return [];
  const me = chat.playerCharacterId;
  const helper = rules.helpYou && me && atZero(characters[me], states[me]) && !isDead(states[me]) ? helperOf(chat, characters, states, end) : undefined;
  const up: GameEvent[] = helper ? [{ type: "hp", actorId: me!, delta: 1, reason: `helped up by ${helper.name}` }] : [];
  // Someone has to be left to do it.
  if (rules.helpThem && (helper || (me && states[me] && !atZero(characters[me], states[me])) || helperOf(chat, characters, states, end)))
    for (const p of chat.participants) if (p.characterId !== me && p.status === "group" && atZero(characters[p.characterId], states[p.characterId]) && !isDead(states[p.characterId])) up.push({ type: "hp", actorId: p.characterId, delta: 1, reason: "helped up" });
  return up;
}

const whole = (a: number, b: number) => Math.min(a, b) + Math.floor(Math.random() * (Math.abs(b - a) + 1));

/** What can be left behind. Quest items never are, nor what won't come off. */
export const losable = (c: Character, st: ParticipantState, rules: DeathRules): Item[] =>
  st.inventory.filter((i) => i.kind !== "quest" && i.quantity > 0 && canDrop(i) && (rules.worn || !i.equipped) && (!rules.kinds.length || rules.kinds.includes(i.kind)) && !boundTo(i, rulesFor(c)));

/** Rolls what coming round will cost: the things and coins lie where you fell. Changes `states`. */
export function takeLosses(chat: Chat, characters: Record<ID, Character>, states: States, rules: DeathRules): { events: GameEvent[]; lost: Losses } {
  const me = characters[chat.playerCharacterId!];
  const st = states[me.id];
  const events: GameEvent[] = [];
  const push = (e: GameEvent) => {
    events.push(e);
    applyEvent(states, e, characters);
  };
  const lost: Losses = { items: [], coins: Math.round(((st.coins ?? 0) * rules.coins) / 100), xp: Math.round(((st.xp ?? 0) * rules.xp) / 100) };
  if (rules.wear > 0)
    for (const i of st.inventory.filter((x) => x.equipped))
      // What burns down or goes off by itself has nothing to do with a fall.
      for (const b of barsOn(i, rulesFor(me)).filter((x) => x.empty !== "bursts" && x.empty !== "turns" && !x.held)) {
        const before = events.length;
        changeItemBar({ item: () => st.inventory.find((x) => x.name === i.name), who: me.id, rules: rulesFor(me), push }, b.key, -Math.max(1, Math.round((b.max * rules.wear) / 100)), "lost in the fall");
        if (events.length > before) lost.wear = rules.wear;
      }
  const pool = losable(me, st, rules);
  const left = Array.from({ length: Math.min(pool.length, whole(...rules.items)) }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]).map((i) => {
    // At least one of them, or it wouldn't be a loss.
    const n = Math.max(1, Math.min(i.quantity, Math.round((i.quantity * whole(...rules.stack)) / 100)));
    return { ...handed(i, n, rulesFor(me), wareFields), quantity: n };
  });
  for (const w of left) {
    push({ type: "item", actorId: me.id, itemName: w.name, delta: -w.quantity, reason: "lost" });
    lost.items.push({ name: w.name, quantity: w.quantity });
  }
  if (lost.coins) push({ type: "coins", actorId: me.id, delta: -lost.coins, reason: "lost" });
  if (left.length || lost.coins) push({ type: "thing", change: "hold", holdId: groundOf(chat.currentLocationId), items: left, ...(lost.coins && { coins: lost.coins }) });
  // Never a level: it only comes off what they have toward the next.
  if (lost.xp) push({ type: "xp", actorId: me.id, amount: -lost.xp, reason: "lost", up: { levels: 0, cost: 0 } });
  return { events, lost };
}
export const hoursOut = (rules: DeathRules) => whole(...rules.hours);

/** Where you come round: the nearest place nothing dangerous turns up in. Failing that one nobody has said anything of, then the least dangerous. */
export function wakePlace(chat: Chat, world: World | undefined): Location | undefined {
  const places = chatPlaces(chat, world);
  const cal = calendarOf(world);
  const rank = (l: Location) => {
    const t = threatAt(places, l.id);
    return t === undefined ? 1.5 : Math.max(1, PLACE_THREATS.findIndex((x) => x.key === t));
  };
  return places
    .filter((l) => l.id !== chat.currentLocationId && !l.between && !barredBy(chat, world, l.id))
    .map((l) => ({ l, rank: rank(l), far: travelMinutes(places, chat.currentLocationId, l.id, cal) }))
    .sort((a, b) => a.rank - b.rank || a.far - b.far)[0]?.l;
}

/** After the hours are gone: what was killing them is over, and they are up at this share of their HP. */
export function mend(c: Character, st: ParticipantState, percent: number, now: { at: number; round: number }): GameEvent[] {
  const states = { [c.id]: st };
  const events: GameEvent[] = [];
  const push = (e: GameEvent) => {
    events.push(e);
    applyEvent(states, e, { [c.id]: c });
  };
  const hurts = (x: { bars?: { key: string; amount: string }[]; good?: boolean }) => !!x.bars?.some((b) => b.key === HP && b.amount.trim().startsWith("-"));
  for (const { effect } of [...(st.effects ?? [])]) if (!effect.part && (hurts(effect) || (typeof effect.lasts !== "string" && effect.lasts.unit === "rounds"))) push({ type: "effect", change: "end", actorId: c.id, effect, ...now, reason: "over" });
  const share = (key: string) => {
    const r = resourceDef(c, key)!;
    return Math.max(1, Math.round((barMax(r, st) * percent) / 100));
  };
  const hp = share(HP) - Math.max(0, st.resources[HP] ?? 0);
  if (hp > 0) push(resourceEvent(c.id, HP, hp, "coming round"));
  // Starving would only put them down again: somebody gave them something.
  for (const r of resourceDefs(c)) {
    if (r.key === HP || !marksOf(r, st.resources[r.key] ?? 0, barMax(r, st)).some((m) => m.side === "below" && rulesFor(c).effects.some((e) => e.id === m.effect && hurts(e)))) continue;
    push(resourceEvent(c.id, r.key, Math.max(1, share(r.key) - (st.resources[r.key] ?? 0)), "looked after"));
  }
  return events;
}

/** Those who were with you and are no longer standing, or still are: everyone of the group but the dead. */
export const livingGroup = (chat: Chat, characters: Record<ID, Character>, states: States): Character[] =>
  chat.participants.filter((p) => p.status === "group" && !p.monster && characters[p.characterId] && !isMonsterCharacter(characters[p.characterId]) && states[p.characterId] && !isDead(states[p.characterId])).map((p) => characters[p.characterId]);

/** Whole days since the adventure began. */
export function daysSurvived(chat: Chat, world: World | undefined): number {
  const first = chat.messages.length ? chatTime({ ...chat, messages: [] }, world) : chatTime(chat, world);
  return Math.floor((chatTime(chat, world) - first) / dayMinutes(calendarOf(world)));
}
