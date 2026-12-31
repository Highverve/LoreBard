import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronRight, Flag, GripVertical, House, Loader2, Lock, LockOpen, Map as MapIcon, MapPin, Plus, Skull, Wand2, X } from "lucide-react";
import type { ID, Location, World } from "../types";
import { useStore } from "../store";
import { useWorldShown } from "../lib/worldshown";
import { SubTabs } from "./SubTabs";
import { newId } from "../lib/defaults";
import { InteriorSelect } from "./InteriorSelect";
import { PopulationSelect } from "./PopulationSelect";
import { PlaceDanger } from "./SpawnParts";
import { gathersByItself } from "../lib/gathering";
import { Tick } from "./ruleParts";
import { judgeThreats, usualDensity } from "../lib/spawngen";
import { PlaceThings } from "./ThingEditor";
import { GenerateButton, TextArea } from "./form";
import { writeLocationDescription } from "../lib/fieldgen";
import { Empty, SavedBadge } from "./CharacterEditor";
import { GenerateLocationsDialog } from "./GenerateLocationsDialog";
import { judgeInteriors, type LocationDraft } from "../lib/generate";
import { PictureBox } from "./PictureBox";
import { LandmarksPage } from "./LandmarksPage";
import { MapEditor } from "./MapEditor";
import { pictureOf } from "../lib/pictures";
import { useLocationDrag, type Drop } from "./useLocationDrag";
import { useWorldDraft } from "./useWorldDraft";
import { travelOf } from "../lib/travel";

/** The Places tab: one world's places (picked in the sidebar's world list), their descriptions, pictures and maps. */
export function PlacesView() {
  const worlds = useStore((s) => s.worlds);
  const world: World | undefined = worlds[useWorldShown("places")];
  const [page, setPage] = useState<"places" | "landmarks">("places");
  if (!world) return <div className="flex flex-1 items-center justify-center text-muted">Make a world first: places belong to one.</div>;
  const tabs = (
    <SubTabs
      value={page}
      onPick={setPage}
      tabs={[
        { key: "places", label: "Places", count: world.locations.length },
        { key: "landmarks", label: "Landmarks", count: travelOf(world).landmarks.length },
      ]}
    />
  );
  if (page === "places") return <PlacesEditor key={world.id} original={world} tabs={tabs} />;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="border-b border-white/6 px-6 py-4">
        <h1 className="truncate font-display text-2xl text-parchment">Places: {world.name}</h1>
        <p className="text-sm text-muted">What lies between them, and how journeys go.</p>
      </header>
      {tabs}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <LandmarksPage key={world.id} world={world} />
      </div>
    </div>
  );
}

