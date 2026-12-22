import { useState } from "react";
import { useLiveRate } from "../lib/pace";
import { RUNS, useSpeeds } from "../lib/speeds";
import { useModelStatus } from "../lib/status";

/** Where a run sits across the graph, in percent: the newest always at the right end. */
const across = (i: number, count: number) => ((RUNS - count + i + 0.5) / RUNS) * 100;

/**
 * The speed of the model's last runs as a thin line, with the speed right now
 * beside it. Pointing at a run shows that one's speed instead.
 */
export function SpeedGraph() {
  const runs = useSpeeds((s) => s.runs);
  const live = useLiveRate(useModelStatus((s) => s.working > 0));
  const [over, setOver] = useState<number | null>(null);
  const run = over === null ? undefined : runs[over];
  const top = Math.max(1, ...runs.map((r) => r.rate));
  // From the slowest run shown to the fastest, but never less than 1 apart, or tiny wobbles would look like crashes.
  const low = Math.min(top - 1, ...runs.map((r) => r.rate));
  const at = (rate: number) => (rate - low) / (top - low);
  // Red at the bottom, through orange and yellow, to green at the top.
  const color = (rate: number) => `hsl(${at(rate) * 130} 75% 55%)`;
  const up = (rate: number) => 84 - at(rate) * 70;
  const label = runs.length
    ? `Average speed of the last ${runs.length} runs, oldest first: ${runs.map((r) => r.rate).join(", ")} tokens a second`
    : "No runs measured yet";
  return (
    <div className="flex items-center gap-2 px-3 pb-1.5">
      <div role="img" aria-label={label} className="relative h-6 min-w-0 flex-1" onMouseLeave={() => setOver(null)}>
        <svg className="absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <line x1="0" x2="100" y1="88" y2="88" className="stroke-white/8" vectorEffect="non-scaling-stroke" />
          <polyline
            points={runs.map((r, i) => `${across(i, runs.length)},${up(r.rate)}`).join(" ")}
            fill="none"
            className="stroke-white/25"
            strokeWidth="1.25"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {runs.map((r, i) => (
          <span
            key={`${r.at}-${i}`}
            className={`pointer-events-none absolute -translate-1/2 rounded-full transition-[width,height] duration-100 ${over === i ? "z-1 size-2.5 ring-2 ring-white/40" : "size-1.5"}`}
            style={{ left: `${across(i, runs.length)}%`, top: `${up(r.rate)}%`, background: color(r.rate) }}
          />
        ))}
        {/* The whole column over a run counts as pointing at it. */}
        {runs.map((r, i) => (
          <span
            key={i}
            className="absolute inset-y-0"
            style={{ left: `${across(i, runs.length) - 50 / RUNS}%`, width: `${100 / RUNS}%` }}
            onMouseEnter={() => setOver(i)}
            title={`${r.model}, ${new Date(r.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`}
          />
        ))}
      </div>
      <span
        className={`w-15 shrink-0 text-right text-[11px] whitespace-nowrap tabular-nums ${run ? "" : "text-muted"}`}
        style={run && { color: color(run.rate) }}
        title="Tokens a second right now, counting everything written at once. Well under 10 while writing usually means the model spilled out of VRAM."
      >
        {(run?.rate ?? live).toFixed(run || live ? 1 : 0)} tok/s
      </span>
    </div>
  );
}
