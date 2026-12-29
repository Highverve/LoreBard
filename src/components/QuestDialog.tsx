import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Coins, Link2, Package, Plus, ScrollText, Star, Trash2, X } from "lucide-react";
import { xpRules } from "../lib/levels";
import type { ID, Location, Quest, QuestStep, QuestTier, StepKind } from "../types";
import { playedCharacters, useStore } from "../store";
import { Modal } from "./PortraitGrid";
import { ConfirmButton, DeleteIcon, Field, GenerateButton, TextArea } from "./form";
import { writeQuestField, writeQuestStep, type QuestField, type QuestNamesLookup } from "../lib/fieldgen";
import { ItemPickerDialog } from "./ItemPickerDialog";
import { ItemIconBox } from "./ItemDialog";
import { QUEST_TIERS, STEP_KINDS, blankStep, chainOrder, possiblePrerequisites, stepKind, tierInfo } from "../lib/quests";
import { questMaterials, replaceQuestIdea, rewardsTaken, writeQuest } from "../lib/questgen";
import { worldCast } from "../lib/scene";
import { itemsForWorld, rarityOf } from "../lib/items";
import { monstersForWorld } from "../lib/monsters";

/** A world's places as a nested list: parents first, children indented under them. */
export function placeOptions(locations: Location[]): { id: ID; label: string }[] {
  const out: { id: ID; label: string }[] = [];
  const walk = (parent: ID | undefined, depth: number) => {
    for (const l of locations.filter((x) => (x.parentId ?? undefined) === parent && (parent || !locations.some((p) => p.id === x.parentId))).sort((a, b) => a.name.localeCompare(b.name))) {
      out.push({ id: l.id, label: `${"\u00a0\u00a0\u00a0".repeat(depth)}${l.name}` });
      walk(l.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return out;
}

/** Create or edit a quest. */
export function QuestDialog({ quest, onClose }: { quest: Quest | null; onClose: () => void }) {
  return <Modal open={!!quest} onClose={onClose} width="max-w-3xl">{quest && <Editor key={quest.id} original={quest} onClose={onClose} />}</Modal>;
}

function Editor({ original, onClose }: { original: Quest; onClose: () => void }) {
  const worlds = useStore((s) => s.worlds);
  const characters = useStore((s) => s.characters);
  const items = useStore((s) => s.items);
  const monsters = useStore((s) => s.monsters);
  const quests = useStore((s) => s.quests);
  const saveQuest = useStore((s) => s.saveQuest);
  const deleteQuest = useStore((s) => s.deleteQuest);
  const [d, setD] = useState<Quest>(original);
  const [pickingReward, setPickingReward] = useState(false);
  const patch = (p: Partial<Quest>) => setD((x) => ({ ...x, ...p }));
  const isNew = !quests[original.id];
  useEffect(() => setD(original), [original]);

  const world = worlds[d.worldId];
  const places = useMemo(() => placeOptions(world?.locations ?? []), [world]);
  const cast = useMemo(() => worldCast(characters, d.worldId).sort((a, b) => a.name.localeCompare(b.name)), [characters, d.worldId]);
  const catalog = useMemo(() => itemsForWorld(Object.values(items), d.worldId).sort((a, b) => a.name.localeCompare(b.name)), [items, d.worldId]);
  const bestiary = useMemo(() => monstersForWorld(Object.values(monsters), d.worldId).sort((a, b) => a.name.localeCompare(b.name)), [monsters, d.worldId]);
  const allQuests = useMemo(() => ({ ...quests, [d.id]: d }), [quests, d]);
  const canRequire = useMemo(() => possiblePrerequisites(allQuests, d).filter((q) => !d.requires.includes(q.id)), [allQuests, d]);
  const arcs = useMemo(() => [...new Set(Object.values(quests).filter((q) => q.worldId === d.worldId && q.arc).map((q) => q.arc!))].sort(), [quests, d.worldId]);
  const t = tierInfo(d.tier);
  const usual = xpRules(world?.rules);
  const names: QuestNamesLookup = {
    place: (id) => world?.locations.find((l) => l.id === id)?.name,
    person: (id) => (id ? characters[id] : undefined),
    item: (id) => (id ? items[id]?.name : undefined),
    creature: (id) => (id ? monsters[id]?.name : undefined),
  };
  const write = (field: QuestField) => async () => {
    const text = await writeQuestField(useStore.getState().settings, d, field, world, names);
    if (text) setD((x) => ({ ...x, [field]: text }));
  };
  const writeStep = (i: number) => async () => {
    const id = d.steps[i].id;
    const r = await writeQuestStep(useStore.getState().settings, d, i, world, names);
    setD((x) => ({ ...x, steps: x.steps.map((s) => (s.id === id ? { ...s, ...r } : s)) }));
  };
  /**
   * The whole quest written again (title, hook, giver, place, steps, notes,
   * reward) as a new quest of the same tier; in a quest line, a new version of
   * this part that fits between the parts around it. Shown here to save or cancel.
   */
  const rewrite = async () => {
    if (!world) return;
    const s = useStore.getState();
    const players = playedCharacters(s);
    const m = questMaterials(world, Object.values(s.characters).filter((c) => !players.has(c.id)), itemsForWorld(Object.values(s.items), world.id), monstersForWorld(Object.values(s.monsters), world.id));
    const arc = d.arc?.trim();
    const parts = arc ? chainOrder(Object.values({ ...s.quests, [d.id]: d }).filter((q) => q.worldId === d.worldId && q.arc?.trim() === arc)) : [];
    const index = parts.findIndex((q) => q.id === d.id);
    const idea = await replaceQuestIdea({
      settings: s.settings,
      materials: m,
      direction: "",
      old: d,
      line: index >= 0 && parts.length > 1 ? { arc, parts, index } : undefined,
      existingTitles: Object.values(s.quests).filter((q) => q.worldId === d.worldId && q.id !== d.id).map((q) => q.title),
    });
    if (!idea) throw new Error("No quest came back");
    const body = await writeQuest(s.settings, idea, m, { before: index > 0 ? parts.slice(0, index) : [], after: index >= 0 ? parts.slice(index + 1) : [], takenRewards: rewardsTaken(s.quests, d.worldId, d.id) });
    setD((x) => ({ ...x, ...idea, notes: body.notes, steps: body.steps.length ? body.steps : x.steps, reward: body.reward }));
  };
  const hasSomething = !!(d.title.trim() || d.hook.trim() || d.giverId || d.steps.some((s) => s.goal.trim()));

  const setStep = (id: ID, p: Partial<QuestStep>) => patch({ steps: d.steps.map((s) => (s.id === id ? { ...s, ...p } : s)) });
  const moveStep = (i: number, by: number) => {
    const steps = [...d.steps];
    const [s] = steps.splice(i, 1);
    steps.splice(i + by, 0, s);
    patch({ steps });
  };
  const setTier = (tier: QuestTier) => {
    // Errands stand alone; a new quest's reward follows its tier until it's changed by hand.
    const fresh = isNew && d.reward.coins === t.coins && d.reward.xp === usual[d.tier];
    const p: Partial<Quest> = { tier };
    if (tier === "errand") p.requires = [];
    if (fresh) p.reward = { ...d.reward, coins: tierInfo(tier).coins, xp: usual[tier] };
    patch(p);
  };
  const setGiver = (giverId?: ID) => {
    // The quest starts where the giver usually is, unless a place is already set.
    const home = giverId ? characters[giverId]?.homes?.find((h) => h.worldId === d.worldId)?.locationIds[0] : undefined;
    patch(home && !d.locationId ? { giverId, locationId: home } : { giverId });
  };
  const save = () => {
    saveQuest({ ...d, title: d.title.trim() || "Untitled quest", steps: d.steps.filter((s) => s.goal.trim() || s === d.steps[0]) });
    onClose();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-white/5 px-5 py-3">
        <ScrollText size={18} className={t.text} />
        <h2 className="font-display text-xl text-parchment">{isNew ? "Create a quest" : "Edit quest"}</h2>
        <button className="icon-btn ml-auto" onClick={onClose}>
          <X size={16} />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        <div className="grid grid-cols-6 gap-2">
          <Field label="Title" className="col-span-3" action={<GenerateButton run={write("title")} disabled={!hasSomething} title="Write a title from the hook, giver and steps" />}>
            <input className="field font-semibold" autoFocus={isNew} value={d.title} placeholder="The Forged Seal" onChange={(e) => patch({ title: e.target.value })} />
          </Field>
          <Field label="Tier">
            <select className={`field ${t.text}`} value={d.tier} onChange={(e) => setTier(e.target.value as QuestTier)}>
              {QUEST_TIERS.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="World" className="col-span-2">
            <select className="field" value={d.worldId} onChange={(e) => patch({ worldId: e.target.value, giverId: undefined, locationId: undefined, requires: [], arc: undefined })}>
              {Object.values(worlds)
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
            </select>
          </Field>
        </div>
        <p className="-mt-2 text-xs text-muted">{t.about}</p>

        <div className="grid grid-cols-2 gap-2">
          <Field label="Given by" hint="Someone who lives in this world. Empty: it's found, not given.">
            <select className="field" value={d.giverId ?? ""} onChange={(e) => setGiver(e.target.value || undefined)}>
              <option value="">No one</option>
              {cast.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.stats.className})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Starts at">
            <PlaceSelect value={d.locationId} places={places} onChange={(locationId) => patch({ locationId })} empty="Anywhere" />
          </Field>
        </div>

        <Field
          label="Hook"
          hint="What the giver asks and why it matters, as the player first hears it."
          action={<GenerateButton run={write("hook")} disabled={!hasSomething} title="Write the hook from the title, giver, place and steps (text already here is kept as a draft)" />}
        >
          <TextArea serif minRows={2} value={d.hook} onChange={(hook) => patch({ hook })} placeholder="The guild's seal turned up on a forged contract. Mira wants to know who made it, quietly." />
        </Field>
        <Field
          label="Notes for the DM"
          hint="What's really going on: secrets, a twist, how it can fail softly, and what would make it fail outright. Players don't see this."
          action={<GenerateButton run={write("notes")} disabled={!hasSomething} title="Write the DM's notes from the title, hook and steps" />}
        >
          <TextArea minRows={2} value={d.notes} onChange={(notes) => patch({ notes })} placeholder="The forger is Mira's own clerk…" />
        </Field>

        <Field label={`Steps (${d.steps.length})`} hint="In order. Each step is a goal: any way the story finds to reach it counts. List known ways through when there's more than one.">
          <div className="space-y-2">
            {d.steps.map((s, i) => {
              const k = stepKind(s.kind);
              return (
                <div key={s.id} className="rounded-xl border border-white/6 bg-ink-950/40 p-2.5">
                  <div className="flex items-center gap-1.5">
                    <span className="w-5 shrink-0 text-center text-xs text-muted tabular-nums">{i + 1}</span>
                    <select className="field w-36 shrink-0 py-1.5 text-sm" value={s.kind} onChange={(e) => setStep(s.id, { kind: e.target.value as StepKind })}>
                      {STEP_KINDS.map((x) => (
                        <option key={x.key} value={x.key}>
                          {x.label}
                        </option>
                      ))}
                    </select>
                    <input className="field py-1.5 text-sm" value={s.goal} placeholder="Get into the Vault" onChange={(e) => setStep(s.id, { goal: e.target.value })} />
                    <button
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${s.bonus ? "bg-amber-300/15 text-amber-200" : "text-muted hover:text-parchment"}`}
                      title={s.bonus ? "Hidden until it's come across, and never needed. Click to make it a normal step" : "Make this a hidden bonus step"}
                      disabled={!s.bonus && d.steps.filter((x) => !x.bonus).length === 1}
                      onClick={() => setStep(s.id, { bonus: s.bonus ? undefined : true })}
                    >
                      Bonus
                    </button>
                    <GenerateButton label="" run={writeStep(i)} disabled={!hasSomething} title="Write this step's goal and ways through, following the steps before it" />
                    <button className="icon-btn shrink-0" title="Move up" disabled={i === 0} onClick={() => moveStep(i, -1)}>
                      <ArrowUp size={13} />
                    </button>
                    <button className="icon-btn shrink-0" title="Move down" disabled={i === d.steps.length - 1} onClick={() => moveStep(i, 1)}>
                      <ArrowDown size={13} />
                    </button>
                    <DeleteIcon
                      className="icon-btn shrink-0"
                      size={13}
                      title="Remove step"
                      confirmTitle="Click again to remove this step"
                      disabled={!s.bonus && d.steps.filter((x) => !x.bonus).length === 1}
                      onConfirm={() => patch({ steps: d.steps.filter((x) => x.id !== s.id) })}
                    />
                  </div>
                  <div className="mt-1.5 ml-6.5 grid grid-cols-2 gap-1.5">
                    {k.needs.includes("location") && <PlaceSelect value={s.locationId} places={places} onChange={(locationId) => setStep(s.id, { locationId })} empty="Place: any" small />}
                    {k.needs.includes("character") && (
                      <select className="field py-1 text-xs" value={s.characterId ?? ""} onChange={(e) => setStep(s.id, { characterId: e.target.value || undefined })}>
                        <option value="">Person: none</option>
                        {cast.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {k.needs.includes("item") && (
                      <select className="field py-1 text-xs" value={s.itemId ?? ""} onChange={(e) => setStep(s.id, { itemId: e.target.value || undefined })}>
                        <option value="">Item: something new (in the goal)</option>
                        {catalog.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {k.needs.includes("monster") && (
                      <select className="field py-1 text-xs" value={s.monsterId ?? ""} onChange={(e) => setStep(s.id, { monsterId: e.target.value || undefined })}>
                        <option value="">Creature: someone else (in the goal)</option>
                        {bestiary.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      className="field col-span-2 py-1 text-xs"
                      value={s.approaches.join("; ")}
                      placeholder="Ways through, separated by ; (bribe the guard; the sewers; an invisibility spell)"
                      onChange={(e) => setStep(s.id, { approaches: e.target.value.split(";").map((a) => a.trimStart()).filter((a, j, all) => a || j === all.length - 1) })}
                      onBlur={() => setStep(s.id, { approaches: s.approaches.map((a) => a.trim()).filter(Boolean) })}
                    />
                  </div>
                </div>
              );
            })}
            <button className="btn-ghost" onClick={() => patch({ steps: [...d.steps, blankStep()] })}>
              <Plus size={14} /> Add step
            </button>
          </div>
        </Field>

        <Field label="Reward" hint={`${t.label}s usually give about ${t.coins} coins and ${usual[d.tier]} XP. XP is per level: everyone in the group gets it times their level, so it's about the same share of a level at any level. How much a level takes is under Rules > Levels.`}>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-sm text-yellow-200/90">
              <Coins size={14} />
              <input type="number" min={0} className="field w-24 py-1.5 tabular-nums" value={d.reward.coins} onChange={(e) => patch({ reward: { ...d.reward, coins: Math.max(0, Number(e.target.value) || 0) } })} />
            </label>
            <label className="flex items-center gap-1.5 text-sm text-amber-200/90">
              <Star size={14} />
              <input type="number" min={0} className="field w-24 py-1.5 tabular-nums" value={d.reward.xp} onChange={(e) => patch({ reward: { ...d.reward, xp: Math.max(0, Number(e.target.value) || 0) } })} />
              XP per level
            </label>
            {d.reward.itemIds.map((id, i) => {
              const it = items[id];
              return (
                <span key={`${id}-${i}`} className={`flex items-center gap-1.5 rounded-lg border py-0.5 pr-1 pl-0.5 text-xs ${it ? rarityOf(it.rarity).border : "border-white/10"}`}>
                  <ItemIconBox icon={it?.icon} size={22} />
                  <span className={it ? rarityOf(it.rarity).text : "text-muted"}>{it?.name ?? "Deleted item"}</span>
                  <button className="icon-btn p-0.5" title="Remove" onClick={() => patch({ reward: { ...d.reward, itemIds: d.reward.itemIds.filter((_, j) => j !== i) } })}>
                    <X size={11} />
                  </button>
                </span>
              );
            })}
            <button className="btn-ghost py-1 text-xs" onClick={() => setPickingReward(true)}>
              <Package size={13} /> Add item
            </button>
          </div>
        </Field>

        <Field label="Quest line" hint={d.tier === "errand" ? "Errands stand alone." : "Quests that must be finished before this one is offered, and the quest line it belongs to (optional)."}>
          {d.tier !== "errand" && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {d.requires.map((id) => (
                  <span key={id} className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${tierInfo(quests[id]?.tier).border} ${tierInfo(quests[id]?.tier).text}`}>
                    After: {quests[id]?.title ?? "a deleted quest"}
                    <button className="icon-btn p-0" title="Remove" onClick={() => patch({ requires: d.requires.filter((r) => r !== id) })}>
                      <X size={11} />
                    </button>
                  </span>
                ))}
                {canRequire.length > 0 && (
                  <select className="field w-auto py-1 text-xs" value="" onChange={(e) => e.target.value && patch({ requires: [...d.requires, e.target.value] })}>
                    <option value="">+ Must finish first…</option>
                    {canRequire
                      .sort((a, b) => a.title.localeCompare(b.title))
                      .map((q) => (
                        <option key={q.id} value={q.id}>
                          {q.title} ({tierInfo(q.tier).label})
                        </option>
                      ))}
                  </select>
                )}
                {!d.requires.length && !canRequire.length && <span className="text-xs text-muted">No other main or side quests in this world yet.</span>}
              </div>
              <label className="flex items-center gap-2">
                <Link2 size={13} className="shrink-0 text-muted" />
                <input className="field py-1.5 text-sm" list="quest-arcs" value={d.arc ?? ""} placeholder="Quest line name, e.g. The Ember Accord" onChange={(e) => patch({ arc: e.target.value || undefined })} />
                <datalist id="quest-arcs">
                  {arcs.map((a) => (
                    <option key={a} value={a} />
                  ))}
                </datalist>
              </label>
            </div>
          )}
        </Field>
      </div>

      <footer className="flex items-center gap-2 border-t border-white/5 px-5 py-3">
        {!isNew && (
          <ConfirmButton
            confirmLabel="Click again to delete this quest"
            onConfirm={() => {
              deleteQuest(d.id);
              onClose();
            }}
          >
            <Trash2 size={14} /> Delete
          </ConfirmButton>
        )}
        <div className="ml-auto flex items-center gap-2">
          <GenerateButton
            run={rewrite}
            disabled={!world}
            label={d.arc ? "Write this part again" : "Write it again"}
            title={d.arc ? "A new version of this part of the quest line, fitting the parts before and after it: title, hook, giver, steps, notes and reward. Save to keep it." : "A new quest of this tier in place of this one: title, hook, giver, steps, notes and reward. Save to keep it."}
          />
          <button className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" disabled={!d.title.trim()} onClick={save}>
            Save
          </button>
        </div>
      </footer>

      <ItemPickerDialog
        open={pickingReward}
        onClose={() => setPickingReward(false)}
        worldId={d.worldId}
        have={d.reward.itemIds.reduce<Record<ID, number>>((m, id) => ({ ...m, [id]: (m[id] ?? 0) + 1 }), {})}
        onPick={(item) => setD((x) => ({ ...x, reward: { ...x.reward, itemIds: [...x.reward.itemIds, item.id] } }))}
      />
    </div>
  );
}

function PlaceSelect({ value, places, onChange, empty, small }: { value?: ID; places: { id: ID; label: string }[]; onChange: (id?: ID) => void; empty: string; small?: boolean }) {
  return (
    <select className={`field ${small ? "py-1 text-xs" : ""}`} value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">{empty}</option>
      {places.map((p) => (
        <option key={p.id} value={p.id}>
          {p.label}
        </option>
      ))}
    </select>
  );
}
