import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { ImagePlus, Loader2, Pencil, RefreshCw, Sparkles, Square, Trash2, Upload, Wand2 } from "lucide-react";
import { LibraryEntryDialog, type EntryDialogMode } from "./LibraryEntryDialog";
import { useStore } from "../store";
import type { LibraryEntry } from "../types";
import { useImage } from "../lib/images";
import { holdGpu, listCheckpoints } from "../lib/comfy";
import { starterIcons, starterPortraits } from "../lib/library";
import { makeLibraryEntry } from "../lib/imagegen";

type Spec = {
  kind: "portrait" | "icon";
  tags: string[];
  label: string;
  prompt: string;
  replaces?: string;
};

/** The batch job lives outside the page, so it keeps going if you look elsewhere. */
const useJob = create<{
  total: number;
  done: number;
  current: string;
  failed: number;
  abort: AbortController | null;
  error: string | null;
}>(() => ({
  total: 0,
  done: 0,
  current: "",
  failed: 0,
  abort: null,
  error: null,
}));

async function runBatch(specs: Spec[]) {
  if (!specs.length || useJob.getState().abort) return;
  const abort = new AbortController();
  useJob.setState({
    total: specs.length,
    done: 0,
    failed: 0,
    current: specs[0].label,
    abort,
    error: null,
  });
  const { settings, saveLibraryEntry, deleteLibraryEntry } = useStore.getState();
  const release = holdGpu();
  try {
    for (const spec of specs) {
      if (abort.signal.aborted) break;
      useJob.setState({ current: spec.label });
      try {
        const entry = await makeLibraryEntry(settings, spec, abort.signal);
        saveLibraryEntry(entry);
        if (spec.replaces) deleteLibraryEntry(spec.replaces);
      } catch (err) {
        if (abort.signal.aborted) break;
        console.error(err);
        useJob.setState((s) => ({
          failed: s.failed + 1,
          error: err instanceof Error ? err.message : String(err),
        }));
        // ComfyUI gone: stop rather than fail every remaining picture.
        if (err instanceof TypeError) break;
      }
      useJob.setState((s) => ({ done: s.done + 1 }));
    }
  } finally {
    release();
    useJob.setState({ abort: null, current: "" });
  }
}

export function LibraryView() {
  const library = useStore((s) => s.library);
  const settings = useStore((s) => s.settings);
  const job = useJob();
  const [tab, setTab] = useState<"portrait" | "icon">("portrait");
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
  const shown = tab === "portrait" ? portraits : icons;

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-white/6 px-6 py-4">
        <div>
          <h1 className="font-display text-2xl text-parchment">Portraits</h1>
          <p className="text-sm text-muted">
            Ready-made portraits for background figures and icons for items. The DM picks the closest match for each new face.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button className="btn-ghost" onClick={() => setDialog({ kind: "upload" })}>
            <Upload size={14} /> Upload
          </button>
          <button className="btn-ghost" disabled={comfy !== "ok"} onClick={() => setDialog({ kind: "create" })}>
            <Wand2 size={14} /> Create
          </button>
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
                  {job.done} of {job.total}: {job.current}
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
        {(["portrait", "icon"] as const).map((k) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`rounded-lg px-3 py-1 ${tab === k ? "bg-white/8 text-parchment" : "text-muted hover:text-parchment"}`}
          >
            {k === "portrait" ? `Portraits (${portraits.length})` : `Item icons (${icons.length})`}
          </button>
        ))}
      </nav>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {shown.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted">
            <ImagePlus size={28} />
            <p>Nothing here yet. Make the starter set, or upload or create your own.</p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
            {shown.map((e) => (
              <Tile key={e.id} entry={e} busy={running} onEdit={() => setDialog({ kind: "edit", entry: e })} />
            ))}
          </div>
        )}
      </div>
      <LibraryEntryDialog mode={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}

function Tile({ entry, busy, onEdit }: { entry: LibraryEntry; busy: boolean; onEdit: () => void }) {
  const url = useImage(entry.image);
  const del = useStore((s) => s.deleteLibraryEntry);
  return (
    <figure className="group relative overflow-hidden rounded-xl bg-white/4 ring-1 ring-white/6">
      <div className="aspect-square bg-ink-950">{url && <img src={url} alt={entry.label} className="size-full object-cover" />}</div>
      {/* The name, swapped for the buttons on hover so they sit below the picture, not on it. */}
      <figcaption className="flex h-8 items-center px-2 text-xs text-muted" title={`${entry.label}\nTags: ${entry.tags.join(", ")}`}>
        <span className="truncate group-hover:hidden">{entry.label}</span>
        <div className="hidden w-full justify-center gap-1 group-hover:flex">
          <button className="icon-btn size-6" title="Edit name and tags" onClick={onEdit}>
            <Pencil size={13} />
          </button>
          <button
            className="icon-btn size-6"
            title="Make a new one like this"
            disabled={busy}
            onClick={() =>
              runBatch([
                {
                  kind: entry.kind,
                  tags: entry.tags,
                  label: entry.label,
                  prompt: entry.label,
                  replaces: entry.id,
                  ...specPrompt(entry),
                },
              ])
            }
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
