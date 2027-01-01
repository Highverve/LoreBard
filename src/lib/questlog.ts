/**
 * Quests in an adventure. Each adventure keeps its own copy of a quest (the
 * story may change its steps), built by replaying the quest events on every
 * message's active swipe, like HP and coins: deleting or regenerating a
 * message undoes whatever it did to a quest.
 */
import type { CatalogItem, Character, Chat, GameEvent, ID, Item, Location, MonsterInstance, Quest, QuestEvent, QuestStep, World } from "../types";
import type { Action } from "./mechanics";
import { chatPlaces, isPresent, toldBy } from "./scene";
import { callName } from "./callname";
import { tierInfo } from "./quests";
import { oneOf } from "./monsters";
import { FOUND, SEARCHES } from "./things";

export type QuestStatus = "offered" | "active" | "declined" | "completed" | "failed" | "abandoned";

export interface ChatQuest {
  /** This adventure's copy: steps may have been changed by the story. */
  quest: Quest;
  status: QuestStatus;
  /** What happened to each step, by step id. */
  steps: Record<ID, { state: "done" | "failed"; note?: string }>;
  /** Made up by the DM in play (not in the Quests tab, unless it was added since). */
  invented?: boolean;
  /** Message index of the latest offer, decline or ending. */
  at: number;
  /** Why it ended, when it failed. */
  reason?: string;
}

export type QuestLog = Record<ID, ChatQuest>;

/** Message gap before someone who was turned down asks again. */
const ASK_AGAIN_AFTER = 16;

export const isQuestEvent = (e: GameEvent): e is QuestEvent => e.type === "quest";

/** The quest with its giver a character by now: theirs, and told by their name. */
export function givenBy(quest: Quest, e: Extract<QuestEvent, { change: "giver" }>): Quest {
  if (e.late) {
    const { id, name } = e.late;
    const called = `(?:${[name, callName(name)].map((n) => n.replace(/[^\p{L}\p{N} ]/gu, ".")).join("|")})(?!\\p{L})`;
    const old = new RegExp(`(?<!\\p{L})${called}`, "gu");
    // "Fetch the map from Mira", but not "from Mira's brother".
    const met = new RegExp(`\\b(?:[Ff]rom|[Tt]o|[Ww]ith|[Aa]sk|[Tt]ell|[Mm]eet|[Ss]ee)\\s+${called}(?!(?:\\s+\\p{Lu}\\p{L}*)*['’]s)`, "u");
    // What is theirs to hear or be handed goes to the new one. The rest may well be about the dead.
    const steps = quest.steps.map((s) => (s.characterId === id || (!s.characterId && (isReport(s) || met.test(s.goal))) ? { ...s, goal: s.goal.replace(old, () => e.name), ...(s.characterId && { characterId: e.characterId }) } : s));
    return { ...quest, giverId: e.characterId, hook: `${quest.hook.trim()} ${name} is dead, and ${e.name} asks it in their place.`.trim(), steps };
  }
  const any = [...e.labels].sort((a, b) => b.length - a.length).map((l) => l.replace(/^(the|an?)\s+/i, "").replace(/[^\p{L}\p{N} ]/gu, "."));
  const called = new RegExp(`(?<!\\p{L})(?:(?:the|an?)\\s+)?(?:${any.join("|")})(?!\\p{L})`, "giu");
  const say = (s: string) => (any.length ? s.replace(called, () => e.name) : s);
  return { ...quest, giverId: e.characterId, hook: say(quest.hook), steps: quest.steps.map((s) => ({ ...s, goal: say(s.goal) })) };
}

/** A quest of the world as it is in this adventure: someone else's by now, when whoever asked is dead. */
export function asItIs(chat: Chat, quests: Quest[]): Quest[] {
  const late = chat.messages.flatMap((m) => m.swipes[m.activeSwipe]?.events ?? []).filter((e): e is Extract<QuestEvent, { change: "giver" }> => e.type === "quest" && e.change === "giver" && !!e.late);
  return late.length ? quests.map((q) => late.filter((e) => e.questId === q.id).reduce(givenBy, q)) : quests;
}

