/**
 * Export a world (and everything assigned to it) as a .zip, and import one.
 */
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Download, Loader2, Upload, X } from "lucide-react";
import type { ID } from "../types";
import { useStore } from "../store";
import { Modal } from "./PortraitGrid";
import { alreadyHere, collectWorld, exportWorld, importWorld, readWorldFile, saveExport, type ImportMode, type WorldFile } from "../lib/worldfile";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Counts({ c }: { c: { characters: number; items: number; monsters: number; quests: number; chats: number; ambiences: number; media?: number } }) {
  const parts = [
    plural(c.characters, "character"),
    plural(c.items, "item"),
    plural(c.monsters, "creature"),
    plural(c.quests, "quest"),
    c.chats ? plural(c.chats, "adventure") : "",
    c.ambiences ? plural(c.ambiences, "sound") : "",
    c.media !== undefined ? plural(c.media, "picture or sound", "pictures and sounds") : "",
  ].filter(Boolean);
  return <p className="text-sm text-parchment/80">{parts.join(" · ")}</p>;
}

function Header({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <header className="flex items-center gap-3 border-b border-white/5 px-5 py-3">
      <h2 className="font-display text-xl text-parchment">{title}</h2>
      <button className="icon-btn ml-auto" title="Close" onClick={onClose}>
        <X size={16} />
      </button>
    </header>
  );
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export function ExportWorldButton({ worldId, onBefore }: { worldId: ID; onBefore?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn-ghost" title="Save this world and everything in it as a .zip" onClick={() => (onBefore?.(), setOpen(true))}>
        <Download size={15} /> Export
      </button>
      {open && <ExportDialog worldId={worldId} onClose={() => setOpen(false)} />}
    </>
  );
}

function ExportDialog({ worldId, onClose }: { worldId: ID; onClose: () => void }) {
  const world = useStore((s) => s.worlds[worldId]);
  const [withChats, setWithChats] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ where: string; missing: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Counts as they'd be exported (adventures are read from their files).
  const [counts, setCounts] = useState<ComponentProps<typeof Counts>["c"] | null>(null);
  useEffect(() => {
    let live = true;
    collectWorld(worldId, withChats).then(
      (b) =>
        live &&
        setCounts({ characters: b.characters.length, items: b.items.length, monsters: b.monsters.length, quests: b.quests.length, chats: b.chats.length, ambiences: b.ambiences.length }),
      (err) => live && setError(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      live = false;
    };
  }, [worldId, withChats]);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await exportWorld(worldId, withChats);
      setDone({ where: await saveExport(out.data, out.fileName), missing: out.missing });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={() => !busy && onClose()} width="max-w-lg" height="h-auto">
      <Header title={`Export ${world?.name ?? "world"}`} onClose={() => !busy && onClose()} />
      <div className="space-y-3 px-5 py-4">
        <p className="text-sm text-muted">One .zip with the world, its {plural(world?.locations.length ?? 0, "place")} and map, and everything assigned to it, with all their pictures and sounds:</p>
        {counts ? <Counts c={counts} /> : <p className="text-sm text-muted">Counting…</p>}
        <label className="flex items-center gap-2 text-sm text-parchment">
          <input type="checkbox" className="accent-amber-500" checked={withChats} disabled={busy} onChange={(e) => setWithChats(e.target.checked)} />
          Include adventures played in it (and their player characters)
        </label>
        {done && (
          <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">
            Saved to {done.where}
            {done.missing ? `. ${plural(done.missing, "picture or sound", "pictures or sounds")} couldn't be found and ${done.missing === 1 ? "was" : "were"} left out.` : "."}
          </p>
        )}
        {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
      </div>
      <footer className="flex justify-end gap-2 border-t border-white/5 px-5 py-3">
        <button className="btn-ghost" disabled={busy} onClick={onClose}>
          {done ? "Close" : "Cancel"}
        </button>
        {!done && (
          <button className="btn-primary" disabled={busy || !world} onClick={run}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Export
          </button>
        )}
      </footer>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export function ImportWorldButton() {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<WorldFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    try {
      setFile(await readWorldFile(f));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <>
      <button className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1 text-xs text-muted transition hover:bg-white/4 hover:text-parchment" title="Import a world exported from LoreBard" onClick={() => input.current?.click()}>
        <Upload size={13} /> Import a world (.zip)
      </button>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {(file || error) && <ImportDialog file={file} error={error} onClose={() => (setFile(null), setError(null))} />}
    </>
  );
}

function ImportDialog({ file, error: readError, onClose }: { file: WorldFile | null; error: string | null; onClose: () => void }) {
  const setView = useStore((s) => s.setView);
  const here = file ? alreadyHere(file) : false;
  const [mode, setMode] = useState<ImportMode>("copy");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(readError);
  const run = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const id = await importWorld(file, here ? mode : "replace");
      onClose();
      setView({ kind: "worlds", editingId: id });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };
  const m = file?.manifest;
  return (
    <Modal open onClose={() => !busy && onClose()} width="max-w-lg" height="h-auto">
      <Header title={m ? `Import ${m.name}` : "Import a world"} onClose={() => !busy && onClose()} />
      <div className="space-y-3 px-5 py-4">
        {m && (
          <>
            <p className="text-sm text-muted">
              {plural(file!.bundle.world.locations.length, "place")}, exported {new Date(m.exportedAt).toLocaleString()}:
            </p>
            <Counts c={m.counts} />
            {here && (
              <div className="space-y-1.5 rounded-lg border border-amber-300/20 bg-amber-300/5 p-3 text-sm">
                <p className="text-amber-200">This world is already here.</p>
                <label className="flex items-start gap-2 text-parchment">
                  <input type="radio" className="mt-1 accent-amber-500" checked={mode === "copy"} onChange={() => setMode("copy")} />
                  <span>Keep both: import it as a separate copy, "{m.name} (imported)"</span>
                </label>
                <label className="flex items-start gap-2 text-parchment">
                  <input type="radio" className="mt-1 accent-amber-500" checked={mode === "replace"} onChange={() => setMode("replace")} />
                  <span>Replace: the world and everything in the file overwrite what's here. Anything here that isn't in the file stays.</span>
                </label>
              </div>
            )}
          </>
        )}
        {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
      </div>
      <footer className="flex justify-end gap-2 border-t border-white/5 px-5 py-3">
        <button className="btn-ghost" disabled={busy} onClick={onClose}>
          Cancel
        </button>
        {file && (
          <button className="btn-primary" disabled={busy} onClick={run}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Import
          </button>
        )}
      </footer>
    </Modal>
  );
}
