/**
 * Taking things off people and creatures without asking. Every thing on them
 * has its own number to beat, by how rare it is and whether it's worn or held.
 * One roll for each thing you reach for; the first miss gets you nothing, and
 * gets you caught.
 */
import type { Character, Chat, ID, Item, PocketRules, Rarity, Rules, World } from "../types";
import { awarenessOf } from "./awareness";
import { difficultyOf } from "./difficulty";
import { chatTime } from "./calendar";
import { PLANTED, STOLEN } from "./intent";
import { canDrop } from "./itemactions";
import { abilityMod, deriveStates, isDown, type States } from "./mechanics";
import { ownedBy } from "./owners";
import { deriveThings, groundOf, theThing, thingsAt } from "./things";
import { isMonsterCharacter } from "./monsters";
import { boundTo } from "./unknown";
import { rarityOf } from "./items";
import { asTheyAre, rulesOf } from "./rules";
import { isPresent } from "./scene";

export const DEFAULT_POCKETS: PocketRules = {
  rarity: { common: 10, uncommon: 12, rare: 14, very_rare: 17, legendary: 20, artifact: 24 },
  coins: 12,
  worn: 10,
  unaware: 5,
  suspicious: 2,
  more: 2,
  hours: 8,
};
export const pocketRules = (rules: Pick<Rules, "pockets"> | undefined): PocketRules => ({ ...DEFAULT_POCKETS, ...rules?.pockets, rarity: { ...DEFAULT_POCKETS.rarity, ...rules?.pockets?.rarity } });

export interface PocketContext {
  chat: Chat;
  characters: Record<ID, Character>;
  world?: World;
  states: States;
}

/** What of yours could be slipped to someone else: nothing you have on, nor what may not leave you. */
export const plantable = ({ states }: Pick<PocketContext, "states">, id: ID, rules: Rules): Item[] =>
  (states[id]?.inventory ?? []).filter((i) => i.kind !== "quest" && canDrop(i) && i.quantity > (i.equipped ? 1 : 0) && !boundTo(i, rules));

/** What can be taken off someone at all. */
export const pocketsOf = ({ states }: Pick<PocketContext, "states">, id: ID, rules: Rules): Item[] =>
  (states[id]?.inventory ?? []).filter((i) => i.kind !== "quest" && i.quantity > 0 && !boundTo(i, rules));

const events = (chat: Chat, i: number) => chat.messages[i].swipes[chat.messages[i].activeSwipe]?.events ?? [];

/** Minutes until someone who caught you gives you another chance. */
export function onGuard(chat: Chat, world: World | undefined, id: ID, now = chatTime(chat, world)): number {
  for (let i = chat.messages.length - 1; i >= 0; i--) if (events(chat, i).some((e) => e.type === "caught" && e.actorId === id)) return Math.max(0, chatTime(chat, world, i + 1) + pocketRules(world?.rules).hours * 60 - now);
  return 0;
}

/** The card opened by this message: whose things, whether they're still in reach, and what you got since. */
export function pocketCard(chat: Chat, messageId: ID): { targetId: ID; open: boolean; taken: number; put: number } | undefined {
  const at = chat.messages.findIndex((m) => m.id === messageId);
  const e = at >= 0 ? events(chat, at).find((e) => e.type === "pocket") : undefined;
  if (e?.type !== "pocket") return undefined;
  const { targetId } = e;
  let taken = 0;
  let put = 0;
  let open = !e.closed && !isGone(chat, targetId);
  for (let i = at + 1; i < chat.messages.length; i++)
    for (const x of events(chat, i)) {
      // Another look, a place further, a fight, or a hand on your wrist: this one is over.
      if (x.type === "pocket") return { targetId, open: false, taken, put };
      if (x.type === "move" || (x.type === "combat" && x.change === "start") || (x.type === "caught" && x.actorId === targetId)) open = false;
      if ((x.type === "item" || x.type === "coins") && x.delta < 0 && x.actorId === targetId && x.reason.startsWith(STOLEN)) taken++;
      if (x.type === "item" && x.delta > 0 && x.actorId === targetId && x.reason.startsWith(PLANTED)) put++;
    }
  return { targetId, open, taken, put };
}
const isGone = (chat: Chat, id: ID) => !chat.participants.some((p) => p.characterId === id && p.status === "scene");

