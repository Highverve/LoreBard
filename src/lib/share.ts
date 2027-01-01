/**
 * What the player's companions take of the loot, once the player has had their
 * pick: gear that beats their own and suits them, a healing potion if they
 * have none, and an even share of the coins. Plain code: no model is asked, and no dice are rolled.
 */
import type { Character, Chat, ID, Item, ParticipantState, Ware, World } from "../types";
import { averageDice } from "./dice";
import { fitOf, inTheWay, placeFor } from "./body";
import { settled } from "./itembars";
import { rarityOf, RARITIES } from "./items";
import { RESOURCE } from "./loot";
import { HP, abilityMod, asMeant, barMax, deriveStates, healsHp, isDead, isDown, reach, resourceDef, type Action, type States } from "./mechanics";
import { costsOf, effectOf, itemRules, rulesFor } from "./rules";
import { isPresent } from "./scene";
import { bodyIn, bodyOf, bodiesAt, deriveThings, groundOf, isGround, thingsAt } from "./things";
import { boundTo, cursesOf } from "./unknown";
import { rankBonus, wield } from "./weapons";

type Ctx = { chat: Chat; characters: Record<ID, Character>; world: World | undefined };
export interface Pick {
  who: Character;
  item: string;
  /** Put on or taken in hand right away. */
  wear: boolean;
  slot?: string;
}

/** Nobody goes home with half the chest. */
const EACH = 2;
/** The player is still at it. */
const TAKING = /\b(tak(e|es|ing)|took|grab\w*|pick(s|ed|ing)? up|pocket\w*|loot\w*|collect\w*|gather\w*|search\w*|rummag\w*)\b/i;

const eventsOf = (m: Chat["messages"][number]) => m.swipes[m.activeSwipe]?.events ?? [];
const low = (s: string) => s.trim().toLowerCase();

/** What wearing or holding it does for them by rule, in points: armor most of all, then what they are good at. */
function worth(i: Item, c: Character): number {
  const rules = rulesFor(c);
  const best = Object.entries(c.stats.abilities).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k);
  let n = i.kind === "armor" ? 1 + RARITIES.findIndex((r) => r.key === rarityOf(i.rarity).key) / 2 : 0;
  for (const u of itemRules(i).effects ?? []) {
    // What only sometimes holds counts for nothing here, and a defect is no gain.
    if (u.when !== "worn" || u.curse || u.only?.trim()) continue;
    const e = effectOf(u, rules);
    if (!e) continue;
    n += (e.armor ?? 0) * 3 + (e.hit ?? 0) * 2 + (e.damage ?? 0) * 2 + (e.helps?.amount ?? 0) / 2;
    for (const [k, v] of Object.entries(e.abilities ?? {})) n += v * (best.includes(k) ? 2 : 1);
  }
  return n;
}

/** How hard they hit with it, on average, counting how often it lands. */
const force = (i: Item, c: Character, st: ParticipantState) => {
  const w = wield(c, st, i, i.dice);
  return (averageDice(i.dice!) + abilityMod(c.stats.abilities[w.by] ?? 10) + rankBonus(i.dice, w.rank)) * (1 + w.mod * 0.05) + worth(i, c);
};

/** Where it goes on. A better weapon takes the place of the one in hand, not the free hand beside it. */
const spotFor = (c: Character, st: ParticipantState, i: Item) => placeFor(c, st, i, i.kind === "weapon" ? st.inventory.find((x) => x.kind === "weapon" && x.equipped && x.at?.length === 1)?.at?.[0] : undefined);

