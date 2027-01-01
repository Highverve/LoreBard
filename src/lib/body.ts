/**
 * Bodies: the slots someone has to wear and hold things in, which item goes
 * where, and what happens when a part gets injured. Slots come in types
 * (Characters > Slots), which races and creatures pick from.
 */
import type { BodySlot, Character, Effect, ID, Item, ItemKind, Monster, PartState, ParticipantState, Race, Rules, SlotType } from "../types";
import { catalogOf, rulesFor } from "./rules";

/** Kinds of slots an item can be made for. A race may have others of its own, by name ("tail"). */
export const FITS: { key: string; label: string }[] = [
  { key: "head", label: "Head" },
  { key: "chest", label: "Chest" },
  { key: "back", label: "Back" },
  { key: "hands", label: "Hands (gloves)" },
  { key: "legs", label: "Legs" },
  { key: "feet", label: "Feet" },
  { key: "hand", label: "In one hand" },
  { key: "two-handed", label: "In both hands" },
  { key: "accessory", label: "Accessory" },
  { key: "saddle", label: "Saddle" },
];

const slot = (key: string, name: string, fits = key, more: Partial<BodySlot> = {}): BodySlot => ({ key, name, fits, ...more });
const TRINKETS = [1, 2, 3].map((n) => slot(`acc${n}`, "Accessory", "accessory", { tough: true }));
export const PERSON = "person";
export const HUMAN: Race = { id: "human", name: "Human", text: "", slotType: PERSON };

const COLLAR = slot("acc1", "Collar", "accessory", { tough: true });
/** The types every world has, theirs to change. `says` tells the model what one is. */
export const SLOT_TYPES: (SlotType & { says: string })[] = [
  {
    id: PERSON,
    name: "Human",
    says: "a person's body, with hands",
    slots: [
      slot("head", "Head"),
      // Clothes stay on over a broken rib.
      slot("back", "Back", "back", { keeps: true }),
      slot("chest", "Chest", "chest", { keeps: true }),
      // The hands themselves are the two that hold things; gloves only cover them.
      slot("hands", "Gloves", "hands", { tough: true }),
      slot("rhand", "Right hand", "hand"),
      slot("lhand", "Left hand", "hand"),
      slot("legs", "Legs", "legs", { keeps: true }),
      slot("feet", "Feet"),
      ...TRINKETS,
    ],
  },
  { id: "beast", name: "Four-legged", says: "on four legs", slots: [slot("head", "Head"), slot("back", "Back"), slot("chest", "Body"), slot("legs", "Legs"), COLLAR] },
  { id: "mount", name: "Mount", says: "on four legs, of a kind people ride", slots: [slot("head", "Head"), slot("saddle", "Saddle", "saddle", { tough: true }), slot("back", "Back"), slot("chest", "Body"), slot("legs", "Legs"), COLLAR] },
  { id: "winged", name: "Winged", says: "with wings", slots: [slot("head", "Head"), slot("wings", "Wings"), slot("back", "Back"), slot("chest", "Body"), slot("legs", "Legs"), COLLAR] },
  { id: "crawler", name: "Many-legged", says: "on six legs or more", slots: [slot("head", "Head"), slot("back", "Back"), slot("chest", "Body"), slot("legs", "Legs")] },
  { id: "serpent", name: "Legless", says: "with no legs", slots: [slot("head", "Head"), slot("chest", "Body"), slot("tail", "Tail")] },
  { id: "shapeless", name: "No parts", says: "with no parts at all", slots: [] },
];
export const isBuiltInSlots = (id: ID) => SLOT_TYPES.some((t) => t.id === id);

