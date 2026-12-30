/**
 * What a creature has: a few things made just for it (hide, fangs, wool, raw
 * meat), which join the world's items, and what it carries out of the world's
 * catalog when it's the kind that carries things.
 */
import type { Carry, CatalogItem, Monster, Rarity, Settings, Threat, World } from "../types";
import { useStore } from "../store";
import { buildOf } from "./body";
import { ITEM_PICTURE_RULE } from "./generate";
import { RARITIES, blankItem, catalogMatch, itemsForWorld, rarityOf } from "./items";
import { completeJSON } from "./llm";
import { loreOf } from "./lore";
import { RESOURCE } from "./loot";
import { carriesThings, threatOf } from "./monsters";
import { rulesOf } from "./rules";
import { readItem } from "./rulesgen";

/** The finest thing one of these has on it, and how many are made for it. */
const FINEST: Record<Threat, Rarity> = { harmless: "common", minion: "common", standard: "uncommon", elite: "rare", boss: "very_rare", legendary: "legendary" };
const MADE: Record<Threat, [number, number]> = { harmless: [1, 3], minion: [1, 2], standard: [2, 3], elite: [2, 3], boss: [3, 4], legendary: [3, 4] };
/** The most of something one creature leaves, by how fine it is. */
const PLENTY: Record<Rarity, number> = { common: 12, uncommon: 5, rare: 3, very_rare: 2, legendary: 1, artifact: 1 };
const rank = (r: Rarity) => RARITIES.findIndex((x) => x.key === r);
const within = (n: unknown, lo: number, hi: number, usual: number) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n as number))) : usual);
const titled = (s: string) => s.trim().replace(/^(an?|the|some)\s+/i, "").replace(/[.:;]+$/, "").replace(/^./, (x) => x.toUpperCase());

type Kind = Pick<Monster, "name" | "description" | "behavior" | "type" | "threat" | "body" | "worldIds">;

/** Some of what it could have on it: no finer than it is dangerous. */
function couldCarry(m: Kind, catalog: CatalogItem[]): CatalogItem[] {
  // It takes hands: a dragon's hoard is for its loot table.
  if (!carriesThings(m) || buildOf(m as Monster) !== "person") return [];
  const finest = rank(FINEST[m.threat]) + (m.threat === "minion" ? 1 : 0);
  return catalog
    .filter((i) => i.kind !== "quest" && !i.tags?.includes(RESOURCE) && rank(i.rarity) <= finest)
    .map((i) => ({ i, at: Math.random() }))
    .sort((a, b) => a.at - b.at)
    .slice(0, 30)
    .map((x) => x.i);
}

