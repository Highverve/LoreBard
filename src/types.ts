/**
 * LoreBard data model.
 *
 * Everything persists as plain JSON, one file per entity:
 *   <AppData>/characters/<id>.json
 *   <AppData>/worlds/<id>.json
 *   <AppData>/chats/<id>.json
 *   <AppData>/settings.json
 *
 * Game state (HP, mana, inventory, dice) is owned by code, never by the LLM.
 * The model narrates; the engine decides.
 */

export type ID = string;

// ---------------------------------------------------------------------------
// D&D mechanics
// ---------------------------------------------------------------------------

/**
 * An attribute's key. The classic six ("str", "dex", "con", "int", "wis",
 * "cha") are what the engine rolls with; a world can have its own, each
 * standing in for some of them (see AttributeDef).
 */
export type Ability = string;

export type AbilityScores = Record<Ability, number>;

export interface Spell {
  id: ID;
  name: string;
  description: string;
  /** Cost paid from the resource named by costKey (default "mana"). The field name predates custom resources. */
  manaCost: number;
  /** Which resource the spell spends, e.g. "mana", "stamina". */
  costKey?: string;
  /** Free-form grouping shown in the UI, e.g. "Spellbook", "Martial", "Prayers". Spells are "Actions" in the UI. */
  group?: string;
  /** Its kind, by key: see `ActionType`. Unset: read from its words. */
  type?: string;
  /** Dice expression for damage/healing, e.g. "8d6" or "1d8+3". Optional. */
  dice?: string;
  /** What the dice represent. */
  effect?: "damage" | "healing" | "utility";
  /** Ability used for spell attack / save DC, and the caster's side of a contest. */
  ability?: Ability;
  /**
   * When aimed at someone, they resist with this ability: both roll d20 plus
   * their ability modifier, and it only takes hold if the caster wins (ties go
   * to the target). "none": never resisted. Unset: guessed from the text.
   */
  resist?: Ability | "none";
  /** Every bar it touches when used: "-5" is spent (and has to be there), "+5" gained. Unset: manaCost and costKey say it. */
  bars?: BarChange[];
  /** Only so many times before a rest, beside what it costs. Unset: as often as they can pay for it. */
  uses?: ActionUses;
  /** What it leaves on whoever it takes hold of (or on the user, when nobody else is aimed at). */
  effects?: EffectUse[];
  /** Only in play, never saved: how far they have strengthened it, and the action as it was before (lib/skills.ts). */
  rank?: number;
  plain?: Spell;
}

/** How often an action can be used, and the percent of that a rest gives back. A creature has them all back when a fight ends. */
export interface ActionUses {
  max: number;
  /** Unset: 0. */
  short?: number;
  /** Unset: 100. */
  long?: number;
}

export type ItemKind = "weapon" | "armor" | "consumable" | "quest" | "misc";

export type Rarity = "common" | "uncommon" | "rare" | "very_rare" | "legendary" | "artifact";

/** How dangerous a monster is, from fodder to world-ending. See lib/monsters.ts. */
export type Threat = "harmless" | "minion" | "standard" | "elite" | "boss" | "legendary";
/** The strongest creature that turns up in a place. */
export type PlaceThreat = Threat | "none";
/** How often creatures turn up there, next to the usual. */
export type Density = "low" | "normal" | "high" | "top";

/** Where a creature lives (see lib/spawns.ts). Everything set has to fit; nothing set: it doesn't turn up by itself. */
export interface Homes {
  anywhere?: boolean;
  /** These places, and all inside them. */
  placeIds?: ID[];
  climates?: ID[];
  /** Kinds of place, by key, or own words to look for in a place's name and description. */
  kinds?: string[];
}

/** How creatures turn up by themselves in a world. */
export interface SpawnRules {
  /** In percent, for each threat, at normal density. */
  chances: Record<Threat, number>;
  /** Hours until a place rolls again. */
  hours: number;
  /** Hours each threat stays about after turning up; 0 = for good. */
  stays: Record<Threat, number>;
  /** Rests can be broken into, and the road can hold something; the dark makes both likelier. */
  ambush: boolean;
  travel: boolean;
  dark: boolean;
  /** What each makes of a place's chances, in percent. */
  times: { travel: number; long: number; short: number; night: number };
  /** Hours after an ambush in which there's no other. */
  quiet: number;
}

/** What can set one creature apart from its kind (lib/enhance.ts). Percentages are added to the usual. */
export interface Enhancement {
  id: ID;
  /** Goes before its name: "Venomous Reef Crab". */
  name: string;
  color: string;
  /** What it looks like: all the story hears of it. */
  text: string;
  hp?: number;
  damage?: number;
  armor?: number;
  hit?: number;
  abilities?: Record<Ability, number>;
  /** To staying unseen. */
  sneak?: number;
  /** HP it gets back each round of a fight, in percent of its most. */
  heals?: number;
  /** Never flees. */
  fearless?: boolean;
  /** Goes for the weakest. */
  preys?: boolean;
  /** What a hit of its can bring on. */
  effects?: EffectUse[];
  /** The types of creature that can have it, or can't. Unset: any. */
  types?: string[];
  not?: string[];
  threats?: Threat[];
  /** What one can be called because of it: "the Undying". */
  titles?: string[];
}

export interface EnhanceRules {
  /** How often a creature is enhanced, or has a title, in percent. */
  chances: Record<Threat, number>;
  titles: Record<Threat, number>;
  /** What each enhancement adds to its XP and loot, in percent. */
  xp: number;
  loot: number;
  /** Titles for anyone. */
  names: string[];
  list: Enhancement[];
}

/** Creatures with gear on them (lib/arms.ts). */
export interface EquipRules {
  /** How often one has some, and how often each thing is upgraded or enchanted, in percent. */
  chances: Record<Threat, number>;
  improved: Record<Threat, number>;
}

/** Whether someone has noticed the one you play (lib/awareness.ts). */
export type Notice = "unaware" | "suspicious" | "aware";

/** A kind of background figure (lib/crowdroles.ts). */
export interface CrowdRole {
  id: ID;
  name: string;
  /** Added to their rolls to notice someone. */
  watch: number;
  /** A figure called by one of these is one. None: everyone the others don't name. */
  words: string[];
}

/** A level of difficulty (lib/difficulty.ts). Percentages are of what it would be otherwise; whole numbers are added. */
export interface Difficulty {
  id: ID;
  name: string;
  /** New adventures start on it. */
  usual?: boolean;
  /** Off: nobody comes to blows. */
  combat: boolean;
  /** HP of creatures as they turn up, in percent. */
  hp: number;
  /** What foes deal, in percent, and what they add to hit. */
  damage: number;
  hit: number;
  /** Which attacks foes pick: -2 the lightest … 2 the heaviest. */
  heavy: number;
  /** Whom they go for: -1 anyone, 0 as they see fit, 1 the weakest. */
  tactics: number;
  /** How soon they run: 1 often … -2 never. */
  flee: number;
  /** Chance of creatures turning up, in percent; how many more come at once; steps the worst of a place moves. */
  spawns: number;
  group: number;
  threat: number;
  /** Steps it moves further after dark. */
  dark: number;
  /** Chance of ambushes, in percent. */
  ambush: number;
  /** Chance of enhanced creatures, in percent of the world's. 0: no titles either. */
  enhanced: number;
  /** The same for creatures with gear on them. */
  equipped: number;
  /** XP and loot earned, in percent. */
  xp: number;
  loot: number;
  /** Added to the checks of you and your group. */
  checks: number;
  /** Added to the rolls of everyone who might notice you. */
  watch: number;
  /** Taken off your rolls to make out strangers. */
  strange: number;
  /** Added to what it takes to steal from someone. */
  steal: number;
  /** How often the game lends a hand (lib/assist.ts), in percent. 0: never, 100: every time it could. */
  assist: number;
  /** What going down does. Unset: as the world has it. */
  death?: DeathRules["mode"];
}

/** What going down does in a world (lib/death.ts). */
export interface DeathRules {
  /** "out": you come round somewhere else. "back": the story goes back to before it. "dead": that's it for them. */
  mode: "out" | "back" | "dead";
  /** What you come round with, in percent of your HP. */
  health: number;
  /** How long you're out, in hours, rolled between these. */
  hours: [number, number];
  /** Lost of your coins, and of the XP toward your next level, in percent. */
  coins: number;
  xp: number;
  /** How many things are left behind, of which: only what's in the pack, or what's worn and held as well, and only these kinds (none: any). */
  items: [number, number];
  /** How much of a stack goes when it's one of those, in percent, rolled between these. */
  stack: [number, number];
  worn: boolean;
  kinds: ItemKind[];
  /** Worn off the bars of what you wear and hold, in percent. */
  wear: number;
  /** What you come round with besides: effects laid on you. */
  effects: EffectUse[];
  /** With "dead": the chance for each companion who is down as well, in percent. */
  companions: number;
  /** Whoever still stands gets you up once a fight is won, or when you go down outside one. */
  helpYou: boolean;
  /** Companions who are down get up as well once a fight is won. */
  helpThem: boolean;
}

/** What going down cost. */
export interface Losses {
  items: { name: string; quantity: number }[];
  coins: number;
  xp: number;
  /** In percent, when gear wore. */
  wear?: number;
}

/**
 * A creature in the bestiary (the Monsters tab). In a chat, each one that
 * appears is a MonsterInstance with its own copy of this sheet.
 */
export interface Monster {
  id: ID;
  name: string;
  /** What it looks like and what it is. */
  description: string;
  /** How it acts and fights (and talks, if it can). */
  behavior: string;
  /** What its portrait shows, as visual traits for the picture model; empty means the description. */
  picture?: string;
  /** Beast, Undead, Humanoid, Dragon… */
  type: string;
  threat: Threat;
  level: number;
  armorClass: number;
  hp: number;
  abilities: AbilityScores;
  /** Attacks and abilities (free to use). */
  attacks: Spell[];
  /** What it has on it or is made of; rolled for each one as it appears. */
  carries?: Carry[];
  /** Its slot type (Characters > Slots): what it can wear and hold and where it can be hurt. Unset: read from what it is. */
  body?: ID;
  /** Can talk; otherwise it only acts and makes sounds. */
  speaks: boolean;
  /** It talks without a voice, straight into the mind of the one you play. */
  mind?: boolean;
  /** How it comes across when it talks, or would if it were understood: "in smells and pictures". */
  talk?: string;
  homes?: Homes;
  /** When it is about. Unset: day and night. */
  active?: "day" | "night";
  /** Worlds that use it; empty = any world. */
  worldIds: ID[];
  /** Portrait (an image ref). */
  image?: string;
  color: string;
  createdAt: number;
  updatedAt: number;
}

/** A monster that appeared in a chat: its own copy of the sheet, and a name ("Goblin 2"). */
export interface MonsterInstance {
  id: ID;
  /** The bestiary entry it came from (unset: improvised by the DM). */
  monsterId?: ID;
  name: string;
  /** Its own copy; its HP can differ a little from its kind's. */
  sheet: Monster;
  /** How it was hurt before the story met it, and the HP that left it. */
  wound?: string;
  hp?: number;
  /** What sets it apart, already counted in on its sheet; `plain` is what that had before. */
  enhanced?: Enhancement[];
  plain?: Pick<Monster, "hp" | "armorClass" | "abilities">;
  /** What it's known as: "the Unbroken". */
  title?: string;
  /** What it carried when it appeared: to use, to lose, and left behind when it dies. */
  pack?: Item[];
  /** What its body leaves once it's dead (hide, fangs). */
  remains?: Item[];
  createdAt: number;
}

