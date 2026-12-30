/**
 * What is done to one item to make it better than it came: levels of upgrade,
 * and effects added to it. An enchantment is one of the world's own effects
 * (Rules > Effects), added to a thing: the same Burning a spell brings. A gem
 * can hold one until it's set into something. What comes of trying is worked
 * out with the other actions (lib/mechanics.ts).
 */
import type { CatalogItem, Crafting, Effect, EffectUse, ID, Item, Recipe, RecipePart, Rules, Ware, World } from "../types";
import { fitOf } from "./body";
import { asWhole, barsOn } from "./itembars";
import { rarityOf, RARITIES } from "./items";
import { craftingOf, madeOf, partPrice, suits } from "./recipes";
import { catalogOf, effectDoes, effectOf, itemRules, rulesOf } from "./rules";
import { worth } from "./shop";
import { wareFields } from "./things";
import { weaponKind } from "./weapons";

type Thing = Item | Ware;
type Fields = Omit<Item, "id" | "quantity">;
const rank = (i: Pick<Item, "rarity">) => Math.max(0, RARITIES.findIndex((r) => r.key === rarityOf(i.rarity).key));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------------------
// Names and words
// ---------------------------------------------------------------------------

/** What an effect of an item's own is called when it goes by the item's name. */
const plainly = (e: Effect): string =>
  e.armor ? "Guarded" : e.damage ? "Fierce" : e.hit ? "True" : e.helps?.amount ? "Skilled" : Object.values(e.abilities ?? {}).some((n) => n > 0) ? "Gifted" : "Charged";
/** A person is frightened; the axe that does it is frightening. The rest go by their effect's name. */
const DOES: Record<string, string> = { charmed: "Charming", frightened: "Frightening", restrained: "Binding", stunned: "Stunning", paralyzed: "Paralyzing", poisoned: "Poisonous", blinded: "Blinding", slowed: "Slowing", weakened: "Weakening", exhausted: "Exhausting" };
const said = (e: Effect) => DOES[e.name.trim().toLowerCase()] ?? cap(e.name.trim());
/** The word an enchantment puts before a name: "Burning". */
export function wordOf(u: EffectUse, rules: Rules, from = ""): string {
  const e = effectOf(u, rules);
  if (!e) return "Charged";
  const shared = u.is && (!e.name.trim() || e.name.trim().split(/\s+/).length > 2 || (!!from && from.toLowerCase().includes(e.name.trim().toLowerCase())));
  return shared ? plainly(e) : said(e);
}
/** Its name with everything done to it in it: "Burning Longsword +1". */
function named(i: Pick<Item, "name" | "base" | "upgrade" | "effects">, rules: Rules): { name: string; base: string } {
  const base = i.base ?? i.name;
  const own = /^(.+?)\s*\+(\d+)$/.exec(base);
  const level = (i.upgrade ?? 0) + (own ? Number(own[2]) : 0);
  const plain = own && i.upgrade ? own[1] : base;
  const words = addedTo(i as Item).map((u) => u.word ?? wordOf(u, rules, base)).filter((w) => !plain.toLowerCase().startsWith(w.toLowerCase()));
  return { base, name: `${[...words, plain].join(" ")}${i.upgrade ? ` +${level}` : ""}` };
}
/** Two that can lie in one pile: the same thing with the same things done to it. */
const alike = (a: Thing, b: Thing) => {
  const of = (x: Thing) => JSON.stringify([x.catalogId ?? x.name, x.upgrade ?? 0, x.bears?.effect, (itemRules(asWhole(x) as Item).effects ?? []).map((u) => [u.effect, u.when, u.curse])]);
  return of(a) === of(b);
};
/** Its new name, unless something else in the pack goes by that already. */
export function freeName(i: Fields, pack: Item[]): Fields {
  const taken = (name: string) => pack.some((x) => x.name.toLowerCase() === name.toLowerCase() && !alike(x, { ...i, name, quantity: 1 }));
  let name = i.name;
  for (let n = 2; taken(name); n++) name = `${i.name} (${n})`;
  return { ...i, name };
}

/** What was done to it, in a line: "+1 to hit and damage; Burning, 35% of hits (−1d6 HP each round)". */
export function workText(i: Thing, rules: Rules): string {
  const n = i.upgrade ?? 0;
  const held = i.bears && effectOf(i.bears, rules);
  return [
    n > 0 && (i.kind === "weapon" ? `+${n} to hit and damage` : `+${n} armor`),
    ...addedTo(i as Item).map((u) => {
      const e = effectOf(u, rules);
      return e && `${u.word ?? e.name}${u.when === "hit" && u.chance !== undefined ? `, ${u.chance}% of hits` : ""} (${effectDoes(e, rules)})`;
    }),
    held && `Holds ${i.bears!.word ?? held.name} (${effectDoes(held, rules)})`,
  ]
    .filter(Boolean)
    .join("; ");
}

