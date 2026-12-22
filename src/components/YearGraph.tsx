import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as Pointer } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { Calendar, ID, YearCurve, YearPoint, YearWave } from "../types";
import { segmentDays, yearDays } from "../lib/calendar";
import { WAVES, curveRange, mod, newSeed, round, sorted, yearValue } from "../lib/curves";
import { NumberField } from "./NumberField";

export interface YearLine {
  id: ID;
  name: string;
  color: string;
  dash?: string;
  curve: YearCurve;
}

/** Round numbers between two values, about four of them. */
export function niceTicks(lo: number, hi: number): number[] {
  const [a, b] = lo < hi ? [lo, hi] : [hi, lo];
  const raw = (b - a) / 4 || 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let n = Math.ceil(a / step) * step; n <= b + 1e-9; n += step) out.push(n);
  return out;
}

/** "Day 12 of Spring" at a point of the year. */
function dayOf(cal: Calendar, at: number): string {
  let day = Math.floor(at * yearDays(cal) + 1e-6);
  for (const s of cal.segments) {
    const len = segmentDays(s);
    if (day < len) return `Day ${day + 1} of ${s.name}`;
    day -= len;
  }
  return "";
}

const PAD = { left: 40, right: 10, top: 10, bottom: 22 };
const SAMPLES = 240;
/** How close together two points can be. */
const GAP = 0.004;

/**
 * Lines through the year that can be reshaped. The picked line shows its
 * points: drag one to move it, drag the line to raise or lower all of it,
 * double-click to add or remove one. Below are the exact numbers and the
 * shape of the line, or of the stretch after the picked point.
 */
