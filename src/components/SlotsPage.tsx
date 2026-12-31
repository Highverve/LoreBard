import { Fragment, useState } from "react";
import { Copy, Plus, RotateCcw, Shirt, X } from "lucide-react";
import type { BodySlot, ID, SlotType, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { FITS, PERSON, SLOT_TYPES, buildOf, fitLabel, isBuiltInSlots, racesOf, settled, slotTypeOf, slotTypesOf } from "../lib/body";
import { rulesOf } from "../lib/rules";
import { RuleCard, changeRules } from "./RulesView";
import { Tick } from "./ruleParts";
import { DragHandle, DropLine, moved, useSortable } from "./Sortable";
import { ConfirmButton, Field } from "./form";

/** Changes a world's slot types; the first change writes down the ones it had all along. */
const change = (worldId: ID, fn: (l: SlotType[]) => SlotType[]) => changeRules(worldId, (r) => ({ ...settled(r), slotTypes: fn(slotTypesOf(r)) }));

/** Takes a type away: its races get a person's slots, its creatures go by what they are. */
function remove(worldId: ID, id: ID) {
  changeRules(worldId, (was) => {
    const r = settled(was);
    return { ...r, races: r.races!.map((x) => (x.slotType === id ? { ...x, slotType: PERSON } : x)), slotTypes: r.slotTypes!.filter((t) => t.id !== id) };
  });
  const { monsters, saveMonster } = useStore.getState();
  for (const m of Object.values(monsters)) if (m.body === id) saveMonster({ ...m, body: undefined, updatedAt: Date.now() });
}

export function SlotsPage({ world }: { world: World }) {
  const [open, setOpen] = useState<ID | null>(null);
  return <SlotList world={world} open={open} setOpen={setOpen} />;
}

export function SlotList({ world, open, setOpen }: { world: World; open: ID | null; setOpen: (id: ID | null) => void }) {
  const monsters = useStore((s) => s.monsters);
  const rules = rulesOf(world);
  const types = slotTypesOf(rules);
  const beasts = Object.values(monsters).filter((m) => m.worldIds.includes(world.id));
  const update = (id: ID, p: Partial<SlotType>) => change(world.id, (l) => l.map((t) => (t.id === id ? { ...t, ...p } : t)));
  const add = (name: string, slots: BodySlot[]) => {
    const t: SlotType = { id: newId(), name, slots: structuredClone(slots) };
    change(world.id, (l) => [...l, t]);
    setOpen(t.id);
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center">
        <h2 className="label">Slot types</h2>
        <button className="btn-ghost ml-auto" onClick={() => add("New slots", types.find((t) => t.id === PERSON)!.slots)}>
          <Plus size={14} /> Slot type
        </button>
      </div>
      {types.map((t) => {
        const usual = SLOT_TYPES.find((x) => x.id === t.id);
        const races = racesOf(rules).filter((r) => slotTypeOf(r, rules).id === t.id).map((r) => r.name || "Unnamed");
        const some = beasts.filter((m) => buildOf(m, rules) === t.id).length;
        return (
          <RuleCard
            key={t.id}
            open={open === t.id}
            onToggle={() => setOpen(open === t.id ? null : t.id)}
            icon={<Shirt size={15} />}
            name={t.name}
            line={[t.slots.map((s) => s.name).join(", ") || "None", races.join(", "), some && `${some} creature${some === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}
            onDelete={isBuiltInSlots(t.id) ? undefined : () => remove(world.id, t.id)}
          >
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Name" className="w-52">
                <input className="field" value={t.name} onChange={(e) => update(t.id, { name: e.target.value })} />
              </Field>
              <button className="btn-ghost ml-auto text-xs" onClick={() => add(`${t.name} copy`, t.slots)}>
                <Copy size={13} /> Copy
              </button>
              {usual && (t.name !== usual.name || JSON.stringify(t.slots) !== JSON.stringify(usual.slots)) && (
                <ConfirmButton confirmLabel="Click again to reset" onConfirm={() => update(t.id, { name: usual.name, slots: usual.slots })}>
                  <RotateCcw size={13} /> Reset
                </ConfirmButton>
              )}
            </div>
            <Field label="Slots">
              <Slots slots={t.slots} onChange={(slots) => update(t.id, { slots })} />
            </Field>
          </RuleCard>
        );
      })}
    </div>
  );
}

function Slots({ slots, onChange }: { slots: BodySlot[]; onChange: (s: BodySlot[]) => void }) {
  const patch = (key: string, p: Partial<BodySlot>) => onChange(slots.map((s) => (s.key === key ? { ...s, ...p } : s)));
  const drag = useSortable(slots.length, (from, to) => onChange(moved(slots, from, to)));
  const known = FITS.filter((f) => f.key !== "two-handed");
  return (
    <div className="space-y-1.5">
      {slots.map((s, i) => (
        <Fragment key={s.key}>
        {drag.lineBefore(i) && <DropLine />}
        <div ref={drag.rowRef(i)} className={`flex flex-wrap items-center gap-2 ${drag.dragging === i ? "opacity-40" : ""}`}>
          <DragHandle onStart={(e) => drag.start(e, i)} />
          <input
            className="field w-36 py-1"
            value={s.name}
            aria-label="Name of the slot"
            // A slot for something of its own takes what is made for it by that name.
            onChange={(e) => patch(s.key, { name: e.target.value, ...(!known.some((f) => f.key === s.fits) && { fits: e.target.value.trim().toLowerCase() || s.key }) })}
          />
          <select className="field w-40 py-1" value={known.some((f) => f.key === s.fits) ? s.fits : "own"} aria-label="What goes there" onChange={(e) => patch(s.key, { fits: e.target.value === "own" ? s.name.trim().toLowerCase() || s.key : e.target.value })}>
            {known.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
            <option value="own">Only things made for it{known.some((f) => f.key === s.fits) ? "" : ` (${fitLabel(s.fits)})`}</option>
          </select>
          <Tick on={!s.tough} onChange={(v) => patch(s.key, { tough: v ? undefined : true })} label="Injurable" title="Blows and the story can hurt or maim it" />
          {!s.tough && <Tick on={!!s.keeps} onChange={(v) => patch(s.key, { keeps: v || undefined })} label="Keeps gear" title="When it's maimed, what's worn there stays on and still works. Unticked, it comes off, and nothing goes there until it heals." />}
          <button type="button" className="icon-btn ml-auto" title={`Remove ${s.name}`} onClick={() => onChange(slots.filter((x) => x.key !== s.key))}>
            <X size={13} />
          </button>
        </div>
        </Fragment>
      ))}
      {drag.lineAtEnd && <DropLine />}
      <button type="button" className="btn-ghost text-xs" onClick={() => onChange([...slots, { key: `slot_${newId().slice(0, 6)}`, name: "Tail", fits: "tail" }])}>
        <Plus size={13} /> Slot
      </button>
    </div>
  );
}
