import { worldCast } from "../lib/scene";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, Clock, Gem, Globe2, Loader2, MapPin, RefreshCw, Sparkles, Square, Star, Users, Wand2, X } from "lucide-react";
import type { CuratedPlan, ID, Location, Rarity, Road, World, WorldFeel } from "../types";
import { RARITIES, blankItem, coins, itemsForWorld, rarityOf } from "../lib/items";
import { readState, writeState } from "../lib/storage";
import { generateCharacter, generateCharacterIdeas, generateItems, generateMonsterIdeas, writeMonster, type CharacterIdea, type ItemDraft } from "../lib/generate";
import { carriesFor } from "../lib/creatureitems";
import { blankMonster, monstersForWorld } from "../lib/monsters";
import { blankQuest } from "../lib/quests";
import { generateQuestIdeas, questMaterials, replaceQuestIdea, rewardsTaken, writeQuest, type QuestIdea } from "../lib/questgen";
import { PALETTE } from "../lib/defaults";
import {
  CreaturesPage, PicturesPage, QuestsPage, blankCreatureOpts, blankQuestOpts, creatureDirection,
  type CreatureOptions, type QuestOptions, type WizCreature, type WizQuest,
} from "./WorldWizardSteps";
import { playedCharacters, useStore } from "../store";
import { blankWorld, newId } from "../lib/defaults";
import { nearestRoads, placesOn } from "../lib/map";
import {
  BIOMES, ITEM_CATEGORIES, LORE_PARTS, RARITY_MIX, ROLES, generateItemSet, blankFeel, blankPlaces, generatePlaceTree, generatePremise, generateWorld, loreEntries, loreParts, namesInUse, placeCounts, placesInside, rewriteWorldPart, withFeel,
  type LorePart, type PlaceOptions, type RarityMix, type WorldDraft,
} from "../lib/worldgen";
import { LocationTreePicker } from "./LocationTreePicker";
import { Modal } from "./PortraitGrid";
import { RaceSelect } from "./RaceSelect";
import { Field, TextArea } from "./form";
import { CardButtons, Chips, Count, Empty, FeelFields, FoldSection, Range, RunDetail, Split, Tick, splitRunning } from "./wizardParts";
import { WizardThings } from "./ThingEditor";
import { furnishWorld, withThings } from "../lib/thinggen";
import { batchEstimate, duration, durationRange, estimate, left, measured, tally, useBatchEstimate, useEstimate, useLiveRate } from "../lib/pace";
import { drawPictures, type PictureKind } from "../lib/drawMissing";
import { writeBatch } from "../lib/batch";
import { blankCurated } from "../lib/curated";
import { CuratedPage } from "./CuratedWorld";
import { CalendarSummary } from "./CultureView";
import { calendarOf, dateOf, yearDays, yearLabel } from "../lib/calendar";
import { generateCalendar } from "../lib/timegen";
import { climateOf } from "../lib/climate";
import { rebaseCulture } from "../lib/culture";
import { generateClimate } from "../lib/climategen";
import { ClimateSummary } from "./ClimateView";
import { generateHistory, generateHolidays } from "../lib/culturegen";
import { Timeline } from "./HistoryPage";
import { HolidayList } from "./HolidaysPage";
import { NameList } from "./NamesPage";
import { generateNameTypes } from "../lib/names";
import { LandmarkCards, StopsPicker } from "./LandmarksPage";
import { generateLandmarks, withLandmarks } from "../lib/landmarkgen";
import { isBuiltIn, STOPS, travelOf } from "../lib/travel";
import { RaceList } from "./RacesPage";
import { SlotList } from "./SlotsPage";
import { ActionTypeList } from "./ActionTypes";
import { LevelsPage } from "./LevelsPage";
import { WeaponsPage } from "./WeaponsPage";
import { ActionList, AttributeList, BarList, EffectList } from "./RulesView";
import { Tick as TickBox } from "./ruleParts";
import { generateRules } from "../lib/rulesgen";
import { spotsForWorld } from "../lib/gathergen";
import { gatheringOf } from "../lib/gathering";
import { recipesFor } from "../lib/recipegen";
import { craftingOf } from "../lib/recipes";

/** The wizard's pages, in order. `wizardStep` on a world counts the ones saved. */
const STEPS = [
  { key: "world", title: "World", hint: "Its feel, its name and its lore" },
  { key: "places", title: "Places", hint: "Lands, towns and what's inside them" },
  { key: "time", title: "Time", hint: "Its calendar, eras and moons" },
  { key: "climate", title: "Climate", hint: "Its climates and weather" },
  { key: "culture", title: "Culture", hint: "Its names, history and holidays" },
  { key: "travel", title: "Travel", hint: "What lies between its places, and stands in them" },
  { key: "rules", title: "Rules", hint: "Its races, bars, attributes, actions and effects" },
  { key: "items", title: "Items", hint: "Gear, goods and treasures" },
  { key: "characters", title: "Characters", hint: "The people who live there" },
  { key: "creatures", title: "Creatures", hint: "Beasts and monsters" },
  { key: "quests", title: "Quests", hint: "Stories to play" },
  { key: "pictures", title: "Pictures", hint: "Optional: draw it all" },
  { key: "done", title: "Done", hint: "What was made" },
] as const;

/** A page's number as `wizardStep` counts it: saved once it's done. */
const stepNo = (key: (typeof STEPS)[number]["key"]) => STEPS.findIndex((s) => s.key === key) + 1;

/** "about 2 minutes" → "About 2 minutes". */
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/**
 * "Generate a world": a step-by-step wizard. Each step has options, a
 * Generate, and a review; Next saves what's kept into the world, so closing
 * halfway keeps the work and Generate can pick it up again.
 */
/**
 * Everything on the generator's pages that isn't saved into the world yet (drafts, ticks, options),
 * kept in a file as you go (state/wizard-<world id, or "new">.json), so a crash or an accidental
 * close picks up where it was.
 */
interface WizardSession {
  worldId: ID | null;
  page: number;
  savedAt: number;
  feel: WorldFeel;
  draft: WorldDraft | null;
  name: string;
  placeOpts: PlaceOptions;
  places: Location[];
  keep: ID[];
  start: ID | null;
  savedPlaces: ID[];
  itemOpts: ItemOptions;
  items: WizItem[];
  charOpts: CharOptions;
  ideas: WizIdea[];
  creatureOpts: CreatureOptions;
  creatures: WizCreature[];
  questOpts: QuestOptions;
  quests: WizQuest[];
  /** Each quest line's parts already saved, by its key (see `WizQuest.line`). */
  chains?: Record<string, Chain>;
  /** Before several quest lines: the one line's name and saved parts. */
  arc?: string;
  chain?: Chain;
  pictureKinds: PictureKind[];
  /** Prompts written for pictures not drawn yet, by "place:<id>" and the like. */
  picturePrompts?: Record<string, string>;
}
/** A quest line's parts saved so far, and the last one's id. */
type Chain = { ideas: QuestIdea[]; lastId?: ID };
const sessionName = (worldId: ID | null) => `wizard-${worldId ?? "new"}`;

