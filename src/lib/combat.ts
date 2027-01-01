/**
 * Fights, in rounds: you act, then your companions, then the creatures. A
 * fight begins and ends with an event on the message that caused it, and
 * whose turn it is follows from the messages since, so undoing, swiping or
 * forking the story takes the fight along.
 */
import { placeFor, slotsOf } from "./body";
import type { Aim, Character, Chat, FightIntent, FreeMove, GameEvent, ID, Item, Message, ParticipantState } from "../types";
import { BARE_HANDS, HP, asMeant, fists, healDice, healsHp, resistOf, resourceDef, type Action, type States } from "./mechanics";
import { isSlow } from "./actiontypes";
import { wield } from "./weapons";
import { barsFor, blockedBy, costText, effectOf, heldBy, rulesFor, usesText } from "./rules";
import { opposed, recentBlows } from "./gameai";
import { difficultyOf } from "./difficulty";
import { isMonsterCharacter, isPeaceful } from "./monsters";
import { isPresent } from "./scene";
import { OVERPOWER, lengthOf, canYield, isOut, raisedBy, raisedTo, theftsIn } from "./intent";

/** The contest of an ambush: your Dexterity against the most watchful one's Wisdom. */
export const SNEAK = "Sneak attack";
/** Who notices whom first: your most watchful one's Wisdom against their Dexterity. */
export const SPOT = "Lookout";

type FightEvent = Extract<GameEvent, { type: "combat" }>;

export interface Fight {
  /** The message it began on. */
  from: number;
  /** Who it's against. Missing in fights begun before this was kept: then it's worked out from the blows. */
  foes?: Set<ID>;
  /** Begun unseen: its foes lose their first turn, and their kind only notice after it. */
  unseen?: boolean;
  /** They came out of nowhere: they act before your first turn. */
  caught?: boolean;
  /** What it's for, once known. */
  intent?: FightIntent;
  /** The model has read that, and who takes sides. */
  weighed?: boolean;
  /** Bystanders who took your side. */
  allies: Set<ID>;
  /** The foe whose offer of a truce waits for your answer. */
  offer?: ID;
  /** The round you last asked for one in, and the round a foe last did: once each per round, and foes less often. */
  asked?: number;
  begged?: number;
  /** The free moves made for it as it stands, and the message its aim was settled on. */
  moves?: FreeMove[];
  theirs?: FreeMove[];
  /** What it really is, in a word or two. */
  called?: string;
  /** Your turns taken when they were made. */
  madeAt?: number;
  /** Of words or wits: nothing for a fight's music. */
  quiet?: boolean;
  settled: number;
  /** Your turns taken before that. */
  before: number;
  /** A match nobody keeps score of. */
  unscored?: boolean;
  /** What ends it, where that was agreed. */
  ends?: string;
  doer?: FightEvent["doer"];
  /** In a match: the moves each has won. */
  points: Record<ID, number>;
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
      if (e.change === "start") fight = { from: i, foes: e.ids && new Set(e.ids), unseen: e.unseen, caught: e.caught, intent: e.intent, weighed: e.weighed, allies: new Set(), settled: i, before: 0, points: {}, turns: 0, acted: new Set() };
      else if (e.change === "intent" && fight) {
        // Another kind of fight, or about something else: other moves, and a new count.
        fight.intent = e.intent ?? fight.intent;
        [fight.moves, fight.theirs, fight.called, fight.quiet, fight.unscored, fight.points, fight.settled, fight.before] = [undefined, undefined, undefined, undefined, undefined, {}, i, fight.turns], ([fight.ends, fight.doer] = [undefined, undefined]);
      } else if (e.change === "moves" && fight) [fight.moves, fight.theirs, fight.called, fight.quiet, fight.unscored, fight.madeAt, fight.ends, fight.doer] = [e.moves, e.theirs, e.called, e.quiet, e.unscored, e.rounds ?? 0, e.ends ?? fight.ends, e.doer ?? fight.doer];
      else if (e.change === "offer" && fight) {
        if (e.ids?.[0] === chat.playerCharacterId) fight.asked = fight.turns;
        else [fight.offer, fight.begged] = [e.ids?.[0], fight.turns];
      } else if ((e.change === "refuse" || e.change === "agree") && fight) fight.offer = undefined;
      else if (e.change === "join" && e.side) for (const id of e.ids ?? []) fight?.allies.add(id);
      else if (e.change === "join") for (const id of e.ids ?? []) (fight?.foes?.add(id), fight?.allies.delete(id));
      else if (e.change === "leave") for (const id of e.ids ?? []) fight?.foes?.delete(id);
    }
    if (fight) {
      // The throw that began it counts too.
      for (const e of eventsOf(chat, i)) if (e.type === "contest" && e.won && (e.free || e.label === OVERPOWER)) fight.points[e.actorId] = (fight.points[e.actorId] ?? 0) + 1;
      if (m.turn) {
        fight.turns++;
        // Going on with the fight is an answer too.
        if (!marks.some((e) => e.change === "offer")) fight.offer = undefined;
        fight.acted = new Set(chat.playerCharacterId ? [chat.playerCharacterId] : []);
      } else if (m.role === "character" && m.characterId && !m.aside) fight.acted.add(m.characterId);
    }
    if (marks.some((e) => e.change === "end")) fight = null;
  });
  return fight;
}

