/**
 * The game lending a hand. It knows what the group set out with, sees what it
 * lacks by now, and now and then lets that turn up: in what they look into,
 * where they arrive, and in how many come at them where they're outmatched.
 * How often is a chance, rolled anew each time; nobody is told that it was help.
 */
import type { BarChange, CatalogItem, Character, Chat, Difficulty, GameEvent, ID, Item, ItemKind, Location, Monster, Quest, QuestEvent, RecipePart, Rules, Thing, Ware, World } from "../types";
import { worksAs } from "./alike";
import { isInterior } from "./climate";
import { newId } from "./defaults";
import { averageDice } from "./dice";
import { difficultyOf, shiftedThreat } from "./difficulty";
import { canBeAt, gatheringOf, gathersAt, spotOf, thingOfSpot, toolFor } from "./gathering";
import { copyFields, rarityOf } from "./items";
import { missing, toRepair } from "./itembars";
import { containerTable, fits, typeOf, worldLoot } from "./loot";
import { barMax, barMin, HP, healDice, healsHp, isDead, otherBars, resourceDefs, type ResolveContext, type States } from "./mechanics";
import { ofDesire } from "./minors";
import { isMonsterCharacter, threatOf } from "./monsters";
import { gather, packsOf, repairPart, craftingOf, stationOf, stationsFor, stationsToRepair, suits } from "./recipes";
import { effectOf, itemRules, rulesOf, tagsFrom } from "./rules";
import { chatPlaces, isPresent, worldCast } from "./scene";
import { kindsOf, threatAt } from "./spawns";
import { deriveThings, FROM_LEVEL, groundOf, thingsAt } from "./things";
import { arrivalOf, SHORT_WHILE } from "./visits";

type Context = Pick<ResolveContext, "chat" | "characters" | "states" | "world" | "catalog">;

/** How far a bar has to be off where it started, as a share of all of it. */
export const OFF = 0.5;
/** What an item has to do for a bar to count as something for it, as a share of the bar: a nibble of food is no potion. */
export const COUNTS = 0.1;
/** How much has to be worn off what they wear and hold. */
export const WORN = 0.5;
/** What's left of the chance of an ambush when the game helps against it. */
export const EASED = 0.5;

/** Whether the game helps this time. */
export const assists = (d: Pick<Difficulty, "assist">, random = Math.random) => random() * 100 < d.assist;

const groupOf = ({ chat, characters, states }: Pick<Context, "chat" | "characters" | "states">): Character[] =>
  chat.participants
    .filter((p) => !p.monster && (p.characterId === chat.playerCharacterId || p.status === "group"))
    .flatMap((p) => (characters[p.characterId] && states[p.characterId] && !isDead(states[p.characterId]) ? [characters[p.characterId]] : []));

// ---------------------------------------------------------------------------
// What they lack
// ---------------------------------------------------------------------------

export interface Needs {
  /** Bars that are low for more of the group than there are things for it: who, which way it has to go, and how many things are missing, at the least and at the most. */
  bars: { who: ID[]; key: string; up: boolean; off: number; /** The same in points. */ points: number; short: [number, number]; /** What an item has to do to count. */ counts: number }[];
  /** Nothing to fight with, nothing to wear: the kinds of it they set out with. */
  gear: { who: ID; kind: Extract<ItemKind, "weapon" | "armor">; types: string[] }[];
  /** Worn and held things near the end, and what of the materials to mend them is still missing. */
  worn: { item: Item; part: RecipePart; short: number }[];
}

const mean = (amount: string) => {
  const plain = amount.trim().replace(/^[-+]/, "");
  return (amount.trim().startsWith("-") ? -1 : 1) * (/^\d+$/.test(plain) ? Number(plain) : averageDice(plain));
};
/** How many times over what an effect brings each round or hour is counted. */
const AGAIN = 3;

