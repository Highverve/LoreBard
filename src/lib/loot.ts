/**
 * Loot tables: what turns up in containers, on slain creatures, with
 * merchants and now and then while gathering. A table says who or what it's for with tags, and how many items
 * of each rarity it brings. The items themselves come from the world's
 * catalog. A world without its own tables goes by the ones here.
 */
import { about as nearly } from "./difficulty";
import type { CatalogItem, ItemKind, Loot, LootFilter, LootRow, LootTable, Rarity, Rules, Thing, Threat, Ware, World } from "../types";
import { fitLabel, fitOf } from "./body";
import { copyFields, RARITIES } from "./items";
import { rulesOf } from "./rules";
import { guessWeapon, weaponKindsOf } from "./weapons";

const row = (rarity: Rarity, from: number, to: number, chance = 100): LootRow => ({ rarity, items: [from, to], chance });
const tags = (s: string) => [...new Set(s.split(",").map((w) => w.trim().toLowerCase()).filter(Boolean))];
const box = (id: string, name: string, words: string, coins: [number, number], rows: LootRow[], from?: LootFilter[]): LootTable => ({ id, name, for: "container", tags: tags(words), rows, coins, ...(from && { from }) });
/** "armor/head: hat, cap": the kind, its type and words, each of them optional. */
const any = (...lines: string[]): LootFilter[] =>
  lines.map((l) => {
    const [what, words = ""] = l.split(":");
    const [kind, type] = what.trim().split("/");
    return { ...(kind && { kind: kind as ItemKind }), ...(type && { type }), words: tags(words) };
  });
const foe = (threat: Threat, name: string, coins: [number, number], rows: LootRow[]): LootTable => ({ id: threat, name, for: "creature", tags: [], threats: [threat], rows, coins });
const WARES = [row("common", 4, 6), row("uncommon", 2, 4), row("rare", 1, 2, 60), row("very_rare", 1, 1, 15)];
const shop = (id: string, name: string, words: string, ...from: string[]): LootTable => ({ id, name, for: "merchant", tags: tags(words), ...(from.length && { from: any(...from) }), coins: [0, 0], rows: WARES.map((r) => ({ ...r })) });

const pick = (id: string, name: string, rows: LootRow[], from: LootFilter[]): LootTable => ({ id, name, for: "gathering", tags: [], from, rows, coins: [0, 0] });

