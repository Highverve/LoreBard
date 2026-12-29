import { useMemo } from "react";
import { Clock, ImagePlus, Loader2 } from "lucide-react";
import type { Character, Chat, ID, LibraryEntry, LibraryKind, World } from "../types";
import { pictureInUse, releaseImages, useStore } from "../store";
import { deleteImage, useImage } from "../lib/images";
import { foundOf, scenesOf } from "../lib/chatinfo";
import { KIND_LABEL } from "../lib/gallery";
import { isStarter } from "../lib/library";

/** Any picture in the app: a portrait, an item, a creature, a world or place, or a moment in a chat. */
export interface PaintedPicture {
  key: string;
  image: string;
  label: string;
  /** Where it belongs: what kind of thing it is and its world, or the chat's title. */
  from: string;
  createdAt: number;
  /** The worlds it belongs to. None = shown under "All worlds" only. */
  worldIds: ID[];
  /** What shows it, and how to get there. None = only the Gallery does. */
  links: { name: string; label: string; open: () => void }[];
  remove: () => void;
  /** Its Gallery entry, when it is kept there rather than on what shows it. */
  entry?: LibraryEntry;
  /** Whether it can be drawn again from its entry. */
  repaintable?: boolean;
  square?: boolean;
}

/** Every world and place picture: the worlds' own places, and places found while playing a chat. */
export function useLocationPictures(): PaintedPicture[] {
  const worlds = useStore((s) => s.worlds);
  const chats = useStore((s) => s.chats);
  const shelf = useStore((s) => s.shelf);
  return useMemo(() => {
    const { saveWorld, updateChat, setView } = useStore.getState();
    const out: PaintedPicture[] = [];
    for (const w of Object.values(worlds)) {
      const openWorld = () => setView({ kind: "worlds", editingId: w.id });
      if (w.image)
        out.push({
          key: `world:${w.id}`,
          image: w.image,
          label: w.name,
          from: "World",
          worldIds: [w.id],
          createdAt: w.updatedAt ?? 0,
          links: [{ name: w.name, label: "Open the world", open: openWorld }],
          remove: () => {
            deleteImage(w.image);
            deleteImage(w.backdrop);
            saveWorld({ ...(useStore.getState().worlds[w.id] as World), image: undefined, backdrop: undefined });
          },
        });
      for (const l of w.locations) {
        if (!l.image) continue;
        out.push({
          key: `place:${w.id}:${l.id}`,
          image: l.image,
          label: l.name,
          from: w.name,
          worldIds: [w.id],
          createdAt: w.updatedAt ?? 0,
          links: [{ name: l.name, label: "Open the Places tab", open: () => setView({ kind: "places", worldId: w.id }) }],
          remove: () => {
            deleteImage(l.image);
            deleteImage(l.backdrop);
            const now = useStore.getState().worlds[w.id];
            if (now) saveWorld({ ...now, locations: now.locations.map((x) => (x.id === l.id ? { ...x, image: undefined, backdrop: undefined } : x)) });
          },
        });
      }
    }
    for (const l of [...Object.values(chats).flatMap(foundOf), ...Object.values(shelf).flatMap((c) => c.found)]) {
      const c = chats[l.chatId] ?? shelf[l.chatId];
      out.push({
        key: `found:${c.id}:${l.id}`,
        image: l.image,
        label: l.name,
        from: `Found in ${c.title}`,
        worldIds: c.worldId ? [c.worldId] : [],
        createdAt: c.updatedAt,
        links: [{ name: c.title, label: "Open the adventure", open: () => useStore.getState().setActiveChat(c.id) }],
        remove: () =>
          void updateChat(c.id, (x: Chat) => ({ ...x, places: (x.places ?? []).map((p) => (p.id === l.id ? { ...p, image: undefined, backdrop: undefined } : p)) })).then(() =>
            releaseImages(l.image, l.backdrop),
          ),
      });
    }
    return out.sort((a, b) => a.label.localeCompare(b.label));
  }, [worlds, chats, shelf]);
}

