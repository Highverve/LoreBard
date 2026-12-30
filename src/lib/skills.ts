/**
 * Skill points: a new level brings some, to strengthen an action or learn one
 * of the world's. Actions are also learned in the story, from someone who
 * knows them, and from items that teach them. All of it is read back from the
 * chat's events, so an adventure's lessons never touch the character's sheet.
 */
import type { Character, Chat, GameEvent, ID, ParticipantState, RuleAction, Rules, Spell } from "../types";
import { isTried } from "./actiontypes";
import { raceOf } from "./body";
import { averageDice, realDice } from "./dice";
import { levelRules } from "./levels";
import { resistOf } from "./mechanics";
import { barsOf, costText, rulesFor, withBars } from "./rules";
import { rankBonus, weaponKind, weaponSkill } from "./weapons";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// ---------------------------------------------------------------------------
// What someone has learned in a chat
// ---------------------------------------------------------------------------

export interface Lessons {
  /** Ranks by action id. */
  ranks: Record<ID, number>;
  learned: Spell[];
}
type Taught = Extract<GameEvent, { type: "train" | "learn" }>;
const kept = new Map<ID, { events: Taught[]; out: Record<ID, Lessons> }>();

/** What each one has learned and strengthened so far. The same object until that changes. */
export function lessonsIn(chat: Chat): Record<ID, Lessons> {
  const events: Taught[] = [];
  for (const m of chat.messages) for (const e of m.swipes[m.activeSwipe]?.events ?? []) if (e.type === "train" || e.type === "learn") events.push(e);
  const hit = kept.get(chat.id);
  if (hit && hit.events.length === events.length && hit.events.every((e, i) => e === events[i])) return hit.out;
  const out: Record<ID, Lessons> = {};
  for (const e of events) {
    const l = (out[e.actorId] ??= { ranks: {}, learned: [] });
    if (e.type === "train") l.ranks[e.action] = (l.ranks[e.action] ?? 0) + e.amount;
    else if (!l.learned.some((s) => same(s.name, e.action.name))) l.learned.push(e.action);
  }
  kept.set(chat.id, { events, out });
  return out;
}

/** Their actions with the ones they learned, each as strong as they have made it. */
export function withLessons(spells: Spell[], l: Lessons | undefined, rules: Rules): Spell[] {
  if (!l) return spells;
  return [...spells, ...l.learned.filter((s) => !spells.some((x) => same(x.name, s.name)))].map((s) => ranked(s, l.ranks[s.id] ?? 0, rules));
}

// ---------------------------------------------------------------------------
// Ranks
// ---------------------------------------------------------------------------

/** An action as it was before any rank. */
export const plainOf = (s: Spell): Spell => s.plain ?? s;
/** Whether using it takes a roll that can go against them. */
const rolls = (s: Spell, rules: Rules) => (s.effect === "damage" && !!realDice(s.dice)) || !!resistOf(s, rules) || isTried(s, rules);

/** "1d8+3" and 2 → "1d8+5". */
function plus(dice: string, n: number): string {
  const tail = /^(.*\d*d\d+(?:k[hl]\d+)?)([+-]\d+)$/i.exec(dice.replace(/\s+/g, ""));
  const flat = (tail ? Number(tail[2]) : 0) + n;
  return `${tail ? tail[1] : dice.replace(/\s+/g, "")}${flat > 0 ? `+${flat}` : flat || ""}`;
}

/** An action at a rank: better rolls and a fifth more from its dice with each. One without either costs a tenth less instead. */
export function ranked(given: Spell, rank: number, rules: Rules): Spell {
  const s = plainOf(given);
  if (rank <= 0) return s;
  const dice = realDice(s.dice) && s.effect !== "utility" ? s.dice! : undefined;
  if (dice) return { ...s, rank, plain: s, dice: plus(dice, Math.max(rank, Math.round((averageDice(dice) * rank) / 5))) };
  if (rolls(s, rules)) return { ...s, rank, plain: s };
  const less = (amount: string) => {
    const n = -Number(amount);
    return n > 1 ? String(-Math.max(Math.ceil(n / 2), n - Math.max(rank, Math.round((n * rank) / 10)))) : amount;
  };
  return { ...s, rank, plain: s, ...withBars(barsOf(s).map((b) => (b.on === "target" ? b : { ...b, amount: less(b.amount) }))) };
}

