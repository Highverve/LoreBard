/**
 * The world generator's own passes: the world itself (names, pitch, lore in
 * sections) from a feel, and a whole tree of places, level by level. Later
 * steps reuse the per-tab generators, steered by `feelLine`.
 */
import type { ID, ItemKind, Location, LoreEntry, Rarity, Settings, World, WorldFeel } from "../types";
import { completeJSON } from "./llm";
import { generateItems, generateLocations, type ItemDraft } from "./generate";
import { newId } from "./defaults";
import { newLore } from "./lore";
import { AT_ONCE, inParallel } from "./pool";


const str = { type: "string" } as const;

export const GENRES = ["High fantasy", "Dark fantasy", "Sword & sorcery", "Grimdark", "Mythic", "Fairy tale", "Gaslamp fantasy", "Post-apocalyptic fantasy", "Low fantasy", "Weird fantasy"];
export const THEMES = ["Intrigue", "War", "Exploration", "Horror", "Romance", "Faith", "Trade", "Survival", "Mystery", "Rebellion", "Decadence", "Redemption"];
export const NAMING = ["Invented", "Celtic-inspired", "Norse-inspired", "Latin-inspired", "Greek-inspired", "Arabic-inspired", "East Asian-inspired", "Slavic-inspired", "Germanic-inspired", "Mixed"];
export const BIOMES = ["Forest", "Mountains", "Desert", "Swamp", "Coast", "Plains", "Tundra", "Jungle", "Volcanic", "Underground", "Islands", "Wasteland"];

export const blankFeel = (): WorldFeel => ({ premise: "", genre: "Dark fantasy", weight: 60, magic: 50, danger: 55, bleak: 50, themes: [], naming: "Invented" });

/** Five steps on a 0-100 scale, as words. */
const scale = (n: number, words: [string, string, string, string, string]) => words[Math.min(4, Math.floor(n / 20))];

/** One line saying how the world feels, for every generator after the first step. */
export function feelLine(f?: WorldFeel): string {
  if (!f) return "";
  const bits = [
    f.genre,
    scale(f.weight, ["light and whimsical", "mostly light", "balanced between light and dark", "heavy", "heavy and grim"]),
    scale(f.magic, ["magic is almost unknown", "magic is rare", "magic is uncommon", "magic is common", "magic is everywhere"]),
    scale(f.danger, ["mostly safe", "some danger", "dangerous", "very dangerous", "deadly at every turn"]),
    scale(f.bleak, ["hopeful", "mostly hopeful", "uncertain", "bleak", "deeply bleak"]),
  ];
  return `Feel: ${bits.join("; ")}.${f.themes.length ? ` Themes: ${f.themes.join(", ")}.` : ""}${f.naming && f.naming !== "Invented" ? ` Names: ${f.naming}.` : ""}`;
}

/** The world as later generators see it: its pitch with the feel added. */
export const withFeel = (w: World): World => (w.feel ? { ...w, description: `${w.description}\n${feelLine(w.feel)}`.trim() } : w);

export const LORE_PARTS = [
  { key: "history", title: "History", ask: "how the world came to be as it is: 2-3 turning points, with names and rough ages" },
  { key: "powers", title: "Powers and factions", ask: "3-5 factions, realms or powers: who they are, what they want, who they're against" },
  { key: "magic", title: "Magic", ask: "how magic works here, who uses it, what it costs, how people see it" },
  { key: "beliefs", title: "Beliefs", ask: "gods, faiths, customs and taboos people live by" },
  { key: "trouble", title: "The trouble now", ask: "what is going wrong right now: the tensions and threats a story could start from" },
] as const;
export type LorePart = (typeof LORE_PARTS)[number]["key"];

export interface WorldDraft {
  names: string[];
  description: string;
  lore: Record<LorePart, string>;
}

