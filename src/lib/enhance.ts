/**
 * Creatures that stand out from their kind: tougher, quicker, on fire. The
 * game rolls who does as they turn up and counts it all in; the story only
 * hears what it looks like. The mightier can have a title as well.
 */
import type { CatalogItem, Chat, Difficulty, Enhancement, EnhanceRules, ID, Monster, MonsterInstance, Rules, Threat, World } from "../types";
import { armed } from "./arms";
import { difficultyOf, toughened } from "./difficulty";
import { isPeaceful, newInstances } from "./monsters";
import { attributeName, attributeOf, effectOf, rulesOf, scoreIn } from "./rules";

const LIVING = ["Beast", "Humanoid", "Dragon", "Giant", "Monstrosity", "Aberration", "Fey", "Plant"];
const hits = (effect: ID, chance: number) => [{ effect, when: "hit" as const, chance }];

export const DEFAULT_ENHANCED: EnhanceRules = {
  chances: { harmless: 0, minion: 5, standard: 10, elite: 20, boss: 35, legendary: 50 },
  titles: { harmless: 0, minion: 0, standard: 0, elite: 25, boss: 60, legendary: 100 },
  xp: 25,
  loot: 50,
  names: ["the Unforgotten", "the Last", "the Dreaded", "the Lone", "the Elder"],
  list: [
    { id: "en:hulking", name: "Hulking", color: "#f59e0b", text: "Far bigger and heavier than others of its kind", hp: 40, damage: 15, armor: -1, titles: ["the Mountain", "the Wall", "the Breaker"] },
    { id: "en:armored", name: "Armored", color: "#94a3b8", text: "Covered in thick plates that blows glance off", armor: 3, not: ["Ooze"], titles: ["the Unbroken", "the Ironclad", "the Bulwark"] },
    { id: "en:swift", name: "Swift", color: "#38bdf8", text: "Quick enough to be hard to follow with the eye", abilities: { dex: 4 }, hit: 1, not: ["Ooze", "Plant"], titles: ["the Blur", "the Untouched", "the Tireless"] },
    { id: "en:savage", name: "Savage", color: "#f43f5e", text: "Frenzied: it throws itself at its prey and never backs off", damage: 30, fearless: true, titles: ["the Red", "the Butcher", "the Merciless"] },
    { id: "en:venomous", name: "Venomous", color: "#a3e635", text: "Something sickly and dark drips from what it strikes with", effects: hits("fx:poisoned", 50), types: ["Beast", "Dragon", "Monstrosity", "Aberration", "Plant", "Ooze", "Fiend"], titles: ["the Slow Death", "the Bitter", "the Blight"] },
    { id: "en:burning", name: "Burning", color: "#fb923c", text: "Flames lick over it, and it scorches what it touches", effects: hits("fx:burning", 40), types: ["Dragon", "Monstrosity", "Construct", "Elemental", "Undead", "Fiend"], titles: ["the Pyre", "the Cinder", "the Unquenched"] },
    { id: "en:regenerating", name: "Regenerating", color: "#34d399", text: "Its wounds close as you watch", heals: 5, types: [...LIVING, "Undead", "Fiend", "Ooze"], titles: ["the Undying", "the Returning", "the Whole"] },
    { id: "en:cunning", name: "Cunning", color: "#a78bfa", text: "It watches, waits, and picks out the weakest", sneak: 4, preys: true, not: ["Ooze", "Plant", "Construct"], titles: ["the Patient", "the Unseen", "the Watcher"] },
  ],
};

/** What a world has, with what it never changed as it comes. */
export const enhancedRules = (rules: Pick<Rules, "enhanced"> | undefined): EnhanceRules => ({
  ...DEFAULT_ENHANCED,
  ...rules?.enhanced,
  chances: { ...DEFAULT_ENHANCED.chances, ...rules?.enhanced?.chances },
  titles: { ...DEFAULT_ENHANCED.titles, ...rules?.enhanced?.titles },
});
export const newEnhancement = (id: ID): Enhancement => ({ id, name: "New enhancement", color: "#f59e0b", text: "" });

/** Its effects that the world has: one may have been deleted since. */
const usesOf = (e: Enhancement, rules: Rules) => (e.effects ?? []).filter((u) => effectOf(u, rules));
const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);
/** What it does, in one line: "HP +40%, damage +15%, armor −1". */
export function enhancementDoes(e: Enhancement, rules: Rules): string {
  const out = [
    e.hp && `HP ${signed(e.hp)}%`,
    e.damage && `damage ${signed(e.damage)}%`,
    e.armor && `armor ${signed(e.armor)}`,
    e.hit && `to hit ${signed(e.hit)}`,
    ...Object.entries(e.abilities ?? {}).filter(([, n]) => n).map(([k, n]) => `${attributeName(k, rules)} ${signed(n)}`),
    e.sneak && `stealth ${signed(e.sneak)}`,
    e.heals && `heals ${e.heals}% each round`,
    e.fearless && "never flees",
    e.preys && "goes for the weakest",
    ...usesOf(e, rules).map((u) => `${effectOf(u, rules)!.name.toLowerCase()} on a hit${u.chance !== undefined && u.chance < 100 ? ` (${u.chance}%)` : ""}`),
  ].filter(Boolean).join(", ");
  return out ? out[0].toUpperCase() + out.slice(1) : "Changes nothing yet";
}

const words = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
/** Whether one of this kind can have it. A Burning Wisp is burning as it is. */
export const suitsKind = (e: Enhancement, m: Pick<Monster, "name" | "type" | "threat">, rules: Rules): boolean =>
  !!e.name.trim() &&
  enhancementDoes({ ...e }, rules) !== "Changes nothing yet" &&
  (!e.types?.length || e.types.includes(m.type)) &&
  !e.not?.includes(m.type) &&
  (!e.threats?.length || e.threats.includes(m.threat)) &&
  !words(m.name).includes(words(e.name));

