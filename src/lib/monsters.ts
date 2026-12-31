/**
 * The bestiary: threat tiers and their usual numbers, which monsters a world
 * uses, and how a monster in a chat becomes a character the engine can run
 * (HP, AC, attacks, turns, damage) without being saved as one.
 */
import { buildOf } from "./body";
import type { CatalogItem, Character, Chat, ID, Item, Monster, MonsterInstance, Spell, Rarity, Threat } from "../types";
import { PALETTE, newId, preset } from "./defaults";
import { toInventoryItem } from "./items";
import { isGone } from "./scene";

export interface ThreatInfo {
  key: Threat;
  label: string;
  /** Typical numbers, used for new and improvised monsters and to keep generated ones sane. */
  level: [number, number];
  hp: [number, number];
  ac: [number, number];
  /** A typical attack. */
  dice: string;
  text: string;
  border: string;
  bg: string;
  /** Extra words for drawing it. */
  look: string;
}

export const THREATS: ThreatInfo[] = [
  // Animals and critters that aren't a threat: a deer, a cat, a farm horse. They flee rather than fight.
  { key: "harmless", label: "Harmless", level: [1, 1], hp: [1, 4], ac: [8, 11], dice: "1d2", text: "text-teal-200", border: "border-teal-300/20", bg: "bg-teal-300/10", look: "small, timid, ordinary" },
  { key: "minion", label: "Minion", level: [1, 2], hp: [4, 12], ac: [10, 12], dice: "1d6", text: "text-zinc-300", border: "border-zinc-400/25", bg: "bg-zinc-400/10", look: "scrawny, ragged" },
  { key: "standard", label: "Standard", level: [2, 5], hp: [15, 45], ac: [12, 14], dice: "1d8+2", text: "text-sky-300", border: "border-sky-400/35", bg: "bg-sky-400/10", look: "dangerous" },
  { key: "elite", label: "Elite", level: [5, 9], hp: [50, 110], ac: [14, 16], dice: "2d8+3", text: "text-violet-300", border: "border-violet-400/45", bg: "bg-violet-400/10", look: "powerful, battle-scarred, menacing" },
  { key: "boss", label: "Boss", level: [9, 14], hp: [120, 220], ac: [16, 18], dice: "3d10+5", text: "text-orange-300", border: "border-orange-400/50", bg: "bg-orange-400/10", look: "huge, terrifying, imposing" },
  { key: "legendary", label: "Legendary", level: [15, 20], hp: [250, 450], ac: [18, 21], dice: "4d12+8", text: "text-rose-300", border: "border-rose-400/60", bg: "bg-rose-400/10", look: "colossal, ancient, awe-inspiring, wreathed in power" },
];

export const threatOf = (t?: Threat): ThreatInfo => THREATS.find((x) => x.key === t) ?? THREATS.find((x) => x.key === "standard")!;
const mid = ([a, b]: [number, number]) => Math.round((a + b) / 2);
export const clampTo = (n: number, [a, b]: [number, number]) => Math.min(b, Math.max(a, Math.round(n)));

export const MONSTER_TYPES = ["Beast", "Humanoid", "Undead", "Fiend", "Dragon", "Giant", "Monstrosity", "Aberration", "Construct", "Elemental", "Fey", "Plant", "Ooze", "Celestial"];

/** The usual level, HP and AC for a threat. */
export const typicalStats = (t: Threat) => {
  const x = threatOf(t);
  return { level: mid(x.level), hp: mid(x.hp), armorClass: mid(x.ac) };
};

export const attack = (name: string, dice: string, description = ""): Spell => ({ id: newId(), name, description, manaCost: 0, dice, effect: "damage", group: "Attacks" });

export function blankMonster(worldIds: ID[] = [], threat: Threat = "standard"): Monster {
  const now = Date.now();
  return {
    id: newId(),
    name: "",
    description: "",
    behavior: "",
    type: "Beast",
    threat,
    ...typicalStats(threat),
    abilities: { str: 12, dex: 12, con: 12, int: 6, wis: 10, cha: 6 },
    attacks: [attack("Bite", threatOf(threat).dice)],
    speaks: false,
    worldIds,
    color: "#b45309",
    createdAt: now,
    updatedAt: now,
  };
}

