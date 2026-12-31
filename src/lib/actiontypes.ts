/**
 * Kinds of actions: magic, a technique, a social skill and so on. The kind
 * decides how using one is told, what it's rolled with, what resists it, and
 * whether there's time for it in a fight. A world can rename them and add its
 * own; an action nobody gave a kind has it read from its words.
 */
import type { Ability, ActionType, Character, Rules, Spell } from "../types";

export const ACTION_TYPES: ActionType[] = [
  { key: "magic", name: "Magic", verb: "casts", text: "Power beyond the ordinary: spells, prayers, curses", abilities: ["int", "wis", "cha"] },
  { key: "technique", name: "Combat technique", verb: "uses", text: "A trained move with body or weapon, nothing magical", abilities: ["str", "dex"] },
  { key: "social", name: "Social", verb: "tries", text: "Only words, manner and presence, nothing magical", abilities: ["cha"], resist: "wis" },
  { key: "physical", name: "Physical", verb: "tries", text: "Strength, balance or stealth, nothing magical", abilities: ["str", "dex"], check: true },
  { key: "knowledge", name: "Knowledge", verb: "uses", text: "Learning, reason or sharp senses, nothing magical", abilities: ["int", "wis"], check: true },
  { key: "craft", name: "Craft", verb: "uses", text: "Work with the hands, tools and materials, nothing magical", abilities: ["dex", "int"], check: true, slow: true },
];

export const typesOf = (rules: Rules): ActionType[] => (rules.actionTypes?.length ? rules.actionTypes : ACTION_TYPES);

/** What each kind goes by in words. A name counts most, then the heading it stands under, then what it does. */
const WORDS: Record<string, RegExp> = {
  magic:
    /\b(magic\w*|spell\w*|arcan\w*|conjur\w*|summon\w*|enchant\w*|curse[sd]?|hex\w*|pray\w*|bless\w*|divin(?:e|ation|ity)|miracle\w*|invok\w*|invocation|incant\w*|channel(?:s|ing|led)?|runes?|ritual\w*|sigils?|wards?|mana|aether\w*|ether\w*|spirits?|ghost\w*|undead|psych\w*|psionic\w*|telepath\w*|telekine\w*|teleport\w*|illusion\w*|mystic\w*|holy|sacred|cantrips?|sorcer\w*|witch\w*|resonan\w*|attun\w*|glyphs?|necro\w*|supernatural\w*|prophe\w*|visions?|soul\w*|fireball|(?:fire|frost|arcane|lightning) ?bolts?|lightning|flames?)\b/gi,
  technique:
    /\b(martial|combat|weapons?|strikes?|striking|slash\w*|stab\w*|thrusts?|parr(?:y|ies)|riposte|feints?|blows?|punch\w*|kicks?|bash\w*|cleav\w*|lunge\w*|shots?|shoot\w*|gun\w*|blades?|swords?|axes?|shield\w*|disarm\w*|grappl\w*|attack\w*|claws?|bites?|fight\w*|foes?|enem(?:y|ies)|opponent\w*|tackle\w*|headbutt|swing\w*)\b/gi,
  social:
    /\b(social|convinc\w*|persua\w*|negotiat\w*|haggl\w*|barter\w*|bargain\w*|intimidat\w*|threat\w*|charm\w*|flatter\w*|flirt\w*|seduc\w*|bluff\w*|lies|lying|deceiv\w*|decept\w*|diploma\w*|gossip\w*|rumou?rs?|taunt\w*|mock\w*|provok\w*|inspir\w*|rall(?:y|ies)|encourag\w*|reassur\w*|comfort\w*|sooth\w*|calm\w*|command(?:s|ing)?|oratory|speech\w*|storytell\w*|small talk|conversation\w*|manners?|etiquette|leadership|interrogat\w*|coerc\w*|bribe\w*)\b/gi,
  physical:
    /\b(physical|athlet\w*|acrobat\w*|climb\w*|jump\w*|leap\w*|sprint\w*|runs?|running|swim\w*|dodg\w*|sneak\w*|stealth\w*|hid(?:e|es|ing)|balanc\w*|tumbl\w*|vault\w*|lift\w*|carr(?:y|ies)|endur\w*|agil\w*|nimbl\w*|unseen|silently|pick(?:s|ing)? locks?|lock ?pick\w*|pickpocket\w*|sleight|slip(?:s|ping)?|squeez\w*|danc\w*|escap\w*)\b/gi,
  knowledge:
    /\b(knowledge|lore|know(?:s|ing)?|recall\w*|identif\w*|apprais\w*|estimat\w*|analy[sz]\w*|deduc\w*|investigat\w*|perce\w*|notic\w*|observ\w*|spot\w*|detect\w*|discern\w*|sens(?:e|es|ing)|track(?:s|ing)?|navigat\w*|read(?:s|ing)?|recogni[sz]\w*|decipher\w*|translat\w*|stud(?:y|ies)|research\w*|scholar\w*|insight\w*|memor(?:y|ize\w*)|expertise|scouts?|scouting|hack\w*)\b/gi,
  craft:
    /\b(craft\w*|artisan\w*|repair\w*|mend(?:s|ing)?|forg(?:e|es|ing)|smith\w*|brew\w*|cook\w*|bak(?:e|es|ing)|sew\w*|stitch\w*|bandag\w*|first aid|field dress\w*|tinker\w*|build\w*|construct\w*|carv\w*|assembl\w*|jury-?rig\w*|solder\w*|carpent\w*|mason\w*|glassblow\w*|poultice\w*|salves?|tools?|sketch\w*|herbal\w*|surg\w*)\b/gi,
};
const count = (text: string | undefined, re: RegExp) => new Set((text ?? "").toLowerCase().match(re) ?? []).size;