/** Applies one quest event to a log in place. `at` = the message index it's on. */
export function applyQuestEvent(log: QuestLog, e: QuestEvent, at: number) {
  // Not heard of yet.
  if (e.change === "plant") return;
  const q = log[e.questId];
  if (e.change === "giver") {
    if (q) log[e.questId] = { ...q, quest: givenBy(q.quest, e) };
    return;
  }
  // The bonus steps a quest was written with stay out of sight until they're come across.
  const copy = (t: Quest): Quest => ({ ...structuredClone(t), steps: t.steps.map((s) => ({ ...structuredClone(s), ...(s.bonus && { hidden: true }) })) });
  switch (e.change) {
    case "offer":
      // A quest already under way or finished isn't offered again.
      if (q && q.status !== "declined" && q.status !== "offered") return;
      log[e.questId] = { quest: copy(e.quest), status: "offered", steps: q?.steps ?? {}, invented: e.invented, at };
      return;
    case "accept":
      if (q && (q.status === "offered" || q.status === "declined")) log[e.questId] = { ...q, status: "active", at };
      else if (!q && e.quest) log[e.questId] = { quest: copy(e.quest), status: "active", steps: {}, at };
      return;
    case "decline":
      if (q?.status === "offered") log[e.questId] = { ...q, status: "declined", at };
      return;
    case "abandon":
      if (q?.status === "active") log[e.questId] = { ...q, status: "abandoned", at };
      return;
    case "complete":
      if (q?.status === "active") log[e.questId] = { ...q, status: "completed", at };
      return;
    case "fail":
      if (q?.status === "active") log[e.questId] = { ...q, status: "failed", at, reason: e.reason };
      return;
  }
  if (!q || q.status !== "active") return;
  switch (e.change) {
    case "step":
      q.steps = { ...q.steps, [e.stepId]: { state: "done", note: e.how } };
      return;
    case "step_failed": {
      q.steps = { ...q.steps, [e.stepId]: { state: "failed", note: e.reason } };
      if (e.fallback && !q.quest.steps.some((s) => s.id === e.fallback!.id)) {
        const i = q.quest.steps.findIndex((s) => s.id === e.stepId);
        const steps = [...q.quest.steps];
        steps.splice(i < 0 ? steps.length : i + 1, 0, structuredClone(e.fallback));
        q.quest = { ...q.quest, steps };
      }
      return;
    }
    case "more": {
      if (q.quest.steps.some((s) => s.id === e.step.id)) {
        q.quest = { ...q.quest, steps: q.quest.steps.map((s) => (s.id === e.step.id ? { ...s, hidden: undefined } : s)) };
        return;
      }
      const at = q.quest.steps.findIndex((s) => s.id === e.after);
      const steps = [...q.quest.steps];
      // Going back to whoever asked stays the last thing to do.
      steps.splice(at < 0 ? steps.length : REPORTS.test(steps[at].goal) ? at : at + 1, 0, { ...structuredClone(e.step), bonus: true });
      q.quest = { ...q.quest, steps };
      return;
    }
    case "revise":
      q.quest = { ...q.quest, steps: q.quest.steps.map((s) => (s.id === e.stepId ? { ...s, goal: e.goal } : s)) };
      return;
  }
}

/** Every quest in the adventure as of message `upto` (default: all). */
export function deriveQuestLog(chat: Chat, upto = chat.messages.length): QuestLog {
  const log: QuestLog = {};
  chat.messages.slice(0, upto).forEach((m, i) => {
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) if (isQuestEvent(e)) applyQuestEvent(log, e, i);
  });
  return log;
}

/** The step to do now: the first one neither done nor failed. Bonus steps are never in the way. */
export const currentStep = (q: ChatQuest): QuestStep | undefined => q.quest.steps.find((s) => !s.bonus && !q.steps[s.id]);

/** Bonus steps the player knows of, still open. */
export const bonusSteps = (q: ChatQuest): QuestStep[] => q.quest.steps.filter((s) => s.bonus && !s.hidden && !q.steps[s.id]);

/** Bonus steps nobody has come across yet. */
export const hiddenSteps = (q: ChatQuest): QuestStep[] => q.quest.steps.filter((s) => s.hidden && !q.steps[s.id]);

/** A hidden bonus step comes to light. */
export const comesToLight = (q: ChatQuest, s: QuestStep): QuestEvent => ({ type: "quest", change: "more", questId: q.quest.id, title: q.quest.title, after: s.id, step: { ...s, hidden: undefined } });

/** What a good look around brings to light: the hidden steps of this very place. */
export function spotted(log: QuestLog, chat: Chat, events: GameEvent[], world?: World): QuestEvent[] {
  const looked = events.some((e) => e.type === "roll" && e.actorId === chat.playerCharacterId && /^(Perception|Investigation)\b.* vs DC \d+: success/.test(e.label));
  if (!looked || !chat.currentLocationId || events.some((e) => e.type === "move")) return [];
  const places = chatPlaces(chat, world);
  return activeQuests(log).flatMap((q) => hiddenSteps(q).filter((s) => s.locationId && within(places, chat.currentLocationId, s.locationId)).slice(0, 1).map((s) => comesToLight(q, s)));
}

/** What a bonus step brings, right when it's done: a quarter of the quest's XP, for everyone in the group. */
export const bonusReward = (q: ChatQuest, s: QuestStep, chat: Chat, characters: Record<ID, Character>, catalog: CatalogItem[]): Action[] =>
  rewardActions({ ...q.quest, reward: { coins: 0, itemIds: [], xp: Math.max(3, Math.round(q.quest.reward.xp / 4)) } }, chat, characters, catalog).map((a) => ({ ...a, reason: `bonus: ${s.goal}` }) as Action);