/** Monsters a world uses: its own and those for any world. */
export const monstersForWorld = (all: Monster[], worldId?: ID) => all.filter((m) => m.worldIds.length === 0 || (!!worldId && m.worldIds.includes(worldId)));

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/^(an?|the|some|two|three|four|five|six|several|a pack of|a band of)\s+/, "")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?<!s)s$/, "");

/** The bestiary entry this name means ("three goblins" → Goblin), if any. */
export const bestiaryMatch = (all: Monster[], name: string) => {
  const n = norm(name);
  return n ? (all.find((m) => norm(m.name) === n) ?? all.find((m) => n.includes(norm(m.name)) && norm(m.name).length > 3)) : undefined;
};

/** A monster the DM brought in that isn't in the bestiary: typical numbers for its threat. */
export function improvisedMonster(name: string, threat: Threat = "standard", description = ""): Monster {
  const t = threatOf(threat);
  const m = blankMonster([], threat);
  const clean = name.trim().replace(/^(an?|the)\s+/i, "");
  return {
    ...m,
    name: clean.charAt(0).toUpperCase() + clean.slice(1),
    description,
    behavior: "Hostile. It attacks whoever threatens it.",
    type: "Monstrosity",
    attacks: [attack("Attack", t.dice)],
    color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
  };
}

/** Whether it keeps out of fights until someone strikes it: harmless, or peaceful by its own description. */
export const isPeaceful = (m: Monster) =>
  m.threat === "harmless" ||
  /\b(docile|peaceful(ly)?|harmless|gentle|gently|passive(ly)?|timid|tame|placid|playful|serene|grazers?|(without|no|little) (any )?(aggression|interest)|(rarely|never) attack\w*|cautious curiosity|innocent curiosity)\b/i.test(m.behavior);

/** How something came to be hurt, by what it is made of. Plain enough for any world. */
const WOUNDS: Record<string, string[]> = {
  flesh: ["a half-healed gash along one side", "an old break that never set, and it favours that leg", "fresh bite marks from something larger", "burns down one flank", "one eye swollen shut", "worn thin by hunger and sickness"],
  dead: ["part of it is missing, long gone", "half its bones are cracked", "scorched black down one side"],
  made: ["a deep crack runs through it", "one limb drags, its joint broken", "pieces of it have been torn away"],
  shape: ["it flickers and thins, part of it spent", "it is smaller than it should be, as if something had fed on it"],
  plant: ["half of it is cut back or burned", "part of it has withered"],
};
const MADE_OF: Record<string, keyof typeof WOUNDS> = { Undead: "dead", Construct: "made", Elemental: "shape", Ooze: "shape", Shadow: "shape", Plant: "plant" };
/** How often one is met already hurt. The mightiest rarely are. */
const HURT: Partial<Record<Threat, number>> = { harmless: 0.1, minion: 0.2, standard: 0.2, elite: 0.12, boss: 0.05, legendary: 0.03 };
const HURT_WORDS = /\b(wounded|injured|bleeding|hurt|limping|battered|half-dead|dying|crippled|maimed)\b/i;

const HURT_NAME = new RegExp(`^${HURT_WORDS.source}\\s+(?=\\S)`, "i");
/** What a creature is without how it fares: "Wounded reef crab" and "Reef crab (wounded)" are a reef crab. */
export function beastName(name: string): string {
  const bare = name.replace(/\s*\(([^)]*)\)\s*$/, (all, inside) => (HURT_WORDS.test(inside) ? "" : all)).replace(HURT_NAME, "").trim();
  return bare ? bare[0].toUpperCase() + bare.slice(1) : name;
}