/** How much they want it, 0 for not at all, and whether it goes on right away. */
function wants(c: Character, st: ParticipantState, i: Item): { score: number; wear: boolean } {
  const no = { score: 0, wear: false };
  // What nobody can name is for the player to find out about, and nobody picks up trouble they can see.
  // Nor what was stolen from someone else.
  if (i.owners?.some((o) => o.id !== c.id) && !i.owners.some((o) => o.id === c.id)) return no;
  if (i.out || i.kind === "quest" || i.veiled === "all" || (!i.veiled && cursesOf(i).length)) return no;
  const raw = (x: Item) => !!itemRules(x).tags?.includes(RESOURCE);
  if (i.kind === "consumable") {
    if (raw(i)) return no;
    const has = (yes: (x: Item) => boolean) => st.inventory.some((x) => x.kind === "consumable" && x.quantity > 0 && !raw(x) && yes(x));
    if (healsHp(i, c)) {
      const hp = resourceDef(c, HP)!;
      return has((x) => healsHp(x, c)) ? no : { score: 60 + 30 * (1 - (st.resources[HP] ?? hp.max) / Math.max(1, barMax(hp, st))), wear: false };
    }
    // Something for the bar their own actions draw on.
    const fills = (x: Item) => (itemRules(x).bars ?? []).some((b) => !b.amount.startsWith("-") && b.key !== HP && !!resourceDef(c, b.key) && c.spells.some((s) => costsOf(s).some((x) => x.key === b.key)));
    return fills(i) && !has(fills) ? { score: 45, wear: false } : no;
  }
  if (!fitOf(i)) return no;
  const at = spotFor(c, st, i);
  if (!at?.length) return no;
  const off = inTheWay(st, i, at);
  if (off.some((x) => boundTo(x, rulesFor(c)))) return no;
  if (i.kind === "weapon") {
    if (!i.dice) return no;
    const arms = st.inventory.filter((x) => x.kind === "weapon" && x.dice && x.quantity > 0);
    // Whoever fights with spells and carries no weapon has no use for one, and nobody puts down a shield for a sword.
    if (!arms.length && c.spells.map(asMeant).some((s) => s.effect === "damage" && s.dice)) return no;
    if (off.some((x) => x.kind !== "weapon")) return no;
    const gain = force(i, c, st) - Math.max(0, ...arms.map((x) => force(x, c, st)));
    return gain >= 1 ? { score: 50 + Math.min(30, gain * 5), wear: true } : no;
  }
  const gain = worth(i, c) - off.reduce((n, x) => n + worth(x, c), 0);
  return gain >= (off.length ? 2 : 1) ? { score: 40 + Math.min(30, gain * 4), wear: true } : no;
}

/** The player's companions who are here and up to it. `asked`: also those who only act when told to. */
function companions({ chat, characters }: Ctx, states: States, asked: boolean): Character[] {
  return chat.participants
    .filter((p) => p.status === "group" && !p.monster && isPresent(p) && p.characterId !== chat.playerCharacterId && (asked || p.turnMode !== "manual"))
    .flatMap((p) => (characters[p.characterId] && states[p.characterId] && !isDown(characters[p.characterId], states[p.characterId]) ? [characters[p.characterId]] : []));
}

/** What the player or a companion laid down there themselves: it stays where they put it. */
function laidDown({ chat }: Ctx, hold: ID): Set<string> {
  const us = new Set(chat.participants.filter((p) => p.status === "group" || p.characterId === chat.playerCharacterId).map((p) => p.characterId));
  const out = new Set<string>();
  for (const m of chat.messages) {
    const gave = new Set(eventsOf(m).flatMap((e) => (e.type === "item" && e.delta < 0 && us.has(e.actorId) ? [low(e.itemName)] : [])));
    if (!gave.size) continue;
    for (const e of eventsOf(m)) {
      if (e.type === "thing" && e.change === "hold" && e.holdId === hold) for (const w of e.items) if (w.quantity > 0 && gave.has(low(w.name))) out.add(low(w.name));
      if (e.type === "item" && e.delta > 0 && e.actorId === bodyIn(hold) && gave.has(low(e.itemName))) out.add(low(e.itemName));
    }
  }
  return out;
}

/** Who takes what of something they can reach: whoever wants a thing most goes first. */
export function picksFrom(ctx: Ctx, hold: ID, asked = false): Pick[] {
  const states = structuredClone(deriveStates(ctx.chat, ctx.characters));
  const us = companions(ctx, states, asked);
  if (!us.length) return [];
  let left: Ware[];
  try {
    left = reach({ ...ctx, states }, deriveThings(ctx.chat, ctx.world), hold).items.map((w) => ({ ...w }));
  } catch {
    return [];
  }
  const kept = laidDown(ctx, hold);
  left = left.filter((w) => !kept.has(low(w.name)));
  const out: Pick[] = [];
  for (;;) {
    let best: { who: Character; ware: Ware; score: number; wear: boolean } | undefined;
    for (const who of us) {
      const had = out.filter((p) => p.who.id === who.id).length;
      if (had >= EACH) continue;
      for (const ware of left) {
        const w = wants(who, states[who.id], settled({ ...ware, id: ware.name, quantity: 1 }, rulesFor(who)));
        // Whoever has something already lets the others go first, unless it means a lot more to them.
        const score = w.score - had * 15;
        if (w.score && score > (best?.score ?? 0)) best = { who, ware, ...w, score };
      }
    }
    if (!best) return out;
    const { who, ware, wear } = best;
    const st = states[who.id];
    const item: Item = { ...ware, id: `${ware.name}:${out.length}`, quantity: 1 };
    const at = wear ? spotFor(who, st, item) : undefined;
    if (at) for (const x of inTheWay(st, item, at)) Object.assign(x, { equipped: false, at: undefined });
    st.inventory.push({ ...item, ...(at && { equipped: true, at }) });
    if (--ware.quantity < 1) left = left.filter((w) => w !== ware);
    out.push({ who, item: ware.name, wear, slot: at?.[0] });
  }
}

