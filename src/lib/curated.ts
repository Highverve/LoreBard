/**
 * The Curated world generator: one page of questions, then every step of the
 * world generator run without stopping to ask. The amounts (items, people,
 * creatures, quests) come from how many places were made. The world is saved
 * after each step with `wizardStep`, so a stopped run picks up where it was.
 */
import { worldCast } from "./scene";
import { generateNameTypes } from "./names";
import type { CatalogItem, CuratedPlan, ID, Location, Road, World, WorldFeel } from "../types";
import { playedCharacters, useStore } from "../store";
import { blankWorld, newId, PALETTE } from "./defaults";
import { blankItem, itemsForWorld } from "./items";
import { carriesFor } from "./creatureitems";
import { blankMonster, monstersForWorld } from "./monsters";
import { blankQuest } from "./quests";
import { generateCharacter, generateCharacterIdeas, generateMonsterIdeas, writeMonster, type ItemDraft } from "./generate";
import { generateQuestIdeas, questMaterials, rewardsTaken, writeQuest, type QuestIdea } from "./questgen";
import { ITEM_CATEGORIES, ROLES, blankPlaces, generateItemSet, generatePlaceTree, generateWorld, loreEntries, placeCounts, withFeel, type PlaceOptions } from "./worldgen";
import { nearestRoads, placesOn } from "./map";
import { writeBatch } from "./batch";
import { generateCalendar } from "./timegen";
import { generateClimate } from "./climategen";
import { generateHistory, generateHolidays } from "./culturegen";
import { generateLandmarks, withLandmarks } from "./landmarkgen";
import { generateRules } from "./rulesgen";
import { spotsForWorld } from "./gathergen";
import { recipesFor } from "./recipegen";
import { barePlaces, furnishWorld, withThings } from "./thinggen";
import { batchEstimate, estimate, left, measured, pictureEstimate, tally } from "./pace";

/** The run's steps, keyed like the world generator's pages (times are kept under the same keys). */
export const CURATED_STAGES = [
  { key: "world", label: "The world" },
  { key: "places", label: "Places" },
  { key: "time", label: "Calendar" },
  { key: "climate", label: "Climate" },
  { key: "culture", label: "Culture" },
  { key: "travel", label: "Landmarks and objects" },
  { key: "rules", label: "Rules" },
  { key: "items", label: "Items" },
  { key: "characters", label: "Characters" },
  { key: "creatures", label: "Creatures" },
  { key: "quests", label: "Quests" },
  { key: "pictures", label: "Pictures" },
] as const;
export type CuratedStage = (typeof CURATED_STAGES)[number]["key"];
/** A stage's number as `wizardStep` counts it. */
const stageNo = (key: CuratedStage) => CURATED_STAGES.findIndex((s) => s.key === key) + 1;

export const blankCurated = (): CuratedPlan => ({ top: [3, 5], depth: 2, pictures: true });

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));
const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const shuffle = <T>(xs: T[]) => [...xs].sort(() => Math.random() - 0.5);

/** The places options a curated run uses: the asked-for top level and depth, a random few inside each. */
export function curatedPlaces(plan: CuratedPlan): PlaceOptions {
  return { ...blankPlaces(), top: plan.top, depth: plan.depth, inside: plan.depth > 2 ? [2, 3] : [2, 4], roads: true };
}

/** Amounts for a world of `places` places (`top` of them top-level), with some chance in them. */
export function curatedTargets(places: number, top: number, feel: WorldFeel): NonNullable<CuratedPlan["targets"]> {
  const companions = "Possible companions";
  return {
    itemsEach: clamp((places / 7) * rand(0.8, 1.25), 2, 5),
    categories: ITEM_CATEGORIES.filter((c) => c.label !== "Quest items" && (places >= 15 || (c.label !== "Tools" && !c.raw))).map((c) => c.label),
    mix: feel.magic < 30 ? "mundane" : feel.magic > 70 ? "magical" : "mixed",
    characters: clamp(places * rand(0.4, 0.6), 4, 30),
    roles: [...shuffle(ROLES.filter((r) => r !== companions)).slice(0, 3 + Math.floor(Math.random() * 3)), companions],
    creatures: clamp((top * 1.5 + places * 0.15) * (0.6 + feel.danger / 100) * rand(0.85, 1.15), 3, 16),
    quests: clamp(places * rand(0.3, 0.4), 3, 14),
    line: places >= 10,
  };
}

