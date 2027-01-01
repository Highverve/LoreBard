/**
 * What a fight is for: to kill, to seize, to steal, to brawl or just to spar, with a
 * detail that goes with it ("to throw you in the city jail"). The model reads
 * it from the scene once, when the fight begins, along with who among the
 * bystanders picks a side; feelings and the rules here keep it honest.
 */
import { boundTo } from "./unknown";
import { handed } from "./itembars";
import { rulesFor, rulesOf } from "./rules";
import { wareFields } from "./things";
import type { Ability, Aim, Character, Chat, FightIntent, FreeMove, GameEvent, ID, Item, Message, ParticipantState } from "../types";
import { BARE_HANDS, HP, barMax, isDown, resourceDef, type States } from "./mechanics";
import { scoreOf } from "./relations";
import { natureOf } from "./gameai";
import { isMonsterCharacter } from "./monsters";

export const AIMS: Record<Aim, { name: string; about: string; now: string }> = {
  kill: { name: "To the death", about: "They mean to kill", now: "Now it is a fight to the death" },
  seize: { name: "To seize", about: "They mean to take you alive: they grab hold of you, then lead you off", now: "Now they mean to take you alive" },
  steal: { name: "To rob", about: "They are after what you carry, and run once they have it", now: "Now they are after what you carry" },
  brawl: { name: "A brawl", about: "Fists only, and whoever is badly battered is out. Draw a blade and it turns deadly", now: "Now it is only a brawl" },
  spar: { name: "Sparring", about: "Any contest both sides agreed to: a match, a debate, a trial, a dance, a private moment. Its moves hurt nobody. A real attack turns it into more than that", now: "Now it is only a friendly contest" },
};
export const AIM_KEYS = Object.keys(AIMS) as Aim[];

/** The plain contest of grappling, shoving and tripping. */
export const OVERPOWER = "Overpower";
/** How long a contest can be, in rounds, and how long this one is. */
export const LENGTHS = [3, 5, 7];
export const drawLength = (from: number[] | undefined, random = Math.random) => {
  const list = from?.length ? from : LENGTHS;
  return list[Math.floor(random() * list.length)];
};
export const lengthOf = (intent?: FightIntent) => intent?.rounds ?? 5;

/** What both sides can always do, until moves that fit the scene are found. */
const PLAIN: Record<"brawl" | "spar", FreeMove[]> = {
  spar: [
    { name: "Press the advantage", about: "Go at it with nerve", ability: "cha", resist: "wis" },
    { name: "Catch them out", about: "Find the gap in what they do", ability: "int", resist: "wis" },
    { name: "Be quicker", about: "Get there before they do", ability: "dex", resist: "dex" },
    { name: "Outlast them", about: "Hold on until they falter", ability: "con", resist: "con" },
  ],
  brawl: [
    { name: "Haymaker", about: "A wild swing with everything behind it", ability: "str", resist: "dex" },
    { name: "Shoulder charge", about: "Run them down", ability: "str", resist: "str" },
    { name: "Elbow to the ribs", about: "Short and nasty, up close", ability: "dex", resist: "con" },
    { name: "Dirty trick", about: "Whatever works", ability: "int", resist: "wis" },
  ],
};
/** The free moves of a fight; none in one that is fought in earnest. */
export const freeMoves = (intent?: FightIntent, moves?: FreeMove[]): FreeMove[] => (intent?.aim === "spar" || intent?.aim === "brawl" ? (moves?.length ? moves : PLAIN[intent.aim]) : []);

/** What a move is rolled on, kept sensible for the kind of contest: nobody parries an argument with their stamina. */
export function fitRolls<T extends Pick<FreeMove, "ability" | "resist">>(f: T, of: { quiet?: boolean; unscored?: boolean }): T {
  const mind = (a: Ability) => a === "int" || a === "wis" || a === "cha";
  // A tender moment may be led by a deft hand; it's taken or left by will.
  if (of.unscored) return { ...f, ability: mind(f.ability) || f.ability === "dex" ? f.ability : "cha", resist: f.resist === "cha" ? "cha" : "wis" };
  if (!of.quiet) return f;
  const ability = mind(f.ability) ? f.ability : f.ability === "con" ? "wis" : "cha";
  return { ...f, ability, resist: mind(f.resist) ? f.resist : ability === "int" ? "int" : "wis" };
}

