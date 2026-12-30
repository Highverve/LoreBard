/**
 * Writes recipes for a world's items. The model says what goes into a thing
 * and where it's made; amounts, rarities and who knows it are kept fair here.
 */
import type { CatalogItem, Rarity, Recipe, RecipePart, Settings, World } from "../types";
import { newId } from "./defaults";
import { blankItem, catalogMatch, itemsForWorld, MATERIALS, RARITIES, rarityOf } from "./items";
import { ITEM_PICTURE_RULE } from "./generate";
import { completeJSON } from "./llm";
import { RESOURCE } from "./loot";
import { AT_ONCE, inParallel } from "./pool";
import { craftingOf, partPrice, suits } from "./recipes";
import { worth } from "./shop";
import { withFeel } from "./worldgen";
import { useStore } from "../store";

const rank = (i: Pick<CatalogItem, "rarity">) => RARITIES.findIndex((r) => r.key === rarityOf(i.rarity).key);
const TIMES = { "a few minutes": 10, "half an hour": 30, "an hour": 60 } as const;
/** How many times as long something finer takes, by rarity: an hour at most for common things, two for uncommon ones and so on. */
const SLOWER = [1, 2, 4, 8, 12, 12];
/** What goes in is worth this much of what comes out, at the least and at the most. */
const LEAST = 0.4;
const MOST = 0.8;
/** Kinds of material that can be eaten. */
const EDIBLE = ["plant", "meat", "liquid"];
const FOOD = /\b(rations?|bread|loaf|pies?|stew|soup|broth|cakes?|cheese|jerky|sausages?|biscuits?|porridge|meals?|tea|coffee|nectar|honey|cider|juice|ale|beer|mead|wine)\b/i;
const isFood = (i: CatalogItem) => i.kind === "consumable" && (!!i.tags?.some((t) => t.toLowerCase() === "food") || FOOD.test(i.name));
const canEat = (i: CatalogItem) => (i.material ? EDIBLE.includes(i.material) : i.kind === "consumable") && !/venom|poison|toxi/i.test(`${i.name} ${i.description}`);
/** What one costs, a material of just this rarity rather than a finer one. Without any yet, what a new one would. */
function priceOf(p: RecipePart, catalog: CatalogItem[]): number {
  if (!p.material || !p.rarity || p.rarity === "common") return partPrice(p, catalog);
  const all = ofJust(p.material, p.rarity, catalog).map(worth);
  return all.length ? Math.min(...all) : Math.round(rarityOf(p.rarity).value * 0.4);
}
const ofJust = (material: string, rarity: Rarity, catalog: CatalogItem[]) => catalog.filter((i) => rarityOf(i.rarity).key === rarity && suits({ count: 1, material }, i, catalog));
const ANYWHERE = "anywhere";
const NOTHING = "nothing";
const BATCH = 4;

/** What could have a recipe and has none yet. A raw material is found, not made. */
export function without(world: World, catalog: CatalogItem[]): CatalogItem[] {
  const has = new Set(craftingOf(world).recipes.flatMap((r) => [r.itemId, r.name.toLowerCase()]));
  return catalog.filter((i) => i.kind !== "quest" && i.rarity !== "artifact" && !i.teaches && !i.tags?.includes(RESOURCE) && !i.effects?.some((u) => u.curse) && !has.has(i.id) && !has.has(i.name.toLowerCase()));
}

/** Which things to write recipes for: what gets used up and what's plain more often. */
export function pickProducts(pool: CatalogItem[], count: number): CatalogItem[] {
  const OFTEN = { consumable: 3, weapon: 2, armor: 2, misc: 1, quest: 0 } as const;
  const list = pool.map((i) => ({ i, w: OFTEN[i.kind] * [6, 4, 2, 1, 0.5, 0][rank(i)] })).filter((x) => x.w > 0);
  const out: CatalogItem[] = [];
  while (out.length < count && list.length) {
    let at = Math.random() * list.reduce((n, x) => n + x.w, 0);
    const k = list.findIndex((x) => (at -= x.w) <= 0);
    out.push(list.splice(k < 0 ? list.length - 1 : k, 1)[0].i);
  }
  return out;
}

