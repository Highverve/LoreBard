/**
 * Writes what there is to gather in a world: the spots first, by the names of
 * what they give, then whatever of that the world doesn't have yet. Amounts,
 * rarities and how often a spot turns up are kept fair here.
 */
import type { CatalogItem, GatherSpot, GatherType, Monster, Rarity, Settings, World } from "../types";
import { useStore } from "../store";
import { materialName } from "./creatureitems";
import { newId } from "./defaults";
import { gatheringOf, placeSpots, toolText } from "./gathering";
import { ITEM_PICTURE_RULE } from "./generate";
import { blankItem, catalogMatch, itemsForWorld, MATERIALS, RARITIES, rarityOf } from "./items";
import { completeJSON } from "./llm";
import { RESOURCE, worldLoot } from "./loot";
import { lineage } from "./map";
import { HP } from "./mechanics";
import { monstersForWorld } from "./monsters";
import { rulesOf } from "./rules";
import { readItem } from "./rulesgen";
import { withFeel } from "./worldgen";

const BATCH = 4;
const EVERYWHERE = "everywhere";
const FINE = RARITIES.filter((r) => r.key !== "artifact");
const rank = (r: Rarity) => RARITIES.findIndex((x) => x.key === r);
/** The most of its main thing one go brings, by how fine it is. */
const PLENTY: Record<Rarity, number> = { common: 4, uncommon: 3, rare: 2, very_rare: 1, legendary: 1, artifact: 1 };
/** How often a place that could have it does: across whole lands, and in the few places it was picked for. */
const WIDE: Record<Rarity, number> = { common: 20, uncommon: 12, rare: 6, very_rare: 3, legendary: 1, artifact: 1 };
const NEAR: Record<Rarity, number> = { common: 60, uncommon: 45, rare: 30, very_rare: 20, legendary: 10, artifact: 5 };
/** Bits that are the same whatever they fell from: one Twig for all trees. */
const PLAIN = /^(twigs?|sticks?|branch(?:es)?|bark|lea(?:f|ves)|roots?|stems?|pebbles?|gravel|sawdust|splinters?|stone chips?|rubble)$/i;
/** One of it: "Oak Logs" is "Oak Log". */
const single = (s: string) => s.replace(/leaves$/i, (x) => (x[0] === "L" ? "Leaf" : "leaf")).replace(/([^aeiou])ies$/i, "$1y").replace(/([^siu])s$/i, "$1");

const within = (n: unknown, lo: number, hi: number, usual: number) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n as number))) : usual);

interface RawSpot {
  kind: string;
  name: string;
  description: string;
  picture: string;
  where: string[];
  rarity: string;
  main: string;
  most: number;
  extras: { item: string; why: string; most: number; chance: number; byHand: boolean }[];
}
/** Something a spot gives that the world doesn't have yet. */
interface Want {
  name: string;
  rarity: Rarity;
  from: string;
}

/** A caught creature as something to carry: made once, and the same from then on. */
export function creatureItem(m: Monster, catalog: CatalogItem[], worldId: string): CatalogItem {
  const had = catalog.find((i) => i.creature === m.id);
  if (had) return had;
  const rarity: Rarity = m.threat === "harmless" || m.threat === "minion" ? "common" : "uncommon";
  const item: CatalogItem = {
    ...blankItem([worldId]),
    name: m.name,
    description: m.description,
    kind: "consumable",
    slot: "none",
    rarity,
    value: Math.max(3, Math.round(rarityOf(rarity).value / 2)),
    effect: "Restores 2 health",
    bars: [{ key: HP, amount: "+2" }],
    tags: [RESOURCE, "food"],
    material: "meat",
    creature: m.id,
    ...(m.image && { icon: m.image }),
    ...(m.picture && { picture: m.picture }),
  };
  useStore.getState().saveItem(item);
  return item;
}
/** Creatures one could pull out of the water. */
const swims = (m: Monster) => (m.threat === "harmless" || m.threat === "minion") && /\b(fish|trout|eel|carp|pike|salmon|crab|crayfish|lobster|squid|octopus|minnow|ray|shoal|fins?)\b/i.test(`${m.name} ${m.description}`);

