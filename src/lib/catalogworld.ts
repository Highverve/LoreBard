import type { ID, Quest, World } from "../types";

/** What belongs to worlds: made for some of them, or for any. */
interface Shared {
  worldIds: ID[];
}

/** Items or creatures of a world, those for any world with them. "none": what no world has, so nothing goes missing. */
export function sharedIn<T extends Shared>(all: T[], world: string, worlds: Record<ID, World>): T[] {
  const homeless = (x: T) => (x.worldIds.length ? !x.worldIds.some((id) => worlds[id]) : !Object.keys(worlds).length);
  return all.filter((x) => (world === "none" ? homeless(x) : !x.worldIds.length || x.worldIds.includes(world)));
}

export const questsIn = (all: Quest[], world: string, worlds: Record<ID, World>) => all.filter((q) => (world === "none" ? !worlds[q.worldId] : q.worldId === world));