export const activeQuests = (log: QuestLog) => Object.values(log).filter((q) => q.status === "active");

/**
 * Quests that can be offered now, from the world's Quests tab: not already
 * taken or finished here, everything they require finished here, and either
 * their giver is in the scene or (with no giver) the group is where it starts.
 * A quest turned down comes back after a while.
 */
export function offerableQuests(chat: Chat, templates: Quest[], log: QuestLog, world?: World): Quest[] {
  if (!chat.worldId) return [];
  const here = new Set(chat.participants.filter(isPresent).map((p) => p.characterId));
  const done = (id: ID) => log[id]?.status === "completed";
  const places = chatPlaces(chat, world);
  return asItIs(chat, templates).filter((t) => {
    if (t.worldId !== chat.worldId || t.giverId === chat.playerCharacterId) return false;
    const seen = log[t.id];
    if (seen && !(seen.status === "declined" && chat.messages.length - seen.at >= ASK_AGAIN_AFTER)) return false;
    if (!t.requires.every(done)) return false;
    if (t.giverId) return here.has(t.giverId);
    return !!t.locationId && within(places, chat.currentLocationId, t.locationId);
  });
}

/** Is place `id` the place `target` or somewhere inside it? */
export function within(places: Location[], id: ID | undefined, target: ID | undefined): boolean {
  for (let at = id, hops = 0; at && hops < 20; hops++) {
    if (at === target) return true;
    at = places.find((l) => l.id === at)?.parentId;
  }
  return false;
}

const norm = (s: string) => s.trim().toLowerCase();
const sameItem = (a: string, b: string) => norm(a) === norm(b) || norm(a).includes(norm(b)) || norm(b).includes(norm(a));

/**
 * Progress the game can see for itself in a message's events: arriving at a
 * step's place, getting or handing over its item, its creature falling. The
 * DM's quest pass catches everything else (talking, any other way through).
 */
export function questChecks(log: QuestLog, chat: Chat, events: GameEvent[], ctx: { world?: World; catalog: CatalogItem[]; done?: string }): QuestEvent[] {
  const out: QuestEvent[] = [];
  const group = new Set(chat.participants.filter((p) => p.status === "group" && !p.monster).map((p) => p.characterId));
  const places = chatPlaces(chat, ctx.world);
  for (const q of activeQuests(log)) {
    const s = currentStep(q);
    if (!s) continue;
    const itemName = s.itemId ? ctx.catalog.find((i) => i.id === s.itemId)?.name : undefined;
    let how: string | undefined;
    if (s.kind === "go" && s.locationId && events.some((e) => e.type === "move" && within(places, e.locationId, s.locationId))) how = "arrived";
    else if (s.kind === "fetch" && itemName && events.some((e) => e.type === "item" && e.delta > 0 && group.has(e.actorId) && sameItem(e.itemName, itemName))) how = `got ${itemName}`;
    else if (s.kind === "deliver" && itemName && events.some((e) => e.type === "item" && e.delta < 0 && group.has(e.actorId) && sameItem(e.itemName, itemName)) && (!s.characterId || presentIn(chat, s.characterId)))
      how = `handed over ${itemName}`;
    else if (
      s.kind === "defeat" &&
      s.monsterId &&
      events.some((e) => e.type === "scene" && e.change === "die" && chat.monsters?.some((m) => m.id === e.characterId && m.monsterId === s.monsterId)) &&
      !standing(s, chat, events)
    )
      how = "defeated";
    else if (seeksGoods(q, s, chat, ctx.world) && events.some((e) => e.type === "thing" && e.change === "hold" && e.reason === FOUND)) how = "found them";
    else if (ctx.done && searchedOut(q, s, chat, events, ctx.done, ctx.world)) how = "found";
    // A small job to be rid of something is done when the last of them falls.
    else if (q.quest.tier === "errand" && !REPORTS.test(s.goal) && !standing(s, chat, events)) {
      const them = new Set(wanted(s, chat).map((m) => m.id));
      if (events.some((e) => e.type === "scene" && e.change === "die" && them.has(e.characterId))) how = "all of them dealt with";
    }
    if (how) out.push(stepDone(q, s, how));
  }
  return out;
}