/** Where it can be, in the words of the prompt: the lands first, then what lies in them. */
function placesFor(world: World): { label: string; id: string }[] {
  const all = world.locations.filter((l) => !l.between && l.name.trim());
  const depth = (id: string) => lineage(world.locations, id).length;
  const seen = new Set<string>();
  return [...all]
    .sort((a, b) => depth(a.id) - depth(b.id))
    .filter((l) => !seen.has(l.name) && seen.add(l.name))
    .slice(0, 45)
    .map((l) => ({ label: l.name, id: l.id }));
}

/** A spot from what the model said, with the names of what it gives still to be looked up. */
export function spotFrom(r: RawSpot, type: GatherType, places: { label: string; id: string }[]): { spot: GatherSpot; gives: { name: string; rarity: Rarity; items: [number, number]; chance: number; hand?: boolean }[] } | null {
  const name = (r.name ?? "").replace(/^(a|an|the)\s+/i, "").replace(/[.:;]+$/, "").trim();
  if (name.length < 3) return null;
  const rarity = FINE.some((x) => x.key === r.rarity) ? (r.rarity as Rarity) : "common";
  const main = single(materialName(r.main ?? ""));
  const full = type.tables.some((t) => t.chance >= 100);
  if (main.length < 3 && !full) return null;
  const gives: { name: string; rarity: Rarity; items: [number, number]; chance: number; hand?: boolean }[] = [];
  if (main.length >= 3 && !/^(nothing|none)$/i.test(main)) {
    const most = within(r.most, 1, PLENTY[rarity], 1);
    gives.push({ name: main, rarity, items: [Math.max(1, Math.ceil(most / 2)), most], chance: full ? 60 : 100 });
  }
  for (const x of (r.extras ?? []).slice(0, 3)) {
    let extra = single(materialName(x.item ?? ""));
    const last = extra.split(" ").pop() ?? "";
    if (PLAIN.test(last)) extra = last.charAt(0).toUpperCase() + last.slice(1);
    if (extra.length < 3 || /^(nothing|none)$/i.test(extra) || gives.some((g) => g.name.toLowerCase() === extra.toLowerCase())) continue;
    const most = within(x.most, 1, 3, 1);
    gives.push({ name: extra, rarity: "common", items: [1, most], chance: within(x.chance, 3, 60, 25), ...(x.byHand && type.tools.length && { hand: true }) });
  }
  const placeIds = (r.where ?? []).flatMap((w) => places.find((p) => p.label === w)?.id ?? []);
  const wide = !placeIds.length;
  return { spot: { id: newId(), type: type.key, name: name.charAt(0).toUpperCase() + name.slice(1), description: r.description?.trim() ?? "", picture: r.picture?.trim() || undefined, gives: [], placeIds: [...new Set(placeIds)], chance: (wide ? WIDE : NEAR)[rarity], createdAt: Date.now() }, gives };
}

const str = { type: "string" } as const;
const int = { type: "integer" } as const;

