/**
 * The world generator's later pages: creatures, quests and pictures. Their
 * state lives in the wizard (so Back and Next keep it); these only show it.
 */
import { loreOf } from "../lib/lore";
import { Check, Image, MapPin, ScrollText, Skull, Sparkles, User, Wand2 } from "lucide-react";
import type { ID, QuestTier, Threat, World } from "../types";
import { useStore } from "../store";
import { MONSTER_TYPES, THREATS, monsterAvoid, monsterPrompt, monstersForWorld, threatOf } from "../lib/monsters";
import { QUEST_LENGTHS, QUEST_REACHES, QUEST_TIERS, tierInfo, type QuestLength, type QuestReach } from "../lib/quests";
import { iconPrompt, itemsForWorld } from "../lib/items";
import { characterLooks, drawCharacterPortrait, drawLocation, drawWorld, locationLooks, worldLooks } from "../lib/imagegen";
import { generateImage, holdGpu } from "../lib/comfy";
import { deleteImage, saveImage, useImage } from "../lib/images";
import type { MonsterIdea } from "../lib/generate";
import type { QuestIdea } from "../lib/questgen";
import { Field, TextArea } from "./form";
import { CardButtons, Chips, Count, Empty, FoldSection, RunDetail, Split, Tick } from "./wizardParts";
import { batchEstimate, duration, left, pictureEstimate, runSpeed, tally, timedPicture, usePictureEstimate, useBatchEstimate, useEstimate, type PictureTimeKind } from "../lib/pace";
import { AT_ONCE, inParallel } from "../lib/pool";

const placeNameIn = (world: World, id?: ID) => world.locations.find((l) => l.id === id)?.name;

// ---------------------------------------------------------------------------
// Creatures
// ---------------------------------------------------------------------------

export interface CreatureOptions {
  count: number;
  threats: Threat[];
  types: string[];
  direction: string;
}
export const blankCreatureOpts = (): CreatureOptions => ({ count: 8, threats: ["harmless", "minion", "standard", "elite", "boss"], types: [], direction: "" });
export type WizCreature = MonsterIdea & { key: string; keep: boolean };

