/**
 * "Generate in world": drafts a complete character (sheet, bars, actions,
 * inventory) grounded in a world's lore, from a short direction. One
 * JSON-schema-constrained call; numbers are clamped by code afterwards.
 */
import type { Ability, Character, ItemKind, Rarity, Resource, Settings, Spell, World } from "../types";
import { RARITIES, rarityOf } from "./items";
import { completeJSON } from "./llm";
import { PALETTE, RESOURCE_PRESETS, newId } from "./defaults";
import { ABILITIES, HP, toKey } from "./mechanics";
import { isDiceExpression } from "./dice";

const EFFECTS = ["damage", "healing", "utility"] as const;
const KINDS: ItemKind[] = ["weapon", "armor", "consumable", "quest", "misc"];

interface Draft {
  name: string;
  description: string;
  personality: string;
  greeting: string;
  exampleDialogue: string;
  tags: string[];
  className: string;
  level: number;
  armorClass: number;
  maxHp: number;
  abilities: Record<Ability, number>;
  extraBars: { name: string; max: number }[];
  actions: { name: string; description: string; group: string; cost: number; costBar: string; dice: string; effect: (typeof EFFECTS)[number] }[];
  inventory: { name: string; description: string; kind: ItemKind; quantity: number; dice: string; effect: string }[];
}

const str = { type: "string" } as const;
const int = { type: "integer" } as const;

const SCHEMA = {
  type: "object",
  properties: {
    name: str,
    description: str,
    personality: str,
    greeting: str,
    exampleDialogue: str,
    tags: { type: "array", items: str, maxItems: 5 },
    className: str,
    level: int,
    armorClass: int,
    maxHp: int,
    abilities: { type: "object", properties: Object.fromEntries(ABILITIES.map((a) => [a, int])), required: ABILITIES },
    extraBars: {
      type: "array",
      maxItems: 3,
      items: { type: "object", properties: { name: str, max: int }, required: ["name", "max"] },
    },
    actions: {
      type: "array",
      maxItems: 5,
      items: {
        type: "object",
        properties: { name: str, description: str, group: str, cost: int, costBar: str, dice: str, effect: { type: "string", enum: EFFECTS } },
        required: ["name", "description", "group", "cost", "costBar", "dice", "effect"],
      },
    },
    inventory: {
      type: "array",
      maxItems: 8,
      items: {
        type: "object",
        properties: { name: str, description: str, kind: { type: "string", enum: KINDS }, quantity: int, dice: str, effect: str },
        required: ["name", "description", "kind", "quantity", "dice", "effect"],
      },
    },
  },
  required: [
    "name", "description", "personality", "greeting", "exampleDialogue", "tags", "className", "level",
    "armorClass", "maxHp", "abilities", "extraBars", "actions", "inventory",
  ],
};

export interface GenerateArgs {
  world: World;
  locationId?: string;
  direction: string;
  settings: Settings;
  /** Characters that already exist, so the model doesn't duplicate them. */
  existingNames: string[];
  signal?: AbortSignal;
}

export async function generateCharacter({ world, locationId, direction, settings, existingNames, signal }: GenerateArgs): Promise<Character> {
  const location = world.locations.find((l) => l.id === locationId);
  const parent = location?.parentId ? world.locations.find((l) => l.id === location.parentId) : undefined;

  const draft = await completeJSON<Draft>({
    profile: settings.chatModel,
    signal,
    schemaName: "character",
    schema: SCHEMA,
    maxTokens: 2200,
    temperature: 0.85,
    messages: [
      {
        role: "system",
        content: `You create characters for a tabletop-style roleplay game. Invent ONE original, vivid character who belongs in the world below: their background, look, speech and gear should come from its lore, places and tone.

Field guide:
- description: 2-4 sentences: appearance (including what they wear), background, rooted in the world.
- personality: 2-3 sentences on how they think, talk and behave.
- greeting: their opening roleplay message to the player, 2-4 sentences, actions in *asterisks* and dialogue in "quotes", set${location ? ` in ${location.name}` : " somewhere fitting in the world"}.
- exampleDialogue: 2-3 lines in the form ${"`"}FirstName: *action* "line"${"`"}, separated by newlines.
- className: their role or archetype in this world (it need not be a D&D class).
- level 1-10; abilities 3-18 (10 is average); armorClass 10-18; maxHp roughly 6-12 per level.
- extraBars: resource bars besides HP that suit this character and world, e.g. Mana for spellcasters, Stamina for warriors, Faith, Focus, Resistance. A mundane person may have none.
- actions: 0-5 signature spells, techniques or abilities. group = a short heading such as "Spellbook", "Martial", "Prayers", "Tricks". cost = amount spent from costBar (0 for free); costBar must be one of the extraBars names (or "" when cost is 0). dice like "2d6" or "1d8+3", or "" if none.
- inventory: 3-8 items. Include what they wear: clothing or armor (kind "armor") and accessories such as jewelry, belts, hats or charms (kind "misc"), plus tools, weapons or keepsakes that fit them. dice for weapons/potions or "". effect like "Restores 10 Mana", "+1 AC" or "" if none.
${settings.allowNsfw ? "Mature themes are allowed. All characters are adults." : "Keep it non-explicit."}
${existingNames.length ? `Do not reuse these existing names: ${existingNames.join(", ")}.` : ""}`,
      },
      {
        role: "user",
        content:
          `## World: ${world.name}\n${world.description}${world.lore ? `\n\n${world.lore}` : ""}` +
          (world.locations.length ? `\n\nPlaces: ${world.locations.map((l) => l.name).join(", ")}` : "") +
          (location ? `\n\n## Where they are found: ${location.name}${parent ? ` (in ${parent.name})` : ""}\n${location.description}` : "") +
          `\n\n## Direction\n${direction.trim() || "Surprise me: someone interesting the player could meet here."}`,
      },
    ],
  });

  return toCharacter(draft, world, locationId);
}