/** Words for being rid of creatures, and for going back to whoever asked. */
const CLEARS = /\b(clear\w*|kill\w*|slay\w*|eliminat\w*|exterminat\w*|destroy\w*|defeat\w*|rid|hunt\w*|cull\w*|purg\w*|wip\w+ out|driv\w+ (?:out|off|away)|chas\w+ (?:out|off|away)|deal\w* with|put down)\b/i;
const REPORTS = /\b(report(?:s|ing)? (?:back|to|completion|success)|return(?:s|ing)? to|(?:go|come|get) back to|let \S+(?: \S+)? know|tell (?:the|them|her|him))\b/i;
/** "Grab any that look good and return quickly": it isn't done until they are back with it. */
const COMES_BACK = /\breturn(?:s|ing)?\b(?=\s*(?:$|[.,;!]|(?:quickly|soon|swiftly|promptly|safely|at once|before|with)\b))|\b(?:come|get|hurry|head|bring|take|carry)\b[^.]*\bback\b(?=\s*(?:$|[.,;!]|(?:quickly|soon|before|with|safely)\b))/i;
/** Going back to tell whoever asked. */
export const isReport = (s: QuestStep) => REPORTS.test(s.goal);
const ANY_CREATURE = /\b(creatures?|monsters?|beasts?|vermin|pests?|infestation)\b/i;

/** The creatures a step wants gone, of those this adventure has met. */
function wanted(s: QuestStep, chat: Chat): MonsterInstance[] {
  if (s.monsterId) return (chat.monsters ?? []).filter((m) => m.monsterId === s.monsterId);
  if (!CLEARS.test(s.goal)) return [];
  if (ANY_CREATURE.test(s.goal)) return chat.monsters ?? [];
  const words = new Set((s.goal.match(/\p{L}+/gu) ?? []).map((w) => oneOf(w).toLowerCase()));
  return (chat.monsters ?? []).filter((m) => words.has(oneOf(m.sheet.name.split(/\s+/).pop() ?? "").toLowerCase()));
}

const FINDS = /\b(recover\w*|retriev\w*|find\w*|locat\w*|fetch\w*|collect(?:s|ed|ing)?|gather\w*|search\w*|discover\w*|uncover\w*|learn\w*|investigat\w*)\b/i;
/** How many steps the story may add to a quest. */
const EXTRAS = 2;

/** What the story made of the current step: something more to do. Nothing when the quest asks for it already, or has had its share of extras. */
export function moreToDo(q: ChatQuest, now: QuestStep, change: string, id: ID): QuestEvent[] {
  // A note of the game's own, read back as part of the goal.
  const goal = change.replace(/\s*\((?:the )?story changed\)/gi, "").replace(/\s+instead of .*$/i, "").trim();
  if (!goal) return [];
  const known = hiddenSteps(q).find((s) => Math.max(toldBy(goal, s.goal), toldBy(s.goal, goal)) >= 0.5);
  if (known) return [comesToLight(q, known)];
  // A quest written with side matters of its own keeps to those.
  if (hiddenSteps(q).length) return [];
  if (q.quest.steps.filter((s) => s.bonus && !s.hidden).length >= EXTRAS) return [];
  if (q.quest.steps.some((s) => Math.max(toldBy(goal, s.goal), toldBy(s.goal, goal)) >= 0.5)) return [];
  return [{ type: "quest", change: "more", questId: q.quest.id, title: q.quest.title, after: now.id, step: { id, kind: "other", goal: goal[0].toUpperCase() + goal.slice(1), approaches: [] } }];
}

