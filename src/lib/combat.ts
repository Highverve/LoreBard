/**
 * Fights, in rounds: you act, then your companions, then the creatures. A
 * fight begins and ends with an event on the message that caused it, and
 * whose turn it is follows from the messages since, so undoing, swiping or
 * forking the story takes the fight along.
 */
import type { Character, Chat, GameEvent, ID, Message, ParticipantState } from "../types";
import { BARE_HANDS, HP, healsHp, isDown, resistOf, resourceDef, type Action, type States } from "./mechanics";
import { costText, heldBy, shortOf } from "./rules";
import { opposed, recentBlows } from "./gameai";
import { isMonsterCharacter, isPeaceful } from "./monsters";
import { isPresent } from "./scene";

/** The contest of an ambush: your Dexterity against the most watchful one's Wisdom. */
export const SNEAK = "Sneak attack";

type FightEvent = Extract<GameEvent, { type: "combat" }>;

export interface Fight {
  /** The message it began on. */
  from: number;
  /** Who it's against. Missing in fights begun before this was kept: then it's worked out from the blows. */
  foes?: Set<ID>;
  /** Begun unseen: its foes lose their first turn, and their kind only notice after it. */
  unseen?: boolean;
  /** Your turns taken so far. */
  turns: number;
  /** Who has acted since you last did (you included). */
  acted: Set<ID>;
}

const eventsOf = (chat: Chat, i: number) => chat.messages[i].swipes[chat.messages[i].activeSwipe]?.events ?? [];

/** The fight going on at the end of the story, if any. */
export function fightOf(chat: Chat): Fight | null {
  let fight: Fight | null = null;
  chat.messages.forEach((m, i) => {
    const marks = eventsOf(chat, i).filter((e): e is FightEvent => e.type === "combat");
    for (const e of marks) {
      if (e.change === "start") fight = { from: i, foes: e.ids && new Set(e.ids), unseen: e.unseen, turns: 0, acted: new Set() };
      else if (e.change === "join") for (const id of e.ids ?? []) fight?.foes?.add(id);
      else if (e.change === "leave") for (const id of e.ids ?? []) fight?.foes?.delete(id);
    }
    if (fight) {
      if (m.turn) {
        fight.turns++;
        fight.acted = new Set(chat.playerCharacterId ? [chat.playerCharacterId] : []);
      } else if (m.role === "character" && m.characterId && !m.aside) fight.acted.add(m.characterId);
    }
    if (marks.some((e) => e.change === "end")) fight = null;
  });
  return fight;
}

export interface Sides {
  /** You first, then your group, then others here on your side. */
  party: Character[];
  foes: Character[];
  /** Creatures here that are no part of it. */
  bystanders: Character[];
}

/** Everyone in the fight by side, the fallen included. */
export function sidesOf(chat: Chat, characters: Record<ID, Character>, fight?: Fight | null): Sides {
  const me = chat.playerCharacterId;
  const blows = recentBlows({ chat, characters }, chat.messages.length, fight?.from);
  const here = chat.participants.filter((p) => isPresent(p) && characters[p.characterId]);
  const lead = me ?? here.find((p) => p.status === "group")?.characterId;
  const foes = here.filter((p) => fight?.foes ? fight.foes.has(p.characterId) : p.characterId !== lead && !!lead && opposed({ chat, characters }, lead, p.characterId, blows)).map((p) => characters[p.characterId]);
  const rank = (id: ID, status: string) => (id === me ? 0 : status === "group" ? 1 : 2);
  const party = here
    .filter((p) => !foes.some((f) => f.id === p.characterId) && !isMonsterCharacter(characters[p.characterId]))
    .sort((a, b) => rank(a.characterId, a.status) - rank(b.characterId, b.status))
    .map((p) => characters[p.characterId]);
  const bystanders = here.map((p) => characters[p.characterId]).filter((c) => isMonsterCharacter(c) && !foes.includes(c));
  return { party, foes, bystanders };
}

const standing = (list: Character[], states: States) => list.filter((c) => states[c.id] && !isDown(c, states[c.id]));

/** Who still has a turn before yours comes round again, in order. Those set to act only by hand are left out. */
export function stillToAct(chat: Chat, characters: Record<ID, Character>, states: States, fight: Fight): ID[] {
  if (!fight.turns) return [];
  const { party, foes } = sidesOf(chat, characters, fight);
  const byHand = new Set(chat.participants.filter((p) => p.turnMode === "manual").map((p) => p.characterId));
  return standing(fight.unseen && fight.turns === 1 ? party : [...party, ...foes], states)
    .map((c) => c.id)
    .filter((id) => id !== chat.playerCharacterId && !fight.acted.has(id) && !byHand.has(id) && !heldBy(characters[id], states[id]));
}