/** Rough seconds for a whole run, from the middle of the place range (pictures only if asked). */
export function curatedSeconds(plan: CuratedPlan, feel: WorldFeel): [number, number] {
  const run = (places: number) => {
    const top = Math.round((plan.top[0] + plan.top[1]) / 2);
    const t = { ...curatedTargets(places, top, feel), itemsEach: clamp(places / 7, 2, 5), characters: clamp(places / 2, 4, 30), quests: clamp(places * 0.35, 3, 14) };
    const items = t.itemsEach * t.categories.length;
    const text =
      estimate([["world", 2], ["item", items], ["recipe", items / 3], ["spot", items / 4], ["characterIdea", t.characters], ["creatureIdea", t.creatures], ["questIdea", t.quests]]) +
      batchEstimate("place", places) + (plan.noThings ? 0 : batchEstimate("objects", places - (plan.depth > 1 ? top : 0))) + batchEstimate("character", t.characters) + batchEstimate("creature", t.creatures) + batchEstimate("quest", t.quests);
    const pics = plan.pictures
      ? batchEstimate("picturePrompt", 1 + places + t.characters) + pictureEstimate([["pictureWorld", 1], ["picturePlace", places], ["pictureCharacter", t.characters], ["pictureCreature", t.creatures], ["pictureItem", items]])
      : 0;
    return text + pics;
  };
  const [low, high] = placeCounts(curatedPlaces(plan));
  return [run(low), run(high)];
}

export interface CuratedRun {
  /** The world to carry on with; none makes a new one. */
  worldId: ID | null;
  feel: WorldFeel;
  plan: CuratedPlan;
  /** Names other worlds use, not to be borrowed. */
  avoid: string[];
  signal: AbortSignal;
  onWorld: (id: ID) => void;
  onStage: (stage: CuratedStage) => void;
  onProgress: (line: string) => void;
  /** Draws what's missing; given by the caller (it lives with the pictures page). */
  drawPictures?: (worldId: ID, signal: AbortSignal, onProgress: (line: string) => void) => Promise<void>;
}

