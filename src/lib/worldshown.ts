/** Which world each tab shows. The tabs share one world list, so a world picked in one stays picked in the others. */
import { useRef } from "react";
import type { Character, Chat, CatalogItem, ID, Monster, Quest, World } from "../types";
import { useStore, type View } from "../store";
import type { ChatHead } from "./chatinfo";
import { DEFAULTS } from "./audio";

/** Every world, on the tabs that can show them all. */
export const ALL = "";
/** What belongs to no world. */
export const NONE = "none";

/** What a tab shows: a world's id, or ALL, NONE or DEFAULTS where it has those. */
export type Shown = ID;

interface Shelves {
  view: View;
  /** The world last picked in any tab. */
  world: ID | null;
  /** Home's filter. */
  homeWorld: Shown;
  worlds: Record<ID, World>;
  characters: Record<ID, Character>;
  monsters: Record<ID, Monster>;
  items: Record<ID, CatalogItem>;
  quests: Record<ID, Quest>;
}

export const worldsByName = (worlds: Record<ID, World>) => Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));

/** The home of what a tab was asked to open. */
function opened(s: Shelves): Shown | undefined {
  const v = s.view;
  const real = (ids: (ID | undefined)[] | undefined) => ids?.find((id) => id && s.worlds[id]);
  if (v.kind === "items" && v.editingId) return real(s.items[v.editingId]?.worldIds);
  if (v.kind === "quests" && v.editingId) return real([s.quests[v.editingId]?.worldId]);
  if (v.kind !== "characters") return undefined;
  const who = v.editingId ? s.characters[v.editingId] : undefined;
  if (who) return real(who.homes?.map((h) => h.worldId)) ?? NONE;
  return v.creatureId ? real(s.monsters[v.creatureId]?.worldIds) : undefined;
}

/** What the open tab shows: what was picked for it, else the home of what it opens, else the world last picked, else the first. */
export function worldShown(s: Shelves): Shown {
  const v = s.view;
  const known = (id: string | null | undefined) => (id && s.worlds[id] ? id : undefined);
  if (v.kind === "chat") return s.homeWorld === NONE ? NONE : (known(s.homeWorld) ?? ALL);
  if (v.kind === "library") return known(v.world) ?? ALL;
  if (v.kind === "worlds") return known(v.editingId) ?? ALL;
  const asked = "worldId" in v ? v.worldId : "world" in v ? v.world : undefined;
  if (asked === NONE && (v.kind === "items" || v.kind === "quests" || v.kind === "characters")) return NONE;
  if (asked === DEFAULTS && v.kind === "audio") return DEFAULTS;
  return known(asked) ?? opened(s) ?? known(s.world) ?? worldsByName(s.worlds)[0]?.id ?? (v.kind === "audio" ? DEFAULTS : NONE);
}

/** The view as this kind of page last had it: a page on its way out keeps showing what it did. */
export function useOwnView<K extends View["kind"]>(kind: K): Extract<View, { kind: K }> {
  const view = useStore((s) => s.view);
  const own = useRef({ kind } as Extract<View, { kind: K }>);
  if (view.kind === kind) own.current = view as Extract<View, { kind: K }>;
  return own.current;
}

/** What this kind of page shows, also on its way out. */
export function useWorldShown(kind: View["kind"]): Shown {
  const now = useStore((s) => (s.view.kind === kind ? worldShown(s) : null));
  const held = useRef<Shown>(NONE);
  if (now !== null) held.current = now;
  return held.current;
}

/** Adventures of a world, of none, or all of them. */
export const adventuresIn = <T extends ChatHead | Chat>(all: T[], shown: Shown, worlds: Record<ID, World>): T[] =>
  shown === ALL ? all : all.filter((c) => (shown === NONE ? !c.worldId || !worlds[c.worldId] : c.worldId === shown));
