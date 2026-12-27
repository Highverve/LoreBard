/**
 * "Generate start": the player answers a few simple questions (wealth, work,
 * who they are, some what-would-you-do questions for their abilities, and the
 * situation), and the character, the opening situation and where it happens
 * are made from them.
 */
import { worldCast } from "./scene";
import { nameGuide } from "./names";
import { callName } from "./callname";
import { loreOf } from "./lore";
import type { AbilityScores, Ability, Character, ID, Settings, World } from "../types";
import { completeJSON } from "./llm";
import { generateCharacter } from "./generate";
import { itemsForWorld } from "./items";
import { withFeel } from "./worldgen";
import { useStore } from "../store";
import { ageAt, bornYearsBefore, calendarOf } from "./calendar";
import { YOUNGEST_PLAYED } from "./minors";

export const WEALTH = [
  { key: "destitute", label: "Destitute", about: "has next to nothing: rags, maybe a few coppers", coins: [0, 5] },
  { key: "poor", label: "Poor", about: "gets by on little, worn clothes and simple tools", coins: [5, 30] },
  { key: "modest", label: "Modest", about: "an ordinary living, decent clothes and gear", coins: [30, 120] },
  { key: "comfortable", label: "Comfortable", about: "well off, good clothes and good gear", coins: [120, 500] },
  { key: "rich", label: "Rich", about: "wealthy, fine clothes, the best gear money buys", coins: [500, 2000] },
  { key: "noble", label: "Noble", about: "of noble or powerful family, with the rank and riches that go with it", coins: [2000, 6000] },
] as const;
export type Wealth = (typeof WEALTH)[number]["key"];

/** What-would-you-do questions: each answer leans toward one or two abilities. */
export const HYPOTHETICALS: { ask: string; answers: { text: string; abilities: Ability[] }[] }[] = [
  {
    ask: "The bridge is gone and the river is in flood. You…",
    answers: [
      { text: "wade in with a rope and haul yourself across", abilities: ["str", "con"] },
      { text: "run along the fallen beam before it shifts", abilities: ["dex"] },
      { text: "watch the current and find the old ford", abilities: ["wis", "int"] },
      { text: "talk a ferryman into one more crossing", abilities: ["cha"] },
    ],
  },
  {
    ask: "A stranger presses a sealed letter into your hand and runs. You…",
    answers: [
      { text: "chase them down", abilities: ["dex", "con"] },
      { text: "break the seal and read it at once", abilities: ["int"] },
      { text: "stay put and watch who comes looking", abilities: ["wis"] },
      { text: "find whoever it's for and win them over", abilities: ["cha"] },
    ],
  },
  {
    ask: "A brawl breaks out in the tavern. You…",
    answers: [
      { text: "wade in, fists first", abilities: ["str"] },
      { text: "slip out the window, a purse richer", abilities: ["dex"] },
      { text: "stand on a table and shout it to a stop", abilities: ["cha"] },
      { text: "keep drinking; it'll blow over", abilities: ["con", "wis"] },
    ],
  },
  {
    ask: "You have a week with nothing to do. You spend it…",
    answers: [
      { text: "at hard work or hard training", abilities: ["str", "con"] },
      { text: "with old books and older maps", abilities: ["int"] },
      { text: "alone in the wilds", abilities: ["wis"] },
      { text: "at feasts, fairs and card tables", abilities: ["cha", "dex"] },
    ],
  },
  {
    ask: "A locked door stands between you and what you want. You…",
    answers: [
      { text: "break it down", abilities: ["str"] },
      { text: "pick the lock", abilities: ["dex"] },
      { text: "work out who has the key", abilities: ["int"] },
      { text: "knock, and talk your way in", abilities: ["cha"] },
    ],
  },
];

const STANDARD = [15, 14, 13, 12, 10, 8];
const ABILITY_NAMES: Record<Ability, string> = { str: "strength", dex: "dexterity", con: "constitution", int: "intelligence", wis: "wisdom", cha: "charisma" };

/** Ability scores from the answers: the abilities picked most get the best of the standard spread. Unanswered questions add nothing; ties fall by chance. */
export function abilitiesFrom(answers: (number | undefined)[]): AbilityScores {
  const points: Record<Ability, number> = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
  answers.forEach((a, i) => {
    if (a === undefined) return;
    const picks = HYPOTHETICALS[i]?.answers[a]?.abilities ?? [];
    // The first ability an answer leans to counts most.
    picks.forEach((ab, n) => (points[ab] += n === 0 ? 2 : 1));
  });
  const order = (Object.keys(points) as Ability[]).map((k) => ({ k, p: points[k] + Math.random() * 0.5 })).sort((a, b) => b.p - a.p);
  return Object.fromEntries(order.map((o, i) => [o.k, STANDARD[i]])) as AbilityScores;
}