const clamp = (n: unknown, lo: number, hi: number, fallback: number) =>
  typeof n === "number" && Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : fallback;
const dice = (d?: string) => (d && isDiceExpression(d.trim()) ? d.trim() : undefined);

function toCharacter(d: Draft, world: World, locationId?: string): Character {
  const now = Date.now();
  const level = clamp(d.level, 1, 20, 1);

  const resources: Resource[] = [{ ...RESOURCE_PRESETS.find((r) => r.key === HP)!, max: clamp(d.maxHp, 1, 999, 8 * level) }];
  for (const b of d.extraBars ?? []) {
    const name = b.name?.trim();
    if (!name || name.toLowerCase() === "hp" || name.toLowerCase() === "health") continue;
    const key = toKey(name);
    if (resources.some((r) => r.key === key)) continue;
    const preset = RESOURCE_PRESETS.find((p) => p.key === key);
    resources.push({ key, name, max: clamp(b.max, 1, 999, 10), color: preset?.color ?? PALETTE[resources.length % PALETTE.length] });
  }

  const spells: Spell[] = (d.actions ?? []).filter((a) => a.name?.trim()).map((a) => {
    let cost = clamp(a.cost, 0, 999, 0);
    let costKey = a.costBar?.trim() ? toKey(a.costBar) : undefined;
    // The model named a bar it didn't create: add it rather than leave the action unpayable.
    if (cost > 0 && costKey && !resources.some((r) => r.key === costKey)) {
      const preset = RESOURCE_PRESETS.find((p) => p.key === costKey);
      resources.push({ key: costKey, name: a.costBar.trim(), max: Math.max(10, cost * 3), color: preset?.color ?? PALETTE[resources.length % PALETTE.length] });
    }
    if (cost > 0 && !costKey) cost = 0;
    return {
      id: newId(),
      name: a.name.trim(),
      description: a.description ?? "",
      group: a.group?.trim() || undefined,
      manaCost: cost,
      costKey,
      dice: dice(a.dice),
      effect: EFFECTS.includes(a.effect) ? a.effect : "utility",
    };
  });

  const abilities = Object.fromEntries(ABILITIES.map((a) => [a, clamp(d.abilities?.[a], 1, 30, 10)])) as Record<Ability, number>;

  return {
    id: newId(),
    name: d.name?.trim() || "Nameless",
    color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
    description: d.description ?? "",
    personality: d.personality ?? "",
    greeting: d.greeting ?? "",
    exampleDialogue: d.exampleDialogue ?? "",
    tags: [...(d.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean), world.name.toLowerCase()].slice(0, 6),
    stats: { className: d.className?.trim() || "Adventurer", level, abilities, armorClass: clamp(d.armorClass, 5, 30, 10), resources },
    spells,
    inventory: (d.inventory ?? []).filter((i) => i.name?.trim()).map((i) => ({
      id: newId(),
      name: i.name.trim(),
      description: i.description ?? "",
      kind: KINDS.includes(i.kind) ? i.kind : "misc",
      quantity: clamp(i.quantity, 1, 99, 1),
      dice: dice(i.dice),
      effect: i.effect?.trim() || undefined,
      equipped: i.kind === "weapon" || i.kind === "armor" || /cloth|cloak|coat|robe|dress|boots|hat|ring|amulet|necklace|belt/i.test(i.name) ? true : undefined,
    })),
    homes: [{ worldId: world.id, locationIds: locationId ? [locationId] : [] }],
    createdAt: now,
    updatedAt: now,
  };
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

const ITEM_BATCH = 5;

export interface ItemDraft {
  name: string;
  description: string;
  kind: ItemKind;
  rarity: Rarity;
  value: number;
  dice?: string;
  effect?: string;
}

export interface GenerateItemsArgs {
  settings: Settings;
  /** What to make, e.g. "common daggers". */
  direction: string;
  count: number;
  world?: World;
  /** Pinned instead of left to the direction. */
  rarity?: Rarity;
  kind?: ItemKind;
  /** Names already in the catalog, so the model doesn't repeat them. */
  existingNames: string[];
  signal?: AbortSignal;
  /** Called with each finished batch. */
  onBatch?: (items: ItemDraft[]) => void;
}

/**
 * "Generate items": text only, in batches of five (larger batches repeat
 * names or break the JSON). Values are kept within half to double of the
 * rarity's usual worth.
 */
export async function generateItems(args: GenerateItemsArgs): Promise<ItemDraft[]> {
  const { settings, direction, count, world, rarity, kind, signal } = args;
  const out: ItemDraft[] = [];
  const taken = new Set(args.existingNames.map((n) => n.trim().toLowerCase()));
  const rarityGuide = RARITIES.map((r) => `${r.label} ~${r.value} coins`).join(", ");
  let failures = 0;
  while (out.length < count && !signal?.aborted) {
    const n = Math.min(ITEM_BATCH, count - out.length);
    const avoid = [...taken].slice(-80);
    const res = await completeJSON<{ items: (Omit<ItemDraft, "rarity"> & { rarity: string })[] }>({
      profile: settings.chatModel,
      signal,
      schemaName: "items",
      maxTokens: 260 * n + 200,
      temperature: 0.9,
      schema: {
        type: "object",
        properties: {
          items: {
            type: "array",
            minItems: n,
            maxItems: n,
            items: {
              type: "object",
              properties: {
                name: str,
                description: str,
                kind: { type: "string", enum: KINDS },
                rarity: { type: "string", enum: RARITIES.map((r) => r.key) },
                value: int,
                dice: str,
                effect: str,
              },
              required: ["name", "description", "kind", "rarity", "value", "dice", "effect"],
            },
          },
        },
        required: ["items"],
      },
      messages: [
        {
          role: "system",
          content: `You design items for a tabletop-style fantasy roleplay game. Invent ${n} distinct items that match the request${world ? " and belong in the world below: names, materials, makers and uses should come from its lore and tone" : ""}.

Field guide:
- name: 1-4 words, specific and evocative, each one different from the others (not just a new adjective on the same thing). Vary how names are made: plain names ("Tinker's Knife"), a maker or place ("Cinderhold Shiv"), a nickname, an old-tongue word; at most one hyphenated name per batch, and no word reused from another name. Title Case.
- description: 1-3 sentences. Start with what it looks like (this also guides its picture), then its history or what makes it special.
- kind: weapon, armor (anything worn: clothing, armor, jewelry worn for protection), consumable (used up: potions, food, scrolls), quest (story items) or misc.
- rarity: ${rarity ? `always ${rarity}` : "fits the request; if it doesn't say, mostly common and uncommon"}. Rarer items are more powerful and magical; common items are plain and mundane.
- value in coins, near the usual worth for its rarity: ${rarityGuide}.
- dice: damage for weapons, healing for potions, like "1d4" or "2d6+2"; "" if none.
- effect: a short mechanical note like "+1 AC", "Restores 10 mana", "Advantage on stealth"; "" if none. Common items rarely have one.
${kind ? `- kind: always ${kind}.` : ""}
${avoid.length ? `Do not reuse these names: ${avoid.join(", ")}.` : ""}`,
        },
        {
          role: "user",
          content:
            (world ? `## World: ${world.name}\n${world.description}${world.lore ? `\n\n${world.lore.slice(0, 2000)}` : ""}\n\n` : "") +
            `## Request\n${direction.trim() || "A varied handful of items an adventurer might find."}`,
        },
      ],
    });
    const fresh: ItemDraft[] = [];
    for (const r of res.items ?? []) {
      const name = r.name?.trim();
      if (!name || taken.has(name.toLowerCase())) continue;
      taken.add(name.toLowerCase());
      const rar = rarity ?? (RARITIES.some((x) => x.key === r.rarity) ? (r.rarity as Rarity) : "common");
      const base = rarityOf(rar).value;
      const value = Number.isFinite(r.value) && r.value > 0 ? Math.min(base * 2, Math.max(Math.round(base / 2), Math.round(r.value))) : base;
      fresh.push({
        name,
        description: r.description?.trim() ?? "",
        kind: kind ?? (KINDS.includes(r.kind) ? r.kind : "misc"),
        rarity: rar,
        value,
        dice: r.dice?.trim() && isDiceExpression(r.dice.trim()) ? r.dice.trim() : undefined,
        effect: r.effect?.trim() || undefined,
      });
    }
    // A batch of only repeats twice running: the model has run out of ideas.
    if (!fresh.length && ++failures >= 2) break;
    const keep = fresh.slice(0, count - out.length);
    out.push(...keep);
    if (keep.length) args.onBatch?.(keep);
  }
  return out;
}
