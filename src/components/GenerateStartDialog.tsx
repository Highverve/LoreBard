import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Loader2, Sparkles, Square, Wand2, X } from "lucide-react";
import type { ID } from "../types";
import { useStore } from "../store";
import { startStory } from "../lib/engine";
import { usualDifficulty } from "../lib/difficulty";
import { rulesOf } from "../lib/rules";
import { DifficultySelect } from "./DifficultyPage";
import { worldCast } from "../lib/scene";
import { HYPOTHETICALS, WEALTH, generatePlayer, suggestWhoYouAre, writeOpening, type StartAnswers } from "../lib/startgen";
import { Avatar } from "./Avatar";
import { StartWhen } from "./StartWhen";
import { Birthday } from "./Birthday";
import { bornYearsBefore, calendarOf } from "../lib/calendar";
import { YOUNGEST_PLAYED } from "../lib/minors";

const GENDERS = ["", "Male", "Female"];
const AGES = ["", "Young", "Adult", "Middle-aged", "Old"];

const blank = (worldId: string): StartAnswers => ({
  worldId,
  locationId: "",
  name: "",
  gender: "",
  age: "",
  looks: "",
  personality: "",
  occupation: "",
  wealth: "modest",
  answers: HYPOTHETICALS.map(() => undefined),
  situation: "",
  companionIds: [],
});

/**
 * Generate start: a few simple questions, then the player's character, the
 * opening situation and where it happens are made, and the adventure begins
 * there with any companions ticked.
 */