export function YearGraph({
  cal,
  height,
  lines,
  selected,
  onSelect,
  floor,
  band,
  ghost,
  snap,
  ticks,
  readout,
  field,
  onDraft,
  onCommit,
}: {
  cal: Calendar;
  height: number;
  lines: YearLine[];
  selected: ID | null;
  onSelect?: (id: ID | null) => void;
  /** The lowest value there can be. */
  floor?: number;
  /** Shades this much above and below the picked line. */
  band?: number;
  /** A dashed line for comparison. */
  ghost?: { color: string; value: (at: number) => number };
  /** Dragged values land on multiples of this. */
  snap: number;
  ticks: (lo: number, hi: number) => { at: number; label: string }[];
  /** What to list for the day pointed at. */
  readout: (at: number) => { color: string; value: string; label: string; strong?: boolean }[];
  /** The number box for a point's value, on the scale it's shown in. */
  field: { label: string; show: (v: number) => number; read: (n: number) => number };
  onDraft: (id: ID, curve: YearCurve) => void;
  onCommit: (id: ID, curve: YearCurve) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [near, setNear] = useState<ID | null>(null);
  const [point, setPoint] = useState<{ line: ID; i: number } | null>(null);
  const drag = useRef<{ i: number | null; y: number; from: YearCurve; now?: YearCurve } | null>(null);
  // The scale holds still during a drag, or the line would run from the pointer.
  const [held, setHeld] = useState<[number, number] | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const see = () => setWidth(el.clientWidth);
    see();
    const watch = new ResizeObserver(see);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const line = lines.find((l) => l.id === selected);
  const picked = line && point?.line === line.id && point.i < line.curve.points.length ? point.i : null;

  const reach = (): [number, number] => {
    const all = lines.flatMap((l) => curveRange(l.curve));
    if (ghost) for (let i = 0; i < 24; i++) all.push(ghost.value(i / 24));
    let lo = Math.min(...all, floor ?? Infinity) - (band ?? 0);
    let hi = Math.max(...all, floor ?? -Infinity) + (band ?? 0);
    if (!Number.isFinite(lo)) [lo, hi] = [0, 10];
    const room = Math.max(hi - lo, 8) * 0.18;
    return [floor ?? lo - room, hi + room];
  };
  const [lo, hi] = held ?? reach();
  const w = Math.max(1, width - PAD.left - PAD.right);
  const h = height - PAD.top - PAD.bottom;
  const X = (at: number) => PAD.left + at * w;
  const Y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * h;
  const path = (value: (at: number) => number) =>
    Array.from({ length: SAMPLES + 1 }, (_, i) => {
      const v = value(Math.min(i / SAMPLES, 0.99999));
      return `${i ? "L" : "M"}${X(i / SAMPLES).toFixed(1)} ${Y(floor === undefined ? v : Math.max(floor, v)).toFixed(1)}`;
    }).join("");

  /** Where the pointer is, as a point of the year and a value. */
  const spot = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    // The page may be scaled while it slides in.
    const k = r.width / width || 1;
    const at = ((e.clientX - r.left) / k - PAD.left) / w;
    const v = lo + (1 - ((e.clientY - r.top) / k - PAD.top) / h) * (hi - lo);
    return { at: Math.max(0, Math.min(0.999, at)), value: fit(v), y: v };
  };
  const fit = (v: number) => {
    const s = Math.round(v / snap) * snap;
    return floor === undefined ? s : Math.max(floor, s);
  };

  /** A point moved, kept between its neighbors. */
  const move = (c: YearCurve, i: number, at: number, value: number): YearCurve => {
    const p = c.points;
    const left = i > 0 ? p[i - 1].at + GAP : 0;
    const right = i < p.length - 1 ? p[i + 1].at - GAP : 0.999;
    return { ...c, points: p.map((x, k) => (k === i ? { ...x, at: round(Math.max(left, Math.min(right, at))), value } : x)) };
  };
  const add = (at: number, value?: number) => {
    if (!line || line.curve.points.some((p) => Math.abs(p.at - at) < GAP)) return;
    const c = line.curve;
    const before = [...c.points].reverse().find((p) => p.at <= at) ?? c.points[c.points.length - 1];
    const made: YearPoint = { at: round(at), value: value ?? fit(yearValue(c, at)), ...(before?.wave && { wave: before.wave }) };
    const points = sorted([...c.points, made]);
    onCommit(line.id, { ...c, points });
    setPoint({ line: line.id, i: points.indexOf(made) });
  };
  const remove = (i: number) => {
    if (!line || line.curve.points.length < 2) return;
    onCommit(line.id, { ...line.curve, points: line.curve.points.filter((_, k) => k !== i) });
    setPoint(null);
  };
  /** Halfway along the longest stretch without a point. */
  const addMiddle = () => {
    const p = line?.curve.points ?? [];
    if (!p.length) return add(0.5, fit((lo + hi) / 2));
    const gaps = p.map((a, i) => ({ a, gap: mod(p[(i + 1) % p.length].at - a.at, 1) || 1 }));
    const widest = gaps.reduce((a, b) => (b.gap > a.gap ? b : a));
    add(mod(widest.a.at + widest.gap / 2, 1));
  };
  const reshape = (wave: YearWave) => {
    if (!line) return;
    const c = line.curve;
    const again = wave === "chaotic" && (picked === null ? c.points.every((p) => p.wave === "chaotic") : c.points[picked].wave === "chaotic");
    onCommit(line.id, {
      ...c,
      points: c.points.map((p, i) => (picked === null || i === picked ? { ...p, wave: wave === "gentle" ? undefined : wave } : p)),
      ...(wave === "chaotic" && (again || c.seed === undefined) && { seed: newSeed() }),
    });
  };

  const grab = (e: Pointer, i: number | null) => {
    if (!line || e.button !== 0) return;
    e.stopPropagation();
    svg.current!.setPointerCapture(e.pointerId);
    drag.current = { i, y: spot(e).y, from: line.curve };
    setHeld([lo, hi]);
    setHover(null);
    if (i !== null) setPoint({ line: line.id, i });
  };
  const onMove = (e: Pointer) => {
    const at = spot(e);
    const d = drag.current;
    if (!d || !line) return setHover(at.at);
    let next: YearCurve;
    if (d.i !== null) next = move(d.from, d.i, at.at, Math.min(hi, Math.max(lo, at.value)));
    else {
      const by = Math.round((at.y - d.y) / snap) * snap;
      if (!by && !d.now) return;
      next = { ...d.from, points: d.from.points.map((p) => ({ ...p, value: floor === undefined ? p.value + by : Math.max(floor, p.value + by) })) };
    }
    // A click isn't a move.
    if (!d.now && d.i !== null && next.points[d.i].value === d.from.points[d.i].value && Math.abs(next.points[d.i].at - d.from.points[d.i].at) < 0.005) return;
    d.now = next;
    onDraft(line.id, next);
  };
  const drop = () => {
    const d = drag.current;
    drag.current = null;
    setHeld(null);
    if (d?.now && line) onCommit(line.id, d.now);
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    if (!line) return;
    const p = line.curve.points[i];
    const by = { ArrowUp: [0, snap], ArrowDown: [0, -snap], ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0] }[e.key];
    if (by) {
      e.preventDefault();
      onCommit(line.id, move(line.curve, i, p.at + by[0], fit(p.value + by[1])));
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      remove(i);
    }
  };

  let day = 0;
  const year = yearDays(cal);
  const slots = cal.segments.map((s) => {
    const from = day / year;
    day += segmentDays(s);
    return { id: s.id, name: s.name, from, to: day / year };
  });
  const rows = hover === null ? [] : readout(hover);
  const waves = line && (picked === null ? [...new Set(line.curve.points.map((p) => p.wave ?? "gentle"))] : [line.curve.points[picked].wave ?? "gentle"]);

  return (
    <div>
      <div ref={box} className="relative select-none" style={{ height }}>
        {width > 0 && (
          <svg
            ref={svg}
            width={width}
            height={height}
            className="touch-none"
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
            onPointerUp={drop}
            onPointerCancel={drop}
            onDoubleClick={(e) => {
              const at = spot(e);
              add(at.at, at.value);
            }}
          >
            <rect x={PAD.left} y={PAD.top} width={w} height={h} rx={6} className="fill-white/2" onPointerDown={() => setPoint(null)} />
            {ticks(lo, hi).map((t) => (
              <g key={t.label} className="pointer-events-none">
                <line x1={PAD.left} x2={PAD.left + w} y1={Y(t.at)} y2={Y(t.at)} className="stroke-white/6" />
                <text x={PAD.left - 6} y={Y(t.at) + 3.5} textAnchor="end" className="fill-muted text-[10px] tabular-nums">
                  {t.label}
                </text>
              </g>
            ))}
            {slots.map((s, i) => {
              const room = (s.to - s.from) * w;
              return (
                <g key={s.id} className="pointer-events-none">
                  {i > 0 && <line x1={X(s.from)} x2={X(s.from)} y1={PAD.top} y2={PAD.top + h} className="stroke-white/6" />}
                  {room > 16 && (
                    <text x={X((s.from + s.to) / 2)} y={height - 7} textAnchor="middle" className="fill-muted text-[10px]">
                      {s.name.length * 5.6 < room ? s.name : s.name.slice(0, Math.max(1, Math.floor(room / 7)))}
                    </text>
                  )}
                </g>
              );
            })}
            {line && !!band && (
              <path
                className="pointer-events-none"
                d={`${path((at) => yearValue(line.curve, at) + band)}${Array.from({ length: SAMPLES + 1 }, (_, i) => `L${X(1 - i / SAMPLES).toFixed(1)} ${Y(yearValue(line.curve, Math.min(1 - i / SAMPLES, 0.99999)) - band).toFixed(1)}`).join("")}Z`}
                fill={line.color}
                opacity={0.1}
              />
            )}
            {ghost && <path className="pointer-events-none" d={path(ghost.value)} fill="none" stroke={ghost.color} strokeWidth={1.5} strokeDasharray="6 4" opacity={0.7} />}
            {/* The picked line is drawn last, over the others. */}
            {[...lines].sort((a, b) => Number(a.id === selected) - Number(b.id === selected)).map((l) => {
              const d = path((at) => yearValue(l.curve, at));
              const on = l.id === selected;
              return (
                <g key={l.id}>
                  <path className="pointer-events-none transition-opacity" d={d} fill="none" stroke={l.color} strokeWidth={on || near === l.id ? 2.5 : 2} strokeDasharray={on ? undefined : l.dash} strokeLinejoin="round" strokeLinecap="round" opacity={on || near === l.id ? 1 : line ? 0.28 : 0.85} />
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                    className={on ? "cursor-ns-resize" : "cursor-pointer"}
                    onPointerEnter={() => setNear(l.id)}
                    onPointerLeave={() => setNear(null)}
                    onPointerDown={(e) => (on ? (setPoint(null), grab(e, null)) : onSelect?.(l.id))}
                  />
                </g>
              );
            })}
            {hover !== null && <line x1={X(hover)} x2={X(hover)} y1={PAD.top} y2={PAD.top + h} className="pointer-events-none stroke-white/25" />}
            {line?.curve.points.map((p, i) => (
              <g key={i} data-point={i}>
                <circle cx={X(p.at)} cy={Y(p.value)} r={picked === i ? 6.5 : 5} fill={line.color} strokeWidth={2} className="pointer-events-none stroke-ink-950" />
                {picked === i && <circle cx={X(p.at)} cy={Y(p.value)} r={9} fill="none" className="pointer-events-none stroke-parchment/70" />}
                <circle
                  cx={X(p.at)}
                  cy={Y(p.value)}
                  r={12}
                  fill="transparent"
                  tabIndex={0}
                  role="slider"
                  aria-label={`${line.name}, ${dayOf(cal, p.at)}`}
                  aria-valuenow={field.show(p.value)}
                  className="cursor-grab outline-none active:cursor-grabbing"
                  onFocus={() => setPoint({ line: line.id, i })}
                  onPointerDown={(e) => grab(e, i)}
                  onKeyDown={(e) => onKey(e, i)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    remove(i);
                  }}
                />
              </g>
            ))}
          </svg>
        )}
        {hover !== null && rows.length > 0 && (
          <div
            className="pointer-events-none absolute top-1 z-10 w-max max-w-64 rounded-lg border border-white/10 bg-ink-950/95 px-2.5 py-2 text-xs shadow-xl"
            style={hover < 0.5 ? { left: X(hover) + 12 } : { right: width - X(hover) + 12 }}
          >
            <div className="mb-1 text-[11px] text-muted">{dayOf(cal, hover)}</div>
            {rows.map((r) => (
              <div key={r.label} className={`flex items-center gap-2 ${r.strong ? "text-parchment" : ""}`}>
                <span className="h-0.5 w-3 shrink-0 rounded" style={{ background: r.color }} />
                <b className="min-w-8 font-semibold text-parchment tabular-nums">{r.value}</b>
                <span className={r.strong ? "text-parchment" : "text-muted"}>{r.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {line ? (
        <div className="mt-1.5 flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted">
          <span className="min-w-28">{picked === null ? (lines.length > 1 ? line.name : "Whole line") : `From ${dayOf(cal, line.curve.points[picked].at)}`}</span>
          <div className="flex gap-0.5 rounded-lg bg-ink-950/60 p-0.5" role="group" aria-label="Shape">
            {WAVES.map((x) => (
              <button
                key={x.key}
                title={`${x.label}: ${x.hint}${picked === null ? "" : " (up to the next point)"}`}
                aria-label={x.label}
                aria-pressed={waves!.includes(x.key)}
                onClick={() => reshape(x.key)}
                className={`rounded-md px-1.5 py-1 transition ${waves!.includes(x.key) ? "bg-white/10 text-ember" : "text-muted hover:text-parchment"}`}
              >
                <WaveIcon wave={x.key} />
              </button>
            ))}
          </div>
          {picked !== null && (
            <label className="flex items-center gap-1.5">
              {field.label}
              <NumberField
                className="field w-18 py-1 text-center text-xs"
                value={field.show(line.curve.points[picked].value)}
                onChange={(n) => onCommit(line.id, { ...line.curve, points: line.curve.points.map((p, i) => (i === picked ? { ...p, value: field.read(n) } : p)) })}
              />
            </label>
          )}
          <button className="flex items-center gap-1 hover:text-parchment" title="Add a point in the longest gap (or double-click the graph)" onClick={addMiddle}>
            <Plus size={13} /> Point
          </button>
          {picked !== null && line.curve.points.length > 1 && (
            <button className="flex items-center gap-1 hover:text-rose-300" title="Remove this point (or double-click it)" onClick={() => remove(picked)}>
              <Trash2 size={12} /> Remove
            </button>
          )}
          {picked === null && <span className="text-muted/70">Drag a point, or the line itself. Double-click to add one.</span>}
        </div>
      ) : (
        <div className="mt-1.5 flex min-h-9 items-center text-xs text-muted/70">Pick a weather, here or above, to shape its line.</div>
      )}
    </div>
  );
}

/** A little drawing of a shape. */
function WaveIcon({ wave }: { wave: YearWave }) {
  const c: YearCurve = { seed: 5, points: [{ at: 0, value: 0, wave }, { at: 0.5, value: 1, wave }] };
  const d = Array.from({ length: 53 }, (_, i) => `${i ? "L" : "M"}${(1 + (i / 52) * 24).toFixed(1)} ${(12 - Math.max(-0.15, Math.min(1.15, yearValue(c, (i / 52) * 0.9999))) * 10).toFixed(1)}`).join("");
  return (
    <svg width="26" height="14" viewBox="0 0 26 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}