/**
 * An item in the catalog (the Items tab): a template. Characters carry copies
 * (Item, with catalogId), so a copy can be enchanted or broken on its own.
 */
export interface CatalogItem {
  id: ID;
  name: string;
  description: string;
  kind: ItemKind;
  /** Where it's worn or held: a kind of slot, "two-handed" or "none" (see lib/body.ts). Unset: read from its name. */
  slot?: string;
  rarity: Rarity;
  /** Worth in coins. */
  value: number;
  dice?: string;
  effect?: string;
  /** What it does by rule: bars it fills or drains when used, effects it brings, and what kind of thing it is ("food"). */
  bars?: BarChange[];
  effects?: EffectUse[];
  tags?: string[];
  /** The world's action it teaches whoever uses it, by id. */
  teaches?: ID;
  /** A weapon's kind, by key. Unset: read from its name. */
  weapon?: string;
  /** The most each of its bars holds, by key; 0: it doesn't have that one. Unset: as the world's rules say for its kind (lib/itembars.ts). */
  gauges?: Record<string, number>;
  /** Once broken, it's gone. */
  unrepairable?: boolean;
  /** What a raw material is, by key (lib/items.ts): any crystal will do. Not a tag: those can fill a bar. */
  material?: string;
  /** A gem with an effect in it, to be set into something (lib/enchant.ts). */
  bears?: EffectUse;
  /** Worlds that use it; empty = any world. */
  worldIds: ID[];
  /** Icon (an image ref). */
  icon?: string;
  /** What its icon shows, as plain visual words for the picture model; empty means its name and description. */
  picture?: string;
  /** The creature it is, caught: butchering it gives what that one leaves. */
  creature?: ID;
  /** Actions of its own, those of the world's it goes without (by id), and whether it can be dropped. Unset: yes, but for quest items (lib/itemactions.ts). */
  actions?: ItemAction[];
  lacks?: ID[];
  droppable?: boolean;
  createdAt: number;
  updatedAt: number;
}

/** So many of a stack that belong to someone else. */
export interface Owned {
  id: ID;
  name: string;
  n: number;
}

export interface Item {
  id: ID;
  name: string;
  /** The errand written on it, which can be read again. */
  reads?: ID;
  description: string;
  kind: ItemKind;
  quantity: number;
  /** Dice expression for weapons/consumables, e.g. "1d8" or "2d4+2". */
  dice?: string;
  /** Free-form mechanical notes shown to the DM, e.g. "+1 AC", "restores 10 mana". */
  effect?: string;
  equipped?: boolean;
  /** Where it's worn or held, as on a catalog item. */
  slot?: string;
  /** The slots it takes up on whoever has it on, by key. Worked out in play. */
  at?: string[];
  /** By rule, as on a catalog item. Unset: as the catalog item says. */
  bars?: BarChange[];
  effects?: EffectUse[];
  tags?: string[];
  teaches?: ID;
  /** A weapon's kind, by key. Unset: read from its name. */
  weapon?: string;
  /** The most each of its bars holds, by key; 0: it doesn't have that one. Unset: as the world's rules say for its kind (lib/itembars.ts). */
  gauges?: Record<string, number>;
  /** Once broken, it's gone. */
  unrepairable?: boolean;
  /** Bars that aren't as they came, one entry for each of the stack, the one in use first. The rest of the stack is whole. */
  pieces?: Record<string, number>[];
  /** Only in play: it's broken or has run out, and what it was before that. */
  out?: "broken" | "empty";
  whole?: { dice?: string; effects?: EffectUse[] };
  /** Found, and not known for sure. "all": what it is; "curse": only whether something is wrong with it. */
  veiled?: "all" | "curse";
  /** As on a catalog item. */
  actions?: ItemAction[];
  lacks?: ID[];
  droppable?: boolean;
  /** It has a recipe of the world's written on it, by id: using it teaches it. */
  recipe?: ID;
  /** Conditional effects that hold for whoever put it on (their EffectUse `only` was answered yes). */
  yes?: ID[];
  /** Only on a creature that turned up with it: what it adds to its armor while it's on (lib/arms.ts). */
  fitted?: number;
  /** How many levels better it was made, and its name before anything was done to it (lib/enchant.ts). */
  upgrade?: number;
  base?: string;
  /** Whom it was stolen from, and how many of these (lib/owners.ts). */
  owners?: Owned[];
  /** A gem with an effect in it. */
  bears?: EffectUse;
  /** The catalog item this is a copy of. */
  catalogId?: ID;
  rarity?: Rarity;
  value?: number;
  /** Icon (an image ref), copied from the catalog. */
  icon?: string;
}

/**
 * A tracked bar such as HP, Mana, Stamina or Resistance. The key "hp" is
 * special: damage, healing and enemy attacks act on it, and 0 means "down".
 */
export interface Resource {
  /** Stable id used by events and spell costs: "hp", "mana", "stamina"... */
  key: string;
  name: string;
  max: number;
  /** Floor of the bar (default 0). Negative allows e.g. Sanity below zero. */
  min?: number;
  /** Value when the character joins a chat or rests (default: max). */
  start?: number;
  color: string;
  // --- From the world's rules, on characters in play (see lib/rules.ts) ---
  /** Changes by itself as time passes: this much every so many hours. For you and your group. */
  drift?: { amount: number; hours: number };
  /** Using something of this kind changes it: food, +30. */
  tags?: { tag: string; amount: string }[];
  /** What it brings while it is this low or this high. */
  marks?: BarMark[];
  /** A long rest leaves it as it is. */
  keep?: boolean;
}

// ---------------------------------------------------------------------------
// A world's rules (the Rules tab; see lib/rules.ts)
// ---------------------------------------------------------------------------

/** A change to a bar, by its key: "+10", "-5" or dice ("2d4+2"). */
export interface BarChange {
  key: string;
  amount: string;
  /** For an action: whose bar. Unset: what's spent is the user's, what's given goes to whoever it's aimed at (see `barsFor`). */
  on?: "user" | "target";
}

/** At or below (or at or above) this share of the bar, in percent, an effect holds. */
export interface BarMark {
  at: number;
  side: "below" | "above";
  effect: ID;
}

/** A level of an item's bar, and what it does to whoever has the item on. */
export interface ItemMark extends BarMark {
  /** Only on this kind of item. */
  kind?: ItemKind;
}

/** Something that can be done with a thing (lib/itemactions.ts). */
export interface ItemAction {
  id: ID;
  name: string;
  /** For the story line: "lights". */
  verb?: string;
  /** Other words for it, in a message: "ignite". */
  says?: string[];
  /** An action type's key: a slow one takes too long in a fight. */
  type?: string;
  /** What the game does for it, besides what follows: use it up as it is, put it on, look it over, cut it up, give it to someone, drop it, or have it go off at the target. */
  does?: "use" | "equip" | "inspect" | "butcher" | "give" | "drop" | "burst";
  /** In the world's list: which things have it. */
  kinds?: ItemKind[];
  tags?: string[];
  /** Turns it on or off, and the word for how it is then: "lit". */
  turns?: "on" | "off";
  state?: string;
  /** Only while it's on, or off. */
  needs?: "on" | "off";
  /** What it's rolled with, and against what. */
  ability?: Ability;
  dc?: number;
  /** Who it's for. Unset: the one doing it. */
  target?: "any" | "other";
  resist?: Ability;
  bars?: BarChange[];
  effects?: EffectUse[];
  /** Changes to the item's own bars. */
  gauges?: { key: string; amount: number }[];
  /** Uses one up, and what is left of it. "{item}" stands for its name. */
  spend?: boolean;
  into?: string;
  /** Takes no turn in a fight. */
  free?: boolean;
  off?: boolean;
}

/** A bar on items: durability, portions, charges (lib/itembars.ts). */
export interface ItemBar {
  key: string;
  name: string;
  color: string;
  text?: string;
  max: number;
  /** This much more for each rarity above Common. */
  finer?: number;
  /** Unset: full. */
  start?: number;
  drift?: { amount: number; hours: number };
  /** Time only tells on it while it's on, or worn or held if it can't be turned on. */
  held?: boolean;
  /** Added each round (a burning fuse: -1). */
  round?: number;
  /** What one use takes, a blow that lands with it, and a blow that whoever has it on takes. */
  use?: number;
  hit?: number;
  struck?: number;
  /** At nothing: of no use until it's repaired or refilled, gone, turned into something else, or it goes off on whoever has it. */
  empty: "broken" | "gone" | "turns" | "nothing" | "bursts";
  /** What it turns into. "{item}" stands for its name. */
  turns?: string;
  /** Things that have it without being told to. None: only items that say so. */
  kinds?: ItemKind[];
  tags?: string[];
  marks?: ItemMark[];
  /** Can be repaired, by whoever deals in such things. */
  repair?: boolean;
  /** Not used in this world. */
  off?: boolean;
}

/** What each new level adds to a bar's most: so much, plus an attribute's modifier. Both empty: nothing. */
export interface BarGrowth {
  add: number;
  by?: Ability;
}

/** How levels work in a world (lib/levels.ts). */
export interface LevelRules {
  /** The highest there is. */
  cap: number;
  /** XP from level 1 to 2. */
  first: number;
  /** How the later ones compare, when rewards grow with your level: quicker and quicker, the same, or slower. */
  pace: "fast" | "even" | "slow";
  /** Attribute points, at every so many levels. */
  points: number;
  every: number;
  /** No attribute is raised past this. */
  top: number;
  /** Skill points, at every so many levels. */
  skills: number;
  skillEvery: number;
  /** How often one action can be strengthened. */
  ranks: number;
  /** Skill points to learn an action. */
  learnCost: number;
  hp: BarGrowth;
  /** What brings XP, and how much; what isn't set here is the usual. */
  xp?: Partial<XpRules>;
}

/** XP per level of whoever gets it, by what it's for. */
export type XpRules = Record<Threat | QuestTier | "step" | "place" | "hard" | "found", number>;

export interface BarRule extends Resource {
  /** Unset: a tenth of its size each level. */
  grows?: BarGrowth;
  /** Who has it: people, only you, or creatures too. */
  who: "people" | "player" | "all";
  /** What it means, for the model and the reader. */
  text?: string;
}

export interface AttributeDef {
  key: string;
  name: string;
  /** Three or four letters, for tight spots. */
  short: string;
  text?: string;
  /** Which of the classic six the engine rolls it for. */
  as: Ability[];
}

/** How an effect gets onto someone: from an item or an action. */
export interface EffectUse {
  /** One of the world's effects, or "own". */
  effect: ID;
  /** An effect of its own, in no catalog: a +1 to armor. */
  is?: Effect;
  /** Items: when used, when a blow with it lands, for as long as it's worn or held, or while it's on (lit, running). Actions: always "use". */
  when: "use" | "hit" | "worn" | "on";
  /** One of the item's defects: out of sight until it's found out, and gone once it's lifted. */
  curse?: boolean;
  /** On the one using it, not on the target. */
  self?: boolean;
  /** Only if the model says yes to this: "the wearer is Celestine". */
  only?: string;
  /** How long it holds from this one, when not as long as the effect usually does. */
  lasts?: Effect["lasts"];
  /** An enchantment: added to the thing after it was made (lib/enchant.ts). `word`: what it's called, when that isn't the effect's name. */
  added?: boolean;
  word?: string;
  /** How often a blow with it brings the effect on, in percent. Unset: always. */
  chance?: number;
}