export interface StartAnswers {
  worldId: ID;
  /** Where to begin; empty lets the situation decide. */
  locationId: string;
  name: string;
  gender: string;
  age: string;
  /** The birthday picked, in place of a rough age. */
  born?: number;
  looks: string;
  personality: string;
  occupation: string;
  wealth: Wealth;
  /** The answer picked for each of the what-would-you-do questions. */
  answers: (number | undefined)[];
  situation: string;
  companionIds: ID[];
}

/** Makes the player's character from the answers: written by the model, then given the abilities and coins the answers chose. */
export async function generatePlayer(settings: Settings, world: World, a: StartAnswers, signal?: AbortSignal, startTime?: number): Promise<Character> {
  const st = useStore.getState();
  const wealth = WEALTH.find((w) => w.key === a.wealth) ?? WEALTH[2];
  const abilities = abilitiesFrom(a.answers);
  const ranked = (Object.keys(abilities) as Ability[]).sort((x, y) => abilities[y] - abilities[x]);
  const direction = [
    "This is the player's own character, the hero of a new adventure: level 1, someone a story can start from.",
    a.name.trim()
      ? `Their name is ${a.name.trim()}.`
      : `Don't give them any of these first names, which others already have: ${[...new Set(Object.values(st.characters).map((x) => callName(x.name)))].join(", ")}.`,
    a.gender.trim() && `Gender: ${a.gender.trim()}.`,
    a.born !== undefined ? `Age: exactly ${ageAt(calendarOf(world), a.born, startTime ?? calendarOf(world).present)} years old.` : a.age.trim() && `Age: ${a.age.trim()}.`,
    a.occupation.trim() ? `Occupation: ${a.occupation.trim()}.` : "Give them an occupation that fits the world.",
    `Wealth: ${wealth.label.toLowerCase()}; ${wealth.about}. Their clothes, gear and coins match it.`,
    a.looks.trim() && `Looks: ${a.looks.trim()}.`,
    a.personality.trim() && `Personality: ${a.personality.trim()}.`,
    `Strongest in ${ABILITY_NAMES[ranked[0]]} and ${ABILITY_NAMES[ranked[1]]}, weakest in ${ABILITY_NAMES[ranked[5]]}: let their class and skills follow from that.`,
    a.situation.trim() && `Their story starts here (fit their background to it): ${a.situation.trim()}`,
  ]
    .filter(Boolean)
    .join("\n");
  const c = await generateCharacter({
    world: withFeel(world),
    locationId: a.locationId || undefined,
    direction,
    settings,
    existingNames: Object.values(st.characters).map((x) => x.name),
    cast: worldCast(st.characters, world.id),
    catalog: itemsForWorld(Object.values(st.items), world.id),
    signal,
  });
  const [lo, hi] = wealth.coins;
  // Their age holds on the day the adventure starts, not the world's present.
  const cal = calendarOf(world);
  // A start moved earlier since can't leave them too young to be played.
  const picked = a.born !== undefined && ageAt(cal, a.born, startTime ?? cal.present) < YOUNGEST_PLAYED ? bornYearsBefore(cal, startTime ?? cal.present, YOUNGEST_PLAYED) : a.born;
  const born = picked ?? (c.born !== undefined && startTime !== undefined ? bornYearsBefore(cal, startTime, Math.max(YOUNGEST_PLAYED, ageAt(cal, c.born, cal.present))) : c.born);
  return {
    ...c,
    born,
    ...(a.name.trim() && { name: a.name.trim() }),
    coins: lo + Math.floor(Math.random() * (hi - lo + 1)),
    xp: 0,
    stats: { ...c.stats, level: 1, abilities },
    tags: [...new Set([...(c.tags ?? []), "player"])],
  };
}

export type WhoYouAre = Pick<StartAnswers, "name" | "gender" | "age" | "occupation" | "looks" | "personality">;

