/**
 * Creatures that turn up with something better than their claws: a weapon in
 * hand, armor on, a saddle. Real items of the world, now and then upgraded or
 * enchanted, that count in a fight and lie there after it.
 */
import type { CatalogItem, Character, Difficulty, EquipRules, Item, Monster, Rarity, Rules, Threat, World } from "../types";
import { FITS, creatureSlots, fitOf, guessFit } from "./body";
import { averageDice } from "./dice";
import { enchanted, enchantments, nextUpgrade, seat, upgraded } from "./enchant";
import { RARITIES, rarityOf, toInventoryItem } from "./items";
import { RESOURCE } from "./loot";
import { FINEST, isMonsterCharacter, isPeaceful } from "./monsters";
import { craftingOf } from "./recipes";
import { rulesOf } from "./rules";

export const DEFAULT_EQUIPPED: EquipRules = {
  chances: { harmless: 0, minion: 5, standard: 15, elite: 35, boss: 60, legendary: 80 },
  improved: { harmless: 0, minion: 10, standard: 20, elite: 40, boss: 60, legendary: 80 },
};
export const equippedRules = (rules?: Pick<Rules, "equipped">): EquipRules => ({
  chances: { ...DEFAULT_EQUIPPED.chances, ...rules?.equipped?.chances },
  improved: { ...DEFAULT_EQUIPPED.improved, ...rules?.equipped?.improved },
});