/** Something that holds someone for a while: what it does, how long, and how often. */
export interface Effect {
  id: ID;
  name: string;
  /** What it's like, in a few words: the model plays it. */
  text: string;
  good?: boolean;
  /** "once": over as it happens. "cured": until something takes it away. */
  lasts: "once" | "cured" | { n: number; unit: "rounds" | "minutes" | "hours" | "days" };
  /** Bars it changes: as it starts, or each time `every` comes round. */
  bars?: BarChange[];
  every?: "round" | "hour" | "day";
  /** Attributes raised or lowered while it holds, by key. */
  abilities?: Record<Ability, number>;
  armor?: number;
  /** To their attack rolls, and to the damage of their blows. */
  hit?: number;
  damage?: number;
  /** To their checks and contests, when the model says the roll is about this: "deciphering old texts", +2. */
  helps?: { with: string; amount: number };
  /** They can't act in a fight. */
  held?: boolean;
  /** From something worn or held: it can't be taken off or put away. */
  stuck?: boolean;
  /** What it can be put on as an enchantment. Unset: weapons for what harms, things to wear for what helps (lib/enchant.ts). */
  enchants?: "none" | "weapon" | "worn" | "any";
  /** It removes the defects of one thing they carry, of those they know about. */
  lifts?: boolean;
  /** Of everything they carry instead, known or not. */
  liftsAll?: boolean;
  /** Fills a bar of one item they carry: a repair, a refill. */
  restores?: { key: string; amount: number };
  /** They and creatures of these types understand each other; on a creature, everyone understands it. An empty list: every type. */
  speech?: string[];
  /** They won't strike whoever did this to them. */
  calm?: boolean;
  /** Being hurt ends it. */
  breaks?: boolean;
  /** Each round they roll this to shake it off. */
  shake?: Ability;
  /** It's the state of one part of their body: which slot, and what state (lib/body.ts says what each means). */
  part?: { slot: string; state: PartState };
}

/** An action anyone in the world can learn, or that everyone simply has. */
/** A kind of action: magic, a social skill, a craft (lib/actiontypes.ts). */
export interface ActionType {
  key: string;
  name: string;
  /** How using one is told: "casts", "tries". */
  verb: string;
  /** What it is, for whoever tells it. */
  text: string;
  /** Rolled with the best of these. Empty: whatever fits. */
  abilities: Ability[];
  /** What someone it's aimed at resists with, when the action doesn't say. */
  resist?: Ability;
  /** When nobody resists, it still has to be pulled off: a check. */
  check?: boolean;
  /** Takes too long for a fight. */
  slow?: boolean;
}

/** A kind of weapon: wielded with the best of its attributes, for hitting and for damage (lib/weapons.ts). */
export interface WeaponKind {
  key: string;
  name: string;
  abilities: Ability[];
}

export interface RuleAction extends Spell {
  everyone?: boolean;
}

/** What can be the matter with a part of a body. */
export type PartState = "hurt" | "maimed" | "restrained";

/** A place on a body to wear or hold something, and a part that can be injured. */
export interface BodySlot {
  key: string;
  name: string;
  /** The kind of thing that goes there: "head", "hand", "accessory", or one of its own ("tail"). */
  fits: string;
  /** Can't be injured. */
  tough?: boolean;
  /** Still of use, and holds what's in it, when maimed. */
  keeps?: boolean;
}

/** A people of a world: what their bodies are like, and what comes with being one. */
export interface Race {
  id: ID;
  name: string;
  /** What they look like and how they are. */
  text: string;
  /** Added to everyone's scores, by attribute. */
  abilities?: Record<Ability, number>;
  /** Actions (of the world's rules) they all have. */
  actions?: ID[];
  /** The slot type they have. Unset: a person's. */
  slotType?: ID;
  /** Slots of their own, from before there were slot types: they become a type (see `settled`). */
  slots?: BodySlot[];
}

/** A set of slots that races and creatures share. */
export interface SlotType {
  id: ID;
  name: string;
  slots: BodySlot[];
}

/** What a look at a stranger tells: the totals it takes, and when you may look again. */
export interface InsightRules {
  on: boolean;
  /** Bars, what they wear and hold, level and occupation. */
  some: number;
  /** Name, attributes, armor class, coins and XP. */
  much: number;
  /** Actions and everything they carry. */
  all: number;
  /** Hours before another look can tell more. */
  hours: number;
}

/** What it takes to steal from someone: numbers to beat, and what is added to them. */
export interface PocketRules {
  rarity: Record<Rarity, number>;
  coins: number;
  /** Added for what they wear or hold. */
  worn: number;
  /** Taken off when they haven't noticed you, or only suspect something. */
  unaware: number;
  suspicious: number;
  /** Added for each thing taken off them before, in the same place. */
  more: number;
  /** How long someone who caught you gives you no other chance. */
  hours: number;
}

export interface Rules {
  /** Unset: only people, with a person's slots. */
  races?: Race[];
  /** Unset: the built-in ones. */
  slotTypes?: SlotType[];
  /** Unset: the built-in ones. */
  crowdRoles?: CrowdRole[];
  /** What differs from the usual: see DEFAULT_POCKETS. */
  pockets?: Partial<PocketRules>;
  /** What differs from the usual: see DEFAULT_INSIGHT. */
  insight?: Partial<InsightRules>;
  bars: BarRule[];
  /** Bars on items. Unset in worlds saved before there were any: the built-in ones. */
  itemBars?: ItemBar[];
  /** What can be done with items. Unset in worlds saved before there were any: the built-in ones. */
  itemActions?: ItemAction[];
  /** Saved since there was Give: without it in the list, it was taken out on purpose. */
  gives?: true;
  /** The effect of understanding creatures has been added to the list. */
  talks?: true;
  /** Empty: the classic six. */
  attributes: AttributeDef[];
  actions: RuleAction[];
  /** Kinds of weapons. Unset: the built-in ones. */
  weaponKinds?: WeaponKind[];
  /** What differs from the usual: see DEFAULT_LEVELS. */
  levels?: Partial<LevelRules>;
  /** What differs from the usual: see DEFAULT_SPAWNS. */
  spawns?: Partial<SpawnRules>;
  /** What differs from the usual: see DEFAULT_ENHANCED. */
  enhanced?: Partial<EnhanceRules>;
  /** What differs from the usual: see DEFAULT_EQUIPPED. */
  equipped?: Partial<EquipRules>;
  /** What differs from the usual: see DEFAULT_DEATH. */
  death?: Partial<DeathRules>;
  /** Unset: the four built in (lib/difficulty.ts). */
  difficulties?: Difficulty[];
  /** Unset: the ones built in. */
  actionTypes?: ActionType[];
  effects: Effect[];
  /** What can be wrong with an item, while it's worn or held. Unset in worlds saved before there were any: the built-in ones. */
  defects?: Effect[];
}

/** An effect holding someone now, as it was when it began. */
export interface ActiveEffect {
  effect: Effect;
  by?: ID;
  /** In-game minutes, and the round, it began at. */
  at: number;
  round: number;
  /** What it does to the most their bars hold, by changing the attribute those grow with. */
  shift?: Record<string, number>;
}

export interface CharacterStats {
  /** Only on characters in play: their world's rules, and what effects add to their blows. Never saved. */
  rules?: Rules;
  bonus?: { hit: number; damage: number };
  /** Their sheet's attributes, when `abilities` has what they put in and what holds for now counted in. Never saved. */
  own?: AbilityScores;
  className: string;
  level: number;
  abilities: AbilityScores;
  armorClass: number;
  resources: Resource[];
  /** @deprecated Pre-resources format; migrated on load. */
  maxHp?: number;
  /** @deprecated Pre-resources format; migrated on load. */
  maxMana?: number;
}

// ---------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------

export interface Character {
  id: ID;
  name: string;
  /** The parts of their name (unset for names typed by hand, or older characters). */
  named?: PersonName;
  /** Data URL or file path. Thumbnail generation comes later. */
  avatar?: string;
  /** What their portrait shows, as plain visual words for the picture model; empty means the description. */
  picture?: string;
  /** Accent color used for the character's name and bubble glow. */
  color: string;
  /** Who they are: appearance, background. */
  description: string;
  /** How they behave and speak. */
  personality: string;
  /**
   * How strongly events move their feelings: the DM's suggested change is multiplied by this.
   * 0 = never changes, 0.5 = default (missing means 0.5), 1 = as the DM judges, 2 = very touchy.
   */
  sensitivity?: number;
  /** Example lines in the character's voice. Helps the model nail the tone. */
  exampleDialogue: string;
  /** Opening message when a new chat starts with this character. */
  greeting: string;
  tags: string[];
  stats: CharacterStats;
  spells: Spell[];
  inventory: Item[];
  /** Coins they carry when an adventure starts. */
  coins?: number;
  /** Experience toward their next level (see lib/levels.ts). */
  xp?: number;
  /**
   * Worlds this character lives in, and where in each they are usually found.
   * A character is part of a world's cast (and can be brought into scenes by the DM) only when listed here.
   */
  homes?: Home[];
  /** Their race, among those of their world (Characters > Races). */
  race?: ID;
  /** Creatures only: their slot type. */
  body?: ID;
  /** When they were born, on the calendar of their first home's world (minutes since year 1). Their age follows from it. */
  born?: number;
  /** @deprecated Single world from before homes existed; migrated on load. */
  worldId?: ID;
  createdAt: number;
  updatedAt: number;
}

export interface Home {
  worldId: ID;
  /** Places they're often found. Empty = anywhere in the world. */
  locationIds: ID[];
}

// ---------------------------------------------------------------------------
// Worlds & locations
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Quests
// ---------------------------------------------------------------------------

/** main: the world's big story; side: a story of its own; errand: a small favour. */
export type QuestTier = "main" | "side" | "errand";
export type StepKind = "go" | "talk" | "fetch" | "deliver" | "defeat" | "discover" | "other";

/** One step of a quest: a goal, which may have several ways through. */
export interface QuestStep {
  id: ID;
  kind: StepKind;
  /** What has to happen: "Get into the Vault", "Ask Mira about the ledger". */
  goal: string;
  /** Known ways to do it ("bribe the guard", "the sewers"); any way the story finds counts. */
  approaches: string[];
  locationId?: ID;
  characterId?: ID;
  /** A catalog item to find or deliver. */
  itemId?: ID;
  /** A bestiary creature to defeat. */
  monsterId?: ID;
  /** Worth a little more when done, never needed to finish the quest. Written with the quest, or added by the story. */
  bonus?: boolean;
  /** A bonus step of an adventure's copy that nobody has come across yet: the player doesn't see it. */
  hidden?: boolean;
}

export interface Quest {
  id: ID;
  worldId: ID;
  tier: QuestTier;
  title: string;
  /** What the giver asks, as the player first hears it. */
  hook: string;
  /** For the DM: what's really going on, secrets and twists. */
  notes: string;
  giverId?: ID;
  /** Where it starts (usually where the giver is). */
  locationId?: ID;
  steps: QuestStep[];
  reward: { coins: number; xp: number; itemIds: ID[] };
  /** Quests that must be finished before this one is offered. */
  requires: ID[];
  /** A quest line this is a part of, by name. */
  arc?: string;
  createdAt: number;
  updatedAt: number;
}

export type Population = "none" | "sparse" | "some" | "busy" | "dense";

