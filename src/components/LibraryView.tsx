import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { Clock, ImagePlus, Loader2, Pencil, RefreshCw, Sparkles, Square, Trash2, Upload, Wand2 } from "lucide-react";
import { LibraryEntryDialog, type EntryDialogMode } from "./LibraryEntryDialog";
import { ConfirmButton } from "./form";
import { useStore } from "../store";
import type { LibraryEntry } from "../types";
import { useImage } from "../lib/images";
import { holdGpu, listCheckpoints } from "../lib/comfy";
import { starterIcons, starterPortraits } from "../lib/library";
import { makeLibraryEntry } from "../lib/imagegen";
import { PictureGrid, useLocationPictures, useScenePictures } from "./GalleryPictures";

type GalleryTab = "portrait" | "icon" | "location" | "scene";

type Spec = {
  kind: "portrait" | "icon";
  tags: string[];
  label: string;
  prompt: string;
  replaces?: string;
};

/**
 * The picture queue lives outside the page, so it keeps going if you look
 * elsewhere. Anything added while it runs joins the end of the queue.
 */
const useJob = create<{
  queue: Spec[];
  total: number;
  done: number;
  /** The picture being made now. */
  current: Spec | null;
  failed: number;
  abort: AbortController | null;
  error: string | null;
}>(() => ({
  queue: [],
  total: 0,
  done: 0,
  current: null,
  failed: 0,
  abort: null,
  error: null,
}));

/** Adds pictures to the queue (a repaint already waiting isn't added twice) and starts it if idle. */
function runBatch(specs: Spec[]) {
  const job = useJob.getState();
  const waiting = new Set([job.current?.replaces, ...job.queue.map((s) => s.replaces)].filter(Boolean));
  const add = specs.filter((s) => !s.replaces || !waiting.has(s.replaces));
  if (!add.length) return;
  if (job.abort) {
    useJob.setState((j) => ({ queue: [...j.queue, ...add], total: j.total + add.length }));
    return;
  }
  useJob.setState({ queue: add, total: add.length, done: 0, failed: 0, error: null, current: null, abort: new AbortController() });
  void work();
}

async function work() {
  const abort = useJob.getState().abort!;
  const release = holdGpu();
  try {
    for (;;) {
      const [spec, ...rest] = useJob.getState().queue;
      if (!spec || abort.signal.aborted) break;
      useJob.setState({ current: spec, queue: rest });
      // Read settings each time, so a style changed mid-queue applies to what's left.
      const { settings, saveLibraryEntry, deleteLibraryEntry } = useStore.getState();
      try {
        const entry = await makeLibraryEntry(settings, spec, abort.signal);
        saveLibraryEntry(entry);
        if (spec.replaces) deleteLibraryEntry(spec.replaces);
      } catch (err) {
        if (abort.signal.aborted) break;
        console.error(err);
        useJob.setState((s) => ({ failed: s.failed + 1, error: err instanceof Error ? err.message : String(err) }));
        // ComfyUI gone: stop rather than fail every remaining picture.
        if (err instanceof TypeError) break;
      }
      useJob.setState((s) => ({ done: s.done + 1 }));
    }
  } finally {
    release();
    useJob.setState({ abort: null, current: null, queue: [] });
  }
}

/** A repaint of an entry, from its original prompt where known. */
const repaintSpec = (entry: LibraryEntry): Spec => ({
  kind: entry.kind,
  tags: entry.tags,
  label: entry.label,
  prompt: entry.label,
  replaces: entry.id,
  ...specPrompt(entry),
});

