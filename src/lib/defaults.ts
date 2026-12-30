import type { Appearance, Character, Chat, ModelProfile, Participant, Resource, ResponseLength, SceneStatus, Settings, TurnMode, World } from "../types";
import { STYLE_PRESETS } from "./styles";

export const newId = () => crypto.randomUUID();

export const defaultModelProfile = (): ModelProfile => ({
  baseUrl: "http://localhost:1234/v1",
  model: "",
  temperature: 0.9,
  topP: 0.95,
  maxTokens: 400,
  contextSize: 16384,
});

/** Prompt instruction and token cap for each response length. */
export const LENGTHS: Record<ResponseLength, { label: string; hint: string; instruction: string; maxTokens: number }> = {
  brief: { label: "Brief", hint: "One short paragraph", instruction: "Keep it brief: one short paragraph of two to four sentences.", maxTokens: 160 },
  moderate: { label: "Moderate", hint: "One to three paragraphs", instruction: "Write one to three paragraphs.", maxTokens: 400 },
  long: { label: "Long", hint: "Three to five rich paragraphs", instruction: "Write a rich, detailed reply of three to five paragraphs.", maxTokens: 800 },
};

export const defaultAppearance = (): Appearance => ({
  showBackdrop: true,
  backdropStrength: 0.6,
  backdropBlur: 4,
  messageOpacity: 0.1,
  narrationBackground: false,
  neutralColors: false,
  highlightNames: true,
  showChronicle: true,
  showPortraits: true,
  textSize: 16.5,
  font: "serif",
  storyWidth: 900,
  reduceMotion: false,
  weatherEffects: true,
  weatherStrength: 0.7,
  temperature: typeof navigator !== "undefined" && /-(US|LR|KY|BS|BZ|PW)$/i.test(navigator.language) ? "F" : "C",
  recentMessages: 20,
});

export const defaultSettings = (): Settings => ({
  appearance: defaultAppearance(),
  characterLength: "moderate",
  narratorLength: "moderate",
  chatModel: defaultModelProfile(),
  dmModel: null,
  dmResolveActions: true,
  decideFirst: true,
  companionsLoot: true,
  contestRounds: [3, 5, 7],
  dmDecideTurns: true,
  furnish: true,
  placeErrands: true,
  repliesPerTurn: 2,
  promoteCrowd: true,
  promoteAfter: 3,
  playAnyone: false,
  images: {
    enabled: true,
    url: "http://127.0.0.1:8188",
    checkpoint: "DreamShaperXL_Lightning.safetensors",
    style: STYLE_PRESETS[0].style,
    avoid: STYLE_PRESETS[0].avoid,
    steps: 6,
    cfg: 2,
    sampler: "dpmpp_sde",
    scheduler: "karras",
    swapChatModel: true,
    idleDraw: false,
    idleMinutes: 1,
    sizes: {
      portrait: { width: 256, height: 256 },
      icon: { width: 256, height: 256 },
      location: { width: 256, height: 256 },
      scene: { width: 768, height: 512 },
    },
  },
  ambienceVolume: 0.4,
  musicVolume: 0.4,
});

/** Ready-made bars offered in the character editor. Any name works; these just come with sensible colors. */
export const RESOURCE_PRESETS: Resource[] = [
  { key: "hp", name: "HP", max: 20, color: "#f43f5e" },
  { key: "mana", name: "Mana", max: 20, color: "#8b5cf6" },
  { key: "stamina", name: "Stamina", max: 20, color: "#22c55e" },
  { key: "resistance", name: "Resistance", max: 10, color: "#38bdf8" },
  { key: "sanity", name: "Sanity", max: 10, color: "#e879f9" },
  { key: "arousal", name: "Arousal", max: 10, color: "#fb7185" },
];

export const preset = (key: string, max?: number): Resource => {
  const p = RESOURCE_PRESETS.find((r) => r.key === key)!;
  return { ...p, max: max ?? p.max };
};

export function participantFrom(character: Character, turnMode: TurnMode = "always", status: SceneStatus = "scene"): Participant {
  return {
    characterId: character.id,
    turnMode,
    status,
    state: {
      resources: Object.fromEntries((character.stats.resources ?? []).map((r) => [r.key, Math.max(Math.min(r.min ?? 0, r.max), Math.min(r.max, r.start ?? r.max))])),
      inventory: structuredClone(character.inventory),
      conditions: [],
    },
  };
}

// ---------------------------------------------------------------------------
// Migration of data saved before custom resources existed
// ---------------------------------------------------------------------------

