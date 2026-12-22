import { useState } from "react";
import { ChevronDown, Milestone, RefreshCw, RotateCcw, Skull, Tent } from "lucide-react";
import type { Landmark, LandmarkKind, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { generateLandmarks, replaceLandmark, withLandmarks } from "../lib/landmarkgen";
import { placesOn } from "../lib/map";
import { BUILT_IN_LANDMARKS, landmarkKind, LANDMARK_KINDS, STOPS, travelOf } from "../lib/travel";
import { MakeBar, placeNames, useCultureRun } from "./cultureParts";
import type { CultureRunner } from "./HistoryPage";
import { NumberField } from "./NumberField";
import { ConfirmButton, DeleteIcon, Field, TextInput } from "./form";

const ICONS: Record<LandmarkKind, typeof Milestone> = { landmark: Milestone, stopover: Tent, dungeon: Skull };

/** The Landmarks page of the Places tab: how journeys go in a world, and what turns up on the way. */
export function LandmarksPage({ world }: { world: World }) {
  const saveWorld = useStore((s) => s.saveWorld);
  const settings = useStore((s) => s.settings);
  const run = useCultureRun();
  const [open, setOpen] = useState<string | null>(null);
  const { landmarks } = travelOf(world);
  const latest = () => useStore.getState().worlds[world.id];
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <StopsPicker world={world} />
      <MakeBar
        run={run}
        title="Landmarks"
        line={`${landmarks.length} on the list`}
        note="Kept vague on purpose. When a journey comes to one, its name and details are written to fit the spot, and it stays on that adventure's map."
        many={{ label: "Generate 6 more", count: 6 }}
        placeholder="An idea: something the tide leaves behind…"
        onMake={(count, idea) =>
          run.start(count === 1 ? "Writing a landmark…" : "Writing landmarks…", async (signal) => {
            const made = await generateLandmarks({ settings, world, count, idea, signal });
            if (signal.aborted) return;
            saveWorld(withLandmarks(latest(), made));
            if (count === 1 && made[0]) setOpen(made[0].id);
          })
        }
        addLabel="Landmark"
        onAdd={() => {
          const l: Landmark = { id: newId(), name: "New landmark", hint: "", kind: "landmark", weight: 5 };
          saveWorld(withLandmarks(latest(), [l]));
          setOpen(l.id);
        }}
      />
      <LandmarkCards world={world} open={open} setOpen={setOpen} run={run} />
      {world.travel?.landmarks && (
        <div className="flex justify-end">
          <ConfirmButton className="btn-ghost text-xs" confirmLabel="Click again: your list is replaced" onConfirm={() => saveWorld({ ...latest(), travel: { ...latest().travel, landmarks: undefined } })}>
            <RotateCcw size={13} /> Back to the built-in list
          </ConfirmButton>
        </div>
      )}
    </div>
  );
}

