import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, Globe2, Loader2, MapPin, Plus, RefreshCw, Sparkles, Square, Star, Wand2, X } from "lucide-react";
import type { ID, Location, World, WorldFeel } from "../types";
import { useStore } from "../store";
import { blankWorld } from "../lib/defaults";
import {
  BIOMES, GENRES, LORE_PARTS, NAMING, THEMES, blankFeel, blankPlaces, feelLine, generatePlaceTree, generateWorld, loreText, namesInUse, placeCalls, placesInside, rewriteWorldPart, withFeel,
  type LorePart, type PlaceOptions, type WorldDraft,
} from "../lib/worldgen";
import { Modal } from "./PortraitGrid";
import { Field, TextArea } from "./form";

/** The wizard's pages, in order. `wizardStep` on a world counts the ones saved. */
const STEPS = [
  { key: "world", title: "World", hint: "Its feel, its name and its lore" },
  { key: "places", title: "Places", hint: "Lands, towns and what's inside them" },
  { key: "done", title: "Done", hint: "What was made" },
] as const;

/** Lore saved as "## History …" sections, back into parts (for resuming). */
function loreParts(text: string): Record<LorePart, string> {
  const out = Object.fromEntries(LORE_PARTS.map((p) => [p.key, ""])) as Record<LorePart, string>;
  for (const block of text.split(/^## /m)) {
    const [head, ...rest] = block.split("\n");
    const p = LORE_PARTS.find((x) => x.title.toLowerCase() === head.trim().toLowerCase());
    if (p) out[p.key] = rest.join("\n").trim();
  }
  return out;
}

/**
 * "Generate a world": a step-by-step wizard. Each step has options, a
 * Generate, and a review; Next saves what's kept into the world, so closing
 * halfway keeps the work and Generate can pick it up again.
 */
export function WorldWizard({ open, onClose }: { open: boolean; onClose: () => void }) {
  const settings = useStore((s) => s.settings);
  const worlds = useStore((s) => s.worlds);
  const characters = useStore((s) => s.characters);
  /** Names of other worlds and their people, not to be borrowed. */
  const avoid = () => namesInUse(Object.values(worlds).filter((w) => w.id !== worldId), Object.values(characters));
  const saveWorld = useStore((s) => s.saveWorld);
  const setView = useStore((s) => s.setView);

  const [page, setPage] = useState(0);
  const [worldId, setWorldId] = useState<ID | null>(null);
  const world = worldId ? worlds[worldId] : undefined;

  // Step 1
  const [feel, setFeel] = useState<WorldFeel>(blankFeel);
  const [draft, setDraft] = useState<WorldDraft | null>(null);
  const [name, setName] = useState("");
  // Step 2
  const [placeOpts, setPlaceOpts] = useState<PlaceOptions>(blankPlaces);
  const [places, setPlaces] = useState<Location[]>([]);
  const [keep, setKeep] = useState<Set<ID>>(new Set());
  const [start, setStart] = useState<ID | null>(null);
  /** Places this wizard saved last time, replaced if Places is saved again. */
  const [savedPlaces, setSavedPlaces] = useState<ID[]>([]);

  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const reset = () => {
    abort.current?.abort();
    setPage(0);
    setWorldId(null);
    setFeel(blankFeel());
    setDraft(null);
    setName("");
    setPlaceOpts(blankPlaces());
    setPlaces([]);
    setKeep(new Set());
    setStart(null);
    setSavedPlaces([]);
    setRunning(null);
    setError(null);
  };
  useEffect(() => {
    if (open) reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = () => {
    abort.current?.abort();
    onClose();
  };

  /** Runs a generation step with Stop, errors and the busy line. */
  const work = async (label: string, fn: (signal: AbortSignal) => Promise<void>) => {
    abort.current = new AbortController();
    setRunning(label);
    setError(null);
    try {
      await fn(abort.current.signal);
    } catch (err) {
      if (!abort.current.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(null);
    }
  };

  // Worlds still being made, to pick up again.
  const unfinished = Object.values(worlds).filter((w) => w.wizardStep !== undefined && w.wizardStep < STEPS.length - 1);
  const resume = (w: World) => {
    reset();
    setWorldId(w.id);
    setFeel(w.feel ?? blankFeel());
    setDraft({ names: [w.name], description: w.description, lore: loreParts(w.lore) });
    setName(w.name);
    setPage(Math.min(w.wizardStep ?? 0, STEPS.length - 1));
  };

  // ---- Saving each step ----
  const saveWorldStep = () => {
    if (!draft) return;
    const base = world ?? blankWorld();
    const w: World = { ...base, name: name.trim() || draft.names[0] || "New World", description: draft.description, lore: loreText(draft.lore), feel, wizardStep: Math.max(base.wizardStep ?? 0, 1), updatedAt: Date.now() };
    saveWorld(w);
    setWorldId(w.id);
  };
  const savePlacesStep = () => {
    if (!world) return;
    const kept = places.filter((p) => keep.has(p.id));
    const others = world.locations.filter((l) => !savedPlaces.includes(l.id));
    const startId = start && keep.has(start) ? start : world.startingLocationId && others.some((l) => l.id === world.startingLocationId) ? world.startingLocationId : kept.find((p) => !p.parentId)?.id;
    saveWorld({ ...world, locations: [...others, ...kept], startingLocationId: startId, wizardStep: Math.max(world.wizardStep ?? 0, 2), updatedAt: Date.now() });
    setSavedPlaces(kept.map((p) => p.id));
  };
  const finish = () => {
    // The latest copy: the step saved a moment ago isn't in this render's `world` yet.
    const w = worldId ? useStore.getState().worlds[worldId] : undefined;
    if (w) saveWorld({ ...w, wizardStep: undefined, updatedAt: Date.now() });
  };

  const step = STEPS[page];
  const canNext = !running && (step.key === "world" ? !!draft && !!(name.trim() || draft.names[0]) : true);
  const next = () => {
    if (step.key === "world") saveWorldStep();
    if (step.key === "places") savePlacesStep();
    const to = page + 1;
    if (STEPS[to]?.key === "done") finish();
    setPage(to);
  };

  return (
    <Modal open={open} onClose={() => !running && close()} width="max-w-6xl" height="h-[min(960px,100%)]">
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-white/5 px-5 py-3">
          <Wand2 size={18} className="text-ember" />
          <h2 className="font-display text-xl text-parchment">Generate a world</h2>
          <span className="text-sm text-muted">
            {step.title} · {step.hint}
          </span>
          {world && <span className="ml-2 truncate rounded-full bg-arcane/15 px-2 py-0.5 text-xs text-arcane">{world.name}</span>}
          <button className="icon-btn ml-auto" title="Close (what's saved stays saved)" onClick={close}>
            <X size={16} />
          </button>
        </header>

        <div className="min-h-0 flex-1">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={step.key} className="h-full" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.18 }}>
              {step.key === "world" && (
                <WorldPage
                  feel={feel}
                  setFeel={setFeel}
                  draft={draft}
                  setDraft={setDraft}
                  name={name}
                  setName={setName}
                  running={running}
                  unfinished={worldId ? [] : unfinished}
                  onResume={resume}
                  onGenerate={() =>
                    work("Imagining the world…", async (signal) => {
                      const d = await generateWorld(settings, feel, signal, avoid());
                      setDraft(d);
                      setName(d.names[0] ?? "");
                    })
                  }
                  onRewrite={(part) =>
                    draft &&
                    work(part === "description" ? "Rewriting the pitch…" : `Rewriting ${LORE_PARTS.find((p) => p.key === part)?.title}…`, async (signal) => {
                      const text = await rewriteWorldPart(settings, feel, draft, name, part, signal, avoid());
                      if (text) setDraft((d) => d && (part === "description" ? { ...d, description: text } : { ...d, lore: { ...d.lore, [part]: text } }));
                    })
                  }
                />
              )}
              {step.key === "places" && world && (
                <PlacesPage
                  world={world}
                  opts={placeOpts}
                  setOpts={setPlaceOpts}
                  places={places}
                  keep={keep}
                  setKeep={setKeep}
                  start={start}
                  setStart={setStart}
                  running={running}
                  onGenerate={() =>
                    work("Imagining places…", async (signal) => {
                      setPlaces([]);
                      setKeep(new Set());
                      setStart(null);
                      // Places saved by this wizard before are replaced, so leave them out of what's "already there".
                      const base = { ...world, locations: world.locations.filter((l) => !savedPlaces.includes(l.id)) };
                      await generatePlaceTree({
                        settings,
                        world: base,
                        options: placeOpts,
                        signal,
                        onBatch: (got, doing) => {
                          if (doing) setRunning(`Imagining ${doing === "the lands of the world" ? doing : `places inside ${doing}`}…`);
                          if (!got.length) return;
                          setPlaces((p) => [...p, ...got]);
                          setKeep((k) => new Set([...k, ...got.map((g) => g.id)]));
                          setStart((s) => s ?? got.find((g) => !g.parentId)?.id ?? null);
                        },
                      });
                    })
                  }
                  onRedo={(parent) =>
                    work(`Imagining places inside ${parent.name}…`, async (signal) => {
                      // Its inside goes, all the way down; new places come in its place.
                      const gone = new Set<ID>();
                      const walk = (id: ID) => places.filter((p) => p.parentId === id).forEach((p) => (gone.add(p.id), walk(p.id)));
                      walk(parent.id);
                      const left = places.filter((p) => !gone.has(p.id));
                      const n = Math.max(placeOpts.inside[0], places.filter((p) => p.parentId === parent.id).length || placeOpts.inside[1]);
                      const kids = await placesInside({ settings, world: { ...withFeel(world), locations: [...world.locations.filter((l) => !savedPlaces.includes(l.id)), ...left] }, parent, count: n, avoid: [...gone].map((id) => places.find((p) => p.id === id)!.name), signal });
                      setPlaces([...left, ...kids]);
                      setKeep((k) => new Set([...[...k].filter((id) => !gone.has(id)), ...kids.map((x) => x.id)]));
                    })
                  }
                />
              )}
              {step.key === "done" && world && (
                <DonePage
                  world={world}
                  onOpen={() => {
                    setView({ kind: "worlds", editingId: world.id });
                    close();
                  }}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {error && <p className="mx-5 mb-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

        <footer className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-t border-white/5 px-5 py-3">
          <div className="flex items-center gap-2">
            {page > 0 && step.key !== "done" && (
              <button className="btn-ghost" disabled={!!running} onClick={() => setPage(page - 1)}>
                <ArrowLeft size={14} /> Back
              </button>
            )}
            {running && (
              <span className="flex min-w-0 items-center gap-2 truncate text-sm text-muted">
                <Loader2 size={14} className="shrink-0 animate-spin" /> {running}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2" title={STEPS.map((s, i) => `${i + 1}. ${s.title}`).join("\n")}>
            {STEPS.map((s, i) => (
              <span key={s.key} className={`h-2 rounded-full transition-all ${i === page ? "w-6 bg-ember" : i < page ? "w-2 bg-ember/50" : "w-2 bg-white/15"}`} />
            ))}
          </div>
          <div className="flex justify-end gap-2">
            {running ? (
              <button className="btn-ghost" onClick={() => abort.current?.abort()}>
                <Square size={13} /> Stop
              </button>
            ) : step.key === "done" ? (
              <button className="btn-primary" onClick={close}>
                Close
              </button>
            ) : (
              <button className="btn-primary" disabled={!canNext} onClick={next} title="Saves this step into the world">
                {step.key === "places" && places.length === 0 ? "Skip" : "Save & next"} <ArrowRight size={14} />
              </button>
            )}
          </div>
        </footer>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

/** Pick any number from a list, and add your own. */
function Chips({ options, value, onChange, placeholder }: { options: string[]; value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [typed, setTyped] = useState("");
  const all = [...options, ...value.filter((v) => !options.includes(v))];
  const flip = (o: string) => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o]);
  const add = () => {
    const t = typed.trim();
    if (t && !value.some((v) => v.toLowerCase() === t.toLowerCase())) onChange([...value, t]);
    setTyped("");
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map((o) => (
        <button
          key={o}
          type="button"
          onClick={() => flip(o)}
          className={`rounded-full border px-2.5 py-1 text-xs transition ${value.includes(o) ? "border-ember/60 bg-ember/15 text-amber-100" : "border-white/10 text-muted hover:border-white/20 hover:text-parchment"}`}
        >
          {o}
        </button>
      ))}
      <span className="flex items-center rounded-full border border-dashed border-white/15 pl-2.5">
        <input
          className="w-28 bg-transparent py-1 text-xs outline-none placeholder:text-muted/60"
          placeholder={placeholder ?? "Add your own"}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
        />
        <button type="button" className="px-1.5 text-muted hover:text-parchment" onClick={add} title="Add">
          <Plus size={12} />
        </button>
      </span>
    </div>
  );
}

function Slider({ left, right, value, onChange }: { left: string; right: string; value: number; onChange: (v: number) => void }) {
  return (
    <div>
      <input type="range" min={0} max={100} step={5} className="w-full accent-amber-500" value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <div className="flex justify-between text-[11px] text-muted">
        <span>{left}</span>
        <span>{right}</span>
      </div>
    </div>
  );
}

function Range({ label, value, onChange, min = 1, max = 10 }: { label: string; value: [number, number]; onChange: (v: [number, number]) => void; min?: number; max?: number }) {
  const set = (i: 0 | 1, n: number) => {
    const v: [number, number] = [...value];
    v[i] = Math.max(min, Math.min(max, n || min));
    if (v[0] > v[1]) v[i === 0 ? 1 : 0] = v[i];
    onChange(v);
  };
  return (
    <Field label={label}>
      <div className="flex items-center gap-2 text-xs text-muted">
        <input type="number" className="field w-16 px-2 py-1 text-center tabular-nums" min={min} max={max} value={value[0]} onChange={(e) => set(0, Number(e.target.value))} />
        to
        <input type="number" className="field w-16 px-2 py-1 text-center tabular-nums" min={min} max={max} value={value[1]} onChange={(e) => set(1, Number(e.target.value))} />
      </div>
    </Field>
  );
}

/** Options on the left, the review on the right. */
function Split({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <div className="grid h-full min-h-0 grid-cols-[22rem_1fr]">
      <div className="min-h-0 space-y-4 overflow-y-auto border-r border-white/5 p-5">{left}</div>
      <div className="min-h-0 overflow-y-auto p-5">{right}</div>
    </div>
  );
}

function Empty({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-sm text-muted">{icon}<div className="max-w-sm">{children}</div></div>;
}

// ---------------------------------------------------------------------------
// Step 1: the world
// ---------------------------------------------------------------------------

function WorldPage(p: {
  feel: WorldFeel;
  setFeel: (f: WorldFeel) => void;
  draft: WorldDraft | null;
  setDraft: (fn: (d: WorldDraft | null) => WorldDraft | null) => void;
  name: string;
  setName: (n: string) => void;
  running: string | null;
  unfinished: World[];
  onResume: (w: World) => void;
  onGenerate: () => void;
  onRewrite: (part: "description" | LorePart) => void;
}) {
  const { feel, draft } = p;
  const set = (patch: Partial<WorldFeel>) => p.setFeel({ ...feel, ...patch });
  const busy = !!p.running;
  return (
    <Split
      left={
        <>
          {p.unfinished.length > 0 && (
            <div className="rounded-xl border border-arcane/25 bg-arcane/10 p-3 text-xs">
              <div className="mb-1.5 text-arcane">Pick up where you left off</div>
              {p.unfinished.map((w) => (
                <button key={w.id} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-parchment hover:bg-white/5" onClick={() => p.onResume(w)}>
                  <Globe2 size={13} className="text-arcane" /> <span className="flex-1 truncate">{w.name}</span>
                  <span className="text-muted">next: {STEPS[Math.min(w.wizardStep ?? 0, STEPS.length - 1)].title}</span>
                </button>
              ))}
            </div>
          )}
          <Field label="The idea" hint="Optional. A sentence or two, or leave it to the feel below.">
            <TextArea value={feel.premise} onChange={(v) => set({ premise: v })} minRows={3} placeholder="e.g. A drowned empire where the tide never comes back in, and its people live on the bones of sunken cities." />
          </Field>
          <Field label="Genre">
            <select className="field" value={GENRES.includes(feel.genre) ? feel.genre : "__own"} onChange={(e) => set({ genre: e.target.value === "__own" ? "" : e.target.value })}>
              {GENRES.map((g) => (
                <option key={g}>{g}</option>
              ))}
              <option value="__own">Your own…</option>
            </select>
            {!GENRES.includes(feel.genre) && <input className="field mt-1.5" placeholder="Your genre" value={feel.genre} onChange={(e) => set({ genre: e.target.value })} />}
          </Field>
          <div className="space-y-3">
            <Slider left="Light" right="Heavy" value={feel.weight} onChange={(v) => set({ weight: v })} />
            <Slider left="Little magic" right="Magic everywhere" value={feel.magic} onChange={(v) => set({ magic: v })} />
            <Slider left="Safe" right="Deadly" value={feel.danger} onChange={(v) => set({ danger: v })} />
            <Slider left="Hopeful" right="Bleak" value={feel.bleak} onChange={(v) => set({ bleak: v })} />
          </div>
          <Field label="Themes">
            <Chips options={THEMES} value={feel.themes} onChange={(v) => set({ themes: v })} />
          </Field>
          <Field label="Names">
            <select className="field" value={feel.naming} onChange={(e) => set({ naming: e.target.value })}>
              {NAMING.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </Field>
          <p className="rounded-lg bg-ink-950/50 px-3 py-2 text-[11px] leading-relaxed text-muted">{feelLine(feel)}</p>
          <button className="btn-primary w-full justify-center" disabled={busy} onClick={p.onGenerate}>
            <Wand2 size={14} /> {draft ? "Generate again" : "Generate the world"}
          </button>
        </>
      }
      right={
        !draft ? (
          <Empty icon={<Globe2 size={28} className="text-arcane" />}>Set the feel on the left, then generate. You can rewrite any part, or edit it yourself, before saving. About 30 seconds.</Empty>
        ) : (
          <div className="space-y-5">
            <Field label="Name">
              <div className="mb-2 flex flex-wrap gap-1.5">
                {draft.names.map((n) => (
                  <button
                    key={n}
                    onClick={() => p.setName(n)}
                    className={`rounded-full border px-3 py-1 font-display text-sm transition ${p.name === n ? "border-ember/60 bg-ember/15 text-amber-100" : "border-white/10 text-muted hover:text-parchment"}`}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <input className="field font-display text-lg" value={p.name} onChange={(e) => p.setName(e.target.value)} />
            </Field>
            <Part title="Pitch" busy={busy} onRewrite={() => p.onRewrite("description")}>
              <TextArea serif value={draft.description} onChange={(v) => p.setDraft((d) => d && { ...d, description: v })} minRows={2} />
            </Part>
            {LORE_PARTS.map((lp) => (
              <Part key={lp.key} title={lp.title} busy={busy} onRewrite={() => p.onRewrite(lp.key)}>
                <TextArea serif value={draft.lore[lp.key]} onChange={(v) => p.setDraft((d) => d && { ...d, lore: { ...d.lore, [lp.key]: v } })} minRows={3} />
              </Part>
            ))}
          </div>
        )
      }
    />
  );
}

function Part({ title, busy, onRewrite, children }: { title: string; busy: boolean; onRewrite: () => void; children: ReactNode }) {
  return (
    <Field
      label={title}
      action={
        <button className="icon-btn p-1" title={`Write ${title.toLowerCase()} again`} disabled={busy} onClick={onRewrite}>
          <RefreshCw size={13} />
        </button>
      }
    >
      {children}
    </Field>
  );
}

// ---------------------------------------------------------------------------
// Step 2: places
// ---------------------------------------------------------------------------

function PlacesPage(p: {
  world: World;
  opts: PlaceOptions;
  setOpts: (o: PlaceOptions) => void;
  places: Location[];
  keep: Set<ID>;
  setKeep: (fn: (k: Set<ID>) => Set<ID>) => void;
  start: ID | null;
  setStart: (id: ID) => void;
  running: string | null;
  onGenerate: () => void;
  onRedo: (parent: Location) => void;
}) {
  const { opts, places } = p;
  const set = (patch: Partial<PlaceOptions>) => p.setOpts({ ...opts, ...patch });
  const calls = placeCalls(opts);
  const busy = !!p.running;
  const kids = useMemo(() => {
    const m = new Map<ID | undefined, Location[]>();
    for (const l of places) m.set(l.parentId, [...(m.get(l.parentId) ?? []), l]);
    return m;
  }, [places]);
  const levelOf = (l: Location) => {
    let d = 1;
    for (let x = l; x.parentId; d++) x = places.find((y) => y.id === x.parentId)!;
    return d;
  };
  // Unticking a place unticks everything inside it; ticking one ticks what it's in.
  const toggle = (l: Location) =>
    p.setKeep((k) => {
      const n = new Set(k);
      if (n.has(l.id)) {
        const drop = (id: ID) => (n.delete(id), (kids.get(id) ?? []).forEach((c) => drop(c.id)));
        drop(l.id);
      } else {
        for (let x: Location | undefined = l; x; x = x.parentId ? places.find((y) => y.id === x!.parentId) : undefined) n.add(x.id);
      }
      return n;
    });

  const node = (l: Location): ReactNode => {
    const on = p.keep.has(l.id);
    const inner = kids.get(l.id) ?? [];
    return (
      <div key={l.id}>
        <div className={`group flex items-start gap-2.5 rounded-xl border p-2.5 transition ${on ? "border-ember/25 bg-ink-950/40" : "border-white/5 opacity-45"}`}>
          <button onClick={() => toggle(l)} className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border ${on ? "border-ember bg-ember text-ink-950" : "border-white/25"}`}>
            {on && <Check size={12} strokeWidth={3} />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-parchment">
              <MapPin size={12} className="text-muted" /> {l.name}
              {p.start === l.id && <span className="rounded-full bg-ember/20 px-1.5 text-[10px] font-normal text-amber-200">start</span>}
            </div>
            <p className="font-serif text-[13px] leading-snug text-parchment/70">{l.description}</p>
          </div>
          <div className="flex shrink-0 items-center opacity-0 transition group-hover:opacity-100">
            <button className="icon-btn p-1" title="Adventures start here" disabled={!on} onClick={() => p.setStart(l.id)}>
              <Star size={13} className={p.start === l.id ? "fill-ember text-ember" : ""} />
            </button>
            {levelOf(l) < Math.max(2, opts.depth) && (
              <button className="icon-btn p-1" title={`New places inside ${l.name} (replaces what's there)`} disabled={busy} onClick={() => p.onRedo(l)}>
                <RefreshCw size={13} />
              </button>
            )}
          </div>
        </div>
        {inner.length > 0 && <div className="mt-1.5 ml-5 space-y-1.5 border-l border-white/5 pl-3">{inner.map(node)}</div>}
      </div>
    );
  };

  return (
    <Split
      left={
        <>
          <Range label="Top-level places" value={opts.top} onChange={(v) => set({ top: v })} />
          <Field label="Levels" hint="1 = lands only; 2 = what's in them (towns, sites); 3 = what's in those (taverns, rooms).">
            <div className="flex rounded-lg bg-ink-950/70 p-0.5 text-xs">
              {[1, 2, 3].map((d) => (
                <button key={d} onClick={() => set({ depth: d })} className={`flex-1 rounded-md px-3 py-1 transition-colors ${opts.depth === d ? "bg-ember text-ink-950" : "text-muted hover:text-parchment"}`}>
                  {d}
                </button>
              ))}
            </div>
          </Field>
          {opts.depth > 1 && <Range label="Places inside each" value={opts.inside} onChange={(v) => set({ inside: v })} />}
          <Field label="Must include" hint="Top-level places that have to be there.">
            <Chips options={[]} value={opts.include} onChange={(v) => set({ include: v })} placeholder="a capital city…" />
          </Field>
          <Field label="Lands">
            <Chips options={BIOMES} value={opts.biomes} onChange={(v) => set({ biomes: v })} />
          </Field>
          <p className="text-xs text-muted">
            About {calls} step{calls === 1 ? "" : "s"} of about half a minute each: roughly {Math.max(1, Math.round((calls * 30) / 60))} minute{calls * 30 < 90 ? "" : "s"}.
          </p>
          <button className="btn-primary w-full justify-center" disabled={busy} onClick={p.onGenerate}>
            <Wand2 size={14} /> {places.length ? "Generate again" : "Generate places"}
          </button>
        </>
      }
      right={
        places.length === 0 && !busy ? (
          <Empty icon={<MapPin size={28} className="text-emerald-300" />}>
            Places for {p.world.name}, from its lore and feel. Untick what you don't want, star where adventures start, and redo the inside of any place. Their pictures come later, from the world editor or the last step.
          </Empty>
        ) : (
          <div className="space-y-1.5">
            {(kids.get(undefined) ?? []).map(node)}
            {busy && (
              <div className="flex items-center gap-2 py-2 text-sm text-muted">
                <Sparkles size={14} className="animate-pulse text-ember" /> {p.running}
              </div>
            )}
          </div>
        )
      }
    />
  );
}

// ---------------------------------------------------------------------------
// Done
// ---------------------------------------------------------------------------

function DonePage({ world, onOpen }: { world: World; onOpen: () => void }) {
  const top = world.locations.filter((l) => !l.parentId).length;
  const start = world.locations.find((l) => l.id === world.startingLocationId);
  return (
    <Empty icon={<Globe2 size={36} className="text-arcane" />}>
      <div className="font-display text-2xl text-parchment">{world.name}</div>
      <p className="mt-1 font-serif text-parchment/75">{world.description}</p>
      <p className="mt-3 text-xs">
        {world.locations.length} places ({top} top-level){start ? ` · adventures start at ${start.name}` : ""}
      </p>
      <p className="mt-1 text-xs">Items, characters, creatures and quests come in the next steps of the generator (coming soon). Until then, use the Generate buttons in each tab.</p>
      <button className="btn-primary mt-4" onClick={onOpen}>
        Open {world.name}
      </button>
    </Empty>
  );
}