/** Writes the items that are gathered and don't exist yet. One that comes back wrong is kept plain rather than lost. */
async function writeFinds(settings: Settings, world: World, wants: Want[], signal?: AbortSignal): Promise<CatalogItem[]> {
  if (!wants.length) return [];
  const range = (r: Rarity): [number, number] => (r === "common" ? [1, 8] : [Math.round(rarityOf(r).value * 0.25), Math.round(rarityOf(r).value * 0.45)]);
  const res = await completeJSON<{ items: { name: string; description: string; use: string; material: string; value: number; heals: number; picture: string }[] }>({
    profile: settings.chatModel,
    signal,
    schemaName: "gathered_items",
    maxTokens: 80 + wants.length * 150,
    temperature: 0.7,
    schema: {
      type: "object",
      properties: {
        items: {
          type: "array",
          minItems: wants.length,
          maxItems: wants.length,
          items: { type: "object", properties: { name: { ...str, enum: wants.map((w) => w.name) }, description: str, use: { ...str, enum: ["material", "food", "book"] }, material: { ...str, enum: MATERIALS.map((m) => m.key) }, value: int, heals: int, picture: str }, required: ["name", "description", "use", "material", "value", "heals", "picture"] },
        },
      },
      required: ["items"],
    },
    messages: [
      {
        role: "system",
        content: `You describe things people of a roleplay world gather: each one of the list once.
- description: 1-2 sentences, first what it looks like, then what people use it for.
- use: food if it is eaten as it is (fruit, vegetables, fish, mushrooms), book if it is read, otherwise material.
- material: what it is made of. ${MATERIALS.map((m) => `${m.key} (${m.says})`).join("; ")}. Mushrooms, fruit, nuts and seeds are plant.
- value: coins for one, within its range.
- heals: how much health eating one gives back, 1-4. 0 for what is not food.
- ${ITEM_PICTURE_RULE}`,
      },
      { role: "user", content: `## World: ${world.name}\n${withFeel(world).description.slice(0, 500)}\n\n## Things\n${wants.map((w) => `- ${w.name}: ${rarityOf(w.rarity).label.toLowerCase()}, ${range(w.rarity).join("-")} coins, from: ${w.from}`).join("\n")}` },
    ],
  });
  if (signal?.aborted) return [];
  const made = wants.map((w): CatalogItem => {
    const x = (res.items ?? []).find((i) => i.name === w.name);
    const [low, high] = range(w.rarity);
    const food = x?.use === "food";
    const heals = food ? within(x?.heals, 1, 4, 1) : 0;
    const effect = food ? `Restores ${heals} health` : undefined;
    const kind = food ? ("consumable" as const) : ("misc" as const);
    const read = readItem({ name: w.name, kind, effect }, rulesOf(world));
    return {
      ...blankItem([world.id]),
      name: w.name,
      description: x?.description?.trim() || `Gathered from ${w.from.replace(/:.*/, "")}.`,
      kind,
      slot: "none",
      rarity: w.rarity,
      value: within(x?.value, low, high, low),
      effect,
      picture: x?.picture?.trim() || undefined,
      ...read,
      ...(food && { bars: [{ key: HP, amount: `+${heals}` }] }),
      ...(x?.use !== "book" && MATERIALS.some((m) => m.key === x?.material) && { material: x!.material }),
      tags: [...new Set([...(x?.use === "book" ? ["book"] : [RESOURCE]), ...(food ? ["food"] : []), ...(read.tags ?? [])])],
    };
  });
  useStore.getState().saveItems(made);
  return made;
}

/**
 * The types to write: always the one the world is shortest of, so there's
 * something of each, and what's added later evens it out. A shelf of books or a
 * heap of scrap is wanted less often than a tree; without a place indoors, no shelves.
 */
function mixOf(types: GatherType[], count: number, w: World): GatherType[] {
  const fits = types.filter((t) => t.where !== "indoors" || w.locations.some((l) => l.interior));
  const from = fits.length ? fits : types;
  const have = new Map(from.map((t) => [t.key, gatheringOf(w).spots.filter((s) => s.type === t.key).length]));
  const weight = (t: GatherType) => (t.key === "scrap" || t.tables.some((x) => x.chance >= 100) ? 0.6 : 1);
  return Array.from({ length: from.length ? count : 0 }, () => {
    const next = from.reduce((best, t) => ((have.get(t.key)! + 1) / weight(t) < (have.get(best.key)! + 1) / weight(best) ? t : best));
    have.set(next.key, have.get(next.key)! + 1);
    return next;
  });
}

