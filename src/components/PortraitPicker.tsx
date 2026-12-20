import { useMemo, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Loader2, Sparkles, Upload, X } from "lucide-react";
import type { CrowdMember, LibraryEntry } from "../types";
import { useStore } from "../store";
import { saveImage, useImage } from "../lib/images";
import { LOOKS } from "../lib/library";
import { newCrowdPortrait, setCrowdPortrait, usePictureBusy } from "../lib/pictures";
import { Avatar } from "./Avatar";

/**
 * Choose a crowd figure's face: a portrait from the library (best matches for
 * their tags first), your own picture, or a new one drawn from what the story
 * has said about them.
 */
export function PortraitPicker({ chatId, member, onClose }: { chatId: string; member: CrowdMember | null; onClose: () => void }) {
  const library = useStore((s) => s.library);
  const imagesOn = useStore((s) => s.settings.images.enabled);
  const drawing = usePictureBusy((b) => !!member && !!b[`crowd:${member.id}`]);
  const file = useRef<HTMLInputElement>(null);

  const ranked = useMemo(() => {
    const want = new Set(member?.tags ?? []);
    const gender = member?.tags?.find((t) => (LOOKS.gender as readonly string[]).includes(t));
    return Object.values(library)
      .filter((e) => e.kind === "portrait")
      .map((e) => {
        let score = e.tags.filter((t) => want.has(t)).length;
        if (gender && e.tags.includes(gender === "man" ? "woman" : "man")) score -= 5;
        return { e, score };
      })
      .sort((a, b) => b.score - a.score || a.e.label.localeCompare(b.e.label))
      .map((x) => x.e);
  }, [library, member]);

  const pick = (ref: string | undefined) => {
    if (member) setCrowdPortrait(chatId, member.id, ref);
    onClose();
  };

  return (
    <AnimatePresence>
      {member && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            className="panel flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl shadow-2xl"
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
          >
            <header className="flex items-center gap-3 border-b border-white/5 p-4">
              <Avatar name="?" color="#a1a1aa" src={member.portrait} size={44} />
              <div className="min-w-0 flex-1">
                <div className="font-display text-lg text-parchment">{member.name.charAt(0).toUpperCase() + member.name.slice(1)}</div>
                <div className="truncate text-xs text-muted">{member.tags?.length ? member.tags.join(" · ") : "No look recorded"}</div>
              </div>
              <button className="icon-btn" onClick={onClose}>
                <X size={16} />
              </button>
            </header>

            <div className="flex flex-wrap gap-2 border-b border-white/5 px-4 py-3">
              {imagesOn && (
                <button className="btn-primary" disabled={drawing} onClick={() => newCrowdPortrait(chatId, member.id)}>
                  {drawing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  {drawing ? "Drawing…" : "Draw a new one"}
                </button>
              )}
              <button className="btn-ghost" onClick={() => file.current?.click()}>
                <Upload size={14} /> Use my own picture
              </button>
              {member.portrait && (
                <button className="btn-ghost" onClick={() => pick(undefined)}>
                  No portrait
                </button>
              )}
              <input
                ref={file}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) pick(await saveImage(f));
                }}
              />
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {ranked.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted">The library has no portraits yet. Fill it from the Image library page.</p>
              ) : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2">
                  {ranked.map((e) => (
                    <Choice key={e.id} entry={e} active={e.image === member.portrait} onPick={() => pick(e.image)} />
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Choice({ entry, active, onPick }: { entry: LibraryEntry; active: boolean; onPick: () => void }) {
  const url = useImage(entry.image);
  return (
    <button
      onClick={onPick}
      title={entry.label}
      className={`aspect-square overflow-hidden rounded-lg bg-ink-950 ring-2 transition hover:ring-ember/60 ${active ? "ring-ember" : "ring-transparent"}`}
    >
      {url && <img src={url} alt={entry.label} className="size-full object-cover" />}
    </button>
  );
}
