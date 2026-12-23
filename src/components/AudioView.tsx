import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AudioLines, ChevronDown, ChevronUp, Music, Pause, Play, Plus, RotateCcw, Upload } from "lucide-react";
import { ConfirmButton, DeleteIcon } from "./form";
import type { AmbienceDef, ID, MusicCue, MusicDef } from "../types";
import { useStore } from "../store";
import { saveSound } from "../lib/images";
import { previewSound, setPreviewLevel } from "../lib/ambience";
import { ambiencesOf, changeList, CUES, DEFAULTS, musicOf, resetList } from "../lib/audio";
import { newId } from "../lib/defaults";
import { TagInput } from "./LibraryEntryDialog";

type Page = "ambiences" | "music";
const PAGES: { key: Page; label: string }[] = [
  { key: "ambiences", label: "Ambiences" },
  { key: "music", label: "Music" },
];
const FRESH = /^New (ambience|track)$/;

/** The Audio page: each world's looping place sounds, and the music that plays when things happen. */
export function AudioView() {
  const worlds = useStore((s) => s.worlds);
  const picked = useStore((s) => (s.view.kind === "audio" ? s.view.worldId : undefined));
  const [page, setPage] = useState<Page>("ambiences");
  // As the sidebar's list has it: the one picked, else the first.
  const world = picked === DEFAULTS ? undefined : ((picked && worlds[picked]) || Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name))[0]);
  const owner = world?.id ?? DEFAULTS;
  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-white/6 px-6 py-4">
        <h1 className="font-display text-2xl text-parchment">Audio: {world?.name ?? "Defaults"}</h1>
        <p className="text-sm text-muted">
          {world ? "What this world sounds like. It uses the defaults until you change something here; then it has its own." : "What every world without its own sounds uses."}
        </p>
      </header>
      <div className="flex gap-1 px-6 pt-3">
        {PAGES.map((p) => (
          <button key={p.key} onClick={() => setPage(p.key)} className={`rounded-lg px-3 py-1.5 text-sm transition ${page === p.key ? "bg-white/8 text-parchment" : "text-muted hover:text-parchment"}`}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <SoundList key={`${owner}:${page}`} owner={owner} kind={page} />
      </div>
    </div>
  );
}

function SoundList({ owner, kind }: { owner: ID; kind: Page }) {
  const world = useStore((s) => s.worlds[owner]);
  const ambiences = useStore((s) => s.ambiences);
  const settings = useStore((s) => s.settings);
  const list: (AmbienceDef | MusicDef)[] = kind === "ambiences" ? ambiencesOf(world, ambiences) : musicOf(world, settings);
  const own = world ? !!world.audio?.[kind] : kind === "music" && !!settings.music;
  const [playing, setPlaying] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);

  // Stop the preview on leaving the page.
  useEffect(() => () => void previewSound(null), []);

  const change = (fn: (l: (AmbienceDef | MusicDef)[]) => (AmbienceDef | MusicDef)[]) => changeList(owner, kind, fn as never);
  const patch = (id: ID, p: Partial<AmbienceDef & MusicDef>) => change((l) => l.map((d) => (d.id === id ? { ...d, ...p } : d)));
  const add = () => {
    const base = { id: newId(), src: "", level: 1, createdAt: Date.now() };
    change((l) => (kind === "ambiences" ? [...l, { ...base, name: "New ambience", keywords: [] }] : [...l, { ...base, name: "New track", when: [] }]));
    setFresh(base.id);
  };
  /** Swaps it with its neighbor: ambiences are matched in this order. */
  const move = (i: number, by: -1 | 1) =>
    change((l) => {
      const next = [...l];
      if (!next[i] || !next[i + by]) return l;
      [next[i], next[i + by]] = [next[i + by], next[i]];
      return next;
    });
  const remove = (id: ID) => {
    if (playing === id) void previewSound(null);
    change((l) => l.filter((d) => d.id !== id));
  };
  const play = async (def: AmbienceDef | MusicDef) => {
    if (playing === def.id) {
      await previewSound(null);
      setPlaying(null);
      return;
    }
    setPlaying(def.id);
    try {
      await previewSound(def, () => setPlaying((p) => (p === def.id ? null : p)), kind === "music" ? Infinity : 20);
    } catch (err) {
      setPlaying(null);
      useStore.getState().setError(`Couldn't play ${def.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const Icon = kind === "ambiences" ? AudioLines : Music;
  return (
    <div className="mx-auto max-w-4xl space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-60 flex-1 text-sm text-muted">
          {kind === "ambiences"
            ? "Looping sounds for places. A place plays the first one whose keywords appear in its name (then its description), unless you pick one for it in the adventure's side panel."
            : "Plays over the ambience. A fight's music loops until the fight is over; the rest plays once. With several tracks for the same thing, one is picked at random."}
        </p>
        {own && (
          <ConfirmButton confirmLabel="Click again to drop these" onConfirm={() => (void previewSound(null), setPlaying(null), resetList(owner, kind))}>
            <RotateCcw size={13} /> Use the defaults
          </ConfirmButton>
        )}
        <button className="btn-primary shrink-0" onClick={add}>
          <Plus size={14} /> {kind === "ambiences" ? "Add ambience" : "Add track"}
        </button>
      </div>
      {list.length === 0 && (
        <div className="flex flex-col items-center justify-center gap-2 py-16 text-center text-muted">
          <Icon size={28} />
          <p>{kind === "ambiences" ? "No ambiences. Add one and give it a sound file." : "No music. Add a track, give it a sound file and choose when it plays."}</p>
        </div>
      )}
      <AnimatePresence initial={false}>
        {list.map((d, i) => (
          <Row
            key={d.id}
            def={d}
            first={i === 0}
            last={i === list.length - 1}
            playing={playing === d.id}
            autoFocus={fresh === d.id}
            preview={kind === "music" ? "Play" : "Preview (up to 20 seconds)"}
            onPlay={() => play(d)}
            onMove={kind === "ambiences" ? (by) => move(i, by) : undefined}
            onChange={(p) => patch(d.id, p)}
            onDelete={() => remove(d.id)}
          >
            {"keywords" in d ? (
              <TagInput tags={d.keywords} onChange={(keywords) => patch(d.id, { keywords })} suggestions={[]} placeholder="Keywords, e.g. tavern, inn" />
            ) : (
              <CuePicker when={d.when} onChange={(when) => patch(d.id, { when })} />
            )}
          </Row>
        ))}
      </AnimatePresence>
    </div>
  );
}

/** What a track plays for. */
function CuePicker({ when, onChange }: { when: MusicCue[]; onChange: (when: MusicCue[]) => void }) {
  return (
    <div className="space-y-1.5">
      {CUES.map((g) => (
        <div key={g.group} className="flex gap-2">
          <span className="w-28 shrink-0 pt-1 text-xs text-muted">{g.group}</span>
          <span className="flex flex-wrap gap-1">
            {g.cues.map((c) => {
              const on = when.includes(c.key);
              return (
                <button
                  key={c.key}
                  aria-pressed={on}
                  title={c.about}
                  onClick={() => onChange(on ? when.filter((k) => k !== c.key) : [...when, c.key])}
                  className={`rounded-md border px-2 py-0.5 text-xs transition ${on ? "border-ember/50 bg-ember/10 text-amber-100" : "border-white/8 text-muted hover:text-parchment"}`}
                >
                  {c.label}
                </button>
              );
            })}
          </span>
        </div>
      ))}
      {when.length === 0 && <p className="text-xs text-amber-200/70">Choose when it plays: until then it never does.</p>}
    </div>
  );
}

function Row({
  def,
  first,
  last,
  playing,
  autoFocus,
  preview,
  onPlay,
  onMove,
  onChange,
  onDelete,
  children,
}: {
  def: AmbienceDef | MusicDef;
  first: boolean;
  last: boolean;
  playing: boolean;
  autoFocus: boolean;
  preview: string;
  onPlay: () => void;
  onMove?: (by: -1 | 1) => void;
  onChange: (p: { name?: string; src?: string; level?: number }) => void;
  onDelete: () => void;
  children: ReactNode;
}) {
  const file = useRef<HTMLInputElement>(null);
  const source = !def.src ? "No sound yet" : def.src.startsWith("snd:") ? "Your file" : `Bundled: ${def.src.split("/").pop()}`;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      className="flex gap-3 rounded-xl border border-white/5 bg-ink-950/40 p-3"
    >
      <div className="flex flex-col items-center gap-1">
        <button
          className={`flex size-10 items-center justify-center rounded-full transition ${playing ? "bg-ember text-ink-950" : "bg-white/6 text-parchment hover:bg-white/10"} disabled:opacity-30`}
          title={playing ? "Stop" : preview}
          disabled={!def.src}
          onClick={onPlay}
        >
          {playing ? <Pause size={16} /> : <Play size={16} className="translate-x-px" />}
        </button>
        {onMove && <div className="flex">
          <button className="icon-btn size-5" title="Earlier in matching order" disabled={first} onClick={() => onMove(-1)}>
            <ChevronUp size={12} />
          </button>
          <button className="icon-btn size-5" title="Later in matching order" disabled={last} onClick={() => onMove(1)}>
            <ChevronDown size={12} />
          </button>
        </div>}
      </div>

      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center gap-2">
          <input
            className="field flex-1 font-semibold"
            value={def.name}
            autoFocus={autoFocus}
            onFocus={(e) => autoFocus && e.target.select()}
            onChange={(e) => onChange({ name: e.target.value })}
          />
          <button className="btn-ghost shrink-0 text-xs" title="Choose a sound file (ogg, mp3, wav...)" onClick={() => file.current?.click()}>
            <Upload size={13} /> {def.src ? "Replace sound" : "Add sound"}
          </button>
          <DeleteIcon onConfirm={onDelete} />
          <input
            ref={file}
            type="file"
            accept="audio/*,.ogg,.mp3,.wav,.flac,.m4a"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              // A new one is called after its file.
              const name = f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
              onChange({ src: await saveSound(f), ...(!def.src && FRESH.test(def.name) && name && { name }) });
            }}
          />
        </div>
        {children}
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
              onChange({ level });
              if (playing) setPreviewLevel(level);
            }}
          />
          <span className="w-9 text-right tabular-nums">{Math.round(def.level * 100)}%</span>
        </div>
      </div>
    </motion.div>
  );
}