/** The options as one request for the idea writer. */
export function creatureDirection(o: CreatureOptions, world: World) {
  // Picked threats and kinds go to the writer as fixed choices; the wish typed in comes first.
  const lands = world.locations.filter((l) => !l.parentId).map((l) => l.name);
  return [
    o.direction.trim(),
    lands.length ? `${o.direction.trim() ? "Otherwise, c" : "C"}reatures of these lands, wild and otherwise: ${lands.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function CreaturesPage(p: {
  world: World;
  opts: CreatureOptions;
  setOpts: (o: CreatureOptions) => void;
  ideas: WizCreature[];
  setIdeas: (fn: (l: WizCreature[]) => WizCreature[]) => void;
  written: string[];
  running: string | null;
  onGenerate: () => void;
  onRedo: (c: WizCreature) => void;
}) {
  const { opts, ideas } = p;
  const set = (patch: Partial<CreatureOptions>) => p.setOpts({ ...opts, ...patch });
  const busy = !!p.running;
  const edit = (key: string, patch: Partial<WizCreature>) => p.setIdeas((l) => l.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const labelOf = new Map(THREATS.map((t) => [t.label, t.key]));
  const kept = ideas.filter((i) => i.keep).length;
  const ideaSecs = useEstimate([["creatureIdea", opts.count]]);
  const eachSecs = useEstimate([["creature", 1]]);
  const writeSecs = useBatchEstimate("creature", kept);
  return (
    <Split
      left={
        <>
          <Count label="How many" value={opts.count} onChange={(n) => set({ count: n })} max={30} />
          <Field label="Threats" hint="Harmless ones are animals and critters that flee rather than fight.">
            <Chips options={THREATS.map((t) => t.label)} value={opts.threats.map((t) => threatOf(t).label)} onChange={(v) => set({ threats: v.map((l) => labelOf.get(l)).filter(Boolean) as Threat[] })} />
          </Field>
          <Field label="Kinds" hint="None picked: whatever fits the world.">
            <Chips options={MONSTER_TYPES} value={opts.types} onChange={(v) => set({ types: v })} placeholder="sea beasts…" />
          </Field>
          <Field label="Anything else">
            <TextArea value={opts.direction} onChange={(v) => set({ direction: v })} minRows={2} placeholder="e.g. what the Unlight makes of the drowned…" />
          </Field>
          <p className="text-xs text-muted">Ideas first: {duration(ideaSecs)}. Their stat blocks are written when you save: {duration(eachSecs)} each.</p>
          <RunDetail running={p.running} />
          <button className="btn-primary w-full justify-center" disabled={busy} onClick={p.onGenerate}>
            <Wand2 size={14} /> {ideas.length ? "Generate more" : "Generate ideas"}
          </button>
        </>
      }
      right={
        ideas.length === 0 && !busy ? (
          <Empty icon={<Skull size={28} className="text-rose-300" />}>
            {p.written.length ? <>Saved: {p.written.join(", ")}. Generate more, or go on.</> : <>Creatures for {p.world.name}'s bestiary, from its lands and lore. Untick, rename or replace ideas, then save to write their stat blocks.</>}
          </Empty>
        ) : (
          <div className="space-y-1.5">
            {p.written.length > 0 && <p className="text-xs text-emerald-300">Saved: {p.written.join(", ")}</p>}
            {THREATS.filter((t) => ideas.some((i) => threatOf(i.threat).key === t.key)).map((tier) => {
              const here = ideas.filter((i) => threatOf(i.threat).key === tier.key);
              return (
            <FoldSection key={tier.key} title={tier.label} count={here.length} kept={here.filter((i) => i.keep).length}>
            <div className="grid grid-cols-2 gap-1.5">
              {here.map((i) => {
                const t = threatOf(i.threat);
                return (
                  <div key={i.key} className={`group flex items-start gap-2.5 rounded-xl border p-2.5 transition ${i.keep ? `${t.border} bg-ink-950/40` : "border-white/5 opacity-45"}`}>
                    <Tick on={i.keep} onClick={() => edit(i.key, { keep: !i.keep })} />
                    <div className="min-w-0 flex-1">
                      <input className="w-full bg-transparent text-sm font-semibold text-parchment outline-none" value={i.name} onChange={(e) => edit(i.key, { name: e.target.value })} />
                      <div className="flex gap-2 text-[11px] text-muted">
                        <span className={t.text}>{t.label}</span>
                        <span>{i.type}</span>
                      </div>
                      <p className="mt-0.5 font-serif text-[13px] leading-snug text-parchment/70">{i.description}</p>
                    </div>
                    <CardButtons name={i.name} busy={busy} onRedo={() => p.onRedo(i)} onDelete={() => p.setIdeas((l) => l.filter((x) => x.key !== i.key))} />
                  </div>
                );
              })}
            </div>
            </FoldSection>
              );
            })}
            {!busy && kept > 0 && <p className="pt-1 text-xs text-muted">Saving writes {kept} stat block{kept === 1 ? "" : "s"}: {duration(writeSecs)}. Stop keeps the ones already written.</p>}
          </div>
        )
      }
    />
  );
}

// ---------------------------------------------------------------------------
// Quests
// ---------------------------------------------------------------------------

export interface QuestOptions {
  count: number;
  tier: QuestTier | "";
  line: boolean;
  length: QuestLength | "";
  reach: QuestReach;
  direction: string;
}
export const blankQuestOpts = (): QuestOptions => ({ count: 4, tier: "", line: false, length: "", reach: "region", direction: "" });
/** A quest idea; parts of one quest line share `line` (a key) and its name, `arc`. */
export type WizQuest = QuestIdea & {
  key: string;
  keep: boolean;
  line?: string;
  arc?: string;
  /** The reach and length it was made with, used when it's written out. */
  reach?: QuestReach;
  length?: QuestLength;
};

export function QuestsPage(p: {
  world: World;
  opts: QuestOptions;
  setOpts: (o: QuestOptions) => void;
  ideas: WizQuest[];
  setIdeas: (fn: (l: WizQuest[]) => WizQuest[]) => void;
  /** How many parts of a quest line are saved already (to number the rest). */
  savedParts: (line: string) => number;
  written: string[];
  running: string | null;
  onGenerate: () => void;
  onRedo: (q: WizQuest) => void;
}) {
  const { opts, ideas, world } = p;
  // Each quest line, in the order made, then the other quests by tier.
  const sections = (() => {
    const out: { key: string; title: string; line: boolean; list: WizQuest[] }[] = [];
    for (const q of ideas) {
      if (!q.line || out.some((s) => s.key === q.line)) continue;
      out.push({ key: q.line, title: `Quest line: ${q.arc || "untitled"}`, line: true, list: ideas.filter((x) => x.line === q.line) });
    }
    // Side quests and errands also by reach ("Side quests: Local"); main quests are few enough to keep together.
    for (const t of QUEST_TIERS) {
      const loose = ideas.filter((x) => !x.line && x.tier === t.key);
      if (t.key === "main") {
        if (loose.length) out.push({ key: t.key, title: `${t.label}s`, line: false, list: loose });
        continue;
      }
      for (const r of [...QUEST_REACHES.map((x) => x.key), undefined]) {
        const list = loose.filter((x) => x.reach === r);
        const label = QUEST_REACHES.find((x) => x.key === r)?.label;
        if (list.length) out.push({ key: `${t.key}-${r ?? "any"}`, title: label ? `${t.label}s: ${label}` : `${t.label}s`, line: false, list });
      }
    }
    return out;
  })();
  const set = (patch: Partial<QuestOptions>) => p.setOpts({ ...opts, ...patch });
  const busy = !!p.running;
  const edit = (key: string, patch: Partial<WizQuest>) => p.setIdeas((l) => l.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const people = useStore((s) => s.characters);
  const kept = ideas.filter((i) => i.keep).length;
  const ideaSecs = useEstimate([["questIdea", opts.count]]);
  const eachSecs = useEstimate([["quest", 1]]);
  // All go several at a time, but a quest line's parts one after another: the longest line can take longer than the rest.
  const longest = Math.max(0, ...[...new Set(ideas.map((q) => q.line).filter(Boolean))].map((l) => ideas.filter((q) => q.line === l && q.keep).length));
  const batchSecs = useBatchEstimate("quest", kept);
  const writeSecs = Math.max(batchSecs, eachSecs * longest);
  return (
    <Split
      left={
        <>
          <Count label="How many" value={opts.count} onChange={(n) => set({ count: n })} max={10} />
          <Field label="Kind">
            <select className="field" value={opts.tier} onChange={(e) => set({ tier: e.target.value as QuestTier | "" })}>
              <option value="">A mix</option>
              {QUEST_TIERS.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <label className="flex items-center gap-2 text-xs text-parchment">
            <input type="checkbox" className="accent-amber-500" checked={opts.line} onChange={(e) => set({ line: e.target.checked })} />
            Next run makes a quest line: parts of one story, each waiting for the one before
          </label>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Length">
              <select className="field" value={opts.length} onChange={(e) => set({ length: e.target.value as QuestLength | "" })}>
                <option value="">Usual</option>
                {QUEST_LENGTHS.map((l) => (
                  <option key={l.key} value={l.key}>
                    {l.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Reach">
              <select className="field" value={opts.reach} title={QUEST_REACHES.find((r) => r.key === opts.reach)?.about} onChange={(e) => set({ reach: e.target.value as QuestReach })}>
                {QUEST_REACHES.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="About">
            <TextArea value={opts.direction} onChange={(v) => set({ direction: v })} minRows={2} placeholder="e.g. the failing lighthouses, a feud between oil houses…" />
          </Field>
          <p className="text-xs text-muted">Built from the world's places, people, items and creatures. Ideas first: {duration(ideaSecs)}. Each quest's steps are written when you save: {duration(eachSecs)} each.</p>
          <RunDetail running={p.running} />
          <button className="btn-primary w-full justify-center" disabled={busy} onClick={p.onGenerate}>
            <Wand2 size={14} /> {opts.line ? (ideas.some((q) => q.line) ? "Generate another quest line" : "Generate a quest line") : ideas.length ? "Generate more" : "Generate ideas"}
          </button>
        </>
      }
      right={
        ideas.length === 0 && !busy ? (
          <Empty icon={<ScrollText size={28} className="text-amber-200" />}>
            {p.written.length ? <>Saved: {p.written.join(", ")}. Generate more, or go on.</> : <>Quests for {world.name}, given by its people and set in its places. Untick, retitle or replace ideas, then save to write their steps.</>}
          </Empty>
        ) : (
          <div className="space-y-1.5">
            {p.written.length > 0 && <p className="text-xs text-emerald-300">Saved: {p.written.join(", ")}</p>}
            {sections.map((sec) => (
            <FoldSection key={sec.key} title={sec.title} count={sec.list.length} kept={sec.list.filter((q) => q.keep).length}>
            <div className="space-y-1.5">
            {sec.list.map((q, n) => {
              const giver = q.giverId ? people[q.giverId]?.name : undefined;
              return (
                <div key={q.key} className={`group flex items-start gap-2.5 rounded-xl border p-2.5 transition ${q.keep ? "border-ember/25 bg-ink-950/40" : "border-white/5 opacity-45"}`}>
                  {sec.line ? <span className="mt-0.5 w-4 shrink-0 text-center text-xs text-muted" title="Part of the quest line, in order">{p.savedParts(sec.key) + n + 1}</span> : <Tick on={q.keep} onClick={() => edit(q.key, { keep: !q.keep })} />}
                  <div className="min-w-0 flex-1">
                    <input className="w-full bg-transparent text-sm font-semibold text-parchment outline-none" value={q.title} onChange={(e) => edit(q.key, { title: e.target.value })} />
                    <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted">
                      <span className="text-amber-200/80">{tierInfo(q.tier).label}</span>
                      {giver && (
                        <span className="flex items-center gap-0.5">
                          <User size={10} /> {giver}
                        </span>
                      )}
                      {placeNameIn(world, q.locationId) && (
                        <span className="flex items-center gap-0.5">
                          <MapPin size={10} /> {placeNameIn(world, q.locationId)}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-serif text-[13px] leading-snug text-parchment/70">{q.hook}</p>
                  </div>
                  <CardButtons name={q.title} busy={busy} onRedo={() => p.onRedo(q)} onDelete={() => p.setIdeas((l) => l.filter((x) => x.key !== q.key))} />
                </div>
              );
            })}
            </div>
            </FoldSection>
            ))}
            {!busy && kept > 0 && <p className="pt-1 text-xs text-muted">Saving writes {kept} quest{kept === 1 ? "" : "s"}: {duration(writeSecs)}. Stop keeps the ones already written.</p>}
          </div>
        )
      }
    />
  );
}

// ---------------------------------------------------------------------------
// Pictures
// ---------------------------------------------------------------------------

export type PictureKind = "world" | "places" | "characters" | "creatures" | "items";
export const PICTURE_KINDS: { key: PictureKind; label: string; timed: PictureTimeKind }[] = [
  { key: "world", label: "The world's picture", timed: "pictureWorld" },
  { key: "places", label: "Places", timed: "picturePlace" },
  { key: "characters", label: "Character portraits", timed: "pictureCharacter" },
  { key: "creatures", label: "Creature portraits", timed: "pictureCreature" },
  { key: "items", label: "Item icons", timed: "pictureItem" },
];

/** What in this world still has no picture, by kind. */
export function missingPictures(world: World) {
  const s = useStore.getState();
  return {
    world: world.image ? [] : [world.id],
    places: world.locations.filter((l) => !l.image).map((l) => l.id),
    characters: Object.values(s.characters).filter((c) => !c.avatar && c.homes?.some((h) => h.worldId === world.id)).map((c) => c.id),
    creatures: monstersForWorld(Object.values(s.monsters), world.id).filter((m) => !m.image && m.worldIds.includes(world.id)).map((m) => m.id),
    items: itemsForWorld(Object.values(s.items), world.id).filter((i) => !i.icon && i.worldIds?.includes(world.id)).map((i) => i.id),
  } satisfies Record<PictureKind, ID[]>;
}

/** Draws every missing picture of the kinds picked, one at a time, saving each as it's done. */
/**
 * Draws what the world is missing. Pictures that need the language model to
 * say what to draw (the world, places, characters) get every prompt written
 * first, several at a time, and then everything is drawn in one go: the
 * graphics card changes hands once instead of twice a picture. Prompts are
 * kept in `prompts` as they're written (and dropped once drawn), so a stopped
 * run doesn't write them again.
 */
export async function drawPictures(args: {
  worldId: ID;
  kinds: PictureKind[];
  signal: AbortSignal;
  prompts: Record<string, string>;
  onPrompts: (prompts: Record<string, string>) => void;
  /** The busy line. */
  onProgress: (line: string) => void;
  onDrawn: (image: string, label: string) => void;
}) {
  const { worldId, kinds, signal } = args;
  const st = () => useStore.getState();
  const world = () => st().worlds[worldId];
  const todo = missingPictures(world());
  let prompts = { ...args.prompts };
  const setPrompt = (key: string, value?: string) => {
    const next = { ...prompts };
    if (value === undefined) delete next[key];
    else next[key] = value;
    prompts = next;
    args.onPrompts(next);
  };
  /** Each job draws one picture and returns it; `describe` ones first need the language model to write their prompt. */
  const jobs: { key: string; label: string; timed: PictureTimeKind; describe?: () => Promise<string>; run: (looks: string) => Promise<string | undefined> }[] = [];
  const worldText = () => [world().description, loreOf(world())].filter(Boolean).join("\n");
  if (kinds.includes("world"))
    for (const _ of todo.world)
      jobs.push({
        key: `world:${worldId}`,
        label: world().name,
        timed: "pictureWorld",
        describe: () => worldLooks(st().settings, world(), signal),
        run: async (looks) => {
          const pic = await drawWorld(st().settings, looks, signal);
          st().saveWorld({ ...world(), ...pic, updatedAt: Date.now() });
          return pic.image;
        },
      });
  if (kinds.includes("places"))
    for (const id of todo.places) {
      const place = () => world().locations.find((l) => l.id === id);
      jobs.push({
        key: `place:${id}`,
        label: placeNameIn(world(), id) ?? "a place",
        timed: "picturePlace",
        describe: async () => {
          const w = world();
          const loc = place();
          if (!loc) return "";
          const parent = loc.parentId ? w.locations.find((l) => l.id === loc.parentId) : undefined;
          return locationLooks(st().settings, loc, [parent && `${parent.name}: ${parent.description}`, worldText()].filter(Boolean).join("\n"), signal);
        },
        run: async (looks) => {
          if (!place()) return undefined;
          const pic = await drawLocation(st().settings, looks, signal);
          const now = world();
          st().saveWorld({ ...now, locations: now.locations.map((l) => (l.id === id ? { ...l, ...pic } : l)), updatedAt: Date.now() });
          return pic.image;
        },
      });
    }
  if (kinds.includes("characters"))
    for (const id of todo.characters)
      jobs.push({
        key: `character:${id}`,
        label: st().characters[id]?.name ?? "someone",
        timed: "pictureCharacter",
        describe: async () => {
          const c = st().characters[id];
          return c ? characterLooks(st().settings, c, signal) : "";
        },
        run: async (looks) => {
          const c = st().characters[id];
          if (!c) return undefined;
          const avatar = await drawCharacterPortrait(st().settings, c, looks, signal);
          const now = st().characters[id];
          if (now) st().saveCharacter({ ...now, avatar });
          return avatar;
        },
      });
  if (kinds.includes("creatures"))
    for (const id of todo.creatures)
      jobs.push({
        key: `creature:${id}`,
        label: st().monsters[id]?.name ?? "a creature",
        timed: "pictureCreature",
        run: async () => {
          const m = st().monsters[id];
          if (!m) return undefined;
          const { image } = await generateImage(st().settings, { kind: "portrait", prompt: monsterPrompt(m), signal, creature: { avoid: monsterAvoid(m) } });
          const ref = await saveImage(image);
          const now = st().monsters[id];
          if (now) st().saveMonster({ ...now, image: ref });
          return ref;
        },
      });
  if (kinds.includes("items"))
    for (const id of todo.items)
      jobs.push({
        key: `item:${id}`,
        label: st().items[id]?.name ?? "an item",
        timed: "pictureItem",
        run: async () => {
          const it = st().items[id];
          if (!it) return undefined;
          const { image } = await generateImage(st().settings, { kind: "icon", prompt: iconPrompt(it), signal });
          const ref = await saveImage(image);
          const now = st().items[id];
          if (now) {
            if (now.icon) deleteImage(now.icon);
            st().saveItem({ ...now, icon: ref });
          }
          return ref;
        },
      });

  // 1. Every prompt still to write, several at a time, while the language model has the card.
  const toDescribe = jobs.filter((j) => j.describe && !prompts[j.key]);
  if (toDescribe.length) {
    const speed = runSpeed();
    const learn = tally("picturePrompt", true);
    const doing = new Set<string>();
    let done = 0;
    const show = () =>
      args.onProgress(`Describing ${[...doing].join(", ")} (${done} of ${toDescribe.length} described, then drawing)${left(batchEstimate("picturePrompt", toDescribe.length - done, done ? speed() : 0) + pictureEstimate(jobs.map((j) => [j.timed, 1])))}…`);
    await inParallel(
      toDescribe,
      AT_ONCE,
      async (job) => {
        doing.add(job.label);
        show();
        try {
          const looks = await job.describe!();
          if (looks && !signal.aborted) setPrompt(job.key, looks);
          done++;
        } finally {
          doing.delete(job.label);
          if (doing.size) show();
        }
      },
      signal,
    );
    learn(done);
  }
  if (signal.aborted) return;

  // 2. Everything drawn in one go: the picture model keeps the card until the last one.
  const release = holdGpu();
  try {
    const ready = jobs.filter((j) => !j.describe || prompts[j.key]);
    for (const [n, job] of ready.entries()) {
      if (signal.aborted) return;
      args.onProgress(`Drawing ${job.label} (${n + 1} of ${ready.length})${left(pictureEstimate(ready.slice(n).map((j) => [j.timed, 1])))}…`);
      const started = performance.now();
      const image = await job.run(prompts[job.key] ?? "");
      if (job.describe) setPrompt(job.key);
      if (image) {
        timedPicture(job.timed, (performance.now() - started) / 1000);
        args.onDrawn(image, job.label);
      }
    }
  } finally {
    release();
  }
}

export function PicturesPage(p: {
  world: World;
  kinds: PictureKind[];
  setKinds: (fn: (k: PictureKind[]) => PictureKind[]) => void;
  /** Prompts already written, from a run that stopped before drawing them. */
  described: number;
  running: string | null;
  drawn: number;
  /** The picture drawn last, to show while the next one is made. */
  last?: { image: string; label: string };
  onDraw: () => void;
}) {
  const lastUrl = useImage(p.last?.image);
  const busy = !!p.running;
  // Re-read on every render, so counts drop as pictures arrive.
  useStore((s) => s.items);
  useStore((s) => s.monsters);
  useStore((s) => s.characters);
  const missing = missingPictures(p.world);
  const picked = PICTURE_KINDS.filter((k) => p.kinds.includes(k.key));
  const count = picked.reduce((n, k) => n + missing[k.key].length, 0);
  // Drawing, plus writing first the prompts not written yet (world, places and characters need one).
  const toDescribe = Math.max(0, picked.filter((k) => k.key === "world" || k.key === "places" || k.key === "characters").reduce((n, k) => n + missing[k.key].length, 0) - p.described);
  const seconds = usePictureEstimate(picked.map((k) => [k.timed, missing[k.key].length])) + useBatchEstimate("picturePrompt", toDescribe);
  const comfy = useStore((s) => s.settings.images.enabled);
  return (
    <Split
      left={
        <>
          <Field label="Draw" hint="Only what has no picture yet. Everything can also be drawn or redrawn later, from its own tab.">
            <div className="space-y-1">
              {PICTURE_KINDS.map((k) => {
                const on = p.kinds.includes(k.key);
                const n = missing[k.key].length;
                return (
                  <button
                    key={k.key}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition hover:bg-white/5 ${n ? "" : "opacity-45"}`}
                    disabled={busy}
                    onClick={() => p.setKinds((ks) => (ks.includes(k.key) ? ks.filter((x) => x !== k.key) : [...ks, k.key]))}
                  >
                    <span className={`flex size-4 shrink-0 items-center justify-center rounded border ${on ? "border-ember bg-ember text-ink-950" : "border-white/25"}`}>{on && <Check size={12} strokeWidth={3} />}</span>
                    <span className="flex-1 text-parchment">{k.label}</span>
                    <span className="tabular-nums text-xs text-muted">{n || "done"}</span>
                  </button>
                );
              })}
            </div>
          </Field>
          <p className="text-xs text-muted">
            {count} picture{count === 1 ? "" : "s"}: {count ? duration(seconds) : "none to draw"}. Stop keeps the ones already drawn.
          </p>
          <RunDetail running={p.running} />
          <button className="btn-primary w-full justify-center" disabled={busy || !count || comfy === false} onClick={p.onDraw}>
            <Image size={14} /> Draw {count} picture{count === 1 ? "" : "s"}
          </button>
          {comfy === false && <p className="text-xs text-amber-200/80">Pictures are turned off in Settings.</p>}
        </>
      }
      right={
        lastUrl && p.last ? (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <img src={lastUrl} alt={p.last.label} className="max-h-[75%] max-w-full rounded-xl border border-white/10 object-contain shadow-xl" />
            <div className="text-center">
              <div className="font-display text-lg text-parchment">{p.last.label}</div>
              <div className="flex items-center justify-center gap-2 text-xs text-muted">
                {busy ? (
                  <>
                    <Sparkles size={12} className="animate-pulse text-ember" /> {p.running}
                  </>
                ) : (
                  <>Drew {p.drawn} picture{p.drawn === 1 ? "" : "s"}. Draw more, or go on.</>
                )}
              </div>
            </div>
          </div>
        ) : (
        <Empty icon={<Image size={28} className="text-sky-300" />}>
          {busy ? (
            <span className="text-parchment">{p.running}</span>
          ) : p.drawn ? (
            <>Drew {p.drawn} picture{p.drawn === 1 ? "" : "s"}. Draw more, or go on.</>
          ) : (
            <>Optional. Pictures for {p.world.name}: its own picture, its places, its people, its creatures and its items. This step can take a while; you can skip it and draw them later.</>
          )}
        </Empty>
        )
      }
    />
  );
}