/** The round it is now: once everyone has acted, the next one waits for you. */
export const roundOf = (fight: Fight, left: number) => (fight.turns === 0 ? 1 : left ? fight.turns : fight.turns + 1);

/** Hostile creatures here of the same kind as these, still standing and not in the fight. */
export function kinOf(chat: Chat, characters: Record<ID, Character>, states: States, of: ID[], inIt: Iterable<ID> = of): Character[] {
  const sheet = (id: ID) => chat.monsters?.find((m) => m.id === id)?.sheet;
  const kinds = new Set(of.map((id) => sheet(id)?.name).filter(Boolean));
  const already = new Set([...of, ...inIt]);
  const here = chat.participants.filter((p) => isPresent(p) && !already.has(p.characterId) && characters[p.characterId]);
  return standing(here.filter((p) => { const s = sheet(p.characterId); return !!s && kinds.has(s.name) && !isPeaceful(s); }).map((p) => characters[p.characterId]), states);
}

/** Who the latest message struck at. */
export const struckNow = (chat: Chat, characters: Record<ID, Character>) => recentBlows({ chat, characters }, chat.messages.length, chat.messages.length - 1);

/**
 * What the latest message does to the fight: begins it with a blow, brings
 * someone into it, or ends it when one side is out. The end waits until your
 * own last move is told, unless `now`. `over`: the round is, so whoever hadn't
 * noticed an ambush does.
 */
export function fightChange(chat: Chat, characters: Record<ID, Character>, states: States, { now = false, over = false } = {}): FightEvent | null {
  const last = chat.messages.length - 1;
  if (last < 0) return null;
  const fight = fightOf(chat);
  const { party, foes } = sidesOf(chat, characters, fight);
  const up = standing(foes, states);
  if (!fight) {
    if (!up.length || !standing(party, states).length || eventsOf(chat, last).some((e) => e.type === "combat")) return null;
    const sides = new Set([...party, ...foes].map((c) => c.id));
    const struck = recentBlows({ chat, characters }, chat.messages.length, last).some((b) => sides.has(b.from) && sides.has(b.to) && foes.some((f) => f.id === b.from || f.id === b.to));
    return struck ? startEvent(up) : null;
  }
  if (fight.foes) {
    // Struck, or striking, one of your side: they're in it now. So is any hostile creature that just turned up.
    const ours = new Set(party.map((c) => c.id));
    const drawn = new Set(recentBlows({ chat, characters }, chat.messages.length, last).flatMap((b) => (ours.has(b.from) !== ours.has(b.to) ? [ours.has(b.from) ? b.to : b.from] : [])));
    for (const e of eventsOf(chat, last)) {
      if (e.type === "monster" && !isPeaceful(e.instance.sheet)) drawn.add(e.instance.id);
      if (e.type === "scene" && e.change === "enter" && chat.monsters?.some((m) => m.id === e.characterId && !isPeaceful(m.sheet))) drawn.add(e.characterId);
    }
    // One of theirs was struck in plain sight: the rest of its kind come to its aid.
    const pulled = [...drawn].filter((id) => !fight.foes!.has(id));
    for (const c of kinOf(chat, characters, states, pulled, fight.foes)) drawn.add(c.id);
    // An ambush stays unnoticed for one round, if it's over by then.
    if (over && fight.unseen && fight.turns === 1 && up.length) for (const c of kinOf(chat, characters, states, [...fight.foes])) drawn.add(c.id);
    const joining = standing([...drawn].filter((id) => !fight.foes!.has(id) && characters[id]).map((id) => characters[id]), states);
    if (joining.length) return { type: "combat", change: "join", foes: joining.map((c) => c.name), ids: joining.map((c) => c.id) };
  }
  if (up.length && standing(party, states).length) return null;
  if (!now && chat.messages[last].turn) return null;
  const away = !up.length && eventsOf(chat, last).concat(last ? eventsOf(chat, last - 1) : []).some((e) => e.type === "scene" && e.change === "leave" && e.reason === LEFT_BEHIND);
  return endEvent(chat, characters, fight, up.length ? "defeat" : away ? "escaped" : undefined);
}

