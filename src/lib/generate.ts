/**
 * "Generate in world": drafts a complete character (sheet, bars, actions,
 * inventory) grounded in a world's lore, from a short direction. One
 * JSON-schema-constrained call; numbers are clamped by code afterwards.
 */
import { shortPlace } from "./scene";
import { POPULATIONS, isPopulation } from "./population";
import type { Density, PlaceThreat, Population } from "../types";
import { PLACE_THREATS, isPlaceThreat } from "./spawns";
import { THREAT_GUIDE, usualDensity, writeHome } from "./spawngen";
import { SLOT_TYPES, fitsOf, guessFit, racesOf, slotTypeOf, slotTypesOf } from "./body";
import { loreOf } from "./lore";
import type { Ability, BarChange, CatalogItem, Character, EffectUse, ID, ItemKind, Location, Monster, PersonName, Rarity, Resource, Rules, Settings, Spell, Threat, World } from "../types";
import { MONSTER_TYPES, THREATS, attack, clampTo, threatOf } from "./monsters";
import { MATERIALS, RARITIES, catalogMatch, copyFields, rarityOf } from "./items";
import { RESOURCE } from "./loot";
import { completeJSON } from "./llm";
import { genderOf, withPerson, type Gender } from "./looks";
import { callName } from "./callname";
import { castNotes, nameClash, placeNamed } from "./alike";
import { buildName, dealName, nameGuide, namesAt, namesFor, partFields, partsOf, structureLine, typeBrief, typeLine } from "./names";
import { PALETTE, RESOURCE_PRESETS, newId } from "./defaults";
import { ABILITIES, HP, toKey } from "./mechanics";
import { typeGuide, typeKey, typesOf, USES_RULE, fewLimited, limited } from "./actiontypes";
import { levelRules } from "./levels";
import { attributesOf, effectNamed, rulesOf } from "./rules";
import { readItem } from "./rulesgen";
import { lessonsOf } from "./skills";
import { guessWeapon, weaponKindsOf } from "./weapons";
import { isDiceExpression } from "./dice";
import { bornYearsBefore, calendarOf, yearsForAge } from "./calendar";

const EFFECTS = ["damage", "healing", "utility"] as const;
const KINDS: ItemKind[] = ["weapon", "armor", "consumable", "quest", "misc"];

interface Draft {
  /** The name of one, where the world has several. */
  race?: string;
  /** Only asked for when mature content is on. */
  name: string;
  /** The first and last name within `name`; only asked for when the name is made up here. */
  firstName?: string;
  lastName?: string;
  gender?: Gender;
  picture?: string;
  description: string;
  personality: string;
  greeting: string;
  exampleDialogue: string;
  tags: string[];
  className: string;
  /** In whole years. */
  age?: number;
  level: number;
  coins: number;
  armorClass: number;
  maxHp: number;
  abilities: Record<Ability, number>;
  extraBars: { name: string; max: number }[];
  actions: { name: string; description: string; group: string; cost: number; costBar: string; uses: number; uses_back: string; dice: string; effect: (typeof EFFECTS)[number]; leaves?: string; type?: string }[];
  inventory: { name: string; description: string; kind: ItemKind; quantity: number; dice: string; effect: string }[];
}

const str = { type: "string" } as const;

/**
 * Words the names already lean on (in two or more of them), for a "don't use
 * these again" line: a world ended up with six "Echo" creatures, five "Prism"
 * ones and five Aurelias and Aurelii. `key` groups words (by their first
 * letters, for people's names).
 */
