/**
 * What a fight is for: to kill, to seize, to steal or just to brawl, with a
 * detail that goes with it ("to throw you in the city jail"). The model reads
 * it from the scene once, when the fight begins, along with who among the
 * bystanders picks a side; feelings and the rules here keep it honest.
 */
import type { Aim, Character, Chat, FightIntent, GameEvent, ID, Item, ParticipantState } from "../types";
import { HP, barMax, isDown, resourceDef, type States } from "./mechanics";
import { scoreOf } from "./relations";
import { natureOf } from "./gameai";
import { isMonsterCharacter } from "./monsters";

export const AIMS: Record<Aim, { name: string; about: string; now: string }> = {
  kill: { name: "To the death", about: "They mean to kill", now: "Now it is a fight to the death" },
  seize: { name: "To seize", about: "They mean to take you alive: they grab hold of you, then lead you off", now: "Now they mean to take you alive" },
  steal: { name: "To rob", about: "They are after what you carry, and run once they have it", now: "Now they are after what you carry" },
  brawl: { name: "A brawl", about: "Fists only, and whoever is badly battered is out. Draw a blade and it turns deadly", now: "Now it is only a brawl" },
};
export const AIM_KEYS = Object.keys(AIMS) as Aim[];

/** The contests of taking hold of someone, and of taking what's theirs. */
export const GRAB = "Grab hold";
export const SNATCH = "Snatch";
/** Reasons on what a thief takes, so it can be found again. */
const STOLEN = "stolen by ";

/** Held in a way that lets them be led off. */
const FAST = /\b(restrained|grappled|bound|pinned|chained|entangled)\b/i;
/** Someone has hold of them, and they have had a turn to get free. */
export const isCaught = (st: ParticipantState, round: number) => (st.effects ?? []).some((a) => FAST.test(a.effect.name) && a.round < round);
export const isHeld = (st: ParticipantState) => st.conditions.some((x) => FAST.test(x));

/** The health at which someone gives up in a brawl: a quarter, or half of what they came with if that's less. */
export function yieldsAt(c: Character, st: ParticipantState): number {
  const def = resourceDef(c, HP);
  if (!def) return 0;
  const max = barMax(def, st);
  return Math.floor(Math.min(max / 4, (st.resources[HP] ?? max) / 2));
}

/** Out of the fight: down, or in a brawl, battered enough to give up. */
export function isOut(c: Character, st: ParticipantState, intent?: FightIntent): boolean {
  if (isDown(c, st)) return true;
  const def = resourceDef(c, HP);
  if (intent?.aim !== "brawl" || !def) return false;
  const max = barMax(def, st);
  return (st.resources[HP] ?? max) <= (intent.low?.[c.id] ?? Math.floor(max / 4));
}

/** A blade was drawn, or a blow struck that no brawl calls for. */
export function turnsDeadly(events: GameEvent[], characters: Record<ID, Character>): boolean {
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
  const free = st.inventory.filter((i) => i.kind !== "quest" && i.quantity > 0);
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
  const { id: _id, quantity: _n, equipped: _on, ...item } = loot.item;
  return [
    { type: "item", actorId: from.id, itemName: loot.item.name, delta: -1, reason: lost, item },
    { type: "item", actorId: to.id, itemName: loot.item.name, delta: 1, reason: got, item },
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
      return intent.bout ? `What this fight is for: an agreed bout${why}. It is sport: nobody means to kill or maim.` : `What this fight is for: a brawl${why}. Fists, shoves and curses, no blades, and nobody means to kill.`;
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
  const bout = aim === "brawl" && !!r?.agreed;
  if (aim === "brawl" && deadly && !bout) aim = "kill";
  const detail = a.given?.detail || r?.detail?.trim().replace(/[.\s]+$/, "") || undefined;
  const low = Object.fromEntries([a.player, ...a.foes, ...a.near].filter((c) => a.states[c.id]).map((c) => [c.id, yieldsAt(c, a.states[c.id])]));
  const takes = (stance: Stance) => a.near.filter((c) => r?.sides?.find((s) => s.name === c.name)?.stance === stance && wouldTake(stance, c, a.states, a.player.id, a.foes));
  return { intent: { aim, ...(detail && { detail }), ...(bout && { bout }), ...(aim === "brawl" && { low }) }, allies: takes("helps the player"), joins: takes("helps the other side") };
}
