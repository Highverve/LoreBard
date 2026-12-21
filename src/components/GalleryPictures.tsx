import { useMemo, useState } from "react";
import { ExternalLink, ImagePlus, X } from "lucide-react";
import type { Chat, World } from "../types";
import { pictureInUse, useStore } from "../store";
import { deleteImage, useImage } from "../lib/images";
import { DeleteIcon } from "./form";
import { Modal } from "./PortraitGrid";

/** A picture painted somewhere in the app: a world, a place, or a moment in a chat. */
export interface PaintedPicture {
  key: string;
  image: string;
  label: string;
  /** Where it belongs: the world's name, or the chat's title. */
  from: string;
  createdAt: number;
  open: () => void;
  remove: () => void;
}

const firstWords = (text: string) => {
  const plain = text.replace(/[*"“”]/g, "").replace(/\s+/g, " ").trim();
  return plain.length > 70 ? `${plain.slice(0, 70).replace(/\s\S*$/, "")}…` : plain || "A moment";
};

/** Every world and place picture: the worlds' own places, and places found while playing a chat. */
export function useLocationPictures(): PaintedPicture[] {
  const worlds = useStore((s) => s.worlds);
  const chats = useStore((s) => s.chats);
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
          createdAt: w.updatedAt ?? 0,
          open: openWorld,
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
          createdAt: w.updatedAt ?? 0,
          open: openWorld,
          remove: () => {
            deleteImage(l.image);
            deleteImage(l.backdrop);
            const now = useStore.getState().worlds[w.id];
            if (now) saveWorld({ ...now, locations: now.locations.map((x) => (x.id === l.id ? { ...x, image: undefined, backdrop: undefined } : x)) });
          },
        });
      }
    }
    for (const c of Object.values(chats)) {
      for (const l of c.places ?? []) {
        if (!l.image) continue;
        out.push({
          key: `found:${c.id}:${l.id}`,
          image: l.image,
          label: l.name,
          from: `Found in ${c.title}`,
          createdAt: c.updatedAt,
          open: () => useStore.getState().setActiveChat(c.id),
          remove: () => {
            deleteImage(l.image);
            deleteImage(l.backdrop);
            updateChat(c.id, (x: Chat) => ({ ...x, places: (x.places ?? []).map((p) => (p.id === l.id ? { ...p, image: undefined, backdrop: undefined } : p)) }));
          },
        });
      }
    }
    return out.sort((a, b) => a.label.localeCompare(b.label));
  }, [worlds, chats]);
}

/** Every creature's portrait, from the Creatures tab. */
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
          open: () => useStore.getState().setView({ kind: "monsters", editingId: m.id }),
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

/** Every "Picture this moment" picture in every chat, newest first. */
export function useScenePictures(): PaintedPicture[] {
  const chats = useStore((s) => s.chats);
  return useMemo(() => {
    const out: PaintedPicture[] = [];
    for (const c of Object.values(chats)) {
      for (const m of c.messages) {
        m.swipes.forEach((s, i) => {
          if (!s.image) return;
          out.push({
            key: `scene:${c.id}:${m.id}:${i}`,
            image: s.image,
            label: firstWords(s.content),
            from: c.title,
            createdAt: s.createdAt,
            open: () => useStore.getState().setActiveChat(c.id),
            remove: () => {
              deleteImage(s.image);
              useStore.getState().updateChat(c.id, (x) => ({
                ...x,
                messages: x.messages.map((mm) => (mm.id !== m.id ? mm : { ...mm, swipes: mm.swipes.map((ss, j) => (j === i ? { ...ss, image: undefined } : ss)) })),
              }));
            },
          });
        });
      }
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }, [chats]);
}

/** A grid of painted pictures; click one to see it large, open where it belongs, or delete it. */
export function PictureGrid({ pictures, empty, openLabel, square }: { pictures: PaintedPicture[]; empty: string; openLabel: string; square?: boolean }) {
  const [viewing, setViewing] = useState<string | null>(null);
  const current = pictures.find((p) => p.key === viewing);
  if (!pictures.length)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted">
        <ImagePlus size={28} />
        <p>{empty}</p>
      </div>
    );
  return (
    <>
      <div className={`grid gap-3 ${square ? "grid-cols-[repeat(auto-fill,minmax(150px,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(220px,1fr))]"}`}>
        {pictures.map((p) => (
          <PictureTile key={p.key} picture={p} square={square} onClick={() => setViewing(p.key)} />
        ))}
      </div>
      <Modal open={!!current} onClose={() => setViewing(null)} width="max-w-5xl">
        {current && <Viewer picture={current} openLabel={openLabel} onClose={() => setViewing(null)} />}
      </Modal>
    </>
  );
}

function PictureTile({ picture, onClick, square }: { picture: PaintedPicture; onClick: () => void; square?: boolean }) {
  const url = useImage(picture.image);
  return (
    <button onClick={onClick} className="group overflow-hidden rounded-xl bg-white/4 text-left ring-1 ring-white/6 transition hover:ring-ember/40">
      <div className={`${square ? "aspect-square" : "aspect-video"} bg-ink-950`}>{url && <img src={url} alt={picture.label} className="size-full object-cover transition group-hover:scale-[1.03]" />}</div>
      <div className="px-2 py-1.5">
        <div className="truncate text-sm text-parchment">{picture.label}</div>
        <div className="truncate text-[11px] text-muted">{picture.from}</div>
      </div>
    </button>
  );
}

function Viewer({ picture, openLabel, onClose }: { picture: PaintedPicture; openLabel: string; onClose: () => void }) {
  const url = useImage(picture.image);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-white/5 p-3">
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-lg text-parchment">{picture.label}</div>
          <div className="truncate text-xs text-muted">{picture.from}</div>
        </div>
        <button
          className="btn-ghost"
          onClick={() => {
            onClose();
            picture.open();
          }}
        >
          <ExternalLink size={14} /> {openLabel}
        </button>
        <DeleteIcon
          className="btn-ghost"
          title="Delete this picture"
          confirmTitle="Click again to delete this picture"
          onConfirm={() => {
            onClose();
            picture.remove();
          }}
        />
        <button className="icon-btn" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <div className="flex min-h-0 flex-1 items-center justify-center bg-black/40 p-3">
        {url && <img src={url} alt={picture.label} className="max-h-full max-w-full rounded-lg object-contain" />}
      </div>
    </div>
  );
}
