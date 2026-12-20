/**
 * The bestiary: threat tiers and their usual numbers, which monsters a world
 * uses, and how a monster in a chat becomes a character the engine can run
 * (HP, AC, attacks, turns, damage) without being saved as one.
 */
import type { Character, Chat, ID, Monster, MonsterInstance, Spell, Threat } from "../types";
import { PALETTE, newId, preset } from "./defaults";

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

/** The base name of an instance: "Goblin 2" → "Goblin". */
export const baseName = (i: MonsterInstance) => i.sheet.name;

/**
 * New instances of a monster for a chat, numbered when there's more than one
 * of its kind ("Goblin", then "Goblin 2", "Goblin 3").
 */
export function newInstances(chat: Chat, sheet: Monster, count: number, already: MonsterInstance[] = []): MonsterInstance[] {
  const same = [...(chat.monsters ?? []), ...already].filter((i) => baseName(i) === sheet.name).length;
  const total = same + count;
  return Array.from({ length: count }, (_, k) => ({
    id: newId(),
    monsterId: sheet.id,
    name: total > 1 && same + k > 0 ? `${sheet.name} ${same + k + 1}` : sheet.name,
    sheet: structuredClone(sheet),
    createdAt: Date.now(),
  }));
}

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
    description: `${s.description}${s.type ? ` (${threatOf(s.threat).label.toLowerCase()} ${s.type.toLowerCase()})` : ""}`,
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
      resources: [preset("hp", Math.max(1, s.hp))],
    },
    spells: s.attacks.map((a) => ({ ...a, manaCost: 0, group: a.group || "Attacks" })),
    inventory: [],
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
export function monsterPrompt(m: Pick<Monster, "name" | "description" | "threat" | "type">): string {
  const first = (m.description.split(/(?<=[.!?])\s/)[0] ?? "").split(/\s+/).slice(0, 30).join(" ").replace(/[.!?]$/, "");
  return [`portrait of a ${m.name.toLowerCase()}, a ${m.type.toLowerCase()} monster`, first, threatOf(m.threat).look, "facing the viewer, dark background"].filter(Boolean).join(", ");
}
