import { useMemo, useState } from "react";
import { Activity, ChevronDown, Dumbbell, Gauge, Plus, RotateCcw, Sparkles, Wand2, X } from "lucide-react";
import type { AttributeDef, BarRule, Effect, ID, RuleAction, Rules, Spell, World } from "../types";
import { useStore } from "../store";
import { useWorldShown } from "../lib/worldshown";
import { SubTabs } from "./SubTabs";
import { typesOf } from "../lib/actiontypes";
import { difficultiesOf } from "../lib/difficulty";
import { craftingOf } from "../lib/recipes";
import { weaponKindsOf } from "../lib/weapons";
import { newId } from "../lib/defaults";
import { isDiceExpression } from "../lib/dice";
import { BAR_PRESETS, CLASSIC, DEFAULT_RULES, JOBS, attributesOf, barsOf, costText, effectDoes, effectLasts, maxUses, rulesOf, signed, withBars } from "../lib/rules";
import { draftRules, draftText, generateActions, generateAttributes, generateBars, generateEffects, isEmptyDraft, tidyAttributes, wordsOnly, type RuleDraft } from "../lib/rulesgen";
import { DiceInput } from "./CharacterEditor";
import { MakeBar, useCultureRun } from "./cultureParts";
import { NumberField } from "./NumberField";
import { ResistSelect } from "./ResistSelect";
import { ActionTypesPage, TypeSelect, iconOf } from "./ActionTypes";
import { typeOf } from "../lib/actiontypes";
import { WorkstationsPage } from "./WorkstationsPage";
import { ItemBarsPage } from "./ItemBarsPage";
import { ItemActionsPage } from "./ItemActions";
import { LevelsPage } from "./LevelsPage";
import { SpawnsPage } from "./SpawnParts";
import { DeathPage } from "./DeathPage";
import { DifficultyPage } from "./DifficultyPage";
import { EnhancementsPage } from "./EnhancementsPage";
import { enhancedRules } from "../lib/enhance";
import { WeaponsPage } from "./WeaponsPage";
import { StrangersPage } from "./StrangersPage";
import { StealingPage } from "./StealingPage";
import { AmountInput, BarChanges, EffectForm, EffectUses, Tick, UsesInput, barOptions } from "./ruleParts";
import { ConfirmButton, DeleteIcon, Field } from "./form";

type Page = "bars" | "itembars" | "itemactions" | "attributes" | "actions" | "types" | "weapons" | "effects" | "levels" | "stations" | "spawns" | "enhanced" | "strangers" | "stealing" | "difficulty" | "death";
const PAGES: { key: Page; label: string }[] = [
  { key: "bars", label: "Bars" },
  { key: "itembars", label: "Item bars" },
  { key: "itemactions", label: "Item actions" },
  { key: "attributes", label: "Attributes" },
  { key: "actions", label: "Actions" },
  { key: "types", label: "Action types" },
  { key: "weapons", label: "Weapons" },
  { key: "effects", label: "Effects" },
  { key: "levels", label: "Levels" },
  { key: "stations", label: "Workstations" },
  { key: "spawns", label: "Spawns" },
  { key: "enhanced", label: "Enhancements" },
  { key: "strangers", label: "Strangers" },
  { key: "stealing", label: "Stealing" },
  { key: "difficulty", label: "Difficulty" },
  { key: "death", label: "Death" },
];

/** How many each page lists. Levels, Spawns and Death are settings, not lists. */
function counted(world: World): Partial<Record<Page, number>> {
  const r = rulesOf(world);
  return {
    bars: r.bars.length,
    itembars: r.itemBars?.length ?? 0,
    itemactions: r.itemActions?.length ?? 0,
    attributes: attributesOf(r).length,
    actions: r.actions.length,
    types: typesOf(r).length,
    weapons: weaponKindsOf(r).length,
    effects: r.effects.length + (r.defects?.length ?? 0),
    stations: craftingOf(world).stations.length,
    enhanced: enhancedRules(r).list.length,
    difficulty: difficultiesOf(r).length,
  };
}

/** The Rules tab: what each world measures, what people there can do, and what can take hold of them. */
export function RulesView() {
  const worlds = useStore((s) => s.worlds);
  // Picked in the sidebar's world list.
  const [page, setPage] = useState<Page>("bars");
  const world: World | undefined = worlds[useWorldShown("rules")];
  const count = world ? counted(world) : {};
  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-white/6 px-6 py-4">
        <h1 className="font-display text-2xl text-parchment">Rules{world ? `: ${world.name}` : ""}</h1>
        <p className="text-sm text-muted">What the game keeps track of in each world: the bars everyone has, what they're measured by, what they can do, and what can take hold of them.</p>
      </header>
      <SubTabs tabs={PAGES.map((p) => ({ ...p, count: count[p.key] }))} value={page} onPick={setPage} />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {!world ? (
          <p className="text-sm text-muted">Create a world first, in the Worlds tab.</p>
        ) : (
          <div key={world.id} className="mx-auto max-w-4xl space-y-4">
            {page === "bars" ? <BarsPage world={world} /> : page === "itembars" ? <ItemBarsPage world={world} /> : page === "itemactions" ? <ItemActionsPage world={world} /> : page === "stations" ? <WorkstationsPage world={world} /> : page === "spawns" ? <SpawnsPage world={world} /> : page === "enhanced" ? <EnhancementsPage world={world} /> : page === "difficulty" ? <DifficultyPage world={world} /> : page === "strangers" ? <StrangersPage world={world} /> : page === "stealing" ? <StealingPage world={world} /> : page === "death" ? <DeathPage world={world} /> : page === "attributes" ? <AttributesPage world={world} /> : page === "actions" ? <ActionsPage world={world} /> : page === "types" ? <ActionTypesPage world={world} /> : page === "weapons" ? <WeaponsPage world={world} /> : page === "effects" ? <EffectsPage world={world} /> : <LevelsPage world={world} />}
          </div>
        )}
      </div>
    </div>
  );
}