/** What using an item does to one of someone's bars, on average: by its rules, the effects it brings, its kind ("food") or its words. */
export function moves(i: Item | CatalogItem, c: Character, key: string, rules: Rules): number {
  const item = ("worldIds" in i ? { ...copyFields(i), bars: i.bars, effects: i.effects, tags: i.tags, id: i.id, quantity: 1 } : i) as Item;
  if (item.kind !== "consumable" && item.kind !== "misc") return 0;
  const does = itemRules(item);
  if (does.effects?.some((u) => u.curse)) return 0;
  const sum = (bars: BarChange[] | undefined) => (bars ?? []).filter((b) => b.key === key).reduce((n, b) => n + mean(b.amount), 0);
  const brought = (does.effects ?? []).reduce((n, u) => { const e = u.when === "use" && !u.only ? effectOf(u, rules) : undefined; return n + sum(e?.bars) * (e?.every ? AGAIN : 1); }, 0);
  const tags = does.tags ?? tagsFrom(item.name, item.kind, rules);
  const fed = does.bars?.some((b) => b.key === key) ? 0 : (resourceDefs(c).find((r) => r.key === key)?.tags ?? []).filter((t) => tags?.some((x) => x.trim().toLowerCase() === t.tag.trim().toLowerCase())).reduce((n, t) => n + mean(t.amount), 0);
  const told = does.bars ? 0 : key === HP ? (healsHp(item, c) ? averageDice(healDice(item)!) : 0) : (otherBars(item, c).find((b) => b.key === key)?.amount ?? 0);
  return sum(does.bars) + brought + fed + told;
}

/** What may turn up for a group of this level. */
const findable = (ctx: Context) => { const level = groupLevel(ctx); return (ctx.catalog ?? []).filter((i) => i.kind !== "quest" && !i.bears && !i.creature && level >= FROM_LEVEL[rarityOf(i.rarity).key]); };
const usable = (i: Item) => i.quantity > 0 && !i.out;
const strikes = (c: Character) => c.spells.some((s) => s.dice && (s.effect ?? "damage") === "damage");

/** What lies about for the taking, here and next door: left where it is, it would still bring more of the same. */
function lyingNear({ chat, world }: Context): Ware[] {
  const places = chatPlaces(chat, world);
  const here = places.find((l) => l.id === chat.currentLocationId);
  if (!here) return [];
  const near = places.filter((l) => l.id === here.id || l.parentId === here.id || (!!here.parentId && (l.id === here.parentId || l.parentId === here.parentId)));
  const scene = deriveThings(chat, world);
  const boxes = near.flatMap((l) => thingsAt(scene, l.id)).filter((t) => t.filled && (t.open || !t.thing.contents));
  return [...near.map((l) => groundOf(l.id)), ...boxes.map((t) => t.thing.id)].flatMap((id) => scene.holds[id]?.items ?? []).filter((i) => i.quantity > 0);
}