/** The same slots in the same order, whatever keys they go by. */
const alike = (a: BodySlot[], b: BodySlot[]) => a.length === b.length && a.every((s, i) => s.name === b[i].name && s.fits === b[i].fits && !s.tough === !b[i].tough && !s.keeps === !b[i].keeps);
const bodies = new WeakMap<Rules, { races: Race[]; types: SlotType[] }>();
/** A world's races and slot types. Races saved with slots of their own get a type for them: those with the same slots share it. */
function bodiesOf(rules: Rules) {
  let out = bodies.get(rules);
  if (!out) {
    const saved = rules.slotTypes ?? [];
    let types: SlotType[] = [...saved, ...SLOT_TYPES.filter((t) => !saved.some((x) => x.id === t.id)).map(({ says: _, ...t }) => t)];
    const given = rules.races?.length ? rules.races : [HUMAN];
    // What people here had is what the human type has.
    const people = rules.slotTypes ? undefined : given.find((r) => r.id === HUMAN.id)?.slots;
    if (people) types = types.map((t) => (t.id === PERSON ? { ...t, slots: people } : t));
    const races = given.map((r) => {
      if (!r.slots) return r;
      const { slots, ...race } = r;
      if (slots === people) return { ...race, slotType: PERSON };
      let type = types.find((t) => alike(t.slots, slots));
      if (!type) types.push((type = { id: `slots:${r.id}`, name: r.name, slots }));
      return { ...race, slotType: type.id };
    });
    bodies.set(rules, (out = { races, types }));
  }
  return out;
}
export const slotTypesOf = (rules: Rules): SlotType[] => bodiesOf(rules).types;
/** The rules with races and slot types written down the way they're kept now. */
export const settled = (rules: Rules): Rules => ({ ...rules, races: bodiesOf(rules).races, slotTypes: bodiesOf(rules).types });
/** Every kind of thing some slot of the world is for. */
export const fitsOf = (rules: Rules, types = slotTypesOf(rules)): string[] => [...new Set([...FITS.map((f) => f.key), ...types.flatMap((t) => t.slots.map((s) => s.fits))])];

const ANIMALS = "fox|wolf|hound|dog|jackal|cat|lynx|lion|lioness|tiger|panther|leopard|bear|badger|boar|pig|unicorn|deer|stag|doe|elk|moose|goat|ram|sheep|lamb|cow|bull|ox|hare|rabbit|rat|mouse|squirrel|weasel|otter|lizard|frog|toad|turtle|tortoise|elephant";
const RIDDEN = "horse|mare|stallion|pony|donkey|mule|camel|steed|mount|warhorse|destrier";
/** A creature's slot type, read from its type, its name and its looks when nobody has said, or the world doesn't have the one it was given. */
export function buildOf(m: Pick<Monster, "body" | "type" | "name" | "description">, rules?: Rules): ID {
  if (m.body && (!rules || slotTypesOf(rules).some((t) => t.id === m.body))) return m.body;
  const says = (re: RegExp) => re.test(m.name) || re.test(m.description.split(/(?<=[.!?])\s/)[0] ?? "");
  if (/ooze|elemental|plant/i.test(m.type) || says(/\b(slime|ooze|swarm|wisp|cloud|mist|jelly)\b/i)) return "shapeless";
  if (/dragon/i.test(m.type) || says(/\b(birds?|bats?|hawk|eagle|owl|crow|raven|gull|harpy|wyvern|griffin|gryphon|moth|wasp|winged)\b/i)) return "winged";
  if (says(/\b(snakes?|serpent|eel|fish|shark|worm|leech|slug|lamprey)\b/i)) return "serpent";
  if (says(/\b(spiders?|crabs?|scorpion|centipede|beetle|insect|ants?|lobster|octopus|squid|many-legged)\b/i)) return "crawler";
  // An animal is one whatever else it is: a ghostly fox has no hands. "A man with a wolf's head" has.
  const is = (kinds: string) => !/humanoid/i.test(m.type) && (new RegExp(`\\b(${kinds})$`, "i").test(m.name.trim()) || new RegExp(`^(an?|the|this)\\s+([\\w-]+,?\\s+){0,4}(${kinds})\\b(?!['’-])`, "i").test(m.description.trim()));
  if (is(RIDDEN)) return "mount";
  return is(ANIMALS) || /beast|monstrosity|aberration/i.test(m.type) ? "beast" : "person";
}

