import { useEffect, useMemo, useState } from "react";
import { Dices, Loader2, MapPin, Paintbrush, Pickaxe, Plus, RotateCcw, Search, Square, Upload, Wand2, X } from "lucide-react";
import type { CatalogItem, Gathering, GatherSpot, GatherType, ID, World } from "../types";
import { pictureInUse, useStore } from "../store";
import { creatureItem, writeSpots } from "../lib/gathergen";
import { gatherAbility, gatherDc, gatheringOf, newGatherType, newSpot, placeSpots, shares, spotPrompt, spotRarity } from "../lib/gathering";
import { writeItemPicture, writeSpotDescription } from "../lib/fieldgen";
import { deleteImage, resizeImage, saveImage } from "../lib/images";
import { itemsForWorld, rarityOf } from "../lib/items";
import { worldLoot } from "../lib/loot";
import { monstersForWorld } from "../lib/monsters";
import { runBatch, usePaintQueue } from "../lib/paintQueue";
import { attributesOf, rulesOf } from "../lib/rules";
import { Chance, Range } from "./Amounts";
import { placeNames, useCultureRun } from "./cultureParts";
import { ConfirmButton, DeleteIcon, Field, GenerateButton, TextArea } from "./form";
import { ItemIconBox } from "./ItemDialog";
import { ItemPickerDialog } from "./ItemPickerDialog";
import { TagInput } from "./LibraryEntryDialog";
import { LocationTreePicker } from "./LocationTreePicker";
import { NumberField } from "./NumberField";
import { Modal } from "./PortraitGrid";
import { addBtn, Tick } from "./ruleParts";
import { RuleCard } from "./RulesView";

/** Changes a world's gathering as it is by then: something may have been written meanwhile. */
function changeGathering(worldId: ID, fn: (g: Gathering) => Partial<Gathering>) {
  const { worlds, saveWorld } = useStore.getState();
  const w = worlds[worldId];
  if (w) saveWorld({ ...w, gathering: { ...w.gathering, ...fn(gatheringOf(w)) }, updatedAt: Date.now() });
}

/** Draws spots' pictures, as they stand there. */
export function drawSpots(world: World, spots: GatherSpot[]) {
  runBatch(spots.map((s) => ({ kind: "icon" as const, spotId: s.id, worldId: world.id, tags: [s.name.toLowerCase()], label: s.name, prompt: spotPrompt(s) })));
}

const useSpotState = (id: string): "painting" | "queued" | null => usePaintQueue((q) => (q.current?.spotId === id ? "painting" : q.queue.some((s) => s.spotId === id) ? "queued" : null));

const WHERE: { key: GatherType["where"]; label: string }[] = [
  { key: "anywhere", label: "Anywhere" },
  { key: "outdoors", label: "Outdoors" },
  { key: "indoors", label: "Indoors" },
];
const about = (n: number) => (n > 0 && n < 1 ? "<1" : `${Math.round(n)}`);

/** What there is to gather in a world, how much of it, and how it goes. */
export function GatheringPage({ world }: { world: World }) {
  const [tab, setTab] = useState<"spots" | "types">("spots");
  const g = gatheringOf(world);
  return (
    <div className="space-y-4">
      <Overview world={world} />
      <div className="flex w-fit rounded-lg bg-ink-950/70 p-0.5 text-sm">
        {(["spots", "types"] as const).map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)} className={`rounded-md px-4 py-1 transition-colors ${tab === t ? "bg-ember text-ink-950" : "text-muted hover:text-parchment"}`}>
            {t === "spots" ? `Spots${g.spots.length ? ` (${g.spots.length})` : ""}` : "Types"}
          </button>
        ))}
      </div>
      {tab === "spots" ? <Spots world={world} /> : <Types world={world} />}
    </div>
  );
}

