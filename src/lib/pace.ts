/**
 * Time estimates for generating things. Each kind of thing remembers how many
 * tokens one usually takes (learned as they're made, kept between runs); the
 * estimate is that times how many are left, over the model's current speed.
 * Pictures are timed in seconds instead, since most of their time is drawing.
 */
import { useEffect, useState } from "react";
import { create } from "zustand";
import { readState, writeState } from "./storage";
import { useModelStatus } from "./status";
import { AT_ONCE, batchGain } from "./pool";

export type TextKind = "world" | "place" | "objects" | "item" | "recipe" | "spot" | "characterIdea" | "character" | "creatureIdea" | "creature" | "questIdea" | "quest" | "picturePrompt";
export type PictureTimeKind = "pictureWorld" | "picturePlace" | "pictureCharacter" | "pictureCreature" | "pictureItem";

/** Starting guesses, replaced as real runs are measured. */
const TOKENS: Record<TextKind, number> = {
  world: 900,
  place: 220,
  /** The objects of one place. */
  objects: 330,
  item: 170,
  recipe: 130,
  /** A gathering spot, with what it gives that is new. */
  spot: 420,
  characterIdea: 90,
  character: 800,
  creatureIdea: 90,
  creature: 500,
  questIdea: 150,
  quest: 750,
  picturePrompt: 80,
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

interface PaceState {
  tokens: Partial<Record<TextKind, number>>;
  seconds: Partial<Record<PictureTimeKind, number>>;
  /** Tokens a second over whole generation calls (waiting for the prompt included). */
  rate?: number;
  /** Tokens a second, all together, when several are written at once (prompts and waiting included). */
  batchRate?: number;
}

export const usePace = create<PaceState>(() => ({ tokens: {}, seconds: {} }));
// Kept in the data folder (state/pace.json). Learned before it loads? Those are kept over the file's.
void readState<PaceState>("pace", "lorebard.pace").then((saved) => {
  if (!saved) return;
  const now = usePace.getState();
  usePace.setState({ tokens: { ...saved.tokens, ...now.tokens }, seconds: { ...saved.seconds, ...now.seconds }, rate: now.rate ?? saved.rate, batchRate: now.batchRate ?? saved.batchRate });
});
let saving: ReturnType<typeof setTimeout> | undefined;
const save = () => {
  clearTimeout(saving);
  saving = setTimeout(() => {
    const { tokens, seconds, rate, batchRate } = usePace.getState();
    void writeState("pace", { tokens, seconds, rate, batchRate }).catch(() => {});
  }, 1000);
};

/** Recent runs count most, so a change of model or settings shows up soon. */
const blend = (old: number | undefined, now: number) => (old === undefined ? now : old * 0.6 + now * 0.4);

// ---- Counting tokens (fed by llm.ts) ----
let produced = 0;
/** Every token counted so far, all requests together. */
export const tokensSoFar = () => produced;
/** Called by the model client with the tokens each reply produced. */
export const countTokens = (n: number) => {
  produced += n;
  const now = performance.now();
  const last = samples[samples.length - 1];
  if (!last || now - last[0] >= 250) samples.push([now, produced]);
  while (samples.length > 2 && now - samples[0][0] > WINDOW) samples.shift();
};

// ---- Live speed: tokens a second over the last few seconds, all requests together ----
const WINDOW = 5000;
/** [time, tokens so far], a few a second. */
const samples: [number, number][] = [];

/** Tokens a second right now (0 when nothing has come lately). */
export function liveRate(): number {
  const now = performance.now();
  const from = samples.find((x) => now - x[0] <= WINDOW);
  if (!from || now - samples[samples.length - 1][0] > 2000) return 0;
  const secs = (now - from[0]) / 1000;
  return secs >= 1 ? (produced - from[1]) / secs : 0;
}

/** `liveRate`, read once a second while `on`. */
export function useLiveRate(on: boolean): number {
  const [rate, setRate] = useState(0);
  useEffect(() => {
    if (!on) return setRate(0);
    const t = setInterval(() => setRate(liveRate()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return rate;
}

/**
 * Runs `fn`, which makes `count()` things of a kind, and learns how many tokens
 * one took and how fast they came. Calls that make nothing teach nothing.
 * `batch`: it runs several requests at once, so only the size of each is learned, not the speed.
 */
export async function measured<T>(kind: TextKind, fn: () => Promise<T>, count: (result: T) => number = () => 1, batch = false): Promise<T> {
  const learn = tally(kind, batch);
  const result = await fn();
  learn(count(result));
  return result;
}

/**
 * Like `measured`, for things made over several calls: call the result with how
 * many were made. A batch run several at a time (`batch`) teaches the speed of
 * all of them together, kept apart from the speed of one request.
 */
export function tally(kind: TextKind, batch = false) {
  const before = produced;
  const started = performance.now();
  return (made: number) => {
    const tokens = produced - before;
    const secs = (performance.now() - started) / 1000;
    if (made <= 0 || tokens <= 0) return;
    const s = usePace.getState();
    const speed = secs > 1 ? tokens / secs : undefined;
    usePace.setState({
      tokens: { ...s.tokens, [kind]: blend(s.tokens[kind], tokens / made) },
      rate: speed && !batch ? blend(s.rate, speed) : s.rate,
      // Only a full batch shows the speed of one: the last few run fewer at once.
      batchRate: speed && batch && made >= AT_ONCE ? blend(s.batchRate, speed) : s.batchRate,
    });
    save();
  };
}

/**
 * Tokens a second over a run so far, for "… left" while it goes: call it
 * when the run starts, then the result whenever. 0 until it has run a while.
 */
export function runSpeed() {
  const before = produced;
  const started = performance.now();
  return () => {
    const secs = (performance.now() - started) / 1000;
    return secs >= 20 ? (produced - before) / secs : 0;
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

/**
 * Tokens a second for `n` written at once: the measured speed of a full batch
 * (fewer at once go slower), or a guess from one request's speed until then.
 */
function batchSpeed(s: PaceState, single: number, n: number, now = 0) {
  const full = now > 0 ? now : s.batchRate;
  if (!full) return single * batchGain(n);
  // Fewer than a full batch at once go slower, by the same share as the guess.
  return n >= AT_ONCE ? full : Math.max(single, (full * batchGain(n)) / batchGain(AT_ONCE));
}

/** Seconds to write `n` of a kind several at a time. `now`: the run's own speed so far, if known. */
function batchSecs(s: PaceState, single: number, kind: TextKind, n: number, now = 0) {
  if (n <= 0) return 0;
  return (n * tokensFor(s, kind)) / batchSpeed(s, single, n, now);
}

/** Seconds to write `n` things of a kind at once (`AT_ONCE` at a time). */
export function useBatchEstimate(kind: TextKind, n: number): number {
  const pace = usePace();
  const speed = useModelStatus((s) => s.speed);
  return batchSecs(pace, currentRate(pace.rate, speed), kind, n);
}
export function batchEstimate(kind: TextKind, n: number, now = 0): number {
  const pace = usePace.getState();
  return batchSecs(pace, currentRate(pace.rate, useModelStatus.getState().speed), kind, n, now);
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
