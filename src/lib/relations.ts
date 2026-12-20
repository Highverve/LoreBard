/**
 * Relationships: how each character feels about you and about the other
 * characters, from -100 (nemesis) to 100 (devoted). Scores live in the chat's
 * events like HP does, so deleting or swiping a message undoes its changes.
 * The crowd has none.
 */
import type { Character, ID } from "../types";
import type { States } from "./mechanics";

/** Stands for the player when they aren't playing a character (a persona). */
export const PLAYER = "player";

/** A change at least this big gets its own card in the chat; smaller ones are a chip. */
export const BIG_CHANGE = 6;
/** The most one message can move a score. */
export const MAX_STEP = 30;

export interface Tier {
  label: string;
  /** Lowest score in this tier. */
  from: number;
  color: string;
  mood: "hate" | "dislike" | "neutral" | "like" | "love";
}

export const TIERS: Tier[] = [
  { label: "Nemesis", from: -100, color: "#f43f5e", mood: "hate" },
  { label: "Adversary", from: -60, color: "#fb7185", mood: "hate" },
  { label: "Unfriendly", from: -20, color: "#fdba74", mood: "dislike" },
  { label: "Neutral", from: -5, color: "#a8a29e", mood: "neutral" },
  { label: "Friendly", from: 6, color: "#86efac", mood: "like" },
  { label: "Friend", from: 21, color: "#4ade80", mood: "love" },
  { label: "Devoted", from: 61, color: "#f472b6", mood: "love" },
];

export const tierOf = (score: number): Tier => [...TIERS].reverse().find((t) => score >= t.from) ?? TIERS[0];

/** A character's relationship sensitivity (see Character.sensitivity). */
export const DEFAULT_SENSITIVITY = 0.5;
export const sensitivityOf = (c: { sensitivity?: number }) => c.sensitivity ?? DEFAULT_SENSITIVITY;

/** Words for a sensitivity value, for the editor. */
export const sensitivityWord = (s: number) =>
  s === 0 ? "unmoved" : s < 0.35 ? "thick-skinned" : s < 0.75 ? "even-tempered" : s < 1.25 ? "open-hearted" : s < 1.75 ? "sensitive" : "very touchy";

export const clampScore = (n: number) => Math.max(-100, Math.min(100, Math.round(n)));

/** How `from` feels about `to` right now (0 when they've never had cause to feel anything). */
export const scoreOf = (states: States, from: ID, to: ID) => states[from]?.relations?.[to] ?? 0;

/**
 * A character's feelings, as lines for their prompt: about the player first,
 * then the others present. Neutral ones are left out except for the player.
 */
export function feelingsLines(states: States, speaker: Character, others: { id: ID; name: string }[]): string[] {
  return others
    .map((o, i) => ({ o, s: scoreOf(states, speaker.id, o.id), first: i === 0 }))
    .filter(({ s, first }) => first || tierOf(s).label !== "Neutral")
    .map(({ o, s }) => `- ${o.name}: ${tierOf(s).label} (${s > 0 ? "+" : ""}${s} on a scale from -100 to 100)`);
}