/** The races of a world: its own, or only people. */
export const racesOf = (rules: Rules): Race[] => bodiesOf(rules).races;
export const raceOf = (c: Pick<Character, "race">, rules: Rules): Race => {
  const all = racesOf(rules);
  return all.find((r) => r.id === c.race) ?? all.find((r) => r.id === HUMAN.id) ?? HUMAN;
};
const typeIn = (types: SlotType[], id: ID | undefined): SlotType => types.find((t) => t.id === id) ?? types.find((t) => t.id === PERSON)!;
export const slotTypeOf = (r: Race, rules: Rules): SlotType => typeIn(slotTypesOf(rules), r.slotType);
export function slotsOf(c: Character): BodySlot[] {
  const rules = rulesFor(c);
  return c.body ? typeIn(slotTypesOf(rules), buildOf({ body: c.body, type: c.stats.className, name: c.name, description: c.description }, rules)).slots : slotTypeOf(raceOf(c, rules), rules).slots;
}
/** The slots one of a kind has. */
export const creatureSlots = (m: Pick<Monster, "body" | "type" | "name" | "description">, rules: Rules): BodySlot[] => typeIn(slotTypesOf(rules), buildOf(m, rules)).slots;
/** Whether a creature has something to hold a weapon with. */
export const hasHands = (m: Pick<Monster, "body" | "type" | "name" | "description">, rules: Rules) => creatureSlots(m, rules).some((s) => s.fits === "hand");

// ---------------------------------------------------------------------------
// What goes where
// ---------------------------------------------------------------------------

const word = (list: string) => new RegExp(`\\b(?:${list})s?\\b`, "i");
/** Read in this order: "a belt pouch" is worn at the belt, "a cloak pin" is jewelry. */
const PLACES: [string, RegExp][] = [
  // Has a slot only in worlds that made one; elsewhere it's worn all the same, in none.
  ["underwear", word("underwear|undergarment|underclothe|underclothing|smallclothe|lingerie|chemise|brassiere|bra|briefs|panties|knickers|loincloth|stocking|undershirt|sock|garter|lace set")],
  ["two-handed", word("greatsword|great sword|greataxe|great axe|maul|halberd|pike|glaive|longbow|shortbow|bow|crossbow|rifle|shotgun|musket|quarterstaff|two-handed [a-z]+")],
  ["accessory", word("ring|amulet|necklace|pendant|locket|brooch|pin|earring|bracelet|bangle|charm|talisman|medallion|medal|badge|belt|sash|girdle|watch|glasses|spectacle|goggle|monocle|signet|scarf|tie|cufflink|bandolier|holster|beads|anklet|collar")],
  ["hands", word("glove|gauntlet|mitten|bracer|vambrace|wristguard")],
  ["head", word("hat|helm|helmet|hood|cap|crown|circlet|tiara|mask|veil|coif|headband|headscarf|turban|fedora|visor|wig")],
  ["feet", word("boot|shoe|sandal|slipper|sabaton|heels|sneaker|clog")],
  ["legs", word("trouser|pants|breeches|legging|skirt|greave|chausse|jeans|shorts|kilt|hose")],
  ["back", word("cloak|cape|mantle|shawl|backpack|rucksack|knapsack|quiver|shroud|jetpack|poncho")],
  ["saddle", word("saddle|howdah")],
  ["chest", word("robe|tunic|vest|shirt|blouse|dress|gown|coat|jacket|armor|armour|mail|cuirass|breastplate|jerkin|leathers|doublet|habit|apron|suit|uniform|corset|bodice|kimono|kaftan|surcoat|gambeson|garb|clothes|clothing|outfit|attire|tabard|cassock|overalls|jumpsuit|duster|exosuit")],
  ["hand", word("shield|buckler|torch|lantern|lamp|wand|rod|scepter|sceptre|orb|staff|cane|walking stick|parasol|umbrella|flashlight")],
];
/** Where an item is worn or held; undefined for things that only lie in a pack. */
export function fitOf(i: Pick<Item, "name" | "kind" | "slot" | "catalogId">): string | undefined {
  const said = i.slot ?? catalogOf(i)?.slot;
  // "under" was a kind of its own once.
  return said ? (said === "none" || said === "under" ? undefined : said) : guessFit(i.name, i.kind);
}
export function guessFit(name: string, kind: ItemKind): string | undefined {
  if (kind === "consumable" || kind === "quest") return undefined;
  // The last word names the thing: a "ring box" is no ring.
  const found = PLACES.filter(([, re]) => re.test(name)).map(([key, re]) => ({ key, at: name.search(new RegExp(`${re.source}(?!.*${re.source})`, "i")) }));
  const best = found.sort((a, b) => b.at - a.at)[0]?.key;
  if (kind === "weapon") return best === "two-handed" ? best : "hand";
  if (kind === "armor") return best ?? "chest";
  return best && !/\b(box|case|bag|pouch|stand|polish|kit|oil|pattern|key|chart|map|book|repair|scrap|token|coin|deed|ticket|recipe|blueprint)s?$/i.test(name.trim()) ? best : undefined;
}
/** For lists the model reads: " (in hand)", " (worn)". */
export const wornAs = (i: Item) => (/^(hand|two-handed)$/.test(fitOf(i) ?? "hand") ? " (in hand)" : " (worn)");
export const fitLabel = (fit: string) => FITS.find((f) => f.key === fit)?.label ?? fit.charAt(0).toUpperCase() + fit.slice(1);

