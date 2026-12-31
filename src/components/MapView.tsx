import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Layers, Locate, Lock, MapPin, Minus, Plus, Users } from "lucide-react";
import type { ID, Location, MapCell, Road } from "../types";
import { useImage } from "../lib/images";
import { CELL, layout } from "../lib/map";

const MIN = 0.3;
const MAX = 2.5;
/** The parchment texture repeats every this many pixels at 100% zoom. */
const PAPER = 640;
const INK = "rgba(74, 50, 26, 0.85)";

type View = { x: number; y: number; s: number };

/**
 * One map level on parchment: drag to scroll, wheel to zoom. In "view" mode a
 * click picks a place, and a double-click or its badge opens its own map; in "edit" mode
 * places are dragged to new squares; in "roads" mode clicks pick places to join.
 */
export function MapView({
  places,
  roads = [],
  mode = "view",
  marker,
  markerInside,
  selected,
  inside,
  locked,
  note,
  onPick,
  onOpen,
  onMove,
  scale = 1,
  empty = "No places on this map yet.",
}: {
  places: Location[];
  roads?: Road[];
  mode?: "view" | "edit" | "roads";
  /** The place where the group is (or, with markerInside, the place it is somewhere inside of). */
  marker?: ID;
  markerInside?: boolean;
  selected?: ID;
  /** How many places are inside each place, for the badge that says it has a map of its own. */
  inside?: (id: ID) => number;
  /** Which places are restricted. */
  locked?: (id: ID) => boolean;
  /** Something to say about a place while the pointer is on it (how far it is). */
  note?: (id: ID) => string;
  onPick?: (id: ID) => void;
  onOpen?: (id: ID) => void;
  onMove?: (id: ID, to: MapCell) => void;
  /** Zoom to start at. */
  scale?: number;
  empty?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<ID | undefined>();
  const hovered = note ? places.find((l) => l.id === over) : undefined;
  const cells = useMemo(() => layout(places), [places]);
  const [view, setView] = useState<View>({ x: 0, y: 0, s: scale });
  const [drag, setDrag] = useState<{ id: ID; x: number; y: number } | null>(null);
  const press = useRef<{
    sx: number;
    sy: number;
    view: View;
    id?: ID;
    /** Pressed on the badge that says how many places are inside. */
    peek?: boolean;
    /** Where the pointer grabbed the place, from its top-left corner. */
    grab?: { x: number; y: number };
    moved: boolean;
  } | null>(null);
  const clickTimer = useRef<number>(0);
  const lastClick = useRef<{ id: ID; at: number } | null>(null);

  // Start centred on the group's place, or on the middle of everything.
  const centre = (s = view.s) => {
    const el = box.current;
    if (!el) return;
    const focus = (marker && cells.get(marker)) || middle([...cells.values()]);
    setView({ s, x: el.clientWidth / 2 - (focus.x + 0.5) * CELL * s, y: el.clientHeight / 2 - (focus.y + 0.5) * CELL * s });
  };
  useLayoutEffect(() => centre(scale), []); // eslint-disable-line react-hooks/exhaustive-deps
  // What's in the middle stays there when the map gets bigger or smaller.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let was = { w: el.clientWidth, h: el.clientHeight };
    const watch = new ResizeObserver(() => {
      const x = (el.clientWidth - was.w) / 2;
      const y = (el.clientHeight - was.h) / 2;
      was = { w: el.clientWidth, h: el.clientHeight };
      if (x || y) setView((v) => ({ ...v, x: v.x + x, y: v.y + y }));
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // Follow the group when it moves on this map.
  const followed = useRef(marker);
  useEffect(() => {
    if (followed.current === marker) return;
    followed.current = marker;
    if (marker) centre();
  }, [marker]); // eslint-disable-line react-hooks/exhaustive-deps

  // Wheel zoom around the pointer. A native listener, because React's wheel events can't stop the page scrolling.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      setView((v) => zoomAt(v, mx, my, v.s * Math.exp(-e.deltaY * 0.0015)));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  const toMap = (clientX: number, clientY: number) => {
    const r = box.current!.getBoundingClientRect();
    return { x: (clientX - r.left - view.x) / view.s, y: (clientY - r.top - view.y) / view.s };
  };

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("[data-map-control]")) return;
    const id = (e.target as HTMLElement).closest<HTMLElement>("[data-place]")?.dataset.place;
    const cell = id ? cells.get(id) : undefined;
    const at = toMap(e.clientX, e.clientY);
    press.current = {
      sx: e.clientX,
      sy: e.clientY,
      view,
      id,
      peek: !!(e.target as HTMLElement).closest("[data-inside]"),
      grab: cell && { x: at.x - cell.x * CELL, y: at.y - cell.y * CELL },
      moved: false,
    };
    box.current!.setPointerCapture(e.pointerId);
  };

  const move = (e: React.PointerEvent) => {
    const p = press.current;
    if (!p) return;
    const dx = e.clientX - p.sx;
    const dy = e.clientY - p.sy;
    if (!p.moved && Math.hypot(dx, dy) < 5) return;
    p.moved = true;
    if (mode === "edit" && p.id && p.grab) {
      const at = toMap(e.clientX, e.clientY);
      setDrag({ id: p.id, x: at.x - p.grab.x, y: at.y - p.grab.y });
    } else {
      setView({ ...p.view, x: p.view.x + dx, y: p.view.y + dy });
    }
  };

  const up = (e: React.PointerEvent) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    if (p.moved && mode === "edit" && p.id && p.grab) {
      // Drop on the square the place's middle is over. Worked out from where the button was let go,
      // not from the drag state, which may not have caught up with a quick drag yet.
      const at = toMap(e.clientX, e.clientY);
      const to = { x: Math.floor((at.x - p.grab.x + CELL / 2) / CELL), y: Math.floor((at.y - p.grab.y + CELL / 2) / CELL) };
      setDrag(null);
      const from = cells.get(p.id);
      if (from && (from.x !== to.x || from.y !== to.y)) onMove?.(p.id, to);
      return;
    }
    if (p.moved || !p.id) return;
    const id = p.id;
    if (p.peek && onOpen && mode !== "roads") return onOpen(id);
    // A second click on the same place soon after is a double-click: open its map. (Worked out here,
    // because with the pointer captured the browser's own dblclick lands on the map, not the place.)
    const now = Date.now();
    const double = lastClick.current?.id === id && now - lastClick.current.at < 350;
    lastClick.current = double ? null : { id, at: now };
    if (double && onOpen && mode !== "roads") {
      window.clearTimeout(clickTimer.current);
      return onOpen(id);
    }
    if (mode !== "view" || !onOpen) return onPick?.(id);
    // In view mode, wait a moment before picking, in case this is the first click of a double-click.
    window.clearTimeout(clickTimer.current);
    clickTimer.current = window.setTimeout(() => onPick?.(id), 300);
  };

  const zoomBy = (f: number) => {
    const el = box.current!;
    setView((v) => zoomAt(v, el.clientWidth / 2, el.clientHeight / 2, v.s * f));
  };

  const dropCell = drag && { x: Math.floor((drag.x + CELL / 2) / CELL), y: Math.floor((drag.y + CELL / 2) / CELL) };
  const grid = CELL * view.s;

  return (
    <div
      ref={box}
      className={`relative size-full touch-none overflow-hidden select-none ${drag ? "cursor-grabbing" : mode === "edit" ? "cursor-default" : "cursor-grab"}`}
      style={{
        backgroundColor: "#d8c39a",
        backgroundImage: `linear-gradient(to right, rgba(74,50,26,0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(74,50,26,0.16) 1px, transparent 1px), url(/map/parchment.webp)`,
        backgroundSize: `${grid}px ${grid}px, ${grid}px ${grid}px, ${PAPER * view.s}px ${PAPER * view.s}px`,
        backgroundPosition: `${view.x}px ${view.y}px, ${view.x}px ${view.y}px, ${view.x}px ${view.y}px`,
      }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerOver={(e) => note && setOver((e.target as HTMLElement).closest<HTMLElement>("[data-place]")?.dataset.place)}
      onPointerLeave={() => setOver(undefined)}
      onPointerCancel={() => ((press.current = null), setDrag(null))}
    >
      <div className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}>
        <RoadLayer roads={roads} cells={cells} />
        {dropCell && (
          <div
            className="absolute rounded-xl border-2 border-dashed"
            style={{ borderColor: INK, left: dropCell.x * CELL + 4, top: dropCell.y * CELL + 4, width: CELL - 8, height: CELL - 8 }}
          />
        )}
        {places.map((l) => {
          const c = cells.get(l.id)!;
          const dragging = drag?.id === l.id;
          return (
            <PlaceTile
              key={l.id}
              place={l}
              x={dragging ? drag.x : c.x * CELL}
              y={dragging ? drag.y : c.y * CELL}
              lifted={dragging}
              here={marker === l.id ? (markerInside ? "inside" : "at") : undefined}
              selected={selected === l.id}
              inside={inside?.(l.id) ?? 0}
              locked={!!locked?.(l.id)}
              grabbable={mode === "edit"}
            />
          );
        })}
      </div>

      {places.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4 text-center font-display text-sm" style={{ color: INK }}>
          {empty}
        </div>
      )}

      {/* Soft edges, so the paper doesn't end abruptly against the dark app. */}
      <div className="pointer-events-none absolute inset-0 shadow-[inset_0_0_40px_rgba(40,25,10,0.55)]" />

      {hovered && (
        <div className="pointer-events-none absolute bottom-2 left-2 max-w-[75%] truncate rounded-lg bg-ink-950/85 px-2.5 py-1 text-xs text-parchment shadow ring-1 ring-black/30">
          {hovered.name} <span className="text-muted">· {note!(hovered.id)}</span>
        </div>
      )}

      <div data-map-control className="absolute right-2 bottom-2 flex flex-col gap-1">
        <MapButton title="Zoom in" onClick={() => zoomBy(1.25)}>
          <Plus size={14} />
        </MapButton>
        <MapButton title="Zoom out" onClick={() => zoomBy(0.8)}>
          <Minus size={14} />
        </MapButton>
        <MapButton title={marker ? "Back to the group" : "Back to the middle"} onClick={() => centre()}>
          <Locate size={14} />
        </MapButton>
      </div>
    </div>
  );
}

