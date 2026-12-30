import { useState } from "react";
import { Hammer, Plus, RotateCcw } from "lucide-react";
import type { Crafting, ID, Workstation, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { ITEM_KINDS } from "../lib/items";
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
              line={[made > 0 && `${made} recipe${made === 1 ? "" : "s"}`, s.repairs.length > 0 && `repairs ${s.repairs.join(", ")}`, s.words.join(", ")].filter(Boolean).join(" · ")}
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
              <Field label="Repairs">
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
