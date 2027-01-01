/**
 * A world's rules: its bars, attributes, actions and effects. The engine
 * decides what is true by them; the model only answers small questions of
 * judgement ("is the wearer Celestine?") and tells what it all means.
 *
 * Characters are saved without any of this. In play they are looked at
 * through their world's rules (`inPlay`), so the same character can live in
 * several worlds, and editing the rules reaches adventures already running.
 */
import { grownAbilities } from "./levels";
import { fitOf, raceOf } from "./body";
import { lessonsIn, withLessons, type Lessons } from "./skills";
import { describeThing } from "./things";
import type { Ability, ActiveEffect, AttributeDef, BarChange, BarMark, BarRule, CatalogItem, Character, Chat, Effect, EffectUse, GameEvent, ID, Item, ItemBar, ParticipantState, Race, Resource, Rules, Spell, World } from "../types";
import { barsOn, changeItemBar, isOn, timeRuns, valueOf } from "./itembars";
import { ITEM_ACTIONS } from "./itemactions";
import { callName } from "./callname";
import { roll } from "./dice";
import { isMonsterCharacter, withMonsters } from "./monsters";
import { isPresent } from "./scene";
import { HP, abilityMod, barMax, barMin, barStart, isDead, isDown, resourceDef, resourceDefs, resourceEvent, type States } from "./mechanics";

// ---------------------------------------------------------------------------
// What comes built in
// ---------------------------------------------------------------------------

export const CLASSIC: AttributeDef[] = [
  { key: "str", name: "Strength", short: "STR", as: ["str"], text: "Force: blows, grips, lifting" },
  { key: "dex", name: "Dexterity", short: "DEX", as: ["dex"], text: "Quickness: aim, balance, stealth" },
  { key: "con", name: "Constitution", short: "CON", as: ["con"], text: "Toughness: health, poison, strain" },
  { key: "int", name: "Intelligence", short: "INT", as: ["int"], text: "Reason: lore, tricks, seeing through them" },
  { key: "wis", name: "Wisdom", short: "WIS", as: ["wis"], text: "Will and senses: noticing, resisting" },
  { key: "cha", name: "Charisma", short: "CHA", as: ["cha"], text: "Presence: charm, threats, lies" },
];

/** What the engine rolls each of the six for, to say what an attribute stands in for. */
export const JOBS: Record<string, string> = {
  str: "blows, grips and shoves",
  dex: "aim, stealth and getting away",
  con: "health, poison and strain",
  int: "lore, tricks and illusions",
  wis: "noticing things and strength of will",
  cha: "charm, threats and lies",
};

const rounds = (n: number) => ({ n, unit: "rounds" as const });
const fx = (id: string, name: string, text: string, lasts: Effect["lasts"], rest: Partial<Effect> = {}): Effect => ({ id: `fx:${id}`, name, text, lasts, ...rest });

// ("hp" is spelled out: mechanics.ts and this file need each other, and its HP isn't there yet while this one loads.)
export const BUILT_IN_EFFECTS: Effect[] = [
  fx("charmed", "Charmed", "Taken with whoever charmed them, and willing to please", rounds(3), { calm: true, breaks: true }),
  fx("frightened", "Frightened", "Shaking, eyes on the way out", rounds(3), { hit: -2, shake: "wis" }),
  fx("restrained", "Restrained", "Held fast: can struggle and strike, but not get away", rounds(5), { hit: -2, abilities: { dex: -4 }, shake: "str" }),
  fx("stunned", "Stunned", "Reeling, unable to act", rounds(1), { held: true }),
  fx("asleep", "Asleep", "Fast asleep", { n: 10, unit: "minutes" }, { held: true, breaks: true, shake: "wis" }),
  fx("paralyzed", "Paralyzed", "Rigid, unable to move a finger", rounds(2), { held: true, shake: "con" }),
  fx("poisoned", "Poisoned", "Sick and sweating, the poison burning in them", rounds(3), { bars: [{ key: "hp", amount: "-1d4" }], every: "round", hit: -2, shake: "con" }),
  fx("burning", "Burning", "On fire", rounds(3), { bars: [{ key: "hp", amount: "-1d6" }], every: "round", shake: "dex" }),
  fx("bleeding", "Bleeding", "Losing blood from an open wound", rounds(4), { bars: [{ key: "hp", amount: "-1d4" }], every: "round", shake: "con" }),
  fx("blinded", "Blinded", "Unable to see", rounds(2), { hit: -4, armor: -2 }),
  fx("slowed", "Slowed", "Heavy-limbed and slow", rounds(3), { abilities: { dex: -4 } }),
  fx("weakened", "Weakened", "Strength gone from their arms", rounds(3), { abilities: { str: -4 }, damage: -2 }),
  fx("exhausted", "Exhausted", "Worn out, slow and clumsy", { n: 8, unit: "hours" }, { hit: -2, abilities: { str: -2, dex: -2, wis: -2 } }),
  fx("drunk", "Drunk", "Merry, loud and unsteady", { n: 2, unit: "hours" }, { abilities: { dex: -2, wis: -2, cha: 1 } }),
  fx("hungry", "Hungry", "Stomach growling, thoughts turning to food", "cured", { abilities: { str: -2, con: -2 } }),
  fx("starving", "Starving", "Weak and light-headed from hunger", "cured", { abilities: { str: -4, con: -4 }, bars: [{ key: "hp", amount: "-1" }], every: "hour" }),
  fx("thirsty", "Thirsty", "Mouth dry, thinking of water", "cured", { abilities: { con: -2, int: -2 } }),
  fx("tired", "Tired", "Yawning, slow to notice things", "cured", { hit: -1, abilities: { wis: -2 } }),
  fx("blessed", "Blessed", "Sure of hand, as if something watched over them", { n: 10, unit: "minutes" }, { good: true, hit: 2 }),
  fx("shielded", "Shielded", "Guarded by something blows glance off", { n: 10, unit: "minutes" }, { good: true, armor: 3 }),
  fx("mending", "Mending", "Wounds closing as you watch", rounds(3), { good: true, bars: [{ key: "hp", amount: "+1d4" }], every: "round" }),
  fx("curse-lifted", "Defects removed", "What was wrong with it is gone", "once", { good: true, lifts: true }),
  fx("repaired", "Repaired", "Set right again", "once", { good: true, restores: { key: "durability", amount: 15 } }),
  fx("blunted", "Worn weapon", "Their weapon is worn and lands less surely", "cured", { hit: -1 }),
  fx("battered", "Worn gear", "What they wear is battered and gives less cover", "cured", { armor: -1 }),
  fx("inspired", "Inspired", "Heartened, and carrying it in their bearing", { n: 1, unit: "hours" }, { good: true, hit: 1, abilities: { cha: 2 } }),
  fx("creature-speech", "Creature speech", "The sounds and moves of creatures make sense, and they understand in turn", { n: 1, unit: "hours" }, { good: true, speech: ["Beast", "Fey", "Elemental", "Plant"] }),
];