/** The coins the player left, split evenly; the odd ones go to whoever comes first. What they or a companion put there stays. */
export function coinShares(ctx: Ctx, hold: ID, asked = false): { who: Character; coins: number }[] {
  const states = deriveStates(ctx.chat, ctx.characters);
  const us = companions(ctx, states, asked);
  let coins = 0;
  try {
    coins = reach({ ...ctx, states }, deriveThings(ctx.chat, ctx.world), hold).coins;
  } catch {
    return [];
  }
  const ours = new Set([ctx.chat.playerCharacterId, ...ctx.chat.participants.filter((p) => p.status === "group").map((p) => p.characterId)]);
  let laid = 0;
  for (const m of ctx.chat.messages) {
    const events = eventsOf(m);
    if (!events.some((e) => e.type === "coins" && e.delta < 0 && ours.has(e.actorId))) continue;
    for (const e of events) {
      if (e.type === "thing" && e.change === "hold" && e.holdId === hold && (e.coins ?? 0) > 0) laid += e.coins!;
      if (e.type === "coins" && e.delta > 0 && e.actorId === bodyIn(hold)) laid += e.delta;
    }
  }
  coins = Math.max(0, coins - laid);
  return us.map((who, n) => ({ who, coins: Math.floor(coins / us.length) + (n < coins % us.length ? 1 : 0) })).filter((x) => x.coins > 0);
}

/** The same as things to do, for the engine. */
export const picksAsActions = (picks: Pick[], hold: ID, shares: { who: Character; coins: number }[] = []): Action[] => [
  ...shares.map((x): Action => ({ kind: "swap", actor: x.who.id, hold, coins: x.coins })),
  ...picks.flatMap((p): Action[] => [
    { kind: "swap", actor: p.who.id, hold, take: [{ name: p.item, quantity: 1 }] },
    ...(p.wear ? [{ kind: "equip" as const, actor: p.who.id, item: p.item, equipped: true, slot: p.slot }] : []),
  ]),
];

/**
 * What the player has been into and is done with, now that they say something
 * else (`said`) or leave for another place (no `said`): then also what fell in
 * a fight here and nobody looked at.
 */
export function doneWith({ chat, characters, world }: Ctx, said?: string): ID[] {
  const you = chat.playerCharacterId;
  const place = chat.currentLocationId;
  if (!you || !place || (said !== undefined && TAKING.test(said))) return [];
  // Since they last spoke of something else. On leaving: ever.
  const before = said === undefined ? -1 : chat.messages.map((m) => m.role === "user" && !TAKING.test(m.swipes[m.activeSwipe]?.content ?? "")).lastIndexOf(true);
  const states = deriveStates(chat, characters);
  const here = [groundOf(place), ...thingsAt(deriveThings(chat, world), place).map((t) => t.thing.id), ...bodiesAt(chat, place, (id) => isDead(states[id])).map(bodyOf)];
  const been = new Set<ID>();
  for (const m of chat.messages.slice(Math.max(0, before))) {
    const events = eventsOf(m);
    const took = events.some((e) => e.type === "item" && e.actorId === you && e.delta > 0) || events.some((e) => e.type === "coins" && e.actorId === you && e.delta > 0);
    const mine = m.characterId === you || (!!m.action && "actor" in m.action && m.action.actor === you);
    if (m.action?.kind === "swap" && mine) been.add(m.action.hold);
    for (const e of events) {
      if (e.type !== "thing") continue;
      if (e.change === "hold" && ((took && e.items.some((w) => w.quantity < 0)) || (said === undefined && isGround(e.holdId) && !mine && e.items.some((w) => w.quantity > 0)))) been.add(e.holdId);
      if (e.change === "set" && e.open && mine) been.add(e.thingId);
    }
  }
  return here.filter((h) => been.has(h));
}
