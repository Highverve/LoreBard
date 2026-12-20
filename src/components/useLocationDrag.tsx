import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { GripVertical } from "lucide-react";
import type { ID, Location } from "../types";

/** Where a dragged place lands: just before or after another place, or inside it. */
export interface Drop {
  target: ID;
  where: "before" | "after" | "inside";
}

interface DragState {
  id: ID;
  x: number;
  y: number;
  drop: Drop | null;
}

/** Everything inside a place, and the place itself (it can't be dropped into any of them). */
function subtree(locations: Location[], id: ID): Set<ID> {
  const out = new Set<ID>([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const l of locations)
      if (l.parentId && out.has(l.parentId) && !out.has(l.id)) {
        out.add(l.id);
        grew = true;
      }
  }
  return out;
}

/**
 * Drag-and-drop for the world editor's location list, from a handle on each
 * row. The top and bottom edges of a row put the place before or after it;
 * the middle puts it inside. Hovering over the middle of a closed place opens
 * it; the list scrolls near its edges; Escape cancels.
 */
export function useLocationDrag(locations: Location[], open: Set<ID>, onDrop: (id: ID, drop: Drop) => void, onOpen: (id: ID) => void) {
  const [state, setState] = useState<DragState | null>(null);
  const rows = useRef(new Map<ID, HTMLElement>());
  const listRef = useRef<HTMLDivElement>(null);
  const live = useRef<DragState | null>(null);
  const latest = useRef({ locations, open, onDrop, onOpen });
  latest.current = { locations, open, onDrop, onOpen };

  const rowRef = useCallback(
    (id: ID) => (el: HTMLElement | null) => {
      if (el) rows.current.set(id, el);
      else rows.current.delete(id);
    },
    [],
  );

  const dropAt = (id: ID, y: number): Drop | null => {
    const blocked = subtree(latest.current.locations, id);
    let best: { drop: Drop; dist: number } | null = null;
    for (const [rowId, el] of rows.current) {
      if (blocked.has(rowId) || !el.isConnected) continue;
      const r = el.getBoundingClientRect();
      if (y >= r.top && y <= r.bottom) {
        const f = (y - r.top) / r.height;
        return { target: rowId, where: f < 0.28 ? "before" : f > 0.72 ? "after" : "inside" };
      }
      const dist = y < r.top ? r.top - y : y - r.bottom;
      if (!best || dist < best.dist) best = { drop: { target: rowId, where: y < r.top ? "before" : "after" }, dist };
    }
    return best && best.dist < 40 ? best.drop : null;
  };

  const start = (e: ReactPointerEvent, id: ID) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const s = { id, x: e.clientX, y: e.clientY, drop: null };
    live.current = s;
    setState(s);
  };

  useEffect(() => {
    if (!state) return;
    const id = state.id;
    let hover: { target: ID; since: number } | null = null;
    const move = (e: PointerEvent) => {
      const drop = dropAt(id, e.clientY);
      // Lingering over the middle of a closed place opens it, so you can drop among what's inside.
      if (drop?.where === "inside" && !latest.current.open.has(drop.target) && latest.current.locations.some((l) => l.parentId === drop.target)) {
        if (hover?.target !== drop.target) hover = { target: drop.target, since: performance.now() };
        else if (performance.now() - hover.since > 700) latest.current.onOpen(drop.target);
      } else hover = null;
      live.current = { id, x: e.clientX, y: e.clientY, drop };
      setState(live.current);
    };
    const end = (commit: boolean) => {
      const s = live.current;
      live.current = null;
      setState(null);
      if (commit && s?.drop) latest.current.onDrop(s.id, s.drop);
    };
    const up = () => end(true);
    const key = (e: KeyboardEvent) => e.key === "Escape" && end(false);
    // Scroll the list while the pointer is near its top or bottom edge.
    let frame = 0;
    const scroll = () => {
      const box = listRef.current?.parentElement;
      const s = live.current;
      if (box && s) {
        const r = box.getBoundingClientRect();
        const edge = 60;
        if (s.y < r.top + edge) box.scrollTop -= Math.ceil((r.top + edge - s.y) / 4);
        else if (s.y > r.bottom - edge) box.scrollTop += Math.ceil((s.y - (r.bottom - edge)) / 4);
      }
      frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(scroll);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key);
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    // Re-subscribe only when a new drag starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.id]);

  const dragged = state && locations.find((l) => l.id === state.id);
  const ghost: ReactNode = state && dragged && (
    <div
      className="pointer-events-none fixed z-50 flex items-center gap-2 rounded-lg border border-ember/40 bg-ink-850/95 px-3 py-1.5 text-sm text-parchment shadow-2xl"
      style={{ left: state.x + 12, top: state.y - 14 }}
    >
      <GripVertical size={14} className="text-ember" />
      {dragged.name}
      {state.drop && (
        <span className="text-xs text-muted">
          {state.drop.where === "inside" ? "into" : state.drop.where} {locations.find((l) => l.id === state.drop!.target)?.name}
        </span>
      )}
    </div>
  );

  return { state, start, rowRef, listRef, ghost };
}