/** What can be wrong with an item: a cost, and mostly something in return. They hold while it's worn or held. */
export const BUILT_IN_DEFECTS: Effect[] = [
  fx("unequippable", "Unequippable", "Won't come off, whatever they try", "cured", { stuck: true }),
  fx("bloodthirst", "Bloodthirst", "It takes a little of its bearer with every day", "cured", { damage: 4, bars: [{ key: "hp", amount: "-2d4" }], every: "day" }),
  fx("leaden-limbs", "Leaden limbs", "Every movement drags", "cured", { armor: 3, abilities: { dex: -4 } }),
  fx("cold-heart", "Cold heart", "Warmth has gone out of their voice and eyes", "cured", { hit: 1, damage: 3, abilities: { cha: -4 } }),
  fx("whispers", "Whispers", "Something mutters at the edge of hearing", "cured", { hit: 3, abilities: { wis: -4 } }),
  fx("wasting", "Wasting", "Thinner and paler by the day", "cured", { abilities: { str: 4, con: -4 } }),
  fx("recklessness", "Recklessness", "They no longer flinch from a blow", "cured", { damage: 4, armor: -2 }),
  fx("fogged-mind", "Fogged mind", "Names and thoughts slip away", "cured", { abilities: { dex: 4, int: -4 } }),
];

/** Bars to start from: they come set up, and everything on them can be changed. */
export const BAR_PRESETS: BarRule[] = [
  { key: "hunger", grows: { add: 0 }, name: "Hunger", max: 100, color: "#f59e0b", who: "people", text: "How well fed they are", drift: { amount: -4, hours: 1 }, keep: true, tags: [{ tag: "food", amount: "+30" }], marks: [{ at: 25, side: "below", effect: "fx:hungry" }, { at: 0, side: "below", effect: "fx:starving" }] },
  { key: "thirst", grows: { add: 0 }, name: "Thirst", max: 100, color: "#38bdf8", who: "people", text: "How well watered they are", drift: { amount: -6, hours: 1 }, keep: true, tags: [{ tag: "drink", amount: "+40" }], marks: [{ at: 25, side: "below", effect: "fx:thirsty" }] },
  { key: "energy", grows: { add: 0 }, name: "Energy", max: 100, color: "#a3e635", who: "people", text: "How rested they are", drift: { amount: -5, hours: 1 }, marks: [{ at: 20, side: "below", effect: "fx:tired" }, { at: 0, side: "below", effect: "fx:exhausted" }] },
  { key: "drunkenness", grows: { add: 0 }, name: "Drunkenness", max: 100, start: 0, color: "#fb7185", who: "people", text: "How much they have had to drink", drift: { amount: -10, hours: 1 }, keep: true, tags: [{ tag: "alcohol", amount: "+20" }], marks: [{ at: 40, side: "above", effect: "fx:drunk" }] },
  { key: "sanity", grows: { add: 0 }, name: "Sanity", max: 100, color: "#e879f9", who: "people", text: "How firm their grip on what is real", marks: [{ at: 20, side: "below", effect: "fx:frightened" }] },
  { key: "stamina", name: "Stamina", max: 20, color: "#22c55e", who: "people", text: "Breath and strength for hard effort" },
  { key: "mana", name: "Mana", max: 20, color: "#8b5cf6", who: "people", text: "Power to spend on magic" },
];

/** Bars on items to start from. Weapons and armor have durability; the others are for items that say so. */
export const ITEM_BARS: ItemBar[] = [
  { key: "durability", name: "Durability", color: "#94a3b8", text: "How much wear it can still take", max: 30, finer: 10, hit: 1, struck: 1, empty: "broken", repair: true, kinds: ["weapon", "armor"], marks: [{ at: 25, side: "below", effect: "fx:blunted", kind: "weapon" }, { at: 25, side: "below", effect: "fx:battered", kind: "armor" }] },
  { key: "portions", name: "Portions", color: "#f59e0b", text: "How many servings or uses are left", max: 6, use: 1, empty: "gone" },
  { key: "charges", name: "Charges", color: "#8b5cf6", text: "Power that comes back by itself", max: 5, use: 1, drift: { amount: 5, hours: 24 }, empty: "nothing" },
  { key: "freshness", name: "Freshness", color: "#a3e635", text: "Days until it spoils", max: 5, drift: { amount: -1, hours: 24 }, empty: "turns", turns: "Spoiled {item}" },
  { key: "fuel", name: "Fuel", color: "#fb923c", text: "Hours it can still burn or run", max: 12, drift: { amount: -1, hours: 1 }, held: true, empty: "nothing" },
  { key: "fuse", name: "Fuse", color: "#f43f5e", text: "Rounds until it goes off", max: 3, round: -1, held: true, empty: "bursts", tags: ["explosive"] },
];

/** (This file and itemactions.ts need each other: its list may not be there yet while this one loads.) */
export const DEFAULT_RULES: Rules = { bars: [], itemBars: ITEM_BARS, get itemActions() { return ITEM_ACTIONS; }, attributes: [], actions: [], effects: BUILT_IN_EFFECTS, defects: BUILT_IN_DEFECTS, gives: true, talks: true };