/** What the group is short of, against what it set out with. What's in a pack already isn't missing, nor what was found and left lying (`there`: right now). */
export function needsOf(ctx: Context, there: Ware[] = []): Needs {
  const rules = rulesOf(ctx.world);
  const catalog = ctx.catalog ?? [];
  const group = groupOf(ctx);
  const packs = packsOf(ctx.chat, ctx.chat.playerCharacterId ?? group[0]?.id ?? "", ctx.states);
  const lying = [...there, ...lyingNear(ctx)].map((w) => ({ ...w, id: "" }) as Item);
  const all = [...group.flatMap((c) => ctx.states[c.id].inventory.filter(usable)), ...lying].filter((i) => i.veiled !== "all");
  const found = findable(ctx);
  const low = new Map<string, { c: Character; off: number; span: number }[]>();
  const out: Needs = { bars: [], gear: [], worn: [] };
  for (const c of group) {
    const st = ctx.states[c.id];
    for (const r of resourceDefs(c)) {
      // That one is nobody's business but theirs.
      if (ofDesire({ name: r.name })) continue;
      const [bottom, high] = [barMin(r), barMax(r, st)];
      const from = r.start === undefined || r.start >= r.max ? high : Math.max(bottom, r.start);
      const off = high > bottom ? (from - (st.resources[r.key] ?? from)) / (high - bottom) : 0;
      if (Math.abs(off) < OFF) continue;
      const way = `${off > 0 ? "+" : "-"}${r.key}`;
      low.set(way, [...(low.get(way) ?? []), { c, off: Math.abs(off), span: high - bottom }]);
    }
    for (const kind of ["weapon", "armor"] as const) {
      if (st.inventory.some((i) => i.kind === kind && usable(i))) continue;
      const had = c.inventory.filter((i) => i.kind === kind);
      // One lies there already.
      if (lying.filter((i) => i.kind === kind).length > out.gear.filter((g) => g.kind === kind).length) continue;
      if (had.length || (kind === "weapon" && c.id === ctx.chat.playerCharacterId && !strikes(c))) out.gear.push({ who: c.id, kind, types: had.flatMap((i) => typeOf(i, rules) ?? []) });
    }
    for (const item of st.inventory) {
      if ((item.kind !== "weapon" && item.kind !== "armor") || !(item.equipped || item.out) || !toRepair(item, rules).length || missing(item, rules) < WORN) continue;
      const part = repairPart(item, ctx.world, catalog);
      const [line] = gather([part], [...packs, { who: "", items: lying }], catalog).lines;
      out.worn.push({ item, part, short: Math.max(0, line.need - line.have) });
    }
  }
  for (const [way, those] of low) {
    const [up, key] = [way.startsWith("+"), way.slice(1)];
    const worst = those.reduce((a, b) => (b.off > a.off ? b : a));
    const does = (i: Item | CatalogItem) => moves(i, worst.c, key, rules) * (up ? 1 : -1);
    // Where nothing better is to be had, a nibble has to do.
    const counts = Math.min(worst.span * COUNTS, Math.max(0, ...found.map(does)));
    if (counts <= 0) continue;
    const have = all.reduce((n, i) => n + (does(i) >= counts ? i.quantity : 0), 0);
    // One for each of those who are low; at the most, one for everybody who has that bar.
    const everybody = group.filter((c) => resourceDefs(c).some((r) => r.key === key)).length;
    if (those.length > have) out.bars.push({ who: those.map((x) => x.c.id), key, up, off: worst.off, points: worst.off * worst.span, short: [those.length - have, everybody - have], counts });
  }
  return out;
}

// ---------------------------------------------------------------------------
// What turns up
// ---------------------------------------------------------------------------

const between = ([from, to]: [number, number], random: () => number) => from + Math.floor(random() * (to - from + 1));
function pick<T>(list: { x: T; w: number }[], random: () => number): T | undefined {
  let r = random() * list.reduce((n, p) => n + p.w, 0);
  return (list.find((p) => (r -= p.w) < 0) ?? list[list.length - 1])?.x;
}

/**
 * One thing they could do with, for a place where something is found. Nothing
 * when the dice say no, or when they lack nothing (see `needsOf`). `box`: what it lies in, whose usual contents come first.
 */
export function helpFound(ctx: Context, there: Ware[], box?: Pick<Thing, "name" | "lock">, random = Math.random): Ware | undefined {
  const rules = rulesOf(ctx.world);
  const level = difficultyOf(ctx.chat, rules);
  if (level.loot <= 0 || !assists(level, random)) return undefined;
  const needs = needsOf(ctx, there);
  const all = ctx.catalog ?? [];
  const catalog = findable(ctx);
  const wants: { w: number; count: number; /** How well it will do; 0: not at all. */ will: (i: CatalogItem) => number }[] = [
    ...needs.bars.map((b) => ({ w: b.off * (b.key === HP ? 2 : 1), count: between(b.short, random), will: (i: CatalogItem) => { const n = moves(i, ctx.characters[b.who[0]], b.key, rules) * (b.up ? 1 : -1); return n >= b.counts ? Math.min(1, (2 * n) / b.points) : 0; } })),
    ...needs.gear.map((g) => ({ w: g.kind === "weapon" ? 1.5 : 0.7, count: 1, will: (i: CatalogItem) => (i.kind !== g.kind ? 0 : g.types.includes(typeOf(i, rules) ?? "") ? 1 : 0.25) })),
    ...needs.worn.filter((x) => x.short > 0).map((x) => ({ w: 0.7, count: Math.min(3, x.short), will: (i: CatalogItem) => Number(suits(x.part, i, all)) })),
  ];
  const table = box && containerTable(box, worldLoot(ctx.world).tables);
  const can = wants.flatMap((want) => {
    const pool = catalog.filter((i) => want.will(i) > 0);
    if (!pool.length) return [];
    // What such a thing usually holds, as long as that has anything of use.
    const usual = table ? pool.filter((i) => fits(i, table, rules)) : pool;
    return [{ x: { ...want, pool: usual.length ? usual : pool }, w: want.w }];
  });
  const want = pick(can, random);
  const one = want && pick(want.pool.map((i) => ({ x: i, w: rarityOf(i.rarity).weight * want.will(i) })), random);
  return one && { ...copyFields(one), quantity: want.count };
}