/** What going from one rank to another does: "1d8 → 1d8+1, +1 to rolls". Empty: nothing. */
export function rankText(given: Spell, from: number, to: number, c: Character): string {
  const rules = rulesFor(c);
  const [a, b] = [ranked(given, from, rules), ranked(given, to, rules)];
  const [was, now] = [costText(a, c, rules), costText(b, c, rules)];
  return [a.dice !== b.dice && `${a.dice} → ${b.dice}`, to > from && rolls(plainOf(given), rules) && `+${to - from} to rolls`, was !== now && `${was} → ${now}`].filter(Boolean).join(", ");
}
/** Whether another rank would do anything, and the world allows it. */
export const canStrengthen = (s: Spell, rank: number, c: Character) => rank < levelRules(rulesFor(c)).ranks && !!rankText(s, rank, rank + 1, c);

/** Something skill points can go into: an action, or a kind of weapon. */
export interface Trainable {
  id: ID;
  name: string;
  rank: number;
  /** Set for an action. */
  spell?: Spell;
  /** What so many more ranks do. */
  text: (more: number) => string;
  /** Whether there is a rank after this one. */
  can: (rank: number) => boolean;
}
/** Their actions, the kinds of weapons they carry, and bare hands. */
export function trainables(c: Character, st: ParticipantState | undefined): Trainable[] {
  const rules = rulesFor(c);
  const at = (id: ID) => st?.trained?.[id] ?? 0;
  const actions = c.spells.map((s): Trainable => ({ id: s.id, name: s.name, rank: at(s.id), spell: s, text: (n) => rankText(s, at(s.id), at(s.id) + n, c), can: (rank) => canStrengthen(s, rank, c) }));
  const arms = new Map<ID, Trainable>();
  for (const i of [...(st?.inventory ?? []).filter((x) => x.kind === "weapon" && realDice(x.dice)), undefined]) {
    const kind = weaponKind(i, rules);
    const id = weaponSkill(kind);
    const dice = i?.dice ?? "1d2";
    if (!arms.has(id)) arms.set(id, { id, name: kind.name, rank: at(id), text: (n) => `+${n} to hit, +${rankBonus(dice, at(id) + n) - rankBonus(dice, at(id))} damage`, can: (rank) => rank < levelRules(rules).ranks });
  }
  return [...actions, ...arms.values()];
}

// ---------------------------------------------------------------------------
// Points and learning
// ---------------------------------------------------------------------------

/** Skill points they have earned in this adventure and not used yet. */
export function skillsLeft(c: Character, st: ParticipantState | undefined): number {
  const { skills, skillEvery } = levelRules(rulesFor(c));
  const by = (level: number) => Math.floor(Math.max(0, level) / Math.max(1, skillEvery));
  return Math.max(0, skills * (by(st?.level ?? c.stats.level) - by(c.stats.level)) - (st?.skillsSpent ?? 0));
}

/** Actions of the world that have to be learned. */
export const lessonsOf = (rules: Rules): RuleAction[] => rules.actions.filter((a) => !a.everyone && a.name.trim());
export const knowsAction = (c: Character, st: ParticipantState | undefined, name: string) => [...c.spells, ...(st?.learned ?? [])].some((s) => same(s.name, name));
/** Something they could learn: new to them, and not in another race's blood. */
export function canLearn(c: Character, st: ParticipantState | undefined, action: Spell): boolean {
  if (knowsAction(c, st, action.name)) return false;
  const rules = rulesFor(c);
  const born = (rules.races ?? []).filter((r) => r.actions?.includes(action.id));
  return !born.length || born.some((r) => r.id === raceOf(c, rules)?.id);
}

/** What someone who isn't you puts their points into: what hurts and heals first, a little at a time. */
export function chooseSkills(c: Character, st: ParticipantState): Record<ID, number> {
  const rules = rulesFor(c);
  const out: Record<ID, number> = {};
  const at = (t: Trainable) => t.rank + (out[t.id] ?? 0);
  // Whoever has a weapon or a harmful action doesn't practise with their fists.
  const fists = weaponSkill(weaponKind(undefined, rules));
  const all = trainables(c, st).filter((t) => t.id !== fists);
  const worth = ({ spell: s, ...t }: Trainable) => (!s || (realDice(s.dice) && s.effect !== "utility") ? 1.5 : rolls(plainOf(s), rules) ? 1 : 0) - at(t);
  for (let left = skillsLeft(c, st); left > 0; left--) {
    const open = all.filter((t) => t.can(at(t)));
    if (!open.length) break;
    const best = open.reduce((a, b) => (worth(b) > worth(a) ? b : a));
    out[best.id] = (out[best.id] ?? 0) + 1;
  }
  return out;
}

/** The action an item's words say it teaches: "Teaches Healing Word". */
export function taughtBy(text: string | undefined, rules: Rules): ID | undefined {
  const m = /\bteach(?:es)?\b(.*)/i.exec(text ?? "");
  return m ? [...lessonsOf(rules)].sort((a, b) => b.name.length - a.name.length).find((a) => m[1].toLowerCase().includes(a.name.trim().toLowerCase()))?.id : undefined;
}
