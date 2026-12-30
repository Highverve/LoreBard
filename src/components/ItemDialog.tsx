import { SlotSelect } from "./SlotSelect";
import { useEffect, useState } from "react";
import { Clock, Coins, Globe2, Loader2, Package, Paintbrush, Plus, Trash2, Upload, X } from "lucide-react";
import type { CatalogItem, ItemKind, ItemBar, Rarity, Rules } from "../types";
import { rulesOf, signed } from "../lib/rules";
import { enchantments } from "../lib/enchant";
import { craftingOf } from "../lib/recipes";
import { lessonsOf } from "../lib/skills";
import { guessWeapon, weaponKindsOf } from "../lib/weapons";
import { hasOfItself, usualMax } from "../lib/itembars";
import { ItemOwnActions } from "./ItemActions";
import { NumberField } from "./NumberField";
import { BarChanges, EffectUses, TagsInput, Tick, addBtn, barOptions, type BarOption } from "./ruleParts";
import { useStore } from "../store";
import { Modal } from "./PortraitGrid";
import { ConfirmButton, DeleteIcon, Field, GenerateButton, TextArea } from "./form";
import { writeItemDescription, writeItemPicture } from "../lib/fieldgen";
import { DiceInput } from "./CharacterEditor";
import { ITEM_KINDS, MATERIALS, RARITIES, coins, iconPrompt, rarityOf } from "../lib/items";
import { runBatch, usePaintQueue } from "../lib/paintQueue";
import { resizeImage, saveImage, useImage } from "../lib/images";
import { deleteImage } from "../lib/images";
import { pictureInUse } from "../store";

/** Queues an icon for a catalog item (the Gallery's Items tab shows it too). */
export function drawIcons(items: CatalogItem[]) {
  runBatch(items.map((i) => ({ kind: "icon" as const, itemId: i.id, worldId: i.worldIds[0], tags: [i.name.toLowerCase()], label: i.name, prompt: iconPrompt(i) })));
}

/** Where an item's icon is in the picture queue. */
export function useIconState(id: string): "painting" | "queued" | null {
  return usePaintQueue((q) => (q.current?.itemId === id ? "painting" : q.queue.some((s) => s.itemId === id) ? "queued" : null));
}