// ---------------------------------------------------------------------------
// Upgrades
// ---------------------------------------------------------------------------

export const upgradeCap = (i: Pick<Item, "rarity">, c: Crafting) => c.upgradeCaps[rarityOf(i.rarity).key] ?? 0;
/** The level it would get next; nothing when it can't be made any better. */
export function nextUpgrade(i: Item, c: Crafting): number | undefined {
  const n = (i.upgrade ?? 0) + 1;
  return c.upgrades && (i.kind === "weapon" || i.kind === "armor") && !i.out && i.veiled !== "all" && n <= upgradeCap(i, c) ? n : undefined;
}
/** What the next level takes: what it's made of, and from the second on (or for something rare) some of a finer kind. */
export function upgradeParts(i: Item, world: World | undefined, catalog: CatalogItem[]): RecipePart[] {
  const level = (i.upgrade ?? 0) + 1;
  const material = madeOf(i, world, catalog);
  const finest = Math.max(0, ...catalog.filter((c) => suits({ count: 1, material }, c, catalog)).map(rank));
  const fine = level > 1 || rank(i) > 1 ? Math.max(1, level - 1) : 0;
  const rarity = RARITIES[Math.min(finest, Math.max(1, rank(i) - 1))].key;
  // A world without anything finer takes more of the plain.
  return finest && fine ? [{ count: level + 1, material }, { count: fine, material, rarity }] : [{ count: level + 1 + fine, material }];
}
export const upgradeDc = (i: Item) => 8 + 3 * ((i.upgrade ?? 0) + 1) + rank(i);
export const upgradeMinutes = (i: Item) => 60 * ((i.upgrade ?? 0) + 1);
/** What a level adds to its worth. */
export const upgradeGain = (i: Item) => Math.max(15, Math.round(worth(i) * 0.4));
/** The one that's worked on, a level better. */
export function upgraded(given: Item, rules: Rules): Fields {
  const i = oneOf(given, rules);
  const bar = barsOn({ ...i, quantity: 1 }, rules).find((b) => b.repair);
  const next = { ...i, upgrade: (i.upgrade ?? 0) + 1, value: worth(i) + upgradeGain(given), ...(bar && { gauges: { ...(i.gauges ?? catalogOf(i)?.gauges), [bar.key]: Math.round(bar.max * 1.15) } }) };
  return { ...next, ...named(next, rules) };
}
/** One of a stack, the one in use, as it is. */
function oneOf(i: Item, rules: Rules): Fields {
  const { pieces, ...rest } = wareFields(asWhole(i));
  // What was read from its name stays so when that changes: a Shielded Cloak is no shield.
  return { ...rest, slot: fitOf(i) ?? "none", ...(i.kind === "weapon" && { weapon: weaponKind(i, rules).key }), ...(pieces?.length && { pieces: [pieces[0]] }) };
}
/** What someone in the trade asks for the next level, with your materials or theirs. */
export function upgradePrice(i: Item, world: World | undefined, catalog: CatalogItem[], mine: boolean, rate = 1): number {
  const c = craftingOf(world);
  const goods = upgradeParts(i, world, catalog).reduce((n, p) => n + p.count * partPrice(p, catalog), 0);
  return Math.max(1, Math.round((mine ? upgradeGain(i) * c.makeFee : (upgradeGain(i) + goods) * c.buyFee) * rate));
}

// ---------------------------------------------------------------------------
// Which effects go on what
// ---------------------------------------------------------------------------

export type Goes = NonNullable<Effect["enchants"]>;
const WEAR = new Set(["fx:blunted", "fx:battered"]);
/** What an effect can be put on: as set, or else harmful ones on weapons and helpful ones on what's worn. */
export function goesOn(e: Effect): Goes {
  if (e.lifts || e.restores || e.part || e.stuck || e.lasts === "once") return "none";
  if (e.enchants) return e.enchants;
  if (WEAR.has(e.id)) return "none";
  if (!e.good) return typeof e.lasts === "object" && (e.lasts.unit === "rounds" || e.lasts.unit === "minutes") && !e.breaks ? "weapon" : "none";
  return e.armor || e.hit || e.damage || e.bars?.length || e.helps?.amount || Object.values(e.abilities ?? {}).some(Boolean) ? "worn" : "none";
}
/** What can be chosen for it: nobody wears what harms them. */
export const canGo = (e: Effect): Goes[] => (e.lifts || e.restores || e.part || e.stuck || e.lasts === "once" ? ["none"] : e.good ? ["none", "worn", "weapon", "any"] : ["none", "weapon"]);
export const enchantments = (rules: Rules): Effect[] => rules.effects.filter((e) => e.name.trim() && goesOn(e) !== "none");