/** How one stands out, if it does. */
export type StandsOut = Pick<MonsterInstance, "enhanced" | "title">;
const MIGHTY: Threat[] = ["boss", "legendary"];
/** Rolls whether one of a kind stands out. `taken`: titles this story has had. */
export function standOut(m: Monster, rules: Rules, level: Difficulty, taken: string[] = [], random = Math.random): StandsOut | undefined {
  if (!level.combat || m.threat === "harmless" || isPeaceful(m)) return undefined;
  const r = enhancedRules(rules);
  const chance = (r.chances[m.threat] * level.enhanced) / 100;
  const pick = <T,>(l: T[]): T | undefined => l[Math.floor(random() * l.length)];
  const enhanced: Enhancement[] = [];
  // The mighty get a second try, at half the chance.
  for (const share of MIGHTY.includes(m.threat) ? [1, 0.5] : [1]) {
    if (random() * 100 >= chance * share) break;
    const e = pick(r.list.filter((x) => suitsKind(x, m, rules) && !enhanced.includes(x)));
    if (e) enhanced.push(e);
  }
  const free = (l: string[]) => l.map((t) => t.trim()).filter((t) => t && !taken.includes(t));
  const own = free(enhanced.flatMap((e) => e.titles ?? []));
  const title = level.enhanced > 0 && random() * 100 < r.titles[m.threat] ? pick(own.length ? own : free(r.names)) : undefined;
  return enhanced.length || title ? { ...(enhanced.length && { enhanced: structuredClone(enhanced) }), ...(title && { title }) } : undefined;
}

/** A sheet with what its enhancements change counted in. What only matters in a fight is looked up there. */
export function withEnhancements(m: Monster, list: Enhancement[], rules: Rules): Monster {
  const abilities: Record<string, number> = { ...m.abilities };
  for (const e of list)
    for (const [k, n] of Object.entries(e.abilities ?? {})) {
      const a = attributeOf(k, rules);
      const score = Math.max(1, (a ? scoreIn(abilities, a) : (abilities[k] ?? 10)) + n);
      // A world's own attribute, and the classic one it stands in for.
      for (const key of new Set([k, ...(a ? [a.key, ...a.as] : [])])) if (key === k || key === a?.key || key in m.abilities) abilities[key] = score;
    }
  return {
    ...m,
    hp: Math.max(1, Math.round(m.hp * (1 + list.reduce((n, e) => n + (e.hp ?? 0), 0) / 100))),
    armorClass: Math.max(1, m.armorClass + list.reduce((n, e) => n + (e.armor ?? 0), 0)),
    abilities: abilities as Monster["abilities"],
  };
}

/** What a creature of the story is like without what sets it apart: for more of its kind. */
export const plainSheet = (i: MonsterInstance): Monster => ({ ...i.sheet, ...i.plain });

/** Creatures as they turn up: as hard as the adventure is, now and then with one that stands out to lead them, and some with gear on them. */
export function comeForth(chat: Chat, world: Pick<World, "rules" | "crafting"> | undefined, sheet: Monster, count: number, { already = [], told = "", catalog = [] }: { already?: MonsterInstance[]; told?: string; catalog?: CatalogItem[] } = {}): MonsterInstance[] {
  const rules = rulesOf(world);
  const level = difficultyOf(chat, rules);
  const plain = toughened(sheet, level);
  const taken = [...(chat.monsters ?? []), ...already].flatMap((i) => (i.title ? [i.title] : []));
  const lead = count > 0 ? standOut(sheet, rules, level, taken) : undefined;
  const best = lead && { ...lead, sheet: withEnhancements(plain, lead.enhanced ?? [], rules), ...(lead.enhanced && { plain: { hp: plain.hp, armorClass: plain.armorClass, abilities: plain.abilities } }) };
  return newInstances(chat, plain, count, already, told, catalog, best, enhancedRules(rules).list.map((e) => e.name)).map((i) => {
    const gear = armed(i.sheet, world, catalog, level, i.pack);
    return gear.length ? { ...i, pack: [...(i.pack ?? []), ...gear] } : i;
  });
}

// ---------------------------------------------------------------------------
// What it comes to in play
// ---------------------------------------------------------------------------

export const enhancementsOf = (chat: Pick<Chat, "monsters">, id: ID): Enhancement[] => chat.monsters?.find((m) => m.id === id)?.enhanced ?? [];
const sum = (l: Enhancement[], key: "damage" | "hit" | "sneak") => l.reduce((n, e) => n + (e[key] ?? 0), 0);
/** What a blow of theirs comes to, against the usual. */
export const mightOf = (chat: Pick<Chat, "monsters">, id: ID) => Math.max(0, 1 + sum(enhancementsOf(chat, id), "damage") / 100);
export const aimOf = (chat: Pick<Chat, "monsters">, id: ID) => sum(enhancementsOf(chat, id), "hit");
export const stealthOf = (chat: Pick<Chat, "monsters">, id: ID) => sum(enhancementsOf(chat, id), "sneak");
/** What a blow of theirs can bring on. */
export const bringsOn = (chat: Pick<Chat, "monsters">, id: ID) => enhancementsOf(chat, id).flatMap((e) => e.effects ?? []);
/** What beating one is worth, and what it leaves, against the usual. */
export const extraXp = (chat: Pick<Chat, "monsters">, id: ID, rules: Rules) => 1 + (enhancementsOf(chat, id).length * enhancedRules(rules).xp) / 100;
export const extraLoot = (m: MonsterInstance, rules: Rules) => 1 + ((m.enhanced?.length ?? 0) * enhancedRules(rules).loot) / 100;
