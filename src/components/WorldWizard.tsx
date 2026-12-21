import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, Gem, Globe2, Loader2, MapPin, RefreshCw, Sparkles, Square, Star, Users, Wand2, X } from "lucide-react";
import type { ID, Location, Road, World, WorldFeel } from "../types";
import { blankItem, coins, itemsForWorld, rarityOf } from "../lib/items";
import { generateCharacter, generateCharacterIdeas, generateItems, generateMonsterIdeas, writeMonster, type CharacterIdea, type ItemDraft } from "../lib/generate";
import { blankMonster, monstersForWorld } from "../lib/monsters";
import { blankQuest } from "../lib/quests";
import { generateQuestIdeas, questMaterials, writeQuest, type QuestIdea } from "../lib/questgen";
import { PALETTE } from "../lib/defaults";
import {
  CreaturesPage, PicturesPage, QuestsPage, blankCreatureOpts, blankQuestOpts, creatureDirection, drawPictures,
  type CreatureOptions, type PictureKind, type QuestOptions, type WizCreature, type WizQuest,
} from "./WorldWizardSteps";
import { useStore } from "../store";
import { blankWorld, newId } from "../lib/defaults";
import { nearestRoads, placesOn } from "../lib/map";
import {
  BIOMES, GENRES, ITEM_CATEGORIES, LORE_PARTS, NAMING, RARITY_MIX, ROLES, THEMES, generateItemSet, blankFeel, blankPlaces, feelLine, generatePlaceTree, generateWorld, loreText, namesInUse, placeCounts, placesInside, rewriteWorldPart, withFeel,
  type LorePart, type PlaceOptions, type RarityMix, type WorldDraft,
} from "../lib/worldgen";
import { Modal } from "./PortraitGrid";
import { Field, TextArea } from "./form";
import { Chips, Count, Empty, Range, Slider, Split, Tick } from "./wizardParts";
import { duration, durationRange, estimate, left, measured, tally, useEstimate, type TextKind } from "../lib/pace";
import { AT_ONCE, batchGain, inParallel } from "../lib/pool";

/**
 * Writes the picked ideas several at a time, saving each as it's done, with a
 * busy line naming the ones being written and the time left.
 */
async function writeBatch<T>(args: {
  picked: T[];
  kind: TextKind;
  nameOf: (idea: T) => string;
  limit?: number;
  signal: AbortSignal;
  setRunning: (s: string) => void;
  write: (idea: T, index: number) => Promise<void>;
}) {
  const { picked, kind, nameOf, signal } = args;
  const limit = args.limit ?? AT_ONCE;
  const doing = new Set<string>();
  let done = 0;
  const show = () => {
    const rest = picked.length - done;
    const secs = estimate([[kind, rest]]) / (limit > 1 ? batchGain(rest) : 1);
    args.setRunning(`Writing ${[...doing].join(", ")} (${done} of ${picked.length} done)${left(secs)}…`);
  };
  const learn = tally(kind, limit > 1);
  await inParallel(
    picked,
    limit,
    async (idea, n) => {
      doing.add(nameOf(idea));
      show();
      try {
        await args.write(idea, n);
        done++;
      } finally {
        doing.delete(nameOf(idea));
        if (doing.size) show();
      }
    },
    signal,
  );
  learn(done);
}

/** The wizard's pages, in order. `wizardStep` on a world counts the ones saved. */
const STEPS = [
  { key: "world", title: "World", hint: "Its feel, its name and its lore" },
  { key: "places", title: "Places", hint: "Lands, towns and what's inside them" },
  { key: "items", title: "Items", hint: "Gear, goods and treasures" },
  { key: "characters", title: "Characters", hint: "The people who live there" },
  { key: "creatures", title: "Creatures", hint: "Beasts and monsters" },
  { key: "quests", title: "Quests", hint: "Stories to play" },
  { key: "pictures", title: "Pictures", hint: "Optional: draw it all" },
  { key: "done", title: "Done", hint: "What was made" },
] as const;