const isGear = (i: Thing | CatalogItem) => i.kind === "weapon" || ((i.kind === "armor" || i.kind === "misc") && !!fitOf(i as Item));
/** How this effect sits on that thing; nothing when it doesn't go there. */
export function seat(u: EffectUse, i: Thing, rules: Rules, c: Crafting): EffectUse | undefined {
  const e = effectOf(u, rules);
  if (!e || !isGear(i)) return undefined;
  const arm = i.kind === "weapon";
  const chance = e.held ? Math.ceil(c.enchantChance / 2) : c.enchantChance;
  // One of an item's own goes on the way it was.
  if (u.is) return u.when === "hit" && !arm ? undefined : { ...u, added: true };
  const goes = goesOn(e);
  if (goes !== "any" && goes !== (arm ? "weapon" : "worn")) return undefined;
  return { effect: e.id, added: true, ...(arm && !e.good ? { when: "hit" as const, chance } : { when: "worn" as const }) };
}

// ---------------------------------------------------------------------------
// Enchantments on a thing
// ---------------------------------------------------------------------------

export const addedTo = (i: Thing): EffectUse[] => (itemRules(asWhole(i) as Item).effects ?? []).filter((u) => u.added);
export const slotsFor = (i: Pick<Item, "rarity">, c: Crafting) => c.enchantSlots[rarityOf(i.rarity).key] ?? 0;
/** Something was done to it: it's no longer just any of its kind. */
export const worked = (i: Thing | CatalogItem) => !!i.bears || (!("worldIds" in i) && (!!i.upgrade || addedTo(i).length > 0));

/** With an effect added, and one taken off when it's full (`over`: which, else the oldest). Null: it doesn't go there. */
export function enchanted(given: Item, u: EffectUse, rules: Rules, c: Crafting, over?: ID): { item: Fields; /** The one that was worked on, with nothing added. */ plain: Fields; lost?: EffectUse } | null {
  const i = oneOf(given, rules);
  const sits = seat(u, given, rules, c);
  const had = addedTo(given);
  const id = (x: EffectUse) => x.is?.id ?? x.effect;
  if (!sits || slotsFor(given, c) < 1 || had.some((x) => id(x) === id(u))) return null;
  const lost = had.length >= slotsFor(given, c) ? (had.find((x) => id(x) === over) ?? had[0]) : undefined;
  const next = { ...i, effects: [...(itemRules(i as Item).effects ?? []).filter((x) => x !== lost && !(lost && x.added && id(x) === id(lost))), sits], value: worth(i) + GEM_WORTH };
  return { item: { ...next, ...named(next, rules) }, plain: i, lost };
}
/** What an enchanter asks for setting a gem of yours. */
export const enchantPrice = (gem: Pick<Item, "value" | "rarity">, c: Crafting, rate = 1) => Math.max(5, Math.round(worth(gem) * c.makeFee * rate));
export const enchantDc = (i: Pick<Item, "rarity">) => 10 + 2 * rank(i);
export const ENCHANT_MINUTES = 60;

/** The effects that can be drawn out of it: what was added, and what it came with. */
export function drawable(i: Item, rules: Rules): EffectUse[] {
  if (i.veiled === "all" || i.kind === "quest" || !isGear(i) || i.bears) return [];
  return (itemRules(asWhole(i)).effects ?? []).filter((u) => {
    const e = !u.curse && !u.self && u.when !== "use" ? effectOf(u, rules) : undefined;
    return !!e && (u.is ? !e.stuck && !e.lifts : goesOn(e) !== "none");
  });
}
export const extractDc = (i: Pick<Item, "rarity">, c: Crafting) => c.extractDc + 2 * rank(i);

// ---------------------------------------------------------------------------
// Gems
// ---------------------------------------------------------------------------

/** What an enchanted gem is worth over a plain one. */
export const GEM_WORTH = 60;
/** What can hold an effect: a raw material of the kinds the world says, with nothing in it yet. */
export const isHolder = (i: Item | CatalogItem, c: Crafting, catalog: CatalogItem[]) => !i.bears && i.kind !== "quest" && c.gems.some((material) => suits({ count: 1, material }, i, catalog));
export const holderPart = (c: Crafting): RecipePart[] => c.gems.map((material) => ({ count: 1, material }));

