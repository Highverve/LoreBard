/** The two panels beside an open adventure: what stands in which, and how wide they are. */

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