/** Goods nobody named one by one: whatever turns up is some of them. */
const GOODS = /\b(artifacts?|artefacts?|relics?|goods|supplies|valuables|belongings|things|items|salvage|treasures?|loot|wares|heirlooms?|anything|whatever)\b/i;
/** A step a good search of this place settles: finding goods of no particular name, in the place the job is about (the one it names, or where it was asked). */
export function seeksGoods(q: ChatQuest, s: QuestStep, chat: Chat, world?: World): boolean {
  if (!FINDS.test(s.goal) || !GOODS.test(s.goal)) return false;
  const places = chatPlaces(chat, world);
  const said = `${s.goal} ${q.quest.title} ${q.quest.hook}`.toLowerCase();
  const target = s.locationId ?? places.filter((l) => l.name.length > 3 && s.goal.toLowerCase().includes(l.name.toLowerCase())).pop()?.id ?? places.filter((l) => l.name.length > 3 && said.includes(l.name.toLowerCase())).pop()?.id ?? q.quest.locationId;
  return within(places, chat.currentLocationId, target);
}
const GETS = /^\W*(?:\p{L}+ly\s+)?(?:retrieve|recover|fetch|collect|grab|get|pick up|obtain|acquire|take|steal|bring|extract|remove|free|pry|pull|dig|gather|harvest)\b/iu;
/** Being there, or having seen it. */
const GETS_THERE = /\b(?:observ\w*|see(?:s|n)?|saw|spot(?:s|ted)?|look(?:s|ed)?|inspect\w*|examin\w*|reach\w*|enter(?:s|ed)?|arriv\w*|navigat\w*|approach\w*|notic\w*|locat\w*|identif\w*|climb\w*)\b/i;
const HAS_IT = /\b(?:t(?:ook|ake[ns]?)|got|gets|gained|grab\w*|pick(?:s|ed) (?:\S+ ){0,3}up|retriev\w*|recover\w*|fetch\w*|collect\w*|obtain\w*|acquir\w*|extract\w*|remov\w*|free[ds]|pri(?:ed|es)|pull(?:s|ed)|dug|gather\w*|harvest\w*|stole|carri\w*|holds?|has|have|pocket\w*|brought|handed|gave|given|receiv\w*|secur\w*|bought|cut|lift\w*|loosen\w*)\b/i;
const LEARNS = /^\W*(?:\p{L}\S*\s+){0,2}?(?:learn\w*|heard|told|was told|asked|found out|knows?|discover\w*\s+(?:where|that|its|the location)|confirm\w*)\b/iu;
const PROMISES = /\b(?:will|would|going to|promis\w*|offer(?:s|ed)? to|agree[sd]? to|plans? to|intends? to|about to)\b/i;
const BY_TALK = /\b(?:ask|convince|persuade|agree\w*|promise|offer|arrange|negotiate|talk|speak|permission|secure|help|learn|find out|hear|listen|warn|tell)\b/i;
/** Knowing where it is isn't having it, and someone who will do it hasn't yet. */
export function notYet(s: QuestStep, how: string | undefined): boolean {
  const told = how?.trim();
  if (!told) return false;
  if (GETS.test(s.goal) && GETS_THERE.test(told) && !HAS_IT.test(told)) return true;
  return (GETS.test(s.goal) && LEARNS.test(told) && !/\b(?:and|then)\b/i.test(told)) || (PROMISES.test(told) && !BY_TALK.test(s.goal));
}

/** What shows a step done tells of one that was done already ("found the merchant", for handing him the cloth). */
export function oldNews(q: ChatQuest, s: QuestStep, how: string | undefined): boolean {
  const told = how?.trim();
  if (!told) return false;
  // Having found them is not having dealt with them.
  if (/^\W*(?:\p{Lu}\S+ )?(?:has |have )?(locat|found|spot|notic|identif|saw|sight|discover)\w*\b/iu.test(told) && !FINDS.test(s.goal) && !/\b(and|then)\b/i.test(told)) return true;
  const done = q.quest.steps.filter((x) => x.id !== s.id && q.steps[x.id]).map((x) => toldBy(told, x.goal));
  return done.some((n) => n >= 0.5 && n > toldBy(told, s.goal));
}

/** Said to be done, where nothing lately told has a word of it: neither of the goal nor of how it was done. */
export function outOfNowhere(s: QuestStep, how: string | undefined, told: string): boolean {
  const words = `${s.goal} ${how ?? ""}`.toLowerCase().match(/\p{L}{4,}/gu)?.filter((w) => !/^(with|from|that|this|them|they|their|have|been|into|about|where|what|when|source|area|place|find|found|done|investigat\w*|likely|other|more)$/.test(w)) ?? [];
  const said = told.toLowerCase();
  return words.length > 0 && !words.some((w) => new RegExp(`(?<!\\p{L})${w.slice(0, 5)}`, "u").test(said));
}

const CHANGES_HANDS = /\b(exchang|swap|trad|hand|gave|giv|return|deliver|brought|bring|took|tak|receiv|accept|pass|switch|replac|got|get|back)\w*\b/i;
/** A step of handing something over or swapping it needs words of that; talking someone round is not it yet. */
export function noHandover(s: QuestStep, how: string | undefined, text: string, events: GameEvent[]): boolean {
  if (isReport(s) || !/^\W*(exchange|swap|trade|deliver|hand|give|return|bring|pass)\b/i.test(s.goal) || events.some((e) => e.type === "item")) return false;
  return !CHANGES_HANDS.test(how?.trim() || text);
}

/** A step of buying something, with nothing of the sort come by since the quest began: asking what it costs isn't buying it. */
export function notBought(q: ChatQuest, s: QuestStep, chat: Chat, events: GameEvent[]): boolean {
  if (!/^\W*(buy|purchase)\b/i.test(s.goal)) return false;
  const told = chat.messages.map((m) => m.swipes[m.activeSwipe]?.events ?? []);
  const from = Math.max(0, told.findIndex((es) => es.some((e) => e.type === "quest" && e.questId === q.quest.id)));
  const goal = (s.goal.toLowerCase().match(/\p{L}{3,}/gu) ?? []).map((w) => w.replace(/s$/, ""));
  return ![...told.slice(from).flat(), ...events].some((e) => e.type === "item" && e.delta > 0 && (e.itemName.toLowerCase().match(/\p{L}{3,}/gu) ?? []).some((w) => goal.includes(w.replace(/s$/, ""))));
}

