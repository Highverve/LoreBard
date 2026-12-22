import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { GripVertical } from "lucide-react";

/**
 * Drag rows of a list into a new order by a handle. Give each row `rowRef(i)`,
 * put a `<DragHandle>` in it calling `start`, and show `<DropLine>` where
 * `lineBefore(i)` (or `lineAtEnd`) says the row would land.
 */
export function useSortable(count: number, onMove: (from: number, to: number) => void) {
  const rows = useRef<(HTMLElement | null)[]>([]);
  rows.current.length = count;
  const [drag, setDrag] = useState<{ from: number; slot: number } | null>(null);

  const start = (e: ReactPointerEvent, from: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    let slot = from;
    setDrag({ from, slot });
    const move = (ev: PointerEvent) => {
      // The gap the pointer is nearest: before row i, or after the last.
      let s = 0;
      rows.current.forEach((el, i) => {
        if (el && ev.clientY > el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2) s = i + 1;
      });
      if (s !== slot) {
        slot = s;
        setDrag({ from, slot: s });
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setDrag(null);
      const to = slot > from ? slot - 1 : slot;
      if (to !== from) onMove(from, to);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  // No line where dropping would change nothing.
  const moves = (slot: number) => !!drag && drag.slot === slot && slot !== drag.from && slot !== drag.from + 1;
  return {
    rowRef: (i: number) => (el: HTMLElement | null) => {
      rows.current[i] = el;
    },
    start,
    dragging: drag?.from ?? null,
    lineBefore: (i: number) => moves(i),
    lineAtEnd: moves(count),
  };
}

/** Move one entry of a list from one place to another. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
}

export function DragHandle({ onStart, title = "Drag to reorder" }: { onStart: (e: ReactPointerEvent) => void; title?: string }) {
  return (
    <button
      type="button"
      className="flex h-8 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted/60 hover:bg-white/5 hover:text-parchment active:cursor-grabbing"
      title={title}
      onPointerDown={onStart}
    >
      <GripVertical size={14} />
    </button>
  );
}

export function DropLine() {
  return <div className="pointer-events-none h-0.5 rounded bg-ember shadow-[0_0_8px] shadow-ember" />;
}
