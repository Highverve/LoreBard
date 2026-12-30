import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Box, ChevronRight, DoorClosed, Flame, Gem, Lock, Package, Pickaxe, Plus, Sparkles, X } from "lucide-react";
import type { ID, Location, Thing, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { copyFields, itemsForWorld, rarityOf } from "../lib/items";
import { stateWords, breakDc } from "../lib/things";
import { barePlaces, generateThings, withThings } from "../lib/thinggen";
import { batchEstimate, duration } from "../lib/pace";
import { GenerateButton } from "./form";
import { ItemIconBox } from "./ItemDialog";
import { ItemPickerDialog } from "./ItemPickerDialog";
import { NumberField } from "./NumberField";
import { gatheringOf, mostGoes, NO_SPOT, spotOf } from "../lib/gathering";
import { craftingOf, NO_STATION, stationOf } from "../lib/recipes";

type Change = (fn: (list: Thing[]) => Thing[]) => void;

/** What an object is like before anyone touches it, in the words the story panel uses. */
const pills = (t: Thing) =>
  stateWords({ thing: t, placeId: "", open: !t.opens || (!!t.open && !t.lock), locked: !!t.opens && !!t.lock, jammed: false, lit: t.light === "lit", left: t.durability, broken: false, gone: false, state: t.state, filled: true });

function Tick({ on, onChange, label, title }: { on: boolean; onChange: (on: boolean) => void; label: string; title?: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-parchment" title={title}>
      <input type="checkbox" className="accent-amber-500" checked={on} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** The objects of one place: folded to a line, opened to cards that can be changed. */
export function PlaceThings({ world, loc, onChange, startOpen = false }: { world: World; loc: Location; onChange: Change; startOpen?: boolean }) {
  const things = loc.things ?? [];
  const [open, setOpen] = useState(startOpen);
  const [editing, setEditing] = useState<ID | null>(null);
  const add = () => {
    const t: Thing = { id: newId(), name: "", text: "", durability: 4 };
    onChange((l) => [...l, t]);
    setEditing(t.id);
    setOpen(true);
  };
  return (
    <div className="mt-2">
      <div className="flex items-center gap-2">
        <button className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs text-muted hover:text-parchment" onClick={() => setOpen((o) => !o)}>
          <ChevronRight size={13} className={`shrink-0 transition ${open ? "rotate-90" : ""}`} />
          <span className="shrink-0">Objects{things.length ? ` (${things.length})` : ""}</span>
          <span className="truncate text-muted/70">{things.length ? things.map((t) => t.name || "Unnamed").join(", ") : "none: a story gives it some on first arriving"}</span>
        </button>
        {open && (
          <>
            <GenerateButton
              disabled={!loc.name.trim()}
              title={things.length ? "Write two more objects for this place" : "Write a few objects that would stand here"}
              run={async () => {
                const made = await generateThings({ settings: useStore.getState().settings, world, places: world.locations, place: loc, count: things.length ? 2 : 4, avoid: things.map((t) => t.name), spots: !things.length });
                if (made.length) onChange((l) => [...l, ...made]);
              }}
            />
            <button className="icon-btn" title="Add an object" onClick={add}>
              <Plus size={14} />
            </button>
          </>
        )}
      </div>
      {open && things.length > 0 && (
        <div className="mt-2 space-y-1.5">
          {things.map((t) => (
            <ThingCard
              key={t.id}
              thing={t}
              world={world}
              open={editing === t.id}
              onOpen={() => setEditing((e) => (e === t.id ? null : t.id))}
              onChange={(p) => onChange((l) => l.map((x) => (x.id === t.id ? { ...x, ...p } : x)))}
              onRemove={() => onChange((l) => l.filter((x) => x.id !== t.id))}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ThingCard({ thing: t, world, open, onOpen, onChange, onRemove }: { thing: Thing; world: World; open: boolean; onOpen: () => void; onChange: (p: Partial<Thing>) => void; onRemove: () => void }) {
  const all = useStore((s) => s.items);
  const catalog = useMemo(() => itemsForWorld(Object.values(all), world.id), [all, world.id]);
  const [picking, setPicking] = useState(false);
  const Icon = t.lock ? Lock : t.light ? Flame : t.holds ? Package : t.opens ? DoorClosed : Box;
  const inside = t.contents ?? [];
  const crafting = craftingOf(world);
  const gathering = gatheringOf(world);
  const it = spotOf(t, gathering);
  return (
    <section className={`rounded-xl border bg-ink-950/40 ${open ? "border-ember/25" : "border-white/5"}`}>
      <div className="flex items-center pr-1.5">
        <button className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-left" onClick={onOpen}>
          {it ? <Pickaxe size={14} className="shrink-0 text-ember" /> : <Icon size={14} className="shrink-0 text-muted" />}
          <span className="shrink-0 text-sm text-parchment">{t.name || "Unnamed"}</span>
          <span className="min-w-0 flex-1 truncate text-xs text-muted">{t.text}</span>
          {pills(t).map((w) => (
            <span key={w} className="shrink-0 rounded-full bg-white/6 px-1.5 py-px text-[10px] text-muted">
              {w}
            </span>
          ))}
        </button>
        <button className="icon-btn" title="Remove object" onClick={onRemove}>
          <X size={13} />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="space-y-3 border-t border-white/5 p-3">
              <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
                <div>
                  <label className="label">Name</label>
                  <input className="field" autoFocus={!t.name} placeholder="Iron Chest" value={t.name} onChange={(e) => onChange({ name: e.target.value })} />
                </div>
                <div>
                  <label className="label">Looks like</label>
                  <input className="field" placeholder="Rusted bands over black oak" value={t.text} onChange={(e) => onChange({ text: e.target.value })} />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <Tick on={!!t.durability} onChange={(on) => onChange({ durability: on ? 4 : undefined })} label="Can be broken" />
                {!!t.durability && (
                  <label className="flex items-center gap-1.5 text-xs text-muted" title="How many good blows it stands. Sturdier things are also harder to hurt at all">
                    Durability
                    <NumberField className="field w-16 px-2 py-1 text-center text-xs tabular-nums" integer min={1} max={20} value={t.durability} onChange={(n) => onChange({ durability: n })} />
                    <span className="text-muted/70">a blow needs {breakDc(t)} or more</span>
                  </label>
                )}
                <Tick on={!!t.takes} onChange={(on) => onChange({ takes: on || undefined })} label="Can be carried off" title="Taken, it becomes an item in the pack" />
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <Tick on={!!t.opens} onChange={(on) => onChange(on ? { opens: true } : { opens: undefined, open: undefined, lock: undefined, key: undefined })} label="Opens and closes" />
                {t.opens && !t.lock && <Tick on={!!t.open} onChange={(on) => onChange({ open: on || undefined })} label="Stands open" />}
                {t.opens && <Tick on={!!t.lock} onChange={(on) => onChange(on ? { lock: 12, open: undefined } : { lock: undefined, key: undefined })} label="Locked" />}
                {!!t.lock && (
                  <>
                    <label className="flex items-center gap-1.5 text-xs text-muted" title="What a d20 with Dexterity must reach to pick it: 10 is easy, 14 takes skill, 18 is a master's lock">
                      Picking it needs
                      <NumberField className="field w-16 px-2 py-1 text-center text-xs tabular-nums" integer min={5} max={30} value={t.lock} onChange={(n) => onChange({ lock: n })} />
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-muted" title="Whoever carries an item with this name can simply unlock it">
                      Key
                      <input className="field w-40 px-2 py-1 text-xs" list={`keys-${t.id}`} placeholder="none" value={t.key ?? ""} onChange={(e) => onChange({ key: e.target.value || undefined })} />
                      <datalist id={`keys-${t.id}`}>
                        {catalog.map((i) => (
                          <option key={i.id} value={i.name} />
                        ))}
                      </datalist>
                    </label>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <Tick on={!!t.light} onChange={(on) => onChange({ light: on ? "unlit" : undefined })} label="Gives light" />
                {t.light && <Tick on={t.light === "lit"} onChange={(on) => onChange({ light: on ? "lit" : "unlit" })} label="Lit to begin with" />}
                <label className="flex items-center gap-1.5 text-xs text-muted" title="Where things can be made. Read from its name unless you pick one.">
                  Workstation
                  <select className="field w-36 px-2 py-1 text-xs" value={t.station ?? ""} onChange={(e) => onChange({ station: e.target.value || undefined })}>
                    <option value="">{stationOf({ name: t.name }, crafting)?.name ?? "By its name"}</option>
                    <option value={NO_STATION}>None</option>
                    {crafting.stations.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                {gathering.spots.length > 0 && (
                  <label className="flex items-center gap-1.5 text-xs text-muted">
                    Gathering
                    <select className="field w-40 px-2 py-1 text-xs" value={it?.spot.id ?? ""} onChange={(e) => { const s = gathering.spots.find((x) => x.id === e.target.value); onChange({ spot: s?.id ?? (spotOf({ name: t.name }, gathering) ? NO_SPOT : undefined), goes: undefined, ...(s && !t.name.trim() && { name: s.name, text: s.description, durability: undefined }) }); }}>
                      <option value="">None</option>
                      {gathering.spots.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name || "Unnamed"}
                        </option>
                      ))}
                    </select>
                    {it && <NumberField className="field w-16 px-2 py-1 text-center text-xs tabular-nums" integer min={1} max={99} title="How many goes it's good for" value={mostGoes(t, it.type)} onChange={(goes) => onChange({ goes })} />}
                  </label>
                )}
                <label className="flex items-center gap-1.5 text-xs text-muted" title="Any other word on how it is. The story reads it, and can change it">
                  Also
                  <input className="field w-40 px-2 py-1 text-xs" maxLength={40} placeholder="Humming" value={t.state ?? ""} onChange={(e) => onChange({ state: e.target.value || undefined })} />
                </label>
              </div>

              <div className="space-y-2">
                <Tick on={!!t.holds} onChange={(on) => onChange(on ? { holds: true } : { holds: undefined, contents: undefined, coins: undefined })} label="Things can be kept in it" />
                {t.holds && (
                  <div className="rounded-lg border border-white/5 bg-ink-950/40 p-2.5">
                    <div className="mb-2 flex w-fit rounded-lg bg-ink-950/70 p-0.5 text-xs">
                      {([false, true] as const).map((own) => (
                        <button key={String(own)} type="button" onClick={() => onChange(own ? { contents: inside } : { contents: undefined, coins: undefined })} className={`rounded-md px-3 py-1 transition-colors ${!!t.contents === own ? "bg-ember text-ink-950" : "text-muted hover:text-parchment"}`}>
                          {own ? "Always these" : "Drawn when opened"}
                        </button>
                      ))}
                    </div>
                    {!t.contents ? (
                      <p className="text-xs text-muted">Drawn from this world's items the first time someone looks inside, to suit the object, the place and the player's level. More behind a lock.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {inside.map((w) => (
                          <div key={w.name} className="flex items-center gap-2 text-xs">
                            <ItemIconBox icon={w.icon} size={26} />
                            <span className={`min-w-0 flex-1 truncate ${rarityOf(w.rarity).text}`}>{w.name}</span>
                            <NumberField className="field w-14 px-2 py-0.5 text-center text-xs tabular-nums" integer min={1} max={99} value={w.quantity} onChange={(n) => onChange({ contents: inside.map((x) => (x === w ? { ...x, quantity: n } : x)) })} />
                            <button className="icon-btn" title="Take it out" onClick={() => onChange({ contents: inside.filter((x) => x !== w) })}>
                              <X size={12} />
                            </button>
                          </div>
                        ))}
                        <div className="flex items-center gap-3 pt-1">
                          <button className="btn-ghost border border-white/8 px-2 py-1 text-xs" onClick={() => setPicking(true)}>
                            <Gem size={12} /> Add items
                          </button>
                          <label className="flex items-center gap-1.5 text-xs text-muted">
                            Coins
                            <NumberField className="field w-20 px-2 py-0.5 text-right text-xs tabular-nums" integer min={0} max={1000000} value={t.coins ?? 0} onChange={(n) => onChange({ coins: n || undefined })} />
                          </label>
                          {inside.length === 0 && !t.coins && <span className="text-xs text-muted/70">Empty.</span>}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <ItemPickerDialog
        open={picking}
        onClose={() => setPicking(false)}
        worldId={world.id}
        have={Object.fromEntries(inside.flatMap((w) => (w.catalogId ? [[w.catalogId, w.quantity]] : [])))}
        onPick={(i) => {
          const has = inside.some((x) => x.name === i.name);
          onChange({ contents: has ? inside.map((x) => (x.name === i.name ? { ...x, quantity: x.quantity + 1 } : x)) : [...inside, { ...copyFields(i), quantity: 1 }] });
        }}
      />
    </section>
  );
}

/** The world generator's look at every place's objects: write them all, then change what doesn't fit. */
export function WizardThings({ world, running, onGenerate }: { world: World; running: boolean; onGenerate: (places: Location[]) => void }) {
  const saveWorld = useStore((s) => s.saveWorld);
  const bare = barePlaces(world);
  const done = world.locations.filter((l) => l.things?.length);
  const change = (id: ID): Change => (fn) => {
    const w = useStore.getState().worlds[world.id];
    const l = w?.locations.find((x) => x.id === id);
    if (w && l) saveWorld(withThings(w, id, fn(l.things ?? [])));
  };
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div>
          <h4 className="label">Objects in its places</h4>
          <p className="text-xs text-muted">Chests, doors, lights and the like, to open, break, light or carry off. A place without any gets some when a story first arrives there, so you can skip this.</p>
        </div>
        <button className="btn-primary shrink-0" disabled={running || !bare.length} title={bare.length ? `Takes ${duration(batchEstimate("objects", bare.length))}` : "Every place has its objects"} onClick={() => onGenerate(bare)}>
          <Sparkles size={15} /> {done.length ? `Fill the other ${bare.length}` : `Fill ${bare.length} places`}
        </button>
      </div>
      <div className="mt-2 space-y-1">
        {done.map((l) => (
          <div key={l.id} className="rounded-xl border border-white/5 bg-ink-950/30 px-3 pb-2">
            <div className="pt-2 text-sm text-parchment">{l.name}</div>
            <PlaceThings world={world} loc={l} onChange={change(l.id)} />
          </div>
        ))}
      </div>
    </div>
  );
}
