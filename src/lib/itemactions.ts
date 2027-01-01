/**
 * What can be done with a thing: eat it, light it, throw it, drop it. The
 * world's rules list the actions and say which things have them; an item can
 * have some of its own, or go without one. What is on (lit, running) is a mark
 * on that one piece of the stack, beside its bars (lib/itembars.ts).
 */
import type { Ability, ID, Item, ItemAction, Rules, Ware } from "../types";
import { isSlow } from "./actiontypes";
import { fitOf } from "./body";
import { barsOn, isOn, valueOf } from "./itembars";
import { catalogOf, itemRules, tagsFrom } from "./rules";

type Thing = Item | Ware;
const low = (s: string) => s.trim().toLowerCase();

/** Actions to start from. They come set up, and everything on them can be changed. */
export const ITEM_ACTIONS: ItemAction[] = [
  { id: "ia:eat", name: "Eat", verb: "eats", does: "use", tags: ["food"] },
  { id: "ia:drink", name: "Drink", verb: "drinks", does: "use", tags: ["drink", "alcohol", "potion"] },
  { id: "ia:read", name: "Read", verb: "reads", does: "use", tags: ["text"] },
  { id: "ia:light", name: "Light", verb: "lights", says: ["lit", "ignite", "kindle"], turns: "on", state: "lit", tags: ["light"] },
  { id: "ia:douse", name: "Put out", verb: "puts out", says: ["douse", "extinguish", "snuff", "snuff out", "blow out"], turns: "off", state: "unlit", tags: ["light"], free: true },
  { id: "ia:fuse", name: "Light fuse", verb: "lights the fuse of", says: ["light", "lit", "ignite", "arm"], turns: "on", state: "lit", tags: ["explosive"] },
  { id: "ia:unfuse", name: "Put out", verb: "puts out", says: ["douse", "extinguish", "snuff", "snuff out", "disarm", "defuse"], turns: "off", state: "unlit", tags: ["explosive"] },
  { id: "ia:throw", name: "Throw", verb: "throws", says: ["threw", "hurl", "toss", "lob", "fling", "flung"], does: "burst", needs: "on", target: "other", ability: "dex", resist: "dex", tags: ["explosive"] },
  { id: "ia:on", name: "Turn on", verb: "turns on", says: ["switch on", "start", "activate"], turns: "on", state: "on", tags: ["device"] },
  { id: "ia:off", name: "Turn off", verb: "turns off", says: ["switch off", "stop", "deactivate"], turns: "off", state: "off", tags: ["device"], free: true },
  { id: "ia:use", name: "Use", verb: "uses", does: "use" },
  { id: "ia:equip", name: "Equip", verb: "puts on", does: "equip", free: true },
  { id: "ia:inspect", name: "Inspect", verb: "looks over", does: "inspect", ability: "int" },
  { id: "ia:butcher", name: "Butcher", verb: "butchers", does: "butcher" },
  { id: "ia:give", name: "Give", verb: "gives", does: "give", target: "other" },
  { id: "ia:drop", name: "Drop", verb: "drops", does: "drop", free: true },
];

