import { useEffect, useRef, type RefObject } from "react";
import { useStore } from "../store";
import { dragWidths, fitWidths, PANEL_WIDTH, type PanelWidths, type Side } from "../lib/panels";

/** Where the widths stand while they're dragged: the story isn't drawn again by React for every pixel. */
const show = (el: HTMLElement | null, w: PanelWidths) => {
  el?.style.setProperty("--panel-left", `${w.left}px`);
  el?.style.setProperty("--panel-right", `${w.right}px`);
};

/** Puts the panels' widths on the element around them, within what the window has room for. */
export function usePanelWidths(frame: RefObject<HTMLElement | null>, on: boolean) {
  const saved = useStore((s) => s.settings.panels);
  useEffect(() => {
    if (!on) return;
    const fit = () => show(frame.current, fitWidths(saved, window.innerWidth));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [frame, on, saved]);
}

const save = (w: PanelWidths) => useStore.getState().setSettings({ panels: { ...useStore.getState().settings.panels, ...w } });

/** Between a panel and the story: drag it to make the panel wider or narrower. With Shift, both. */
export function PanelHandle({ side, frame }: { side: Side; frame: RefObject<HTMLElement | null> }) {
  const drag = useRef<{ x: number; from: PanelWidths; now: PanelWidths } | null>(null);
  const current = () => fitWidths(useStore.getState().settings.panels, window.innerWidth);
  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (d && d.now !== d.from) save(d.now);
  };
  const step = (by: number, together: boolean) => {
    const from = current();
    save(dragWidths(from, side, from[side] + by, together, window.innerWidth));
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={side === "left" ? "Left panel width" : "Right panel width"}
      tabIndex={0}
      title="Drag to resize. Shift: both panels. Double-click: reset"
      className="group flex w-3 shrink-0 cursor-col-resize touch-none items-center justify-center outline-none"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        // No text gets selected on the way.
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const from = current();
        drag.current = { x: e.clientX, from, now: from };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || e.clientX === d.x && d.now === d.from) return;
        const by = side === "left" ? e.clientX - d.x : d.x - e.clientX;
        d.now = dragWidths(d.from, side, d.from[side] + by, e.shiftKey, window.innerWidth);
        show(frame.current, d.now);
      }}
      onPointerUp={end}
      onLostPointerCapture={end}
      onDoubleClick={(e) => save(e.shiftKey ? { left: PANEL_WIDTH, right: PANEL_WIDTH } : { ...current(), [side]: PANEL_WIDTH })}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        step((e.key === "ArrowRight") === (side === "left") ? 16 : -16, e.shiftKey);
      }}
    >
      <span className="h-12 w-1 rounded-full bg-white/10 transition group-hover:h-20 group-hover:bg-ember/70 group-focus-visible:bg-ember/70 group-active:h-20 group-active:bg-ember" />
    </div>
  );
}
