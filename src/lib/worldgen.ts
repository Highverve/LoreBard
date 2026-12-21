/**
 * The world generator's own passes: the world itself (names, pitch, lore in
 * sections) from a feel, and a whole tree of places, level by level. Later
 * steps reuse the per-tab generators, steered by `feelLine`.
 */
import type { ID, Location, Settings, World, WorldFeel } from "../types";
import { completeJSON } from "./llm";
import { generateLocations } from "./generate";
import { newId } from "./defaults";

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

function feelPrompt(f: WorldFeel, nsfw: boolean, avoid: string[] = []) {
  return `${feelLine(f)}${f.premise.trim() ? `\nThe idea: ${f.premise.trim()}` : ""}${nsfw ? "\nMature themes are allowed where they fit." : ""}${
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
      { role: "user", content: feelPrompt(feel, settings.allowNsfw, avoid) },
    ],
  });
  const lore = Object.fromEntries(LORE_PARTS.map((p) => [p.key, res.lore?.[p.key]?.trim() ?? ""])) as Record<LorePart, string>;
  return { names: (res.names ?? []).map((n) => n.trim()).filter(Boolean).slice(0, 3), description: res.description?.trim() ?? "", lore };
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
      { role: "user", content: `${feelPrompt(feel, settings.allowNsfw, avoid)}\n\n## The rest of the world\n${others}\n\n## Before (write something different)\n${lp ? draft.lore[lp.key] : draft.description}` },
    ],
  });
  return res.text?.trim() ?? "";
}

/** The lore sections as one text for the world's Lore field. */
export const loreText = (lore: Record<LorePart, string>) =>
  LORE_PARTS.filter((p) => lore[p.key]?.trim())
    .map((p) => `## ${p.title}\n${lore[p.key].trim()}`)
    .join("\n\n");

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
}

export const blankPlaces = (): PlaceOptions => ({ top: [4, 6], depth: 2, inside: [2, 3], include: [], biomes: [] });

const between = ([a, b]: [number, number]) => a + Math.floor(Math.random() * (Math.max(a, b) - a + 1));

/** About how many generation calls (one per place that gets places inside, plus the top level). */
export function placeCalls(o: PlaceOptions): number {
  const avgTop = (o.top[0] + o.top[1]) / 2;
  const avgIn = (o.inside[0] + o.inside[1]) / 2;
  let calls = 1;
  let level = avgTop;
  for (let d = 2; d <= o.depth; d++) {
    calls += level;
    level *= avgIn;
  }
  return Math.round(calls);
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
  const first = (await generateLocations({ settings, world: asWorld(), direction, count: top, signal })).map((d): Location => ({ id: newId(), name: d.name, description: d.description }));
  made.push(...first);
  args.onBatch(first, "");
  let level = first;
  for (let d = 2; d <= o.depth && !signal?.aborted; d++) {
    const next: Location[] = [];
    for (const parent of level) {
      if (signal?.aborted) break;
      args.onBatch([], parent.name);
      const kids = await placesInside({ settings, world: asWorld(), parent, count: between(o.inside), signal });
      made.push(...kids);
      next.push(...kids);
      args.onBatch(kids, "");
    }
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
  return drafts.map((d) => ({ id: newId(), name: d.name, description: d.description, parentId: args.parent.id as ID }));
}