/** Writes spots for a world, and what they give. They're saved as they come. `typeKey`: only of that type. */
export async function writeSpots({ settings, worldId, count, typeKey, idea = "", signal, onProgress }: { settings: Settings; worldId: string; count: number; typeKey?: string; idea?: string; signal: AbortSignal; onProgress?: (made: number) => void }): Promise<number> {
  const st = () => useStore.getState();
  const world = () => st().worlds[worldId];
  const catalog = () => itemsForWorld(Object.values(st().items), worldId);
  if (!world() || count < 1) return 0;
  const types = gatheringOf(world()).types.filter((t) => t.often > 0);
  const one = types.find((t) => t.key === typeKey);
  if (!types.length) return 0;
  const plan = one ? Array.from({ length: count }, () => one) : mixOf(types, count, world());
  let made = 0;
  for (let at = 0; at < plan.length && !signal.aborted && world(); at += BATCH) {
    const w = world();
    const g = gatheringOf(w);
    const batch = plan.slice(at, at + BATCH);
    const kinds = idea.trim() && !one ? types : [...new Set(batch)];
    const places = placesFor(w);
    const stuff = catalog().filter((i) => i.tags?.includes(RESOURCE)).map((i) => i.name).sort(() => Math.random() - 0.5).slice(0, 40);
    const fish = kinds.some((t) => /fish/i.test(`${t.name} ${t.words.join(" ")}`)) ? monstersForWorld(Object.values(st().monsters), worldId).filter(swims) : [];
    const tables = worldLoot(w).tables;
    const res = await completeJSON<{ spots: RawSpot[] }>({
      profile: settings.chatModel,
      signal,
      schemaName: "gathering_spots",
      maxTokens: 100 + batch.length * 280,
      temperature: 0.75,
      schema: {
        type: "object",
        properties: {
          spots: {
            type: "array",
            minItems: batch.length,
            maxItems: batch.length,
            items: {
              type: "object",
              properties: {
                kind: { ...str, enum: kinds.map((t) => t.name) },
                name: str,
                description: str,
                rarity: { ...str, enum: FINE.map((r) => r.key) },
                main: str,
                most: int,
                extras: { type: "array", maxItems: 3, items: { type: "object", properties: { item: str, why: str, most: int, chance: int, byHand: { type: "boolean" } }, required: ["item", "why", "most", "chance", "byHand"] } },
                where: { type: "array", minItems: 1, maxItems: 5, items: { ...str, enum: [EVERYWHERE, ...places.map((p) => p.label)] } },
                picture: str,
              },
              required: ["kind", "name", "description", "rarity", "main", "most", "extras", "where", "picture"],
            },
          },
        },
        required: ["spots"],
      },
      messages: [
        {
          role: "system",
          content: `You decide what grows, lies or stands around in a roleplay world for people to gather from: trees to fell, veins to mine, herbs to pick.
- kind: what sort of thing it is.
- name: 1-3 words, the one thing itself in the singular: "Oak Tree", "Iron Vein", "Lavender Patch". Common ones are ordinary plants, metals and animals by their everyday names; a finer one belongs to this world alone.
- description: one sentence on what it looks like, 6-16 words.
- rarity: how rare its main thing is. Most are common or uncommon.
- main: the one thing people come to it for, by the name of a single piece (Oak Log, Iron Ore, Lavender Sprig). most: how many of them one go brings at most, 1-${PLENTY.common}.
- extras: 0-3 other things that come along now and then, only what people can use: to eat, to plant, to craft with, to sell. Seeds, nuts and fruit are named after the plant (Acorn, Lavender Seed); bits that look alike everywhere have a plain name (Twig, Leaf, Bark). A book or scroll has a title of its own. why: its use in 2-5 words. chance: how often in percent, 5-15 for a prize or a seed, 20-50 for common bits. byHand: whether it can be had without the tool. An empty list is fine.
- where: the places it is found, taken from the list: a whole land when it grows all over it, single places when it is special to them, "${EVERYWHERE}" only for the most ordinary.
- picture: 8-20 words of plain visual traits of the thing as it stands there, for the picture model. No names.

Use a thing from the list of known materials where it is the right one, by exactly that name. Animals, and plants that move and act, are creatures: they have no place here${fish.length ? "; what is fished out of the water is an exception" : ""}.`,
        },
        {
          role: "user",
          content: [
            `## World: ${w.name}\n${withFeel(w).description.slice(0, 900)}`,
            `## Places\n${places.map((p) => p.label).join(", ") || "(none yet)"}`,
            `## Kinds\n${kinds.map((t) => `- ${t.name}: gives ${t.gives || "what suits it"}; ${t.tools.length ? `takes ${toolText(t.tools)}` : "taken by hand"}${t.where !== "anywhere" ? `; ${t.where}` : ""}${t.tables.map((x) => tables.find((l) => l.id === x.id)).filter(Boolean).map((l) => `; the game adds ${l!.name.toLowerCase()} by itself`).join("")}`).join("\n")}`,
            fish.length > 0 && `## Fish of this world (use some of these names for main)\n${fish.slice(0, 15).map((m) => m.name).join(", ")}`,
            stuff.length > 0 && `## Known materials\n${stuff.join(", ")}`,
            g.spots.length > 0 && `## There already (write others)\n${g.spots.map((s) => s.name).slice(-40).join(", ")}`,
            `## Write\n${idea.trim() ? `${batch.length === 1 ? "One" : batch.length}, as asked for: ${idea.trim()}` : batch.map((t, n) => `${n + 1}. a ${t.name.toLowerCase()}`).join("\n")}`,
          ]
            .filter(Boolean)
            .join("\n\n"),
        },
      ],
    });
    if (signal.aborted || !world()) break;
    const names = new Set(g.spots.map((s) => s.name.toLowerCase()));
    const got = (res.spots ?? []).flatMap((r) => {
      const type = types.find((t) => t.name === r.kind);
      const x = type && spotFrom(r, type, places);
      if (!x || names.has(x.spot.name.toLowerCase())) return [];
      names.add(x.spot.name.toLowerCase());
      return [x];
    });
    const wants = new Map<string, Want>();
    const all = catalog();
    const known = new Map<string, CatalogItem>();
    const key = (name: string) => name.toLowerCase();
    for (const { spot, gives } of got)
      for (const x of gives) {
        const creature = fish.find((m) => key(single(m.name)) === key(x.name) || key(m.name) === key(x.name));
        const item = creature ? creatureItem(creature, all, worldId) : catalogMatch(all, x.name);
        // A sword doesn't grow on trees.
        if (item && item.kind !== "weapon" && item.kind !== "armor" && item.kind !== "quest") known.set(key(x.name), item);
        else if (!item && !wants.has(key(x.name))) wants.set(key(x.name), { name: x.name, rarity: x.rarity, from: `${spot.name}: ${spot.description}` });
      }
    for (const i of await writeFinds(settings, world(), [...wants.values()], signal)) known.set(key(i.name), i);
    if (signal.aborted) break;
    const spots = got.flatMap(({ spot, gives }) => {
      const type = types.find((t) => t.key === spot.type)!;
      const rows = gives.flatMap((x) => {
        const i = known.get(key(x.name));
        return i ? [{ itemId: i.id, items: x.items, chance: x.chance, ...(x.hand && { hand: true }) }] : [];
      });
      // Something finer than it was taken for: it's rarer to find, too.
      const real = known.get(key(gives[0]?.name ?? ""))?.rarity;
      const chance = real && gives[0] && rank(real) > rank(gives[0].rarity) ? (spot.placeIds.length ? NEAR : WIDE)[real] : spot.chance;
      return rows.length || type.tables.length ? [{ ...spot, chance, gives: rows }] : [];
    });
    const now = world();
    if (spots.length && now) {
      const have = gatheringOf(now);
      st().saveWorld({ ...now, gathering: { ...now.gathering, spots: [...have.spots, ...spots] }, updatedAt: Date.now() });
      made += spots.length;
      onProgress?.(made);
    }
  }
  return made;
}

/** Spots for a new world, and one or two of them in the places that have their objects already. */
export async function spotsForWorld(args: Omit<Parameters<typeof writeSpots>[0], "typeKey" | "idea">): Promise<number> {
  const made = await writeSpots(args);
  const w = useStore.getState().worlds[args.worldId];
  if (made && w) useStore.getState().saveWorld(placeSpots(w));
  return made;
}
