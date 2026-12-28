/**
 * The Curated tab of "Generate a world": one page of questions, then the
 * whole world made start to finish (see lib/curated.ts), its progress shown
 * step by step on the right.
 */
import { useRef, useState } from "react";
import { Check, Globe2, Loader2, MapPin, Play, Wand2 } from "lucide-react";
import type { CuratedPlan, ID, World, WorldFeel } from "../types";
import { useStore } from "../store";
import { useImage } from "../lib/images";
import { itemsForWorld } from "../lib/items";
import { CURATED_STAGES, curatedPlaces, curatedSeconds, runCurated, type CuratedStage } from "../lib/curated";
import { generatePremise, placeCounts } from "../lib/worldgen";
import { durationRange } from "../lib/pace";
import { drawPictures } from "../lib/drawMissing";
import { Field } from "./form";
import { Empty, FeelFields, Range, RunDetail, Split } from "./wizardParts";

export function CuratedPage(p: {
  feel: WorldFeel;
  setFeel: (fn: (f: WorldFeel) => WorldFeel) => void;
  plan: CuratedPlan;
  setPlan: (plan: CuratedPlan) => void;
  /** Names other worlds use, not to be borrowed. */
  avoid: () => string[];
  /** Shared with the modal, so closing it stops the run. */
  abort: React.RefObject<AbortController | null>;
  running: string | null;
  setRunning: (line: string | null) => void;
  /** A world finished: show what was made. */
  onDone: (worldId: ID) => void;
}) {
  const { feel, plan } = p;
  const worlds = useStore((s) => s.worlds);
  const settings = useStore((s) => s.settings);
  const [worldId, setWorldId] = useState<ID | null>(null);
  const [stage, setStage] = useState<CuratedStage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<{ image: string; label: string }>();
  const ideaBusy = useRef(false);
  const busy = !!p.running;
  const world = worldId ? worlds[worldId] : undefined;
  const unfinished = Object.values(worlds).filter((w) => w.curated && w.wizardStep !== undefined && w.id !== worldId);
  const [low, high] = placeCounts(curatedPlaces(plan));
  const [lowSecs, highSecs] = curatedSeconds(plan, feel);

  const run = async (from: World | null) => {
    const ctrl = new AbortController();
    p.abort.current = ctrl;
    setError(null);
    setLast(undefined);
    setWorldId(from?.id ?? null);
    p.setRunning("Starting…");
    try {
      const res = await runCurated({
        worldId: from?.id ?? null,
        feel: from?.feel ?? feel,
        plan: from?.curated ?? plan,
        avoid: p.avoid(),
        signal: ctrl.signal,
        onWorld: setWorldId,
        onStage: setStage,
        onProgress: (line) => p.setRunning(line),
        drawPictures: (id, signal, onProgress) =>
          drawPictures({ worldId: id, kinds: ["world", "places", "characters", "creatures", "items"], signal, prompts: {}, onPrompts: () => {}, onProgress, onDrawn: (image, label) => setLast({ image, label }) }),
      });
      if (res.skipped) console.warn(`Curated world: ${res.skipped} left out after failing twice`);
      p.onDone(res.worldId);
    } catch (err) {
      if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      p.setRunning(null);
      setStage(null);
    }
  };

  const idea = async () => {
    if (ideaBusy.current) return;
    ideaBusy.current = true;
    const ctrl = new AbortController();
    p.abort.current = ctrl;
    p.setRunning("Thinking of an idea…");
    setError(null);
    try {
      const text = await generatePremise(settings, feel, ctrl.signal, p.avoid());
      if (text) p.setFeel((f) => ({ ...f, premise: text }));
    } catch (err) {
      if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      ideaBusy.current = false;
      p.setRunning(null);
    }
  };

  const started = busy && stage !== null;
  return (
    <Split
      left={
        <>
          {unfinished.length > 0 && !busy && (
            <div className="rounded-xl border border-arcane/25 bg-arcane/10 p-3 text-xs">
              <div className="mb-1.5 text-arcane">Carry on making</div>
              {unfinished.map((w) => (
                <button key={w.id} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-parchment hover:bg-white/5" onClick={() => run(w)}>
                  <Play size={12} className="text-arcane" /> <span className="flex-1 truncate">{w.name}</span>
                  <span className="text-muted">next: {CURATED_STAGES[Math.min(w.wizardStep ?? 0, CURATED_STAGES.length - 1)].label}</span>
                </button>
              ))}
            </div>
          )}
          <fieldset disabled={busy} className="space-y-4">
            <FeelFields feel={feel} setFeel={(f) => p.setFeel(() => f)} busy={busy} onIdea={idea} />
            <Range label="Top-level places" value={plan.top} onChange={(v) => p.setPlan({ ...plan, top: v })} />
            <Field label="Levels" hint="1 = lands only; 2 = what's in them (towns, sites); 3 = what's in those (taverns, rooms).">
              <div className="flex rounded-lg bg-ink-950/70 p-0.5 text-xs">
                {[1, 2, 3].map((d) => (
                  <button key={d} type="button" onClick={() => p.setPlan({ ...plan, depth: d })} className={`flex-1 rounded-md px-3 py-1 transition-colors ${plan.depth === d ? "bg-ember text-ink-950" : "text-muted hover:text-parchment"}`}>
                    {d}
                  </button>
                ))}
              </div>
            </Field>
            <label className="flex items-center gap-2 text-xs text-parchment">
              <input type="checkbox" className="accent-amber-500" checked={plan.pictures} onChange={(e) => p.setPlan({ ...plan, pictures: e.target.checked })} />
              Draw pictures of everything{settings.images.enabled ? "" : " (pictures are off in Settings)"}
            </label>
            <label className="flex items-center gap-2 text-xs text-parchment" title="People here are measured by words of this world's own, in place of Strength, Dexterity and the rest">
              <input type="checkbox" className="accent-amber-500" checked={!!plan.ownAttributes} onChange={(e) => p.setPlan({ ...plan, ownAttributes: e.target.checked || undefined })} />
              Its own attributes, not the classic six
            </label>
            <label className="flex items-center gap-2 text-xs text-parchment" title="Chests, doors, lights and the like, for each place where things happen. Places without get theirs when a story first arrives">
              <input type="checkbox" className="accent-amber-500" checked={!plan.noThings} onChange={(e) => p.setPlan({ ...plan, noThings: !e.target.checked || undefined })} />
              Objects in its places
            </label>
          </fieldset>
          <p className="text-xs text-muted">
            {low === high ? low : `${low}–${high}`} places, and people, creatures, items and quests to match: {durationRange(lowSecs, highSecs)}.
          </p>
          {!started && <RunDetail running={p.running} />}
          <button className="btn-primary w-full justify-center" disabled={busy} onClick={() => run(null)}>
            <Wand2 size={14} /> Generate the world
          </button>
          {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">{error} {world ? "Carry on from the list above to pick up where it stopped." : ""}</p>}
        </>
      }
      right={started || (world && !busy) ? <Progress world={world} stage={stage} running={p.running} last={last} /> : (
        <Empty icon={<Globe2 size={28} className="text-arcane" />}>
          Set the feel and the size, then generate: the world, its places, items, people, creatures and quests are all made in one go
          {plan.pictures ? ", then drawn" : ""}, with no more questions. How many of each depends on how many places it gets. Everything can be changed afterwards in its own tab.
        </Empty>
      )}
    />
  );
}

/** The run's steps, done and to come, with how much has been made so far. */
function Progress({ world, stage, running, last }: { world?: World; stage: CuratedStage | null; running: string | null; last?: { image: string; label: string } }) {
  const items = useStore((s) => s.items);
  const characters = useStore((s) => s.characters);
  const monsters = useStore((s) => s.monsters);
  const quests = useStore((s) => s.quests);
  const lastUrl = useImage(last?.image);
  const id = world?.id;
  const t = world?.curated?.targets;
  const made: Record<CuratedStage, string> = {
    world: world ? world.name : "",
    places: world?.locations.length ? `${world.locations.length} places` : "",
    time: world?.calendar ? `${world.calendar.segments.length} ${world.calendar.segments.some((x) => x.parts?.length) ? "seasons" : "parts"} of the year, ${world.calendar.moons.length} moon${world.calendar.moons.length === 1 ? "" : "s"}` : "",
    climate: world?.climate ? `${world.climate.climates.length} climate${world.climate.climates.length === 1 ? "" : "s"}` : "",
    culture: world?.names?.length || world?.history?.length || world?.holidays?.length ? `${world.names?.length ?? 0} kinds of names, ${world.history?.length ?? 0} events, ${world.holidays?.length ?? 0} holidays` : "",
    travel: world?.travel?.landmarks ? `${world.travel.landmarks.length} landmarks` : "",
    rules: world?.rules ? `${world.rules.races?.length ?? 1} races, ${world.rules.bars.length} bars, ${world.rules.effects.length} effects, ${world.rules.actions.length} actions` : "",
    items: id ? `${itemsForWorld(Object.values(items), id).filter((i) => i.worldIds?.includes(id)).length}${t ? ` of ${t.itemsEach * t.categories.length}` : ""}` : "",
    characters: id ? `${Object.values(characters).filter((c) => c.homes?.some((h) => h.worldId === id)).length}${t ? ` of ${t.characters}` : ""}` : "",
    creatures: id ? `${Object.values(monsters).filter((m) => m.worldIds.includes(id)).length}${t ? ` of ${t.creatures}` : ""}` : "",
    quests: id ? `${Object.values(quests).filter((q) => q.worldId === id).length}${t ? ` of ${t.quests}` : ""}` : "",
    pictures: world?.curated?.pictures === false ? "not asked for" : "",
  };
  const at = stage ? CURATED_STAGES.findIndex((s) => s.key === stage) : (world?.wizardStep ?? 0);
  return (
    <div className="mx-auto flex h-full max-w-xl flex-col justify-center gap-5">
      {world && (
        <div className="text-center">
          <div className="font-display text-2xl text-parchment">{world.name}</div>
          <p className="mt-1 font-serif text-sm text-parchment/70">{world.description}</p>
        </div>
      )}
      <ol className="space-y-1.5">
        {CURATED_STAGES.map((s, i) => {
          const done = i < at || (world?.wizardStep ?? 0) > i;
          const now = stage === s.key;
          return (
            <li key={s.key} className={`flex items-center gap-3 rounded-xl border px-3 py-2 text-sm ${now ? "border-ember/40 bg-ember/8" : done ? "border-white/5 bg-ink-950/40" : "border-white/5 opacity-45"}`}>
              <span className="flex size-5 shrink-0 items-center justify-center">
                {now ? <Loader2 size={15} className="animate-spin text-ember" /> : done ? <Check size={15} className="text-emerald-300" /> : <MapPin size={13} className="text-muted" />}
              </span>
              <span className="w-24 shrink-0 text-parchment">{s.label}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted" title={now && running ? running : undefined}>
                {now && running ? running : made[s.key]}
              </span>
              {(now || done) && made[s.key] && now && <span className="shrink-0 text-xs tabular-nums text-parchment/70">{made[s.key]}</span>}
            </li>
          );
        })}
      </ol>
      {lastUrl && last && (
        <div className="flex items-center gap-3 self-center">
          <img src={lastUrl} alt={last.label} className="h-28 rounded-lg border border-white/10 object-contain" />
          <span className="text-xs text-muted">Last drawn: {last.label}</span>
        </div>
      )}
    </div>
  );
}