/** What the model may ask for: raw materials and plain goods by name, a few of them at random. */
function ingredients(catalog: CatalogItem[], makes: CatalogItem[]): CatalogItem[] {
  const own = new Set(makes.map((i) => i.id));
  const pool = catalog.filter((i) => !own.has(i.id) && i.kind !== "quest" && (i.tags?.includes(RESOURCE) || i.material || (rank(i) === 0 && (i.kind === "misc" || i.kind === "consumable"))));
  const levels = new Set(makes.map(rank).filter((n) => n > 0));
  // What is as fine as the things to be made comes first: they need it.
  const raw = (i: CatalogItem) => (i.tags?.includes(RESOURCE) || i.material ? (levels.has(rank(i)) ? 1.5 : 1) : 0);
  return pool.map((i) => ({ i, k: raw(i) + Math.random() })).sort((a, b) => b.k - a.k).slice(0, 40).map((x) => x.i);
}

interface Raw {
  /** Thought out first, so the parts fit. Not kept. */
  how: string;
  makes: string;
  count: number;
  parts: { what: string; count: number }[];
  where: string;
  time: keyof typeof TIMES;
  leaves: string;
  everyone: boolean;
}

/** A recipe from what the model said, made fair: what goes in costs less than what comes out, and fine things take fine stuff. */
export function recipeFrom(r: Raw, world: World, catalog: CatalogItem[]): Recipe | null {
  const makes = catalogMatch(catalog, r.makes ?? "");
  if (!makes) return null;
  const parts: RecipePart[] = [];
  for (const p of r.parts ?? []) {
    const count = Math.max(1, Math.min(8, Math.round(p.count) || 1));
    const material = MATERIALS.find((m) => p.what === `any ${m.name.toLowerCase()}`)?.key;
    const item = material ? undefined : catalogMatch(catalog, p.what);
    if (!material && (!item || item.id === makes.id)) continue;
    if (parts.some((x) => (material ? x.material === material : x.itemId === item!.id))) continue;
    parts.push(material ? { count, material } : { count, itemId: item!.id, name: item!.name });
  }
  const food = isFood(makes);
  if (food) {
    const kept = parts.filter((p) => (p.material ? EDIBLE.includes(p.material) : canEat(catalog.find((i) => i.id === p.itemId)!)));
    parts.splice(0, parts.length, ...(kept.length ? kept : [{ count: 2, material: "plant" }]));
  }
  if (!parts.length) return null;
  const level = rank(makes);
  const rarity = RARITIES[level].key;
  const itemOf = (p: RecipePart) => catalog.find((i) => i.id === p.itemId);
  const kindOf = (p: RecipePart) => p.material ?? itemOf(p)?.material;
  let count = makes.kind === "consumable" || makes.kind === "misc" ? Math.max(1, Math.min(10, Math.round(r.count) || 1)) : 1;
  const value = () => worth(makes) * count;
  // One thing worth more than all that comes of it: something plainer of its kind does.
  for (const p of [...parts]) {
    if (!p.itemId || priceOf(p, catalog) <= value() * MOST) continue;
    const material = kindOf(p);
    parts.splice(parts.indexOf(p), 1, ...(material && !parts.some((x) => x.material === material) ? [{ count: 1, material }] : []));
  }
  // At the heart of something fine is something as fine: a legendary blade takes a legendary metal.
  if (level > 0 && !parts.some((p) => (p.itemId ? rank(itemOf(p)!) : rank({ rarity: p.rarity ?? "common" })) >= level)) {
    const kinds = [...new Set(parts.flatMap((p) => kindOf(p) ?? []))];
    if (!kinds.length) kinds.push(food ? "plant" : makes.kind === "weapon" || makes.kind === "armor" ? "metal" : "essence");
    const material = kinds.find((k) => priceOf({ count: 1, material: k, rarity }, catalog) <= value() * MOST) ?? kinds[0];
    const plain = parts.find((p) => p.material === material);
    if (plain && (plain.count === 1 || parts.length >= 5)) Object.assign(plain, { rarity, count: 1 });
    else parts.push({ count: 1, material, rarity });
  }
  const cost = () => parts.reduce((n, p) => n + p.count * priceOf(p, catalog), 0);
  while (cost() > value() * MOST) {
    const dear = parts.filter((p) => p.count > 1).sort((a, b) => b.count * priceOf(b, catalog) - a.count * priceOf(a, catalog))[0];
    if (!dear) break;
    dear.count--;
  }
  // Nor is it made of next to nothing: more of the dearest that still fits, and if that won't do, fewer come of it.
  while (cost() < value() * LEAST) {
    const more = parts.filter((p) => p.count < 8 && cost() + priceOf(p, catalog) <= value() * MOST).sort((a, b) => priceOf(b, catalog) - priceOf(a, catalog))[0];
    if (more) more.count++;
    else if (count > 1) count--;
    else break;
  }
  const { stations } = craftingOf(world);
  const station = (BREWED.test(makes.name) && stations.find((s) => s.key === "brewing")?.key) || stations.find((s) => s.name === r.where)?.key;
  const left = r.leaves && r.leaves !== NOTHING ? catalogMatch(catalog, r.leaves) : undefined;
  return {
    id: newId(),
    itemId: makes.id,
    name: makes.name,
    count,
    parts,
    ...(station && { station }),
    ...(left && left.id !== makes.id && { leaves: { itemId: left.id, name: left.name, count: 1 } }),
    ...(r.everyone && makes.rarity === "common" && { innate: true }),
    minutes: (TIMES[r.time] ?? 30) * SLOWER[level],
  };
}

