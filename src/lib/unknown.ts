/**
 * What the group doesn't know yet. Something found may go by a plain name
 * ("Unknown cloak") until someone recognizes it, looks it over with a good
 * roll, or works it out by using it. The engine always goes by the real thing;
 * only what is shown and what the model reads is veiled, so the story can't
 * give away what nobody in it knows. Nothing is kept per character: the tries
 * and what came of them are events in the adventure.
 */
import type { Character, Chat, Effect, EffectUse, GameEvent, ID, Item, ParticipantState, Rarity, Rules, Ware, World } from "../types";
import { fitOf } from "./body";
import { chatTime } from "./calendar";
import { charged } from "./enchant";
import { rarityOf } from "./items";
import { worldLoot } from "./loot";
import { roll } from "./dice";
import { witsKey } from "./itemactions";
import { abilityMod, deriveStates, fmtMod, isDead, type States } from "./mechanics";
import { asTheyAre, attributeName, attributeShort, effectOf, itemRules, rulesFor, rulesOf } from "./rules";
import { isMonsterCharacter } from "./monsters";
import { isPresent } from "./scene";
import { asTheyReallyAre, facesOf, strangersIn, type Faces } from "./strangers";

type Veiled = Pick<Item, "name" | "kind" | "rarity" | "veiled">;
const low = (s: string) => s.trim().toLowerCase();

// ---------------------------------------------------------------------------
// Who can tell what it is
// ---------------------------------------------------------------------------

/** The Intelligence that knows a thing of each rarity on sight; null: nobody does. */
export const SIGHT: Record<Rarity, number | null> = { common: 0, uncommon: 12, rare: 17, very_rare: 20, legendary: null, artifact: null };
export const sightOf = (world?: Pick<World, "loot">): Record<Rarity, number | null> => ({ ...SIGHT, ...worldLoot(world).sight });
/** Hours of wearing or holding something cursed between two chances to notice. */
export const curseHours = (world?: Pick<World, "loot">) => worldLoot(world).curseHours ?? 24;

export const recognizes = (wits: number, rarity: Rarity | undefined, world?: Pick<World, "loot">) => {
  const need = sightOf(world)[rarityOf(rarity).key];
  return need !== null && wits >= need;
};

/** Everyone whose knowledge the group shares, sharpest first. */
export function knowers(chat: Chat, characters: Record<ID, Character>, states: States): { c: Character; wits: number }[] {
  return chat.participants
    .filter((p) => isPresent(p) && (p.status === "group" || p.characterId === chat.playerCharacterId))
    .flatMap((p) => {
      const c = characters[p.characterId];
      return c && !isMonsterCharacter(c) && !isDead(states[c.id]) ? [{ c, wits: asTheyAre(c, states[c.id]).stats.abilities[witsKey(rulesFor(c))] ?? 10 }] : [];
    })
    .sort((a, b) => b.wits - a.wits);
}

const INSPECT: Record<Rarity, number> = { common: 10, uncommon: 12, rare: 15, very_rare: 18, legendary: 20, artifact: 22 };
/** What a look at it has to beat. Using it tells more than looking. */
export const inspectDc = (i: Pick<Item, "rarity">, using = false) => INSPECT[rarityOf(i.rarity).key] - (using ? 4 : 0);