/** How many rounds a contest lasts at most. Where something else was to end it, that gets its time. */
export const roundsOf = (fight: Pick<Fight, "intent" | "ends">) => lengthOf(fight.intent) * (fight.ends ? 2 : 1);

/** The score of a match, your side first; nothing where none is kept. */
export function scoreIn(fight: Fight, { party, foes }: Pick<Sides, "party" | "foes">): [number, number] | undefined {
  if (fight.intent?.aim !== "spar" || fight.unscored) return undefined;
  const sum = (side: Character[]) => side.reduce((n, c) => n + (fight.points[c.id] ?? 0), 0);
  return [sum(party), sum(foes)];
}

export interface Sides {
  /** You first, then your group, then others here on your side. */
  party: Character[];
  foes: Character[];
  /** Those here who are no part of it: creatures, and in a fight between people whoever hasn't picked a side. */
  bystanders: Character[];
}

/** Everyone in the fight by side, the fallen included. */
export function sidesOf(chat: Chat, characters: Record<ID, Character>, fight?: Fight | null): Sides {
  const me = chat.playerCharacterId;
  const blows = recentBlows({ chat, characters }, chat.messages.length, fight?.from);
  const here = chat.participants.filter((p) => isPresent(p) && characters[p.characterId]);
  const lead = me ?? here.find((p) => p.status === "group")?.characterId;
  const foes = here.filter((p) => fight?.foes ? fight.foes.has(p.characterId) : p.characterId !== lead && !!lead && opposed({ chat, characters }, lead, p.characterId, blows)).map((p) => characters[p.characterId]);
  // Against creatures everyone here is on your side. Between people, only those who chose it.
  const among = !!fight?.foes && [...fight.foes].some((id) => characters[id] && !isMonsterCharacter(characters[id]));
  const ours = (p: (typeof here)[number]) => !among || p.characterId === me || p.status === "group" || fight!.allies.has(p.characterId);
  const rank = (id: ID, status: string) => (id === me ? 0 : status === "group" ? 1 : 2);
  const party = here
    .filter((p) => !foes.some((f) => f.id === p.characterId) && !isMonsterCharacter(characters[p.characterId]) && ours(p))
    .sort((a, b) => rank(a.characterId, a.status) - rank(b.characterId, b.status))
    .map((p) => characters[p.characterId]);
  const bystanders = here.map((p) => characters[p.characterId]).filter((c) => !foes.includes(c) && !party.includes(c));
  return { party, foes, bystanders };
}

const standing = (list: Character[], states: States, intent?: FightIntent) => list.filter((c) => states[c.id] && !isOut(c, states[c.id], intent));

