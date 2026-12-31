import type { PointerEvent as ReactPointerEvent } from "react";
import { create } from "zustand";
import type { PanelLayout } from "../types";
import { useStore } from "../store";
import { closeWindow, keepInside, layoutOf, moveSection, PANEL_WIDTH, putWindow, resizeRect, windowAt, windowRect, wouldMove, type Rect, type Side, type Size } from "../lib/panels";

/** Where what's dragged would land: in a panel before a section (or at its end), or over the story. */
type Target = { side: Side; before: string | null } | "story" | null;

interface PanelDrag {
  /** Dragged out of a panel: what, and where the pointer is. */
  drag: { key: string; title: string; x: number; y: number } | null;
  target: Target;
  /** A window while it's moved or resized. */
  live: { key: string; rect: Rect } | null;
}
export const usePanelDrag = create<PanelDrag>(() => ({ drag: null, target: null, live: null }));

const saved = () => useStore.getState().settings.panels;
export const currentLayout = () => layoutOf(saved()?.layout);
export const saveLayout = (layout: PanelLayout) => useStore.getState().setSettings({ panels: { ...saved(), layout } });

const story = () => document.querySelector<HTMLElement>("[data-story-windows]")?.getBoundingClientRect();
const within = (r: DOMRect | undefined, x: number, y: number) => !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

const panelUnder = (x: number) => [...document.querySelectorAll<HTMLElement>("[data-panel]")].find((el) => x >= el.getBoundingClientRect().left && x <= el.getBoundingClientRect().right);

function targetAt(key: string, x: number, y: number): Target {
  const panel = panelUnder(x);
  if (!panel) return within(story(), x, y) ? "story" : null;
  const box = panel.getBoundingClientRect();
  let before: string | null = null;
  for (const el of panel.querySelectorAll<HTMLElement>("[data-section]")) {
    const r = el.getBoundingClientRect();
    // Of one that's partly scrolled away, the part you see counts.
    const top = Math.max(r.top, box.top);
    const bottom = Math.min(r.bottom, box.bottom);
    if (el.dataset.section !== key && bottom > top && y < (top + bottom) / 2) {
      before = el.dataset.section!;
      break;
    }
    if (el.dataset.section !== key && r.top >= box.bottom) {
      before = el.dataset.section!;
      break;
    }
  }
  return { side: panel.dataset.panel as Side, before };
}

/** Follows the pointer from here until it's let go. Escape, or losing the pointer, takes it back. */
function follow(e: ReactPointerEvent, on: { move: (x: number, y: number) => void; drop: () => void; end: () => void; cursor: string }) {
  const start = { x: e.clientX, y: e.clientY };
  let at = start;
  let moving = false;
  let frame = 0;
  // Near a panel's top or bottom, it scrolls along.
  const scroll = () => {
    const panel = panelUnder(at.x);
    const r = panel?.getBoundingClientRect();
    const by = !r ? 0 : at.y < r.top + 36 ? at.y - r.top - 36 : at.y > r.bottom - 36 ? at.y - r.bottom + 36 : 0;
    if (panel && by && on.cursor === "grabbing") {
      panel.scrollTop += Math.max(-14, Math.min(14, by / 3));
      on.move(at.x, at.y);
    }
    frame = requestAnimationFrame(scroll);
  };
  const move = (ev: PointerEvent) => {
    at = { x: ev.clientX, y: ev.clientY };
    if (!moving) {
      // A click with a slightly unsteady hand is still a click.
      if (Math.hypot(at.x - start.x, at.y - start.y) < 6) return;
      moving = true;
      document.body.style.cursor = on.cursor;
      document.body.style.userSelect = "none";
      frame = requestAnimationFrame(scroll);
    }
    on.move(at.x, at.y);
  };
  const stop = (drop: boolean) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("blur", cancel);
    window.removeEventListener("keydown", key, true);
    cancelAnimationFrame(frame);
    if (!moving) return;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    // Letting go over the header it was picked up by isn't a click on it.
    const swallow = (ev: Event) => (ev.stopPropagation(), ev.preventDefault());
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", swallow, true), 0);
    if (drop) on.drop();
    on.end();
  };
  const up = () => stop(true);
  const cancel = () => stop(false);
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape" || !moving) return;
    ev.stopPropagation();
    cancel();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("blur", cancel);
  window.addEventListener("keydown", key, true);
}