/** An item's icon, or a glyph while it has none. */
export function ItemIconBox({ icon, size = 56, state }: { icon?: string; size?: number; state?: "painting" | "queued" | null }) {
  const url = useImage(icon);
  return (
    <div className="relative shrink-0 overflow-hidden rounded-xl bg-ink-950 ring-1 ring-white/8" style={{ width: size, height: size }}>
      {url ? (
        <img src={url} alt="" className={`size-full object-cover ${state ? "opacity-40" : ""}`} />
      ) : (
        <div className="flex size-full items-center justify-center text-muted/50">
          <Package size={size * 0.4} />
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

/** What an item does by rule. Its written effect is for the reader and the storyteller; this is what the game carries out. */
/** What its kinds come to here: "food: +30 Hunger". An amount set above goes first. */
function countsAs(item: Pick<CatalogItem, "bars" | "tags">, rules: Rules): string {
  const does = rules.bars.flatMap((b) => (b.tags ?? []).filter((t) => item.tags?.includes(t.tag)).map((t) => (item.bars?.some((x) => x.key === b.key) ? `${b.name} goes by the amount above` : `${t.tag}: ${signed(t.amount)} ${b.name}, unless you set its own amount above`)));
  return does.length ? `${does.join(". ")}.` : "What kind of thing it is, for bars that go by it: food for Hunger.";
}

/** Which bars the item itself has, and how much they hold. Untouched ones go by the world's rules. */
function Gauges({ item, rules, onChange }: { item: Pick<CatalogItem, "tags" | "gauges" | "unrepairable"> & { kind?: CatalogItem["kind"]; rarity?: CatalogItem["rarity"] }; rules: Rules; onChange: (p: Pick<CatalogItem, "gauges" | "unrepairable">) => void }) {
  const bars = (rules.itemBars ?? []).filter((b) => !b.off);
  if (!bars.length) return null;
  const like = { kind: item.kind ?? "misc", tags: item.tags, rarity: item.rarity };
  // Only what differs from the rules is kept: another highest value, or 0 for one it doesn't have.
  const save = (g: Record<string, number>) => onChange({ gauges: Object.keys(g).length ? g : undefined });
  const without = (key: string) => {
    const { [key]: _was, ...rest } = item.gauges ?? {};
    return rest;
  };
  const byKind = bars.filter((b) => hasOfItself(b, like));
  const drop = (key: string) => (byKind.some((b) => b.key === key) ? { ...without(key), [key]: 0 } : without(key));
  const put = (g: Record<string, number>, b: ItemBar, n = usualMax(b, like)) => {
    const { [b.key]: _was, ...rest } = g;
    return byKind.includes(b) && n === usualMax(b, like) ? rest : { ...rest, [b.key]: n };
  };
  const added = Object.keys(item.gauges ?? {}).flatMap((k) => bars.filter((b) => b.key === k && !byKind.includes(b)));
  const has = [...byKind, ...added].map((b) => ({ b, n: item.gauges?.[b.key] ?? usualMax(b, like) })).filter((x) => x.n > 0);
  const free = bars.filter((b) => !has.some((x) => x.b === b));
  return (
    <Field label="Item bars">
      <div className="flex flex-wrap items-center gap-2">
        {has.map(({ b, n }) => (
          <span key={b.key} className="flex items-center gap-1 rounded-xl bg-white/3 p-1" title={b.text}>
            <NumberField className="field w-20 px-2 py-1 font-mono text-xs" aria-label={`Most ${b.name}`} integer min={1} max={9999} value={n} onChange={(v) => save(put(item.gauges ?? {}, b, v))} />
            <select className="field w-32 px-2 py-1" aria-label="Item bar" value={b.key} onChange={(e) => save(put(drop(b.key), bars.find((x) => x.key === e.target.value)!))}>
              {[b, ...free].map((o) => (
                <option key={o.key} value={o.key}>
                  {o.name}
                </option>
              ))}
            </select>
            <button className="icon-btn size-6" title="Remove" onClick={() => save(drop(b.key))}>
              <X size={12} />
            </button>
          </span>
        ))}
        {free.length > 0 && (
          <button className={addBtn} onClick={() => save(put(item.gauges ?? {}, free[0]))}>
            <Plus size={11} /> Bar
          </button>
        )}
      </div>
      {has.some((x) => x.b.repair) && (
        <div className="mt-2">
          <Tick on={!!item.unrepairable} label="Unrepairable" title="Gone once it breaks" onChange={(v) => onChange({ unrepairable: v || undefined })} />
        </div>
      )}
    </Field>
  );
}

export function ItemRules({ item, onChange, rules, bars }: { item: Pick<CatalogItem, "name" | "bars" | "effects" | "tags" | "teaches" | "weapon" | "gauges" | "unrepairable" | "actions" | "lacks" | "droppable"> & { kind?: CatalogItem["kind"]; rarity?: CatalogItem["rarity"] }; onChange: (p: Pick<CatalogItem, "bars" | "effects" | "tags" | "teaches" | "weapon" | "gauges" | "unrepairable" | "actions" | "lacks" | "droppable">) => void; rules: Rules; bars?: BarOption[] }) {
  const lessons = lessonsOf(rules);
  return (
    <div className="space-y-3 rounded-2xl border border-white/5 bg-ink-950/30 p-4">
      <div>
        <h3 className="font-display text-ember">What it does by rule</h3>
        <p className="text-xs text-muted">The game carries this out by itself. The effect above is how it reads.</p>
      </div>
      <Field label="When used, changes bars">
        <BarChanges value={item.bars ?? []} options={barOptions(rules, bars)} onChange={(v) => onChange({ bars: v.length ? v : undefined })} />
      </Field>
      <Field label="Brings effects">
        <EffectUses carried={item.kind === "misc" || item.kind === "quest"} value={item.effects ?? []} rules={rules} name={item.name} onChange={(v) => onChange({ effects: v.length ? v : undefined })} />
      </Field>
      <Field label="Counts as" hint={countsAs(item, rules)}>
        <TagsInput value={item.tags ?? []} rules={rules} onChange={(v) => onChange({ tags: v.length ? v : undefined })} />
      </Field>
      <Gauges item={item} rules={rules} onChange={onChange} />
      <ItemOwnActions item={item} rules={rules} onChange={onChange} />
      {item.kind === "weapon" && (
        <Field label="Weapon type">
          <select className="field" value={weaponKindsOf(rules).some((k) => k.key === item.weapon) ? item.weapon : ""} onChange={(e) => onChange({ weapon: e.target.value })}>
            <option value="">Guess: {(weaponKindsOf(rules).find((k) => k.key === guessWeapon(item.name, rules)) ?? { name: "Other weapons" }).name}</option>
            {weaponKindsOf(rules).map((k) => (
              <option key={k.key} value={k.key}>
                {k.name || "Unnamed"}
              </option>
            ))}
          </select>
        </Field>
      )}
      {lessons.length > 0 && item.kind !== "weapon" && item.kind !== "armor" && (
        <Field label="Teaches">
          <select className="field" value={lessons.some((a) => a.id === item.teaches) ? item.teaches : ""} onChange={(e) => onChange({ teaches: e.target.value })}>
            <option value="">Nothing</option>
            {lessons.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
      )}
    </div>
  );
}

/** Create or edit a catalog item. */
export function ItemDialog({ item, onClose }: { item: CatalogItem | null; onClose: () => void }) {
  return (
    <Modal open={!!item} onClose={onClose} width="max-w-2xl">
      {item && <Editor key={item.id} original={item} onClose={onClose} />}
    </Modal>
  );
}

function Editor({ original, onClose }: { original: CatalogItem; onClose: () => void }) {
  const saved = useStore((s) => s.items[original.id]);
  const worlds = useStore((s) => s.worlds);
  const settings = useStore((s) => s.settings);
  const saveItem = useStore((s) => s.saveItem);
  const deleteItem = useStore((s) => s.deleteItem);
  const [d, setD] = useState<CatalogItem>(original);
  const [error, setError] = useState<string | null>(null);
  const state = useIconState(original.id);
  const isNew = !saved;
  const patch = (p: Partial<CatalogItem>) => setD((x) => ({ ...x, ...p }));
  // The icon lives on the saved item (drawing finishes after this closes), so show that one.
  const icon = saved?.icon ?? d.icon;
  useEffect(() => {
    if (saved?.icon !== undefined) setD((x) => ({ ...x, icon: saved.icon }));
  }, [saved?.icon]);

  const setRarity = (rarity: Rarity) =>
    setD((x) => ({
      ...x,
      rarity,
      // A value left at its rarity's usual worth follows the new rarity.
      value: x.value === rarityOf(x.rarity).value ? rarityOf(rarity).value : x.value,
    }));

  const clean = (): CatalogItem => ({ ...d, name: d.name.trim() || "Unnamed item", dice: d.dice?.trim() || undefined, effect: d.effect?.trim() || undefined });
  const save = () => {
    saveItem(clean());
    onClose();
  };
  const draw = () => {
    const it = clean();
    saveItem(it);
    drawIcons([it]);
  };
  const upload = async (file: File) => {
    setError(null);
    try {
      const size = settings.images.sizes.icon;
      const ref = await saveImage(await resizeImage(file, size.width, size.height));
      const old = d.icon;
      const it = { ...clean(), icon: ref };
      setD(it);
      saveItem(it);
      if (old && !pictureInUse(old)) deleteImage(old);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const r = rarityOf(d.rarity);
  const theirWorld = worlds[d.worldIds[0] ?? ""];
  const theirRules = rulesOf(theirWorld);
  // Only what this world puts effects into.
  const holds = (material?: string) => !!material && craftingOf(theirWorld).enchanting && craftingOf(theirWorld).gems.includes(material);
  const freeWorlds = Object.values(worlds)
    .filter((w) => !d.worldIds.includes(w.id))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-white/5 px-5 py-3">
        <h2 className="font-display text-xl text-parchment">{isNew ? "Create an item" : "Edit item"}</h2>
        <button className="icon-btn ml-auto" onClick={onClose}>
          <X size={16} />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        <div className="flex gap-4">
          <div className="flex flex-col items-center gap-1.5">
            <div className={`rounded-xl border-2 p-0.5 ${r.border}`}>
              <ItemIconBox icon={icon} size={104} state={state} />
            </div>
            <div className="flex gap-1">
              {settings.images.enabled && (
                <button className="icon-btn size-7" title={icon ? "Draw a new icon" : "Draw item"} disabled={!!state || !d.name.trim()} onClick={draw}>
                  <Paintbrush size={14} />
                </button>
              )}
              <label className="icon-btn size-7 cursor-pointer" title="Upload an icon">
                <Upload size={14} />
                <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              </label>
              {icon && (
                <DeleteIcon
                  className="icon-btn size-7"
                  title="Remove the icon (it stays in the Gallery)"
                  confirmTitle="Click again to remove the icon"
                  onConfirm={() => {
                    const it = { ...clean(), icon: undefined };
                    setD(it);
                    if (saved) saveItem(it);
                  }}
                />
              )}
            </div>
            {settings.images.enabled && !icon && !state && (
              <button className="text-xs text-ember hover:underline disabled:opacity-40" disabled={!d.name.trim()} onClick={draw}>
                Draw item
              </button>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-3">
            <input
              className="field font-display text-lg"
              placeholder="Name, e.g. Frostbite Dagger"
              value={d.name}
              autoFocus={isNew}
              onChange={(e) => patch({ name: e.target.value })}
            />
            <div className="grid grid-cols-4 gap-2">
              <Field label="Kind">
                <select className="field capitalize" value={d.kind} onChange={(e) => patch({ kind: e.target.value as ItemKind })}>
                  {ITEM_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Worn or held">
                <SlotSelect item={d} rules={rulesOf(useStore.getState().worlds[d.worldIds[0] ?? ""])} onChange={(slot) => patch({ slot })} />
              </Field>
              <Field label="Rarity">
                <select className={`field ${r.text}`} value={d.rarity} onChange={(e) => setRarity(e.target.value as Rarity)}>
                  {RARITIES.map((x) => (
                    <option key={x.key} value={x.key}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Value">
                <label className="relative block" title={`Usual worth for ${r.label}: ${coins(r.value)}`}>
                  <Coins size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-amber-300/70" />
                  <input
                    type="number"
                    min={0}
                    className="field pl-7 tabular-nums"
                    value={d.value}
                    onChange={(e) => patch({ value: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </label>
              </Field>
            </div>
            <div className={`grid gap-2 ${d.kind === "misc" || d.kind === "consumable" ? "grid-cols-4" : "grid-cols-3"}`}>
              <Field label="Dice">
                <DiceInput value={d.dice ?? ""} onChange={(v) => patch({ dice: v })} />
              </Field>
              {(d.kind === "misc" || d.kind === "consumable") && (
                <Field label="Material">
                  <select className="field" value={d.material ?? ""} onChange={(e) => patch({ material: e.target.value || undefined, ...(!holds(e.target.value) && { bears: undefined }) })}>
                    <option value="">None</option>
                    {MATERIALS.map((x) => (
                      <option key={x.key} value={x.key} title={x.says}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {holds(d.material) && (
                <Field label="Holds">
                  <select className="field" title="An effect that can be set into something" value={d.bears?.is ? "own" : (d.bears?.effect ?? "")} onChange={(e) => { const x = enchantments(theirRules).find((y) => y.id === e.target.value); patch({ bears: x && { effect: x.id, when: x.good ? "worn" : "hit" } }); }}>
                    <option value="">Nothing</option>
                    {d.bears?.is && <option value="own">{d.bears.word ?? d.bears.is.name}</option>}
                    {enchantments(theirRules).map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Effect" className={holds(d.material) ? "" : "col-span-2"}>
                <input className="field" value={d.effect ?? ""} placeholder='e.g. "+1 AC", "Restores 10 mana"' onChange={(e) => patch({ effect: e.target.value })} />
              </Field>
            </div>
          </div>
        </div>

        <Field
          label="Description"
          hint="What it looks like and what's special about it. Without picture words, the first sentence also guides its icon."
          action={
            <GenerateButton
              disabled={!d.name.trim()}
              title="Write a description from the name, kind and rarity (text already here is kept as a draft)"
              run={async () => {
                const text = await writeItemDescription(settings, d, worlds[d.worldIds[0]]);
                if (text) patch({ description: text });
              }}
            />
          }
        >
          <TextArea serif minRows={3} value={d.description} onChange={(v) => patch({ description: v })} placeholder="A slim blade of blue-white steel, always cold to the touch…" />
        </Field>
        <ItemRules item={d} onChange={patch} rules={rulesOf(worlds[d.worldIds[0]])} />
        <Field
          label="Picture"
          hint="What its icon shows, in plain words: the object alone. Empty: its name and the first sentence of the description."
          action={
            <GenerateButton
              disabled={!d.description.trim()}
              title="Write the picture words from the name and description"
              run={async () => {
                const picture = await writeItemPicture(settings, d);
                if (picture) patch({ picture });
              }}
            />
          }
        >
          <TextArea minRows={1} value={d.picture ?? ""} onChange={(v) => patch({ picture: v || undefined })} placeholder="pair of brown linen underwear shorts, reinforced seams…" />
        </Field>

        <Field label="Worlds" hint="Worlds whose DM can use this item, for loot, shops and rewards. None means any world.">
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
            confirmLabel="Click again to delete this item"
            onConfirm={() => {
              deleteItem(original.id);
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
