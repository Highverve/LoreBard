/**
 * The item catalog: rarities and their worth, which items a world uses,
 * finding catalog items by name, and copying them into inventories.
 */
import type { CatalogItem, ID, Item, ItemKind, Rarity } from "../types";
import { newId } from "./defaults";

export const ITEM_KINDS: ItemKind[] = ["weapon", "armor", "consumable", "quest", "misc"];

export interface RarityInfo {
  key: Rarity;
  label: string;
  /** Usual worth in coins. */
  value: number;
  /** Relative chance in loot (chests, drops): Common is found 200 times as often as an Artifact. */
  weight: number;
  /** Text colour, border and soft background classes. */
  text: string;
  border: string;
  bg: string;
  /** Extra words for drawing its icon. */
  look: string;
}

export const RARITIES: RarityInfo[] = [
  { key: "common", label: "Common", value: 10, weight: 50, text: "text-zinc-300", border: "border-zinc-400/25", bg: "bg-zinc-400/10", look: "plain, simple, well-used" },
  { key: "uncommon", label: "Uncommon", value: 40, weight: 25, text: "text-emerald-300", border: "border-emerald-400/35", bg: "bg-emerald-400/10", look: "well-crafted, fine details" },
  { key: "rare", label: "Rare", value: 400, weight: 12, text: "text-sky-300", border: "border-sky-400/40", bg: "bg-sky-400/10", look: "masterwork, faint magical glow" },
  { key: "very_rare", label: "Very Rare", value: 4000, weight: 5, text: "text-violet-300", border: "border-violet-400/45", bg: "bg-violet-400/10", look: "ornate, glowing runes, magical aura" },
  { key: "legendary", label: "Legendary", value: 20000, weight: 1.5, text: "text-orange-300", border: "border-orange-400/50", bg: "bg-orange-400/10", look: "legendary, intricate gold filigree, radiant magical aura" },
  { key: "artifact", label: "Artifact", value: 100000, weight: 0.25, text: "text-amber-200", border: "border-amber-300/60", bg: "bg-amber-300/10", look: "ancient artifact, otherworldly, blazing with power" },
];

/** What raw materials are, so one can stand in for another of its kind. */
export const MATERIALS: { key: string; name: string; says: string }[] = [
  { key: "hide", name: "Hide", says: "skin, fur, scales, feathers" },
  { key: "bone", name: "Bone", says: "bone, horn, claw, fang, shell" },
  { key: "meat", name: "Meat", says: "flesh, organs, eggs" },
  { key: "plant", name: "Plant", says: "leaf, petal, root, seed, moss, mushroom" },
  { key: "wood", name: "Wood", says: "wood, bark" },
  { key: "cloth", name: "Cloth", says: "wool, thread, silk, fiber, sinew, paper" },
  { key: "stone", name: "Stone", says: "stone, clay, sand, pottery" },
  { key: "metal", name: "Metal", says: "metal, ore, scrap, machine parts" },
  { key: "crystal", name: "Crystal", says: "crystal, gem, glass" },
  { key: "powder", name: "Powder", says: "dust, ash, pollen, spores" },
  { key: "liquid", name: "Liquid", says: "blood, oil, sap, venom, resin" },
  { key: "essence", name: "Essence", says: "spirit, energy, light or shadow made solid" },
];

export const rarityOf = (r?: Rarity): RarityInfo => RARITIES.find((x) => x.key === r) ?? RARITIES[0];

export const coins = (n: number) => `${Math.round(n).toLocaleString("en-US")} coin${Math.round(n) === 1 ? "" : "s"}`;

export function blankItem(worldIds: ID[] = []): CatalogItem {
  const now = Date.now();
  return { id: newId(), name: "", description: "", kind: "misc", rarity: "common", value: 10, worldIds, createdAt: now, updatedAt: now };
}

/** Items a world uses: its own and those for any world. */
export const itemsForWorld = (items: CatalogItem[], worldId?: ID) =>
  items.filter((i) => i.worldIds.length === 0 || (!!worldId && i.worldIds.includes(worldId)));

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/^(an?|the|some)\s+/, "")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const singular = (s: string) => s.replace(/(?<!s)s$/, "");

/** The catalog item with this name ("a Frostbite Dagger", "frostbite daggers"), if any. */
export function catalogMatch(items: CatalogItem[], name: string): CatalogItem | undefined {
  const n = singular(norm(name));
  if (!n) return undefined;
  return items.find((i) => singular(norm(i.name)) === n);
}

/** Catalog items whose names appear in the text, longest names first (at most `max`). */
export function mentionedItems(items: CatalogItem[], text: string, max = 5): CatalogItem[] {
  const t = ` ${norm(text)} `;
  return items
    .filter((i) => {
      const n = norm(i.name);
      return n.length > 2 && (t.includes(` ${n} `) || t.includes(` ${n}s `));
    })
    .sort((a, b) => b.name.length - a.name.length)
    .slice(0, max);
}