/** "about 2 minutes" → "About 2 minutes". */
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Lore saved as "## History …" sections, back into parts (for resuming). */
function loreParts(text: string): Record<LorePart, string> {
  const out = Object.fromEntries(LORE_PARTS.map((p) => [p.key, ""])) as Record<LorePart, string>;
  for (const block of text.split(/^## /m)) {
    const [head, ...rest] = block.split("\n");
    const p = LORE_PARTS.find((x) => x.title.toLowerCase() === head.trim().toLowerCase());
    if (p) out[p.key] = rest.join("\n").trim();
  }
  return out;
}

/**
 * "Generate a world": a step-by-step wizard. Each step has options, a
 * Generate, and a review; Next saves what's kept into the world, so closing
 * halfway keeps the work and Generate can pick it up again.
 */
export function WorldWizard({ open, onClose }: { open: boolean; onClose: () => void }) {
  const settings = useStore((s) => s.settings);
  const worlds = useStore((s) => s.worlds);
  const characters = useStore((s) => s.characters);
  /** Names of other worlds and their people, not to be borrowed. */
  const avoid = () => namesInUse(Object.values(worlds).filter((w) => w.id !== worldId), Object.values(characters));
  const saveWorld = useStore((s) => s.saveWorld);
  const setView = useStore((s) => s.setView);

  const [page, setPage] = useState(0);
  const [worldId, setWorldId] = useState<ID | null>(null);
  const world = worldId ? worlds[worldId] : undefined;

  // Step 1
  const [feel, setFeel] = useState<WorldFeel>(blankFeel);
  const [draft, setDraft] = useState<WorldDraft | null>(null);
  const [name, setName] = useState("");
  // Step 2
  const [placeOpts, setPlaceOpts] = useState<PlaceOptions>(blankPlaces);
  const [places, setPlaces] = useState<Location[]>([]);
  const [keep, setKeep] = useState<Set<ID>>(new Set());
  const [start, setStart] = useState<ID | null>(null);
  /** Places this wizard saved last time, replaced if Places is saved again. */
  const [savedPlaces, setSavedPlaces] = useState<ID[]>([]);
  // Step 3
  const [itemOpts, setItemOpts] = useState<ItemOptions>(blankItemOpts);
  const [items, setItems] = useState<WizItem[]>([]);
  // Step 4
  const [charOpts, setCharOpts] = useState<CharOptions>(blankCharOpts);
  const [ideas, setIdeas] = useState<WizIdea[]>([]);
  // Step 5
  const [creatureOpts, setCreatureOpts] = useState<CreatureOptions>(blankCreatureOpts);
  const [creatures, setCreatures] = useState<WizCreature[]>([]);
  // Step 6
  const [questOpts, setQuestOpts] = useState<QuestOptions>(blankQuestOpts);
  const [quests, setQuests] = useState<WizQuest[]>([]);
  const [arc, setArc] = useState<string | undefined>();
  /** The quest line so far: the parts saved and the last one's id. */
  const chain = useRef<{ ideas: QuestIdea[]; lastId?: ID }>({ ideas: [] });
  // Step 7
  const [pictureKinds, setPictureKinds] = useState<PictureKind[]>(["world", "places", "characters", "creatures", "items"]);
  const [drawn, setDrawn] = useState(0);
  const [lastPicture, setLastPicture] = useState<{ image: string; label: string } | undefined>();

  // What this world already has, saved (also from before a resume).
  const allItems = useStore((s) => s.items);
  const allMonsters = useStore((s) => s.monsters);
  const allQuests = useStore((s) => s.quests);
  const saved = useMemo(() => {
    if (!worldId) return { items: [], characters: [], creatures: [], quests: [] };
    return {
      items: itemsForWorld(Object.values(allItems), worldId).filter((i) => i.worldIds?.includes(worldId)).map((i) => i.name),
      characters: Object.values(characters).filter((c) => c.homes?.some((h) => h.worldId === worldId)).map((c) => c.name),
      creatures: Object.values(allMonsters).filter((m) => m.worldIds.includes(worldId)).map((m) => m.name),
      quests: Object.values(allQuests).filter((q) => q.worldId === worldId).map((q) => q.title),
    };
  }, [worldId, allItems, characters, allMonsters, allQuests]);

  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const reset = () => {
    abort.current?.abort();
    setPage(0);
    setWorldId(null);
    setFeel(blankFeel());
    setDraft(null);
    setName("");
    setPlaceOpts(blankPlaces());
    setPlaces([]);
    setKeep(new Set());
    setStart(null);
    setSavedPlaces([]);
    setItemOpts(blankItemOpts());
    setItems([]);
    setCharOpts(blankCharOpts());
    setIdeas([]);
    setCreatureOpts(blankCreatureOpts());
    setCreatures([]);
    setQuestOpts(blankQuestOpts());
    setQuests([]);
    setArc(undefined);
    chain.current = { ideas: [] };
    setDrawn(0);
    setLastPicture(undefined);
    setRunning(null);
    setError(null);
  };
  useEffect(() => {
    if (open) reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = () => {
    abort.current?.abort();
    onClose();
  };

  /** Runs a generation step with Stop, errors and the busy line. */
  const work = async (label: string, fn: (signal: AbortSignal) => Promise<void>) => {
    abort.current = new AbortController();
    setRunning(label);
    setError(null);
    try {
      await fn(abort.current.signal);
    } catch (err) {
      if (!abort.current.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(null);
    }
  };

  // Worlds still being made, to pick up again.
  const unfinished = Object.values(worlds).filter((w) => w.wizardStep !== undefined && w.wizardStep < STEPS.length - 1);
  const resume = (w: World) => {
    reset();
    setWorldId(w.id);
    setFeel(w.feel ?? blankFeel());
    setDraft({ names: [w.name], description: w.description, lore: loreParts(w.lore) });
    setName(w.name);
    setPage(Math.min(w.wizardStep ?? 0, STEPS.length - 1));
  };

  // ---- Saving each step ----
  const saveWorldStep = () => {
    if (!draft) return;
    const base = world ?? blankWorld();
    const w: World = { ...base, name: name.trim() || draft.names[0] || "New World", description: draft.description, lore: loreText(draft.lore), feel, wizardStep: Math.max(base.wizardStep ?? 0, 1), updatedAt: Date.now() };
    saveWorld(w);
    setWorldId(w.id);
  };
  const savePlacesStep = () => {
    if (!world) return;
    const kept = places.filter((p) => keep.has(p.id));
    const others = world.locations.filter((l) => !savedPlaces.includes(l.id));
    const startId = start && keep.has(start) ? start : world.startingLocationId && others.some((l) => l.id === world.startingLocationId) ? world.startingLocationId : kept.find((p) => !p.parentId)?.id;
    const locations = [...others, ...kept];
    // Roads to places that are gone go too; then every map gets roads joining each place to its nearest.
    const ids = new Set(locations.map((l) => l.id));
    const roads = (world.roads ?? []).filter((r) => ids.has(r.from) && ids.has(r.to));
    // Only on the maps the new places are on, not ones made by hand.
    const maps = new Set(kept.map((p) => p.parentId));
    const added: Road[] = [];
    if (placeOpts.roads) for (const m of maps) added.push(...nearestRoads(placesOn(locations, m), [...roads, ...added], newId));
    saveWorld({ ...world, locations, roads: [...roads, ...added], startingLocationId: startId, wizardStep: Math.max(world.wizardStep ?? 0, 2), updatedAt: Date.now() });
    setSavedPlaces(kept.map((p) => p.id));
  };
  const saveItemsStep = () => {
    if (!world) return;
    const st = useStore.getState();
    const now = Date.now();
    const kept = items.filter((i) => i.keep).map((d, i) => ({ ...blankItem([world.id]), name: d.name, description: d.description, kind: d.kind, rarity: d.rarity, value: d.value, dice: d.dice, effect: d.effect, createdAt: now + i, updatedAt: now + i }));
    if (kept.length) st.saveItems(kept);
    // Saved items are in the catalog now (listed above the new ones); what's left was unticked.
    setItems([]);
    bumpStep(3);
  };
  /** Writes each kept idea out as a full character; each leaves the list once saved. */
  const saveCharactersStep = async (signal: AbortSignal) => {
    const w = worldId ? useStore.getState().worlds[worldId] : undefined;
    if (!w) return false;
    const picked = ideas.filter((i) => i.keep);
    await writeBatch({
      picked,
      kind: "character",
      nameOf: (i) => i.name,
      signal,
      setRunning,
      write: async (idea) => {
        const st = useStore.getState();
        const c = await generateCharacter({
          world: withFeel(w),
          locationId: idea.locationId,
          idea,
          direction: charOpts.direction,
          settings,
          existingNames: Object.values(st.characters).map((x) => x.name),
          catalog: itemsForWorld(Object.values(st.items), w.id),
          signal,
        });
        if (signal.aborted) return;
        useStore.getState().saveCharacter(c);
        setIdeas((list) => list.filter((x) => x.key !== idea.key));
      },
    });
    if (signal.aborted) return false;
    bumpStep(4);
    return true;
  };
  /** Writes each kept creature idea out as a stat block. */
  const saveCreaturesStep = async (signal: AbortSignal) => {
    const w = worldId ? useStore.getState().worlds[worldId] : undefined;
    if (!w) return false;
    const picked = creatures.filter((i) => i.keep);
    await writeBatch({
      picked,
      kind: "creature",
      nameOf: (i) => i.name,
      signal,
      setRunning,
      write: async (idea, n) => {
        const d = await writeMonster(settings, idea, withFeel(w), signal);
        if (signal.aborted) return;
        const now = Date.now();
        useStore.getState().saveMonster({ ...blankMonster([w.id]), ...d, color: PALETTE[n % PALETTE.length], createdAt: now, updatedAt: now });
        setCreatures((list) => list.filter((x) => x.key !== idea.key));
      },
    });
    if (signal.aborted) return false;
    bumpStep(5);
    return true;
  };
  /** The world's places, people, items and creatures, for quests. */
  const materials = (w: World) => {
    const s = useStore.getState();
    const players = new Set(Object.values(s.chats).map((c) => c.playerCharacterId));
    return questMaterials(
      w,
      Object.values(s.characters).filter((c) => !players.has(c.id)),
      itemsForWorld(Object.values(s.items), w.id),
      monstersForWorld(Object.values(s.monsters), w.id),
    );
  };
  /** Writes each kept quest idea out with its steps; a quest line's parts wait for the part before. */
  const saveQuestsStep = async (signal: AbortSignal) => {
    const w = worldId ? useStore.getState().worlds[worldId] : undefined;
    if (!w) return false;
    const picked = quests.filter((q) => q.keep);
    const m = materials(w);
    // A quest line's parts are written in order, each following the one before; other quests go several at a time.
    await writeBatch({
      picked,
      kind: "quest",
      nameOf: (q) => q.title,
      limit: questOpts.line ? 1 : AT_ONCE,
      signal,
      setRunning,
      write: async (idea) => {
        const body = await writeQuest(settings, idea, m, { before: questOpts.line ? chain.current.ideas : [], length: questOpts.length || undefined, reach: questOpts.reach, signal });
        if (signal.aborted) return;
        const q = {
          ...blankQuest(w.id, idea.tier),
          title: idea.title,
          hook: idea.hook,
          giverId: idea.giverId,
          locationId: idea.locationId,
          ...body,
          requires: questOpts.line && chain.current.lastId ? [chain.current.lastId] : [],
          arc: questOpts.line ? arc : undefined,
        };
        useStore.getState().saveQuest(q);
        if (questOpts.line) chain.current = { ideas: [...chain.current.ideas, idea], lastId: q.id };
        setQuests((list) => list.filter((x) => x.key !== idea.key));
      },
    });
    if (signal.aborted) return false;
    bumpStep(6);
    return true;
  };
  /** Records that steps up to `n` are saved, on the latest copy of the world. */
  const bumpStep = (n: number) => {
    const w = worldId ? useStore.getState().worlds[worldId] : undefined;
    if (w && (w.wizardStep ?? 0) < n) saveWorld({ ...w, wizardStep: n, updatedAt: Date.now() });
  };
  const finish = () => {
    // The latest copy: the step saved a moment ago isn't in this render's `world` yet.
    const w = worldId ? useStore.getState().worlds[worldId] : undefined;
    if (w) saveWorld({ ...w, wizardStep: undefined, updatedAt: Date.now() });
  };

  const step = STEPS[page];
  const canNext = !running && (step.key === "world" ? !!draft && !!(name.trim() || draft.names[0]) : true);
  const keptIdeas = (step.key === "creatures" ? creatures : step.key === "quests" ? quests : ideas).filter((i) => i.keep).length;
  const next = async () => {
    if (step.key === "world") saveWorldStep();
    if (step.key === "places") savePlacesStep();
    if (step.key === "items") saveItemsStep();
    const writer = step.key === "characters" ? saveCharactersStep : step.key === "creatures" ? saveCreaturesStep : step.key === "quests" ? saveQuestsStep : null;
    if (writer) {
      let ok = false;
      await work("Writing…", async (signal) => {
        ok = await writer(signal);
      });
      if (!ok) return;
    }
    if (step.key === "pictures") bumpStep(7);
    const to = page + 1;
    if (STEPS[to]?.key === "done") finish();
    setPage(to);
  };

  return (
    <Modal open={open} onClose={() => !running && close()} width="max-w-6xl" height="h-[min(960px,100%)]">
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-white/5 px-5 py-3">
          <Wand2 size={18} className="text-ember" />
          <h2 className="font-display text-xl text-parchment">Generate a world</h2>
          <span className="text-sm text-muted">
            {step.title} · {step.hint}
          </span>
          {world && <span className="ml-2 truncate rounded-full bg-arcane/15 px-2 py-0.5 text-xs text-arcane">{world.name}</span>}
          <button className="icon-btn ml-auto" title="Close (what's saved stays saved)" onClick={close}>
            <X size={16} />
          </button>
        </header>

        <div className="min-h-0 flex-1">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={step.key} className="h-full" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.18 }}>
              {step.key === "world" && (
                <WorldPage
                  feel={feel}
                  setFeel={setFeel}
                  draft={draft}
                  setDraft={setDraft}
                  name={name}
                  setName={setName}
                  running={running}
                  unfinished={worldId ? [] : unfinished}
                  onResume={resume}
                  onGenerate={() =>
                    work("Imagining the world…", async (signal) => {
                      const d = await measured("world", () => generateWorld(settings, feel, signal, avoid()));
                      setDraft(d);
                      setName(d.names[0] ?? "");
                    })
                  }
                  onRewrite={(part) =>
                    draft &&
                    work(part === "description" ? "Rewriting the pitch…" : `Rewriting ${LORE_PARTS.find((p) => p.key === part)?.title}…`, async (signal) => {
                      const text = await rewriteWorldPart(settings, feel, draft, name, part, signal, avoid());
                      if (text) setDraft((d) => d && (part === "description" ? { ...d, description: text } : { ...d, lore: { ...d.lore, [part]: text } }));
                    })
                  }
                />
              )}
              {step.key === "places" && world && (
                <PlacesPage
                  world={world}
                  opts={placeOpts}
                  setOpts={setPlaceOpts}
                  places={places}
                  keep={keep}
                  setKeep={setKeep}
                  start={start}
                  setStart={setStart}
                  running={running}
                  onGenerate={() =>
                    work("Imagining places…", async (signal) => {
                      setPlaces([]);
                      setKeep(new Set());
                      setStart(null);
                      // Places saved by this wizard before are replaced, so leave them out of what's "already there".
                      const base = { ...world, locations: world.locations.filter((l) => !savedPlaces.includes(l.id)) };
                      const [low, high] = placeCounts(placeOpts);
                      let made = 0;
                      await measured("place", () => generatePlaceTree({
                        settings,
                        world: base,
                        options: placeOpts,
                        signal,
                        onBatch: (got, doing) => {
                          made += got.length;
                          if (doing) setRunning(`${doing === "the world map" ? "Laying out the world map" : `Imagining ${doing === "the lands of the world" ? doing : `places inside ${doing}`}`}${left(estimate([["place", Math.max(1, (low + high) / 2 - made)]]))}…`);
                          if (!got.length) return;
                          setPlaces((p) => [...p, ...got]);
                          setKeep((k) => new Set([...k, ...got.map((g) => g.id)]));
                          setStart((s) => s ?? got.find((g) => !g.parentId)?.id ?? null);
                        },
                      }), (all) => all.length, true);
                    })
                  }
                  onRedo={(parent) =>
                    work(`Imagining places inside ${parent.name}…`, async (signal) => {
                      // Its inside goes, all the way down; new places come in its place.
                      const gone = new Set<ID>();
                      const walk = (id: ID) => places.filter((p) => p.parentId === id).forEach((p) => (gone.add(p.id), walk(p.id)));
                      walk(parent.id);
                      const rest = places.filter((p) => !gone.has(p.id));
                      const n = Math.max(placeOpts.inside[0], places.filter((p) => p.parentId === parent.id).length || placeOpts.inside[1]);
                      const kids = await measured("place", () => placesInside({ settings, world: { ...withFeel(world), locations: [...world.locations.filter((l) => !savedPlaces.includes(l.id)), ...rest] }, parent, count: n, avoid: [...gone].map((id) => places.find((p) => p.id === id)!.name), signal }), (k) => k.length);
                      setPlaces([...rest, ...kids]);
                      setKeep((k) => new Set([...[...k].filter((id) => !gone.has(id)), ...kids.map((x) => x.id)]));
                    })
                  }
                />
              )}
              {step.key === "items" && world && (
                <ItemsPage
                  world={world}
                  opts={itemOpts}
                  setOpts={setItemOpts}
                  items={items}
                  setItems={setItems}
                  saved={saved.items}
                  running={running}
                  onGenerate={() =>
                    work(`Making items${left(estimate([["item", itemOpts.count]]))}…`, async (signal) => {
                      const st = useStore.getState();
                      const existing = [...itemsForWorld(Object.values(st.items), world.id).map((i) => i.name), ...items.map((i) => i.name)];
                      const learn = tally("item");
                      let made = 0;
                      await generateItemSet({
                        settings,
                        world,
                        categories: itemOpts.categories,
                        mix: itemOpts.mix,
                        count: itemOpts.count,
                        existingNames: existing,
                        signal,
                        onBatch: (got, doing) => {
                          made += got.length;
                          if (doing) setRunning(`Making ${doing.toLowerCase()}${left(estimate([["item", itemOpts.count - made]]))}…`);
                          if (got.length) setItems((l) => [...l, ...got.map((g) => ({ ...g, key: crypto.randomUUID(), keep: true }))]);
                        },
                      });
                      learn(made);
                    })
                  }
                  onRedo={(it) =>
                    work(`Replacing ${it.name}…`, async (signal) => {
                      const cat = ITEM_CATEGORIES.find((c) => c.label === it.category);
                      const [got] = await measured("item", () => generateItems({
                        settings,
                        world: withFeel(world),
                        direction: `One of: ${cat?.ask ?? it.category}, that belongs in this world. Something different from ${it.name}. Rarity: ${it.rarity.replace("_", " ")}.`,
                        count: 1,
                        kind: cat?.kind,
                        rarity: it.rarity,
                        existingNames: items.map((i) => i.name),
                        signal,
                      }), (g) => g.length);
                      if (got) setItems((l) => l.map((x) => (x.key === it.key ? { ...got, category: it.category, key: it.key, keep: true } : x)));
                    })
                  }
                />
              )}
              {step.key === "characters" && world && (
                <CharactersPage
                  world={world}
                  opts={charOpts}
                  setOpts={setCharOpts}
                  ideas={ideas}
                  setIdeas={setIdeas}
                  written={saved.characters}
                  running={running}
                  onGenerate={() =>
                    work(`Thinking of people${left(estimate([["characterIdea", charOpts.count]]))}…`, async (signal) => {
                      const st = useStore.getState();
                      const learn = tally("characterIdea");
                      let made = 0;
                      const where = charOpts.places.length ? charOpts.places : world.locations.map((l) => l.id);
                      await generateCharacterIdeas({
                        settings,
                        world: withFeel(world),
                        locationIds: where,
                        direction: charDirection(charOpts),
                        count: charOpts.count,
                        existingNames: [...Object.values(st.characters).map((c) => c.name), ...ideas.map((i) => i.name)],
                        signal,
                        onBatch: (got) => {
                          made += got.length;
                          setIdeas((l) => [...l, ...got.map((g) => ({ ...g, key: crypto.randomUUID(), keep: true }))]);
                        },
                      });
                      learn(made);
                    })
                  }
                  onRedo={(idea) =>
                    work(`Replacing ${idea.name}…`, async (signal) => {
                      const st = useStore.getState();
                      const [got] = await generateCharacterIdeas({
                        settings,
                        world: withFeel(world),
                        locationIds: idea.locationId ? [idea.locationId] : world.locations.map((l) => l.id),
                        direction: `${charDirection(charOpts)}\nSomeone different from ${idea.name} (${idea.title}).`,
                        count: 1,
                        existingNames: [...Object.values(st.characters).map((c) => c.name), ...ideas.map((i) => i.name)],
                        signal,
                      });
                      if (got) setIdeas((l) => l.map((x) => (x.key === idea.key ? { ...got, key: idea.key, keep: true } : x)));
                    })
                  }
                />
              )}
              {step.key === "creatures" && world && (
                <CreaturesPage
                  world={world}
                  opts={creatureOpts}
                  setOpts={setCreatureOpts}
                  ideas={creatures}
                  setIdeas={setCreatures}
                  written={saved.creatures}
                  running={running}
                  onGenerate={() =>
                    work(`Thinking of creatures${left(estimate([["creatureIdea", creatureOpts.count]]))}…`, async (signal) => {
                      const st = useStore.getState();
                      const learn = tally("creatureIdea");
                      let made = 0;
                      await generateMonsterIdeas({
                        settings,
                        world: withFeel(world),
                        direction: creatureDirection(creatureOpts, world),
                        count: creatureOpts.count,
                        threat: creatureOpts.threats.length === 1 ? creatureOpts.threats[0] : undefined,
                        type: creatureOpts.types.length === 1 ? creatureOpts.types[0] : undefined,
                        existingNames: [...monstersForWorld(Object.values(st.monsters), world.id).map((m) => m.name), ...creatures.map((c) => c.name)],
                        signal,
                        onBatch: (got) => {
                          made += got.length;
                          setCreatures((l) => [...l, ...got.map((g) => ({ ...g, key: crypto.randomUUID(), keep: true }))]);
                        },
                      });
                      learn(made);
                    })
                  }
                  onRedo={(c) =>
                    work(`Replacing ${c.name}…`, async (signal) => {
                      const st = useStore.getState();
                      const [got] = await generateMonsterIdeas({
                        settings,
                        world: withFeel(world),
                        direction: `${creatureDirection(creatureOpts, world)}\nSomething different from ${c.name} (${c.type}).`,
                        count: 1,
                        threat: c.threat,
                        existingNames: [...monstersForWorld(Object.values(st.monsters), world.id).map((m) => m.name), ...creatures.map((x) => x.name)],
                        signal,
                      });
                      if (got) setCreatures((l) => l.map((x) => (x.key === c.key ? { ...got, key: c.key, keep: true } : x)));
                    })
                  }
                />
              )}
              {step.key === "quests" && world && (
                <QuestsPage
                  world={world}
                  opts={questOpts}
                  setOpts={setQuestOpts}
                  ideas={quests}
                  setIdeas={setQuests}
                  arc={arc}
                  written={saved.quests}
                  running={running}
                  onGenerate={() =>
                    work(`Thinking of quests${left(estimate([["questIdea", questOpts.count]]))}…`, async (signal) => {
                      if (questOpts.line) chain.current = { ideas: [] };
                      const st = useStore.getState();
                      const res = await measured("questIdea", () => generateQuestIdeas({
                        settings,
                        materials: materials(withFeel(world)),
                        direction: questOpts.direction,
                        tier: questOpts.tier || undefined,
                        count: Math.max(questOpts.line ? 2 : 1, questOpts.count),
                        line: questOpts.line,
                        existingTitles: [...Object.values(st.quests).filter((q) => q.worldId === world.id).map((q) => q.title), ...(questOpts.line ? [] : quests.map((q) => q.title))],
                        signal,
                      }), (r) => r.ideas.length);
                      setArc(res.arc);
                      const fresh = res.ideas.map((g) => ({ ...g, key: crypto.randomUUID(), keep: true }));
                      // A quest line is one story, so a new one replaces it; other quests add to the list.
                      setQuests((l) => (questOpts.line ? fresh : [...l, ...fresh]));
                    })
                  }
                  onRedo={(q) =>
                    work(`Replacing ${q.title}…`, async (signal) => {
                      const st = useStore.getState();
                      const res = await generateQuestIdeas({
                        settings,
                        materials: materials(withFeel(world)),
                        direction: `${questOpts.direction}\nSomething different from "${q.title}".`.trim(),
                        tier: q.tier,
                        count: 1,
                        line: false,
                        existingTitles: [...Object.values(st.quests).filter((x) => x.worldId === world.id).map((x) => x.title), ...quests.map((x) => x.title)],
                        signal,
                      });
                      const got = res.ideas[0];
                      if (got) setQuests((l) => l.map((x) => (x.key === q.key ? { ...got, key: q.key, keep: true } : x)));
                    })
                  }
                />
              )}
              {step.key === "pictures" && world && (
                <PicturesPage
                  world={world}
                  kinds={pictureKinds}
                  setKinds={setPictureKinds}
                  running={running}
                  drawn={drawn}
                  last={lastPicture}
                  onDraw={() =>
                    work("Drawing…", async (signal) => {
                      setDrawn(0);
                      await drawPictures(
                        world.id,
                        pictureKinds,
                        signal,
                        (label, n, total, secs) => setRunning(`Drawing ${label} (${n + 1} of ${total})${left(secs)}…`),
                        (image, label) => {
                          setDrawn((d) => d + 1);
                          setLastPicture({ image, label });
                        },
                      );
                    })
                  }
                />
              )}
              {step.key === "done" && world && (
                <DonePage
                  world={world}
                  onOpen={() => {
                    setView({ kind: "worlds", editingId: world.id });
                    close();
                  }}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {error && <p className="mx-5 mb-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

        <footer className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-t border-white/5 px-5 py-3">
          <div className="flex items-center gap-2">
            {page > 0 && step.key !== "done" && (
              <button className="btn-ghost" disabled={!!running} onClick={() => setPage(page - 1)}>
                <ArrowLeft size={14} /> Back
              </button>
            )}
            {running && (
              <span className="flex min-w-0 items-center gap-2 truncate text-sm text-muted">
                <Loader2 size={14} className="shrink-0 animate-spin" /> {running}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2" title={STEPS.map((s, i) => `${i + 1}. ${s.title}`).join("\n")}>
            {STEPS.map((s, i) => (
              <span key={s.key} className={`h-2 rounded-full transition-all ${i === page ? "w-6 bg-ember" : i < page ? "w-2 bg-ember/50" : "w-2 bg-white/15"}`} />
            ))}
          </div>
          <div className="flex justify-end gap-2">
            {running ? (
              <button className="btn-ghost" onClick={() => abort.current?.abort()}>
                <Square size={13} /> Stop
              </button>
            ) : step.key === "done" ? (
              <button className="btn-primary" onClick={close}>
                Close
              </button>
            ) : (
              <button className="btn-primary" disabled={!canNext} onClick={next} title="Saves this step into the world">
                {(step.key === "places" && places.length === 0) || (step.key === "items" && !items.some((i) => i.keep)) || (["characters", "creatures", "quests"].includes(step.key) && !keptIdeas)
                  ? "Skip"
                  : ["characters", "creatures", "quests"].includes(step.key)
                    ? `Write ${keptIdeas} & next`
                    : step.key === "pictures"
                      ? "Next"
                    : "Save & next"}{" "}
                <ArrowRight size={14} />
              </button>
            )}
          </div>
        </footer>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Step 1: the world
// ---------------------------------------------------------------------------

function WorldPage(p: {
  feel: WorldFeel;
  setFeel: (f: WorldFeel) => void;
  draft: WorldDraft | null;
  setDraft: (fn: (d: WorldDraft | null) => WorldDraft | null) => void;
  name: string;
  setName: (n: string) => void;
  running: string | null;
  unfinished: World[];
  onResume: (w: World) => void;
  onGenerate: () => void;
  onRewrite: (part: "description" | LorePart) => void;
}) {
  const { feel, draft } = p;
  const set = (patch: Partial<WorldFeel>) => p.setFeel({ ...feel, ...patch });
  const worldSecs = useEstimate([["world", 1]]);
  const busy = !!p.running;
  return (
    <Split
      left={
        <>
          {p.unfinished.length > 0 && (
            <div className="rounded-xl border border-arcane/25 bg-arcane/10 p-3 text-xs">
              <div className="mb-1.5 text-arcane">Pick up where you left off</div>
              {p.unfinished.map((w) => (
                <button key={w.id} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-parchment hover:bg-white/5" onClick={() => p.onResume(w)}>
                  <Globe2 size={13} className="text-arcane" /> <span className="flex-1 truncate">{w.name}</span>
                  <span className="text-muted">next: {STEPS[Math.min(w.wizardStep ?? 0, STEPS.length - 1)].title}</span>
                </button>
              ))}
            </div>
          )}
          <Field label="The idea" hint="Optional. A sentence or two, or leave it to the feel below.">
            <TextArea value={feel.premise} onChange={(v) => set({ premise: v })} minRows={3} placeholder="e.g. A drowned empire where the tide never comes back in, and its people live on the bones of sunken cities." />
          </Field>
          <Field label="Genre">
            <select className="field" value={GENRES.includes(feel.genre) ? feel.genre : "__own"} onChange={(e) => set({ genre: e.target.value === "__own" ? "" : e.target.value })}>
              {GENRES.map((g) => (
                <option key={g}>{g}</option>
              ))}
              <option value="__own">Your own…</option>
            </select>
            {!GENRES.includes(feel.genre) && <input className="field mt-1.5" placeholder="Your genre" value={feel.genre} onChange={(e) => set({ genre: e.target.value })} />}
          </Field>
          <div className="space-y-3">
            <Slider left="Light" right="Heavy" value={feel.weight} onChange={(v) => set({ weight: v })} />
            <Slider left="Little magic" right="Magic everywhere" value={feel.magic} onChange={(v) => set({ magic: v })} />
            <Slider left="Safe" right="Deadly" value={feel.danger} onChange={(v) => set({ danger: v })} />
            <Slider left="Hopeful" right="Bleak" value={feel.bleak} onChange={(v) => set({ bleak: v })} />
          </div>
          <Field label="Themes">
            <Chips options={THEMES} value={feel.themes} onChange={(v) => set({ themes: v })} />
          </Field>
          <Field label="Names">
            <select className="field" value={feel.naming} onChange={(e) => set({ naming: e.target.value })}>
              {NAMING.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </Field>
          <p className="rounded-lg bg-ink-950/50 px-3 py-2 text-[11px] leading-relaxed text-muted">{feelLine(feel)}</p>
          <button className="btn-primary w-full justify-center" disabled={busy} onClick={p.onGenerate}>
            <Wand2 size={14} /> {draft ? "Generate again" : "Generate the world"}
          </button>
        </>
      }
      right={
        !draft ? (
          <Empty icon={<Globe2 size={28} className="text-arcane" />}>Set the feel on the left, then generate. You can rewrite any part, or edit it yourself, before saving. {cap(duration(worldSecs))}.</Empty>
        ) : (
          <div className="space-y-5">
            <Field label="Name">
              <div className="mb-2 flex flex-wrap gap-1.5">
                {draft.names.map((n) => (
                  <button
                    key={n}
                    onClick={() => p.setName(n)}
                    className={`rounded-full border px-3 py-1 font-display text-sm transition ${p.name === n ? "border-ember/60 bg-ember/15 text-amber-100" : "border-white/10 text-muted hover:text-parchment"}`}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <input className="field font-display text-lg" value={p.name} onChange={(e) => p.setName(e.target.value)} />
            </Field>
            <Part title="Pitch" busy={busy} onRewrite={() => p.onRewrite("description")}>
              <TextArea serif value={draft.description} onChange={(v) => p.setDraft((d) => d && { ...d, description: v })} minRows={2} />
            </Part>
            {LORE_PARTS.map((lp) => (
              <Part key={lp.key} title={lp.title} busy={busy} onRewrite={() => p.onRewrite(lp.key)}>
                <TextArea serif value={draft.lore[lp.key]} onChange={(v) => p.setDraft((d) => d && { ...d, lore: { ...d.lore, [lp.key]: v } })} minRows={3} />
              </Part>
            ))}
          </div>
        )
      }
    />
  );
}

function Part({ title, busy, onRewrite, children }: { title: string; busy: boolean; onRewrite: () => void; children: ReactNode }) {
  return (
    <Field
      label={title}
      action={
        <button className="icon-btn p-1" title={`Write ${title.toLowerCase()} again`} disabled={busy} onClick={onRewrite}>
          <RefreshCw size={13} />
        </button>
      }
    >
      {children}
    </Field>
  );
}

// ---------------------------------------------------------------------------
// Step 2: places
// ---------------------------------------------------------------------------

function PlacesPage(p: {
  world: World;
  opts: PlaceOptions;
  setOpts: (o: PlaceOptions) => void;
  places: Location[];
  keep: Set<ID>;
  setKeep: (fn: (k: Set<ID>) => Set<ID>) => void;
  start: ID | null;
  setStart: (id: ID) => void;
  running: string | null;
  onGenerate: () => void;
  onRedo: (parent: Location) => void;
}) {
  const { opts, places } = p;
  const set = (patch: Partial<PlaceOptions>) => p.setOpts({ ...opts, ...patch });
  const [low, high] = placeCounts(opts);
  // The top level is one request; the places inside are made several at a time.
  const topLow = Math.min(...opts.top);
  const topHigh = Math.max(...opts.top);
  const lowSecs = useEstimate([["place", topLow]]) + useEstimate([["place", low - topLow]]) / batchGain(AT_ONCE);
  const highSecs = useEstimate([["place", topHigh]]) + useEstimate([["place", high - topHigh]]) / batchGain(AT_ONCE);
  const busy = !!p.running;
  const kids = useMemo(() => {
    const m = new Map<ID | undefined, Location[]>();
    for (const l of places) m.set(l.parentId, [...(m.get(l.parentId) ?? []), l]);
    return m;
  }, [places]);
  const levelOf = (l: Location) => {
    let d = 1;
    for (let x = l; x.parentId; d++) x = places.find((y) => y.id === x.parentId)!;
    return d;
  };
  // Unticking a place unticks everything inside it; ticking one ticks what it's in.
  const toggle = (l: Location) =>
    p.setKeep((k) => {
      const n = new Set(k);
      if (n.has(l.id)) {
        const drop = (id: ID) => (n.delete(id), (kids.get(id) ?? []).forEach((c) => drop(c.id)));
        drop(l.id);
      } else {
        for (let x: Location | undefined = l; x; x = x.parentId ? places.find((y) => y.id === x!.parentId) : undefined) n.add(x.id);
      }
      return n;
    });

  const node = (l: Location): ReactNode => {
    const on = p.keep.has(l.id);
    const inner = kids.get(l.id) ?? [];
    return (
      <div key={l.id}>
        <div className={`group flex items-start gap-2.5 rounded-xl border p-2.5 transition ${on ? "border-ember/25 bg-ink-950/40" : "border-white/5 opacity-45"}`}>
          <button onClick={() => toggle(l)} className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border ${on ? "border-ember bg-ember text-ink-950" : "border-white/25"}`}>
            {on && <Check size={12} strokeWidth={3} />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-parchment">
              <MapPin size={12} className="text-muted" /> {l.name}
              {p.start === l.id && <span className="rounded-full bg-ember/20 px-1.5 text-[10px] font-normal text-amber-200">start</span>}
            </div>
            <p className="font-serif text-[13px] leading-snug text-parchment/70">{l.description}</p>
          </div>
          <div className="flex shrink-0 items-center opacity-0 transition group-hover:opacity-100">
            <button className="icon-btn p-1" title="Adventures start here" disabled={!on} onClick={() => p.setStart(l.id)}>
              <Star size={13} className={p.start === l.id ? "fill-ember text-ember" : ""} />
            </button>
            {levelOf(l) < Math.max(2, opts.depth) && (
              <button className="icon-btn p-1" title={`New places inside ${l.name} (replaces what's there)`} disabled={busy} onClick={() => p.onRedo(l)}>
                <RefreshCw size={13} />
              </button>
            )}
          </div>
        </div>
        {inner.length > 0 && <div className="mt-1.5 ml-5 space-y-1.5 border-l border-white/5 pl-3">{inner.map(node)}</div>}
      </div>
    );
  };

  return (
    <Split
      left={
        <>
          <Range label="Top-level places" value={opts.top} onChange={(v) => set({ top: v })} />
          <Field label="Levels" hint="1 = lands only; 2 = what's in them (towns, sites); 3 = what's in those (taverns, rooms).">
            <div className="flex rounded-lg bg-ink-950/70 p-0.5 text-xs">
              {[1, 2, 3].map((d) => (
                <button key={d} onClick={() => set({ depth: d })} className={`flex-1 rounded-md px-3 py-1 transition-colors ${opts.depth === d ? "bg-ember text-ink-950" : "text-muted hover:text-parchment"}`}>
                  {d}
                </button>
              ))}
            </div>
          </Field>
          {opts.depth > 1 && <Range label="Places inside each" value={opts.inside} onChange={(v) => set({ inside: v })} />}
          <Field label="Must include" hint="Top-level places that have to be there.">
            <Chips options={[]} value={opts.include} onChange={(v) => set({ include: v })} placeholder="a capital city…" />
          </Field>
          <Field label="Lands">
            <Chips options={BIOMES} value={opts.biomes} onChange={(v) => set({ biomes: v })} />
          </Field>
          <Field label="Map layout" hint="Optional. How the world map is laid out; places inside are arranged from what they are.">
            <TextArea value={opts.layout} onChange={(v) => set({ layout: v })} minRows={2} placeholder="e.g. the capital in the middle, mountains to the north, the sea along the west…" />
          </Field>
          <label className="flex items-center gap-2 text-xs text-parchment">
            <input type="checkbox" className="accent-amber-500" checked={opts.roads} onChange={(e) => set({ roads: e.target.checked })} />
            Roads joining each place to its nearest, on every map
          </label>
          <p className="text-xs text-muted">
            {low === high ? low : `${low}–${high}`} places: {durationRange(lowSecs, highSecs)}.
          </p>
          <button className="btn-primary w-full justify-center" disabled={busy} onClick={p.onGenerate}>
            <Wand2 size={14} /> {places.length ? "Generate again" : "Generate places"}
          </button>
        </>
      }
      right={
        places.length === 0 && !busy ? (
          <Empty icon={<MapPin size={28} className="text-emerald-300" />}>
            Places for {p.world.name}, from its lore and feel. Untick what you don't want, star where adventures start, and redo the inside of any place. Their pictures come later, from the world editor or the last step.
          </Empty>
        ) : (
          <div className="space-y-1.5">
            {(kids.get(undefined) ?? []).map(node)}
            {busy && (
              <div className="flex items-center gap-2 py-2 text-sm text-muted">
                <Sparkles size={14} className="animate-pulse text-ember" /> {p.running}
              </div>
            )}
          </div>
        )
      }
    />
  );
}

// ---------------------------------------------------------------------------
// Step 3: items
// ---------------------------------------------------------------------------

interface ItemOptions {
  categories: string[];
  mix: RarityMix;
  count: number;
}
const blankItemOpts = (): ItemOptions => ({ categories: ["Weapons", "Armor & clothing", "Consumables", "Trinkets & jewelry"], mix: "mixed", count: 10 });
type WizItem = ItemDraft & { category: string; key: string; keep: boolean };

function ItemsPage(p: {
  world: World;
  opts: ItemOptions;
  setOpts: (o: ItemOptions) => void;
  items: WizItem[];
  setItems: (fn: (l: WizItem[]) => WizItem[]) => void;
  /** Names of the world's items already in the catalog. */
  saved: string[];
  running: string | null;
  onGenerate: () => void;
  onRedo: (it: WizItem) => void;
}) {
  const { opts, items } = p;
  const set = (patch: Partial<ItemOptions>) => p.setOpts({ ...opts, ...patch });
  const busy = !!p.running;
  const edit = (key: string, patch: Partial<WizItem>) => p.setItems((l) => l.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const cats = [...new Set(items.map((i) => i.category))];
  const secs = useEstimate([["item", opts.count]]);
  return (
    <Split
      left={
        <>
          <Field label="Categories" hint="Split evenly between the ones picked. Add your own, like daggers or holy relics.">
            <Chips options={ITEM_CATEGORIES.map((c) => c.label)} value={opts.categories} onChange={(v) => set({ categories: v })} placeholder="daggers…" />
          </Field>
          <Field label="Rarity">
            <div className="flex rounded-lg bg-ink-950/70 p-0.5 text-xs">
              {(Object.keys(RARITY_MIX) as RarityMix[]).map((m) => (
                <button key={m} title={RARITY_MIX[m].ask} onClick={() => set({ mix: m })} className={`flex-1 rounded-md px-3 py-1 transition-colors ${opts.mix === m ? "bg-ember text-ink-950" : "text-muted hover:text-parchment"}`}>
                  {RARITY_MIX[m].label}
                </button>
              ))}
            </div>
          </Field>
          <Count label="How many" value={opts.count} onChange={(n) => set({ count: n })} max={40} />
          <p className="text-xs text-muted">Characters made in the next step carry these where they fit. {cap(duration(secs))}.</p>
          <button className="btn-primary w-full justify-center" disabled={busy} onClick={p.onGenerate}>
            <Wand2 size={14} /> {items.length || p.saved.length ? "Generate more" : "Generate items"}
          </button>
        </>
      }
      right={
        items.length === 0 && !busy ? (
          <Empty icon={<Gem size={28} className="text-sky-300" />}>
            {p.saved.length ? (
              <>
                {p.saved.length} item{p.saved.length === 1 ? "" : "s"} in the catalog. Generate more, or go on.
              </>
            ) : (
              <>Items for {p.world.name}'s catalog: what its people wear, carry and trade. Untick what you don't want, edit names, or replace one. Icons come later, from the Items tab.</>
            )}
          </Empty>
        ) : (
          <div className="space-y-4">
            {p.saved.length > 0 && (
              <p className="text-xs text-emerald-300">
                In the catalog ({p.saved.length}): {p.saved.join(", ")}. New ones below are added to these.
              </p>
            )}
            {cats.map((c) => (
              <div key={c}>
                <div className="mb-1.5 text-xs uppercase tracking-wider text-muted">{c}</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {items
                    .filter((i) => i.category === c)
                    .map((it) => {
                      const r = rarityOf(it.rarity);
                      return (
                        <div key={it.key} className={`group flex items-start gap-2.5 rounded-xl border p-2.5 transition ${it.keep ? `${r.border} bg-ink-950/40` : "border-white/5 opacity-45"}`}>
                          <Tick on={it.keep} onClick={() => edit(it.key, { keep: !it.keep })} />
                          <div className="min-w-0 flex-1">
                            <input className="w-full bg-transparent text-sm font-semibold text-parchment outline-none" value={it.name} onChange={(e) => edit(it.key, { name: e.target.value })} />
                            <div className="flex flex-wrap gap-x-2 text-[11px] text-muted">
                              <span className={r.text}>{r.label}</span>
                              <span>{it.kind}</span>
                              <span>{coins(it.value)}</span>
                              {it.dice && <span>{it.dice}</span>}
                              {it.effect && <span className="text-parchment/70">{it.effect}</span>}
                            </div>
                            <p className="mt-0.5 font-serif text-[13px] leading-snug text-parchment/70">{it.description}</p>
                          </div>
                          <button className="icon-btn shrink-0 p-1 opacity-0 transition group-hover:opacity-100" title={`Replace ${it.name}`} disabled={busy} onClick={() => p.onRedo(it)}>
                            <RefreshCw size={13} />
                          </button>
                        </div>
                      );
                    })}
                </div>
              </div>
            ))}
            {busy && (
              <div className="flex items-center gap-2 py-2 text-sm text-muted">
                <Sparkles size={14} className="animate-pulse text-ember" /> {p.running}
              </div>
            )}
          </div>
        )
      }
    />
  );
}

// ---------------------------------------------------------------------------
// Step 4: characters
// ---------------------------------------------------------------------------

interface CharOptions {
  count: number;
  roles: string[];
  places: ID[];
  direction: string;
}
const blankCharOpts = (): CharOptions => ({ count: 8, roles: ["Merchants", "Innkeepers", "Guards", "Possible companions"], places: [], direction: "" });
type WizIdea = CharacterIdea & { key: string; keep: boolean };

/** The options as one request for the idea writer. */
function charDirection(o: CharOptions) {
  return [o.roles.length ? `Include these kinds of people, spread over the places: ${o.roles.join(", ")}. A merchant's title says what they sell.` : "", o.direction.trim()].filter(Boolean).join("\n") || "A varied cast the player could meet.";
}

function CharactersPage(p: {
  world: World;
  opts: CharOptions;
  setOpts: (o: CharOptions) => void;
  ideas: WizIdea[];
  setIdeas: (fn: (l: WizIdea[]) => WizIdea[]) => void;
  written: string[];
  running: string | null;
  onGenerate: () => void;
  onRedo: (idea: WizIdea) => void;
}) {
  const { opts, ideas, world } = p;
  const set = (patch: Partial<CharOptions>) => p.setOpts({ ...opts, ...patch });
  const busy = !!p.running;
  const edit = (key: string, patch: Partial<WizIdea>) => p.setIdeas((l) => l.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const placeName = (id?: ID) => world.locations.find((l) => l.id === id)?.name;
  const byName = new Map(world.locations.map((l) => [l.name, l.id]));
  const kept = ideas.filter((i) => i.keep).length;
  const ideaSecs = useEstimate([["characterIdea", opts.count]]);
  const eachSecs = useEstimate([["character", 1]]);
  const writeSecs = useEstimate([["character", kept]]) / batchGain(kept);
  return (
    <Split
      left={
        <>
          <Count label="How many" value={opts.count} onChange={(n) => set({ count: n })} max={30} />
          <Field label="Who" hint="Kinds of people to include.">
            <Chips options={ROLES} value={opts.roles} onChange={(v) => set({ roles: v })} placeholder="pirates…" />
          </Field>
          <Field label="Where" hint="None picked: spread over the whole world.">
            <Chips
              options={world.locations.map((l) => l.name)}
              value={opts.places.map((id) => placeName(id)).filter(Boolean) as string[]}
              onChange={(v) => set({ places: v.map((n) => byName.get(n)).filter(Boolean) as ID[] })}
            />
          </Field>
          <Field label="Anything else">
            <TextArea value={opts.direction} onChange={(v) => set({ direction: v })} minRows={2} placeholder="e.g. a rival for the player, someone hiding a secret…" />
          </Field>
          <p className="text-xs text-muted">Ideas first: {duration(ideaSecs)}. Their full sheets (stats, gear from the catalog, a greeting) are written when you save: {duration(eachSecs)} each.</p>
          <button className="btn-primary w-full justify-center" disabled={busy} onClick={p.onGenerate}>
            <Wand2 size={14} /> {ideas.length ? "Generate more" : "Generate ideas"}
          </button>
        </>
      }
      right={
        ideas.length === 0 && !busy ? (
          <Empty icon={<Users size={28} className="text-rose-300" />}>
            {p.written.length ? (
              <>Saved: {p.written.join(", ")}. Generate more, or go on.</>
            ) : (
              <>People for {world.name}, each with a home among its places. Untick, edit or replace ideas, then save to write them out. Portraits come later, from the Characters tab.</>
            )}
          </Empty>
        ) : (
          <div className="space-y-1.5">
            {p.written.length > 0 && <p className="text-xs text-emerald-300">Saved: {p.written.join(", ")}</p>}
            <div className="grid grid-cols-2 gap-1.5">
              {ideas.map((i) => (
                <div key={i.key} className={`group flex items-start gap-2.5 rounded-xl border p-2.5 transition ${i.keep ? "border-ember/25 bg-ink-950/40" : "border-white/5 opacity-45"}`}>
                  <Tick on={i.keep} onClick={() => edit(i.key, { keep: !i.keep })} />
                  <div className="min-w-0 flex-1">
                    <input className="w-full bg-transparent text-sm font-semibold text-parchment outline-none" value={i.name} onChange={(e) => edit(i.key, { name: e.target.value })} />
                    <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted">
                      <span className="text-amber-200/80">{i.title}</span>
                      <span>
                        {i.age} {i.gender}
                      </span>
                      {placeName(i.locationId) && (
                        <span className="flex items-center gap-0.5">
                          <MapPin size={10} /> {placeName(i.locationId)}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-serif text-[13px] leading-snug text-parchment/70">{i.summary}</p>
                  </div>
                  <button className="icon-btn shrink-0 p-1 opacity-0 transition group-hover:opacity-100" title={`Replace ${i.name}`} disabled={busy} onClick={() => p.onRedo(i)}>
                    <RefreshCw size={13} />
                  </button>
                </div>
              ))}
            </div>
            {busy && (
              <div className="flex items-center gap-2 py-2 text-sm text-muted">
                <Sparkles size={14} className="animate-pulse text-ember" /> {p.running}
              </div>
            )}
            {!busy && kept > 0 && <p className="pt-1 text-xs text-muted">Saving writes {kept} character{kept === 1 ? "" : "s"}: {duration(writeSecs)}. Stop keeps the ones already written.</p>}
          </div>
        )
      }
    />
  );
}


// ---------------------------------------------------------------------------
// Done
// ---------------------------------------------------------------------------

function DonePage({ world, onOpen }: { world: World; onOpen: () => void }) {
  const top = world.locations.filter((l) => !l.parentId).length;
  const itemCount = useStore((s) => itemsForWorld(Object.values(s.items), world.id).length);
  const people = useStore((s) => Object.values(s.characters).filter((c) => c.homes?.some((h) => h.worldId === world.id)).length);
  const beasts = useStore((s) => Object.values(s.monsters).filter((m) => m.worldIds.includes(world.id)).length);
  const questCount = useStore((s) => Object.values(s.quests).filter((q) => q.worldId === world.id).length);
  const start = world.locations.find((l) => l.id === world.startingLocationId);
  return (
    <Empty icon={<Globe2 size={36} className="text-arcane" />}>
      <div className="font-display text-2xl text-parchment">{world.name}</div>
      <p className="mt-1 font-serif text-parchment/75">{world.description}</p>
      <p className="mt-3 text-xs">
        {world.locations.length} places ({top} top-level){start ? ` · adventures start at ${start.name}` : ""}
      </p>
      <p className="mt-1 text-xs">
        {itemCount} item{itemCount === 1 ? "" : "s"} · {people} character{people === 1 ? "" : "s"} · {beasts} creature{beasts === 1 ? "" : "s"} · {questCount} quest{questCount === 1 ? "" : "s"}
      </p>
      <p className="mt-1 text-xs">Everything can be changed or added to in its own tab. Start an adventure in {world.name} from the Adventures tab.</p>
      <button className="btn-primary mt-4" onClick={onOpen}>
        Open {world.name}
      </button>
    </Empty>
  );
}