/** Owning up to it, out loud. What's only told of a turn, nobody hears. */
const OWNS_UP = /\bI(?:'ve|’ve| have)?\s+(?:planted|(?:slipped|put|hid|hidden|tucked)\s+(?:\w+\s+){1,4}?(?:in|into|inside)\s+your)\b|\bI(?:'ve|’ve| have)?\s+(?:(?!never|not|didn)\w+\s+)?(?:stole|stolen|swiped|nicked|pinched|pickpocketed|robbed|(?:took|taken|lifted|have|got)\s+(?:\w+\s+){0,2}?your)\b|\bit was me\b|\bI(?:'m|’m| am) (?:a|the|your) thief\b/i;
const outLoud = (text: string) => (text.match(/"[^"]*"?|“[^”]*”?/g) ?? []).join(" ");

/** What the one you play has taken off each of them unnoticed: `here` since you came to this place, `all` since they last caught you, `worn` what of it they had on, `put` what was slipped to them. */
export function thefts(chat: Chat, characters: Record<ID, Character>): Map<ID, Taken> {
  const out = new Map<ID, Taken>();
  const me = characters[chat.playerCharacterId ?? ""];
  if (!me) return out;
  const of = (id: ID) => out.get(id) ?? (out.set(id, { here: 0, all: [], worn: [], put: [] }), out.get(id)!);
  const drop = (t: Taken, name: string) => {
    for (const list of [t.all, t.worn]) if (list.includes(name)) list.splice(list.indexOf(name), 1);
  };
  for (let i = 0; i < chat.messages.length; i++) {
    const m = chat.messages[i];
    if (out.size && m.role === "user" && OWNS_UP.test(outLoud(m.swipes[m.activeSwipe]?.content ?? ""))) for (const t of out.values()) [t.all, t.worn, t.put] = [[], [], []];
    for (const e of events(chat, i)) {
      if (e.type === "move") for (const t of out.values()) t.here = 0;
      else if ((e.type === "item" || e.type === "coins") && e.delta < 0 && e.reason === `${STOLEN}${me.name}`) {
        const t = of(e.actorId);
        t.here++;
        t.all.push(e.type === "coins" ? `${-e.delta} coins` : e.itemName);
        if (e.type === "item" && e.worn) t.worn.push(e.itemName);
      } else if (e.type === "item" && e.delta > 0 && e.reason === `${PLANTED}${me.name}`) {
        const t = of(e.actorId);
        t.here++;
        // Slipped back what was theirs: nothing is missing.
        if (t.all.includes(e.itemName)) drop(t, e.itemName);
        else t.put.push(e.itemName);
      } else if (e.type === "item" && out.has(e.actorId)) {
        // They have it again, or what was put there is gone.
        const t = out.get(e.actorId)!;
        if (e.delta > 0) drop(t, e.itemName);
        else t.put = t.put.filter((n) => n !== e.itemName);
      } else if (e.type === "caught") {
        const t = out.get(e.actorId);
        if (t) [t.all, t.worn, t.put] = [[], [], []];
      }
    }
  }
  return out;
}

interface Taken {
  here: number;
  all: string[];
  worn: string[];
  put: string[];
}

const OF_THEFT = /\b(steal\w*|stole\w*|theft\w*|thie[fv]\w*|rob(s|bed|bing|bery)?|pickpocket\w*|missing|gone|vanish\w*|disappear\w*|strip(s|ped|ping)?|suspect\w*|suspici\w*|accus\w*|blam\w*|culprit|responsible|took|taken|taking|takes)\b/i;

/** Whether this holds a theft against you that nobody noticed: they may miss the thing, but not know it was you. Those in your group are in on it. */
export function blamesUnseen(chat: Chat, characters: Record<ID, Character>, who: ID | undefined, why: string): boolean {
  if (chat.participants.some((p) => p.characterId === who && p.status === "group")) return false;
  const taken = [...thefts(chat, characters).values()].flatMap((t) => [...t.all, ...t.put]);
  // They see it on you: that is reason enough.
  const mine = taken.length && who ? deriveStates(chat, characters)[chat.playerCharacterId ?? ""]?.inventory : undefined;
  if (mine?.some((i) => i.equipped && ownedBy(i, who!))) return false;
  return taken.length > 0 && (OF_THEFT.test(why) || taken.some((n) => (n.toLowerCase().match(/\p{L}{4,}/gu) ?? []).some((w) => why.toLowerCase().includes(w))));
}

/** What it takes to get this off them now. `before`: how many things you have in hand already, beyond those the story knows of. */
export function stealDc(ctx: PocketContext, target: Character, what: Item | "coins", before = 0): { dc: number; odds: { n: number; why: string }[] } {
  const rules = rulesOf(ctx.world);
  const p = pocketRules(rules);
  const st = ctx.states[target.id];
  const base = what === "coins" ? p.coins : p.rarity[rarityOf(what.rarity).key as Rarity];
  const eyes = awarenessOf(ctx.chat).of(target.id);
  const level = difficultyOf(ctx.chat, rules);
  const taken = (thefts(ctx.chat, ctx.characters).get(target.id)?.here ?? 0) + before;
  const asleep = st?.conditions.some((x) => /\b(asleep|sleeping|unconscious|blind(ed)?)\b/i.test(x));
  const odds = [
    { n: base, why: what === "coins" ? "coins" : rarityOf(what.rarity).label.toLowerCase() },
    { n: what !== "coins" && what.equipped ? p.worn : 0, why: "worn or held" },
    { n: abilityMod(asTheyAre(target, st).stats.abilities.wis ?? 10), why: "their eyes" },
    { n: isDown(target, st) ? -10 : asleep ? -5 : 0, why: isDown(target, st) ? "down" : "can't see" },
    { n: eyes === "unaware" ? -p.unaware : eyes === "suspicious" ? -p.suspicious : 0, why: eyes },
    { n: taken * p.more, why: "taken already" },
    { n: level.steal, why: level.name },
  ].filter((o) => o.n);
  return { dc: odds.reduce((n, o) => n + o.n, 0), odds };
}

/** In percent: how often a d20 with this bonus gets there. */
export const chanceOf = (dc: number, mod: number) => Math.max(0, Math.min(100, (21 - (dc - mod)) * 5));

/** Stolen things in plain sight of those they were stolen from: loose here, or worn by someone. `by`: who has it on. */
export function inSight({ chat, characters, world, states }: PocketContext): { owner: ID; item: string; where?: string; by?: ID }[] {
  const eyes = awarenessOf(chat);
  const here = chat.participants.filter((p) => isPresent(p) && characters[p.characterId] && states[p.characterId]);
  const owners = here.map((p) => characters[p.characterId]).filter((c) => c.id !== chat.playerCharacterId && !isMonsterCharacter(c) && !isDown(c, states[c.id]));
  if (!owners.length) return [];
  const scene = deriveThings(chat, world);
  const lying = [
    ...(scene.holds[groundOf(chat.currentLocationId)]?.items ?? []).map((item) => ({ item, where: "here" })),
    ...thingsAt(scene, chat.currentLocationId).filter((t) => t.open && !t.broken && t.thing.holds).flatMap((t) => (scene.holds[t.thing.id]?.items ?? []).map((item) => ({ item, where: `in ${theThing(t.thing.name)}` }))),
  ];
  return owners.flatMap((o) => [
    ...lying.filter((x) => ownedBy(x.item, o.id)).map((x) => ({ owner: o.id, item: x.item.name, where: x.where })),
    ...here
      .filter((p) => p.characterId !== o.id && (p.characterId !== chat.playerCharacterId || eyes.of(o.id) === "aware"))
      .flatMap((p) => states[p.characterId].inventory.filter((i) => i.equipped && ownedBy(i, o.id)).map((i) => ({ owner: o.id, item: i.name, by: p.characterId }))),
  ]);
}

/** Who finds a thing of theirs lying here, and has said nothing since it came to lie there. */
export function findsTheirs(ctx: PocketContext): ID[] {
  const { chat } = ctx;
  return [...new Set(inSight(ctx).filter((x) => x.where).map((x) => x.owner))].filter((id) => {
    const last = (is: (m: Chat["messages"][number], i: number) => boolean) => chat.messages.reduce((at, m, i) => (is(m, i) ? i : at), -1);
    return last((_, i) => events(chat, i).some((e) => (e.type === "thing" && e.change === "hold" && e.items.some((w) => w.quantity > 0 && ownedBy(w, id))) || e.type === "move")) > last((m) => m.characterId === id && m.role === "character");
  });
}

/** Told to whoever writes: thefts nobody has noticed, and stolen things that are seen again. */
export function theftBriefing(ctx: PocketContext, name: string): string | undefined {
  const { chat, characters, states } = ctx;
  const seen = inSight(ctx);
  const known = (id: ID, n: string) => seen.some((x) => x.owner === id && x.item === n);
  const list = (names: string[]) => [...new Set(names)].join(", ");
  const me = chat.playerCharacterId ?? "";
  const hidden = [...thefts(chat, characters)]
    .filter(([id]) => characters[id] && chat.participants.some((p) => p.characterId === id && isPresent(p)))
    .flatMap(([id, t]) => {
      const them = characters[id].name;
      const gone = t.all.filter((n) => !known(id, n));
      const rest = gone.filter((n) => !t.worn.includes(n));
      const worn = gone.filter((n) => t.worn.includes(n));
      const carried = (states[me]?.inventory ?? []).filter((i) => !i.equipped && gone.includes(i.name) && ownedBy(i, id)).map((i) => i.name);
      return [
        rest.length && `- ${them} has NOT noticed that ${name} took from them: ${list(rest)}. They don't know, act on or speak of it.`,
        worn.length && `- ${them} had this on, and may find it gone: ${list(worn)}. They have NO idea how it went or who has it, and no reason to suspect ${name}.`,
        carried.length && `- Only if ${name} shows, offers or tries to sell them ${list(carried)} does ${them} see it is their own, stolen from them, and say so.`,
        t.put.length && `- ${them} has NOT noticed that ${name} slipped into their things: ${list(t.put)}. They don't know they have it, and would be surprised to find it.`,
      ].filter((x): x is string => !!x);
    });
  const found = seen.map((x) => {
    const own = characters[x.owner].name;
    return x.by
      ? `- ${characters[x.by]?.name} has on ${own}'s own ${x.item}. It was stolen from ${own}, who sees it there and knows it at once.`
      : `- ${own}'s own ${x.item}, stolen from them, lies ${x.where} in plain sight. ${own} knows it at once, and unless something stops them, picks it up and keeps it.`;
  });
  if (!hidden.length && !found.length) return undefined;
  return [
    ...hidden,
    ...found,
    hidden.length ? `The dice decide who catches a thief, never you. What ${name}'s turns tell of it, or of being pleased with it, nobody saw or heard.` : "",
  ].filter(Boolean).join("\n");
}