/** What a journey stops at, for the whole world. */
export function StopsPicker({ world }: { world: World }) {
  const saveWorld = useStore((s) => s.saveWorld);
  const { stops } = travelOf(world);
  return (
    <div>
      <h3 className="label">Journeys between places that are apart on their map</h3>
      <div className="grid gap-2 sm:grid-cols-3">
        {STOPS.map((s) => (
          <button
            key={s.key}
            onClick={() => {
              const w = useStore.getState().worlds[world.id];
              saveWorld({ ...w, travel: { ...w.travel, stops: s.key }, updatedAt: Date.now() });
            }}
            className={`rounded-xl border p-3 text-left transition ${stops === s.key ? "border-ember/50 bg-ember/10" : "border-white/5 bg-ink-950/30 hover:border-white/15"}`}
          >
            <span className={`block text-sm font-semibold ${stops === s.key ? "text-ember" : "text-parchment"}`}>{s.label}</span>
            <span className="mt-0.5 block text-xs text-muted">{s.about}</span>
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-muted">Between lands, and between the places in one. Never inside a town or a building, nor between places side by side.</p>
    </div>
  );
}

/** A world's landmarks as cards: click one to edit it, or have another written in its place. */
export function LandmarkCards({ world, open, setOpen, run }: { world: World; open: string | null; setOpen: (id: string | null) => void; run: CultureRunner }) {
  const saveWorld = useStore((s) => s.saveWorld);
  const settings = useStore((s) => s.settings);
  const [redoing, setRedoing] = useState<string | null>(null);
  const { landmarks } = travelOf(world);
  const total = landmarks.reduce((n, l) => n + Math.max(0, l.weight), 0);
  const lands = placesOn(world.locations, undefined);
  // Always onto the world as it is by then. The first change makes the built-in list the world's own.
  const change = (fn: (list: Landmark[]) => Landmark[]) => {
    const w = useStore.getState().worlds[world.id];
    if (w) saveWorld({ ...w, travel: { ...w.travel, landmarks: fn(travelOf(w).landmarks) }, updatedAt: Date.now() });
  };
  const update = (id: string, patch: Partial<Landmark>) => change((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const redo = (l: Landmark) => {
    setRedoing(l.id);
    void run
      .start(`Replacing ${l.name || "the landmark"}…`, async (signal) => {
        const made = await replaceLandmark(settings, useStore.getState().worlds[world.id], l, signal);
        if (!signal.aborted) change((list) => list.map((x) => (x.id === l.id ? made : x)));
      })
      .finally(() => setRedoing(null));
  };
  return (
    <div className="space-y-2">
      {landmarks.length === 0 && <p className="text-sm text-muted">Nothing on the list, so journeys go straight there.</p>}
      {landmarks.map((l) => {
        const Icon = ICONS[l.kind] ?? Milestone;
        const share = total ? (Math.max(0, l.weight) / total) * 100 : 0;
        const where = [l.maps?.length === 1 ? (l.maps[0] === "world" ? "Between lands" : "Within a land") : "", placeNames(world, l.placeIds)].filter(Boolean).join(" · ");
        return (
          <section key={l.id} className={`rounded-2xl border bg-ink-950/30 ${open === l.id ? "border-ember/25" : "border-white/5"}`}>
            <div className="flex items-center">
              <button className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pr-1 pl-4 text-left" onClick={() => setOpen(open === l.id ? null : l.id)}>
                <span title={landmarkKind(l.kind).label} className={`flex size-8 shrink-0 items-center justify-center rounded-full ${l.kind === "dungeon" ? "bg-blood/20 text-rose-200" : l.kind === "stopover" ? "bg-ember/15 text-ember" : "bg-white/5 text-muted"}`}>
                  <Icon size={15} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-lg leading-tight text-parchment">{l.name || "Unnamed"}</span>
                  <span className="block truncate text-xs text-muted">{[l.hint, where].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="w-14 shrink-0 text-right text-xs text-muted tabular-nums" title="How often it's the one drawn, before what each road rules out">
                  {l.weight <= 0 ? "never" : share < 1 ? "<1%" : `${Math.round(share)}%`}
                </span>
                <ChevronDown size={15} className={`shrink-0 text-muted transition ${open === l.id ? "rotate-180" : ""}`} />
              </button>
              <button className="icon-btn mr-2 shrink-0" title="Write a different landmark in its place" disabled={!!run.running} onClick={() => redo(l)}>
                <RefreshCw size={13} className={redoing === l.id ? "animate-spin text-ember" : ""} />
              </button>
            </div>
            {open === l.id && (
              <div className="space-y-4 border-t border-white/5 px-4 py-4">
                <div className="flex items-end gap-3">
                  <Field label="Name" className="flex-1">
                    <TextInput value={l.name} onChange={(name) => update(l.id, { name })} />
                  </Field>
                  <Field label="Weight">
                    <NumberField className="field w-20 tabular-nums" min={0} max={100} value={l.weight} onChange={(weight) => update(l.id, { weight })} />
                  </Field>
                  <DeleteIcon className="icon-btn mb-1" title="Take it off the list" onConfirm={() => change((list) => list.filter((x) => x.id !== l.id))} />
                </div>
                <Field label="What it's like" hint="A few words. The rest is written when a journey comes to one.">
                  <TextInput value={l.hint} onChange={(hint) => update(l.id, { hint })} />
                </Field>
                <Field label="Kind">
                  <div className="flex flex-wrap gap-1.5">
                    {LANDMARK_KINDS.map((k) => (
                      <button key={k.key} title={k.about} onClick={() => update(l.id, { kind: k.key })} className={`rounded-lg px-3 py-1 text-sm ${l.kind === k.key ? "bg-ember/15 text-ember" : "bg-white/5 text-muted hover:text-parchment"}`}>
                        {k.label}
                      </button>
                    ))}
                    <span className="self-center pl-1 text-xs text-muted">{landmarkKind(l.kind).about}</span>
                  </div>
                </Field>
                <Field label="Found">
                  <div className="flex flex-wrap gap-x-5 gap-y-1.5">
                    {(["world", "land"] as const).map((m) => {
                      const on = !l.maps?.length || l.maps.includes(m);
                      const other = m === "world" ? "land" : "world";
                      return (
                        <label key={m} className="flex items-center gap-1.5 text-sm text-parchment">
                          <input type="checkbox" className="accent-amber-500" checked={on} disabled={on && l.maps?.length === 1} onChange={(e) => update(l.id, { maps: e.target.checked ? undefined : [other] })} />
                          {m === "world" ? "Between lands" : "Between places in a land"}
                        </label>
                      );
                    })}
                  </div>
                </Field>
                {lands.length > 0 && (
                  <Field label="In these lands" hint="None ticked = all of them. A road between two lands counts as in both.">
                    <div className="grid gap-x-5 gap-y-1.5 sm:grid-cols-2 md:grid-cols-3">
                      {lands.map((p) => (
                        <label key={p.id} className="flex min-w-0 items-center gap-1.5 text-sm text-parchment">
                          <input
                            type="checkbox"
                            className="accent-amber-500"
                            checked={!!l.placeIds?.includes(p.id)}
                            onChange={(e) => {
                              const ids = e.target.checked ? [...(l.placeIds ?? []), p.id] : (l.placeIds ?? []).filter((x) => x !== p.id);
                              update(l.id, { placeIds: ids.length ? ids : undefined });
                            }}
                          />
                          <span className="truncate">{p.name}</span>
                        </label>
                      ))}
                    </div>
                  </Field>
                )}
              </div>
            )}
          </section>
        );
      })}
      {!world.travel?.landmarks && <p className="text-xs text-muted">This is the built-in list ({BUILT_IN_LANDMARKS.length}). Change anything and it becomes this world's own.</p>}
    </div>
  );
}
