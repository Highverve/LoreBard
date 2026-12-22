/** Shared by the History and Holidays pages. */
import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, Sparkles, Square, Wand2 } from "lucide-react";
import type { ID, World } from "../types";
import { LocationTreePicker } from "./LocationTreePicker";

/** Something being written: its label, its error, and a way to stop it. Leaving the page stops it. */
export function useCultureRun() {
  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const start = async (label: string, job: (signal: AbortSignal) => Promise<void>) => {
    const ctrl = new AbortController();
    abort.current = ctrl;
    setRunning(label);
    setError(null);
    try {
      await job(ctrl.signal);
    } catch (err) {
      if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(null);
    }
  };
  return { running, error, start, stop: () => abort.current?.abort() };
}

/** The top of a page: where things stand, and the ways to add more (several at once, one from an idea, or a blank one). */
export function MakeBar({ run, title, line, note, many, placeholder, onMake, addLabel, onAdd }: {
  run: ReturnType<typeof useCultureRun>;
  title: string;
  line: string;
  note: string;
  many: { label: string; count: number };
  placeholder: string;
  onMake: (count: number, idea: string) => void;
  addLabel: string;
  onAdd: () => void;
}) {
  const [idea, setIdea] = useState("");
  const one = () => {
    if (!idea.trim() || run.running) return;
    onMake(1, idea);
    setIdea("");
  };
  return (
    <div className="space-y-3 rounded-2xl border border-ember/15 bg-ember/5 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] uppercase tracking-wider text-muted">{title}</div>
          <div className="font-display text-lg text-parchment">{line}</div>
          <div className="text-xs text-muted">{note}</div>
        </div>
        {run.running ? (
          <>
            <span className="flex items-center gap-2 text-sm text-muted">
              <Loader2 size={14} className="animate-spin text-ember" /> {run.running}
            </span>
            <button className="btn-ghost" onClick={run.stop}>
              <Square size={13} /> Stop
            </button>
          </>
        ) : (
          <>
            <button className="btn-ghost border border-ember/25 text-ember" title="Write them from the world's lore, places and history" onClick={() => onMake(many.count, "")}>
              <Sparkles size={14} /> {many.label}
            </button>
            <button className="btn-ghost" onClick={onAdd}>
              <Plus size={14} /> {addLabel}
            </button>
          </>
        )}
      </div>
      <div className="flex gap-2">
        <input className="field flex-1" value={idea} placeholder={placeholder} onChange={(e) => setIdea(e.target.value)} onKeyDown={(e) => e.key === "Enter" && one()} />
        <button className="btn-ghost shrink-0" disabled={!idea.trim() || !!run.running} onClick={one}>
          <Wand2 size={14} /> Write it
        </button>
      </div>
      {run.error && <p className="text-xs text-rose-300">{run.error}</p>}
    </div>
  );
}

/** The names of the places something is tied to; empty for the whole world. */
export const placeNames = (world: World, ids: ID[] | undefined) =>
  (ids ?? []).map((id) => world.locations.find((l) => l.id === id)?.name).filter(Boolean).join(", ");

/** The places something is tied to, ticked in the tree of places. None = the whole world. */
export function PlaceTags({ world, ids, onChange }: { world: World; ids: ID[] | undefined; onChange: (ids: ID[] | undefined) => void }) {
  const picked = (ids ?? []).filter((id) => world.locations.some((l) => l.id === id));
  return (
    <div className="space-y-1.5">
      <LocationTreePicker locations={world.locations} selected={picked} onChange={(l) => onChange(l.length ? l : undefined)} />
      <p className="text-xs text-parchment/75">{picked.length ? placeNames(world, picked) : "The whole world"}</p>
    </div>
  );
}