/** Fills in "Who you are": the fields left empty are made up to fit the world, the wealth and the ones already filled. With all of them filled, it makes a new person entirely. */
export async function suggestWhoYouAre(settings: Settings, world: World, a: StartAnswers, ages: string[], signal?: AbortSignal): Promise<WhoYouAre> {
  const keys = ["name", "gender", "age", "occupation", "looks", "personality"] as const;
  const keep = keys.some((k) => !a[k].trim()) ? keys.filter((k) => a[k].trim()) : [];
  const wealth = WEALTH.find((w) => w.key === a.wealth) ?? WEALTH[2];
  // First names already in use, so the player doesn't share one with somebody in the world.
  const taken = [...new Set(Object.values(useStore.getState().characters).map((c) => callName(c.name)))];
  const names = nameGuide(world.names, world.locations, a.locationId || undefined);
  const res = await completeJSON<WhoYouAre>({
    profile: settings.chatModel,
    signal,
    schemaName: "who_you_are",
    maxTokens: 400,
    temperature: 1.0,
    schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        gender: { type: "string" },
        age: { type: "string", enum: ages },
        occupation: { type: "string" },
        looks: { type: "string" },
        personality: { type: "string" },
      },
      required: [...keys],
    },
    messages: [
      {
        role: "system",
        content: `You sketch a player character for a roleplay adventure: someone ordinary enough to start a story from, with an edge that makes them interesting.
- name: a full name in the world's naming style.${names ? ` The kinds of names there; build theirs like the one that fits who they are:\n${names}\n ` : ""} Don't reuse these first names: ${taken.join(", ") || "(none)"}.
- gender: Male or Female (or something else if the world calls for it).
- occupation: a few words, concrete and of this world (e.g. "river smuggler", "disgraced court physician").
- looks: 2-3 short sentences of what others see: build, face, hair, clothes, one telling detail. Clothes fit their wealth.
- personality: one sentence of a few traits, at least one of them a flaw.
${keep.length ? "Keep the given fields exactly as they are and fit the rest to them." : ""}`,
      },
      {
        role: "user",
        content: [
          `## World: ${world.name}\n${withFeel(world).description}`,
          `## Wealth\n${wealth.label}: ${wealth.about}`,
          a.situation.trim() && `## Where they come in\n${a.situation.trim()}`,
          keep.length && `## Given\n${keep.map((k) => `${k}: ${a[k].trim()}`).join("\n")}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
  });
  const out = Object.fromEntries(keys.map((k) => [k, (keep.includes(k) ? a[k] : res[k])?.trim() ?? ""])) as WhoYouAre;
  return out;
}

/** The opening: where it happens and what has just happened, fleshed out from the player's few words. */
export async function writeOpening(settings: Settings, world: World, player: Character, companions: Character[], a: StartAnswers, signal?: AbortSignal): Promise<{ locationId?: ID; situation: string }> {
  const places = world.locations;
  const parentOf = (id?: ID) => places.find((l) => l.id === id);
  const placeLine = (l: World["locations"][number]) => `${l.name}${parentOf(l.parentId) ? ` (in ${parentOf(l.parentId)!.name})` : ""}: ${l.description.split(/(?<=[.!?])\s/)[0]}`;
  const fixed = places.find((l) => l.id === a.locationId);
  const names = [...new Set(places.map((l) => l.name))];
  const res = await completeJSON<{ place: string; situation: string }>({
    profile: settings.chatModel,
    signal,
    schemaName: "opening",
    maxTokens: 600,
    temperature: 0.9,
    schema: {
      type: "object",
      properties: { place: fixed || !names.length ? { type: "string" } : { type: "string", enum: names }, situation: { type: "string" } },
      required: ["place", "situation"],
    },
    messages: [
      {
        role: "system",
        content: `You set up the opening of a roleplay adventure. The player takes over their character at a moment where something is happening.
- place: ${fixed ? `always "${fixed.name}".` : "the one place from the list where the opening happens, fitting the character and the situation."}
- situation: 3-5 sentences for the narrator (not shown to the player as is): what has just happened, who is there, what is at stake right now, and what pulls the character in. Concrete, with names from the world where they fit. ${companions.length ? "Say how the companions come to be with them." : ""} Don't decide what the player does next; end on the moment they take over.
${a.situation.trim() ? "Build on what the player asked for; keep everything they said." : "The player left it to you: make it a good hook for this character, from the world's troubles."}`,
      },
      {
        role: "user",
        content: [
          `## World: ${world.name}\n${withFeel(world).description}`,
          loreOf(world) && `## Lore\n${loreOf(world).slice(0, 2500)}`,
          `## Places\n${places.map(placeLine).join("\n") || "(none)"}`,
          `## The player's character\n${player.name}: ${player.description}\nPersonality: ${player.personality}`,
          companions.length && `## With them\n${companions.map((c) => `${c.name}: ${c.description.split(/(?<=[.!?])\s/)[0]}`).join("\n")}`,
          `## What the player asked for\n${a.situation.trim() || "(nothing: your choice)"}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
  });
  const at = fixed ?? places.find((l) => l.name.toLowerCase() === res.place?.trim().toLowerCase());
  return { locationId: at?.id, situation: res.situation?.trim() || a.situation.trim() };
}