/** Changes a world's rules as they are by then: something may have been written meanwhile. */
export function changeRules(worldId: ID, fn: (r: Rules) => Rules) {
  const { worlds, saveWorld } = useStore.getState();
  const w = worlds[worldId];
  if (w) saveWorld({ ...w, rules: fn(rulesOf(w)), updatedAt: Date.now() });
}

/** One bar, attribute, action or effect: a line that opens to edit it. */
export function RuleCard({ open, onToggle, icon, name, line, side, onDelete, children }: { open: boolean; onToggle: () => void; icon: React.ReactNode; name: string; line: string; side?: React.ReactNode; onDelete?: () => void; children: React.ReactNode }) {
  return (
    <section className={`rounded-2xl border bg-ink-950/30 ${open ? "border-ember/25" : "border-white/5"}`}>
      <div className="flex items-center">
        <button className="flex min-w-0 flex-1 items-center gap-3 py-3 pr-1 pl-4 text-left" onClick={onToggle}>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/5 text-muted">{icon}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-display text-lg leading-tight text-parchment">{name || "Unnamed"}</span>
            <span className="block truncate text-xs text-muted" title={line}>
              {line}
            </span>
          </span>
          {side}
          <ChevronDown size={15} className={`shrink-0 text-muted transition ${open ? "rotate-180" : ""}`} />
        </button>
        {onDelete && <DeleteIcon className="icon-btn mr-2 shrink-0" title={`Delete ${name || "it"}`} onConfirm={onDelete} />}
      </div>
      {open && <div className="space-y-4 border-t border-white/5 px-4 py-4">{children}</div>}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Bars
// ---------------------------------------------------------------------------

export function BarsPage({ world }: { world: World }) {
  const settings = useStore((s) => s.settings);
  const rules = rulesOf(world);
  const run = useCultureRun();
  const [open, setOpen] = useState<string | null>(null);
  const add = (bars: BarRule[]) => changeRules(world.id, (r) => ({ ...r, bars: [...r.bars, ...bars.filter((b) => !r.bars.some((x) => x.key === b.key))] }));
  const presets = BAR_PRESETS.filter((p) => !rules.bars.some((b) => b.key === p.key));
  return (
    <>
      <MakeBar
        run={run}
        title="Bars"
        line={rules.bars.length ? rules.bars.map((b) => b.name || "Unnamed").join(", ") : "Only what each character brings"}
        note="Everyone here has these, besides HP and any bars on their own sheet. Adventures already running get them too."
        many={{ label: rules.bars.length ? "Generate another" : "Generate 2 bars", count: rules.bars.length ? 1 : 2 }}
        placeholder="An idea: frost that creeps into you far from a fire…"
        onMake={(count, idea) =>
          run.start(count === 1 ? "Writing a bar…" : "Writing bars…", async (signal) => {
            const made = await generateBars({ settings, world: useStore.getState().worlds[world.id], count, idea, signal });
            if (signal.aborted) return;
            if (!made.length) throw new Error("Nothing new came of it. Try again, or give it an idea.");
            add(made);
            if (made.length === 1) setOpen(made[0].key);
          })
        }
        addLabel="Bar"
        onAdd={() => {
          const key = `bar_${newId().slice(0, 8)}`;
          add([{ key, name: "New bar", max: 100, color: "#f59e0b", who: "people" }]);
          setOpen(key);
        }}
      />
      {presets.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
          Ready-made:
          {presets.map((p) => (
            <button key={p.key} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-2.5 py-1 transition hover:border-white/25 hover:text-parchment" title={barLine(p, rules)} onClick={() => add([{ ...p }])}>
              <span className="size-2 rounded-full" style={{ background: p.color }} /> {p.name}
            </button>
          ))}
        </div>
      )}
      <BarList world={world} open={open} setOpen={setOpen} />
    </>
  );
}

const WHO: Record<BarRule["who"], string> = { people: "Everyone but creatures", player: "Only your character", all: "Everyone, creatures too" };

/** A bar in a line: "starts full, −4 each hour, food +30, below 25% Hungry". */
function barLine(b: BarRule, rules: Rules): string {
  return [
    b.who !== "people" && WHO[b.who].toLowerCase(),
    `${b.min ?? 0} to ${b.max}, starts ${b.start === undefined ? "full" : b.start === (b.min ?? 0) ? "empty" : `at ${b.start}`}`,
    b.drift?.amount && `${signed(`${b.drift.amount}`)} ${b.drift.hours === 1 ? "each hour" : `every ${b.drift.hours} hours`}`,
    ...(b.tags ?? []).map((t) => `${t.tag} usually ${signed(t.amount)}`),
    ...(b.marks ?? []).map((m) => `${m.side === "below" && !m.at ? "at 0%" : `${m.side} ${m.at}%`} ${rules.effects.find((e) => e.id === m.effect)?.name ?? "?"}`),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function BarList({ world, open, setOpen }: { world: World; open: string | null; setOpen: (key: string | null) => void }) {
  const rules = rulesOf(world);
  const update = (key: string, p: Partial<BarRule>) => changeRules(world.id, (r) => ({ ...r, bars: r.bars.map((b) => (b.key === key ? { ...b, ...p } : b)) }));
  return (
    <div className="space-y-2">
      {rules.bars.map((b) => (
        <RuleCard
          key={b.key}
          open={open === b.key}
          onToggle={() => setOpen(open === b.key ? null : b.key)}
          icon={<Gauge size={15} style={{ color: b.color }} />}
          name={b.name}
          line={barLine(b, rules)}
          onDelete={() => changeRules(world.id, (r) => ({ ...r, bars: r.bars.filter((x) => x.key !== b.key) }))}
        >
          <BarForm bar={b} rules={rules} onChange={(p) => update(b.key, p)} />
        </RuleCard>
      ))}
    </div>
  );
}

function BarForm({ bar: b, rules, onChange }: { bar: BarRule; rules: Rules; onChange: (p: Partial<BarRule>) => void }) {
  const min = b.min ?? 0;
  const lasting = rules.effects.filter((e) => e.lasts !== "once");
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <input type="color" value={b.color} title="Bar color" onChange={(e) => onChange({ color: e.target.value })} className="mb-1 size-7 shrink-0 cursor-pointer rounded-md border-0 bg-transparent p-0" />
        <Field label="Name" className="w-44">
          <input className="field" value={b.name} onChange={(e) => onChange({ name: e.target.value })} />
        </Field>
        <Field label="What it means" className="min-w-56 flex-1">
          <input className="field" value={b.text ?? ""} placeholder="How well fed they are" onChange={(e) => onChange({ text: e.target.value || undefined })} />
        </Field>
        <Field label="Who has it">
          <select className="field" value={b.who} onChange={(e) => onChange({ who: e.target.value as BarRule["who"] })}>
            {Object.entries(WHO).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Lowest" className="w-20">
          <NumberField className="field" integer value={min} max={b.max - 1} onChange={(n) => onChange({ min: n || undefined })} />
        </Field>
        <Field label="Highest" className="w-20">
          <NumberField className="field" integer value={b.max} min={min + 1} max={9999} onChange={(max) => onChange({ max, ...(b.start !== undefined && b.start > max && { start: max }) })} />
        </Field>
        <Field label="Starts">
          <div className="flex gap-2">
            <select
              className="field w-28"
              value={b.start === undefined ? "full" : b.start === min ? "empty" : "at"}
              onChange={(e) => onChange({ start: e.target.value === "full" ? undefined : e.target.value === "empty" ? min : Math.round((min + b.max) / 2) })}
            >
              <option value="full">full</option>
              <option value="empty">empty</option>
              <option value="at">at…</option>
            </select>
            {b.start !== undefined && b.start !== min && <NumberField className="field w-20" integer min={min} max={b.max} value={b.start} onChange={(start) => onChange({ start })} />}
          </div>
        </Field>
        <div className="pb-2">
          <Tick on={!b.keep} onChange={(v) => onChange({ keep: v ? undefined : true })} label="A long rest brings it back to its start" />
        </div>
      </div>
      <Field label="As time passes" hint={b.drift?.amount ? "For your character and everyone traveling with you. For anyone else it waits until they join." : undefined}>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <select
            className="field w-40"
            value={!b.drift?.amount ? "still" : b.drift.amount < 0 ? "down" : "up"}
            onChange={(e) => onChange({ drift: e.target.value === "still" ? undefined : { amount: (e.target.value === "down" ? -1 : 1) * Math.abs(b.drift?.amount || 4), hours: b.drift?.hours || 1 } })}
          >
            <option value="still">it stays the same</option>
            <option value="down">it goes down</option>
            <option value="up">it goes up</option>
          </select>
          {!!b.drift?.amount && (
            <>
              by
              <NumberField className="field w-20" integer min={1} max={9999} value={Math.abs(b.drift.amount)} onChange={(n) => onChange({ drift: { ...b.drift!, amount: Math.sign(b.drift!.amount) * n } })} />
              every
              <NumberField className="field w-20" integer min={1} max={999} value={b.drift.hours} onChange={(hours) => onChange({ drift: { ...b.drift!, hours } })} />
              {b.drift.hours === 1 ? "hour" : "hours"}
            </>
          )}
        </div>
      </Field>
      <Field label="Changed by" hint="Things of this kind, when used: marked so on the item, or plain from its name. The amount is only the usual one, for things that don't set their own (and for a meal that was never an item). An action sets its own amount, under Bars on the action.">
        <div className="space-y-2">
          {(b.tags ?? []).map((t, i) => {
            const set = (p: Partial<typeof t>) => onChange({ tags: b.tags!.map((x, n) => (n === i ? { ...x, ...p } : x)) });
            return (
              <div key={i} className="flex flex-wrap items-center gap-2 text-sm text-muted">
                <input className="field w-40 px-2 py-1" value={t.tag} placeholder="food" onChange={(e) => set({ tag: e.target.value.toLowerCase() })} />
                usually
                <AmountInput value={t.amount} onChange={(amount) => set({ amount })} />
                <button className="icon-btn size-7" title="Remove" onClick={() => onChange({ tags: b.tags!.length > 1 ? b.tags!.filter((_, n) => n !== i) : undefined })}>
                  <X size={13} />
                </button>
              </div>
            );
          })}
          <button className="btn-ghost text-xs" onClick={() => onChange({ tags: [...(b.tags ?? []), { tag: "", amount: "+20" }] })}>
            <Plus size={12} /> Kind of thing, like food
          </button>
        </div>
      </Field>
      <Field label="When it gets low or high" hint="They have the effect for as long as the bar stays there. Of several on the same side, only the furthest one reached counts.">
        <div className="space-y-2">
          {(b.marks ?? []).map((m, i) => {
            const set = (p: Partial<typeof m>) => onChange({ marks: b.marks!.map((x, n) => (n === i ? { ...x, ...p } : x)) });
            return (
              <div key={i} className="flex flex-wrap items-center gap-2 text-sm text-muted">
                At
                <NumberField className="field w-20 py-1" integer min={0} max={100} value={m.at} onChange={(at) => set({ at })} />%
                <select className="field w-28 px-2 py-1" value={m.side} onChange={(e) => set({ side: e.target.value as "below" })}>
                  <option value="below">or below</option>
                  <option value="above">or above</option>
                </select>
                they are
                <select className="field w-44 px-2 py-1" value={m.effect} onChange={(e) => set({ effect: e.target.value })}>
                  {!lasting.some((e) => e.id === m.effect) && <option value={m.effect}>(an effect that's gone)</option>}
                  {lasting.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name || "Unnamed"}
                    </option>
                  ))}
                </select>
                <span className="min-w-0 flex-1 truncate text-xs">{lasting.find((e) => e.id === m.effect) && effectDoes(lasting.find((e) => e.id === m.effect)!, rules)}</span>
                <button className="icon-btn size-7" title="Remove" onClick={() => onChange({ marks: b.marks!.length > 1 ? b.marks!.filter((_, n) => n !== i) : undefined })}>
                  <X size={13} />
                </button>
              </div>
            );
          })}
          {lasting.length > 0 && (
            <button className="btn-ghost text-xs" onClick={() => onChange({ marks: [...(b.marks ?? []), { at: b.start === min ? 75 : 25, side: b.start === min ? "above" : "below", effect: lasting[0].id }] })}>
              <Plus size={12} /> Level that brings an effect
            </button>
          )}
        </div>
      </Field>
    </>
  );
}

// ---------------------------------------------------------------------------
// Attributes
// ---------------------------------------------------------------------------

export function AttributesPage({ world }: { world: World }) {
  const settings = useStore((s) => s.settings);
  const rules = rulesOf(world);
  const run = useCultureRun();
  const own = rules.attributes.length > 0;
  const [idea, setIdea] = useState("");
  const set = (attributes: AttributeDef[]) => changeRules(world.id, (r) => ({ ...r, attributes }));
  const make = () =>
    run.start("Naming its attributes…", async (signal) => {
      const made = await generateAttributes({ settings, world: useStore.getState().worlds[world.id], count: 5, idea, signal });
      if (!signal.aborted && made.length) set(made);
    });
  return (
    <>
      <div className="space-y-3 rounded-2xl border border-ember/15 bg-ember/5 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] uppercase tracking-wider text-muted">Attributes</div>
            <div className="font-display text-lg text-parchment">{own ? rules.attributes.map((a) => a.name || "Unnamed").join(", ") : "The classic six"}</div>
            <div className="text-xs text-muted">
              {own ? "People made for this world get these. Anyone else's scores carry over from the classic six by what each is rolled for." : "What people are measured by, and what every roll adds. A world can have its own in their place."}
            </div>
          </div>
          {run.running ? (
            <button className="btn-ghost" onClick={run.stop}>
              <Sparkles size={13} className="animate-pulse text-ember" /> {run.running} Stop
            </button>
          ) : own ? (
            <>
              <button className="btn-ghost" onClick={() => set(tidyAttributes([...rules.attributes, { key: `attr_${newId().slice(0, 8)}`, name: "New attribute", short: "NEW", as: [] }]))}>
                <Plus size={14} /> Attribute
              </button>
              <ConfirmButton onConfirm={() => set([])} confirmLabel="Click again to go back to the classic six">
                <RotateCcw size={13} /> Classic six
              </ConfirmButton>
            </>
          ) : (
            <button className="btn-ghost" onClick={() => set(CLASSIC.map((a) => ({ ...a })))}>
              Change them by hand
            </button>
          )}
        </div>
        <div className="flex gap-2">
          <input className="field flex-1" value={idea} placeholder="An idea, or nothing: four humours of the body…" onChange={(e) => setIdea(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !own && !run.running && void make()} />
          {own ? (
            <ConfirmButton disabled={!!run.running} onConfirm={() => void make()} confirmLabel="Click again to write new ones in place of these">
              <Wand2 size={14} /> Write new ones
            </ConfirmButton>
          ) : (
            <button className="btn-ghost shrink-0" disabled={!!run.running} onClick={() => void make()}>
              <Wand2 size={14} /> Write its own
            </button>
          )}
        </div>
        {run.error && <p className="text-xs text-rose-300">{run.error}</p>}
      </div>
      <AttributeList world={world} />
    </>
  );
}

export function AttributeList({ world }: { world: World }) {
  const rules = rulesOf(world);
  const own = rules.attributes.length > 0;
  const change = (fn: (l: AttributeDef[]) => AttributeDef[]) => changeRules(world.id, (r) => ({ ...r, attributes: fn(r.attributes) }));
  const update = (key: string, p: Partial<AttributeDef>) => change((l) => l.map((a) => (a.key === key ? { ...a, ...p } : a)));
  // Each of the six is rolled as exactly one attribute, so picking it here takes it from the other.
  const take = (key: string, job: string) => change((l) => l.map((a) => ({ ...a, as: a.key === key ? [...a.as.filter((x) => x !== job), job] : a.as.filter((x) => x !== job) })));
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {attributesOf(rules).map((a) => (
        <section key={a.key} className="space-y-2 rounded-2xl border border-white/5 bg-ink-950/30 p-4">
          {own ? (
            <>
              <div className="flex items-center gap-2">
                <input className="field flex-1 font-display text-lg" value={a.name} placeholder="Name" onChange={(e) => update(a.key, { name: e.target.value })} />
                <input className="field w-16 text-center text-xs uppercase" value={a.short} maxLength={4} title="Its short form, for tight spots" onChange={(e) => update(a.key, { short: e.target.value.toUpperCase() })} />
                {rules.attributes.length > 1 && <DeleteIcon title={`Delete ${a.name}`} onConfirm={() => change((l) => tidyAttributes(l.filter((x) => x.key !== a.key)))} />}
              </div>
              <input className="field" value={a.text ?? ""} placeholder="What it covers" onChange={(e) => update(a.key, { text: e.target.value || undefined })} />
            </>
          ) : (
            <div>
              <div className="flex items-center gap-2 font-display text-lg text-parchment">
                <Dumbbell size={14} className="text-muted" /> {a.name}
              </div>
              <p className="text-xs text-muted">{a.text}</p>
            </div>
          )}
          <div className="flex flex-wrap gap-1.5" title="What the game rolls it for">
            {Object.entries(JOBS)
              .filter(([k]) => own || a.as.includes(k))
              .map(([k, job]) => (
                <button key={k} disabled={!own || a.as.includes(k)} onClick={() => take(a.key, k)} className={`rounded-full border px-2.5 py-0.5 text-[11px] transition ${a.as.includes(k) ? "border-ember/30 bg-ember/10 text-ember" : "border-white/8 text-muted hover:text-parchment"}`}>
                  {job}
                </button>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export function ActionsPage({ world }: { world: World }) {
  const settings = useStore((s) => s.settings);
  const rules = rulesOf(world);
  const run = useCultureRun();
  const [open, setOpen] = useState<ID | null>(null);
  const add = (actions: RuleAction[]) => changeRules(world.id, (r) => ({ ...r, actions: [...r.actions, ...actions] }));
  const all = rules.actions.filter((a) => a.everyone).length;
  return (
    <>
      <MakeBar
        run={run}
        title="Actions"
        line={rules.actions.length ? `${rules.actions.length} ${rules.actions.length === 1 ? "action" : "actions"}${all ? `, ${all} anyone can do` : ""}` : "None yet"}
        note="Spells, techniques and customs, written from this world's lore.  Give one to a character from their sheet, or let everyone have it. Anything not listed can still be tried: it becomes a check."
        many={{ label: rules.actions.length ? "Generate 3 more" : "Generate 5 actions", count: rules.actions.length ? 3 : 5 }}
        placeholder="An idea: a prayer that calls rain…"
        onMake={(count, idea) =>
          run.start(count === 1 ? "Writing an action…" : "Writing actions…", async (signal) => {
            const made = await generateActions({
              settings,
              world: useStore.getState().worlds[world.id],
              count,
              idea,
              signal,
              // What its people can already do on their own sheets.
              known: Object.values(useStore.getState().characters).flatMap((c) => (c.homes?.some((h) => h.worldId === world.id) ? c.spells.map((s) => s.name) : [])),
            });
            if (signal.aborted) return;
            if (!made.length) throw new Error("Nothing new came of it. Try again, or give it an idea.");
            add(made);
            if (made.length === 1) setOpen(made[0].id);
          })
        }
        addLabel="Action"
        onAdd={() => {
          const a: RuleAction = { id: newId(), name: "New action", description: "", manaCost: 0, bars: [], effect: "utility" };
          add([a]);
          setOpen(a.id);
        }}
      />
      <ActionList world={world} open={open} setOpen={setOpen} />
    </>
  );
}

const KIND = { damage: "Damage", healing: "Healing", utility: "Utility" };

/** An action in a line: "Magic · 5 Mana · 2d6 damage · leaves Burning". */
function actionLine(a: Spell, rules: Rules) {
  const leaves = (a.effects ?? []).map((u) => u.is?.name ?? rules.effects.find((e) => e.id === u.effect)?.name).filter(Boolean);
  return [typeOf(a, rules).name, costText(a, undefined, rules), maxUses(a) && `${maxUses(a)} ${maxUses(a) === 1 ? "use" : "uses"}`, a.dice && `${a.dice} ${a.effect === "healing" ? "healing" : "damage"}`, leaves.length && `leaves ${leaves.join(", ")}`, a.description].filter(Boolean).join(" · ");
}

export function ActionList({ world, open, setOpen }: { world: World; open: ID | null; setOpen: (id: ID | null) => void }) {
  const rules = rulesOf(world);
  const update = (id: ID, p: Partial<RuleAction>) => changeRules(world.id, (r) => ({ ...r, actions: r.actions.map((a) => (a.id === id ? { ...a, ...p } : a)) }));
  return (
    <div className="space-y-2">
      {rules.actions.map((a) => {
        const Icon = iconOf(typeOf(a, rules));
        return (
        <RuleCard
          key={a.id}
          open={open === a.id}
          onToggle={() => setOpen(open === a.id ? null : a.id)}
          icon={<Icon size={15} />}
          name={a.name}
          line={actionLine(a, rules)}
          side={a.everyone && <span className="shrink-0 rounded-full border border-ember/25 px-2 py-0.5 text-[11px] text-ember">everyone</span>}
          onDelete={() => changeRules(world.id, (r) => ({ ...r, actions: r.actions.filter((x) => x.id !== a.id) }))}
        >
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Name" className="w-52">
              <input className="field" value={a.name} onChange={(e) => update(a.id, { name: e.target.value })} />
            </Field>
            <Field label="Type" className="w-52">
              <TypeSelect spell={a} rules={rules} onChange={(type) => update(a.id, { type })} />
            </Field>
            <Field label="Group" className="w-36">
              <input className="field" value={a.group ?? ""} placeholder="Martial" onChange={(e) => update(a.id, { group: e.target.value || undefined })} />
            </Field>
            <Field label="Kind">
              <select className="field" value={a.effect ?? "utility"} onChange={(e) => update(a.id, { effect: e.target.value as Spell["effect"] })}>
                {Object.entries(KIND).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Dice" className="w-24">
              <DiceInput value={a.dice ?? ""} onChange={(v) => update(a.id, { dice: v || undefined })} />
            </Field>
            <Field label="Resisted with" className="w-44">
              <ResistSelect spell={a} rules={rules} onChange={(resist) => update(a.id, { resist })} />
            </Field>
          </div>
          <Field label="What it does">
            <input className="field" value={a.description} onChange={(e) => update(a.id, { description: e.target.value })} />
          </Field>
          <Field label="Bars" hint="What it spends (−) or gives (+), and whose bar it is. Without enough of what it spends, it can't be done.">
            <BarChanges of={a} value={barsOf(a)} options={barOptions(rules)} start="-5" onChange={(bars) => update(a.id, withBars(bars))} />
          </Field>
          <Field label="Uses" hint="How often it can be used, and how much of that each rest gives back.">
            <UsesInput value={a.uses} onChange={(uses) => update(a.id, { uses })} />
          </Field>
          <Field label="Leaves">
            <EffectUses action value={a.effects ?? []} rules={rules} name={a.name} onChange={(effects) => update(a.id, { effects: effects.length ? effects : undefined })} />
          </Field>
          <Tick on={!!a.everyone} onChange={(v) => update(a.id, { everyone: v || undefined })} label="Everyone in this world can do it" />
          {a.dice && !isDiceExpression(a.dice) && <p className="text-xs text-rose-300">The dice don't read as dice: write them like 2d6+3.</p>}
        </RuleCard>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

export function EffectsPage({ world }: { world: World }) {
  const settings = useStore((s) => s.settings);
  const rules = rulesOf(world);
  const run = useCultureRun();
  const [open, setOpen] = useState<ID | null>(null);
  const add = (effects: Effect[]) => changeRules(world.id, (r) => ({ ...r, effects: [...effects, ...r.effects] }));
  const missing = DEFAULT_RULES.effects.filter((e) => !rules.effects.some((x) => x.id === e.id));
  return (
    <>
      <MakeBar
        run={run}
        title="Effects"
        line={`${rules.effects.length} ${rules.effects.length === 1 ? "effect" : "effects"}`}
        note="What can take hold of someone: what it does, for how long, and how often. Bars, actions and items bring them on, and so can the story."
        many={{ label: "Generate 4", count: 4 }}
        placeholder="An idea: ash fever from the burning hills…"
        onMake={(count, idea) =>
          run.start(count === 1 ? "Writing an effect…" : "Writing effects…", async (signal) => {
            const made = await generateEffects({ settings, world: useStore.getState().worlds[world.id], count, idea, signal });
            if (signal.aborted) return;
            if (!made.length) throw new Error("Nothing new came of it. Try again, or give it an idea.");
            add(made);
            if (made.length === 1) setOpen(made[0].id);
          })
        }
        addLabel="Effect"
        onAdd={() => {
          const e: Effect = { id: newId(), name: "New effect", text: "", lasts: { n: 3, unit: "rounds" } };
          add([e]);
          setOpen(e.id);
        }}
      />
      <DraftCard world={world} />
      <EffectList world={world} open={open} setOpen={setOpen} />
      {missing.length > 0 && (
        <button className="btn-ghost text-xs" onClick={() => changeRules(world.id, (r) => ({ ...r, effects: [...r.effects, ...missing] }))}>
          <RotateCcw size={12} /> Bring back {missing.length === 1 ? `the built-in ${missing[0].name}` : `${missing.length} built-in effects`}
        </button>
      )}
      <DefectList world={world} />
    </>
  );
}

/** What can be wrong with an item. Finds draw from these, and items can be given them. */
function DefectList({ world }: { world: World }) {
  const rules = rulesOf(world);
  const [open, setOpen] = useState<ID | null>(null);
  const defects = rules.defects ?? [];
  const missing = DEFAULT_RULES.defects!.filter((e) => !defects.some((x) => x.id === e.id));
  const change = (fn: (l: Effect[]) => Effect[]) => changeRules(world.id, (r) => ({ ...r, defects: fn(r.defects ?? []) }));
  return (
    <div className="space-y-2 pt-4">
      <div className="flex items-center">
        <h2 className="label" title="What can be wrong with an item, while it's worn or held. Hidden until it's found out.">
          Defects
        </h2>
        <button
          className="btn-ghost ml-auto"
          onClick={() => {
            const e: Effect = { id: newId(), name: "New defect", text: "", lasts: "cured" };
            change((l) => [e, ...l]);
            setOpen(e.id);
          }}
        >
          <Plus size={14} /> Defect
        </button>
      </div>
      {defects.map((e) => (
        <RuleCard
          key={e.id}
          open={open === e.id}
          onToggle={() => setOpen(open === e.id ? null : e.id)}
          icon={<Activity size={15} className="text-rose-300" />}
          name={e.name}
          line={effectDoes(e, rules)}
          onDelete={() => change((l) => l.filter((x) => x.id !== e.id))}
        >
          <EffectForm worn effect={e} rules={rules} onChange={(next) => change((l) => l.map((x) => (x.id === e.id ? next : x)))} />
        </RuleCard>
      ))}
      {missing.length > 0 && (
        <button className="btn-ghost text-xs" onClick={() => change((l) => [...l, ...missing])}>
          <RotateCcw size={12} /> Bring back {missing.length === 1 ? `the built-in ${missing[0].name}` : `${missing.length} built-in defects`}
        </button>
      )}
    </div>
  );
}

export function EffectList({ world, open, setOpen }: { world: World; open: ID | null; setOpen: (id: ID | null) => void }) {
  const rules = rulesOf(world);
  return (
    <div className="space-y-2">
      {rules.effects.map((e) => (
        <RuleCard
          key={e.id}
          open={open === e.id}
          onToggle={() => setOpen(open === e.id ? null : e.id)}
          icon={<Activity size={15} className={e.good ? "text-emerald-300" : "text-amber-300"} />}
          name={e.name}
          line={`${effectDoes(e, rules)} · usually ${effectLasts(e, rules)}`}
          onDelete={() =>
            changeRules(world.id, (r) => ({
              ...r,
              effects: r.effects.filter((x) => x.id !== e.id),
              // Whatever brought it on no longer does.
              bars: r.bars.map((b) => (b.marks?.some((m) => m.effect === e.id) ? { ...b, marks: b.marks.filter((m) => m.effect !== e.id) } : b)),
              itemActions: r.itemActions?.map((a) => (a.effects?.some((u) => u.effect === e.id) ? { ...a, effects: a.effects.filter((u) => u.effect !== e.id) } : a)),
              itemBars: r.itemBars?.map((b) => (b.marks?.some((m) => m.effect === e.id) ? { ...b, marks: b.marks.filter((m) => m.effect !== e.id) } : b)),
              actions: r.actions.map((a) => (a.effects?.some((u) => u.effect === e.id) ? { ...a, effects: a.effects.filter((u) => u.effect !== e.id) } : a)),
            }))
          }
        >
          <EffectForm shared effect={e} rules={rules} onChange={(next) => changeRules(world.id, (r) => ({ ...r, effects: r.effects.map((x) => (x.id === e.id ? next : x)) }))} />
        </RuleCard>
      ))}
    </div>
  );
}

/** Drafts waiting to be checked, kept while the app is open. */
const waiting = new Map<ID, RuleDraft[]>();

/** Items and actions whose effects are only words so far: the model drafts the rules, you check them. */
function DraftCard({ world }: { world: World }) {
  const items = useStore((s) => s.items);
  const characters = useStore((s) => s.characters);
  const settings = useStore((s) => s.settings);
  const rules = rulesOf(world);
  const run = useCultureRun();
  const [drafts, setDrafts] = useState<RuleDraft[]>(waiting.get(world.id) ?? []);
  const [off, setOff] = useState<Set<string>>(new Set());
  const sources = useMemo(() => wordsOnly(world, Object.values(items), Object.values(characters)), [world, items, characters]);
  const keep = (l: RuleDraft[]) => {
    waiting.set(world.id, l);
    setDrafts(l);
  };
  const left = sources.filter((s) => !drafts.some((d) => d.key === s.key));
  if (!sources.length && !drafts.length) return null;
  const some = drafts.filter((d) => !isEmptyDraft(d));
  const none = drafts.filter(isEmptyDraft);
  const chosen = some.filter((d) => !off.has(d.key));
  const start = () =>
    run.start("Reading them…", (signal) =>
      draftRules({ settings, world, sources: left, signal, onBatch: (made) => !signal.aborted && keep([...(waiting.get(world.id) ?? []), ...made]) }),
    );
  /** Those you left ticked get their rules; the rest are marked as looked at, so they aren't drafted again. */
  const apply = () => {
    applyDrafts(drafts.map((d) => (off.has(d.key) ? { ...d, bars: [], effects: [], tags: [], effect: undefined, teaches: undefined } : d)));
    keep([]);
    setOff(new Set());
  };
  return (
    <section className="space-y-3 rounded-2xl border border-white/5 bg-ink-950/30 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-lg text-parchment">Rules for what's only in words</h3>
          <p className="text-xs text-muted">
            {left.length ? `${left.length} of this world's items and actions say what they do in words only. The model can draft their rules; nothing changes until you've checked them.` : "All drafted. Check them, untick what's wrong, and apply."}
          </p>
        </div>
        {run.running ? (
          <button className="btn-ghost" onClick={run.stop}>
            <Sparkles size={13} className="animate-pulse text-ember" /> {drafts.length} of {drafts.length + left.length} read. Stop
          </button>
        ) : (
          left.length > 0 && (
            <button className="btn-ghost border border-ember/25 text-ember" onClick={start}>
              <Wand2 size={14} /> {drafts.length ? "Draft the rest" : "Draft their rules"}
            </button>
          )
        )}
        {drafts.length > 0 && !run.running && (
          <>
            <ConfirmButton confirmLabel="Click again to throw the drafts away" onConfirm={() => keep([])}>
              Discard
            </ConfirmButton>
            <button className="btn-primary" onClick={apply}>
              Apply {chosen.length}
            </button>
          </>
        )}
      </div>
      {run.error && <p className="text-xs text-rose-300">{run.error}</p>}
      {some.length > 0 && (
        <div className="max-h-96 space-y-1 overflow-y-auto">
          {some.map((d) => (
            <label key={d.key} className={`flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2 hover:bg-white/3 ${off.has(d.key) ? "opacity-50" : ""}`}>
              <input
                type="checkbox"
                className="mt-1 accent-amber-500"
                checked={!off.has(d.key)}
                onChange={(e) => {
                  const next = new Set(off);
                  if (e.target.checked) next.delete(d.key);
                  else next.add(d.key);
                  setOff(next);
                }}
              />
              <span className="min-w-0 flex-1">
                <span className="text-sm text-parchment">{d.name}</span>
                <span className="text-xs text-muted">{d.owner ? ` · ${d.owner}'s ${d.kind}` : ` · ${d.kind}`}</span>
                <span className="block text-sm text-ember/90">{draftText(d, rules)}</span>
                {d.words && <span className="block text-xs text-muted">“{d.words}”</span>}
              </span>
            </label>
          ))}
        </div>
      )}
      {none.length > 0 && <p className="text-xs text-muted">No rule for these. The story is told their words and makes use of them: {none.map((d) => d.name).join(", ")}.</p>}
    </section>
  );
}

/** Writes checked drafts onto the items and characters they are for. */
export function applyDrafts(drafts: RuleDraft[]) {
  const { saveItem, saveCharacter } = useStore.getState();
  for (const d of drafts.filter((x) => x.itemId)) {
    const item = useStore.getState().items[d.itemId!];
    if (item) saveItem({ ...item, bars: d.bars.length ? d.bars : undefined, tags: d.tags.length ? d.tags : undefined, effects: d.effects, ...(d.teaches && { teaches: d.teaches }) });
  }
  for (const id of new Set(drafts.flatMap((d) => (d.ownerId ? [d.ownerId] : [])))) {
    const c = useStore.getState().characters[id];
    if (!c) continue;
    const mine = new Map(drafts.filter((d) => d.ownerId === id).map((d) => [d.thingId!, d]));
    saveCharacter({
      ...c,
      inventory: c.inventory.map((i) => {
        const d = mine.get(i.id);
        return d ? { ...i, bars: d.bars.length ? d.bars : undefined, tags: d.tags.length ? d.tags : undefined, effects: d.effects, ...(d.teaches && { teaches: d.teaches }) } : i;
      }),
      spells: c.spells.map((s) => {
        const d = mine.get(s.id);
        if (!d) return s;
        // What it costs stays; what it gives is added.
        const more = d.bars.filter((b) => !barsOf(s).some((x) => x.key === b.key));
        return { ...s, ...(more.length && withBars([...barsOf(s), ...more])), effects: d.effects, ...(d.effect && { effect: d.effect }) };
      }),
    });
  }
}
