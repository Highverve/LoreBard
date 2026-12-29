import type { ID, Quest, World } from "../types";
import { useStore } from "../store";

/** What belongs to worlds: made for some of them, or for any. */
interface Shared {
  worldIds: ID[];
}

/** Items or creatures of a world, those for any world with them. "none": what no world has, so nothing goes missing. */
export function sharedIn<T extends Shared>(all: T[], world: string, worlds: Record<ID, World>): T[] {
  const homeless = (x: T) => (x.worldIds.length ? !x.worldIds.some((id) => worlds[id]) : !Object.keys(worlds).length);
  return all.filter((x) => (world === "none" ? homeless(x) : !x.worldIds.length || x.worldIds.includes(world)));
}

export const firstWorld = (worlds: Record<ID, World>): ID | "none" => Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name))[0]?.id ?? "none";

/** The world the Items or Quests tab shows: the one picked in the side panel, else the home of what is being opened, else the first. */
export function useCatalogWorld(kind: "items" | "quests"): ID | "none" {
  return useStore((s) => {
    if (s.view.kind !== kind) return "none";
    const { world, editingId } = s.view;
    if (world && (world === "none" || s.worlds[world])) return world;
    const opened = !editingId ? undefined : kind === "items" ? s.items[editingId]?.worldIds.find((id) => s.worlds[id]) : s.quests[editingId]?.worldId;
    return opened && s.worlds[opened] ? opened : firstWorld(s.worlds);
  });
}

export const questsIn = (all: Quest[], world: string, worlds: Record<ID, World>) => all.filter((q) => (world === "none" ? !worlds[q.worldId] : q.worldId === world));