function feelPrompt(f: WorldFeel, avoid: string[] = []) {
  return `${feelLine(f)}${f.premise.trim() ? `\nThe idea: ${f.premise.trim()}` : ""}${
    avoid.length ? `\nThese names belong to other worlds: don't use them or any part of them: ${avoid.join(", ")}.` : ""
  }`;
}

/** Name words already used by other worlds and their people, so a new world doesn't borrow them. */
export function namesInUse(worlds: World[], characters: { name: string }[]): string[] {
  const words = new Set<string>();
  for (const n of [...worlds.map((w) => w.name), ...characters.map((c) => c.name)])
    for (const w of n.split(/[\s,'-]+/)) if (w.length > 3 && !/^(the|of|and|new|world|lord|lady|magistrate|captain|sister|brother)$/i.test(w)) words.add(w);
  return [...words].slice(0, 150);
}

/** The world itself: three name choices, the pitch, and lore in sections. */
export async function generateWorld(settings: Settings, feel: WorldFeel, signal?: AbortSignal, avoid: string[] = []): Promise<WorldDraft> {
  const loreProps = Object.fromEntries(LORE_PARTS.map((p) => [p.key, str]));
  const res = await completeJSON<{ names: string[]; description: string; lore: Record<LorePart, string> }>({
    profile: settings.chatModel,
    signal,
    schemaName: "world",
    maxTokens: 1800,
    temperature: 0.95,
    schema: {
      type: "object",
      properties: {
        names: { type: "array", minItems: 3, maxItems: 3, items: str },
        description: str,
        lore: { type: "object", properties: loreProps, required: LORE_PARTS.map((p) => p.key) },
      },
      required: ["names", "description", "lore"],
    },
    messages: [
      {
        role: "system",
        content: `You create original worlds for a roleplay game. Invent one world that matches the feel and idea given.
- names: 3 different names for the world, 1-3 words each, original and fitting its naming style.
- description: the pitch in 2-3 sentences: what kind of world it is, its mood, what makes it different.
- lore: each part 3-5 sentences, concrete, with proper names of people, places and things a player could meet:
${LORE_PARTS.map((p) => `  - ${p.key}: ${p.ask}`).join("\n")}
Every part must fit the feel: how light or heavy, how much magic, how dangerous, how hopeful. Avoid well-known settings and their names.`,
      },
      { role: "user", content: feelPrompt(feel, avoid) },
    ],
  });
  const lore = Object.fromEntries(LORE_PARTS.map((p) => [p.key, res.lore?.[p.key]?.trim() ?? ""])) as Record<LorePart, string>;
  return { names: (res.names ?? []).map((n) => n.trim()).filter(Boolean).slice(0, 3), description: res.description?.trim() ?? "", lore };
}

/** A one- or two-sentence idea for a world, from the feel (and any idea already typed, which it builds on or replaces). */
export async function generatePremise(settings: Settings, feel: WorldFeel, signal?: AbortSignal, avoid: string[] = []): Promise<string> {
  const res = await completeJSON<{ idea: string }>({
    profile: settings.chatModel,
    signal,
    schemaName: "world_idea",
    maxTokens: 200,
    temperature: 1.05,
    schema: { type: "object", properties: { idea: str }, required: ["idea"] },
    messages: [
      {
        role: "system",
        content: `You think up ideas for original roleplay worlds. Write one idea in 1-2 sentences: a striking, concrete hook (what is strange about this world and what people's lives are like because of it), not a list of genres. It must fit the feel given. Avoid well-known settings and their names, and the usual openings ("In a world where…").`,
      },
      { role: "user", content: `${feelLine(feel)}${feel.premise.trim() ? `\nAn idea to go from (write a different, fresher one): ${feel.premise.trim()}` : ""}${avoid.length ? `\nDon't use these names or any part of them: ${avoid.slice(0, 60).join(", ")}.` : ""}` },
    ],
  });
  return res.idea?.trim() ?? "";
}

/** Writes one part again (the pitch or a lore part), keeping the rest. */
export async function rewriteWorldPart(settings: Settings, feel: WorldFeel, draft: WorldDraft, name: string, part: "description" | LorePart, signal?: AbortSignal, avoid: string[] = []): Promise<string> {
  const lp = LORE_PARTS.find((p) => p.key === part);
  const what = lp ? `the "${lp.title}" part of its lore (${lp.ask}), 3-5 sentences` : "its pitch, 2-3 sentences";
  const others = [`Pitch: ${draft.description}`, ...LORE_PARTS.filter((p) => p.key !== part).map((p) => `${p.title}: ${draft.lore[p.key]}`)].join("\n");
  const res = await completeJSON<{ text: string }>({
    profile: settings.chatModel,
    signal,
    schemaName: "world_part",
    maxTokens: 500,
    temperature: 0.95,
    schema: { type: "object", properties: { text: str }, required: ["text"] },
    messages: [
      {
        role: "system",
        content: `You write for an original roleplay world called ${name || "this world"}. Write ${what}, new and different from before, consistent with the rest of the world and its feel. Concrete, with proper names.`,
      },
      { role: "user", content: `${feelPrompt(feel, avoid)}\n\n## The rest of the world\n${others}\n\n## Before (write something different)\n${lp ? draft.lore[lp.key] : draft.description}` },
    ],
  });
  return res.text?.trim() ?? "";
}