const WEAR = new Set(["fx:repaired", "fx:blunted", "fx:battered"]);
const whole = new WeakMap<Rules, Rules>();
/** An older list of item actions gets Give, right before Drop. */
function withGive({ itemActions: l, gives }: Rules) {
  if (!l) return ITEM_ACTIONS;
  const give = !gives && !l.some((a) => a.id === "ia:give") && ITEM_ACTIONS.find((a) => a.id === "ia:give");
  const at = l.findIndex((a) => a.does === "drop");
  return give ? [...l.slice(0, at < 0 ? l.length : at), give, ...(at < 0 ? [] : l.slice(at))] : l;
}
/** Rules saved before there were defects, or bars on items, get the built-in ones and the effects that go with them. Once saved again they keep their own lists. */
function completed(r: Rules): Rules {
  if (r.defects && r.itemBars && r.itemActions && r.gives && r.talks) return r;
  let out = whole.get(r);
  if (!out) whole.set(r, (out = { ...r, effects: [...r.effects, ...BUILT_IN_EFFECTS.filter((e) => ((!r.defects && e.lifts) || (!r.itemBars && WEAR.has(e.id)) || (!r.talks && e.speech)) && !r.effects.some((x) => x.id === e.id))], defects: r.defects ?? BUILT_IN_DEFECTS, itemBars: !r.itemBars ? ITEM_BARS : r.itemActions || r.itemBars.some((b) => b.key === "fuse") ? r.itemBars : [...r.itemBars, ITEM_BARS.find((b) => b.key === "fuse")!], itemActions: withGive(r), gives: true, talks: true }));
  return out;
}
export const rulesOf = (world?: Pick<World, "rules">): Rules => (world?.rules ? completed(world.rules) : DEFAULT_RULES);
/** The rules a character in play is under. */
export const rulesFor = (c?: Character): Rules => c?.stats.rules ?? DEFAULT_RULES;
export const attributesOf = (rules: Rules): AttributeDef[] => (rules.attributes.length ? rules.attributes : CLASSIC);

/** An attribute by its key; one of the classic six gives the one standing in for it. */
export const attributeOf = (key: Ability, rules: Rules): AttributeDef | undefined =>
  attributesOf(rules).find((a) => a.key === key) ?? attributesOf(rules).find((a) => a.as.includes(key)) ?? CLASSIC.find((a) => a.key === key);
export const attributeName = (key: Ability, rules: Rules) => attributeOf(key, rules)?.name ?? key;
export const attributeShort = (key: Ability, rules: Rules) => attributeOf(key, rules)?.short ?? key.slice(0, 3).toUpperCase();

/** Someone's score in an attribute; one they were made without comes from the ones it stands in for. */
export function scoreIn(abilities: Record<Ability, number>, a: AttributeDef): number {
  const own = abilities[a.key];
  if (own !== undefined) return own;
  const from = a.as.map((k) => abilities[k]).filter((n) => n !== undefined);
  return from.length ? Math.round(from.reduce((n, x) => n + x, 0) / from.length) : 10;
}