/** Slots that are of no use now: maimed, or tied. */
export const ruined = (c: Character, st: Pick<ParticipantState, "effects"> | undefined): Set<string> => {
  const keeps = new Set(slotsOf(c).flatMap((s) => (s.keeps ? [s.key] : [])));
  return new Set((st?.effects ?? []).flatMap(({ effect: { part } }) => (part && PART_STATES[part.state].useless && !(PART_STATES[part.state].wound && keeps.has(part.slot)) ? [part.slot] : [])));
};
/** Slots that let go of what's in them: a maimed part of anything, a tied one only of what a hand held. */
export const letGo = (c: Character, st: Pick<ParticipantState, "effects">): Set<string> => {
  const bad = ruined(c, st);
  const wounds = new Set(injuriesOf(st).map((a) => a.effect.part!.slot));
  return new Set(slotsOf(c).flatMap((s) => (bad.has(s.key) && (wounds.has(s.key) || s.fits === "hand") ? [s.key] : [])));
};
/** The slots tied or held fast: nothing goes on or comes off there. */
export const tied = (st: Pick<ParticipantState, "effects"> | undefined): Set<string> => new Set(partsOf(st).flatMap((a) => (a.effect.part!.state === "restrained" ? [a.effect.part!.slot] : [])));

/** The slots an item would take on someone, free ones first; undefined when they have nowhere for it. */
export function placeFor(c: Character, st: Pick<ParticipantState, "effects" | "inventory">, item: Item, want?: string): string[] | undefined {
  const fit = fitOf(item);
  if (!fit) return undefined;
  const bad = ruined(c, st);
  const all = slotsOf(c).filter((s) => s.fits === (fit === "two-handed" ? "hand" : fit) && !bad.has(s.key));
  if (fit === "two-handed") return all.length >= 2 ? all.slice(0, 2).map((s) => s.key) : undefined;
  // Of a kind this world has no slots for: someone with hands can have it on, under or over the rest.
  if (!all.length) return item.kind !== "weapon" && !fitsOf(rulesFor(c)).includes(fit) && slotsOf(c).some((s) => s.fits === "hand") ? [] : undefined;
  if (want && all.some((s) => s.key === want)) return [want];
  const taken = new Set(st.inventory.flatMap((i) => (i !== item && i.equipped ? (i.at ?? []) : [])));
  // A blade goes in the better hand, a lantern or a shield in the other.
  const order = fit === "hand" && item.kind !== "weapon" ? [...all].reverse() : all;
  return [(order.find((s) => !taken.has(s.key)) ?? order[0]).key];
}

/** What has to come off for an item to go on. */
export const inTheWay = (st: Pick<ParticipantState, "inventory">, item: Item, at: string[]): Item[] =>
  st.inventory.filter((i) => i !== item && i.equipped && i.at?.some((k) => at.includes(k)));

/**
 * What someone starts out wearing, each thing in a slot. More than fits (two
 * cloaks, three swords) goes into the pack: the first of them stays on. A ring
 * or charm nobody has ever put on or taken off is worn if there's room.
 */
export function dress(c: Character, inventory: Item[]): Item[] {
  const st = { inventory: inventory.map((i): Item => ({ ...i, equipped: false, at: undefined })) };
  inventory.forEach((was, n) => {
    const wanted = was.equipped || (was.equipped === undefined && was.kind === "misc" && fitOf(was) === "accessory");
    // Something in hand that is no weapon and fits nowhere just stays in the pack.
    const at = wanted ? placeFor(c, st, st.inventory[n]) : undefined;
    if (at && !inTheWay(st, st.inventory[n], at).length) st.inventory[n] = { ...st.inventory[n], equipped: true, at };
  });
  return st.inventory;
}