/** For the model: how often something can be done. */
export const USES_RULE = `uses: how often it can be done before a rest; 0 for as often as they like, which is most of them. 1-3 only for something so strong that its cost alone would not hold it back. uses_back: the rest that brings them back: "short" for a knack, "long" for great power.`;
/** What it said, as an action keeps it. More than asked for is no limit. */
export const limited = (uses: number | undefined, back?: string): Pick<Spell, "uses"> =>
  uses && uses >= 1 && uses <= 3 ? { uses: { max: Math.round(uses), ...(back === "short" && { short: 100 }) } } : {};

/** A model limits too much of what it writes: only the strictest stay so, about a third. */
export function fewLimited<T extends Pick<Spell, "uses">>(made: T[]): T[] {
  const keep = new Set(made.filter((s) => s.uses).sort((a, b) => a.uses!.max - b.uses!.max).slice(0, Math.ceil(made.length / 3)));
  return made.map((s) => (s.uses && !keep.has(s) ? { ...s, uses: undefined } : s));
}

/** The kind an action seems to be, by its words and what it costs. */
export function guessType(s: Pick<Spell, "name" | "description" | "group" | "effect" | "dice" | "manaCost" | "costKey" | "bars">): string {
  const pays = s.bars?.find((b) => b.amount.trim().startsWith("-"))?.key ?? (s.manaCost > 0 ? (s.costKey ?? "mana") : "");
  const hurts = s.effect === "damage" && !!s.dice;
  const extra: Record<string, number> = {
    magic: /mana|aether|ether|faith|arcan|spirit|soul|piety|magic/i.test(pays) ? 5 : 0,
    technique: hurts ? 3 : 0,
    physical: /stamina|energy|breath/i.test(pays) ? 1 : 0,
  };
  const scored = Object.entries(WORDS).map(([key, re]) => ({ key, n: count(s.name, re) * 3 + count(s.group, re) * 3 + Math.min(3, count(s.description, re)) + (extra[key] ?? 0) }));
  const best = scored.reduce((a, b) => (b.n > a.n ? b : a));
  if (best.n > 0) return best.key;
  // Nothing says: healing out of nowhere is magic, and so is most of what has to be paid for. The rest promises nothing.
  return s.effect === "healing" || pays ? "magic" : "other";
}

const guessed = new WeakMap<object, string>();
/** An action's kind in a world: its own, or the one its words speak of. */
export function typeOf(s: Spell, rules: Rules): ActionType {
  const all = typesOf(rules);
  const own = s.type && all.find((t) => t.key === s.type);
  if (own) return own;
  let key = guessed.get(s);
  if (!key) guessed.set(s, (key = guessType(s)));
  // Unknown, or a world without that kind: something plain.
  return all.find((t) => t.key === key) ?? { key: "other", name: "Other", verb: "uses", text: "", abilities: [] };
}

/** Nothing anyone would resist: heartening, comforting. */
const KINDLY = /\b(inspir|encourag|rall(y|ies)|hearten|comfort|sooth|reassur|cheer|praise|lead)/i;
/** What the kind says an action is resisted with. */
export const usualResist = (s: Spell, rules: Rules): Ability | undefined => {
  const helps = s.effects?.some((u) => (u.is ?? rules.effects.find((e) => e.id === u.effect))?.good);
  return helps || KINDLY.test(`${s.name} ${s.description}`) ? undefined : typeOf(s, rules).resist;
};

/** The best of the attributes this kind is rolled with. */
export const bestFor = (c: Character, t: ActionType): Ability | undefined =>
  t.abilities.length ? t.abilities.reduce((best, a) => ((c.stats.abilities[a] ?? 10) > (c.stats.abilities[best] ?? 10) ? a : best)) : undefined;

/** It has to be pulled off, though nobody resists: a climb, a repair. Healing and blows have rolls of their own. */
export const isTried = (s: Spell, rules: Rules) => !!typeOf(s, rules).check && s.effect !== "healing" && !(s.effect === "damage" && s.dice);
/** It takes longer than a turn in a fight. Tending a wound doesn't wait. */
export const isSlow = (s: Spell, rules: Rules) => !!typeOf(s, rules).slow && s.effect !== "healing" && !(s.effect === "damage" && s.dice);
/** For whoever tells it: "Convince is Social: only words, manner and presence, nothing magical." */
export const typeNote = (s: Spell, rules: Rules) => {
  const t = typeOf(s, rules);
  return t.text.trim() ? `${s.name} is ${t.name}: ${t.text.trim().replace(/\.$/, "").replace(/^\p{Lu}(?=\p{Ll})/u, (x) => x.toLowerCase())}.` : "";
};
/** The list for a model to pick from. */
export const typeGuide = (rules: Rules) => typesOf(rules).map((t) => `${t.name}${t.text ? ` (${t.text})` : ""}`).join("; ");
/** The kind by the name a model gave. */
export const typeKey = (name: string | undefined, rules: Rules) => typesOf(rules).find((t) => t.name.toLowerCase() === name?.trim().toLowerCase())?.key;