export function LibraryView() {
  const library = useStore((s) => s.library);
  const settings = useStore((s) => s.settings);
  const job = useJob();
  const [tab, setTab] = useState<GalleryTab>("portrait");
  const places = useLocationPictures();
  const scenes = useScenePictures();
  const [comfy, setComfy] = useState<"checking" | "ok" | "down">("checking");
  const [dialog, setDialog] = useState<EntryDialogMode | null>(null);

  useEffect(() => {
    listCheckpoints(settings.images.url).then(
      () => setComfy("ok"),
      () => setComfy("down"),
    );
  }, [settings.images.url, job.abort]);

  const entries = useMemo(() => Object.values(library).sort((a, b) => a.label.localeCompare(b.label)), [library]);
  const portraits = entries.filter((e) => e.kind === "portrait");
  const icons = entries.filter((e) => e.kind === "icon");
  const have = new Set(entries.map((e) => `${e.kind}:${e.label}`));
  const missing: Spec[] = [
    ...starterPortraits().map((s) => ({ ...s, kind: "portrait" as const })),
    ...starterIcons().map((s) => ({ ...s, kind: "icon" as const })),
  ].filter((s) => !have.has(`${s.kind}:${s.label}`));
  const running = !!job.abort;
  const shown = tab === "portrait" ? portraits : tab === "icon" ? icons : [];
  // Drawn pictures made in another style than the current one (uploads have no style and are left alone).
  // Starter portraits from before faces had their own hair, skin and expression ("adult human man, guard").
  const oldStarters = portraits.filter((e) => OLD_STARTER.test(e.label));
  const older = shown.filter((e) => e.style !== settings.images.style && (e.style !== undefined || isStarter(e)));
  const waiting = new Set([job.current?.replaces, ...job.queue.map((s) => s.replaces)].filter(Boolean) as string[]);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-white/6 px-6 py-4">
        <div>
          <h1 className="font-display text-2xl text-parchment">Gallery</h1>
          <p className="text-sm text-muted">
            Portraits for faces (the DM picks the closest match for each new one), item icons, and every place and scene painted in your worlds and chats.
          </p>
        </div>
        <div className={`flex shrink-0 items-center gap-2 ${tab === "location" || tab === "scene" ? "hidden" : ""}`}>
          <button className="btn-ghost" onClick={() => setDialog({ kind: "upload" })}>
            <Upload size={14} /> Upload
          </button>
          <button className="btn-ghost" disabled={comfy !== "ok"} onClick={() => setDialog({ kind: "create" })}>
            <Wand2 size={14} /> Create
          </button>
          {oldStarters.length > 0 && !running && (
            <ConfirmButton
              confirmLabel={`Click again to delete all ${oldStarters.length}`}
              onConfirm={() => oldStarters.forEach((e) => useStore.getState().deleteLibraryEntry(e.id))}
            >
              <Trash2 size={14} /> Remove the {oldStarters.length} old starter portraits
            </ConfirmButton>
          )}
          {older.length > 0 && (
            <button
              className="btn-ghost"
              disabled={comfy !== "ok"}
              title="Repaint the pictures on this tab that were made in a different style than the current one"
              onClick={() => runBatch(older.filter((e) => !waiting.has(e.id)).map(repaintSpec))}
            >
              <RefreshCw size={14} /> Repaint {older.length} in the current style
            </button>
          )}
          {running ? (
            <button className="btn-ghost" onClick={() => job.abort?.abort()}>
              <Square size={14} /> Stop
            </button>
          ) : (
            <button className="btn-primary" disabled={!missing.length || comfy !== "ok"} onClick={() => runBatch(missing)}>
              <Sparkles size={14} /> {have.size ? `Make the ${missing.length} missing` : `Make the starter set (${missing.length})`}
            </button>
          )}
        </div>
      </header>

      <div className="space-y-2 px-6 pt-3">
        {comfy === "down" && (
          <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">
            ComfyUI isn't answering at {settings.images.url}. Start it with launch.bat, or check the address in Settings.
          </p>
        )}
        {(running || job.error) && (
          <div className="rounded-lg bg-white/4 px-3 py-2 text-sm">
            {running && (
              <>
                <div className="flex items-center gap-2 text-parchment">
                  <Loader2 size={14} className="animate-spin" />
                  {job.done + 1} of {job.total}: {job.current?.label}
                  <span className="ml-auto text-muted">about {Math.ceil(((job.total - job.done) * 10) / 60)} min left</span>
                </div>
                <div className="mt-2 h-1 overflow-hidden rounded bg-white/8">
                  <div className="h-full bg-ember transition-all" style={{ width: `${(job.done / job.total) * 100}%` }} />
                </div>
              </>
            )}
            {job.error && (
              <p className="mt-1 text-red-300">
                {job.failed} failed. Last error: {job.error}
              </p>
            )}
            {running && settings.images.swapChatModel && (
              <p className="mt-1 text-xs text-muted">The chat model is unloaded while this runs; chats wait until it's back.</p>
            )}
          </div>
        )}
      </div>

      <nav className="mx-6 mt-3 flex w-fit gap-1 rounded-xl bg-ink-950/60 p-1 text-sm">
        {(
          [
            ["portrait", "Portraits", portraits.length],
            ["icon", "Items", icons.length],
            ["location", "Locations", places.length],
            ["scene", "Scenes", scenes.length],
          ] as const
        ).map(([k, label, n]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`rounded-lg px-3 py-1 ${tab === k ? "bg-white/8 text-parchment" : "text-muted hover:text-parchment"}`}
          >
            {label} ({n})
          </button>
        ))}
      </nav>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {tab === "location" ? (
          <PictureGrid pictures={places} openLabel="Open the world" empty="No places painted yet. Paint one in a world's Locations, or a place gets painted when the group arrives." />
        ) : tab === "scene" ? (
          <PictureGrid pictures={scenes} openLabel="Open the chat" empty={'No scenes yet. Use "Picture this moment" on a message in a chat.'} />
        ) : shown.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted">
            <ImagePlus size={28} />
            <p>Nothing here yet. Make the starter set, or upload or create your own.</p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
            {shown.map((e) => (
              <Tile
                key={e.id}
                entry={e}
                state={job.current?.replaces === e.id ? "painting" : waiting.has(e.id) ? "queued" : null}
                onEdit={() => setDialog({ kind: "edit", entry: e })}
              />
            ))}
          </div>
        )}
      </div>
      <LibraryEntryDialog mode={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}

