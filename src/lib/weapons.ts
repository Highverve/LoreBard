/**
 * Kinds of weapons: what each is wielded with, and what skill at it does. A
 * world can change them and add its own; a weapon nobody gave a kind has it
 * read from its name.
 */
import type { Ability, Character, Item, ParticipantState, Rules, WeaponKind } from "../types";
import { averageDice } from "./dice";
import { abilityMod, fmtMod } from "./mechanics";
import { itemRules, rulesFor } from "./rules";

export const WEAPON_KINDS: WeaponKind[] = [
  { key: "blades", name: "Blades", abilities: ["str", "dex"] },
  { key: "heavy", name: "Heavy weapons", abilities: ["str"] },
  { key: "polearms", name: "Polearms", abilities: ["str", "dex"] },
  { key: "bows", name: "Bows", abilities: ["dex"] },
  { key: "firearms", name: "Firearms", abilities: ["dex"] },
  { key: "thrown", name: "Throwing", abilities: ["dex", "str"] },
  { key: "focus", name: "Magical focuses", abilities: ["int", "wis", "cha"] },
  { key: "unarmed", name: "Unarmed", abilities: ["str", "dex"] },
];
const OTHER: WeaponKind = { key: "other", name: "Other weapons", abilities: ["str", "dex"] };
export const weaponKindsOf = (rules: Rules): WeaponKind[] => (rules.weaponKinds?.length ? rules.weaponKinds : WEAPON_KINDS);

/** In this order: a throwing axe is thrown, a crossbow is no bow and arrow but close enough, a gunblade is a gun. */
const WORDS: [string, RegExp][] = [
  ["thrown", /\b(throwing|thrown|javelins?|darts?|shuriken|bolas?|boomerangs?|chakrams?|grenades?|slings?|slingshots?|tomahawks?)\b/i],
  ["bows", /(\b|long|short|cross|war)bows?\b|\b(arbalests?|ballistae?)\b/i],
  ["firearms", /\b(firearms?|pistols?|guns?|\w+guns?|gunblades?|rifles?|muskets?|blunderbuss|revolvers?|carbines?|blasters?|flintlocks?|arquebus|derringers?|phasers?|smgs?|launchers?|cannons?)\b/i],
  ["focus", /\b(wands?|orbs?|scepters?|sceptres?|focus|grimoires?|spellbooks?|tomes?)\b/i],
  ["unarmed", /\b(knuckles?|knuckledusters?|gauntlets?|cestus|fist\w*|claws?|hand ?wraps?)\b/i],
  ["polearms", /\b(spears?|pikes?|halberds?|glaives?|lances?|tridents?|harpoons?|polearms?|partisans?|naginatas?|quarterstaff|quarterstaves|staff|staffs|staves|poles?|scythes?|pitchforks?|bardiches?|warscythes?)\b/i],
  ["heavy", /\b(\w*axes?|\w*hammers?|mauls?|maces?|clubs?|cudgels?|flails?|morningstars?|picks?|pickaxes?|mattocks?|crowbars?|wrench(?:es)?|bats?|sledge\w*|warpicks?|truncheons?|batons?|shovels?|anvils?|greatclubs?|cleavers?)\b/i],
  ["blades", /\b(\w*swords?|\w*blades?|dagg?ers?|knife|knives|\w+knife|sab(?:re|er)s?|rapiers?|scimitars?|katanas?|falchions?|cutlass(?:es)?|machetes?|dirks?|stilettos?|shivs?|kris|shanks?|claymores?|seax|sickles?|razors?|foils?|edges?|fangs?|gladius|epees?|scalpels?)\b/i],
];
/** The kind a weapon seems to be, by its name: one of the world's own first ("Whips" for a whip). */
export function guessWeapon(name: string, rules: Rules): string {
  const all = weaponKindsOf(rules);
  const text = name.toLowerCase();
  const own = all.find((k) => !WORDS.some(([key]) => key === k.key) && k.name.toLowerCase().split(/[^\p{L}]+/u).some((w) => w.length > 2 && !/^(weapons?|and|the|other|heavy|light)$/.test(w) && text.includes(w.replace(/(?<!s)s$/, ""))));
  return own?.key ?? WORDS.find(([key, re]) => re.test(name) && all.some((k) => k.key === key))?.[0] ?? OTHER.key;
}
/** A weapon's kind in a world: its own, or the one its name speaks of. No weapon: bare hands. */
export function weaponKind(item: Item | undefined, rules: Rules): WeaponKind {
  const find = (key: string | undefined) => weaponKindsOf(rules).find((k) => k.key === key);
  if (!item) return find("unarmed") ?? { ...OTHER, key: "unarmed", name: "Unarmed" };
  return find(itemRules(item).weapon) ?? find(guessWeapon(item.name, rules)) ?? OTHER;
}

/** Skill at a kind of weapon is kept with the ranks of actions, under this. */
export const weaponSkill = (k: WeaponKind) => `weapon:${k.key}`;
/** What a rank adds to the dice of a weapon: a fifth, and at least 1. */
export const rankBonus = (dice: string | undefined, rank: number) => (rank > 0 ? Math.max(rank, Math.round((averageDice(dice) * rank) / 5)) : 0);

/** How someone fares with a weapon, or bare hands: the attribute, their skill, what they hit with, and the damage. */
export function wield(c: Character, st: ParticipantState | undefined, item: Item | undefined, dice: string | undefined): { kind: WeaponKind; by: Ability; rank: number; mod: number; damage?: string } {
  const kind = weaponKind(item, rulesFor(c));
  const score = (a: Ability) => c.stats.abilities[a] ?? 10;
  const by = (kind.abilities.length ? kind.abilities : OTHER.abilities).reduce((best, a) => (score(a) > score(best) ? a : best));
  const rank = st?.trained?.[weaponSkill(kind)] ?? 0;
  const mod = abilityMod(score(by));
  // A better blade hits more surely, and harder.
  const edge = item && !item.out ? (item.upgrade ?? 0) : 0;
  const more = mod + rankBonus(dice, rank) + edge;
  return { kind, by, rank, mod: mod + rank + edge, ...(dice && { damage: `${dice}${more ? fmtMod(more) : ""}` }) };
}
