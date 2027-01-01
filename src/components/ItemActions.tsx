import { useMemo, useState } from "react";
import { ChevronDown, Hand, Plus, Power, RotateCcw, X } from "lucide-react";
import type { CatalogItem, ItemAction, Rules, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { typesOf } from "../lib/actiontypes";
import { ITEM_ACTIONS, actionsOf, blankItemAction, canDrop } from "../lib/itemactions";
import { ITEM_KINDS, itemsForWorld } from "../lib/items";
import { attributeName, attributesOf, rulesOf, signed } from "../lib/rules";
import { Field } from "./form";
import { NumberField } from "./NumberField";
import { TurnsInto } from "./ItemBarsPage";
import { changeRules, RuleCard } from "./RulesView";
import { BarChanges, EffectUses, TagsInput, Tick, addBtn, barOptions } from "./ruleParts";

const DOES = { "": "Only what's below", use: "Uses the item", burst: "Goes off at the target" } as const;
/** What the game sees to: only its name, and what it's rolled with, can be set. */
const FIXED = { equip: "Anything worn or held", inspect: "Unknown items", butcher: "Caught creatures", give: "Anything that can be dropped", drop: "Anything that can be dropped" } as const;
const isFixed = (a: ItemAction): a is ItemAction & { does: keyof typeof FIXED } => !!a.does && a.does in FIXED;

/** An action in a line: "Turns on (lit) · light". */
function line(a: ItemAction, rules: Rules): string {
  const who = [...(a.kinds ?? []), ...(a.tags ?? [])];
  return [
    a.off && "Off",
    a.does === "use" && "uses the item",
    a.does === "burst" && "goes off at the target",
    a.turns && `turns ${a.turns}${a.state ? ` (${a.state})` : ""}`,
    a.ability && `${attributeName(a.ability, rules)} roll`,
    ...(a.gauges ?? []).map((g) => `${signed(`${g.amount}`)} ${rules.itemBars?.find((b) => b.key === g.key)?.name.toLowerCase() ?? g.key}`),
    a.spend && "used up",
    a.into && `leaves ${a.into.replace(/\{item\}/gi, "…")}`,
    isFixed(a) ? FIXED[a.does].toLowerCase() : who.length ? who.join(", ") : a.does === "use" ? "anything with nothing else to do" : "no items yet",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Words with commas between them. */
function Words({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null) onChange([...new Set(draft.split(",").map((w) => w.trim().toLowerCase()).filter(Boolean))]);
    setDraft(null);
  };
  return <input className="field" value={draft ?? value.join(", ")} placeholder="ignite, kindle" title="Writing one of these about the item does it too" onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />;
}

/** Everything an action on an item is made of. `own`: it belongs to one item, so there is nothing to match. */
function ActionForm({ action: a, rules, names, own = false, onChange }: { action: ItemAction; rules: Rules; names: string[]; own?: boolean; onChange: (p: Partial<ItemAction>) => void }) {
  const attributes = attributesOf(rules);
  const bars = (rules.itemBars ?? []).filter((b) => !b.off);
  const free = bars.filter((b) => !a.gauges?.some((g) => g.key === b.key));
  const setGauges = (g: NonNullable<ItemAction["gauges"]>) => onChange({ gauges: g.length ? g : undefined });
  const roll = (
    <Field label="Rolled with">
      <div className="flex items-center gap-2">
        <select className="field w-40" value={a.ability ?? ""} onChange={(e) => onChange({ ability: e.target.value || undefined })}>
          {a.does !== "inspect" && <option value="">No roll</option>}
          {attributes.map((x) => (
            <option key={x.key} value={x.key}>
              {x.name}
            </option>
          ))}
        </select>
        {a.ability && a.does !== "inspect" && !(a.target && a.resist) && <NumberField className="field w-16" aria-label="Difficulty" title="Difficulty" integer min={1} max={40} value={a.dc ?? 10} onChange={(dc) => onChange({ dc })} />}
      </div>
    </Field>
  );
  return (
    <>
      {!own && <Tick on={!a.off} onChange={(v) => onChange({ off: !v || undefined })} label="Used in this world" />}
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Name" className="w-40">
          <input className="field" value={a.name} onChange={(e) => onChange({ name: e.target.value })} />
        </Field>
        {a.does !== "equip" && (
          <Field label="In the story" className="w-44">
            <input className="field" value={a.verb ?? ""} placeholder="lights" title="She lights the lantern" onChange={(e) => onChange({ verb: e.target.value || undefined })} />
          </Field>
        )}
        {a.does === "inspect" && roll}
        {!isFixed(a) && (
          <Field label="Other words" className="min-w-48 flex-1">
            <Words value={a.says ?? []} onChange={(says) => onChange({ says: says.length ? says : undefined })} />
          </Field>
        )}
      </div>
      {!isFixed(a) && (
        <>
          {!own && (
            <Field label="Which items">
              <div className="space-y-2">
                <div className="flex flex-wrap gap-4 capitalize">
                  {ITEM_KINDS.map((k) => (
                    <Tick key={k} label={k} on={!!a.kinds?.includes(k)} onChange={(v) => { const kinds = v ? [...(a.kinds ?? []), k] : (a.kinds ?? []).filter((x) => x !== k); onChange({ kinds: kinds.length ? kinds : undefined }); }} />
                  ))}
                </div>
                <TagsInput value={a.tags ?? []} rules={rules} onChange={(tags) => onChange({ tags: tags.length ? tags : undefined })} />
              </div>
            </Field>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Does">
              <select className="field w-52" value={a.does ?? ""} onChange={(e) => onChange({ does: (e.target.value || undefined) as ItemAction["does"], ...(e.target.value === "burst" && !a.target && { target: "other" as const }) })}>
                {Object.entries(DOES).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Turns it">
              <div className="flex gap-2">
                <select className="field w-28" value={a.turns ?? ""} onChange={(e) => onChange({ turns: (e.target.value || undefined) as ItemAction["turns"], needs: undefined })}>
                  <option value="">Neither</option>
                  <option value="on">On</option>
                  <option value="off">Off</option>
                </select>
                {a.turns && <input className="field w-32" aria-label="What it's called then" title="What it's called then" value={a.state ?? ""} placeholder={a.turns === "on" ? "lit" : "unlit"} onChange={(e) => onChange({ state: e.target.value || undefined })} />}
              </div>
            </Field>
            {!a.turns && (
              <Field label="Only while">
                <select className="field w-28" value={a.needs ?? ""} onChange={(e) => onChange({ needs: (e.target.value || undefined) as ItemAction["needs"] })}>
                  <option value="">Always</option>
                  <option value="on">On</option>
                  <option value="off">Off</option>
                </select>
              </Field>
            )}
            <Field label="Type">
              <select className="field w-36" title="A slow type takes too long in a fight" value={a.type ?? ""} onChange={(e) => onChange({ type: e.target.value || undefined })}>
                <option value="">None</option>
                {typesOf(rules).map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Target">
              <select className="field w-36" value={a.target ?? ""} onChange={(e) => onChange({ target: (e.target.value || undefined) as ItemAction["target"], ...(!e.target.value && { resist: undefined }) })}>
                <option value="">The user</option>
                <option value="any">Anyone</option>
                <option value="other">Someone else</option>
              </select>
            </Field>
            {a.target && (
              <Field label="Resisted with">
                <select className="field w-40" value={a.resist ?? ""} onChange={(e) => onChange({ resist: e.target.value || undefined })}>
                  <option value="">Nothing</option>
                  {attributes.map((x) => (
                    <option key={x.key} value={x.key}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {roll}
          </div>
          <Field label="Changes bars">
            <BarChanges of={a.target ? { effect: "utility" } : undefined} value={a.bars ?? []} options={barOptions(rules)} onChange={(v) => onChange({ bars: v.length ? v : undefined })} />
          </Field>
          {bars.length > 0 && (
            <Field label="Changes the item's bars">
              <div className="flex flex-wrap items-center gap-2">
                {(a.gauges ?? []).map((g, i) => {
                  const set = (p: Partial<typeof g>) => setGauges(a.gauges!.map((x, n) => (n === i ? { ...x, ...p } : x)));
                  return (
                    <span key={g.key} className="flex items-center gap-1 rounded-xl bg-white/3 p-1">
                      <NumberField className="field w-20 px-2 py-1 font-mono text-xs" aria-label="Amount" integer min={-9999} max={9999} value={g.amount} onChange={(amount) => set({ amount })} />
                      <select className="field w-32 px-2 py-1" aria-label="Item bar" value={g.key} onChange={(e) => set({ key: e.target.value })}>
                        {[...bars.filter((b) => b.key === g.key), ...free].map((b) => (
                          <option key={b.key} value={b.key}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                      <button className="icon-btn size-6" title="Remove" onClick={() => setGauges(a.gauges!.filter((_, n) => n !== i))}>
                        <X size={12} />
                      </button>
                    </span>
                  );
                })}
                {free.length > 0 && (
                  <button className={addBtn} onClick={() => setGauges([...(a.gauges ?? []), { key: free[0].key, amount: -1 }])}>
                    <Plus size={11} /> Item bar
                  </button>
                )}
              </div>
            </Field>
          )}
          <Field label="Brings effects">
            <EffectUses action value={a.effects ?? []} rules={rules} name={a.name} onChange={(v) => onChange({ effects: v.length ? v : undefined })} />
          </Field>
          <div className="flex flex-wrap items-center gap-4">
            {!a.does && <Tick on={!!a.spend} onChange={(v) => onChange({ spend: v || undefined })} label="Uses it up" />}
            {(a.does || a.spend) && <Tick on={a.into !== undefined} onChange={(v) => onChange({ into: v ? "Empty {item}" : undefined })} label="Leaves something" />}
            {(a.does || a.spend) && a.into !== undefined && <TurnsInto value={a.into} names={names} start="Empty {item}" onChange={(into) => onChange({ into })} />}
            <Tick on={!!a.free} onChange={(v) => onChange({ free: v || undefined })} label="Takes no turn" title="In a fight" />
          </div>
        </>
      )}
    </>
  );
}

const useNames = (worldId?: string) => {
  const items = useStore((s) => s.items);
  return useMemo(() => (worldId ? itemsForWorld(Object.values(items), worldId) : Object.values(items)).map((i) => i.name).sort(), [items, worldId]);
};

/** What can be done with items in this world, and which ones. */
export function ItemActionsPage({ world }: { world: World }) {
  const rules = rulesOf(world);
  const list = rules.itemActions ?? [];
  const names = useNames(world.id);
  const [open, setOpen] = useState<string | null>(null);
  const change = (fn: (l: ItemAction[]) => ItemAction[]) => changeRules(world.id, (r) => ({ ...r, itemActions: fn(r.itemActions ?? []) }));
  const missing = ITEM_ACTIONS.filter((a) => !list.some((x) => x.id === a.id));
  return (
    <div className="space-y-2">
      <div className="flex items-center">
        <h2 className="label">Item actions</h2>
        <button
          className="btn-ghost ml-auto"
          onClick={() => {
            const a = blankItemAction(newId());
            change((l) => [a, ...l]);
            setOpen(a.id);
          }}
        >
          <Plus size={14} /> Action
        </button>
      </div>
      {list.map((a) => (
        <RuleCard key={a.id} open={open === a.id} onToggle={() => setOpen(open === a.id ? null : a.id)} icon={a.turns ? <Power size={15} className={a.off ? "opacity-40" : ""} /> : <Hand size={15} className={a.off ? "opacity-40" : ""} />} name={a.name} line={line(a, rules)} onDelete={isFixed(a) ? undefined : () => change((l) => l.filter((x) => x.id !== a.id))}>
          <ActionForm action={a} rules={rules} names={names} onChange={(p) => change((l) => l.map((x) => (x.id === a.id ? { ...x, ...p } : x)))} />
        </RuleCard>
      ))}
      {missing.length > 0 && (
        <button className="btn-ghost text-xs" onClick={() => change((l) => [...l, ...missing])}>
          <RotateCcw size={12} /> Bring back {missing.length === 1 ? missing[0].name : `${missing.length} built-in actions`}
        </button>
      )}
    </div>
  );
}

type WithActions = Pick<CatalogItem, "name" | "actions" | "lacks" | "droppable" | "tags"> & Partial<Pick<CatalogItem, "kind" | "effects" | "bars" | "teaches">>;
/** What can be done with this one item: the world's actions that fit it, each to leave out, and its own. */
export function ItemOwnActions({ item, rules, onChange }: { item: WithActions; rules: Rules; onChange: (p: Pick<CatalogItem, "actions" | "lacks" | "droppable">) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const names = useNames();
  const thing = { ...item, id: "", description: "", quantity: 1, kind: item.kind ?? "misc" };
  const lacks = item.lacks ?? [];
  const own = item.actions ?? [];
  const theirs = actionsOf({ ...thing, actions: [], lacks: [] }, rules).filter((a) => !isFixed(a));
  const set = (l: ItemAction[]) => onChange({ actions: l });
  return (
    <Field label="Actions">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {theirs.map((a) => {
            const on = !lacks.includes(a.id);
            return (
              <button key={a.id} type="button" aria-pressed={on} title={on ? "Click to leave it out" : "Click to bring it back"} onClick={() => onChange({ lacks: on ? [...lacks, a.id] : lacks.filter((x) => x !== a.id) })} className={`rounded-full border px-2.5 py-1 text-xs transition ${on ? "border-ember/50 bg-ember/10 text-parchment" : "border-white/10 text-muted line-through"}`}>
                {a.name}
              </button>
            );
          })}
          <button
            type="button"
            className={addBtn}
            onClick={() => {
              const a = blankItemAction(newId());
              set([...own, a]);
              setOpen(a.id);
            }}
          >
            <Plus size={11} /> Action
          </button>
          <span className="ml-auto">
            <Tick on={canDrop(thing)} onChange={(droppable) => onChange({ droppable })} label="Can be dropped" />
          </span>
        </div>
        {own.map((a) => (
          <div key={a.id} className="rounded-xl bg-white/3">
            <div className="flex items-center">
              <button type="button" className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-sm" onClick={() => setOpen(open === a.id ? null : a.id)}>
                <span className="text-parchment">{a.name || "Unnamed"}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-muted">{line(a, rules).replace(/(?: · )?no items yet$/, "")}</span>
                <ChevronDown size={13} className={`text-muted ${open === a.id ? "rotate-180" : ""}`} />
              </button>
              <button type="button" className="icon-btn mr-1 size-7" title="Remove" onClick={() => set(own.filter((x) => x.id !== a.id))}>
                <X size={13} />
              </button>
            </div>
            {open === a.id && (
              <div className="space-y-4 border-t border-white/5 p-3">
                <ActionForm own action={a} rules={rules} names={names} onChange={(p) => set(own.map((x) => (x.id === a.id ? { ...x, ...p } : x)))} />
              </div>
            )}
          </div>
        ))}
      </div>
    </Field>
  );
}
