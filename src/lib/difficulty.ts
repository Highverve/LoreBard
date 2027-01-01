/**
 * How hard an adventure is: the levels a world has to choose from, and what
 * each changes. The engine counts it all in; the writer only hears of it when
 * nobody fights at all.
 */
import type { Character, Chat, Difficulty, ID, Monster, PlaceThreat, Rules } from "../types";
import { newId } from "./defaults";

/** Changes nothing. */
const PLAIN: Omit<Difficulty, "id" | "name"> = {
  combat: true,
  hp: 100,
  damage: 100,
  hit: 0,
  heavy: 0,
  tactics: 0,
  flee: 0,
  spawns: 100,
  group: 0,
  threat: 0,
  dark: 0,
  ambush: 100,
  enhanced: 100,
  equipped: 100,
  xp: 100,
  loot: 100,
  checks: 0,
  watch: 0,
  strange: 0,
  steal: 0,
  assist: 50,
};

/** The one adventures are on that were begun before there were any. */
const FIRST = "adept";
export const DEFAULT_DIFFICULTIES: Difficulty[] = [
  { ...PLAIN, id: "peaceful", name: "Peaceful", combat: false, ambush: 0, enhanced: 0, equipped: 0, watch: -2, strange: -4, steal: -2, assist: 75 },
  { ...PLAIN, id: "novice", name: "Novice", hp: 70, damage: 75, hit: -1, heavy: -1, tactics: -1, flee: 1, spawns: 75, group: -1, ambush: 50, enhanced: 50, equipped: 50, watch: -2, strange: -2, steal: -2, assist: 75 },
  { ...PLAIN, id: FIRST, name: "Adept", usual: true },
  { ...PLAIN, id: "master", name: "Master", damage: 115, hit: 1, heavy: 1, tactics: 1, flee: -1, spawns: 140, group: 1, threat: 1, dark: 1, ambush: 150, enhanced: 200, equipped: 200, xp: 125, loot: 125, watch: 2, strange: 2, steal: 2, assist: 25 },
];

/** What a world has to choose from, never none. One saved before a setting existed goes by what its built-in one has, else the plain value. */
export const difficultiesOf = (rules: Pick<Rules, "difficulties">): Difficulty[] => (rules.difficulties?.length ? rules.difficulties.map((d) => ({ ...PLAIN, ...DEFAULT_DIFFICULTIES.find((x) => x.id === d.id), usual: undefined, ...d })) : DEFAULT_DIFFICULTIES);
/** The one a new adventure starts on unless another is picked. */
export const usualDifficulty = (rules: Pick<Rules, "difficulties">): Difficulty => {
  const all = difficultiesOf(rules);
  return all.find((d) => d.usual) ?? all.find((d) => d.id === FIRST) ?? all[0];
};
/** The one an adventure is on. If that was deleted since, or never picked: Adept, else the usual. */
export const difficultyOf = (chat: Pick<Chat, "difficulty"> | undefined, rules: Pick<Rules, "difficulties">): Difficulty => {
  const all = difficultiesOf(rules);
  return all.find((d) => d.id === chat?.difficulty) ?? all.find((d) => d.id === FIRST) ?? usualDifficulty(rules);
};
export const newDifficulty = (from?: Difficulty): Difficulty => ({ ...PLAIN, ...from, id: newId(), name: from ? `${from.name} copy` : "New level", usual: undefined });

/** A creature as it's met on this level. */
export const toughened = (sheet: Monster, d: Difficulty): Monster => (d.hp === 100 ? sheet : { ...sheet, hp: Math.max(1, Math.round((sheet.hp * d.hp) / 100)) });

/** Between creatures that are a danger at all, a step up or down; a safe place stays safe. */
const LADDER: PlaceThreat[] = ["minion", "standard", "elite", "boss", "legendary"];
export function shiftedThreat(t: PlaceThreat, d: Difficulty, night = false): PlaceThreat {
  const at = LADDER.indexOf(t);
  if (at < 0) return t;
  return d.combat ? LADDER[Math.max(0, Math.min(LADDER.length - 1, at + d.threat + (night ? d.dark : 0)))] : "harmless";
}

/** A whole number near `n`, the nearer the likelier, so small numbers can grow a little too. */
export const about = (n: number) => Math.floor(n) + (Math.random() < n - Math.floor(n) ? 1 : 0);

/** How often a foe goes for its heavier (above 0) or lighter attacks, for each step of `heavy`. */
const LEAN = [0, 0.7, 0.9];
/** Which of its attacks a foe has in mind this turn: all of them, or on some levels only the lighter or heavier ones. */
export function inMind<T extends { dice: number }>(means: T[], d: Difficulty, random = Math.random): T[] {
  if (!d.heavy || means.length < 2) return means;
  const [least, most] = [Math.min(...means.map((m) => m.dice)), Math.max(...means.map((m) => m.dice))];
  if (most - least < 0.5) return means;
  const heavy = random() < LEAN[Math.min(2, Math.abs(d.heavy))] === d.heavy > 0;
  return means.filter((m) => m.dice >= (least + most) / 2 === heavy);
}
/** Whom a foe goes for: anyone at all, as it sees fit, or mostly the weakest. */
export function inSight(foes: Character[], hpOf: (id: ID) => number, d: Difficulty, random = Math.random): Character[] {
  if (!d.tactics || foes.length < 2) return foes;
  if (d.tactics < 0) return [foes[Math.floor(random() * foes.length)]];
  return random() < 0.8 ? [[...foes].sort((a, b) => hpOf(a.id) - hpOf(b.id))[0]] : foes;
}
/** What it adds to a foe's wish to run. */
export const fleeLean = (d: Difficulty) => (d.flee > 0 ? 20 : d.flee === -1 ? -25 : d.flee < -1 ? -999 : 0);

/** What the writer is told where nobody fights. */
export const PEACE_BRIEFING = "## No fights\nNobody comes to blows in this adventure: no attacks, no ambushes, nothing out for blood. Whatever is dangerous keeps its distance or can be talked to, and trouble is settled in other ways.";
