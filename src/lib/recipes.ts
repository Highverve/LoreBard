/**
 * Making things: what a recipe takes, what is at hand for it, where it can be
 * made, who knows it, and what a repair takes. What comes of trying is worked
 * out with the other actions (lib/mechanics.ts).
 */
import type { CatalogItem, Character, Chat, Crafting, ID, Item, Rarity, Recipe, RecipePart, Rules, Thing, Ware, Workstation, World } from "../types";
import { calendarOf, chatTime } from "./calendar";
import { gemRecipes, worked } from "./enchant";
import { missing, toRepair } from "./itembars";
import { catalogMatch, rawMaterial, MATERIALS, RARITIES, rarityOf } from "./items";
import { fits, worldLoot } from "./loot";
import { attributeOf, catalogOf, itemRules, rulesOf, tagsFrom } from "./rules";
import { isPresent } from "./scene";
import { FROM_LEVEL } from "./things";
import { isMerchant, rates, waresTable, worth } from "./shop";

// ---------------------------------------------------------------------------
// A world's crafting
// ---------------------------------------------------------------------------

export const STATIONS: Workstation[] = [
  { key: "forge", name: "Forge", words: ["forge", "anvil", "smelter", "furnace"], places: ["smithy", "forge", "blacksmith", "smith", "foundry", "armory"], repairs: ["armor"] },
  { key: "grindstone", name: "Grindstone", words: ["grindstone", "sharpening wheel", "whetstone wheel", "grinder"], places: ["smithy", "forge", "blacksmith", "barracks", "weaponsmith", "armory"], repairs: ["weapon"] },
  { key: "oven", name: "Oven", words: ["oven", "stove", "hearth", "cooking fire", "campfire", "firepit", "fire pit"], places: ["kitchen", "bakery", "inn", "tavern", "cookhouse", "camp", "restaurant"], repairs: [] },
  { key: "brewing", name: "Brewing Stand", words: ["brewing", "cauldron", "still", "alembic", "alchemy", "vat"], places: ["alchemist", "apothecary", "brewery", "distillery", "herbalist", "laboratory", "witch"], repairs: [] },
  { key: "loom", name: "Loom", words: ["loom", "spinning wheel", "sewing table", "sewing machine"], places: ["weaver", "tailor", "seamstress", "clothier"], repairs: [] },
  { key: "workbench", name: "Workbench", words: ["workbench", "work bench", "worktable", "crafting table", "tool bench", "carving bench"], places: ["workshop", "carpenter", "fletcher", "bowyer", "tinker", "tannery", "leatherworker", "garage"], repairs: ["misc"] },
  { key: "enchanting", name: "Enchanting Table", words: ["enchanting", "enchanter's table", "enchantment table", "rune table", "runic table", "arcane table", "infuser"], places: ["enchanter", "enchantress", "enchantment", "arcanist", "arcane", "mage", "wizard", "sorcerer", "runesmith"], repairs: [], enchants: true },
];
const by = <T>(common: T, uncommon: T, rare: T, very_rare: T, legendary: T, artifact: T): Record<Rarity, T> => ({ common, uncommon, rare, very_rare, legendary, artifact });
export const UPGRADE_CAPS = by(1, 2, 3, 3, 3, 3);
export const ENCHANT_SLOTS = by(1, 1, 1, 2, 2, 3);
const BETTER = { upgrades: true, upgradeCaps: UPGRADE_CAPS, enchanting: true, gems: ["crystal"], enchantSlots: ENCHANT_SLOTS, enchantChance: 35, enchantAbility: "int", enchantFlaws: false, extract: true, extractDc: 12, extractFail: "wear" as const, gemsFound: 10, enchantedFound: 5 };

export function craftingOf(world: Pick<World, "crafting"> | undefined): Crafting {
  const c = world?.crafting;
  const stations = c?.stations ?? STATIONS;
  // Workstations changed before there was enchanting have none for it.
  const all = (c?.enchanting ?? true) && !stations.some((s) => s.enchants) ? [...stations, STATIONS.find((s) => s.enchants)!] : stations;
  return { rolls: true, merchants: "both", scrolls: 6, repairFee: 1.25, makeFee: 0.3, buyFee: 1.3, ...BETTER, ...c, recipes: c?.recipes ?? [], stations: all };
}
/** Every recipe there is in play: the world's own, and those for gems with its effects. */
export const recipesOf = (world: World | undefined): Recipe[] => [...craftingOf(world).recipes, ...gemRecipes(world)];