function MapButton({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      title={title}
      onClick={onClick}
      className="flex size-7 items-center justify-center rounded-lg bg-ink-950/75 text-parchment shadow ring-1 ring-black/30 hover:bg-ink-950/90"
    >
      {children}
    </button>
  );
}

function PlaceTile({
  place,
  x,
  y,
  lifted,
  here,
  selected,
  inside,
  locked,
  grabbable,
}: {
  place: Location;
  x: number;
  y: number;
  lifted: boolean;
  here?: "at" | "inside";
  selected: boolean;
  inside: number;
  locked: boolean;
  grabbable: boolean;
}) {
  const url = useImage(place.image);
  // A stop on the way is small, between the places proper.
  const pad = place.between ? 20 : 6;
  const ring = selected ? "ring-[3px] ring-arcane" : here === "at" ? "ring-[3px] ring-ember" : here === "inside" ? "ring-2 ring-ember/60" : "";
  return (
    <div
      data-place={place.id}
      title={place.description ? `${place.name}\n${place.description}` : place.name}
      className={`absolute ${grabbable ? "cursor-grab" : "cursor-pointer"} ${lifted ? "z-20 scale-105 opacity-90 drop-shadow-2xl" : "z-10"} transition-transform`}
      style={{ left: x + pad, top: y + pad, width: CELL - pad * 2, height: CELL - pad * 2 }}
    >
      {url ? (
        <div className={`relative size-full overflow-hidden rounded-xl shadow-[0_2px_8px_rgba(40,25,10,0.5)] ${ring}`}>
          <img src={url} alt="" draggable={false} className="size-full object-cover" />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-1.5 pt-5 pb-1">
            <div className="line-clamp-2 text-center font-display text-[11px] leading-tight text-parchment">{place.name}</div>
          </div>
        </div>
      ) : (
        <div
          className={`flex size-full flex-col items-center justify-center gap-1 rounded-xl border-2 px-1.5 ${ring}`}
          style={{
            borderColor: INK,
            color: INK,
            // Solid paper, a shade darker than the map, so roads pass under the card rather than through it.
            background: "linear-gradient(rgba(120, 85, 45, 0.16), rgba(120, 85, 45, 0.16)), url(/map/parchment.webp) center / 320px, #d8c39a",
          }}
        >
          {!place.between && <MapPin size={20} />}
          <div className="line-clamp-2 text-center font-display text-[11px] leading-tight font-semibold">{place.name}</div>
        </div>
      )}
      {locked && (
        <span title="Restricted" className="absolute inset-0 flex items-start justify-center rounded-xl bg-ink-950/20 pt-4">
          <span className="flex size-9 items-center justify-center rounded-full bg-ink-950/85 text-ember shadow ring-1 ring-ember/50">
            <Lock size={18} />
          </span>
        </span>
      )}
      {here && (
        <span
          title={here === "at" ? "Your group is here" : "Your group is somewhere inside"}
          className={`absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full shadow ${here === "at" ? "bg-ember text-ink-950" : "border-2 border-ember bg-ink-950 text-ember"}`}
        >
          <Users size={12} />
        </span>
      )}
      {inside > 0 && (
        <span
          data-inside
          title={`${inside} place${inside === 1 ? "" : "s"} inside: click to look`}
          className="absolute -top-2 -left-2 flex h-5 items-center gap-0.5 rounded-full bg-ink-950/85 px-1.5 text-[10px] text-parchment shadow hover:bg-ink-950 hover:text-ember"
        >
          <Layers size={10} /> {inside}
        </span>
      )}
    </div>
  );
}