/** Fills in the six the engine rolls from a world's own attributes. */
function withClassic(abilities: Record<Ability, number>, rules: Rules): Record<Ability, number> {
  if (!rules.attributes.length) return abilities;
  const out = { ...abilities };
  for (const a of rules.attributes) out[a.key] = scoreIn(abilities, a);
  for (const { key } of CLASSIC) {
    const a = rules.attributes.find((x) => x.key === key) ?? rules.attributes.find((x) => x.as.includes(key));
    out[key] = a ? out[a.key] : (abilities[key] ?? 10);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Costs, items and words
// ---------------------------------------------------------------------------

/** Every bar an action touches. */
export const barsOf = (s: Spell): BarChange[] => s.bars ?? (s.manaCost > 0 ? [{ key: s.costKey || "mana", amount: `-${s.manaCost}` }] : []);
/** Whether this change is for whoever the action is aimed at. A blow's gains stay with the one who strikes, and so do those of what works on yourself, unless it says otherwise. */
export const forTarget = (s: Pick<Spell, "effect" | "effects">, b: BarChange) =>
  b.on ? b.on === "target" : !b.amount.trim().startsWith("-") && s.effect !== "damage" && !(s.effects?.length && s.effects.every((u) => u.self));
/** The bars an action touches: the user's, and those of whoever it's aimed at (the user again, aimed at nobody else). */
export const barsFor = (s: Spell): { user: BarChange[]; target: BarChange[] } => ({ user: barsOf(s).filter((b) => !forTarget(s, b)), target: barsOf(s).filter((b) => forTarget(s, b)) });
/** What it spends, as whole numbers. */
export const costsOf = (s: Spell): { key: string; cost: number }[] =>
  barsFor(s).user.flatMap(({ key, amount }) => (amount.trim().startsWith("-") && Number(amount) < 0 ? [{ key, cost: -Number(amount) }] : []));
/** The same change kept the old way too, for what reads only the first cost. */
export const withBars = (bars: BarChange[]): Pick<Spell, "bars" | "manaCost" | "costKey"> => {
  const first = bars.find((b) => Number(b.amount) < 0 && b.on !== "target");
  return { bars, manaCost: first ? -Number(first.amount) : 0, costKey: first?.key };
};
/** The first thing they can't pay for. */
export const shortOf = (s: Spell, c: Character, st?: ParticipantState) => costsOf(s).find(({ key, cost }) => !resourceDef(c, key) || (st?.resources[key] ?? 0) < cost);
export const barName = (key: string, c?: Character, rules?: Rules) =>
  (c && resourceDef(c, key)?.name) ?? rules?.bars.find((b) => b.key === key)?.name ?? BAR_PRESETS.find((b) => b.key === key)?.name ?? (key === HP ? "HP" : key.charAt(0).toUpperCase() + key.slice(1));
/** How often it can be used before a rest; undefined for no limit. */
export const maxUses = (s: Pick<Spell, "uses">): number | undefined => (s.uses && s.uses.max >= 1 ? Math.floor(s.uses.max) : undefined);
/** The uses they have left of it; undefined for no limit. */
export const usesLeft = (s: Pick<Spell, "id" | "uses">, st?: ParticipantState): number | undefined => {
  const max = maxUses(s);
  return max && Math.max(0, max - (st?.used?.[s.id] ?? 0));
};
/** "2/3", or nothing where there is no limit. */
export const usesText = (s: Pick<Spell, "id" | "uses">, st?: ParticipantState) => (maxUses(s) ? `${usesLeft(s, st)}/${maxUses(s)}` : "");
/** The uses a rest gives back. `share`: how much of the rest they had. */
export function usesBack(s: Pick<Spell, "id" | "uses">, st: ParticipantState, rest: "short" | "long", share = 1): number {
  const max = maxUses(s);
  if (!max) return 0;
  // A night holds more rest than an hour.
  const short = s.uses!.short ?? 0;
  const percent = rest === "short" ? short : Math.max(short, s.uses!.long ?? 100);
  const back = Math.round((max * percent * share) / 100);
  return Math.min(max - usesLeft(s, st)!, share >= 1 && percent > 0 ? Math.max(1, back) : back);
}
/** Why they can't use it now, in a few words. */
export const blockedBy = (s: Spell, c: Character, st?: ParticipantState): string | undefined => {
  if (usesLeft(s, st) === 0) return "No uses left";
  const short = shortOf(s, c, st);
  return short && `Needs ${short.cost} ${barName(short.key, c)}`;
};
/** "5 Mana, 2 Stamina", or "free". */
export const costText = (s: Spell, c?: Character, rules?: Rules) => {
  const all = barsOf(s).map((b) => (b.on === "target" ? `${signed(b.amount)} ${barName(b.key, c, rules)} (target)` : Number(b.amount) < 0 ? `${-Number(b.amount)} ${barName(b.key, c, rules)}` : `${signed(b.amount)} ${barName(b.key, c, rules)}`));
  return all.length ? all.join(", ") : "free";
};
export const signed = (amount: string) => (/^[+-]/.test(amount.trim()) ? amount.trim() : `+${amount.trim()}`).replace(/^-/, "−");
/** A bar amount as typed: "+10", "-5", "2d4+1". Undefined when it isn't one. */
export const cleanAmount = (text: string): string | undefined => {
  const t = text.replace(/\s+/g, "").replace(/^−/, "-");
  if (!/^[+-]?(\d+|\d*d\d+([+-]\d+)?)$/i.test(t) || /^[+-]?0+$/.test(t)) return undefined;
  return /^[+-]/.test(t) ? t : `+${t}`;
};

type ItemRules = Pick<CatalogItem, "bars" | "effects" | "tags" | "teaches" | "weapon">;
let catalog: Record<ID, CatalogItem> = {};
/** The store keeps this up to date, so a carried copy follows the catalog item it came from. */
export const setCatalog = (items: Record<ID, CatalogItem>) => void (catalog = items);
export const catalogOf = (i: Pick<Item, "catalogId">): CatalogItem | undefined => (i.catalogId ? catalog[i.catalogId] : undefined);
/** What an item does by rule: its own, or else its catalog item's. */
export const itemRules = (i: Item): ItemRules => {
  const from = i.catalogId ? catalog[i.catalogId] : undefined;
  return { bars: i.bars ?? from?.bars, effects: i.effects ?? from?.effects, tags: i.tags ?? from?.tags, teaches: i.teaches ?? from?.teaches, weapon: i.weapon ?? from?.weapon };
};
export const hasRules = (i: ItemRules) => !!(i.bars?.length || i.effects?.length || i.tags?.length || i.teaches);

const FOOD = /\b(bread|loaf|stew|meat|cheese|ration|rations|fruit|apple|berries|pie|soup|fish|jerky|porridge|cake|sausage|egg|eggs|meal|food|biscuit|hardtack|honey|mushrooms?|nuts|pastry)\b/i;
const ALCOHOL = /\b(ale|beer|wine|mead|brandy|whisky|whiskey|rum|vodka|cider|liquor|spirits|kvass|grog)\b/i;
const DRINK = /\b(water|tea|milk|juice|broth|coffee|waterskin|kvass|cider|ale|beer|wine|mead)\b/i;
/** Kinds of things plain from a name: what a world's bars can go by. */
export const tagsFrom = (name: string, kind?: Item["kind"], rules?: Rules): string[] | undefined => {
  if (kind !== "consumable" && kind !== "misc") return undefined;
  const words = name.toLowerCase().split(/[^a-z]+/);
  // The world's own words, as they stand in the name: firewood, incense.
  const theirs = (rules?.bars ?? []).flatMap((b) => (b.tags ?? []).map((t) => t.tag)).filter((t) => t && t.split(/[^a-z]+/).filter(Boolean).every((w) => words.includes(w)));
  if (kind === "misc") return theirs.length ? [...new Set(theirs)] : undefined;
  const tags = [...theirs, FOOD.test(name) && "food", DRINK.test(name) && "drink", ALCOHOL.test(name) && "alcohol"].filter(Boolean) as string[];
  return tags.length ? [...new Set(tags)] : undefined;
};

const n0 = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);
const UNIT = { round: "round", hour: "hour", day: "day" };
/** What an effect does, in one line: "−2 to hit, −1d4 HP each round". */
export function effectDoes(e: Effect, rules: Rules): string {
  const out = [
    ...(e.bars ?? []).map((b) => `${signed(b.amount)} ${barName(b.key, undefined, rules)}${e.every ? ` each ${UNIT[e.every]}` : ""}`),
    ...new Set(Object.entries(e.abilities ?? {}).filter(([, n]) => n).map(([k, n]) => `${n0(n)} ${attributeName(k, rules)}`)),
    e.armor && `${n0(e.armor)} armor`,
    e.hit && `${n0(e.hit)} to hit`,
    e.damage && `${n0(e.damage)} damage dealt`,
    e.helps?.with.trim() && e.helps.amount && `${n0(e.helps.amount)} on rolls ${/^to /i.test(e.helps.with.trim()) ? "" : "about "}${e.helps.with.trim()}`,
    e.held && "can't act",
    e.calm && "won't strike whoever did it",
    e.speech && `understands creatures${e.speech.length ? ` (${e.speech.join(", ").toLowerCase()})` : ""}`,
    e.stuck && "can't be taken off",
    e.restores && `${signed(`${e.restores.amount}`)} ${rules.itemBars?.find((b) => b.key === e.restores!.key)?.name ?? e.restores.key} on one item`,
    e.lifts && (e.liftsAll ? "removes every defect" : "removes one item's defects"),
  ].filter(Boolean);
  return out.length ? out.join(", ") : e.text.trim() ? "a note the story follows" : "nothing yet";
}
/** How long, and what ends it sooner. */
export const lengthText = (l: Effect["lasts"]) => (l === "once" ? "at once" : l === "cured" ? "until cured" : `${l.n} ${l.n === 1 ? l.unit.slice(0, -1) : l.unit}`);
export const effectLasts = (e: Effect, rules: Rules): string =>
  [
    lengthText(e.lasts),
    e.breaks && "ends when hurt",
    e.shake && `${attributeName(e.shake, rules)} each round shakes it off`,
  ]
    .filter(Boolean)
    .join(", ");

/** Holds for as long as the item is on them, or on: no length to it. */
export const stays = (when: EffectUse["when"]) => when === "worn" || when === "on";
/** An effect of an item's own goes by its own id. */
export const idOfUse = (u: EffectUse): ID => u.is?.id ?? u.effect;
export const effectOf = (u: EffectUse, rules: Rules): Effect | undefined => {
  const e = u.is ?? rules.effects.find((x) => x.id === u.effect) ?? rules.defects?.find((x) => x.id === u.effect);
  // Put on a thing for good, what works every round would never stop: it goes by the hour.
  if (e && u.added && u.when === "worn" && e.every === "round") return { ...e, every: "hour" };
  return e && u.lasts && !stays(u.when) ? { ...e, lasts: u.lasts } : e;
};
/** The effect of this name, as a story or a model would write it ("charm", "is poisoned"). */
export const effectNamed = (rules: Rules, name: string) => {
  const q = name.trim().toLowerCase();
  return rules.effects.find((e) => e.name.toLowerCase() === q);
};

// ---------------------------------------------------------------------------
// Characters in play
// ---------------------------------------------------------------------------

const seen = new WeakMap<Character, { rules: Rules; me: boolean; lessons?: Lessons; out: Character }>();
const tables = new WeakMap<Record<ID, Character>, { rules: Rules; me?: ID; lessons: Record<ID, Lessons>; out: Record<ID, Character> }>();

/** Their scores with their race's counted in. */
function ofRace(abilities: Character["stats"]["abilities"], race?: Race): Character["stats"]["abilities"] {
  const more = Object.entries(race?.abilities ?? {}).filter(([, n]) => n);
  return more.length ? { ...abilities, ...Object.fromEntries(more.map(([k, n]) => [k, Math.max(1, (abilities[k] ?? 10) + n)])) } : abilities;
}

function underRules(c: Character, rules: Rules, me: boolean, lessons?: Lessons): Character {
  const hit = seen.get(c);
  if (hit && hit.rules === rules && hit.me === me && hit.lessons === lessons) return hit.out;
  const beast = isMonsterCharacter(c);
  const theirs = rules.bars.filter((b) => (b.who === "all" ? true : b.who === "player" ? me : !beast));
  const own = resourceDefs(c);
  const resources: Resource[] = [
    // Their own size and colour of a bar the world has rules for.
    ...own.map((r) => {
      const b = rules.bars.find((x) => x.key === r.key);
      return b ? { ...b, ...r, start: r.start ?? b.start } : r;
    }),
    ...theirs.filter((b) => !own.some((r) => r.key === b.key)),
  ];
  const known = new Set(c.spells.map((s) => s.name.toLowerCase()));
  const race = beast ? undefined : raceOf(c, rules);
  const shared = beast ? [] : rules.actions.filter((a) => (a.everyone || race?.actions?.includes(a.id)) && a.name.trim() && !known.has(a.name.toLowerCase()));
  const out: Character = { ...c, spells: withLessons(shared.length ? [...c.spells, ...shared] : c.spells, lessons, rules), stats: { ...c.stats, resources, abilities: withClassic(ofRace(c.stats.abilities, race), rules), rules } };
  seen.set(c, { rules, me, lessons, out });
  return out;
}

/** Everyone a chat may need, its creatures included, under its world's rules. The same objects until something changes. Never save these. */
export function inPlay(chat: Chat | undefined, characters: Record<ID, Character>, world?: Pick<World, "rules">): Record<ID, Character> {
  const all = withMonsters(chat, characters);
  const rules = world?.rules && rulesOf(world);
  if (!chat || !rules) return all;
  const lessons = lessonsIn(chat);
  const hit = tables.get(all);
  if (hit && hit.rules === rules && hit.me === chat.playerCharacterId && hit.lessons === lessons) return hit.out;
  const out = Object.fromEntries(Object.entries(all).map(([id, c]) => [id, underRules(c, rules, id === chat.playerCharacterId, lessons[id])]));
  tables.set(all, { rules, me: chat.playerCharacterId, lessons, out });
  return out;
}

/** What's to blame when nobody knows. */
export const UNSEEN = "something unseen";

export interface Holding extends Omit<ActiveEffect, "at" | "round"> {
  /** Where it comes from: laid on them, a bar's level, or something worn. */
  from: "effect" | "bar" | "item";
  /** It works, but nobody knows where it comes from. */
  hidden?: boolean;
  at?: number;
  round?: number;
}

/** Changes bars once, as it starts: on a bar's mark this is a moment (it bursts, and drains the bar), not a state that holds while the bar stays there. */
const happens = (e: Effect) => !!e.bars?.length && !e.every;

/** The mark a bar stands past on each side: the furthest one. */
export function marksOf(r: Resource, value: number, max: number): BarMark[] {
  if (!r.marks?.length) return [];
  const min = barMin(r);
  const at = max > min ? ((value - min) / (max - min)) * 100 : 0;
  const low = r.marks.filter((m) => m.side === "below" && at <= m.at).sort((a, b) => a.at - b.at)[0];
  const high = r.marks.filter((m) => m.side === "above" && at >= m.at).sort((a, b) => b.at - a.at)[0];
  return [low, high].filter(Boolean);
}

/** Something worn may only work for some: asked when it was put on, or plain from the wearer's name. */
const suits = (u: EffectUse, i: Item, c: Character) => !u.only?.trim() || !!i.yes?.includes(idOfUse(u)) || u.only.toLowerCase().includes(callName(c.name).toLowerCase());

/** Every effect on someone now: laid on them, from their bars, and from what they wear. */
export function effectsOn(c: Character, st: ParticipantState | undefined): Holding[] {
  if (!st) return [];
  const rules = rulesFor(c);
  const find = (id: ID) => rules.effects.find((e) => e.id === id);
  const out: Holding[] = (st.effects ?? []).map((a) => ({ ...a, from: "effect" }));
  for (const r of resourceDefs(c))
    for (const m of marksOf(r, st.resources[r.key] ?? barStart(r), barMax(r, st))) {
      const effect = find(m.effect);
      if (effect && !happens(effect)) out.push({ effect, from: "bar" });
    }
  for (const i of st.inventory) {
    // A lit lantern gives light wherever they carry it.
    if (i.pieces?.some(isOn)) for (const u of itemRules(i).effects ?? []) {
      const effect = u.when === "on" && !u.only?.trim() ? effectOf(u, rules) : undefined;
      if (effect) out.push({ effect, from: "item", ...(i.veiled === "all" && { hidden: true }) });
    }
    // A cord, a relic, a keepsake: nobody puts those on, so having it is enough. What has a slot has to be in it.
    if (!i.equipped && ((i.kind !== "misc" && i.kind !== "quest") || fitOf(i))) continue;
    // Worn gear hinders once, however much of it there is.
    if (i.equipped && i.pieces && !i.out)
      for (const b of barsOn(i, rules)) {
        const share = (valueOf(i, b) / b.max) * 100;
        const [low, high] = [(b.marks ?? []).filter((m) => m.side === "below" && share <= m.at).sort((x, y) => x.at - y.at), (b.marks ?? []).filter((m) => m.side === "above" && share >= m.at).sort((x, y) => y.at - x.at)].map((l) => l.find((m) => !m.kind || m.kind === i.kind));
        for (const m of [low, high]) {
          const effect = m && find(m.effect);
          if (effect && !happens(effect) && !out.some((h) => h.from === "item" && h.effect === effect)) out.push({ effect, from: "item" });
        }
      }
    for (const u of itemRules(i).effects ?? []) {
      const effect = u.when === "worn" && suits(u, i, c) ? effectOf(u, rules) : undefined;
      if (effect) out.push({ effect, from: "item", ...((i.veiled === "all" || (i.veiled && u.curse)) && { hidden: true }) });
    }
  }
  return out;
}

/** What may help or hinder them on a roll, each once. Whether it bears on this one is for the model to say. */
export const helpsOn = (c: Character, st: ParticipantState | undefined): { name: string; with: string; amount: number }[] => {
  const out = effectsOn(c, st).flatMap(({ effect: e, hidden }) => (e.helps?.with.trim() && e.helps.amount ? [{ name: hidden ? UNSEEN : e.name, with: e.helps.with.trim(), amount: e.helps.amount }] : []));
  return out.filter((h, i) => out.findIndex((x) => x.name === h.name && x.with === h.with) === i);
};
/** The question a help hangs on, as the answers are kept by it. */
export const helpKey = (who: ID, roll: string, about: string) => `roll:${who}|${roll.trim().toLowerCase()}|${about.trim().toLowerCase()}`;
/** What bears on this roll: the strongest help and the strongest hindrance, so a full wardrobe doesn't pile up. */
export function helpFor(c: Character, st: ParticipantState | undefined, roll: string, yes?: (question: string) => boolean): { amount: number; help?: string } {
  const fit = yes ? helpsOn(c, st).filter((h) => yes(helpKey(c.id, roll, h.with))) : [];
  const best = fit.filter((h) => h.amount > 0).sort((a, b) => b.amount - a.amount)[0];
  const worst = fit.filter((h) => h.amount < 0).sort((a, b) => a.amount - b.amount)[0];
  const counted = [best, worst].filter(Boolean);
  return { amount: counted.reduce((n, h) => n + h.amount, 0), help: counted.map((h) => h.name).join(", ") || undefined };
}

/** Can't act: the name of what holds them, if anything does. */
export const heldBy = (c: Character, st: ParticipantState | undefined) => effectsOn(c, st).find((h) => h.effect.held)?.effect.name;

/** Someone as they are right now: attributes, armor and blows with every effect on them counted in. */
export function asTheyAre(c: Character, st: ParticipantState | undefined): Character {
  const on = effectsOn(c, st);
  const sheet = c.stats.own ?? c.stats.abilities;
  const grown = grownAbilities(c, st);
  // What better armor adds, and what a creature that turned up in some has from it.
  const plate = (st?.inventory ?? []).reduce((n, i) => n + (i.equipped && i.kind === "armor" && !i.out ? (i.upgrade ?? 0) + (i.fitted ?? 0) : 0), 0);
  if (!on.length && !plate) return st?.raised ? { ...c, stats: { ...c.stats, abilities: grown, own: sheet } } : c;
  const rules = rulesFor(c);
  const sum = (pick: (e: Effect) => number | undefined) => on.reduce((n, h) => n + (pick(h.effect) ?? 0), 0);
  const abilities = { ...grown };
  for (const { effect } of on) {
    // Two of the six that one attribute stands in for count once: the stronger.
    const by = new Map<string, number>();
    for (const [k, n] of Object.entries(effect.abilities ?? {})) {
      const key = attributeOf(k, rules)?.key ?? k;
      if (Math.abs(n) > Math.abs(by.get(key) ?? 0)) by.set(key, n);
    }
    for (const [key, n] of by) {
      // The six the engine rolls follow the world's attribute that stands in for them.
      const twins = rules.attributes.length ? CLASSIC.filter((x) => x.key !== key && attributeOf(x.key, rules)?.key === key).map((x) => x.key) : [];
      for (const x of [key, ...twins]) abilities[x] = (abilities[x] ?? 10) + n;
    }
  }
  return {
    ...c,
    stats: { ...c.stats, abilities, own: sheet, armorClass: c.stats.armorClass + plate + sum((e) => e.armor), bonus: { hit: sum((e) => e.hit), damage: sum((e) => e.damage) } },
  };
}

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

/** How many rounds have gone by: each of your messages, and in a fight each turn you used. */
export function roundsOf(chat: Chat, upto = chat.messages.length): number {
  let n = 0;
  let fight = false;
  for (const m of chat.messages.slice(0, upto)) {
    if (m.turn || (m.role === "user" && !fight)) n++;
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) if (e.type === "combat" && (e.change === "start" || e.change === "end")) fight = e.change === "start";
  }
  return n;
}