export function overusedWords(names: string[], key: (w: string) => string = (w) => w): string[] {
  const counts = new Map<string, number>();
  for (const n of names) {
    const words = new Set(n.toLowerCase().split(/[^a-z']+/).filter((w) => w.length > 3 && !["the", "with", "from"].includes(w)).map(key));
    for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return [...counts].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([w]) => w);
}
/** A name's first four letters: Aurelia, Aurelius and Aurelian are one sound. */
const nameSound = (w: string) => w.slice(0, 4);
const int = { type: "integer" } as const;

const SCHEMA = {
  type: "object",
  properties: {
    name: str,
    gender: { type: "string", enum: ["female", "male", "nonbinary"] },
    description: str,
    picture: str,
    personality: str,
    greeting: str,
    exampleDialogue: str,
    age: int,
    tags: { type: "array", items: str, maxItems: 5 },
    className: str,
    level: int,
    coins: int,
    armorClass: int,
    maxHp: int,
    abilities: { type: "object", properties: Object.fromEntries(ABILITIES.map((a) => [a, int])), required: ABILITIES },
    extraBars: {
      type: "array",
      maxItems: 3,
      items: { type: "object", properties: { name: str, max: int }, required: ["name", "max"] },
    },
    actions: {
      type: "array",
      maxItems: 5,
      items: {
        type: "object",
        properties: { name: str, description: str, group: str, effect: { type: "string", enum: EFFECTS }, dice: str, cost: int, costBar: str, uses: int, uses_back: { type: "string", enum: ["short", "long"] }, leaves: str },
        required: ["name", "description", "group", "effect", "dice", "cost", "costBar", "uses", "uses_back", "leaves"],
      },
    },
    inventory: {
      type: "array",
      maxItems: 10,
      items: {
        type: "object",
        properties: { name: str, description: str, kind: { type: "string", enum: KINDS }, quantity: int, dice: str, effect: str },
        required: ["name", "description", "kind", "quantity", "dice", "effect"],
      },
    },
  },
  required: [
    "name", "gender", "description", "picture", "personality", "greeting", "exampleDialogue", "age", "tags", "className", "level", "coins",
    "armorClass", "maxHp", "abilities", "extraBars", "actions", "inventory",
  ],
};

/** First pass of "Generate characters": just enough to pick from. */
export interface CharacterIdea {
  name: string;
  /** The name in its parts, when it was put together from them. */
  named?: PersonName;
  /** Their role, e.g. "Hedge-mage", "Gate Warden". */
  title: string;
  gender: string;
  age: string;
  /** One line: who they are. */
  summary: string;
  /** Where they're found, one of the places picked (or none). */
  locationId?: ID;
  /** The race asked for, if one was. */
  race?: ID;
}

const IDEA_CHARS = 6;

export interface CharacterIdeasArgs {
  settings: Settings;
  world: World;
  /** Places to spread them over; none means anywhere in the world. */
  locationIds: ID[];
  /** Kinds of people allowed ("Merchants", "Guards"); each one made is one of these. None: anyone. */
  roles?: string[];
  /** All of them of this race. None: whatever fits. */
  race?: ID;
  direction: string;
  count: number;
  existingNames: string[];
  /** Who the world has: new people are kept unlike them. */
  cast?: Character[];
  signal?: AbortSignal;
  onBatch?: (ideas: CharacterIdea[]) => void;
}

/** `list` shuffled (a copy). */
const shuffled = <T,>(list: T[]) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/**
 * "Generate characters", first pass: a name, role, age, gender and one line
 * each, spread over the chosen places. `generateCharacter` fleshes out the
 * ones kept.
 *
 * Where each one lives is decided here, not by the model: the places are dealt
 * out evenly in a shuffled order and the model writes one person for each, in
 * order. Picked roles are a fixed list the model must choose from.
 */
export async function generateCharacterIdeas(args: CharacterIdeasArgs): Promise<CharacterIdea[]> {
  const { settings, world, direction, count, signal } = args;
  const places = args.locationIds.map((id) => world.locations.find((l) => l.id === id)).filter(Boolean) as Location[];
  const roles = (args.roles ?? []).map((r) => r.trim()).filter(Boolean);
  const race = racesOf(rulesOf(world)).find((r) => r.id === args.race);
  const parentOf = (l: Location) => (l.parentId ? world.locations.find((p) => p.id === l.parentId) : undefined);
  const placeLine = (l: Location) => `${l.name}${parentOf(l) ? ` (in ${parentOf(l)!.name})` : ""}`;
  const taken = new Set(args.existingNames.map((n) => n.trim().toLowerCase()));
  // Every place gets one before any gets two.
  const order: Location[] = [];
  while (places.length && order.length < count) order.push(...shuffled(places));
  const out: CharacterIdea[] = [];
  let failures = 0;
  const refused = new Set<string>();
  while (out.length < count && !signal?.aborted) {
    const sounds = overusedWords([...taken], nameSound);
    const n = Math.min(IDEA_CHARS, count - out.length);
    const slots = places.length ? order.slice(out.length, out.length + n) : [];
    const here = [...new Set(slots)];
    // The kind of name each gets is dealt here too, by weight, from those used where they live.
    const kinds = Array.from({ length: n }, (_, i) => {
      const dealt = dealName(namesFor(namesAt(world.names, world.locations, slots[i]?.id), roles, direction));
      // Its own entry in the list, not the copy whose weight was raised.
      return dealt && world.names!.find((t) => t.id === dealt.id);
    });
    const dealt = [...new Set(kinds.flatMap((k) => k ?? []))];
    const fields = dealt.length ? partFields(dealt) : undefined;
    const gender = { type: "string", enum: ["female", "male", "nonbinary"] };
    let res: { characters: { place?: string; name?: string; kind?: string; title: string; gender: string; age: string; summary: string }[] };
    try {
      res = await completeJSON({
        profile: settings.chatModel,
        signal,
        schemaName: "character_ideas",
        maxTokens: (fields ? 210 : 160) * n + 300,
        temperature: 0.9,
        schema: {
          type: "object",
          properties: {
            characters: {
              type: "array",
              minItems: n,
              maxItems: n,
              items: {
                type: "object",
                properties: {
                  // Named first, so each one is written for the place they get.
                  ...(slots.length ? { place: { type: "string", enum: [...new Set(slots.map((l) => l.name))] } } : {}),
                  // The parts of a name come after who it is for: a title and a given name follow the gender.
                  ...(fields ? { gender, ...fields.properties } : { name: str }),
                  ...(roles.length ? { kind: { type: "string", enum: roles } } : {}),
                  title: str,
                  gender,
                  age: { type: "string", enum: ["young adult", "adult", "middle-aged", "old"] },
                  summary: str,
                },
                required: [...(slots.length ? ["place"] : []), ...(fields ? ["gender", ...fields.required] : ["name"]), ...(roles.length ? ["kind"] : []), "title", ...(fields ? [] : ["gender"]), "age", "summary"],
              },
            },
          },
          required: ["characters"],
        },
        messages: [
          {
            role: "system",
            content: `You create characters for a tabletop-style roleplay game. List ${n} distinct, original people who belong in the world below${direction.trim() ? " and match the request" : ""}.
${fields ? `- Their name, in parts. Each has the kind of name given below; vary the initials.\n${fields.guide}` : "- name: a full name that fits the world's cultures. Vary the naming styles and initials."}
${roles.length ? `- kind: what sort of person they are. Every one MUST be one of: ${roles.join(", ")}. No one outside these kinds.${roles.length > 1 ? " Mix the kinds." : ""}\n` : ""}- title: their role or occupation in this world, 1-3 words ("Hedge-mage", "Gate Warden", "Ash Smuggler")${roles.length ? ", a job of their kind" : ""}. A merchant's title says what they sell.
${race ? `- Every one of them is of this race: ${race.name}${race.text ? ` (${race.text.replace(/\.$/, "")})` : ""}. No one of another.\n` : ""}- summary: ONE short sentence: who they are and what makes them interesting.
${slots.length ? `Write them in this order; place = the place given, and each one has a reason to live there:\n${slots.map((l, i) => `${i + 1}. lives in ${placeLine(l)}${kinds[i] ? `; name: ${typeBrief(kinds[i]!)}` : ""}`).join("\n")}` : `They can be from anywhere in the world.${dealt.length ? ` Their kinds of names, in order: ${kinds.map((k, i) => `${i + 1}. ${typeBrief(k!)}`).join("; ")}.` : ""}`}${
              dealt.length ? `\nThe kinds of names:\n${dealt.map(typeLine).join("\n")}` : ""
            }
Mix genders, ages and walks of life unless the request says otherwise. No two may have the same work, the same story or names that sound alike.
${refused.size ? `Refused, since they or someone too like them live here: ${[...refused].join(", ")}. Make up someone else.\n` : args.cast?.length ? `${castNotes(args.cast, world.locations, slots[0]?.id, `${world.name} ${world.description} ${loreOf(world)}`)}\n` : ""}Keep it non-explicit.
${taken.size ? `Do not reuse these names: ${[...taken].slice(-80).join(", ")}.` : ""}${
              sounds.length ? `\nMany names already start with these letters; start no new first name or family name with them: ${sounds.map((x) => x[0].toUpperCase() + x.slice(1)).join(", ")}.` : ""
            }`,
          },
          {
            role: "user",
            content:
              `## World: ${world.name}\n${world.description}${loreOf(world) ? `\n\n${loreOf(world).slice(0, 2000)}` : ""}` +
              (here.length ? `\n\n## Places\n${here.map((l) => `- ${placeLine(l)}: ${l.description}`).join("\n")}` : "") +
              `\n\n## Request\n${direction.trim() || "Anyone interesting the player could meet."}`,
          },
        ],
      });
    } catch (err) {
      // A reply cut short or garbled: try the batch again, then give up.
      if (signal?.aborted || ++failures >= 3) throw err;
      continue;
    }
    const fresh: CharacterIdea[] = [];
    (res.characters ?? []).forEach((r, i) => {
      // The place it wrote them for, which may not be the one asked for in this row.
      const j = slots.length && slots[i]?.name !== r.place ? Math.max(0, slots.findIndex((l) => l.name === r.place)) : i;
      const kind = kinds[j] ?? kinds[i];
      const named = kind && buildName(kind, r as unknown as Record<string, unknown>);
      const name = kind ? named?.full : r.name?.trim();
      if (!name) return;
      if (taken.has(name.toLowerCase()) || placeNamed(name, world)) return void refused.add(name);
      // Two Rodions in one cast are hard to tell apart.
      const first = callName(name).toLowerCase();
      if ([...out, ...fresh].some((x) => callName(x.name).toLowerCase() === first)) return;
      // Nor a Lucia and a Luciana; let go when nothing else comes.
      if (failures < 2 && nameClash(name, [...(args.cast ?? []), ...out, ...fresh].map((x) => x.name))) return void refused.add(name);
      if (roles.length && !roles.includes(r.kind ?? "")) return;
      taken.add(name.toLowerCase());
      fresh.push({ name, ...(named && { named }), title: r.title?.trim() || "Wanderer", gender: r.gender, age: r.age, summary: r.summary?.trim() ?? "", locationId: slots[j]?.id, ...(race && { race: race.id }) });
    });
    if (!fresh.length && ++failures >= 3) break;
    const keep = fresh.slice(0, count - out.length);
    // A skipped one leaves its place for the next batch.
    if (slots.length) {
      const used = keep.map((k) => slots.findIndex((l) => l.id === k.locationId));
      const skipped = slots.filter((_, i) => !used.includes(i));
      order.splice(out.length, n, ...slots.filter((_, i) => used.includes(i)), ...skipped);
    }
    out.push(...keep);
    if (keep.length) args.onBatch?.(keep);
  }
  return out;
}

export interface GenerateArgs {
  world: World;
  locationId?: string;
  /** Flesh out this idea (name, role and summary kept) instead of inventing someone. */
  idea?: CharacterIdea;
  /** The world's item catalog: gear named like a catalog item becomes a copy of it. */
  catalog?: CatalogItem[];
  direction: string;
  settings: Settings;
  /** Characters that already exist, so the model doesn't duplicate them. */
  existingNames: string[];
  /** Who the world has: someone new is kept unlike them. */
  cast?: Character[];
  signal?: AbortSignal;
}

/** What an ability does when used, and when it rolls dice. */
export const ABILITY_RULE =
  'effect: damage = it hurts a foe (every attack, strike or blow); healing = it gives back lost HP, and only that; utility = anything else (senses, knowledge, crafts, wards, persuasion, moving about). dice: how much it hurts or heals, like "2d6" or "1d8+3"; always "" for utility.';

const HEALS = /\b(heal|mend|restor|cure|curing|regenerat|revive|close[sd]? wounds?|knit)/i;
const HURTS = /\b(strike|striking|blow|slash|stab|thrust|attack|punch|kick|smash|slam|hurl|shoot|shot|burns?|sear(s|ing)?\b|damage|wound|blast|bash|crush)/i;
const TELLS = /\b(detect|discern|identif|persua|negotiat|perceiv|recall|navigat|apprais|analy[sz])/i;
/** The model's word for what an ability does, checked: a strike that "heals" would give its target HP back. */
export function settleEffect(a: { name: string; description?: string; effect?: string; dice?: string }): { effect: "damage" | "healing" | "utility"; dice?: string } {
  const text = `${a.name} ${a.description ?? ""}`;
  const heals = HEALS.test(text);
  const hurts = HURTS.test(a.name) || (!heals && HURTS.test(text));
  const roll = dice(a.dice);
  if (a.effect === "healing") return heals && !HURTS.test(a.name) ? { effect: "healing", dice: roll ?? "1d8" } : hurts && roll ? { effect: "damage", dice: roll } : { effect: "utility" };
  if (a.effect === "damage" && !hurts && TELLS.test(text)) return { effect: "utility" };
  if (a.effect === "damage") return roll ? { effect: "damage", dice: roll } : HURTS.test(a.name) ? { effect: "damage", dice: "1d8" } : { effect: "utility" };
  return { effect: "utility", dice: roll };
}

/** For a character's portrait: what is seen, in plain words, since item and place names mislead the picture model. */
export const PORTRAIT_PICTURE_RULE =
  "picture: 15-30 words of comma-separated visual traits for a head-and-shoulders portrait. Start with who is seen, age and gender in plain words ('old woman', 'young man', 'middle-aged woman'), then build, skin, face, hair, eyes, then what they wear in everyday words (\"brown hooded work cloak\", \"blue silk robe\"). Follow the description (a stout woman is drawn stout). " +
  "Never names of items, places or groups, and never a word that names another thing (\"excavator's cloak\" draws a digging machine). No story, no background scenery beyond a hint of light or colour.";

/** Underwear and the like, by name. */
export const UNDERGARMENT =
  /\b(underwear|undergarments?|underclothes|underclothing|smallclothes|small ?clothes|bra|brassiere|briefs|panties|knickers|loincloth|lingerie|chemise|corset|bindings?|breast ?band|drawers|undershirt|garters?|stockings|thong|bodice|braies|shift)\b/i;

/** The armor written on a sheet counts what they wear; what the game adds for it by rule comes off again. */
function withoutGear(c: Character): Character {
  const worn = c.inventory.filter((i) => i.equipped).flatMap((i) => i.effects ?? []).reduce((n, u) => n + (u.when === "worn" ? (u.is?.armor ?? 0) : 0), 0);
  return worn > 0 ? { ...c, stats: { ...c.stats, armorClass: Math.max(8, c.stats.armorClass - worn) } } : c;
}

export async function generateCharacter(args: GenerateArgs): Promise<Character> {
  const c = await writeCharacter(args);
  if (args.idea || args.signal?.aborted) return c;
  // The world's own name, or a place's, is no name for a person, however often the story says it.
  const place = placeNamed(c.name, args.world);
  if (place && !new RegExp(`\\b(named|called|name is|name:)\\s+"?${place.replace(/[^\p{L}\p{N} ]/gu, ".")}`, "iu").test(args.direction)) {
    let made = c;
    for (let i = 0; i < 3 && made === c; i++)
      made = await renamed(c, args, place, true).catch((err) => {
        if (args.signal?.aborted) throw err;
        console.warn("Finding another name failed", err);
        return c;
      });
    return made;
  }
  // A name asked for, or one the story uses, stands. One made up that sounds like someone else's gets a second try.
  const clash = nameClash(c.name, (args.cast ?? []).map((x) => x.name));
  if (!clash || args.direction.toLowerCase().includes(callName(c.name).toLowerCase())) return c;
  return renamed(c, args, clash).catch((err) => {
    if (args.signal?.aborted) throw err;
    console.warn("Finding another name failed", err);
    return c;
  });
}

/** Only the name again: the rest of the sheet took long to write, and stays. */
async function renamed(c: Character, { settings, world, existingNames, signal }: GenerateArgs, clash: string, isPlace = false): Promise<Character> {
  const res = await completeJSON<{ firstName: string; lastName: string }>({
    profile: settings.chatModel,
    signal,
    schemaName: "another_name",
    maxTokens: 60,
    temperature: 1,
    schema: { type: "object", properties: { firstName: { type: "string", maxLength: 24 }, lastName: { type: "string", maxLength: 30 } }, required: ["firstName", "lastName"] },
    messages: [
      {
        role: "system",
        content: `You name characters for a roleplay world. Give this person another name of the same kind and culture as the one they have. ${isPlace ? `${clash} is the name of ${clash === world.name ? "the world" : "a place"}, so use neither word of it.` : `It must not sound like ${clash}, who lives here already, and must start with another letter.`} lastName = their family name, "" if they have none.\nNames in use: ${existingNames.slice(-80).join(", ")}.`,
      },
      { role: "user", content: `${world.name}. ${c.name}, ${c.stats.className}: ${c.description.slice(0, 400)}` },
    ],
  });
  const [first, last] = [res.firstName?.trim(), res.lastName?.trim() ?? ""];
  const name = [first, last].filter(Boolean).join(" ");
  if (!first || placeNamed(name, world) || existingNames.some((n) => n.toLowerCase() === name.toLowerCase()) || nameClash(name, existingNames)) return c;
  const old = callName(c.name);
  const swap = (s: string) => s.split(c.name).join(name).replace(new RegExp(`(?<!\\p{L})${old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\p{L})`, "gu"), first);
  const deep = <T,>(v: T): T => (typeof v === "string" ? swap(v) : Array.isArray(v) ? v.map(deep) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /id$/i.test(k) ? x : deep(x)])) : v) as T;
  return { ...deep(c), id: c.id, name, named: partsOf(name, first, last) };
}