/** Who still has a turn before yours comes round again, in order. Those set to act only by hand are left out. */
export function stillToAct(chat: Chat, characters: Record<ID, Character>, states: States, fight: Fight): ID[] {
  if (!fight.turns && !fight.caught) return [];
  const { party, foes } = sidesOf(chat, characters, fight);
  const byHand = new Set(chat.participants.filter((p) => p.turnMode === "manual").map((p) => p.characterId));
  return standing(!fight.turns ? foes : fight.unseen && fight.turns === 1 ? party : [...party, ...foes], states, fight.intent)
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

/** Whether a fight can break out at all in this adventure. */
export const fightsHere = (chat: Chat, characters: Record<ID, Character>) => difficultyOf(chat, rulesFor(characters[chat.playerCharacterId ?? ""] ?? Object.values(characters)[0])).combat;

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
  const up = standing(foes, states, fight?.intent);
  if (!fight) {
    if (!fightsHere(chat, characters)) return null;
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
  if (fight.foes) {
    // A bystander who strikes at your foes, or is struck by them, is with you now.
    const [ours, theirs] = [new Set(party.map((c) => c.id)), new Set(foes.map((c) => c.id))];
    const with_ = [...new Set(recentBlows({ chat, characters }, chat.messages.length, last).flatMap((b) => (theirs.has(b.from) ? [b.to] : theirs.has(b.to) ? [b.from] : [])))].filter((id) => !ours.has(id) && !theirs.has(id) && characters[id] && !isMonsterCharacter(characters[id]));
    if (with_.length) return { type: "combat", change: "join", side: "party", foes: with_.map((id) => characters[id].name), ids: with_ };
  }
  // A real attack makes more of it. How a match opened is what they agreed to, though, and what was settled since stands.
  const raised = fight.weighed && up.length && fight.intent && !eventsOf(chat, last).some((e) => e.type === "combat" && (e.change === "intent" || e.change === "start")) ? raisedTo(chat.messages[last], fight.intent, characters) : undefined;
  if (raised) return { type: "combat", change: "intent", foes: [], intent: { aim: raised, ...(fight.intent!.detail && { detail: fight.intent!.detail }), ...(raised === "brawl" && fight.intent!.low && { low: fight.intent!.low }) } };
  const you = characters[chat.playerCharacterId ?? ""];
  const taken = eventsOf(chat, last).some((e) => e.type === "combat" && e.change === "taken");
  // A brawl or a match is over once you've had enough.
  const spent = canYield(fight.intent) && !!you && !!states[you.id] && isOut(you, states[you.id], fight.intent);
  const score = scoreIn(fight, { party, foes });
  // Decided when its rounds are up, or when the lead can't be caught any more. Level at the end, one more round decides; still level, it's a draw.
  const lead = score ? score[0] - score[1] : 0;
  const rest = roundsOf(fight) - (fight.turns - fight.before);
  const drawn = over && !!score && lead === 0 && rest <= -1;
  const settled = over && (drawn || (lead !== 0 && Math.abs(lead) > rest));
  const [won, beaten] = [settled && lead > 0, settled && lead < 0];
  if (up.length && standing(party, states, fight.intent).length && !taken && !spent && !won && !beaten && !drawn) return null;
  if (!now && !settled && chat.messages[last].turn) return null;
  const away = !up.length && eventsOf(chat, last).concat(last ? eventsOf(chat, last - 1) : []).some((e) => e.type === "scene" && e.change === "leave" && e.reason === LEFT_BEHIND);
  // What was taken left with whoever took it.
  const robbed = theftsIn(chat, characters, fight.from).some((t) => !foes.some((f) => f.id === t.by));
  const lost = fight.intent?.aim === "seize" ? "seized" : fight.intent?.aim === "steal" ? "robbed" : "defeat";
  return endEvent(chat, characters, fight, taken ? "seized" : won ? "victory" : drawn ? "over" : up.length ? lost : away ? "escaped" : robbed ? "robbed" : undefined, states);
}

/** What a fight ended with, in the story. */
export const endLine = (e: FightEvent) => (e.met && e.intent?.aim === "spar" ? `The contest is over (${e.met}): ${e.outcome === "victory" ? "the player's side wins" : e.outcome === "defeat" ? "the other side wins" : "nobody wins"}.` : e.intent?.join ? `${e.beaten?.[0] ?? "They"} ${e.outcome === "victory" ? "is talked round, and agrees to come along." : "isn't talked round, and won't come along for now."}` : e.intent?.aim === "spar" && e.outcome === "victory" ? "The contest is won." : e.intent?.aim === "spar" && e.outcome === "defeat" ? "The contest is lost." : e.intent?.aim === "spar" && e.outcome === "over" ? "The contest ends level." : e.intent?.aim === "spar" && e.outcome === "truce" ? (e.terms === "forced" ? "The other side gives in, for want of a choice and not out of friendship. Nothing is forgiven." : e.terms === "uneasy" ? "They leave it at that, without trusting each other any more than before." : "They leave it at that, on good terms.") : e.outcome === "truce" && e.terms ? (e.terms === "forced" ? "The other side gives up the fight because it is beaten, not because it wants peace." : "Both sides stop fighting. It is a wary truce, and nobody trusts it.") : END_LINES[e.outcome ?? "over"]);

/** Why a foe is gone when your side got away from it. */
export const LEFT_BEHIND = "left behind";

/** The line a fight's end is kept under in the story. Its card says it better, so it's only shown to the model. */
export const END_LINES: Record<NonNullable<FightEvent["outcome"]>, string> = {
  victory: "The fight is won.",
  defeat: "The fight is lost.",
  escaped: "The fight is left behind.",
  over: "The fighting stops.",
  truce: "Both sides agree to a truce, and lower their weapons.",
  seized: "The fight is lost, and they have you.",
  robbed: "The fight is over, and what they took is gone.",
};

/** Whether this message is only the card a fight ended with. */
export const isEndCard = (m: Message | undefined) => m?.role === "system" && !m.action && !m.turn && !!m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "combat" && e.change === "end");

