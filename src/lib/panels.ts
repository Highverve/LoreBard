/** The two panels beside an open adventure: what stands in which, and how wide they are. */

import type { PanelLayout, PanelWindow } from "../types";

/** Everything a panel can hold. */
export type SectionKey = "map" | "you" | "inventory" | "actions" | "checks" | "group" | "characters" | "creatures" | "crowd" | "objects" | "ground" | "quests";
export type Side = "left" | "right";

export const LAYOUT: Record<Side, SectionKey[]> = {
  left: ["you", "inventory", "actions", "checks", "group", "quests"],
  right: ["map", "characters", "creatures", "objects", "ground", "crowd"],
};

/** In pixels, as the player set them. */
export type PanelWidths = Record<Side, number>;

export const PANEL_WIDTH = 320;
export const MIN_PANEL = 240;
export const MAX_PANEL = 640;
/** What the story keeps. */
export const MIN_STORY = 380;
/** Around and between the three of them. */
const GAPS = 48;

const both = (left: number, right: number): PanelWidths => ({ left: Math.round(left), right: Math.round(right) });
const within = (n: number, most: number) => Math.max(MIN_PANEL, Math.min(MAX_PANEL, most, n));

/** The widths there's room for in a window this wide. Both give way alike. */
export function fitWidths(want: Partial<PanelWidths> | undefined, windowWidth: number): PanelWidths {
  const left = within(want?.left ?? PANEL_WIDTH, MAX_PANEL);
  const right = within(want?.right ?? PANEL_WIDTH, MAX_PANEL);
  const over = left + right - Math.max(2 * MIN_PANEL, windowWidth - GAPS - MIN_STORY);
  if (over <= 0) return both(left, right);
  // What each has above the least it can be.
  const spare = left + right - 2 * MIN_PANEL;
  const share = (n: number) => n - (over * (n - MIN_PANEL)) / spare;
  return both(share(left), share(right));
}

/** One panel's edge moved, from the widths it started at. Together, the other becomes as wide. */
export function dragWidths(from: PanelWidths, side: Side, width: number, together: boolean, windowWidth: number): PanelWidths {
  const room = Math.max(2 * MIN_PANEL, windowWidth - GAPS - MIN_STORY);
  const other = side === "left" ? from.right : from.left;
  const n = within(width, together ? Math.floor(room / 2) : room - other);
  if (together) return both(n, n);
  return side === "left" ? both(n, other) : both(other, n);
}

// ---------------------------------------------------------------------------
// What stands where, as the player arranged it
// ---------------------------------------------------------------------------

/** A section, or someone's card on its own ("card:" and their id). */
export type PanelKey = SectionKey | `card:${string}`;
export const cardKey = (id: string): PanelKey => `card:${id}`;
const isCard = (key: string): key is `card:${string}` => key.startsWith("card:");

const SECTIONS = [...LAYOUT.left, ...LAYOUT.right];
const SIDES: Side[] = ["left", "right"];

/**
 * The layout, whole: every section stands in one panel, once. One that's popped
 * out keeps its place there, to go back to. The last window is on top.
 */
export function layoutOf(saved: PanelLayout | undefined): PanelLayout {
  const seen = new Set<string>();
  const once = (list: string[] | undefined) => (Array.isArray(list) ? list : []).filter((k) => SECTIONS.includes(k as SectionKey) && !seen.has(k) && seen.add(k));
  const out = { left: once(saved?.left), right: once(saved?.right) };
  // One the saved layout doesn't know yet goes where it stands by default.
  for (const side of SIDES) for (const k of LAYOUT[side]) if (!seen.has(k)) out[side].push(k);
  const windows = (saved?.windows ?? []).filter((w, i, all) => (isCard(w.key) || SECTIONS.includes(w.key as SectionKey)) && all.findIndex((x) => x.key === w.key) === i);
  return { ...out, windows };
}

export const isOut = (l: PanelLayout, key: string) => l.windows.some((w) => w.key === key);

/** The sections shown in a panel. */
export const shownIn = (l: PanelLayout, side: Side) => l[side].filter((k) => !isOut(l, k)) as SectionKey[];

