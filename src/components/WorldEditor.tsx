import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Flag, Globe2, MapPin, Plus, Trash2, Wand2, X } from "lucide-react";
import type { ID, Location, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { ConfirmButton, Field, Section, TextArea } from "./form";
import { Empty, SavedBadge, useAutosave } from "./CharacterEditor";
import { GenerateCharacterDialog } from "./GenerateCharacterDialog";

export function WorldEditor({ worldId }: { worldId: string }) {
  const original = useStore((s) => s.worlds[worldId]);
  if (!original) return <div className="flex flex-1 items-center justify-center text-muted">World not found.</div>;
  return <Editor key={worldId} original={original} />;
}

/** Locations ordered as a tree (parents before children) with their depth. */
function tree(locations: Location[]): { loc: Location; depth: number }[] {
  const ids = new Set(locations.map((l) => l.id));
  const children = (parent?: ID) =>
    locations.filter((l) => (parent ? l.parentId === parent : !l.parentId || !ids.has(l.parentId)));
  const out: { loc: Location; depth: number }[] = [];
  const walk = (parent: ID | undefined, depth: number) => {
    for (const l of children(parent)) {
      out.push({ loc: l, depth });
      walk(l.id, depth + 1);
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
  const [generating, setGenerating] = useState(false);

  const patch = (p: Partial<World>) => setW((x) => ({ ...x, ...p }));
  const updateLoc = (id: ID, p: Partial<Location>) => setW((x) => ({ ...x, locations: x.locations.map((l) => (l.id === id ? { ...l, ...p } : l)) }));
  const addLoc = (parentId?: ID) => {
    const loc: Location = { id: newId(), name: "New location", description: "", parentId };
    setW((x) => ({ ...x, locations: [...x.locations, loc], startingLocationId: x.startingLocationId ?? loc.id }));
  };
  const removeLoc = (id: ID) =>
    setW((x) => {
      const gone = x.locations.find((l) => l.id === id);
      const locations = x.locations.filter((l) => l.id !== id).map((l) => (l.parentId === id ? { ...l, parentId: gone?.parentId } : l));
      return { ...x, locations, startingLocationId: x.startingLocationId === id ? locations[0]?.id : x.startingLocationId };
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-4 border-b border-white/5 px-6 py-4">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-arcane/15 text-arcane shadow-[0_0_24px_-8px] shadow-arcane">
          <Globe2 size={26} />
        </div>
        <div className="min-w-0 flex-1">
          <input className="w-full bg-transparent font-display text-2xl outline-none" value={w.name} onChange={(e) => patch({ name: e.target.value })} />
          <SavedBadge saved={saved} />
        </div>
        <button className="btn-ghost" title="Draft a new character who lives in this world" onClick={() => (flush(), setGenerating(true))}>
          <Wand2 size={15} /> Generate character
        </button>
        <GenerateCharacterDialog open={generating} onClose={() => setGenerating(false)} defaultWorldId={w.id} />
        <ConfirmButton
          confirmLabel="Click again to delete this world"
          onConfirm={() => {
            cancel();
            deleteWorld(w.id);
            setView({ kind: "worlds", editingId: null });
          }}
        >
          <Trash2 size={15} />
        </ConfirmButton>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl space-y-5 p-6">
          <Section title="The world">
            <Field label="Description" hint="The pitch: genre, tone, era. Sent with every message.">
              <TextArea serif value={w.description} onChange={(v) => patch({ description: v })} placeholder="A frontier of ash-forests and old dragon bones…" />
            </Field>
            <Field label="Lore" hint="Factions, history, how magic works, what's taboo. The narrator and characters draw on this.">
              <TextArea serif minRows={5} value={w.lore} onChange={(v) => patch({ lore: v })} />
            </Field>
          </Section>

          <Section
            title="Locations"
            action={
              <button className="btn-ghost" onClick={() => addLoc()}>
                <Plus size={14} /> Add location
              </button>
            }
          >
            {w.locations.length === 0 && <Empty icon={<MapPin size={18} />} text="No locations yet. Add a region, a town, a tavern…" />}
            <AnimatePresence initial={false}>
              {tree(w.locations).map(({ loc, depth }) => {
                const blocked = descendants(w.locations, loc.id);
                const isStart = w.startingLocationId === loc.id;
                return (
                  <motion.div
                    key={loc.id}
                    layout
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, height: 0 }}
                    style={{ marginLeft: Math.min(depth, 4) * 28 }}
                    className={`relative rounded-xl border bg-ink-950/40 p-3 ${isStart ? "border-ember/30" : "border-white/5"}`}
                  >
                    {depth > 0 && <span className="absolute top-6 -left-4 h-px w-3 bg-white/15" />}
                    <div className="flex items-center gap-2">
                      <MapPin size={15} className={isStart ? "text-ember" : "text-muted"} />
                      <input className="field flex-1 font-semibold" value={loc.name} onChange={(e) => updateLoc(loc.id, { name: e.target.value })} />
                      <select
                        className="field w-44"
                        title="Inside of…"
                        value={loc.parentId ?? ""}
                        onChange={(e) => updateLoc(loc.id, { parentId: e.target.value || undefined })}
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
                      <button className="icon-btn" title="Add a location inside this one" onClick={() => addLoc(loc.id)}>
                        <Plus size={14} />
                      </button>
                      <button className="icon-btn" title="Remove location" onClick={() => removeLoc(loc.id)}>
                        <X size={14} />
                      </button>
                    </div>
                    <div className="mt-2">
                      <TextArea
                        serif
                        minRows={2}
                        value={loc.description}
                        onChange={(v) => updateLoc(loc.id, { description: v })}
                        placeholder="What it looks, sounds and smells like; who's here."
                      />
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </Section>
        </div>
      </div>
    </div>
  );
}