// ---------------------------------------------------------------------------
// Injuries
// ---------------------------------------------------------------------------

const COSTS: Record<string, Pick<Effect, "abilities" | "hit"> & { text: string }> = {
  head: { abilities: { int: -2, wis: -2 }, text: "Dizzy and slow to notice things" },
  chest: { abilities: { con: -2 }, text: "Every breath hurts" },
  back: { abilities: { str: -2 }, text: "Bending and lifting hurt" },
  hand: { abilities: { dex: -1 }, hit: -2, text: "Gripping anything hurts" },
  legs: { abilities: { dex: -2 }, text: "Limping" },
  feet: { abilities: { dex: -2 }, text: "Every step hurts" },
};
const OTHER: (typeof COSTS)[string] = { abilities: { dex: -2 }, text: "It hurts to move it" };

/** What each state means. A new one needs a line here, its name in PartState, and words that bring it on (`stateIn`). */
export const PART_STATES: Record<PartState, {
  /** The slot can't be used while it lasts. */
  useless?: boolean;
  /** A wound: healing mends it, and a second one makes it `worse`. */
  wound?: boolean;
  worse?: PartState;
  /** What it does and how it ends, on this kind of slot. */
  does: (fits: string) => Partial<Effect>;
}> = {
  hurt: { wound: true, worse: "maimed", does: (fits) => wounded(fits, 1, 2) },
  maimed: { wound: true, useless: true, does: (fits) => wounded(fits, 2, 7) },
  // Whoever sets them free ends it, or they wrench loose.
  restrained: { useless: true, does: (fits) => ({ text: HINDERED[fits]?.text ?? "Tied or held fast", lasts: "cured", shake: "str", ...(HINDERED[fits] && { helps: { with: HINDERED[fits].with, amount: -6 } }) }) },
};
const wounded = (fits: string, times: number, days: number): Partial<Effect> => {
  const cost = COSTS[fits] ?? OTHER;
  return {
    text: `${cost.text}${times > 1 ? "; it is of no use until it heals" : ""}`,
    lasts: { n: days, unit: "days" },
    abilities: Object.fromEntries(Object.entries(cost.abilities ?? {}).map(([k, v]) => [k, v * times])),
    ...(cost.hit && { hit: cost.hit * times }),
  };
};
/** What is hard with a part tied. */
const HINDERED: Record<string, { text: string; with: string }> = {
  feet: { text: "Tied or held fast: can only hop, shuffle or crawl", with: "walking, running, jumping, climbing, kicking, dodging or keeping their balance" },
  legs: { text: "Tied or held fast: can only hop, shuffle or crawl", with: "walking, running, jumping, climbing, kicking, dodging or keeping their balance" },
  hand: { text: "Tied or held fast: can't hold or reach for anything with it", with: "using their hands: grabbing, climbing, picking locks, throwing or fine work" },
  wings: { text: "Tied or held fast: can't fly", with: "flying or gliding" },
};

/** A part in some state, as an effect on whoever it belongs to. Wounds take each other's place; being tied goes on top. */
export function partEffect(s: BodySlot, state: PartState): Effect {
  const is = PART_STATES[state];
  return { id: `${is.wound ? "wound" : state}:${s.key}`, name: `${state.charAt(0).toUpperCase()}${state.slice(1)} ${s.name.toLowerCase()}`, text: "", lasts: "cured", ...is.does(s.fits), part: { slot: s.key, state } };
}
export const partsOf = (st: Pick<ParticipantState, "effects"> | undefined) => (st?.effects ?? []).filter((a) => a.effect.part);
export const injuriesOf = (st: Pick<ParticipantState, "effects"> | undefined) => partsOf(st).filter((a) => PART_STATES[a.effect.part!.state].wound);
/** "a maimed right hand", "restrained feet". */
export const partText = (e: Effect) => `${/s$|feet$/i.test(e.name) ? "" : "a "}${e.name.toLowerCase()}`;