const TABLES: LootTable[] = [
  box("treasure", "Treasure", "treasure, hoard, strongbox, coffer, vault, safe, royal, gilded, jewel, jeweled, jewelled", [12, 36], [row("common", 1, 2), row("uncommon", 1, 2), row("rare", 1, 1, 35), row("very_rare", 1, 1, 6), row("legendary", 1, 1, 1)]),
  box("arms", "Arms", "armory, armoury, arsenal, weapon, gun, rack, quiver", [0, 0], [row("common", 1, 1), row("uncommon", 1, 1, 30), row("rare", 1, 1, 5)], any("weapon", "armor")),
  box("locked", "Locked", "locked", [6, 20], [row("common", 1, 2), row("uncommon", 1, 1, 60), row("rare", 1, 1, 12), row("very_rare", 1, 1, 2)]),
  box("provisions", "Provisions", "larder, pantry, barrel, cask, keg, fridge, medicine, kitchen", [0, 0], [row("common", 1, 3), row("uncommon", 1, 1, 20), row("rare", 1, 1, 2)], any("consumable")),
  box("small", "Small things", "pouch, purse, drawer, box, jar, vase, urn, pot, basket, bowl, sack, satchel, bag, coat, cloak, bucket", [0, 3], [row("common", 1, 1, 45), row("uncommon", 1, 1, 8), row("rare", 1, 1, 1)]),
  box("other", "Any container", "", [0, 6], [row("common", 1, 2), row("uncommon", 1, 1, 35), row("rare", 1, 1, 4)]),
  foe("harmless", "Harmless", [0, 0], [row("common", 1, 1, 60)]),
  foe("minion", "Minion", [0, 2], [row("common", 1, 1, 20), row("uncommon", 1, 1, 3)]),
  foe("standard", "Standard", [2, 6], [row("common", 1, 1, 40), row("uncommon", 1, 1, 10), row("rare", 1, 1, 1)]),
  foe("elite", "Elite", [4, 16], [row("common", 1, 1, 80), row("uncommon", 1, 1, 40), row("rare", 1, 1, 10)]),
  foe("boss", "Boss", [10, 38], [row("common", 1, 1), row("uncommon", 1, 1, 80), row("rare", 1, 1, 50), row("very_rare", 1, 1, 10)]),
  foe("legendary", "Legendary", [19, 77], [row("uncommon", 1, 2), row("rare", 1, 1), row("very_rare", 1, 1, 50), row("legendary", 1, 1, 12)]),
  shop("blacksmiths", "Blacksmiths", "smith, blacksmith, forge", "weapon/blades", "weapon/heavy", "weapon/polearms", "armor: plate, mail, shield, roundshield, helm, helmet, gauntlet, greaves, hauberk, pauldron, breastplate", ": tool, trowel, horseshoe, nail, lock, lantern"),
  shop("weaponsmiths", "Weaponsmiths", "weaponsmith, swordsmith, weapon, blade", "weapon/blades", "weapon/heavy", "weapon/polearms", "weapon/thrown"),
  shop("armorers", "Armorers", "armorer, armourer, armor, armour", "armor: plate, mail, shield, roundshield, helm, helmet, gauntlet, greaves, vambrace, bracer, hauberk, pauldron, breastplate, cuirass, brigandine, leather, armor, armour"),
  shop("bowyers", "Bowyers", "bowyer, fletcher, archery", "weapon/bows", ": arrow, quiver, bowstring, crossbow bolt"),
  shop("tailors", "Tailors", "tailor, haberdasher, outfitter, clothier, clothing, garment, seamstress, weaver, fabric", "armor/back", "armor: tunic, vest, vestment, robe, shirt, blouse, dress, gown, doublet, jacket, coat, breeches, trousers, pants, skirt, stockings, gloves, scarf, sash, wrap, silk, linen, wool, underclothes, underthings, underwear, drawers", ": thread, cloth, fabric"),
  shop("hatters", "Hatters", "hatter, milliner, hat", "armor/head: hat, cap, hood, bonnet, beret, veil, coif"),
  shop("cobblers", "Cobblers", "cobbler, shoemaker, bootmaker, leatherworker", "armor/feet", ": leather, belt"),
  shop("jewelers", "Jewelers", "jeweler, jeweller, jewelry, jewellery, goldsmith, silversmith", "armor/accessory", "misc/accessory", ": ring, ringlet, necklace, pendant, bracelet, amulet, brooch, earring, gem"),
  shop("taverns", "Taverns", "tavern, inn, innkeeper, barkeep, brewer, baker, cook, food", "consumable: food, drink, ale, beer, wine, mead, cider, spirits, nectar, tea, coffee, bread, cheese, meat, pie, stew, soup, fruit, ration"),
  shop("grocers", "Grocers", "grocer, greengrocer, spice, produce, fruit, butcher, fishmonger, fish, salt, tea", "consumable: food, spice, herb, salt, pepper, saffron, cinnamon, cardamom, sugar, honey, oil, tea, coffee, nectar, bread, cheese, meat, fish, fruit, berry, vegetable, mushroom, root, seed, leaves, ration", ": spice, herb, salt, pepper, incense, resin, honey, tea"),
  shop("alchemists", "Alchemists", "alchemist, apothecary, herbalist, herb, potion, healer", "consumable: potion, elixir, tonic, draught, tincture, vial, salve, balm, ointment, poultice, antidote, remedy, oil, herb, tea"),
  shop("provisioner", "Provisioners", "provisioner, chandler, quartermaster", "consumable", "misc"),
  shop("arcanists", "Arcanists", "arcanist, arcane, enchanter, enchantress, enchantment, wandmaker, staff, stave, magical", "weapon/focus", ": staff, stave, wand, rod, scepter, sceptre, orb, focus, grimoire, scroll"),
  shop("trinkets", "Curios", "curio, antique, antiquarian, fence, tinker, compass", "misc"),
  shop("traders", "Any merchant", ""),
  pick("gemstones", "Gemstones", [row("uncommon", 1, 1), row("rare", 1, 1, 20), row("very_rare", 1, 1, 4)], any("misc: gem, gemstone, jewel, emerald, sapphire, ruby, diamond, amethyst, topaz, opal, garnet, pearl, jade, quartz, amber, crystal")),
  pick("writings", "Writings", [row("common", 1, 1), row("uncommon", 1, 1, 20), row("rare", 1, 1, 4)], any(": book, tome, scroll, grimoire, manual, journal, diary, map, treatise, volume, codex, letter, manuscript")),
];