/** What a catalog item gives an inventory copy (everything but id and quantity). */
export const copyFields = (c: CatalogItem): Omit<Item, "id" | "quantity"> => ({
  name: c.name,
  description: c.description,
  kind: c.kind,
  ...(c.slot && { slot: c.slot }),
  dice: c.dice,
  effect: c.effect,
  rarity: c.rarity,
  value: c.value,
  icon: c.icon,
  ...(c.bears && { bears: c.bears }),
  // (An enchanted gem made by a recipe is in no catalog.)
  ...(!c.id.startsWith("gem:") && { catalogId: c.id }),
});

/**
 * Inventory copies show their catalog item's icon: a copy with none (made
 * before the icon was drawn) or with the icon the catalog item had before
 * (`was`, now replaced) gets the current one. Returns the new list, or
 * undefined when nothing changed.
 */
export function withCatalogIcons(inventory: Item[], catalog: Record<ID, CatalogItem>, was: Record<ID, string | undefined> = {}): Item[] | undefined {
  let changed = false;
  const out = inventory.map((it) => {
    const icon = it.catalogId ? catalog[it.catalogId]?.icon : undefined;
    if (!icon || it.icon === icon) return it;
    if (it.icon && it.icon !== was[it.catalogId!]) return it;
    changed = true;
    return { ...it, icon };
  });
  return changed ? out : undefined;
}

/** What an adventure keeps a carried item's icon under: its name, so every copy of it shows the same one. */
export const iconKey = (name: string) => name.trim().toLowerCase();
const RAW: [string, RegExp][] = [
  ["crystal", /\b(crystals?|quartz|gems?|gemstones?|rub(?:y|ies)|sapphires?|emeralds?|diamonds?|amethysts?|topaz|opals?|garnets?)( (shards?|fragments?|splinters?|chunks?|clusters?))?$/],
  ["metal", /\b(ore|ores|ingots?|nuggets?|scrap metal|metal scraps?|(iron|steel|copper|bronze|tin|lead|silver|gold) (bars?|scraps?))$/],
  ["hide", /\b(hides?|pelts?|furs?|(raw|cured) leather|leather scraps?)$/],
  ["wood", /\b(logs?|planks?|driftwood|firewood|timber|branch(es)?)$/],
  ["plant", /\b(herbs?|roots?|moss|petals?|mushrooms?|seaweed|kelp)$/],
  ["bone", /\b(bones?|antlers?|tusks?|fangs?|claws?)$/],
  ["liquid", /\b(resin|sap|venom|ichor)$/],
  ["cloth", /\b(raw silk|wool|thread|yarn)$/],
];
/** What a thing that only the story made is, when its name says it's raw stuff: "Crystal Shards From Viridis Depth". */
export function rawMaterial(name: string): string | undefined {
  const plain = name.toLowerCase().replace(/\(.*?\)/g, "").replace(/\s+(from|of|in|with|on)\s.*$/, "").trim();
  return RAW.find(([, re]) => re.test(plain))?.[0];
}

/** Its picture: its own, or the one drawn in this adventure, also from before it was worked on. */
export const iconOf = (i: { name: string; icon?: string; base?: string }, drawn?: Record<string, string>): string | undefined => i.icon ?? drawn?.[iconKey(i.name)] ?? (i.base ? drawn?.[iconKey(i.base)] : undefined);

export const toInventoryItem = (c: CatalogItem, quantity = 1): Item => ({ id: newId(), quantity, ...copyFields(c) });

/** One line for the DM or a character: "Frostbite Dagger (rare weapon, 1d4+2, worth 400 coins): …". */
export function itemLine(i: CatalogItem): string {
  const bits = [`${rarityOf(i.rarity).label.toLowerCase()} ${i.kind}`, i.dice, i.effect, `worth ${coins(i.value)}`].filter(Boolean);
  return `- ${i.name} (${bits.join(", ")})${i.description ? `: ${i.description}` : ""}`;
}

/**
 * The prompt for an item's icon, from its picture words when it has them
 * (made-up names mislead: "Excavator's Drawers" drew a chest of drawers), or
 * its name and look, and its rarity. No language model needed.
 */
export function iconPrompt(i: Pick<CatalogItem, "name" | "description" | "rarity" | "picture">): string {
  const picture = i.picture?.trim().replace(/[.!?,]$/, "");
  if (picture) return ["game item icon", picture, rarityOf(i.rarity).look, "single object centered, (on a plain dark background:1.3), soft rim light"].join(", ");
  const firstSentence = i.description.split(/(?<=[.!?])\s/)[0] ?? "";
  const looks = firstSentence.split(/\s+/).slice(0, 30).join(" ").replace(/[.!?]$/, "");
  return [`game item icon of ${i.name}`, looks, rarityOf(i.rarity).look, "single object centered, (on a plain dark background:1.3), soft rim light"]
    .filter(Boolean)
    .join(", ");
}