export interface Location {
  id: ID;
  name: string;
  description: string;
  /** For nesting: a tavern inside a city inside a region. */
  parentId?: ID;
  /** Picture of the place (an image ref, see lib/images.ts). */
  image?: string;
  /** Dimmed, blurred copy of `image` shown behind the chat. */
  backdrop?: string;
  /** Looping background sound for this place (see lib/ambience.ts). Unset = guessed from the name. */
  ambience?: string;
  /** Cell on its parent's map (the world map for top-level places). Unset = placed automatically. */
  map?: MapCell;
  /** Under a roof or underground, so weather doesn't reach it; false = in the open. Unset = guessed from the name, or as the place it's inside. */
  interior?: boolean;
  /** Not open to just anyone, until the story lets the group in (see lib/access.ts). */
  restricted?: boolean;
  /** How many people are about there, at most (see lib/population.ts). Unset = guessed from the name and description. */
  population?: Population;
  /** The strongest creature that turns up there. Unset: as the place around it. */
  threat?: PlaceThreat;
  /** How often they do. Unset: as the place around it. */
  density?: Density;
  /** Whether there's anything to gather there. Unset: outside and in caves, not in buildings (see gathersAt in lib/gathering.ts). */
  gathers?: boolean;
  /** A stop on the way between two places on its map (see lib/travel.ts): the road's two ends, and the landmark it was drawn from. */
  /** `spot`: only where an ambush broke a journey off, so many minutes from `from`, on the way to `toward`. On no map once they've left it. */
  between?: { from: ID; to: ID; landmarkId: ID; kind: LandmarkKind; spot?: { gone: number; toward: ID } };
  /** Objects standing here: chests, doors, torches. Unset = given some when a story first arrives (see lib/things.ts). */
  things?: Thing[];
}

/** An object in a place, and how it is before anyone touches it. */
export interface Thing {
  id: ID;
  name: string;
  /** A short line on what it looks like. */
  text: string;
  /** Blows it stands before it breaks; sturdier things also turn more of them. Unset = can't be broken. */
  durability?: number;
  /** Can be opened and closed. */
  opens?: boolean;
  /** Stands open to begin with. */
  open?: boolean;
  /** Locked to begin with, and what a roll must reach to pick it. */
  lock?: number;
  /** The item that unlocks it, by name. */
  key?: string;
  /** Can be lit and put out, and which it is to begin with. */
  light?: "lit" | "unlit";
  /** Things can be kept in or on it. */
  holds?: boolean;
  /** Light enough to carry off: taken, it becomes an item. */
  takes?: boolean;
  /** What's in it, set by hand. Unset = drawn from the world's items when it's first looked into. */
  contents?: Ware[];
  coins?: number;
  /** The workstation it is, by key, or "none". Unset: read from its name. */
  station?: string;
  /** The gathering spot it is, by id, and how many goes it's good for. */
  spot?: ID;
  goes?: number;
  /** Any other word on how it is: "Humming", "Rusted shut". */
  state?: string;
}

/** How one sort of gathering goes: felling trees, breaking rock, searching shelves. */
export interface GatherType {
  key: string;
  name: string;
  /** What else such a thing is called. */
  words: string[];
  /** Any one of these will do, by an item's name, its tags or its kind of weapon. None: bare hands. */
  tools: string[];
  ability: Ability;
  /** What the roll has to reach for Common things, and how much more for each rarity above. */
  dc: number;
  step: number;
  /** Takes a roll at all. */
  fails: boolean;
  minutes: number;
  /** How many goes one is good for, from and to. */
  chances: [number, number];
  /** Days until it's all there again; 0: never. */
  regrows: number;
  where: "anywhere" | "outdoors" | "indoors";
  /** Loot tables that may add something, by id. */
  tables: { id: ID; chance: number }[];
  /** What its spots usually give, for whoever writes them. */
  gives: string;
  /** How much of it there is: all its spots' chances times this, in percent. */
  often: number;
}

/** Something out there to gather from: an Ironwood Tree, a Mithril Vein. */
export interface GatherSpot {
  id: ID;
  /** Its type, by key. */
  type: string;
  name: string;
  description: string;
  /** What every good go brings, each rolled by itself. The first is the main one. `hand`: takes no tool. */
  gives: (LootExtra & { hand?: boolean })[];
  /** Where it's found, with all that lies inside. None: anywhere that suits its type. */
  placeIds: ID[];
  /** How often a place that could have it does, in percent. */
  chance: number;
  /** What the roll has to reach, when not as its type says. */
  dc?: number;
  icon?: string;
  /** What its picture shows, as plain visual words. */
  picture?: string;
  createdAt: number;
}

export interface Gathering {
  types: GatherType[];
  spots: GatherSpot[];
}

/** Where things are made: an object counts as one by a word in its name. */
export interface Workstation {
  key: string;
  name: string;
  words: string[];
  /** A place with one of these in its name or description gets one along with its other objects. */
  places: string[];
  /** Kinds of items it can repair and upgrade. */
  repairs: ItemKind[];
  /** Effects are put into things here, and drawn out of them. */
  enchants?: boolean;
}

/** One line of what a recipe takes: a particular item, any of a material, or any with a tag. */
export interface RecipePart {
  count: number;
  /** A particular item, and its name for when it's gone from the catalog. */
  itemId?: ID;
  name?: string;
  material?: string;
  tag?: string;
  /** At least this fine (for a material or a tag). */
  rarity?: Rarity;
}

export interface Recipe {
  id: ID;
  /** What it makes, and how many at once. */
  itemId: ID;
  name: string;
  count: number;
  parts: RecipePart[];
  /** What's left over: an empty flask. */
  leaves?: { itemId: ID; name: string; count: number };
  /** The kind of workstation, by key. Unset: anywhere. */
  station?: string;
  /** Everyone knows it from the start. */
  innate?: boolean;
  /** Coins it takes, besides. */
  coins?: number;
  minutes: number;
  /** What the roll has to reach. Unset: by the rarity of what it makes. */
  dc?: number;
  /** Unset: dexterity, or intelligence for what's brewed. */
  ability?: Ability;
  /** Only in play: what it makes, when no catalog has it (an enchanted gem). */
  made?: CatalogItem;
}

export interface Crafting {
  recipes: Recipe[];
  stations: Workstation[];
  /** Anything finer than Common takes a roll. */
  rolls: boolean;
  /** What merchants make to order: with your materials, or for coins alone too. */
  merchants: "off" | "materials" | "both";
  /** How often a chest or a creature has a written recipe with it, in percent. */
  scrolls: number;
  /** What a repair costs, in times the worth of the materials. */
  repairFee: number;
  /** What a merchant asks for making something, in times its worth: from your materials, and all theirs. */
  makeFee: number;
  buyFee: number;
  /** Weapons and armor can be made better, up to this many levels by rarity. */
  upgrades: boolean;
  upgradeCaps: Record<Rarity, number>;
  /** Effects can be put on things: by gems of these materials, so many by rarity. */
  enchanting: boolean;
  /** What this world calls it. Empty: enchanting. */
  enchantName?: string;
  gems: string[];
  enchantSlots: Record<Rarity, number>;
  /** How often a blow brings one on, in percent. */
  enchantChance: number;
  enchantAbility: Ability;
  /** A natural 1 leaves a defect. */
  enchantFlaws: boolean;
  /** Drawing an effect out of a thing destroys it. The roll is harder by 2 for every rarity. */
  extract: boolean;
  extractDc: number;
  /** What falling short does to it: half its durability, or all of it. */
  extractFail: "wear" | "lose";
  /** How often gems, and weapons and things to wear, are found with an effect, in percent. */
  gemsFound: number;
  enchantedFound: number;
}

/** So many items of one rarity, and how often in percent. */
export interface LootRow {
  rarity: Rarity;
  items: [number, number];
  chance: number;
}

/** Which items: each part narrows it down, and what isn't set is open. */
export interface LootFilter {
  kind?: ItemKind;
  /** A weapon's kind by key, or for anything else the kind of slot it's worn in. */
  type?: string;
  /** One of these is in its name or tags. */
  words: string[];
}

/** One particular item, how many and how often in percent. */
export interface LootExtra {
  itemId: ID;
  items: [number, number];
  chance: number;
}

/** Something a creature has. */
export interface Carry extends LootExtra {
  /** Part of its body: nobody can use or take it before it's dead. */
  body?: boolean;
}

/** What turns up in one sort of container, on one sort of creature or with one sort of merchant. */
export interface LootTable {
  id: ID;
  name: string;
  for: "container" | "creature" | "merchant" | "gathering";
  /** Words in a container's name (or "locked"), a creature's name or type, or a merchant's trade. None: for whatever no other table fits. */
  tags: string[];
  /** Only creatures this dangerous. Unset: any. */
  threats?: Threat[];
  /** What the rows draw from: items that fit any of these. None: everything. */
  from?: LootFilter[];
  rows: LootRow[];
  /** Particular items, on top of the rows. */
  extras?: LootExtra[];
  /** How many coins at level 1, from and to; more later. Merchants have none. */
  coins: [number, number];
}

export interface Loot {
  tables: LootTable[];
  /** How often something found is newly made up, and joins the catalog. */
  fresh: "never" | "rarely" | "sometimes" | "often";
  /** Rare and finer things found that have a defect, in percent. Unset: 5. */
  curses?: number;
  /** Hours a thing with a defect is worn before it shows. Unset: 24. */
  curseHours?: number;
  /** The Intelligence that recognizes a rarity on sight; null: nobody. Unset: lib/unknown.ts. */
  sight?: Partial<Record<Rarity, number | null>>;
  /** Saved since there are tables for gathering: a missing one was removed. */
  gathers?: boolean;
}

/** landmark: something ordinary by the road. stopover: people and rest. dungeon: a way in to danger. */
export type LandmarkKind = "landmark" | "stopover" | "dungeon";

/** Something that can turn up between places. Kept vague: the details are written when a journey finds it. */
export interface Landmark {
  id: ID;
  name: string;
  /** A few words on what it's like. */
  hint: string;
  kind: LandmarkKind;
  /** How often it comes up next to the others; 0 = never. */
  weight: number;
  /** The maps it's found on: between lands, or between places in a land. Unset = both. */
  maps?: ("world" | "land")[];
  /** The lands it's found in, or on a road to or from. Unset = anywhere. */
  placeIds?: ID[];
}

/** How journeys go in a world. */
export interface Travel {
  /** What a journey between places that are apart on their map stops at. Unset = "one". */
  stops?: "none" | "one" | "every";
  /** Unset = the built-in ones. */
  landmarks?: Landmark[];
}

/** A square on a map grid; 0,0 is the middle. */
export interface MapCell {
  x: number;
  y: number;
}

/** A road drawn between two places on the same map. */
export interface Road {
  id: ID;
  from: ID;
  to: ID;
}

/** One subject of a world's lore. */
export interface LoreEntry {
  id: ID;
  title: string;
  text: string;
}

/** What a picture shows, for a world that draws each in its own style. */
export type StyleKind = "characters" | "creatures" | "items" | "places" | "scenes";

/** How pictures look: words added to every prompt, and what they should never show. */
export interface ArtStyle {
  style: string;
  avoid: string;
}