export function WorldWizard({ open, onClose }: { open: boolean; onClose: () => void }) {
  const settings = useStore((s) => s.settings);
  const worlds = useStore((s) => s.worlds);
  const characters = useStore((s) => s.characters);
  /** Names of other worlds and their people, not to be borrowed. */
  const avoid = () => namesInUse(Object.values(worlds).filter((w) => w.id !== worldId), Object.values(characters));
  const saveWorld = useStore((s) => s.saveWorld);
  const setView = useStore((s) => s.setView);

  const [page, setPage] = useState(0);
  /** Curated: one page of questions, then everything made in one go. Custom: step by step, reviewing each. */
  const [mode, setMode] = useState<"curated" | "custom">("curated");
  const [plan, setPlan] = useState<CuratedPlan>(blankCurated);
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
  /** Places this wizard has saved (kept in step with what's ticked if Places is saved again). */
  const [savedPlaces, setSavedPlaces] = useState<ID[]>([]);
  /** The event open to edit on the Culture page. */
  const [openEvent, setOpenEvent] = useState<ID | null>(null);
  /** The landmark open to edit on the Travel page. */
  const [openLandmark, setOpenLandmark] = useState<ID | null>(null);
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
  /** Each quest line's parts saved so far, by line key. */
  const chains = useRef<Record<string, Chain>>({});
  // Step 7
  const [openRule, setOpenRule] = useState<string | null>(null);
  const [ownAttributes, setOwnAttributes] = useState(false);
  const [pictureKinds, setPictureKinds] = useState<PictureKind[]>(["world", "places", "characters", "creatures", "items"]);
  const [picturePrompts, setPicturePrompts] = useState<Record<string, string>>({});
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
  /** Time spent generating on each page (ms), added up over every run; kept on the world. */
  const times = useRef<Record<string, number>>({});
  const [timesShown, setTimesShown] = useState<Record<string, number>>({});
  /** When the run going now started. */
  const [since, setSince] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);

  const reset = () => {
    abort.current?.abort();
    setMode("curated");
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
    chains.current = {};
    setDrawn(0);
    setLastPicture(undefined);
    setPicturePrompts({});
    setRunning(null);
    setError(null);
    times.current = {};
    setTimesShown({});
    setSince(null);
  };
  /** Sessions in files: the one for a world not saved yet ("new"), and one per unfinished world. */
  const [sessions, setSessions] = useState<Record<string, WizardSession>>({});
  useEffect(() => {
    if (!open) return;
    reset();
    const ids = [null, ...Object.values(useStore.getState().worlds).filter((w) => w.wizardStep !== undefined).map((w) => w.id)];
    void Promise.all(ids.map((id) => readState<WizardSession>(sessionName(id)))).then((found) => {
      const out: Record<string, WizardSession> = {};
      found.forEach((f) => f && (out[sessionName(f.worldId)] = f));
      setSessions(out);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Kept in a file as you go (a second after the last change), from the first thing worth keeping.
  const session: WizardSession = {
    worldId, page, savedAt: Date.now(), feel, draft, name, placeOpts, places, keep: [...keep], start, savedPlaces, itemOpts, items, charOpts, ideas, creatureOpts, creatures,
    questOpts, quests, chains: chains.current, pictureKinds, picturePrompts,
  };
  const latest = useRef(session);
  latest.current = session;
  const lastSessionId = useRef<ID | null>(null);
  useEffect(() => {
    // Not for a curated run (it saves into the world as it goes), nor once a world is done.
    if (!open || (!worldId && !draft) || mode === "curated" || STEPS[page].key === "done") return;
    const t = setTimeout(() => {
      const snap = latest.current;
      // The world got saved: its session moves from "new" to the world's own.
      if (snap.worldId && lastSessionId.current === null) void writeState(sessionName(null), null);
      lastSessionId.current = snap.worldId;
      void writeState(sessionName(snap.worldId), { ...snap, savedAt: Date.now() });
    }, 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, worldId, page, feel, draft, name, placeOpts, places, keep, start, savedPlaces, itemOpts, items, charOpts, ideas, creatureOpts, creatures, questOpts, quests, pictureKinds, picturePrompts]);

  /** Puts a saved session back on the pages. */
  const restore = (snap: WizardSession) => {
    setPage(Math.min(snap.page, STEPS.length - 1));
    setFeel({ ...blankFeel(), ...snap.feel });
    setDraft(snap.draft);
    setName(snap.name);
    setPlaceOpts({ ...blankPlaces(), ...snap.placeOpts });
    setPlaces(snap.places ?? []);
    setKeep(new Set(snap.keep ?? []));
    setStart(snap.start ?? null);
    setSavedPlaces(snap.savedPlaces ?? []);
    setItemOpts({ ...blankItemOpts(), ...snap.itemOpts });
    setItems(snap.items ?? []);
    setCharOpts({ ...blankCharOpts(), ...snap.charOpts });
    setIdeas(snap.ideas ?? []);
    setCreatureOpts({ ...blankCreatureOpts(), ...snap.creatureOpts });
    setCreatures(snap.creatures ?? []);
    setQuestOpts({ ...blankQuestOpts(), ...snap.questOpts });
    // Saved before quest lines were kept apart: the ideas were all one line when the box was ticked.
    const old = !snap.chains && snap.questOpts?.line;
    // Ideas from before reach was kept on each: the reach set when they were saved is the best guess.
    setQuests((snap.quests ?? []).map((q) => ({ ...q, ...(old && { line: "line", arc: snap.arc }), reach: q.reach ?? snap.questOpts?.reach, length: q.length ?? (snap.questOpts?.length || undefined) })));
    chains.current = snap.chains ?? (old && snap.chain ? { line: snap.chain } : {});
    if (snap.pictureKinds) setPictureKinds(snap.pictureKinds);
    setPicturePrompts(snap.picturePrompts ?? {});
  };
  /** A world not saved yet, from its session. */
  const resumeNew = (snap: WizardSession) => {
    reset();
    setMode("custom");
    lastSessionId.current = null;
    restore(snap);
  };

  const close = () => {
    abort.current?.abort();
    onClose();
  };

  /** Runs a generation step with Stop, errors and the busy line. */
  const work = async (label: string, fn: (signal: AbortSignal) => Promise<void>) => {
    const key = STEPS[page].key;
    const started = Date.now();
    abort.current = new AbortController();
    setRunning(label);
    setSince(started);
    setError(null);
    try {
      await fn(abort.current.signal);
    } catch (err) {
      if (!abort.current.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(null);
      setSince(null);
      addTime(key, Date.now() - started);
    }
  };
  /** Adds a run's time to its page, and to the world once there is one. */
  const addTime = (key: string, ms: number) => {
    times.current = { ...times.current, [key]: (times.current[key] ?? 0) + ms };
    setTimesShown(times.current);
    const w = worldId ? useStore.getState().worlds[worldId] : undefined;
    if (w) saveWorld({ ...w, wizardTime: times.current, updatedAt: Date.now() });
  };

  // Worlds still being made, to pick up again.
  const unfinished = Object.values(worlds).filter((w) => w.wizardStep !== undefined && w.wizardStep < STEPS.length - 1);
  const resume = (w: World) => {
    reset();
    setMode("custom");
    setWorldId(w.id);
    lastSessionId.current = w.id;
    times.current = w.wizardTime ?? {};
    setTimesShown(times.current);
    setFeel(w.feel ?? blankFeel());
    setDraft({ names: [w.name], description: w.description, lore: loreParts(w.lore) });
    setName(w.name);
    setPage(Math.min(w.wizardStep ?? 0, STEPS.length - 1));
    // Drafts and ticks from last time, on the page it was on.
    const snap = sessions[sessionName(w.id)];
    if (snap) {
      restore(snap);
      setDraft({ names: [w.name], description: w.description, lore: loreParts(w.lore) });
      setName(w.name);
    }
  };

  // ---- Saving each step ----
  const saveWorldStep = () => {
    if (!draft) return;
    const base = world ?? blankWorld();
    const w: World = { ...base, name: name.trim() || draft.names[0] || "New World", description: draft.description, lore: loreEntries(draft.lore, base.lore), feel, wizardStep: Math.max(base.wizardStep ?? 0, stepNo("world")), wizardTime: times.current, updatedAt: Date.now() };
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
    saveWorld({ ...world, locations, roads: [...roads, ...added], startingLocationId: startId, wizardStep: Math.max(world.wizardStep ?? 0, stepNo("places")), updatedAt: Date.now() });
    setSavedPlaces(kept.map((p) => p.id));
  };
  const saveItemsStep = () => {
    if (!world) return;
    const st = useStore.getState();
    const now = Date.now();
    const kept = items.filter((i) => i.keep).map((d, i) => ({ ...blankItem([world.id]), name: d.name, description: d.description, kind: d.kind, rarity: d.rarity, value: d.value, dice: d.dice, effect: d.effect, picture: d.picture, ...(d.material && { material: d.material, tags: d.tags, slot: d.slot }), createdAt: now + i, updatedAt: now + i }));
    if (kept.length) st.saveItems(kept);
    // Saved items are in the catalog now (listed above the new ones); what's left was unticked.
    setItems([]);
    bumpStep(stepNo("items"));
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
          cast: worldCast(useStore.getState().characters, w.id),
          catalog: itemsForWorld(Object.values(st.items), w.id),
          signal,
        });
        if (signal.aborted) return;
        useStore.getState().saveCharacter(c);
        setIdeas((list) => list.filter((x) => x.key !== idea.key));
      },
    });
    if (signal.aborted) return false;
    bumpStep(stepNo("characters"));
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
        const d = await writeMonster(settings, idea, withFeel(w), signal, Object.values(useStore.getState().monsters).filter((m) => m.worldIds.includes(w.id)));
        const has = await carriesFor(settings, { ...d, worldIds: [w.id] }, withFeel(w), signal);
        if (signal.aborted) return;
        const now = Date.now();
        useStore.getState().saveMonster({ ...blankMonster([w.id]), ...d, ...has, color: PALETTE[n % PALETTE.length], createdAt: now, updatedAt: now });
        setCreatures((list) => list.filter((x) => x.key !== idea.key));
      },
    });
    if (signal.aborted) return false;
    bumpStep(stepNo("creatures"));
    return true;
  };
  /** The world's places, people, items and creatures, for quests. */
  const materials = (w: World) => {
    const s = useStore.getState();
    const players = playedCharacters(s);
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
    // Several at a time; a quest line's parts wait for the part before, each following from it.
    const waits = new Map<string, Promise<void>>();
    const broken = new Set<string>();
    await writeBatch({
      picked,
      kind: "quest",
      nameOf: (q) => q.title,
      signal,
      setRunning,
      write: async (idea) => {
        const line = idea.line;
        let done = () => {};
        if (line) {
          const before = waits.get(line);
          waits.set(line, new Promise<void>((r) => (done = r)));
          await before;
        }
        try {
          await writeOne(idea);
        } catch (err) {
          if (line) broken.add(line);
          throw err;
        } finally {
          done();
        }
      },
    });
    async function writeOne(idea: WizQuest) {
        const line = idea.line;
        // A part whose part before failed waits for the next save.
        if (line && broken.has(line)) return;
        const chain = line ? (chains.current[line] ?? { ideas: [] }) : undefined;
        const body = await writeQuest(settings, idea, m, { before: chain?.ideas ?? [], length: idea.length, reach: idea.reach ?? questOpts.reach, takenRewards: rewardsTaken(useStore.getState().quests, w!.id), signal });
        if (signal.aborted) return;
        const q = {
          ...blankQuest(w!.id, idea.tier, w!.rules),
          title: idea.title,
          hook: idea.hook,
          giverId: idea.giverId,
          locationId: idea.locationId,
          ...body,
          requires: chain?.lastId ? [chain.lastId] : [],
          arc: line ? idea.arc : undefined,
        };
        useStore.getState().saveQuest(q);
        if (line && chain) chains.current = { ...chains.current, [line]: { ideas: [...chain.ideas, { title: idea.title, tier: idea.tier, hook: idea.hook, giverId: idea.giverId, locationId: idea.locationId }], lastId: q.id } };
        setQuests((list) => list.filter((x) => x.key !== idea.key));
    }
    if (signal.aborted) return false;
    bumpStep(stepNo("quests"));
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
    // Done: nothing left to pick up.
    void writeState(sessionName(worldId), null);
  };

  const step = STEPS[page];
  const curated = mode === "curated" && page === 0;
  /** A curated run finished: show what was made, as the step-by-step generator's last page does. */
  const curatedDone = (id: ID) => {
    const w = useStore.getState().worlds[id];
    setMode("custom");
    setWorldId(id);
    times.current = w?.wizardTime ?? {};
    setTimesShown(times.current);
    setPage(STEPS.length - 1);
  };
  const canNext = !running && (step.key === "world" ? !!draft && !!(name.trim() || draft.names[0]) : true);
  const keptIdeas = (step.key === "creatures" ? creatures : step.key === "quests" ? quests : ideas).filter((i) => i.keep).length;
  const next = async () => {
    if (step.key === "world") saveWorldStep();
    if (step.key === "places") savePlacesStep();
    if (step.key === "time") bumpStep(stepNo("time"));
    if (step.key === "climate") bumpStep(stepNo("climate"));
    if (step.key === "culture") bumpStep(stepNo("culture"));
    if (step.key === "travel") bumpStep(stepNo("travel"));
    if (step.key === "rules") bumpStep(stepNo("rules"));
    if (step.key === "items") {
      const fresh = items.some((i) => i.keep);
      saveItemsStep();
      if (fresh && world && itemOpts.recipes) {
        const learn = tally("recipe");
        const left = (n: number) => { const secs = batchEstimate("recipe", itemOpts.recipes - n); return secs ? `, ${duration(secs)} left` : ""; };
        await work(`Writing recipes${left(0)}…`, async (signal) => learn(await recipesFor({ settings, worldId: world.id, count: itemOpts.recipes, signal, onProgress: (n) => setRunning(`Writing recipes (${n} of ${itemOpts.recipes})${left(n)}…`) })));
      }
      if (fresh && world && itemOpts.spots) {
        const learn = tally("spot");
        const left = (n: number) => { const secs = batchEstimate("spot", itemOpts.spots - n); return secs ? `, ${duration(secs)} left` : ""; };
        await work(`Writing gathering spots${left(0)}…`, async (signal) => learn(await spotsForWorld({ settings, worldId: world.id, count: itemOpts.spots, signal, onProgress: (n) => setRunning(`Writing gathering spots (${n} of ${itemOpts.spots})${left(n)}…`) })));
      }
    }
    const writer = step.key === "characters" ? saveCharactersStep : step.key === "creatures" ? saveCreaturesStep : step.key === "quests" ? saveQuestsStep : null;
    if (writer) {
      let ok = false;
      await work("Writing…", async (signal) => {
        ok = await writer(signal);
      });
      if (!ok) return;
    }
    if (step.key === "pictures") bumpStep(stepNo("pictures"));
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
          {page === 0 && !worldId && (
            <div className="flex rounded-lg bg-ink-950/70 p-0.5 text-xs">
              {(["curated", "custom"] as const).map((m) => (
                <button
                  key={m}
                  disabled={!!running}
                  title={m === "curated" ? "One page of questions, then the whole world made in one go" : "Step by step: generate, review and keep what you like at each step"}
                  onClick={() => setMode(m)}
                  className={`rounded-md px-3 py-1 capitalize transition-colors ${mode === m ? "bg-ember text-ink-950" : "text-muted hover:text-parchment"}`}
                >
                  {m}
                </button>
              ))}
            </div>
          )}
          {curated ? (
            <span className="text-sm text-muted">The whole world, start to finish</span>
          ) : (
            <span className="text-sm text-muted">
              {step.title} · {step.hint}
            </span>
          )}
          {world && <span className="ml-2 truncate rounded-full bg-arcane/15 px-2 py-0.5 text-xs text-arcane">{world.name}</span>}
          <button className="icon-btn ml-auto" title="Close (what's saved stays saved)" onClick={close}>
            <X size={16} />
          </button>
        </header>

        <div className="min-h-0 flex-1">
          {curated ? (
            <CuratedPage feel={feel} setFeel={setFeel} plan={plan} setPlan={setPlan} avoid={avoid} abort={abort} running={running} setRunning={setRunning} onDone={curatedDone} />
          ) : (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={step.key} className={`h-full ${["time", "climate", "culture", "travel", "rules"].includes(step.key) ? "overflow-y-auto p-5" : ""}`} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.18 }}>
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
                  draftSession={!worldId && !draft ? sessions[sessionName(null)] : undefined}
                  onResumeDraft={resumeNew}
                  onGenerate={() =>
                    work("Imagining the world…", async (signal) => {
                      const d = await measured("world", () => generateWorld(settings, feel, signal, avoid()));
                      setDraft(d);
                      setName(d.names[0] ?? "");
                    })
                  }
                  onIdea={() =>
                    work("Thinking of an idea…", async (signal) => {
                      const idea = await generatePremise(settings, feel, signal, avoid());
                      if (idea) setFeel((f) => ({ ...f, premise: idea }));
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
                  onEdit={(id, patch) => setPlaces((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)))}
                  running={running}
                  onGenerate={() =>
                    work("Imagining places…", async (signal) => {
                      // More places: the ones here (saved or not) stay, and the new ones are told about them.
                      const base = { ...world, locations: [...world.locations.filter((l) => !savedPlaces.includes(l.id)), ...places] };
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
              {step.key === "time" && world && (
                <div className="mx-auto max-w-3xl space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-xl text-parchment">How {world.name} counts time</h3>
                      <p className="text-sm text-muted">
                        Its months or seasons, week, the parts of its day, its eras and moons, from its lore. Everyone made after this gets a birthday on it. Change any of it later in the Culture tab.
                      </p>
                    </div>
                    <button
                      className="btn-primary shrink-0"
                      disabled={!!running}
                      onClick={() =>
                        work("Writing the calendar…", async (signal) => {
                          const made = await generateCalendar(settings, world, signal);
                          if (signal.aborted) return;
                          const w = useStore.getState().worlds[world.id];
                          if (w) saveWorld({ ...w, ...rebaseCulture(calendarOf(w), made, w), calendar: made, updatedAt: Date.now() });
                        })
                      }
                    >
                      <Sparkles size={15} /> {world.calendar ? "Write it again" : "Write the calendar"}
                    </button>
                  </div>
                  <div className={`rounded-2xl border border-white/5 bg-ink-950/30 p-4 ${world.calendar ? "" : "opacity-60"}`}>
                    {!world.calendar && <p className="mb-2 text-xs text-muted">Not written yet: this is the default calendar, used if you go on without one.</p>}
                    <CalendarSummary cal={calendarOf(world)} />
                  </div>
                </div>
              )}
              {step.key === "climate" && world && (
                <div className="mx-auto max-w-3xl space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-xl text-parchment">The weather of {world.name}</h3>
                      <p className="text-sm text-muted">A climate for each region, and some weather only this world has. Adventures roll their weather from it. Change any of it later in the Climate tab.</p>
                    </div>
                    <button
                      className="btn-primary shrink-0"
                      disabled={!!running}
                      onClick={() =>
                        work("Setting the climates…", async (signal) => {
                          const made = await generateClimate(settings, world, signal);
                          if (signal.aborted) return;
                          const w = useStore.getState().worlds[world.id];
                          if (w) saveWorld({ ...w, climate: made, updatedAt: Date.now() });
                        })
                      }
                    >
                      <Sparkles size={15} /> {world.climate ? "Set them again" : "Set the climates"}
                    </button>
                  </div>
                  <div className={`rounded-2xl border border-white/5 bg-ink-950/30 p-4 ${world.climate ? "" : "opacity-60"}`}>
                    {!world.climate && <p className="mb-2 text-xs text-muted">Not set yet: these are built-in climates picked from the regions’ names, used if you go on without.</p>}
                    <ClimateSummary world={world} />
                  </div>
                </div>
              )}
              {step.key === "culture" && world && (
                <div className="mx-auto max-w-3xl space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-xl text-parchment">How {world.name} lives</h3>
                      <p className="text-sm text-muted">How its people are named, a timeline of what made it, and the holidays they keep. Characters made after this follow the names. Click a card to edit it.</p>
                    </div>
                    <button
                      className="btn-primary shrink-0"
                      disabled={!!running}
                      onClick={() =>
                        work("Deciding how people are named…", async (signal) => {
                          // Names already there stay: they may have been edited. They have their own button.
                          const names = world.names?.length ? world.names : await generateNameTypes({ settings, world, count: 4, signal });
                          if (signal.aborted) return;
                          const at = useStore.getState().worlds[world.id];
                          if (at) saveWorld({ ...at, names, updatedAt: Date.now() });
                          setRunning("Writing its history…");
                          const fresh = { ...world, names, history: undefined, holidays: undefined };
                          const history = await generateHistory({ settings, world: fresh, count: 8, signal });
                          if (signal.aborted) return;
                          const now = () => useStore.getState().worlds[world.id];
                          if (now()) saveWorld({ ...now(), history, holidays: undefined, updatedAt: Date.now() });
                          setRunning("Writing its holidays…");
                          const holidays = await generateHolidays({ settings, world: { ...fresh, history }, count: 6, signal });
                          if (!signal.aborted && now()) saveWorld({ ...now(), holidays, updatedAt: Date.now() });
                        })
                      }
                    >
                      <Sparkles size={15} /> {world.history?.length || world.holidays?.length ? "Write history and holidays again" : "Write its names, history and holidays"}
                    </button>
                  </div>
                  {world.names?.length || world.history?.length || world.holidays?.length ? (
                    <>
                      {!!world.names?.length && (
                        <div>
                          <div className="flex items-center justify-between">
                            <h4 className="label">Names</h4>
                            <button
                              className="btn-ghost text-xs"
                              disabled={!!running}
                              onClick={() =>
                                work("Deciding how people are named…", async (signal) => {
                                  const names = await generateNameTypes({ settings, world: { ...world, names: undefined }, count: 4, signal });
                                  const at = useStore.getState().worlds[world.id];
                                  if (!signal.aborted && at) saveWorld({ ...at, names, updatedAt: Date.now() });
                                })
                              }
                            >
                              <RefreshCw size={12} /> Write them again
                            </button>
                          </div>
                          <NameList world={world} run={{ running, start: work }} />
                        </div>
                      )}
                      {!!world.history?.length && (
                        <div>
                          <h4 className="label">History</h4>
                          <Timeline world={world} open={openEvent} setOpen={setOpenEvent} run={{ running, start: work }} />
                        </div>
                      )}
                      {!!world.holidays?.length && (
                        <div>
                          <h4 className="label">Holidays</h4>
                          <HolidayList world={world} run={{ running, start: work }} />
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-muted">Nothing written yet. You can go on without.</p>
                  )}
                </div>
              )}
              {step.key === "travel" && world && (
                <div className="mx-auto max-w-3xl space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-xl text-parchment">On the roads of {world.name}</h3>
                      <p className="text-sm text-muted">Small places that journeys can come to, kept vague until one does. The built-in ones are here already; add some only this world has. Click a card to edit it.</p>
                    </div>
                    <button
                      className="btn-primary shrink-0"
                      disabled={!!running}
                      onClick={() =>
                        work("Writing its landmarks…", async (signal) => {
                          const plain = { ...world, travel: { ...world.travel, landmarks: travelOf(world).landmarks.filter(isBuiltIn) } };
                          const made = await generateLandmarks({ settings, world: plain, count: 8, signal });
                          const w = useStore.getState().worlds[world.id];
                          if (!signal.aborted && w) saveWorld(withLandmarks(w, made, true));
                        })
                      }
                    >
                      <Sparkles size={15} /> {travelOf(world).landmarks.every(isBuiltIn) ? "Write its own" : "Write them again"}
                    </button>
                  </div>
                  <StopsPicker world={world} />
                  <div>
                    <h4 className="label">Landmarks</h4>
                    <LandmarkCards world={world} open={openLandmark} setOpen={setOpenLandmark} run={{ running, start: work }} />
                  </div>
                  <WizardThings
                    world={world}
                    running={!!running}
                    onGenerate={(places) =>
                      work("Placing objects…", async (signal) => {
                        const learn = tally("objects", true);
                        let done = 0;
                        const say = () => setRunning(`Placing objects (${done} of ${places.length} places)${left(batchEstimate("objects", places.length - done))}…`);
                        say();
                        await furnishWorld({
                          settings,
                          world,
                          places,
                          signal,
                          onPlace: (id, things) => {
                            const w = useStore.getState().worlds[world.id];
                            if (w) saveWorld(withThings(w, id, things));
                            done++;
                            say();
                          },
                        });
                        learn(done);
                      })
                    }
                  />
                </div>
              )}
              {step.key === "rules" && world && (
                <div className="mx-auto max-w-3xl space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-xl text-parchment">The rules of {world.name}</h3>
                      <p className="text-sm text-muted">What everyone there has to live with, what they can do, and what can take hold of them. Its items, people and creatures are made to fit. You can go on without: the built-in rules work anywhere.</p>
                    </div>
                    <button
                      className="btn-primary shrink-0"
                      disabled={!!running}
                      onClick={() =>
                        work("Writing its rules…", async (signal) => {
                          const rules = await generateRules({ settings, world, signal, own: ownAttributes, onStage: setRunning });
                          const w = useStore.getState().worlds[world.id];
                          if (!signal.aborted && w) saveWorld({ ...w, rules, updatedAt: Date.now() });
                        })
                      }
                    >
                      <Sparkles size={15} /> {world.rules ? "Write them again" : "Write its rules"}
                    </button>
                  </div>
                  <TickBox on={ownAttributes} onChange={setOwnAttributes} label="Its own attributes, in place of Strength, Dexterity and the rest" />
                  {world.rules && (
                    <>
                      <div className="space-y-2">
                        <h4 className="label">Races</h4>
                        <RaceList world={world} open={openRule} setOpen={setOpenRule} />
                      </div>
                      <SlotList world={world} open={openRule} setOpen={setOpenRule} />
                      <div className="space-y-2">
                        <h4 className="label">Bars</h4>
                        <BarList world={world} open={openRule} setOpen={setOpenRule} />
                      </div>
                      <div className="space-y-2">
                        <h4 className="label">Attributes</h4>
                        <AttributeList world={world} />
                      </div>
                      <div className="space-y-2">
                        <h4 className="label">Actions</h4>
                        <ActionList world={world} open={openRule} setOpen={setOpenRule} />
                      </div>
                      <div className="space-y-2">
                        <h4 className="label">Action types</h4>
                        <ActionTypeList world={world} open={openRule} setOpen={setOpenRule} />
                      </div>
                      <div className="space-y-2">
                        <h4 className="label">Weapons</h4>
                        <WeaponsPage world={world} />
                      </div>
                      <div className="space-y-2">
                        <h4 className="label">Effects</h4>
                        <EffectList world={world} open={openRule} setOpen={setOpenRule} />
                      </div>
                      <div className="space-y-2">
                        <h4 className="label">Levels</h4>
                        <LevelsPage world={world} />
                      </div>
                    </>
                  )}
                </div>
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
                    work(`Making items${left(estimate([["item", itemTotal(itemOpts)]]))}…`, async (signal) => {
                      const st = useStore.getState();
                      const existing = [...itemsForWorld(Object.values(st.items), world.id).map((i) => i.name), ...items.map((i) => i.name)];
                      const learn = tally("item");
                      let made = 0;
                      await generateItemSet({
                        settings,
                        world,
                        categories: itemOpts.categories,
                        mix: itemOpts.mix,
                        rarity: itemOpts.rarity,
                        count: itemOpts.count,
                        existingNames: existing,
                        signal,
                        onBatch: (got, doing) => {
                          made += got.length;
                          if (doing) setRunning(`Making ${doing.toLowerCase()}${left(estimate([["item", itemTotal(itemOpts) - made]]))}…`);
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
                        direction: `One of: ${cat?.ask ?? it.category}, ${cat?.raw ? "" : "that belongs in this world"}. Rarity: ${it.rarity.replace("_", " ")}.`,
                        count: 1,
                        kind: cat?.kind,
                        raw: cat?.raw,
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
                    work(`Thinking of people${left(estimate([["characterIdea", (charOpts.count[0] + charOpts.count[1]) / 2]]))}…`, async (signal) => {
                      const st = useStore.getState();
                      const learn = tally("characterIdea");
                      let made = 0;
                      const where = charOpts.places.length ? charOpts.places : world.locations.map((l) => l.id);
                      await generateCharacterIdeas({
                        settings,
                        world: withFeel(world),
                        locationIds: where,
                        roles: charOpts.roles, race: charOpts.race,
                        direction: charDirection(charOpts),
                        count: charOpts.count[0] + Math.floor(Math.random() * (charOpts.count[1] - charOpts.count[0] + 1)),
                        existingNames: [...Object.values(st.characters).map((c) => c.name), ...ideas.map((i) => i.name)],
                        cast: worldCast(st.characters, world.id),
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
                        roles: charOpts.roles, race: charOpts.race,
                        // The old one's name is in the names to avoid; naming it here gets it written into the new one.
                        direction: charDirection(charOpts),
                        count: 1,
                        existingNames: [...Object.values(st.characters).map((c) => c.name), ...ideas.map((i) => i.name)],
                        cast: worldCast(st.characters, world.id),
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
                        threats: creatureOpts.threats,
                        types: creatureOpts.types,
                        existingNames: [...monstersForWorld(Object.values(st.monsters), world.id).map((m) => m.name), ...creatures.map((c) => c.name), ...world.locations.map((l) => l.name)],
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
                        // Same threat and kind; the old one's name is only in the names to avoid, or it gets written into the new one.
                        direction: creatureDirection(creatureOpts, world),
                        count: 1,
                        threat: c.threat,
                        type: c.type,
                        existingNames: [...monstersForWorld(Object.values(st.monsters), world.id).map((m) => m.name), ...creatures.map((x) => x.name), ...world.locations.map((l) => l.name)],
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
                  savedParts={(line) => chains.current[line]?.ideas.length ?? 0}
                  written={saved.quests}
                  running={running}
                  onGenerate={() =>
                    work(`Thinking of quests${left(estimate([["questIdea", questOpts.count]]))}…`, async (signal) => {
                      const st = useStore.getState();
                      const res = await measured("questIdea", () => generateQuestIdeas({
                        settings,
                        materials: materials(withFeel(world)),
                        direction: questOpts.direction,
                        tier: questOpts.tier || undefined,
                        count: Math.max(questOpts.line ? 2 : 1, questOpts.count),
                        line: questOpts.line,
                        existingTitles: [...Object.values(st.quests).filter((q) => q.worldId === world.id).map((q) => q.title), ...quests.map((q) => q.title)],
                        signal,
                      }), (r) => r.ideas.length);
                      // A quest line's parts share a key and its name; every run adds to the list.
                      const line = questOpts.line ? crypto.randomUUID() : undefined;
                      const fresh = res.ideas.map((g) => ({ ...g, key: crypto.randomUUID(), keep: true, reach: questOpts.reach, length: questOpts.length || undefined, ...(line && { line, arc: res.arc }) }));
                      setQuests((l) => [...l, ...fresh]);
                    })
                  }
                  onRedo={(q) =>
                    work(`Replacing ${q.title}…`, async (signal) => {
                      const st = useStore.getState();
                      // In a quest line, the new part fits between the ones around it (parts already saved come first).
                      const parts = q.line ? [...(chains.current[q.line]?.ideas ?? []), ...quests.filter((x) => x.line === q.line)] : [];
                      const got = await replaceQuestIdea({
                        settings,
                        materials: materials(withFeel(world)),
                        direction: questOpts.direction,
                        old: q,
                        line: q.line ? { arc: q.arc, parts, index: parts.indexOf(q) } : undefined,
                        existingTitles: [...Object.values(st.quests).filter((x) => x.worldId === world.id).map((x) => x.title), ...quests.filter((x) => x.key !== q.key).map((x) => x.title)],
                        signal,
                      });
                      if (got) setQuests((l) => l.map((x) => (x.key === q.key ? { ...got, key: q.key, keep: true, line: q.line, arc: q.arc, reach: q.reach, length: q.length } : x)));
                    })
                  }
                />
              )}
              {step.key === "pictures" && world && (
                <PicturesPage
                  world={world}
                  kinds={pictureKinds}
                  described={Object.keys(picturePrompts).length}
                  setKinds={setPictureKinds}
                  running={running}
                  drawn={drawn}
                  last={lastPicture}
                  onDraw={() =>
                    work("Drawing…", async (signal) => {
                      setDrawn(0);
                      await drawPictures({
                        worldId: world.id,
                        kinds: pictureKinds,
                        signal,
                        prompts: picturePrompts,
                        onPrompts: setPicturePrompts,
                        onProgress: setRunning,
                        onDrawn: (image, label) => {
                          setDrawn((d) => d + 1);
                          setLastPicture({ image, label });
                        },
                      });
                    })
                  }
                />
              )}
              {step.key === "done" && world && (
                <DonePage
                  world={world}
                  times={timesShown}
                  onOpen={() => {
                    setView({ kind: "worlds", editingId: world.id });
                    close();
                  }}
                />
              )}
            </motion.div>
          </AnimatePresence>
          )}
        </div>

        {error && !curated && <p className="mx-5 mb-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

        <footer className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-t border-white/5 px-5 py-3">
          <div className="flex min-w-0 items-center gap-2">
            {page > 0 && step.key !== "done" && (
              <button className="btn-ghost" disabled={!!running} onClick={() => setPage(page - 1)}>
                <ArrowLeft size={14} /> Back
              </button>
            )}
            {running && (
              <span className="flex min-w-0 items-center gap-2 truncate text-sm text-muted" title={running}>
                <Loader2 size={14} className="shrink-0 animate-spin" /> Generating{splitRunning(running).left ? ` · ${splitRunning(running).left}` : "…"}
              </span>
            )}
          </div>
          <div className={`flex items-center gap-2 ${curated ? "invisible" : ""}`} title={STEPS.map((s, i) => `${i + 1}. ${s.title}`).join("\n")}>
            {STEPS.map((s, i) => (
              <span key={s.key} className={`h-2 rounded-full transition-all ${i === page ? "w-6 bg-ember" : i < page ? "w-2 bg-ember/50" : "w-2 bg-white/15"}`} />
            ))}
          </div>
          <div className="flex items-center justify-end gap-3">
            {running && <LiveRate />}
            {!curated && step.key !== "done" && (since || timesShown[step.key]) ? <Elapsed base={timesShown[step.key] ?? 0} since={since} /> : null}
            {running ? (
              <button className="btn-ghost" onClick={() => abort.current?.abort()}>
                <Square size={13} /> Stop
              </button>
            ) : curated ? null : step.key === "done" ? (
              <button className="btn-primary" onClick={close}>
                Close
              </button>
            ) : (
              <button className="btn-primary" disabled={!canNext} onClick={next} title="Saves this step into the world">
                {step.key === "places" && places.length === 0 && world?.locations.length
                  ? "Next"
                  : (step.key === "places" && places.length === 0) || (step.key === "items" && !items.some((i) => i.keep)) || (["characters", "creatures", "quests"].includes(step.key) && !keptIdeas)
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
  /** A world generated but not saved yet, from last time. */
  draftSession?: WizardSession;
  onResumeDraft: (s: WizardSession) => void;
  onGenerate: () => void;
  onIdea: () => void;
  onRewrite: (part: "description" | LorePart) => void;
}) {
  const { feel, draft } = p;
  const worldSecs = useEstimate([["world", 1]]);
  const busy = !!p.running;
  return (
    <Split
      left={
        <>
          {(p.unfinished.length > 0 || p.draftSession) && (
            <div className="rounded-xl border border-arcane/25 bg-arcane/10 p-3 text-xs">
              <div className="mb-1.5 text-arcane">Pick up where you left off</div>
              {p.draftSession && (
                <button className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-parchment hover:bg-white/5" onClick={() => p.onResumeDraft(p.draftSession!)}>
                  <Globe2 size={13} className="text-arcane" /> <span className="flex-1 truncate">{p.draftSession.name || p.draftSession.draft?.names[0] || "A new world"}</span>
                  <span className="text-muted">not saved yet</span>
                </button>
              )}
              {p.unfinished.map((w) => (
                <button key={w.id} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-parchment hover:bg-white/5" onClick={() => p.onResume(w)}>
                  <Globe2 size={13} className="text-arcane" /> <span className="flex-1 truncate">{w.name}</span>
                  <span className="text-muted">next: {STEPS[Math.min(w.wizardStep ?? 0, STEPS.length - 1)].title}</span>
                </button>
              ))}
            </div>
          )}
          <FeelFields feel={feel} setFeel={p.setFeel} busy={busy} onIdea={p.onIdea} />
          <RunDetail running={p.running} />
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
  /** Changes a place being reviewed (its name or description). */
  onEdit: (id: ID, patch: Partial<Location>) => void;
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
  const lowSecs = useEstimate([["place", topLow]]) + useBatchEstimate("place", low - topLow);
  const highSecs = useEstimate([["place", topHigh]]) + useBatchEstimate("place", high - topHigh);
  const busy = !!p.running;
  // Places already in the world (saved earlier, here or in the Worlds tab), not the ones being reviewed.
  const there = useMemo(() => {
    const drafts = new Set(places.map((l) => l.id));
    return p.world.locations.filter((l) => !drafts.has(l.id));
  }, [p.world.locations, places]);
  const thereTop = there.filter((l) => !l.parentId || !there.some((x) => x.id === l.parentId));
  const thereLine = `${there.length} place${there.length === 1 ? "" : "s"} in ${p.world.name}${thereTop.length ? ` (${thereTop.map((l) => l.name).join(", ")}${there.length > thereTop.length ? `, and ${there.length - thereTop.length} inside them` : ""})` : ""}`;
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
              <MapPin size={12} className="shrink-0 text-muted" />
              <input className="min-w-0 flex-1 rounded bg-transparent outline-none focus:bg-white/5" title="Click to edit" value={l.name} onChange={(e) => p.onEdit(l.id, { name: e.target.value })} />
              {p.start === l.id && <span className="rounded-full bg-ember/20 px-1.5 text-[10px] font-normal text-amber-200">start</span>}
            </div>
            <textarea
              className="block w-full resize-none rounded bg-transparent font-serif text-[13px] leading-snug text-parchment/70 outline-none [field-sizing:content] focus:bg-white/5"
              title="Click to edit"
              value={l.description}
              onChange={(e) => p.onEdit(l.id, { description: e.target.value })}
            />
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
          <RunDetail running={p.running} />
          <button className="btn-primary w-full justify-center" disabled={busy} onClick={p.onGenerate}>
            <Wand2 size={14} /> {places.length || there.length ? "Generate more" : "Generate places"}
          </button>
        </>
      }
      right={
        places.length === 0 && !busy ? (
          <Empty icon={<MapPin size={28} className="text-emerald-300" />}>
            {there.length ? (
              <>{thereLine}. Generate more, or go on.</>
            ) : (
              <>Places for {p.world.name}, from its lore and feel. Untick what you don't want, star where adventures start, and redo the inside of any place. Their pictures come later, from the world editor or the last step.</>
            )}
          </Empty>
        ) : (
          <div className="space-y-1.5">
            {there.length > 0 && <p className="mb-3 text-xs text-emerald-300">{thereLine}. New ones below are added to these.</p>}
            {(kids.get(undefined) ?? []).map(node)}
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
  /** One exact rarity for every item, instead of the mix. */
  rarity?: Rarity;
  /** Categories you added (kept when unticked). */
  added?: string[];
  /** How many in each category. */
  count: number;
  /** How many get a recipe once they're saved. */
  recipes: number;
  /** And how many gathering spots are written with them. */
  spots: number;
}
const blankItemOpts = (): ItemOptions => ({ categories: ["Weapons", "Armor & clothing", "Consumables", "Trinkets & jewelry"], mix: "mixed", count: 3, recipes: 8, spots: 8 });
/** Items one run makes: per category, times the categories (three if none are picked). */
const itemTotal = (o: ItemOptions) => o.count * (o.categories.length || 3);
type WizItem = ItemDraft & { category: string; key: string; keep: boolean };

function ItemsPage(p: {
  world: World;
  opts: ItemOptions;
  setOpts: (fn: (o: ItemOptions) => ItemOptions) => void;
  items: WizItem[];
  setItems: (fn: (l: WizItem[]) => WizItem[]) => void;
  /** Names of the world's items already in the catalog. */
  saved: string[];
  running: string | null;
  onGenerate: () => void;
  onRedo: (it: WizItem) => void;
}) {
  const { opts, items } = p;
  const set = (patch: Partial<ItemOptions>) => p.setOpts((o) => ({ ...o, ...patch }));
  const busy = !!p.running;
  const edit = (key: string, patch: Partial<WizItem>) => p.setItems((l) => l.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const cats = [...new Set(items.map((i) => i.category))];
  const secs = useEstimate([["item", itemTotal(opts)]]);
  return (
    <Split
      left={
        <>
          <Field label="Categories" hint="Each picked one gets the number below. Add your own, like daggers or holy relics; × removes one you added.">
            <Chips options={ITEM_CATEGORIES.map((c) => c.label)} value={opts.categories} onChange={(v) => set({ categories: v })} added={opts.added ?? []} onAdded={(v) => set({ added: v })} placeholder="daggers…" />
          </Field>
          <Field label="Rarity" hint="A mix, or pick one below so every item is exactly that rarity.">
            <div className="flex rounded-lg bg-ink-950/70 p-0.5 text-xs">
              {(Object.keys(RARITY_MIX) as RarityMix[]).map((m) => (
                <button
                  key={m}
                  title={RARITY_MIX[m].ask}
                  onClick={() => set({ mix: m, rarity: undefined })}
                  className={`flex-1 rounded-md px-3 py-1 transition-colors ${!opts.rarity && opts.mix === m ? "bg-ember text-ink-950" : "text-muted hover:text-parchment"}`}
                >
                  {RARITY_MIX[m].label}
                </button>
              ))}
            </div>
            <div className="mt-1 grid grid-cols-3 gap-0.5 rounded-lg bg-ink-950/70 p-0.5 text-[11px]">
              {RARITIES.map((r) => (
                <button
                  key={r.key}
                  title={`Every item ${r.label.toLowerCase()} (about ${coins(r.value)})`}
                  onClick={() => set({ rarity: opts.rarity === r.key ? undefined : r.key })}
                  className={`rounded-md px-2 py-1 transition-colors ${opts.rarity === r.key ? `${r.bg} ${r.text} ring-1 ring-current` : `${r.text} opacity-60 hover:opacity-100`}`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </Field>
          <Count label="How many in each category" value={opts.count} onChange={(n) => set({ count: n })} max={20} />
          <Count label="Recipes" value={opts.recipes} onChange={(n) => set({ recipes: n })} min={0} max={40} />
          <Count label="Gathering spots" value={opts.spots} onChange={(n) => set({ spots: n })} min={0} max={40} />
          <p className="text-xs text-muted">
            {itemTotal(opts)} items. Characters made in the next step carry these where they fit. {cap(duration(secs))}.
          </p>
          <RunDetail running={p.running} />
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
            {cats.map((c) => {
              const inCat = items.filter((i) => i.category === c);
              return (
              <FoldSection key={c} title={c} count={inCat.length} kept={inCat.filter((i) => i.keep).length}>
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
              </FoldSection>
              );
            })}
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
  /** Everyone made is of this race. */
  race?: ID;
  /** How many ideas: a number in this range. */
  count: [number, number];
  roles: string[];
  places: ID[];
  direction: string;
}
const blankCharOpts = (): CharOptions => ({ count: [6, 10], roles: ["Merchants", "Innkeepers", "Guards", "Possible companions"], places: [], direction: "" });
type WizIdea = CharacterIdea & { key: string; keep: boolean };

/** The options as one request for the idea writer. */
function charDirection(o: CharOptions) {
  return o.direction.trim() || "A varied cast the player could meet.";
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
  // Ideas grouped by where they live, in the world's order of places; anyone without a place last.
  const groups = useMemo(() => {
    const byId = new Map(world.locations.map((l) => [l.id, l]));
    const out: { id?: ID; name: string; note?: string; ideas: WizIdea[] }[] = [];
    for (const l of world.locations) {
      const here = ideas.filter((i) => i.locationId === l.id);
      if (!here.length) continue;
      const parent = l.parentId ? byId.get(l.parentId) : undefined;
      out.push({ id: l.id, name: parent ? `${l.name} · in ${parent.name}` : l.name, note: l.description, ideas: here });
    }
    const rest = ideas.filter((i) => !i.locationId || !byId.has(i.locationId));
    if (rest.length) out.push({ name: "Anywhere", ideas: rest });
    return out;
  }, [ideas, world.locations]);
  const kept = ideas.filter((i) => i.keep).length;
  const ideaSecs = useEstimate([["characterIdea", (opts.count[0] + opts.count[1]) / 2]]);
  // People already living in each place, to see where the cast is thin.
  const characterList = useStore((s) => s.characters);
  const livingIn = useMemo(() => {
    const m = new Map<ID, number>();
    for (const c of Object.values(characterList)) for (const h of c.homes ?? []) if (h.worldId === world.id) for (const id of h.locationIds) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  }, [characterList, world.id]);
  const eachSecs = useEstimate([["character", 1]]);
  const writeSecs = useBatchEstimate("character", kept);
  return (
    <Split
      left={
        <>
          <Range label="How many" value={opts.count} onChange={(v) => set({ count: v })} max={30} />
          <Field label="Who" hint={opts.roles.length ? "Everyone made is one of the picked kinds." : "None picked: anyone who fits."}>
            <Chips options={ROLES} value={opts.roles} onChange={(v) => set({ roles: v })} placeholder="pirates…" />
          </Field>
          <RaceSelect world={world} value={opts.race} onChange={(race) => set({ race })} any disabled={busy} />
          <Field label="Where" hint={opts.places.length ? "They're spread over the picked places." : "None picked: spread over the whole world."}>
            <LocationTreePicker locations={world.locations} selected={opts.places} onChange={(v) => set({ places: v })} counts={livingIn} note={(n) => `${n} character${n === 1 ? "" : "s"}`} />
          </Field>
          <Field label="Anything else">
            <TextArea value={opts.direction} onChange={(v) => set({ direction: v })} minRows={2} placeholder="e.g. a rival for the player, someone hiding a secret…" />
          </Field>
          <p className="text-xs text-muted">Ideas first: {duration(ideaSecs)}. Their full sheets (stats, gear from the catalog, a greeting) are written when you save: {duration(eachSecs)} each.</p>
          <RunDetail running={p.running} />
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
            {groups.map((g) => (
            <FoldSection key={g.id ?? "anywhere"} title={g.name} note={g.note} count={g.ideas.length} kept={g.ideas.filter((i) => i.keep).length}>
            <div className="grid grid-cols-2 gap-1.5">
              {g.ideas.map((i) => (
                <div key={i.key} className={`group flex items-start gap-2.5 rounded-xl border p-2.5 transition ${i.keep ? "border-ember/25 bg-ink-950/40" : "border-white/5 opacity-45"}`}>
                  <Tick on={i.keep} onClick={() => edit(i.key, { keep: !i.keep })} />
                  <div className="min-w-0 flex-1">
                    <input className="w-full bg-transparent text-sm font-semibold text-parchment outline-none" value={i.name} onChange={(e) => edit(i.key, { name: e.target.value })} />
                    <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted">
                      <span className="text-amber-200/80">{i.title}</span>
                      <span>
                        {i.age} {i.gender}
                      </span>
                    </div>
                    <p className="mt-0.5 font-serif text-[13px] leading-snug text-parchment/70">{i.summary}</p>
                  </div>
                  <CardButtons name={i.name} busy={busy} onRedo={() => p.onRedo(i)} onDelete={() => p.setIdeas((l) => l.filter((x) => x.key !== i.key))} />
                </div>
              ))}
            </div>
            </FoldSection>
            ))}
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

/** 87 s → "1m27s"; 45 s → "45s"; 2 h 3 min → "2h03m". */
function clock(ms: number): string {
  const secs = Math.round(ms / 1000);
  if (secs < 60) return `${secs}s`;
  const m = Math.floor(secs / 60);
  if (m < 60) return `${m}m${String(secs % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`;
}

/** The time spent generating on a page, ticking while a run goes. */
function Elapsed({ base, since }: { base: number; since: number | null }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [since]);
  const ms = base + (since ? Date.now() - since : 0);
  return (
    <span className={`flex items-center gap-1 text-xs tabular-nums ${since ? "text-ember" : "text-muted"}`} title="Time spent generating on this page, all runs added up">
      <Clock size={12} /> {clock(ms)}
    </span>
  );
}

/** Tokens a second, all requests together, while generating. */
function LiveRate() {
  const rate = useLiveRate(true);
  return (
    <span className="text-xs tabular-nums text-muted" title="Tokens a second right now, all requests together">
      {rate ? `${Math.round(rate)} tok/s` : "– tok/s"}
    </span>
  );
}

function DonePage({ world, times, onOpen }: { world: World; times: Record<string, number>; onOpen: () => void }) {
  const top = world.locations.filter((l) => !l.parentId).length;
  const itemList = useStore((s) => s.items);
  const characterList = useStore((s) => s.characters);
  const monsterList = useStore((s) => s.monsters);
  const questList = useStore((s) => s.quests);
  const items = itemsForWorld(Object.values(itemList), world.id).filter((i) => i.worldIds?.includes(world.id));
  const people = Object.values(characterList).filter((c) => c.homes?.some((h) => h.worldId === world.id));
  const beasts = Object.values(monsterList).filter((m) => m.worldIds.includes(world.id));
  const quests = Object.values(questList).filter((q) => q.worldId === world.id);
  const pictures = (world.image ? 1 : 0) + world.locations.filter((l) => l.image).length + people.filter((c) => c.avatar).length + beasts.filter((m) => m.image).length + items.filter((i) => i.icon).length;
  const start = world.locations.find((l) => l.id === world.startingLocationId);
  const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  const rows: { key: string; label: string; made: string }[] = [
    { key: "world", label: "World", made: `${world.name}, its pitch and lore` },
    { key: "places", label: "Places", made: `${n(world.locations.length, "place")} (${top} top-level), ${n(world.roads?.length ?? 0, "road")}` },
    { key: "time", label: "Time", made: world.calendar ? `A calendar of ${yearDays(world.calendar)} days, ${n(world.calendar.moons.length, "moon")}; it is ${yearLabel(world.calendar, dateOf(world.calendar, world.calendar.present).year)}` : "The default calendar" },
    { key: "climate", label: "Climate", made: world.climate ? n(world.climate.climates.length, "climate") : `Built-in: ${climateOf(world).climates.map((c) => c.name.toLowerCase()).join(", ")}` },
    { key: "culture", label: "Culture", made: world.names?.length || world.history?.length || world.holidays?.length ? `${n(world.names?.length ?? 0, "kind")} of names, ${n(world.history?.length ?? 0, "event")} of history, ${n(world.holidays?.length ?? 0, "holiday")}` : "None" },
    { key: "travel", label: "Travel", made: `${n(travelOf(world).landmarks.length, "landmark")} (${travelOf(world).landmarks.filter((l) => !isBuiltIn(l)).length} its own); journeys: ${STOPS.find((s) => s.key === travelOf(world).stops)!.label.toLowerCase()}; ${n(world.locations.reduce((t, l) => t + (l.things?.length ?? 0), 0), "object")}` },
    { key: "rules", label: "Rules", made: world.rules ? `${n(world.rules.races?.length ?? 1, "race")}, ${n(world.rules.bars.length, "bar")}, ${n(world.rules.actions.length, "action")}, ${n(world.rules.effects.length, "effect")}; ${world.rules.attributes.length ? `its own ${world.rules.attributes.length} attributes` : "the classic six attributes"}` : "Built-in" },
    { key: "items", label: "Items", made: `${n(items.length, "item")}, ${n(craftingOf(world).recipes.length, "recipe")}, ${n(gatheringOf(world).spots.length, "gathering spot")}` },
    { key: "characters", label: "Characters", made: n(people.length, "character") },
    { key: "creatures", label: "Creatures", made: n(beasts.length, "creature") },
    { key: "quests", label: "Quests", made: n(quests.length, "quest") },
    { key: "pictures", label: "Pictures", made: n(pictures, "picture") },
  ];
  const total = rows.reduce((t, r) => t + (times[r.key] ?? 0), 0);
  return (
    <Empty icon={<Globe2 size={36} className="text-arcane" />}>
      <div className="font-display text-2xl text-parchment">{world.name}</div>
      <p className="mt-1 font-serif text-parchment/75">{world.description}</p>
      <table className="mx-auto mt-4 text-left text-xs">
        <thead>
          <tr className="text-muted">
            <th className="pr-6 pb-1 font-normal">Step</th>
            <th className="pr-6 pb-1 font-normal">Made</th>
            <th className="pb-1 text-right font-normal">Time</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-white/5">
              <td className="py-1 pr-6 text-parchment">{r.label}</td>
              <td className="py-1 pr-6 text-parchment/80">{r.made}</td>
              <td className="py-1 text-right tabular-nums text-parchment/80">{times[r.key] ? clock(times[r.key]) : "–"}</td>
            </tr>
          ))}
          <tr className="border-t border-white/10">
            <td className="pt-1.5 pr-6 font-semibold text-parchment">Total</td>
            <td className="pt-1.5 pr-6" />
            <td className="pt-1.5 text-right font-semibold tabular-nums text-parchment">{total ? clock(total) : "–"}</td>
          </tr>
        </tbody>
      </table>
      {start && <p className="mt-3 text-xs">Adventures start at {start.name}.</p>}
      <p className="mt-1 text-xs">Everything can be changed or added to in its own tab. Start an adventure in {world.name} from the Adventures tab.</p>
      <button className="btn-primary mt-4" onClick={onOpen}>
        Open {world.name}
      </button>
    </Empty>
  );
}