async function writeCharacter({ world, locationId, idea, direction, settings, existingNames, cast = [], catalog = [], signal }: GenerateArgs): Promise<Character> {
  const location = world.locations.find((l) => l.id === locationId);
  const parent = location?.parentId ? world.locations.find((l) => l.id === location.parentId) : undefined;
  // Gear from the world's own catalog, so its characters carry its items: everyday things first, a few rarer ones.
  const gear = catalog
    .filter((i) => i.kind !== "quest" && !UNDERGARMENT.test(i.name))
    .sort((a, b) => RARITIES.findIndex((r) => r.key === a.rarity) - RARITIES.findIndex((r) => r.key === b.rarity) || Math.random() - 0.5)
    .slice(0, 40);
  const gearLine = gear.length
    ? `\n  Where an item from the world's catalog suits them, use it, written with the catalog's exact name (rarer ones only for someone of their station or level; skip any that don't fit): ${gear.map((i) => `${i.name} (${rarityOf(i.rarity).label.toLowerCase()} ${i.kind})`).join("; ")}.`
    : "";

  // Without one, the kind of name is picked here so the rarer ones come up as often as they should.
  const local = idea ? [] : namesAt(world.names, world.locations, locationId);
  const usual = dealName(local.filter((t) => !t.who?.trim()));
  const special = local.filter((t) => t.who?.trim());
  const nameLine =
    usual || special.length
      ? `\n- name: if the request already gives them a name, keep it. Otherwise ${usual ? `build it as ${structureLine(usual)}. ${usual.style.trim()}` : "build it in the way that fits them"}${special.length ? `\n  Only if they are one of these people, like this instead:\n${nameGuide(special, [])}` : ""}`
      : "";

  const rules = rulesOf(world);
  // Measured by the world's own attributes.
  const keys = attributesOf(rules).map((a) => a.key);
  const SHEET = { ...SCHEMA, properties: { ...SCHEMA.properties, abilities: { type: "object", properties: Object.fromEntries(keys.map((k) => [k, int])), required: keys } } };
  // The world's own kinds of actions.
  const did = SCHEMA.properties.actions;
  SHEET.properties = { ...SHEET.properties, actions: { ...did, items: { ...did.items, properties: { ...did.items.properties, type: { type: "string", enum: typesOf(rules).map((t) => t.name) } }, required: [...did.items.required, "type"] } } } as typeof SHEET.properties;
  const all = racesOf(rules);
  const asked = all.find((r) => r.id === idea?.race);
  const races = asked ? [asked] : all;
  // Only where there's a choice, or one was made.
  const hasRace = all.length > 1;
  if (hasRace) Object.assign(SHEET, { properties: { race: { type: "string", enum: races.map((r) => r.name) }, ...SHEET.properties }, required: ["race", ...SHEET.required] });
  const { name: _, ...sheet } = SHEET.properties;
  // An idea already says who this is: the sheet can only carry that name.
  const base = idea
    ? { ...SHEET, properties: { ...SHEET.properties, name: { type: "string", enum: [idea.name] }, gender: { type: "string", enum: [idea.gender] } } }
    : { ...SHEET, properties: { name: str, firstName: str, lastName: str, ...sheet }, required: ["name", "firstName", "lastName", ...SHEET.required.filter((k) => k !== "name")] };
  const draft = await completeJSON<Draft>({
    profile: settings.chatModel,
    signal,
    schemaName: "character",
    schema: base,
    maxTokens: 2200,
    temperature: 0.85,
    messages: [
      {
        role: "system",
        content: `You create characters for a tabletop-style roleplay game. ${idea ? `Write the full sheet of ONE person who is already decided: ${idea.name}, ${idea.title} (${idea.age} ${idea.gender}). Everything on it is about them and fits their role, age and gender; never someone else.` : "Invent ONE original, vivid character who belongs in the world below."} Their background, look, speech and gear should come from its lore, places and tone.

Field guide:${nameLine}${idea ? "" : '\n- firstName, lastName: their given name and their family name as they stand in name, without titles ("" if they have none).'}
- name is a person's: never the name of the world or of a place in it.
${hasRace ? `\n- race: theirs, and their looks show it: ${races.map((r) => `${r.name}${r.text ? ` (${r.text.replace(/\.$/, "")})` : ""}`).join("; ")}.${asked ? "" : " Mostly the ones usual where they live."} Leave what a race adds out of their scores: the game adds it.` : ""}
- description: 2-4 sentences: appearance (including what they wear), background, rooted in the world.
- ${PORTRAIT_PICTURE_RULE}
- personality: 2-3 sentences on how they think, talk and behave.
- greeting: their opening roleplay message to the player, 2-4 sentences, actions in *asterisks* and dialogue in "quotes", set${location ? ` in ${location.name}` : " somewhere fitting in the world"}.
- exampleDialogue: 2-3 lines in the form ${"`"}FirstName: *action* "line"${"`"}, separated by newlines.
- age: their age in whole years${idea ? ` (they are ${idea.age})` : ""}.
- className: their role or archetype in this world (it need not be a D&D class).
- coins: what they carry, fitting their station: a beggar 0-5, a commoner or labourer 5-40, a guard or craftsman 20-100, a merchant 50-500, a noble 200-2000 (an ale costs 1, a dagger 10, a sword 40, a horse 400).
- level 1-${Math.min(10, levelRules(rules).cap)}; abilities 3-18 (10 is average)${rules.attributes.length ? `: ${rules.attributes.map((a) => `${a.key} = ${a.name}, ${a.text ?? ""}`).join("; ")}` : ""}; armorClass 10-18; maxHp roughly 6-12 per level.
- extraBars: resource bars besides HP that suit this character and world, e.g. Mana for spellcasters, Stamina for warriors, Faith, Focus, Resistance. A mundane person may have none.${rules.bars.length ? ` Everyone here already has these; don't list them, but actions may cost them: ${rules.bars.map((b) => b.name).join(", ")}.` : ""}
- actions: 0-5 signature spells, techniques or abilities. group = a short heading such as "Spellbook", "Martial", "Prayers", "Tricks". cost = amount spent from costBar (0 for free); costBar must be one of the extraBars names${rules.bars.length ? ", or one everyone has" : ""} (or "" when cost is 0). ${USES_RULE} ${ABILITY_RULE} leaves: the effect it leaves on whoever it takes hold of, one of: ${rules.effects.map((e) => e.name).join(", ")}; or "" (most leave none). type: what sort of action it is: ${typeGuide(rules)}. Someone talking, sneaking or fixing things needs no magic.
- inventory: 3-8 items. Include what they wear: clothing or armor (kind "armor") and accessories such as jewelry, belts, hats or charms (kind "misc"), plus tools, weapons or keepsakes that fit them. dice for weapons/potions or "". effect like "Restores 10 Mana", "+1 AC" or "" if none.${gearLine}
Keep it non-explicit.
${existingNames.length && !idea ? `Do not reuse these existing names: ${existingNames.join(", ")}.` : ""}${cast.length ? `\n${castNotes(cast, world.locations, locationId, `${world.name} ${world.description} ${loreOf(world)}`)}` : ""}`,
      },
      {
        role: "user",
        content:
          `## World: ${world.name}\n${world.description}${loreOf(world) ? `\n\n${loreOf(world)}` : ""}` +
          (world.locations.length ? `\n\nPlaces: ${world.locations.map((l) => l.name).join(", ")}` : "") +
          (location ? `\n\n## Where they are found: ${location.name}${parent ? ` (in ${parent.name})` : ""}\n${location.description}` : "") +
          (idea
            ? // What was asked of the whole cast comes first and small: last, it was written instead of the person.
              (direction.trim() ? `\n\n## Asked of the whole cast (they were picked to fit it; use only what applies to them)\n${direction.trim()}` : "") +
              `\n\n## Who to write: this person and no other\n${idea.name}, ${idea.title} (${idea.age} ${idea.gender}): ${idea.summary}`
            : `\n\n## Direction\n${direction.trim() || "Surprise me: someone interesting the player could meet here."}`),
      },
    ],
  });
  if (idea) {
    draft.name = idea.name;
    if (!draft.className?.trim()) draft.className = idea.title;
  }

  const c = toCharacter(draft, world, locationId);
  const race = asked ?? (hasRace ? races.find((r) => r.name === draft.race) : undefined);
  if (race) c.race = race.id;
  const named = idea ? idea.named : partsOf(c.name, draft.firstName, draft.lastName);
  if (named?.full === c.name) c.named = named;
  // Gear named like a catalog item is a copy of it (icon, rarity, value), worn as before.
  c.inventory = c.inventory.map((i) => {
    const match = catalogMatch(catalog, i.name) ?? looseMatch(catalog, i.name);
    return match ? { ...i, ...copyFields(match), equipped: i.equipped ?? (match.kind === "armor" || undefined) } : i;
  });
  return c;
}