/** How often one of the things found is newly made up, in percent. */
export const FRESH = { never: 0, rarely: 5, sometimes: 12, often: 30 } as const;
/** The tag of raw materials and raw food: what a creature is made of, and later what things are made from. */
export const RESOURCE = "resource";
export const KINDS_LOOTED: ItemKind[] = ["weapon", "armor", "consumable", "misc"];

/** The first merchants, whose tables only knew kinds, and who each became. */
const WERE: { id: string; name: string; tags: string; now: string[] }[] = [
  { id: "smiths", name: "Smiths", tags: "smith,blacksmith,weaponsmith,armorer,armourer,fletcher,bowyer,weapon,blade,forge", now: ["blacksmiths", "weaponsmiths", "armorers", "bowyers"] },
  { id: "clothiers", name: "Clothiers", tags: "tailor,haberdasher,outfitter,clothier,clothing,garment,seamstress,leatherworker", now: ["tailors", "hatters", "cobblers"] },
  { id: "provisioners", name: "Provisioners", tags: "alchemist,apothecary,herbalist,herb,potion,healer,tavern,inn,innkeeper,barkeep,provisioner,chandler", now: ["taverns", "grocers", "alchemists", "provisioner"] },
  { id: "curios", name: "Curios", tags: "jeweler,jeweller,curio,antique,antiquarian,fence,tinker", now: ["jewelers", "arcanists", "trinkets"] },
];
/** A table saved when it only knew kinds: one of the first merchants nobody changed becomes those it stood for, any other keeps its kinds as filters. */
function narrowed({ kinds, ...t }: LootTable & { kinds?: ItemKind[] }): LootTable[] {
  const was = !t.from && WERE.find((w) => w.id === t.id && w.name === t.name && w.tags === t.tags.join() && JSON.stringify(t.rows) === JSON.stringify(WARES));
  if (was) return TABLES.filter((x) => was.now.includes(x.id));
  return [kinds?.length && !t.from ? { ...t, from: kinds.map((kind) => ({ kind, words: [] })) } : t];
}

export const newTable = (id: string, kind: LootTable["for"]): LootTable => ({ id, name: "New table", for: kind, tags: [], rows: [row("common", 1, 2)], coins: [0, 0] });

/** How tables were kept at first: words in one line, a share of better things, and single numbers for creatures and merchants. */
interface OldLoot {
  tables?: { id: string; name: string; words: string; items: [number, number]; coins: [number, number]; finer: number; kinds?: ItemKind[] }[];
  creatures?: Record<Threat, { items: number; coins: number }>;
  wares?: number;
  fresh?: Loot["fresh"];
}
const OLD_ITEMS: Record<string, string> = { treasure: "2,4,12,36,2", arms: "1,2,0,0,1", provisions: "1,3,0,0,1", small: "0,1,0,6,1", other: "1,3,0,10,1" };
const OLD_CREATURES: Record<Threat, [number, number]> = { harmless: [0, 0], minion: [0.2, 1], standard: [0.45, 4], elite: [1.2, 10], boss: [2.4, 24], legendary: [3.4, 48] };

