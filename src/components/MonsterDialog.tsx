import { useEffect, useState } from "react";
import { Clock, Globe2, Heart, Loader2, Paintbrush, Plus, Shield, Skull, Trash2, Upload, X } from "lucide-react";
import type { Ability, Monster, Threat } from "../types";
import { useStore } from "../store";
import { buildOf, slotTypesOf } from "../lib/body";
import { Modal } from "./PortraitGrid";
import { ResistSelect } from "./ResistSelect";
import { TypeSelect } from "./ActionTypes";
import { ConfirmButton, DeleteIcon, Field, GenerateButton, TextArea } from "./form";
import { writeMonsterField } from "../lib/fieldgen";
import { DiceInput } from "./CharacterEditor";
import { Chance, Range } from "./Amounts";
import { ItemIconBox } from "./ItemDialog";
import { ItemPickerDialog } from "./ItemPickerDialog";
import { writeCarries } from "../lib/creatureitems";
import { rarityOf } from "../lib/items";
import { MONSTER_TYPES, THREATS, attack, monsterAvoid, monsterPrompt, threatOf, typicalStats } from "../lib/monsters";
import { ABILITIES } from "../lib/mechanics";
import { rulesOf } from "../lib/rules";
import { writeHome } from "../lib/spawngen";
import { HomesField } from "./SpawnParts";
import { EffectUses, UsesInput } from "./ruleParts";
import { writeMonsterPicture } from "../lib/generate";
import { runBatch, usePaintQueue } from "../lib/paintQueue";
import { resizeImage, saveImage, useImage } from "../lib/images";

/** Queues portraits for bestiary monsters. */
export function drawPortraits(list: Monster[]) {
  runBatch(list.map((m) => ({ kind: "portrait" as const, monsterId: m.id, worldId: m.worldIds[0], tags: [], label: m.name, prompt: monsterPrompt(m), avoid: monsterAvoid(m) })));
}

export function usePortraitState(id: string): "painting" | "queued" | null {
  return usePaintQueue((q) => (q.current?.monsterId === id ? "painting" : q.queue.some((s) => s.monsterId === id) ? "queued" : null));
}

/** A monster's portrait, or a skull while it has none. */
export function MonsterPortrait({ image, size = 56, state, className = "" }: { image?: string; size?: number; state?: "painting" | "queued" | null; className?: string }) {
  const url = useImage(image);
  return (
    <div className={`relative shrink-0 overflow-hidden rounded-xl bg-ink-950 ring-1 ring-white/8 ${className}`} style={{ width: size, height: size }}>
      {url ? (
        <img src={url} alt="" className={`size-full object-cover ${state ? "opacity-40" : ""}`} />
      ) : (
        <div className="flex size-full items-center justify-center text-muted/50">
          <Skull size={size * 0.4} />
        </div>
      )}
      {state && (
        <div className="absolute inset-0 flex items-center justify-center text-parchment" title={state === "painting" ? "Drawing…" : "Waiting to be drawn"}>
          {state === "painting" ? <Loader2 size={size * 0.35} className="animate-spin" /> : <Clock size={size * 0.3} />}
        </div>
      )}
    </div>
  );
}

const ABILITY_SHORT: Record<Ability, string> = { str: "STR", dex: "DEX", con: "CON", int: "INT", wis: "WIS", cha: "CHA" };

export function MonsterDialog({ monster, onClose }: { monster: Monster | null; onClose: () => void }) {
  return (
    <Modal open={!!monster} onClose={onClose} width="max-w-3xl">
      {monster && <Editor key={monster.id} original={monster} onClose={onClose} />}
    </Modal>
  );
}