/** What shows a bonus step done tells of the step at hand and not a word of the bonus: the report was made, and the wrong one ticked. */
export function tellsOf(s: QuestStep | undefined, bonus: QuestStep, how: string | undefined): boolean {
  const told = how?.trim();
  return !!s && !!told && toldBy(bonus.goal, told) === 0 && toldBy(s.goal, told) > 0;
}
/** ... and that it was handed over or told, as a report is. */
export const madeReport = (s: QuestStep, how: string | undefined): boolean => isReport(s) && !!how && !PROMISES.test(how) && (CHANGES_HANDS.test(how) || /\b(told|tells|report\w*|inform\w*)\b/i.test(how));

/** The same favour in other words: most of what one asks, the other asks too. Reporting back is part of any. */
export function sameFavour(a: { title: string; steps: string[] }, b: { title: string; steps: string[] }): boolean {
  const all = (x: { title: string; steps: string[] }) => [x.title, ...x.steps.filter((s) => !REPORTS.test(s))].join(" ");
  // "Retrieve Resonance Stone" and "Cracked Resonance Stone" are after the same thing.
  const last = (t: string) => t.toLowerCase().match(/\p{L}+/gu)?.pop();
  if (last(a.title) === last(b.title) && Math.min(toldBy(a.title, b.title), toldBy(b.title, a.title)) >= 0.6) return true;
  return Math.max(toldBy(all(a), all(b)), toldBy(all(b), all(a))) >= 0.45;
}

const HANDS_IN = /^\W*(leave|deliver|bring|hand|give|return|drop|turn in|take\b.+\bto)\b/i;
const COUNTS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
/**
 * What a step of bringing something in takes out of the packs, when the telling
 * didn't: what they came by for this quest, and that the step (or, where it only
 * says "it", an earlier one) names. What they had all along stays theirs.
 */
export function handsIn(q: ChatQuest, s: QuestStep, chat: Chat, states: Record<ID, { inventory: Item[] }>, events: GameEvent[]): Action[] {
  const group = new Set(chat.participants.filter((p) => p.characterId === chat.playerCharacterId || p.status === "group").map((p) => p.characterId));
  if (isReport(s) || !HANDS_IN.test(s.goal) || events.some((e) => e.type === "item" && e.delta < 0 && group.has(e.actorId))) return [];
  const told = chat.messages.map((m) => m.swipes[m.activeSwipe]?.events ?? []);
  const from = told.findIndex((es) => es.some((e) => e.type === "quest" && e.questId === q.quest.id));
  if (from < 0) return [];
  const got = [...told.slice(from).flat(), ...events].flatMap((e) => (e.type === "item" && e.delta > 0 && group.has(e.actorId) ? [e] : []));
  const steps = q.quest.steps.filter((x) => !x.bonus);
  const goals = [s.goal, ...(/\b(it|them|these|those)\b/i.test(s.goal) ? steps.slice(0, steps.findIndex((x) => x.id === s.id)).reverse().map((x) => x.goal) : [])];
  const last = (name: string) => norm(name).replace(/\(.*?\)/g, "").replace(/\s+(from|of|in|with|on)\s.*$/, "").trim().split(/\s+/).pop()!.replace(/s$/, "");
  for (const goal of goals) {
    const words = goal.toLowerCase().match(/\p{L}+|\d+/gu) ?? [];
    for (const e of [...got].reverse()) {
      const at = words.findIndex((w) => w.replace(/s$/, "") === last(e.itemName));
      const held = states[e.actorId]?.inventory.find((i) => norm(i.name) === norm(e.itemName) && !i.equipped);
      if (at < 0 || !held) continue;
      const asked = words.slice(Math.max(0, at - 3), at).map((w) => COUNTS[w] ?? Number(w)).filter((n) => n > 0).pop();
      return [{ kind: "lose_item", actor: e.actorId, item: held.name, quantity: Math.min(held.quantity, asked ?? e.delta), reason: `for ${q.quest.title}` }];
    }
  }
  return [];
}

/** Whether this message is from someone who can take a report: whoever asked, or the narrator telling of them. */
export function heardReport(q: ChatQuest, s: QuestStep, m: Chat["messages"][number], chat: Chat): boolean {
  if (!isReport(s) || m.role === "user" || m.role === "system") return true;
  const giver = q.quest.giverId;
  if (m.role === "narrator") return !giver || presentIn(chat, giver);
  if (m.crowdId) return !giver && s.goal.toLowerCase().includes((m.speakerName ?? chat.crowd?.find((c) => c.id === m.crowdId)?.name ?? "").toLowerCase().replace(/^(the|an?)\s+/, ""));
  return !giver || m.characterId === giver;
}