/** Every creature's portrait, from the Creatures page. */
export function useCreaturePictures(): PaintedPicture[] {
  const monsters = useStore((s) => s.monsters);
  const worlds = useStore((s) => s.worlds);
  return useMemo(
    () =>
      Object.values(monsters)
        .filter((m) => m.image)
        .map((m) => ({
          key: `monster:${m.id}`,
          image: m.image!,
          label: m.name || "Unnamed creature",
          from: [m.type, m.worldIds.map((id) => worlds[id]?.name).filter(Boolean).join(", ") || "Any world"].join(" · "),
          createdAt: m.updatedAt,
          worldIds: m.worldIds,
          square: true,
          links: [{ name: m.name, label: "Open the creature", open: () => useStore.getState().setView({ kind: "characters", editingId: null, page: "creatures", creatureId: m.id }) }],
          remove: () => {
            const now = useStore.getState().monsters[m.id];
            if (!now) return;
            useStore.getState().saveMonster({ ...now, image: undefined });
            // Creatures already in chats carry a copy of the portrait.
            if (!pictureInUse(m.image!)) deleteImage(m.image);
          },
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [monsters, worlds],
  );
}

/** Every catalog item's icon, from the Items tab. */
export function useItemPictures(): PaintedPicture[] {
  const items = useStore((s) => s.items);
  const worlds = useStore((s) => s.worlds);
  return useMemo(
    () =>
      Object.values(items)
        .filter((i) => i.icon)
        .map((i) => ({
          key: `item:${i.id}`,
          image: i.icon!,
          label: i.name || "Unnamed item",
          from: [i.kind, i.worldIds.map((id) => worlds[id]?.name).filter(Boolean).join(", ") || "Any world"].join(" · "),
          createdAt: i.updatedAt,
          worldIds: i.worldIds,
          square: true,
          links: [{ name: i.name, label: "Open the item", open: () => useStore.getState().setView({ kind: "items", editingId: i.id }) }],
          remove: () => {
            const now = useStore.getState().items[i.id];
            if (!now) return;
            useStore.getState().saveItem({ ...now, icon: undefined });
            // Copies in inventories may still show it.
            releaseImages(i.icon);
          },
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [items, worlds],
  );
}

/** The pictures kept in the Gallery itself, by kind. A portrait characters wear is linked to them and goes by their name. */
function useEntryPictures(): Record<LibraryKind, PaintedPicture[]> {
  const library = useStore((s) => s.library);
  const worlds = useStore((s) => s.worlds);
  const characters = useStore((s) => s.characters);
  return useMemo(() => {
    const wearers = new Map<string, Character[]>();
    for (const c of Object.values(characters)) if (c.avatar) wearers.set(c.avatar, [...(wearers.get(c.avatar) ?? []), c]);
    const out: Record<LibraryKind, PaintedPicture[]> = { portrait: [], icon: [], creature: [], location: [], scene: [] };
    for (const e of Object.values(library)) {
      const who = e.kind === "portrait" ? (wearers.get(e.image) ?? []) : [];
      const world = worlds[e.worldId ?? ""]?.name ?? "Any world";
      out[e.kind].push({
        key: `entry:${e.id}`,
        image: e.image,
        label: who.length ? who.map((c) => c.name || "Unnamed").join(", ") : e.label,
        from: `${who.length ? "character" : KIND_LABEL[e.kind].toLowerCase()} · ${world}`,
        createdAt: e.createdAt,
        worldIds: e.worldId ? [e.worldId] : [],
        links: who.map((c) => ({ name: c.name || "Unnamed", label: "Open the character", open: () => useStore.getState().setView({ kind: "characters", editingId: c.id }) })),
        entry: e,
        // Not uploads: a drawing of their name would take their place.
        repaintable: !!e.words || e.style !== undefined || isStarter(e),
        square: e.kind !== "location" && e.kind !== "scene",
        remove: () => useStore.getState().deleteLibraryEntry(e.id),
      });
    }
    return out;
  }, [library, worlds, characters]);
}

/** Every picture there is, by the Gallery's tabs. */
export function useGallery(): Record<LibraryKind, PaintedPicture[]> {
  const items = useItemPictures();
  const creatures = useCreaturePictures();
  const places = useLocationPictures();
  const scenes = useScenePictures();
  const kept = useEntryPictures();
  return useMemo(() => {
    const byName = (a: PaintedPicture, b: PaintedPicture) => a.label.localeCompare(b.label);
    const onItems = new Set(items.map((i) => i.image));
    return {
      portrait: [...kept.portrait].sort(byName),
      // An icon an item shows is listed once, as the item's.
      icon: [...items, ...kept.icon.filter((p) => !onItems.has(p.image))].sort(byName),
      creature: [...creatures, ...kept.creature].sort(byName),
      location: [...places, ...kept.location].sort(byName),
      scene: [...scenes, ...kept.scene].sort((a, b) => b.createdAt - a.createdAt),
    };
  }, [items, creatures, places, scenes, kept]);
}

/** How many pictures each world has, and in all (""). */
export function useGalleryCounts(): Record<ID, number> {
  const g = useGallery();
  return useMemo(() => {
    const n: Record<ID, number> = { "": 0 };
    for (const p of Object.values(g).flat()) {
      n[""]++;
      for (const id of p.worldIds) n[id] = (n[id] ?? 0) + 1;
    }
    return n;
  }, [g]);
}

/** Every "Picture this moment" picture in every chat, newest first. */
export function useScenePictures(): PaintedPicture[] {
  const chats = useStore((s) => s.chats);
  const shelf = useStore((s) => s.shelf);
  return useMemo(() => {
    const all = [...Object.values(chats).flatMap(scenesOf), ...Object.values(shelf).flatMap((c) => c.scenes)];
    return all
      .map((p): PaintedPicture => ({
        key: `scene:${p.chatId}:${p.messageId}:${p.swipe}`,
        image: p.image,
        label: p.label,
        from: (chats[p.chatId] ?? shelf[p.chatId]).title,
        worldIds: [(chats[p.chatId] ?? shelf[p.chatId]).worldId ?? []].flat(),
        createdAt: p.createdAt,
        links: [{ name: (chats[p.chatId] ?? shelf[p.chatId]).title, label: "Open the adventure", open: () => useStore.getState().setActiveChat(p.chatId) }],
        remove: () =>
          void useStore
            .getState()
            .updateChat(p.chatId, (x) => ({
              ...x,
              messages: x.messages.map((m) => (m.id !== p.messageId ? m : { ...m, swipes: m.swipes.map((s, j) => (j === p.swipe ? { ...s, image: undefined } : s)) })),
            }))
            .then(() => releaseImages(p.image)),
      }))
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [chats, shelf]);
}

/** A grid of pictures; pick one to see it large. */
export function PictureGrid({ pictures, empty, square, stateOf, onPick }: { pictures: PaintedPicture[]; empty: string; square?: boolean; stateOf: (p: PaintedPicture) => "queued" | "painting" | null; onPick: (p: PaintedPicture) => void }) {
  if (!pictures.length)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted">
        <ImagePlus size={28} />
        <p>{empty}</p>
      </div>
    );
  return (
    <div className={`grid gap-3 ${square ? "grid-cols-[repeat(auto-fill,minmax(150px,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(220px,1fr))]"}`}>
      {pictures.map((p) => (
        <PictureTile key={p.key} picture={p} square={square} state={stateOf(p)} onClick={() => onPick(p)} />
      ))}
    </div>
  );
}

function PictureTile({ picture, onClick, square, state }: { picture: PaintedPicture; onClick: () => void; square?: boolean; state: "queued" | "painting" | null }) {
  const url = useImage(picture.image);
  return (
    <button onClick={onClick} title={picture.entry?.tags.length ? `${picture.entry.label}\nTags: ${picture.entry.tags.join(", ")}` : picture.label} className="group overflow-hidden rounded-xl bg-white/4 text-left ring-1 ring-white/6 transition hover:ring-ember/40">
      <div className={`${square ? "aspect-square" : "aspect-video"} relative overflow-hidden bg-ink-950`}>
        {url && <img src={url} alt={picture.label} className={`size-full object-cover transition group-hover:scale-[1.03] ${state ? "opacity-50" : ""}`} />}
        {state && (
          <span className="absolute top-1.5 left-1.5 flex items-center gap-1 rounded-md bg-ink-950/85 px-1.5 py-0.5 text-[11px] text-parchment">
            {state === "painting" ? <Loader2 size={11} className="animate-spin" /> : <Clock size={11} />}
            {state === "painting" ? "Painting…" : "Queued"}
          </span>
        )}
      </div>
      <div className="px-2 py-1.5">
        <div className="truncate text-sm text-parchment">{picture.label}</div>
        <div className="truncate text-[11px] text-muted">{picture.from}</div>
      </div>
    </button>
  );
}