export function migrateCharacter(c: Character): Character {
  if (!c.homes) {
    const { worldId, ...rest } = c;
    c = { ...rest, homes: worldId ? [{ worldId, locationIds: [] }] : [] };
  }
  if (c.stats.resources) return c;
  const { maxHp, maxMana, ...stats } = c.stats;
  const resources: Resource[] = [preset("hp", maxHp ?? 10)];
  // Mana only matters to spellcasters.
  if (c.spells.length > 0 && (maxMana ?? 0) > 0) resources.push(preset("mana", maxMana));
  return { ...c, stats: { ...stats, resources } };
}

export function migrateChat(chat: Chat): Chat {
  // A creature that was taken back once left its place in the scene behind.
  const lost = (p: Chat["participants"][number]) => !!p.monster && !chat.monsters?.some((m) => m.id === p.characterId);
  if (chat.participants.some(lost)) chat = { ...chat, participants: chat.participants.filter((p) => !lost(p)) };
  if (chat.participants.every((p) => p.state.resources && p.status && p.status !== "dead")) return chat;
  return {
    ...chat,
    participants: chat.participants.map((p) => {
      // Before scenes existed everyone in a chat was in the party.
      if (!p.status) p = { ...p, status: "group" };
      // Death used to be written onto the chat; now it's replayed from the messages. Those marked dead
      // come back as away (still dead while the message that killed them remains).
      if (p.status === "dead") p = { ...p, status: "away" };
      if (p.state.resources) return p;
      const legacy = p.state as unknown as { hp?: number; mana?: number };
      const resources: Record<string, number> = {};
      if (legacy.hp !== undefined) resources.hp = legacy.hp;
      if (legacy.mana !== undefined) resources.mana = legacy.mana;
      return { ...p, state: { inventory: p.state.inventory, conditions: p.state.conditions, resources } };
    }),
  };
}

/** First-launch chat: the player as Bram, with Lyra in the tavern. No model call needed. */
export function seedChat(player: Character, companion: Character, world: World): Chat {
  const now = Date.now();
  const at = world.startingLocationId;
  return {
    id: newId(),
    title: `${player.name} · ${world.name}`,
    worldId: world.id,
    currentLocationId: at,
    playerCharacterId: player.id,
    participants: [participantFrom(player, "manual", "group"), participantFrom(companion, "always", "scene")],
    whereabouts: { [player.id]: at, [companion.id]: at },
    crowd: [],
    messages: [
      { id: newId(), role: "character", characterId: companion.id, swipes: [{ content: companion.greeting, createdAt: now }], activeSwipe: 0, createdAt: now },
    ],
    notes: "",
    createdAt: now,
    updatedAt: now,
  };
}

export const PALETTE = ["#f59e0b", "#22d3ee", "#a78bfa", "#f472b6", "#34d399", "#fb7185", "#60a5fa", "#facc15"];