/** What was changed by hand is carried over; the rest becomes the tables above. */
function fromOld(old: OldLoot): Loot {
  const mine = old.tables?.flatMap((t): LootTable[] => {
    const usual = TABLES.find((x) => x.id === t.id);
    const now = tags(t.words);
    if (!usual && !now.length) return [];
    const same = [...t.items, ...t.coins, t.finer].join() === OLD_ITEMS[t.id];
    const better = (n: number) => Math.min(100, Math.round(n * t.finer));
    return [{
      ...(usual ?? newTable(t.id, "container")),
      name: t.id === "other" && t.name === "Anything else" ? "Any container" : t.name,
      tags: now,
      from: t.kinds?.map((kind) => ({ kind, words: [] })),
      ...(!same && { coins: t.coins, rows: t.items[1] ? [row("common", ...t.items), row("uncommon", 1, 1, better(25)), row("rare", 1, 1, better(4))] : [] }),
    }];
  });
  // A locked drawer goes by its lock, a locked weapon rack by its weapons.
  const at = mine?.findIndex((t) => t.id === "provisions" || t.id === "small") ?? -1;
  if (mine) mine.splice(at < 0 ? mine.length : at, 0, ...TABLES.filter((t) => t.id === "locked"));
  const boxes = mine ?? TABLES.filter((t) => t.for === "container");
  const last = boxes.filter((t) => !t.tags.length);
  const rest = TABLES.filter((t) => t.for !== "container").map((t): LootTable => {
    const c = t.for === "creature" ? old.creatures?.[t.id as Threat] : undefined;
    const was = OLD_CREATURES[t.id as Threat];
    if (c && (c.items !== was[0] || c.coins !== was[1])) {
      const whole = Math.floor(c.items);
      const part = Math.round((c.items % 1) * 100);
      return { ...t, coins: [Math.round(c.coins * 0.4), Math.round(c.coins * 1.6)], rows: [...(whole ? [row("common", whole, whole)] : []), ...(part ? [row(whole ? "uncommon" : "common", 1, 1, part)] : [])] };
    }
    if (t.for === "merchant" && old.wares !== undefined && old.wares !== 10) return { ...t, rows: old.wares ? [row("common", Math.ceil(old.wares / 2), Math.ceil(old.wares / 2)), row("uncommon", Math.floor(old.wares / 2), Math.floor(old.wares / 2))] : [] };
    return t;
  });
  return { tables: [...boxes.filter((t) => t.tags.length), ...last, ...rest], fresh: old.fresh ?? "sometimes" };
}

const isOld = (l: object): l is OldLoot => "creatures" in l || "wares" in l || !!(l as OldLoot).tables?.some((t) => "words" in t);

export function worldLoot(world: Pick<World, "loot"> | undefined): Loot {
  const own = world?.loot;
  if (own && isOld(own)) return fromOld(own);
  const more = own?.gathers ? [] : TABLES.filter((t) => t.for === "gathering" && !own?.tables?.some((x) => x.id === t.id));
  return { fresh: "sometimes", ...own, tables: own?.tables ? [...own.tables.flatMap(narrowed), ...more] : TABLES };
}