export interface World {
  id: ID;
  name: string;
  /** The short pitch: tone, genre, era. */
  description: string;
  /** Deeper lore the DM can draw on: factions, history, magic rules. One entry per subject (see lib/lore.ts). */
  lore: LoreEntry[];
  locations: Location[];
  /** Roads between places, drawn on the map of the level they share. */
  roads?: Road[];
  startingLocationId?: ID;
  /** Picture of the world (an image ref); places without their own use it. */
  image?: string;
  backdrop?: string;
  /** How the world feels, from the world generator: steers everything generated for it. */
  feel?: WorldFeel;
  /** How its pictures are drawn, and any kind drawn otherwise. Unset = the style in Settings. */
  art?: { base?: ArtStyle } & Partial<Record<StyleKind, ArtStyle>>;
  /** The world generator's last finished step, while it's still being made (unset once done or made by hand). */
  wizardStep?: number;
  /** Time spent generating on each world generator page, in ms, by page ("world", "places"…). Kept when done. */
  wizardTime?: Record<string, number>;
  /** Made by the Curated world generator, which runs every step itself: what it was asked, and (once the places are made) how much of each it aims for. */
  curated?: CuratedPlan;
  /** How the world counts time (see lib/calendar.ts). Unset = the default calendar. */
  calendar?: Calendar;
  /** Its bars, attributes, actions and effects (see lib/rules.ts). Unset = the built-in effects, the classic six, no bars of its own. */
  rules?: Rules;
  /** Its past, as a timeline (see lib/culture.ts). In no particular order. */
  history?: HistoryEvent[];
  holidays?: Holiday[];
  /** How its people are named (see lib/names.ts). Unset = the model names them in the world's overall style. */
  names?: NameType[];
  /** Its climates and weather (see lib/climate.ts). Unset = built-in climates picked from the regions' names. */
  climate?: WorldClimate;
  /** The scale its people measure temperature on. Unset = °F or °C, from Settings. */
  temperature?: TempScale;
  /** Its own ambiences and music (see lib/audio.ts). Either unset = the defaults. */
  audio?: { ambiences?: AmbienceDef[]; music?: MusicDef[] };
  /** Stops on journeys, and the landmarks they're drawn from (see lib/travel.ts). */
  travel?: Travel;
  /** How much is found in what (see lib/loot.ts). What isn't set goes as usual. */
  loot?: Partial<Loot>;
  /** What can be made, where and how (see lib/recipes.ts). What isn't set goes as usual. */
  crafting?: Partial<Crafting>;
  /** What there is to gather, and how (see lib/gathering.ts). */
  gathering?: Partial<Gathering>;
  createdAt: number;
  updatedAt: number;
}

export type NamePartKind = "title" | "first" | "middle" | "last" | "byname" | "place" | "number" | "word";

/** One pillbox of a name's structure. */
export interface NamePart {
  id: ID;
  kind: NamePartKind;
  /** The words themselves ("of the"), the titles to pick from, or a note on what the part is. */
  text?: string;
}

/** Someone's name in its parts, as it was put together. */
export interface PersonName extends Partial<Record<Exclude<NamePartKind, "word">, string>> {
  /** The whole name these are the parts of. Renamed since, they no longer count. */
  full: string;
  /** The kind of name it is, of their world's. */
  typeId?: ID;
}

/** A kind of name people of a world have. */
export interface NameType {
  id: ID;
  name: string;
  /** How they sound. */
  style: string;
  parts: NamePart[];
  /** How often it comes up beside the other kinds, 0-10. 0 = never. */
  weight: number;
  /** The places whose people have it, with everywhere inside them. Unset = the whole world. */
  placeIds?: ID[];
  /** In its places, the world's own kinds are used too. Otherwise it takes over from them. */
  mixes?: boolean;
  /** Only for these people ("nobles and heirs"). Unset = anyone. */
  who?: string;
  /** A few names it gave, to show what it's like. */
  samples?: string[];
}

/** Something that happened in a world's past. */
export interface HistoryEvent {
  id: ID;
  title: string;
  /** What happened, and what it left behind. */
  text: string;
  /** The absolute year it happened, or began. */
  year: number;
  /** The year it ended, when it went on for more than one. */
  endYear?: number;
  /** The day of the year, from 0. Unset = only the year is known. */
  day?: number;
  /** Where it happened. Unset = the whole world. */
  placeIds?: ID[];
  /** Almost nobody knows: only the narrator is told. */
  secret?: boolean;
}

/** A day (or a few) a world's people keep, every year or with a moon. */
export interface Holiday {
  id: ID;
  name: string;
  /** What people do, and why. */
  description: string;
  /** The day of the year it begins, from 0. Not used when it follows a moon. */
  day: number;
  /** How many days it lasts. */
  days: number;
  /** Kept whenever this moon is full or new, instead of on a day of the year. */
  moon?: { id: ID; phase: "full" | "new" };
  /** The places that keep it, with everywhere inside them. Unset = the whole world. */
  placeIds?: ID[];
  /** The event in its history it remembers. */
  eventId?: ID;
}

/**
 * A world's calendar. Time itself is one number everywhere: minutes since the
 * start of year 1. The calendar only decides how that number reads.
 */
export interface Calendar {
  /** The parts a year is divided into, in order (months, seasons…). Each may hold smaller parts. */
  segments: CalendarSegment[];
  /** The days of the week, running on through the year regardless of segments. */
  weekdays: string[];
  hoursPerDay: number;
  /** Named parts of the day, each from its start hour until the next one's (the last runs past midnight). */
  dayParts: DayPart[];
  /** Eras: how years are counted from a point on. The latest era that has begun names the year. */
  eras: Era[];
  moons: Moon[];
  /** The world's present, as made: where adventures start by default. Minutes since the start of year 1. */
  present: number;
  /** Multiplies the time the game estimates (talk, exploring, travel). Fixed spans like rests don't change. */
  timeScale: number;
  /** Minutes to cross one square of a map, from the world map inwards (region, town, building). Unset = the usual (see CELL_MINUTES). */
  squares?: number[];
  /** Length of a short rest and a long rest, in minutes. */
  shortRest: number;
  longRest: number;
}

export interface CalendarSegment {
  id: ID;
  name: string;
  /** Length in days. With parts, the parts' days add up to it. */
  days: number;
  parts?: CalendarSegment[];
}

export interface DayPart {
  id: ID;
  name: string;
  /** Hour of the day it starts, e.g. 5.5 for half past five. */
  start: number;
}

export interface Era {
  id: ID;
  name: string;
  /** Written with the year, e.g. "TA" for "TA 412". Empty: the name is used. */
  short: string;
  /** The absolute year the era begins; its own years count from 1. */
  start: number;
  /** Written before the number ("TA 412") rather than after ("412 AR"). */
  before: boolean;
}

export interface Moon {
  id: ID;
  name: string;
  /** Days from one full moon to the next. */
  cycle: number;
  /** How far into its cycle it is on the first day of year 1, in days (0 = new moon). */
  offset: number;
  color?: string;
}

/**
 * A world's weather. Each region (a top-level place) has a climate; a climate
 * says how likely each weather type is through the year, and how warm it is.
 */
export interface WorldClimate {
  /** How many times a day the weather is rolled for. */
  checksPerDay: number;
  /** Chance that a roll leaves the weather as it is, 0-1. */
  hold: number;
  weathers: WeatherType[];
  climates: Climate[];
  /** Climate ids by region (top-level place) id. One not listed has the first climate. */
  regions: Record<ID, ID>;
}

/** A temperature scale, by where water freezes and boils on it (see lib/temperature.ts). */
export interface TempScale {
  /** Written right after the number: "°T". */
  suffix: string;
  freezing: number;
  boiling: number;
}

/** How a line gets from one point to the next (see lib/curves.ts). */
export type YearWave = "gentle" | "straight" | "steps" | "pulses" | "saw" | "chaotic";
export interface YearPoint {
  /** When in the year, from 0 (its first day) up to 1. */
  at: number;
  value: number;
  /** The shape of the stretch from here to the next point. Unset = gentle. */
  wave?: YearWave;
}
/** A value through the year: a line through these points, in order, that runs on around the turn of the year. */
export interface YearCurve {
  points: YearPoint[];
  /** Which way its chaotic stretches wander. */
  seed?: number;
}

export interface Climate {
  id: ID;
  name: string;
  description: string;
  /** Average temperature, in °C. */
  temps: YearCurve;
  /** °C between the coldest and warmest hour of a day. */
  swing: number;
  /** By weather type id: how likely it is, against the others. */
  chances: Record<ID, YearCurve>;
}

export interface WeatherType {
  id: ID;
  name: string;
  /** What it's like to be out in: told to the narrator and characters. */
  description: string;
  /** °C it adds to the climate's temperature. */
  temp: number;
  look: WeatherLook;
}

export type WeatherEffect = "none" | "clear" | "clouds" | "fog" | "rain" | "storm" | "snow" | "hail" | "dust" | "ash" | "embers" | "leaves" | "motes" | "heat";

/** How a weather type is drawn behind the story (see lib/particles.ts). Numbers are times the effect's own. */
export interface WeatherLook {
  effect: WeatherEffect;
  amount: number;
  speed: number;
  size: number;
  /** Degrees off straight down (or up); positive leans right. */
  angle: number;
  /** How uneven it is: gusts, drift and differences between particles. 0 = perfectly even. */
  variability: number;
  /** Mist or cloud over the whole scene, 0-1. */
  haze: number;
  /** Lightning, 0-1. */
  flashes: number;
  color?: string;
}

/** What the Curated world generator was asked for, and the amounts it picked from the places made. */
export interface CuratedPlan {
  top: [number, number];
  depth: number;
  pictures: boolean;
  /** Its own attributes, in place of the classic six. */
  ownAttributes?: boolean;
  /** Leave its places without objects: each gets its own when a story arrives. */
  noThings?: boolean;
  targets?: {
    /** Items in each category. */
    itemsEach: number;
    categories: string[];
    mix: "mundane" | "mixed" | "magical";
    characters: number;
    roles: string[];
    creatures: number;
    quests: number;
    /** One quest line (the world's main story) among the quests. */
    line: boolean;
  };
}

/** A world's feel. The scales run 0-100. */
export interface WorldFeel {
  premise: string;
  genre: string;
  /** Light and whimsical (0) to heavy and grim (100). */
  weight: number;
  /** Little or rare magic (0) to magic everywhere (100). */
  magic: number;
  /** Safe roads (0) to deadly at every turn (100). */
  danger: number;
  /** Hopeful (0) to bleak (100). */
  bleak: number;
  themes: string[];
  /** Naming style: "Norse-inspired", "invented"... */
  naming: string;
}

// ---------------------------------------------------------------------------
// Chats
// ---------------------------------------------------------------------------

/**
 * How a character decides to speak in a group chat.
 * - always:     takes a turn after every player message
 * - contextual: the DM decides whether they'd react
 * - manual:     only speaks when the player prompts them
 */
export type TurnMode = "always" | "contextual" | "manual";

/** Per-chat copy of a character's mutable state, so one chat can't corrupt another. */
export interface ParticipantState {
  /** Current value of each resource, by key. */
  resources: Record<string, number>;
  inventory: Item[];
  conditions: string[];
  /** Coins carried now (derived: the character's coins plus what happened in the story). */
  coins?: number;
  /** Level and XP toward the next one, now (derived like coins). */
  level?: number;
  xp?: number;
  /** Bar maximums gained from levelling up in this adventure, by bar key. */
  barBonus?: Record<string, number>;
  /** Attribute points put in during this adventure. */
  raised?: Record<Ability, number>;
  /** Ranks of their actions gained here, by action id; the actions learned here; and the skill points used on both. */
  trained?: Record<ID, number>;
  learned?: Spell[];
  skillsSpent?: number;
  /** Uses gone of actions that have only so many, by action id. */
  used?: Record<ID, number>;
  /** Effects holding them now. Each one's name is among the conditions too. */
  effects?: ActiveEffect[];
  /** How this character feels about others, by character id ("player" for a persona), -100 to 100. */
  relations?: Record<ID, number>;
}

