/**
 * Levels: how much XP each takes, how far they go, what a new one does to
 * someone's bars, and the attribute points it brings. Each world sets its own.
 * What a level gave is kept on the event that gave it, so changing the rules
 * later never takes a level or a bar away from an adventure under way.
 */
import type { Ability, BarGrowth, BarRule, Character, LevelRules, ParticipantState, Resource, Rules, XpRules } from "../types";
import { bestFor, typeOf } from "./actiontypes";
import { CLASSIC, attributeName, attributeOf, attributesOf, rulesFor } from "./rules";

export const DEFAULT_LEVELS: LevelRules = { cap: 20, first: 100, pace: "even", points: 1, every: 2, top: 20, skills: 1, skillEvery: 1, ranks: 5, learnCost: 2, hp: { add: 4, by: "con" } };
export const levelRules = (rules?: Rules): LevelRules => ({ ...DEFAULT_LEVELS, ...rules?.levels });

/** What brings XP where the world doesn't say otherwise. */
export const DEFAULT_XP: XpRules = { harmless: 2, minion: 5, standard: 10, elite: 30, boss: 100, legendary: 300, main: 150, side: 40, errand: 10, step: 2, place: 2, hard: 2, found: 1 };
export const xpRules = (rules?: Rules): XpRules => ({ ...DEFAULT_XP, ...rules?.levels?.xp });
/** The least and most, and what the adventure's own pace is chosen from. */
export const XP_RATES = [0.5, 1, 1.5, 2, 3, 5];

const PACE: Record<LevelRules["pace"], number> = { fast: 0.5, even: 1, slow: 1.5 };
/** Experience needed to go from this level to the next. */
export const xpToNext = (level: number, rules?: Rules) => {
  const l = levelRules(rules);
  return Math.max(1, Math.round(l.first * Math.max(1, level) ** PACE[l.pace]));
};
export const atCap = (level: number, rules?: Rules) => level >= levelRules(rules).cap;

const modOf = (score: number) => Math.floor((score - 10) / 2);
const twinsOf = (key: Ability, rules: Rules) => (rules.attributes.length ? CLASSIC.filter((x) => x.key !== key && attributeOf(x.key, rules)?.key === key).map((x) => x.key) : []);

/** Their attributes with the points they put in, before anything that only holds for now. */
export function grownAbilities(c: Character, st: ParticipantState | undefined): Character["stats"]["abilities"] {
  const rules = rulesFor(c);
  const out = { ...(c.stats.own ?? c.stats.abilities) };
  for (const [k, n] of Object.entries(st?.raised ?? {})) {
    const key = attributeOf(k, rules)?.key ?? k;
    for (const x of [key, ...twinsOf(key, rules)]) out[x] = (out[x] ?? 10) + n;
  }
  return out;
}

/** How a bar grows; undefined: by a tenth of its size. */
export const growthOf = (r: Pick<Resource, "key">, rules: Rules): BarGrowth | undefined => (r.key === "hp" ? levelRules(rules).hp : (rules.bars.find((b) => b.key === r.key) as BarRule | undefined)?.grows);
/** How much one level adds to a bar's most. */
export function levelGain(r: Resource, abilities: Character["stats"]["abilities"], rules: Rules): number {
  const g = growthOf(r, rules);
  if (!g) return Math.max(1, Math.round(r.max / 10));
  return g.add || g.by ? Math.max(1, g.add + (g.by ? modOf(abilities[g.by] ?? 10) : 0)) : 0;
}

/** What so much XP does: the levels it brings, what they cost, and how the bars grow. */
export function riseBy(c: Character, st: ParticipantState, amount: number): { levels: number; cost: number; bars?: Record<string, number> } {
  const rules = rulesFor(c);
  const { cap } = levelRules(rules);
  let level = st.level ?? c.stats.level;
  let xp = (st.xp ?? 0) + amount;
  let cost = 0;
  let levels = 0;
  while (level < cap && xp >= xpToNext(level, rules)) {
    const need = xpToNext(level, rules);
    xp -= need;
    cost += need;
    level++;
    levels++;
  }
  if (!levels) return { levels, cost };
  const abilities = grownAbilities(c, st);
  return { levels, cost, bars: Object.fromEntries((c.stats.resources ?? []).map((r) => [r.key, levelGain(r, abilities, rules) * levels]).filter(([, n]) => n)) };
}