/** Locations ordered as a tree (parents before children) with their depth; children of closed places are left out. */
function tree(locations: Location[], open?: Set<ID>): { loc: Location; depth: number }[] {
  const ids = new Set(locations.map((l) => l.id));
  const children = (parent?: ID) => locations.filter((l) => (parent ? l.parentId === parent : !l.parentId || !ids.has(l.parentId)));
  const out: { loc: Location; depth: number }[] = [];
  const walk = (parent: ID | undefined, depth: number) => {
    for (const l of children(parent)) {
      out.push({ loc: l, depth });
      if (!open || open.has(l.id)) walk(l.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return out;
}

function descendants(locations: Location[], id: ID): Set<ID> {
  const out = new Set<ID>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const l of locations) {
      if (l.parentId && out.has(l.parentId) && !out.has(l.id)) {
        out.add(l.id);
        grew = true;
      }
    }
  }
  return out;
}

function PlacesEditor({ original, tabs }: { original: World; tabs: ReactNode }) {
  const { w, setW, patch, saved, busy, applyPicture, paint, upload } = useWorldDraft(original);
  // Which map the Edit map dialog shows: a place's inside, undefined for the world map, null when closed.
  const [mapLevel, setMapLevel] = useState<ID | undefined | null>(null);
  const updateLoc = (id: ID, p: Partial<Location>) => setW((x) => ({ ...x, locations: x.locations.map((l) => (l.id === id ? { ...l, ...p } : l)) }));
  // Where the Generate places dialog adds places: a place's inside, undefined for the top level, null when closed.
  const [genIn, setGenIn] = useState<ID | undefined | null>(null);
  const addGenerated = (drafts: LocationDraft[], parentId?: ID) => {
    if (!drafts.length) return;
    const locs: Location[] = drafts.map((d) => ({ id: newId(), name: d.name, description: d.description, interior: d.interior, restricted: d.restricted, population: d.population, threat: d.threat, density: d.density, parentId }));
    setW((x) => ({ ...x, locations: [...x.locations, ...locs], startingLocationId: x.startingLocationId ?? locs[0].id }));
    if (parentId) setOpen((s) => new Set(s).add(parentId));
  };
  const unset = w.locations.filter((l) => l.interior === undefined).length;
  const [judging, setJudging] = useState(false);
  const setInteriors = async () => {
    setJudging(true);
    try {
      const found = await judgeInteriors({ settings: useStore.getState().settings, places: w.locations.filter((l) => l.interior === undefined) });
      setW((x) => ({ ...x, locations: x.locations.map((l) => (l.interior === undefined && found.has(l.id) ? { ...l, interior: found.get(l.id) } : l)) }));
    } catch (err) {
      useStore.getState().setError(err instanceof Error ? err.message : "Setting the interiors failed.");
    } finally {
      setJudging(false);
    }
  };
  const calm = w.locations.filter((l) => !l.threat).length;
  const [weighing, setWeighing] = useState<number | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const setThreats = async () => {
    const { signal } = (stop.current = new AbortController());
    setWeighing(0);
    try {
      const found = await judgeThreats({ settings: useStore.getState().settings, places: w.locations.filter((l) => !l.threat), all: w.locations, signal, onDone: setWeighing });
      if (signal.aborted) return;
      setW((x) => {
        const locations = x.locations.map((l) => (!l.threat && found.has(l.id) ? { ...l, threat: found.get(l.id) } : l));
        return { ...x, locations: locations.map((l) => (found.has(l.id) && !l.density ? { ...l, density: usualDensity(locations, l) } : l)) };
      });
    } catch (err) {
      if (!signal.aborted) useStore.getState().setError(err instanceof Error ? err.message : "Setting the threats failed.");
    } finally {
      setWeighing(null);
    }
  };
  const addLoc = (parentId?: ID) => {
    const loc: Location = { id: newId(), name: "New place", description: "", parentId };
    setW((x) => ({ ...x, locations: [...x.locations, loc], startingLocationId: x.startingLocationId ?? loc.id }));
    if (parentId) setOpen((s) => new Set(s).add(parentId));
  };

  // Places with places inside start closed; this holds the ones opened.
  const [open, setOpen] = useState<Set<ID>>(() => new Set());
  const toggle = (id: ID) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  /** Moves a place (with everything inside it) before or after another, or inside it as its last place. */
  const moveLoc = (id: ID, drop: Drop) =>
    setW((x) => {
      const me = x.locations.find((l) => l.id === id);
      const target = x.locations.find((l) => l.id === drop.target);
      if (!me || !target || descendants(x.locations, id).has(target.id)) return x;
      const rest = x.locations.filter((l) => l.id !== id);
      let parentId = drop.where === "inside" ? target.id : target.parentId;
      let at = drop.where === "inside" ? rest.length : rest.findIndex((l) => l.id === target.id) + (drop.where === "after" ? 1 : 0);
      // Dropped just below an open place: it goes first inside it, where it appears.
      if (drop.where === "after" && open.has(target.id) && rest.some((l) => l.parentId === target.id)) {
        parentId = target.id;
        at = rest.findIndex((l) => l.parentId === target.id);
      }
      rest.splice(at, 0, { ...me, parentId, map: parentId === me.parentId ? me.map : undefined });
      return { ...x, locations: rest };
    });
  const openPlace = (id: ID) => setOpen((s) => new Set(s).add(id));
  const drag = useLocationDrag(
    w.locations,
    open,
    (id, drop) => {
      moveLoc(id, drop);
      if (drop.where === "inside") openPlace(drop.target); // show where it went
    },
    openPlace,
  );
  const removeLoc = (id: ID) =>
    setW((x) => {
      const gone = x.locations.find((l) => l.id === id);
      const locations = x.locations.filter((l) => l.id !== id).map((l) => (l.parentId === id ? { ...l, parentId: gone?.parentId, map: undefined } : l));
      const roads = x.roads?.filter((r) => r.from !== id && r.to !== id);
      return { ...x, locations, roads, startingLocationId: x.startingLocationId === id ? locations[0]?.id : x.startingLocationId };
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-4 border-b border-white/6 px-6 py-4">
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-2xl text-parchment">Places: {w.name}</h1>
          <SavedBadge saved={saved} />
        </div>
        <div className="flex shrink-0 gap-1.5">
            <button className="btn-ghost" disabled={!w.locations.length} title="Arrange the world's top-level places" onClick={() => setMapLevel(undefined)}>
              <MapIcon size={14} /> Edit map
            </button>
            {unset > 0 && (
              <button
                className="btn-ghost"
                disabled={judging}
                title={`${unset} place${unset === 1 ? " is" : "s are"} on Auto, guessed from the name and description. Have the model read them and set each to interior or exterior, so it doesn't rain indoors. Ones you set yourself stay.`}
                onClick={setInteriors}
              >
                {judging ? <Loader2 size={14} className="animate-spin" /> : <House size={14} />} Set interiors
              </button>
            )}
            {calm > 0 && (
              <button className="btn-ghost" disabled={weighing !== null} title={`Have the model say how dangerous each of the ${calm} place${calm === 1 ? "" : "s"} without a threat is. Ones you set yourself stay.`} onClick={setThreats}>
                {weighing !== null ? <Loader2 size={14} className="animate-spin" /> : <Skull size={14} />} {weighing !== null ? `${weighing} of ${calm}` : "Set threats"}
              </button>
            )}
            <button className="btn-ghost border border-ember/25 text-ember" title="Have the model invent places for this world" onClick={() => setGenIn(undefined)}>
              <Wand2 size={14} /> Generate places
            </button>
            <button className="btn-primary" onClick={() => addLoc()}>
              <Plus size={14} /> Add place
            </button>
        </div>
      </header>
      {tabs}
      <GenerateLocationsDialog world={w} open={genIn !== null} parentId={genIn ?? undefined} onClose={() => setGenIn(null)} onAdd={addGenerated} />

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl space-y-4 p-6" ref={drag.listRef}>
          {w.locations.length === 0 && <Empty icon={<MapPin size={18} />} text="No places yet. Add a region, a town, a tavern…" />}
          <AnimatePresence initial={false}>
            {tree(w.locations, open).map(({ loc, depth }) => {
              const blocked = descendants(w.locations, loc.id);
              const isStart = w.startingLocationId === loc.id;
              const inside = w.locations.filter((l) => l.parentId === loc.id).length;
              const drop = drag.state?.drop?.target === loc.id ? drag.state.drop.where : null;
              return (
                <motion.div
                  key={loc.id}
                  ref={drag.rowRef(loc.id)}
                  layout
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: drag.state?.id === loc.id ? 0.35 : 1, y: 0 }}
                  exit={{ opacity: 0, height: 0 }}
                  style={{ marginLeft: Math.min(depth, 4) * 28 }}
                  className={`relative rounded-xl border bg-ink-950/40 p-3 ${drop === "inside" ? "border-ember ring-2 ring-ember/40" : isStart ? "border-ember/30" : "border-white/5"}`}
                >
                  {drop === "before" && <span className="pointer-events-none absolute inset-x-0 -top-[7px] h-0.5 rounded bg-ember shadow-[0_0_8px] shadow-ember" />}
                  {drop === "after" && <span className="pointer-events-none absolute inset-x-0 -bottom-[7px] h-0.5 rounded bg-ember shadow-[0_0_8px] shadow-ember" />}
                  {depth > 0 && <span className="absolute top-14 -left-4 h-px w-3 bg-white/15" />}
                  <div className="flex gap-3">
                    <div className="-ml-1 flex w-5 shrink-0 flex-col items-center gap-1">
                      <button
                        className="flex h-8 w-5 cursor-grab touch-none items-center justify-center rounded text-muted/60 hover:bg-white/5 hover:text-parchment active:cursor-grabbing"
                        title="Drag to move: drop on the top or bottom edge of a place to put it before or after, or on the middle to put it inside"
                        onPointerDown={(e) => drag.start(e, loc.id)}
                      >
                        <GripVertical size={15} />
                      </button>
                      {inside > 0 && (
                        <button
                          className="flex h-6 w-5 items-center justify-center rounded text-muted hover:bg-white/5 hover:text-parchment"
                          title={open.has(loc.id) ? "Hide the places inside" : `Show the ${inside} place${inside === 1 ? "" : "s"} inside`}
                          onClick={() => toggle(loc.id)}
                        >
                          <ChevronRight size={15} className={`transition ${open.has(loc.id) ? "rotate-90" : ""}`} />
                        </button>
                      )}
                    </div>
                    <PictureBox
                      image={loc.image}
                      inherited={pictureOf(w.locations, loc, w).image}
                      inheritedFrom={pictureOf(w.locations, loc, w).from}
                      busy={!!busy[`place:${loc.id}`]}
                      onPaint={() => paint(loc.id)}
                      onUpload={(f) => upload(loc.id, f)}
                      onRemove={() => applyPicture(loc.id, { image: undefined, backdrop: undefined })}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <MapPin size={15} className={isStart ? "text-ember" : "text-muted"} />
                        <input
                          className="field min-w-0 flex-1 font-semibold"
                          value={loc.name}
                          onChange={(e) => updateLoc(loc.id, { name: e.target.value })}
                        />
                        <button
                          className={`icon-btn ${loc.restricted ? "!text-ember" : ""}`}
                          title={loc.restricted ? "Restricted: the group has to be let in" : "Open to anyone"}
                          aria-pressed={!!loc.restricted}
                          onClick={() => updateLoc(loc.id, { restricted: loc.restricted ? undefined : true })}
                        >
                          {loc.restricted ? <Lock size={14} /> : <LockOpen size={14} />}
                        </button>
                        <button
                          className={`icon-btn ${isStart ? "!text-ember" : ""}`}
                          title={isStart ? "Adventures start here" : "Make this where adventures start"}
                          onClick={() => patch({ startingLocationId: loc.id })}
                        >
                          <Flag size={14} />
                        </button>
                        {w.locations.some((l) => l.parentId === loc.id) && (
                          <button className="icon-btn" title={`Edit the map of ${loc.name}`} onClick={() => setMapLevel(loc.id)}>
                            <MapIcon size={14} />
                          </button>
                        )}
                        <button className="icon-btn" title={`Generate places inside ${loc.name}`} onClick={() => setGenIn(loc.id)}>
                          <Wand2 size={14} />
                        </button>
                        <button className="icon-btn" title="Add a place inside this one" onClick={() => addLoc(loc.id)}>
                          <Plus size={14} />
                        </button>
                        <button className="icon-btn" title="Remove place" onClick={() => removeLoc(loc.id)}>
                          <X size={14} />
                        </button>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <select
                          className="field w-44"
                          title="Inside of…"
                          value={loc.parentId ?? ""}
                          onChange={(e) => updateLoc(loc.id, { parentId: e.target.value || undefined, map: undefined })}
                        >
                          <option value="">Top level</option>
                          {w.locations
                            .filter((l) => !blocked.has(l.id))
                            .map((l) => (
                              <option key={l.id} value={l.id}>
                                in {l.name}
                              </option>
                            ))}
                        </select>
                        <InteriorSelect places={w.locations} loc={loc} onChange={(interior) => updateLoc(loc.id, { interior })} />
                        <PopulationSelect loc={loc} onChange={(population) => updateLoc(loc.id, { population })} />
                        <PlaceDanger places={w.locations} loc={loc} onChange={(p) => updateLoc(loc.id, p)} />
                        <Tick label="Gathering" title="Whether there can be anything to gather here, such as trees, veins or bookshelves" on={loc.gathers ?? gathersByItself(w, w.locations, loc)} onChange={(on) => updateLoc(loc.id, { gathers: on === gathersByItself(w, w.locations, loc) ? undefined : on })} />
                      </div>
                      <div className="mt-1">
                        <div className="mb-1.5 flex items-center justify-end gap-2">
                          {inside > 0 && !open.has(loc.id) && (
                            <button className="mr-auto text-xs text-muted hover:text-parchment" onClick={() => toggle(loc.id)}>
                              {inside} place{inside === 1 ? "" : "s"} inside
                            </button>
                          )}
                          <GenerateButton
                            disabled={!loc.name.trim()}
                            title={`Write a description of ${loc.name} from the world and the places around it (text already here is kept as a draft)`}
                            run={async () => {
                              const text = await writeLocationDescription(useStore.getState().settings, w, loc);
                              if (text) updateLoc(loc.id, { description: text });
                            }}
                          />
                        </div>
                        <TextArea
                          serif
                          minRows={2}
                          value={loc.description}
                          onChange={(v) => updateLoc(loc.id, { description: v })}
                          placeholder="What it looks, sounds and smells like; who's here."
                        />
                      </div>
                      <PlaceThings world={w} loc={loc} onChange={(fn) =>
                          setW((x) => ({ ...x, locations: x.locations.map((l) => (l.id === loc.id ? { ...l, things: fn(l.things ?? []) } : l)) }))
                        }
                      />
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      </div>
      {drag.ghost}
      <MapEditor world={w} level={mapLevel} onLevel={setMapLevel} onChange={patch} onClose={() => setMapLevel(null)} />
    </div>
  );
}
