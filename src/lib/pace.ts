/**
 * Time estimates for generating things. Each kind of thing remembers how many
 * tokens one usually takes (learned as they're made, kept between runs); the
 * estimate is that times how many are left, over the model's current speed.
 * Pictures are timed in seconds instead, since most of their time is drawing.
 */
import { create } from "zustand";
import { useModelStatus } from "./status";

export type TextKind = "world" | "place" | "item" | "characterIdea" | "character" | "creatureIdea" | "creature" | "questIdea" | "quest";
export type PictureTimeKind = "pictureWorld" | "picturePlace" | "pictureCharacter" | "pictureCreature" | "pictureItem";

/** Starting guesses, replaced as real runs are measured. */
const TOKENS: Record<TextKind, number> = {
  world: 900,
  place: 220,
  item: 170,
  characterIdea: 90,
  character: 800,
  creatureIdea: 90,
  creature: 500,
  questIdea: 150,
  quest: 750,
};
const SECONDS: Record<PictureTimeKind, number> = {
  pictureWorld: 30,
  picturePlace: 30,
  pictureCharacter: 30,
  pictureCreature: 20,
  pictureItem: 12,
};
/** Tokens a second when nothing has been measured yet. */
const DEFAULT_RATE = 25;
const KEY = "lorebard.pace";

interface PaceState {
  tokens: Partial<Record<TextKind, number>>;
  seconds: Partial<Record<PictureTimeKind, number>>;
  /** Tokens a second over whole generation calls (waiting for the prompt included). */
  rate?: number;
}

const load = (): PaceState => {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { tokens: {}, seconds: {}, ...JSON.parse(raw) };
  } catch {
    /* fall back to the guesses */
  }
  return { tokens: {}, seconds: {} };
};

export const usePace = create<PaceState>(load);
const save = () => {
  const { tokens, seconds, rate } = usePace.getState();
  try {
    localStorage.setItem(KEY, JSON.stringify({ tokens, seconds, rate }));
  } catch {
    /* estimates only */
  }
};

/** Recent runs count most, so a change of model or settings shows up soon. */
const blend = (old: number | undefined, now: number) => (old === undefined ? now : old * 0.6 + now * 0.4);

// ---- Counting tokens (fed by llm.ts) ----
let produced = 0;
/** Called by the model client with the tokens each reply produced. */
export const countTokens = (n: number) => {
  produced += n;
};

/**
 * Runs `fn`, which makes `count()` things of a kind, and learns how many tokens
 * one took and how fast they came. Calls that make nothing teach nothing.
 */
export async function measured<T>(kind: TextKind, fn: () => Promise<T>, count: (result: T) => number = () => 1): Promise<T> {
  const before = produced;
  const started = performance.now();
  const result = await fn();
  const n = count(result);
  const tokens = produced - before;
  const secs = (performance.now() - started) / 1000;
  if (n > 0 && tokens > 0) {
    const s = usePace.getState();
    usePace.setState({ tokens: { ...s.tokens, [kind]: blend(s.tokens[kind], tokens / n) }, rate: secs > 1 ? blend(s.rate, tokens / secs) : s.rate });
    save();
  }
  return result;
}

/** Like `measured`, for things made over several calls (each reports its own count). */
export function tally(kind: TextKind) {
  const before = produced;
  const started = performance.now();
  return (made: number) => {
    const tokens = produced - before;
    const secs = (performance.now() - started) / 1000;
    if (made <= 0 || tokens <= 0) return;
    const s = usePace.getState();
    usePace.setState({ tokens: { ...s.tokens, [kind]: blend(s.tokens[kind], tokens / made) }, rate: secs > 1 ? blend(s.rate, tokens / secs) : s.rate });
    save();
  };
}

/** Learns how long one picture of a kind took. */
export function timedPicture(kind: PictureTimeKind, secs: number) {
  if (secs <= 0) return;
  const s = usePace.getState();
  usePace.setState({ seconds: { ...s.seconds, [kind]: blend(s.seconds[kind], secs) } });
  save();
}

// ---- Estimating ----

/**
 * Tokens a second right now: the slower of the last streamed reply and the
 * measured generation rate, since a slowdown (the model spilling out of video
 * memory) shows in either.
 */
function currentRate(rate: number | undefined, speed: number | undefined) {
  const known = [rate, speed].filter((x): x is number => !!x && x > 0);
  return known.length ? Math.min(...known) : DEFAULT_RATE;
}

export const tokensFor = (s: PaceState, kind: TextKind) => s.tokens[kind] ?? TOKENS[kind];
export const pictureSeconds = (s: PaceState, kind: PictureTimeKind) => s.seconds[kind] ?? SECONDS[kind];

/** Seconds to make `count` things of each kind. Re-renders as speed and averages change. */
export function useEstimate(parts: [TextKind, number][]): number {
  const pace = usePace();
  const speed = useModelStatus((s) => s.speed);
  const rate = currentRate(pace.rate, speed);
  return parts.reduce((n, [kind, count]) => n + (count * tokensFor(pace, kind)) / rate, 0);
}

/** The same, outside React (for "… left" in busy lines). */
export function estimate(parts: [TextKind, number][]): number {
  const pace = usePace.getState();
  const rate = currentRate(pace.rate, useModelStatus.getState().speed);
  return parts.reduce((n, [kind, count]) => n + (count * tokensFor(pace, kind)) / rate, 0);
}

/** Seconds for pictures, by kind and count. */
export function usePictureEstimate(parts: [PictureTimeKind, number][]): number {
  const pace = usePace();
  return parts.reduce((n, [kind, count]) => n + count * pictureSeconds(pace, kind), 0);
}
export function pictureEstimate(parts: [PictureTimeKind, number][]): number {
  const pace = usePace.getState();
  return parts.reduce((n, [kind, count]) => n + count * pictureSeconds(pace, kind), 0);
}

/** "about 40 seconds", "about 3 minutes", "about 1 hour 10 minutes". */
export function duration(secs: number): string {
  if (secs < 50) return `about ${Math.max(5, Math.round(secs / 5) * 5)} seconds`;
  const mins = Math.round(secs / 60);
  if (mins < 60) return `about ${Math.max(1, mins)} minute${mins <= 1 ? "" : "s"}`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `about ${h} hour${h === 1 ? "" : "s"}${m ? ` ${m} minute${m === 1 ? "" : "s"}` : ""}`;
}

/** "about 2–5 minutes" for a range, or one figure when they round the same. */
export function durationRange(low: number, high: number): string {
  const a = duration(low);
  const b = duration(high);
  if (a === b) return a;
  const unit = (s: string) => s.replace(/^about [\d ]+/, "");
  if (high < 3600 && unit(a).replace(/s$/, "") === unit(b).replace(/s$/, "")) return `about ${a.match(/\d+/)![0]}–${b.slice(6)}`;
  return `${a} to ${b.slice(6)}`;
}

/** A short "· about 2 minutes left" for busy lines. */
export const left = (secs: number) => (secs > 0 ? ` · ${duration(secs)} left` : "");