const isPart = (p: (typeof LORE_PARTS)[number], e: LoreEntry) => e.title.trim().toLowerCase() === p.title.toLowerCase();

/** The lore sections as entries of the world's lore. Entries already there are updated in place, and any others kept. */
export function loreEntries(lore: Record<LorePart, string>, before: LoreEntry[] = []): LoreEntry[] {
  const kept = before.flatMap((e) => {
    const p = LORE_PARTS.find((x) => isPart(x, e));
    if (!p) return [e];
    return lore[p.key]?.trim() ? [{ ...e, text: lore[p.key].trim() }] : [];
  });
  return [...kept, ...LORE_PARTS.filter((p) => lore[p.key]?.trim() && !before.some((e) => isPart(p, e))).map((p) => newLore(p.title, lore[p.key].trim()))];
}

/** The sections back out of a world's lore (for resuming the generator). */
export const loreParts = (entries: LoreEntry[]) =>
  Object.fromEntries(LORE_PARTS.map((p) => [p.key, entries.find((e) => isPart(p, e))?.text ?? ""])) as Record<LorePart, string>;

// ---------------------------------------------------------------------------
// Places
// ---------------------------------------------------------------------------

export interface PlaceOptions {
  top: [number, number];
  /** Levels of places: 1 = top level only. */
  depth: number;
  inside: [number, number];
  /** Must be among the top-level places. */
  include: string[];
  biomes: string[];
  /** How the world map should be laid out, in the user's words. */
  layout: string;
  /** Join each place to its nearest on every map when saving. */
  roads: boolean;
}

export const blankPlaces = (): PlaceOptions => ({ top: [4, 6], depth: 2, inside: [2, 3], include: [], biomes: [], layout: "", roads: true });

const between = ([a, b]: [number, number]) => a + Math.floor(Math.random() * (Math.max(a, b) - a + 1));

/**
 * How many places a run makes, fewest and most: the top level (at least what
 * must be there), then each level's places times the places inside each.
 */
export function placeCounts(o: PlaceOptions): [number, number] {
  const count = (top: number, inside: number) => {
    let level = Math.max(1, Math.min(10, Math.max(top, o.include.length)));
    let total = level;
    for (let d = 2; d <= o.depth; d++) {
      level *= Math.max(1, inside);
      total += level;
    }
    return total;
  };
  return [count(Math.min(...o.top), Math.min(...o.inside)), count(Math.max(...o.top), Math.max(...o.inside))];
}

/**
 * A tree of places: the top level (with what must be there), then places
 * inside each, level by level. Each finished batch is reported, so the list
 * fills in as it goes. Places come back with ids and parents, not yet saved.
 */
export async function generatePlaceTree(args: {
  settings: Settings;
  world: World;
  options: PlaceOptions;
  signal?: AbortSignal;
  onBatch: (places: Location[], doing: string) => void;
}): Promise<Location[]> {
  const { settings, options: o, signal } = args;
  const base = withFeel(args.world);
  const made: Location[] = [];
  const asWorld = (): World => ({ ...base, locations: [...base.locations, ...made] });
  const top = Math.max(1, Math.min(10, Math.max(between(o.top), o.include.length)));
  const direction = [
    o.include.length ? `Must include: ${o.include.join("; ")}.` : "",
    o.biomes.length ? `Lands to cover: ${o.biomes.join(", ")}.` : "",
    "A mix of settled places (cities, towns, strongholds) and wild or dangerous ones.",
  ]
    .filter(Boolean)
    .join(" ");
  args.onBatch([], "the lands of the world");
  const drafted = (await generateLocations({ settings, world: asWorld(), direction: [direction, o.layout.trim() ? `The map: ${o.layout.trim()}` : ""].filter(Boolean).join(" "), count: top, signal })).map((d): Location => ({ id: newId(), name: d.name, description: d.description, interior: d.interior, population: d.population, threat: d.threat, density: d.density, restricted: d.restricted }));
  args.onBatch([], "the world map");
  // Lands already in the world stay where they are on the map; the new ones go around them.
  const first = await arrangeOnMap({ settings, world: base, places: drafted, around: base.locations.filter((l) => !l.parentId), note: o.layout, signal });
  made.push(...first);
  args.onBatch(first, "");
  let level = first;
  // Each level's places are filled in several at a time (see lib/pool).
  for (let d = 2; d <= o.depth && !signal?.aborted; d++) {
    const next: Location[] = [];
    const doing = new Set<string>();
    await inParallel(
      level,
      AT_ONCE,
      async (parent) => {
        doing.add(parent.name);
        args.onBatch([], [...doing].join(", "));
        try {
          const kids = await placesInside({ settings, world: asWorld(), parent, count: between(o.inside), signal });
          made.push(...kids);
          next.push(...kids);
          args.onBatch(kids, "");
        } finally {
          doing.delete(parent.name);
        }
      },
      signal,
    );
    level = next;
  }
  return made;
}