/** Places a workstation could have been left in: under the sky, or where nobody keeps house. */
const WILD = ["caves", "ruins", "crypts", "dungeons", "sewers"];

/** What they come across on arrival when their gear wears out: somewhere to get what mends it, and somewhere to do it. */
export function helpAt(ctx: Context, place: Location, random = Math.random): Thing[] {
  const world = ctx.world;
  const me = ctx.chat.playerCharacterId;
  if (!world || !me || place.between?.spot) return [];
  const { worn } = needsOf(ctx);
  if (!worn.length) return [];
  const rules = rulesOf(world);
  const level = difficultyOf(ctx.chat, rules);
  const catalog = ctx.catalog ?? [];
  const places = chatPlaces(ctx.chat, world);
  const here = thingsAt(deriveThings(ctx.chat, world), place.id).filter((t) => !t.broken).map((t) => t.thing);
  const out: Thing[] = [];
  const g = gatheringOf(world);
  const parts = worn.filter((w) => w.short > 0).map((w) => w.part);
  if (parts.length && gathersAt(world, places, place) && assists(level, random)) {
    const packs = packsOf(ctx.chat, me, ctx.states);
    const of = g.spots.flatMap((spot) => {
      const type = g.types.find((t) => t.key === spot.type);
      if (!type || type.often <= 0 || !spot.name.trim() || !canBeAt(spot, type, places, place)) return [];
      // No use in a vein to those who can't work it.
      const bare = type.tools.length > 0 && !toolFor(type, packs, rules);
      const chance = Math.max(0, ...spot.gives.filter((x) => !bare || x.hand).map((x) => { const i = catalog.find((c) => c.id === x.itemId); return i && parts.some((p) => suits(p, i, catalog)) ? x.chance : 0; }));
      return chance > 0 ? [{ x: { spot, type }, w: chance }] : [];
    });
    const found = of.some(({ x }) => here.some((t) => spotOf(t, g)?.spot.id === x.spot.id)) ? undefined : pick(of, random);
    if (found) out.push(thingOfSpot(found.spot, found.type));
  }
  const crafting = craftingOf(world);
  const open = !isInterior(places, place.id) || [...kindsOf(places, place)].some((k) => WILD.includes(k));
  const fit = [...new Set(worn.flatMap((w) => stationsToRepair(w.item, crafting)))].filter((s) => open || stationsFor(place, crafting).includes(s));
  const has = worn.some((w) => here.some((t) => stationsToRepair(w.item, crafting).some((s) => s.key === stationOf(t, crafting)?.key)));
  if (fit.length && !has && assists(level, random)) {
    const s = fit[Math.floor(random() * fit.length)];
    out.push({ id: newId(), name: `Old ${s.name}`, text: "Left behind by someone, and still of use", station: s.key, durability: 7 });
  }
  return out;
}

/** The same for the place they just came to, once: nothing for those who only step out and in again. */
export function helpOnArrival(ctx: Context): GameEvent[] {
  const { chat, world } = ctx;
  const came = arrivalOf(chat, world);
  if (!came || (came.away !== undefined && came.away <= SHORT_WHILE) || chat.messages.length - came.at > 3) return [];
  if (chat.messages.slice(came.at).some((m) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "assist"))) return [];
  const place = chatPlaces(chat, world).find((l) => l.id === chat.currentLocationId);
  if (!place || place.between?.spot) return [];
  const things = helpAt(ctx, place);
  return [{ type: "assist", placeId: place.id }, ...(things.length ? [{ type: "thing" as const, change: "add" as const, placeId: place.id, things, still: true }] : [])];
}

// ---------------------------------------------------------------------------
// Outmatched
// ---------------------------------------------------------------------------

/** The group's level, on the whole. */
export function groupLevel(ctx: Pick<Context, "chat" | "characters" | "states">): number {
  const levels = groupOf(ctx).map((c) => ctx.states[c.id].level ?? c.stats.level ?? 1);
  return levels.length ? Math.max(1, Math.round(levels.reduce((n, l) => n + l, 0) / levels.length)) : 1;
}

