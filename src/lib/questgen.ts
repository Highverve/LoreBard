/**
 * "Generate quests": a quick list of ideas (title, tier, hook, giver, place),
 * then full steps and rewards written only for the ones kept. Quests are
 * built from the world as it is: its places, the people who live there, the
 * item catalog and the bestiary.
 */
import { loreOf } from "./lore";
import { xpRules } from "./levels";
import type { CatalogItem, Character, ID, Location, Monster, Quest, QuestStep, QuestTier, Rarity, Settings, StepKind, World } from "../types";
import { completeJSON } from "./llm";
import { newId } from "./defaults";
import { QUEST_TIERS, STEP_KINDS, reachArea, stepRange, tierInfo, type QuestLength, type QuestReach } from "./quests";

const str = { type: "string" } as const;
const int = { type: "integer" } as const;

const firstSentence = (s: string) => (s.split(/(?<=[.!?])\s/)[0] ?? "").trim();
const norm = (s: string) => s.trim().toLowerCase();
/**
 * Does a step's goal or ways through name this thing: its full name, or every
 * main word of it? One shared word is not enough: "Celestine sealing" is not
 * the Celestine Keysword.
 */
const mentions = (s: { goal: string; approaches?: string[] }, name?: string) => {
  if (!name?.trim()) return false;
  const text = norm(`${s.goal} ${(s.approaches ?? []).join(" ")}`);
  const words = norm(name).replace(/^the /, "").split(/[^a-z']+/).filter((w) => w.length > 3);
  return text.includes(norm(name)) || (words.length > 0 && words.every((w) => text.includes(w)));
};

/** The rarest reward item each tier gives: an errand never hands out a very rare relic. */
const TOP_RARITY: Record<QuestTier, Rarity[]> = {
  errand: ["common", "uncommon"],
  side: ["common", "uncommon", "rare"],
  main: ["common", "uncommon", "rare", "very_rare"],
};

/** Items already given as rewards by the world's other quests, so new quests pick others. */
export function rewardsTaken(quests: Record<ID, Quest> | Quest[], worldId: ID, skipId?: ID): ID[] {
  return Object.values(quests)
    .filter((q) => q.worldId === worldId && q.id !== skipId)
    .flatMap((q) => q.reward?.itemIds ?? []);
}

/** What a quest may be built from. */
export interface QuestMaterials {
  world: World;
  places: Location[];
  cast: Character[];
  catalog: CatalogItem[];
  bestiary: Monster[];
}

/**
 * The places to build in (the picked ones and everything inside them, or the
 * whole world), and the people found there (or anywhere in the world).
 */
export function questMaterials(world: World, characters: Character[], catalog: CatalogItem[], bestiary: Monster[], placeIds: ID[] = []): QuestMaterials {
  const inside = (id: ID): ID[] => [id, ...world.locations.filter((l) => l.parentId === id).flatMap((l) => inside(l.id))];
  const ids = new Set(placeIds.flatMap(inside));
  const places = placeIds.length ? world.locations.filter((l) => ids.has(l.id)) : world.locations;
  const home = (c: Character) => c.homes?.find((h) => h.worldId === world.id);
  const cast = characters.filter((c) => {
    const h = home(c);
    return !!h && (!placeIds.length || !h.locationIds.length || h.locationIds.some((l) => ids.has(l)));
  });
  return { world, places, cast, catalog, bestiary };
}

function materialsBlock(m: QuestMaterials, withThings: boolean): string {
  const placeName = (id?: ID) => m.world.locations.find((l) => l.id === id)?.name;
  const where = (c: Character) => {
    const at = c.homes?.find((h) => h.worldId === m.world.id)?.locationIds.map(placeName).filter(Boolean) ?? [];
    return at.length ? `at ${at.join(", ")}` : "anywhere";
  };
  const parts = [
    `## World: ${m.world.name}\n${m.world.description}${loreOf(m.world) ? `\n\n${loreOf(m.world).slice(0, 1500)}` : ""}`,
    `## Places\n${m.places.map((l) => `- ${l.name}${l.parentId && placeName(l.parentId) ? ` (in ${placeName(l.parentId)})` : ""}: ${firstSentence(l.description)}`).join("\n") || "(none listed)"}`,
    `## People\n${m.cast.map((c) => `- ${c.name} (${c.stats.className}), ${where(c)}: ${firstSentence(c.description)}`).join("\n") || "(none listed)"}`,
  ];
  if (withThings) {
    if (m.catalog.length) parts.push(`## Items\n${m.catalog.map((i) => `- ${i.name} (${i.kind}, ${i.rarity ?? "common"})`).join("\n")}`);
    if (m.bestiary.length) parts.push(`## Creatures\n${m.bestiary.map((b) => `- ${b.name} (${b.threat} ${b.type})`).join("\n")}`);
  }
  return parts.join("\n\n");
}

/** Up to 60 names for a schema enum, plus "" for none. */
const choices = (names: string[]) => [...new Set(names.filter(Boolean))].slice(0, 60).concat("");
const byName = <T extends { name: string; id: ID }>(list: T[], name?: string) => (name ? list.find((x) => norm(x.name) === norm(name))?.id : undefined);

export interface QuestIdea {
  title: string;
  tier: QuestTier;
  hook: string;
  giverId?: ID;
  locationId?: ID;
}

export interface QuestIdeasArgs {
  settings: Settings;
  materials: QuestMaterials;
  /** What they should be about. */
  direction: string;
  /** Every idea this tier, or chosen per idea. */
  tier?: QuestTier;
  count: number;
  /** Parts of one story, in order (a quest line), instead of separate quests. */
  line: boolean;
  existingTitles: string[];
  signal?: AbortSignal;
}

/** First pass: titles, hooks, givers and places, cheap enough to pick from. */
export async function generateQuestIdeas(args: QuestIdeasArgs): Promise<{ arc?: string; ideas: QuestIdea[] }> {
  const { settings, materials: m, direction, tier, count, line, signal } = args;
  const giverNames = choices(m.cast.map((c) => c.name));
  const placeNames = choices(m.places.map((l) => l.name));
  const tierLine = tier
    ? `- tier: always ${tier}.`
    : `- tier: ${QUEST_TIERS.map((t) => `${t.key} (${t.about})`).join("; ")}. ${line ? "A quest line is main or side quests." : "Mostly side quests and errands unless asked."}`;
  type Reply = { arc?: string; quests: { title: string; tier: QuestTier; hook: string; giver: string; place: string }[] };
  const taken = new Set(args.existingTitles.map(norm));
  const ask = (count: number) => completeJSON<Reply>({
    profile: settings.chatModel,
    signal,
    schemaName: "quest_ideas",
    // Room to finish: long names and hooks in a big world ran past a tighter limit, and a reply cut short is lost whole.
    maxTokens: 200 * count + 300,
    temperature: 0.9,
    schema: {
      type: "object",
      properties: {
        ...(line && { arc: str }),
        quests: {
          type: "array",
          minItems: count,
          maxItems: count,
          items: {
            type: "object",
            properties: {
              title: str,
              tier: { type: "string", enum: line ? ["main", "side"] : QUEST_TIERS.map((t) => t.key) },
              hook: str,
              giver: { type: "string", enum: giverNames },
              place: { type: "string", enum: placeNames },
            },
            required: ["title", "tier", "hook", "giver", "place"],
          },
        },
      },
      required: line ? ["arc", "quests"] : ["quests"],
    },
    messages: [
      {
        role: "system",
        content: `You plan quests for a tabletop-style fantasy roleplay game, built from the world below: its places, the people who live in them, its items and creatures.
${
  line
    ? `Write ONE story told in ${count} parts (a quest line), in the order they are played. Each part is its own quest that follows from the one before and raises the stakes; the last part resolves the story.
- arc: the quest line's name, 2-5 words.`
    : `List ${count} different quests that fit the request. Vary them: different givers, places and kinds of task.`
}
- title: 2-6 words, Title Case, evocative but clear.
${tierLine}
- hook: 1-2 sentences, what the giver wants and why it matters, as the player first hears it.
- giver: who offers it, from People (pick someone whose role and place fit), or "" if it's found rather than given.
- place: where it starts, from Places (usually where the giver is).
${taken.size ? "Every quest is NEW: never one of the quests the world already has (listed at the end), nor a title close to one of theirs." : ""}`,
      },
      {
        role: "user",
        // Listed apart, after the request: a list of titles in the instructions got copied back as the answer.
        content: `${materialsBlock(m, false)}\n\n## Request\n${direction.trim() || "Quests that fit this world and its people."}${
          taken.size ? `\n\n## Quests the world already has (do not repeat these)\n${[...args.existingTitles, ...extra].slice(-60).map((t) => `- ${t}`).join("\n")}` : ""
        }`,
      },
    ],
  });
  // Titles already used get thrown away, so a run asks again for the ones it lost (up to three tries);
  // a reply cut short or garbled counts as a try.
  const extra: string[] = [];
  const ideas: QuestIdea[] = [];
  let res: Reply = { quests: [] };
  let lastError: unknown;
  for (let attempt = 0; attempt < 3 && ideas.length < count && !signal?.aborted; attempt++) {
    try {
      res = await ask(line ? count : count - ideas.length);
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err;
      continue;
    }
    collect(res);
    // A quest line is one story: its parts aren't asked for again one by one.
    if (line) break;
  }
  if (!ideas.length && lastError) throw lastError;
  function collect(r: Reply) {
  for (const q of r.quests ?? []) {
    const title = q.title?.trim();
    if (!title || (!line && taken.has(norm(title)))) {
      if (title) extra.push(title);
      continue;
    }
    taken.add(norm(title));
    const giverId = byName(m.cast, q.giver);
    const homeOf = giverId ? m.cast.find((c) => c.id === giverId)?.homes?.find((h) => h.worldId === m.world.id)?.locationIds[0] : undefined;
    ideas.push({
      title,
      tier: tier ?? (QUEST_TIERS.some((t) => t.key === q.tier) ? q.tier : "side"),
      hook: q.hook?.trim() ?? "",
      giverId,
      locationId: byName(m.places, q.place) ?? homeOf,
    });
    extra.push(title);
  }
  }
  if (!ideas.length && !signal?.aborted) throw new Error("No new quests came back (all were empty or repeated titles). Try again, or change what they're about.");
  return { arc: line ? res.arc?.trim() || ideas[0]?.title : undefined, ideas };
}

export interface ReplaceQuestArgs {
  settings: Settings;
  materials: QuestMaterials;
  direction: string;
  /** The quest being replaced: its title is avoided, its tier kept unless `tier` says otherwise. */
  old: QuestIdea;
  tier?: QuestTier;
  /** Its quest line, in play order with the one being replaced among them (at `index`); empty for a quest on its own. */
  line?: { arc?: string; parts: QuestIdea[]; index: number };
  existingTitles: string[];
  signal?: AbortSignal;
}

/**
 * A new quest in place of one: on its own, just a different quest; in a quest
 * line, a new version of that part that follows from the parts before it and
 * leads into the ones after. The old one's content isn't shown to the model,
 * or it comes back reworded.
 */
export async function replaceQuestIdea(args: ReplaceQuestArgs): Promise<QuestIdea | undefined> {
  const { settings, materials: m, direction, old, line, signal } = args;
  const tier = args.tier ?? old.tier;
  const giverNames = choices(m.cast.map((c) => c.name));
  const placeNames = choices(m.places.map((l) => l.name));
  const inLine = !!line && line.parts.length > 1;
  const story = inLine
    ? line!.parts
        .map((p, i) => (i === line!.index ? `${i + 1}. (THIS PART: write it new)` : `${i + 1}. ${p.title}: ${p.hook}`))
        .join("\n")
    : "";
  const res = await completeJSON<{ title: string; hook: string; giver: string; place: string }>({
    profile: settings.chatModel,
    signal,
    schemaName: "quest_idea",
    maxTokens: 400,
    temperature: 0.9,
    schema: {
      type: "object",
      properties: { title: str, hook: str, giver: { type: "string", enum: giverNames }, place: { type: "string", enum: placeNames } },
      required: ["title", "hook", "giver", "place"],
    },
    messages: [
      {
        role: "system",
        content: `You plan quests for a tabletop-style fantasy roleplay game, built from the world below: its places, the people who live in them, its items and creatures.
${
  inLine
    ? `Write part ${line!.index + 1} of the quest line${line!.arc ? ` "${line!.arc}"` : ""} below, a ${tier} quest. It must follow from the parts before it and set up the parts after it, so the story still runs in order${line!.index === line!.parts.length - 1 ? "; as the last part, it resolves the story" : ""}.`
    : `Write one ${tier} quest that fits the request.`
}
- title: 2-6 words, Title Case, evocative but clear.
- hook: 1-2 sentences, what the giver wants and why it matters, as the player first hears it.
- giver: who offers it, from People (pick someone whose role and place fit), or "" if it's found rather than given.
- place: where it starts, from Places (usually where the giver is).
Do not reuse these titles: ${[old.title, ...args.existingTitles.slice(-40)].join(", ")}.`,
      },
      {
        role: "user",
        content: `${materialsBlock(m, false)}\n\n${inLine ? `## The quest line\n${story}\n\n` : ""}## Request\n${direction.trim() || "A quest that fits this world and its people."}`,
      },
    ],
  });
  const title = res.title?.trim();
  if (!title) return undefined;
  const giverId = byName(m.cast, res.giver);
  const homeOf = giverId ? m.cast.find((c) => c.id === giverId)?.homes?.find((h) => h.worldId === m.world.id)?.locationIds[0] : undefined;
  return { title, tier, hook: res.hook?.trim() ?? "", giverId, locationId: byName(m.places, res.place) ?? homeOf };
}

