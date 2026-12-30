import { useState } from "react";
import { Hammer, Plus, RotateCcw } from "lucide-react";
import type { Crafting, ID, Rarity, Workstation, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { attributeOf, attributesOf, rulesOf } from "../lib/rules";
import { ITEM_KINDS, MATERIALS, RARITIES } from "../lib/items";
import { craftingOf } from "../lib/recipes";
import { ConfirmButton, Field } from "./form";
import { TagInput } from "./LibraryEntryDialog";
import { NumberField } from "./NumberField";
import { RuleCard } from "./RulesView";
import { Tick } from "./ruleParts";

/** Changes a world's crafting as it is by then: something may have been written meanwhile. */
export function changeCrafting(worldId: ID, fn: (c: Crafting) => Partial<Crafting>) {
  const { worlds, saveWorld } = useStore.getState();
  const w = worlds[worldId];
  if (w) saveWorld({ ...w, crafting: { ...w.crafting, ...fn(craftingOf(w)) }, updatedAt: Date.now() });
}

const ORDERS: { key: Crafting["merchants"]; label: string }[] = [
  { key: "off", label: "Never" },
  { key: "materials", label: "With materials" },
  { key: "both", label: "Or coins only" },
];

/** A number for each rarity. */
function ByRarity({ label, value, max, onChange }: { label: string; value: Record<Rarity, number>; max: number; onChange: (v: Record<Rarity, number>) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
      <span className="text-muted">{label}</span>
      {RARITIES.map((r) => (
        <label key={r.key} className={`flex items-center gap-1.5 ${r.text}`}>
          {r.label}
          <NumberField className="field w-14 px-2 py-1 text-center tabular-nums" integer min={0} max={max} value={value[r.key] ?? 0} onChange={(n) => onChange({ ...value, [r.key]: n })} />
        </label>
      ))}
    </div>
  );
}

/** Where things are made, and how making them goes. */
export function WorkstationsPage({ world }: { world: World }) {
  const c = craftingOf(world);
  const [open, setOpen] = useState<string | null>(null);
  const set = (p: Partial<Crafting>) => changeCrafting(world.id, () => p);
  const change = (fn: (l: Workstation[]) => Workstation[]) => changeCrafting(world.id, (x) => ({ stations: fn(x.stations) }));
  const times = (label: string, title: string, key: "repairFee" | "makeFee" | "buyFee") => (
    <label className="flex items-center gap-1.5 text-xs text-muted" title={title}>
      {label} ×
      <NumberField className="field w-16 px-2 py-1 text-center tabular-nums" min={0} max={20} value={c[key]} onChange={(n) => set({ [key]: n })} />
    </label>
  );
  const rules = rulesOf(world);
  const percent = (label: string, title: string, key: "enchantChance" | "gemsFound" | "enchantedFound") => (
    <label className="flex items-center gap-1.5 text-xs text-muted" title={title}>
      {label}
      <NumberField className="field w-16 px-2 py-1 text-center tabular-nums" integer min={0} max={100} value={c[key]} onChange={(n) => set({ [key]: n })} />%
    </label>
  );
  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <h2 className="label">Crafting</h2>
        <div className="space-y-3 rounded-2xl border border-white/5 bg-ink-950/30 px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Tick on={c.rolls} onChange={(rolls) => set({ rolls })} label="Can fail" title="Anything finer than Common takes a roll. Falling short spoils half the materials, never anything the recipe asks for by name." />
            <label className="flex items-center gap-1.5 text-xs text-muted" title="How often a chest or a creature has a recipe nobody in the group knows">
              Recipes found
              <NumberField className="field w-16 px-2 py-1 text-center tabular-nums" integer min={0} max={100} value={c.scrolls} onChange={(scrolls) => set({ scrolls })} />%
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="text-xs text-muted">Merchants craft</span>
            <div className="flex rounded-lg bg-ink-950/70 p-0.5 text-xs">
              {ORDERS.map((o) => (
                <button key={o.key} aria-pressed={c.merchants === o.key} onClick={() => set({ merchants: o.key })} className={`rounded-md px-3 py-1 transition-colors ${c.merchants === o.key ? "bg-ember text-ink-950" : "text-muted hover:text-parchment"}`}>
                  {o.label}
                </button>
              ))}
            </div>
            {c.merchants !== "off" && times("With materials", "Times the worth of what they make", "makeFee")}
            {c.merchants === "both" && times("Coins only", "Times the worth of what they make", "buyFee")}
            {times("Repairs", "Times the cost of the materials", "repairFee")}
          </div>
        </div>
      </section>
      <section className="space-y-3">
        <h2 className="label">Upgrades</h2>
        <div className="space-y-3 rounded-2xl border border-white/5 bg-ink-950/30 px-4 py-3">
          <Tick on={c.upgrades} onChange={(upgrades) => set({ upgrades })} label="Allowed" title="Weapons get +1 to hit and damage a level, armor +1 armor. Done where such things are repaired." />
          {c.upgrades && <ByRarity label="Highest level" value={c.upgradeCaps} max={20} onChange={(upgradeCaps) => set({ upgradeCaps })} />}
        </div>
      </section>
      <section className="space-y-3">
        <h2 className="label">Enchanting</h2>
        <div className="space-y-3 rounded-2xl border border-white/5 bg-ink-950/30 px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Tick on={c.enchanting} onChange={(enchanting) => set({ enchanting })} label="Allowed" title="Any effect of this world can go on a thing. Rules > Effects says which, and on what." />
            {c.enchanting && (
              <label className="flex items-center gap-1.5 text-xs text-muted" title="What this world calls it">
                Name
                <input className="field w-36 px-2 py-1" placeholder="Enchanting" value={c.enchantName ?? ""} onChange={(e) => set({ enchantName: e.target.value || undefined })} />
              </label>
            )}
          </div>
          {c.enchanting && (
            <>
              <ByRarity label="Slots" value={c.enchantSlots} max={9} onChange={(enchantSlots) => set({ enchantSlots })} />
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs text-muted" title="Raw materials an effect can be put into">Held by</span>
                {MATERIALS.map((m) => {
                  const on = c.gems.includes(m.key);
                  return (
                    <button key={m.key} aria-pressed={on} title={m.says} onClick={() => set({ gems: on ? c.gems.filter((x) => x !== m.key) : [...c.gems, m.key] })} className={`rounded-full border px-2.5 py-1 text-xs transition ${on ? "border-ember/50 bg-ember/10 text-parchment" : "border-white/8 text-muted hover:text-parchment"}`}>
                      {m.name}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <label className="flex items-center gap-1.5 text-xs text-muted">
                  Rolls
                  <select className="field w-auto px-2 py-1" value={attributeOf(c.enchantAbility, rules)?.key ?? c.enchantAbility} onChange={(e) => set({ enchantAbility: e.target.value })}>
                    {attributesOf(rules).map((a) => (
                      <option key={a.key} value={a.key}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                {percent("Works on hit", "How often a blow with an enchanted weapon brings its effect on. Effects that stop someone from acting: half of it.", "enchantChance")}
                {percent("Gems found", "How often a gem that's found or sold has an effect in it", "gemsFound")}
                {percent("Gear found", "How often a weapon, armor or jewelry that's found or sold is enchanted", "enchantedFound")}
                <Tick on={c.enchantFlaws} onChange={(enchantFlaws) => set({ enchantFlaws })} label="Defect on a 1" title="A natural 1 leaves a defect in the item" />
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <Tick on={c.extract} onChange={(extract) => set({ extract })} label="Extracting" title="Draws an effect out of an item into a plain gem, which destroys the item" />
                {c.extract && (
                  <>
                    <label className="flex items-center gap-1.5 text-xs text-muted" title="For something Common. 2 more for each rarity above it.">
                      Difficulty
                      <NumberField className="field w-16 px-2 py-1 text-center tabular-nums" integer min={1} max={40} value={c.extractDc} onChange={(extractDc) => set({ extractDc })} />
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-muted">
                      Failing
                      <select className="field w-auto px-2 py-1" value={c.extractFail} onChange={(e) => set({ extractFail: e.target.value as Crafting["extractFail"] })}>
                        <option value="wear">Damages it</option>
                        <option value="lose">Destroys it</option>
                      </select>
                    </label>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </section>
      <section className="space-y-2">
        <div className="flex items-center">
          <h2 className="label">Workstations</h2>
          <button
            className="btn-ghost ml-auto"
            onClick={() => {
              const key = `station_${newId().slice(0, 8)}`;
              change((l) => [...l, { key, name: "New workstation", words: [], places: [], repairs: [] }]);
              setOpen(key);
            }}
          >
            <Plus size={14} /> Workstation
          </button>
        </div>
        {c.stations.map((s) => {
          const update = (p: Partial<Workstation>) => change((l) => l.map((x) => (x.key === s.key ? { ...x, ...p } : x)));
          const made = c.recipes.filter((r) => r.station === s.key).length;
          return (
            <RuleCard
              key={s.key}
              open={open === s.key}
              onToggle={() => setOpen(open === s.key ? null : s.key)}
              icon={<Hammer size={15} />}
              name={s.name}
              line={[made > 0 && `${made} recipe${made === 1 ? "" : "s"}`, s.repairs.length > 0 && `repairs ${s.repairs.join(", ")}`, s.enchants && (c.enchantName || "Enchanting").toLowerCase(), s.words.join(", ")].filter(Boolean).join(" · ")}
              onDelete={() => change((l) => l.filter((x) => x.key !== s.key))}
            >
              <Field label="Name">
                <input className="field" value={s.name} onChange={(e) => update({ name: e.target.value })} />
              </Field>
              <Field label="Objects" hint="An object with one of these in its name is one.">
                <TagInput tags={s.words} onChange={(words) => update({ words })} suggestions={[]} placeholder="anvil" />
              </Field>
              <Field label="Places" hint="A place with one of these in its name or description gets one with its objects.">
                <TagInput tags={s.places} onChange={(places) => update({ places })} suggestions={[]} placeholder="smithy" />
              </Field>
              <Tick on={!!s.enchants} onChange={(on) => update({ enchants: on || undefined })} label="Enchanting" />
              <Field label="Repairs and upgrades">
                <div className="flex flex-wrap gap-1.5">
                  {ITEM_KINDS.filter((k) => k !== "quest").map((k) => {
                    const on = s.repairs.includes(k);
                    return (
                      <button key={k} aria-pressed={on} onClick={() => update({ repairs: on ? s.repairs.filter((x) => x !== k) : [...s.repairs, k] })} className={`rounded-full border px-2.5 py-1 text-xs capitalize transition ${on ? "border-ember/50 bg-ember/10 text-parchment" : "border-white/8 text-muted hover:text-parchment"}`}>
                        {k}
                      </button>
                    );
                  })}
                </div>
              </Field>
            </RuleCard>
          );
        })}
        {!!world.crafting?.stations && (
          <ConfirmButton onConfirm={() => set({ stations: undefined })} confirmLabel="Click again to reset">
            <RotateCcw size={13} /> Reset
          </ConfirmButton>
        )}
      </section>
    </div>
  );
}
