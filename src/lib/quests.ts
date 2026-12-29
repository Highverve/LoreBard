/**
 * Quests: templates kept per world (the Quests tab). Each has a tier, a giver
 * and a starting place, ordered steps (each a goal that may have several ways
 * through), a reward, and quests that must be finished first.
 */
import { xpRules } from "./levels";
import type { ID, Location, Quest, QuestStep, QuestTier, Rules, StepKind } from "../types";
import { newId } from "./defaults";

export interface TierInfo {
  key: QuestTier;
  label: string;
  /** One line on what this tier is for. */
  about: string;
  /** Usual number of steps. */
  steps: [number, number];
  /** Usual reward. */
  coins: number;
  text: string;
  border: string;
  bg: string;
}

export const QUEST_TIERS: TierInfo[] = [
  {
    key: "main",
    label: "Main quest",
    about: "The world's big story: several steps, the largest rewards.",
    steps: [4, 7],
    coins: 300,
    text: "text-amber-300",
    border: "border-amber-400/45",
    bg: "bg-amber-400/10",
  },
  {
    key: "side",
    label: "Side quest",
    about: "A story of its own, a few steps long.",
    steps: [2, 5],
    coins: 80,
    text: "text-sky-300",
    border: "border-sky-400/35",
    bg: "bg-sky-400/10",
  },
  {
    key: "errand",
    label: "Errand",
    about: "A small favour, one or two steps. Errands stand alone: no prerequisites.",
    steps: [1, 2],
    coins: 15,
    text: "text-teal-200",
    border: "border-teal-300/25",
    bg: "bg-teal-300/10",
  },
];

export type QuestLength = "short" | "medium" | "long";
export const QUEST_LENGTHS: { key: QuestLength; label: string }[] = [
  { key: "short", label: "Short" },
  { key: "medium", label: "Medium" },
  { key: "long", label: "Long" },
];

/** How many steps a quest of this tier and length gets. No length: the tier's usual range. */
export function stepRange(tier: QuestTier, length?: QuestLength): [number, number] {
  const [lo, hi] = tierInfo(tier).steps;
  const mid = Math.ceil((lo + hi) / 2);
  if (length === "short") return [Math.max(1, lo - 1), lo];
  if (length === "medium") return [lo, mid];
  if (length === "long") return [mid, hi + 1];
  return [lo, hi];
}

export type QuestReach = "local" | "region" | "world";
export const QUEST_REACHES: { key: QuestReach; label: string; about: string }[] = [
  { key: "local", label: "Local", about: "Steps stay near where it starts: that place, the place around it and the places beside it." },
  { key: "region", label: "Region", about: "Steps stay within the top-level place it starts in (its city, forest or coast)." },
  { key: "world", label: "Whole world", about: "Steps can go anywhere in the world." },
];

/**
 * The places a quest starting at `startId` may go, by the place tree:
 * local is the place it starts in, the one around it and everything inside
 * that; region is everything under its top-level place; world is everywhere.
 */
export function reachArea(locations: Location[], startId: ID | undefined, reach: QuestReach): Location[] {
  const start = locations.find((l) => l.id === startId);
  if (!start || reach === "world") return locations;
  const parentOf = (l: Location) => locations.find((p) => p.id === l.parentId);
  let root = start;
  if (reach === "region") while (parentOf(root)) root = parentOf(root)!;
  else root = parentOf(start) ?? start;
  const inside = (id: ID): ID[] => [id, ...locations.filter((l) => l.parentId === id).flatMap((l) => inside(l.id))];
  const ids = new Set(inside(root.id));
  return locations.filter((l) => ids.has(l.id));
}

export const tierInfo = (t?: QuestTier): TierInfo => QUEST_TIERS.find((x) => x.key === t) ?? QUEST_TIERS[1];

export interface StepKindInfo {
  key: StepKind;
  label: string;
  /** What the step points at, besides an optional place. */
  needs: ("location" | "character" | "item" | "monster")[];
}

