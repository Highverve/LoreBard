import { useEffect, useRef, useState } from "react";
import type { ID, World } from "../types";
import { useStore } from "../store";
import { deleteImage } from "../lib/images";
import { loreOf } from "../lib/lore";
import { paintLocation, paintWorld, placePictureFromFile } from "../lib/imagegen";
import { track, usePictureBusy } from "../lib/pictures";
import { useAutosave } from "./CharacterEditor";

/** A world's content, ignoring when it was saved. */
const sameWorld = (a: World, b: World) => JSON.stringify({ ...a, updatedAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0 });

/** A world being edited (the Worlds and Places tabs): saves itself as you go, and paints its pictures and its places'. */
export function useWorldDraft(original: World) {
  const saveWorld = useStore((s) => s.saveWorld);
  const [w, setW] = useState<World>(original);
  const { saved, cancel, flush } = useAutosave(w, saveWorld);
  // Saved from elsewhere (the world generator, an import, a picture finishing): show it, unless there are
  // edits here still to save. Otherwise the next edit here would save the old copy over it.
  useEffect(() => {
    if (saved && !sameWorld(original, w)) setW(original);
  }, [original]); // eslint-disable-line react-hooks/exhaustive-deps
  const busy = usePictureBusy();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);

  /**
   * Applies a finished picture. Painting takes a while: if the editor was
   * closed meanwhile, write it straight to the saved world instead.
   */
  const applyPicture = (locId: ID | null, pic: { image?: string; backdrop?: string }) => {
    const put = (x: World): World => {
      if (!locId) {
        if (x.image !== pic.image) deleteImage(x.image);
        if (x.backdrop !== pic.backdrop) deleteImage(x.backdrop);
        return { ...x, ...pic };
      }
      return {
        ...x,
        locations: x.locations.map((l) => {
          if (l.id !== locId) return l;
          if (l.image !== pic.image) deleteImage(l.image);
          if (l.backdrop !== pic.backdrop) deleteImage(l.backdrop);
          return { ...l, ...pic };
        }),
      };
    };
    if (mounted.current) setW(put);
    else {
      const saved = useStore.getState().worlds[w.id];
      if (saved) useStore.getState().saveWorld(put(saved));
    }
  };
  const worldText = () => [w.description, loreOf(w)].filter(Boolean).join("\n");
  const paint = (locId: ID | null) =>
    track(locId ? `place:${locId}` : `world:${w.id}`, async () => {
      const settings = useStore.getState().settings;
      const loc = locId ? w.locations.find((l) => l.id === locId) : undefined;
      const parent = loc?.parentId ? w.locations.find((l) => l.id === loc.parentId) : undefined;
      const context = [parent && `${parent.name}: ${parent.description}`, worldText()].filter(Boolean).join("\n");
      applyPicture(locId, loc ? await paintLocation(settings, loc, context, w) : await paintWorld(settings, w));
    });
  const upload = (locId: ID | null, file: File) =>
    track(locId ? `place:${locId}` : `world:${w.id}`, async () =>
      applyPicture(locId, await placePictureFromFile(useStore.getState().settings, file)),
    );

  const patch = (p: Partial<World>) => setW((x) => ({ ...x, ...p }));

  return { w, setW, patch, saved, cancel, flush, busy, applyPicture, paint, upload };
}