const spoken = new Map<string, RegExp>();
/** Whether a word is in there, whole: "hat" is in "Hats" and "Old Hat", not in "Hatchet". */
export const says = (text: string, tag: string) => {
  let re = spoken.get(tag);
  if (!re) {
    const word = tag.trim().toLowerCase().replace(/[^\p{L}\p{N} '-]/gu, ".");
    spoken.set(tag, (re = word ? new RegExp(`(?<!\\p{L})${word}(?:e?s|ed)?(?!\\p{L})`, "iu") : /(?!)/));
  }
  return re.test(text);
};

/** What kind of weapon it is, or where it's worn. */
export const typeOf = (i: Pick<CatalogItem, "name" | "kind" | "slot" | "weapon">, rules: Rules) => (i.kind === "weapon" ? (i.weapon ?? guessWeapon(i.name, rules)) : fitOf({ name: i.name, kind: i.kind, slot: i.slot }));

/** Whether the rows of a table can bring an item. */
export function fits(i: Pick<CatalogItem, "name" | "kind" | "slot" | "weapon" | "tags">, table: Pick<LootTable, "from">, rules: Rules): boolean {
  if (i.kind === "quest") return false;
  if (!table.from?.length) return true;
  const text = [i.name, ...(i.tags ?? [])].join(", ");
  return table.from.some((f) => (!f.kind || f.kind === i.kind) && (!f.kind || !f.type || f.type === typeOf(i, rules)) && (!f.words.length || f.words.some((w) => says(text, w))));
}

/** "hat or cap (armor, Head); weapon (Bows)": what a table wants, for whoever makes it up. */
export const wants = (table: Pick<LootTable, "from">, rules: Rules): string =>
  (table.from ?? [])
    .map((f) => {
      const type = f.kind && f.type && (f.kind === "weapon" ? weaponKindsOf(rules).find((k) => k.key === f.type)?.name : fitLabel(f.type));
      const about = [f.kind, type].filter(Boolean).join(", ");
      return f.words.length ? `${f.words.slice(0, 12).join(" or ")}${about ? ` (${about})` : ""}` : about;
    })
    .filter(Boolean)
    .join("; ");

/**
 * The one table something goes by: the one with the most tags that fit, the
 * higher one if two fit as well. A threat counts as a tag, and a creature must
 * have it. One without tags or threats is for whatever no other fits.
 */
export function tableFor(kind: LootTable["for"], about: string, tables: LootTable[], threat?: Threat): LootTable | undefined {
  let best: { t: LootTable; n: number } | undefined;
  for (const t of tables) {
    if (t.for !== kind) continue;
    const threats = kind === "creature" && t.threats?.length ? t.threats : undefined;
    if (threats && !(threat && threats.includes(threat))) continue;
    const fit = t.tags.filter((x) => says(about, x)).length;
    if (t.tags.length && !fit) continue;
    const n = fit + (threats ? 1 : 0);
    if (!best || n > best.n) best = { t, n };
  }
  return best?.t;
}

/** The table something is filled from. */
export const containerTable = (thing: Pick<Thing, "name" | "lock">, tables: LootTable[]) => tableFor("container", `${thing.name}${thing.lock ? ", locked" : ""}`, tables);

export const between = ([from, to]: [number, number]) => from + Math.floor(Math.random() * (Math.max(from, to) - from + 1));
export const words4 = (s: string) => new Set(s.toLowerCase().match(/[a-z]{4,}/g) ?? []);

/**
 * What a table brings: its particular items, then each row rolled by itself.
 * What has to do with `about` comes up more often; with `suits`, nothing else
 * does. A rarity nothing fitting has gives the next one below instead, and
 * where nothing fits at all there is less, never something else.
 */
export function rollItems(table: LootTable, catalog: CatalogItem[], about: string, { suits = false, rules = rulesOf(undefined), luck = 1, many }: { /** How much there is, against the usual. */ luck?: number; suits?: boolean; rules?: Rules; /** How many of an item there are. */ many: (i: CatalogItem) => number }): Ware[] {
  const near = words4(about);
  const own = (table.extras ?? []).flatMap((x) => {
    const i = catalog.find((c) => c.id === x.itemId);
    const n = Math.random() * 100 < x.chance * luck ? between(x.items) : 0;
    return i && n > 0 ? [{ i, n }] : [];
  });
  const pool = catalog.flatMap((i) => {
    if (own.some((x) => x.i === i) || !fits(i, table, rules)) return [];
    const echoes = [...words4(`${i.name} ${suits ? "" : i.description}`)].some((w) => near.has(w));
    return suits && !echoes ? [] : [{ i, w: echoes ? 3 : 1 }];
  });
  const rank = (r: Rarity) => RARITIES.findIndex((x) => x.key === r);
  const out: CatalogItem[] = [];
  // The finest first, so what stands in for them doesn't use up the plainer rows' own.
  for (const r of [...table.rows].sort((a, b) => rank(b.rarity) - rank(a.rarity))) {
    if (Math.random() * 100 >= r.chance) continue;
    for (let n = nearly(between(r.items) * luck); n > 0 && pool.length; n--) {
      const below = Math.max(-1, ...pool.map((p) => rank(p.i.rarity)).filter((x) => x <= rank(r.rarity)));
      // An animal's hide is its hide, however fine.
      const left = pool.filter((p) => (below < 0 ? suits : rank(p.i.rarity) === below));
      if (!left.length) break;
      let x = Math.random() * left.reduce((s, p) => s + p.w, 0);
      const one = left.find((p) => (x -= p.w) <= 0) ?? left[left.length - 1];
      pool.splice(pool.indexOf(one), 1);
      out.push(one.i);
    }
  }
  return [...own.map((x) => asWare(x.i, x.n)), ...out.map((i) => asWare(i, many(i)))];
}

const asWare = (i: CatalogItem, quantity: number): Ware => ({ ...copyFields(i), quantity });