/**
 * Where a participant stands in the story.
 * - group: travels with the player (the party). The player's own character is always here.
 * - scene: present right now, but stays behind when the player moves on.
 * - away:  left the scene; their state is kept in case they return.
 * - dead:  gone for good.
 */
export type SceneStatus = "group" | "scene" | "away" | "dead";

export interface Participant {
  /** A character's id, or a MonsterInstance's id when `monster` is set. */
  characterId: ID;
  /** A monster (see Chat.monsters), not a saved character. */
  monster?: boolean;
  turnMode: TurnMode;
  status: SceneStatus;
  /** Status they had before the player took them over (restored when the player switches away). */
  borrowedFrom?: SceneStatus;
  /**
   * State when the character joined the chat. The *current* state is derived
   * by replaying the GameEvents on every message's active swipe (see
   * mechanics.deriveStates), so editing, deleting or swiping a message
   * automatically keeps HP/mana/inventory consistent.
   */
  state: ParticipantState;
}

export type MessageRole = "user" | "character" | "narrator" | "system";

/** What a fight is for (see lib/intent.ts). */
export type Aim = "kill" | "seize" | "steal" | "brawl" | "spar";
/** A move that costs nothing, made for a match or a brawl as it stands: an opposed roll. */
export interface FreeMove {
  name: string;
  about?: string;
  ability: Ability;
  resist: Ability;
}
export interface FightIntent {
  aim: Aim;
  /** "to throw them in the city jail", "after the silver amulet". */
  detail?: string;
  /** Older adventures: sparring, from before it was an aim of its own. */
  bout?: boolean;
  /** A contest: how many rounds it lasts. */
  rounds?: number;
  /** Won, this one joins the group (lib/joining.ts). */
  join?: ID;
  /** In a brawl or a sparring match: the HP at which each gives up. */
  low?: Record<ID, number>;
}

/** One alternative version of a message (regenerate creates new swipes). */
/** A turn settled before its words: what they chose, and what came of it. */
export interface TurnPlan {
  /** "Attack Goblin with Dagger". */
  label: string;
  kind: import("./lib/gameai").OptionKind;
  /** What's on their mind as they do it. */
  intent?: string;
  /** What they start a fight for, if this is the blow that starts it. */
  aim?: Aim;
  /** What the engine rolled; none for talk. Kept so it can be rolled again. */
  action?: import("./lib/mechanics").Action;
  /** How many of the swipe's events (its first ones) are this action's results. The rest came from the words. */
  rolled: number;
  /** Where they stood before fleeing, so undoing it brings them back. */
  was?: SceneStatus;
}

export interface Swipe {
  content: string;
  createdAt: number;
  /** The "regenerate with direction" instruction that produced this swipe, if any. */
  direction?: string;
  /** Game events resolved for this swipe (dice, mana spent, items used). */
  events?: GameEvent[];
  /** What the character decided to do before this was written (see lib/gameai.ts). */
  plan?: TurnPlan;
  /** A picture of this moment, made on request (an image ref). */
  image?: string;
}

export interface Message {
  id: ID;
  role: MessageRole;
  /** Set when role === "character", or on a "user" message written while the player played that character. */
  characterId?: ID;
  /** A background figure's line (role "character", no characterId). */
  crowdId?: ID;
  /** Name shown for a crowd line, kept even after the figure leaves. */
  speakerName?: string;
  /** For narrator messages: what the player asked the narrator to do (reused on regenerate). */
  instruction?: string;
  /** For a game line from an action (panel or /action): what was done, so it can be rolled again. */
  action?: import("./lib/mechanics").Action;
  /** The player's character used their turn with this (it counts as one in a fight). */
  turn?: boolean;
  /** The narrator telling how the player's own move (this message) went. */
  told?: ID;
  /** For a character's reply: what the game had them say or do in it, kept for writing it again. Never shown. */
  cue?: string;
  /** A creature's line only these took in: to the others it said nothing. */
  heard?: ID[];
  /** Words spoken in a fight outside anyone's turn: no action comes with them. */
  aside?: boolean;
  swipes: Swipe[];
  activeSwipe: number;
  /** In-game minutes the message itself takes (talk, a look around), set when it's written. Time its events pass is added on top. */
  minutes?: number;
  createdAt: number;
}

/**
 * Mechanical results attached to a message swipe. Produced by code (dice, the
 * mechanics engine) from player actions or DM-detected actions; never written
 * by the LLM directly.
 */
/** Something a merchant sells on this visit, beyond their own inventory. */
export interface Ware extends Omit<Item, "id" | "quantity"> {
  quantity: number;
}

/** One line of a trade: so many of an item at a price each. */
export interface TradeLine {
  name: string;
  quantity: number;
  price: number;
}

/** One side of a contest: the d20, the ability and its modifier, the total. */
export interface ContestSide {
  ability: Ability;
  roll: number;
  mod: number;
  total: number;
  /** What helped or hindered them, counted in `mod`: "Scholar's Cloak". */
  help?: string;
}

/** Something that happened in the game. `auto`: it came about by itself (a bar at its mark, an effect, a defect, something breaking), and gets a card of its own. */
export type GameEvent = EventKind & { auto?: true };