/** The higher kind of fight an attack makes of this one, if any. `item`: the weapon, or bare hands. */
export function raisedBy(intent: FightIntent | undefined, item: string | undefined): Aim | undefined {
  const armed = !!item && item !== BARE_HANDS;
  if (intent?.aim === "spar") return armed ? "kill" : "brawl";
  return intent?.aim === "brawl" && armed ? "kill" : undefined;
}

/** What the latest message makes of a match or a brawl: a real attack, hit or miss, is no part of either. */
export function raisedTo(m: Message, intent: FightIntent | undefined, characters: Record<ID, Character>): Aim | undefined {
  const s = m.swipes[m.activeSwipe];
  const events = s?.events ?? [];
  if (!canYield(intent)) return undefined;
  if (turnsDeadly(events, characters)) return "kill";
  if (intent?.aim !== "spar") return undefined;
  const cast = m.action?.kind === "cast" || s?.plan?.action?.kind === "cast";
  return events.some((e) => (e.type === "roll" && / vs .+ \(AC /.test(e.label)) || (e.type === "hp" && e.delta < 0 && (cast || events.some((x) => x.type === "stunt")))) ? "brawl" : undefined;
}

/** Someone who has had enough gives up, rather than fight until they fall. */
export const canYield = (intent?: FightIntent) => intent?.aim === "brawl" || intent?.aim === "spar";
/** No weapons or magic: a brawl, or a match that is wrestling or the like by its own words. */
export const fistsOnly = (intent?: FightIntent) => intent?.aim === "brawl" || (intent?.aim === "spar" && /\b(wrestl\w*|grappl\w*|box(ing|es)?|fist\w*|bare[- ]?(hand|knuckle)\w*|unarmed|pugil\w*)\b/i.test(intent.detail ?? ""));

/** The contests of taking hold of someone, and of taking what's theirs. */
export const GRAB = "Grab hold";
export const SNATCH = "Snatch";
/** Reasons on what a thief takes, so it can be found again. */
export const STOLEN = "stolen by ";

/** Held in a way that lets them be led off. */
const FAST = /\b(restrained(?! (?:left |right )?(?:hand|head|back|chest|body|wings|tail)\b)|grappled|bound|pinned|chained|entangled)\b/i;
/** Someone has hold of them, and they have had a turn to get free. */
export const isCaught = (st: ParticipantState, round: number) => (st.effects ?? []).some((a) => FAST.test(a.effect.name) && a.round < round);
export const isHeld = (st: ParticipantState) => st.conditions.some((x) => FAST.test(x));

/** The health at which someone gives up in a brawl or a match: a quarter, or half of what they came with if that's less. */
export function yieldsAt(c: Character, st: ParticipantState): number {
  const def = resourceDef(c, HP);
  if (!def) return 0;
  const max = barMax(def, st);
  return Math.max(1, Math.floor(Math.min(max / 4, (st.resources[HP] ?? max) / 2)));
}

/** Out of the fight: down, or in a brawl or a match, battered enough to give up. */
export function isOut(c: Character, st: ParticipantState, intent?: FightIntent): boolean {
  if (isDown(c, st)) return true;
  const def = resourceDef(c, HP);
  if (!canYield(intent) || !def) return false;
  const max = barMax(def, st);
  return (st.resources[HP] ?? max) <= (intent?.low?.[c.id] ?? Math.max(1, Math.floor(max / 4)));
}

/** A blade was drawn, or a blow struck that no brawl calls for. */
export function turnsDeadly(events: GameEvent[], characters: Record<ID, Character>): boolean {
  // A free move of a brawl is never that.
  if (events.some((e) => e.type === "contest" && e.free)) return false;
  return events.some((e) => {
    const with_ = e.type === "roll" ? e.label.match(/^(.+) vs .+ \(AC /)?.[1] : undefined;
    if (e.type === "roll" && with_ && with_ !== "Unarmed strike" && !characters[e.actorId ?? ""]?.spells.some((s) => s.name === with_)) return true;
    if (e.type !== "hp" || e.delta >= 0) return false;
    const def = characters[e.actorId] && resourceDef(characters[e.actorId], HP);
    return !!def && e.reason !== "Unarmed strike" && -e.delta >= barMax(def) / 2;
  });
}

const what = (c: Character) => `${c.stats.className ?? ""} ${c.name} ${c.description.slice(0, 160)}`;
export const isGuard = (c: Character) => /\b(guards?|guards(man|woman)|watch(man|woman)|(city|town|night) watch|constable|sheriff|bailiff|warden|gaoler|jailer)\b/i.test(what(c)) && !/\b(former|retired|ex-?)\s*(\w+\s)?(guard|watch|sheriff|constable|warden)/i.test(what(c));
export const isThief = (c: Character) => /\b(thief|bandit|robber|brigand|cutpurse|pickpocket|highway(man|woman)|mugger|burglar|footpad)\b/i.test(what(c));

/** What a thief would go for: the thing the fight is over, else coins, else the best thing not worn or needed. */
export function lootOf(st: ParticipantState, detail = ""): { item?: Item; coins?: number } | null {
  const words = (s: string) => (s.toLowerCase().match(/\p{L}{4,}/gu) ?? []);
  const wanted = new Set(words(detail));
  const free = st.inventory.filter((i) => i.kind !== "quest" && i.quantity > 0 && !boundTo(i, rulesOf(undefined)));
  const named = free.find((i) => words(i.name).some((w) => wanted.has(w)));
  if (named) return { item: named };
  if (st.coins) return { coins: Math.ceil(st.coins / 2) };
  const best = free.filter((i) => !i.equipped).sort((a, b) => (b.value ?? 0) - (a.value ?? 0))[0];
  return best ? { item: best } : null;
}

export const lootName = (l: { item?: Item; coins?: number }) => l.item?.name ?? "coins";

/** Something changes hands: out of one pack and into another. */
export function takeEvents(from: Character, to: Character, loot: { item?: Item; coins?: number }): GameEvent[] {
  const [lost, got] = [`${STOLEN}${to.name}`, `stolen from ${from.name}`];
  if (loot.coins) return [{ type: "coins", actorId: from.id, delta: -loot.coins, reason: lost }, { type: "coins", actorId: to.id, delta: loot.coins, reason: got }];
  if (!loot.item) return [];
  const item = handed(loot.item, 1, rulesFor(from), wareFields);
  // From here on it's known whose it was. What they had from a thief themselves is still someone else's.
  const marked = item.owners ? item : { ...item, owners: [{ id: from.id, name: from.name, n: 1 }] };
  return [
    { type: "item", actorId: from.id, itemName: loot.item.name, delta: -1, reason: lost, item },
    { type: "item", actorId: to.id, itemName: loot.item.name, delta: 1, reason: got, item: marked },
  ];
}

export const PLANTED = "planted by ";
/** One of these slipped into someone else's things. */
export function plantEvents(from: Character, to: Character, what: Item): GameEvent[] {
  const item = handed(what, 1, rulesFor(from), wareFields, false, to.id);
  return [
    { type: "item", actorId: from.id, itemName: what.name, delta: -1, reason: `planted on ${to.name}`, item },
    { type: "item", actorId: to.id, itemName: what.name, delta: 1, reason: `${PLANTED}${from.name}`, item },
  ];
}

export interface Theft {
  from: ID;
  by: ID;
  loot: { item?: Item; coins?: number };
}

/** What was taken from anyone since this message. */
export function theftsIn(chat: Chat, characters: Record<ID, Character>, since: number): Theft[] {
  return chat.messages.slice(since).flatMap((m) =>
    (m.swipes[m.activeSwipe]?.events ?? []).flatMap((e): Theft[] => {
      if ((e.type !== "coins" && e.type !== "item") || e.delta >= 0 || !e.reason.startsWith(STOLEN)) return [];
      const by = chat.participants.map((p) => characters[p.characterId]).find((c) => c?.name === e.reason.slice(STOLEN.length));
      return by ? [{ from: e.actorId, by: by.id, loot: e.type === "coins" ? { coins: -e.delta } : { item: { kind: "misc", description: "", ...e.item, id: "", name: e.itemName, quantity: 1 } } }] : [];
    }),
  );
}

/** What the fight is for, told to whoever acts or writes in it. */
export function fightLine(intent: FightIntent | undefined, foes: string[], player: string): string {
  if (!intent || !foes.length) return "";
  const who = foes.join(" and ");
  const means = foes.length > 1 ? "mean" : "means";
  const why = intent.detail ? ` (${intent.detail})` : "";
  switch (intent.aim) {
    case "kill":
      return `What this fight is for: ${who} ${means} to kill${why}.`;
    case "seize":
      return `What this fight is for: ${who} ${means} to take ${player} alive and lead them off${why}, not to kill.`;
    case "steal":
      return `What this fight is for: ${who} ${means} to rob ${player}${why} and get away with it, not to kill.`;
    case "brawl":
      return `What this fight is for: a brawl${why}. Fists, shoves and curses, no blades, and nobody means to kill.`;
    case "spar":
      if (intent.join) return `This is no fight: ${player} is trying to talk someone round${why}. They are in two minds, and say what holds them back and what would change it. They don't agree or refuse for good yet: the game says how it ends.`;
      return `This is no fight but a contest or a shared moment${why}, and everyone is in it of their own free will. Nobody is hurt by it. Whoever is less taken with it may turn a move aside, answer in kind, or stop. Let the scene decide its mood: sport, argument, wit, warmth.`;
  }
}

export type Stance = "helps the player" | "helps the other side" | "stays out of it";
export const STANCES: Stance[] = ["stays out of it", "helps the player", "helps the other side"];

/** Whether someone would really take this side, going by how they feel: a stranger stays out of it. */
export function wouldTake(stance: Stance, c: Character, states: States, player: ID, foes: Character[]): boolean {
  const forYou = scoreOf(states, c.id, player);
  const forThem = Math.max(...foes.map((f) => scoreOf(states, c.id, f.id)), -100);
  const kind = natureOf(c).caring > 0 || isGuard(c);
  if (stance === "helps the player") return forYou > -5 && (forYou >= 6 || forThem <= -20 || kind);
  if (stance === "helps the other side") return forYou < 21 && (forThem >= 6 || forYou <= -20 || (kind && forYou < 6));
  return true;
}

export interface Weighed {
  aim: Aim;
  agreed: boolean;
  detail: string;
  sides: { name: string; stance: Stance }[];
}

/** What the model read, held against how the fight really began. */
export function settleIntent(r: Partial<Weighed> | undefined, a: { characters: Record<ID, Character>; states: States; player: Character; foes: Character[]; near: Character[]; opening: GameEvent[]; given?: FightIntent }): { intent: FightIntent; allies: Character[]; joins: Character[] } {
  const deadly = turnsDeadly(a.opening, a.characters);
  let aim: Aim = a.given?.aim ?? (r?.aim && AIMS[r.aim] ? r.aim : deadly || a.foes.every(isMonsterCharacter) ? "kill" : "brawl");
  // Sport takes both sides agreeing to it. Weapons are part of many a match, so they prove nothing.
  if (!a.given && (aim === "brawl" || aim === "spar")) aim = r?.agreed ? "spar" : "brawl";
  if (aim === "brawl" && deadly) aim = "kill";
  const detail = a.given?.detail || r?.detail?.trim().replace(/[.\s]+$/, "") || undefined;
  const low = Object.fromEntries([a.player, ...a.foes, ...a.near].filter((c) => a.states[c.id]).map((c) => [c.id, yieldsAt(c, a.states[c.id])]));
  // Nobody steps into a friendly match.
  const takes = (stance: Stance) => (aim === "spar" ? [] : a.near).filter((c) => r?.sides?.find((s) => s.name === c.name)?.stance === stance && wouldTake(stance, c, a.states, a.player.id, a.foes));
  return { intent: { aim, ...(detail && { detail }), ...(canYield({ aim }) && { low }) }, allies: takes("helps the player"), joins: takes("helps the other side") };
}