const MINUTES = { minutes: 1, hours: 60 };
/** When an effect with a length in time is over. */
const endsAt = (h: { effect: Effect; at?: number }, dayMinutes: number) => {
  const l = h.effect.lasts;
  return typeof l === "string" || l.unit === "rounds" || h.at === undefined ? Infinity : h.at + l.n * (l.unit === "days" ? dayMinutes : MINUTES[l.unit]);
};
const endsRound = (h: { effect: Effect; round?: number }) => {
  const l = h.effect.lasts;
  return typeof l === "string" || l.unit !== "rounds" || h.round === undefined ? Infinity : h.round + l.n;
};
/** What's left of it: "2 rounds", "about 3 hours". */
export function timeLeft(h: Holding, now: { at: number; round: number }, dayMinutes: number): string | undefined {
  const r = endsRound(h) - now.round;
  if (Number.isFinite(r)) return `${Math.max(1, r)} round${r > 1 ? "s" : ""}`;
  const m = endsAt(h, dayMinutes) - now.at;
  if (!Number.isFinite(m)) return undefined;
  return m >= dayMinutes ? `${Math.round(m / dayMinutes)}d` : m >= 60 ? `${Math.round(m / 60)}h` : `${Math.max(1, Math.round(m))} min`;
}

/** Roll to shake an effect off: d20 and the attribute, against this. */
const SHAKE = 12;
/** Why a bar changed by itself. Not worth a line each time. */
export const WITH_TIME = "with time";
export const quiet = (e: GameEvent) => e.type === "pocket" || (e.type === "coins" && e.reason === THEIR_TILL) || (e.type === "identify" && e.how === "held" && !e.won) || (e.type === "item" && (e.reason === "made" || e.reason === "gathered")) || (e.type === "gather" && e.change === "open") || e.type === "clock" || e.type === "hours" || e.type === "spawn" || e.type === "assist" || (e.type === "quest" && (e.change === "plant" || (e.change === "giver" && !e.late?.known))) || (e.type === "wear" && !e.say) || (e.type === "thing" && !describeThing(e)) || (e.type === "resource" && e.reason === WITH_TIME);