export const closeWindow = (l: PanelLayout, key: string): PanelLayout => ({ ...l, windows: l.windows.filter((w) => w.key !== key) });

/** A section put in a panel, before another one or at the end. A card goes back to where cards are listed. */
export function moveSection(l: PanelLayout, key: string, side: Side, before: string | null): PanelLayout {
  if (isCard(key)) return closeWindow(l, key);
  if (before === key) return closeWindow(l, key);
  const next = { ...closeWindow(l, key), left: l.left.filter((k) => k !== key), right: l.right.filter((k) => k !== key) };
  const at = before ? next[side].indexOf(before) : -1;
  next[side].splice(at < 0 ? next[side].length : at, 0, key);
  return next;
}

/** Whether putting it there would change what you see. */
export function wouldMove(l: PanelLayout, key: string, side: Side, before: string | null): boolean {
  const next = moveSection(l, key, side, before);
  return SIDES.some((s) => shownIn(l, s).join() !== shownIn(next, s).join());
}

/** A window put down, on top of the others. */
export const putWindow = (l: PanelLayout, w: PanelWindow): PanelLayout => ({ ...l, windows: [...l.windows.filter((x) => x.key !== w.key), w] });

export interface Size {
  width: number;
  height: number;
}
/** In pixels, within the story. No height: as high as what's in it. */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height?: number;
}

const MIN_HEIGHT = 120;
const clamp = (n: number, least: number, most: number) => Math.max(least, Math.min(most, n));

/** How far windows stay from the story's sides, so its scroll bar shows. Less where there's no room for it. */
const EDGE = 30;
const edgeOf = (area: Size) => clamp((area.width - MIN_PANEL) / 2, 0, EDGE);

/** Keeps a window inside the story, with enough of it showing to use. */
export function keepInside(r: Rect, area: Size): Rect {
  const edge = edgeOf(area);
  const width = Math.round(clamp(r.width, MIN_PANEL, Math.max(MIN_PANEL, area.width - 2 * edge)));
  const height = r.height === undefined ? undefined : Math.round(clamp(r.height, MIN_HEIGHT, Math.max(MIN_HEIGHT, area.height)));
  return {
    width,
    left: Math.round(clamp(r.left, edge, Math.max(edge, area.width - edge - width))),
    top: Math.round(clamp(r.top, 0, Math.max(0, area.height - (height ?? MIN_HEIGHT)))),
    ...(height !== undefined && { height }),
  };
}

/** Where a window stands in a story this big. It's kept as shares of the room around it, so one at the right edge stays there. */
export const windowRect = (w: PanelWindow, area: Size): Rect => {
  const { width } = keepInside({ left: 0, top: 0, width: w.width }, area);
  const edge = edgeOf(area);
  return keepInside({ left: edge + w.x * (area.width - 2 * edge - width), top: w.y * area.height, width, height: w.height }, area);
};

export function windowAt(key: string, rect: Rect, area: Size, folded?: boolean): PanelWindow {
  const r = keepInside(rect, area);
  const edge = edgeOf(area);
  const room = area.width - 2 * edge - r.width;
  return { key, x: room > 0 ? (r.left - edge) / room : 0, y: area.height > 0 ? r.top / area.height : 0, width: r.width, ...(r.height !== undefined && { height: r.height }), ...(folded && { folded }) };
}

/** An edge or corner pulled: "e", "w", "s" or two of them together. */
export function resizeRect(from: Rect, tall: number, edges: string, dx: number, dy: number, area: Size): Rect {
  const r = { ...from };
  const edge = edgeOf(area);
  if (edges.includes("e")) r.width = clamp(from.width + dx, MIN_PANEL, Math.max(MIN_PANEL, area.width - edge - from.left));
  if (edges.includes("w")) {
    r.width = clamp(from.width - dx, MIN_PANEL, Math.max(MIN_PANEL, from.left + from.width - edge));
    r.left = from.left + from.width - r.width;
  }
  if (edges.includes("s")) r.height = clamp(tall + dy, MIN_HEIGHT, Math.max(MIN_HEIGHT, area.height - from.top));
  return r;
}