/** One of a kind as it's met: no two are quite as sturdy, and now and then one is already hurt (or the story says so). */
function asMet(sheet: Monster, told: string): Pick<MonsterInstance, "sheet" | "wound" | "hp"> {
  const own = structuredClone(sheet);
  // Within its kind's own reach: a sixth more or less.
  if (own.hp >= 6) own.hp = Math.max(1, Math.round(own.hp * (0.85 + Math.random() * 0.3)));
  const said = HURT_WORDS.test(told);
  if (own.hp < 3 || (!said && Math.random() >= (HURT[own.threat] ?? 0.15))) return { sheet: own };
  const causes = WOUNDS[MADE_OF[own.type] ?? "flesh"];
  // How, if the story told that too ("one claw torn off and bleeding"), not only that it is.
  const how = said ? told.split(/[,.;]\s*/).find((part) => HURT_WORDS.test(part) && part.trim().split(/\s+/).length >= 4) : undefined;
  return {
    sheet: own,
    wound: how?.trim().slice(0, 160) ?? causes[Math.floor(Math.random() * causes.length)],
    hp: Math.max(1, Math.round(own.hp * (0.4 + Math.random() * 0.35))),
  };
}

/** The finest thing one of these has on it. */
export const FINEST: Record<Threat, Rarity> = { harmless: "common", minion: "common", standard: "uncommon", elite: "rare", boss: "very_rare", legendary: "legendary" };
/** Whether it's the kind of creature that has things and money on it. */
export const carriesThings = (m: Pick<Monster, "type">) => /humanoid|undead|giant|fiend|dragon|fey|celestial/i.test(m.type);

/** What one of a kind has, rolled once as it appears: what it carries, weapon in hand, and what its body will leave. */
function belongings(sheet: Monster, catalog: CatalogItem[]): Pick<MonsterInstance, "pack" | "remains"> {
  const has = (body: boolean): Item[] =>
    (sheet.carries ?? []).flatMap((x) => {
      const i = !!x.body === body && Math.random() * 100 < x.chance ? catalog.find((c) => c.id === x.itemId) : undefined;
      const [from, to] = [Math.min(...x.items), Math.max(...x.items)];
      const n = from + Math.floor(Math.random() * (to - from + 1));
      return i && n > 0 ? [{ ...toInventoryItem(i, n), ...(!body && (i.kind === "weapon" || i.kind === "armor") && { equipped: true }) }] : [];
    });
  const [pack, remains] = [has(false), has(true)];
  return { ...(pack.length && { pack }), ...(remains.length && { remains }) };
}

/** What sets apart several of a kind. Words that suit any creature, and read well in a story. */
const MARKS = ["Scarred", "Lean", "Pale", "Dark", "Limping", "Restless", "Old", "Ragged", "Squat", "Quick", "Quiet"];

/**
 * New instances of a monster for a chat. When there's more than one of its
 * kind they're told apart by looks, not numbers: "Goblin", "Scarred Goblin",
 * "Lean Goblin". Every name differs, as the rules and the model go by name.
 */