const LIGHT = /^(lanterns?|torch(es)?|candles?|lamps?|flashlights?|candelabras?|glowsticks?|flares?)$/;
const EXPLOSIVE = /^(bombs?|grenades?|dynamite|explosives?|firecrackers?|petards?)$/;
const TEXT = /^(books?|scrolls?|tomes?|letters?|notes?|journals?|maps?|diar(y|ies)|manuals?|ledgers?|newspapers?|magazines?|pamphlets?|codex|treatises?|grimoires?|manuscripts?)$/;
const POTION = /^(potions?|elixirs?|tonics?|draughts?|philters?)$/;
/** The word that says what it is: "Lantern of the Deep" is a lantern. */
export const headNoun = (name: string) => low(name).replace(/\([^)]*\)/g, " ").split(/\s+(?:of|from|with|for)\s+/)[0].match(/[\p{L}'-]+/gu)?.pop() ?? "";

/** What kind of thing it is: what its rules say, and what is plain from its name. */
export function natureOf(i: Thing): string[] {
  const noun = headNoun(i.name);
  const own = itemRules(i as Item).tags ?? tagsFrom(i.name, i.kind) ?? [];
  const plain = [i.kind !== "armor" && LIGHT.test(noun) && "light", i.kind !== "armor" && EXPLOSIVE.test(noun) && "explosive", TEXT.test(noun) && "text", i.kind === "consumable" && POTION.test(noun) && "potion"];
  return [...new Set([...own.map(low), ...(plain.filter(Boolean) as string[])])];
}

/** Whether it may be dropped or thrown away. What a quest hangs on stays, unless it says otherwise. */
export const canDrop = (i: Thing): boolean => i.droppable ?? catalogOf(i)?.droppable ?? i.kind !== "quest";

/** The attribute a close look goes by: for inspecting, knowing on sight, and noticing what's wrong. */
export const witsKey = (rules: Rules): Ability => rules.itemActions?.find((a) => a.does === "inspect")?.ability ?? "int";

const forKind = (a: ItemAction, i: Thing, tags: string[]) => !!a.kinds?.includes(i.kind) || !!a.tags?.some((t) => tags.includes(low(t)));
/** Whether using it comes to anything by rule. */
const useful = (i: Thing) => {
  const r = itemRules(i as Item);
  return i.kind === "consumable" || !!i.recipe || !!r.bars?.length || !!r.teaches || !!r.effects?.some((u) => u.when === "use");
};

/** Everything that can ever be done with it, whatever state it's in. */
export function actionsOf(i: Thing, rules: Rules): ItemAction[] {
  const from = catalogOf(i);
  const lacks = i.lacks ?? from?.lacks ?? [];
  const all = [...(i.actions ?? from?.actions ?? []), ...(rules.itemActions ?? [])].filter((a) => !a.off && !lacks.includes(a.id));
  const own = new Set((i.actions ?? from?.actions ?? []).map((a) => a.id));
  // Nobody knows what it is: nothing that gives it away.
  const known = i.veiled !== "all";
  const tags = known ? natureOf(i) : [];
  const out: ItemAction[] = [];
  const has = (f: (a: ItemAction) => boolean) => out.some(f);
  for (const a of all) {
    if (a.does === "equip" ? fitOf(i as Item) : a.does === "inspect" ? i.veiled : a.does === "butcher" ? known && from?.creature : a.does === "drop" || a.does === "give") out.push(a);
    if (["equip", "inspect", "butcher", "give", "drop"].includes(a.does ?? "") || !known || !(own.has(a.id) || forKind(a, i, tags))) continue;
    // One way to turn it on, one to use it up: the first that fits.
    if ((a.turns && has((x) => x.turns === a.turns)) || (a.does === "use" && has((x) => x.does === "use"))) continue;
    out.push(a);
  }
  const plain = all.find((a) => a.does === "use" && !a.kinds?.length && !a.tags?.length && !own.has(a.id));
  if (plain && !has((a) => a.does === "use") && i.kind !== "weapon" && i.kind !== "armor" && (!known || useful(i) && !has((a) => a.does === "burst") || !has((a) => a.does !== "drop" && a.does !== "give" && a.does !== "inspect"))) out.push(plain);
  const at = (a: ItemAction) => (a.does === "drop" ? 4 : a.does === "give" ? 3 : a.does === "inspect" || a.does === "butcher" ? 2 : a.does === "equip" ? 1 : 0);
  return out.sort((a, b) => at(a) - at(b));
}

const one = (i: Thing, rules: Rules, turns: "on" | "off") => actionsOf(i, rules).find((a) => a.turns === turns);
/** Whether it can be turned on: then its time only runs while it is. */
export const hasSwitch = (i: Thing, rules: Rules): boolean => i.veiled === "all" ? !!i.pieces?.some(isOn) : !!one(i, rules, "on");
/** "lit", "unlit": the state it's in, for a thing that can be turned on. */
export function switchWord(i: Thing, rules: Rules, on = !!i.pieces?.some(isOn)): string {
  if (i.veiled === "all" || !one(i, rules, "on")) return "";
  const a = one(i, rules, on ? "on" : "off");
  return a?.state?.trim() || (on ? "on" : one(i, rules, "on")?.state ? `not ${one(i, rules, "on")!.state}` : "off");
}

/** What can be done with it as it stands: no lighting what is lit. */
export function actionsNow(i: Thing, rules: Rules): ItemAction[] {
  const lit = (i.pieces ?? []).filter(isOn).length;
  return actionsOf(i, rules).filter((a) => (a.turns === "on" ? lit < i.quantity : a.turns === "off" ? lit > 0 : true));
}

/** Why it can't be done now. */
export function whyNot(a: ItemAction, i: Thing, rules: Rules, fighting: boolean): string | undefined {
  if (a.does === "drop" && !canDrop(i)) return "Can't be dropped";
  if (a.does === "give" && !canDrop(i)) return "Can't be given";
  if (fighting && (a.does === "butcher" || (a.type && isSlow({ type: a.type } as Parameters<typeof isSlow>[0], rules)))) return "Takes too long in a fight";
  if (a.needs === "on" && !i.pieces?.some(isOn)) return `Not ${switchWord(i, rules, true) || "on"}`;
  if (a.needs === "off" && i.pieces?.some(isOn)) return `Still ${switchWord(i, rules, true) || "on"}`;
  if (i.veiled === "all") return undefined;
  if ((a.does === "use" || a.turns === "on") && i.out) return i.out === "broken" ? "Broken" : "Empty";
  for (const g of a.gauges ?? []) {
    const b = g.amount < 0 ? barsOn(i, rules).find((x) => x.key === g.key) : undefined;
    if (b && valueOf(i, b) < -g.amount) return `Not enough ${b.name.toLowerCase()}`;
  }
  return undefined;
}

/** The action of this id or name. */
export const actionNamed = (list: ItemAction[], said: string) => list.find((a) => a.id === said) ?? list.find((a) => low(a.name) === low(said));

/** What plain "using it" comes to: a lantern is lit (never put out), a bomb is thrown at whoever is meant. */
export function usualAction(i: Thing, rules: Rules, aimed: boolean): ItemAction | undefined {
  const now = actionsNow(i, rules).filter((a) => a.does !== "give");
  return (aimed ? now.find((a) => a.target) : undefined) ?? now.find((a) => a.does === "use") ?? now.find((a) => !a.does && !a.target && a.turns !== "off");
}

/** "Bram lights the Lantern." */
export const actionText = (who: string, a: ItemAction, item: string, on?: string, how?: string) =>
  `${who} ${a.verb?.trim() || `uses ${a.name}:`} the ${item}${on ? ` ${a.does === "burst" ? "at" : "on"} ${on}` : ""}${how?.trim() ? `: ${how.trim().replace(/\.?$/, "")}` : ""}.`;

// ---------------------------------------------------------------------------
// In the words of a message
// ---------------------------------------------------------------------------

const IDLE = /\b(?:if|when|before|unless|until|want\w*|would|could|will|won't|wonder\w*|think\w*|plan\w*|hop(?:e|es|ing)|tr(?:y|ies) to|look\w* (?:back|up|down|toward\w*|to)|don't|doesn't|not|never)\b/i;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** "the light of the lantern" lights nothing. */
const NOUNISH = "(?<!\\b(?:the|a|an|its|his|her|their|my|your|of|by|in|with|no|this|that|dim|soft|warm|faint|pale|some|more|first)\\s)";
const BETWEEN = "(?:(?!of\\b|on\\b|and\\b)[\\p{L}'-]+\\s+){0,3}";
const verbOf = (w: string) => `${esc(w)}(?:${/e$/.test(w) ? "s|d" : "s|es|ed"}|ing)?`;

function saysSo(clause: string, phrase: string, noun: string): boolean {
  const [verb, ...rest] = low(phrase).split(/\s+/);
  if (!verb) return false;
  const thing = `${esc(noun.replace(/s$/, ""))}s?(?![\\p{L}])`;
  const [head, tail] = [`${NOUNISH}(?<![\\p{L}])${verbOf(verb)}(?![\\p{L}])\\s+`, rest.map(esc).join("\\s+")];
  const tries = tail ? [`${head}${tail}\\s+${BETWEEN}${thing}`, `${head}${BETWEEN}${thing}\\s+${tail}\\b`] : [`${head}${BETWEEN}${thing}`];
  return tries.some((t) => new RegExp(t, "iu").test(clause));
}

/** What the words plainly do to something in this pack: turn it on or off, or one of its own actions that needs nobody else. `here`: objects that go by the same word. */
export function deedsIn<T extends Item>(done: string, pack: T[], rules: Rules, here: string[] = []): { item: T; action: ItemAction }[] {
  const out: { item: T; action: ItemAction }[] = [];
  const taken = new Set(here.map((n) => headNoun(n).replace(/s$/, "")));
  for (const part of done.split(/[.!?;]+\s*|,\s*(?:and |then )?|\s+(?:and|then)\s+/)) {
    if (IDLE.test(part)) continue;
    const found = pack.flatMap((item) => {
      const noun = headNoun(item.name);
      if (item.veiled === "all" || noun.length < 3 || taken.has(noun.replace(/s$/, ""))) return [];
      const action = actionsNow(item, rules).find((a) => !a.does && !a.target && !whyNot(a, item, rules, false) && [a.name, ...(a.says ?? [])].some((p) => saysSo(part, p, noun)));
      return action ? [{ item, action }] : [];
    });
    // Two lanterns: the one called by its full name, or else the first.
    const best = found.find((f) => part.toLowerCase().includes(low(f.item.name))) ?? found[0];
    if (best && !out.some((o) => o.item === best.item)) out.push(best);
  }
  return out;
}

/** A new action, as it starts out. */
export const blankItemAction = (id: ID): ItemAction => ({ id, name: "New action", verb: "uses" });