/** Someone or something an errand has you look for, close by: a good search with that in mind finds it. */
export function searchedOut(q: ChatQuest, s: QuestStep, chat: Chat, events: GameEvent[], done: string, world?: World): boolean {
  if (q.quest.tier !== "errand" || !/^\W*(find|locate|look for|search|track down|seek|hunt down|spot|recover|retrieve)\b/i.test(s.goal) || !SEARCHES.test(done)) return false;
  if (!events.some((e) => e.type === "roll" && e.actorId === chat.playerCharacterId && /^(Perception|Investigation|Survival)\b.* vs DC \d+: success/.test(e.label))) return false;
  const near = s.locationId ?? q.quest.locationId;
  if (near && !within(chatPlaces(chat, world), chat.currentLocationId, near)) return false;
  const words = (t: string) => new Set((t.toLowerCase().match(/\p{L}{3,}/gu) ?? []).filter((w) => !SMALL.test(w)).map((w) => w.replace(/s$/, "")));
  // Naming only where you look isn't looking for them.
  const where = words(chatPlaces(chat, world).find((l) => l.id === chat.currentLocationId)?.name ?? "");
  const asked = words(s.goal);
  return [...words(done)].some((w) => asked.has(w) && !where.has(w));
}
const SMALL = /^(find|look\w*|search\w*|the|and|for|who|that|this|with|from|into|near|around|along|someone|somewhere|here|there|they|them|their|his|her|him|she|you|your|are|was|has|have|not|any|all|where|what|place|area|back)$/;

const BRINGS = /\b(deliver\w*|bring\w*|give\w*|hand\w*|take\w* .+ to|return\w*)\b/i;

/**
 * Whether the player only says so: their try failed, or they say they look for
 * something and nothing shows that they found it. What comes of it is for the
 * dice, and for whoever answers.
 */
export function onlySaid(s: QuestStep, events: GameEvent[], you: ID | undefined): boolean {
  const mine = events.flatMap((e) => (e.type === "roll" && e.actorId === you && /: (success|failure|hit|miss)/.test(e.label) ? [/: (success|hit)/.test(e.label)] : (e.type === "contest" || e.type === "stunt") && e.actorId === you ? [e.won] : []));
  if (mine.length) return !mine.some(Boolean) && !events.some((e) => e.type === "item" && e.delta > 0);
  return FINDS.test(s.goal) && !events.some((e) => e.type === "item" && e.delta > 0);
}

/** An errand is paid where it was given: unless it ends in handing something over, they go back and say it's done. */
export const withReport = (steps: string[], giver: string): string[] => (steps.some((s) => REPORTS.test(s)) || BRINGS.test(steps[steps.length - 1] ?? "") ? steps : [...steps, `Report back to ${giver}`]);

/** Any of them alive here. The dead stay in the scene: that they fell is in the messages, and in the events of the one being read. */
const standing = (s: QuestStep, chat: Chat, events: GameEvent[]) => {
  const fell = new Set([...chat.messages.flatMap((m) => m.swipes[m.activeSwipe]?.events ?? []), ...events].flatMap((e) => (e.type === "scene" && e.change === "die" ? [e.characterId] : [])));
  return wanted(s, chat).some((m) => presentIn(chat, m.id) && !fell.has(m.id));
};

/**
 * What the scene itself says is still to do, whatever the telling makes of it:
 * one rat down isn't the cellar cleared, and nobody has reported back while
 * they're still in the cellar. `chat` is the scene after the message, `events` what the message brought.
 */
export function stillToDo(q: ChatQuest, s: QuestStep, chat: Chat, events: GameEvent[], world?: World, /** The names of everyone else in the scene. */ near: string[] = []): boolean {
  // "Leave it at the Guild House" takes being there.
  if (/^\W*(?:leave|drop|put|place|deposit|go|travel|head|walk)\b/i.test(s.goal)) {
    const places = chatPlaces(chat, world);
    const goal = s.goal.toLowerCase();
    const to = places.filter((l) => l.name.length > 3 && new RegExp(`\\b(?:at|to|in|into|inside)\\s+(?:the\\s+)?${l.name.toLowerCase().replace(/^the\s+/, "").replace(/[^\p{L}\p{N} ]/gu, ".")}(?!\\p{L})`, "u").test(goal));
    const now = events.flatMap((e) => (e.type === "move" ? [e.locationId] : [])).pop() ?? chat.currentLocationId;
    if (to.length && !to.some((l) => within(places, now, l.id))) return true;
  }
  if (standing(s, chat, events)) return true;
  if (!REPORTS.test(s.goal) && !COMES_BACK.test(s.goal)) return false;
  // Whoever they are to return to is right here, wherever it was first asked.
  const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const goal = ` ${plain(s.goal)} `;
  if (near.some((n) => [plain(n), plain(callName(n))].some((x) => x.length > 2 && goal.includes(` ${x} `)))) return false;
  const giver = q.quest.giverId;
  return !!q.quest.locationId && chat.currentLocationId !== q.quest.locationId && !(giver && presentIn(chat, giver));
}