/** Whether a message is the latest thing in the story, but for the card its fight ended with. */
export const isLatest = (chat: Chat, messageId: ID) => {
  const last = chat.messages[chat.messages.length - 1];
  return last?.id === messageId || (isEndCard(last) && chat.messages[chat.messages.length - 2]?.id === messageId);
};

export const startEvent = (foes: Character[], unseen = false, intent?: FightIntent, caught = false): FightEvent => ({ type: "combat", change: "start", foes: foes.map((f) => f.name), ids: foes.map((f) => f.id), ...(unseen && { unseen }), ...(caught && { caught }), ...(intent && { intent }) });

export function endEvent(chat: Chat, characters: Record<ID, Character>, fight: Fight, outcome?: FightEvent["outcome"], states?: States): FightEvent {
  const slain = chat.messages
    .flatMap((_, i) => (i >= fight.from ? eventsOf(chat, i) : []))
    .flatMap((e) => (e.type === "scene" && e.change === "die" && isMonsterCharacter(characters[e.characterId]) ? [characters[e.characterId].name] : []));
  const unseen = fight.unseen && fight.turns <= 1 && slain.length > 0;
  const beaten = states ? sidesOf(chat, characters, fight).foes.filter((c) => !isMonsterCharacter(c) && states[c.id] && isOut(c, states[c.id], fight.intent)).map((c) => c.name) : [];
  return { type: "combat", change: "end", ...(unseen && { unseen }), outcome: outcome ?? (slain.length || beaten.length ? "victory" : "over"), ...(beaten.length && { beaten }), ...(fight.intent && { intent: fight.intent }), rounds: Math.max(1, fight.turns), foes: [...new Set(slain)] };
}

/** One thing you can do with your turn. */
export interface Move {
  key: string;
  name: string;
  kind: "free" | "attack" | "hinder" | "heal" | "other";
  /** The higher kind of fight it makes of a match or a brawl. */
  raises?: Aim;
  /** "1d6+2", "5 Aether". */
  dice?: string;
  cost?: string;
  /** Why it can't be done now. */
  blocked?: string;
  /** Who it's meant for: a foe, someone on your side, or nobody in particular. */
  at: "foe" | "friend" | "self";
  /** Meant for a foe, but it can be aimed at yourself or someone on your side as well. */
  open?: boolean;
  about?: string;
  action: (target: ID) => Action;
}