/** How many come, where the group isn't up to what the place is known for (or to them, where nobody has said): half of them, when the game helps. */
export function eased(ctx: Context, sheet: Monster, count: number, random = Math.random): number {
  if (count < 2 || sheet.threat === "harmless") return count;
  const level = difficultyOf(ctx.chat, rulesOf(ctx.world));
  const there = threatAt(chatPlaces(ctx.chat, ctx.world), ctx.chat.currentLocationId);
  const worst = there && shiftedThreat(there, level);
  const threat = !worst || worst === "none" || worst === "harmless" ? sheet.threat : worst;
  return groupLevel(ctx) < threatOf(threat).level[0] && assists(level, random) ? Math.ceil(count / 2) : count;
}

// ---------------------------------------------------------------------------
// Quests whose giver is dead
// ---------------------------------------------------------------------------

/** Who takes over what someone asked: of the same place, or near it, or the same trade. Undefined: nobody is close enough. */
export function heirOf(chat: Chat, characters: Record<ID, Character>, states: States, world: World, dead: Character): Character | undefined {
  const places = chatPlaces(chat, world);
  const homes = (c: Character) => c.homes?.find((h) => h.worldId === world.id)?.locationIds ?? [];
  const around = (ids: ID[]) => new Set(ids.flatMap((id) => places.find((l) => l.id === id)?.parentId ?? []));
  const theirs = [...new Set([...homes(dead), ...(chat.whereabouts?.[dead.id] ? [chat.whereabouts[dead.id]!] : chat.participants.some((p) => p.characterId === dead.id && isPresent(p)) && chat.currentLocationId ? [chat.currentLocationId] : [])])];
  const near = around(theirs);
  const group = new Set(chat.participants.filter((p) => p.status === "group").map((p) => p.characterId));
  const met = chat.participants.filter((p) => !p.monster).flatMap((p) => characters[p.characterId] ?? []);
  const trade = (c: Character) => [c.stats.className, ...(c.tags ?? [])].filter((t): t is string => !!t?.trim());
  let best: { c: Character; n: number } | undefined;
  for (const c of new Set([...met, ...worldCast(characters, world.id)])) {
    if (c.id === dead.id || c.id === chat.playerCharacterId || group.has(c.id) || isMonsterCharacter(c) || isDead(states[c.id])) continue;
    const at = [...homes(c), ...(chat.whereabouts?.[c.id] ? [chat.whereabouts[c.id]!] : [])];
    const here = chat.participants.some((p) => p.characterId === c.id && isPresent(p));
    const same = at.some((id) => theirs.includes(id));
    const next = at.some((id) => near.has(id) || theirs.includes(places.find((l) => l.id === id)?.parentId ?? "")) || [...around(at)].some((id) => near.has(id));
    const n = (same ? 4 : next ? 2 : 0) + (trade(dead).some((t) => worksAs(c, `the ${t}`)) ? 2 : 0) + (here ? 1 : 0);
    if (n >= 2 && (!best || n > best.n)) best = { c, n };
  }
  return best?.c;
}

/** The quests of the dead go to someone else, heard of already or not. Nothing where the game never helps. */
export function passedOn(chat: Chat, characters: Record<ID, Character>, states: States, world: World | undefined, quests: { quest: Quest; known: boolean }[]): QuestEvent[] {
  if (!world || difficultyOf(chat, rulesOf(world) as Rules).assist <= 0) return [];
  const heirs = new Map<ID, Character | undefined>();
  return quests.flatMap(({ quest, known }): QuestEvent[] => {
    const dead = quest.giverId && quest.giverId !== chat.playerCharacterId ? characters[quest.giverId] : undefined;
    if (!dead || !isDead(states[dead.id])) return [];
    if (!heirs.has(dead.id)) heirs.set(dead.id, heirOf(chat, characters, states, world, dead));
    const to = heirs.get(dead.id);
    return to ? [{ type: "quest", change: "giver", questId: quest.id, title: quest.title, characterId: to.id, name: to.name, labels: [], late: { id: dead.id, name: dead.name, ...(known && { known }) } }] : [];
  });
}