/** How many things one has, the most levels an upgrade of its has, and the most all of it adds to its armor: it still has to be hit. */
const LIMITS: Record<Threat, { pieces: [number, number]; levels: number; armor: number }> = {
  harmless: { pieces: [0, 0], levels: 0, armor: 0 },
  minion: { pieces: [1, 1], levels: 1, armor: 1 },
  standard: { pieces: [1, 2], levels: 1, armor: 2 },
  elite: { pieces: [2, 3], levels: 2, armor: 3 },
  boss: { pieces: [2, 4], levels: 2, armor: 4 },
  legendary: { pieces: [3, 5], levels: 3, armor: 5 },
};
const rank = (r?: Rarity) => RARITIES.findIndex((x) => x.key === rarityOf(r).key);
/** Turns a blade, going by its name: a tunic doesn't. */
const HARD = /armou?r|\b\w*mail\b|\bplate|cuirass|breastplate|hauberk|shield|buckler|\bhelm|gauntlet|greave|pauldron|leathers|jerkin|gambeson|brigandine|lamellar|scales?\b|bracer|vambrace|sabaton|barding|exosuit|carapace|kevlar|flak|ballistic|\briot\b|tactical/i;
/** Made for an animal. */
const TACK = /\b(barding|saddle|howdah|collar|harness|bridle|caparison|horse|steed|mount|hound|beast|warbeast)('s|s)?\b/i;
const UNDER = /\b(drawers|underclothes|underclothing|underwear|lingerie|linens?|undershirt)\b/i;

const worn = (i: CatalogItem) => i.effects?.some((u) => u.when === "worn" && !u.curse);
/** What of the world's things a creature could have on it, by where it goes. */
export function couldWear(m: Monster, rules: Rules, catalog: CatalogItem[]): CatalogItem[] {
  const slots = new Set(creatureSlots(m, rules).map((s) => s.fits));
  const hands = slots.has("hand");
  const usual = new Set(FITS.map((f) => f.key).filter((k) => k !== "saddle"));
  return catalog.filter((i) => {
    if (i.kind === "quest" || i.kind === "consumable" || i.bears || i.tags?.includes(RESOURCE) || rank(i.rarity) > rank(FINEST[m.threat]) || UNDER.test(i.name)) return false;
    const fit = i.slot === "none" ? undefined : (i.slot ?? guessFit(i.name, i.kind));
    if (!fit || !slots.has(fit === "two-handed" ? "hand" : fit)) return false;
    // Without hands it wears what was made for its kind: nobody puts a robe on a wolf.
    if (hands ? TACK.test(i.name) && usual.has(fit) && fit !== "accessory" : usual.has(fit) && !TACK.test(i.name)) return false;
    return i.kind === "weapon" ? averageDice(i.dice) > 0 : fit === "saddle" || (i.kind === "armor" && HARD.test(i.name)) || !!worn(i);
  });
}

/** What one has besides what its kind carries, if anything: rolled as it turns up. `had`: what it carries already. */
export function armed(m: Monster, world: Pick<World, "rules" | "crafting"> | undefined, catalog: CatalogItem[], level: Difficulty, had: Item[] = [], random = Math.random): Item[] {
  const rules = rulesOf(world);
  const r = equippedRules(rules);
  if (!level.combat || m.threat === "harmless" || isPeaceful(m) || random() * 100 >= (r.chances[m.threat] * level.equipped) / 100) return [];
  const free = creatureSlots(m, rules).map((s) => s.fits);
  const take = (fit: string): boolean => {
    const [kind, n] = fit === "two-handed" ? ["hand", 2] : [fit, 1];
    if (free.filter((f) => f === kind).length < n) return false;
    for (let k = 0; k < n; k++) free.splice(free.indexOf(kind), 1);
    return true;
  };
  for (const i of had) if (i.equipped) take(fitOf(i) ?? "");
  const limit = LIMITS[m.threat];
  const crafting = craftingOf(world);
  const [least, most] = limit.pieces;
  const count = least + Math.floor(random() * (most - least + 1));
  let pool = couldWear(m, rules, catalog);
  let armor = limit.armor;
  const out: Item[] = [];
  while (out.length < count && pool.length) {
    // A weapon comes first, mostly. Finer things are rarer, though not as rare as in a chest.
    const weapons = !out.length && random() < 0.75 ? pool.filter((i) => i.kind === "weapon") : [];
    const from = weapons.length ? weapons : pool;
    let at = random() * from.reduce((n, i) => n + Math.sqrt(rarityOf(i.rarity).weight), 0);
    const pick = from.find((i) => (at -= Math.sqrt(rarityOf(i.rarity).weight)) < 0) ?? from[from.length - 1];
    pool = pool.filter((i) => i !== pick);
    let item = toInventoryItem(pick);
    if (!take(fitOf(item)!)) continue;
    if (item.kind === "weapon") pool = pool.filter((i) => i.kind !== "weapon");
    if (random() * 100 < r.improved[m.threat]) {
      const better = () => {
        const n = 1 + Math.floor(random() * (item.kind === "armor" ? Math.min(limit.levels, armor) : limit.levels));
        let it = item;
        for (let k = 0; k < n && (item.kind !== "armor" || armor > 0) && nextUpgrade(it, crafting); k++) {
          it = { ...upgraded(it, rules), id: item.id, quantity: 1 } as Item;
          if (item.kind === "armor") armor--;
        }
        return it === item ? undefined : it;
      };
      const magic = () => {
        const fits = crafting.enchanting ? enchantments(rules).filter((e) => seat({ effect: e.id, when: "hit" }, item, rules, crafting)) : [];
        const made = fits.length ? enchanted(item, { effect: fits[Math.floor(random() * fits.length)].id, when: "hit" }, rules, crafting) : null;
        return made ? ({ ...made.item, id: item.id, quantity: 1 } as Item) : undefined;
      };
      item = (random() < 0.5 ? (better() ?? magic()) : (magic() ?? better())) ?? item;
    }
    // Its sheet doesn't count what it has on. Something that guards by its own rule does that already.
    const guards = item.kind === "armor" && HARD.test(pick.name) && !pick.effects?.some((u) => u.when === "worn" && u.is?.armor) ? Math.min(armor, (fitOf(item) === "chest" ? 2 : 1) + (rank(item.rarity) > 1 ? 1 : 0)) : 0;
    armor -= guards;
    out.push({ ...item, equipped: true, fitted: guards });
  }
  return out;
}

/** What a blow with a weapon comes to for a creature that brought it: a giant with a sword hits like a giant. `damage`: as anyone would with it. */
export function heft(c: Character, i: Pick<Item, "fitted" | "out" | "upgrade">, damage: string | undefined): string | undefined {
  if (i.fitted === undefined || i.out || !isMonsterCharacter(c)) return damage;
  const own = c.spells.filter((s) => s.effect === "damage" && averageDice(s.dice) > 0).sort((a, b) => averageDice(a.dice) - averageDice(b.dice));
  const usual = own[Math.floor(own.length / 2)]?.dice;
  const dealt = usual && `${usual}${i.upgrade ? `+${i.upgrade}` : ""}`;
  return dealt && averageDice(dealt) > averageDice(damage) ? dealt : damage;
}