const presentIn = (chat: Chat, id: ID) => chat.participants.some((p) => p.characterId === id && isPresent(p));

export const stepDone = (q: ChatQuest, s: QuestStep, how?: string): QuestEvent => ({ type: "quest", change: "step", questId: q.quest.id, title: q.quest.title, stepId: s.id, goal: s.goal, how });

/**
 * After these events, quests whose every step is done are complete: the
 * completion event and the reward (coins and items to the player, XP to
 * everyone in the group, per level).
 */
export function completions(log: QuestLog, chat: Chat, characters: Record<ID, Character>, catalog: CatalogItem[]): { events: QuestEvent[]; rewards: Action[] } {
  const events: QuestEvent[] = [];
  const rewards: Action[] = [];
  for (const q of activeQuests(log)) {
    if (currentStep(q)) continue;
    events.push({ type: "quest", change: "complete", questId: q.quest.id, title: q.quest.title });
    rewards.push(...rewardActions(q.quest, chat, characters, catalog));
  }
  return { events, rewards };
}

export function rewardActions(quest: Quest, chat: Chat, characters: Record<ID, Character>, catalog: CatalogItem[]): Action[] {
  const player = chat.playerCharacterId ? characters[chat.playerCharacterId] : undefined;
  if (!player) return [];
  const why = `for ${quest.title}`;
  const out: Action[] = [];
  if (quest.reward.coins > 0) out.push({ kind: "coins", actor: player.name, amount: `+${quest.reward.coins}`, reason: why });
  for (const id of quest.reward.itemIds) {
    const it = catalog.find((i) => i.id === id);
    if (it) out.push({ kind: "gain_item", actor: player.name, item: it.name, quantity: 1 });
  }
  if (quest.reward.xp > 0)
    for (const p of chat.participants)
      if (p.status === "group" && !p.monster && characters[p.characterId]) out.push({ kind: "xp", actor: characters[p.characterId].name, amount: quest.reward.xp, reason: why, perLevel: true });
  return out;
}

/** Folds new quest events into a copy of a log (for checks that follow on). */
export function withEvents(log: QuestLog, events: GameEvent[], at: number): QuestLog {
  const next = structuredClone(log);
  for (const e of events) if (isQuestEvent(e)) applyQuestEvent(next, e, at);
  return next;
}

// ---------------------------------------------------------------------------
// For the prompts
// ---------------------------------------------------------------------------

export interface QuestNames {
  place: (id?: ID) => string | undefined;
  person: (id?: ID) => string | undefined;
  item: (id?: ID) => string | undefined;
  creature: (id?: ID) => string | undefined;
}

/** One step as a line: the goal, what it points at and the known ways through. */
export function stepLine(s: QuestStep, n: QuestNames): string {
  const at = [n.person(s.characterId), n.item(s.itemId), n.creature(s.monsterId), n.place(s.locationId) && `at ${n.place(s.locationId)}`].filter(Boolean);
  return `${s.goal}${at.length ? ` (${at.join(", ")})` : ""}${s.approaches.length ? `. Known ways: ${s.approaches.join("; ")}` : ""}`;
}

/**
 * The group's quests for the narrator (with the DM's secret notes) or a
 * character (just what they're after).
 */
export function questBriefing(log: QuestLog, n: QuestNames, opts: { secrets: boolean; only?: (q: ChatQuest) => boolean }): string {
  const active = activeQuests(log).filter((q) => !opts.only || opts.only(q));
  if (!active.length) return "";
  return active
    .map((q) => {
      const s = currentStep(q);
      const later = s ? q.quest.steps.slice(q.quest.steps.indexOf(s) + 1).filter((x) => !x.bonus && !q.steps[x.id]) : [];
      const bonus = bonusSteps(q);
      const hidden = opts.secrets ? hiddenSteps(q) : [];
      return [
        `- ${q.quest.title} (${tierInfo(q.quest.tier).label.toLowerCase()}${n.person(q.quest.giverId) ? `, for ${n.person(q.quest.giverId)}` : ""}): ${q.quest.hook}`,
        s ? `  Now: ${stepLine(s, n)}` : "",
        opts.secrets && later.length ? `  After that: ${later.map((x) => x.goal).join("; then ")}` : "",
        bonus.length ? `  On the side, if they like: ${bonus.map((x) => x.goal).join("; ")}` : "",
        hidden.length ? `  Not known to them yet; hint at it where it fits, and let it show when a try of theirs succeeds or they ask the right question: ${hidden.map((x) => stepLine(x, n)).join("; ")}` : "",
        opts.secrets && q.quest.notes.trim() ? `  Secret (for you only; let it come out through the story, never state it outright): ${q.quest.notes.trim()}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");
}
