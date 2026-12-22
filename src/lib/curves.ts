/**
 * Values that change through the year, as a line drawn through a few points.
 * A point is a moment of the year (0 = its first day, 1 = the first day again)
 * and a value; the stretch from each point to the next has a shape. The line
 * runs on from the last point to the first, around the turn of the year.
 */
import type { Calendar, Climate, ID, World, YearCurve, YearPoint, YearWave } from "../types";
import { calendarOf, segmentDays, yearDays } from "./calendar";

export const mod = (n: number, m: number) => ((n % m) + m) % m;

/** The shapes, in the order they're offered. */
export const WAVES: { key: YearWave; label: string; hint: string }[] = [
  { key: "gentle", label: "Gentle", hint: "Eases from one point to the next, like the seasons" },
  { key: "straight", label: "Straight", hint: "The same change every day" },
  { key: "steps", label: "Steps", hint: "Holds, then changes all at once at the next point" },
  { key: "pulses", label: "Pulses", hint: "Swings back and forth between the two points" },
  { key: "saw", label: "Saw", hint: "Builds up and drops back, three times" },
  { key: "chaotic", label: "Chaotic", hint: "Wanders around the line. Click again for another one" },
];

const ease = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * t);

/** A number from 0 to 1 that's always the same for the same two. */
function fixed(a: number, b: number): number {
  let h = Math.imul(a + 1, 2654435761) ^ Math.imul(b + 1, 1597334677);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** An uneven wobble, about -1 to 1, that's 0 at both ends of a stretch. */
function wobble(t: number, seed: number): number {
  const wave = (n: number, k: number) => Math.sin(2 * Math.PI * (n * t + fixed(seed, k)));
  return ((wave(2.3, 0) + 0.7 * wave(5.1, 1) + 0.5 * wave(9.7, 2)) / 1.6) * Math.sin(Math.PI * t);
}

/** A curve's value at a point of the year (0-1). */
export function yearValue(c: YearCurve | undefined, at: number): number {
  const p = c?.points;
  if (!p?.length) return 0;
  let i = p.length - 1;
  while (i > 0 && p[i].at > at) i--;
  if (p[i].at > at) i = p.length - 1;
  const a = p[i];
  const b = p[(i + 1) % p.length];
  const t = mod(at - a.at, 1) / (mod(b.at - a.at, 1) || 1);
  const between = (f: number) => a.value + (b.value - a.value) * f;
  switch (a.wave) {
    case "straight":
      return between(t);
    case "steps":
      return a.value;
    case "pulses":
      return between(0.5 - 0.5 * Math.cos(5 * Math.PI * t));
    case "saw":
      return between((3 * t) % 1);
    case "chaotic": {
      const values = p.map((x) => x.value);
      const span = Math.max(Math.max(...values) - Math.min(...values), 0.3 * Math.max(...values.map(Math.abs)));
      return between(ease(t)) + wobble(t, (c!.seed ?? 0) * 31 + i) * span * 0.6;
    }
    default:
      return between(ease(t));
  }
}

/** The lowest and highest a curve gets. */
export function curveRange(c: YearCurve | undefined): [number, number] {
  const all = Array.from({ length: 96 }, (_, i) => yearValue(c, i / 96)).concat(c?.points.map((p) => p.value) ?? []);
  return [Math.min(...all), Math.max(...all)];
}

export const sorted = (points: YearPoint[]) => [...points].sort((a, b) => a.at - b.at);

/** Drops points the gentle line goes through anyway, so a curve has only the ones that shape it. */
function pruned(points: YearPoint[]): YearPoint[] {
  const all = sorted(points);
  const values = all.map((p) => p.value);
  const slack = (Math.max(...values) - Math.min(...values)) * 0.03;
  let left = all;
  while (left.length > 1) {
    let best = left;
    let least = Infinity;
    for (const p of left) {
      const rest = left.filter((x) => x !== p);
      const off = Math.max(...all.map((x) => Math.abs(yearValue({ points: rest }, x.at) - x.value)));
      if (off < least) [best, least] = [rest, off];
    }
    if (least > slack + 1e-9) break;
    left = best;
  }
  return left;
}

export type Seasons = [number, number, number, number];

/** A curve from values for winter, spring, summer and autumn. `winter` = where its middle is in the year. */
export function fromSeasons(s: Seasons, winter: number, wave?: YearWave): YearCurve {
  // Steps hold a value from their point on, so each starts with its season rather than in the middle of it.
  const points = s.map((value, i) => ({ at: round(mod(winter + i / 4 - (wave === "steps" ? 1 / 8 : 0), 1)), value }));
  const plain = !wave || wave === "gentle";
  return plain ? { points: pruned(points) } : { points: sorted(points).map((p) => ({ ...p, wave })), ...(wave === "chaotic" && { seed: newSeed() }) };
}

export const round = (at: number) => (Math.round(mod(at, 1) * 1000) % 1000) / 1000;
export const newSeed = () => Math.floor(Math.random() * 1e6);

/** Where the middle of each top-level segment falls in the year, 0-1. */
export function midpoints(cal: Calendar): { id: ID; at: number }[] {
  const year = yearDays(cal);
  let day = 0;
  return cal.segments.map((s) => {
    const len = segmentDays(s);
    const at = (day + len / 2) / year;
    day += len;
    return { id: s.id, at };
  });
}

/** Climates saved as a number for each month or season: each becomes a point in the middle of it. */
export function migrateClimates(w: World): World {
  type Old = Record<ID, number>;
  const isOld = (v: unknown): v is Old => !!v && !Array.isArray((v as YearCurve).points);
  if (!w.climate?.climates.some((c) => isOld(c.temps) || Object.values(c.chances).some(isOld))) return w;
  const mids = midpoints(calendarOf(w));
  const curve = (v: Old | YearCurve): YearCurve => {
    if (!isOld(v)) return v;
    const points = mids.filter((m) => typeof v[m.id] === "number").map((m) => ({ at: round(m.at), value: v[m.id] }));
    return { points: points.length ? pruned(points) : [] };
  };
  const climates = w.climate.climates.map((c): Climate => ({ ...c, temps: curve(c.temps), chances: Object.fromEntries(Object.entries(c.chances).map(([id, v]) => [id, curve(v)])) }));
  return { ...w, climate: { ...w.climate, climates } };
}