const BREWED = /\b(potions?|tea|coffee|nectar|cider|tonic|elixir|draught|philt(er|re)|antidote|brew|ale|beer|mead|wine|tincture|serum)\b/i;
const EMPTIES = /\b(empty|flask|bottle|vial|jar|phial|canister|cup|bowl)\b/i;

/** Recipes for these items, or for `count` of what has none. `idea`: what was asked for; then the model picks which item is meant. */
export async function generateRecipes({ settings, world, catalog, products, count = 1, idea = "", signal, onBatch }: { settings: Settings; world: World; catalog: CatalogItem[]; products?: CatalogItem[]; count?: number; idea?: string; signal?: AbortSignal; onBatch: (made: Recipe[]) => void }): Promise<number> {
  const open = without(world, catalog);
  const wanted = idea.trim().toLowerCase();
  const near = wanted ? open.filter((i) => (i.name.toLowerCase().match(/\p{L}{3,}/gu) ?? []).some((w) => wanted.includes(w.replace(/s$/, "")))) : [];
  const chosen = products ?? (wanted ? (near.length ? near : open).slice(0, 60) : pickProducts(open, count));
  if (!chosen.length) return 0;
  const batches = wanted && !products ? [chosen] : Array.from({ length: Math.ceil(chosen.length / BATCH) }, (_, n) => chosen.slice(n * BATCH, (n + 1) * BATCH));
  const stations = craftingOf(world).stations;
  let made = 0;
  await inParallel(
    batches,
    AT_ONCE,
    async (batch) => {
      const n = wanted && !products ? Math.min(count, batch.length) : batch.length;
      const stuff = ingredients(catalog, batch);
      const what = [...MATERIALS.map((m) => `any ${m.name.toLowerCase()}`), ...new Set(stuff.map((i) => i.name))];
      const empties = [...new Set(catalog.filter((i) => rank(i) === 0 && i.kind === "misc" && EMPTIES.test(i.name)).map((i) => i.name))].slice(0, 6);
      const str = { type: "string" } as const;
      const res = await completeJSON<{ recipes: Raw[] }>({
        profile: settings.chatModel,
        signal,
        schemaName: "recipes",
        maxTokens: 100 + n * 260,
        temperature: 0.6,
        schema: {
          type: "object",
          properties: {
            recipes: {
              type: "array",
              minItems: n,
              maxItems: n,
              items: {
                type: "object",
                properties: {
                  makes: { ...str, enum: batch.map((i) => i.name) },
                  how: str,
                  count: { type: "integer" },
                  parts: { type: "array", minItems: 1, maxItems: 4, items: { type: "object", properties: { what: { ...str, enum: what }, count: { type: "integer" } }, required: ["what", "count"] } },
                  where: { ...str, enum: [...stations.map((s) => s.name), ANYWHERE] },
                  time: { ...str, enum: Object.keys(TIMES) },
                  leaves: { ...str, enum: [NOTHING, ...empties] },
                  everyone: { type: "boolean" },
                },
                required: ["makes", "how", "count", "parts", "where", "time", "leaves", "everyone"],
              },
            },
          },
          required: ["recipes"],
        },
        messages: [
          {
            role: "system",
            content: `You write crafting recipes for a roleplay game: how people of this world would really make its things.
- makes: one item of the list, ${n === batch.length ? "each of them once" : "the one that was asked for"}.
- how: one short sentence on how a craftsman makes it and out of what ("Boil the red herb in water and strain it into a flask"). Everything after it follows from this sentence.
- count: how many one go makes: 1 for most things, 5-10 for small things used up by the handful (arrows, nails, candles).
- parts: 1-4 different things it is made of, taken from the list of ingredients, with how many of each (1-5). First what most of it consists of: a blade is metal, boots are hide, a stew is meat or plants. Then what holds it together or gives it its power. "any metal" and the like accept every material of that kind, and suit ordinary parts. Name a particular item only where that very thing belongs in it.
- Something finer than common has one ingredient of its own rarity at its heart, and the rest is ordinary.
- What is eaten or drunk is made only of what can be eaten: plants, meat, liquids and other food.
- Materials: ${MATERIALS.map((m) => `${m.name.toLowerCase()} (${m.says})`).join("; ")}.
- where: the workstation for that craft, or "${ANYWHERE}" for what one can make sitting by the road. They are ${stations.map((s) => `${s.name}${s.words.length ? ` (${s.words.slice(0, 3).join(", ")})` : ""}`).join("; ")}.
- time: how long one go takes.
- leaves: what is left over, almost always "${NOTHING}".
- everyone: true for everyday things any traveler can make (a torch, a bandage, plain food, a simple remedy, arrows), false for what takes a craftsman's knowledge.`,
          },
          {
            role: "user",
            content: `## World: ${world.name}\n${withFeel(world).description.slice(0, 600)}\n\n## Items\n${batch.map((i) => `- ${i.name} (${rarityOf(i.rarity).label.toLowerCase()} ${i.kind}): ${i.description.slice(0, wanted ? 60 : 160)}`).join("\n")}\n\n## Ingredients\n${MATERIALS.map((m) => `any ${m.name.toLowerCase()}`).join(", ")}${stuff.length ? `\n${stuff.map((i) => `- ${i.name}${i.material ? ` (${i.material})` : ""}${i.rarity === "common" ? "" : `, ${rarityOf(i.rarity).label.toLowerCase()}`}`).join("\n")}` : ""}${wanted ? `\n\n## Asked for\n${idea.trim()}` : ""}`,
          },
        ],
      });
      if (signal?.aborted) return;
      const seen = new Set<string>();
      const got = (res.recipes ?? []).flatMap((r) => {
        const one = recipeFrom(r, world, catalog);
        if (!one || seen.has(one.itemId) || !batch.some((i) => i.id === one.itemId)) return [];
        seen.add(one.itemId);
        return [one];
      });
      made += got.length;
      if (got.length) onBatch(got);
    },
    signal,
  );
  return made;
}