const says = (text: string, word: string) => {
  const w = word.trim().toLowerCase().replace(/[^\p{L}\p{N} '-]/gu, ".");
  return !!w && new RegExp(`(?<![\\p{L}])${w}(?:e?s)?(?![\\p{L}])`, "iu").test(text);
};

/** For an object that is none, whatever it's called. */
export const NO_STATION = "none";
/** The workstation an object is, by what was set on it or else a word in its name. */
export function stationOf(t: Pick<Thing, "name" | "station">, crafting: Pick<Crafting, "stations">): Workstation | undefined {
  if (t.station) return crafting.stations.find((s) => s.key === t.station);
  return crafting.stations.find((s) => [s.name, ...s.words].some((w) => says(t.name, w)));
}

/** The workstations a place should have, by its name, or else its description. */
export function stationsFor(place: { name: string; description: string }, crafting: Pick<Crafting, "stations">): Workstation[] {
  const by = (text: string) => crafting.stations.filter((s) => s.places.some((w) => says(text, w)));
  const named = by(place.name);
  // Told of in passing ("a road past the old brewery"), it's one at most.
  return named.length ? named.slice(0, 2) : by(place.description).slice(0, 1);
}
/** The workstations a telling puts in a place where things are made: "beside it the forge, still holding its coals". Anywhere else only by a full name nobody could mistake ("the enchanting table"). */
export function stationsTold(text: string, place: { name: string; description: string }, crafting: Pick<Crafting, "stations">): Workstation[] {
  const works = stationsFor(place, crafting).length > 0;
  // What people say may be about anywhere, and so may what isn't here, or is in another room.
  const lines = text.split(place.name).join("here").replace(/["“][^"“”]*["”]?/g, " ").split(/(?<=[.!?])\s+/).filter((s) => !/\b(no|not|never|if|would|could|should|once|used to|elsewhere|upstairs|downstairs|outside|wing|(next|other|another) room|remember\w*|recall\w*)\b/i.test(s));
  return crafting.stations.filter((s) =>
    (works ? s.words : / /.test(s.name.trim()) ? [s.name] : []).some((w) => {
      const word = w.trim().replace(/[^\p{L}\p{N} '-]/gu, ".");
      // "The forge still glows" has no still in it.
      return !!word && word.toLowerCase() !== "still" && lines.some((l) => new RegExp(`\\b(?:an?|the|its|one)\\s+(?:[\\p{L}-]+\\s+){0,3}${word}(?!['’-]|\\p{L}|\\s+(?:smoke|smith|master|room|door))`, "iu").test(l));
    }),
  );
}

// ---------------------------------------------------------------------------
// Recipes
// ---------------------------------------------------------------------------

const rank = (r: Rarity | undefined) => Math.max(0, RARITIES.findIndex((x) => x.key === rarityOf(r).key));
const low = (s: string) => s.trim().toLowerCase();

const NEEDED: Record<Rarity, number> = { common: 8, uncommon: 11, rare: 14, very_rare: 17, legendary: 19, artifact: 21 };
export const recipeDc = (r: Pick<Recipe, "dc">, makes: Pick<CatalogItem, "rarity"> | undefined) => r.dc ?? NEEDED[rarityOf(makes?.rarity).key];
/** Reaching this much more than it takes makes one more, or a sturdier one. */
export const FINE = 8;
export const recipeAbility = (r: Pick<Recipe, "ability" | "station">, rules: Rules): string => {
  const by = r.ability ?? (r.station === "brewing" ? "int" : "dex");
  return attributeOf(by, rules)?.key ?? by;
};

/** What it makes, as the catalog has it. */
export const makesOf = (r: { itemId: ID; name: string; made?: CatalogItem }, catalog: CatalogItem[]): CatalogItem | undefined => r.made ?? catalog.find((i) => i.id === r.itemId) ?? catalogMatch(catalog, r.name);

export const materialName = (key: string | undefined) => MATERIALS.find((m) => m.key === key)?.name.toLowerCase() ?? key ?? "material";
/** "Iron Ingot", "any hide", "any rare metal or finer", "any food". */
export function partName(p: RecipePart): string {
  if (p.itemId || p.name) return p.name ?? "something lost";
  const fine = p.rarity && p.rarity !== "common" ? rarityOf(p.rarity).label.toLowerCase() : "";
  return `any ${fine ? `${fine} ` : ""}${p.material ? materialName(p.material) : p.tag || "thing"}${fine && fine !== "artifact" ? " or finer" : ""}`;
}
export const partsLine = (parts: RecipePart[]) => parts.map((p) => `${p.count} ${partName(p)}`).join(", ");

/** Whether this will do for that line. What nobody has identified is kept out of the pot. */
export function suits(p: RecipePart, i: Item | CatalogItem, catalog: CatalogItem[]): boolean {
  if ("veiled" in i && i.veiled === "all") return false;
  // What was worked on, or holds something, isn't just any of its kind.
  if (worked(i)) return false;
  const from = "worldIds" in i ? i : (catalogOf(i) ?? catalogMatch(catalog, i.name));
  if (p.itemId || p.name) return (!!p.itemId && from?.id === p.itemId) || (!!p.name && low(p.name) === low(i.name));
  if (i.kind === "quest" || rank(i.rarity) < rank(p.rarity)) return false;
  // A finished sword is no lump of metal.
  if (p.material) return (i.kind === "misc" || i.kind === "consumable") && (from ? from.material : rawMaterial(i.name)) === p.material;
  const tags = ("worldIds" in i ? i.tags : itemRules(i).tags) ?? tagsFrom(i.name, i.kind);
  return !!p.tag && !!tags?.some((t) => low(t) === low(p.tag!));
}

export interface Pack {
  who: ID;
  items: Item[];
}
/** The packs they work out of: whoever is making it first, then everyone with them. */
export function packsOf(chat: Chat, first: ID, states: Record<ID, { inventory: Item[] }>): Pack[] {
  const others = chat.participants.filter((p) => p.characterId !== first && !p.monster && isPresent(p) && (p.status === "group" || p.characterId === chat.playerCharacterId)).map((p) => p.characterId);
  return [first, ...others].flatMap((who) => (states[who] ? [{ who, items: states[who].inventory }] : []));
}

export interface Take {
  who: ID;
  name: string;
  quantity: number;
  /** A line asked for just this. */
  own: boolean;
}

/** What of the packs goes into it, the plainest first, and how each line stands. Nothing worn or held is touched. */
export function gather(parts: RecipePart[], packs: Pack[], catalog: CatalogItem[], times = 1): { ok: boolean; takes: Take[]; lines: { part: RecipePart; need: number; have: number }[] } {
  const stock = packs.flatMap(({ who, items }) => items.map((i) => ({ who, i, left: i.quantity - (i.equipped ? 1 : 0) }))).filter((s) => s.left > 0);
  const takes: Take[] = [];
  // The pickiest line chooses first.
  const picky = (p: RecipePart) => (p.itemId || p.name ? 100 : p.material ? 10 : 0) + rank(p.rarity);
  const lines = parts.map((part) => ({ part, need: part.count * times, have: 0 }));
  for (const line of [...lines].sort((a, b) => picky(b.part) - picky(a.part))) {
    let need = line.need;
    // The commonest first, and the world's ordinary goods before a one of a kind the story gave them.
    const fitting = stock.filter((s) => s.left > 0 && suits(line.part, s.i, catalog)).sort((a, b) => rank(a.i.rarity) - rank(b.i.rarity) || Number(!a.i.catalogId) - Number(!b.i.catalogId) || worth(a.i) - worth(b.i));
    line.have = fitting.reduce((n, s) => n + s.left, 0);
    for (const s of fitting) {
      const n = Math.min(need, s.left);
      if (!n) break;
      s.left -= n;
      need -= n;
      const own = !!(line.part.itemId || line.part.name);
      const same = takes.find((t) => t.who === s.who && t.name === s.i.name && t.own === own);
      if (same) same.quantity += n;
      else takes.push({ who: s.who, name: s.i.name, quantity: n, own });
    }
  }
  return { ok: lines.every((l) => l.have >= l.need), takes, lines };
}

/** "2 Birch Log, Copper Wire": what would be used up. */
export const takesLine = (takes: Take[]) => takes.map((t) => `${t.quantity > 1 ? `${t.quantity} ` : ""}${t.name}`).join(", ");

export const MOST_AT_ONCE = 20;
/** How many times over there's enough for it. */
export function timesOver(parts: RecipePart[], packs: Pack[], catalog: CatalogItem[]): number {
  let n = 0;
  while (n < MOST_AT_ONCE && gather(parts, packs, catalog, n + 1).ok) n++;
  return n;
}

/** What a failed try costs: half of it, but never a thing the recipe asked for by name. */
export function spoiled(takes: Take[]): Take[] {
  const loose = takes.filter((t) => !t.own);
  let lose = Math.ceil(loose.reduce((n, t) => n + t.quantity, 0) / 2);
  return loose.flatMap((t) => {
    const n = Math.min(lose, t.quantity);
    lose -= n;
    return n ? [{ ...t, quantity: n }] : [];
  });
}

// ---------------------------------------------------------------------------
// Knowing them
// ---------------------------------------------------------------------------

/** The recipes the group knows: what everyone does, and what they came by in the story. */
export function knownRecipes(chat: Chat, world: World | undefined): Recipe[] {
  const learned = new Set(chat.messages.flatMap((m) => (m.swipes[m.activeSwipe]?.events ?? []).flatMap((e) => (e.type === "recipe" && e.change === "learn" ? [e.recipeId] : []))));
  return recipesOf(world).filter((r) => r.innate || learned.has(r.id));
}
export function unknownRecipes(chat: Chat, world: World | undefined): Recipe[] {
  const known = new Set(knownRecipes(chat, world).map((r) => r.id));
  return recipesOf(world).filter((r) => !known.has(r.id));
}

const FIND: Record<Rarity, number> = { common: 10, uncommon: 13, rare: 16, very_rare: 19, legendary: 22, artifact: 25 };
/** What it takes to think of a recipe while looking at what goes into it. */
export const discoverDc = (makes: Pick<CatalogItem, "rarity"> | undefined) => FIND[rarityOf(makes?.rarity).key];
export const DISCOVER_MINUTES = 60;

/** Whether they already sat down over an item today, or since they last slept. */
export function pondered(chat: Chat, world: World | undefined, who: ID): boolean {
  const day = calendarOf(world).hoursPerDay * 60;
  let at: number | undefined;
  for (const [k, m] of chat.messages.entries())
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) {
      if (e.type === "time" && e.reason === "long rest") at = undefined;
      if (e.type === "recipe" && e.actorId === who && (e.change === "tried" || e.how === "discovered")) at = Math.floor(chatTime(chat, world, k + 1) / day);
    }
  return at !== undefined && at === Math.floor(chatTime(chat, world) / day);
}

/** A recipe as something to carry, buy and read. */
export function scrollOf(r: Recipe, catalog: CatalogItem[]): Ware {
  const makes = makesOf(r, catalog);
  return { name: `Recipe: ${r.name}`, description: `How to make ${r.count > 1 ? `${r.count} × ` : ""}${r.name}: ${partsLine(r.parts)}.`, kind: "misc", slot: "none", quantity: 1, recipe: r.id, rarity: makes?.rarity ?? "common", value: Math.max(10, makes ? worth(makes) * r.count : 10) };
}

/** One of the recipes nobody here knows or carries, plain ones more often. */
export function someScroll(recipes: Recipe[], catalog: CatalogItem[], packs: Pack[], level = 20): Ware | undefined {
  const had = new Set(packs.flatMap((p) => p.items.map((i) => i.recipe)));
  const pool = recipes.flatMap((r) => {
    const m = makesOf(r, catalog);
    return m && !had.has(r.id) && level >= FROM_LEVEL[m.rarity] && (!r.made || r.parts.every((p) => catalog.some((i) => suits(p, i, catalog)))) ? [{ r, w: rarityOf(m.rarity).weight }] : [];
  });
  // There's a gem for every effect: all of them together are as likely as a third of the rest.
  const own = pool.reduce((n, p) => n + (p.r.made ? 0 : p.w), 0);
  const gems = pool.filter((p) => p.r.made);
  if (own) for (const p of gems) p.w = own / 3 / gems.length;
  let at = Math.random() * pool.reduce((n, p) => n + p.w, 0);
  const got = pool.find((p) => (at -= p.w) <= 0) ?? pool[0];
  return got && scrollOf(got.r, catalog);
}

// ---------------------------------------------------------------------------
// Repairs
// ---------------------------------------------------------------------------

const MADE_OF: [string, RegExp][] = [
  ["hide", /\b(leather|hides?|fur|pelt|boots?|gloves?|belts?|saddle|whip|scabbard|scales?)\b/i],
  ["metal", /\b(chain|chainmail|ring|scale|plate) ?(shirt|coat|mail|vest|hauberk|gloves?|boots?)\b/i],
  ["cloth", /\b(cloth|robes?|cloak|cape|tunic|shirt|dress|gown|silk|wool|linen|hood|scarf|sash|vest|trousers|breeches|coat|veil|bandanna|padded|gambeson|rope|banner)\b/i],
  ["bone", /\b(bone|horn|antler|tusk|ivory|fang)\b/i],
  ["wood", /\b(wood(en)?|oak|yew|ash|bow|longbow|shortbow|staff|club|cudgel|wand|quarterstaff|lute|flute|crossbow|buckler)\b/i],
  ["stone", /\b(stone|obsidian|flint|clay|granite|ceramic)\b/i],
  ["crystal", /\b(crystal|glass|gem|orb)\b/i],
  ["metal", /\b(iron|steel|bronze|silver|gold|copper|metal|sword|blade|axe|mail|plate|helm(et)?|dagger|mace|hammer|spear|knife)\b/i],
];
/** What a finished thing is made of, as a kind of material: as set on it, what most of its recipe is, or read from its name, then its looks. */
export function madeOf(i: Item, world?: World, catalog: CatalogItem[] = []): string {
  const set = catalogOf(i)?.material;
  if (set) return set;
  const recipe = world && craftingOf(world).recipes.find((r) => r.itemId === i.catalogId || r.name.toLowerCase() === i.name.toLowerCase());
  const most = [...(recipe?.parts ?? [])]
    .map((p) => ({ n: p.count, material: p.material ?? (p.itemId || p.name ? makesOf({ itemId: p.itemId ?? "", name: p.name ?? "" }, catalog)?.material : undefined) }))
    .filter((p) => p.material)
    .sort((a, b) => b.n - a.n)[0];
  if (most) return most.material!;
  for (const text of [i.name, i.description]) for (const [key, re] of MADE_OF) if (re.test(text)) return key;
  return "metal";
}

/** What repairing it takes: about one of what it's made of for every quarter that wore off, nearly as fine as it is. */
export function repairPart(i: Item, world: World | undefined, catalog: CatalogItem[]): RecipePart {
  const rules = rulesOf(world);
  const material = madeOf(i, world, catalog);
  const finest = Math.max(0, ...catalog.filter((c) => suits({ count: 1, material }, c, catalog)).map((c) => rank(c.rarity)));
  const least = RARITIES[Math.min(finest, Math.max(0, rank(i.rarity) - 1))].key;
  return { count: Math.max(1, Math.ceil(missing(i, rules) * 4 - 0.01)), material, ...(least !== "common" && { rarity: least }) };
}
export const stationsToRepair = (i: Item, crafting: Crafting) => crafting.stations.filter((s) => s.repairs.includes(i.kind));
/** What of theirs could be repaired here. */
export const repairable = (items: Item[], rules: Rules) => items.filter((i) => i.veiled !== "all" && toRepair(i, rules).length > 0);

/** What one of these costs at the least. */
export function partPrice(p: RecipePart, catalog: CatalogItem[]): number {
  const all = catalog.filter((c) => suits(p, c, catalog)).map(worth);
  return all.length ? Math.min(...all) : Math.max(5, Math.round(rarityOf(p.rarity).value / 2));
}
/** What someone in the trade asks: the materials and a bit for the work. Never more than what wore off was worth. */
export function repairPrice(i: Item, world: World | undefined, catalog: CatalogItem[], haggled?: boolean): number {
  const rules = rulesOf(world);
  const part = repairPart(i, world, catalog);
  return Math.max(1, Math.round(Math.min(worth(i) * missing(i, rules), part.count * partPrice(part, catalog) * craftingOf(world).repairFee) * rates(haggled).buy));
}

// ---------------------------------------------------------------------------
// Made to order
// ---------------------------------------------------------------------------

/** What someone makes for a living: things of their trade, no finer than what they sell. */
export function merchantRecipes(merchant: Character, world: World | undefined, catalog: CatalogItem[]): { recipe: Recipe; makes: CatalogItem }[] {
  const crafting = craftingOf(world);
  const gems = isEnchanter(merchant, crafting) ? gemRecipes(world).map((recipe) => ({ recipe, makes: recipe.made! })) : [];
  const table = isMerchant(merchant) ? waresTable(merchant, worldLoot(world).tables) : undefined;
  if (!table?.from?.length) return gems;
  const finest = Math.max(0, ...table.rows.map((r) => rank(r.rarity)));
  const goods = crafting.recipes.flatMap((recipe) => {
    const makes = makesOf(recipe, catalog);
    return makes && rank(makes.rarity) <= finest && fits(makes, table, rulesOf(world)) ? [{ recipe, makes }] : [];
  });
  return [...goods, ...gems];
}
/** Whether they put effects into things for a living: someone who would be found where that is done. */
export const isEnchanter = (merchant: Character, crafting: Crafting) =>
  crafting.enchanting && isMerchant(merchant) && crafting.stations.some((s) => s.enchants && s.places.some((w) => says(`${merchant.tags.join(", ")}, ${merchant.stats.className}`.replace(/_/g, " "), w)));
/** What they ask for it, with your materials or with theirs. */
export function orderPrice(recipe: Recipe, makes: CatalogItem, crafting: Crafting, mine: boolean, haggled?: boolean): number {
  return Math.max(1, Math.round((worth(makes) * recipe.count * (mine ? crafting.makeFee : crafting.buyFee) + (recipe.coins ?? 0)) * rates(haggled).buy));
}
