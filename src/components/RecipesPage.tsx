import { useMemo, useState } from "react";
import { ArrowRight, Plus, Search, X } from "lucide-react";
import type { CatalogItem, Rarity, Recipe, RecipePart, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { itemsForWorld, MATERIALS, RARITIES, rarityOf } from "../lib/items";
import { attributesOf, rulesOf } from "../lib/rules";
import { craftingOf, makesOf, partsLine, recipeAbility, recipeDc } from "../lib/recipes";
import { recipesFor, without } from "../lib/recipegen";
import { MakeBar, useCultureRun } from "./cultureParts";
import { Field } from "./form";
import { ItemIconBox } from "./ItemDialog";
import { ItemPickerDialog } from "./ItemPickerDialog";
import { NumberField } from "./NumberField";
import { addBtn, Tick } from "./ruleParts";
import { RuleCard } from "./RulesView";
import { changeCrafting } from "./WorkstationsPage";

const MANY = 5;

/** What can be made in a world, and of what. */
export function RecipesPage({ world }: { world: World }) {
  const items = useStore((s) => s.items);
  const catalog = useMemo(() => itemsForWorld(Object.values(items), world.id), [items, world.id]);
  const crafting = craftingOf(world);
  const run = useCultureRun();
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [station, setStation] = useState("");
  const [picking, setPicking] = useState(false);
  const change = (fn: (l: Recipe[]) => Recipe[]) => changeCrafting(world.id, (c) => ({ recipes: fn(c.recipes) }));
  const left = useMemo(() => without(world, catalog).length, [world, catalog]);
  const words = q.trim().toLowerCase();
  const shown = crafting.recipes
    .filter((r) => (!station || (r.station ?? "none") === station) && (!words || `${r.name} ${partsLine(r.parts)}`.toLowerCase().includes(words)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const make = (count: number, idea: string) =>
    run.start(count > 1 ? `Writing ${count} recipes…` : "Writing a recipe…", async (signal) => {
      const made = await recipesFor({ settings: useStore.getState().settings, worldId: world.id, count, idea, signal });
      if (!made && !signal.aborted) throw new Error(left ? "Nothing usable came back. Try again." : "Every item here has a recipe.");
    });
  const innate = crafting.recipes.filter((r) => r.innate).length;
  return (
    <div className="space-y-3">
      <MakeBar
        run={run}
        title="Recipes"
        line={crafting.recipes.length ? `${crafting.recipes.length} recipe${crafting.recipes.length === 1 ? "" : "s"}, ${innate} innate` : "None yet"}
        note={`${left} item${left === 1 ? "" : "s"} without one`}
        many={{ label: `Generate ${Math.min(MANY, Math.max(1, left))}`, count: Math.min(MANY, Math.max(1, left)) }}
        placeholder="Arrows, healing draughts…"
        onMake={make}
        addLabel="Recipe"
        onAdd={() => setPicking(true)}
      />
      {crafting.recipes.length > 6 && (
        <div className="flex gap-2">
          <div className="relative w-64">
            <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
            <input className="field py-1.5 pl-7 text-sm" placeholder="Search recipes…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="field w-auto py-1.5 text-sm" value={station} onChange={(e) => setStation(e.target.value)}>
            <option value="">Any workstation</option>
            <option value="none">Anywhere</option>
            {crafting.stations.map((s) => (
              <option key={s.key} value={s.key}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="space-y-2">
        {shown.map((r) => {
          const makes = makesOf(r, catalog);
          return (
            <RuleCard
              key={r.id}
              open={open === r.id}
              onToggle={() => setOpen(open === r.id ? null : r.id)}
              icon={<ItemIconBox icon={makes?.icon} size={30} />}
              name={`${r.count > 1 ? `${r.count} × ` : ""}${makes?.name ?? r.name}`}
              line={makes ? `${partsLine(r.parts) || "Nothing yet"} · ${crafting.stations.find((s) => s.key === r.station)?.name ?? "Anywhere"}` : "This item is gone"}
              side={r.innate && <span className="mr-2 rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10px] text-emerald-200">Innate</span>}
              onDelete={() => change((l) => l.filter((x) => x.id !== r.id))}
            >
              <RecipeForm recipe={r} world={world} catalog={catalog} onChange={(p) => change((l) => l.map((x) => (x.id === r.id ? { ...x, ...p } : x)))} />
            </RuleCard>
          );
        })}
      </div>
      <ItemPickerDialog
        open={picking}
        onClose={() => setPicking(false)}
        worldId={world.id}
        have={{}}
        onPick={(i) => {
          const id = newId();
          change((l) => [...l, { id, itemId: i.id, name: i.name, count: 1, parts: [], minutes: 30 }]);
          setOpen(id);
          setPicking(false);
        }}
      />
    </div>
  );
}

function RecipeForm({ recipe: r, world, catalog, onChange }: { recipe: Recipe; world: World; catalog: CatalogItem[]; onChange: (p: Partial<Recipe>) => void }) {
  const crafting = craftingOf(world);
  const rules = rulesOf(world);
  const makes = makesOf(r, catalog);
  const [picking, setPicking] = useState<"part" | "leaves" | "makes" | null>(null);
  const tags = useMemo(() => [...new Set(catalog.flatMap((i) => i.tags ?? []))].sort(), [catalog]);
  const setPart = (k: number, p: Partial<RecipePart>) => onChange({ parts: r.parts.map((x, n) => (n === k ? { ...x, ...p } : x)) });
  const add = (p: RecipePart) => onChange({ parts: [...r.parts, p] });
  const count = (value: number, set: (n: number) => void, label: string) => <NumberField aria-label={label} className="field w-14 shrink-0 px-2 py-1 text-center tabular-nums" integer min={1} max={99} value={value} onChange={set} />;
  const named = (id: string | undefined, name: string | undefined) => {
    const i = makesOf({ itemId: id ?? "", name: name ?? "" }, catalog);
    return (
      <span className="flex min-w-0 items-center gap-1.5 text-sm">
        <ItemIconBox icon={i?.icon} size={24} />
        <span className={`truncate ${i ? rarityOf(i.rarity).text : "text-rose-300"}`}>{i?.name ?? `${name} (gone)`}</span>
      </span>
    );
  };
  return (
    <div className="space-y-4">
      <Field label="Needs">
        <div className="space-y-1.5">
          {r.parts.map((p, k) => (
            <div key={k} className="flex flex-wrap items-center gap-2 rounded-xl bg-white/3 p-1.5">
              {count(p.count, (n) => setPart(k, { count: n }), "How many")}
              {p.itemId || p.name ? (
                named(p.itemId, p.name)
              ) : (
                <>
                  <span className="text-xs text-muted">Any</span>
                  {p.material !== undefined ? (
                    <select className="field w-32 px-2 py-1" aria-label="Material" value={p.material} onChange={(e) => setPart(k, { material: e.target.value })}>
                      {MATERIALS.map((m) => (
                        <option key={m.key} value={m.key} title={m.says}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input className="field w-32 px-2 py-1" aria-label="Tag" list="recipe-tags" placeholder="food" value={p.tag ?? ""} onChange={(e) => setPart(k, { tag: e.target.value })} />
                  )}
                  <select className={`field w-36 px-2 py-1 ${rarityOf(p.rarity).text}`} aria-label="At least" value={p.rarity ?? "common"} onChange={(e) => setPart(k, { rarity: e.target.value === "common" ? undefined : (e.target.value as Rarity) })}>
                    {RARITIES.map((x) => (
                      <option key={x.key} value={x.key}>
                        {x.key === "common" ? "Any rarity" : `${x.label}+`}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <button className="icon-btn ml-auto size-6" title="Remove" onClick={() => onChange({ parts: r.parts.filter((_, n) => n !== k) })}>
                <X size={12} />
              </button>
            </div>
          ))}
          <datalist id="recipe-tags">
            {tags.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <div className="flex flex-wrap gap-2">
            <button className={addBtn} onClick={() => setPicking("part")}>
              <Plus size={11} /> Item
            </button>
            <button className={addBtn} onClick={() => add({ count: 1, material: "metal" })}>
              <Plus size={11} /> Material
            </button>
            <button className={addBtn} onClick={() => add({ count: 1, tag: "food" })}>
              <Plus size={11} /> Tag
            </button>
          </div>
        </div>
      </Field>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <Field label="Makes">
          <div className="flex items-center gap-2">
            {count(r.count, (n) => onChange({ count: n }), "Makes how many")}
            {named(r.itemId, r.name)}
            <button className="icon-btn size-6" title="Another item" onClick={() => setPicking("makes")}>
              <ArrowRight size={12} />
            </button>
          </div>
        </Field>
        <Field label="Leaves">
          {r.leaves ? (
            <div className="flex items-center gap-2">
              {count(r.leaves.count, (n) => onChange({ leaves: { ...r.leaves!, count: n } }), "Leaves how many")}
              {named(r.leaves.itemId, r.leaves.name)}
              <button className="icon-btn size-6" title="Remove" onClick={() => onChange({ leaves: undefined })}>
                <X size={12} />
              </button>
            </div>
          ) : (
            <button className={addBtn} onClick={() => setPicking("leaves")}>
              <Plus size={11} /> Item
            </button>
          )}
        </Field>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Workstation">
          <select className="field w-40" value={r.station ?? ""} onChange={(e) => onChange({ station: e.target.value || undefined })}>
            <option value="">Anywhere</option>
            {crafting.stations.map((s) => (
              <option key={s.key} value={s.key}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Minutes">
          <NumberField className="field w-20 text-center tabular-nums" integer min={0} max={10080} value={r.minutes} onChange={(minutes) => onChange({ minutes })} />
        </Field>
        <Field label="Coins">
          <NumberField className="field w-20 text-center tabular-nums" integer min={0} max={1000000} value={r.coins ?? 0} onChange={(n) => onChange({ coins: n || undefined })} />
        </Field>
        {crafting.rolls && !!makes && makes.rarity !== "common" && (
          <>
            <Field label="Rolls">
              <select className="field w-36" value={recipeAbility(r, rules)} onChange={(e) => onChange({ ability: e.target.value })}>
                {attributesOf(rules).map((a) => (
                  <option key={a.key} value={a.key}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Difficulty">
              <NumberField className="field w-20 text-center tabular-nums" integer min={2} max={40} value={recipeDc(r, makes)} onChange={(dc) => onChange({ dc })} />
            </Field>
          </>
        )}
      </div>
      <Tick on={!!r.innate} onChange={(on) => onChange({ innate: on || undefined })} label="Innate" title="Known from the start. The rest is found, bought, taught or discovered." />
      <ItemPickerDialog
        open={!!picking}
        onClose={() => setPicking(null)}
        worldId={world.id}
        have={picking === "part" ? Object.fromEntries(r.parts.flatMap((p) => (p.itemId ? [[p.itemId, p.count]] : []))) : {}}
        onPick={(i) => {
          if (picking === "makes") onChange({ itemId: i.id, name: i.name });
          else if (picking === "leaves") onChange({ leaves: { itemId: i.id, name: i.name, count: 1 } });
          else {
            const has = r.parts.findIndex((p) => p.itemId === i.id);
            if (has >= 0) setPart(has, { count: r.parts[has].count + 1 });
            else add({ count: 1, itemId: i.id, name: i.name });
          }
          if (picking !== "part") setPicking(null);
        }}
      />
    </div>
  );
}