/** How likely a blow with no aim lands on a part. */
const SIZE: Record<string, number> = { chest: 3, legs: 2, hand: 1.5, back: 1 };
/** A part a blow might land on, among those that can still get worse. */
export function anyPart(c: Character, st: Pick<ParticipantState, "effects">, random = Math.random): BodySlot | undefined {
  const bad = new Set(injuriesOf(st).flatMap((a) => (a.effect.part!.state === "maimed" ? [a.effect.part!.slot] : [])));
  const all = slotsOf(c).filter((s) => !s.tough && !bad.has(s.key));
  let at = random() * all.reduce((n, s) => n + (SIZE[s.fits] ?? 1), 0);
  return all.find((s) => (at -= SIZE[s.fits] ?? 1) < 0) ?? all[all.length - 1];
}

const MENTIONS: [string, RegExp][] = [
  ["hand", /\b(hands?|arms?|wrists?|fingers?|thumb|elbow|forearm|shoulder|knuckles)\b/i],
  ["legs", /\b(legs?|knees?|thighs?|shins?|calf|calves|hip)\b/i],
  ["feet", /\b(foot|feet|ankles?|toes?|heel)\b/i],
  ["head", /\b(head|skull|face|jaw|eyes?|nose|temple)\b/i],
  ["chest", /\b(chest|ribs?|belly|stomach|torso|side|abdomen)\b/i],
  ["back", /\b(back|spine)\b/i],
];
/** Words for a part that is broken, not only struck. */
const GRAVE = /\b(broke|broken|breaks|fractur\w*|shatter\w*|crush\w*|mangl\w*|maim\w*|sever\w*|dislocat\w*|smashed|torn (tendon|muscle)|snapped|pulveri[sz]\w*|ruined|useless|crippl\w*)\b/i;
/** The part that words say is badly hurt ("his left arm is broken"), if it's one they have. */
export function partIn(text: string, c: Character): BodySlot | undefined {
  return stateIn(text, c, true)?.parts[0];
}
/** Words for a part tied up or held fast. */
const TIED = /\b(bound|tied|shackled|(hand)?cuffed|manacled|fettered|chained|roped|pinned|stuck|trapped|caught|webbed|entangled|restrained|immobili[sz]ed)\b/i;
/** What words say is the matter with which parts: "broken left arm", "wrists bound behind the back". */
export function stateIn(text: string, c: Character, wounds = false): { state: PartState; parts: BodySlot[] } | undefined {
  const all = slotsOf(c).filter((s) => !s.tough);
  if (!wounds && TIED.test(text) && !GRAVE.test(text)) {
    // "Hands bound behind the back" is about the hands.
    const said = text.replace(/\b(behind|to|against|over|above|around|under|on)\b.*$/i, "");
    const part = named(said, all);
    if (!part) return undefined;
    const both = part.fits === "hand" && /\b(hands|arms|wrists|fingers)\b/i.test(said);
    return { state: "restrained", parts: both ? all.filter((s) => s.fits === "hand") : [part] };
  }
  if (!GRAVE.test(text) || /\bheart ?broken|broken (heart|spirit|voice|promise)\b/i.test(text)) return undefined;
  const part = named(text, all);
  return part && { state: "maimed", parts: [part] };
}
function named(text: string, all: BodySlot[]): BodySlot | undefined {
  const own = all.find((s) => s.fits !== "hand" && new RegExp(`\\b${s.name.replace(/[^\p{L} ]/gu, "").replace(/s$/i, "")}s?\\b`, "iu").test(text));
  if (own) return own;
  for (const [fit, re] of MENTIONS) {
    if (!re.test(text)) continue;
    const some = all.filter((s) => s.fits === fit);
    return some.find((s) => new RegExp(`\\b${s.name.split(" ")[0]}\\b`, "i").test(text)) ?? some[0];
  }
  return undefined;
}

/** The race a description plainly names ("a half-elf sorceress"), the longest name first. */
export function raceIn(text: string, races: Race[]): ID | undefined {
  return [...races].sort((a, b) => b.name.length - a.name.length).find((r) => r.name.trim() && new RegExp(`(?<![\\p{L}-])${r.name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:s|es)?(?![\\p{L}-])`, "iu").test(text))?.id;
}