export function newInstances(chat: Chat, sheet: Monster, count: number, already: MonsterInstance[] = [], told = "", catalog: CatalogItem[] = [], /** How the first of them stands out (lib/enhance.ts). */ best?: Pick<MonsterInstance, "enhanced" | "title" | "plain" | "sheet">, /** Words that mean something else in this world. */ not: string[] = []): MonsterInstance[] {
  // The slain and those cleared away free their name; one that may come back keeps it.
  const dead = new Set(chat.messages.flatMap((m) => m.swipes[m.activeSwipe]?.events ?? []).flatMap((e) => (e.type === "scene" && e.change === "die" ? [e.characterId] : [])));
  const status = new Map(chat.participants.map((p) => [p.characterId, p.status]));
  const holds = (i: MonsterInstance) => !dead.has(i.id) && status.get(i.id) !== "dead" && !(status.get(i.id) === "away" && isGone(chat, i.name));
  const taken = new Set([...(chat.monsters ?? []).filter(holds), ...already].map((i) => i.name));
  const marks = MARKS.filter((m) => !not.some((x) => x.toLowerCase() === m.toLowerCase()) && !sheet.name.toLowerCase().includes(m.toLowerCase()));
  const names: string[] = [];
  const leader = best?.enhanced?.length && count > 0 ? `${best.enhanced.map((e) => e.name.trim()).join(" ")} ${sheet.name}` : "";
  if (leader) names.push(["", ...marks.map((m) => `${m} `)].map((m) => m + leader).find((x) => !taken.has(x)) ?? leader);
  for (let n = 0; names.length < count; n++) {
    // Past the marks (a dozen of a kind at once): two of them together.
    const mark = n === 0 ? "" : n <= marks.length ? `${marks[n - 1]} ` : `${marks[n % marks.length]}, ${marks[Math.floor(n / marks.length) % marks.length]} `;
    const name = `${mark}${sheet.name}`;
    if (!taken.has(name) && !names.includes(name)) names.push(name);
    if (n > 200) names.push(`${sheet.name} ${n}`);
  }
  return Array.from({ length: count }, (_, k) => ({
    id: newId(),
    monsterId: sheet.id,
    name: names[k],
    ...asMet(k === 0 && best ? best.sheet : sheet, told),
    ...(k === 0 && best && { ...(best.enhanced && { enhanced: best.enhanced }), ...(best.plain && { plain: best.plain }), ...(best.title && { title: best.title }) }),
    ...belongings(sheet, catalog),
    createdAt: Date.now(),
  }));
}

/** "Rats" is a rat, "wolves" a wolf: each of them has a card of its own. */
export function oneOf(name: string): string {
  if (/(us|is|os|ss|as|ops)$/i.test(name) || !/s$/i.test(name)) return name;
  if (/(zomb|magp|gen|eer|pix|fair|bog)ies$/i.test(name)) return name.replace(/s$/i, "").replace(/(fair)ie$/i, "$1y");
  if (/[^aeiou]ies$/i.test(name)) return name.replace(/ies$/i, "y");
  if (/(wol|el|dwar|thie|cal)ves$/i.test(name)) return name.replace(/ves$/i, "f");
  if (/(ch|sh|x|ss|zz)es$/i.test(name)) return name.replace(/es$/i, "");
  return name.replace(/s$/i, "");
}

/** "Healthy Rat" and "Rats" are both of the rat kind. */
export const kindOf = (name: string) => oneOf(name.trim().split(/\s+/).pop() ?? "").toLowerCase();

const meanOf = (dice: string) => {
  const m = /(\d+)d(\d+)\s*([+-]\s*\d+)?/.exec(dice);
  return m ? (Number(m[1]) * (Number(m[2]) + 1)) / 2 + Number((m[3] ?? "0").replace(/\s/g, "")) : 3;
};

/**
 * How many of a kind the group can take on at once: they fall one after
 * another while the rest keep biting, and that shouldn't cost much more than
 * half of the group's health. Always one; a single foe can be too much, and is
 * there to be feared or avoided.
 */
export function fairNumber(sheet: Monster, wanted: number, group: { hp: number; level: number }[]): number {
  if (wanted <= 1 || !group.length) return Math.max(1, wanted);
  const health = group.reduce((n, g) => n + g.hp, 0);
  const dealt = group.reduce((n, g) => n + (4 + g.level) * 0.65, 0);
  const bite = Math.max(...sheet.attacks.map((a) => meanOf(a.dice ?? "1d4")), 1) * 0.45;
  const each = Math.max(1, sheet.hp / dealt);
  let n = 1;
  while (n < wanted && ((n + 1) * (n + 2)) / 2 * each * bite <= health * 0.7) n++;
  return n;
}

/** Many at once are each less than one alone would be: a cellar full of rats is no pack of wolves. */
export const swarmThreat = (threat: Threat, count: number): Threat => {
  const at = THREATS.findIndex((t) => t.key === threat);
  return count >= 4 && at > 0 ? THREATS[at - 1].key : threat;
};

const sheets = new WeakMap<MonsterInstance, Character>();

