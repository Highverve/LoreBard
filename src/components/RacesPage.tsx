import { Fragment, useState } from "react";
import { PersonStanding, Plus, Wand2, X } from "lucide-react";
import type { BodySlot, Character, ID, Race, Rules, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { FITS, HUMAN, fitLabel, raceIn, racesOf } from "../lib/body";
import { attributesOf, rulesOf } from "../lib/rules";
import { generateRaces } from "../lib/rulesgen";
import { MakeBar, useCultureRun } from "./cultureParts";
import { RuleCard, changeRules } from "./RulesView";
import { Tick } from "./ruleParts";
import { DragHandle, DropLine, moved, useSortable } from "./Sortable";
import { ConfirmButton, Field } from "./form";

const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);
const raceLine = (r: Race, rules: Rules) =>
  [
    attributesOf(rules).flatMap((a) => (r.abilities?.[a.key] ? [`${signed(r.abilities[a.key])} ${a.name}`] : [])).join(", "),
    rules.actions.filter((a) => r.actions?.includes(a.id)).map((a) => a.name).join(", "),
    `${r.slots.length} slots`,
    r.text,
  ]
    .filter(Boolean)
    .join(" · ");

/** Changes a world's races; the first change writes down the people it had all along. */
const change = (worldId: ID, fn: (l: Race[]) => Race[]) => changeRules(worldId, (r) => ({ ...r, races: fn(racesOf(r)) }));

/** The people of this world nobody has given a race whose description names one. */
const toSort = (world: World, characters: Record<ID, Character>) => {
  const races = racesOf(rulesOf(world));
  return Object.values(characters).flatMap((c) => {
    if (c.homes?.[0]?.worldId !== world.id || races.some((r) => r.id === c.race)) return [];
    const race = raceIn(`${c.description.split(/(?<=[.!?])\s/)[0] ?? ""} ${c.tags.join(" ")}`, races);
    return race ? [{ c, race }] : [];
  });
};

export function RacesPage({ world }: { world: World }) {
  const settings = useStore((s) => s.settings);
  const characters = useStore((s) => s.characters);
  const run = useCultureRun();
  const [open, setOpen] = useState<ID | null>(null);
  const races = racesOf(rulesOf(world));
  const sortable = races.length > 1 ? toSort(world, characters) : [];
  return (
    <>
      <MakeBar
        run={run}
        title="Races"
        line={races.map((r) => r.name || "Unnamed").join(", ")}
        note="Who lives here: what each adds to its people's scores, what they can all do, and the slots they have to wear and hold things. New characters get one that suits them."
        many={{ label: "Generate 3", count: 3 }}
        placeholder="An idea: a people grown from river reeds…"
        onMake={(count, idea) =>
          run.start(count === 1 ? "Writing a race…" : "Writing races…", async (signal) => {
            const made = await generateRaces({ settings, world: useStore.getState().worlds[world.id], count, idea, signal });
            if (signal.aborted) return;
            if (!made.length) throw new Error("Nothing new came of it. Try again, or give it an idea.");
            change(world.id, (l) => [...l, ...made]);
            if (made.length === 1) setOpen(made[0].id);
          })
        }
        addLabel="Race"
        onAdd={() => {
          const r: Race = { ...structuredClone(HUMAN), id: newId(), name: "New race" };
          change(world.id, (l) => [...l, r]);
          setOpen(r.id);
        }}
      />
      {sortable.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-ink-950/30 px-4 py-2 text-xs text-muted">
          <span>
            {sortable.length} {sortable.length === 1 ? "character's description names" : "characters' descriptions name"} a race they haven't been given: {sortable.slice(0, 4).map((x) => x.c.name).join(", ")}
            {sortable.length > 4 ? "…" : ""}
          </span>
          <ConfirmButton
            confirmLabel="Click again: their race's scores and actions are added"
            onConfirm={() => {
              const st = useStore.getState();
              for (const { c, race } of toSort(st.worlds[world.id], st.characters)) st.saveCharacter({ ...c, race, updatedAt: Date.now() });
            }}
          >
            <Wand2 size={13} /> Give them theirs
          </ConfirmButton>
        </div>
      )}
      <RaceList world={world} open={open} setOpen={setOpen} />
    </>
  );
}

export function RaceList({ world, open, setOpen }: { world: World; open: ID | null; setOpen: (id: ID | null) => void }) {
  const rules = rulesOf(world);
  const update = (id: ID, p: Partial<Race>) => change(world.id, (l) => l.map((r) => (r.id === id ? { ...r, ...p } : r)));
  return (
    <div className="space-y-2">
      {racesOf(rules).map((r) => (
        <RuleCard
          key={r.id}
          open={open === r.id}
          onToggle={() => setOpen(open === r.id ? null : r.id)}
          icon={<PersonStanding size={15} />}
          name={r.name}
          line={raceLine(r, rules)}
          onDelete={() => change(world.id, (l) => l.filter((x) => x.id !== r.id))}
        >
          <div className="flex flex-wrap gap-3">
            <Field label="Name" className="w-52">
              <input className="field" value={r.name} onChange={(e) => update(r.id, { name: e.target.value })} />
            </Field>
            <Field label="Looks and nature" className="min-w-64 flex-1">
              <input className="field" value={r.text} placeholder="Tall and long-lived, with pointed ears" onChange={(e) => update(r.id, { text: e.target.value })} />
            </Field>
          </div>
          <Field label="Added to their scores">
            <div className="flex flex-wrap gap-2">
              {attributesOf(rules).map((a) => (
                <label key={a.key} className="flex items-center gap-1.5 text-xs text-muted" title={a.name}>
                  {a.short}
                  <input
                    type="number"
                    min={-6}
                    max={6}
                    className="field w-16 py-1 tabular-nums"
                    value={r.abilities?.[a.key] ?? 0}
                    onChange={(e) => update(r.id, { abilities: { ...r.abilities, [a.key]: Math.max(-6, Math.min(6, Math.round(Number(e.target.value) || 0))) } })}
                  />
                </label>
              ))}
            </div>
          </Field>
          <Field label="What they can all do" hint={rules.actions.length ? undefined : "This world has no actions yet. Write some on the Actions page, and give them to a race here."}>
            <div className="flex flex-wrap gap-1.5">
              {rules.actions.map((a) => {
                const has = !!r.actions?.includes(a.id);
                return (
                  <button key={a.id} type="button" title={a.description} aria-pressed={has} onClick={() => update(r.id, { actions: has ? r.actions!.filter((x) => x !== a.id) : [...(r.actions ?? []), a.id] })} className={`rounded-full border px-2.5 py-0.5 text-[11px] transition ${has ? "border-ember/30 bg-ember/10 text-ember" : "border-white/8 text-muted hover:text-parchment"}`}>
                    {a.name}
                  </button>
                );
              })}
            </div>
          </Field>
          <Field label="Body slots" hint="Where things are worn or held, and what can be injured. Drag them into the order the Cast panel shows. A maimed part drops its gear until it heals, unless it keeps gear.">
            <Slots slots={r.slots} onChange={(slots) => update(r.id, { slots })} />
          </Field>
        </RuleCard>
      ))}
    </div>
  );
}

function Slots({ slots, onChange }: { slots: BodySlot[]; onChange: (s: BodySlot[]) => void }) {
  const patch = (key: string, p: Partial<BodySlot>) => onChange(slots.map((s) => (s.key === key ? { ...s, ...p } : s)));
  const drag = useSortable(slots.length, (from, to) => onChange(moved(slots, from, to)));
  const known = FITS.filter((f) => f.key !== "two-handed" && f.key !== "under");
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