/** Attribute points they have earned in this adventure and not put anywhere yet. */
export function pointsLeft(c: Character, st: ParticipantState | undefined): number {
  const { points, every } = levelRules(rulesFor(c));
  const by = (level: number) => Math.floor(Math.max(0, level) / Math.max(1, every));
  const due = points * (by(st?.level ?? c.stats.level) - by(c.stats.level));
  return Math.max(0, due - Object.values(st?.raised ?? {}).reduce((n, x) => n + x, 0));
}

/** How much more can go into an attribute. */
export const roomIn = (key: Ability, c: Character, st: ParticipantState | undefined) => Math.max(0, levelRules(rulesFor(c)).top - (grownAbilities(c, st)[key] ?? 10));

/** What raising an attribute does to the bars that grow by it: as if it had been so all along. */
export function barsWith(key: Ability, amount: number, c: Character, st: ParticipantState): Record<string, number> {
  const rules = rulesFor(c);
  const was = grownAbilities(c, st)[key] ?? 10;
  const more = modOf(was + amount) - modOf(was);
  if (more <= 0) return {};
  const level = st.level ?? c.stats.level;
  return Object.fromEntries((c.stats.resources ?? []).filter((r) => { const by = growthOf(r, rules)?.by; return by && attributeOf(by, rules)?.key === key; }).map((r) => [r.key, more * level]));
}

/** What a passing change to their attributes does to the most their bars hold: worked out as if they had grown with it. */
export function barsUnder(abilities: Partial<Record<Ability, number>> | undefined, c: Character, st: ParticipantState): Record<string, number> {
  const rules = rulesFor(c);
  const keyOf = (k: Ability) => attributeOf(k, rules)?.key ?? k;
  /** Two of the six that one attribute stands in for count once: the stronger. */
  const change = (of: Partial<Record<Ability, number>> | undefined, key: string) =>
    Object.entries(of ?? {}).reduce((n, [k, x]) => (keyOf(k as Ability) === key && Math.abs(x ?? 0) > Math.abs(n) ? (x ?? 0) : n), 0);
  const out: Record<string, number> = {};
  for (const r of c.stats.resources ?? []) {
    const by = growthOf(r, rules)?.by;
    const key = by && keyOf(by);
    const amount = key ? change(abilities, key) : 0;
    if (!key || !amount) continue;
    const was = (st.effects ?? []).reduce((n, a) => n + change(a.effect.abilities, key), grownAbilities(c, st)[key] ?? 10);
    const diff = (modOf(was + amount) - modOf(was)) * (st.level ?? c.stats.level);
    if (diff) out[r.key] = diff;
  }
  return out;
}

/** Where someone who isn't you puts their points: into what they are already good at and use, a little at a time. */
export function choosePoints(c: Character, st: ParticipantState): Record<Ability, number> {
  const rules = rulesFor(c);
  const uses: Record<string, number> = {};
  for (const s of c.spells) {
    const by = bestFor(c, typeOf(s, rules));
    const key = by && attributeOf(by, rules)?.key;
    if (key) uses[key] = Math.min(3, (uses[key] ?? 0) + 1);
  }
  const out: Record<Ability, number> = {};
  const all = attributesOf(rules);
  for (let left = pointsLeft(c, st); left > 0; left--) {
    const worth = (k: Ability) => ((c.stats.own ?? c.stats.abilities)[k] ?? 10) + (uses[k] ?? 0) - 1.5 * ((st.raised?.[k] ?? 0) + (out[k] ?? 0));
    const open = all.filter((a) => roomIn(a.key, c, st) > (out[a.key] ?? 0));
    if (!open.length) break;
    const best = open.reduce((a, b) => (worth(b.key) > worth(a.key) ? b : a));
    out[best.key] = (out[best.key] ?? 0) + 1;
  }
  return out;
}

/** "4 and their Constitution modifier", for a line of rules. */
export const growthText = (g: BarGrowth | undefined, rules: Rules) =>
  !g ? "10% of max" : !g.add && !g.by ? "nothing" : [g.add ? String(g.add) : "", g.by ? `the ${attributeName(g.by, rules)} modifier` : ""].filter(Boolean).join(" + ");
