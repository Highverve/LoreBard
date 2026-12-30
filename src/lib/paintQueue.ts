/**
 * The picture queue for library pictures (portraits and item icons) and
 * catalog item icons. It lives outside any page, so it keeps going while you
 * look elsewhere; anything added while it runs joins the end.
 */
import { create } from "zustand";
import type { ID, LibraryKind } from "../types";
import { useStore } from "../store";
import { generateImage, holdGpu } from "./comfy";
import { deleteImage, saveImage } from "./images";
import { pictureInUse } from "../store";
import { makeLibraryEntry } from "./imagegen";
import { timedPicture } from "./pace";
import { styled } from "./styles";

export type Spec = {
  kind: LibraryKind;
  /** A catalog item that gets this picture as its icon. */
  itemId?: ID;
  /** A gathering spot of the world that gets this picture. */
  spotId?: ID;
  /** A bestiary monster that gets this picture as its portrait (not kept in the Gallery). */
  monsterId?: ID;
  /** For a monster: what to keep out of its picture. */
  avoid?: string;
  tags: string[];
  label: string;
  prompt: string;
  /** The library entry this is a repaint of. It goes once the new one is made, unless `keepOld`. */
  replaces?: string;
  keepOld?: boolean;
  /** What was written in the Gallery to draw it, used in place of `prompt`. */
  words?: string;
  /** The world the picture belongs to. */
  worldId?: ID;
};

/**
 * The picture queue lives outside the page, so it keeps going if you look
 * elsewhere. Anything added while it runs joins the end of the queue.
 */
export const usePaintQueue = create<{
  queue: Spec[];
  total: number;
  done: number;
  /** The picture being made now. */
  current: Spec | null;
  failed: number;
  abort: AbortController | null;
  error: string | null;
  /** The last repaint finished: the entry it was of, and the new one. */
  repainted: { from: ID; to: ID } | null;
}>(() => ({
  queue: [],
  total: 0,
  done: 0,
  current: null,
  failed: 0,
  abort: null,
  error: null,
  repainted: null,
}));

/** Adds pictures to the queue (a repaint already waiting isn't added twice) and starts it if idle. */
export function runBatch(specs: Spec[]) {
  const job = usePaintQueue.getState();
  const keyOf = (s: Spec) => s.replaces ?? (s.itemId && `item:${s.itemId}`) ?? (s.spotId && `spot:${s.spotId}`) ?? (s.monsterId && `monster:${s.monsterId}`);
  const waiting = new Set([job.current, ...job.queue].map((s) => s && keyOf(s)).filter(Boolean));
  const add = specs.filter((s) => !keyOf(s) || !waiting.has(keyOf(s)));
  if (!add.length) return;
  if (job.abort) {
    usePaintQueue.setState((j) => ({ queue: [...j.queue, ...add], total: j.total + add.length }));
    return;
  }
  usePaintQueue.setState({ queue: add, total: add.length, done: 0, failed: 0, error: null, current: null, abort: new AbortController() });
  void work();
}

/** Gives a gathering spot its picture; the one it had goes, if nothing else shows it. */
export function setSpotIcon(worldId: ID | undefined, spotId: ID, icon: string) {
  const w = worldId ? useStore.getState().worlds[worldId] : undefined;
  const old = w?.gathering?.spots?.find((s) => s.id === spotId);
  if (!w || !old) return deleteImage(icon);
  useStore.getState().saveWorld({ ...w, gathering: { ...w.gathering, spots: w.gathering!.spots!.map((s) => (s.id === spotId ? { ...s, icon } : s)) }, updatedAt: Date.now() });
  if (old.icon && !pictureInUse(old.icon)) deleteImage(old.icon);
}

async function work() {
  const abort = usePaintQueue.getState().abort!;
  const release = holdGpu();
  try {
    for (;;) {
      const [spec, ...rest] = usePaintQueue.getState().queue;
      if (!spec || abort.signal.aborted) break;
      usePaintQueue.setState({ current: spec, queue: rest });
      // Read settings each time, so a style changed mid-queue applies to what's left.
      const { settings, worlds, saveLibraryEntry, deleteLibraryEntry } = useStore.getState();
      const world = spec.worldId ? worlds[spec.worldId] : undefined;
      const started = performance.now();
      /** Learns this picture's time, for estimates (icons and portraits apart). */
      const timed = () => timedPicture(spec.kind === "icon" ? "pictureItem" : "pictureCreature", (performance.now() - started) / 1000);
      try {
        if (spec.monsterId) {
          const { image } = await generateImage(styled(settings, world, "creatures"), { kind: "portrait", prompt: spec.prompt, signal: abort.signal, creature: { avoid: spec.avoid ?? "" } });
          const ref = await saveImage(image);
          const m = useStore.getState().monsters[spec.monsterId];
          if (m) useStore.getState().saveMonster({ ...m, image: ref });
          timed();
          usePaintQueue.setState((s) => ({ done: s.done + 1 }));
          continue;
        }
        if (spec.spotId) {
          const { image } = await generateImage(styled(settings, world, "items"), { kind: "icon", prompt: spec.prompt, signal: abort.signal });
          setSpotIcon(spec.worldId, spec.spotId, await saveImage(image));
          timed();
          usePaintQueue.setState((s) => ({ done: s.done + 1 }));
          continue;
        }
        // A catalog item's icon goes on the item only (as creature portraits do); keeping every
        // draw in the Gallery too piled up old icons. The one it replaces goes if nothing else shows it.
        if (spec.itemId && !spec.replaces) {
          const { image } = await generateImage(styled(settings, world, "items"), { kind: "icon", prompt: spec.prompt, signal: abort.signal });
          const ref = await saveImage(image);
          const it = useStore.getState().items[spec.itemId];
          if (it) {
            useStore.getState().saveItem({ ...it, icon: ref });
            if (it.icon && !pictureInUse(it.icon)) deleteImage(it.icon);
          }
          timed();
          usePaintQueue.setState((s) => ({ done: s.done + 1 }));
          continue;
        }
        const entry = await makeLibraryEntry(settings, spec, abort.signal);
        saveLibraryEntry(entry);
        // What shows the old picture shows the new one: catalog items their icon, characters their portrait.
        const old = spec.replaces && useStore.getState().library[spec.replaces]?.image;
        const { items, saveItem, characters, saveCharacter } = useStore.getState();
        for (const i of Object.values(items)) if (i.id === spec.itemId || (old && i.icon === old)) saveItem({ ...i, icon: entry.image });
        if (old && spec.kind === "portrait") for (const c of Object.values(characters)) if (c.avatar === old) saveCharacter({ ...c, avatar: entry.image });
        if (spec.replaces) usePaintQueue.setState({ repainted: { from: spec.replaces, to: entry.id } });
        if (spec.replaces && !spec.keepOld) deleteLibraryEntry(spec.replaces);
        timed();
      } catch (err) {
        if (abort.signal.aborted) break;
        console.error(err);
        usePaintQueue.setState((s) => ({ failed: s.failed + 1, error: err instanceof Error ? err.message : String(err) }));
        // ComfyUI gone: stop rather than fail every remaining picture.
        if (err instanceof TypeError) break;
      }
      usePaintQueue.setState((s) => ({ done: s.done + 1 }));
    }
  } finally {
    release();
    usePaintQueue.setState({ abort: null, current: null, queue: [] });
  }
}