/** Only the main button. A finger on a header scrolls the panel. */
const starts = (e: ReactPointerEvent) => e.button === 0 && e.pointerType !== "touch";
const end = () => usePanelDrag.setState({ drag: null, target: null, live: null });

/** Where a section let go over the story opens: under the pointer, held by its header. */
export const landing = (x: number, y: number, area: { left: number; top: number } & Size): Rect => keepInside({ left: x - area.left - 60, top: y - area.top - 18, width: PANEL_WIDTH }, area);

/** Takes a section (or a card) out of a panel, by its header. */
export function dragSection(e: ReactPointerEvent, key: string, title: string) {
  if (!starts(e)) return;
  const card = key.startsWith("card:");
  follow(e, {
    cursor: "grabbing",
    move: (x, y) => {
      const t = targetAt(key, x, y);
      // Cards have no place of their own in a panel. And no line where nothing would change.
      const idle = t && t !== "story" && (card || !wouldMove(currentLayout(), key, t.side, t.before));
      usePanelDrag.setState({ drag: { key, title, x, y }, target: idle ? null : t });
    },
    drop: () => {
      const { drag, target } = usePanelDrag.getState();
      const area = story();
      if (!drag || !target) return;
      if (target !== "story") saveLayout(moveSection(currentLayout(), key, target.side, target.before));
      else if (area) saveLayout(putWindow(currentLayout(), windowAt(key, landing(drag.x, drag.y, area), area)));
    },
    end,
  });
}

/** Opens a section over the story without dragging it. */
export function popOut(key: string) {
  const area = story();
  if (!area) return;
  // Each a little further down than the last.
  const n = currentLayout().windows.length % 6;
  saveLayout(putWindow(currentLayout(), windowAt(key, { left: 16 + n * 28, top: 84 + n * 34, width: PANEL_WIDTH }, area)));
}

export const putBack = (key: string) => saveLayout(closeWindow(currentLayout(), key));

/** Puts a window over the others. */
export function raise(key: string) {
  const l = currentLayout();
  const w = l.windows.find((x) => x.key === key);
  if (w && l.windows[l.windows.length - 1] !== w) saveLayout(putWindow(l, w));
}

export function foldWindow(key: string) {
  const l = currentLayout();
  saveLayout({ ...l, windows: l.windows.map((w) => (w.key === key ? { ...w, folded: !w.folded } : w)) });
}

/** Moves a window by its header, or into a panel. */
export function dragWindow(e: ReactPointerEvent, key: string) {
  const area = story();
  const w = currentLayout().windows.find((x) => x.key === key);
  if (!starts(e) || !area || !w) return;
  const from = windowRect(w, area);
  const x0 = e.clientX;
  const y0 = e.clientY;
  follow(e, {
    cursor: "grabbing",
    move: (x, y) => {
      const t = targetAt(key, x, y);
      usePanelDrag.setState({ live: { key, rect: keepInside({ ...from, left: from.left + x - x0, top: from.top + y - y0 }, area) }, target: t === "story" ? null : t });
    },
    drop: () => {
      const { live, target } = usePanelDrag.getState();
      if (target && target !== "story") return saveLayout(moveSection(currentLayout(), key, target.side, target.before));
      if (live) saveLayout(putWindow(currentLayout(), windowAt(key, live.rect, area, w.folded)));
    },
    end,
  });
}

/** Resizes a window by an edge or a corner. */
export function sizeWindow(e: ReactPointerEvent, key: string, edges: string, tall: number) {
  const area = story();
  const w = currentLayout().windows.find((x) => x.key === key);
  if (!starts(e) || !area || !w) return;
  e.preventDefault();
  const from = windowRect(w, area);
  const x0 = e.clientX;
  const y0 = e.clientY;
  follow(e, {
    cursor: edges === "s" ? "ns-resize" : edges === "se" ? "nwse-resize" : edges === "sw" ? "nesw-resize" : "ew-resize",
    move: (x, y) => usePanelDrag.setState({ live: { key, rect: resizeRect(from, tall, edges, x - x0, y - y0, area) } }),
    drop: () => {
      const { live } = usePanelDrag.getState();
      if (live) saveLayout(putWindow(currentLayout(), windowAt(key, live.rect, area, w.folded)));
    },
    end,
  });
}

/** Lets a window be as high as what's in it again. */
export function fitWindow(key: string) {
  const l = currentLayout();
  saveLayout({ ...l, windows: l.windows.map((w) => (w.key === key ? { ...w, height: undefined } : w)) });
}