export interface Lack {
  material: string;
  rarity: Rarity;
}
/** The materials these ask for that the world has none of, as fine as they ask. */
export function lacking(recipes: Recipe[], catalog: CatalogItem[]): Lack[] {
  const out = new Map<string, Lack>();
  for (const { material, rarity = "common" } of recipes.flatMap((r) => r.parts))
    if (material && !(rarity === "common" ? catalog.some((i) => suits({ count: 1, material }, i, catalog)) : ofJust(material, rarity, catalog).length)) out.set(`${material} ${rarity}`, { material, rarity });
  return [...out.values()];
}

/** One material for each of these, so there's something to find, buy and use. Saved to the world. */
export async function writeMaterials(settings: Settings, world: World, lacks: Lack[], signal?: AbortSignal): Promise<CatalogItem[]> {
  const ask = lacks.flatMap((l) => {
    const m = MATERIALS.find((x) => x.key === l.material);
    return m ? [{ ...l, says: m.says, name: `${rarityOf(l.rarity).label} ${m.name.toLowerCase()}` }] : [];
  });
  if (!ask.length) return [];
  /** What one may be worth: small change when common, under half of a finished thing when finer. */
  const range = (rarity: Rarity): [number, number] => (rarity === "common" ? [1, 10] : [Math.round(rarityOf(rarity).value * 0.3), Math.round(rarityOf(rarity).value * 0.45)]);
  const str = { type: "string" } as const;
  const res = await completeJSON<{ materials: { kind: string; name: string; description: string; value: number; picture: string }[] }>({
    profile: settings.chatModel,
    signal,
    schemaName: "materials",
    maxTokens: 80 + ask.length * 130,
    temperature: 0.7,
    schema: { type: "object", properties: { materials: { type: "array", minItems: ask.length, maxItems: ask.length, items: { type: "object", properties: { kind: { ...str, enum: ask.map((m) => m.name) }, name: str, description: str, value: { type: "integer" }, picture: str }, required: ["kind", "name", "description", "value", "picture"] } } }, required: ["materials"] },
    messages: [
      {
        role: "system",
        content: `You name the raw materials people of a roleplay world craft with: one of each kind that was asked for, once each.
- name: 1-3 words. A common one is called plainly what it is (Iron Ingot, Oak Plank, Linen Thread). A finer one is a material of this world with a name of its own, and its name still says what it is.
- description: one sentence on what it looks like and what it's used for; for a finer one also where it's found.
- value: coins for one, within the range given for its kind.
- ${ITEM_PICTURE_RULE}`,
      },
      { role: "user", content: `## World: ${world.name}\n${withFeel(world).description.slice(0, 600)}\n\n## Kinds\n${ask.map((m) => `- ${m.name}: ${m.says}; ${range(m.rarity).join("-")} coins`).join("\n")}` },
    ],
  });
  if (signal?.aborted) return [];
  const catalog = itemsForWorld(Object.values(useStore.getState().items), world.id);
  const left = new Map(ask.map((m) => [m.name, m]));
  const made = (res.materials ?? []).flatMap((x): CatalogItem[] => {
    const want = left.get(x.kind);
    const name = x.name?.trim() ?? "";
    if (!want || name.length < 3) return [];
    left.delete(x.kind);
    const { material, rarity } = want;
    const known = catalogMatch(catalog, name);
    // It was there all along, and nobody had said what it's made of.
    if (known) return (known.kind === "misc" || known.kind === "consumable") && !known.material && rarityOf(known.rarity).key === rarity ? [{ ...known, material, updatedAt: Date.now() }] : [];
    const [low, high] = range(rarity);
    return [{ ...blankItem([world.id]), name, description: x.description?.trim() ?? "", kind: "misc", slot: "none", rarity, value: Math.max(low, Math.min(high, Math.round(x.value) || low)), picture: x.picture?.trim() || undefined, material, tags: [RESOURCE] }];
  });
  if (made.length) useStore.getState().saveItems(made);
  return made;
}

/** Recipes for a world, kept as they come, and then the materials they lack. */
export async function recipesFor({ settings, worldId, count, idea, signal, onProgress }: { settings: Settings; worldId: string; count: number; idea?: string; signal: AbortSignal; onProgress?: (made: number) => void }): Promise<number> {
  const world = () => useStore.getState().worlds[worldId];
  const catalog = () => itemsForWorld(Object.values(useStore.getState().items), worldId);
  if (!world() || count < 1) return 0;
  let made = 0;
  await generateRecipes({
    settings,
    world: world(),
    catalog: catalog(),
    count,
    idea,
    signal,
    onBatch: (got) => {
      const w = world();
      if (!w) return;
      made += got.length;
      useStore.getState().saveWorld({ ...w, crafting: { ...w.crafting, recipes: [...craftingOf(w).recipes, ...got] }, updatedAt: Date.now() });
      onProgress?.(made);
    },
  });
  // The recipes stand without them; the next run asks again.
  if (made && !signal.aborted && world()) await writeMaterials(settings, world(), lacking(craftingOf(world()).recipes, catalog()), signal).catch((err) => console.warn("Writing materials failed", err));
  return made;
}