/** Thinks of a creature's items. The new ones are saved to its worlds; what's returned goes on the creature. */
export async function writeCarries(settings: Settings, m: Kind, world?: World, signal?: AbortSignal): Promise<Carry[]> {
  const catalogNow = () => itemsForWorld(Object.values(useStore.getState().items), world?.id);
  const choice = couldCarry(m, catalogNow());
  const names = [...new Set(choice.map((i) => i.name))];
  // Nobody is skinned for parts: people leave what they had with them.
  const person = /humanoid/i.test(m.type);
  const [least, most] = MADE[m.threat] ?? MADE.standard;
  const finest = FINEST[m.threat] ?? "uncommon";
  const str = { type: "string" } as const;
  const int = { type: "integer" } as const;
  const r = await completeJSON<{
    made: { name: string; description: string; use: string; rarity: string; value: number; effect: string; picture: string; from: number; to: number; chance: number }[];
    carries?: { item: string; chance: number }[];
  }>({
    profile: settings.chatModel,
    signal,
    schemaName: "creature_items",
    maxTokens: 220 * most + (names.length ? 150 : 0) + 100,
    temperature: 0.7,
    schema: {
      type: "object",
      properties: {
        made: {
          type: "array",
          minItems: person ? 0 : least,
          maxItems: person ? 2 : most,
          items: {
            type: "object",
            properties: { name: str, description: str, use: { type: "string", enum: ["material", "food"] }, rarity: { type: "string", enum: RARITIES.slice(0, rank(finest) + 1).map((x) => x.key) }, value: int, effect: str, picture: str, from: int, to: int, chance: int },
            required: ["name", "description", "use", "rarity", "value", "effect", "picture", "from", "to", "chance"],
          },
        },
        ...(names.length && {
          carries: { type: "array", maxItems: 3, items: { type: "object", properties: { item: { type: "string", enum: names }, chance: int }, required: ["item", "chance"] } },
        }),
      },
      required: ["made", ...(names.length ? ["carries"] : [])],
    },
    messages: [
      {
        role: "system",
        content: `You decide what a creature in a roleplay game leaves for whoever defeats it: raw materials for crafting and cooking.
- made: ${person ? "0-2 materials it has with it because of who it is or what it does (ore, thread, a pouch of pigment). It is a person: never a part of its body." : `${least}-${most} things made of its own body or what it is formed from, each one different. A dragon: Dragonhide, Dragon Fang, Dragon Claw. A sheep: Wool, Raw Mutton. A living statue: a shard of its stone. A ghost: what is left where it fades.`} Raw materials only: never a finished weapon, garment, tool or potion.
- name: 1-3 plain words that say what it is. Ordinary animals leave ordinary things (Wool, Raw Venison); something rare is named after the creature.
- description: 1-2 sentences, first what it looks like, then what people use it for.
- use: food if it is eaten, otherwise material.
- rarity: mostly common, at most ${rarityOf(finest).label.toLowerCase()}, for its most prized part.
- value in coins for one: ${RARITIES.slice(0, rank(finest) + 1).map((x) => `${x.label} up to ${x.value}`).join(", ")}. Plain food and scraps are worth 1-4.
- effect: a short note only for food that does something when eaten, otherwise "".
- ${ITEM_PICTURE_RULE}
- from, to: how many one creature leaves. chance: how often in percent, 100 for what every one of them has, lower for a prized part.${names.length ? "\n- carries: 0-3 things from the list it would truly have on it, with the chance in percent that one of them does. None is a good answer." : ""}`,
      },
      {
        role: "user",
        content: `${world ? `## World: ${world.name}\n${world.description}${loreOf(world) ? `\n\n${loreOf(world).slice(0, 1000)}` : ""}\n\n` : ""}## Creature\n${m.name} (${threatOf(m.threat).label} ${m.type}): ${m.description} ${m.behavior}`.trim() + (names.length ? `\n\n## Things it could carry\n${choice.map((i) => `- ${i.name} (${i.kind})`).join("\n")}` : ""),
      },
    ],
  });
  if (signal?.aborted) return [];
  const out: Carry[] = [];
  // Looked up again: another creature written at the same time may have brought the same thing.
  const catalog = catalogNow();
  // One prized part; the next is a step plainer, and so on.
  let top = rank(finest);
  for (const x of (r.made ?? []).slice(0, most)) {
    const name = titled(x.name ?? "");
    // Its money comes from its loot table.
    if (name.length < 3 || /\b(coins?|coinage|purses?|money)\b/i.test(name)) continue;
    let item = catalogMatch(catalog, name);
    if (item && item.kind !== "misc" && item.kind !== "consumable") continue;
    if (!item) {
      const rarity = RARITIES[Math.max(0, Math.min(top, rank(x.rarity as Rarity)))].key;
      if (rank(rarity) === top) top--;
      const base = rarityOf(rarity).value;
      const food = x.use === "food";
      const effect = food ? x.effect?.trim() || undefined : undefined;
      const read = readItem({ name, kind: food ? "consumable" : "misc", effect }, rulesOf(world));
      item = {
        ...blankItem([...m.worldIds]),
        name,
        description: x.description?.trim() ?? "",
        kind: food ? "consumable" : "misc",
        // A claw is no ring: nobody wears a raw material.
        slot: "none",
        rarity,
        value: within(x.value, rarity === "common" ? 1 : Math.round(base / 4), base * 2, base),
        effect,
        picture: x.picture?.trim() || undefined,
        ...read,
        tags: [...new Set([RESOURCE, ...(food ? ["food"] : []), ...(read.tags ?? [])])],
      };
      useStore.getState().saveItem(item);
      catalog.push(item);
    }
    if (out.some((c) => c.itemId === item.id)) continue;
    const most = PLENTY[item.rarity];
    const from = within(x.from, 1, most, 1);
    const chance = within(x.chance, 5, 100, 100);
    // "Nearly always" is always: every sheep has wool.
    out.push({ itemId: item.id, items: [from, within(x.to, from, most, from)], chance: chance >= 80 ? 100 : chance, ...(!person && { body: true }) });
  }
  for (const x of (r.carries ?? []).slice(0, 3)) {
    const item = choice.find((i) => i.name === x.item);
    if (item && !out.some((c) => c.itemId === item.id)) out.push({ itemId: item.id, items: [1, 1], chance: within(x.chance, 5, 100, 30) });
  }
  return out;
}

/** The same for a creature just written: without them it's still a creature. */
export async function carriesFor(settings: Settings, m: Kind, world?: World, signal?: AbortSignal): Promise<{ carries?: Carry[] }> {
  try {
    const carries = await writeCarries(settings, m, world, signal);
    return carries.length ? { carries } : {};
  } catch (err) {
    if (!signal?.aborted) console.warn(`No items for ${m.name}`, err);
    return {};
  }
}
