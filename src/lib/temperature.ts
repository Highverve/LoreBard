/**
 * Temperatures. Everything is kept and worked out in °C; what's shown is that
 * number on a scale: °F, °C, or a world's own, given by where water freezes
 * and boils on it and what is written after the number.
 */
import type { TempScale, World } from "../types";

export const FAHRENHEIT: TempScale = { suffix: "°F", freezing: 32, boiling: 212 };
export const CELSIUS: TempScale = { suffix: "°C", freezing: 0, boiling: 100 };

/** Degrees of the scale in one °C. Never 0, or nothing could be converted back. */
const perC = (s: TempScale) => (s.boiling - s.freezing || 1) / 100;

export const toScale = (c: number, s: TempScale) => s.freezing + c * perC(s);
export const fromScale = (n: number, s: TempScale) => (n - s.freezing) / perC(s);
/** The same for a difference in temperature ("10 degrees warmer"). */
export const spanToScale = (c: number, s: TempScale) => c * perC(s);
export const spanFromScale = (n: number, s: TempScale) => n / perC(s);

/** Rounded for showing, without a "-0". */
export const tidy = (n: number, digits = 1) => Number(n.toFixed(digits)) + 0;

/** "64°F", "18°C", "12.5°T". On a scale with big degrees, a decimal keeps nearby temperatures apart. */
export const degrees = (c: number, s: TempScale) => `${tidy(toScale(c, s), Math.abs(perC(s)) <= 0.5 ? 1 : 0)}${s.suffix}`;

/** "Water freezes at 0°T and boils at 50°T", for a world with a scale of its own; nothing for °F and °C. */
export const scaleNote = (world: Pick<World, "temperature"> | undefined) => (world?.temperature ? `Water freezes at ${degrees(0, world.temperature)} and boils at ${degrees(100, world.temperature)}` : "");

/** The scale a world's temperatures are shown on: its own, or the one from Settings. */
export const scaleOf = (world: Pick<World, "temperature"> | undefined, setting: "F" | "C"): TempScale => world?.temperature ?? (setting === "C" ? CELSIUS : FAHRENHEIT);
