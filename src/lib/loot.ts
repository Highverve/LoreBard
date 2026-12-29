/**
 * Loot tables: how much turns up in what, how fine it is and what it leans
 * toward. The things themselves come from the world's item catalog. A world
 * without its own tables goes by the ones here.
 */
import type { ItemKind, Loot, LootTable, Thing, World } from "../types";

/** The table for whatever no other fits. It can't be removed, and has no words. */
export const OTHER = "other";

const TABLES: LootTable[] = [
  { id: "treasure", name: "Treasure", words: "treasure, hoard, strongbox, coffer, vault, safe, royal, gilded, jewel, jewelled", items: [2, 4], coins: [12, 36], finer: 2 },
  { id: "arms", name: "Arms", words: "armory, armoury, arsenal, weapon, gun, rack, quiver", items: [1, 2], coins: [0, 0], finer: 1, kinds: ["weapon", "armor"] },
  { id: "provisions", name: "Provisions", words: "larder, pantry, barrel, cask, keg, fridge, medicine, kitchen", items: [1, 3], coins: [0, 0], finer: 1, kinds: ["consumable"] },
  { id: "small", name: "Small things", words: "pouch, purse, drawer, box, jar, vase, urn, pot, basket, bowl, sack, satchel, bag, coat, cloak, bucket", items: [0, 1], coins: [0, 6], finer: 1 },
  { id: OTHER, name: "Anything else", words: "", items: [1, 3], coins: [0, 10], finer: 1 },
];

const LOOT: Loot = {
  tables: TABLES,
  // What one leaves on average, the coins at level 1.
  creatures: { harmless: { items: 0, coins: 0 }, minion: { items: 0.2, coins: 1 }, standard: { items: 0.45, coins: 4 }, elite: { items: 1.2, coins: 10 }, boss: { items: 2.4, coins: 24 }, legendary: { items: 3.4, coins: 48 } },
  wares: 10,
  fresh: "sometimes",
};

/** How often one of the things found is newly made up, in percent. */
export const FRESH = { never: 0, rarely: 5, sometimes: 12, often: 30 } as const;
/** How fine a table's things are: what the chance of anything above common is multiplied by. */
export const FINER = [
  { value: 0.5, label: "Plainer" },
  { value: 1, label: "Usual" },
  { value: 2, label: "Finer" },
  { value: 4, label: "Finest" },
];
/** What a table can lean toward. */
export const LEANS: ItemKind[] = ["weapon", "armor", "consumable", "misc"];

export const worldLoot = (world: Pick<World, "loot"> | undefined): Loot => ({ ...LOOT, ...world?.loot });

const says = (text: string, words: string) =>
  words.split(",").some((w) => {
    const word = w.trim().toLowerCase().replace(/[^\p{L}\p{N} '-]/gu, ".");
    return !!word && new RegExp(`(?<!\\p{L})${word}(?:e?s|ed)?(?!\\p{L})`, "u").test(text.toLowerCase());
  });

/** The table something is filled from: by its name, and for finer things by how it's described too. */
export function tableFor(thing: Pick<Thing, "name" | "text">, tables: LootTable[]): LootTable {
  return tables.find((t) => t.id !== OTHER && (says(thing.name, t.words) || (t.finer > 1 && says(thing.text, t.words)))) ?? tables.find((t) => t.id === OTHER) ?? TABLES[TABLES.length - 1];
}