/** Places inside one place (also used to redo one place's inside). */
export async function placesInside(args: { settings: Settings; world: World; parent: Location; count: number; direction?: string; avoid?: string[]; signal?: AbortSignal }): Promise<Location[]> {
  const drafts = await generateLocations({
    settings: args.settings,
    world: args.world,
    parentId: args.parent.id,
    direction: args.direction ?? "",
    count: Math.max(1, args.count),
    avoid: args.avoid,
    signal: args.signal,
  });
  const kids = drafts.map((d): Location => ({ id: newId(), name: d.name, description: d.description, interior: d.interior, population: d.population, threat: d.threat, density: d.density, restricted: d.restricted, parentId: args.parent.id as ID }));
  const around = args.world.locations.filter((l) => l.parentId === args.parent.id);
  return arrangeOnMap({ settings: args.settings, world: args.world, parent: args.parent, places: kids, around, signal: args.signal });
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

export const ITEM_CATEGORIES: { label: string; kind?: ItemKind; raw?: boolean; ask: string }[] = [
  { label: "Weapons", kind: "weapon", ask: "weapons" },
  { label: "Armor & clothing", kind: "armor", ask: "armor and the clothing people here wear" },
  { label: "Consumables", kind: "consumable", ask: "potions, food, drink, remedies and other things that get used up" },
  { label: "Trinkets & jewelry", kind: "misc", ask: "trinkets, jewelry and charms" },
  { label: "Tools", kind: "misc", ask: "tools and gear for work and travel" },
  { label: "Materials", raw: true, ask: "raw materials to craft with: wood, ore, hides, herbs, cloth" },
  { label: "Quest items", kind: "quest", ask: "story items: relics, keys, documents, things worth a journey" },
];

export const RARITY_MIX = {
  mundane: { label: "Mundane", ask: "almost all common, a few uncommon" },
  mixed: { label: "Mixed", ask: "mostly common and uncommon, a few rare, at most one very rare" },
  magical: { label: "Magical", ask: "mostly uncommon and rare, a few very rare" },
} as const;
export type RarityMix = keyof typeof RARITY_MIX;

/** n split as evenly as possible into k parts, the first parts getting the rest. */
export const splitCount = (n: number, k: number) => Array.from({ length: k }, (_, i) => Math.floor(n / k) + (i < n % k ? 1 : 0));

/** Items for a world, spread over categories, each batch reported as it comes. */
export async function generateItemSet(args: {
  settings: Settings;
  world: World;
  categories: string[];
  mix: RarityMix;
  /** Every item exactly this rarity (instead of the mix). */
  rarity?: Rarity;
  /** How many in each category. */
  count: number;
  existingNames: string[];
  signal?: AbortSignal;
  onBatch: (items: (ItemDraft & { category: string })[], doing: string) => void;
}) {
  const cats = args.categories.length ? args.categories : ITEM_CATEGORIES.slice(0, 3).map((c) => c.label);
  const counts = cats.map(() => args.count);
  const names = [...args.existingNames];
  for (const [i, label] of cats.entries()) {
    if (args.signal?.aborted || !counts[i]) continue;
    const cat = ITEM_CATEGORIES.find((c) => c.label === label);
    args.onBatch([], label);
    await generateItems({
      settings: args.settings,
      world: withFeel(args.world),
      direction: `${cat?.ask ?? label}${cat?.raw ? "." : " that belong in this world."}${args.rarity ? "" : ` Rarity: ${RARITY_MIX[args.mix].ask}.`}`,
      rarity: args.rarity,
      count: counts[i],
      kind: cat?.kind,
      raw: cat?.raw,
      existingNames: names,
      signal: args.signal,
      onBatch: (got) => {
        names.push(...got.map((g) => g.name));
        args.onBatch(got.map((g) => ({ ...g, category: label })), "");
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------

export const ROLES = ["Merchants", "Innkeepers", "Guards", "Nobles", "Scholars", "Priests", "Criminals", "Crafters", "Common folk", "Villains", "Possible companions"];

// ---------------------------------------------------------------------------
// Map layout
// ---------------------------------------------------------------------------

/**
 * Puts a level's places on its map grid like a real map: from the layout note
 * (the world map only) and from what each place is. 0,0 is the middle; the
 * model answers like a chart (north up) and y is flipped for the grid. On failure the places are left to the automatic spiral.
 */
/** The free square nearest to `want`, searching outward ring by ring. */
function freeSquare(want: { x: number; y: number }, used: Set<string>): { x: number; y: number } {
  for (let ring = 0; ring < 50; ring++) {
    for (let dx = -ring; dx <= ring; dx++) {
      for (let dy = -ring; dy <= ring; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const spot = { x: want.x + dx, y: want.y + dy };
        if (!used.has(`${spot.x},${spot.y}`)) return spot;
      }
    }
  }
  return want;
}

export async function arrangeOnMap(args: {
  settings: Settings;
  world: World;
  parent?: Location;
  places: Location[];
  /** Places already on this map, which stay where they are. */
  around?: Location[];
  note?: string;
  signal?: AbortSignal;
}): Promise<Location[]> {
  const { places } = args;
  const fixed = (args.around ?? []).filter((p) => p.map);
  if (places.length < 2 && !fixed.length) return places;
  const r = Math.max(2, Math.ceil(Math.sqrt(places.length + fixed.length)));
  // Chart squares (north up) the places already there take.
  const taken = fixed.map((p) => ({ name: p.name, x: p.map!.x, y: -p.map!.y }));
  try {
    const res = await completeJSON<{ places: { name: string; x: number; y: number }[] }>({
      profile: args.settings.chatModel,
      signal: args.signal,
      schemaName: "map_layout",
      maxTokens: 40 * places.length + 120,
      temperature: 0.5,
      schema: {
        type: "object",
        properties: {
          places: {
            type: "array",
            minItems: places.length,
            maxItems: places.length,
            items: {
              type: "object",
              properties: { name: { type: "string", enum: places.map((p) => p.name) }, x: { type: "integer", minimum: -r, maximum: r }, y: { type: "integer", minimum: -r, maximum: r } },
              required: ["name", "x", "y"],
            },
          },
        },
        required: ["places"],
      },
      messages: [
        {
          role: "system",
          content: `You lay out places on a square-grid map${args.parent ? ` of ${args.parent.name}` : " of a world"}, like a mapmaker. Give each place a square: x from ${-r} (far west) to ${r} (far east), y from ${-r} (far south) to ${r} (far north), like a chart with north at the top; 0,0 is the middle.
- Every place gets its own square. Leave some empty squares between them so the map breathes; don't put them all in a line.
- Places that belong together sit near each other; the most important or central place nearer the middle; wild, remote or dangerous places toward the edges; coasts and seas on one side together, mountains together.
${taken.length ? `- These places are already on the map and stay put; their squares are taken, so put the new places around them where they fit: ${taken.map((t) => `${t.name} at ${t.x},${t.y}`).join("; ")}.` : ""}
${args.note?.trim() ? `- Follow the user's layout: ${args.note.trim()}` : ""}`,
        },
        {
          role: "user",
          content: `## ${args.parent ? `Inside ${args.parent.name}: ${args.parent.description}` : `World: ${args.world.name}\n${args.world.description}`}\n\n## Places\n${places.map((p) => `- ${p.name}: ${p.description}`).join("\n")}`,
        },
      ],
    });
    // The grid's y grows downward (south), the chart's upward.
    const cell = new Map((res.places ?? []).map((p) => [p.name, { x: Math.round(p.x), y: -Math.round(p.y) }]));
    // Two places on one square: the later one moves to the nearest free square.
    const used = new Set(fixed.map((p) => `${p.map!.x},${p.map!.y}`));
    return places.map((p) => {
      const want = cell.get(p.name);
      if (!want) return p;
      const spot = freeSquare(want, used);
      used.add(`${spot.x},${spot.y}`);
      return { ...p, map: spot };
    });
  } catch (err) {
    if (args.signal?.aborted) throw err;
    return places;
  }
}