/** Why a foe is gone when your side got away from it. */
export const LEFT_BEHIND = "left behind";

/** The line a fight's end is kept under in the story. Its card says it better, so it's only shown to the model. */
export const END_LINES: Record<NonNullable<FightEvent["outcome"]>, string> = {
  victory: "The fight is won.",
  defeat: "The fight is lost.",
  escaped: "The fight is left behind.",
  over: "The fighting stops.",
};

/** Whether this message is only the card a fight ended with. */
export const isEndCard = (m: Message | undefined) => m?.role === "system" && !m.action && !m.turn && !!m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "combat" && e.change === "end");

/** Whether a message is the latest thing in the story, but for the card its fight ended with. */
export const isLatest = (chat: Chat, messageId: ID) => {
  const last = chat.messages[chat.messages.length - 1];
  return last?.id === messageId || (isEndCard(last) && chat.messages[chat.messages.length - 2]?.id === messageId);
};

export const startEvent = (foes: Character[], unseen = false): FightEvent => ({ type: "combat", change: "start", foes: foes.map((f) => f.name), ids: foes.map((f) => f.id), ...(unseen && { unseen }) });

export function endEvent(chat: Chat, characters: Record<ID, Character>, fight: Fight, outcome?: FightEvent["outcome"]): FightEvent {
  const slain = chat.messages
    .flatMap((_, i) => (i >= fight.from ? eventsOf(chat, i) : []))
    .flatMap((e) => (e.type === "scene" && e.change === "die" && isMonsterCharacter(characters[e.characterId]) ? [characters[e.characterId].name] : []));
  const unseen = fight.unseen && fight.turns <= 1 && slain.length > 0;
  return { type: "combat", change: "end", ...(unseen && { unseen }), outcome: outcome ?? (slain.length ? "victory" : "over"), rounds: Math.max(1, fight.turns), foes: [...new Set(slain)] };
}

/** One thing you can do with your turn. */
export interface Move {
  key: string;
  name: string;
  kind: "attack" | "hinder" | "heal" | "other";
  /** "1d6+2", "5 Aether". */
  dice?: string;
  cost?: string;
  /** Why it can't be done now. */
  blocked?: string;
  /** Who it's meant for: a foe, someone on your side, or nobody in particular. */
  at: "foe" | "friend" | "self";
  about?: string;
  action: (target: ID) => Action;
}

/** Everything a character can do with a turn: weapons, actions, then what they carry. */
export function movesOf(me: Character, st: ParticipantState): Move[] {
  const moves: Move[] = [];
  const strike = (name: string, dice: string | undefined, about?: string) =>
    moves.push({ key: `w:${name}`, name: name === BARE_HANDS ? "Unarmed strike" : name, kind: "attack", dice, at: "foe", about, action: (target) => ({ kind: "use_item", actor: me.id, item: name, target }) });
  for (const i of st.inventory) if (i.kind === "weapon" && i.quantity > 0) strike(i.name, i.dice, i.effect || i.description);
  for (const s of me.spells) {
    const cost = costText(s, me);
    const short = shortOf(s, me, st);
    const kind = s.effect === "damage" && s.dice ? "attack" : s.effect === "healing" ? "heal" : resistOf({ ...s, effect: "utility" }) ? "hinder" : "other";
    moves.push({
      key: `s:${s.id}`,
      name: s.name,
      kind,
      dice: s.dice,
      cost: cost === "free" ? undefined : cost,
      blocked: short ? `Not enough ${resourceDef(me, short.key)?.name ?? short.key}` : undefined,
      at: kind === "heal" ? "friend" : kind === "other" ? "self" : "foe",
      about: s.description,
      action: (target) => ({ kind: "cast", actor: me.id, spell: s.name, target }),
    });
  }
  if (!moves.some((m) => m.key.startsWith("w:"))) strike(BARE_HANDS, "1d2");
  for (const i of st.inventory)
    if (i.kind === "consumable" && i.quantity > 0)
      moves.push({ key: `i:${i.id}`, name: `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`, kind: healsHp(i, me) ? "heal" : "other", dice: i.dice, at: "friend", about: i.effect || i.description, action: (target) => ({ kind: "use_item", actor: me.id, item: i.name, target }) });
  const held = heldBy(me, st);
  return held ? moves.map((m) => ({ ...m, blocked: held })) : moves;
}

/** Health as shown on the card; undefined without an HP bar. */
export const hasHp = (c: Character) => !!resourceDef(c, HP);
