import { useEffect, useRef, useState } from "react";
import { Check, Loader2, MapPin, Square, Wand2, X } from "lucide-react";
import type { ID, World } from "../types";
import { useStore } from "../store";
import { Modal } from "./PortraitGrid";
import { Field } from "./form";
import { generateLocations, type LocationDraft } from "../lib/generate";
import { duration, measured, useEstimate } from "../lib/pace";

const MAX = 10;

/**
 * "Generate location": a few places for the world, or inside one of its
 * places, to tick before they're added to the editor.
 */
export function GenerateLocationsDialog({
  world,
  open,
  parentId,
  onClose,
  onAdd,
}: {
  world: World;
  open: boolean;
  /** Where they go: a place's id, or undefined for the top level. */
  parentId?: ID;
  onClose: () => void;
  onAdd: (locations: LocationDraft[], parentId?: ID) => void;
}) {
  const settings = useStore((s) => s.settings);
  const [direction, setDirection] = useState("");
  const [count, setCount] = useState(3);
  const secs = useEstimate([["place", count]]);
  const [inside, setInside] = useState<ID | "">(parentId ?? "");
  const [drafts, setDrafts] = useState<LocationDraft[]>([]);
  const [keep, setKeep] = useState<Set<number>>(new Set());
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open) setInside(parentId ?? "");
  }, [open, parentId]);

  const reset = () => {
    abort.current?.abort();
    setDrafts([]);
    setKeep(new Set());
    setError(null);
    setRunning(false);
    setDirection("");
  };
  const close = () => {
    reset();
    onClose();
  };

  const run = async () => {
    const ctl = (abort.current = new AbortController());
    setRunning(true);
    setError(null);
    try {
      const got = await measured("place", () => generateLocations({
        settings,
        world,
        parentId: inside || undefined,
        direction,
        count,
        avoid: drafts.map((d) => d.name),
        signal: ctl.signal,
      }), (g) => g.length);
      const first = drafts.length;
      setDrafts((d) => [...d, ...got]);
      setKeep((k) => {
        const n = new Set(k);
        got.forEach((_, i) => n.add(first + i));
        return n;
      });
      if (!got.length) setError("Nothing new came back. Try again, or say more about what you want.");
    } catch (err) {
      if (!abort.current.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const add = () => {
    onAdd(
      drafts.filter((_, i) => keep.has(i)),
      inside || undefined,
    );
    close();
  };

  const toggle = (i: number) =>
    setKeep((k) => {
      const n = new Set(k);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  const parent = inside ? world.locations.find((l) => l.id === inside) : undefined;
  const reviewing = drafts.length > 0;
  const places = [...world.locations].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Modal open={open} onClose={() => !running && close()} width="max-w-2xl">
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-white/5 px-5 py-3">
          <Wand2 size={18} className="text-ember" />
          <h2 className="font-display text-xl text-parchment">{parent ? `Generate places in ${parent.name}` : "Generate locations"}</h2>
          <button className="icon-btn ml-auto" onClick={close}>
            <X size={16} />
          </button>
        </header>

        <div className="space-y-3 border-b border-white/5 p-5">
          <Field label="What to make" hint="Optional. Leave it empty and they'll come from the world's lore.">
            <input
              className="field"
              autoFocus
              placeholder={parent ? `e.g. "a tavern and two shops", "the guild's hidden rooms"` : `e.g. "a mountain pass", "border towns", "ruins of the old war"`}
              value={direction}
              disabled={running}
              onChange={(e) => setDirection(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !running && run()}
            />
          </Field>
          <div className="grid grid-cols-[7rem_1fr] gap-2">
            <Field label="How many">
              <input
                type="number"
                min={1}
                max={MAX}
                className="field tabular-nums"
                value={count}
                disabled={running}
                onChange={(e) => setCount(Math.max(1, Math.min(MAX, Number(e.target.value) || 1)))}
              />
            </Field>
            <Field label="Inside">
              <select className="field" value={inside} disabled={running || reviewing} onChange={(e) => setInside(e.target.value)}>
                <option value="">Top level of {world.name}</option>
                {places.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {parent && <p className="text-xs text-muted">They'll fit inside {parent.name} and what's already there, and are added as places inside it.</p>}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          {!reviewing && !running && <p className="py-8 text-center text-sm text-muted">Text only: paint their pictures afterwards from the list. {duration(secs).replace(/^a/, "A")}.</p>}
          <div className="space-y-1.5">
            {drafts.map((d, i) => {
              const on = keep.has(i);
              return (
                <button
                  key={i}
                  onClick={() => toggle(i)}
                  className={`flex w-full gap-3 rounded-xl border p-2.5 text-left transition ${on ? "border-ember/30 bg-ink-950/40" : "border-white/5 opacity-45"}`}
                >
                  <span className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border ${on ? "border-ember bg-ember text-ink-950" : "border-white/25"}`}>
                    {on && <Check size={12} strokeWidth={3} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 font-semibold text-parchment">
                      <MapPin size={13} className="text-muted" /> {d.name}
                    </div>
                    <p className="font-serif text-[13px] leading-snug text-parchment/75">{d.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
          {running && (
            <div className="flex items-center gap-2 py-3 text-sm text-muted">
              <Loader2 size={14} className="animate-spin" /> Imagining places…
            </div>
          )}
          {error && <p className="mt-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        </div>

        <footer className="flex items-center gap-2 border-t border-white/5 px-5 py-3">
          <div className="ml-auto flex gap-2">
            {running ? (
              <button className="btn-ghost" onClick={() => abort.current?.abort()}>
                <Square size={13} /> Stop
              </button>
            ) : (
              <button className={reviewing ? "btn-ghost" : "btn-primary"} onClick={run}>
                <Wand2 size={14} /> {reviewing ? `Generate ${count} more` : "Generate"}
              </button>
            )}
            {reviewing && (
              <button className="btn-primary" disabled={running || keep.size === 0} onClick={add}>
                Add {keep.size} place{keep.size === 1 ? "" : "s"}
              </button>
            )}
          </div>
        </footer>
      </div>
    </Modal>
  );
}
