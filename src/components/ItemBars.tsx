import type { Item, Rules, Ware } from "../types";
import { barLines, barsOn, valueOf } from "../lib/itembars";

export interface TileBar {
  key: string;
  color: string;
  /** 0 to 1. */
  share: number;
}

/** The bars worth showing on a tile: those that aren't full, and those that count uses. */
export const tileBars = (i: Item | Ware, rules: Rules): TileBar[] =>
  i.veiled === "all" ? [] : barsOn(i, rules).flatMap((b) => (b.use || valueOf(i, b) < b.max ? [{ key: b.key, color: b.color, share: valueOf(i, b) / b.max }] : []));

/** "Durability 24/30", one line each, for a tooltip. */
export const barText = (i: Item | Ware, rules: Rules): string => (i.veiled === "all" ? "" : barLines(i, rules).join("\n"));

/** Thin lines along the foot of an item's picture. */
export function BarStrip({ bars }: { bars?: TileBar[] }) {
  if (!bars?.length) return null;
  return (
    <span className="pointer-events-none absolute inset-x-1 bottom-1 flex flex-col gap-0.5">
      {bars.map((b) => (
        <span key={b.key} className={`h-1 overflow-hidden rounded-full bg-ink-950/90 ring-1 ${b.share ? "ring-black/60" : "ring-rose-400/80"}`}>
          <span className="block h-full rounded-full" style={{ width: `${b.share * 100}%`, background: b.color }} />
        </span>
      ))}
    </span>
  );
}
