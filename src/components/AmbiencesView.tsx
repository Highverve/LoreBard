import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AudioLines, ChevronDown, ChevronUp, Pause, Play, Plus, Trash2, Upload } from "lucide-react";
import type { AmbienceDef } from "../types";
import { useStore } from "../store";
import { deleteImage, saveSound } from "../lib/images";
import { previewSound, setPreviewLevel } from "../lib/ambience";
import { newId } from "../lib/defaults";
import { TagInput } from "./LibraryEntryDialog";

/** Ambiences in matching order: the first whose keywords fit a place wins. */
export const sortedAmbiences = (all: Record<string, AmbienceDef>) => Object.values(all).sort((a, b) => a.createdAt - b.createdAt);

/**
 * Manage background sounds: name, the keywords that pick each one for a
 * place, its sound file and loudness. Order matters for matching, so entries
 * can be moved up and down.
 */
export function AmbiencesView() {
  const ambiences = useStore((s) => s.ambiences);
  const save = useStore((s) => s.saveAmbience);
  const list = useMemo(() => sortedAmbiences(ambiences), [ambiences]);
  const [playing, setPlaying] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);

  // Stop the preview on leaving the page.
  useEffect(() => () => void previewSound(null), []);

  const add = () => {
    const def: AmbienceDef = { id: newId(), name: "New ambience", keywords: [], src: "", level: 1, createdAt: Date.now() };
    save(def);
    setFresh(def.id);
  };

  /** Swaps creation order with the neighbor, which is what sets matching order. */
  const move = (i: number, by: -1 | 1) => {
    const a = list[i];
    const b = list[i + by];
    if (!a || !b) return;
    save({ ...a, createdAt: b.createdAt });
    save({ ...b, createdAt: a.createdAt });
  };

  const play = async (def: AmbienceDef) => {
    if (playing === def.id) {
      await previewSound(null);
      setPlaying(null);
      return;
    }
    setPlaying(def.id);
    try {
      await previewSound(def, () => setPlaying((p) => (p === def.id ? null : p)));
    } catch (err) {
      setPlaying(null);
      useStore.getState().setError(`Couldn't play ${def.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-white/6 px-6 py-4">
        <div>
          <h1 className="font-display text-2xl text-parchment">Ambiences</h1>
          <p className="text-sm text-muted">
            Looping sounds for places. A place plays the first ambience whose keywords appear in its name (then its description), unless you pick one
            for it in the chat's side panel.
          </p>
        </div>
        <button className="btn-primary shrink-0" onClick={add}>
          <Plus size={14} /> Add ambience
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {list.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted">
            <AudioLines size={28} />
            <p>No ambiences. Add one and give it a sound file.</p>
          </div>
        ) : (
          <div className="mx-auto max-w-4xl space-y-2">
            <AnimatePresence initial={false}>
              {list.map((d, i) => (
                <Row
                  key={d.id}
                  def={d}
                  first={i === 0}
                  last={i === list.length - 1}
                  playing={playing === d.id}
                  autoFocus={fresh === d.id}
                  onPlay={() => play(d)}
                  onMove={(by) => move(i, by)}
                />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({
  def,
  first,
  last,
  playing,
  autoFocus,
  onPlay,
  onMove,
}: {
  def: AmbienceDef;
  first: boolean;
  last: boolean;
  playing: boolean;
  autoFocus: boolean;
  onPlay: () => void;
  onMove: (by: -1 | 1) => void;
}) {
  const save = useStore((s) => s.saveAmbience);
  const remove = useStore((s) => s.deleteAmbience);
  const file = useRef<HTMLInputElement>(null);
  const [confirm, setConfirm] = useState(false);
  const patch = (p: Partial<AmbienceDef>) => save({ ...useStore.getState().ambiences[def.id], ...p });
  const source = !def.src ? "No sound yet" : def.src.startsWith("snd:") ? "Your file" : `Bundled: ${def.src.split("/").pop()}`;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      className="flex gap-3 rounded-xl border border-white/5 bg-ink-950/40 p-3"
      onMouseLeave={() => setConfirm(false)}
    >
      <div className="flex flex-col items-center gap-1">
        <button
          className={`flex size-10 items-center justify-center rounded-full transition ${playing ? "bg-ember text-ink-950" : "bg-white/6 text-parchment hover:bg-white/10"} disabled:opacity-30`}
          title={playing ? "Stop" : "Preview (up to 20 seconds)"}
          disabled={!def.src}
          onClick={onPlay}
        >
          {playing ? <Pause size={16} /> : <Play size={16} className="translate-x-px" />}
        </button>
        <div className="flex">
          <button className="icon-btn size-5" title="Earlier in matching order" disabled={first} onClick={() => onMove(-1)}>
            <ChevronUp size={12} />
          </button>
          <button className="icon-btn size-5" title="Later in matching order" disabled={last} onClick={() => onMove(1)}>
            <ChevronDown size={12} />
          </button>
        </div>
      </div>

      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center gap-2">
          <input
            className="field flex-1 font-semibold"
            value={def.name}
            autoFocus={autoFocus}
            onFocus={(e) => autoFocus && e.target.select()}
            onChange={(e) => patch({ name: e.target.value })}
          />
          <button className="btn-ghost shrink-0 text-xs" title="Choose a sound file (ogg, mp3, wav...)" onClick={() => file.current?.click()}>
            <Upload size={13} /> {def.src ? "Replace sound" : "Add sound"}
          </button>
          <button
            className={`icon-btn ${confirm ? "!bg-blood/20 !text-blood" : ""}`}
            title={confirm ? "Click again to delete" : "Delete"}
            onClick={() => (confirm ? remove(def.id) : setConfirm(true))}
          >
            <Trash2 size={14} />
          </button>
          <input
            ref={file}
            type="file"
            accept="audio/*,.ogg,.mp3,.wav,.flac,.m4a"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              const old = def.src;
              patch({ src: await saveSound(f) });
              deleteImage(old);
            }}
          />
        </div>
        <TagInput tags={def.keywords} onChange={(keywords) => patch({ keywords })} suggestions={[]} placeholder="Keywords, e.g. tavern, inn" />
        <div className="flex items-center gap-3 text-xs text-muted">
          <span className="truncate">{source}</span>
          <span className="ml-auto shrink-0">Level</span>
          <input
            type="range"
            min={0}
            max={1.5}
            step={0.05}
            className="w-32 accent-amber-500"
            value={def.level}
            onChange={(e) => {
              const level = Number(e.target.value);
              patch({ level });
              if (playing) setPreviewLevel(level);
            }}
          />
          <span className="w-9 text-right tabular-nums">{Math.round(def.level * 100)}%</span>
        </div>
      </div>
    </motion.div>
  );
}