function Editor({ original, onClose }: { original: Monster; onClose: () => void }) {
  const saved = useStore((s) => s.monsters[original.id]);
  const worlds = useStore((s) => s.worlds);
  const settings = useStore((s) => s.settings);
  const saveMonster = useStore((s) => s.saveMonster);
  const deleteMonster = useStore((s) => s.deleteMonster);
  const [d, setD] = useState<Monster>(original);
  const types = slotTypesOf(rulesOf(worlds[d.worldIds[0]]));
  const [error, setError] = useState<string | null>(null);
  const state = usePortraitState(original.id);
  const isNew = !saved;
  const items = useStore((s) => s.items);
  const [picking, setPicking] = useState(false);
  const carries = d.carries ?? [];
  const setCarries = (l: NonNullable<Monster["carries"]>) => patch({ carries: l.length ? l : undefined });
  const patch = (p: Partial<Monster>) => setD((x) => ({ ...x, ...p }));
  const writePicture = async () => {
    const picture = await writeMonsterPicture(settings, d);
    if (picture) patch({ picture });
  };
  const write = (field: "description" | "behavior") => async () => {
    const text = await writeMonsterField(settings, d, field, worlds[d.worldIds[0]]);
    if (text) patch({ [field]: text });
  };
  const writeItems = async () => {
    const got = await writeCarries(settings, d, worlds[d.worldIds[0]]);
    setD((x) => ({ ...x, carries: [...(x.carries ?? []), ...got.filter((g) => !x.carries?.some((c) => c.itemId === g.itemId))] }));
  };
  const image = saved?.image ?? d.image;
  useEffect(() => {
    if (saved?.image !== undefined) setD((x) => ({ ...x, image: saved.image }));
  }, [saved?.image]);

  // Numbers left at their threat's usual values follow a new threat.
  const setThreat = (threat: Threat) =>
    setD((x) => {
      const was = typicalStats(x.threat);
      const now = typicalStats(threat);
      return {
        ...x,
        threat,
        level: x.level === was.level ? now.level : x.level,
        hp: x.hp === was.hp ? now.hp : x.hp,
        armorClass: x.armorClass === was.armorClass ? now.armorClass : x.armorClass,
      };
    });
  const setAttack = (id: string, p: Partial<Monster["attacks"][number]>) => patch({ attacks: d.attacks.map((a) => (a.id === id ? { ...a, ...p } : a)) });

  const clean = (): Monster => ({
    ...d,
    name: d.name.trim() || "Unnamed creature",
    type: d.type.trim() || "Beast",
    attacks: d.attacks.filter((a) => a.name.trim()).map((a) => ({ ...a, name: a.name.trim(), dice: a.dice?.trim() || undefined })),
  });
  const save = () => {
    saveMonster(clean());
    onClose();
  };
  const draw = () => {
    const m = clean();
    saveMonster(m);
    drawPortraits([m]);
  };
  const upload = async (file: File) => {
    setError(null);
    try {
      const size = settings.images.sizes.portrait;
      const ref = await saveImage(await resizeImage(file, size.width, size.height));
      const m = { ...clean(), image: ref };
      setD(m);
      saveMonster(m);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const t = threatOf(d.threat);
  const freeWorlds = Object.values(worlds)
    .filter((w) => !d.worldIds.includes(w.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  const num = (v: string, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(v) || 0)));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-white/5 px-5 py-3">
        <h2 className="font-display text-xl text-parchment">{isNew ? "Create a creature" : "Edit creature"}</h2>
        <button className="icon-btn ml-auto" onClick={onClose}>
          <X size={16} />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        <div className="flex gap-4">
          <div className="flex flex-col items-center gap-1.5">
            <div className={`rounded-xl border-2 p-0.5 ${t.border}`}>
              <MonsterPortrait image={image} size={120} state={state} />
            </div>
            <div className="flex gap-1">
              {settings.images.enabled && (
                <button className="icon-btn size-7" title={image ? "Draw a new portrait" : "Draw creature"} disabled={!!state || !d.name.trim()} onClick={draw}>
                  <Paintbrush size={14} />
                </button>
              )}
              <label className="icon-btn size-7 cursor-pointer" title="Upload a portrait">
                <Upload size={14} />
                <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              </label>
              {image && (
                <DeleteIcon
                  className="icon-btn size-7"
                  title="Remove the portrait"
                  confirmTitle="Click again to remove the portrait"
                  onConfirm={() => {
                    const m = { ...clean(), image: undefined };
                    setD(m);
                    if (saved) saveMonster(m);
                  }}
                />
              )}
            </div>
            {settings.images.enabled && !image && !state && (
              <button className="text-xs text-ember hover:underline disabled:opacity-40" disabled={!d.name.trim()} onClick={draw}>
                Draw creature
              </button>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-3">
            <input
              className="field font-display text-lg"
              placeholder="Name, e.g. Ash Wraith"
              value={d.name}
              autoFocus={isNew}
              onChange={(e) => patch({ name: e.target.value })}
            />
            <div className="grid grid-cols-[1fr_1fr_4rem_1.5fr_auto] gap-2">
              <Field label="Type">
                <input className="field" list="monster-types" value={d.type} onChange={(e) => patch({ type: e.target.value })} />
                <datalist id="monster-types">
                  {MONSTER_TYPES.map((x) => (
                    <option key={x} value={x} />
                  ))}
                </datalist>
              </Field>
              <Field label="Threat">
                <select className={`field ${t.text}`} value={d.threat} onChange={(e) => setThreat(e.target.value as Threat)}>
                  {THREATS.map((x) => (
                    <option key={x.key} value={x.key}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Level">
                <input type="number" min={1} max={30} className="field tabular-nums" value={d.level} onChange={(e) => patch({ level: num(e.target.value, 1, 30) })} />
              </Field>
              <Field label="Slots">
                <select className="field" title="What it can wear and hold, and where it can be hurt" value={types.some((s) => s.id === d.body) ? d.body : ""} onChange={(e) => patch({ body: e.target.value || undefined })}>
                  <option value="">Auto: {types.find((s) => s.id === buildOf({ ...d, body: undefined }))?.name}</option>
                  {types.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name || "Unnamed"}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Speaks">
                <select className="field" value={!d.speaks ? "none" : d.mind ? "mind" : "voice"} onChange={(e) => patch({ speaks: e.target.value !== "none", mind: e.target.value === "mind" || undefined })}>
                  <option value="none">None</option>
                  <option value="voice">Voice</option>
                  <option value="mind">Mind</option>
                </select>
              </Field>
            </div>
            <Field label="Manner of speech">
              <input className="field" placeholder="in smells and pictures" title="Also how it comes across to someone an effect lets understand it" value={d.talk ?? ""} onChange={(e) => patch({ talk: e.target.value || undefined })} />
            </Field>
            <div className="grid grid-cols-[auto_auto_1fr] items-end gap-2">
              <Field label="HP">
                <label className="relative block w-24" title={`Usual for ${t.label}: ${t.hp.join("-")}`}>
                  <Heart size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-rose-400/70" />
                  <input type="number" min={1} className="field pl-7 tabular-nums" value={d.hp} onChange={(e) => patch({ hp: num(e.target.value, 1, 9999) })} />
                </label>
              </Field>
              <Field label="AC">
                <label className="relative block w-20" title={`Usual for ${t.label}: ${t.ac.join("-")}`}>
                  <Shield size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sky-300/70" />
                  <input type="number" min={1} max={30} className="field pl-7 tabular-nums" value={d.armorClass} onChange={(e) => patch({ armorClass: num(e.target.value, 1, 30) })} />
                </label>
              </Field>
              <div className="grid grid-cols-6 gap-1">
                {ABILITIES.map((a) => (
                  <label key={a} className="flex flex-col items-center gap-0.5">
                    <span className="text-[10px] tracking-wider text-muted">{ABILITY_SHORT[a]}</span>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      className="field px-1 text-center tabular-nums"
                      value={d.abilities[a]}
                      onChange={(e) => patch({ abilities: { ...d.abilities, [a]: num(e.target.value, 1, 30) } })}
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>

        <Field
          label="Description"
          hint="What it looks like and what it is."
          action={<GenerateButton run={write("description")} disabled={!d.name.trim()} title="Write a description from the name, type and threat (text already here is kept as a draft)" />}
        >
          <TextArea serif minRows={2} value={d.description} onChange={(v) => patch({ description: v })} placeholder="A hunched shape of grey ash with ember eyes…" />
        </Field>
        <Field
          label="Picture"
          hint="What its portrait shows, as visual traits, most unusual first. Empty: the description is used."
          action={<GenerateButton run={writePicture} disabled={!d.description.trim()} title="Write the picture traits from the description" />}
        >
          <TextArea minRows={1} value={d.picture ?? ""} onChange={(v) => patch({ picture: v || undefined })} placeholder="round body covered in green moss, no ears, glossy black eyes…" />
        </Field>
        <Field
          label="Behavior"
          hint="How it acts and fights; the model plays it this way on its turns."
          action={<GenerateButton run={write("behavior")} disabled={!d.description.trim()} title="Write its behavior from the description" />}
        >
          <TextArea serif minRows={2} value={d.behavior} onChange={(v) => patch({ behavior: v })} placeholder="Hunts in packs, circles before striking, flees from fire." />
        </Field>

        <Field label="Lives in" action={<GenerateButton run={async () => patch(await writeHome(settings, d, worlds[d.worldIds[0]], Object.values(useStore.getState().monsters).filter((m) => m.id !== d.id)))} disabled={!d.name.trim() || !d.description.trim()} title="Work it out from the description" />}>
          <HomesField monster={d} world={worlds[d.worldIds[0]]} onChange={patch} />
        </Field>

        <Field label="Attacks">
          <div className="space-y-1.5">
            {d.attacks.map((a) => (
              <div key={a.id} className="grid grid-cols-12 gap-1.5">
                <input className="field col-span-3 font-semibold" placeholder="Name" value={a.name} onChange={(e) => setAttack(a.id, { name: e.target.value })} />
                <DiceInput className="col-span-2" value={a.dice ?? ""} onChange={(v) => setAttack(a.id, { dice: v })} />
                <select className="field col-span-2" value={a.effect ?? "damage"} onChange={(e) => setAttack(a.id, { effect: e.target.value as "damage" | "healing" | "utility" })}>
                  <option value="damage">Damage</option>
                  <option value="healing">Healing</option>
                  <option value="utility">Other</option>
                </select>
                <ResistSelect className="col-span-4" spell={a} rules={rulesOf(worlds[d.worldIds[0]])} onChange={(resist) => setAttack(a.id, { resist })} />
                <button className="icon-btn col-span-1 self-center justify-self-end" title="Remove" onClick={() => patch({ attacks: d.attacks.filter((x) => x.id !== a.id) })}>
                  <X size={14} />
                </button>
                <TypeSelect className="col-span-4 col-start-8 row-start-2 mb-1" spell={a} rules={rulesOf(worlds[d.worldIds[0]])} onChange={(type) => setAttack(a.id, { type })} />
                <input className="field col-span-7 col-start-1 row-start-2 mb-1" placeholder="What it does" value={a.description} onChange={(e) => setAttack(a.id, { description: e.target.value })} />
                <div className="col-span-11 flex items-center gap-2" title="How often it can be used in one fight">
                  <span className="w-10 shrink-0 text-xs text-muted">Uses</span>
                  <UsesInput fight value={a.uses} onChange={(uses) => setAttack(a.id, { uses })} />
                </div>
                <div className="col-span-11 mb-2 flex items-start gap-2" title="What a hit leaves on whoever it strikes">
                  <span className="w-10 shrink-0 pt-1.5 text-xs text-muted">Leaves</span>
                  <div className="min-w-0 flex-1">
                    <EffectUses action value={a.effects ?? []} rules={rulesOf(worlds[d.worldIds[0]])} name={a.name} onChange={(effects) => setAttack(a.id, { effects: effects.length ? effects : undefined })} />
                  </div>
                </div>
              </div>
            ))}
            <button className="btn-ghost py-1 text-xs" onClick={() => patch({ attacks: [...d.attacks, attack("", t.dice)] })}>
              <Plus size={13} /> Add attack
            </button>
          </div>
        </Field>

        <Field label="Items" action={<GenerateButton run={writeItems} disabled={!d.name.trim() || !d.description.trim()} title="Make a few items just for this creature" />}>
          <div className="space-y-1.5">
            {carries.map((x) => {
              const i = items[x.itemId];
              const set = (p: Partial<typeof x>) => setCarries(carries.map((y) => (y.itemId === x.itemId ? { ...y, ...p } : y)));
              return (
                <div key={x.itemId} className="flex items-center gap-3">
                  <span className={`flex min-w-0 flex-1 items-center gap-2 text-xs ${i ? rarityOf(i.rarity).text : "text-muted"}`}>
                    <ItemIconBox icon={i?.icon} size={24} />
                    <span className="truncate" title={i?.description || i?.name}>{i?.name ?? "Item is gone"}</span>
                  </span>
                  <select className="field w-28 px-2 py-1 text-xs" aria-label="Where it is" title="It uses what it carries, and can lose it. A body part is only there once it's dead." value={x.body ? "body" : "pack"} onChange={(e) => set({ body: e.target.value === "body" || undefined })}>
                    <option value="pack">Carried</option>
                    <option value="body">Body part</option>
                  </select>
                  <Range label="Amount" max={999} value={x.items} onChange={(items) => set({ items })} />
                  <Chance value={x.chance} onChange={(chance) => set({ chance })} />
                  <button className="icon-btn size-6" title="Remove" onClick={() => setCarries(carries.filter((y) => y.itemId !== x.itemId))}>
                    <X size={12} />
                  </button>
                </div>
              );
            })}
            <button className="btn-ghost py-1 text-xs" onClick={() => setPicking(true)}>
              <Plus size={13} /> Add item
            </button>
            <ItemPickerDialog
              open={picking}
              onClose={() => setPicking(false)}
              worldId={d.worldIds[0]}
              have={Object.fromEntries(carries.map((x) => [x.itemId, x.items[1]]))}
              onPick={(i) => setCarries(carries.some((x) => x.itemId === i.id) ? carries.map((x) => (x.itemId === i.id ? { ...x, items: [x.items[0], x.items[1] + 1] } : x)) : [...carries, { itemId: i.id, items: [1, 1], chance: 100 }])}
            />
          </div>
        </Field>

        <Field label="Worlds" hint="Worlds whose DM can bring this creature in. None means any world.">
          <div className="flex flex-wrap items-center gap-1.5">
            {d.worldIds.length === 0 && <span className="rounded-full border border-white/10 px-2.5 py-1 text-xs text-muted">Any world</span>}
            {d.worldIds.map((id) => (
              <span key={id} className="inline-flex items-center gap-1.5 rounded-full border border-arcane/30 bg-arcane/10 py-1 pr-1 pl-2.5 text-xs text-violet-100">
                <Globe2 size={12} /> {worlds[id]?.name ?? "Deleted world"}
                <button className="rounded-full p-0.5 opacity-60 hover:bg-white/10 hover:opacity-100" title="Remove" onClick={() => patch({ worldIds: d.worldIds.filter((x) => x !== id) })}>
                  <X size={11} />
                </button>
              </span>
            ))}
            {freeWorlds.length > 0 && (
              <select
                className="rounded-full border border-dashed border-white/15 bg-transparent px-2.5 py-1 text-xs text-muted outline-none hover:border-white/30"
                value=""
                onChange={(e) => e.target.value && patch({ worldIds: [...d.worldIds, e.target.value] })}
              >
                <option value="">+ Add a world…</option>
                {freeWorlds.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </Field>
        {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
      </div>

      <footer className="flex items-center gap-2 border-t border-white/5 px-5 py-3">
        {!isNew && (
          <ConfirmButton
            confirmLabel="Click again to delete this creature"
            onConfirm={() => {
              deleteMonster(original.id);
              onClose();
            }}
          >
            <Trash2 size={14} /> Delete
          </ConfirmButton>
        )}
        <button className="btn-ghost ml-auto" onClick={onClose}>
          Cancel
        </button>
        <button className="btn-primary" onClick={save}>
          {isNew ? "Create" : "Save"}
        </button>
      </footer>
    </div>
  );
}