export interface QuestBody {
  notes: string;
  steps: QuestStep[];
  reward: { coins: number; xp: number; itemIds: ID[] };
}

/**
 * Second pass: the steps (each a goal, with ways through when there's more
 * than one), the DM's notes and the reward. `before` are the earlier parts
 * of a quest line, so this one follows from them.
 */
export interface WriteQuestOptions {
  /** Earlier parts of its quest line. */
  before?: QuestIdea[];
  /** Later parts of its quest line, when one in the middle is written again. */
  after?: QuestIdea[];
  length?: QuestLength;
  /** How far from where it starts the steps may go. Default: the whole world. */
  reach?: QuestReach;
  /** Items other quests already give (see `rewardsTaken`); these are left out of its reward. */
  takenRewards?: ID[];
  signal?: AbortSignal;
}

export async function writeQuest(settings: Settings, idea: QuestIdea, all: QuestMaterials, opts: WriteQuestOptions = {}): Promise<QuestBody> {
  const { before = [], after = [], signal } = opts;
  const t = tierInfo(idea.tier);
  const xp = xpRules(all.world.rules)[idea.tier];
  const range = stepRange(idea.tier, opts.length);
  // Ask for an exact count, picked in the range: given a range, the model always wrote the fewest.
  const count = range[0] + Math.floor(Math.random() * (range[1] - range[0] + 1));
  // Keep to the places within reach, and the people who live there (or anywhere).
  const start = idea.locationId ?? (idea.giverId ? all.cast.find((c) => c.id === idea.giverId)?.homes?.find((h) => h.worldId === all.world.id)?.locationIds[0] : undefined);
  const area = reachArea(all.world.locations, start, opts.reach ?? "world");
  const areaIds = new Set(area.map((l) => l.id));
  const m: QuestMaterials = {
    ...all,
    places: area,
    cast: all.cast.filter((c) => {
      const at = c.homes?.find((h) => h.worldId === all.world.id)?.locationIds ?? [];
      return c.id === idea.giverId || !at.length || at.some((l) => areaIds.has(l));
    }),
  };
  const within = area.length < all.world.locations.length ? all.world.locations.find((l) => l.id === start) : undefined;
  const placeName = (id?: ID) => m.world.locations.find((l) => l.id === id)?.name;
  const giver = m.cast.find((c) => c.id === idea.giverId);
  // Reward items: the tier's rarities, and ones no other quest gives yet (all of the tier's, if every one is taken).
  const fits = all.catalog.filter((i) => TOP_RARITY[idea.tier].includes(i.rarity ?? "common"));
  const taken = new Set(opts.takenRewards ?? []);
  const fresh = fits.filter((i) => !taken.has(i.id));
  // Shuffled and cut to what fits in a list, so a big catalog doesn't always offer its first items.
  const rewardPool = (fresh.length >= 4 ? fresh : fits)
    .map((i) => [Math.random(), i] as const)
    .sort((x, y) => x[0] - y[0])
    .map(([, i]) => i)
    .slice(0, 59);
  // Side matters to come across on the way: none for an errand of a step or two.
  const extras = idea.tier === "main" ? 1 + Math.floor(Math.random() * 2) : idea.tier === "side" ? 1 : 0;
  const r = await completeJSON<{
    notes: string;
    bonus?: { goal: string; after: number; place: string }[];
    steps: { kind: StepKind; goal: string; approaches: string[]; place: string; person: string; item: string; creature: string }[];
    reward: { coins: number; xp: number; items: string[] };
  }>({
    profile: settings.chatModel,
    signal,
    schemaName: "quest",
    maxTokens: 400 + 250 * count + 90 * extras,
    temperature: 0.8,
    schema: {
      type: "object",
      properties: {
        notes: str,
        steps: {
          type: "array",
          minItems: count,
          maxItems: count,
          items: {
            type: "object",
            properties: {
              kind: { type: "string", enum: STEP_KINDS.map((k) => k.key) },
              goal: str,
              approaches: { type: "array", maxItems: 4, items: str },
              place: { type: "string", enum: choices(m.places.map((l) => l.name)) },
              person: { type: "string", enum: choices(m.cast.map((c) => c.name)) },
              item: { type: "string", enum: choices(m.catalog.map((i) => i.name)) },
              creature: { type: "string", enum: choices(m.bestiary.map((b) => b.name)) },
            },
            required: ["kind", "goal", "approaches", "place", "person", "item", "creature"],
          },
        },
        ...(extras && {
          bonus: {
            type: "array",
            minItems: extras,
            maxItems: extras,
            items: { type: "object", properties: { goal: str, after: int, place: { type: "string", enum: choices(m.places.map((l) => l.name)) } }, required: ["goal", "after", "place"] },
          },
        }),
        reward: {
          type: "object",
          properties: { coins: int, xp: int, items: { type: "array", maxItems: 2, items: { type: "string", enum: choices(rewardPool.map((i) => i.name)) } } },
          required: ["coins", "xp", "items"],
        },
      },
      required: ["notes", "steps", ...(extras ? ["bonus"] : []), "reward"],
    },
    messages: [
      {
        role: "system",
        content: `You write quests for a tabletop-style fantasy roleplay game, built from the world below. Flesh out the quest given.
- steps: exactly ${count} step${count === 1 ? "" : "s"}, in the order they're done. Each is a GOAL, not a script: what has to happen, not how ("Get into the Vault", "Learn who forged the seal", "Bring the ledger to Mira").
  The heroes have already been given the quest: never a step that only meets, talks to or accepts the job from the giver. The steps carry the whole quest to its end: the last step is the one that finishes it (the thing found, brought back, stopped or settled), never "travel there" or "learn where it is".${
    count === 1 ? `\n  With one step, that step is the whole ${t.label.toLowerCase()} from start to finish ("Bring Thea the compass from the Canopy Bridge", not "Travel to the Canopy Bridge").` : ""
  }
  kind: ${STEP_KINDS.map((k) => `${k.key} (${k.label.toLowerCase()})`).join(", ")}.
  approaches: when a step has more than one way through (getting in somewhere, getting past someone, finding something out, winning someone over), 2-4 different ways (talk, a bribe, force, stealth, magic, a back way, a favour). Empty when there's one obvious way.
  place: where the step itself happens (where the heroes go to do it), not where the quest was given; "" when it isn't one of the places listed.
  person, item, creature: who or what the step points at, from the lists below when one fits; "" when none fits or it's something new (then name it in the goal).
  item and creature: ONLY when the step is about that very thing (the item is what's fetched or delivered, the creature is what's fought). Never to decorate a step.
${within ? `  Keep every step in or near ${within.name}: the places listed are the only ones in reach.\n` : ""}  Use the world's people and places; the giver's own place and people near them make good first steps. Never a step that only repeats the one before.
${
          extras ? `- bonus: exactly ${extras}, a side matter the heroes aren't told of but may come across on the way: another end to things, someone to spare or help, a truth behind the job ("Learn who paid the thieves", "Free the caged birds"). The quest finishes without it, and it's never one of the steps, nor a part of one. after: the number of the step it can come up in. place: where, "" when anywhere.\n` : ""
        }- notes: 2-4 sentences for the DM only: what's really going on, a twist or complication, how it can fail softly (it goes on another way) and what would make it fail outright.
- reward: ${t.label.toLowerCase()} rewards are usually about ${t.coins} coins and ${xp} XP (XP is per level of each hero, so keep it near that); scale them to the danger. items: 0-2 from the reward items below, only if they fit; leave it empty rather than repeat what other quests give.`,
      },
      {
        role: "user",
        content: `${materialsBlock(m, true)}\n\n## Reward items (fit for ${t.label.toLowerCase()}s, not given by other quests)\n${rewardPool.map((i) => i.name).join(", ") || "(none)"}\n\n${
          before.length ? `## Earlier parts of this quest line\n${before.map((b, i) => `${i + 1}. ${b.title}: ${b.hook}`).join("\n")}\n\n` : ""
        }${
          after.length ? `## Later parts of this quest line (this quest leads into them)\n${after.map((b, i) => `${before.length + i + 2}. ${b.title}: ${b.hook}`).join("\n")}\n\n` : ""
        }## The quest\n${idea.title} (${t.label})${giver ? `, given by ${giver.name}` : ""}${placeName(idea.locationId) ? `, starting at ${placeName(idea.locationId)}` : ""}.\n${idea.hook}`,
      },
    ],
  });
  const steps: QuestStep[] = (r.steps ?? [])
    .filter((s) => s.goal?.trim())
    .map((s) => ({
      id: newId(),
      kind: STEP_KINDS.some((k) => k.key === s.kind) ? s.kind : "other",
      goal: s.goal.trim(),
      approaches: (s.approaches ?? []).map((a) => a.trim()).filter(Boolean).slice(0, 4),
      locationId: byName(m.world.locations, s.place),
      characterId: byName(m.cast, s.person),
      // Only when the step actually names it: the model tends to attach things at random.
      itemId: mentions(s, s.item) ? byName(m.catalog, s.item) : undefined,
      monsterId: mentions(s, s.creature) ? byName(m.bestiary, s.creature) : undefined,
    }));
  // Each side matter goes behind the step it can come up in, and never last: by then the quest is over.
  const main = [...steps];
  for (const b of (r.bonus ?? []).slice(0, extras)) {
    if (!b.goal?.trim() || !main.length || main.some((s) => s.goal.toLowerCase() === b.goal.trim().toLowerCase())) continue;
    const at = main[Math.max(0, Math.min(main.length - 1, Math.round(b.after || 1) - 1))];
    const i = steps.indexOf(at);
    steps.splice(at === main[main.length - 1] ? i : i + 1, 0, { id: newId(), kind: "other", goal: b.goal.trim(), approaches: [], locationId: byName(m.world.locations, b.place), bonus: true });
  }
  const clampN = (n: number, hi: number, fallback: number) => (Number.isFinite(n) && n >= 0 ? Math.min(hi, Math.round(n)) : fallback);
  return {
    notes: r.notes?.trim() ?? "",
    steps,
    reward: {
      coins: clampN(r.reward?.coins, t.coins * 5, t.coins),
      xp: clampN(r.reward?.xp, xp * 5, xp),
      itemIds: (r.reward?.items ?? []).map((n) => byName(m.catalog, n)).filter(Boolean) as ID[],
    },
  };
}
