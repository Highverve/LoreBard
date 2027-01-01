/**
 * Bars on items: durability, portions, charges, fuel. The world's rules say
 * what bars there are and which things have them; an item can have more, or
 * fewer, or bigger ones.
 *
 * A stack stays one entry. `pieces` holds the bars of the ones that aren't as
 * they came, the first being the one in use; the rest of the stack is whole.
 * One that is broken or empty has no dice and no effects (kept in `whole`)
 * until it's set right, so nothing else has to know about it.
 */
import type { CatalogItem, Effect, EffectUse, GameEvent, ID, Item, ItemBar, Owned, Rules, Ware } from "../types";
import { goingOwners, lessOwners, withOwners } from "./owners";
import { catalogMatch, copyFields, RARITIES, rarityOf } from "./items";
import { hasSwitch, natureOf, switchWord } from "./itemactions";
import { catalogOf, effectOf, itemRules, WITH_TIME } from "./rules";

type Piece = Record<string, number>;
type Thing = Item | Ware;

/** Among a piece's bars: it's on (lit, running). */
const ON = "~on";
export const isOn = (p: Piece | undefined) => !!p?.[ON];
const turnedOff = (p: Piece): Piece => {
  const { [ON]: _on, ...rest } = p;
  return rest;
};

/** What a broken weapon still does: a club, more or less. */
const STUMP = "1d2";

export const unrepairable = (i: Thing) => i.unrepairable ?? catalogOf(i)?.unrepairable ?? false;
const gauges = (i: Thing) => i.gauges ?? catalogOf(i)?.gauges;

/** Whether things like this have the bar without being told to. */
export function hasOfItself(b: ItemBar, i: Pick<Item, "kind" | "tags">): boolean {
  return !!b.kinds?.includes(i.kind) || !!b.tags?.some((t) => i.tags?.some((x) => x.trim().toLowerCase() === t.trim().toLowerCase()));
}
/** How much of it fits in one of these, when the item doesn't say. */
export const usualMax = (b: ItemBar, i: Pick<Item, "rarity">) => b.max + (b.finer ?? 0) * Math.max(0, RARITIES.findIndex((r) => r.key === rarityOf(i.rarity).key));

/** The bars an item has, each with the most it holds. */
export function barsOn(i: Thing, rules: Rules): ItemBar[] {
  const own = gauges(i);
  return (rules.itemBars ?? []).flatMap((b) => {
    if (b.off || own?.[b.key] === 0) return [];
    const max = own?.[b.key] ?? (hasOfItself(b, { kind: i.kind, tags: natureOf(i) }) ? usualMax(b, i) : 0);
    return max > 0 ? [{ ...b, max }] : [];
  });
}

const startOf = (b: ItemBar) => (b.start === undefined ? b.max : Math.max(0, Math.min(b.max, b.start)));
const valueIn = (p: Piece | undefined, b: ItemBar) => Math.max(0, Math.min(b.max, p?.[b.key] ?? startOf(b)));
/** What the one in use has left. */
export const valueOf = (i: Thing, b: ItemBar) => valueIn(i.pieces?.[0], b);

/** Broken for good, or used up: it's no longer there. */
const spent = (p: Piece | undefined, bars: ItemBar[], i: Thing) => bars.some((b) => valueIn(p, b) <= 0 && (b.empty === "gone" || b.empty === "turns" || b.empty === "bursts" || (b.empty === "broken" && unrepairable(i))));
const outOf = (p: Piece | undefined, bars: ItemBar[]): "broken" | "empty" | undefined => {
  const zero = bars.filter((b) => valueIn(p, b) <= 0);
  return zero.some((b) => b.empty === "broken") ? "broken" : zero.some((b) => b.empty === "nothing") ? "empty" : undefined;
};
/** How whole it is, 0 to 1. What's charged and refilled in passing doesn't count. */
const shareOf = (p: Piece | undefined, bars: ItemBar[]) => Math.min(1, ...bars.filter((b) => b.empty !== "nothing").map((b) => valueIn(p, b) / b.max));

const all = (i: Thing): Piece[] => Array.from({ length: Math.max(0, i.quantity) }, (_, n) => i.pieces?.[n] ?? {});
const trimmed = (list: Piece[]): Piece[] | undefined => {
  const out = [...list];
  while (out.length && !Object.keys(out[out.length - 1]).length) out.pop();
  return out.length ? out : undefined;
};

/** As it is when nothing is wrong with it. */
export function asWhole<T extends Thing>(i: T): T {
  if (!i.whole) return i;
  const { whole, out: _o, ...rest } = i;
  return { ...rest, dice: whole.dice, effects: whole.effects } as T;
}