export const STEP_KINDS: StepKindInfo[] = [
  { key: "go", label: "Go to", needs: ["location"] },
  { key: "talk", label: "Talk to", needs: ["character", "location"] },
  { key: "fetch", label: "Find / fetch", needs: ["item", "location"] },
  { key: "deliver", label: "Deliver", needs: ["item", "character"] },
  { key: "defeat", label: "Defeat", needs: ["monster", "location"] },
  { key: "discover", label: "Learn / discover", needs: ["location"] },
  { key: "other", label: "Other", needs: ["location", "character"] },
];

export const stepKind = (k?: StepKind): StepKindInfo => STEP_KINDS.find((x) => x.key === k) ?? STEP_KINDS[STEP_KINDS.length - 1];

export function blankStep(kind: StepKind = "go"): QuestStep {
  return { id: newId(), kind, goal: "", approaches: [] };
}

export function blankQuest(worldId: ID, tier: QuestTier = "side", rules?: Rules): Quest {
  const now = Date.now();
  const t = tierInfo(tier);
  return {
    id: newId(),
    worldId,
    tier,
    title: "",
    hook: "",
    notes: "",
    steps: [blankStep()],
    reward: { coins: t.coins, xp: xpRules(rules)[tier], itemIds: [] },
    requires: [],
    createdAt: now,
    updatedAt: now,
  };
}

export const questsForWorld = (all: Quest[], worldId?: ID) => (worldId ? all.filter((q) => q.worldId === worldId) : all);

/** Every quest `id` depends on, directly or through others. */
export function prerequisitesOf(quests: Record<ID, Quest>, id: ID, seen = new Set<ID>()): Set<ID> {
  for (const r of quests[id]?.requires ?? []) {
    if (seen.has(r)) continue;
    seen.add(r);
    prerequisitesOf(quests, r, seen);
  }
  return seen;
}

/**
 * Quests that `quest` may list as prerequisites: same world, not itself, not
 * an errand, and not one that already depends on it (no loops). Errands
 * themselves take none.
 */
export function possiblePrerequisites(quests: Record<ID, Quest>, quest: Quest): Quest[] {
  if (quest.tier === "errand") return [];
  return Object.values(quests).filter(
    (q) => q.worldId === quest.worldId && q.id !== quest.id && q.tier !== "errand" && !prerequisitesOf(quests, q.id).has(quest.id),
  );
}

/**
 * Groups a world's quests for showing: each quest line (by arc name) in the
 * order its parts must be done, then quests that stand alone.
 */
export function groupQuests(list: Quest[]): { arc?: string; quests: Quest[] }[] {
  const arcs = new Map<string, Quest[]>();
  const loose: Quest[] = [];
  for (const q of list) {
    const arc = q.arc?.trim();
    if (arc) arcs.set(arc, [...(arcs.get(arc) ?? []), q]);
    else loose.push(q);
  }
  const byTier = (a: Quest, b: Quest) =>
    QUEST_TIERS.findIndex((t) => t.key === a.tier) - QUEST_TIERS.findIndex((t) => t.key === b.tier) || a.title.localeCompare(b.title);
  return [
    ...[...arcs.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([arc, quests]) => ({ arc, quests: chainOrder(quests) })),
    ...(loose.length ? [{ quests: loose.sort(byTier) }] : []),
  ];
}

/** A quest line in the order it's played: prerequisites first, then by title. */
export function chainOrder(quests: Quest[]): Quest[] {
  const ids = new Set(quests.map((q) => q.id));
  const depth = new Map<ID, number>();
  const byId = new Map(quests.map((q) => [q.id, q]));
  const d = (q: Quest, path = new Set<ID>()): number => {
    if (depth.has(q.id)) return depth.get(q.id)!;
    if (path.has(q.id)) return 0;
    path.add(q.id);
    const before = q.requires.filter((r) => ids.has(r)).map((r) => d(byId.get(r)!, path));
    const n = before.length ? Math.max(...before) + 1 : 0;
    depth.set(q.id, n);
    return n;
  };
  return [...quests].sort((a, b) => d(a) - d(b) || a.createdAt - b.createdAt);
}

/** Drops a deleted quest from everything that required it. */
export function withoutPrerequisite(quests: Quest[], removed: ID): Quest[] {
  return quests.filter((q) => q.requires.includes(removed)).map((q) => ({ ...q, requires: q.requires.filter((r) => r !== removed) }));
}