export function GenerateStartDialog({ worldId, open, onClose }: { worldId?: ID; open: boolean; onClose: () => void }) {
  const worlds = useStore((s) => s.worlds);
  const characters = useStore((s) => s.characters);
  const settings = useStore((s) => s.settings);
  const saveCharacter = useStore((s) => s.saveCharacter);
  const generating = useStore((s) => s.generating !== null);
  const worldList = Object.values(worlds).filter((w) => w.wizardStep === undefined).sort((a, b) => a.name.localeCompare(b.name));
  const [a, setA] = useState<StartAnswers>(() => blank(""));
  const [running, setRunning] = useState<string | null>(null);
  /** When it starts; null = the world's present. */
  const [startTime, setStartTime] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const set = (patch: Partial<StartAnswers>) => setA((x) => ({ ...x, ...patch }));

  useEffect(() => {
    if (!open) return;
    setA(blank((worldList.find((w) => w.id === worldId) ?? worldList[0])?.id ?? ""));
    setStartTime(null);
    setError(null);
    setRunning(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const world = worlds[a.worldId];
  /** Picked here; until then the world's usual one. */
  const [difficulty, setDifficulty] = useState<string>();
  useEffect(() => setDifficulty(undefined), [a.worldId, open]);
  const level = difficulty ?? usualDifficulty(rulesOf(world)).id;
  const cast = useMemo(() => worldCast(characters, a.worldId).sort((x, y) => x.name.localeCompare(y.name)), [characters, a.worldId]);

  const close = () => {
    abort.current?.abort();
    onClose();
  };

  const go = async () => {
    if (!world || running) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setError(null);
    try {
      setRunning("Writing your character…");
      const player = await generatePlayer(settings, world, a, ctrl.signal, startTime ?? undefined);
      if (ctrl.signal.aborted) return;
      setRunning(`Setting the scene for ${player.name}…`);
      const companions = a.companionIds.map((id) => characters[id]).filter(Boolean);
      const opening = await writeOpening(settings, world, player, companions, a, ctrl.signal);
      if (ctrl.signal.aborted) return;
      // They live where the story starts, unless the writer gave them a home already.
      const home = player.homes?.find((h) => h.worldId === world.id);
      const saved = home?.locationIds.length || !opening.locationId ? player : { ...player, homes: [{ worldId: world.id, locationIds: [opening.locationId] }] };
      saveCharacter(saved);
      onClose();
      await startStory({ world, locationId: opening.locationId, playerId: saved.id, companionIds: a.companionIds, scenario: opening.situation, startTime: startTime ?? undefined, difficulty: level });
    } catch (err) {
      if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(null);
    }
  };

  const who = async () => {
    if (!world || running) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setError(null);
    setRunning("Imagining who you are…");
    try {
      const w = await suggestWhoYouAre(settings, world, a, AGES.filter(Boolean), ctrl.signal);
      // A birthday chosen stays; the age made up is only for who has none.
      if (!ctrl.signal.aborted) set(a.born !== undefined ? { ...w, age: "" } : w);
    } catch (err) {
      if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(null);
    }
  };

  const busy = !!running;
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-6"
          onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}
        >
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
            className="flex max-h-full w-full max-w-3xl flex-col rounded-2xl border border-white/8 bg-ink-900 shadow-2xl"
          >
            <header className="flex items-center gap-3 border-b border-white/5 px-5 py-4">
              <span className="flex size-9 items-center justify-center rounded-xl bg-ember/15 text-ember">
                <Wand2 size={18} />
              </span>
              <div className="flex-1">
                <h2 className="font-display text-lg">Generate a start</h2>
                <p className="text-xs text-muted">A few questions about who you are. Everything left empty is made up for you.</p>
              </div>
              <button className="icon-btn" onClick={close} title="Close">
                <X size={16} />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto">
            <fieldset disabled={busy} className="min-w-0 space-y-5 p-5">
              {worldList.length === 0 ? (
                <p className="rounded-xl border border-white/5 bg-ink-950/40 p-4 text-sm text-muted">Create a world first, in the Worlds tab.</p>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label">World</label>
                    <select className="field" value={a.worldId} onChange={(e) => (set({ worldId: e.target.value, locationId: "", companionIds: [] }), setStartTime(null))}>
                      {worldList.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label">Begin at</label>
                    <select className="field" value={a.locationId} disabled={!world?.locations.length} onChange={(e) => set({ locationId: e.target.value })}>
                      <option value="">Wherever fits the situation</option>
                      {world?.locations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
              {world && <StartWhen world={world} value={startTime} onChange={setStartTime} />}

              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base text-parchment">Who you are</h3>
                  <button type="button" onClick={who} disabled={!world || generating} className="flex items-center gap-1 text-xs text-ember hover:text-amber-200 disabled:opacity-40" title="Fill in the empty fields; with all of them filled, make someone new">
                    <Sparkles size={12} /> Generate
                  </button>
                </div>
                <div className="grid grid-cols-[1fr_9rem_9rem] gap-3">
                  <div>
                    <label className="label">Name</label>
                    <input className="field" placeholder="Leave empty for one that fits" value={a.name} onChange={(e) => set({ name: e.target.value })} />
                  </div>
                  <div>
                    <label className="label">Gender</label>
                    <select className="field" value={GENDERS.includes(a.gender) ? a.gender : "__own"} onChange={(e) => set({ gender: e.target.value === "__own" ? " " : e.target.value })}>
                      {GENDERS.map((g) => (
                        <option key={g} value={g}>
                          {g || "Any"}
                        </option>
                      ))}
                      <option value="__own">Custom…</option>
                    </select>
                    {!GENDERS.includes(a.gender) && <input className="field mt-1.5" placeholder="Their gender" value={a.gender.trim()} onChange={(e) => set({ gender: e.target.value || " " })} />}
                  </div>
                  <div>
                    <label className="label">Age</label>
                    <select className="field" value={a.born !== undefined ? "__born" : a.age} onChange={(e) => (e.target.value === "__born" ? set({ age: "", born: bornYearsBefore(calendarOf(world), startTime ?? calendarOf(world).present, 25) }) : set({ age: e.target.value, born: undefined }))}>
                      {AGES.map((g) => (
                        <option key={g} value={g}>
                          {g || "Any"}
                        </option>
                      ))}
                      <option value="__born">Choose a birthday…</option>
                    </select>
                  </div>
                </div>
                {a.born !== undefined && world && <Birthday born={a.born} world={world} at={startTime ?? calendarOf(world).present} youngest={YOUNGEST_PLAYED} label="Your birthday" onChange={(born) => set({ born })} />}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label">Occupation</label>
                    <input className="field" placeholder="e.g. disgraced court physician, river smuggler…" value={a.occupation} onChange={(e) => set({ occupation: e.target.value })} />
                  </div>
                  <div>
                    <label className="label">Personality</label>
                    <input className="field" placeholder="e.g. dry-witted, stubborn, soft on strays…" value={a.personality} onChange={(e) => set({ personality: e.target.value })} />
                  </div>
                </div>
                <div>
                  <label className="label">Looks</label>
                  <textarea className="field min-h-20 resize-y" placeholder="e.g. tall and rawboned, scarred hands, a braid gone grey, a patched coat that was fine once…" value={a.looks} onChange={(e) => set({ looks: e.target.value })} />
                </div>
              </section>

              <section className="space-y-3">
                <h3 className="font-display text-base text-parchment">Where you come in</h3>
                <textarea
                  className="field min-h-20 resize-y font-serif"
                  placeholder="What has just happened as you take over: a debt come due, a body in the well, a wedding gone wrong… Or leave it to the narrator."
                  value={a.situation}
                  onChange={(e) => set({ situation: e.target.value })}
                />
                {cast.length > 0 && (
                  <div>
                    <label className="label">With you (optional)</label>
                    <div className="grid max-h-44 grid-cols-3 gap-1.5 overflow-y-auto pr-1">
                      {cast.map((c) => {
                        const on = a.companionIds.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => set({ companionIds: on ? a.companionIds.filter((x) => x !== c.id) : [...a.companionIds, c.id] })}
                            className="flex items-center gap-2 rounded-xl border px-2 py-1.5 text-left transition"
                            style={{ borderColor: on ? `${c.color}66` : "rgba(255,255,255,0.05)", background: on ? `${c.color}14` : "rgba(11,10,15,0.4)" }}
                          >
                            <Avatar name={c.name} color={c.color} src={c.avatar} size={26} />
                            <span className="min-w-0 flex-1 truncate text-xs">{c.name}</span>
                            {on && <Check size={12} />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              <section>
                <label className="label">Wealth</label>
                <div className="flex rounded-lg bg-ink-950/70 p-0.5 text-xs">
                  {WEALTH.map((w) => (
                    <button key={w.key} type="button" title={w.about} onClick={() => set({ wealth: w.key })} className={`flex-1 rounded-md px-2 py-1 transition-colors ${a.wealth === w.key ? "bg-ember text-ink-950" : "text-muted hover:text-parchment"}`}>
                      {w.label}
                    </button>
                  ))}
                </div>
              </section>

              <section className="space-y-3">
                <div>
                  <h3 className="font-display text-base text-parchment">What would you do?</h3>
                  <p className="text-[11px] text-muted">Your answers decide what you're good at. Skip any you like.</p>
                </div>
                {HYPOTHETICALS.map((q, i) => (
                  <div key={q.ask}>
                    <p className="mb-1.5 font-serif text-sm text-parchment/90">{q.ask}</p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {q.answers.map((ans, n) => {
                        const on = a.answers[i] === n;
                        return (
                          <button
                            key={ans.text}
                            type="button"
                            onClick={() => set({ answers: a.answers.map((x, j) => (j === i ? (on ? undefined : n) : x)) })}
                            className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${on ? "border-ember/50 bg-ember/10 text-amber-100" : "border-white/5 bg-ink-950/40 text-parchment/75 hover:border-white/15"}`}
                          >
                            <span className={`flex size-3.5 shrink-0 items-center justify-center rounded-full border ${on ? "border-ember bg-ember text-ink-950" : "border-white/25"}`}>{on && <Check size={9} strokeWidth={3} />}</span>
                            {ans.text}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </section>

              <label className="flex items-center gap-2 text-sm text-muted">
                Difficulty
                <DifficultySelect rules={rulesOf(world)} value={level} onChange={setDifficulty} className="field w-36 py-1.5" />
              </label>

              {error && <p className="rounded-xl border border-blood/30 bg-blood/10 p-3 text-xs text-rose-200">{error}</p>}
            </fieldset>
            </div>

            <footer className="flex items-center justify-end gap-2 border-t border-white/5 px-5 py-4">
              {running && (
                <span className="mr-auto flex items-center gap-2 text-sm text-muted">
                  <Loader2 size={14} className="animate-spin text-ember" /> {running}
                </span>
              )}
              <button className="btn-ghost" onClick={() => (running ? abort.current?.abort() : close())}>
                {running ? (
                  <>
                    <Square size={13} /> Stop
                  </>
                ) : (
                  "Cancel"
                )}
              </button>
              <button className="btn-primary" disabled={!world || busy || generating} onClick={go}>
                <Sparkles size={15} /> Generate & begin
              </button>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