/** Puts one that still works in front, and takes the dice and effects from what is broken or empty. */
export function settled<T extends Thing>(given: T, rules: Rules): T {
  if (!given.pieces && !given.whole) return given;
  const i = asWhole(given);
  const bars = barsOn(i, rules);
  // What is broken or empty doesn't burn on.
  let list = all(i).map((p) => (isOn(p) && outOf(p, bars) ? turnedOff(p) : p));
  if (outOf(list[0], bars)) {
    const works = list.filter((p) => !outOf(p, bars));
    if (works.length) list = [...works, ...list.filter((p) => outOf(p, bars))];
  }
  const out = list.length ? outOf(list[0], bars) : undefined;
  const { pieces: _p, ...rest } = i;
  const pieces = trimmed(list);
  const next = { ...rest, ...(pieces && { pieces }) } as T;
  if (!out) return next;
  // What's wrong with it stays wrong with it.
  return { ...next, out, whole: { dice: i.dice, effects: i.effects }, dice: i.kind === "weapon" ? STUMP : undefined, effects: (itemRules(i as Item).effects ?? []).filter((u) => u.curse) };
}

/** Which of them go when some do: what's used up, then the most worn (or, `best`, the least), and the one in hand last. */
function leaving(i: Thing, n: number, rules: Rules, best = false): { gone: Piece[]; kept: Piece[] } {
  const bars = barsOn(i, rules);
  const list = all(i);
  const order = list
    .map((p, at) => ({ at, rank: spent(p, bars, i) ? -2 : isOn(p) && !best ? 3 : (i as Item).equipped && at === 0 ? 2 : best ? 1 - shareOf(p, bars) : shareOf(p, bars) }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, Math.max(0, n));
  const go = new Set(order.map((x) => x.at));
  return { gone: order.map((x) => list[x.at]), kept: list.filter((_, at) => !go.has(at)) };
}

/** An item as so many of it change hands: whole again by name, each with its bars as they are. */
export function handed<T extends Partial<Item>>(i: Thing, n: number, rules: Rules, fields: (i: Partial<Item>) => T, best = false, to?: string): T {
  const { pieces: _p, ...rest } = withOwners(asWhole(i), goingOwners(i, n, to));
  const pieces = i.pieces ? trimmed(leaving(i, n, rules, best).gone) : undefined;
  return fields({ ...rest, ...(pieces && { pieces }) } as Partial<Item>);
}

/** Some of them are gone: these ones (`which`), or the most worn. */
export function fewer(given: Item, n: number, rules: Rules, which?: Piece[], whose: Owned[] | undefined = goingOwners(given, n)): Item {
  const i = given.owners ? withOwners(given, lessOwners(given.owners, whose, given.quantity - n)) : given;
  if (!i.pieces) return { ...i, quantity: i.quantity - n };
  const pieces = which ? without(i, n, which) : trimmed(leaving(i, n, rules).kept);
  return settled({ ...asWhole(i), quantity: i.quantity - n, pieces: pieces ?? [] }, rules);
}

/** More of them, each with its bars. */
export const more = (i: Item, n: number, rules: Rules, pieces?: Piece[]): Item => {
  const whole = asWhole(i);
  const list = i.pieces || pieces ? joined(whole, n, pieces) : undefined;
  return settled({ ...whole, quantity: i.quantity + n, ...(list && { pieces: list }) }, rules);
};

/** More of them, with these bars. */
export const joined = (i: Thing, n: number, pieces?: Piece[]): Piece[] | undefined => trimmed([...all(i), ...Array.from({ length: n }, (_, k) => pieces?.[k] ?? {})]);

const sameBars = (a: Piece, b: Piece) => Object.keys({ ...a, ...b }).every((k) => a[k] === b[k]);
/** What lies in a chest once these are taken out of it. Without rules: the ones taken say which they were. */
export function without(i: Thing, n: number, pieces?: Piece[]): Piece[] | undefined {
  const list = all(i);
  for (let k = 0; k < n; k++) {
    const at = list.findIndex((p) => sameBars(p, pieces?.[k] ?? {}));
    list.splice(at < 0 ? list.length - 1 : at, 1);
  }
  return trimmed(list);
}

/** One of them turned on, which is then the one in use, or off. */
export function switched(i: Item, on: boolean, rules: Rules): Item {
  const whole = asWhole(i);
  const bars = barsOn(whole, rules);
  const list = all(whole);
  const at = list.findIndex((p) => isOn(p) !== on && (!on || !outOf(p, bars)));
  if (at < 0) return i;
  const now = on ? { ...list[at], [ON]: 1 } : turnedOff(list[at]);
  const rest = list.filter((_, n) => n !== at);
  return settled({ ...whole, pieces: trimmed(on ? [now, ...rest] : [...rest.slice(0, at), now, ...rest.slice(at)]) ?? [] }, rules);
}
/** The bars of the first that is on: the one that is thrown. */
export const firstOn = (i: Thing): Piece | undefined => i.pieces?.find(isOn);

/** Laid by itself, away from anyone: a burning fuse goes on burning. Gives what is left of it, or nothing once it goes off. */
export function burnDown(p: Piece, b: ItemBar, rounds: number): Piece | undefined {
  const to = Math.min(b.max, valueIn(p, b) + rounds * (b.round ?? 0));
  return to > 0 ? { ...p, [b.key]: to } : undefined;
}

/** An event of wear, laid on the item. */
export function wornBy(i: Item, e: Extract<GameEvent, { type: "wear" }>, rules: Rules): Item {
  const whole = asWhole(i);
  const b = barsOn(whole, rules).find((x) => x.key === e.key);
  if (!b) return i;
  const list = all(whole);
  const at = e.on === "worst" ? list.reduce((low, p, n) => (valueIn(p, b) < valueIn(list[low], b) ? n : low), 0) : 0;
  const next = list.map((p, n) => {
    if (e.on === "lit" ? !isOn(p) : e.on !== "all" && n !== at) return p;
    const to = Math.max(0, Math.min(b.max, valueIn(p, b) + e.delta));
    const { [b.key]: _was, ...others } = p;
    return to === startOf(b) ? others : { ...others, [b.key]: to };
  });
  return settled({ ...whole, pieces: trimmed(next) ?? [] }, rules);
}

// ---------------------------------------------------------------------------
// What happens to them
// ---------------------------------------------------------------------------

export interface WearContext {
  /** What this person has now; asked again after each event. */
  item: () => Item | undefined;
  who: ID;
  rules: Rules;
  catalog?: CatalogItem[];
  push: (e: GameEvent) => void;
  /** It goes off. */
  burst?: (item: Item) => void;
}

/** The level it stands below, if any. */
const lowMark = (value: number, b: ItemBar, kind: Item["kind"]) => (b.marks ?? []).filter((m) => m.side === "below" && (!m.kind || m.kind === kind) && (value / b.max) * 100 <= m.at).sort((a, b) => a.at - b.at)[0];

/** Changes a bar, and sees to what comes of it at nothing: broken, gone, or something else. */
export function changeItemBar(ctx: WearContext, key: string, delta: number, reason: string, on?: "all" | "worst" | "lit", told = false) {
  const i = ctx.item();
  const b = i && barsOn(i, ctx.rules).find((x) => x.key === key);
  if (!i || !b || !delta) return;
  const before = asWhole(i);
  const values = all(before).filter((p) => on !== "lit" || isOn(p)).map((p) => valueIn(p, b));
  if (!values.length) return;
  const was = on === "worst" || on === "lit" ? Math.min(...values) : values[0];
  const left = Math.max(0, Math.min(b.max, was + delta));
  if (left === was && (on !== "all" || values.every((v) => v === left))) return;
  const zero = left <= 0 && was > 0;
  const ends = zero && (b.empty === "gone" || b.empty === "turns" || b.empty === "bursts" || (b.empty === "broken" && unrepairable(i)));
  const say = ends ? undefined : zero ? (b.empty === "broken" ? "broken" : "empty") : told || delta > 0 && reason !== WITH_TIME ? "now" : lowMark(left, b, i.kind) && lowMark(left, b, i.kind) !== lowMark(was, b, i.kind) && delta < 0 ? "low" : undefined;
  ctx.push({ type: "wear", actorId: ctx.who, itemName: i.name, key, bar: b.name, delta, left, max: b.max, reason, ...(on && { on }), ...(say && { say }) });
  const now = ctx.item();
  if (!now || left > 0 && on !== "all") return;
  const bars = barsOn(now, ctx.rules);
  const n = all(asWhole(now)).filter((p) => spent(p, bars, now)).length;
  if (!n) return;
  const { id: _i, quantity: _q, equipped: _e, at: _a, pieces: _p, ...like } = before as Item;
  ctx.push({ type: "item", actorId: ctx.who, itemName: now.name, delta: -n, reason: b.empty === "broken" ? "broken for good" : b.empty === "turns" ? "gone bad" : b.empty === "bursts" ? "went off" : "used up" });
  if (b.empty === "bursts") for (let k = 0; k < n; k++) ctx.burst?.(before as Item);
  if (b.empty !== "turns" || !b.turns?.trim()) return;
  const name = b.turns.replace(/\{item\}/gi, now.name).replace(/\s+/g, " ").trim();
  const listed = catalogMatch(ctx.catalog ?? [], name);
  ctx.push({ type: "item", actorId: ctx.who, itemName: listed?.name ?? name, delta: n, reason: `was ${now.name}`, item: listed ? copyFields(listed) : { name, description: `Once ${like.name}.`, kind: "misc", slot: "none", rarity: "common", value: 1, icon: like.icon, gauges: {} } });
}

/** Whether time runs for it now: while it's on, or, for what can't be turned on, while they have it on them. */
export const timeRuns = (i: Item, b: ItemBar, rules: Rules): "all" | "lit" | "one" | undefined => (!b.held ? "all" : hasSwitch(i, rules) ? (i.pieces?.some(isOn) ? "lit" : undefined) : i.equipped ? "one" : undefined);

/** A use, a blow landed with it, or one taken in it. Uses are told each time; the rest only when it shows. */
export function wearDown(ctx: WearContext, how: "use" | "hit" | "struck") {
  const i = ctx.item();
  if (!i || i.out) return;
  for (const b of barsOn(i, ctx.rules)) if (b[how]) changeItemBar(ctx, b.key, -b[how]!, how === "use" ? "used" : how === "hit" ? "a blow with it" : "a blow taken", undefined, how === "use");
}

/** The bars one use takes from. An item with one isn't used up itself. */
export const useBars = (i: Thing, rules: Rules) => barsOn(i, rules).filter((b) => b.use);

/** What can be repaired or refilled in someone's pack: the most in need first. */
export function inNeed(items: Item[], key: string, rules: Rules): Item[] {
  return items
    .flatMap((i) => {
      const b = i.veiled === "all" || i.quantity < 1 ? undefined : barsOn(i, rules).find((x) => x.key === key);
      if (!b || (b.repair && unrepairable(i))) return [];
      const least = Math.min(...all(asWhole(i)).map((p) => valueIn(p, b))) / b.max;
      return least < 1 ? [{ i, least }] : [];
    })
    .sort((a, b) => a.least - b.least)
    .map((x) => x.i);
}
/** What using it fills on one item, if it does. */
export const restoring = (uses: EffectUse[] | undefined, rules: Rules): Effect["restores"] => (uses ?? []).map((u) => (u.when === "use" ? effectOf(u, rules)?.restores : undefined)).find(Boolean);
/** The bar a repair sets right on this item, if it can be repaired and has to be. */
export const toRepair = (i: Item, rules: Rules): ItemBar[] => barsOn(i, rules).filter((b) => b.repair && inNeed([i], b.key, rules).length);

/** How much of their worth so many of them still have: what wore off, wore off the price. */
export function worthLeft(i: Thing, n: number, rules: Rules): number {
  if (!i.pieces || n < 1) return 1;
  const bars = barsOn(i, rules);
  const gone = leaving(i, n, rules).gone;
  return gone.reduce((sum, p) => sum + 0.2 + 0.8 * shareOf(p, bars), 0) / Math.max(1, gone.length);
}
/** How much is missing from all of them together, 1 being a whole one. */
export const missing = (i: Item, rules: Rules): number => {
  const bars = barsOn(i, rules).filter((b) => b.repair);
  return all(asWhole(i)).reduce((sum, p) => sum + 1 - Math.min(1, ...bars.map((b) => valueIn(p, b) / b.max)), 0);
};

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** What the story should know of its state: "broken", "4/6 portions". Nothing, for something in good shape. */
export function stateOf(i: Thing, rules: Rules): string {
  const lit = (i.pieces ?? []).filter(isOn).length;
  const word = switchWord(i, rules);
  const state = word && lit && lit < i.quantity ? `${lit} ${word}` : word;
  if (!i.pieces) return state;
  if (i.out) return i.out;
  return barsOn(i, rules)
    .flatMap((b) => {
      const v = valueOf(i, b);
      if (b.round && lit) return [`${v} ${v === 1 ? "round" : "rounds"} left`];
      return v < b.max && b.use ? [`${v}/${b.max} ${b.name.toLowerCase()}`] : lowMark(v, b, i.kind) ? ["worn"] : [];
    })
    .concat(state || [])
    .join(", ");
}
/** Every bar, for a tooltip. */
export const barLines = (i: Thing, rules: Rules): string[] => [
  ...barsOn(i, rules).map((b) => `${b.name} ${valueOf(i, b)}/${b.max}`),
  ...(i.out ? [i.out === "broken" ? "Broken" : "Empty"] : []),
  ...(unrepairable(i) && barsOn(i, rules).some((b) => b.repair) ? ["Unrepairable"] : []),
];