/** Runs (or carries on) a curated world. Returns how many things couldn't be written and were left out. */
export async function runCurated(r: CuratedRun): Promise<{ worldId: ID; skipped: number }> {
  const { signal } = r;
  const st = () => useStore.getState();
  const settings = st().settings;
  let worldId = r.worldId;
  const world = () => st().worlds[worldId!];
  let skipped = 0;

  /** Runs one step, adding its time to the world and marking it done (`wizardStep`). */
  const stage = async (key: CuratedStage, step: number, fn: () => Promise<void>) => {
    if (worldId && (world()?.wizardStep ?? 0) >= step) return;
    r.onStage(key);
    const started = Date.now();
    try {
      await fn();
    } finally {
      const w = worldId ? world() : undefined;
      if (w) {
        const time = { ...(w.wizardTime ?? {}), [key]: (w.wizardTime?.[key] ?? 0) + Date.now() - started };
        const done = !signal.aborted && (w.wizardStep ?? 0) < step;
        st().saveWorld({ ...w, wizardTime: time, ...(done && { wizardStep: step }), updatedAt: Date.now() });
      }
    }
    if (signal.aborted) throw new DOMException("Stopped", "AbortError");
  };
  /** Runs a write; one that fails is tried once more, then left out (false) so the rest go on. */
  const retried = async (write: () => Promise<void>): Promise<boolean> => {
    for (let tries = 0; ; tries++) {
      try {
        await write();
        return true;
      } catch (err) {
        if (signal.aborted) throw err;
        if (tries >= 1) {
          console.warn("Curated world: left one out", err);
          skipped++;
          return false;
        }
      }
    }
  };
  const forgiving = <T>(write: (x: T, n: number) => Promise<void>) => (x: T, n: number) => retried(() => write(x, n)).then(() => {});

  // 1. The world: its name picked from the three, its pitch and lore.
  await stage("world", stageNo("world"), async () => {
    r.onProgress("Imagining the world…");
    const d = await measured("world", () => generateWorld(settings, r.feel, signal, r.avoid));
    if (signal.aborted) return;
    const names = d.names.length ? d.names : ["New World"];
    const w: World = { ...blankWorld(), name: names[Math.floor(Math.random() * names.length)], description: d.description, lore: loreEntries(d.lore), feel: r.feel, curated: r.plan, wizardStep: 0, updatedAt: Date.now() };
    st().saveWorld(w);
    worldId = w.id;
    r.onWorld(w.id);
  });
  if (!worldId) throw new Error("The world wasn't made.");
  const plan = world().curated ?? r.plan;

  // 2. Places, level by level, with roads; adventures start in the first land.
  await stage("places", stageNo("places"), async () => {
    const w = world();
    const opts = curatedPlaces(plan);
    const [low, high] = placeCounts(opts);
    const made = await measured(
      "place",
      () =>
        generatePlaceTree({
          settings,
          world: w,
          options: opts,
          signal,
          onBatch: (_, doing) => doing && r.onProgress(`${doing === "the world map" ? "Laying out the world map" : `Imagining ${doing === "the lands of the world" ? doing : `places inside ${doing}`}`} (${low}–${high} places)…`),
        }),
      (all) => all.length,
      true,
    );
    if (signal.aborted) return;
    const now = world();
    const locations: Location[] = [...now.locations, ...made];
    const roads: Road[] = [...(now.roads ?? [])];
    for (const m of new Set(made.map((p) => p.parentId))) roads.push(...nearestRoads(placesOn(locations, m), roads, newId));
    const startingLocationId = now.startingLocationId ?? made.find((p) => !p.parentId)?.id;
    // The amounts for the rest, from how big the world turned out.
    const targets = curatedTargets(locations.length, locations.filter((l) => !l.parentId).length, now.feel ?? r.feel);
    st().saveWorld({ ...now, locations, roads, startingLocationId, curated: { ...plan, targets }, updatedAt: Date.now() });
  });
  const targets = () => world().curated?.targets ?? curatedTargets(world().locations.length, world().locations.filter((l) => !l.parentId).length, r.feel);

  // 3. The calendar, from the lore: everyone made after it gets a birthday on it.
  await stage("time", stageNo("time"), async () => {
    r.onProgress("Writing the calendar…");
    const cal = await retried(async () => {
      const made = await generateCalendar(settings, world(), signal);
      if (!signal.aborted) st().saveWorld({ ...world(), calendar: made, updatedAt: Date.now() });
    });
    if (!cal) r.onProgress("Kept the default calendar");
  });

  // 4. Each region's climate, and the weather only this world has.
  await stage("climate", stageNo("climate"), async () => {
    r.onProgress("Setting the climates…");
    const done = await retried(async () => {
      const made = await generateClimate(settings, world(), signal);
      if (!signal.aborted) st().saveWorld({ ...world(), climate: made, updatedAt: Date.now() });
    });
    if (!done) r.onProgress("Kept the built-in climates");
  });

  // 5. How its people are named, its history, then the holidays that remember it.
  await stage("culture", stageNo("culture"), async () => {
    if (!world().names?.length) {
      r.onProgress("Deciding how people are named…");
      await retried(async () => {
        const names = await generateNameTypes({ settings, world: world(), count: 4, signal });
        if (!signal.aborted) st().saveWorld({ ...world(), names, updatedAt: Date.now() });
      });
    }
    if (signal.aborted) return;
    if (!world().history?.length) {
      r.onProgress("Writing its history…");
      await retried(async () => {
        const history = await generateHistory({ settings, world: world(), count: 8, signal });
        if (!signal.aborted) st().saveWorld({ ...world(), history, updatedAt: Date.now() });
      });
    }
    if (signal.aborted || world().holidays?.length) return;
    r.onProgress("Writing its holidays…");
    await retried(async () => {
      const holidays = await generateHolidays({ settings, world: world(), count: 6, signal });
      if (!signal.aborted) st().saveWorld({ ...world(), holidays, updatedAt: Date.now() });
    });
  });

  // 6. What journeys can come to on its roads, beside the built-in landmarks, and the objects in its places.
  await stage("travel", stageNo("travel"), async () => {
    r.onProgress("Writing its landmarks…");
    await retried(async () => {
      const made = await generateLandmarks({ settings, world: world(), count: 8, signal });
      if (!signal.aborted) st().saveWorld(withLandmarks(world(), made, true));
    });
    if (signal.aborted || (world().curated?.noThings ?? r.plan.noThings)) return;
    const bare = barePlaces(world());
    const learn = tally("objects", true);
    let done = 0;
    const say = () => r.onProgress(`Placing objects (${done} of ${bare.length} places)${left(batchEstimate("objects", bare.length - done))}…`);
    if (bare.length) say();
    await furnishWorld({
      settings,
      world: world(),
      places: bare,
      signal,
      onPlace: (id, things) => {
        st().saveWorld(withThings(world(), id, things));
        done++;
        say();
      },
    });
    learn(done);
  });

  // 7. Its rules, before the goods, people and creatures that go by them.
  await stage("rules", stageNo("rules"), async () => {
    await retried(async () => {
      const rules = await generateRules({ settings, world: world(), signal, own: world().curated?.ownAttributes ?? r.plan.ownAttributes, onStage: (doing) => r.onProgress(doing) });
      if (!signal.aborted) st().saveWorld({ ...world(), rules, updatedAt: Date.now() });
    });
  });

  // 8. Items, kept all at once.
  await stage("items", stageNo("items"), async () => {
    const t = targets();
    const w = world();
    const got: (ItemDraft & { category: string })[] = [];
    const learn = tally("item");
    await generateItemSet({
      settings,
      world: w,
      categories: t.categories,
      mix: t.mix,
      count: t.itemsEach,
      existingNames: itemsForWorld(Object.values(st().items), w.id).map((i) => i.name),
      signal,
      onBatch: (items, doing) => {
        got.push(...items);
        if (doing) r.onProgress(`Making ${doing.toLowerCase()} (${got.length} of ${t.itemsEach * t.categories.length})…`);
      },
    });
    learn(got.length);
    if (signal.aborted) return;
    const now = Date.now();
    const items: CatalogItem[] = got.map((d, i) => ({ ...blankItem([w.id]), name: d.name, description: d.description, kind: d.kind, rarity: d.rarity, value: d.value, dice: d.dice, effect: d.effect, picture: d.picture, createdAt: now + i, updatedAt: now + i }));
    if (items.length) st().saveItems(items);
    // About a third of them can be made. Without any, the things are still there.
    const count = Math.max(4, Math.round(items.length / 3));
    r.onProgress(`Writing ${count} recipes…`);
    await recipesFor({ settings, worldId: w.id, count, signal, onProgress: (n) => r.onProgress(`Writing recipes (${n} of ${count})…`) }).catch((err) => {
      if (!signal.aborted) console.warn("Writing recipes failed", err);
    });
    if (signal.aborted) return;
    const spots = Math.max(6, Math.min(20, Math.round(items.length / 4)));
    r.onProgress(`Writing ${spots} gathering spots…`);
    await spotsForWorld({ settings, worldId: w.id, count: spots, signal, onProgress: (n) => r.onProgress(`Writing gathering spots (${n} of ${spots})…`) }).catch((err) => {
      if (!signal.aborted) console.warn("Writing gathering spots failed", err);
    });
  });

  // 8. Characters: ideas spread over the places, then each written out.
  await stage("characters", stageNo("characters"), async () => {
    const t = targets();
    const w = withFeel(world());
    const have = Object.values(st().characters).filter((c) => c.homes?.some((h) => h.worldId === w.id)).length;
    const need = t.characters - have;
    if (need <= 0) return;
    r.onProgress(`Thinking of ${need} people…`);
    const learn = tally("characterIdea");
    const ideas = await generateCharacterIdeas({
      settings,
      world: w,
      locationIds: w.locations.map((l) => l.id),
      roles: t.roles,
      direction: "A varied cast the player could meet: some friendly, some not, a few who could join the party.",
      count: need,
      existingNames: Object.values(st().characters).map((c) => c.name),
      cast: worldCast(st().characters, w.id),
      signal,
    });
    learn(ideas.length);
    await writeBatch({
      picked: ideas,
      kind: "character",
      nameOf: (i) => i.name,
      signal,
      setRunning: r.onProgress,
      write: forgiving(async (idea) => {
        const c = await generateCharacter({
          world: withFeel(world()),
          locationId: idea.locationId,
          idea,
          direction: "",
          settings,
          existingNames: Object.values(st().characters).map((x) => x.name),
          cast: worldCast(st().characters, w.id),
          catalog: itemsForWorld(Object.values(st().items), w.id),
          signal,
        });
        if (!signal.aborted) st().saveCharacter(c);
      }),
    });
  });

  // 9. Creatures of its lands, every threat from harmless to boss.
  await stage("creatures", stageNo("creatures"), async () => {
    const t = targets();
    const w = withFeel(world());
    const have = monstersForWorld(Object.values(st().monsters), w.id).filter((m) => m.worldIds.includes(w.id));
    const need = t.creatures - have.length;
    if (need <= 0) return;
    r.onProgress(`Thinking of ${need} creatures…`);
    const lands = w.locations.filter((l) => !l.parentId).map((l) => l.name);
    const learn = tally("creatureIdea");
    const ideas = await generateMonsterIdeas({
      settings,
      world: w,
      direction: lands.length ? `Creatures of these lands, wild and otherwise: ${lands.join(", ")}.` : "Creatures of this world, wild and otherwise.",
      count: need,
      threats: ["harmless", "minion", "standard", "elite", "boss"],
      // Places too: told the lands' names, the writer would otherwise name a creature after one.
      existingNames: [...have.map((m) => m.name), ...w.locations.map((l) => l.name)],
      signal,
    });
    learn(ideas.length);
    await writeBatch({
      picked: ideas,
      kind: "creature",
      nameOf: (i) => i.name,
      signal,
      setRunning: r.onProgress,
      write: forgiving(async (idea, n) => {
        const d = await writeMonster(settings, idea, withFeel(world()), signal, Object.values(useStore.getState().monsters).filter((m) => m.worldIds.includes(world().id)));
        const has = await carriesFor(settings, { ...d, worldIds: [w.id] }, withFeel(world()), signal);
        if (signal.aborted) return;
        const now = Date.now();
        st().saveMonster({ ...blankMonster([w.id]), ...d, ...has, color: PALETTE[(have.length + n) % PALETTE.length], createdAt: now, updatedAt: now });
      }),
    });
  });

  // 10. Quests: the world's main story as a quest line (in a big enough world), then side quests and errands.
  await stage("quests", stageNo("quests"), async () => {
    const t = targets();
    const w = withFeel(world());
    const s = st();
    const players = playedCharacters(s);
    const m = questMaterials(w, Object.values(s.characters).filter((c) => !players.has(c.id)), itemsForWorld(Object.values(s.items), w.id), monstersForWorld(Object.values(s.monsters), w.id));
    const mine = () => Object.values(st().quests).filter((q) => q.worldId === w.id);
    const need = t.quests - mine().length;
    if (need <= 0) return;
    const titles = () => mine().map((q) => q.title);
    r.onProgress("Thinking of quests…");
    const learn = tally("questIdea");
    const lineWanted = t.line && !mine().some((q) => q.arc) && need >= 4;
    const line = lineWanted
      ? await generateQuestIdeas({ settings, materials: m, direction: "The world's main story, growing out of the trouble in its lore.", count: 3, line: true, existingTitles: titles(), signal })
      : { ideas: [] as QuestIdea[] };
    const side = await generateQuestIdeas({
      settings,
      materials: m,
      direction: "A mix of side quests and errands spread over the world's places, each its own small story.",
      count: need - line.ideas.length,
      line: false,
      existingTitles: [...titles(), ...line.ideas.map((q) => q.title)],
      signal,
    });
    learn(line.ideas.length + side.ideas.length);
    // A quest line's parts are written in order, each following from the one before; the rest alongside.
    const lineKey = "line";
    const picked = [...line.ideas.map((q) => ({ ...q, line: lineKey })), ...side.ideas.map((q) => ({ ...q, line: undefined as string | undefined }))];
    const before: QuestIdea[] = [];
    let lastId: ID | undefined;
    let wait = Promise.resolve();
    let broken = false;
    await writeBatch({
      picked,
      kind: "quest",
      nameOf: (q) => q.title,
      signal,
      setRunning: r.onProgress,
      write: async (idea) => {
        let done = () => {};
        const mineTurn = idea.line ? wait : undefined;
        if (idea.line) wait = new Promise<void>((res) => (done = res));
        try {
          await mineTurn;
          // A part whose part before was left out is left out too: it would follow from nothing.
          if (idea.line && broken) return;
          const ok = await retried(async () => {
            const body = await writeQuest(settings, idea, m, { before: idea.line ? [...before] : [], reach: "region", takenRewards: rewardsTaken(st().quests, w.id), signal });
            if (signal.aborted) return;
            const q = { ...blankQuest(w.id, idea.tier, w.rules), title: idea.title, hook: idea.hook, giverId: idea.giverId, locationId: idea.locationId, ...body, requires: idea.line && lastId ? [lastId] : [], arc: idea.line ? line.arc : undefined };
            st().saveQuest(q);
            if (idea.line) {
              before.push({ title: idea.title, tier: idea.tier, hook: idea.hook, giverId: idea.giverId, locationId: idea.locationId });
              lastId = q.id;
            }
          });
          if (!ok && idea.line) broken = true;
        } finally {
          done();
        }
      },
    });
  });

  // 11. Pictures of everything, if asked (and pictures are on).
  await stage("pictures", stageNo("pictures"), async () => {
    if (!plan.pictures || !settings.images.enabled || !r.drawPictures) return;
    await r.drawPictures(worldId!, signal, r.onProgress);
  });

  // Done: nothing left to pick up.
  const w = world();
  st().saveWorld({ ...w, wizardStep: undefined, updatedAt: Date.now() });
  return { worldId: w.id, skipped };
}
