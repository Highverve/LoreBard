import { Birthday } from "./Birthday";
import { SlotSelect } from "./SlotSelect";
import { RaceSelect } from "./RaceSelect";
import { TagInput } from "./LibraryEntryDialog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown, Gauge, Images, Loader2, Paintbrush, Globe2, MapPin, Package, Plus, Search, Swords, X } from "lucide-react";
import type { Ability, BarRule, Character, Home, Item, ItemKind, Resource, Spell } from "../types";
import { useStore } from "../store";
import { newId, preset, RESOURCE_PRESETS } from "../lib/defaults";
import { HP, abilityMod, barStart, fmtMod, toKey } from "../lib/mechanics";
import { attributesOf, barsOf, catalogOf, costsOf, hasRules, itemRules, rulesOf, scoreIn, withBars } from "../lib/rules";
import { draftText } from "../lib/rulesgen";
import { BarChanges, EffectUses, UsesInput, barOptions } from "./ruleParts";
import { isDiceExpression } from "../lib/dice";
import { Avatar } from "./Avatar";
import { characterPortrait } from "../lib/imagegen";
import { SelectPortraitDialog } from "./SelectPortraitDialog";
import { ResistSelect } from "./ResistSelect";
import { TypeSelect } from "./ActionTypes";
import { levelRules, xpToNext } from "../lib/levels";
import { DeleteIcon, Field, GenerateButton, NumberInput, Section, TextArea, TextInput } from "./form";
import { writeCharacterField, writeCharacterPicture, type CharacterField } from "../lib/fieldgen";
import { sensitivityOf, sensitivityWord } from "../lib/relations";
import { ItemPickerDialog } from "./ItemPickerDialog";
import { copyFields, rarityOf } from "../lib/items";
import { ItemIconBox, ItemRules } from "./ItemDialog";

const TABS = [
  ["identity", "Identity"],
  ["stats", "Stats"],
  ["actions", "Actions"],
  ["inventory", "Inventory"],
] as const;
const ITEM_KINDS: ItemKind[] = ["weapon", "armor", "consumable", "quest", "misc"];

/** Debounced autosave of a draft object. Pending changes are flushed on unmount. */
export function useAutosave<T>(draft: T, save: (v: T) => void, delay = 500) {
  const [saved, setSaved] = useState(true);
  const first = useRef(true);
  const pending = useRef<T | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;

  const flush = () => {
    if (pending.current !== null) {
      saveRef.current(pending.current);
      pending.current = null;
      setSaved(true);
    }
  };

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    pending.current = draft;
    setSaved(false);
    const t = setTimeout(flush, delay);
    return () => clearTimeout(t);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => flush(), []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Drop unsaved changes (e.g. before deleting the entity). */
  const cancel = () => {
    pending.current = null;
  };

  return { saved, flush, cancel };
}

export function SavedBadge({ saved }: { saved: boolean }) {
  return (
    <AnimatePresence mode="wait">
      <motion.span
        key={saved ? "saved" : "saving"}
        initial={{ opacity: 0, y: -4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 4 }}
        className="flex items-center gap-1 text-xs text-muted"
      >
        {saved ? (
          <>
            <Check size={12} className="text-emerald-400" /> Saved
          </>
        ) : (
          "Saving…"
        )}
      </motion.span>
    </AnimatePresence>
  );
}

export function CharacterEditor({ characterId, onClose }: { characterId: string; onClose?: () => void }) {
  const original = useStore((s) => s.characters[characterId]);
  if (!original) return <div className="flex flex-1 items-center justify-center text-muted">Character not found.</div>;
  return <Editor key={characterId} original={original} onClose={onClose} />;
}