type EventKind =
  | { type: "roll"; actorId?: ID; label: string; expression: string; rolls: number[]; modifier: number; total: number }
  /** An opposed roll: actor against target, each d20 + an ability modifier. Ties go to the target. */
  | { type: "contest"; actorId: ID; targetId: ID; label: string; actor: ContestSide; target: ContestSide; won: boolean; /** A free move of a match or a brawl: in a match, winning it scores. */ free?: boolean }
  | { type: "hp"; actorId: ID; delta: number; reason: string }
  /** Any non-HP resource (mana, stamina...). Older chats also contain { type: "mana" }. */
  | { type: "resource"; actorId: ID; key: string; delta: number; reason: string }
  | { type: "mana"; actorId: ID; delta: number; reason: string }
  /** delta > 0 adds (creating the item from `item` if new), delta < 0 removes. */
  | { type: "item"; actorId: ID; itemName: string; delta: number; reason: string; item?: Omit<Item, "id" | "quantity">; /** From their wares, not their pack. */ ware?: true; /** They had it on. */ worn?: true }
  /** A bar of an item goes up or down: of the one in use, the most worn one, or the whole stack. `say`: worth telling. */
  | { type: "wear"; actorId: ID; itemName: string; key: string; bar: string; delta: number; left: number; max: number; reason: string; on?: "all" | "worst" | "lit"; say?: "now" | "low" | "broken" | "empty" }
  /** One of them is turned on or off: lit, put out. */
  | { type: "switch"; actorId: ID; itemName: string; on: boolean; word: string }
  | { type: "condition"; actorId: ID; condition: string; add: boolean }
  /** Coins gained (delta > 0) or spent. */
  | { type: "coins"; actorId: ID; delta: number; reason: string }
  /** Experience gained; levelTo is set when it takes them up a level (or more). */
  | { type: "xp"; actorId: ID; amount: number; reason: string; /** The creatures it was for, and what each paid (per level). */ foes?: { id: ID; xp: number }[]; levelTo?: number; /** What it was for besides, so nothing pays twice (lib/earned.ts). */ source?: string[]; /** What it did by the rules of the time. Without it (older adventures): the first rules there were. */ up?: { levels: number; cost: number; bars?: Record<string, number> } }
  /** Attribute points put in, and what that did to their bars. */
  | { type: "grow"; actorId: ID; ability: Ability; amount: number; bars?: Record<string, number> }
  /** Skill points into an action of theirs. */
  | { type: "train"; actorId: ID; action: ID; name: string; amount: number }
  /** An action with only so many uses: one is gone (delta below 0), or some are back. */
  | { type: "uses"; actorId: ID; action: ID; name: string; delta: number; left: number; max: number }
  /** A new action, kept whole. `cost`: skill points it took; `from`: who or what taught it. */
  | { type: "learn"; actorId: ID; action: Spell; cost?: number; from?: string }
  /** The group travels. `discovered`: a place found in play that isn't on the world map yet. */
  | {
      type: "move";
      locationId: ID;
      locationName: string;
      discovered?: Location;
      /** The part of town it's in, found along with it. */
      around?: Location;
      /** Only a stop on the way: where they are going. */
      toward?: { id: ID; name: string };
    }
  /** Puts on / takes off clothing, armor or a weapon (the item stays in the inventory). */
  | { type: "equip"; actorId: ID; itemName: string; equipped: boolean; /** The slots it goes in. */ at?: string[]; /** Conditional effects that hold for them. */ yes?: ID[] }
  /** Someone enters, leaves, joins or parts from the group, or dies. Applied to the chat directly. */
  | { type: "scene"; change: "enter" | "leave" | "join" | "part" | "die"; characterId: ID; locationId?: ID; reason?: string; discovered?: Location }
  /** A building or place near here is heard of or seen, and goes on the map unvisited. Applied to the chat directly. */
  | { type: "place"; place: Location; inName?: string }
  /** A place is closed to the group, or opened to it. */
  | { type: "access"; placeId: ID; name: string; open: boolean; reason?: string }
  /** A monster appears in the scene. Applied to the chat directly. */
  | { type: "monster"; change: "spawn"; instance: MonsterInstance }
  /** A background figure appears, is described further, or leaves. */
  /** comes: (for "add") a figure from the place just left came along. False: someone new, even if a figure elsewhere is called the same. */
  | { type: "crowd"; change: "add" | "note" | "leave"; name: string; detail?: string; tags?: string[]; comes?: boolean; /** (for "note") Seen better now, they go by this: the approaching figure is a guard. */ as?: string; /** Someone of their own: not one of a group with a name like theirs. */ own?: boolean }
  /** The group is back at a place at another time than before: its figures of `was` give way to those of `now`, but for `keep`. */
  | { type: "hours"; placeId: ID; was: "day" | "night"; now: "day" | "night"; keep: string[] }
  /** How the actor feels about someone changes (targetId "player" = the player's persona). See lib/relations.ts. */
  | { type: "relation"; actorId: ID; targetId: ID; delta: number; reason: string }
  /** Quest progress in this adventure (see lib/questlog.ts). */
  | QuestEvent
  /** Something the engine refused or wants to flag, e.g. "Not enough mana for Fireball". */
  /** Someone tried to find out what an item is. `as`: what it went by until then. `curse`: what turned out to be wrong with it. */
  | { type: "identify"; actorId: ID; itemName: string; how: "inspect" | "use" | "sight" | "held"; won: boolean; as?: string; curse?: string }
  /** The group knows how to make something now, or someone looked for a use for an item in vain. */
  | { type: "recipe"; change: "learn"; actorId: ID; recipeId: ID; name: string; how: "read" | "taught" | "discovered"; from?: string }
  | { type: "recipe"; change: "tried"; actorId: ID; itemName: string }
  /** Something was made, or came to nothing. The materials and what came of them are item events beside it. */
  | { type: "craft"; actorId: ID; recipeId: ID; name: string; count: number; won: boolean; fine?: boolean; station?: string }
  /** Something was made better, or not: it goes by another name from here on (lib/enchant.ts). */
  | { type: "rework"; how: "upgrade" | "enchant" | "extract"; actorId: ID; itemName: string; won: boolean; /** Who did it, when that isn't the owner. */ by?: string; into?: string; item?: Omit<Item, "id" | "quantity">; /** The enchantment it lost, and the defect it got. */ lost?: string; flaw?: string }
  /** The curse on something is over. */
  | { type: "lift"; actorId: ID; itemName: string }
  | { type: "note"; text: string }
  /** A fight begins or ends (see lib/combat.ts). `foes`: who it began against, or who was slain. */
  | { type: "combat"; /** "intent": what it's for changed. "taken": the player is led off. "offer": a truce, by `ids`; "agree" and "refuse" answer it. */ change: "start" | "end" | "join" | "leave" | "intent" | "taken" | "offer" | "agree" | "refuse" | "moves"; foes: string[]; /** "moves": the free moves both sides have from here on. */ moves?: FreeMove[]; /** With them: the other side's own ones, what this really is ("Court trial"), and in `rounds` when they were made. */ theirs?: FreeMove[]; called?: string; /** With them: nobody keeps score, it goes on until someone stops. */ unscored?: boolean; /** With them: a contest of words or wits, not of bodies. */ quiet?: boolean; /** Whom they join, when not the foes. */ side?: "party"; intent?: FightIntent; /** The model has read what it's for, and who takes sides. */ weighed?: boolean; /** People beaten in it. */ beaten?: string[]; /** The foes themselves: who it starts against, joins it or stays out of it. */ ids?: ID[]; /** Struck unseen: the foe is caught off guard, and its kind haven't noticed yet. */ unseen?: boolean; /** They came out of nowhere, and act first. */ caught?: boolean; outcome?: "victory" | "defeat" | "escaped" | "over" | "seized" | "robbed" | "truce"; rounds?: number; /** With "moves": what ends this contest, as it was agreed ("": nothing but the score). */ ends?: string; /** Who brings that about: wins by it, loses by it, or neither. */ doer?: "wins" | "loses" | "neither"; /** That came about, and ended it. */ met?: string; /** A truce they took for want of a choice, or without trust. */ terms?: "forced" | "uneasy" }
  /** You ask someone to come along (lib/joining.ts). `like`: what they thought of you then. */
  | { type: "invite"; actorId: ID; targetId: ID; answer: "yes" | "close" | "no"; like: number }
  /**
   * You went down for good, as far as this fight goes (see lib/death.ts): the screen over the story stands until
   * "wake" or "end" (the adventure is over). `hours`: how long you will be out.
   */
  | { type: "death"; change: "fall" | "wake" | "end"; actorId: ID; mode?: DeathRules["mode"]; by?: string; rounds?: number; slain?: string[]; hours?: number; lost?: Losses; /** Companions who died as well. */ dead?: ID[] }
  /** An effect takes hold of someone, or ends (see lib/rules.ts). */
  | { type: "effect"; change: "start" | "end"; actorId: ID; effect: Effect; by?: ID; at: number; round: number; reason?: string }
  /** The rules have been carried out up to this time and round, for these drifting bars. Never shown. */
  | { type: "clock"; at: number; round: number; bars: string[]; /** Marks already reached whose effect has happened, as "who|bar|effect": it happens again once the bar has been off the mark. */ struck?: string[] }
  /** In-game time passes: travel, a rest, waiting, "the next morning". */
  /** cut: how much of a rest there was, 0-1, before something broke into it. */
  | { type: "time"; minutes: number; reason: string; cut?: number }
  /** Rolled what turns up in a place, whatever came of it. */
  /** ambush: it came upon the group, who saw it first, or didn't. */
  /** The game has seen to what the group lacked as it came here (lib/assist.ts). */
  | { type: "assist"; placeId: ID }
  | { type: "spawn"; placeId: ID; found?: string; ambush?: "seen" | "caught" }
  /** You begin to sneak, or stop (lib/awareness.ts). One roll of yours, or of the worst of the group (`actorId`), against each of `watch`. */
  | {
      type: "sneak";
      on: boolean;
      group?: boolean;
      actorId: ID;
      roll?: number;
      mod?: number;
      total?: number;
      /** What helped and hindered, counted in `mod`. */
      odds?: { n: number; why: string }[];
      watch?: { id: ID; name: string; roll: number; mod: number; total: number; was: Notice; now: Notice }[];
    }
  /** You look for what could be stolen off someone. `wares`: a merchant's, as they are at that moment. `closed`: by hand. */
  | { type: "pocket"; targetId: ID; wares?: Ware[]; haggled?: boolean; closed?: boolean }
  /** Someone catches you with a hand in their pocket. */
  | { type: "caught"; actorId: ID; by: ID; /** While slipping them something, not taking. */ planting?: true }
  /** You make out people and creatures you don't know, or learn a name (lib/strangers.ts). `as`: what they went by; `by`: a companion who knows them. */
  | {
      type: "glimpse";
      actorId: ID;
      how: "look" | "told";
      roll?: number;
      mod?: number;
      total?: number;
      seen: { id: ID; name: string; as: string; depth?: 0 | 1 | 2 | 3; named?: true; by?: string }[];
    }
  /** They notice you, or lose sight of you, without a roll. */
  | { type: "notice"; ids: ID[]; names: string[]; now: Notice; reason: string }
  /**
   * The sky: how it stands from here on, and what just changed. The weather itself follows
   * from the time, the region and the adventure's seed (see lib/climate.ts).
   */
  | {
      type: "sky";
      /** What this card is about. "opening" = how the adventure begins. */
      changed: ("opening" | "weather" | "temp" | "part" | "season")[];
      /** When, in minutes since year 1. */
      at: number;
      regionId?: ID;
      weatherId: ID;
      weather: string;
      /** The weather before, when it changed where they are (not on reaching another region). */
      from?: string;
      /** °C */
      temp: number;
      tempFrom?: number;
      part: string;
      season: string;
    }
  /** A holiday is kept here today. `start` is the day it began (counted from year 1), so each time it comes round gets one card. */
  | { type: "holiday"; holidayId: ID; name: string; about: string; start: number; nth: number; days: number }
  /** A merchant shows their wares: what they have beyond their own inventory, fixed for this visit. */
  | { type: "shop"; change: "open"; merchantId: ID; wares: Ware[]; /** How the haggling went on an earlier card of the same visit. */ haggled?: boolean }
  /** Haggling: won gets better prices for the rest of the visit, lost makes them worse. */
  | { type: "shop"; change: "haggle"; merchantId: ID; buyerId: ID; won: boolean }
  | { type: "shop"; change: "close"; merchantId: ID }
  /** A settled trade (its coins and items are separate events beside it). */
  | { type: "trade"; merchantId: ID; buyerId: ID; bought: TradeLine[]; sold: TradeLine[]; net: number }
  /** Something of the surroundings used against someone (see lib/stunts.ts). When it worked, `what` is used up in that place. `result`: what comes of it, in words. */
  | { type: "stunt"; actorId: ID; what: string; thingId?: ID; placeId?: ID; targetIds: ID[]; won: boolean; weak?: boolean; result: string }
  /** Someone sets about a place to gather, or has a go at it. `used`: goes it has had since it was whole. `at`: when. */
  | { type: "gather"; change: "open"; actorId: ID; thingId: ID; name: string }
  | { type: "gather"; change: "go"; actorId: ID; thingId: ID; name: string; used: number; at: number; left: number; won: boolean; items: { name: string; quantity: number }[]; tool?: string; roll?: { total: number; dc: number }; minutes?: number }
  /** Objects are found in a place: on arriving there, or because the story brings them up (see lib/things.ts). */
  /** `where`: spoken of as standing elsewhere. Without a `placeId` that place isn't on the map yet, and they wait there until it is. */
  | { type: "thing"; change: "add"; placeId: ID; things: Thing[]; arrival?: boolean; /** Nobody is told. */ still?: boolean; where?: string }
  /** What became of an object. `left`: the durability it has after `hurt`. `look`: it was looked into, which shows what's in it. */
  | {
      type: "thing";
      change: "set";
      thingId: ID;
      name: string;
      open?: boolean;
      locked?: boolean;
      jammed?: boolean;
      lit?: boolean;
      hurt?: number;
      left?: number;
      broken?: boolean;
      gone?: boolean;
      state?: string;
      look?: boolean;
      how?: string;
      /** What fell to the floor as it broke, in words. */
      spill?: string;
    }
  /** Items and coins go in (positive) or out of an object, or onto the ground. `fill`: what was in it all along. */
  | { type: "thing"; change: "hold"; holdId: ID; items: Ware[]; coins?: number; fill?: boolean; reason?: string };

/**
 * What happens to a quest in an adventure. Replayed like everything else, so
 * deleting or regenerating the message undoes it. `title` is kept for showing.
 */
export type QuestEvent =
  /** Someone offers it (a copy of the quest; `invented` when the DM made it up in play). */
  | { type: "quest"; change: "offer"; questId: ID; title: string; quest: Quest; invented?: boolean }
  /** Waits at a place until someone comes across it (see lib/errands.ts): on a person, on an object, or inside one. */
  | { type: "quest"; change: "plant"; questId: ID; title: string; quest: Quest; placeId: ID; by: "person" | "notice" | "inside"; name: string; thingId?: ID }
  /** The figure who asks it is a character now; `labels` are what they were called before. */
  | { type: "quest"; change: "giver"; questId: ID; title: string; characterId: ID; name: string; labels: string[]; /** Theirs since the one who asked died. `known`: the player had heard of it. */ late?: { id: ID; name: string; known?: boolean } }
  /** Taken on: from an offer, or straight from the quest panel (then `quest` is the copy). */
  | { type: "quest"; change: "accept"; questId: ID; title: string; quest?: Quest }
  | { type: "quest"; change: "decline" | "abandon"; questId: ID; title: string }
  | { type: "quest"; change: "step"; questId: ID; title: string; stepId: ID; goal: string; how?: string }
  /** A step that can't be done any more; the quest goes on by `fallback` (a soft failure). */
  | { type: "quest"; change: "step_failed"; questId: ID; title: string; stepId: ID; goal: string; reason: string; fallback?: QuestStep }
  /** The story changed what a step asks. */
  /** The story adds something to do: a bonus step, after the one it came up in, or a hidden one that comes to light. */
  | { type: "quest"; change: "more"; questId: ID; title: string; after: ID; step: QuestStep }
  | { type: "quest"; change: "revise"; questId: ID; title: string; stepId: ID; goal: string; reason: string }
  | { type: "quest"; change: "complete"; questId: ID; title: string }
  /** Failed outright. */
  | { type: "quest"; change: "fail"; questId: ID; title: string; reason: string };

export interface CrowdMember {
  id: ID;
  /** Short label as the story calls them: "the bard", "a Lantern Guild patrolman". */
  name: string;
  /** What we know about them, one detail per entry. */
  details: string[];
  locationId?: ID;
  /** The part of the day they are about here, once the group has been here by day and by night. */
  hours?: "day" | "night";
  /** Not about at this hour: they're back when the group comes at theirs. */
  off?: boolean;
  /** Portrait (an image ref), usually picked from the library. */
  portrait?: string;
  /** Library tags describing them (gender, age, ancestry, role...), used to pick a portrait. */
  tags?: string[];
  createdAt: number;
}

/** A looping background sound, picked for places by keyword or by name. */
export interface AmbienceDef {
  id: ID;
  name: string;
  /** Words in a place's name or description that pick this sound, e.g. "tavern", "inn". */
  keywords: string[];
  /** A bundled file ("/ambience/tavern.ogg") or an uploaded sound ref ("snd:..."). */
  src: string;
  /** Loudness relative to the others, 0-1.5. */
  level: number;
  createdAt: number;
}

