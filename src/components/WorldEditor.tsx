import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronRight, Flag, Globe2, GripVertical, Map as MapIcon, MapPin, Paintbrush, Plus, Upload, Wand2, X } from "lucide-react";
import type { ID, Location, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { DeleteIcon, Field, GenerateButton, Section, TextArea } from "./form";
import { writeLocationDescription } from "../lib/fieldgen";
import { Empty, SavedBadge, useAutosave } from "./CharacterEditor";
import { GenerateCharacterDialog } from "./GenerateCharacterDialog";
import { GenerateLocationsDialog } from "./GenerateLocationsDialog";
import { ExportWorldButton } from "./WorldTransfer";
import type { LocationDraft } from "../lib/generate";
import { PictureBox } from "./PictureBox";
import { MapEditor } from "./MapEditor";
import { paintLocation, paintWorld, placePictureFromFile } from "../lib/imagegen";
import { deleteImage } from "../lib/images";
import { pictureOf, track, usePictureBusy } from "../lib/pictures";
import { useLocationDrag, type Drop } from "./useLocationDrag";

export function WorldEditor({ worldId }: { worldId: string }) {
  const original = useStore((s) => s.worlds[worldId]);
  if (!original) return <div className="flex flex-1 items-center justify-center text-muted">World not found.</div>;
  return <Editor key={worldId} original={original} />;
}

/** A world's content, ignoring when it was saved. */
const sameWorld = (a: World, b: World) => JSON.stringify({ ...a, updatedAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0 });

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

function Editor({ original }: { original: World }) {
  const saveWorld = useStore((s) => s.saveWorld);
  const deleteWorld = useStore((s) => s.deleteWorld);
  const setView = useStore((s) => s.setView);
  const [w, setW] = useState<World>(original);
  const { saved, cancel, flush } = useAutosave(w, saveWorld);
  // Saved from elsewhere (the world generator, an import, a picture finishing): show it, unless there are
  // edits here still to save. Otherwise the next edit here would save the old copy over it.
  useEffect(() => {
    if (saved && !sameWorld(original, w)) setW(original);
  }, [original]); // eslint-disable-line react-hooks/exhaustive-deps
  const [generating, setGenerating] = useState(false);
  const busy = usePictureBusy();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);

  /**
   * Applies a finished picture. Painting takes a while: if the editor was
   * closed meanwhile, write it straight to the saved world instead.
   */
  const applyPicture = (locId: ID | null, pic: { image?: string; backdrop?: string }) => {
    const put = (x: World): World => {
      if (!locId) {
        if (x.image !== pic.image) deleteImage(x.image);
        if (x.backdrop !== pic.backdrop) deleteImage(x.backdrop);
        return { ...x, ...pic };
      }
      return {
        ...x,
        locations: x.locations.map((l) => {
          if (l.id !== locId) return l;
          if (l.image !== pic.image) deleteImage(l.image);
          if (l.backdrop !== pic.backdrop) deleteImage(l.backdrop);
          return { ...l, ...pic };
        }),
      };
    };
    if (mounted.current) setW(put);
    else {
      const saved = useStore.getState().worlds[w.id];
      if (saved) useStore.getState().saveWorld(put(saved));
    }
  };
  const worldText = () => [w.description, w.lore].filter(Boolean).join("\n");
  const paint = (locId: ID | null) =>
    track(locId ? `place:${locId}` : `world:${w.id}`, async () => {
      const settings = useStore.getState().settings;
      const loc = locId ? w.locations.find((l) => l.id === locId) : undefined;
      const parent = loc?.parentId ? w.locations.find((l) => l.id === loc.parentId) : undefined;
      const context = [parent && `${parent.name}: ${parent.description}`, worldText()].filter(Boolean).join("\n");
      applyPicture(locId, loc ? await paintLocation(settings, loc, context) : await paintWorld(settings, w));
    });
  const upload = (locId: ID | null, file: File) =>
    track(locId ? `place:${locId}` : `world:${w.id}`, async () =>
      applyPicture(locId, await placePictureFromFile(useStore.getState().settings, file)),
    );

  const patch = (p: Partial<World>) => setW((x) => ({ ...x, ...p }));
  // Which map the Edit map dialog shows: a place's inside, undefined for the world map, null when closed.
  const [mapLevel, setMapLevel] = useState<ID | undefined | null>(null);
  const updateLoc = (id: ID, p: Partial<Location>) => setW((x) => ({ ...x, locations: x.locations.map((l) => (l.id === id ? { ...l, ...p } : l)) }));
  // Where the Generate location dialog adds places: a place's inside, undefined for the top level, null when closed.
  const [genIn, setGenIn] = useState<ID | undefined | null>(null);
  const addGenerated = (drafts: LocationDraft[], parentId?: ID) => {
    if (!drafts.length) return;
    const locs: Location[] = drafts.map((d) => ({ id: newId(), name: d.name, description: d.description, parentId }));
    setW((x) => ({ ...x, locations: [...x.locations, ...locs], startingLocationId: x.startingLocationId ?? locs[0].id }));
    if (parentId) setOpen((s) => new Set(s).add(parentId));
  };
  const addLoc = (parentId?: ID) => {
    const loc: Location = { id: newId(), name: "New location", description: "", parentId };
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
      <header className="flex items-center gap-4 border-b border-white/5 px-6 py-4">
        {w.image || busy[`world:${w.id}`] ? (
          <PictureBox
            size={56}
            image={w.image}
            busy={!!busy[`world:${w.id}`]}
            onPaint={() => paint(null)}
            onUpload={(f) => upload(null, f)}
            onRemove={() => applyPicture(null, { image: undefined, backdrop: undefined })}
          />
        ) : (
          <WorldBadge onPaint={() => paint(null)} onUpload={(f) => upload(null, f)} />
        )}
        <div className="min-w-0 flex-1">
          <input
            className="w-full bg-transparent font-display text-2xl outline-none"
            value={w.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
          <SavedBadge saved={saved} />
        </div>
        <button className="btn-ghost" title="Draft characters who live in this world" onClick={() => (flush(), setGenerating(true))}>
          <Wand2 size={15} /> Generate characters
        </button>
        <ExportWorldButton worldId={w.id} onBefore={flush} />
        <GenerateCharacterDialog open={generating} onClose={() => setGenerating(false)} defaultWorldId={w.id} />
        <GenerateLocationsDialog world={w} open={genIn !== null} parentId={genIn ?? undefined} onClose={() => setGenIn(null)} onAdd={addGenerated} />
        <DeleteIcon
          className="btn-ghost"
          title="Delete this world"
          confirmTitle="Click again to delete this world"
          size={15}
          onConfirm={() => {
            cancel();
            deleteWorld(w.id);
            setView({ kind: "worlds", editingId: null });
          }}
        />
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl space-y-5 p-6" ref={drag.listRef}>
          <Section title="The world">
            <Field label="Description" hint="The pitch: genre, tone, era. Sent with every message.">
              <TextArea
                serif
                value={w.description}
                onChange={(v) => patch({ description: v })}
                placeholder="A frontier of ash-forests and old dragon bones…"
              />
            </Field>
            <Field label="Lore" hint="Factions, history, how magic works, what's taboo. The narrator and characters draw on this.">
              <TextArea serif minRows={5} value={w.lore} onChange={(v) => patch({ lore: v })} />
            </Field>
          </Section>

          <Section
            title="Locations"
            action={
              <div className="flex gap-1">
                <button className="btn-ghost" disabled={!w.locations.length} title="Arrange the world's top-level places" onClick={() => setMapLevel(undefined)}>
                  <MapIcon size={14} /> Edit map
                </button>
                <button className="btn-ghost border border-ember/25 text-ember" title="Have the model invent places for this world" onClick={() => setGenIn(undefined)}>
                  <Wand2 size={14} /> Generate location
                </button>
                <button className="btn-ghost" onClick={() => addLoc()}>
                  <Plus size={14} /> Add location
                </button>
              </div>
            }
          >
            {w.locations.length === 0 && <Empty icon={<MapPin size={18} />} text="No locations yet. Add a region, a town, a tavern…" />}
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
                            className="field flex-1 font-semibold"
                            value={loc.name}
                            onChange={(e) => updateLoc(loc.id, { name: e.target.value })}
                          />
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
                          <button
                            className={`icon-btn ${isStart ? "!text-ember" : ""}`}
                            title={isStart ? "Starting location" : "Make this the starting location"}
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
                          <button className="icon-btn" title="Add a location inside this one" onClick={() => addLoc(loc.id)}>
                            <Plus size={14} />
                          </button>
                          <button className="icon-btn" title="Remove location" onClick={() => removeLoc(loc.id)}>
                            <X size={14} />
                          </button>
                        </div>
                        <div className="mt-1">
                          <div className="-mb-0.5 flex items-center justify-end gap-2">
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
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </Section>
        </div>
      </div>
      {drag.ghost}
      <MapEditor world={w} level={mapLevel} onLevel={setMapLevel} onChange={patch} onClose={() => setMapLevel(null)} />
    </div>
  );
}

/** The world's header badge when it has no picture yet: paint or upload one. */
function WorldBadge({ onPaint, onUpload }: { onPaint: () => void; onUpload: (f: File) => void }) {
  const imagesOn = useStore((s) => s.settings.images.enabled);
  return (
    <div className="group relative flex size-14 shrink-0 items-center justify-center rounded-2xl bg-arcane/15 text-arcane shadow-[0_0_24px_-8px] shadow-arcane">
      <Globe2 size={26} className="group-hover:opacity-0" />
      <div className="absolute inset-0 hidden items-center justify-center gap-0.5 group-hover:flex">
        {imagesOn && (
          <button className="icon-btn size-6" title="Paint the world" onClick={onPaint}>
            <Paintbrush size={13} />
          </button>
        )}
        <label className="icon-btn size-6 cursor-pointer" title="Upload a picture">
          <Upload size={13} />
          <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} />
        </label>
      </div>
    </div>
  );
}