function Tile({ entry, state, onEdit }: { entry: LibraryEntry; state: "queued" | "painting" | null; onEdit: () => void }) {
  const url = useImage(entry.image);
  const del = useStore((s) => s.deleteLibraryEntry);
  return (
    <figure className="group relative overflow-hidden rounded-xl bg-white/4 ring-1 ring-white/6">
      <div className="relative aspect-square bg-ink-950">
        {url && <img src={url} alt={entry.label} className={`size-full object-cover ${state ? "opacity-50" : ""}`} />}
        {state && (
          <span className="absolute top-1.5 left-1.5 flex items-center gap-1 rounded-md bg-ink-950/85 px-1.5 py-0.5 text-[11px] text-parchment">
            {state === "painting" ? <Loader2 size={11} className="animate-spin" /> : <Clock size={11} />}
            {state === "painting" ? "Painting…" : "Queued"}
          </span>
        )}
      </div>
      {/* The name, swapped for the buttons on hover so they sit below the picture, not on it. */}
      <figcaption className="flex h-8 items-center px-2 text-xs text-muted" title={`${entry.label}\nTags: ${entry.tags.join(", ")}`}>
        <span className="truncate group-hover:hidden">{entry.label}</span>
        <div className="hidden w-full justify-center gap-1 group-hover:flex">
          <button className="icon-btn size-6" title="Edit name and tags" onClick={onEdit}>
            <Pencil size={13} />
          </button>
          <button
            className="icon-btn size-6"
            title={state ? "Already waiting to be repainted" : "Repaint (joins the queue if pictures are being made)"}
            disabled={!!state}
            onClick={() => runBatch([repaintSpec(entry)])}
          >
            <RefreshCw size={13} />
          </button>
          <button className="icon-btn size-6" title="Delete" onClick={() => del(entry.id)}>
            <Trash2 size={13} />
          </button>
        </div>
      </figcaption>
    </figure>
  );
}

/** The original prompt for a starter entry, found by its label. */
function specPrompt(e: LibraryEntry): { prompt: string } | Record<string, never> {
  const all = e.kind === "portrait" ? starterPortraits() : starterIcons();
  const s = all.find((x) => x.label === e.label);
  return s ? { prompt: s.prompt } : {};
}

/** Whether an entry is one of the starter set (drawn by the app, so it has a style even if it wasn't recorded). */
const isStarter = (e: LibraryEntry) => "prompt" in specPrompt(e);

/** Labels of the first starter set, which had no hair, skin or expression of their own. */
const OLD_STARTER = /^(young|adult|old) (human|elf|dwarf|halfling|orc) (man|woman), [a-z ]+$/;