/** A monster in a chat as a character the engine can run. Cached, so it's the same object each time. */
export function monsterCharacter(i: MonsterInstance): Character {
  const hit = sheets.get(i);
  if (hit) return hit;
  const s = i.sheet;
  const c: Character = {
    id: i.id,
    name: i.name,
    avatar: s.image,
    color: s.color,
    description: `${s.description}${s.type ? ` (${threatOf(s.threat).label.toLowerCase()} ${s.type.toLowerCase()})` : ""}${i.title ? ` This one has a name for itself: ${i.title}.` : ""}${(i.enhanced ?? []).map((e) => (e.text.trim() ? ` Unlike others of its kind, it is ${e.name.toLowerCase()}: ${e.text.trim().replace(/\.$/, "")}.` : "")).join("")}${i.wound ? ` This one was already hurt when the story met it: ${i.wound}. It shows in how it moves and fights.` : ""}`,
    personality:
      `${s.behavior || (s.threat === "harmless" ? "Timid: it keeps its distance and flees if threatened." : "Hostile.")} ` +
      (s.threat === "harmless" ? "It is no threat: it never starts a fight, and only bites or kicks to get away. " : "") +
      (s.speaks
        ? "It can talk, in its own way."
        : "It cannot speak: it acts, moves and makes sounds (growls, hisses, shrieks), but never says words. Write only what it does, in *asterisks*."),
    sensitivity: 0,
    exampleDialogue: "",
    greeting: "",
    tags: ["monster", s.type.toLowerCase()],
    stats: {
      className: `${threatOf(s.threat).label} ${s.type}`,
      level: s.level,
      abilities: s.abilities,
      armorClass: s.armorClass,
      resources: [{ ...preset("hp", Math.max(1, s.hp)), ...(i.hp && { start: i.hp }) }],
    },
    spells: s.attacks.map((a) => ({ ...a, manaCost: 0, group: a.group || "Attacks" })),
    inventory: i.pack ?? [],
    body: buildOf(s),
    homes: [],
    createdAt: i.createdAt,
    updatedAt: i.createdAt,
  };
  sheets.set(i, c);
  return c;
}

export const isMonsterCharacter = (c?: Character) => !!c?.tags.includes("monster");

const merged = new WeakMap<object, { chars: Record<ID, Character>; out: Record<ID, Character> }>();
/** The saved characters plus this chat's monsters, so everything that runs a scene can find them. */
export function withMonsters(chat: Chat | undefined, characters: Record<ID, Character>): Record<ID, Character> {
  const list = chat?.monsters;
  if (!list?.length) return characters;
  const hit = merged.get(list);
  if (hit && hit.chars === characters) return hit.out;
  const out = { ...characters, ...Object.fromEntries(list.map((i) => [i.id, monsterCharacter(i)])) };
  merged.set(list, { chars: characters, out });
  return out;
}

/** One line for the DM: "Goblin (minion beast, level 1): small and vicious…". */
export const monsterLine = (m: Monster) => `${m.name} (${threatOf(m.threat).label.toLowerCase()} ${m.type.toLowerCase()})${m.description ? `: ${m.description.split(/(?<=[.!?])\s/)[0]}` : ""}`;

/** The prompt for a monster's portrait. */
type Looks = Pick<Monster, "name" | "description" | "threat" | "type" | "picture">;