/** How much of each type the world has, to set right at a glance. */
function Overview({ world }: { world: World }) {
  const saveWorld = useStore((s) => s.saveWorld);
  const { list, places, all } = useMemo(() => shares(world), [world]);
  const furnished = world.locations.filter((l) => !l.between && l.things?.length);
  const bare = furnished.filter((l) => !l.things!.some((t) => t.spot)).length;
  const there = list.reduce((n, x) => n + x.now, 0);
  const most = Math.max(1, ...list.map((x) => x.share));
  const now = () => useStore.getState().worlds[world.id];
  return (
    <section className="space-y-3 rounded-2xl border border-ember/15 bg-ember/5 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] tracking-wider text-muted uppercase">Gathering</div>
          <div className="font-display text-lg text-parchment">{all > 0 ? `About ${Math.max(1, Math.round(all))} spot${Math.round(all) > 1 ? "s" : ""} in ${places} place${places === 1 ? "" : "s"}` : "Nothing to gather yet"}</div>
          <div className="text-xs text-muted" title="Places roll for their spots once, along with their objects">
            {there} placed now
          </div>
        </div>
        {all > 0 && furnished.length > 0 && (
          <div className="flex items-center gap-2">
            {bare > 0 && (
              <button className="btn-ghost border border-ember/25 text-ember" title={`Rolls for the ${bare} places that have objects but nothing to gather`} onClick={() => saveWorld(placeSpots(now()))}>
                <MapPin size={14} /> Add to places
              </button>
            )}
            {there > 0 && (
              <ConfirmButton onConfirm={() => saveWorld(placeSpots(now(), true))} confirmLabel="Click again to reroll">
                <Dices size={14} /> Reroll
              </ConfirmButton>
            )}
          </div>
        )}
      </div>
      {all > 0 && (
        <div className="space-y-1">
          {list.map(({ type, share, places: n, now: placed }) => (
            <div key={type.key} className="grid grid-cols-[8rem_1fr_3rem_9rem_6.5rem] items-center gap-3 text-xs">
              <span className="truncate text-parchment">{type.name}</span>
              <span className="h-1.5 overflow-hidden rounded-full bg-white/6">
                <span className="block h-full rounded-full bg-ember transition-all duration-300" style={{ width: `${(share / most) * 100}%` }} />
              </span>
              <span className="text-right text-parchment tabular-nums">{about(share)}%</span>
              <span className="text-muted tabular-nums">
                {about(n)} place{n > 0 && Math.round(n) <= 1 ? "" : "s"}, {placed} now
              </span>
              <label className="flex items-center gap-1 text-muted" title="How often all of its spots turn up">
                ×
                <NumberField integer min={0} max={1000} className="field w-16 px-2 py-0.5 text-center text-xs tabular-nums" aria-label={`How much ${type.name}`} value={type.often} onChange={(often) => changeGathering(world.id, (g) => ({ types: g.types.map((t) => (t.key === type.key ? { ...t, often } : t)) }))} />%
              </label>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Spots
// ---------------------------------------------------------------------------

function Spots({ world }: { world: World }) {
  const g = gatheringOf(world);
  const items = useStore((s) => s.items);
  const imagesOn = useStore((s) => s.settings.images.enabled);
  const catalog = useMemo(() => itemsForWorld(Object.values(items), world.id), [items, world.id]);
  const run = useCultureRun();
  const [count, setCount] = useState(5);
  const [idea, setIdea] = useState("");
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [editing, setEditing] = useState<GatherSpot | null>(null);
  const words = q.trim().toLowerCase();
  const nameOf = (id: ID) => catalog.find((i) => i.id === id)?.name ?? "";
  const shown = g.spots
    .filter((s) => (!type || s.type === type) && (!words || `${s.name} ${s.description} ${s.gives.map((x) => nameOf(x.itemId)).join(" ")}`.toLowerCase().includes(words)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const plain = shown.filter((s) => !s.icon);
  const make = () =>
    run.start("Writing…", async (signal) => {
      const made = await writeSpots({ settings: useStore.getState().settings, worldId: world.id, count, typeKey: kind || undefined, idea, signal });
      if (!made && !signal.aborted) throw new Error("Nothing usable came back. Try again.");
      setIdea("");
    });
  return (
    <div className="space-y-3">
      <div className="space-y-2 rounded-2xl border border-white/5 bg-ink-950/30 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <NumberField integer min={1} max={30} className="field w-16 text-center tabular-nums" aria-label="How many" value={count} onChange={setCount} />
          <select className="field w-40" aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">Any type</option>
            {g.types.map((t) => (
              <option key={t.key} value={t.key}>
                {t.name}
              </option>
            ))}
          </select>
          <input className="field min-w-40 flex-1" placeholder="Something for the swamps…" value={idea} onChange={(e) => setIdea(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !run.running && make()} />
          {run.running ? (
            <button className="btn-ghost" onClick={run.stop}>
              <Loader2 size={14} className="animate-spin text-ember" /> <Square size={12} /> Stop
            </button>
          ) : (
            <button className="btn-ghost border border-ember/25 text-ember" onClick={make}>
              <Wand2 size={14} /> Generate
            </button>
          )}
          <button className="btn-ghost" onClick={() => setEditing(newSpot(kind || g.types[0]?.key || ""))}>
            <Plus size={14} /> Spot
          </button>
        </div>
        {run.error && <p className="text-xs text-rose-300">{run.error}</p>}
      </div>
      {g.spots.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
            <input className="field py-1.5 pl-7 text-sm" placeholder="Search spots…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="field w-auto py-1.5 text-sm" aria-label="Show type" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Any type</option>
            {g.types.map((t) => (
              <option key={t.key} value={t.key}>
                {t.name}
              </option>
            ))}
          </select>
          {imagesOn && plain.length > 0 && (
            <button className="btn-ghost ml-auto" onClick={() => drawSpots(world, plain)}>
              <Paintbrush size={14} /> Draw {plain.length} missing
            </button>
          )}
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
        {shown.map((s) => (
          <SpotCard key={s.id} world={world} spot={s} type={g.types.find((t) => t.key === s.type)} catalog={catalog} onOpen={() => setEditing(s)} />
        ))}
      </div>
      <Modal open={!!editing} onClose={() => setEditing(null)} width="max-w-2xl">
        {editing && <SpotEditor key={editing.id} original={editing} world={world} catalog={catalog} onClose={() => setEditing(null)} />}
      </Modal>
    </div>
  );
}

function SpotCard({ world, spot, type, catalog, onOpen }: { world: World; spot: GatherSpot; type?: GatherType; catalog: CatalogItem[]; onOpen: () => void }) {
  const state = useSpotState(spot.id);
  const r = rarityOf(spotRarity(spot, catalog));
  const gives = spot.gives.flatMap((x) => catalog.find((i) => i.id === x.itemId) ?? []);
  return (
    <button onClick={onOpen} className={`flex flex-col gap-2 rounded-xl border bg-ink-950/40 p-3 text-left transition hover:bg-white/4 ${r.border}`}>
      <div className="flex w-full gap-3">
        <ItemIconBox icon={spot.icon} size={56} state={state} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-parchment" title={spot.name}>
            {spot.name || "Unnamed"}
          </div>
          <div className="text-xs">
            <span className={r.text}>{r.label}</span> <span className="text-muted">{type?.name ?? "No type"}</span>
          </div>
          <div className="mt-1 flex gap-1">
            {gives.map((i) => (
              <span key={i.id} title={i.name}>
                <ItemIconBox icon={i.icon} size={20} />
              </span>
            ))}
          </div>
        </div>
      </div>
      {spot.description && <p className="line-clamp-2 font-serif text-[13px] leading-snug text-parchment/75">{spot.description}</p>}
      <div className="mt-auto flex w-full items-center gap-2 text-[11px] text-muted">
        <MapPin size={11} className="shrink-0" />
        <span className="truncate">{placeNames(world, spot.placeIds) || "Whole world"}</span>
        <span className="ml-auto shrink-0 tabular-nums">{spot.chance}%</span>
      </div>
    </button>
  );
}

function SpotEditor({ original, world, catalog, onClose }: { original: GatherSpot; world: World; catalog: CatalogItem[]; onClose: () => void }) {
  const g = gatheringOf(world);
  const saved = g.spots.find((s) => s.id === original.id);
  const monsters = useStore((s) => s.monsters);
  const settings = useStore((s) => s.settings);
  const [d, setD] = useState(original);
  const [picking, setPicking] = useState(false);
  const state = useSpotState(original.id);
  const patch = (p: Partial<GatherSpot>) => setD((x) => ({ ...x, ...p }));
  // A picture drawn meanwhile is on the saved one.
  useEffect(() => {
    if (saved?.icon !== undefined) setD((x) => ({ ...x, icon: saved.icon }));
  }, [saved?.icon]);
  const type = g.types.find((t) => t.key === d.type);
  const clean = (): GatherSpot => ({ ...d, name: d.name.trim() || "Unnamed" });
  const save = (s = clean()) => changeGathering(world.id, (x) => ({ spots: x.spots.some((o) => o.id === s.id) ? x.spots.map((o) => (o.id === s.id ? s : o)) : [...x.spots, s] }));
  const setRow = (k: number, p: Partial<GatherSpot["gives"][number]>) => patch({ gives: d.gives.map((x, n) => (n === k ? { ...x, ...p } : x)) });
  const add = (i: CatalogItem) => setD((x) => (x.gives.some((o) => o.itemId === i.id) ? x : { ...x, gives: [...x.gives, { itemId: i.id, items: [1, x.gives.length ? 1 : 2], chance: x.gives.length ? 25 : 100 }] }));
  const upload = async (file: File) => {
    const size = settings.images.sizes.icon;
    const ref = await saveImage(await resizeImage(file, size.width, size.height));
    const old = d.icon;
    const s = { ...clean(), icon: ref };
    setD(s);
    save(s);
    if (old && !pictureInUse(old)) deleteImage(old);
  };
  const caught = monstersForWorld(Object.values(monsters), world.id).filter((m) => m.threat === "harmless" || m.threat === "minion").sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-white/5 px-5 py-3">
        <h2 className="font-display text-xl text-parchment">{saved ? "Edit spot" : "New spot"}</h2>
        <button className="icon-btn ml-auto" title="Close" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        <div className="flex gap-4">
          <div className="flex flex-col items-center gap-1.5">
            <ItemIconBox icon={d.icon} size={104} state={state} />
            <div className="flex gap-1">
              {settings.images.enabled && (
                <button
                  className="icon-btn size-7"
                  title={d.icon ? "Draw a new picture" : "Draw a picture"}
                  disabled={!!state || !d.name.trim()}
                  onClick={() => {
                    save();
                    drawSpots(world, [clean()]);
                  }}
                >
                  <Paintbrush size={14} />
                </button>
              )}
              <label className="icon-btn size-7 cursor-pointer" title="Upload a picture">
                <Upload size={14} />
                <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
              </label>
            </div>
          </div>
          <div className="min-w-0 flex-1 space-y-3">
            <input className="field font-display text-lg" placeholder="Ironwood Tree" autoFocus={!saved} value={d.name} onChange={(e) => patch({ name: e.target.value })} />
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Type">
                <select className="field w-40" value={d.type} onChange={(e) => patch({ type: e.target.value })}>
                  {!type && <option value={d.type}>None</option>}
                  {g.types.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Spawns">
                <span className="flex h-9.5 items-center">
                  <Chance value={d.chance} onChange={(chance) => patch({ chance })} />
                </span>
              </Field>
              {type?.fails && (
                <Field label="Difficulty">
                  <span className="flex items-center gap-1">
                    <NumberField className="field w-20 text-center tabular-nums" integer min={2} max={40} value={gatherDc(d, type, catalog)} onChange={(dc) => patch({ dc })} />
                    {d.dc !== undefined && (
                      <button className="icon-btn size-6" title="As its type says" onClick={() => patch({ dc: undefined })}>
                        <RotateCcw size={12} />
                      </button>
                    )}
                  </span>
                </Field>
              )}
            </div>
          </div>
        </div>
        <Field
          label="Description"
          action={
            <GenerateButton
              disabled={!d.name.trim()}
              title="Write it from the name, type and what it gives"
              run={async () => {
                const description = await writeSpotDescription(settings, d, type?.name ?? "", d.gives.flatMap((x) => catalog.find((i) => i.id === x.itemId)?.name ?? []), spotRarity(d, catalog), world);
                if (description) patch({ description });
              }}
            />
          }
        >
          <TextArea serif minRows={2} value={d.description} onChange={(description) => patch({ description })} />
        </Field>
        <Field label="Gives">
          <div className="space-y-1.5">
            {d.gives.map((x, k) => {
              const i = catalog.find((c) => c.id === x.itemId);
              return (
                <div key={x.itemId} className="flex flex-wrap items-center gap-3 rounded-xl bg-white/3 p-1.5">
                  <span className={`flex w-48 min-w-0 items-center gap-2 text-sm ${i ? rarityOf(i.rarity).text : "text-rose-300"}`}>
                    <ItemIconBox icon={i?.icon} size={26} />
                    <span className="truncate" title={i?.name}>{i?.name ?? "Item is gone"}</span>
                  </span>
                  <Range label="Amount" max={99} value={x.items} onChange={(items) => setRow(k, { items })} />
                  <Chance value={x.chance} onChange={(chance) => setRow(k, { chance })} />
                  {!!type?.tools.length && <Tick on={!!x.hand} onChange={(on) => setRow(k, { hand: on || undefined })} label="By hand" title="Takes no tool" />}
                  <button className="icon-btn ml-auto size-6" title="Remove" onClick={() => patch({ gives: d.gives.filter((_, n) => n !== k) })}>
                    <X size={12} />
                  </button>
                </div>
              );
            })}
            <div className="flex flex-wrap items-center gap-2">
              <button className={addBtn} onClick={() => setPicking(true)}>
                <Plus size={11} /> Item
              </button>
              {caught.length > 0 && (
                <select className="field w-36 px-2 py-1 text-xs" aria-label="Add a creature" title="A creature that's caught here, as an item to butcher" value="" onChange={(e) => { const m = caught.find((x) => x.id === e.target.value); if (m) add(creatureItem(m, catalog, world.id)); }}>
                  <option value="">Creature…</option>
                  {caught.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </Field>
        <Field label="Places">
          <LocationTreePicker locations={world.locations} selected={d.placeIds.filter((id) => world.locations.some((l) => l.id === id))} onChange={(placeIds) => patch({ placeIds })} />
          <p className="mt-1.5 text-xs text-parchment/75">{placeNames(world, d.placeIds) || "Whole world"}</p>
        </Field>
        <Field
          label="Picture"
          action={
            <GenerateButton
              disabled={!d.description.trim()}
              title="Write the picture words from the name and description"
              run={async () => {
                const picture = await writeItemPicture(settings, { name: d.name, kind: type?.name ?? "", description: d.description });
                if (picture) patch({ picture });
              }}
            />
          }
        >
          <input className="field" placeholder="Plain words for what it looks like" value={d.picture ?? ""} onChange={(e) => patch({ picture: e.target.value || undefined })} />
        </Field>
      </div>
      <footer className="flex items-center gap-2 border-t border-white/5 px-5 py-3">
        {saved && (
          <DeleteIcon
            title="Delete spot"
            onConfirm={() => {
              changeGathering(world.id, (x) => ({ spots: x.spots.filter((o) => o.id !== d.id) }));
              const w = useStore.getState().worlds[world.id];
              // It no longer stands anywhere either.
              if (w?.locations.some((l) => l.things?.some((t) => t.spot === d.id))) useStore.getState().saveWorld({ ...w, locations: w.locations.map((l) => (l.things?.some((t) => t.spot === d.id) ? { ...l, things: l.things.filter((t) => t.spot !== d.id) } : l)), updatedAt: Date.now() });
              onClose();
            }}
          />
        )}
        <button className="btn-ghost ml-auto" onClick={onClose}>
          Cancel
        </button>
        <button className="btn-primary" onClick={() => { save(); onClose(); }}>
          Save
        </button>
      </footer>
      <ItemPickerDialog open={picking} onClose={() => setPicking(false)} worldId={world.id} have={Object.fromEntries(d.gives.map((x) => [x.itemId, x.items[1]]))} onPick={add} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

function Types({ world }: { world: World }) {
  const g = gatheringOf(world);
  const rules = rulesOf(world);
  const tables = worldLoot(world).tables;
  const [open, setOpen] = useState<string | null>(null);
  const edit = (fn: (l: GatherType[]) => GatherType[]) => changeGathering(world.id, (x) => ({ types: fn(x.types) }));
  const num = (label: string, value: number, set: (n: number) => void, max: number, title?: string) => (
    <Field label={label}>
      <NumberField integer min={0} max={max} className="field w-20 text-center tabular-nums" title={title} value={value} onChange={set} />
    </Field>
  );
  return (
    <section className="space-y-2">
      <div className="flex">
        <button
          className="btn-ghost ml-auto"
          onClick={() => {
            const t = newGatherType();
            edit((l) => [...l, t]);
            setOpen(t.key);
          }}
        >
          <Plus size={14} /> Type
        </button>
      </div>
      {g.types.map((t) => {
        const update = (p: Partial<GatherType>) => edit((l) => l.map((x) => (x.key === t.key ? { ...x, ...p } : x)));
        const n = g.spots.filter((s) => s.type === t.key).length;
        const ability = attributesOf(rules).find((a) => a.key === gatherAbility(t, rules));
        const free = tables.filter((l) => !t.tables.some((x) => x.id === l.id)).sort((a, b) => Number(b.for === "gathering") - Number(a.for === "gathering"));
        return (
          <RuleCard
            key={t.key}
            open={open === t.key}
            onToggle={() => setOpen(open === t.key ? null : t.key)}
            icon={<Pickaxe size={15} />}
            name={t.name}
            line={[`${n} spot${n === 1 ? "" : "s"}`, t.fails && `${ability?.short ?? t.ability.toUpperCase()} ${t.dc}`, t.tools.join(", ") || "no tool", t.regrows ? `back in ${t.regrows} day${t.regrows === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")}
            onDelete={() => edit((l) => l.filter((x) => x.key !== t.key))}
          >
            <Field label="Name">
              <input className="field" value={t.name} onChange={(e) => update({ name: e.target.value })} />
            </Field>
            <Field label="Also called">
              <TagInput tags={t.words} onChange={(words) => update({ words })} suggestions={[]} placeholder="rock" />
            </Field>
            <Field label="Tools" hint="Any one of them. Goes by an item's name, tags or weapon type.">
              <TagInput tags={t.tools} onChange={(tools) => update({ tools })} suggestions={["axe", "pickaxe", "blunt force", "explosive", "fishing rod", "shovel", "sickle"]} placeholder="None" />
            </Field>
            <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
              <div className="pb-2">
                <Tick on={t.fails} onChange={(fails) => update({ fails })} label="Can fail" title="A failed roll uses up a chance and gives nothing" />
              </div>
              {t.fails && (
                <>
                  <Field label="Rolls">
                    <select className="field w-36" value={gatherAbility(t, rules)} onChange={(e) => update({ ability: e.target.value })}>
                      {attributesOf(rules).map((a) => (
                        <option key={a.key} value={a.key}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {num("Difficulty", t.dc, (dc) => update({ dc }), 40)}
                  {num("Per rarity", t.step, (step) => update({ step }), 10, "Added for each rarity above Common")}
                </>
              )}
            </div>
            <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
              {num("Minutes", t.minutes, (minutes) => update({ minutes }), 10080)}
              <Field label="Chances">
                <Range label="Chances" max={99} value={t.chances} onChange={([a, b]) => update({ chances: [Math.max(1, a), Math.max(1, b)] })} />
              </Field>
              {num("Regrows (days)", t.regrows, (regrows) => update({ regrows }), 9999, "0: never")}
              <Field label="Found">
                <select className="field w-32" value={t.where} onChange={(e) => update({ where: e.target.value as GatherType["where"] })}>
                  {WHERE.map((w) => (
                    <option key={w.key} value={w.key}>
                      {w.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Loot tables">
              <div className="flex flex-wrap items-center gap-2">
                {t.tables.map((x) => (
                  <span key={x.id} className="flex items-center gap-2 rounded-xl bg-white/3 p-1 pl-2.5 text-xs text-parchment">
                    {tables.find((l) => l.id === x.id)?.name ?? "Gone"}
                    <Chance value={x.chance} onChange={(chance) => update({ tables: t.tables.map((o) => (o.id === x.id ? { ...o, chance } : o)) })} />
                    <button className="icon-btn size-6" title="Remove" onClick={() => update({ tables: t.tables.filter((o) => o.id !== x.id) })}>
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {free.length > 0 && (
                  <select className="field w-32 px-2 py-1 text-xs" aria-label="Add a loot table" value="" onChange={(e) => e.target.value && update({ tables: [...t.tables, { id: e.target.value, chance: 5 }] })}>
                    <option value="">Add…</option>
                    {free.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </Field>
            <Field label="Usually gives" hint="A guide for generating its spots.">
              <input className="field" value={t.gives} onChange={(e) => update({ gives: e.target.value })} />
            </Field>
          </RuleCard>
        );
      })}
      {!!world.gathering?.types && (
        <ConfirmButton onConfirm={() => changeGathering(world.id, () => ({ types: undefined }))} confirmLabel="Click again to reset">
          <RotateCcw size={13} /> Reset
        </ConfirmButton>
      )}
    </section>
  );
}