function Editor({ original, onClose }: { original: Character; onClose?: () => void }) {
  const saveCharacter = useStore((s) => s.saveCharacter);
  const deleteCharacter = useStore((s) => s.deleteCharacter);
  const setView = useStore((s) => s.setView);
  const openNewChat = useStore((s) => s.openNewChat);
  const [c, setC] = useState<Character>(original);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("identity");
  const [pickingItems, setPickingItems] = useState(false);
  const [rulesOfItem, setRulesOfItem] = useState<string | null>(null);
  // Measured by the first world they call home.
  const world = useStore((s) => (c.homes?.[0] ? s.worlds[c.homes[0].worldId] : undefined));
  const rules = rulesOf(world);
  const learnable = rules.actions.filter((a) => !a.everyone && !c.spells.some((s) => s.name.toLowerCase() === a.name.toLowerCase()));
  /** Writes one of the text fields from the rest of the sheet. */
  const write = (field: CharacterField) => async () => {
    const { settings, worlds } = useStore.getState();
    const text = await writeCharacterField(settings, c, field, worlds);
    if (text) setC((x) => ({ ...x, [field]: text }));
  };
  const { saved, flush, cancel } = useAutosave(c, saveCharacter);
  // A portrait drawn elsewhere meanwhile shows here, rather than being saved over by the next edit.
  useEffect(() => {
    setC((x) => (x.avatar === original.avatar ? x : { ...x, avatar: original.avatar }));
  }, [original.avatar]);
  // Likewise icons drawn for what they carry.
  useEffect(() => {
    const icons = new Map(original.inventory.flatMap((i) => (i.icon ? [[i.id, i.icon] as const] : [])));
    setC((x) => (x.inventory.some((i) => !i.icon && icons.has(i.id)) ? { ...x, inventory: x.inventory.map((i) => (i.icon ? i : { ...i, icon: icons.get(i.id) })) } : x));
  }, [original.inventory]);
  const imagesOn = useStore((s) => s.settings.images.enabled);
  const [drawing, setDrawing] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const drawPortrait = async () => {
    setDrawing(true);
    try {
      patch({ avatar: await characterPortrait(useStore.getState().settings, c) });
    } catch (err) {
      useStore.getState().setError(`Couldn't draw the portrait: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDrawing(false);
    }
  };

  const patch = (p: Partial<Character>) => setC((x) => ({ ...x, ...p }));
  const patchStats = (p: Partial<Character["stats"]>) => setC((x) => ({ ...x, stats: { ...x.stats, ...p } }));
  const setAbility = (a: Ability, v: number) => setC((x) => ({ ...x, stats: { ...x.stats, abilities: { ...x.stats.abilities, [a]: v } } }));

  const resources = c.stats.resources ?? [];
  const setResources = (r: Resource[]) => patchStats({ resources: r });
  const updateResource = (key: string, p: Partial<Resource>) => setResources(resources.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const addResource = (r: Resource) => {
    let key = r.key;
    for (let n = 2; resources.some((x) => x.key === key); n++) key = `${r.key}_${n}`;
    setResources([...resources, { ...r, key }]);
  };
  const addAction = () =>
    setC((x) => {
      const bars = x.stats.resources ?? [];
      // A caster needs something to pay with: give them Mana if they have no bar besides HP.
      const payBar = bars.find((r) => r.key === "mana") ?? bars.find((r) => r.key !== HP);
      const nextBars = payBar ? bars : [...bars, preset("mana")];
      const costKey = payBar?.key ?? "mana";
      const group = x.spells[x.spells.length - 1]?.group ?? "Spellbook";
      return {
        ...x,
        stats: { ...x.stats, resources: nextBars },
        spells: [...x.spells, { id: newId(), name: "New action", description: "", manaCost: 5, costKey, group, effect: "damage", dice: "1d8", ability: "int" }],
      };
    });
  const updateSpell = (id: string, p: Partial<Spell>) => setC((x) => ({ ...x, spells: x.spells.map((s) => (s.id === id ? { ...s, ...p } : s)) }));
  const updateItem = (id: string, p: Partial<Item>) => setC((x) => ({ ...x, inventory: x.inventory.map((i) => (i.id === id ? { ...i, ...p } : i)) }));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Header */}
      <header className="flex items-center gap-4 border-b border-white/5 px-6 py-4">
        <button className="group relative" title="Select portrait" onClick={() => setSelecting(true)}>
          <Avatar name={c.name} color={c.color} src={c.avatar} size={56} />
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50 opacity-0 transition group-hover:opacity-100">
            {drawing ? <Loader2 size={18} className="animate-spin" /> : <Images size={18} />}
          </span>
        </button>
        <SelectPortraitDialog
          open={selecting}
          name={c.name}
          color={c.color}
          current={c.avatar}
          worldId={c.homes?.[0]?.worldId}
          drawing={drawing}
          onPick={(avatar) => patch({ avatar })}
          onDraw={drawPortrait}
          onClose={() => setSelecting(false)}
        />
        <div className="min-w-0 flex-1">
          <input
            className="w-full bg-transparent font-display text-2xl outline-none"
            style={{ color: c.color }}
            value={c.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
          <div className="flex items-center gap-3 text-xs text-muted">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input type="color" value={c.color} onChange={(e) => patch({ color: e.target.value })} className="size-4 cursor-pointer rounded border-0 bg-transparent p-0" />
              Accent color
            </label>
            {imagesOn && (
              <button
                className="flex items-center gap-1 hover:text-parchment disabled:opacity-60"
                disabled={drawing}
                title="Draw a portrait from the description"
                onClick={drawPortrait}
              >
                {drawing ? <Loader2 size={12} className="animate-spin" /> : <Paintbrush size={12} />}
                {drawing ? "Drawing…" : "Draw portrait"}
              </button>
            )}
            {c.avatar && (
              <button className="hover:text-parchment" onClick={() => patch({ avatar: undefined })}>
                Remove portrait
              </button>
            )}
            <SavedBadge saved={saved} />
          </div>
        </div>
        <button
          className="btn-primary"
          onClick={() => {
            flush();
            onClose?.();
            openNewChat({ playerId: c.id, worldId: c.homes?.[0]?.worldId });
          }}
        >
          Start adventure
        </button>
        <DeleteIcon
          className="btn-ghost"
          title="Delete this character"
          confirmTitle="Click again to delete this character"
          size={15}
          onConfirm={() => {
            cancel();
            deleteCharacter(c.id);
            if (onClose) onClose();
            else setView({ kind: "characters", editingId: null });
          }}
        />
        {onClose && (
          <button className="icon-btn" title="Close" onClick={onClose}>
            <X size={16} />
          </button>
        )}
      </header>

      <nav className="mx-6 mt-3 flex w-fit gap-1 rounded-xl bg-ink-950/60 p-1 text-sm">
        {TABS.map(([key, label]) => {
          const n = key === "actions" ? c.spells.length : key === "inventory" ? c.inventory.length : 0;
          return (
            <button key={key} onClick={() => setTab(key)} className={`rounded-lg px-3 py-1 ${tab === key ? "bg-white/8 text-parchment" : "text-muted hover:text-parchment"}`}>
              {label}
              {n > 0 && ` (${n})`}
            </button>
          );
        })}
      </nav>

      {/* Keyed, so each tab starts at its top. */}
      <div key={tab} className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl space-y-5 p-6">
          {tab === "identity" && (
            <>
              <Section title="Identity">
                <RaceSelect className="max-w-sm" world={world} value={c.race} onChange={(race) => patch({ race })} />
                <Field
                  label="Description"
                  hint="Appearance, background, history. Who they are."
                  action={<GenerateButton run={write("description")} title="Write a description from the name, class, tags and home (text already here is kept as a draft)" />}
                >
                  <TextArea serif value={c.description} onChange={(v) => patch({ description: v })} placeholder="A half-elf sorceress with copper hair…" />
                </Field>
                <Field
                  label="Picture"
                  hint="What their portrait shows, in plain visual words. Empty: written from the description each time."
                  action={
                    <GenerateButton
                      disabled={!c.description.trim()}
                      title="Write the picture words from the description"
                      run={async () => {
                        const picture = await writeCharacterPicture(useStore.getState().settings, c);
                        if (picture) patch({ picture });
                      }}
                    />
                  }
                >
                  <TextArea minRows={1} value={c.picture ?? ""} onChange={(v) => patch({ picture: v || undefined })} placeholder="woman in her forties, stout, copper skin, grey-streaked black braid, brown hooded work cloak…" />
                </Field>
                <Field
                  label="Personality"
                  hint="How they think, talk and behave."
                  action={<GenerateButton run={write("personality")} disabled={!c.description.trim()} title="Write their personality from the description" />}
                >
                  <TextArea serif value={c.personality} onChange={(v) => patch({ personality: v })} placeholder="Sharp-tongued, curious, loyal once trust is earned…" />
                </Field>
                <Field
                  label="Relationship sensitivity"
                  hint="How much what others do changes how they feel about them. The DM judges each change; this multiplies it."
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.1}
                      className="w-48 accent-amber-500"
                      value={sensitivityOf(c)}
                      onChange={(e) => patch({ sensitivity: Number(e.target.value) })}
                    />
                    <span className="text-sm tabular-nums text-parchment">×{sensitivityOf(c).toFixed(1)}</span>
                    <span className="text-xs text-muted">{sensitivityWord(sensitivityOf(c))}</span>
                  </div>
                </Field>
                <Field
                  label="Greeting"
                  hint="Their opening message when a new adventure starts."
                  action={<GenerateButton run={write("greeting")} disabled={!c.description.trim()} title="Write a greeting from the description and personality" />}
                >
                  <TextArea serif value={c.greeting} onChange={(v) => patch({ greeting: v })} placeholder='*She looks up from her drink.* "You lost?"' />
                </Field>
                <Field label="Example dialogue" hint={`A few lines in their voice, e.g. ${c.name || "Name"}: "..." — this strongly shapes the model's tone.`}>
                  <TextArea serif minRows={2} value={c.exampleDialogue} onChange={(v) => patch({ exampleDialogue: v })} />
                </Field>
                <Field label="Tags" hint="Press comma or Enter after each one.">
                  <TagInput tags={c.tags} onChange={(tags) => patch({ tags })} suggestions={[]} placeholder="scholar, guard, suspicious…" />
                </Field>
              </Section>

              <Section title="Worlds">
                <HomesEditor homes={c.homes ?? []} onChange={(homes) => patch({ homes })} />
              </Section>
            </>
          )}
          {tab === "stats" && (
            <>
              <Section title="Stats">
                <div className="grid grid-cols-7 gap-3">
                  <Field label="Class" className="col-span-2">
                    <TextInput value={c.stats.className} onChange={(v) => patchStats({ className: v })} />
                  </Field>
                  <Field label="Level">
                    <NumberInput min={1} max={Math.max(c.stats.level, levelRules(rules).cap)} value={c.stats.level} onChange={(v) => patchStats({ level: v })} />
                  </Field>
                  <Field label={`XP (of ${xpToNext(c.stats.level, rules)})`}>
                    <NumberInput min={0} max={xpToNext(c.stats.level, rules) - 1} value={c.xp ?? 0} onChange={(v) => patch({ xp: v || undefined })} />
                  </Field>
                  <Field label="Armor class">
                    <NumberInput min={0} value={c.stats.armorClass} onChange={(v) => patchStats({ armorClass: v })} />
                  </Field>
                  <Field label="Coins" className="col-span-2">
                    <NumberInput min={0} value={c.coins ?? 0} onChange={(v) => patch({ coins: v || undefined })} />
                  </Field>
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <Birthday born={c.born} world={world} onChange={(born) => patch({ born })} />
                </div>
                <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(6, attributesOf(rules).length)}, minmax(0, 1fr))` }}>
                  {attributesOf(rules).map((a) => (
                    <div key={a.key} className="rounded-xl border border-white/5 bg-ink-950/50 p-2 text-center" title={[a.name, a.text].filter(Boolean).join(": ")}>
                      <div className="truncate text-[11px] font-semibold uppercase tracking-wider text-muted">{rules.attributes.length ? a.name : a.short}</div>
                      <input
                        type="number"
                        className="w-full bg-transparent text-center font-display text-2xl outline-none"
                        value={scoreIn(c.stats.abilities, a)}
                        min={1}
                        max={30}
                        onChange={(e) => setAbility(a.key, Number(e.target.value) || 0)}
                      />
                      <div className="text-xs text-ember">{fmtMod(abilityMod(scoreIn(c.stats.abilities, a)))}</div>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-muted/80">Bars and items apply to adventures right away. Current bar values (damage, spent mana), coins, XP, levels gained and what happened to items in a story stay with that adventure.</p>
              </Section>

              <Section
                title="Bars"
                action={<AddBarMenu existing={resources} world={rules.bars} onAdd={addResource} />}
              >
                {rules.bars.length > 0 && (
                  <p className="text-xs text-muted">
                    {world?.name} gives everyone {rules.bars.map((b) => b.name).join(", ")} (Rules tab). Add one here only to give {c.name || "them"} their own size of it.
                  </p>
                )}
                {resources.length === 0 && <Empty icon={<Gauge size={18} />} text="No bars. Nothing about this character is tracked." />}
                <AnimatePresence initial={false}>
                  {resources.map((r) => (
                    <motion.div
                      key={r.key}
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, height: 0 }}
                      className="flex items-center gap-3 rounded-xl border border-white/5 bg-ink-950/40 px-3 py-2"
                    >
                      <input
                        type="color"
                        value={r.color}
                        title="Bar color"
                        onChange={(e) => updateResource(r.key, { color: e.target.value })}
                        className="size-7 shrink-0 cursor-pointer rounded-md border-0 bg-transparent p-0"
                      />
                      <input className="field flex-1 font-semibold" value={r.name} onChange={(e) => updateResource(r.key, { name: e.target.value })} placeholder="Name" />
                      <label className="flex items-center gap-1.5 text-xs text-muted" title="Lowest the bar can go. Below 0 is allowed (e.g. Sanity).">
                        Min
                        <input
                          type="number"
                          className="field w-16 px-2 tabular-nums"
                          value={r.min ?? 0}
                          onChange={(e) => updateResource(r.key, { min: Math.min(Number(e.target.value) || 0, r.max - 1) })}
                        />
                      </label>
                      <label className="flex items-center gap-1.5 text-xs text-muted">
                        Max
                        <input
                          type="number"
                          className="field w-16 px-2 tabular-nums"
                          value={r.max}
                          onChange={(e) => updateResource(r.key, { max: Math.max((r.min ?? 0) + 1, Number(e.target.value) || 1) })}
                        />
                      </label>
                      <label className="flex items-center gap-1.5 text-xs text-muted" title="Where the bar sits when joining an adventure and after resting. Empty = full.">
                        Start
                        <input
                          type="number"
                          className="field w-16 px-2 tabular-nums"
                          placeholder="full"
                          value={r.start ?? ""}
                          onChange={(e) =>
                            updateResource(r.key, {
                              start: e.target.value === "" ? undefined : Math.max(r.min ?? 0, Math.min(r.max, Number(e.target.value) || 0)),
                            })
                          }
                        />
                      </label>
                      <div className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-ink-950" title="How the bar starts">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${r.max > (r.min ?? 0) ? Math.round(((barStart(r) - Math.min(r.min ?? 0, r.max)) / (r.max - Math.min(r.min ?? 0, r.max))) * 100) : 0}%`,
                            background: `linear-gradient(90deg, ${r.color}99, ${r.color})`,
                          }}
                        />
                      </div>
                      <span className="w-24 shrink-0 text-[11px] text-muted">
                        {r.key === HP ? "Damage & healing" : c.spells.some((s) => costsOf(s).some((x) => x.key === r.key)) ? "Pays for actions" : ""}
                      </span>
                      <button className="icon-btn" title="Remove bar" onClick={() => setResources(resources.filter((x) => x.key !== r.key))}>
                        <X size={14} />
                      </button>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </Section>
            </>
          )}
          {tab === "actions" && (
            <Section
              title="Actions"
              action={
                <div className="flex gap-1">
                  {learnable.length > 0 && (
                    <select
                      className="field w-52 py-1 text-sm"
                      value=""
                      title={`Actions of ${world?.name}`}
                      onChange={(e) => {
                        const a = learnable.find((x) => x.id === e.target.value);
                        if (!a) return;
                        const { everyone: _, ...spell } = a;
                        patch({ spells: [...c.spells, { ...spell, id: newId() }] });
                      }}
                    >
                      <option value="">From {world?.name}…</option>
                      {learnable.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <button className="btn-ghost" onClick={addAction}>
                    <Plus size={14} /> Add action
                  </button>
                </div>
              }
            >
              {c.spells.length === 0 && <Empty icon={<Swords size={18} />} text="No actions. Spells, techniques, prayers: anything with a cost or dice." />}
              <datalist id="action-groups">
                {[...new Set(["Spellbook", "Martial", "Prayers", "Techniques", ...c.spells.map((s) => s.group).filter(Boolean)])].map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
              <AnimatePresence initial={false}>
                {c.spells.map((s) => (
                  <motion.div key={s.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }} className="rounded-xl border border-white/5 bg-ink-950/40 p-3">
                    <div className="grid grid-cols-12 gap-2">
                      <input className="field col-span-3 font-semibold" value={s.name} onChange={(e) => updateSpell(s.id, { name: e.target.value })} placeholder="Name" />
                      <input className="field col-span-4" value={s.group ?? ""} onChange={(e) => updateSpell(s.id, { group: e.target.value || undefined })} placeholder="Group, e.g. Spellbook" list="action-groups" />
                      <DiceInput className="col-span-2" value={s.dice ?? ""} onChange={(v) => updateSpell(s.id, { dice: v || undefined })} />
                      <select className="field col-span-2" value={s.effect ?? "utility"} onChange={(e) => updateSpell(s.id, { effect: e.target.value as Spell["effect"] })}>
                        <option value="damage">Damage</option>
                        <option value="healing">Healing</option>
                        <option value="utility">Utility</option>
                      </select>
                      <button className="icon-btn col-span-1 self-center justify-self-end" title="Remove action" onClick={() => patch({ spells: c.spells.filter((x) => x.id !== s.id) })}>
                        <X size={14} />
                      </button>
                      <input className="field col-span-6" value={s.description} onChange={(e) => updateSpell(s.id, { description: e.target.value })} placeholder="What it does" />
                      <TypeSelect className="col-span-3" spell={s} rules={rules} onChange={(type) => updateSpell(s.id, { type })} />
                      <ResistSelect className="col-span-3" spell={s} rules={rules} onChange={(resist) => updateSpell(s.id, { resist })} />
                    </div>
                    <div className="mt-2 grid gap-2">
                      <div className="flex items-start gap-2" title="What it spends (−) or gives (+), and whose bar it is">
                        <span className="w-14 shrink-0 pt-2 text-xs text-muted">Bars</span>
                        <BarChanges of={s} value={barsOf(s)} options={barOptions(rules, resources)} start="-5" add={barsOf(s).length ? "Bar" : "Free: add a cost"} onChange={(bars) => updateSpell(s.id, withBars(bars))} />
                      </div>
                      <div className="flex items-center gap-2" title="How often it can be used, and how much of that each rest gives back">
                        <span className="w-14 shrink-0 text-xs text-muted">Uses</span>
                        <UsesInput value={s.uses} onChange={(uses) => updateSpell(s.id, { uses })} />
                      </div>
                      <div className="flex items-start gap-2" title="What it leaves on whoever it takes hold of">
                        <span className="w-14 shrink-0 pt-2 text-xs text-muted">Leaves</span>
                        <div className="min-w-0 flex-1">
                          <EffectUses action value={s.effects ?? []} rules={rules} name={s.name} onChange={(effects) => updateSpell(s.id, { effects: effects.length ? effects : undefined })} />
                        </div>
                      </div>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </Section>
          )}
          {tab === "inventory" && (
            <Section
              title="Inventory"
              action={
                <div className="flex gap-1">
                  <button
                    className="btn-ghost"
                    title="Write a new item for this character only"
                    onClick={() => patch({ inventory: [...c.inventory, { id: newId(), name: "New item", description: "", kind: "misc", quantity: 1 }] })}
                  >
                    <Plus size={14} /> New item
                  </button>
                  <button className="btn-ghost border border-ember/25 text-ember" title="Pick items from the Items catalog" onClick={() => setPickingItems(true)}>
                    <Package size={14} /> Add item
                  </button>
                </div>
              }
            >
              {c.inventory.length === 0 && <Empty icon={<Package size={18} />} text="Empty pockets." />}
              <ItemPickerDialog
                open={pickingItems}
                onClose={() => setPickingItems(false)}
                worldId={c.homes?.[0]?.worldId}
                have={Object.fromEntries(c.inventory.filter((i) => i.catalogId).map((i) => [i.catalogId!, i.quantity]))}
                onPick={(item) =>
                  // Another of something they already carry adds to it; otherwise a copy of the catalog item.
                  setC((x) => {
                    const same = x.inventory.find((i) => i.catalogId === item.id);
                    return same
                      ? { ...x, inventory: x.inventory.map((i) => (i === same ? { ...i, quantity: i.quantity + 1 } : i)) }
                      : { ...x, inventory: [...x.inventory, { id: newId(), quantity: 1, ...copyFields(item), equipped: item.kind === "armor" || undefined }] };
                  })
                }
              />
              <AnimatePresence initial={false}>
                {c.inventory.map((i) => (
                  <motion.div key={i.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }} className={`flex gap-3 rounded-xl border bg-ink-950/40 p-3 ${i.rarity ? rarityOf(i.rarity).border : "border-white/5"}`}>
                    {i.icon && <ItemIconBox icon={i.icon} size={76} />}
                    <div className="grid min-w-0 flex-1 grid-cols-12 gap-2">
                      <input className="field col-span-4 font-semibold" value={i.name} onChange={(e) => updateItem(i.id, { name: e.target.value })} placeholder="Name" />
                      <select className="field col-span-2 capitalize" value={i.kind} onChange={(e) => updateItem(i.id, { kind: e.target.value as ItemKind })}>
                        {ITEM_KINDS.map((k) => (
                          <option key={k} value={k}>
                            {k}
                          </option>
                        ))}
                      </select>
                      <label className="col-span-2 flex items-center gap-1.5">
                        <span className="text-xs text-muted">×</span>
                        <input type="number" min={0} className="field tabular-nums" value={i.quantity} onChange={(e) => updateItem(i.id, { quantity: Number(e.target.value) || 0 })} />
                      </label>
                      <DiceInput className="col-span-2" value={i.dice ?? ""} onChange={(v) => updateItem(i.id, { dice: v || undefined })} />
                      <label className="col-span-1 flex items-center justify-center gap-1 text-xs text-muted" title="Equipped">
                        <input type="checkbox" checked={!!i.equipped} onChange={(e) => updateItem(i.id, { equipped: e.target.checked })} className="accent-amber-500" /> Eq
                      </label>
                      <button className="icon-btn col-span-1 self-center justify-self-end" title="Remove item" onClick={() => patch({ inventory: c.inventory.filter((x) => x.id !== i.id) })}>
                        <X size={14} />
                      </button>
                      <SlotSelect className="col-span-3" item={i} rules={rules} onChange={(slot) => updateItem(i.id, { slot })} />
                      <input className="field col-span-4" value={i.effect ?? ""} onChange={(e) => updateItem(i.id, { effect: e.target.value || undefined })} placeholder='Effect, e.g. "Restores 10 mana", "+5 stamina" or "Restores HP"' />
                      <input className="field col-span-5" value={i.description} onChange={(e) => updateItem(i.id, { description: e.target.value })} placeholder="Description" />
                      <div className="col-span-12">
                        <button className="flex items-center gap-1 text-xs text-muted hover:text-parchment" onClick={() => setRulesOfItem(rulesOfItem === i.id ? null : i.id)}>
                          <ChevronDown size={12} className={rulesOfItem === i.id ? "rotate-180" : ""} /> By rule: {draftText({ bars: itemRules(i).bars ?? [], effects: itemRules(i).effects ?? [], tags: itemRules(i).tags ?? [], teaches: itemRules(i).teaches || undefined }, rules) || "nothing"}
                          {i.catalogId && !i.bars && !i.effects && !i.tags && !i.teaches && hasRules(itemRules(i)) ? " (from the catalog)" : ""}
                        </button>
                        {rulesOfItem === i.id && (
                          <div className="mt-2">
                            <ItemRules item={{ name: i.name, kind: i.kind, rarity: i.rarity, gauges: i.gauges ?? catalogOf(i)?.gauges, unrepairable: i.unrepairable ?? catalogOf(i)?.unrepairable, actions: i.actions ?? catalogOf(i)?.actions, lacks: i.lacks ?? catalogOf(i)?.lacks, droppable: i.droppable ?? catalogOf(i)?.droppable, ...itemRules(i) }} rules={rules} bars={resources} onChange={(p) => updateItem(i.id, i.catalogId ? Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ?? (k === "gauges" ? {} : k === "unrepairable" ? false : [])])) : p)} />
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
              <p className="text-xs text-muted/80">
                Consumables are used up; weapons roll attack + damage. What an item does by rule the game carries out itself; the written effect is for the story.
              </p>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}

export function DiceInput({ value, onChange, className = "" }: { value: string; onChange: (v: string) => void; className?: string }) {
  const invalid = value.trim() !== "" && !isDiceExpression(value);
  return (
    <input
      className={`field font-mono text-xs ${invalid ? "!border-blood/60" : ""} ${className}`}
      value={value}
      placeholder="Dice"
      title={invalid ? "Not a valid dice expression (e.g. 2d6+3)" : "Dice, e.g. 2d6+3"}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function Empty({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-dashed border-white/8 px-4 py-3 text-sm text-muted">
      {icon} {text}
    </div>
  );
}

/** "Add bar" menu: presets the character doesn't have yet, plus a custom bar. */
function AddBarMenu({ existing, world, onAdd }: { existing: Resource[]; world: BarRule[]; onAdd: (r: Resource) => void }) {
  const [open, setOpen] = useState(false);
  const theirs = world.map(({ key, name, max, min, start, color }): Resource => ({ key, name, max, min, start, color }));
  const available = [...theirs, ...RESOURCE_PRESETS.filter((p) => !world.some((b) => b.key === p.key))].filter((p) => !existing.some((r) => r.key === p.key));
  return (
    <div className="relative" onMouseLeave={() => setOpen(false)}>
      <button className="btn-ghost" onClick={() => setOpen((o) => !o)}>
        <Plus size={14} /> Add bar
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="absolute top-full right-0 z-20 mt-1 w-48 rounded-xl border border-white/8 bg-ink-850 p-1 shadow-2xl"
          >
            {available.map((p) => (
              <button
                key={p.key}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-white/5"
                onClick={() => {
                  onAdd({ ...p });
                  setOpen(false);
                }}
              >
                <span className="size-2.5 rounded-full" style={{ background: p.color }} /> {p.name}
              </button>
            ))}
            <button
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-muted hover:bg-white/5 hover:text-parchment"
              onClick={() => {
                onAdd({ key: toKey("custom"), name: "Custom", max: 10, color: "#f59e0b" });
                setOpen(false);
              }}
            >
              <Plus size={12} /> Custom bar
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Worlds this character lives in (pills, added by search) and, per world, the
 * places they're often found. Being listed makes them part of that world's cast.
 */
function HomesEditor({ homes, onChange }: { homes: Home[]; onChange: (h: Home[]) => void }) {
  const worlds = useStore((s) => s.worlds);
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const q = query.trim().toLowerCase();
  const matches = Object.values(worlds)
    .filter((w) => !homes.some((h) => h.worldId === w.id) && (!q || w.name.toLowerCase().includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name));

  const setHome = (worldId: string, locationIds: string[]) => onChange(homes.map((h) => (h.worldId === worldId ? { ...h, locationIds } : h)));

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
        <input
          className="field pl-8"
          placeholder={homes.length ? "Add another world…" : "Search worlds to make this character part of one…"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && matches[0]) {
              onChange([...homes, { worldId: matches[0].id, locationIds: [] }]);
              setQuery("");
            }
          }}
        />
        <AnimatePresence>
          {focused && matches.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className="absolute top-full right-0 left-0 z-20 mt-1 max-h-56 overflow-y-auto rounded-xl border border-white/8 bg-ink-850 p-1 shadow-2xl"
            >
              {matches.map((w) => (
                <button
                  key={w.id}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-white/5"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange([...homes, { worldId: w.id, locationIds: [] }]);
                    setQuery("");
                  }}
                >
                  <Globe2 size={13} className="text-arcane" /> {w.name}
                  <span className="ml-auto text-[11px] text-muted">{w.locations.length} places</span>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {homes.length === 0 && <p className="text-xs text-muted">Not part of any world yet. The DM can only bring characters into scenes in worlds they belong to.</p>}

      <div className="space-y-2">
        {homes.map((h) => {
          const w = worlds[h.worldId];
          if (!w) return null;
          const free = w.locations.filter((l) => !h.locationIds.includes(l.id));
          return (
            <div key={h.worldId} className="rounded-xl border border-white/5 bg-ink-950/40 p-3">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-arcane/30 bg-arcane/10 px-2.5 py-1 text-sm text-violet-100">
                  <Globe2 size={13} /> {w.name}
                </span>
                <span className="text-[11px] text-muted">often found at</span>
                <button className="icon-btn ml-auto" title={`Remove from ${w.name}`} onClick={() => onChange(homes.filter((x) => x.worldId !== h.worldId))}>
                  <X size={14} />
                </button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {h.locationIds.map((id) => {
                  const l = w.locations.find((x) => x.id === id);
                  if (!l) return null;
                  return (
                    <span key={id} className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-500/10 py-0.5 pr-1 pl-2 text-xs text-emerald-100">
                      <MapPin size={11} /> {l.name}
                      <button
                        className="rounded-full p-0.5 opacity-60 hover:bg-white/10 hover:opacity-100"
                        title="Remove"
                        onClick={() => setHome(h.worldId, h.locationIds.filter((x) => x !== id))}
                      >
                        <X size={10} />
                      </button>
                    </span>
                  );
                })}
                {h.locationIds.length === 0 && <span className="text-xs text-muted">Anywhere</span>}
                {free.length > 0 && (
                  <select
                    className="rounded-full border border-dashed border-white/15 bg-transparent px-2 py-0.5 text-xs text-muted outline-none hover:border-white/30"
                    value=""
                    onChange={(e) => e.target.value && setHome(h.worldId, [...h.locationIds, e.target.value])}
                  >
                    <option value="">+ Add place</option>
                    {free.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