/** What the picture model should take a creature of each type for. Humanoid kinds keep a portrait. */
const KIND_OF: Record<string, string> = {
  Beast: "an animal",
  Fey: "a tiny magical animal",
  Plant: "a plant",
  Ooze: "a blob of slime",
  Elemental: "a magical being of raw element",
  Construct: "a constructed object, a magical automaton",
  Dragon: "a dragon",
  Monstrosity: "a monstrous beast",
  Aberration: "an alien aberration",
  Shadow: "a living shadow, a shape of darkness",
};
/** Bodies that are never a person, whatever the type: smoke, a pool, a serpent, a swarm. */
const SHAPELESS = /\b(amorphous|shapeless|formless|cloud|smoke|mist|pool of|blob|swarm|serpent|serpentine|snake|wyrm|vine)\b/i;
// Not "human" or "man" alone: "no larger than a human thumb", "man-sized".
const HUMANLIKE = /\b(humanoid|humanlike|woman|person|girl|boy|elf|dwarf|lady|maiden|skeleton|knight|warrior|human (figure|form|face|body|torso))\b/i;
/** Sentences about where it lives or what it does, not how it looks. */
const NOT_LOOKS = /\b(found|lives?|dwells?|wanders?|inhabits?|typically|feeds?|seeking|gathers|hunts?|despite)\b/i;
const FUNGUS = /\b(mushroom|fungus|fungi|toadstool|mold|mould|lichen)\b/i;
// Weighted: with a made-up creature and a storybook style the model falls back to a fairy girl.
const NO_PERSON = "(human, person, woman, girl, child, fairy, pixie, elf:1.5), (humanoid, anthropomorphic, standing upright, clothes, dress, hair:1.3)";
const NO_FACE = "face, eyes, mouth, arms, legs, hands, feet, cartoon character, mascot, creature";

/** What it looks like, from the description: the first sentence and later ones about its looks, without "A Glowcap is…". */
function looksOf(m: Looks): string {
  if (m.picture?.trim()) return noSizes(m.picture.trim()).replace(/[.!?,]$/, "");
  const opener = new RegExp(`^(an?|the)\\s+${m.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?\\s+(appears as|resembles|looks like|is)\\s+`, "i");
  return noSizes(m.description)
    .split(/(?<=[.!?])\s/)
    .slice(0, 3)
    .filter((s, i) => i === 0 || !NOT_LOOKS.test(s))
    .join(" ")
    .replace(opener, "")
    .split(/\s+/)
    .slice(0, 45)
    .join(" ")
    .replace(/[.!?]$/, "");
}

/** "rabbit-sized" draws a rabbit, "thumb-sized" a thumb. */
const noSizes = (s: string) => s.replace(/\b(an?\s+)?[\w-]+-sized,?\s*/gi, "").replace(/,\s*,/g, ",");

/**
 * Whether the picture should be a creature in full (not a face to the viewer).
 * Goes by the picture traits when there are some (they're what gets drawn):
 * a shadow "pool of darkness" filed as Undead or Shadow was drawn as a man.
 */
const nonhuman = (m: Looks) => {
  const looks = m.picture?.trim() || m.description;
  if (SHAPELESS.test(looks) && !HUMANLIKE.test(looks)) return true;
  return !!KIND_OF[m.type] && !HUMANLIKE.test(looks);
};

/**
 * The picture prompt for a creature. It leads with what it looks like (a
 * made-up name means nothing to the picture model) and says what kind of thing
 * it is; "portrait of a … monster" turned mushrooms and fey into people.
 */
export function monsterPrompt(m: Looks): string {
  const looks = looksOf(m);
  if (!nonhuman(m)) return [`portrait of a ${m.type.toLowerCase()} creature`, looks, threatOf(m.threat).look, "facing the viewer, dark background"].filter(Boolean).join(", ");
  const kind = m.type === "Plant" && FUNGUS.test(m.description) ? "a mushroom, a real fungus" : (KIND_OF[m.type] ?? "a strange creature, not a person");
  return [looks, `(${kind}:1.3)`, threatOf(m.threat).look, "full body, the whole creature in view, dark background"].filter(Boolean).join(", ");
}

/** What to keep out of a creature's picture: people for animals, and faces and limbs for plants and slimes. */
export function monsterAvoid(m: Looks): string {
  if (!nonhuman(m)) return "";
  const noFace = (m.type === "Plant" || m.type === "Ooze") && !/\b(eyes?|mouth|face|legs|arms|tendrils|limbs)\b/i.test(m.description);
  return [NO_PERSON, noFace && NO_FACE, "(paper, pencil, desk, sketchbook, book, open book:1.4)"].filter(Boolean).join(", ");
}