/** A free move as the engine rolls it. */
export const freeAction = (actor: ID, target: ID, f: FreeMove): Action => ({ kind: "contest", actor, target, ability: f.ability, resist: f.resist, label: f.name, free: true });

/** "Blades, rank 2. +1 against wolves": its kind, their skill at it, and what it does. */
function aboutWeapon(me: Character, st: ParticipantState, i: Item): string {
  const { kind, rank } = wield(me, st, i, undefined);
  return [i.out && (i.out === "broken" ? "Broken" : "Empty"), `${kind.name}${rank ? `, rank ${rank}` : ""}`, i.effect || i.description].filter(Boolean).join(". ");
}

/** Everything a character can do with a turn: weapons, actions, then what they carry. */
export function movesOf(me: Character, st: ParticipantState, intent?: FightIntent, free: FreeMove[] = []): Move[] {
  const brawl = intent?.aim === "brawl";
  const moves: Move[] = free.map((f) => ({ key: `f:${f.name}`, name: f.name, kind: "free", at: "foe", dice: `${f.ability.toUpperCase()} vs ${f.resist.toUpperCase()}`, about: f.about, action: (target) => freeAction(me.id, target, f) }));
  const strike = (name: string, dice: string | undefined, about?: string, blocked?: string) =>
    moves.push({ key: `w:${name}`, name: name === BARE_HANDS ? "Unarmed strike" : name, kind: "attack", raises: raisedBy(intent, name), dice, at: "foe", about, blocked, action: (target) => ({ kind: "use_item", actor: me.id, item: name, target }) });
  if (brawl) strike(BARE_HANDS, fists(me, st, true).damage, "Bare hands: no weapons here");
  for (const i of st.inventory) if (i.kind === "weapon" && i.quantity > 0) strike(i.name, i.dice, aboutWeapon(me, st, i), !slotsOf(me).some((s) => s.fits === "hand") || placeFor(me, st, i) ? undefined : "No hand to hold it with");
  const rules = rulesFor(me);
  for (const s of me.spells.map(asMeant)) {
    const cost = costText(s, me);
    const kind = s.effect === "damage" && s.dice ? "attack" : s.effect === "healing" ? "heal" : resistOf({ ...s, effect: "utility" }, rules) ? "hinder" : "other";
    // Nobody resists it, but it does something to someone else: in a contest that's your opponent.
    const theirs = barsFor(s).target;
    const reaches = kind === "other" && (theirs.some((b) => b.amount.startsWith("-") || intent?.aim === "spar") || !!s.effects?.some((u) => !u.self && effectOf(u, rules) && !effectOf(u, rules)!.good));
    moves.push({
      key: `s:${s.id}`,
      name: s.name,
      kind,
      raises: kind === "attack" && intent?.aim === "spar" ? "brawl" : undefined,
      dice: s.dice,
      cost: [cost !== "free" && cost, usesText(s, st)].filter(Boolean).join(" · ") || undefined,
      blocked: isSlow(s, rules) ? "Takes too long in a fight" : blockedBy(s, me, st),
      at: kind === "heal" || (kind === "other" && !reaches) ? "friend" : "foe",
      ...((kind === "hinder" || reaches) && { open: true }),
      about: s.description,
      action: (target) => ({ kind: "cast", actor: me.id, spell: s.name, target }),
    });
  }
  if (!brawl) strike(BARE_HANDS, fists(me, st, false).damage);
  for (const i of st.inventory)
    if (i.kind === "consumable" && i.quantity > 0)
      moves.push({ key: `i:${i.id}`, name: `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`, kind: healsHp(i, me) ? "heal" : "other", dice: healsHp(i, me) ? healDice(i) : i.dice, at: "friend", blocked: i.out && "Empty", about: i.effect || i.description, action: (target) => ({ kind: "use_item", actor: me.id, item: i.name, target }) });
  const held = heldBy(me, st);
  return held ? moves.map((m) => ({ ...m, blocked: held })) : moves;
}

/** Health as shown on the card; undefined without an HP bar. */
export const hasHp = (c: Character) => !!resourceDef(c, HP);