/** Something in the story that music can play for (see lib/audio.ts). */
export type MusicCue = "fight" | `fight:${Aim}` | "victory" | "defeat" | "captured" | "robbed" | "truce" | "escaped" | "quest:offer" | "quest:accept" | "quest:step" | "quest:fail" | "quest:complete" | "level";

/** A piece of music, and when it plays. */
export interface MusicDef {
  id: ID;
  name: string;
  when: MusicCue[];
  /** A bundled file ("/music/battle.ogg") or an uploaded sound ref ("snd:..."). */
  src: string;
  /** Loudness relative to the others, 0-1.5. */
  level: number;
  createdAt: number;
}

/** What a Gallery picture shows. Creatures, places and scenes here are ones not (yet) given to anything. */
export type LibraryKind = "portrait" | "icon" | "creature" | "location" | "scene";

/** An image in the library: a portrait for background figures, an item icon, or a picture made in the Gallery. */
export interface LibraryEntry {
  id: ID;
  kind: LibraryKind;
  /** Image ref (see lib/images.ts). */
  image: string;
  /** Portraits: tags such as "woman", "old", "dwarf", "barkeep". Icons: item keywords such as "dagger". */
  tags: string[];
  /** Readable description, also the prompt it was made from. */
  label: string;
  /** What was written to draw it, when it was made in the Gallery. */
  words?: string;
  /** Places: the large version shown behind the story. */
  backdrop?: string;
  /** The Pictures style it was drawn in (missing for uploads and older entries). */
  style?: string;
  /** The world it was made for (a character's home world), when there is one. */
  worldId?: ID;
  createdAt: number;
}

/** Image generation through a local ComfyUI server. */
/** A picture style of your own, kept for every world. */
export interface OwnStyle extends ArtStyle {
  id: ID;
  title: string;
  /** A test picture drawn in it, shown on its tile. */
  image?: string;
}

export interface ImageSettings {
  enabled: boolean;
  /** ComfyUI server, e.g. http://127.0.0.1:8188 */
  url: string;
  /** ComfyUI's portable folder (holding python_embeded), to start it when it isn't running. Blank = the usual place. */
  comfyFolder?: string;
  /** Checkpoint file name as ComfyUI lists it. */
  checkpoint: string;
  /** Added to every prompt so all images share one look. */
  style: string;
  /** Added to the negative prompt: what the style should never show. */
  avoid: string;
  /** @deprecated Now in Appearance; read once from older settings files. */
  backdropBlur?: number;
  /** Sampler settings for the checkpoint (Lightning models want few steps and low CFG). */
  steps: number;
  cfg: number;
  sampler: string;
  scheduler: string;
  /**
   * Unload the chat model in LM Studio while generating and reload it after,
   * for GPUs that can't hold both.
   */
  swapChatModel: boolean;
  /** Draw what the active world has no pictures for while the chat model is idle (lib/idleDraw). */
  idleDraw: boolean;
  /** How long it must have been idle, in minutes. */
  idleMinutes: number;
  /** Saved size of each kind of picture. Generation runs near 1024 px in the same shape, then shrinks to this. */
  sizes: Record<ImageKind, ImageSize>;
}

export type ImageKind = "portrait" | "icon" | "location" | "scene";
export interface ImageSize {
  width: number;
  height: number;
}

export interface Chat {
  id: ID;
  /** The adventure this one was forked from (see lib/fork.ts). */
  forkOf?: ID;
  /** Where everyone was before the first message, so a fork can work out who was where at any point. */
  start?: { locationId?: ID; whereabouts: Record<ID, ID | undefined>; group: ID[] };
  title: string;
  worldId?: ID;
  currentLocationId?: ID;
  participants: Participant[];
  /** The participant the player plays. */
  playerCharacterId?: ID;
  /** Where each world character currently is in this chat (set once at creation, then moved by the story). */
  whereabouts?: Record<ID, ID | undefined>;
  /** Monsters that have appeared in this chat (their participants have `monster` set). */
  monsters?: MonsterInstance[];
  /** Unnamed background figures the DM introduced (the bard, a guard). Not saved as characters. */
  crowd?: CrowdMember[];
  /** The opening situation the player described. */
  scenario?: string;
  /** What all XP in this adventure is multiplied by. Unset: 1. */
  xpRate?: number;
  /** The level it's on (see lib/difficulty.ts). */
  difficulty?: ID;
  /** Who keeps watch over long rests. */
  watch?: ID;
  /** Those met before the adventure kept track of strangers. Unset: it was begun before there were any. */
  met?: ID[];
  /** When the adventure begins on its world's calendar (minutes since year 1; see lib/calendar.ts). Unset = the world's present. */
  startTime?: number;
  /** What its weather is rolled from (see lib/climate.ts). Unset = its id; a fork keeps the weather of the adventure it came from. */
  weatherSeed?: string;
  /** Names of monsters and background figures you dismissed: the DM doesn't bring them back on its own. */
  gone?: string[];
  /** Places discovered in this chat that aren't on the world map (yet). Same shape as world locations. */
  places?: Location[];
  /** Icons drawn for carried items that aren't in the catalog (or have no icon there), by item name (see lib/items iconKey). */
  itemIcons?: Record<string, string>;
  messages: Message[];
  /** Free-form notes for the player; also usable as long-term memory later. */
  notes: string;
  /** What each character remembers of this chat (see lib/memory.ts). */
  memories?: Memory[];
  /** The last message the DM has written memories from. */
  memoriesUpto?: ID;
  /** Its days in short, oldest first (see lib/chronicle.ts). */
  chronicle?: ChronicleDay[];
  /** The day still going on, as told when the Chronicle was last opened. */
  chronicleToday?: ChronicleDay;
  createdAt: number;
  updatedAt: number;
}

/** A day of an adventure (or a few that passed at once), told in a paragraph. */
export interface ChronicleDay {
  id: ID;
  /** The days it covers, as the calendar counts them; a day lasts until the next dawn. */
  from: number;
  to: number;
  /** The first and last messages it was written from. */
  first: ID;
  last: ID;
  text: string;
  /** What happened, in plain facts: this is what the model is reminded of. */
  facts?: string[];
  createdAt: number;
}

/** Something one character remembers from a chat: one sentence, written by the DM or by you. */
export interface Memory {
  id: ID;
  characterId: ID;
  text: string;
  createdAt: number;
  /** The last message of the passage the DM wrote it from. */
  upto?: ID;
  /** Written or edited by you rather than the DM. */
  manual?: boolean;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export interface ModelProfile {
  /** LM Studio's OpenAI-compatible server, e.g. http://localhost:1234/v1 */
  baseUrl: string;
  /** Model identifier as LM Studio reports it. Empty = whatever is loaded. */
  model: string;
  temperature: number;
  topP: number;
  maxTokens: number;
  /** Rough context budget in tokens, used to trim old history. */
  contextSize: number;
}

export interface Persona {
  name: string;
  description: string;
  /** Portrait thumbnail (data URL). */
  avatar?: string;
  /** Accent color for your messages. */
  color?: string;
}

export type ResponseLength = "brief" | "moderate" | "long";

/** A section taken out of the panels, over the story. */
export interface PanelWindow {
  key: string;
  /** How far along the room beside it, and down the story, from 0 to 1. */
  x: number;
  y: number;
  /** In pixels. No height: as high as what's in it. */
  width: number;
  height?: number;
  folded?: boolean;
}

/** Which sections stand in which panel, by key, and the ones popped out. */
export interface PanelLayout {
  left: string[];
  right: string[];
  windows: PanelWindow[];
}

/** How the story looks (Settings → Appearance). */
export interface Appearance {
  /** The place's picture behind the story. */
  showBackdrop: boolean;
  /** How strongly it shows, 0-1. */
  backdropStrength: number;
  /** Pixels of blur; 0 = sharp. */
  backdropBlur: number;
  /** How solid message backgrounds are, 0 (clear) to 1. */
  messageOpacity: number;
  /** Narration gets a background too, as solid as the messages'. */
  narrationBackground: boolean;
  /** Bubbles, *actions* and effect tags in grays of the same brightness. */
  neutralColors: boolean;
  /** People, items and places named in the story stand out in color. */
  highlightNames: boolean;
  /** The day's Chronicle opens by itself when a day has passed. */
  showChronicle: boolean;
  /** Portraits beside messages. */
  showPortraits: boolean;
  /** Story text size in pixels. */
  textSize: number;
  font: "serif" | "sans";
  /** Widest the story gets, in pixels. */
  storyWidth: number;
  reduceMotion: boolean;
  /** Rain, snow, mist and so on, drawn between the backdrop and the story. */
  weatherEffects: boolean;
  /** How strongly, 0-1. */
  weatherStrength: number;
  /** Temperatures in °F or °C, in worlds without a scale of their own. */
  temperature: "C" | "F";
  /** Messages kept on screen; older ones come back on scrolling up. */
  recentMessages: number;
}

export interface Settings {
  appearance: Appearance;
  /** The panels beside an adventure: how wide they are, in pixels, and what stands where. */
  panels?: { left?: number; right?: number; layout?: PanelLayout };
  /** How long character replies should be. Sets both the prompt instruction and the token cap. */
  characterLength: ResponseLength;
  /** How long narrator passages should be. */
  narratorLength: ResponseLength;
  /** The roleplay model (e.g. a Cydonia / Mistral Small 24B fine-tune). */
  chatModel: ModelProfile;
  /** Optional separate DM model (e.g. Mistral Nemo 12B). Null = reuse chatModel. */
  dmModel: ModelProfile | null;
  /** @deprecated The player now always plays a character. Kept only so old settings files still load. */
  persona?: Persona;
  /** After each reply, the DM detects spells cast, items used, damage etc. and applies them. */
  dmResolveActions: boolean;
  /** In a fight, characters and creatures choose what they do and the dice fall before their reply is written. */
  decideFirst: boolean;
  /** How many rounds a contest may last: one of these, at random. */
  contestRounds: number[];
  /** Companions take what suits them of the loot, once the player is done with it. */
  companionsLoot: boolean;
  /** The DM decides which "contextual" characters reply (otherwise: a name-mention heuristic). */
  dmDecideTurns: boolean;
  /** A place with no objects of its own is given some when a story first arrives there. */
  furnish: boolean;
  /** A small quest or two waits, unseen, at each place a story newly comes to. */
  placeErrands: boolean;
  /** How many messages may follow one of the player's, the narrator's included. Whoever is called on answers anyway; fights go by rounds. */
  repliesPerTurn: number;
  /** Crowd members the player keeps dealing with become saved characters of the world. */
  promoteCrowd: boolean;
  /** How many of the player's messages have to do with someone before that. */
  promoteAfter: number;
  /** Allow "Play as" on characters outside your group. */
  playAnyone: boolean;
  /** Picture styles you made, beside the ones LoreBard comes with. */
  styles?: OwnStyle[];
  images: ImageSettings;
  /** Ambience volume 0-1; 0 = off. */
  ambienceVolume: number;
  /** Music volume 0-1; 0 = off. */
  musicVolume: number;
  /** The default music, once changed. Unset = what ships with LoreBard. */
  music?: MusicDef[];
  /** The bundled ambiences were added once; deleting them shouldn't bring them back. */
  ambiencesSeeded?: boolean;
}
