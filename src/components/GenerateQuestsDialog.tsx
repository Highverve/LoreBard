import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Link2, Loader2, MapPin, RefreshCw, Square, Trash2, Wand2, X } from "lucide-react";
import type { ID, QuestTier } from "../types";
import { useStore } from "../store";
import { Modal } from "./PortraitGrid";
import { Field } from "./form";
import { LocationTreePicker } from "./LocationTreePicker";
import { QUEST_LENGTHS, QUEST_REACHES, QUEST_TIERS, blankQuest, tierInfo, type QuestLength, type QuestReach } from "../lib/quests";
import { generateQuestIdeas, questMaterials, replaceQuestIdea, rewardsTaken, writeQuest, type QuestIdea } from "../lib/questgen";
import { itemsForWorld } from "../lib/items";
import { monstersForWorld } from "../lib/monsters";
import { AT_ONCE, inParallel } from "../lib/pool";
import { batchEstimate, duration, estimate, tally } from "../lib/pace";


const MAX = 8;

/**
 * "Generate quests": a quick list of ideas to tick, then steps, notes and
 * rewards written only for the ticked ones. As a quest line, the ideas are
 * the parts of one story, each requiring the one before.
 */
export function GenerateQuestsDialog({ open, onClose, defaultWorldId }: { open: boolean; onClose: () => void; defaultWorldId?: ID }) {
  const worlds = useStore((s) => s.worlds);
  const settings = useStore((s) => s.settings);
  const [direction, setDirection] = useState("");
  const [count, setCount] = useState(4);
  const [worldId, setWorldId] = useState(defaultWorldId ?? "");
  const [tier, setTier] = useState<QuestTier | "">("");
  const [line, setLine] = useState(false);
  const [length, setLength] = useState<QuestLength | "">("");
  const [reach, setReach] = useState<QuestReach>("region");
  const [places, setPlaces] = useState<ID[]>([]);
  const [ideas, setIdeas] = useState<QuestIdea[]>([]);
  const [arc, setArc] = useState<string | undefined>();
  const [keep, setKeep] = useState<Set<number>>(new Set());
  const [running, setRunning] = useState(false);
  const [writing, setWriting] = useState<{ done: number; total: number; titles: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  /** Parts of the current quest line already saved, so a retry carries on from the last one. */
  const chain = useRef<{ ideas: QuestIdea[]; lastId?: ID }>({ ideas: [] });

  useEffect(() => {
    if (!open) return;
    setWorldId(defaultWorldId && worlds[defaultWorldId] ? defaultWorldId : Object.keys(worlds)[0] ?? "");
    setPlaces([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultWorldId]);

  const world = worlds[worldId];
  const materials = () => {
    const s = useStore.getState();
    // Characters you play aren't quest givers: they're the ones who take the quests.
    const players = new Set(Object.values(s.chats).map((c) => c.playerCharacterId));
    return questMaterials(world!, Object.values(s.characters).filter((c) => !players.has(c.id)),itemsForWorld(Object.values(s.items), worldId), monstersForWorld(Object.values(s.monsters), worldId), places);
  };

  const close = () => {
    abort.current?.abort();
    setIdeas([]);
    setKeep(new Set());
    setArc(undefined);
    setError(null);
    setRunning(false);
    setWriting(null);
    chain.current = { ideas: [] };
    onClose();
  };

  const run = async () => {
    if (!world) return;
    abort.current = new AbortController();
    setRunning(true);
    setError(null);
    // A quest line is one story: a new run replaces it instead of adding to it.
    if (line) {
      chain.current = { ideas: [] };
      setIdeas([]);
      setKeep(new Set());
    }
    try {
      const existing = Object.values(useStore.getState().quests).filter((q) => q.worldId === worldId).map((q) => q.title);
      const res = await generateQuestIdeas({
        settings,
        materials: materials(),
        direction,
        tier: tier || undefined,
        count: Math.max(line ? 2 : 1, Math.min(MAX, count)),
        line,
        existingTitles: [...existing, ...(line ? [] : ideas.map((i) => i.title))],
        signal: abort.current.signal,
      });
      const first = line ? 0 : ideas.length;
      setArc(res.arc);
      setIdeas((d) => (line ? res.ideas : [...d, ...res.ideas]));
      setKeep((k) => {
        const n = new Set(line ? [] : k);
        res.ideas.forEach((_, i) => n.add(first + i));
        return n;
      });
    } catch (err) {
      if (!abort.current.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const save = async () => {
    if (!world) return;
    const picked = ideas.filter((_, i) => keep.has(i));
    abort.current = new AbortController();
    const signal = abort.current.signal;
    const m = materials();
    setIdeas(picked);
    setKeep(new Set(picked.map((_, i) => i)));
    setRunning(true);
    setError(null);
    const failed: string[] = [];
    let lastError = "";
    // Separate quests go several at a time (see lib/pool); a quest line's parts go in order.
    const doing = new Set<string>();
    let done = 0;
    const show = () => setWriting({ done, total: picked.length, titles: [...doing] });
    const learn = tally("quest", !line && picked.length > 1);
    await inParallel(picked, line ? 1 : AT_ONCE, async (idea) => {
      doing.add(idea.title);
      show();
      try {
        const body = await writeQuest(settings, idea, m, { before: line ? chain.current.ideas : [], length: length || undefined, reach, takenRewards: rewardsTaken(useStore.getState().quests, worldId), signal });
        if (signal.aborted) return;
        done++;
        const q = {
          ...blankQuest(worldId, idea.tier),
          title: idea.title,
          hook: idea.hook,
          giverId: idea.giverId,
          locationId: idea.locationId,
          ...body,
          // Each part of a quest line waits for the part before it.
          requires: line && chain.current.lastId ? [chain.current.lastId] : [],
          arc: line ? arc : undefined,
        };
        useStore.getState().saveQuest(q);
        if (line) chain.current = { ideas: [...chain.current.ideas, idea], lastId: q.id };
        setIdeas((list) => list.filter((x) => x !== idea));
        // Everything still listed was picked, so all of it stays ticked.
        setKeep((k) => new Set([...Array(Math.max(0, k.size - 1)).keys()]));
      } catch (err) {
        if (signal.aborted) return;
        failed.push(idea.title);
        lastError = err instanceof Error ? err.message : String(err);
        // A quest line can't skip a part: the rest would follow from something that isn't there.
        if (line) throw err;
      } finally {
        doing.delete(idea.title);
        show();
      }
    }, signal).catch(() => {});
    learn(done);
    setWriting(null);
    setRunning(false);
    if (!signal.aborted && !failed.length) close();
    else if (failed.length) setError(`Couldn't write ${failed.join(", ")} (${lastError}). The others are saved; save again to retry${line ? " as the next part of the line" : ""}.`);
  };

  const toggle = (i: number) =>
    setKeep((k) => {
      const n = new Set(k);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  /** A new quest in place of idea `i`; in a quest line, one that fits between the parts around it. */
  const [redoing, setRedoing] = useState<number | null>(null);
  const replace = async (i: number) => {
    if (!world) return;
    setRedoing(i);
    setError(null);
    try {
      const parts = [...chain.current.ideas, ...ideas];
      const got = await replaceQuestIdea({
        settings,
        materials: materials(),
        direction,
        old: ideas[i],
        line: line ? { arc, parts, index: chain.current.ideas.length + i } : undefined,
        existingTitles: [...Object.values(useStore.getState().quests).filter((q) => q.worldId === worldId).map((q) => q.title), ...ideas.filter((_, j) => j !== i).map((x) => x.title)],
      });
      if (got) setIdeas((d) => d.map((x, j) => (j === i ? got : x)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRedoing(null);
    }
  };
  const remove = (i: number) => {
    setIdeas((d) => d.filter((_, j) => j !== i));
    setKeep((k) => new Set([...k].filter((j) => j !== i).map((j) => (j > i ? j - 1 : j))));
  };
  const worldList = Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));
  const reviewing = ideas.length > 0;
  const locked = running || reviewing;
  const placeName = (id?: ID) => world?.locations.find((l) => l.id === id)?.name;
  const giverName = (id?: ID) => (id ? useStore.getState().characters[id]?.name : undefined);

  return (
    <Modal open={open} onClose={() => !running && close()} width="max-w-3xl">
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-white/5 px-5 py-3">
          <Wand2 size={18} className="text-ember" />
          <h2 className="font-display text-xl text-parchment">Generate quests</h2>
          <button className="icon-btn ml-auto" onClick={close}>
            <X size={16} />
          </button>
        </header>

        <div className="max-h-[45vh] space-y-3 overflow-y-auto border-b border-white/5 p-5">
          <Field label="What about" hint="Optional: a theme, a conflict, a kind of task. Leave it empty and they come from the world and its people.">
            <input
              className="field"
              autoFocus
              placeholder='e.g. "Guild politics and forged contracts", "Trouble in the ash forest"'
              value={direction}
              disabled={running}
              onChange={(e) => setDirection(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !running && world && run()}
            />
          </Field>
          <div className="grid grid-cols-4 gap-2">
            <Field label="World">
              <select className="field" value={worldId} disabled={locked} onChange={(e) => (setWorldId(e.target.value), setPlaces([]))}>
                {worldList.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Tier">
              <select className={`field ${tier ? tierInfo(tier).text : ""}`} value={tier} disabled={running} onChange={(e) => setTier(e.target.value as QuestTier | "")}>
                <option value="">{line ? "Main or side" : "Any"}</option>
                {QUEST_TIERS.filter((t) => !line || t.key !== "errand").map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={line ? "Parts" : "How many"}>
              <input
                type="number"
                min={line ? 2 : 1}
                max={MAX}
                className="field tabular-nums"
                value={count}
                disabled={running}
                onChange={(e) => setCount(Math.max(1, Math.min(MAX, Number(e.target.value) || 1)))}
              />
            </Field>
            <Field label="Kind">
              <button
                className={`field flex items-center gap-2 text-left ${line ? "border-ember/40 text-ember" : ""}`}
                disabled={running}
                title="A quest line: one story told in several quests, each unlocked by the one before"
                onClick={() => {
                  setLine(!line);
                  if (!line && tier === "errand") setTier("");
                  if (!line && count < 2) setCount(3);
                  setIdeas([]);
                  setKeep(new Set());
                }}
              >
                <Link2 size={14} /> {line ? "Quest line" : "Separate quests"}
              </button>
            </Field>
          </div>
          <div className="grid grid-cols-4 gap-2">
            <Field label="Length" hint="Steps per quest, within its tier.">
              <select className="field" value={length} disabled={running} onChange={(e) => setLength(e.target.value as QuestLength | "")}>
                <option value="">Usual for the tier</option>
                {QUEST_LENGTHS.map((l) => (
                  <option key={l.key} value={l.key}>
                    {l.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Reach" className="col-span-3" hint={QUEST_REACHES.find((r) => r.key === reach)?.about}>
              <div className="flex gap-1.5">
                {QUEST_REACHES.map((r) => (
                  <button key={r.key} disabled={running} className={`field flex-1 py-2 text-center text-sm transition ${reach === r.key ? "border-ember/50 text-ember" : "text-muted hover:text-parchment"}`} onClick={() => setReach(r.key)}>
                    {r.label}
                  </button>
                ))}
              </div>
            </Field>
          </div>
          {world && (
            <Field label="Found in" hint="Where they start and who gives them. None picked: anywhere in the world.">
              <LocationTreePicker locations={world.locations} selected={places} onChange={setPlaces} disabled={locked} />
            </Field>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          {!reviewing && !running && (
            <p className="py-8 text-center text-sm text-muted">
              {line
                ? "First the parts of one story to look over. Steps, notes and rewards are written when you save, each part unlocked by the one before."
                : "First a quick list of quests to pick from. Steps, notes and rewards are written when you save, for the ones you keep."}
            </p>
          )}
          {reviewing && line && arc && (
            <div className="mb-2 flex items-center gap-2 text-xs uppercase tracking-wider text-muted">
              <Link2 size={12} /> {arc}
            </div>
          )}
          <div className="space-y-1.5">
            {ideas.map((d, i) => {
              const t = tierInfo(d.tier);
              const on = !!writing || keep.has(i);
              return (
                <div
                  key={`${d.title}-${i}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => !running && redoing === null && toggle(i)}
                  className={`group flex w-full cursor-pointer gap-3 rounded-xl border p-2.5 text-left transition ${on ? `${t.border} bg-ink-950/40` : "border-white/5 opacity-45"}`}
                >
                  <span className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border ${on ? "border-ember bg-ember text-ink-950" : "border-white/25"}`}>
                    {on && <Check size={12} strokeWidth={3} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      {line && <span className="text-xs text-muted">Part {chain.current.ideas.length + i + 1}</span>}
                      <span className="font-semibold text-parchment">{d.title}</span>
                      <span className={`text-xs ${t.text}`}>{t.label}</span>
                      {giverName(d.giverId) && <span className="text-xs text-muted">from {giverName(d.giverId)}</span>}
                      {placeName(d.locationId) && (
                        <span className="flex items-center gap-0.5 text-xs text-muted">
                          <MapPin size={10} /> {placeName(d.locationId)}
                        </span>
                      )}
                      {writing?.titles.includes(d.title) && <Loader2 size={12} className="ml-auto animate-spin self-center text-ember" />}
                    </div>
                    <p className="font-serif text-[13px] leading-snug text-parchment/75">{d.hook}</p>
                  </div>
                  {!running && (
                    <div className="flex shrink-0 flex-col gap-0.5 opacity-0 transition group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
                      <button className="icon-btn p-1" title={line ? `Write part ${chain.current.ideas.length + i + 1} again, to fit the parts around it` : `Replace ${d.title}`} disabled={redoing !== null} onClick={() => replace(i)}>
                        {redoing === i ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                      </button>
                      <button className="icon-btn p-1 hover:text-rose-300" title={`Delete ${d.title}`} disabled={redoing !== null} onClick={() => remove(i)}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                  {line && i < ideas.length - 1 && <ArrowRight size={12} className="mt-1 shrink-0 rotate-90 text-muted/50" />}
                </div>
              );
            })}
          </div>
          {running && (
            <div className="flex items-center gap-2 py-3 text-sm text-muted">
              <Loader2 size={14} className="animate-spin" />
              {writing ? `Writing ${writing.titles.join(", ")} (${writing.done} of ${writing.total} done), ${duration((line ? estimate([["quest", writing.total - writing.done]]) : batchEstimate("quest", writing.total - writing.done)))} left…` : line ? "Planning the quest line…" : "Thinking up quests…"}
            </div>
          )}
          {error && <p className="mt-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        </div>

        <footer className="flex items-center gap-2 border-t border-white/5 px-5 py-3">
          {reviewing && !running && !line && (
            <>
              <button className="btn-ghost" onClick={() => setKeep(new Set(ideas.map((_, i) => i)))}>
                All
              </button>
              <button className="btn-ghost" onClick={() => setKeep(new Set())}>
                None
              </button>
            </>
          )}
          {reviewing && line && !running && <span className="text-xs text-muted">Unticked parts are left out; the rest stay in order.</span>}
          <div className="ml-auto flex gap-2">
            {running ? (
              <button className="btn-ghost" onClick={() => abort.current?.abort()}>
                <Square size={13} /> Stop
              </button>
            ) : (
              <button className={reviewing ? "btn-ghost" : "btn-primary"} disabled={!world} onClick={run}>
                <Wand2 size={14} /> {reviewing ? (line ? "Try another" : `Generate ${count} more`) : "Generate"}
              </button>
            )}
            {reviewing && (
              <button className="btn-primary" disabled={running || keep.size === 0} onClick={save} title="Writes each one's steps, notes and reward, then saves it">
                Save {keep.size} quest{keep.size === 1 ? "" : "s"}
              </button>
            )}
          </div>
        </footer>
      </div>
    </Modal>
  );
}