export function blankCharacter(): Character {
  const now = Date.now();
  return {
    id: newId(),
    name: "New Character",
    color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
    description: "",
    personality: "",
    exampleDialogue: "",
    greeting: "",
    tags: [],
    stats: {
      className: "Adventurer",
      level: 1,
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      armorClass: 10,
      resources: [preset("hp", 10)],
    },
    spells: [],
    inventory: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function blankWorld(): World {
  const now = Date.now();
  return { id: newId(), name: "New World", description: "", lore: [], locations: [], createdAt: now, updatedAt: now };
}

// ---------------------------------------------------------------------------
// Sample content, created on first launch so there's something to play with.
// ---------------------------------------------------------------------------

export function sampleWorld(): World {
  const now = Date.now();
  const tavernId = newId();
  const townId = newId();
  return {
    id: newId(),
    name: "The Emberwild",
    description:
      "A frontier of ash-forests and old dragon bones, where hedge-mages sell spells by the ounce and every road ends at a ruin.",
    lore: [
      {
        id: newId(),
        title: "Magic",
        text: "Mana is drawn from emberstone, crystallised dragonfire found in the bones of the old wyrms. Mages who overdraw suffer 'ashing': grey skin, cold hands, and a temper that runs hot. The Lantern Guild polices magic in the towns; beyond the walls, no one does.",
      },
    ],
    locations: [
      {
        id: townId,
        name: "Cinderhold",
        description: "A walled town built inside the ribcage of a dead dragon. Smoke, markets, and Lantern Guild patrols.",
      },
      {
        id: tavernId,
        name: "The Gilded Wyrm",
        description:
          "A crowded tavern carved into a hollow vertebra. Low amber light, a bard who only knows sad songs, and a back room for quiet deals.",
        parentId: townId,
      },
    ],
    startingLocationId: tavernId,
    createdAt: now,
    updatedAt: now,
  };
}

export function sampleCharacter(world: World): Character {
  const now = Date.now();
  return {
    id: newId(),
    name: "Lyra Ashvale",
    color: "#f59e0b",
    description:
      "A half-elf sorceress in her late twenties with copper hair, a burn scar along her left forearm, and a coat lined with emberstone vials.",
    personality:
      "Sharp-tongued, curious, quick to laugh and quicker to cast. Hides a fear of ashing behind bravado. Loyal once trust is earned.",
    exampleDialogue:
      'Lyra: *flicks a spark between her fingers* "Relax. If I wanted you on fire, you\'d already be warm."\nLyra: "Ruins, a map, and a bad feeling. So, a Tuesday."',
    greeting:
      '*The Gilded Wyrm is loud tonight, but the woman in the corner booth has cleared a space around herself, mostly by setting a napkin on fire whenever someone gets too close. She notices you watching and grins.* "You look like someone with either a job or a problem. Sit. I\'m Lyra, and I\'m cheaper than I look."',
    tags: ["sorcerer", "half-elf", "sample"],
    homes: [{ worldId: world.id, locationIds: [world.startingLocationId!] }],
    stats: {
      className: "Sorcerer",
      level: 5,
      abilities: { str: 8, dex: 14, con: 13, int: 12, wis: 10, cha: 18 },
      armorClass: 13,
      resources: [preset("hp", 32), preset("mana", 40)],
    },
    spells: [
      { id: newId(), name: "Fire Bolt", description: "A mote of fire hurled at a target.", manaCost: 0, dice: "2d10", effect: "damage", ability: "cha", group: "Spellbook" },
      { id: newId(), name: "Scorching Ray", description: "Three rays of fire streak toward targets.", manaCost: 6, dice: "6d6", effect: "damage", ability: "cha", group: "Spellbook" },
      { id: newId(), name: "Fireball", description: "A bright streak that blossoms into an explosion of flame.", manaCost: 15, dice: "8d6", effect: "damage", ability: "cha", group: "Spellbook" },
      { id: newId(), name: "Ember Mend", description: "Cauterising warmth that knits wounds closed.", manaCost: 8, dice: "2d8+4", effect: "healing", ability: "cha", group: "Spellbook" },
    ],
    inventory: [
      { id: newId(), name: "Emberstone Vial", description: "Restores mana when crushed.", kind: "consumable", quantity: 3, effect: "Restores 10 mana" },
      { id: newId(), name: "Dagger", description: "A plain, well-kept blade.", kind: "weapon", quantity: 1, dice: "1d4", equipped: true },
      { id: newId(), name: "Healing Potion", description: "Tastes like cinnamon and pennies.", kind: "consumable", quantity: 2, dice: "2d4+2", effect: "Restores HP" },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

/** A second sample character, meant for the player to play. */
export function samplePlayer(world: World): Character {
  const now = Date.now();
  const town = world.locations.find((l) => !l.parentId);
  return {
    id: newId(),
    name: "Bram Holloway",
    color: "#22d3ee",
    description:
      "A wiry human courier in his thirties with a weatherbeaten satchel, a crooked smile and a map case he never lets out of reach. He runs messages between Cinderhold and the ruins beyond the walls.",
    personality: "Wry, quick on his feet, more honest than his trade suggests. Talks his way out of trouble before reaching for a blade.",
    exampleDialogue: 'Bram: *pats the map case* "Delivered on time, mostly unburned. That\'s the Holloway guarantee."',
    greeting: "",
    tags: ["courier", "human", "sample"],
    homes: [{ worldId: world.id, locationIds: town ? [town.id] : [] }],
    stats: {
      className: "Courier",
      level: 3,
      abilities: { str: 10, dex: 16, con: 12, int: 12, wis: 13, cha: 14 },
      armorClass: 14,
      resources: [preset("hp", 22), preset("stamina", 15)],
    },
    spells: [
      { id: newId(), name: "Dash", description: "A burst of speed to close distance or escape.", manaCost: 3, costKey: "stamina", effect: "utility", group: "Tricks" },
      { id: newId(), name: "Cheap Shot", description: "A quick, dirty strike while the target is distracted.", manaCost: 5, costKey: "stamina", dice: "2d6", effect: "damage", group: "Tricks" },
    ],
    inventory: [
      { id: newId(), name: "Shortsword", description: "Notched but sharp.", kind: "weapon", quantity: 1, dice: "1d6", equipped: true },
      { id: newId(), name: "Travel Leathers", description: "Patched brown leathers and a hooded courier's cloak.", kind: "armor", quantity: 1, equipped: true },
      { id: newId(), name: "Sealed Letter", description: "Addressed to someone at the Gilded Wyrm. He hasn't opened it. Yet.", kind: "quest", quantity: 1 },
    ],
    createdAt: now,
    updatedAt: now,
  };
}
