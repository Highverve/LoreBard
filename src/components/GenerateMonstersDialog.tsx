import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Square, Wand2, X } from "lucide-react";
import type { Threat } from "../types";
import { useStore } from "../store";
import { Modal } from "./PortraitGrid";
import { Field } from "./form";
import { MONSTER_TYPES, THREATS, blankMonster, monstersForWorld, threatOf } from "../lib/monsters";
import { generateMonsterIdeas, writeMonster, type MonsterIdea } from "../lib/generate";
import { PALETTE } from "../lib/defaults";
import { carriesFor } from "../lib/creatureitems";
import { AT_ONCE, inParallel } from "../lib/pool";
import { batchEstimate, duration, tally } from "../lib/pace";


const MAX = 30;

/**
 * "Generate monsters": a quick list of ideas to tick, then full stat blocks
 * written only for the ticked ones, each saved as soon as it's done.
 */
export function GenerateMonstersDialog({ open, onClose, defaultWorldId }: { open: boolean; onClose: () => void; defaultWorldId?: string }) {
  const worlds = useStore((s) => s.worlds);
  const settings = useStore((s) => s.settings);
  const monsters = useStore((s) => s.monsters);
  const saveMonster = useStore((s) => s.saveMonster);
  const [direction, setDirection] = useState("");
  const [count, setCount] = useState(6);
  const [worldId, setWorldId] = useState(defaultWorldId ?? "");
  const [threat, setThreat] = useState<Threat | "">("");
  const [type, setType] = useState("");
  const [drafts, setDrafts] = useState<MonsterIdea[]>([]);
  /** While writing stat blocks: how many of how many. */
  const [writing, setWriting] = useState<{ done: number; total: number; names: string[] } | null>(null);
  const [keep, setKeep] = useState<Set<number>>(new Set());
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open) setWorldId(defaultWorldId ?? "");
  }, [open, defaultWorldId]);

  const close = () => {
    abort.current?.abort();
    setDrafts([]);
    setKeep(new Set());
    setError(null);
    setRunning(false);
    setWriting(null);
    onClose();
  };

  const run = async () => {
    abort.current = new AbortController();
    setRunning(true);
    setError(null);
    let seen = drafts.length;
    try {
      await generateMonsterIdeas({
        settings,
        direction,
        count: Math.max(1, Math.min(MAX, count)),
        world: worldId ? worlds[worldId] : undefined,
        threat: threat || undefined,
        type: type || undefined,
        existingNames: [...monstersForWorld(Object.values(monsters), worldId || undefined).map((m) => m.name), ...drafts.map((d) => d.name), ...(worldId ? (worlds[worldId]?.locations ?? []).map((l) => l.name) : [])],
        signal: abort.current.signal,
        onBatch: (batch) => {
          // State updaters run later, so take this batch's first index now.
          const first = seen;
          seen += batch.length;
          setDrafts((d) => [...d, ...batch]);
          setKeep((k) => {
            const n = new Set(k);
            batch.forEach((_, i) => n.add(first + i));
            return n;
          });
        },
      });
    } catch (err) {
      if (!abort.current.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const save = async () => {
    const picked = drafts.filter((_, i) => keep.has(i));
    const world = worldId ? worlds[worldId] : undefined;
    abort.current = new AbortController();
    const signal = abort.current.signal;
    // Only the kept ones stay listed, each leaving as it's saved.
    setDrafts(picked);
    setRunning(true);
    setError(null);
    const failed: string[] = [];
    // Several at a time: together they finish sooner (see lib/pool).
    const doing = new Set<string>();
    let done = 0;
    const show = () => setWriting({ done, total: picked.length, names: [...doing] });
    const learn = tally("creature", picked.length > 1);
    await inParallel(picked, AT_ONCE, async (idea, i) => {
      doing.add(idea.name);
      show();
      try {
        const d = await writeMonster(settings, idea, world, signal, Object.values(useStore.getState().monsters));
        const has = await carriesFor(settings, { ...d, worldIds: worldId ? [worldId] : [] }, world, signal);
        if (signal.aborted) return;
        done++;
        const now = Date.now();
        saveMonster({ ...blankMonster(worldId ? [worldId] : []), ...d, ...has, color: PALETTE[i % PALETTE.length], createdAt: now, updatedAt: now });
        // Saved: off the list, so stopping or a failure leaves only what's still to write.
        setDrafts((list) => list.filter((x) => x !== idea));
      } catch (err) {
        if (signal.aborted) return;
        failed.push(idea.name);
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        doing.delete(idea.name);
        show();
      }
    }, signal);
    learn(done);
    setWriting(null);
    setRunning(false);
    if (!signal.aborted && !failed.length) close();
    else {
      setKeep(new Set());
      if (failed.length) setError(`Couldn't write ${failed.join(", ")}. The others are saved; tick these to try again.`);
    }
  };

  const toggle = (i: number) =>
    setKeep((k) => {
      const n = new Set(k);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  const worldList = Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));
  const reviewing = drafts.length > 0;

  return (
    <Modal open={open} onClose={() => !running && close()} width="max-w-3xl">
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-white/5 px-5 py-3">
          <Wand2 size={18} className="text-ember" />
          <h2 className="font-display text-xl text-parchment">Generate creatures</h2>
          <button className="icon-btn ml-auto" onClick={close}>
            <X size={16} />
          </button>
        </header>

        <div className="space-y-3 border-b border-white/5 p-5">
          <Field label="What to make" hint="The kind of creatures, a theme, where they live. Each one comes out different.">
            <input
              className="field"
              autoFocus
              placeholder='e.g. "Undead of the ash forests", "Beasts a hunter would fear", "Bandits on the old roads"'
              value={direction}
              disabled={running}
              onChange={(e) => setDirection(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !running && direction.trim() && run()}
            />
          </Field>
          <div className="grid grid-cols-4 gap-2">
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
            <Field label="World">
              <select className="field" value={worldId} disabled={running} onChange={(e) => setWorldId(e.target.value)}>
                <option value="">Any world</option>
                {worldList.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Threat">
              <select className={`field ${threat ? threatOf(threat).text : ""}`} value={threat} disabled={running} onChange={(e) => setThreat(e.target.value as Threat | "")}>
                <option value="">From the description</option>
                {THREATS.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Type">
              <select className="field" value={type} disabled={running} onChange={(e) => setType(e.target.value)}>
                <option value="">From the description</option>
                {MONSTER_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {worldId && <p className="text-xs text-muted">What they are, where they lair and how they hunt will draw on {worlds[worldId]?.name}'s lore, and they're saved to that world.</p>}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          {!reviewing && !running && (
            <p className="py-10 text-center text-sm text-muted">
              First a quick list of ideas to pick from. Stats, attacks and behavior are written when you save, for the ones you keep. Portraits are drawn later from the Creatures
              page.
            </p>
          )}
          <div className="space-y-1.5">
            {drafts.map((d, i) => {
              const t = threatOf(d.threat);
              const on = !!writing || keep.has(i);
              return (
                <button
                  key={i}
                  onClick={() => !running && toggle(i)}
                  className={`flex w-full gap-3 rounded-xl border p-2.5 text-left transition ${on ? `${t.border} bg-ink-950/40` : "border-white/5 opacity-45"}`}
                >
                  <span className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border ${on ? "border-ember bg-ember text-ink-950" : "border-white/25"}`}>
                    {on && <Check size={12} strokeWidth={3} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="font-semibold text-parchment">{d.name}</span>
                      <span className={`text-xs ${t.text}`}>{t.label}</span>
                      <span className="text-xs text-muted">{d.type}</span>
                      {writing?.names.includes(d.name) && <Loader2 size={12} className="ml-auto animate-spin self-center text-ember" />}
                    </div>
                    <p className="font-serif text-[13px] leading-snug text-parchment/75">{d.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
          {running && (
            <div className="flex items-center gap-2 py-3 text-sm text-muted">
              <Loader2 size={14} className="animate-spin" />
              {writing ? `Writing stats for ${writing.names.join(", ")} (${writing.done} of ${writing.total} done), ${duration(batchEstimate("creature", writing.total - writing.done))} left…` : `Thinking up creatures… ${drafts.length} so far`}
            </div>
          )}
          {error && <p className="mt-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        </div>

        <footer className="flex items-center gap-2 border-t border-white/5 px-5 py-3">
          {reviewing && !running && (
            <>
              <button className="btn-ghost" onClick={() => setKeep(new Set(drafts.map((_, i) => i)))}>
                All
              </button>
              <button className="btn-ghost" onClick={() => setKeep(new Set())}>
                None
              </button>
            </>
          )}
          <div className="ml-auto flex gap-2">
            {running ? (
              <button className="btn-ghost" onClick={() => abort.current?.abort()}>
                <Square size={13} /> Stop
              </button>
            ) : (
              <button className={reviewing ? "btn-ghost" : "btn-primary"} disabled={!direction.trim()} onClick={run}>
                <Wand2 size={14} /> {reviewing ? `Generate ${count} more` : "Generate"}
              </button>
            )}
            {reviewing && (
              <button className="btn-primary" disabled={running || keep.size === 0} onClick={save} title="Writes each one's stats, attacks and behavior, then saves it">
                Save {keep.size} creature{keep.size === 1 ? "" : "s"}
              </button>
            )}
          </div>
        </footer>
      </div>
    </Modal>
  );
}
