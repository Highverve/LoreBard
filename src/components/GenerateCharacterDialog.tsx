import { worldCast } from "../lib/scene";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, MapPin, Square, Wand2, X } from "lucide-react";
import type { ID } from "../types";
import { useStore } from "../store";
import { Modal } from "./PortraitGrid";
import { Field } from "./form";
import { generateCharacter, generateCharacterIdeas, type CharacterIdea } from "../lib/generate";
import { itemsForWorld } from "../lib/items";
import { RaceSelect } from "./RaceSelect";
import { rulesOf } from "../lib/rules";
import { LocationTreePicker } from "./LocationTreePicker";
import { batchEstimate, duration, tally } from "../lib/pace";
import { AT_ONCE, inParallel } from "../lib/pool";

const MAX = 20;

const IDEAS = ["Townsfolk worth talking to", "A rival party", "Smugglers and dealers", "Guards and officials", "Someone in need"];

/**
 * "Generate characters": a quick list of people (name, role, one line) spread
 * over the places you pick, then full characters written only for the ones
 * you keep, each saved as soon as it's done.
 */
export function GenerateCharacterDialog({
  open,
  onClose,
  defaultWorldId,
  stay,
}: {
  open: boolean;
  onClose: () => void;
  defaultWorldId?: string;
  /** Keep the current view instead of opening the first new character in the editor. */
  stay?: boolean;
}) {
  const worlds = useStore((s) => s.worlds);
  const characters = useStore((s) => s.characters);
  const settings = useStore((s) => s.settings);
  const activeWorldId = useStore((s) => (s.activeChatId ? s.chats[s.activeChatId]?.worldId : undefined));
  const saveCharacter = useStore((s) => s.saveCharacter);
  const setView = useStore((s) => s.setView);

  const worldList = Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));
  const [worldId, setWorldId] = useState("");
  const [places, setPlaces] = useState<ID[]>([]);
  const [race, setRace] = useState<ID | undefined>();
  const [direction, setDirection] = useState("");
  const [count, setCount] = useState(4);
  const [drafts, setDrafts] = useState<CharacterIdea[]>([]);
  const [keep, setKeep] = useState<Set<number>>(new Set());
  const [running, setRunning] = useState(false);
  /** While writing full characters: how many of how many. */
  const [writing, setWriting] = useState<{ done: number; total: number; names: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  // Reset when opened: prefer the given world, then the current chat's, then the first.
  useEffect(() => {
    if (!open) return;
    const pick = [defaultWorldId, activeWorldId, worldList[0]?.id].find((id) => id && worlds[id]) ?? "";
    setWorldId(pick);
    setPlaces([]);
    setRace(undefined);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const world = worlds[worldId];
  // People already living in each place, to see where the cast is thin.
  const characterList = useStore((s) => s.characters);
  const livingIn = useMemo(() => {
    const m = new Map<ID, number>();
    for (const c of Object.values(characterList)) for (const h of c.homes ?? []) if (h.worldId === worldId) for (const id of h.locationIds) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  }, [characterList, worldId]);
  const placeName = (id?: ID) => world?.locations.find((l) => l.id === id)?.name;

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
    if (!world) return;
    abort.current = new AbortController();
    setRunning(true);
    setError(null);
    let seen = drafts.length;
    try {
      let made = 0;
      const learn = tally("characterIdea");
      await generateCharacterIdeas({
        settings,
        world,
        locationIds: places,
        race,
        direction,
        count: Math.max(1, Math.min(MAX, count)),
        existingNames: [...Object.values(characters).map((c) => c.name), ...drafts.map((d) => d.name)],
        cast: worldCast(characters, world.id),
        signal: abort.current.signal,
        onBatch: (batch) => {
          // State updaters run later, so take this batch's first index now.
          const first = seen;
          seen += batch.length;
          made += batch.length;
          setDrafts((d) => [...d, ...batch]);
          setKeep((k) => {
            const n = new Set(k);
            batch.forEach((_, i) => n.add(first + i));
            return n;
          });
        },
      });
      learn(made);
    } catch (err) {
      if (!abort.current.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const save = async () => {
    if (!world) return;
    const picked = drafts.filter((_, i) => keep.has(i));
    abort.current = new AbortController();
    const signal = abort.current.signal;
    // Only the kept ones stay listed, each leaving as it's saved.
    setDrafts(picked);
    setRunning(true);
    setError(null);
    const failed: string[] = [];
    let firstId: ID | undefined;
    // Several at a time: together they finish sooner (see lib/pool).
    const doing = new Set<string>();
    let done = 0;
    const show = () => setWriting({ done, total: picked.length, names: [...doing] });
    const learn = tally("character", picked.length > 1);
    await inParallel(picked, AT_ONCE, async (idea) => {
      doing.add(idea.name);
      show();
      try {
        const c = await generateCharacter({
          world,
          locationId: idea.locationId,
          idea,
          direction,
          settings,
          existingNames: Object.values(useStore.getState().characters).map((x) => x.name),
          cast: worldCast(useStore.getState().characters, world.id),
          catalog: itemsForWorld(Object.values(useStore.getState().items), world.id),
          signal,
        });
        if (signal.aborted) return;
        saveCharacter(c);
        firstId ??= c.id;
        done++;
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
    if (!signal.aborted && !failed.length) {
      if (!stay && firstId) setView({ kind: "characters", editingId: firstId });
      close();
    } else {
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
  const reviewing = drafts.length > 0;
  const locked = running || reviewing;

  return (
    <Modal open={open} onClose={() => !running && close()} width="max-w-3xl">
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-white/5 px-5 py-3">
          <Wand2 size={18} className="text-ember" />
          <h2 className="font-display text-xl text-parchment">Generate characters</h2>
          <button className="icon-btn ml-auto" onClick={close}>
            <X size={16} />
          </button>
        </header>

        <div className="space-y-3 border-b border-white/5 p-5">
          {worldList.length === 0 ? (
            <p className="rounded-xl border border-white/5 bg-ink-950/40 p-4 text-sm text-muted">Create a world first, in the Worlds tab.</p>
          ) : (
            <>
              <Field label="Who to make" hint="Optional. Leave it empty and they'll come from the world and its places.">
                <input
                  className="field"
                  autoFocus
                  placeholder='e.g. "regulars at the tavern", "rival mages", "people who want the player dead"'
                  value={direction}
                  disabled={running}
                  onChange={(e) => setDirection(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && !running && !reviewing && run()}
                />
                {!reviewing && (
                  <div className="mt-2 flex gap-1.5 overflow-hidden whitespace-nowrap">
                    {IDEAS.map((idea) => (
                      <button
                        key={idea}
                        disabled={running}
                        onClick={() => setDirection(idea)}
                        className="shrink-0 rounded-full border border-white/8 px-2.5 py-1 text-[11px] text-muted transition hover:border-ember/30 hover:text-parchment"
                      >
                        {idea}
                      </button>
                    ))}
                  </div>
                )}
              </Field>
              <div className="grid grid-cols-[7rem_1fr_1fr] gap-2">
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
                  <select
                    className="field"
                    value={worldId}
                    disabled={locked}
                    onChange={(e) => {
                      setWorldId(e.target.value);
                      setPlaces([]);
                      setRace(undefined);
                    }}
                  >
                    {worldList.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <RaceSelect world={world} value={race} onChange={setRace} any disabled={running} />
              </div>
              {world && world.locations.length > 0 && (
                <Field label="Found in" hint={places.length ? "They're spread over the picked places, each fitting theirs." : "None picked: anywhere in the world."}>
                  <LocationTreePicker locations={world.locations} selected={places} onChange={setPlaces} disabled={locked} counts={livingIn} note={(n) => `${n} character${n === 1 ? "" : "s"}`} />
                </Field>
              )}
            </>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          {!reviewing && !running && (
            <p className="py-8 text-center text-sm text-muted">
              First a quick list of people to pick from. Their full sheets (looks, personality, greeting, stats, actions and gear) are written when you save, for the ones you
              keep.
            </p>
          )}
          <div className="space-y-1.5">
            {drafts.map((d, i) => {
              const on = !!writing || keep.has(i);
              return (
                <button
                  key={i}
                  onClick={() => !running && toggle(i)}
                  className={`flex w-full gap-3 rounded-xl border p-2.5 text-left transition ${on ? "border-ember/30 bg-ink-950/40" : "border-white/5 opacity-45"}`}
                >
                  <span className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border ${on ? "border-ember bg-ember text-ink-950" : "border-white/25"}`}>
                    {on && <Check size={12} strokeWidth={3} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="font-semibold text-parchment">{d.name}</span>
                      <span className="text-xs text-ember/90">{d.title}</span>
                      <span className="text-xs text-muted capitalize">
                        {d.age} {d.gender} {rulesOf(world).races?.find((r) => r.id === d.race)?.name}
                      </span>
                      {placeName(d.locationId) && (
                        <span className="ml-auto flex shrink-0 items-center gap-1 text-[11px] text-muted">
                          <MapPin size={11} /> {placeName(d.locationId)}
                        </span>
                      )}
                      {writing?.names.includes(d.name) && <Loader2 size={12} className="animate-spin self-center text-ember" />}
                    </div>
                    <p className="font-serif text-[13px] leading-snug text-parchment/75">{d.summary}</p>
                  </div>
                </button>
              );
            })}
          </div>
          {running && (
            <div className="flex items-center gap-2 py-3 text-sm text-muted">
              <Loader2 size={14} className="animate-spin" />
              {writing ? `Writing ${writing.names.join(", ")} (${writing.done} of ${writing.total} done), ${duration(batchEstimate("character", writing.total - writing.done))} left…` : `Thinking up people… ${drafts.length} so far`}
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
              <button className={reviewing ? "btn-ghost" : "btn-primary"} disabled={!world} onClick={run}>
                <Wand2 size={14} /> {reviewing ? `Generate ${count} more` : "Generate"}
              </button>
            )}
            {reviewing && (
              <button className="btn-primary" disabled={running || keep.size === 0} onClick={save} title="Writes each one's full sheet, then saves them as characters">
                Add {keep.size} character{keep.size === 1 ? "" : "s"}
              </button>
            )}
          </div>
        </footer>
      </div>
    </Modal>
  );
}