/** What a merchant with an empty purse gets, to have something to trade with. */
export const THEIR_TILL = "their till";

/** What came about by itself on the way: an effect that takes hold or ends, a thing worn out, a defect showing. */
const byItself = (e: GameEvent) =>
  e.type === "effect" || (e.type === "wear" && !!e.say && e.say !== "now") || (e.type === "item" && /^(broken for good|gone bad|used up|went off|was .+)$/.test(e.reason)) || (e.type === "identify" && !!e.curse);
/** Marks what gets a card of its own, for the story to react to. `all`: nobody did any of it. */
export const setApart = (events: GameEvent[], all = false): GameEvent[] => events.map((e) => (!e.auto && !quiet(e) && (all || byItself(e)) ? { ...e, auto: true as const } : e));

/** Marks an item's bar among those that drift. */
const ITEM = "item:";
/**
 * Carries the rules forward to now: bars drift, effects do what they do each
 * round, hour or day, get shaken off, and run out. Changes `states` as it goes.
 */
export function passTime(ctx: { chat: Chat; characters: Record<ID, Character>; states: States; catalog?: CatalogItem[]; dayMinutes: number; /** What time does nothing to now. */ still?: (x: { name: string; text?: string }) => boolean; /** Something goes off in their hands. */ burst?: (item: Item, holder: Character) => void; /** What burns where it lies, and how to let it. */ loose?: { keys: string[]; tick: (rounds: number, counted: string[]) => void } }, now: { at: number; round: number }, push: (e: GameEvent) => void): void {
  const { chat, characters, states, dayMinutes } = ctx;
  let last: Extract<GameEvent, { type: "clock" }> | undefined;
  for (let i = chat.messages.length - 1; i >= 0 && !last; i--)
    for (const e of chat.messages[i].swipes[chat.messages[i].activeSwipe]?.events ?? []) if (e.type === "clock") last = e;
  const here = chat.participants.filter((p) => isPresent(p) && characters[p.characterId] && states[p.characterId]);
  const ours = here.filter((p) => p.status === "group" || p.characterId === chat.playerCharacterId);
  const drifting = [...new Set(ours.flatMap((p) => resourceDefs(characters[p.characterId]).filter((r) => r.drift?.amount && r.drift.hours > 0 && !ctx.still?.(r)).map((r) => r.key)))];
  for (const p of ours) for (const i of states[p.characterId].inventory) for (const b of barsOn(i, rulesFor(characters[p.characterId]))) if (((b.drift?.amount && b.drift.hours > 0) || b.round) && !drifting.includes(ITEM + b.key)) drifting.push(ITEM + b.key);
  for (const k of ctx.loose?.keys ?? []) if (!drifting.includes(ITEM + k)) drifting.push(ITEM + k);
  drifting.sort();
  /** What someone's bars have brought to a head, with these values. */
  const reached = (c: Character, value: (r: Resource) => number, st: ParticipantState) =>
    resourceDefs(c).flatMap((r) =>
      marksOf(r, value(r), barMax(r, st)).flatMap((m) => {
        const effect = rulesFor(c).effects.find((e) => e.id === m.effect);
        return effect && happens(effect) && !ctx.still?.(r) && !ctx.still?.(effect) ? [{ id: `${c.id}|${r.key}|${effect.id}`, effect }] : [];
      }),
    );
  const heads = (c: Character) => reached(c, (r) => states[c.id].resources[r.key] ?? barStart(r), states[c.id]);
  // Before the first time, only what a bar starts out at is nothing new.
  const struck = last ? (last.struck ?? []) : here.flatMap((p) => reached(characters[p.characterId], barStart, states[p.characterId]).map((x) => x.id));
  let still = struck.filter((x) => !here.some((p) => x.startsWith(`${p.characterId}|`)));
  const busy = struck.length > 0 || here.some((p) => heads(characters[p.characterId]).length) || here.some((p) => effectsOn(characters[p.characterId], states[p.characterId]).some((h) => h.from === "effect" || h.effect.every));
  const mending = here.flatMap((p) => {
    const c = characters[p.characterId];
    const share = (chat.monsters?.find((m) => m.id === c.id)?.enhanced ?? []).reduce((n, e) => n + (e.heals ?? 0), 0);
    return share > 0 && !isDead(states[c.id]) && !isDown(c, states[c.id]) ? [{ c, share }] : [];
  });
  if (!drifting.length && !busy && !mending.length) return;
  const stamp = () => push({ type: "clock", at: now.at, round: now.round, bars: drifting, ...(still.length && { struck: still }) });
  // The first time, there is nothing to catch up on.
  const from: { at: number; round: number; bars: string[] } = last ?? { ...now, bars: [] };
  const crossed = (minutes: number, since: number, until = now.at) => Math.max(0, Math.floor(until / minutes) - Math.floor(since / minutes));

  ctx.loose?.tick(now.round - from.round, from.bars.filter((k) => k.startsWith(ITEM)).map((k) => k.slice(ITEM.length)));
  for (const { c, share } of mending) {
    const def = resourceDef(c, "hp");
    const rounds = now.round - from.round;
    if (!def || rounds <= 0) continue;
    const [have, most] = [states[c.id].resources.hp ?? barStart(def), barMax(def, states[c.id])];
    const back = Math.min(most - have, rounds * Math.max(1, Math.round((most * share) / 100)));
    if (back > 0) push({ type: "hp", actorId: c.id, delta: back, reason: "wounds close" });
  }
  for (const p of here) {
    const c = characters[p.characterId];
    const st = states[c.id];
    if (isDead(st)) continue;
    const before = new Set(effectsOn(c, st).filter((h) => h.from === "bar").map((h) => h.effect.name));
    const change = (key: string, amount: number, reason: string) => {
      const def = resourceDef(c, key);
      if (!def) return;
      const have = st.resources[key] ?? barStart(def);
      const to = Math.max(barMin(def), Math.min(barMax(def, st), have + amount));
      if (to !== have) push(resourceEvent(c.id, key, to - have, reason));
    };
    if (ours.includes(p))
      for (const r of resourceDefs(c)) {
        if (!r.drift?.amount || !(r.drift.hours > 0) || !from.bars.includes(r.key) || ctx.still?.(r)) continue;
        const n = crossed(r.drift.hours * 60, from.at);
        if (n) change(r.key, n * r.drift.amount, WITH_TIME);
      }
    if (ours.includes(p))
      for (const { name } of [...st.inventory])
        for (const b of barsOn(st.inventory.find((i) => i.name === name) ?? { name, kind: "misc", description: "", quantity: 0 }, rulesFor(c))) {
          if (!from.bars.includes(ITEM + b.key)) continue;
          const n = (b.drift?.amount && b.drift.hours > 0 ? crossed(b.drift.hours * 60, from.at) * b.drift.amount : 0) + (b.round ? Math.max(0, now.round - from.round) * b.round : 0);
          const item = () => states[c.id].inventory.find((i) => i.name === name);
          const which = n && item() ? timeRuns(item()!, b, rulesFor(c)) : undefined;
          if (which) changeItemBar({ item, who: c.id, rules: rulesFor(c), catalog: ctx.catalog, push, burst: (i) => ctx.burst?.(i, c) }, b.key, n, WITH_TIME, which === "one" ? undefined : which);
        }
    const kept = asTheyAre(c, st);
    for (const h of effectsOn(c, st)) {
      const e = h.effect;
      const since = Math.max(from.at, h.at ?? 0);
      const passed = Math.max(0, Math.min(now.round, endsRound(h)) - Math.max(from.round, h.round ?? 0));
      const times = e.every === "round" ? passed : e.every ? crossed(e.every === "hour" ? 60 : dayMinutes, since, Math.min(now.at, endsAt(h, dayMinutes))) : 0;
      if (times && !ctx.still?.(e))
        for (const b of e.bars ?? []) {
          const sign = b.amount.startsWith("-") ? -1 : 1;
          let sum = 0;
          for (let i = 0; i < Math.min(times, 200); i++) sum += roll(b.amount.replace(/^[+-]/, "")).total;
          change(b.key, sign * sum, h.hidden ? UNSEEN : e.name);
        }
      if (h.from !== "effect") continue;
      const end = (reason: string) => push({ type: "effect", change: "end", actorId: c.id, effect: e, at: now.at, round: now.round, reason });
      if (now.round >= endsRound(h) || now.at >= endsAt(h, dayMinutes)) {
        end("wore off");
        continue;
      }
      if (!e.shake || !passed) continue;
      const mod = abilityMod(kept.stats.abilities[e.shake] ?? 10);
      const r = roll("1d20");
      const won = r.total + mod >= SHAKE;
      push({ type: "roll", actorId: c.id, label: `Shake off ${e.name} (${attributeShort(e.shake, rulesFor(c))}) vs ${SHAKE}: ${won ? "success" : "failure"}`, expression: `1d20${mod < 0 ? mod : `+${mod}`}`, rolls: r.rolls, modifier: mod, total: r.total + mod });
      if (won) end("shaken off");
    }
    // A bar that came to its mark sets this off, once: it takes what it takes from the bars, and lasts as long as it says.
    for (const { id, effect: e } of heads(c)) {
      if (struck.includes(id)) continue;
      for (const b of e.bars ?? []) change(b.key, (b.amount.startsWith("-") ? -1 : 1) * roll(b.amount.replace(/^[+-]/, "")).total, e.name);
      if (e.lasts === "once") push({ type: "note", text: `${c.name}: ${e.name.toLowerCase()}` });
      else push({ type: "effect", change: "start", actorId: c.id, effect: e, at: now.at, round: now.round });
      still.push(id);
    }
    // Off the mark again: it can happen anew.
    const at = heads(c).map((x) => x.id);
    still = still.filter((x) => !x.startsWith(`${c.id}|`) || at.includes(x));
    still.push(...at.filter((x) => struck.includes(x) && !still.includes(x)));
    // Something a bar brought on (or that has passed) is worth saying.
    const after = effectsOn(c, st).filter((h) => h.from === "bar").map((h) => h.effect.name);
    for (const name of after) if (!before.has(name)) push({ type: "note", text: `${c.name} is now ${name.toLowerCase()}` });
  }
  // Kept only when there's something new to remember.
  if (!last || from.round !== now.round || crossed(60, from.at) || drifting.join() !== from.bars.join() || still.join() !== struck.join()) stamp();
}

/** The questions an item or action hangs on, for the model to answer before it's used that way. */
export const questionsIn = (uses: EffectUse[] | undefined, when: EffectUse["when"]): string[] => (uses ?? []).flatMap((u) => (u.only?.trim() && u.when === when ? [u.only.trim()] : []));