/** Whether they already had their try at it since they last slept. */
export function triedAlready(chat: Chat, who: ID, item: string, how: "inspect" | "use"): boolean {
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const events = chat.messages[i].swipes[chat.messages[i].activeSwipe]?.events ?? [];
    for (let k = events.length - 1; k >= 0; k--) {
      const e = events[k];
      if (e.type === "time" && e.reason === "long rest") return false;
      if (e.type === "identify" && e.actorId === who && e.how === how && low(e.itemName) === low(item)) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Defects (called curses in here: hidden, and gone when lifted)
// ---------------------------------------------------------------------------

export const cursesOf = (i: Item | Ware): EffectUse[] => (itemRules(i as Item).effects ?? []).filter((u) => u.curse);
/** Something on them that won't come off. */
export const boundTo = (i: Item, rules: Rules) => !!i.equipped && (itemRules(i).effects ?? []).some((u) => u.when === "worn" && effectOf(u, rules)?.stuck);
/** The names of what's wrong with it. */
export const curseNames = (i: Item | Ware, rules: Rules) => [...new Set(cursesOf(i).flatMap((u) => effectOf(u, rules)?.name.toLowerCase() || []))].join(", ");

/** Their things with a defect they know about. */
export const knownDefects = (st?: ParticipantState) => (st?.inventory ?? []).filter((i) => !i.veiled && cursesOf(i).length);
/** Whether using it removes the defects of one thing, which has to be picked. */
export const liftsOne = (uses: EffectUse[] | undefined, rules: Rules) => (uses ?? []).some((u) => u.when === "use" && effectOf(u, rules)?.lifts && !effectOf(u, rules)?.liftsAll);
/** Which of their things that is: the one picked, or the only one there is. */
export function toLift(who: Character, st: ParticipantState | undefined, picked?: string): { item?: string; problem?: string } {
  const known = knownDefects(st);
  if (picked) return known.some((i) => low(i.name) === low(picked)) ? { item: picked } : { problem: `No defect is known on the ${picked}` };
  if (known.length === 1) return { item: known[0].name };
  return { problem: known.length ? `Pick which item: ${known.map((i) => i.name).join(", ")}` : `${who.name} carries nothing with a known defect` };
}

/** When they put it on, or got it if it only has to be carried. Undefined while it does nothing. */
export function wornSince(chat: Chat, who: ID, item: Item, world: World | undefined): number | undefined {
  const carried = !item.equipped && !fitOf(item) && (item.kind === "misc" || item.kind === "quest");
  if (!item.equipped && !carried) return undefined;
  let since: number | undefined;
  for (const [i, m] of chat.messages.entries())
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) {
      if (!((e.type === "equip" && !carried) || (e.type === "item" && carried)) || e.actorId !== who || low(e.itemName) !== low(item.name)) continue;
      const on = e.type === "equip" ? e.equipped : e.delta > 0;
      since = on ? (since ?? chatTime(chat, world, i + 1)) : undefined;
    }
  return since ?? chatTime(chat, world, 0);
}

/** Whether being stuck is all there is to it. */
const onlyStuck = (e: Effect) => !!e.stuck && !(e.bars?.length || e.armor || e.hit || e.damage || e.helps?.amount || e.held || Object.values(e.abilities ?? {}).some(Boolean));
/** How many finds with a defect, in a hundred, won't come off either. */
const CLINGS = 35;
export const CURSE_CHANCE = 5;

/** Something found, as it lies there: nobody knows yet what it is, and now and then there's something wrong with it. */
export function asLeft(items: Ware[], world: Pick<World, "loot" | "rules" | "crafting"> | undefined, /** They had it on them all along: nothing more is made of it. */ had = false): Ware[] {
  const rules = rulesOf(world as World | undefined);
  const chance = worldLoot(world).curses ?? CURSE_CHANCE;
  return (had ? items : charged(items, world)).map((w) => {
    if (w.kind === "quest") return w;
    const rank = ["rare", "very_rare", "legendary", "artifact"].indexOf(rarityOf(w.rarity).key);
    let effects: EffectUse[] | undefined;
    const wrong = (rules.defects ?? []).filter((e) => !onlyStuck(e));
    if (rank >= 0 && wrong.length && !cursesOf(w).length && (w.kind === "weapon" || fitOf(w as Item)) && Math.random() * 100 < chance) {
      const has = (e: Effect): EffectUse => ({ effect: e.id, when: "worn", curse: true });
      const stuck = rules.defects!.find(onlyStuck);
      // (What it does by its catalog record stays.)
      effects = [...(itemRules(w as Item).effects ?? []), has(wrong[Math.floor(Math.random() * wrong.length)])];
      if (stuck && Math.random() * 100 < CLINGS) effects.push(has(stuck));
    }
    if (rarityOf(w.rarity).key === "common" && !cursesOf(w).length) return w;
    return { ...w, ...(effects && { effects }), veiled: "all" as const };
  });
}

// ---------------------------------------------------------------------------
// The veil
// ---------------------------------------------------------------------------

/** Plain words for things, said of something nobody knows. The last one in a name counts: "Moonshadow Blade" is a blade. */
const PLAIN =
  /^(sword|longsword|shortsword|greatsword|blade|dagger|knife|dirk|rapier|sabre|saber|scimitar|axe|hatchet|mace|hammer|warhammer|flail|club|spear|lance|halberd|glaive|trident|polearm|bow|longbow|shortbow|crossbow|sling|staff|stave|wand|rod|scepter|sceptre|orb|focus|whip|gun|pistol|rifle|shotgun|blaster|carbine|launcher|baton|gauntlets?|cloak|cape|mantle|shawl|scarf|veil|coif|beret|bonnet|cowl|collar|stockings|trousers|pants|skirt|blouse|corset|bodysuit|coat|jacket|robes?|dress|gown|tunic|vest|shirt|armou?r|mail|breastplate|cuirass|suit|shield|buckler|helm|helmet|hat|hood|cap|crown|circlet|tiara|mask|goggles|visor|gloves?|bracers?|vambraces?|greaves|boots|shoes|sandals|slippers|belt|sash|ring|necklace|amulet|pendant|locket|medallion|talisman|charm|brooch|bracelet|earrings?|potion|elixir|tonic|draught|philter|vial|flask|bottle|salve|balm|ointment|powder|dust|poison|oil|serum|injector|syringe|pill|scroll|book|tome|grimoire|map|letter|key|gem|stone|crystal|jewel|pearl|shard|coin|statuette|figurine|idol|mirror|lantern|lamp|candle|bell|horn|flute|lute|harp|drum|box|bag|pouch|feather|bone|skull|claw|fang|scale|hide|pelt|horns|egg|seed|flower|herb|root|mushroom|chip|device|module|implant|tool|compass|watch|clock|dice|cards|rope|chain|quiver|arrows?|bolts?)$/i;
const plainWord = (i: Pick<Item, "name" | "kind">): string => {
  // "Cloak of Whispers", "Ring from the Deep": what it is comes before that.
  const head = i.name.split(/\s+(?:of|from|for|with|to)\s+/i)[0];
  const word = [...(head.match(/[\p{L}]+/gu) ?? [])].reverse().find((w) => PLAIN.test(w)) ?? (i.name.match(/[\p{L}]+/gu) ?? []).find((w) => PLAIN.test(w));
  return word?.toLowerCase() ?? (i.kind === "weapon" ? "weapon" : i.kind === "armor" ? "garment" : "item");
};

export interface Veil {
  /** Whether anything is unknown at all. */
  any: boolean;
  /** Whether nobody knows what goes by this name. */
  hides: (name: string) => boolean;
  /** Real names, and what is said of the things, taken out of a text. */
  hide: (text: string) => string;
  /** The real name behind "Unknown cloak"; anything else as it is. */
  real: (name: string) => string;
  /** A text as the engine reads it: with the real names. */
  told: (text: string) => string;
  /** The people and creatures alone. */
  faces: Faces;
  /** A text for someone who knows everybody here by name. */
  among: (text: string) => string;
  /** An item as it may be shown. Goes on being found by its real name, so keep that at hand. */
  item: <T extends Partial<Item>>(i: T) => T;
}

/** What a curse does stays out of sight until it's found out. */
const noCurse = <T extends Partial<Item>>(i: T): T => {
  if (!i.veiled || !i.name) return i;
  const all = itemRules(i as unknown as Item).effects;
  return all?.some((u) => u.curse) ? { ...i, effects: all.filter((u) => !u.curse) } : i;
};
const NONE: Faces = { any: false, hide: (t) => t, seen: (t) => t, real: (n) => n, told: (t) => t, meant: (t) => t };
export const CLEAR: Veil = { any: false, faces: NONE, among: (t) => t, hides: () => false, hide: (t) => t, real: (n) => n, told: (t) => t, item: noCurse };

const safe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const longest = (list: string[]) => [...new Set(list)].sort((a, b) => b.length - a.length);
const anyOf = (list: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${longest(list).map(safe).join("|")})(?![\\p{L}\\p{N}])`, "giu");

const kept = new WeakMap<Chat, { characters: unknown; world: unknown; veil: Veil }>();

/** What the group doesn't know at this point of an adventure. */
export function veilOf(chat: Chat | undefined, characters: Record<ID, Character>, world: World | undefined): Veil {
  if (!chat) return CLEAR;
  characters = asTheyReallyAre(characters);
  const hit = kept.get(chat);
  if (hit && hit.characters === characters && hit.world === world) return hit.veil;
  const items = lift(chat, characters, world);
  const faces = facesOf(strangersIn(chat, characters, world), characters, chat);
  const veil: Veil = faces.any
    ? { ...items, any: true, faces, among: (t) => items.hide(faces.told(t)), hide: (t) => faces.hide(items.hide(t)), real: (n) => faces.real(items.real(n)), told: (t) => faces.meant(items.told(t)) }
    : items === CLEAR ? CLEAR : { ...items, among: items.hide };
  kept.set(chat, { characters, world, veil });
  return veil;
}

function lift(chat: Chat, characters: Record<ID, Character>, world: World | undefined): Veil {
  const seen = new Map<string, Veiled & { about: string[] }>();
  const known = new Set<string>();
  const see = (name: string, i: Partial<Item> | undefined) => {
    if (i?.veiled !== "all") known.add(low(name));
    else if (!seen.has(low(name))) seen.set(low(name), { name, kind: i.kind ?? "misc", rarity: i.rarity, veiled: "all", about: [i.effect, i.description].flatMap((t) => (t?.trim() ? [t.trim()] : [])) });
  };
  for (const m of chat.messages)
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) {
      if (e.type === "item" && e.delta > 0 && e.item) see(e.itemName, e.item);
      // (What goes out of a hold says nothing about it.)
      else if (e.type === "thing" && e.change === "hold") for (const w of e.items) w.quantity > 0 && see(w.name, w);
      else if ((e.type === "shop" && e.change === "open") || e.type === "pocket") for (const w of e.wares ?? []) known.add(low(w.name));
      else if (e.type === "identify" && e.won) known.add(low(e.itemName));
    }
  if (!seen.size) return CLEAR;
  // What a quest speaks of by name is no secret.
  const asked = JSON.stringify(chat.messages.flatMap((m) => (m.swipes[m.activeSwipe]?.events ?? []).filter((e) => e.type === "quest"))).toLowerCase();
  for (const key of seen.keys()) if (asked.includes(key)) known.add(key);
  for (const p of chat.participants) if (!p.monster) for (const i of characters[p.characterId]?.inventory ?? []) known.add(low(i.name));
  // Numbered as they turned up, known by now or not, so a name never moves to another thing.
  const names = new Map<string, string>();
  const count = new Map<string, number>();
  for (const [key, i] of seen) {
    const word = plainWord(i);
    const n = (count.get(word) ?? 0) + 1;
    count.set(word, n);
    names.set(key, `Unknown ${word}${n > 1 ? ` ${n}` : ""}`);
  }
  const wits = knowers(chat, characters, deriveStates(chat, characters))[0]?.wits ?? 0;
  const hidden = [...seen].filter(([key, i]) => !known.has(key) && !recognizes(wits, i.rarity, world));
  if (!hidden.length) return CLEAR;

  const labels = new Map(hidden.map(([key]) => [key, names.get(key)!]));
  const reals = new Map(hidden.map(([key, i]) => [low(names.get(key)!), i.name]));
  const nameRe = anyOf(hidden.map(([, i]) => i.name));
  const labelRe = anyOf([...reals.keys()]);
  // What's said of them goes whole, and sentence by sentence where only a part was used.
  const said = longest(hidden.flatMap(([, i]) => i.about.flatMap((t) => [t, ...t.split(/(?<=[.!?;])\s+/)])).filter((t) => t.length >= 12));
  const hides = (name: string) => labels.has(low(name));
  return {
    any: true,
    faces: NONE,
    among: (t) => t,
    hides,
    hide: (text) => {
      let out = text;
      for (const t of said) if (out.includes(t)) out = out.split(t).join("nobody knows what it does");
      return out.replace(nameRe, (n) => labels.get(low(n)) ?? n);
    },
    real: (name) => reals.get(low(name).replace(/^(the|an?|their|his|her|my|your)\s+/, "")) ?? name,
    told: (text) => text.replace(labelRe, (n) => reals.get(low(n)) ?? n),
    item: (i) => (i.name && hides(i.name) ? { ...i, name: labels.get(low(i.name))!, description: "", effect: undefined, dice: undefined, value: undefined, bars: undefined, effects: undefined, tags: undefined, teaches: undefined, catalogId: undefined } : noCurse(i)),
  };
}

/** What a thing went by before anyone knew it, as far as its first turning up tells. */
const veilName = (chat: Chat, name: string): string | undefined => {
  const count = new Map<string, number>();
  const seen = new Set<string>();
  for (const m of chat.messages)
    for (const e of m.swipes[m.activeSwipe]?.events ?? [])
      for (const w of e.type === "item" && e.delta > 0 && e.item ? [{ ...e.item, name: e.itemName }] : e.type === "thing" && e.change === "hold" ? e.items.filter((x) => x.quantity > 0) : []) {
        if (w.veiled !== "all" || seen.has(low(w.name))) continue;
        seen.add(low(w.name));
        const word = plainWord({ name: w.name, kind: w.kind ?? "misc" });
        const n = (count.get(word) ?? 0) + 1;
        count.set(word, n);
        if (low(w.name) === low(name)) return `Unknown ${word}${n > 1 ? ` ${n}` : ""}`;
      }
};

const read = new WeakMap<Chat, { veil: Veil; out: Chat }>();
/** The story as the engine reads it, with the real names in it: for matching words to things, never for showing or saving. */
export function toldPlainly(chat: Chat, veil: Veil): Chat {
  if (!veil.any) return chat;
  const hit = read.get(chat);
  if (hit?.veil === veil) return hit.out;
  const out = {
    ...chat,
    messages: chat.messages.map((m) => {
      const s = m.swipes[m.activeSwipe];
      const content = s && veil.told(s.content);
      return !s || content === s.content ? m : { ...m, swipes: m.swipes.map((x) => (x === s ? { ...s, content: content! } : x)) };
    }),
  };
  read.set(chat, { veil, out });
  return out;
}

/** The attribute that looks things over, by this world's name for it. */
export const witsName = (c: Character) => attributeName(witsKey(rulesFor(c)), rulesFor(c));

/** Days they have worn it without noticing anything. */
function missed(chat: Chat, who: ID, item: Item): number {
  let n = 0;
  for (const m of chat.messages)
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) {
      if (!("itemName" in e) || !("actorId" in e) || e.actorId !== who || low(e.itemName) !== low(item.name)) continue;
      if (e.type === "identify" && e.how === "held" && !e.won) n++;
      // Taken off, the days start over.
      else if ((e.type === "equip" && !e.equipped) || (e.type === "item" && e.delta < 0 && !fitOf(item))) n = 0;
    }
  return n;
}

/** What the group notices by itself as time goes on: what someone among them knows, and what is wrong with something they wear. */
export function notices(chat: Chat, characters: Record<ID, Character>, states: States, world: World | undefined, now: number): GameEvent[] {
  const out: GameEvent[] = [];
  const held = chat.participants.filter((p) => isPresent(p) && (p.status === "group" || p.characterId === chat.playerCharacterId)).flatMap((p) => (states[p.characterId]?.inventory ?? []).filter((i) => i.veiled).map((i) => ({ who: p.characterId, i })));
  if (!held.length) return out;
  const wise = knowers(chat, characters, states)[0];
  const veil = veilOf(chat, characters, world);
  for (const { who, i } of held) {
    if (i.veiled === "all" && wise && (recognizes(wise.wits, i.rarity, world) || !veil.hides(i.name)) && !out.some((e) => e.type === "identify" && low(e.itemName) === low(i.name)))
      out.push({ type: "identify", actorId: wise.c.id, itemName: i.name, how: "sight", won: true, as: veilName(chat, i.name) });
    if (!cursesOf(i).some((u) => u.when === "worn")) continue;
    const since = wornSince(chat, who, i, world);
    const c = characters[who];
    if (since === undefined || !c) continue;
    // One roll for each day of it. A miss is kept but never told: it would give the curse away.
    let days = Math.floor((now - since) / (curseHours(world) * 60)) - missed(chat, who, i);
    const mod = abilityMod(asTheyAre(c, states[who]).stats.abilities[witsKey(rulesFor(c))] ?? 10);
    const dc = inspectDc(i, true);
    let r: ReturnType<typeof roll> | undefined;
    for (; days > 0; days--) {
      r = roll(`1d20${mod ? fmtMod(mod) : ""}`);
      if (r.total >= dc) break;
      out.push({ type: "identify", actorId: who, itemName: i.name, how: "held", won: false });
    }
    if (days <= 0 || !r) continue;
    out.push({ type: "roll", actorId: who, label: `Notice something about the ${veil.item(i).name} (${attributeShort(witsKey(rulesFor(c)), rulesFor(c))}) vs DC ${dc}: success`, expression: r.expression, rolls: r.rolls, modifier: r.modifier, total: r.total });
    out.push({ type: "identify", actorId: who, itemName: i.name, how: "held", won: true, curse: curseNames(i, rulesOf(world)), ...(veil.hides(i.name) && { as: veil.item(i).name }) });
  }
  return out;
}