/** A plain one with an effect in it. `from`: the thing it was drawn out of. */
export function gemWith(plain: Item | CatalogItem | Ware, u: EffectUse, rules: Rules, from = ""): Fields {
  const like = "worldIds" in plain ? { name: plain.name, description: plain.description, kind: plain.kind, slot: "none", rarity: plain.rarity, value: plain.value, icon: plain.icon, catalogId: plain.id } : wareFields(plain);
  const word = u.word ?? wordOf(u, rules, from);
  const { added: _a, chance, word: _w, ...use } = u;
  return { ...like, name: `${word} ${like.name}`, base: like.name, rarity: rank(like) < 1 ? "uncommon" : like.rarity, value: worth(like) + GEM_WORTH, bears: { ...use, ...(u.is && chance !== undefined && { chance }), ...(word !== effectOf(u, rules)?.name && { word }) } };
}

/** The recipes for them come with the world's effects: a plain gem and some essence, once the group knows how. */
const kept = new WeakMap<World, Recipe[]>();
export function gemRecipes(world: World | undefined): Recipe[] {
  if (!world) return [];
  const hit = kept.get(world);
  if (hit) return hit;
  const c = craftingOf(world);
  const material = c.gems[0];
  const station = c.stations.find((s) => s.enchants);
  const out = !c.enchanting || !material || !station
    ? []
    : enchantments(rulesOf(world)).map((e): Recipe => {
        const name = `${said(e)} ${cap(material)}`;
        const made: CatalogItem = { id: `gem:${e.id}`, name, description: "", kind: "misc", slot: "none", rarity: "uncommon", value: GEM_WORTH + 40, material, bears: { effect: e.id, when: e.good ? "worn" : "hit" }, worldIds: [], createdAt: 0, updatedAt: 0 };
        return { id: made.id, itemId: made.id, name, count: 1, parts: [{ count: 1, material }, { count: 2, material: "essence" }], station: station.key, minutes: ENCHANT_MINUTES, ability: c.enchantAbility, made };
      });
  kept.set(world, out);
  return out;
}

// ---------------------------------------------------------------------------
// Found that way
// ---------------------------------------------------------------------------

const some = <T>(list: T[]): T | undefined => list[Math.floor(Math.random() * list.length)];
/** Now and then something among what's found or sold holds an effect already: a gem, a weapon, something to wear. */
export function charged<T extends Ware>(items: T[], world: Partial<Pick<World, "rules" | "crafting">> | undefined): T[] {
  const c = craftingOf(world as World | undefined);
  const rules = rulesOf(world as World | undefined);
  const effects = c.enchanting ? enchantments(rules) : [];
  if (!effects.length) return items;
  return items.flatMap((w): T[] => {
    if (w.kind === "quest" || worked(w) || w.quantity < 1) return [w];
    const { quantity, ...rest } = w;
    const others = quantity > 1 ? [{ ...w, quantity: quantity - 1 }] : [];
    const material = catalogOf(w)?.material;
    if (material && c.gems.includes(material) && w.kind !== "weapon" && w.kind !== "armor") {
      if (Math.random() * 100 >= c.gemsFound) return [w];
      return [...others, { ...gemWith(rest as unknown as Ware, { effect: some(effects)!.id, when: "hit" }, rules), quantity: 1 } as T];
    }
    if (!isGear(w) || slotsFor(w, c) < 1 || Math.random() * 100 >= c.enchantedFound) return [w];
    const fit = some(effects.filter((e) => seat({ effect: e.id, when: "hit" }, w, rules, c)));
    const made = fit && enchanted({ ...w, id: "", quantity: 1 } as Item, { effect: fit.id, when: "hit" }, rules, c);
    return made ? [...others, { ...made.item, quantity: 1 } as T] : [w];
  });
}
/** A few of them for someone who deals in such things. */
export function gemStock(world: World | undefined, catalog: CatalogItem[], n: number): Ware[] {
  const c = craftingOf(world);
  const rules = rulesOf(world);
  const effects = c.enchanting ? [...enchantments(rules)] : [];
  const plain = catalog.filter((i) => isHolder(i, c, catalog) && rank(i) < 3);
  const out: Ware[] = [];
  while (out.length < n && effects.length && plain.length) {
    const [e] = effects.splice(Math.floor(Math.random() * effects.length), 1);
    out.push({ ...gemWith(some(plain)!, { effect: e.id, when: "hit" }, rules), quantity: 1 });
  }
  return out;
}