/** A catalog item whose whole name (2+ words) sits inside this one: "Dredger's Furskin Cloak" is the catalog's "Dredger's Furskin". */
function looseMatch(catalog: CatalogItem[], name: string): CatalogItem | undefined {
  const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter(Boolean);
  const have = ` ${words(name).join(" ")} `;
  return catalog
    .filter((c) => words(c.name).length >= 2 && have.includes(` ${words(c.name).join(" ")} `))
    .sort((a, b) => b.name.length - a.name.length)[0];
}

/** The effect an action was said to leave, if it's one the world has. */
const leaving = (name: string | undefined, rules: Rules): Pick<Spell, "effects"> => {
  const e = name?.trim() ? effectNamed(rules, name) : undefined;
  return e ? { effects: [{ effect: e.id, when: "use" }] } : {};
};

const clamp = (n: unknown, lo: number, hi: number, fallback: number) =>
  typeof n === "number" && Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : fallback;
const dice = (d?: string) => (d && isDiceExpression(d.trim()) ? d.trim() : undefined);

function toCharacter(d: Draft, world: World, locationId?: string): Character {
  const now = Date.now();
  const rules = rulesOf(world);
  const level = clamp(d.level, 1, levelRules(rules).cap, 1);

  const resources: Resource[] = [{ ...RESOURCE_PRESETS.find((r) => r.key === HP)!, max: clamp(d.maxHp, 1, 999, 8 * level) }];
  for (const b of d.extraBars ?? []) {
    const name = b.name?.trim();
    if (!name || name.toLowerCase() === "hp" || name.toLowerCase() === "health") continue;
    const key = toKey(name);
    // The world gives everyone this one.
    if (rules.bars.some((x) => x.key === key || x.name.toLowerCase() === name.toLowerCase())) continue;
    if (resources.some((r) => r.key === key)) continue;
    const preset = RESOURCE_PRESETS.find((p) => p.key === key);
    resources.push({ key, name, max: clamp(b.max, 1, 999, 10), color: preset?.color ?? PALETTE[resources.length % PALETTE.length] });
  }

  const spells: Spell[] = fewLimited((d.actions ?? []).filter((a) => a.name?.trim()).map((a) => {
    let cost = clamp(a.cost, 0, 999, 0);
    let costKey = a.costBar?.trim() ? (rules.bars.find((b) => b.name.toLowerCase() === a.costBar.trim().toLowerCase())?.key ?? toKey(a.costBar)) : undefined;
    // The model named a bar it didn't create: add it rather than leave the action unpayable.
    if (cost > 0 && costKey && !resources.some((r) => r.key === costKey) && !rules.bars.some((r) => r.key === costKey)) {
      const preset = RESOURCE_PRESETS.find((p) => p.key === costKey);
      resources.push({ key: costKey, name: a.costBar.trim(), max: Math.max(10, cost * 3), color: preset?.color ?? PALETTE[resources.length % PALETTE.length] });
    }
    if (cost > 0 && !costKey) cost = 0;
    return {
      id: newId(),
      name: a.name.trim(),
      description: a.description ?? "",
      group: a.group?.trim() || undefined,
      manaCost: cost,
      costKey,
      ...limited(a.uses, a.uses_back),
      ...settleEffect(a),
      ...leaving(a.leaves, rules),
      type: typeKey(a.type, rules),
    };
  }));

  const abilities = Object.fromEntries(attributesOf(rules).map(({ key }) => [key, clamp(d.abilities?.[key], 1, 30, 10)])) as Record<Ability, number>;

  return withoutGear({
    id: newId(),
    name: d.name?.trim() || "Nameless",
    color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
    description: d.description ?? "",
    picture: d.picture?.trim() ? withPerson(d.picture.trim(), d.gender ?? genderOf(d.description ?? ""), d.age) : undefined,
    personality: d.personality ?? "",
    greeting: d.greeting ?? "",
    exampleDialogue: d.exampleDialogue ?? "",
    tags: [...(d.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean), world.name.toLowerCase()].slice(0, 6),
    stats: { className: d.className?.trim() || "Adventurer", level, abilities, armorClass: clamp(d.armorClass, 5, 30, 10), resources },
    spells,
    inventory: (d.inventory ?? []).filter((i) => i.name?.trim()).map((i) => ({
      id: newId(),
      name: i.name.trim(),
      description: i.description ?? "",
      kind: KINDS.includes(i.kind) ? i.kind : "misc",
      quantity: clamp(i.quantity, 1, 99, 1),
      dice: dice(i.dice),
      effect: i.effect?.trim() || undefined,
      ...readItem({ name: i.name.trim(), kind: KINDS.includes(i.kind) ? i.kind : "misc", dice: dice(i.dice), effect: i.effect }, rules),
      equipped: guessFit(i.name, i.kind) ? true : undefined,
    })),
    coins: clamp(d.coins, 0, 100000, 0) || undefined,
    homes: [{ worldId: world.id, locationIds: locationId ? [locationId] : [] }],
    // Born that many years before the world's present, on a day of the year by chance.
    born: bornYearsBefore(calendarOf(world), calendarOf(world).present, clamp(d.age, 1, 5000, yearsForAge("adult"))),
    createdAt: now,
    updatedAt: now,
  });
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

const ITEM_BATCH = 5;

export interface ItemDraft {
  name: string;
  description: string;
  kind: ItemKind;
  /** Where it's worn or held, when its name doesn't say. */
  slot?: string;
  rarity: Rarity;
  value: number;
  dice?: string;
  effect?: string;
  /** What its icon shows. */
  picture?: string;
  /** What its effect comes to by rule, where that's plain. */
  bars?: BarChange[];
  effects?: EffectUse[];
  tags?: string[];
  weapon?: string;
  gauges?: Record<string, number>;
  /** What a raw material is (see MATERIALS). */
  material?: string;
}

/** For an item's icon: the object alone, in everyday words, since made-up names mislead the picture model. */
export const ITEM_PICTURE_RULE =
  "picture: 8-20 words of comma-separated visual traits of the object alone, for the picture model. First what kind of object it is in everyday words (\"pair of linen underwear shorts\", \"leather sandals\", \"glass vial of amber liquid\", \"curved steel sword\"), then its material, colours and most unusual feature. " +
  "Never the item's name or a made-up word, never a word that names another thing (\"excavator's\" draws a digging machine, \"drawers\" a chest of drawers), never a person wearing or holding it.";

export interface GenerateItemsArgs {
  settings: Settings;
  /** What to make, e.g. "common daggers". */
  direction: string;
  count: number;
  world?: World;
  /** Pinned instead of left to the direction. */
  rarity?: Rarity;
  kind?: ItemKind;
  /** Only raw materials: logs, ore, hides. */
  raw?: boolean;
  /** Everyday things by everyday names, or names of this world's own. Left out: as the request sounds. */
  names?: "everyday" | "unusual";
  /** Names already in the catalog, so the model doesn't repeat them. */
  existingNames: string[];
  signal?: AbortSignal;
  /** Called with each finished batch. */
  onBatch?: (items: ItemDraft[]) => void;
}

/** A request for ordinary things. */
const ORDINARY = /\b(plain|ordinary|every ?day|normal|basic|simple|mundane|generic|regular|raw|logs?|planks?|lumber|timber|ores?|ingots?|hides?|pelts?|fabrics?|materials?|resources?|ingredients?|vegetables?|fruits?|staples?)\b/i;
const SPECIAL = /\b(rare|legendary|magic(?:al)?|enchanted|unusual|exotic|strange|unique|mythic(?:al)?|artifacts?)\b/i;
/** What a raw material may be worth: small change when common, under half of a finished thing when finer. */
const rawWorth = (r: Rarity): [number, number] => (r === "common" ? [1, 10] : [Math.round(rarityOf(r).value * 0.25), Math.round(rarityOf(r).value * 0.45)]);
/** Whether these should be everyday things by everyday names. */
export const everyday = (a: Pick<GenerateItemsArgs, "direction" | "rarity" | "raw" | "names">) =>
  a.names ? a.names === "everyday" : (!a.rarity || a.rarity === "common" || (!!a.raw && a.rarity === "uncommon")) && !SPECIAL.test(a.direction) && (!!a.raw || ORDINARY.test(a.direction));

/**
 * "Generate items": text only, in batches of five (larger batches repeat
 * names or break the JSON). Values are kept within half to double of the
 * rarity's usual worth.
 */
export async function generateItems(args: GenerateItemsArgs): Promise<ItemDraft[]> {
  const { settings, direction, count, world, rarity, signal } = args;
  const raw = args.raw || (!args.kind && /\b(resources?|(raw|crafting) materials?)\b/i.test(direction));
  const kind = raw ? undefined : args.kind;
  const plain = everyday({ ...args, raw });
  const out: ItemDraft[] = [];
  const taken = new Set(args.existingNames.map((n) => n.trim().toLowerCase()));
  const rarityGuide = RARITIES.map((r) => `${r.label} ~${r.value} coins`).join(", ");
  // Slots the people of this world have, their own kinds too.
  const fits = [...fitsOf(rulesOf(world), racesOf(rulesOf(world)).map((r) => slotTypeOf(r, rulesOf(world)))), "none"];
  const lessons = lessonsOf(rulesOf(world)).map((a) => a.name).slice(0, 30);
  // Bars an item may have; the ones its kind brings along need no saying.
  const itemBars = (rulesOf(world).itemBars ?? []).filter((b) => !b.off && b.name.trim());
  const extras = itemBars.filter((b) => !b.kinds?.length && !b.tags?.length);
  const mended = itemBars.filter((b) => b.repair || extras.includes(b));
  const arms = weaponKindsOf(rulesOf(world)).filter((k) => k.name.trim());
  let failures = 0;
  while (out.length < count && !signal?.aborted) {
    const n = Math.min(ITEM_BATCH, count - out.length);
    // (Beside everyday names, the grand ones would only set the tone.)
    const avoid = [...taken].filter((x) => !plain || (x.split(" ").length < 3 && !/['’-]/.test(x))).slice(-80);
    // First words only: "Cloak" or "Blade" may repeat, "Terraweave" and "Settler's" on everything may not.
    const overused = plain ? [] : overusedWords([...taken].map((n) => n.replace(/^the\s+/i, "").split(/\s+/)[0] ?? ""));
    const res = await completeJSON<{ items: (Omit<ItemDraft, "rarity"> & { rarity: string; worn_on?: string; weapon_type?: string; item_bar?: string; bar_max?: number; raw_material?: string })[] }>({
      profile: settings.chatModel,
      signal,
      schemaName: "items",
      maxTokens: 300 * n + 200,
      temperature: 0.9,
      schema: {
        type: "object",
        properties: {
          items: {
            type: "array",
            minItems: n,
            maxItems: n,
            items: {
              type: "object",
              properties: {
                name: str,
                description: str,
                kind: { type: "string", enum: raw ? ["misc"] : KINDS },
                raw_material: { type: "string", enum: [...(raw ? [] : ["none"]), ...MATERIALS.map((m) => m.key)] },
                worn_on: { type: "string", enum: fits },
                weapon_type: { type: "string", enum: ["none", ...arms.map((k) => k.name)] },
                rarity: { type: "string", enum: RARITIES.map((r) => r.key) },
                value: int,
                dice: str,
                effect: str,
                ...(extras.length && { item_bar: { type: "string", enum: ["none", ...extras.map((b) => b.name)] }, bar_max: int }),
                picture: str,
              },
              required: ["name", "description", "kind", "raw_material", "worn_on", "weapon_type", "rarity", "value", "dice", "effect", ...(extras.length ? ["item_bar", "bar_max"] : []), "picture"],
            },
          },
        },
        required: ["items"],
      },
      messages: [
        {
          role: "system",
          content: `You design items for a tabletop-style fantasy roleplay game. Invent ${n} distinct ${raw ? "raw materials that people craft with and" : "items that"} match the request${world && plain ? " and could be found in the world below" : world ? " and belong in the world below: names, materials, makers and uses should come from its lore and tone" : ""}.

Field guide:
${plain ? `- name: 1-3 words, simply what people call it, as on a market list: "Oak Log", "Iron Ore", "Wool Blanket", "Loaf of Bread". Title Case. Each is a different everyday thing that also exists in the real world, unless the request names something else.
- description: 1-2 sentences: what it looks like, then what people use it for.` : `- name: 1-4 words, specific and evocative, each one different from the others (not just a new adjective on the same thing). Vary how names are made: plain names ("Tinker's Knife"), a maker or place from this world ("<Place> Shiv"), a nickname, an old-tongue word; at most one hyphenated name per batch, and no word reused from another name. Title Case.
- description: 1-3 sentences. Start with what it looks like (this also guides its picture), then its history or what makes it special.`}
- kind: weapon, armor (anything worn: clothing, underwear, boots, sandals, cloaks, armor, jewelry worn for protection; worn things are always armor, never consumable or misc), consumable (used up: potions, food, scrolls), quest (story items) or misc.
- raw_material: for something raw that is made into other things (a log, ore, a hide, thread, a herb), what it is: ${MATERIALS.map((m) => `${m.key} (${m.says})`).join("; ")}.${raw ? "" : " \"none\" for anything finished: a tool, a meal, a garment."}
- worn_on: where one person wears or holds it: ${fits.join(", ")}. back = cloaks and packs; hands = gloves; hand = held in one hand; two-handed = needs both; saddle = saddles for riding animals; accessory = jewelry, belts, charms; none = not worn or held (potions, food, goods), and underwear.
- weapon_type: for a weapon, which of these it is: ${arms.map((k) => k.name).join(", ")}. "none" for anything else.
- rarity: ${rarity ? `always ${rarity}` : plain ? "common, unless the request says otherwise" : "fits the request; if it doesn't say, mostly common and uncommon"}. Rarer items are more powerful and magical; common items are plain and mundane.
- value in coins, near the usual worth for its rarity: ${rarityGuide}. One piece of a raw material is worth much less: ${raw && rarity ? rawWorth(rarity).join("-") : "1-10 for a common one, under half the usual for a finer one"}.
- dice: damage for weapons, healing for potions, like "1d4" or "2d6+2"; "" if none.
- effect: a short mechanical note like "+1 AC", "+2 ${attributesOf(rulesOf(world))[1]?.name ?? "Dexterity"}", "Restores 10 mana"; "" if none.${world?.rules?.bars.length ? ` Bars people have here, which goods can restore: ${world.rules.bars.map((b) => `${b.name} (${b.min ?? 0} to ${b.max}${b.tags?.length ? `; ${b.tags.map((t) => `${t.tag} usually ${t.amount}`).join(", ")}` : ""})`).join(", ")}.` : ""} ${plain ? "Everyday things have none, except food that restores something." : "Common items rarely have one."}${lessons.length ? ` At most one item in the batch, a book, scroll, manual or relic that isn't worn, may teach whoever uses it one of these: then effect is exactly "Teaches " and its name: ${lessons.join(", ")}.` : ""}
${extras.length ? `- item_bar: a bar the item itself has, where how it's used calls for one: ${extras.map((b) => `${b.name} (${b.text || b.name}; usually ${b.max})`).join(", ")}. "none" for most items, and for whatever is used up in one go. With one, effect and dice are what a single use does.
- bar_max: how much that bar holds, 0 for "none".
` : ""}${mended.length ? `- Something made to repair or refill other things (a repair kit, a flask of oil) says so in its effect, in exactly this form: ${mended.map((b) => `"${b.repair ? "Repairs" : "Refills"} ${Math.max(1, Math.round(b.max / 2))} ${b.name.toLowerCase()}"`).join(" or ")}, with its own number.
` : ""}- ${ITEM_PICTURE_RULE}
${kind ? `- kind: always ${kind}.` : ""}
${avoid.length ? `Do not reuse these names: ${avoid.join(", ")}.` : ""}${
            overused.length ? `\nMany names already start with these words; start no new name with them: ${overused.join(", ")}.` : ""
          }`,
        },
        {
          role: "user",
          content:
            (world ? `${plain ? `## Setting (only for which age and technology it is: these things are the ones that exist in every land)\n${world.description.slice(0, 250)}` : `## World: ${world.name}\n${world.description}${loreOf(world) ? `\n\n${loreOf(world).slice(0, 2000)}` : ""}`}\n\n` : "") +
            `## Request\n${direction.trim() || "A varied handful of items an adventurer might find."}`,
        },
      ],
    });
    const fresh: ItemDraft[] = [];
    for (const r of res.items ?? []) {
      const name = r.name?.trim();
      if (!name || taken.has(name.toLowerCase())) continue;
      taken.add(name.toLowerCase());
      const rar = rarity ?? (RARITIES.some((x) => x.key === r.rarity) ? (r.rarity as Rarity) : "common");
      const base = rarityOf(rar).value;
      const stuff = (raw || r.kind === "misc" || r.kind === "consumable") && !kind && MATERIALS.some((m) => m.key === r.raw_material) ? r.raw_material : undefined;
      if (stuff) {
        const [low, high] = rawWorth(rar);
        fresh.push({ name, description: r.description?.trim() ?? "", kind: "misc", slot: "none", rarity: rar, value: Number.isFinite(r.value) ? Math.min(high, Math.max(low, Math.round(r.value))) : low, picture: r.picture?.trim() || undefined, material: stuff, tags: [RESOURCE] });
        continue;
      }
      const value = Number.isFinite(r.value) && r.value > 0 ? Math.min(base * 2, Math.max(Math.round(base / 2), Math.round(r.value))) : base;
      fresh.push({
        name,
        description: r.description?.trim() ?? "",
        kind: kind ?? (KINDS.includes(r.kind) ? r.kind : "misc"),
        rarity: rar,
        value,
        dice: r.dice?.trim() && isDiceExpression(r.dice.trim()) ? r.dice.trim() : undefined,
        effect: r.effect?.trim() || undefined,
        picture: r.picture?.trim() || undefined,
      });
      // Kept only where the name alone would say something else. What isn't worn by its kind can't be worn.
      const made = fresh[fresh.length - 1];
      if (r.worn_on && fits.includes(r.worn_on) && !["consumable", "quest"].includes(made.kind) && !(made.kind === "weapon" && !["hand", "two-handed"].includes(r.worn_on)) && !(made.kind === "armor" && r.worn_on === "none") && r.worn_on !== (guessFit(name, made.kind) ?? "none")) made.slot = r.worn_on;
      // The name is surer than the model where it speaks for itself.
      const arm = made.kind === "weapon" && guessWeapon(name, rulesOf(world)) === "other" ? arms.find((k) => k.name === r.weapon_type) : undefined;
      if (arm) made.weapon = arm.key;
      const bar = extras.find((b) => b.name === r.item_bar);
      const holds = bar && r.bar_max && r.bar_max > 0 ? Math.min(bar.max * 5, Math.round(r.bar_max)) : 0;
      // A flask of oil is never held to burn: what is used up fills such a bar on something else.
      if (bar?.held && holds && made.kind === "consumable") made.effect = `Refills ${holds} ${bar.name.toLowerCase()}`;
      else if (bar && holds) made.gauges = { [bar.key]: holds };
      Object.assign(fresh[fresh.length - 1], readItem(fresh[fresh.length - 1], rulesOf(world)));
    }
    // A batch of only repeats twice running: the model has run out of ideas.
    if (!fresh.length && ++failures >= 2) break;
    const keep = fresh.slice(0, count - out.length);
    out.push(...keep);
    if (keep.length) args.onBatch?.(keep);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Monsters
// ---------------------------------------------------------------------------

/** First pass: just enough to pick from. */
export interface MonsterIdea {
  name: string;
  threat: Threat;
  type: string;
  /** One line. */
  description: string;
}

export type MonsterDraft = Omit<Monster, "id" | "worldIds" | "image" | "color" | "createdAt" | "updatedAt">;

const IDEA_BATCH = 8;

const worldBlock = (world?: World) => (world ? `## World: ${world.name}\n${world.description}${loreOf(world) ? `\n\n${loreOf(world).slice(0, 2000)}` : ""}\n\n` : "");

export interface MonsterIdeasArgs {
  settings: Settings;
  /** What to make, e.g. "undead of the ash forests". */
  direction: string;
  count: number;
  world?: World;
  threat?: Threat;
  type?: string;
  /** Threats allowed; each one made has one of these. */
  threats?: Threat[];
  /** Kinds allowed; each one made is one of these. */
  types?: string[];
  existingNames: string[];
  signal?: AbortSignal;
  onBatch?: (ideas: MonsterIdea[]) => void;
}

/**
 * "Generate monsters", first pass: a name, threat, type and one line each,
 * cheap enough to make many and keep the good ones. Stat blocks come later,
 * from `writeMonster`, only for the ones kept.
 */
export async function generateMonsterIdeas(args: MonsterIdeasArgs): Promise<MonsterIdea[]> {
  const { settings, direction, count, world, signal } = args;
  // One allowed is the same as "always that one".
  const threats = args.threat ? [args.threat] : (args.threats ?? []).filter((t) => THREATS.some((x) => x.key === t));
  const types = args.type ? [args.type] : (args.types ?? []).map((t) => t.trim()).filter(Boolean);
  const threat = threats.length === 1 ? threats[0] : undefined;
  const type = types.length === 1 ? types[0] : undefined;
  const out: MonsterIdea[] = [];
  const taken = new Set(args.existingNames.map((n) => n.trim().toLowerCase()));
  let failures = 0;
  while (out.length < count && !signal?.aborted) {
    const n = Math.min(IDEA_BATCH, count - out.length);
    const avoid = [...taken].slice(-60);
    const overused = overusedWords([...taken]);
    let res: { monsters: { name: string; threat: string; type: string; description: string }[] };
    try {
    res = await completeJSON<{ monsters: { name: string; threat: string; type: string; description: string }[] }>({
      profile: settings.chatModel,
      signal,
      schemaName: "monster_ideas",
      // Room to finish: a reply cut short loses the whole batch.
      maxTokens: 130 * n + 250,
      temperature: 0.9,
      schema: {
        type: "object",
        properties: {
          monsters: {
            type: "array",
            minItems: n,
            maxItems: n,
            items: {
              type: "object",
              properties: {
                name: str,
                threat: { type: "string", enum: threats.length ? threats : THREATS.map((t) => t.key) },
                type: { type: "string", enum: types.length ? types : MONSTER_TYPES },
                description: str,
              },
              required: ["name", "threat", "type", "description"],
            },
          },
        },
        required: ["monsters"],
      },
      messages: [
        {
          role: "system",
          content: `You invent monsters for a tabletop-style fantasy roleplay game. List ${n} distinct creatures that match the request${world ? " and belong in the world below, drawn from its lore and tone" : ""}. The request comes first: when it names or describes particular creatures, make those.
- name: what people call this kind of creature, 1-3 words, Title Case (a kind, not a personal name: "Ash Wraith", not "Morgath"). Vary the naming: not every name a compound.
- threat: ${threat ? `always ${threat}` : threats.length ? `one of ${threats.join(", ")}; mostly the lower ones, at most one of the highest` : "harmless (animals and critters that flee rather than fight), minion, standard, elite, boss or legendary; fits the request, mostly standard if it doesn't say"}.
- type: ${type ? `always ${type}` : `one of ${(types.length ? types : MONSTER_TYPES).join(", ")}`}. ${TYPE_GUIDE}
- description: ONE short sentence, what it looks like and what it does.
${avoid.length ? `Do not reuse these names: ${avoid.join(", ")}.` : ""}${
            overused.length ? `\nThese words are already in several names; use none of them in a new name: ${overused.join(", ")}.` : ""
          }`,
        },
        { role: "user", content: worldBlock(world) + `## Request\n${direction.trim() || "A varied handful of creatures adventurers might fight."}` },
      ],
    });
    } catch (err) {
      // A reply cut short or garbled: try the batch again, then give up.
      if (signal?.aborted || ++failures >= 3) throw err;
      continue;
    }
    const fresh: MonsterIdea[] = [];
    for (const r of res.monsters ?? []) {
      const name = r.name?.trim();
      if (!name || taken.has(name.toLowerCase())) continue;
      taken.add(name.toLowerCase());
      fresh.push({
        name,
        threat: threat ?? (THREATS.some((t) => t.key === r.threat) && (!threats.length || threats.includes(r.threat as Threat)) ? (r.threat as Threat) : threats[0] ?? "standard"),
        type: type ?? (r.type?.trim() || types[0] || "Beast"),
        description: r.description?.trim() ?? "",
      });
    }
    if (!fresh.length && ++failures >= 3) break;
    const keep = fresh.slice(0, count - out.length);
    out.push(...keep);
    if (keep.length) args.onBatch?.(keep);
  }
  return out;
}

/** What each creature type means, so a bat isn't filed as a Fiend or a moth as a Plant. */
const TYPE_GUIDE =
  "Beast: any animal, natural or magical (insects, fish, birds, bats, beasts that glow or are made of crystal). Plant: plants and fungi that act by themselves (they stalk, snare, lash out, lure or speak), never an animal; one that only grows, blooms or gives off light or scent is no creature at all. Ooze: slimes, mud and living liquids. " +
  "Elemental: a living mass of raw element (stone, fire, water, light, crystal). Construct: something made (statues, golems, animated objects). Fey: nature spirits and tricksy magical folk. " +
  "Fiend: evil spirits from beyond, demons and devils. Undead: the dead that move (ghosts, skeletons, the risen). Celestial: holy beings of light from above. " +
  "Aberration: alien things from outside reality. Monstrosity: unnatural predators that are none of these. Giant: huge people. Humanoid: people and folk who live like them. Dragon: dragons and their kin.";

/**
 * Second pass: the full stat block for one kept idea. Level, HP and AC are
 * kept within its threat's usual range.
 */
const PICTURE_RULE =
  "picture: 12-25 words of comma-separated visual traits for the picture model. Start with the body plan it truly has, in plain words: a moth has six thin legs and two wings, a fish has fins and no legs, a vine is a long stem with no legs, a cloud of smoke or a pool of darkness is shapeless with no body or face. Never write \"four-legged\" unless it walks on four legs. " +
  "When it is shaped like a person but isn't one (a statue, a figure of light, of stone, of roots, of shadow), say what it is made of first (\"tall figure of cracked grey stone\"), never just \"humanoid\". " +
  "Then its most unusual features, then colours and texture. Never compare its size or body to a common animal (\"rabbit-sized\", \"like a squirrel\") unless it truly looks like that animal; describe the shape itself. No name, no lore, no behaviour.";

export async function writeMonster(settings: Settings, idea: MonsterIdea, world?: World, signal?: AbortSignal, /** The creatures there are already, to spread the homes. */ others: Monster[] = []): Promise<MonsterDraft> {
  const t = threatOf(idea.threat);
  // The world's own slot types go by their names; the built-in ones by what they are.
  const builds = slotTypesOf(rulesOf(world)).filter((b) => b.name.trim()).map((b) => {
    const usual = SLOT_TYPES.find((x) => x.id === b.id);
    return { id: b.id, word: usual ? b.id : b.name, says: usual?.says ?? `with ${b.slots.map((s) => s.name.toLowerCase()).join(", ") || "no parts"}` };
  });
  const r = await completeJSON<{
    description: string;
    picture: string;
    behavior: string;
    level: number;
    armorClass: number;
    hp: number;
    abilities: Record<string, number>;
    speaks: "none" | "voice" | "mind";
    talk: string;
    build: string;
    attacks: { name: string; description: string; dice: string; uses: number; leaves: string }[];
  }>({
    profile: settings.chatModel,
    signal,
    schemaName: "monster",
    maxTokens: 650,
    temperature: 0.8,
    schema: {
      type: "object",
      properties: {
        description: str,
        picture: str,
        behavior: str,
        level: int,
        armorClass: int,
        hp: int,
        abilities: { type: "object", properties: Object.fromEntries(ABILITIES.map((a) => [a, int])), required: ABILITIES },
        speaks: { type: "string", enum: ["none", "voice", "mind"] },
        talk: str,
        build: { type: "string", enum: builds.map((b) => b.word) },
        attacks: {
          type: "array",
          minItems: 1,
          maxItems: 3,
          items: { type: "object", properties: { name: str, description: str, dice: str, uses: int, leaves: { type: "string", enum: ["", ...rulesOf(world).effects.filter((e) => !e.good).map((e) => e.name)] } }, required: ["name", "description", "dice", "uses", "leaves"] },
        },
      },
      required: ["description", "picture", "behavior", "level", "armorClass", "hp", "abilities", "speaks", "talk", "build", "attacks"],
    },
    messages: [
      {
        role: "system",
        content: `You write stat blocks for monsters in a tabletop-style fantasy roleplay game. Flesh out the monster below${world ? ", fitting the world's lore" : ""}.
- description: 2-3 sentences. Start with what it looks like, then what it is and where it's found.
- ${PICTURE_RULE}
- behavior: 1-2 sentences on how it acts and fights: ambush, swarm, flee when hurt, guard its lair, toy with prey.
- A ${t.label.toLowerCase()} is usually level ${t.level.join("-")}, HP ${t.hp.join("-")}, AC ${t.ac.join("-")}, attacks around ${t.dice}.
- abilities 1-30 (10 is an average person).
- speaks: voice if it can talk aloud, even crudely; mind if it speaks straight into minds, which is rare; none for all others, such as most beasts.
- talk: how it talks, in 3 to 8 words; for one that can't, how its meaning would come across to someone who understood it ("in smells and pictures", "slow as stone, one word at a time").
- build: its body: ${builds.map((b) => `${b.word} (${b.says})`).join("; ")}.
- attacks: 1-3, each with dice like "1d6+2" for the damage it does. uses: how often in one fight; 0 for as often as it likes, which is most attacks; 1-2 only for one mighty blow, such as a dragon's breath, whose dice may then be about double. The first attack is always 0. leaves: the effect a hit leaves (a venomous bite: Poisoned; a web: Restrained), or "" for most.`,
      },
      { role: "user", content: worldBlock(world) + `## Monster\n${idea.name} (${t.label} ${idea.type}): ${idea.description}` },
    ],
  });
  const abilities = Object.fromEntries(ABILITIES.map((a) => [a, Math.min(30, Math.max(1, Math.round(r.abilities?.[a] ?? 10)))])) as Monster["abilities"];
  const attacks = (r.attacks ?? [])
    .filter((a) => a.name?.trim())
    .slice(0, 3)
    .map((a) => ({ ...attack(a.name.trim(), a.dice?.trim() && isDiceExpression(a.dice.trim()) ? a.dice.trim() : t.dice, a.description?.trim() ?? ""), ...limited(a.uses), ...leaving(a.leaves, rulesOf(world)) }));
  // Something it can always do.
  if (attacks.length && attacks.every((a) => a.uses)) attacks[0] = { ...attacks[0], uses: undefined };
  return {
    ...idea,
    description: r.description?.trim() || idea.description,
    picture: r.picture?.trim() || undefined,
    behavior: r.behavior?.trim() ?? "",
    level: clampTo(r.level ?? 0, t.level),
    armorClass: clampTo(r.armorClass ?? 0, t.ac),
    hp: clampTo(r.hp ?? 0, t.hp),
    abilities,
    speaks: r.speaks === "voice" || r.speaks === "mind",
    ...(r.speaks === "mind" && { mind: true }),
    ...(r.talk?.trim() && { talk: r.talk.trim().replace(/\.$/, "").slice(0, 120) }),
    ...(builds.some((b) => b.word === r.build) && { body: builds.find((b) => b.word === r.build)!.id }),
    ...(await writeHome(settings, { ...idea, description: r.description, behavior: r.behavior }, world, others, signal)),
    attacks: attacks.length ? attacks : [attack("Attack", t.dice)],
  };
}

/** Picture traits for a creature that has none yet, from its description. */
export async function writeMonsterPicture(settings: Settings, m: Pick<Monster, "name" | "type" | "description">, signal?: AbortSignal): Promise<string> {
  const r = await completeJSON<{ picture: string }>({
    profile: settings.chatModel,
    signal,
    schemaName: "monster_picture",
    maxTokens: 120,
    temperature: 0.6,
    schema: { type: "object", properties: { picture: str }, required: ["picture"] },
    messages: [
      { role: "system", content: `You describe fantasy creatures for a picture model.\n- ${PICTURE_RULE}` },
      { role: "user", content: `${m.name} (${m.type}): ${m.description}` },
    ],
  });
  return r.picture?.trim() ?? "";
}

// ---------------------------------------------------------------------------
// Locations
// ---------------------------------------------------------------------------

export interface LocationDraft {
  name: string;
  description: string;
  /** Under a roof or underground. */
  interior: boolean;
  /** Not open to just anyone. */
  restricted?: boolean;
  population?: Population;
  threat?: PlaceThreat;
  density?: Density;
}

/** Which of these places are under a roof or the ground, going by what is written of them. */
export async function judgeInteriors(args: { settings: Settings; places: Location[]; signal?: AbortSignal }): Promise<Map<ID, boolean>> {
  const { settings, places, signal } = args;
  const out = new Map<ID, boolean>();
  // One by one: in a list, the model mixes them up.
  const judge = async (l: Location) => {
    const res = await completeJSON<{ what: string; visitors_are: string }>({
      profile: settings.chatModel,
      signal,
      schemaName: "interior",
      maxTokens: 50,
      temperature: 0,
      schema: { type: "object", properties: { what: { type: "string", maxLength: 50 }, visitors_are: { type: "string", enum: ["under a roof", "under the sky"] } }, required: ["what", "visitors_are"] },
      messages: [
        {
          role: "system",
          content: `Say of a place in a fantasy world:
- what: what kind of place it is, in 1 to 5 words ("tavern in a ship's hull", "walled city", "market square").
- visitors_are: whether rain could fall on people who are there. "under a roof" in any building (a tavern, a library, a school, a temple, a workshop, a tower), a ship's hull, a cave, or anywhere underground. "under the sky" in a land, a forest, an island, a city or a district as a whole, a street, a market, a garden, a bridge, a gorge, or a ruin open to the weather.`,
        },
        { role: "user", content: `${l.name}. ${l.description.slice(0, 300)}` },
      ],
    });
    out.set(l.id, res.visitors_are === "under a roof" || /\b(caverna?s?|caves?|grotto|crypt|catacombs?|cellar|tunnels?)\b/i.test(l.name));
  };
  const queue = [...places];
  const worker = async () => {
    for (let l = queue.shift(); l; l = queue.shift()) await judge(l);
  };
  // Three at a time: enough to keep the model busy, and room for whoever else asks it something.
  await Promise.all([worker(), worker(), worker()]);
  return out;
}

export interface GenerateLocationsArgs {
  settings: Settings;
  world: World;
  /** The place they go inside; none for top-level places. */
  parentId?: ID;
  /** What to make, e.g. "taverns and shady shops". May be empty. */
  direction: string;
  count: number;
  /** Names to avoid: what's already listed for review. */
  avoid?: string[];
  signal?: AbortSignal;
}

/** "Generate location": new places for a world, or inside one of its places. Text only. */
export async function generateLocations(args: GenerateLocationsArgs): Promise<LocationDraft[]> {
  const { settings, world, parentId, direction, signal } = args;
  const want = Math.max(1, Math.min(10, args.count));
  const byId = new Map(world.locations.map((l) => [l.id, l]));
  // The place and everything it sits in, innermost first.
  const chain: Location[] = [];
  for (let l = parentId ? byId.get(parentId) : undefined; l && !chain.includes(l); l = l.parentId ? byId.get(l.parentId) : undefined) chain.push(l);
  const parent = chain[0];
  const siblings = world.locations.filter((l) => (parent ? l.parentId === parent.id : !l.parentId || !byId.has(l.parentId)));
  const taken = new Set([...world.locations.map((l) => l.name), ...(args.avoid ?? [])].map((x) => x.toLowerCase()));
  const where = parent
    ? `places INSIDE ${parent.name} (rooms, buildings, districts, spots someone could walk to there, at the right scale for it)`
    : "top-level places of this world (regions, cities, landmarks, wild places)";
  // What should shape them most: the place they're in, or for top-level places the world itself.
  const focus = parent
    ? `Above all, each place must belong in ${parent.name} as described: "${parent.description || parent.name}". Its look, mood and dangers come first.
The world's description and lore are background only: use them lightly and only where they fit. Don't put the world's signature motifs into every place; at most one may lean on them. Make the places differ from each other and from what's already there.`
    : `Draw on the world's lore, but make the places differ from each other and from what's already there: different terrain, purposes and moods. Don't put the world's signature motifs into every place.`;
  const out: LocationDraft[] = [];
  // Names that clash with existing places are dropped; ask again for the rest (twice at most).
  for (let attempt = 0; attempt < 2 && out.length < want && !signal?.aborted; attempt++) {
    const n = want - out.length;
    const res = await completeJSON<{ locations: LocationDraft[] }>({
      profile: settings.chatModel,
      signal,
      schemaName: "locations",
      maxTokens: 130 * n + 80,
      temperature: 0.9,
      schema: {
        type: "object",
        properties: {
          locations: {
            type: "array",
            minItems: n,
            maxItems: n,
            items: { type: "object", properties: { name: str, description: str, interior: { type: "boolean" }, population: { type: "string", enum: POPULATIONS.map((p) => p.key) }, threat: { type: "string", enum: PLACE_THREATS.map((t) => t.key) }, ...(parent && { restricted: { type: "boolean" } }) }, required: ["name", "description", "interior", "population", "threat", ...(parent ? ["restricted"] : [])] },
          },
        },
        required: ["locations"],
      },
      messages: [
        {
          role: "system",
          content: `You invent places for a fantasy roleplay world. Make ${n} distinct ${where}${direction.trim() ? ", matching the request" : ""}.
${focus}
- name: a proper place name, 1-4 words, Title Case, original to this world. Only its own name: never with the place it lies in before or after it ("Textile Quarter", not "Eastern Island - Textile Quarter"). Vary the naming: not every name "The X Y".
- description: 1-2 sentences: what it looks like and what happens there. Concrete and evocative.
- interior: true if it is under a roof or underground, where weather can't reach (a tavern, a hall, a cave); false if it is open to the sky (a region, a town, a street, a courtyard).
- population: how many people are usually about at one spot of it: ${POPULATIONS.map((p) => `${p.key} = ${p.about}`).join("; ")}.
- threat: ${THREAT_GUIDE}.${parent ? `
- restricted: true ONLY if strangers are kept out: a prison, a vault, a ruler's private rooms, a guarded store. False for anywhere people come and go (a tavern, a shop, a temple, a street, a ruin). Most places are false.` : ""}
Do not reuse these names: ${[...taken].join(", ") || "none"}.${
            overusedWords([...taken]).length ? `\nThese words are already in several names; use none of them in a new name: ${overusedWords([...taken]).join(", ")}.` : ""
          }`,
        },
        {
          role: "user",
          content:
            `## World (background): ${world.name}\n${world.description}${loreOf(world) ? `\n\n${loreOf(world).slice(0, 2000)}` : ""}\n\n` +
            (siblings.length ? `## Already there\n${siblings.map((l) => `- ${l.name}: ${l.description}`).join("\n")}\n\n` : "") +
            (chain.length ? `## Where they go\n${chain.map((l) => `${l.name}: ${l.description || "(no description)"}`).join("\n  which is inside ")}\n\n` : "") +
            `## Request\n${direction.trim() || `Any ${parent ? `places that belong in ${parent.name}` : "places that belong in this world"}.`}`,
        },
      ],
    });
    for (const l of res.locations ?? []) {
      const name = shortPlace(l.name ?? "", parent?.name);
      if (!name || taken.has(name.toLowerCase())) continue;
      taken.add(name.toLowerCase());
      out.push({ name, description: l.description?.trim() ?? "", interior: l.interior === true, ...(isPopulation(l.population) && { population: l.population }), ...(isPlaceThreat(l.threat) && { threat: l.threat }), ...(parent && l.restricted === true && { restricted: true }) });
    }
  }
  // Deep places hold more of what lives there.
  return out.slice(0, want).map((d) => {
    const place: Location = { ...d, id: "new", parentId };
    const density = usualDensity([...world.locations, place], place);
    return density ? { ...d, density } : d;
  });
}