/** Roads as ink lines between place middles, bowed a little so they look drawn by hand. */
function RoadLayer({ roads, cells }: { roads: Road[]; cells: Map<ID, MapCell> }) {
  return (
    <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={1} height={1}>
      {roads.map((r) => {
        const a = cells.get(r.from);
        const b = cells.get(r.to);
        if (!a || !b) return null;
        const ax = (a.x + 0.5) * CELL;
        const ay = (a.y + 0.5) * CELL;
        const bx = (b.x + 0.5) * CELL;
        const by = (b.y + 0.5) * CELL;
        const len = Math.hypot(bx - ax, by - ay) || 1;
        // Bow sideways by a steady amount per road (from its id), so it doesn't wobble on every render.
        const bow = ((hash(r.id) % 100) / 100 - 0.5) * 0.35 * len;
        const cx = (ax + bx) / 2 + (-(by - ay) / len) * bow;
        const cy = (ay + by) / 2 + ((bx - ax) / len) * bow;
        const d = `M ${ax} ${ay} Q ${cx} ${cy} ${bx} ${by}`;
        return (
          <g key={r.id}>
            <path d={d} fill="none" stroke="rgba(74,50,26,0.18)" strokeWidth={12} strokeLinecap="round" />
            <path d={d} fill="none" stroke={INK} strokeWidth={3.5} strokeLinecap="round" strokeDasharray="12 7" />
          </g>
        );
      })}
    </svg>
  );
}

const hash = (s: string) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

function middle(cells: MapCell[]): MapCell {
  if (!cells.length) return { x: 0, y: 0 };
  const xs = cells.map((c) => c.x);
  const ys = cells.map((c) => c.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/** Zooms to scale `s`, keeping the point under (mx, my) where it is. */
function zoomAt(v: View, mx: number, my: number, s: number): View {
  const next = Math.min(MAX, Math.max(MIN, s));
  const f = next / v.s;
  return { s: next, x: mx - (mx - v.x) * f, y: my - (my - v.y) * f };
}
