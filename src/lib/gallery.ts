/**
 * Pictures made in the Gallery itself: how each kind is drawn, and giving one
 * to an item, a creature or a place.
 */
import type { ID, ImageKind, LibraryKind, Settings, StyleKind } from "../types";
import { generateImage } from "./comfy";
import { monsterAvoid, monsterPrompt } from "./monsters";
import { releaseImages, useStore } from "../store";

export const KIND_LABEL: Record<LibraryKind, string> = { portrait: "Portrait", icon: "Item icon", creature: "Creature", location: "Place", scene: "Scene" };

/** Kinds something in a world can show, and what to call it. */
export const GIVE: Partial<Record<LibraryKind, string>> = { icon: "an item", creature: "a creature", location: "a place" };

/** The size setting a kind goes by: a creature's picture is a portrait. */
export const sizeKind = (k: LibraryKind): ImageKind => (k === "creature" ? "portrait" : k);

/** The style a kind goes by in a world with several (see styles.ts). */
export const STYLE_OF: Record<LibraryKind, StyleKind> = { portrait: "characters", icon: "items", creature: "creatures", location: "places", scene: "scenes" };

/** What someone wrote, framed for its kind. */
function framed(kind: LibraryKind, words: string, creatureId?: ID): { prompt: string; creature?: { avoid: string } } {
  switch (kind) {
    case "portrait":
      return { prompt: `head and shoulders portrait of ${words}, looking at the viewer, plain dark background, centered face` };
    case "icon":
      return { prompt: `game item icon of ${words}, single object centered, on a plain dark background` };
    case "creature": {
      const m = creatureId ? useStore.getState().monsters[creatureId] : undefined;
      const looks = { name: m?.name ?? "", description: words, picture: words, type: m?.type ?? "Monstrosity", threat: m?.threat ?? ("standard" as const) };
      return { prompt: monsterPrompt(looks), creature: { avoid: monsterAvoid(looks) } };
    }
    case "location":
      return { prompt: `wide establishing shot, ${words}, no people` };
    case "scene":
      return { prompt: `illustration of a scene, ${words}` };
  }
}

/** Draws a described picture. `full` is the drawing at its original size, for a place's backdrop. */
export function drawForGallery(settings: Settings, kind: LibraryKind, words: string, signal?: AbortSignal, creatureId?: ID): Promise<{ image: Blob; full: Blob }> {
  return generateImage(settings, { kind: sizeKind(kind), signal, ...framed(kind, words, creatureId) });
}

/** What a kind of picture can be given to in a world ("" = any), by name. */
export function targetsFor(kind: LibraryKind, worldId: ID): { id: ID; name: string; has: boolean }[] {
  const { items, monsters, worlds } = useStore.getState();
  const here = (x: { worldIds: ID[] }) => !worldId || x.worldIds.includes(worldId);
  const w = worlds[worldId];
  const list =
    kind === "icon"
      ? Object.values(items).filter(here).map((i) => ({ id: i.id, name: i.name, has: !!i.icon }))
      : kind === "creature"
        ? Object.values(monsters).filter(here).map((m) => ({ id: m.id, name: m.name, has: !!m.image }))
        : kind === "location" && w
          ? w.locations.map((l) => ({ id: l.id, name: l.name, has: !!l.image }))
          : [];
  list.sort((a, b) => a.name.localeCompare(b.name));
  return kind === "location" && w ? [{ id: w.id, name: `${w.name} (the world)`, has: !!w.image }, ...list] : list;
}

/** Gives a picture to an item, a creature, a place or a world, in place of the one it had. */
export function givePicture(kind: LibraryKind, worldId: ID, targetId: ID, image: string, backdrop?: string) {
  const st = useStore.getState();
  if (kind === "icon") {
    const it = st.items[targetId];
    if (!it) return;
    st.saveItem({ ...it, icon: image });
    releaseImages(it.icon);
  } else if (kind === "creature") {
    const m = st.monsters[targetId];
    if (!m) return;
    st.saveMonster({ ...m, image });
    releaseImages(m.image);
  } else if (kind === "location") {
    const w = st.worlds[worldId];
    if (!w) return;
    const old = targetId === w.id ? w : w.locations.find((l) => l.id === targetId);
    st.saveWorld(targetId === w.id ? { ...w, image, backdrop } : { ...w, locations: w.locations.map((l) => (l.id === targetId ? { ...l, image, backdrop } : l)) });
    releaseImages(old?.image, old?.backdrop);
  }
}
