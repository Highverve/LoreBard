/**
 * Chat engine: turn-taking, streaming generation, DM resolution and message operations.
 * UI components call these; they read/write state through the store.
 */
import { actionNamed, actionsNow, deedsIn, headNoun } from "./itemactions";
import { calledOn, inTurn, sameRef, toldSince, type SpeakerRef } from "./turns";
import { callName } from "./callname";
import { calledOut, withoutTalkOf, isGroup, livesAt, sameLabel, timesMet, worksAs } from "./alike";
import { allHeads, useStore } from "../store";
import type { CatalogItem, CrowdMember, Aim, Chat, Character, FightIntent, GameEvent, ID, Item, Location, Message, MessageRole, Participant, ParticipantState, Quest, QuestEvent, SceneStatus, Settings, TradeLine, TurnMode, TurnPlan, Ware, World } from "../types";
import { newId } from "./defaults";
import { coverWith, streamChat, type ChatMessage } from "./llm";
import { asLeft, knownDefects, toldPlainly, veilOf, type Veil } from "./unknown";
import { talks, tongueOf, voiced } from "./speech";
import { anotherLook, firstLook, metSoFar, namesGiven, strangersIn } from "./strangers";
import { beatOf, activeText, beatEnd, beatPrompt, buildPrompt, copyOf, withoutCopy, wholeSentences, cleanReply, crowdLabel, playerOf, replyLength, type Speaker } from "./prompt";
import { LEFT_BEHIND, endLine, SNEAK, endEvent, fightChange, fightOf, fightsHere, isEndCard, isLatest, kinOf, struckNow, sidesOf, startEvent, stillToAct } from "./combat";
import { SURE_NO, SURE_YES, TRUCE_CHECK, sideHealth, truceDc, byInstinct, natureOf, optionsFor, truceLean, type Option } from "./gameai";
import { canYield, drawLength, isOut, lootOf, settleIntent, STOLEN, PLANTED, takeEvents, theftsIn, yieldsAt, type Weighed } from "./intent";
import { isTried, typeOf } from "./actiontypes";
import { asTheyAre, attributeName, effectNamed, effectOf, rulesOf, helpKey, helpsOn, inPlay, itemRules, questionsIn, roundsOf, rulesFor } from "./rules";
import { trespass, cameToNothing, failedTry, keptOut, BARE_HANDS, applyEvent, asMeant, breaker, catchUp, contest, reach, swapText, deriveStates, findParticipant, isDead, isDown, layAll, isVague, knownPlace, resistOf, resolveActions, spoilsOf, travelTime, type Action, type ResolveContext, type States, sameBeast, turnUp } from "./mechanics";
import { makeStop } from "./landmarkgen";
import { coinShares, doneWith, picksAsActions, picksFrom } from "./share";
import { barredBy, closedNow } from "./access";
import { earned } from "./earned";
import { xpRules } from "./levels";
import { FOUND, holdText, turnsUp, coinsHere, deedRoll, deedText, deriveThings, findHere, groundOf, isClothes, looseMeant, picksUp, theThing, named, thingsAt, type Deed } from "./things";
import { generateThings } from "./thinggen";
import { journeyOf, landmarkKind, nextStop } from "./travel";
import { freeCellNear, layout, lineage, placesOn } from "./map";
import { calendarOf, chatTime, spanLabel, TALK_MINUTES, timeOfDayLabel, travelMinutes, timeEvent } from "./calendar";
import { skyChange } from "./climate";
import { holidayChange, turnText } from "./culture";
import { enchanted, enchantPrice, ENCHANT_MINUTES, freeName, nextUpgrade, upgraded, upgradeMinutes, upgradeParts, upgradePrice } from "./enchant";
import { craftingOf, gather, isEnchanter, merchantRecipes, orderPrice, packsOf, repairPrice } from "./recipes";
import { buyPrice, dealsIn, lineList, openVisit, rates, repairs, sellPrice, shopVisit } from "./shop";
import { changeItemBar, handed, toRepair, worthLeft } from "./itembars";
import { handedOver, saidAndDone, detectAccess, setsDown, walksTo, walksToThing, walksInto, isSpot, decideResponders, detectActions, inventMoves, detectPeople, detectQuests, extractMemories, ATTEMPT_KINDS, takesTurn, carriesOff, detectThings, chooseAction, readAttempt, bearsOn, judge, placeInside, spellEffect, weighIntent, PEACE, answerTruce, readPeace, weighJoining, contestOver, TELLER, type Candidate } from "./dm";
import {
  activeQuests,
  completions,
  currentStep,
  deriveQuestLog,
  asItIs,
  offerableQuests,
  questChecks,
  rewardActions,
  bonusReward, bonusSteps, comesToLight, hiddenSteps, spotted, isReport, moreToDo, noHandover, heardReport, notYet, oldNews, outOfNowhere, handsIn, notBought, tellsOf, madeReport, sameFavour, stepDone, searchedOut, seeksGoods, stillToDo, onlySaid, withReport,
  stepLine,
  withEvents,
  type QuestLog,
  type QuestNames,
} from "./questlog";
import { isNight } from "./climate";
import { writeErrands } from "./errandgen";
import { comesUp, errandsOf, handOver, neededHere, noticeFor, offerOf, plant, plantedIn } from "./errands";
import { peopleHere } from "./population";
import { difficultyOf } from "./difficulty";
import { comeForth } from "./enhance";
import { MOVED_ON, isSheltered, lastRoll, mayCome, outstayed, rollSpawn, spawnRules, whereNow } from "./spawns";
import { DEFAULT_DEATH, atZero, daysSurvived, deathNow, deathRules, fallOf, helpedUp, helperOf, hoursOut, isOver, livingGroup, mend, takeLosses, wakePlace, type DeathEvent } from "./death";
import { comeUpon, unawares, waylaid } from "./ambush";
import { helpFound, helpOnArrival, passedOn } from "./assist";
import { ASKS_ALONG, refusedFor } from "./joining";
import { blamesUnseen, findsTheirs, onGuard, pocketCard } from "./pockets";
import { ownedBy } from "./owners";
import { awarenessOf, caughtBy, readSneak, sneakRoll, watchersOf, type SneakEvent } from "./awareness";
import { arrivalOf, justBack, SHORT_WHILE } from "./visits";
import { childHere, crossesLine, LINE_CROSSED } from "./minors";
import { keepUp } from "./chronicle";
import { ASKS_TO_TRADE, HOURS, JOINS, MONEY, RESTS } from "./cues";
export { ASKS_TO_TRADE };
import { MEMORY_EVERY, newMemory, rememberers } from "./memory";
import { assignPortraits } from "./library";
import { buildFork, resettle } from "./fork";
import { sameName, toldBy, applySceneEvents, buildChat, chatPlaces, chatRoads, placeName, withGone, withoutGone, crowdHere, isPresent, placeOf, PROMOTE_AFTER, type NewStory, worldCast } from "./scene";
import { generateCharacter, generateItems } from "./generate";
import { roll, isDiceExpression } from "./dice";
import { PLAYER, scoreOf } from "./relations";
import { ALIASES, findAbility, findByName, parseAction, targetsFor } from "./commands";
import { blankItem, copyFields, itemsForWorld } from "./items";
import { containerTable, fits, FRESH, wants, worldLoot } from "./loot";
import { bestiaryMatch, isMonsterCharacter, isPeaceful, monstersForWorld, oneOf, withMonsters } from "./monsters";

/** The item catalog a world uses. */
const catalogFor = (worldId?: ID) => itemsForWorld(Object.values(useStore.getState().items), worldId);
/** The monsters a world uses. */
const bestiaryFor = (worldId?: ID) => monstersForWorld(Object.values(useStore.getState().monsters), worldId);


const state = () => useStore.getState();
const isBusy = () => state().generating !== null;

/** Set by Stop so a group round doesn't continue to the next character. */
let stopRequested = false;

function update(chatId: ID, fn: (chat: Chat) => Chat) {
  state().updateChat(chatId, fn);
}

function patchMessage(chatId: ID, messageId: ID, fn: (m: Message) => Message) {
  update(chatId, (c) => ({ ...c, messages: c.messages.map((m) => (m.id === messageId ? fn(m) : m)) }));
}

function patchSwipe(chatId: ID, messageId: ID, swipeIndex: number, patch: { content?: string; events?: GameEvent[]; plan?: TurnPlan }) {
  patchMessage(chatId, messageId, (m) => ({
    ...m,
    swipes: m.swipes.map((s, i) => (i === swipeIndex ? { ...s, ...patch } : s)),
  }));
}

/** These events, with what follows from them: quest steps, and what was earned. */
function followed(chatId: ID, events: GameEvent[]): GameEvent[] {
  events = [...events, ...questFollowUps(chatId, events)];
  const c = context(chatId);
  const more = c.chat ? earned(c.chat, c.characters, c.world, events) : [];
  if (!c.chat || !more.length) return events;
  const states = deriveStates(c.chat, c.characters);
  for (const e of events) applyEvent(states, e, c.characters);
  return [...events, ...resolveActions(more, { chat: c.chat, characters: c.characters, world: c.world, states, catalog: [] })];
}

function appendMessage(chatId: ID, role: MessageRole, content: string, extra: Partial<Message> = {}, events?: GameEvent[]): Message {
  const now = Date.now();
  if (events?.length) events = followed(chatId, events);
  const { world } = context(chatId);
  if (role === "system") content = veilFor(chatId).hide(content);
  // The message's own time (talk, a look around), at the world's time scale as it is now.
  const minutes = Math.round((TALK_MINUTES[role] ?? 0) * calendarOf(world).timeScale * 10) / 10;
  const message: Message = {
    id: newId(),
    role,
    swipes: [{ content, createdAt: now, events }],
    activeSwipe: 0,
    createdAt: now,
    ...(minutes > 0 && { minutes }),
    ...extra,
  };
  update(chatId, (c) => ({ ...c, messages: [...c.messages, message] }));
  if (events) applyMoves(chatId, events);
  // A rest or a journey: the sky may have changed by the end of it.
  if (role === "system" && events?.some((e) => e.type === "time" || e.type === "move")) {
    syncSky(chatId);
    syncRules(chatId);
  }
  return message;
}

/**
 * Puts a card on the latest message when the sky has changed by now: new
 * weather, a new part of the day, a new season, or when a holiday is kept. It belongs to that message,
 * so undoing or rewriting the message takes it along. An adventure without
 * messages gets an opening line with the weather it starts in.
 */
function syncSky(chatId: ID) {
  const { chat, world } = context(chatId);
  if (!chat || !world) return;
  const sky = skyChange(chat, world);
  const events: GameEvent[] = [...(sky ? [sky] : []), ...holidayChange(chat, world)];
  if (!events.length) return;
  const last = chat.messages[chat.messages.length - 1];
  if (!last) appendMessage(chatId, "system", events.map(turnText).filter(Boolean).join(" "), {}, events);
  else patchSwipe(chatId, last.id, last.activeSwipe, { events: [...(last.swipes[last.activeSwipe]?.events ?? []), ...events] });
}

/** Carries the world's rules forward to the end of the story: bars that drift, effects that work and wear off. Kept on the latest message, like the sky. */
function syncRules(chatId: ID) {
  const { chat, characters, world } = context(chatId);
  const last = chat?.messages[chat.messages.length - 1];
  if (!chat || !last) return;
  const events = catchUp({ chat, characters, world, catalog: itemsForWorld(Object.values(state().items), world?.id), states: deriveStates(chat, characters) });
  if (!events.length) return;
  patchSwipe(chatId, last.id, last.activeSwipe, { events: [...(last.swipes[last.activeSwipe]?.events ?? []), ...events] });
  applyMoves(chatId, events);
}

/**
 * Asks the model whatever the effects of these actions hang on ("is the wearer
 * Celestine?"), before they are resolved. Undefined when they hang on nothing.
 */
async function askAhead(chatId: ID, actions: Action[], states: States, signal: AbortSignal): Promise<ResolveContext["yes"]> {
  const { chat, characters, world, settings } = context(chatId);
  if (!chat) return undefined;
  const answers = new Map<string, boolean>();
  for (const a of actions) {
    for (const r of rollsOf(chat, characters, a)) {
      const about = [...new Set(helpsOn(r.who, states[r.who.id]).map((h) => h.with))].filter((x) => !answers.has(helpKey(r.who.id, r.roll, x)));
      if (!about.length) continue;
      const fits = await bearsOn({ chat, characters, world, settings }, r.roll, r.who, about, signal).catch((err) => (console.warn("Judging a roll failed", err), []));
      about.forEach((x, i) => answers.set(helpKey(r.who.id, r.roll, x), !!fits[i]));
    }
    if (a.kind !== "cast" && a.kind !== "use_item" && a.kind !== "equip" && a.kind !== "item_action") continue;
    const who = findParticipant({ chat, characters }, a.actor);
    const act = who && deedOf(a, who, states);
    const wears = a.kind === "equip" || act?.does === "equip";
    const thing = who && (a.kind === "cast" ? findByName(who.spells, a.spell) : findByName(states[who.id]?.inventory ?? [], a.item));
    if (!who || !thing) continue;
    const item = "quantity" in thing ? thing : undefined;
    const asks = item ? [...(act && !wears && !["use", "burst"].includes(act.does ?? "") ? [] : questionsIn(itemRules(item).effects, wears ? "worn" : item.kind === "weapon" ? "hit" : "use")), ...questionsIn(act?.effects, "use")] : questionsIn(thing.effects, "use");
    const target = a.kind !== "equip" && a.target ? findParticipant({ chat, characters }, a.target) : undefined;
    for (const q of asks) if (!answers.has(q)) answers.set(q, await judge({ chat, characters, world, settings }, q, thing, who, target ?? who, signal).catch((err) => (console.warn("Judging an effect failed", err), false)));
  }
  return answers.size ? (q) => !!answers.get(q) : undefined;
}

/** The item's action meant by an action, if it is one. */
function deedOf(a: Action, who: Character, states: States) {
  const item = a.kind === "item_action" ? findByName(states[who.id]?.inventory ?? [], a.item) : undefined;
  return item && a.kind === "item_action" ? actionNamed(actionsNow(item, rulesFor(who)), a.action) : undefined;
}

/** Who rolls in an action, and what for, where something may help or hinder them. */
function rollsOf(chat: Chat, characters: Record<ID, Character>, a: Action): { who: Character; roll: string }[] {
  if (a.kind === "thing") {
    const t = deriveThings(chat, chat.worldId ? state().worlds[chat.worldId] : undefined).things.find((x) => x.thing.id === a.thing);
    const roll = t && deedRoll(t.thing, a.deed);
    const by = roll && findParticipant({ chat, characters }, a.actor);
    return by ? [{ who: by, roll: roll.label }] : [];
  }
  if (a.kind !== "check" && a.kind !== "contest" && a.kind !== "cast" && a.kind !== "item_action") return [];
  const who = findParticipant({ chat, characters }, a.actor);
  if (!who) return [];
  if (a.kind === "item_action") {
    const act = deedOf(a, who, deriveStates(chat, characters));
    const roll = act && `${act.name} the ${a.item}`;
    const at = act?.resist && a.target ? findParticipant({ chat, characters }, a.target) : undefined;
    return !roll || act.does === "inspect" ? [] : at && at.id !== who.id ? [who, at].map((c) => ({ who: c, roll })) : act.ability ? [{ who, roll }] : [];
  }
  if (a.kind === "check") return [{ who, roll: a.label }];
  const target = a.target ? findParticipant({ chat, characters }, a.target) : undefined;
  const known = a.kind === "cast" ? findByName(who.spells, a.spell) : undefined;
  const tried = known && isTried(asMeant(known), rulesFor(who)) ? [{ who, roll: known.name }] : [];
  if (!target || target.id === who.id) return tried;
  if (a.kind === "contest") return [who, target].map((c) => ({ who: c, roll: a.label }));
  return known && resistOf(known, rulesFor(who)) ? [who, target].map((c) => ({ who: c, roll: known.name })) : tried;
}

/** The same for something done from a button or a command: shows that the game is thinking while it asks. */
async function askFirst(chatId: ID, action: Action): Promise<ResolveContext["yes"]> {
  if (!asksSomething(chatId, action)) return undefined;
  const { chat, characters } = context(chatId);
  const abort = new AbortController();
  state().setGenerating({ chatId, messageId: "", abort, phase: "dm" });
  try {
    return await askAhead(chatId, [action], chat ? deriveStates(chat, characters) : {}, abort.signal);
  } finally {
    state().setGenerating(null);
  }
}

/** Whether anything about it is for the model to judge. */
function asksSomething(chatId: ID, action: Action): boolean {
  const { chat, characters } = context(chatId);
  if (chat) {
    const states = deriveStates(chat, characters);
    if (rollsOf(chat, characters, action).some((r) => helpsOn(r.who, states[r.who.id]).length)) return true;
  }
  if (!chat || (action.kind !== "cast" && action.kind !== "use_item" && action.kind !== "equip" && action.kind !== "item_action")) return false;
  const who = findParticipant({ chat, characters }, action.actor);
  if (!who) return false;
  const uses = action.kind === "cast" ? findByName(who.spells, action.spell)?.effects : (() => { const i = findByName(deriveStates(chat, characters)[who.id]?.inventory ?? [], action.item); return i && [...(itemRules(i).effects ?? []), ...(deedOf(action, who, deriveStates(chat, characters))?.effects ?? [])]; })();
  return !!uses?.some((u) => u.only?.trim());
}

/** Words that make a first blow an ambush. */
const SNEAKY = /\b(sneak\w*|stealth\w*|unseen|unnoticed|ambush\w*|backstab\w*|from behind|from the shadows?|creeps?|creeping|quietly|silently|by surprise)\b/i;

/** Your sneaking against the most watchful of them. */
function sneak(chat: Chat, characters: Record<ID, Character>, watchers: Character[], events: GameEvent[]): boolean {
  const me = characters[chat.playerCharacterId ?? ""];
  const watcher = [...watchers].sort((a, b) => b.stats.abilities.wis - a.stats.abilities.wis)[0];
  return !!me && !!watcher && contest(me, "dex", watcher, "wis", SNEAK, events);
}

/** None of them has noticed you, by a roll that was made: for you to sneak, or to see them in time. */
function stillHidden(chat: Chat, characters: Record<ID, Character>, foes: Character[]): boolean {
  const now = awarenessOf(chat);
  return foes.every((f) => now.of(f.id) === "unaware") && (!!now.sneaking || !!unawares(chat, characters, deriveStates(chat, characters))?.passing);
}

/** A first blow struck from hiding. Unseen, only the one you struck is in it (and not even that, if it's dead). */
function ambush(chat: Chat, characters: Record<ID, Character>): GameEvent[] | undefined {
  const me = chat.playerCharacterId;
  const states = deriveStates(chat, characters);
  const struck = struckNow(chat, characters).filter((b) => b.from === me).map((b) => characters[b.to]);
  const up = sidesOf(chat, characters).foes.filter((f) => !isDown(f, states[f.id]));
  if (!struck.length) return undefined;
  const events: GameEvent[] = [];
  // They kept out of sight up to now, and that was rolled already.
  const before = { ...chat, messages: chat.messages.slice(0, -1) };
  const hidden = stillHidden(before, characters, [...up, ...struck]);
  const seen = !hidden && !sneak(chat, characters, up.length ? up : struck, events);
  if (seen) return [...events, startEvent(up)];
  const left = struck.filter((f) => up.includes(f));
  return left.length ? [...events, startEvent(left, true)] : events;
}

/** Marks on the latest message that a fight broke out or ended with it. */
function syncFight(chatId: ID, when: { now?: boolean; over?: boolean } = {}) {
  const { chat, characters, settings } = context(chatId);
  if (!chat || !settings.dmResolveActions) return;
  const change = fightChange(chat, characters, deriveStates(chat, characters), when);
  if (!change) return;
  // The end is a card of its own, with what was earned.
  if (change.change === "end") return closeFight(chatId, change);
  const last = chat.messages[chat.messages.length - 1];
  // Out of sight, or against something that hasn't noticed them so far, a first blow may come as a surprise.
  const before = { ...chat, messages: chat.messages.slice(0, -1) };
  const eyes = awarenessOf(before);
  const mine = !!last.turn && (last.characterId ?? findParticipant({ chat, characters }, last.action && "actor" in last.action ? last.action.actor : undefined)?.id) === chat.playerCharacterId;
  const sly = mine && (!!eyes.sneaking || !!change.ids?.every((id) => eyes.of(id) === "unaware"));
  const extra = change.change === "start" && last.turn && (sly || SNEAKY.test(activeText(last))) ? ambush(chat, characters) : undefined;
  // They hadn't noticed the group: the first blow finds them unready.
  if (!extra && change.change === "start" && last.turn && unawares(before, characters, deriveStates(before, characters))?.ids.some((id) => change.ids?.includes(id))) change.unseen = true;
  // Someone who starts a fight knows what for.
  const aim = change.change === "start" ? last.swipes[last.activeSwipe]?.plan?.aim : undefined;
  patchSwipe(chatId, last.id, last.activeSwipe, { events: [...(last.swipes[last.activeSwipe]?.events ?? []), ...(extra ?? [aim ? { ...change, intent: { aim } } : change])] });
}

/** Adds to what the latest message did. */
function addEvents(chatId: ID, events: GameEvent[]) {
  const { chat } = context(chatId);
  const last = chat?.messages[chat.messages.length - 1];
  if (last && events.length) patchSwipe(chatId, last.id, last.activeSwipe, { events: [...(last.swipes[last.activeSwipe]?.events ?? []), ...events] });
}

/**
 * Reads what a new fight is for, and which bystanders pick a side: once per
 * fight, and only when there are people in it. With `asked`, only whether
 * these bystanders come in now (you called to them).
 */
async function weighFight(chatId: ID, asked?: ID[]) {
  const { chat, characters, world, settings } = context(chatId);
  const fight = chat && fightOf(chat);
  const player = chat && characters[chat.playerCharacterId ?? ""];
  if (!chat || !fight?.foes || !player || stopRequested || (!asked && fight.weighed)) return;
  const states = deriveStates(chat, characters);
  const sides = sidesOf(chat, characters, fight);
  const foes = sides.foes.filter((c) => states[c.id] && !isOut(c, states[c.id], fight.intent));
  const speaks = (c: Character) => talks(chat, characters, c.id, states);
  if (!foes.some(speaks)) return;
  const near = sides.bystanders.filter((c) => !isMonsterCharacter(c) && states[c.id] && !isDown(c, states[c.id]) && (!asked || asked.includes(c.id)));
  if (asked && !near.length) return;
  const last = chat.messages[chat.messages.length - 1];
  const abort = new AbortController();
  state().setGenerating({ chatId, messageId: last.id, abort, phase: "dm" });
  let read: Weighed | undefined;
  try {
    read = await weighIntent({ chat, characters, world, settings, states, player, foes, near, aim: fight.intent?.aim, signal: abort.signal });
  } catch (err) {
    if (!abort.signal.aborted) console.warn("Reading what the fight is for failed; going by how it began", err);
  } finally {
    state().setGenerating(null);
  }
  if (abort.signal.aborted) return;
  const opening = chat.messages.slice(fight.from).flatMap((m) => m.swipes[m.activeSwipe]?.events ?? []);
  const { intent: settled, allies, joins } = settleIntent(read, { characters, states, player, foes, near, opening, given: fight.intent });
  const intent: FightIntent = settled.aim === "spar" ? { ...settled, rounds: fight.intent?.rounds ?? drawLength(settings.contestRounds) } : settled;
  if (!asked) {
    const from = chat.messages[fight.from];
    const known = (e: GameEvent): GameEvent => (e.type === "combat" && e.change === "start" ? { ...e, intent, weighed: true } : e);
    patchSwipe(chatId, from.id, from.activeSwipe, { events: (from.swipes[from.activeSwipe]?.events ?? []).map(known) });
  }
  const join = (list: Character[], side?: "party"): GameEvent[] => (list.length ? [{ type: "combat", change: "join", ...(side && { side }), foes: list.map((c) => c.name), ids: list.map((c) => c.id) }] : []);
  addEvents(chatId, [...join(allies, "party"), ...join(joins)]);
}

/** A contest with a score, or something riding on it, stays what it is however the talk turns. */
const keepsKind = (f: NonNullable<ReturnType<typeof fightOf>>) =>
  !!f.moves && !f.unscored && f.intent?.aim === "spar" && (Object.values(f.points).some((n) => n > 0) || /\b(for (a|an|the|his|her|their|my|your|\d+|who|whoever)|bets?|wagers?|stakes?|winner|loser|prize)\b/i.test(f.intent.detail ?? ""));

/** Gives a match or a brawl moves of its own, for as long as it's that kind of fight. `again`: other ones, on request. */
async function readyMoves(chatId: ID, again: boolean | "stale" = false) {
  const { chat, characters, world, settings } = context(chatId);
  const fight = chat && fightOf(chat);
  const player = chat && characters[chat.playerCharacterId ?? ""];
  if (!chat || !fight?.foes || !player || stopRequested || !canYield(fight.intent) || (fight.moves && !again)) return;
  // A contest moves on: every other round, what can be done in it is thought of anew.
  if (again === "stale" && fight.moves && (fight.intent?.aim !== "spar" || fight.turns - (fight.madeAt ?? 0) < 2)) return;
  const foes = sidesOf(chat, characters, fight).foes;
  const abort = new AbortController();
  state().setGenerating({ chatId, messageId: chat.messages[chat.messages.length - 1].id, abort, phase: "dm" });
  try {
    const { moves, theirs, called, unscored, quiet, ends, doer } = await inventMoves({ chat, characters, world, settings }, fight.intent!, player, foes, [...(fight.moves ?? []), ...(fight.theirs ?? [])].map((m) => m.name), abort.signal, fight.intent?.join ? { quiet: true, called: "Talking round" } : keepsKind(fight) ? { quiet: fight.quiet, called: fight.called } : undefined, fight.ends !== undefined);
    if (abort.signal.aborted || moves.length < 3) return;
    // Kept where the fight became what it is, so another version of a later message doesn't lose them.
    const at = chat.messages[fight.settled];
    const kept = (at.swipes[at.activeSwipe]?.events ?? []).filter((e) => !(e.type === "combat" && e.change === "moves"));
    patchSwipe(chatId, at.id, at.activeSwipe, { events: [...kept, { type: "combat", change: "moves", foes: [], moves, ...(theirs.length && { theirs }), ...(called && { called }), rounds: fight.turns, ...((fight.unscored || unscored) && { unscored: true }), ...(quiet && { quiet: true }), ...((ends ?? fight.ends) !== undefined && { ends: ends ?? fight.ends }), ...((doer ?? fight.doer) && { doer: doer ?? fight.doer }) }] });
  } catch (err) {
    if (!abort.signal.aborted) console.warn("Finding moves for the fight failed; the plain ones will do", err);
  } finally {
    state().setGenerating(null);
  }
}

/** Begins a contest by hand: a debate, a trial, a match, whatever they agree on. */
export async function startContest(chatId: ID, ids: ID[], about: string) {
  const { chat, characters } = context(chatId);
  if (!chat || isBusy() || fightOf(chat)) return;
  const states = deriveStates(chat, characters);
  const foes = ids.map((id) => characters[id]).filter((c) => c && states[c.id] && !isDown(c, states[c.id]));
  const you = characters[chat.playerCharacterId ?? ""];
  if (!foes.length || !you) return state().setError("Pick someone here to be across from.");
  const detail = about.trim().replace(/[.\s]+$/, "");
  const low = Object.fromEntries([you, ...foes].filter((c) => states[c.id]).map((c) => [c.id, yieldsAt(c, states[c.id])]));
  stopRequested = false;
  appendMessage(chatId, "system", `${you.name} and ${foes.map((f) => f.name).join(", ")}: ${detail || "a friendly contest"}.`, {}, [{ ...startEvent(foes, false, { aim: "spar", ...(detail && { detail }), rounds: drawLength(state().settings.contestRounds), low }), weighed: true }]);
  await readyMoves(chatId);
}

/** What was last looked at, so nothing is judged twice. */
const judged = new Map<ID, string>();
/** Ends a contest once what was to end it has come about. True when it did. */
async function refereed(chatId: ID): Promise<boolean> {
  const { chat, characters, world, settings } = context(chatId);
  const fight = chat && fightOf(chat);
  const last = chat?.messages[chat.messages.length - 1];
  if (!chat || !last || !fight?.ends || fight.intent?.aim !== "spar" || stopRequested || chat.messages.length - 1 <= fight.settled) return false;
  const now = `${last.id}|${last.activeSwipe}|${activeText(last)}`;
  if (judged.get(chatId) === now) return false;
  judged.set(chatId, now);
  const abort = new AbortController();
  state().setGenerating({ chatId, messageId: last.id, abort, phase: "dm" });
  let outcome: "victory" | "defeat" | "over" | undefined;
  try {
    const { party, foes } = sidesOf(chat, characters, fight);
    const did = await contestOver({ chat, characters, world, settings }, fight.intent.detail ?? "a contest", fight.ends, party.map((c) => c.name).join(" and ") || youName(chatId), foes.map((c) => c.name).join(" and "), abort.signal);
    outcome = !did ? undefined : did === "both" || fight.doer === "neither" ? "over" : (did === "us") === (fight.doer !== "loses") ? "victory" : "defeat";
  } catch (err) {
    if (!abort.signal.aborted) console.warn("Reading whether the contest is over failed", err);
  } finally {
    state().setGenerating(null);
  }
  if (!outcome || abort.signal.aborted) return false;
  closeFight(chatId, { ...endEvent(chat, characters, fight, outcome, deriveStates(chat, characters)), met: fight.ends });
  return true;
}

/** The combat card's Other moves. */
export async function otherMoves(chatId: ID) {
  if (isBusy()) return;
  stopRequested = false;
  await readyMoves(chatId, true);
}

/** Changes by hand what the fight is for. */
export function setIntent(chatId: ID, aim: Aim, detail?: string) {
  const { chat, characters } = context(chatId);
  const fight = chat && fightOf(chat);
  if (!chat || !fight || isBusy()) return;
  const states = deriveStates(chat, characters);
  const { party, foes } = sidesOf(chat, characters, fight);
  const low = Object.fromEntries([...party, ...foes].filter((c) => states[c.id]).map((c) => [c.id, yieldsAt(c, states[c.id])]));
  const intent: FightIntent = { aim, ...(detail?.trim() && { detail: detail.trim() }), ...(aim === "spar" && { rounds: (fight.intent?.aim === "spar" && fight.intent.rounds) || drawLength(state().settings.contestRounds) }), ...(canYield({ aim }) && { low }) };
  addEvents(chatId, [{ type: "combat", change: "intent", foes: [], intent }]);
  stopRequested = false;
  void readyMoves(chatId);
}

/** Someone's turn just started a fight: what it's for is read, and the next move is yours. */
async function brokeOut(chatId: ID): Promise<boolean> {
  const { chat } = context(chatId);
  if (!chat || !fightOf(chat)) return false;
  await weighFight(chatId);
  await readyMoves(chatId);
  return true;
}

/** What was taken comes back from a thief who was stopped; with you down, they help themselves. */
function settleLoot(chat: Chat, characters: Record<ID, Character>, from: number, end: Extract<GameEvent, { type: "combat" }>): GameEvent[] {
  if (end.intent?.aim !== "steal") return [];
  const states = deriveStates(chat, characters);
  const thefts = theftsIn(chat, characters, from);
  const back = thefts.filter((t) => end.outcome === "victory" && states[t.by] && isDown(characters[t.by], states[t.by]) && characters[t.from]).flatMap((t) =>
    takeEvents(characters[t.by], characters[t.from], t.loot).map((e) => ("reason" in e ? { ...e, reason: `taken back from ${characters[t.by].name}` } : e) as GameEvent),
  );
  const you = characters[chat.playerCharacterId ?? ""];
  const thief = sidesOf(chat, characters, fightOf(chat)).foes.find((f) => states[f.id] && !isDown(f, states[f.id]));
  const loot = end.outcome === "robbed" && !thefts.length && you && thief && isDown(you, states[you.id]) ? lootOf(states[you.id], end.intent.detail) : null;
  return loot && thief ? takeEvents(you, thief, loot) : back;
}

/** Ends the fight with a card of its own, and what it earned under it. */
function closeFight(chatId: ID, end: Extract<GameEvent, { type: "combat" }>) {
  // Talked round, or not: that is what it was about.
  const asked = end.intent?.join;
  if (asked) {
    const { chat, characters } = context(chatId);
    const them = characters[asked];
    const you = chat?.playerCharacterId;
    if (!chat || !them || !you) return;
    const won = end.outcome === "victory";
    const like = scoreOf(deriveStates(chat, characters), asked, you);
    const done = { ...end, beaten: [them.name] };
    return void appendMessage(chatId, "system", endLine(done), {}, [done, { type: "invite", actorId: you, targetId: asked, answer: won ? "yes" : "no", like }, ...(won ? [{ type: "scene", change: "join", characterId: asked } as const] : [])]);
  }
  const { chat, characters, world } = context(chatId);
  const fight = chat && fightOf(chat);
  const back = chat && fight ? settleLoot(chat, characters, fight.from, end) : [];
  if (chat && fight) appendMessage(chatId, "system", endLine(end), {}, [end, ...back, ...spoilsOf(chat, characters, fight.from, world, catalogFor(world?.id), back), ...helpedUp(chat, characters, deriveStates(chat, characters), end, deathRules(world))]);
}

/** Takes away the card a fight ended with, when the message that ended it is about to change. */
function reopenFight(chatId: ID, messageId: ID, anew = false): boolean {
  const chat = state().chats[chatId];
  const next = chat?.messages[chat.messages.findIndex((m) => m.id === messageId) + 1];
  if (!next || !isEndCard(next)) return false;
  const end = next.swipes[next.activeSwipe]?.events?.find((e) => e.type === "combat" && e.change === "end");
  // A truce was agreed on before it was put into words, and other words don't undo it. What met a condition is looked at again once it's told anew.
  if (end?.type === "combat" && (end.outcome === "truce" || (end.met && !anew))) return false;
  update(chatId, (c) => ({ ...c, messages: c.messages.filter((m) => m.id !== next.id) }));
  return true;
}

/**
 * Location, scene and crowd changes are stored on the chat directly (not
 * replayed like HP), so apply them when they happen.
 */
/** Does something to the messages, and undoes what goes with it: a group that was moved by a message is back where it was without it. */
function withScene(chatId: ID, change: () => void) {
  const was = state().chats[chatId];
  change();
  const { chat, characters, world } = context(chatId);
  if (!was || !chat) return;
  // Creatures that are taken out here are still known to the replay.
  const next = resettle(was, chat, { ...withMonsters(was, state().characters), ...characters }, world);
  if (next !== chat) update(chatId, () => next);
}

function applyMoves(chatId: ID, events: GameEvent[]) {
  if (!events.some((e) => e.type === "move" || e.type === "scene" || e.type === "crowd" || e.type === "hours" || e.type === "monster" || e.type === "place")) return;
  update(chatId, (c) => assignPortraits(applySceneEvents(c, events, state().characters), Object.values(state().library)));
}

function reportError(err: unknown, what: string) {
  console.error(err);
  const msg = err instanceof Error ? err.message.replace(/\.?$/, ".") : `${what} failed.`;
  state().setError(`${msg} Is LM Studio's server running with a model loaded?`);
}

/** A chat with everything needed to run it. `characters` includes the chat's monsters. */
function context(chatId: ID) {
  const { chats, characters, worlds, settings } = state();
  const chat = chats[chatId];
  const world = chat?.worldId ? worlds[chat.worldId] : undefined;
  // Whatever is asked of the model from here on is about this story.
  coverWith(() => veilFor(chatId));
  return { chat, characters: inPlay(chat, characters, world), settings, world };
}

/** What nobody in this story knows yet, as it stands now. */
export function veilFor(chatId: ID): Veil {
  const { chats, characters, worlds } = state();
  const chat = chats[chatId];
  const world = chat?.worldId ? worlds[chat.worldId] : undefined;
  return veilOf(chat, inPlay(chat, characters, world), world);
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

/**
 * Streams a reply into swipe `swipeIndex` of `messageId`, then lets the DM
 * resolve any mechanics in it. History is every message before `messageId`.
 */
async function streamInto(chatId: ID, messageId: ID, swipeIndex: number, ref: SpeakerRef, direction?: string, before: Before = {}) {
  const { chat, characters, world, settings: usual } = context(chatId);
  if (!chat) return;
  // Back after a short while: a line or two will do, whatever length is set.
  const again = ref.kind === "narrator" && justBack(chat, world) !== undefined;
  const settings = again ? { ...usual, narratorLength: "brief" as const } : usual;
  const member = ref.kind === "crowd" ? chat.crowd?.find((m) => m.id === ref.id) : undefined;
  const speaker: Speaker | null =
    ref.kind === "narrator"
      ? { kind: "narrator" }
      : ref.kind === "crowd"
        ? member
          ? { kind: "crowd", member }
          : null
        : characters[ref.id]
          ? { kind: "character", character: characters[ref.id] }
          : null;
  if (!speaker) return;
  const name = speaker.kind === "character" ? speaker.character.name : speaker.kind === "crowd" ? crowdLabel(speaker.member.name) : "Narrator";

  const idx = chat.messages.findIndex((m) => m.id === messageId);
  const history = chat.messages.slice(0, idx);
  const states = deriveStates(chat, characters, idx);
  const abort = new AbortController();
  state().setError(null);
  const child = childHere({ ...chat, messages: history }, characters, world);

  // Decide and roll first, so the words are written knowing how it went.
  const turn = speaker.kind === "character" ? await decideTurn(chatId, messageId, idx, speaker.character, states, abort, direction, before) : undefined;
  if (turn) {
    patchSwipe(chatId, messageId, swipeIndex, { events: turn.events, plan: turn.plan });
    for (const e of turn.events) applyEvent(states, e, characters);
  }
  // A turn in a fight is a beat: short. The narrator tells every move, so each is told once.
  const told = chat.messages.find((m) => m.id === chat.messages[idx].told);
  const beat = !!told || (speaker.kind === "character" && !!fightOf({ ...chat, messages: history }));
  const tongue = speaker.kind === "character" ? tongueOf(chat, characters, states, speaker.character.id) : undefined;
  const mute = speaker.kind === "character" && !tongue && isMonsterCharacter(speaker.character);
  if (tongue?.hearers || chat.messages[idx].heard) patchMessage(chatId, messageId, ({ heard: _h, ...m }) => ({ ...m, ...(tongue?.hearers && { heard: tongue.hearers.map((c) => c.id) }) }));
  const base = { chat, history, characters, world, settings, states, direction };
  const mover = told && (characters[told.characterId ?? ""] ?? playerOf(chat, characters, settings).character);
  const { messages, stop } = told && mover
    ? beatPrompt({ ...base, history: history.filter((m) => m.id !== told.id) }, mover, activeText(told), told.action, told.swipes[told.activeSwipe]?.events ?? [])
    : beat && turn && (turn.plan.kind !== "talk" || (mute && !chat.messages[idx].aside)) && speaker.kind === "character"
      ? beatPrompt(base, voiced(speaker.character, tongue), `${turn.plan.label}.`, turn.plan.action, turn.events, !mute)
      : buildPrompt({ ...base, speaker, beat, items: catalogFor(world?.id), bestiary: bestiaryFor(world?.id), quests: beat ? undefined : questsForPrompt(chat, characters, world, idx, speaker.kind === "character" ? speaker.character : speaker.kind === "crowd" ? speaker.member : "narrator"), plan: turn });

  state().setGenerating({ chatId, messageId, abort, phase: "writing" });

  let text = "";
  let ok = false;
  let crossed = false;
  // Stops the writing: you did, or a beat has said its piece.
  let enough = new AbortController();
  abort.signal.addEventListener("abort", () => enough.abort());
  // An old reply written out again is stopped at its first lines and asked for anew, once.
  let copied: string | undefined;
  // Those who live here call each other by name; you and yours go by what you know.
  const veil = veilFor(chatId);
  const local = speaker.kind === "character" && veil.faces.any && chat.participants.some((p) => p.characterId === speaker.character.id && p.status !== "group");
  const write = (messages: ChatMessage[], again = false) =>
      streamChat({
      ...(local && { as: { any: true, hide: veil.among, real: veil.real } }),
      profile: { ...settings.chatModel, maxTokens: beat ? beatOf({ ...chat, messages: history }).maxTokens : replyLength(settings, speaker).maxTokens },
      messages,
      stop,
      signal: enough.signal,
      onToken: (t) => {
        if (enough.signal.aborted) return;
        text += t;
        if (crossesLine(text, child)) {
          crossed = true;
          text = "";
          enough.abort();
        }
        if (!again && !beat && (copied = copyOf(cleanReply(text, name), history))) {
          text = "";
          enough.abort();
        }
        const end = beat ? beatEnd(text) : undefined;
        if (end) {
          text = end;
          enough.abort();
        }
        patchSwipe(chatId, messageId, swipeIndex, { content: cleanReply(text, name) });
      },
    });
  try {
    if (!abort.signal.aborted) await write(messages);
    if (copied && !abort.signal.aborted) {
      enough = new AbortController();
      await write(withoutCopy(messages, copied), true);
    }
    // The note on the place, copied out before the telling starts.
    const about = speaker.kind === "narrator" ? placeOf(chat, world, chat.currentLocationId)?.description.trim() : "";
    const whole = cleanReply(text, name).trim();
    const said = about && about.length > 20 && whole.startsWith(about.replace(/[.]$/, "")) && whole.length > about.length + 80 ? whole.slice(about.length).replace(/^[.\s]+/, "") : whole;
    const final = beat && !abort.signal.aborted ? wholeSentences(said) : !abort.signal.aborted && /[\p{L}\p{N},;][*_]*$/u.test(said) ? wholeSentences(said) : said;
    if (crossed) state().setError(`${LINE_CROSSED} The reply was stopped and thrown away.`);
    else if (final) {
      patchSwipe(chatId, messageId, swipeIndex, { content: final });
      ok = !abort.signal.aborted;
    } else if (!abort.signal.aborted) {
      throw new Error("The model returned an empty reply.");
    }
  } catch (err) {
    reportError(err, "Generation");
  }

  // Drop a swipe that never received any text, so failures don't leave blank bubbles.
  const m = state().chats[chatId]?.messages.find((x) => x.id === messageId);
  if (m && !m.swipes[swipeIndex]?.content.trim()) {
    state().setGenerating(null);
    if (m.swipes.length <= 1) deleteMessage(chatId, messageId);
    else
      withScene(chatId, () =>
        patchMessage(chatId, messageId, (msg) => {
          const swipes = msg.swipes.filter((_, i) => i !== swipeIndex);
          return { ...msg, swipes, activeSwipe: Math.min(msg.activeSwipe, swipes.length - 1) };
        }),
      );
    refleeShown(chatId, messageId);
    return;
  }

  // A name given is known before anything else is read from the words.
  const given = context(chatId);
  const at = given.chat?.messages.findIndex((x) => x.id === messageId) ?? -1;
  const learned = ok && given.chat && at >= 0 ? namesGiven(given.chat, given.characters, given.world, at) : undefined;
  // Someone who fled is gone once it's told.
  if (turn) applyMoves(chatId, turn.events);
  // Your own move was settled before the narrator told it: nothing more to read from the words.
  if (ok && !told && settings.dmResolveActions) {
    state().setGenerating({ chatId, messageId, abort, phase: "dm" });
    await resolveMessage(chatId, messageId, swipeIndex, abort.signal, learned);
  } else if (learned) addEvents(chatId, [learned]);
  lookOver(chatId);
  syncSky(chatId);
  syncRules(chatId);
  syncFight(chatId);
  state().setGenerating(null);
}

/** A turn already settled, to be told in other words. */
interface KeptTurn {
  plan: TurnPlan;
  events: GameEvent[];
}

/** The settled part of a swipe, if its turn was decided before it was written. */
const turnOf = (s?: Message["swipes"][number]): KeptTurn | undefined => (s?.plan ? { plan: s.plan, events: (s.events ?? []).slice(0, s.plan.rolled) } : undefined);

/** Undoes a flight: whoever fled is back where they stood. */
function unflee(chatId: ID, characterId: ID, plan?: TurnPlan) {
  if (plan?.was) update(chatId, (c) => ({ ...c, participants: c.participants.map((p) => (p.characterId === characterId && p.status === "away" ? { ...p, status: plan.was as SceneStatus } : p)) }));
}

/** The shown version tells of a flight: they are gone from the scene again. */
function refleeShown(chatId: ID, messageId: ID) {
  const m = state().chats[chatId]?.messages.find((x) => x.id === messageId);
  const t = m && turnOf(m.swipes[m.activeSwipe]);
  if (t?.plan.kind === "flee") applyMoves(chatId, t.events);
}

/** What a rewrite starts from: the turn as it was settled, and whether to keep, steer or roll it again. */
interface Before {
  turn?: KeptTurn;
  steered?: boolean;
  reroll?: boolean;
}

/** What a cast that won its contest does to its target, read from the spell. */
async function spellTakesHold(caster: Character, action: Action, events: GameEvent[], rules: ResolveContext, settings: Settings, signal: AbortSignal, detail?: string): Promise<GameEvent[]> {
  const won = events.find((e): e is Extract<GameEvent, { type: "contest" }> => e.type === "contest" && e.won);
  const known = action.kind === "cast" ? caster.spells.find((s) => s.name === action.spell) : undefined;
  const spell = known && asMeant(known);
  const target = won && rules.characters[won.targetId];
  // Its own effects say what it does, unless this use was described.
  if (!spell || !target || spell.effect === "damage" || (spell.effects?.length && !detail)) return [];
  try {
    return resolveActions(await spellEffect({ chat: rules.chat, characters: rules.characters, world: rules.world, settings }, caster, target, spell, rules.states, signal, detail), rules);
  } catch (err) {
    if (!signal.aborted) console.warn("Spell effect failed", err);
    return [];
  }
}

/** Whether it crosses their mind to stop: an Intelligence check. */
const seesPeace = (who: Character, rules: ResolveContext) => resolveActions([{ kind: "check", actor: who.id, ability: "int", label: TRUCE_CHECK, dc: truceDc(who) }], rules);
const passed = (events: GameEvent[]) => events.some((e) => e.type === "roll" && e.label.startsWith(TRUCE_CHECK) && /: success/.test(e.label));

/** Rolls what someone chose, from the state just before their turn. A won contest's effect is read from the spell. */
async function rollTurn(chatId: ID, idx: number, who: Character, option: Pick<Option, "label" | "kind" | "action" | "aim">, intent: string, signal: AbortSignal): Promise<KeptTurn> {
  const { chat, characters, world, settings } = context(chatId);
  const states = deriveStates(chat, characters, idx);
  const rules = { chat, characters, world, states, catalog: catalogFor(world?.id), yes: option.action && (await askAhead(chatId, [option.action], states, signal)) };
  // Getting out of a fight takes being quicker than whoever would stop them.
  const chasers = option.kind === "flee" && fightOf(chat) ? sidesOf(chat, characters)[sidesOf(chat, characters).foes.some((f) => f.id === who.id) ? "party" : "foes"].filter((c) => states[c.id] && !isDown(c, states[c.id])) : [];
  const chaser = chasers.sort((a, b) => b.stats.abilities.dex - a.stats.abilities.dex)[0];
  const tried: GameEvent[] = [];
  const caught = !!chaser && !contest(asTheyAre(who, states[who.id]), "dex", asTheyAre(chaser, states[chaser.id]), "dex", "Get away", tried);
  const events: GameEvent[] = caught ? tried : option.action ? [...tried, ...resolveActions([option.action], rules)] : option.kind === "truce" ? seesPeace(who, rules) : [];
  if (option.kind === "truce" && passed(events)) events.push({ type: "combat", change: "offer", foes: [who.name], ids: [who.id] });
  if (option.action) events.push(...(await spellTakesHold(who, option.action, events, rules, settings, signal)));
  const was = option.kind === "flee" ? chat.participants.find((p) => p.characterId === who.id)?.status : undefined;
  return { plan: { label: option.label, kind: option.kind, ...(option.aim && { aim: option.aim }), intent: intent || undefined, action: option.action, rolled: events.length, was }, events };
}

/**
 * What a character or creature does this turn, settled before a word of it is
 * written: the game AI scores what they could do, the model picks as they
 * would (creatures that can't speak go by instinct), and the engine rolls it.
 * Undefined when nothing presses, or it's turned off: the reply is just written.
 */
async function decideTurn(chatId: ID, messageId: ID, idx: number, who: Character, states: States, abort: AbortController, direction: string | undefined, { turn: keep, steered, reroll }: Before): Promise<KeptTurn | undefined> {
  const { chat, characters, world, settings } = context(chatId);
  if (!settings.dmResolveActions || !settings.decideFirst) return undefined;
  // Out of turn in a fight: words only.
  if (chat.messages[idx].aside) return { plan: { label: "Talks", kind: "talk", rolled: 0 }, events: [] };
  // The same turn in other words: the dice stand. Or the same action, with new dice.
  if (keep && !steered) {
    if (!reroll) return keep;
    state().setGenerating({ chatId, messageId, abort, phase: "dm" });
    return rollTurn(chatId, idx, who, keep.plan, keep.plan.intent ?? "", abort.signal);
  }
  const options = optionsFor({ chat, characters, states }, who.id, idx, !!direction?.trim());
  if (!options) return undefined;
  state().setGenerating({ chatId, messageId, abort, phase: "dm" });
  let option: Option;
  let intent = "";
  const sheet = chat.monsters?.find((m) => m.id === who.id)?.sheet;
  if (sheet && !talks(chat, characters, who.id, states) && !direction?.trim()) option = byInstinct(options);
  else
    try {
      ({ option, intent } = await chooseAction({ chat, characters, world, settings }, idx, voiced(who, tongueOf(chat, characters, states, who.id)), options, states, abort.signal, direction));
    } catch (err) {
      if (abort.signal.aborted) return undefined;
      console.warn("Choosing a turn failed; going with the strongest instinct", err);
      option = options[0];
    }
  // They might have struck first, and thought better of it: nothing holds their reply to words.
  if (option.kind === "talk" && options.some((o) => o.aim) && options.every((o) => o.aim || o.kind === "talk")) return undefined;
  // Steered, but to the same thing: the dice stand here too.
  if (keep && keep.plan.label === option.label) return { ...keep, plan: { ...keep.plan, intent: intent || keep.plan.intent } };
  const turn = await rollTurn(chatId, idx, who, option, intent, abort.signal);
  // It didn't cross their mind after all: they do the next best thing.
  const next = option.kind === "truce" && !passed(turn.events) ? options.find((o) => o.kind !== "truce" && o.kind !== "talk") : undefined;
  if (!next) return turn;
  const instead = await rollTurn(chatId, idx, who, next, "", abort.signal);
  return { plan: { ...instead.plan, rolled: turn.events.length + instead.events.length }, events: [...turn.events, ...instead.events] };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const FEELINGS = /\b(warm(er|ed|s|ly)?|cool(er|ed)|feel\w*|trust\w*|fond\w*|affection\w*|grateful|gratitude|friendl\w*|relationship)\b/i;

const POINTS = /\b(point|gestur|nod|motion|indicat|direct|glanc|look|star|gaz|wav|jerk|tilt|incline)\w*\b(?:(?!\band\b)[^.!?;,"]){0,40}?\b(to|toward|towards|at|over|across|down|up|out)\b(?:(?!\band\b)[^.!?;,"])*/g;

/** On a move told in the same words: they came past this before setting out, so it isn't at the new place. */
export function passedBy(said: string, to: string, name: string): boolean {
  const told = said.toLowerCase().split(/(?<=[.!?]["*”]?)\s+|\n+/);
  const last = name.toLowerCase().split(/\s+/).pop() ?? "";
  const went = told.findIndex((s) => goesTo(unspoken(s), to));
  const met = told.findIndex((s) => s.includes(last));
  return met >= 0 && met < went;
}

/** The words name the place, or show someone on their way. */
export function goesTo(said: string, place: string): boolean {
  // "He gestures toward the old quarter" points the way; it takes nobody there.
  said = said.replace(POINTS, " ");
  const words = (place.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((w) => !/^(room|place|street|hall|house)$/.test(w));
  return words.some((w) => said.includes(w)) || /\b(step|walk|head|lead|follow|go|return|climb|descend|cross|pass|emerge|enter|arrive|reach|slip|duck|stride|hurry|push|file|make (your|their|the) way)(e?s|ing|ed)?\b[^.!?"]{0,40}\b(into|in|to|out|back|through|inside|outside|upstairs|downstairs|onto)\b/.test(said);
}

/**
 * Whether someone else's turn takes the group to a place: one sentence of what
 * is told has them on their way, with you or leading you. "She returns to her
 * maps" takes nobody anywhere, nor does a place that is only talked about.
 */
export function takesYou(said: string, place: string, you = ""): boolean {
  const party = new RegExp(`\\b(you|we|us|together|the (?:group|party|others)${you ? `|${escapeRe(you)}` : ""})\\b(?!['’]s)|\\b(?:lead|led|guid|usher)\\w*\\b[^.!?]{0,20}\\bway\\b|\\bfollows? your lead\\b`, "i");
  const named = (place.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((w) => !/^(room|place|street|hall|house)$/.test(w));
  return unspoken(said)
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.toLowerCase().replace(POINTS, " ").replace(TO_YOU, " "))
    .some((s) => party.test(s) && (GOING.test(s) || (ARRIVES.test(s) && named.some((w) => s.includes(w)))));
}
/** "She steps closer to you", "hands it back to you": that comes to you, and takes you nowhere. */
const TO_YOU = /\b(?:to|toward|towards|at|beside|before|behind) (?:you|us|both of you)\b/g;
const GOING = /\b((?:bring|brought|take|took|taking|bringing)s? (?:you|us)|guid(?:es|ed|ing)|(?:you|we) (?:guide|travel)|travel(?:s|l?ed|l?ing)|step|walk|head|lead|led|usher|follow|go|went|return|climb|descend|cross|pass|emerge|enter|arrive|slip|duck|stride|hurry|hurrie|push|file|set|make (?:your|their|the) way)(?:e?s|ing|ed|d)?\b[^.!?"]{0,40}\b(into|in|to|toward|towards|out|back|through|inside|outside|upstairs|downstairs|down|up|along|across|onto)\b/;
const ARRIVES = /\b(arriv|reach|enter|approach|find yoursel|stand (?:in|at|before))/;

/** What the words tell, without what is said in them: directions to a place take nobody there. */
export const unspoken = (said: string) => said.replace(/"[^"]*("|$)|“[^”]*(”|$)/g, " ");

const COUNT = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
const TENS: Record<number, string> = { 30: "thirty", 40: "forty", 50: "fifty", 60: "sixty", 70: "seventy", 80: "eighty", 90: "ninety", 100: "hundred" };
const PROMISED = /\b(i['’]ll|we['’]ll|you['’]ll|he['’]ll|she['’]ll|they['’]ll|will|would|could|if|when|once|after|until|offer(s|ed|ing)?|promis\w+|worth|up to)\b/i;
/** Coins change hands in these words: the sum is in them, or money is and what it was for. */
export function paysIn(told: string, amount: string, reason: string): boolean {
  // "I'll pay twenty if you clear them out" pays nothing yet.
  const said = told.split(/(?<=[.!?;—])\s*/).filter((x) => !(PROMISED.test(x) && MONEY.test(x))).join(" ");
  const n = Math.abs(Number(amount.replace(/[^\d-]/g, ""))) || 0;
  if (n && new RegExp(`\\b(${n}${COUNT[n] ?? TENS[n] ? `|${COUNT[n] ?? TENS[n]}` : ""})\\b`, "i").test(said)) return true;
  const what = (reason.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((w) => !/^(coins?|gold|paid|pays?|paying|bought|buys?|sold|sells?|from|with|piece|some|given|received|what)$/.test(w));
  return MONEY.test(said) && (!what.length || what.some((w) => said.includes(w.slice(0, 5))));
}

/** Words of paying or taking money, whole ones: "robes" rob nobody, and "feel" is no fee. */
export const SPENDS = /\b(pay(?:s|ing|ments?)?|paid|buy(?:s|ing)?|bought|tip(?:s|ped|ping)?|bet(?:s|ting)?|wager(?:s|ed|ing)?|donat(?:es?|ed|ing|ions?)|brib(?:es?|ed|ing)|fined?|fines|tolls?|fees?|bills?|steal(?:s|ing)?|stole|rob(?:s|bed|bing)?)\b/i;
const AGREES = /\b(?:(?:i|we)(?:['’]ll| will)?\s+(?:gladly |happily |just )?(?:take|buy|pay|accept|have)\b(?! a look)|deal|agreed|sold|done|here(?:['’]s| is| are| you)|keep the change|yes|sure|very well|fair enough|al(?:l )?right|ok(?:ay)?|gladly)\b|\b(?:pay|paid|pays|count(?:s|ed)?|hand(?:s|ed)?|give|gives|gave|toss(?:es|ed)?|slides?|slid|put|puts|drop|drops|press|presses)\b[^.!?"]{0,50}\b(?:coins?|money|gold|silver|copper|price|sum)\b/i;
const ASKS_PRICE = /\b(?:how much|what (?:do|does|would|will|is|are|did)\b[^.!?]*\b(?:ask|cost|want|price|charge|worth)|what['’]s (?:the|your) price|(?:the|your) prices?\?)/i;
const TAKES_MONEY = /\b(?:tak(?:es?|ing)|took|pocket(?:s|ed|ing)?|count(?:s|ed|ing)?|collect(?:s|ed|ing)?|accept(?:s|ed|ing)?|sweep(?:s|ing)?|swept|snatch\w*|steal\w*|stole|receiv\w*|slip(?:s|ped)|scoop\w*|part with|hand(?:s|ed)? over|you (?:pay|paid|hand|give|count))\b[^.!?]{0,40}\b(?:coins?|money|payment|gold|silver|copper|purse|sum)\b/i;
/** Someone else's reply takes the player's coins: only if the player agreed to it, or the telling shows the money being taken. A price named is just a price. */
export const costsThem = (before: string, told: string): boolean => TAKES_MONEY.test(unspoken(told)) || (AGREES.test(before) && !ASKS_PRICE.test(before));

/** Something of a trade settled at the card a while ago, told once more: the same coins or goods, going the same way. */
export function tradedBefore(before: Chat["messages"], a: Action, who: ID | undefined, said: string): boolean {
  if (!who || (a.kind !== "coins" && a.kind !== "gain_item" && a.kind !== "lose_item")) return false;
  return before.slice(-10).some((m) =>
    m.swipes[m.activeSwipe]?.events?.some((e) => {
      if (e.type !== "trade" || (e.buyerId !== who && e.merchantId !== who)) return false;
      const buyer = e.buyerId === who;
      if (a.kind === "coins") return Number(String(a.amount).replace(/[^\d-]/g, "")) === (buyer ? e.net : -e.net) && !paysIn(said, String(a.amount), a.reason);
      const came = buyer ? e.bought : e.sold;
      const went = buyer ? e.sold : e.bought;
      return (a.kind === "gain_item" ? came : went).some((x) => sameThing(x.name, a.item));
    }),
  );
}

/** Trying it takes a turn; being told it can't be done doesn't. */
const spends = takesTurn;

/** "the seal" and "Clay Seal": one name holds the other's last word. */
const sameThing = (a: string, b: string) => {
  const last = (s: string) => s.toLowerCase().match(/[\p{L}'-]+/gu)?.pop()?.replace(/s$/, "") ?? "";
  return a.toLowerCase().includes(last(b)) || b.toLowerCase().includes(last(a));
};

/** An object here lit or put out, whose name isn't in the message. */
function otherLight(a: Action, chat: Chat, world: World | undefined, idx: number): boolean {
  if (!(a.kind === "thing" && (a.deed === "light" || a.deed === "douse")) && !(a.kind === "thing_now" && (a.now === "lit" || a.now === "out"))) return false;
  const t = deriveThings(chat, world, idx).things.find((x) => x.thing.id === a.thing)?.thing;
  return !activeText(chat.messages[idx]).toLowerCase().includes(headNoun(t?.name ?? a.thing));
}

/** Something the broad pass found that the player's own try already covers. */
function echoes(a: Action, attempt: Action[], by: (name: string) => ID | undefined, thing: (id: ID) => string | undefined = () => undefined): boolean {
  if (ATTEMPT_KINDS.has(a.kind)) return true;
  return attempt.some((t) => {
    // What they made came with its price in materials and time.
    if (["craft", "fix", "upgrade", "enchant", "extract", "discover", "gather", "butcher"].includes(t.kind)) return ["gain_item", "lose_item", "coins", "wait", "mend", "learn"].includes(a.kind);
    // What they took is counted once; what else they picked up with it still counts.
    if (a.kind === "gain_item") {
      const names = t.kind === "thing" && t.deed === "take" ? [thing(t.thing) ?? t.thing] : t.kind === "swap" && !t.all ? (t.take ?? []).map((x) => x.name) : undefined;
      if (names?.length && !names.some((n) => sameThing(n, a.item))) return false;
    }
    if (t.kind === "swap" || (t.kind === "thing" && t.deed === "take")) return (a.kind === "gain_item" || a.kind === "coins") && (!a.actor || a.actor === t.actor || a.actor.toLowerCase() === t.actor.toLowerCase() || by(a.actor) === t.actor) && (a.kind !== "coins" || !String(a.amount).trim().startsWith("-"));
    if (t.kind === "stunt") return ["heal", "damage", "enemy_attack", "condition", "thing_now", "resource", "dies"].includes(a.kind);
    if (t.kind === "item_action") return ["heal", "damage", "enemy_attack", "condition"].includes(a.kind) || (a.kind === "lose_item" && sameThing(a.item, t.item));
    // Slipped to someone: the dice say whether it got there.
    if (t.kind === "contest" && t.label === "Plant") return a.kind === "gain_item" || a.kind === "lose_item";
    if (t.kind !== "use_item" && t.kind !== "cast") return false;
    if (a.kind === "heal" || a.kind === "damage" || a.kind === "enemy_attack") return true;
    return a.kind === "lose_item" && t.kind === "use_item" && a.item.toLowerCase() === t.item.toLowerCase();
  });
}

/** What the words may still add to a turn that was settled first: not another go at the dice. */
function pastPlan(actions: Action[], turn: KeptTurn, who: Character, characters: Record<ID, Character>, chat: Chat): Action[] {
  const used = new Set(turn.events.flatMap((e) => (e.type === "item" && e.delta < 0 ? [e.itemName.toLowerCase()] : [])));
  const acted = turn.plan.kind !== "talk";
  const me = (name: string) => findParticipant({ chat, characters }, name)?.id === who.id;
  return actions.filter((a) => {
    switch (a.kind) {
      case "cast":
      case "use_item":
      case "consume":
      case "enemy_attack":
      case "damage":
      case "heal":
      case "resource":
      case "dies":
      case "xp":
        return false;
      case "check":
      case "contest":
      case "condition":
        return !acted;
      case "gain_item":
      case "coins":
        return turn.plan.action?.kind !== "snatch";
      case "lose_item":
        if (turn.plan.action?.kind === "snatch") return false;
        return !used.has(a.item.toLowerCase());
      case "leave":
        return turn.plan.kind !== "flee" || !me(a.who);
      case "enter":
        return turn.plan.kind !== "flee" || characters[who.id]?.name !== a.who;
      case "monster_add":
      case "move":
        // Led off to somewhere: that's where the story goes on.
        if (a.kind === "move" && turn.plan.action?.kind === "haul") return true;
        return false;
      case "wait":
      case "rest":
        // Nobody leads the group away, or brings more foes, in the middle of this.
        return false;
      default:
        return true;
    }
  });
}

/** Asks the DM what mechanically happened in a message and attaches the resolved events. */

async function resolveMessage(chatId: ID, messageId: ID, swipeIndex: number, signal: AbortSignal, learned?: GameEvent) {
  // (Kept apart from what the words did: that is put in their place whole.)
  if (learned) patchSwipe(chatId, messageId, swipeIndex, { events: [...(context(chatId).chat?.messages.find((m) => m.id === messageId)?.swipes[swipeIndex]?.events ?? []), learned] });
  const { chat: written, characters, world, settings } = context(chatId);
  // Read with the real names in it, so its words can be matched to things.
  const chat = written && toldPlainly(written, veilFor(chatId));
  if (!chat || chat.participants.length === 0) return;
  const idx = chat.messages.findIndex((m) => m.id === messageId);
  if (idx < 0) return;
  try {
    const states = deriveStates(chat, characters, idx);
    // A turn settled before it was written: its results stand, and the words only add to them.
    const turn = turnOf(chat.messages[idx].swipes[swipeIndex]);
    for (const e of turn?.events ?? []) applyEvent(states, e, characters);
    const actor = chat.messages[idx].characterId ? characters[chat.messages[idx].characterId!] : undefined;
    const acted = !!turn && turn.plan.kind !== "talk";
    // A beast's turn holds nothing else to find.
    const settled = !!turn && !!actor && !talks(chat, characters, actor.id, states);
    const dmCtx = { chat, characters, world, settings, bestiary: bestiaryFor(world?.id) };
    // Everything is asked side by side: the model reads and writes several at once in little more time than one.
    // The player's own try is asked for on its own, at the same time: the broad pass tends to miss it.
    const mine = chat.messages[idx].role === "user" && actor && !isDown(actor, states[actor.id]) ? actor : undefined;
    const early = settled || acted || !chat.worldId ? undefined : askQuests({ chat, characters, world, settings }, idx, questsAt(chat, characters, world, idx, deriveQuestLog(chat, idx)).args, signal);
    // Telling of a place left a moment ago puts nothing and nobody new in it.
    const again = chat.messages[idx].role === "narrator" && justBack(chat, world) !== undefined;
    const scenery = Promise.all(
      settled || acted
        ? []
        : [
            detectPeople(dmCtx, idx, signal).catch((err): Action[] => (signal.aborted || console.warn("People pass failed", err), [])),
            again ? [] : detectThings(dmCtx, idx, signal).catch((err): Action[] => (signal.aborted || console.warn("Objects pass failed", err), [])),
            detectAccess(dmCtx, idx, signal).catch((err): Action[] => (signal.aborted || console.warn("Access pass failed", err), [])),
          ],
    );
    const [all, attempt] = await Promise.all([
      settled ? [] : detectActions(dmCtx, idx, states, signal),
      mine ? readAttempt(dmCtx, idx, mine, states, signal).catch((err) => (signal.aborted || console.warn("Reading the player's try failed", err), null)) : null,
    ]);
    // Healing comes from an item or an action someone has, never from saying so (the narrator may).
    const heals = (a: Action) => a.kind === "heal" || (a.kind === "resource" && /^(hp|health|hit points?)$/i.test(a.resource.trim()) && !String(a.amount).trim().startsWith("-"));
    // What the player writes they do to someone wounds nobody by itself: that takes an attack, and its dice. In a match no words do, and its moves are its only dice.
    const sport = fightOf(chat)?.intent?.aim === "spar";
    const byWord = (a: Action) => (sport && (a.kind === "check" || a.kind === "contest")) || (a.kind === "damage" || a.kind === "enemy_attack") && (sport || (chat.messages[idx].role === "user" && (a.kind === "enemy_attack" || findParticipant({ chat, characters }, a.target)?.id !== chat.playerCharacterId)));
    const found = all.filter((a) => !byWord(a));
    const cured = !!attempt && !attempt.length && found.some(heals);
    const told = chat.messages[idx].role === "narrator" ? found : found.filter((a) => !heals(a));
    // Staying out of sight is rolled against those who are here, not against a number.
    const now = awarenessOf(chat, idx);
    const hides = mine && !fightOf(chat) ? readSneak(saidAndDone(chat.messages[idx].swipes[swipeIndex].content), now, watchNames(chat, characters), !!attempt?.some(isStealth)) : undefined;
    if (hides || (mine && now.sneaking && !fightOf(chat))) for (const list of [attempt, told]) for (let i = (list?.length ?? 0) - 1; i >= 0; i--) if (isStealth(list![i])) list!.splice(i, 1);
    const sneaks = hides?.does === "start" ? { group: !!hides.group } : hides?.does === "stop" ? undefined : now.sneaking;
    const mechanics = attempt ? [...attempt, ...told.filter((a) => !echoes(a, attempt, (n) => findParticipant({ chat, characters }, n)?.id, (id) => deriveThings(chat, world, idx).things.find((t) => t.thing.id === id)?.thing.name))] : told;
    // Walking to a place next door, by its name, takes them there, whether or not the model noticed.
    if (mine && !fightOf(chat) && !mechanics.some((a) => a.kind === "move" || a.kind === "leave")) {
      const to = walksTo(saidAndDone(chat.messages[idx].swipes[swipeIndex].content).done, chatPlaces(chat, world), chat.currentLocationId);
      if (to) mechanics.push({ kind: "move", location: to.name });
    }
    // Walking up to what stands in the next room takes them there, and no further: a far place counts only if they name it.
    if (mine && !fightOf(chat)) {
      const { done } = saidAndDone(chat.messages[idx].swipes[swipeIndex].content);
      const all = chatPlaces(chat, world);
      const scene = deriveThings(chat, world, idx);
      const to = walksToThing(done, all, chat.currentLocationId, (id) => thingsAt(scene, id).map((t) => t.thing.name));
      const i = mechanics.findIndex((a) => a.kind === "move");
      const far = mechanics[i];
      const named = far?.kind === "move" && done.toLowerCase().includes(far.location.toLowerCase().replace(/^the /, ""));
      if (to && i < 0 && !mechanics.some((a) => a.kind === "leave")) mechanics.push({ kind: "move", location: to.name });
      else if (to && i >= 0 && !named) mechanics[i] = { kind: "move", location: to.name };
      // A room of this building the map doesn't have yet is found by walking into it.
      // (The model at times names the building they're already in.)
      const stays = far?.kind === "move" && knownPlace(chat, world, far.location)?.id === chat.currentLocationId;
      const room = !to && (i < 0 || stays) && !mechanics.some((a) => a.kind === "leave") ? walksInto(done, all, chat.currentLocationId) : undefined;
      if (room && stays) mechanics[i] = { kind: "move", location: room };
      else if (room) mechanics.push({ kind: "move", location: room });
    }
    const picked: string[] = [];
    // "I light the lantern": what they plainly do to a thing they carry is done. In a fight there is time for one thing.
    let handled = false;
    const doer = mine ?? (chat.messages[idx].role === "character" && !settled && !acted && actor && !isDown(actor, states[actor.id]) ? actor : undefined);
    if (doer && states[doer.id])
      for (const { item, action } of deedsIn(saidAndDone(chat.messages[idx].swipes[swipeIndex].content).done, states[doer.id].inventory, rulesFor(doer), thingsAt(deriveThings(chat, world, idx), chat.currentLocationId).map((t) => t.thing.name))) {
        const does: Action = { kind: "item_action", actor: doer.id, item: item.name, action: action.id, ...(action.free && { free: true }) };
        const i = mechanics.findIndex((a) => a.kind === "use_item" && sameName(a.item, item.name));
        if (i >= 0) mechanics[i] = does;
        else if (!fightOf(chat) || action.free || !mechanics.some(spends)) mechanics.push(does);
        if (action.turns) handled = true;
      }
    // Their own lantern was meant: a lamp of the room that nobody named stays as it is.
    if (handled) for (let i = mechanics.length - 1; i >= 0; i--) if (otherLight(mechanics[i], chat, world, idx)) mechanics.splice(i, 1);
    // Set down on the desk, it's on the desk, not in their pack.
    if (mine)
      for (const { item, quantity, where } of setsDown(saidAndDone(chat.messages[idx].swipes[swipeIndex].content).done, states[mine.id].inventory, thingsAt(deriveThings(chat, world, idx), chat.currentLocationId).map((t) => t.thing.name))) {
        const i = mechanics.findIndex((a) => a.kind === "lose_item" && sameThing(a.item, item.name));
        const set: Action = { kind: "lose_item", actor: mine.id, item: item.name, quantity, reason: `set down on ${where}` };
        if (i >= 0) mechanics[i] = set;
        else mechanics.push(set);
      }
    // Handing over what they already have isn't getting another: it leaves their pack.
    if (mine && GIVES.test(chat.messages[idx].swipes[swipeIndex].content))
      for (const [i, a] of mechanics.entries()) {
        if (a.kind !== "gain_item" || findParticipant({ chat, characters }, a.actor)?.id !== mine.id) continue;
        const own = states[mine.id].inventory.find((x) => sameName(x.name, a.item));
        if (own && givesAway(chat.messages[idx].swipes[swipeIndex].content, own.name)) mechanics[i] = { kind: "lose_item", actor: a.actor, item: own.name, quantity: Math.min(own.quantity, a.quantity ?? 1), reason: "handed over" };
      }
    // What they pick up off the floor is the very thing that lies there, whatever it was called.
    const they = chat.messages[idx].role === "character" && chat.messages[idx].characterId !== chat.playerCharacterId ? characters[chat.messages[idx].characterId ?? ""] : undefined;
    const ground = they && deriveThings(chat, world, idx);
    if (they && ground && states[they.id] && !isMonsterCharacter(they)) {
      const theirs = (a: Action) => "actor" in a && findParticipant({ chat, characters }, a.actor ?? "")?.id === they.id;
      const { items, dresses } = picksUp(ground, chat.currentLocationId, saidAndDone(chat.messages[idx].swipes[swipeIndex].content).done, they.id, chat.participants.flatMap((p) => (p.characterId !== they.id && isPresent(p) && characters[p.characterId] ? [callName(characters[p.characterId].name)] : [])));
      if (items.length) {
        for (let i = mechanics.length - 1; i >= 0; i--) {
          const a = mechanics[i];
          if ((a.kind === "gain_item" && theirs(a) && (isClothes(a.item) || items.some((x) => sameThing(x.name, a.item)))) || (a.kind === "lose_item" && items.some((x) => sameThing(x.name, a.item) || isClothes(a.item))) || (dresses && a.kind === "equip" && theirs(a))) mechanics.splice(i, 1);
        }
        picked.push(...items.map((x) => x.name));
        mechanics.push(...items.map((x): Action => ({ kind: "gain_item", actor: they.id, item: x.name, quantity: x.quantity })));
      }
      // Dressed in what was lying here, now or a moment ago.
      const had = states[they.id].inventory.filter((i) => i.kind === "armor" && !i.equipped && chat.messages.slice(Math.max(0, idx - 6), idx).some((m) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "item" && e.actorId === they.id && e.delta > 0 && e.itemName === i.name)));
      const wear = dresses ? [...items.filter((i) => i.kind === "armor"), ...had].map((i) => i.name) : [];
      for (const name of wear) if (!mechanics.some((a) => a.kind === "equip" && theirs(a) && sameThing(a.item, name))) mechanics.push({ kind: "equip", actor: they.id, item: name, equipped: true });
    }
    // Held out to someone, and they take it: it's theirs now.
    const prior = chat.messages[idx - 1];
    if (chat.messages[idx].role !== "user" && chat.messages[idx].characterId !== chat.playerCharacterId && prior?.role === "user" && prior.characterId === chat.playerCharacterId && prior.characterId && states[prior.characterId])
      for (const { item, quantity } of handedOver(activeText(prior), activeText(chat.messages[idx]), states[prior.characterId].inventory))
        if (!mechanics.some((a) => a.kind === "lose_item" && sameThing(a.item, item.name)) && !prior.swipes[prior.activeSwipe]?.events?.some((e) => e.type === "item" && e.delta < 0 && sameName(e.itemName, item.name)))
          mechanics.push({ kind: "lose_item", actor: prior.characterId, item: item.name, quantity, reason: "handed over" });
    const [people = [], things = [], access = []] = await scenery;
    // A reply about a closed door isn't a way through it: it takes them in only if it lets them in, or they're hauled there.
    const hauled = turn?.plan.action?.kind === "haul";
    const through = (a: Action) => {
      if (a.kind !== "move" || hauled || chat.messages[idx].role === "user") return true;
      const to = knownPlace(chat, world, a.location);
      const bar = to && barredBy(chat, world, to.id);
      return !bar || access.some((x) => x.kind === "access" && x.open && (x.place === bar.id || x.place === to.id));
    };
    // Both may have noticed what was put into the player's hands.
    const read = [...access, ...mechanics.filter(through), ...people, ...things.filter((t) => !handled || !otherLight(t, chat, world, idx)).filter((t) => t.kind !== "gain_item" || !mechanics.some((a) => a.kind === "gain_item" && sameThing(a.item, t.item)))];
    // On a move, whoever and whatever they came past first is left behind.
    const goes = read.find((a) => a.kind === "move");
    if (goes?.kind === "move") for (const a of read) if (a.kind === "crowd_add" || a.kind === "thing_add") a.behind = passedBy(activeText(chat.messages[idx]), goes.location, a.kind === "crowd_add" ? a.name : a.thing.name);
    const actions = turn && actor ? pastPlan(read, turn, actor, characters, chat) : read;
    if (signal.aborted) return;
    // Characters use their own spells and items on their own turns only.
    const msg = chat.messages[idx];
    const speakerId = (msg.role === "character" || msg.role === "user") && msg.characterId ? msg.characterId : msg.role === "system" ? undefined : null;
    // Drop pickups that just happened in the previous few messages (the DM re-reading context).
    const recentGains = new Set(
      chat.messages
        .slice(Math.max(0, idx - 3), idx)
        .flatMap((m) => m.swipes[m.activeSwipe]?.events ?? [])
        .flatMap((e) => (e.type === "item" && e.delta > 0 ? [`${e.actorId}|${e.itemName.toLowerCase()}`] : [])),
    );
    // A dozen apples picked a while ago aren't picked again because someone speaks of them.
    const sameLot = (who: ID, item: string, n: number) =>
      n > 1 && chat.messages.slice(Math.max(0, idx - 12), idx).some((m) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "item" && e.actorId === who && e.delta === n && sameName(e.itemName, item)));
    // Drop a feeling change the DM already recorded for this pair in the last few messages (it re-reads them).
    const recentFeelings = chat.messages
      .slice(Math.max(0, idx - 4), idx)
      .flatMap((m) => m.swipes[m.activeSwipe]?.events ?? [])
      .flatMap((e) => (e.type === "relation" ? [`${e.actorId}|${e.targetId}|${Math.sign(e.delta)}`] : []));
    // Drop a blow that was already counted a moment ago: same person, same cause (the DM re-reading context).
    // Coins that changed hands a moment ago, or couldn't: the reply that pockets them isn't paid again.
    const recentCoins = chat.messages
      .slice(Math.max(0, idx - 2), idx)
      .flatMap((m) => m.swipes[m.activeSwipe]?.events ?? [])
      .flatMap((e) => (e.type === "coins" ? [`${e.actorId}|${e.delta}`] : e.type === "note" ? (/has only \d+ coins?(?: to give)?, not (\d+)/.exec(e.text)?.slice(1).map((n) => `short|${n}`) ?? []) : []));
    const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{4,}/g) ?? []);
    const recentHurts = chat.messages
      .slice(Math.max(0, idx - 3), idx)
      .flatMap((m) => m.swipes[m.activeSwipe]?.events ?? [])
      .flatMap((e) => (e.type === "hp" && e.delta < 0 ? [{ id: e.actorId, words: words(e.reason) }] : []));
    const traded = chat.messages
      .slice(Math.max(0, idx - 2), idx)
      .flatMap((m) => m.swipes[m.activeSwipe]?.events ?? [])
      .flatMap((e) => (e.type === "trade" ? [e.buyerId, e.merchantId] : []));
    const said = (msg.swipes[msg.activeSwipe]?.content ?? "").toLowerCase();
    const looted = chat.messages
      .slice(Math.max(0, idx - 2), idx)
      .flatMap((m) => m.swipes[m.activeSwipe]?.events ?? [])
      .flatMap((e) => ((e.type === "item" || e.type === "coins") && e.delta > 0 && /^(from |picked up)/.test(e.reason ?? "") ? [e] : []));
    // What was stolen a moment ago: telling of it, or gloating, moves nothing a second time. Giving it away does.
    const stolen = chat.messages
      .slice(Math.max(0, idx - 4), idx)
      .flatMap((m) => m.swipes[m.activeSwipe]?.events ?? [])
      .flatMap((e) => (e.type === "item" && e.reason.startsWith(STOLEN) ? [e.itemName] : e.type === "coins" && e.reason.startsWith(STOLEN) ? [String(-e.delta)] : []));
    // And what was slipped to someone: telling of it moves it no second time.
    const planted = chat.messages.slice(Math.max(0, idx - 4), idx).flatMap((m) => m.swipes[m.activeSwipe]?.events ?? []).flatMap((e) => (e.type === "item" && e.delta > 0 && e.reason.startsWith(PLANTED) ? [{ to: e.actorId, name: e.itemName }] : []));
    const partsWith = /\b(giv(e|es|ing)|gave|hands? (it|them|him|her|back|over|the|\w+ (the|back))|handed|return(s|ed|ing)?|offer(s|ed|ing)?|drop(s|ped)?|toss(es|ed)?|throws?|threw|puts?|leaves?|sells?|sold|(tak(es?|ing)|took|snatch\w*|grab\w*|wrest\w*) .{0,40}\bback)\b/.test(said);
    const lying = deriveThings(chat, world, idx);
    const you = callName(characters[chat.playerCharacterId ?? ""]?.name ?? "").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ".");
    const handed = new RegExp(`\\b(hand(s|ed|ing)|giv(es|ing)|gave|toss(es|ed|ing)?|throws?|threw|pass(es|ed|ing)|press(es|ed)|offer(s|ed|ing)|slid(es?)?|hold(s|ing)? (it|them|one) out|here, take)\\b|\\b(${you || "you"}|you)\\b (\\w+ )?(tak(e|es|ing)|took|pocket(s|ed)?|grab(s|bed)?|pick(s|ed)? up|gather(s|ed)?|scoop(s|ed)?)\\b`).test(said);
    const taken = /\b(tak(es?|ing)|took|pockets?|pocketed|grab(s|bed|bing)?|snatch(es|ed)?|pick(s|ed)? (it |them )?up|gather(s|ed)?|scoop(s|ed)?|pull(s|ed)? (it |them )?out|(slips?|slipped|tucks?|tucked|stuff(s|ed)?|slings?|slung|drops?) \w+.{0,30}\b(into|in|over|under|around)|keeps?|helps? (herself|himself|themsel\w+) to|lifts? (it|them|out)|claims?|collects?)\b/.test(said);
    const refused = chat.messages
      .slice(Math.max(0, idx - 2), idx)
      .flatMap((m) => m.swipes[m.activeSwipe]?.events ?? [])
      .flatMap((e) => (e.type === "note" ? [e.text.toLowerCase()] : []));
    // The narrator telling of a journey the game has just made: its hours are counted already.
    const before = chat.messages[idx - 1];
    const travelled = msg.role === "narrator" && !!before?.swipes[before.activeSwipe]?.events?.some((e) => e.type === "move");
    const creature = isMonsterCharacter(actor);
    const inFight = !!fightOf(chat);
    const movedLately = chat.messages.slice(Math.max(0, idx - 6), idx).some((m) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "move"));
    // Someone bedded down a moment ago, by the story's clock: the next to speak sleeps the same sleep.
    let since = 0;
    const rested = chat.messages
      .slice(Math.max(0, idx - 10), idx)
      .reverse()
      .some((m, back) =>
        [...(m.swipes[m.activeSwipe]?.events ?? [])].reverse().some((e) => {
          if (e.type !== "time") return false;
          if (/rest$/.test(e.reason) && (e.reason.startsWith("long") ? since < 240 : back < 3 && since < 30)) return true;
          since += e.minutes;
          return false;
        }),
      );
    const hours = new RegExp(`${HOURS.source}|\\b(${calendarOf(world).dayParts.map((p) => escapeRe(p.name)).join("|")})\\b`, "i");
    const figures = [...(chat.crowd ?? []).map((m) => m.name), ...chat.participants.map((p) => characters[p.characterId]?.name ?? ""), ...actions.flatMap((a) => (a.kind === "crowd_add" || a.kind === "monster_add" ? [a.name] : []))].filter(Boolean);
    // A table across the room, or the people at it, are no place of their own.
    const noPlace = (to: string) => !knownPlace(chat, world, to) && (isSpot(to) || figures.some((n) => sameName(n, to)));
    const player = characters[chat.playerCharacterId ?? ""];
    const withYou = new RegExp(`\\b(you\\w*|we|us|our|together${player ? `|${escapeRe(callName(player.name))}` : ""})\\b`, "i");
    // Asked, they were asked in so many words, and it was rolled. Of their own accord, only someone who likes you comes along.
    const mayJoin = (who: string) => {
      const c = findParticipant({ chat, characters }, who);
      return !chat.playerCharacterId || !c || (msg.characterId === c.id && scoreOf(states, c.id, chat.playerCharacterId) >= 6 && !refusedFor(chat, world, c.id, scoreOf(states, c.id, chat.playerCharacterId)));
    };
    const fresh = actions.filter((a) => {
      if (again && (a.kind === "crowd_add" || a.kind === "thing_add")) return false;
      if (a.kind === "move" && noPlace(a.location)) return false;
      if (a.kind === "leave" && a.destination && noPlace(a.destination)) return false;
      // Someone else on their way ("the fishers hurry past") takes nobody along.
      if (a.kind === "move" && msg.role === "character" && !withYou.test(said)) return false;
      // Time passes only where the words say so, and a night isn't slept twice.
      if (a.kind === "rest" && (rested || !RESTS.test(said))) return false;
      if (a.kind === "wait" && (!hours.test(said) || (rested && msg.role !== "user" && !/\b(hours?|days?|weeks?) later\b/.test(said)))) return false;
      // Nobody mends or is blessed by the telling: that takes an action, an item, or the story naming it.
      if (a.kind === "condition" && a.add) {
        const good = effectNamed(rulesOf(world), a.condition);
        if (good?.good && (msg.role === "user" || !said.includes(good.name.toLowerCase().replace(/(ing|ed)$/, "")))) return false;
      }
      // A slice eaten isn't the pie lost.
      if (a.kind === "lose_item" && (!a.reason || /\b(us(e|ed|es|ing)|eat\w*|ate|dr[aiu]nk\w*|consum\w*|finish\w*)\b/i.test(a.reason)) && chat.messages.slice(Math.max(0, idx - 2), idx + 1).some((m) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "wear" && e.reason === "used" && sameThing(e.itemName, a.item)))) return false;
      // Handed to someone: it's in their hands, not lying about as well.
      // What lies there as an item is no object of the room as well, nor is the pile of it.
      if (a.kind === "thing_add" && ((lying.holds[groundOf(chat.currentLocationId)]?.items ?? []).some((i) => sameName(i.name, a.thing.name)) || (/\b(?:pile|heap|bundle|clothes|clothing|garments?)\b/i.test(a.thing.name) && looseMeant(lying, chat.currentLocationId, "clothes", "").length))) return false;
      if (a.kind === "thing_add" && actions.some((b) => b.kind === "gain_item" && sameName(b.item, a.thing.name))) return false;
      // A rubbing of the plate isn't the plate.
      if (a.kind === "gain_item" && msg.role === "user" && thingsAt(lying, chat.currentLocationId).some((t) => sameName(t.thing.name, a.item)) && !carriesOff(said)) return false;
      // The way here was counted when you set out.
      if (a.kind === "wait" && movedLately && /\bway (to|there|back|here)\b/i.test(a.reason ?? "")) return false;
      // Naming your price isn't being paid it: coins come to you from what's here, a sale, or someone else's telling.
      if (a.kind === "coins" && msg.role === "user" && !String(a.amount).trim().startsWith("-") && findParticipant({ chat, characters }, a.actor)?.id === chat.playerCharacterId && !coinsHere(lying, chat.currentLocationId) && !actions.some((b) => b.kind === "lose_item")) return false;
      // Nobody pays without a word of it: that's an older payment, read again.
      if (a.kind === "coins" && msg.role === "user" && !paysIn(said, String(a.amount), a.reason) && !AGREES.test(said) && !SPENDS.test(said)) return false;
      // Held up for a buyer to see, it isn't used.
      if (a.kind === "use_item" && msg.role === "character" && actions.some((b) => b.kind === "gain_item" && sameThing(b.item, a.item))) return false;
      // What was paid a while ago isn't paid again.
      if (a.kind === "coins" && msg.role !== "user" && !paysIn(said, String(a.amount), a.reason)) return false;
      // "Say, twenty for both?" has cost nobody anything yet.
      if (a.kind === "coins" && msg.role !== "user" && String(a.amount).trim().startsWith("-") && findParticipant({ chat, characters }, a.actor)?.id === chat.playerCharacterId && !costsThem(before?.role === "user" ? activeText(before) : "", said)) return false;
      // Warmer feelings aren't paid out in coins.
      if (a.kind === "coins" && FEELINGS.test(a.reason) && !MONEY.test(said)) return false;
      // What you try is yours to say: nobody else's words roll it for you.
      if (a.kind === "check" && msg.role === "character" && findParticipant({ chat, characters }, a.actor ?? "")?.id === chat.playerCharacterId && msg.characterId !== chat.playerCharacterId) return false;
      // Joining the group takes words to that effect (a merchant pitching wares isn't joining anyone).
      if (travelled && (a.kind === "wait" || a.kind === "move")) return false;
      // Stepping back in a fight finds no new place (getting away is Escape).
      if (inFight && a.kind === "move" && !knownPlace(chat, world, a.location)) return false;
      // A creature's doings never take the group along, pass the hours or open a shop.
      if (creature && (a.kind === "wait" || a.kind === "move" || a.kind === "rest" || a.kind === "trade" || a.kind === "enter")) return false;
      // A shop opens when you ask for one, in your message or the one being answered: nobody's wares come up by themselves.
      if (a.kind === "trade") {
        const from = msg.role === "user" ? idx : [1, 2, 3, 4].map((n) => idx - n).find((i) => chat.messages[i]?.role === "user") ?? -1;
        const asked = from >= 0 && ASKS_TO_TRADE.test(activeText(chat.messages[from]));
        if (!asked || chat.messages.slice(from, idx).some((m) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "shop"))) return false;
      }
      // You don't go shopping with yourself.
      if (a.kind === "trade" && findParticipant({ chat, characters }, a.actor)?.id === chat.playerCharacterId) return false;
      // Someone who only talks of a place hasn't taken the group there.
      if (a.kind === "move" && msg.role === "character" && !takesYou(activeText(msg), a.location, player && callName(player.name))) return false;
      if (a.kind === "join_group" && (!JOINS.test(said) || !mayJoin(a.who))) return false;
      if (traded.length && (a.kind === "coins" || a.kind === "gain_item" || a.kind === "lose_item")) {
        const c = findParticipant({ chat, characters }, a.actor);
        if (c && traded.includes(c.id)) return false;
      }
      if (tradedBefore(chat.messages.slice(0, idx), a, "actor" in a && a.actor ? findParticipant({ chat, characters }, a.actor)?.id : undefined, said)) return false;
      // Refused a moment ago, because it isn't here: the reply doesn't hand it over after all.
      if ((a.kind === "gain_item" || a.kind === "coins") && findParticipant({ chat, characters }, a.actor)?.id === chat.playerCharacterId && refused.some((t) => (a.kind === "coins" ? t.includes("no coins here") : t.includes(`no ${a.item.toLowerCase().replace(/^(the|a|an)\s+/, "")} here`)))) return false;
      // Read from their own words already.
      // Told of again, by them or someone else: they have them already.
      if (a.kind === "gain_item" && isClothes(a.item)) {
        const id = findParticipant({ chat, characters }, a.actor)?.id;
        if (chat.messages.slice(Math.max(0, idx - 4), idx).some((m) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "item" && e.actorId === id && e.delta > 0 && (e.item?.kind === "armor" || states[id ?? ""]?.inventory.some((i) => i.kind === "armor" && i.name === e.itemName))))) return false;
      }
      if (a.kind === "gain_item" && picked.length) {
        if (picked.includes(a.item)) return true;
        if (isClothes(a.item)) return false;
      }
      // It lies here already: nobody puts down the next best thing that sounds like it.
      if (a.kind === "lose_item" && msg.role !== "user") {
        const c = findParticipant({ chat, characters }, a.actor);
        if (c && !states[c.id]?.inventory.some((i) => i.name.toLowerCase() === a.item.trim().toLowerCase()) && findHere(lying, chat.currentLocationId, a.item)) return false;
      }
      // Telling what's in the chest puts it in nobody's pack: that takes handing it over, or taking it (for you, your taking it).
      if ((a.kind === "gain_item" || a.kind === "coins") && msg.role !== "user" && !handed && (!taken || findParticipant({ chat, characters }, a.actor)?.id === chat.playerCharacterId)) {
        if (a.kind === "gain_item" ? findHere(lying, chat.currentLocationId, a.item) : coinsHere(lying, chat.currentLocationId)) return false;
      }
      // Taken from here by someone a moment ago: the next one to speak doesn't get the same things again, unless they're handed over.
      if (a.kind === "gain_item" || a.kind === "coins") {
        const id = findParticipant({ chat, characters }, a.actor)?.id;
        const n = a.kind === "coins" ? Number(String(a.amount).replace(/[^\d-]/g, "")) || 0 : 0;
        const given = actions.some((b) => (a.kind === "coins" ? b.kind === "coins" && Number(String(b.amount).replace(/[^\d-]/g, "")) === -n : b.kind === "lose_item" && b.item.toLowerCase() === a.item.toLowerCase()));
        if (id && !given && looted.some((e) => e.actorId !== id && (a.kind === "coins" ? e.type === "coins" && n > 0 : e.type === "item" && (e.itemName.toLowerCase().includes(a.item.toLowerCase()) || a.item.toLowerCase().includes(e.itemName.toLowerCase()))))) return false;
      }
      if (a.kind === "coins") {
        const n = Number(String(a.amount).replace(/[^\d-]/g, "")) || 0;
        if (recentCoins.includes(`short|${Math.abs(n)}`) || recentCoins.includes(`${findParticipant({ chat, characters }, a.actor)?.id}|${n}`)) return false;
      }
      if (a.kind === "damage") {
        const id = findParticipant({ chat, characters }, a.target)?.id;
        const w = words(a.reason);
        return !recentHurts.some((h) => h.id === id && [...w].some((x) => h.words.has(x)));
      }
      if (planted.length && (a.kind === "gain_item" || a.kind === "lose_item")) {
        const id = findParticipant({ chat, characters }, a.actor)?.id;
        if (planted.some((p) => sameThing(p.name, a.item) && (a.kind === "gain_item" ? p.to === id : id === chat.playerCharacterId))) return false;
      }
      if (stolen.length && (a.kind === "gain_item" || a.kind === "lose_item" || a.kind === "coins") && (!partsWith || /\b(stol|steal|theft|thie)/i.test(("reason" in a && a.reason) || ""))) {
        if (a.kind === "coins" ? stolen.includes(String(a.amount).replace(/\D/g, "")) : stolen.some((n) => sameName(n, a.item) || n.toLowerCase().includes(a.item.toLowerCase()))) return false;
      }
      if (a.kind === "relationship") {
        const from = findParticipant({ chat, characters }, a.actor)?.id;
        // Nobody noticed: missing something is no reason to think it was you, however the turn told of it.
        if (a.amount < 0 && blamesUnseen({ ...chat, messages: chat.messages.slice(0, idx + 1) }, characters, from, a.reason)) return false;
        const to = a.target === PLAYER ? PLAYER : findParticipant({ chat, characters }, a.target)?.id;
        return !recentFeelings.includes(`${from}|${to}|${Math.sign(a.amount)}`);
      }
      if (a.kind !== "gain_item") return true;
      const c = findParticipant({ chat, characters }, a.actor);
      if (c && msg.role !== "user" && sameLot(c.id, a.item, a.quantity ?? 1)) return false;
      return !c || ![...recentGains].some((k) => k.startsWith(`${c.id}|`) && (k.endsWith(a.item.toLowerCase()) || a.item.toLowerCase().includes(k.split("|")[1])));
    });
    for (const a of await layOut(dmCtx, idx, fresh, signal)) fresh.splice(fresh.indexOf(a), 1);
    if (signal.aborted) return;
    const after = structuredClone(states);
    const time = chatTime(chat, world, idx + 1);
    const rules = { chat, characters, world, states: after, catalog: catalogFor(world?.id), bestiary: bestiaryFor(world?.id), now: time, ...(mine && sneaks && { sneaks }), told: chat.messages[idx].role === "user" ? toldLately(chat, idx, placeOf(chat, world, chat.currentLocationId)) : undefined, yes: await askAhead(chatId, fresh, states, signal), round: roundsOf(chat, idx + 1) + (mine && attempt?.some(spends) && fightOf(chat) && !msg.turn ? 1 : 0) };
    const kept = keepOut(chat, characters, world, fresh, time);
    // "Lyra takes the first watch".
    const guard = fresh.some((a) => a.kind === "rest") ? guardNamed(activeText(msg), chat, characters) : undefined;
    if (guard) for (const a of fresh) if (a.kind === "rest") a.watch = guard;
    const resolved = fresh.length ? resolveActions(fresh, { ...rules, mayWake: msg.role === "user" && !inFight }, { ignoreOutsiders: true, speakerId }) : [];
    resolved.push(...kept);
    if (mine && !inFight && hides) resolved.push(...stealsAway({ chat, characters, world, states: after }, hides, now, resolved));
    // What someone else opens is theirs to look into: you do that by opening it yourself.
    if (msg.role === "character") for (const e of resolved) if (e.type === "thing" && e.change === "set") delete e.look;
    if (mine && cured) resolved.push({ type: "note", text: `${mine.name} has nothing on hand that heals` });
    if (mine && attempt?.[0]) resolved.push(...(await spellTakesHold(mine, attempt[0], resolved, rules, settings, signal, msg.swipes[msg.activeSwipe]?.content)));
    if (mine && !inFight) {
      const active = Object.values(deriveQuestLog(chat, idx)).filter((q) => q.status === "active");
      const step = active.some((q) => { const s = currentStep(q); return !!s && seeksGoods(q, s, chat, world); });
      // A search that finds what an errand asks for has found enough.
      if (!active.some((q) => { const s = currentStep(q); return !!s && searchedOut(q, s, chat, resolved, activeText(msg), world); })) resolved.push(...turnsUp({ chat: { ...chat, messages: chat.messages.slice(0, idx) }, place: placeOf(chat, world, chat.currentLocationId), events: resolved, done: activeText(msg), catalog: rules.catalog, level: after[mine.id]?.level ?? 1, sought: step, world, help: () => helpFound({ chat, characters, world, states: after, catalog: rules.catalog }, []) }));
    }
    resolved.splice(0, resolved.length, ...(await withFresh(chatId, resolved, signal)));
    const quests = signal.aborted ? [] : await questStage({ chat, characters, world, settings }, idx, [...(turn?.events ?? []), ...resolved], after, signal, !settled && !acted, early);
    // The reward told of and the reward the quest pays are the same coins.
    const reward = quests.find((e) => e.type === "coins" && e.actorId === chat.playerCharacterId && e.delta > 0);
    if (reward?.type === "coins") resolved.splice(0, resolved.length, ...resolved.filter((e) => e.type !== "coins" || e.delta !== reward.delta));
    const events = [...resolved, ...quests];
    const more = signal.aborted ? [] : earned({ ...chat, messages: chat.messages.slice(0, idx) }, characters, world, [...(turn?.events ?? []), ...events]);
    if (more.length) {
      const then = structuredClone(states);
      for (const e of events) applyEvent(then, e, characters);
      events.push(...resolveActions(more, { ...rules, states: then }));
    }
    // They tried something: in a fight, that was their turn.
    if (mine && mechanics.some(spends)) patchMessage(chatId, messageId, (m) => ({ ...m, turn: true }));
    if (events.length) {
      patchSwipe(chatId, messageId, swipeIndex, { events: [...(turn?.events ?? []), ...(learned ? [learned] : []), ...events] });
      applyMoves(chatId, events);
    }
  } catch (err) {
    if (!signal.aborted) console.warn("DM resolution failed", err);
  }
}

const isStealth = (a: Action) => a.kind === "check" && a.label === "Stealth";
/** What those who could notice you are called by. */
const watchNames = (chat: Chat, characters: Record<ID, Character>) => [
  ...chat.participants.filter((p) => isPresent(p) && p.status === "scene" && !p.monster && characters[p.characterId]).map((p) => callName(characters[p.characterId].name)),
  ...crowdHere(chat).map((m) => m.name.replace(/^(?:the|an?)\s+/i, "")),
];

/** What the player's words do to who has noticed them, beside what else came of them. */
function stealsAway(at: Parameters<typeof sneakRoll>[0], hides: NonNullable<ReturnType<typeof readSneak>>, now: ReturnType<typeof awarenessOf>, did: GameEvent[]): GameEvent[] {
  const me = at.chat.playerCharacterId ?? "";
  if (hides.does === "stop") return [{ type: "sneak", on: false, actorId: me }];
  const group = hides.does === "start" ? !!hides.group : !!(now.sneaking?.group || hides.group);
  // A blow is a matter of its own, and so is slipping through a door that is watched.
  if (did.some((e) => (e.type === "roll" && / vs .+ \(AC /.test(e.label)) || e.type === "hp" || (e.type === "sneak" && e.on))) return [];
  // Come to another place: those there have their look once the group stands in it.
  if (did.some((e) => e.type === "move")) return [{ type: "sneak", on: true, ...(group && { group }), actorId: me }];
  // Whoever was robbed had their roll.
  const not = did.flatMap((e) => (e.type === "contest" && e.actorId === me ? [e.targetId] : []));
  return withTrust(at.chat, at.characters, at.world, sneakRoll(at, { group, not, odds: hides.odds, was: now }));
}

/** Putting something into someone else's hands. */
/** Whether it's this thing they give: by its name, or as "it". What was bought a moment ago isn't given back by warming one's hands. */
export function givesAway(words: string, item: string): boolean {
  const last = item.toLowerCase().replace(/\s*\([^)]*\)/g, "").match(/[\p{L}'-]+/gu)?.pop()?.replace(/s$/, "") ?? "";
  return GIVES.test(words) && ((last.length > 2 && words.toLowerCase().includes(last)) || /\b(it|them|these|those|this|that)\b/i.test(saidAndDone(words).done));
}
const GIVES = /\b(giv(e|es|ing)|gave|hand(s|ed|ing)? (it|them|him|her|the|this|that|over|back|\p{Lu}\p{L}*)|pass(es|ed|ing)? (it|them|him|her|the)|deliver\w*|(put|place|lay|laid|press|drop|set)(s|es|ed|ting)?\b[^.!?]{0,80}\b(hands?|palms?|arms|lap|fingers))\b/iu;

/** What the story (not the player) has said lately, and where it stands. */
const toldLately = (chat: Chat, idx: number, place?: Location) =>
  [place?.name ?? "", place?.description ?? "", ...chat.messages.slice(Math.max(0, idx - 12), idx).filter((m) => m.role === "narrator" || m.role === "character").map(activeText)].join("\n");

/** Messages after coming to a place in which its errands may still be written, should that fail at first. */
const NEWLY = 6;

/**
 * Makes ready the place the story is at, the first time it's there: objects of
 * its own, and a small quest or two to come across. Coming back at another time
 * of day, other people are about. It's kept on the latest message, like the
 * sky. False when it was stopped meanwhile; what fails is tried again next turn.
 */
async function settleIn(chatId: ID): Promise<boolean> {
  changeOfHours(chatId);
  wildlife(chatId);
  lendHand(chatId);
  const { chat, world, settings } = context(chatId);
  const place = placeOf(chat, world, chat?.currentLocationId);
  if (!chat || !world || !place || !chat.messages.length || fightOf(chat)) return true;
  const scene = deriveThings(chat, world);
  // Only a spot on the road where something lay in wait: nothing to furnish.
  if (place.between?.spot) return true;
  const bare = settings.furnish && !place.things?.length && !scene.furnished.has(place.id);
  const came = arrivalOf(chat, world);
  const log = deriveQuestLog(chat);
  const own = questBook(chat.worldId).some((q) => q.locationId === place.id && !log[q.id]);
  const quiet = settings.placeErrands && !own && chat.messages.length - (came?.at ?? 0) <= NEWLY && !plantedIn(chat).some((p) => p.placeId === place.id);
  if (!bare && !quiet) return true;
  const abort = new AbortController();
  const failed = (what: string) => (err: unknown) => {
    if (!abort.signal.aborted) console.warn(`${what} failed`, err);
    return [];
  };
  state().setGenerating({ chatId, messageId: "", abort, phase: "dm" });
  try {
    const now = chat.messages.slice(-2).map(activeText).join("\n") || chat.scenario || "";
    const places = chatPlaces(chat, world);
    const { kind, room } = peopleHere(chat, world);
    const crowd = crowdHere(chat).map((m) => m.name);
    const [made, errands] = await Promise.all([
      bare ? generateThings({ settings, world, places, place, count: 3, avoid: thingsAt(scene, place.id).map((t) => t.thing.name), now, signal: abort.signal }).catch(failed("Furnishing the place")) : [],
      quiet
        ? writeErrands({ settings, world, places, place, count: kind.most >= 6 ? 2 : 1, people: room > 0 || crowd.length > 0, crowd, avoid: [...Object.values(log).map((q) => q.quest.title), ...plantedIn(chat).map((p) => p.title)], now, peace: !difficultyOf(chat, rulesOf(world)).combat, signal: abort.signal }).catch(failed("Writing errands for the place"))
        : [],
    ]);
    const later = context(chatId);
    const last = later.chat?.messages.slice(-1)[0];
    if (!abort.signal.aborted && later.chat && last) {
      // The pick someone just worked with is theirs, and no part of the place.
      const has = deriveStates(later.chat, later.characters);
      const packs = later.chat.participants.filter(isPresent).flatMap((p) => has[p.characterId]?.inventory ?? []);
      const things = made.filter((t) => !packs.some((i) => sameName(i.name, t.name)));
      const events: GameEvent[] = things.length ? [{ type: "thing", change: "add", placeId: place.id, things, arrival: true }] : [];
      // Something tucked away lies in a thing nobody has looked into yet.
      const boxes = [...thingsAt(scene, place.id).filter((t) => t.thing.holds && !t.filled && !t.broken).map((t) => t.thing), ...things.filter((t) => t.holds)];
      let left = room;
      const had = new Set([...Object.values(log).map((q) => q.quest.title), ...plantedIn(chat).map((p) => p.title)].map((t) => t.trim().toLowerCase()));
      for (const e of errands) {
        // Asked for something else, it may still write the same one again.
        if (had.has(e.title.trim().toLowerCase())) continue;
        if (e.found === "person" && !crowd.some((n) => sameName(n, e.name)) && left-- <= 0) continue;
        events.push(...plant(e, { world, placeId: place.id, box: e.found === "item" ? boxes.shift() : undefined }));
      }
      if (events.length) {
        patchSwipe(chatId, last.id, last.activeSwipe, { events: [...(last.swipes[last.activeSwipe]?.events ?? []), ...events] });
        applyMoves(chatId, events);
      }
    }
  } finally {
    state().setGenerating(null);
  }
  return !abort.signal.aborted;
}

/** Quests whose giver is dead, and who asks them now. */
function questsLeft(chat: Chat, characters: Record<ID, Character>, states: States, world: World | undefined, log: QuestLog): QuestEvent[] {
  const heard = Object.values(log).filter((q) => ["offered", "active", "declined"].includes(q.status)).map((q) => ({ quest: q.quest, known: q.status !== "declined" }));
  const unheard = [...asItIs(chat, questBook(chat.worldId)), ...plantedIn(chat).map((p) => p.quest)].filter((q) => !log[q.id]).map((quest) => ({ quest, known: false }));
  return passedOn(chat, characters, states, world, [...heard, ...unheard]);
}

/** What the game does for the group without being asked: what it lacks is near where it arrives, and the quests of the dead go on. */
function lendHand(chatId: ID) {
  const { chat, characters, world, settings } = context(chatId);
  if (!chat?.messages.length || !world || !settings.dmResolveActions || fightOf(chat)) return;
  const states = deriveStates(chat, characters);
  addEvents(chatId, [...helpOnArrival({ chat, characters, world, states, catalog: catalogFor(world.id) }), ...questsLeft(chat, characters, states, world, deriveQuestLog(chat))]);
}

/** What the active quests say, to tell which creatures belong to them. */
const questWords = (chat: Chat) => Object.values(deriveQuestLog(chat)).filter((q) => q.status === "active").map((q) => JSON.stringify(q.quest)).join(" ").toLowerCase();

/**
 * The creatures of a place come and go: the ones that have been about long
 * enough move on, and every few hours the place rolls for new ones, whether
 * the group just came, came back or stayed.
 */
function wildlife(chatId: ID) {
  const { chat, characters, world, settings } = context(chatId);
  if (!chat?.messages.length || !settings.dmResolveActions || fightOf(chat)) return lookOver(chatId);
  const states = deriveStates(chat, characters);
  const now = chatTime(chat, world);
  const old = outstayed(chat, world, now);
  const quests = old.size ? questWords(chat) : "";
  const here = chat.participants.flatMap((p) => (p.monster && p.status === "scene" && states[p.characterId] && !isDown(characters[p.characterId], states[p.characterId]) ? (chat.monsters?.find((m) => m.id === p.characterId) ?? []) : []));
  const leave = here.filter((m) => old.has(m.id) && !quests.includes(m.sheet.name.toLowerCase()));
  const events: GameEvent[] = leave.map((m) => ({ type: "scene", change: "leave", characterId: m.id, reason: MOVED_ON, auto: true }));

  const at = whereNow(chat, world, bestiaryFor(world?.id), now);
  const last = at && lastRoll(chat, world, at.place.id);
  const due = at && (last === undefined || now - last >= spawnRules(world).hours * 60);
  // Nothing walks in on those who stay in a house full of people.
  if (at && due && !(last !== undefined && last >= (arrivedAt(chat, world) ?? -Infinity) && isSheltered(at))) {
    const rolled = rollSpawn(at);
    const come = rolled ? turnUp({ chat, characters, world, states, catalog: catalogFor(world?.id) }, rolled, leave.map((m) => m.id)) : [];
    events.push({ type: "spawn", placeId: at.place.id, ...(come.length && rolled && { found: rolled.sheet.name }) }, ...come);
  }
  if (events.length) {
    addEvents(chatId, events);
    applyMoves(chatId, events);
  }
  lookOver(chatId);
  keepLow(chatId);
}

/** Makes out whoever is here and new to you, as well as the dice let you. */
function lookOver(chatId: ID) {
  const { chat, characters, world } = context(chatId);
  if (!chat?.messages.length) return;
  if (!chat.met) return update(chatId, (c) => ({ ...c, met: metSoFar(c) }));
  if (!strangersIn(chat, characters, world).size) return;
  const e = firstLook({ chat, characters, world, states: deriveStates(chat, characters) });
  if (e) addEvents(chatId, [e]);
}

/** Another look at someone you couldn't make out before. */
export function lookAgain(chatId: ID, id: ID) {
  const { chat, characters, world } = context(chatId);
  if (!chat || isBusy() || stopped(chatId)) return;
  const e = anotherLook({ chat, characters, world, states: deriveStates(chat, characters) }, id);
  if (e) sceneChange(chatId, `${callName(youName(chatId))} takes a closer look at ${characters[id].name}.`, [e]);
}

/** Whoever caught you has the first word. A creature does what creatures do. */
async function answerThief(chatId: ID, them: Character, me: Character, planting = false) {
  const { chat, characters } = context(chatId);
  const able = chat && !isDown(them, deriveStates(chat, characters)[them.id]);
  if (!able || isMonsterCharacter(them)) return letSceneAnswer(chatId);
  await newTurn(chatId, { kind: "character", id: them.id }, `${them.name} has this moment caught ${me.name} with a hand in ${them.name}'s own things, ${planting ? `trying to slip something in there unseen` : `stealing from ${them.name}`}. React to that, and to nothing else, as ${them.name} would.`, false);
  await brokeOut(chatId);
}

/** Asks someone to come along: what they think of you, what they want for themselves, and a roll. Close, and you have to talk them round. */
export async function inviteAlong(chatId: ID, targetId: ID) {
  const { chat, characters, world, settings } = context(chatId);
  const them = characters[targetId];
  const me = characters[chat?.playerCharacterId ?? ""];
  if (!chat || !them || isBusy() || stopped(chatId)) return;
  // Without dice, or without someone to ask, it's yours to say.
  if (!me || !settings.dmResolveActions) return setInGroup(chatId, targetId, true);
  const states = deriveStates(chat, characters);
  if (fightOf(chat) || isDown(them, states[targetId]) || refusedFor(chat, world, targetId, scoreOf(states, targetId, me.id))) return;
  stopRequested = false;
  const line = appendMessage(chatId, "system", `${callName(me.name)} asks ${them.name} to come along.`);
  const asked = await askAlong(chatId, line.id, targetId);
  // Stopped before anything was decided: it was never asked.
  if (!asked && !context(chatId).chat?.messages.find((m) => m.id === line.id)?.swipes[0]?.events?.length) deleteMessage(chatId, line.id);
  void rememberSoon(chatId);
}

/** Settles an invitation made in this message. `said`: your words, which may mean something else. False when nothing was asked. */
async function askAlong(chatId: ID, messageId: ID, targetId: ID, said?: string): Promise<boolean> {
  const { chat, characters, world, settings } = context(chatId);
  const [me, them] = [characters[chat?.playerCharacterId ?? ""], characters[targetId]];
  if (!chat || !me || !them) return false;
  const before = deriveStates(chat, characters);
  const speaks = talks(chat, characters, targetId, before);
  let own: Awaited<ReturnType<typeof weighJoining>> = { asked: true, pull: 0, why: "" };
  if (speaks || said) {
    const abort = new AbortController();
    state().setGenerating({ chatId, messageId, abort, phase: "dm" });
    try {
      own = await weighJoining({ chat, characters, world, settings }, voiced(them, tongueOf(chat, characters, before, targetId)), said, abort.signal);
    } catch (err) {
      if (!abort.signal.aborted) console.warn("Weighing what they want failed; going by what they think of you", err);
      if (said) own = { ...own, asked: false };
    } finally {
      state().setGenerating(null);
    }
    if (abort.signal.aborted || !own.asked) return false;
  }
  const states = deriveStates(chat, characters);
  const no = refusedFor(chat, world, targetId, scoreOf(states, targetId, me.id)) > 0;
  const events = no ? [] : resolveActions([{ kind: "invite", actor: me.id, target: targetId, pull: own.pull }], { chat, characters, world, states, catalog: [] });
  addEvents(chatId, events);
  applyMoves(chatId, events);
  const answer = no ? "no" : events.find((e) => e.type === "invite")?.answer;
  if (!answer) return true;
  const why = own.why ? ` What bears on it: ${own.why}.` : "";
  const you = callName(me.name);
  if (!speaks) await newTurn(chatId, { kind: "narrator" }, `${them.name} ${answer === "yes" ? `takes to ${you}, and follows along from now on` : `won't come along with ${you}, and stays where it is`}: show it in how it moves, in two or three sentences, without words.`, false);
  else
    await newTurn(
      chatId,
      charRef(targetId),
      answer === "yes"
        ? `${you} has asked ${them.name} to travel along from now on, and ${them.name} AGREES, for reasons of their own.${why} Have them say so.`
        : answer === "close"
          ? `${you} has asked ${them.name} to travel along from now on. ${them.name} is in two minds: they neither agree nor refuse.${why} Have them say what holds them back, and leave it to ${you} to talk them round.`
          : `${you} has asked ${them.name} to travel along from now on, and ${them.name} REFUSES${no ? ", as they did before" : ""}, going by what they think of ${you} and want for themselves.${why} Have them say so. They are not coming.`,
      false,
    );
  const now = context(chatId);
  if (answer !== "close" || !speaks || stopRequested || !now.chat || fightOf(now.chat)) return true;
  const after = deriveStates(now.chat, now.characters);
  const low = Object.fromEntries([me, them].map((c) => [c.id, yieldsAt(c, after[c.id])]));
  appendMessage(chatId, "system", `${you} tries to talk ${them.name} round.`, {}, [{ ...startEvent([them], false, { aim: "spar", detail: `convince ${them.name} to come along`, join: targetId, rounds: 3, low }), weighed: true }]);
  await readyMoves(chatId);
  return true;
}

/** Your words may have asked someone here to come along: whom. */
function askedAlong(chat: Chat, characters: Record<ID, Character>, said: string): ID | undefined {
  if (!ASKS_ALONG.test(said)) return undefined;
  const states = deriveStates(chat, characters);
  const eyes = awarenessOf(chat);
  const here = chat.participants.filter((p) => p.status === "scene" && p.characterId !== chat.playerCharacterId && characters[p.characterId] && !isDown(characters[p.characterId], states[p.characterId]) && eyes.of(p.characterId) !== "unaware").map((p) => characters[p.characterId]);
  const low = said.toLowerCase();
  const named = here.filter((c) => namedIn(low, callName(c.name)) || namedIn(low, c.name));
  if (named.length) return named[0].id;
  // Nobody by name: whoever you were talking to.
  const spoke = [...chat.messages].reverse().slice(1, 6).find((m) => m.role === "character" && here.some((c) => c.id === m.characterId))?.characterId;
  const people = here.filter((c) => !isMonsterCharacter(c));
  return spoke ?? (people.length === 1 ? people[0].id : undefined);
}

/** You eye what someone has on them: a card in the story, that nobody in it knows of. */
export function openPockets(chatId: ID, targetId: ID) {
  const { chat, characters, world } = context(chatId);
  const me = characters[chat?.playerCharacterId ?? ""];
  const them = characters[targetId];
  if (!chat || !me || !them || isBusy() || stopped(chatId) || fightOf(chat) || onGuard(chat, world, targetId)) return;
  // It's the last thing in the story already.
  const last = chat.messages[chat.messages.length - 1];
  const card = last && pocketCard(chat, last.id);
  if (card?.open && card.targetId === targetId) return;
  performAction(chatId, { kind: "pocket", actor: me.id, target: them.id }, `${callName(me.name)} eyes ${them.name}'s things.`);
}

/** Done with it. */
export function closePockets(chatId: ID, messageId: ID) {
  patchMessage(chatId, messageId, (m) => ({ ...m, swipes: m.swipes.map((s, i) => (i === m.activeSwipe ? { ...s, events: s.events?.map((e) => (e.type === "pocket" ? { ...e, closed: true } : e)) } : s)) }));
}

/** Your hand goes into someone's pocket, for one thing after the other. Caught, they answer it. */
export function stealFrom(chatId: ID, targetId: ID, take: { name: string; quantity: number; ware?: boolean }[], coins: boolean, put: { name: string; quantity: number }[] = []): { caught: boolean; got: string[]; put: string[] } | undefined {
  const { chat, characters, world } = context(chatId);
  const me = characters[chat?.playerCharacterId ?? ""];
  const them = characters[targetId];
  if (!chat || !me || !them || isBusy() || stopped(chatId) || fightOf(chat) || onGuard(chat, world, targetId)) return undefined;
  const before = chat.messages.length;
  performAction(chatId, { kind: "steal", actor: me.id, target: them.id, take, coins, ...(put.length && { put }) }, put.length && !take.length && !coins ? `${callName(me.name)} tries to slip something into ${them.name}'s things.` : `${callName(me.name)} tries to steal from ${them.name}.`);
  const events = context(chatId).chat?.messages.slice(before).flatMap((m) => m.swipes[m.activeSwipe]?.events ?? []) ?? [];
  const caught = events.some((e) => e.type === "caught");
  if (caught) {
    stopRequested = false;
    void answerThief(chatId, them, me, events.some((e) => e.type === "caught" && e.planting));
  }
  return { caught, put: events.flatMap((e) => (e.type === "item" && e.actorId === them.id && e.delta > 0 ? [e.itemName] : [])), got: events.flatMap((e) => (e.type === "item" && e.actorId === me.id && e.delta > 0 ? [e.itemName] : e.type === "coins" && e.actorId === me.id && e.delta > 0 ? [`${e.delta} coins`] : [])) };
}

/** Those here who have had no chance to notice someone sneaking: they came in, or you came to them. */
function keepLow(chatId: ID) {
  const { chat, characters, world, settings } = context(chatId);
  if (!chat?.messages.length || !settings.dmResolveActions || fightOf(chat)) return;
  const now = awarenessOf(chat);
  if (!now.sneaking) return;
  const at = { chat, characters, world, states: deriveStates(chat, characters) };
  const ids = watchersOf(at).map((w) => w.id).filter((id) => !now.rolled(id));
  if (ids.length) addEvents(chatId, withTrust(chat, characters, world, sneakRoll(at, { group: now.sneaking.group, ids, was: now })));
}

/** A roll, and what it costs with those who catch you where you may not be. */
function withTrust(chat: Chat, characters: Record<ID, Character>, world: World | undefined, e: SneakEvent): GameEvent[] {
  const shut = closedNow(chat, world);
  const inside = shut.size > 0 && lineage(chatPlaces(chat, world), chat.currentLocationId).some((l) => shut.has(l.id));
  return [e, ...(inside ? trespass({ chat, characters }, caughtBy(e)) : [])];
}

/** Starts sneaking, or tries again to lose those who have noticed. Whoever catches on may do something about it. */
export async function startSneaking(chatId: ID, group = false) {
  const { chat, characters, world } = context(chatId);
  const me = characters[chat?.playerCharacterId ?? ""];
  if (!chat || !me || isBusy() || stopped(chatId) || fightOf(chat) || awarenessOf(chat).tried) return;
  const states = deriveStates(chat, characters);
  if (isDown(me, states[me.id])) return;
  const e = sneakRoll({ chat, characters, world, states }, { group });
  sceneChange(chatId, group ? "The group keeps out of sight." : `${callName(me.name)} keeps out of sight.`, withTrust(chat, characters, world, e));
  stopRequested = false;
  // A creature that knows doesn't wait for more.
  if (e.watch?.some((w) => w.now === "aware" && chat.monsters?.some((m) => m.id === w.id && !isPeaceful(m.sheet)))) await letSceneAnswer(chatId);
}

export function stopSneaking(chatId: ID) {
  const { chat } = context(chatId);
  if (!chat?.playerCharacterId || isBusy() || !awarenessOf(chat).sneaking) return;
  sceneChange(chatId, `${callName(youName(chatId))} stops sneaking.`, [{ type: "sneak", on: false, actorId: chat.playerCharacterId }]);
}

/** When the group came to where it is, in the story's time. */
function arrivedAt(chat: Chat, world: World | undefined): number | undefined {
  const came = arrivalOf(chat, world);
  return came && chatTime(chat, world, came.at + 1);
}

/** Creatures the story brings in where they can't be: what never came near is told as that, and the rest are no stronger than the place allows. */
function keepOut(chat: Chat, characters: Record<ID, Character>, world: World | undefined, actions: Action[], now: number): GameEvent[] {
  const bestiary = bestiaryFor(world?.id);
  const at = actions.some((a) => a.kind === "monster_add") ? whereNow(chat, world, bestiary, now) : undefined;
  if (!at) return [];
  const notes: GameEvent[] = [];
  // A quest that speaks of it, or one met before: it belongs to the story.
  const quests = questWords(chat);
  for (let i = actions.length - 1; i >= 0; i--) {
    const a = actions[i];
    if (a.kind !== "monster_add") continue;
    const sheet = bestiaryMatch(bestiary, a.name);
    if (quests.includes(oneOf(a.name).toLowerCase()) || (sheet && quests.includes(sheet.name.toLowerCase())) || chat.monsters?.some((m) => sameBeast(a.name, a.detail ?? "", m) && characters[m.id])) continue;
    const may = mayCome(at, sheet, a.threat);
    if (may === "yes") continue;
    if (may !== "no") {
      a.threat = may;
      continue;
    }
    actions.splice(i, 1);
    const name = oneOf(sheet?.name ?? a.name);
    notes.push({ type: "note", text: `The ${name.toLowerCase()} keeps its distance, and is gone again`, auto: true });
  }
  return notes;
}

/** What the narrator is asked when something comes upon the group. */
function tellAmbush(chatId: ID, { ids, seen, by, road }: NonNullable<ReturnType<typeof comeUpon>>): string {
  const { chat, characters, world } = context(chatId);
  const what = ids.map((id) => characters[id]?.name).filter(Boolean).join(", ");
  const going = journeyOf(chat!);
  const name = callName(youName(chatId));
  return (
    (road ? `The group is on the way to ${going?.name ?? "somewhere else"}, and has come as far as a lonely stretch between places. They are NOT at ${going?.name ?? "their goal"}. ` : "The group's rest is broken off. ") +
    (seen
      ? `${characters[by ?? ""]?.name ?? "One of them"} notices something in time: ${what}. It has NOT noticed the group, and does not come at them: they are still out of its sight. In 2 to 4 sentences, tell how it is spotted, where it is and what it is doing. Nobody attacks, and nobody acts on it yet. `
      : `The dice decided: nobody saw it coming. ${what} is upon them out of nowhere, about to attack. In 2 to 4 sentences, tell how it bursts in on them. No blow has landed yet, and nobody is hurt: stop right before the first one. `) +
    `${hourNow(chat!, world)} Leave ${name}'s words, thoughts and next move to the player.`
  );
}

/** The narrator tells what came upon the group. Seen in time, what to do about it is theirs to say; otherwise the fight is on, and the others strike first. */
async function wake(chatId: ID, met: NonNullable<ReturnType<typeof comeUpon>>) {
  const { ids } = met;
  await newTurn(chatId, { kind: "narrator" }, tellAmbush(chatId, met));
  if (met.seen) return;
  const { chat, characters } = context(chatId);
  if (!chat || stopRequested || fightOf(chat)) return;
  const states = deriveStates(chat, characters);
  const foes = ids.filter((id) => chat.participants.some((p) => p.characterId === id && isPresent(p)) && characters[id] && states[id] && !isDown(characters[id], states[id])).map((id) => characters[id]);
  if (!foes.length || !fightsHere(chat, characters)) return;
  addEvents(chatId, [startEvent(foes, false, undefined, true)]);
  await fightRound(chatId);
}

const WATCH = /\b(?:(?:keep|take|stand|have|hold)(?:s|ing)?|on|the|first|last|night) (?:watch|guard)\b/i;
/** Who is said to keep watch: someone of the group by name, or you. */
function guardNamed(text: string, chat: Chat, characters: Record<ID, Character>): ID | undefined {
  const said = text.split(/(?<=[.!?])\s+|\n/).find((s) => WATCH.test(s));
  if (!said) return undefined;
  const named = chat.participants.find((p) => p.status === "group" && p.characterId !== chat.playerCharacterId && characters[p.characterId] && namedIn(said.toLowerCase(), callName(characters[p.characterId].name)));
  return named?.characterId ?? (/\b(I|I'll|I'm|myself)\b/.test(said) ? chat.playerCharacterId : undefined);
}

/** Back at a place after a good while, by day where they left it at night or the other way round: other people are about. */
function changeOfHours(chatId: ID) {
  const { chat, world } = context(chatId);
  const came = chat && arrivalOf(chat, world);
  const placeId = chat?.currentLocationId;
  if (!chat || !placeId || came?.away === undefined || came.away <= SHORT_WHILE || !(chat.crowd ?? []).some((m) => m.locationId === placeId)) return;
  if (chat.messages.slice(came.at).some((m) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "hours"))) return;
  const part = (night: boolean) => (night ? "night" : "day");
  const last = chat.messages[chat.messages.length - 1];
  const event: GameEvent = { type: "hours", placeId, was: part(!!came.night), now: part(isNight(calendarOf(world), chatTime(chat, world, came.at + 1))), keep: neededHere(chat) };
  patchSwipe(chatId, last.id, last.activeSwipe, { events: [...(last.swipes[last.activeSwipe]?.events ?? []), event] });
  applyMoves(chatId, [event]);
}

/**
 * Before moves are resolved: where a new place goes on the map, and, when the
 * player sets out for somewhere far, the stop they get to first. (Only on the
 * player's own message: a reply that already shows them there is let be.)
 * Returns the ones that turn out to go nowhere.
 */
async function layOut(ctx: Parameters<typeof placeInside>[0], idx: number, actions: Action[], signal: AbortSignal): Promise<Action[]> {
  const { chat, world, settings } = ctx;
  const nowhere: Action[] = [];
  if (!world) return nowhere;
  for (const a of actions) {
    if (a.kind !== "move" && !(a.kind === "leave" && !isVague(a.destination))) continue;
    const to = a.kind === "move" ? a.location : a.destination!;
    const known = knownPlace(chat, world, to);
    if (!known) {
      const found = await placeInside(ctx, idx, placeName(to, placeOf(chat, world, chat.currentLocationId)), (a.kind === "move" && a.detail) || "", signal);
      a.inside = found.inside;
      a.interior = found.interior;
      if (a.kind === "move") a.part = found.part;
      if (found.nowhere) nowhere.push(a);
      else if (found.called) a.kind === "move" ? (a.location = found.called) : (a.destination = found.called);
    }
    else if (a.kind === "move" && chat.messages[idx].role === "user") {
      const stop = barredBy(chat, world, known.id) ? undefined : nextStop(chat, world, known.id);
      const place = stop && (await makeStop({ settings, world, places: chatPlaces(chat, world), stop, signal }));
      if (place) a.stop = { place, isNew: !stop.place };
    }
  }
  return nowhere;
}

// ---------------------------------------------------------------------------
// Quests in play
// ---------------------------------------------------------------------------

/** The world's quests from the Quests tab. */
const questBook = (worldId?: ID) => (worldId ? Object.values(state().quests).filter((q) => q.worldId === worldId) : []);

function questNames(chat: Chat, characters: Record<ID, Character>, world?: World): QuestNames {
  const catalog = catalogFor(world?.id);
  return {
    place: (id) => (id ? placeOf(chat, world, id)?.name : undefined),
    person: (id) => (id ? characters[id]?.name : undefined),
    item: (id) => (id ? catalog.find((i) => i.id === id)?.name : undefined),
    creature: (id) => (id ? state().monsters[id]?.name : undefined),
  };
}

/** What the speaker should know about quests: the group's, and any the speaker could offer now. */
function questsForPrompt(chat: Chat, characters: Record<ID, Character>, world: World | undefined, idx: number, who: Character | CrowdMember | "narrator") {
  if (!chat.worldId) return undefined;
  const log = deriveQuestLog(chat, idx);
  const offers = [...offerableQuests(chat, questBook(chat.worldId), log, world).filter((q) => (who === "narrator" ? !q.giverId : q.giverId === who.id)), ...errandsOf(chat, log, who, idx)];
  if (!activeQuests(log).length && !offers.length) return undefined;
  return { log, offers, names: questNames(chat, characters, world) };
}

/**
 * Quest progress the game sees for itself in new events (arriving, getting or
 * handing over an item, a creature falling), and quests that are then complete
 * with their rewards. For messages the DM doesn't read (map travel, the panel).
 */
function questFollowUps(chatId: ID, events: GameEvent[]): GameEvent[] {
  if (events.some((e) => e.type === "quest")) return [];
  const { chat, characters, world } = context(chatId);
  if (!chat?.worldId) return [];
  const log = deriveQuestLog(chat);
  const found = comesUp(chat, log, events);
  if (!activeQuests(log).length) return found;
  const states = deriveStates(chat, characters);
  for (const e of events) applyEvent(states, e, characters);
  return [...found, ...settle(log, chat, characters, world, chat.messages.length, questChecks(log, chat, events, { world, catalog: catalogFor(world?.id) }), [], states)];
}

/** Adds quest events to a log, then any completions they cause and the rewards. */
function settle(log: QuestLog, chat: Chat, characters: Record<ID, Character>, world: World | undefined, at: number, quest: QuestEvent[], extraRewards: Action[], states: States): GameEvent[] {
  if (!quest.length) return [];
  const catalog = catalogFor(world?.id);
  const next = withEvents(log, quest, at);
  const done = completions(next, chat, characters, catalog);
  const rewards = resolveActions([...extraRewards, ...done.rewards], { chat, characters, world, states, catalog });
  return [...quest, ...done.events, ...rewards];
}

const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The quest stage of reading a message: the game's own checks first, then the
 * DM's quest pass (offers, any way through a step, failures, changes, endings,
 * and small favours asked that aren't known quests).
 */
async function questStage(
  c: { chat: Chat; characters: Record<ID, Character>; world?: World; settings: ReturnType<typeof state>["settings"] },
  idx: number,
  events: GameEvent[],
  states: States,
  signal: AbortSignal,
  /** Ask the model about steps and offers too; else only what the rules can tell. */
  ask = true,
  /** Asked already, while the rest of the message was read. */
  early?: ReturnType<typeof askQuests>,
): Promise<GameEvent[]> {
  const { characters, world, settings } = c;
  if (!c.chat.worldId) return [];
  // Who's here after this message's own comings and goings.
  const chat = applySceneEvents(c.chat, events, characters);
  const catalog = catalogFor(world?.id);
  const near = [...chat.participants.filter((p) => isPresent(p) && p.characterId !== chat.playerCharacterId).flatMap((p) => characters[p.characterId]?.name ?? []), ...crowdHere(chat).map((m) => m.name)];
  let log = deriveQuestLog(chat, idx);
  const out: QuestEvent[] = [];
  const add = (es: QuestEvent[]) => {
    out.push(...es);
    log = withEvents(log, es, idx);
  };
  const left = questsLeft(chat, characters, states, world, log);
  add(left);
  // Nobody gives up on those because of it.
  const goesOn = new Set(left.map((e) => e.title));
  add(questChecks(log, chat, events, { world, catalog, done: chat.messages[idx].role === "user" ? activeText(chat.messages[idx]) : undefined }));
  if (chat.messages[idx].role === "user") add(spotted(log, chat, events, world));
  // What was looked at or into may have an errand to it.
  const lying: GameEvent[] = [];
  if (chat.messages[idx].role === "user") for (const e of comesUp(chat, log, events, activeText(chat.messages[idx]), states[chat.playerCharacterId ?? ""]?.inventory)) e.type === "quest" ? add([e]) : lying.push(e);

  const { args, open, offerable, npc, speaker } = questsAt(chat, characters, world, idx, log);
  const extra: Action[] = [];
  try {
    const found: Awaited<ReturnType<typeof detectQuests>> = !ask ? { offered: [], progress: [] } : await questAnswer(early, { chat, characters, world, settings }, idx, args, signal);
    for (const title of found.offered) {
      const t = offerable.find((q) => q.title === title);
      if (t) add([{ type: "quest", change: "offer", questId: t.id, title: t.title, quest: structuredClone(t), ...(state().quests[t.id] ? {} : { invented: true }) }]);
    }
    // A favour asked as an errand of its own is no bonus step of another as well.
    const errands = [...(found.errand ? [found.errand] : []), ...found.offered.flatMap((t) => offerable.filter((q) => q.title === t).map((q) => ({ title: q.title, hook: q.hook, steps: q.steps.map((s) => s.goal) })))];
    const asErrand = (change: string) => errands.some((e) => toldBy(change, [e.title, e.hook, ...e.steps].join(" ")) >= 0.5);
    for (const p of found.progress) {
      const asked = open.find((x) => x.quest.title === p.quest);
      if (asked && (p.accepts === "yes" || p.step === "done" || p.ended === "completed")) add([{ type: "quest", change: "accept", questId: asked.quest.id, title: asked.quest.title }]);
      const q = activeQuests(log).find((x) => x.quest.title === p.quest);
      if (!q) continue;
      if (goesOn.has(p.quest) && (p.ended === "failed" || p.step === "failed")) continue;
      const s = currentStep(q);
      const from = chat.messages[idx].role === "user" ? events : missedBefore(chat, idx);
      const said = !!s && !!from && onlySaid(s, [...from, ...events.filter((e) => e.type === "item")], chat.playerCharacterId);
      // Shown by what belongs to the step at hand, no bonus step is done by it.
      const ticked = bonusSteps(q).find((x) => x.goal === p.bonus);
      if (ticked && tellsOf(s, ticked, p.how)) {
        p.bonus = "";
        if (s && p.step === "none" && madeReport(s, p.how)) p.step = "done";
      }
      // A report is made once it's heard: whoever asked has the say. Paying for it says it all.
      const telling = chat.messages[idx].role === "user";
      const paid = !telling && events.some((e) => e.type === "coins" && e.actorId === chat.playerCharacterId && e.delta > 0);
      if (s && isReport(s) && paid && heardReport(q, s, chat.messages[idx], chat) && p.step !== "failed") p.step = "done";
      const nowhere = !!s && outOfNowhere(s, p.how, `${activeText(chat.messages[idx])} ${chat.messages[idx - 1] ? activeText(chat.messages[idx - 1]) : ""}`);
      if (s && p.step === "done" && !said && !nowhere && !notBought(q, s, chat, events) && !notYet(s, p.how) && !oldNews(q, s, p.how) && !noHandover(s, p.how, activeText(chat.messages[idx]), events) && heardReport(q, s, chat.messages[idx], chat) && !(telling && isReport(s)) && !stillToDo(q, s, chat, events, world, near)) {
        add([stepDone(q, s, p.how?.trim() || undefined)]);
        extra.push(...handsIn(q, s, chat, states, events));
      }
      else if (s && p.step === "failed")
        add([
          {
            type: "quest",
            change: "step_failed",
            questId: q.quest.id,
            title: q.quest.title,
            stepId: s.id,
            goal: s.goal,
            reason: p.how?.trim() || p.why?.trim() || "no longer possible",
            fallback: p.instead?.trim() ? { id: newId(), kind: "other", goal: capFirst(p.instead.trim()), approaches: [] } : undefined,
          },
        ]);
      const now = log[q.quest.id] && currentStep(log[q.quest.id]);
      // The goal itself stands: what comes up on the way is added to it. By the story, that is: what they'd like themselves pays nothing.
      if (p.change?.trim() && now && p.step !== "failed" && !telling && !asErrand(p.change)) add(moreToDo(log[q.quest.id], now, p.change, newId()));
      const seen = log[q.quest.id] && hiddenSteps(log[q.quest.id]).find((x) => x.goal === p.found || x.goal === p.bonus);
      // Finding it is the story's to tell: only a reply shows it, or a deed that already did it.
      if (seen && (chat.messages[idx].role !== "user" || seen.goal === p.bonus)) add([comesToLight(q, seen)]);
      const extraDone = log[q.quest.id] && bonusSteps(log[q.quest.id]).find((x) => x.goal === p.bonus);
      const missed = chat.messages[idx].role === "user" ? events : missedBefore(chat, idx);
      if (extraDone && !(missed && onlySaid(extraDone, [...missed, ...events.filter((e) => e.type === "item")], chat.playerCharacterId)) && !stillToDo(q, extraDone, chat, events, world, near) && !notBought(q, extraDone, chat, events)) {
        add([stepDone(q, extraDone, p.how?.trim() || undefined)]);
        extra.push(...bonusReward(q, extraDone, chat, characters, catalog));
      }
      if (log[q.quest.id]?.status !== "active") continue;
      if (p.ended === "failed") add([{ type: "quest", change: "fail", questId: q.quest.id, title: q.quest.title, reason: p.why?.trim() || "it can't be done now" }]);
      else if (p.ended === "completed" && !said && !nowhere && !(s && (notYet(s, p.how) || notYet(s, p.why))) && !(telling && (events.some(cameToNothing) || log[q.quest.id].quest.steps.filter((x) => !x.bonus && !log[q.quest.id].steps[x.id]).length > 1)) && !log[q.quest.id].quest.steps.some((x) => !x.bonus && !log[q.quest.id].steps[x.id] && ((telling && isReport(x)) || !heardReport(log[q.quest.id], x, chat.messages[idx], chat) || stillToDo(log[q.quest.id], x, chat, events, world, near)))) {
        // The last thing to bring in goes with it, when the step itself was never ticked off.
        if (s && !log[q.quest.id].steps[s.id]) extra.push(...handsIn(q, s, chat, states, events));
        add([{ type: "quest", change: "complete", questId: q.quest.id, title: q.quest.title }]);
        extra.push(...rewardActions(q.quest, chat, characters, catalog));
      }
    }
    // What they asked is the errand they had all along, not another.
    const e = found.offered.length ? undefined : found.errand;
    if (e && !Object.values(log).some((q) => q.quest.title.toLowerCase() === e.title.trim().toLowerCase() || ((q.status === "offered" || q.status === "active") && (!npc || !q.quest.giverId || q.quest.giverId === speaker!.id) && sameFavour(e, { title: q.quest.title, steps: q.quest.steps.map((s) => s.goal) })))) {
      const now = Date.now();
      const crowdName = chat.messages[idx].speakerName ?? "one who asked";
      const quest: Quest = {
        id: newId(),
        worldId: chat.worldId!,
        tier: "errand",
        title: e.title.trim(),
        hook: e.hook.trim(),
        notes: "",
        giverId: npc ? speaker!.id : undefined,
        locationId: chat.currentLocationId,
        steps: (chat.messages[idx].role === "narrator" ? e.steps : withReport(e.steps, npc ? callName(speaker!.name) : /^\p{Lu}\S+ \p{Lu}/u.test(crowdName) ? crowdName : `the ${crowdName.toLowerCase()}`)).map((goal) => ({ id: newId(), kind: "other" as const, goal: capFirst(goal), approaches: [] })),
        reward: { coins: e.coins, xp: xpRules(world?.rules).errand, itemIds: [] },
        requires: [],
        createdAt: now,
        updatedAt: now,
      };
      add([{ type: "quest", change: "offer", questId: quest.id, title: quest.title, quest, invented: true }]);
    }
  } catch (err) {
    if (!signal.aborted) console.warn("Quest pass failed", err);
  }
  if (!out.length) return [];
  // `out` is already folded into `log`; settle adds completions and rewards against the log before them.
  return [...lying, ...settle(deriveQuestLog(chat, idx), chat, characters, world, idx, out, extra, states)];
}

/** What the player rolled just before, if it failed: telling of a failed search finds nothing either. */
function missedBefore(chat: Chat, idx: number): GameEvent[] | undefined {
  const m = chat.messages[idx - 1];
  const events = m?.role === "user" ? m.swipes[m.activeSwipe]?.events?.filter((e) => (e.type === "roll" || e.type === "stunt") && e.actorId === chat.playerCharacterId) : undefined;
  return events?.some(cameToNothing) ? events : undefined;
}

/** What there is to ask about quests in a message: those under way, those its speaker could offer, and a favour of their own. */
function questsAt(chat: Chat, characters: Record<ID, Character>, world: World | undefined, idx: number, log: QuestLog) {
  const msg = chat.messages[idx];
  const speaker = msg.role === "character" && msg.characterId ? characters[msg.characterId] : undefined;
  const npc = !!speaker && speaker.id !== chat.playerCharacterId && !isMonsterCharacter(speaker);
  const offerable = offerableQuests(chat, questBook(chat.worldId), log, world).filter((q) => (msg.role === "narrator" ? !q.giverId : npc && q.giverId === speaker!.id));
  const figure = msg.crowdId ? chat.crowd?.find((m) => m.id === msg.crowdId) : undefined;
  const teller = msg.role === "narrator" ? "narrator" : npc ? speaker : figure;
  if (teller) offerable.push(...errandsOf(chat, log, teller, idx));
  const names = questNames(chat, characters, world);
  // What was asked of them lately counts too: saying yes, or just doing it, takes it on.
  const open = Object.values(log).filter((q) => q.status === "offered" && idx - q.at <= 12 && msg.role === "user");
  const active = [...activeQuests(log), ...open].filter((q) => currentStep(q));
  const args: Parameters<typeof detectQuests>[2] = {
    active: active.map((q) => {
      const s = currentStep(q)!;
      return { title: q.quest.title, now: stepLine(s, names), later: q.quest.steps.slice(q.quest.steps.indexOf(s) + 1).filter((x) => !x.bonus).map((x) => x.goal), bonus: bonusSteps(q).map((x) => x.goal), hidden: hiddenSteps(q).map((x) => x.goal), notes: q.quest.notes, open: q.status === "offered" };
    }),
    offerable: offerable.map((q) => ({ title: q.title, hook: q.hook })),
    canInvent: npc || msg.role === "narrator" || !!msg.crowdId,
  };
  return { args, open, offerable, npc, speaker };
}

type QuestCtx = Parameters<typeof detectQuests>[0];
type QuestArgs = Parameters<typeof detectQuests>[2];
/** Asks about quests ahead of time; a failure waits until the answer is wanted. */
const askQuests = (ctx: QuestCtx, idx: number, args: QuestArgs, signal: AbortSignal) => ({
  key: JSON.stringify(args),
  answer: detectQuests(ctx, idx, args, signal).then(
    (found) => ({ found }),
    (err: unknown) => ({ err }),
  ),
});
/** That answer, or a new one when the message itself changed what there is to ask. */
async function questAnswer(early: ReturnType<typeof askQuests> | undefined, ctx: QuestCtx, idx: number, args: QuestArgs, signal: AbortSignal) {
  if (early?.key !== JSON.stringify(args)) return detectQuests(ctx, idx, args, signal);
  const a = await early.answer;
  if ("err" in a) throw a.err;
  return a.found;
}

/** Someone the player is: their name for game-log lines. */
const youName = (chatId: ID) => {
  const { chat, characters, settings } = context(chatId);
  return playerOf(chat, characters, settings).name;
};

/** Accepts a quest that was offered (the card's Accept). */
export function acceptQuest(chatId: ID, questId: ID) {
  const { chat } = context(chatId);
  const q = chat && deriveQuestLog(chat)[questId];
  if (!q || isBusy() || (q.status !== "offered" && q.status !== "declined")) return;
  appendMessage(chatId, "system", `${youName(chatId)} takes on the quest: ${q.quest.title}.`, {}, [{ type: "quest", change: "accept", questId, title: q.quest.title }]);
}

/** "Not now": the giver may ask again later. */
export function declineQuest(chatId: ID, questId: ID) {
  const { chat } = context(chatId);
  const q = chat && deriveQuestLog(chat)[questId];
  if (!q || isBusy() || q.status !== "offered") return;
  appendMessage(chatId, "system", `${youName(chatId)} ${noticeFor(chat, questId) ? "leaves" : "turns down"} ${q.quest.title}, for now.`, {}, [{ type: "quest", change: "decline", questId, title: q.quest.title }]);
}

/** Reads a notice, hanging there or carried along: its quest card opens in the story. It takes no time, and the notice stays where it is. */
export function readNotice(chatId: ID, questId: ID) {
  const { chat } = context(chatId);
  const p = chat && noticeFor(chat, questId);
  if (!chat || !p || isBusy()) return;
  // Open in front of you already.
  const last = chat.messages[chat.messages.length - 1];
  if (last && deriveQuestLog(chat)[questId]?.status !== "declined" && last.swipes[last.activeSwipe]?.events?.some((e) => e.type === "quest" && e.change === "offer" && e.questId === questId)) return;
  appendMessage(chatId, "system", `${youName(chatId)} reads ${theThing(p.name)}.`, {}, [offerOf(p)]);
}

/** Takes on a quest straight from the Quests tab, without anyone offering it. */
export function takeQuest(chatId: ID, questId: ID) {
  const t = state().quests[questId];
  const { chat } = context(chatId);
  const q = chat && deriveQuestLog(chat)[questId];
  if (!t || isBusy() || (q && q.status !== "offered" && q.status !== "declined")) return;
  appendMessage(chatId, "system", `${youName(chatId)} takes on the quest: ${t.title}.`, {}, [{ type: "quest", change: "accept", questId, title: t.title, quest: structuredClone(t) }]);
}

/** Ticks off the current step by hand (when the DM missed it). */
export function tickStep(chatId: ID, questId: ID) {
  const { chat, characters, world } = context(chatId);
  const log = chat && deriveQuestLog(chat);
  const q = log?.[questId];
  const s = q && currentStep(q);
  if (!q || !s || isBusy() || q.status !== "active") return;
  const events = settle(log!, chat, characters, world, chat.messages.length, [stepDone(q, s, "marked done")], [], deriveStates(chat, characters));
  appendMessage(chatId, "system", `${youName(chatId)} marks a step of ${q.quest.title} done.`, {}, events);
}

export function abandonQuest(chatId: ID, questId: ID) {
  const { chat } = context(chatId);
  const q = chat && deriveQuestLog(chat)[questId];
  if (!q || isBusy() || q.status !== "active") return;
  appendMessage(chatId, "system", `${youName(chatId)} gives up on ${q.quest.title}.`, {}, [{ type: "quest", change: "abandon", questId, title: q.quest.title }]);
}

/** Saves a quest the DM made up in play to the Quests tab, as it stands now. */
export function keepQuest(chatId: ID, questId: ID) {
  const { chat } = context(chatId);
  const q = chat && deriveQuestLog(chat)[questId];
  if (!q || state().quests[questId]) return;
  const now = Date.now();
  state().saveQuest({ ...structuredClone(q.quest), createdAt: now, updatedAt: now });
}

async function newTurn(chatId: ID, ref: SpeakerRef, instruction?: string, recordDirection = true, aside = false, told?: ID) {
  const crowdName = ref.kind === "crowd" ? state().chats[chatId]?.crowd?.find((m) => m.id === ref.id)?.name : undefined;
  if (ref.kind === "crowd" && !crowdName) return;
  syncSky(chatId);
  if (!(await settleIn(chatId))) return;
  const message = appendMessage(
    chatId,
    ref.kind === "narrator" ? "narrator" : "character",
    "",
    ref.kind === "narrator" ? { instruction, ...(told && { told }) } : ref.kind === "crowd" ? { crowdId: ref.id, speakerName: crowdName } : { characterId: ref.id, ...(aside && { aside }) },
  );
  // What the game asked of them holds for every version of it.
  if (ref.kind !== "narrator" && !recordDirection && instruction?.trim()) patchMessage(chatId, message.id, (m) => ({ ...m, cue: instruction.trim() }));
  // A character's turn written with a direction keeps it, so regenerating it reuses it.
  if (ref.kind !== "narrator" && recordDirection && instruction?.trim())
    patchMessage(chatId, message.id, (m) => ({ ...m, swipes: m.swipes.map((s, i) => (i === 0 ? { ...s, direction: instruction.trim() } : s)) }));
  await streamInto(chatId, message.id, 0, ref, instruction);
}

const charRef = (id: ID): SpeakerRef => ({ kind: "character", id });
const keyToRef = (key: string): SpeakerRef => (key.startsWith("crowd:") ? { kind: "crowd", id: key.slice(6) } : charRef(key));
/** Whether a figure has anything to answer: one who hasn't noticed you doesn't. */
const awareOf = (chat: Chat) => {
  const now = awarenessOf(chat);
  return (m: { id: ID }) => now.of(m.id) !== "unaware";
};
const crowdCandidates = (chat: Chat): Candidate[] =>
  crowdHere(chat).filter(awareOf(chat)).map((m) => ({ key: `crowd:${m.id}`, name: crowdLabel(m.name), about: `background figure${m.details.length ? `: ${m.details.join("; ")}` : ""}` }));

/** A crowd member is named in the text ("the bard", "Madam Grey"). */
const namedIn = (text: string, name: string) => {
  const n = name.toLowerCase().replace(/^(the|a|an)\s+/, "");
  return n.length > 2 && text.includes(n);
};

/** DM decision with the "thinking" indicator; null if it failed. */
async function dmDecide(chatId: ID, candidates: Candidate[], followUp = false): Promise<string[] | null> {
  const { chat, characters, world, settings } = context(chatId);
  const abort = new AbortController();
  state().setGenerating({ chatId, messageId: "", abort, phase: "dm" });
  try {
    return await decideResponders({ chat, characters, world, settings }, candidates, abort.signal, followUp);
  } catch (err) {
    console.warn("DM turn decision failed; falling back to name mentions", err);
    return null;
  } finally {
    state().setGenerating(null);
  }
}

/** Whether they are still here and on their feet: the round so far may have felled them or seen them off. */
function canAct(chatId: ID, ref: SpeakerRef): boolean {
  if (ref.kind !== "character") return true;
  const { chat, characters } = context(chatId);
  const c = characters[ref.id];
  const st = chat && deriveStates(chat, characters)[ref.id];
  return !!c && !!st && !isDown(c, st) && chat.participants.some((p) => p.characterId === ref.id && isPresent(p));
}

/** Who replies, in what order: a creature you talk to, if it can talk, before those who only look on. */
async function pickResponders(chatId: ID): Promise<SpeakerRef[]> {
  const refs = await whoReplies(chatId);
  const { chat: written, characters } = context(chatId);
  const last = written?.messages[written.messages.length - 1];
  if (!written || last?.role !== "user" || !written.monsters?.length || fightOf(written)) return refs;
  const chat = toldPlainly(written, veilFor(chatId));
  const text = activeText(chat.messages[chat.messages.length - 1]).toLowerCase();
  if (!/["“”«»]/.test(text)) return refs;
  // "The hare" is the Prismatic Hare; a number tells two of them apart.
  const called = (r: SpeakerRef) => {
    const name = r.kind === "character" && chat.monsters?.some((m) => m.id === r.id) ? characters[r.id]?.name : undefined;
    return !!name && r.kind === "character" && (namedIn(text, name) || new RegExp(`(?<!\\p{L})${name.replace(/\s+\d+$/, "").split(/\s+/).pop()!.toLowerCase().replace(/[^\p{L}'-]/gu, ".")}(?!\\p{L})`, "u").test(text)) && talks(chat, characters, r.id, () => deriveStates(chat, characters));
  };
  const first = refs.find(called);
  return first ? [first, ...refs.filter((r) => r !== first)] : refs;
}

/** Who replies after the player speaks: characters present, and background figures when addressed. */
async function whoReplies(chatId: ID): Promise<SpeakerRef[]> {
  const { chat: written, characters, world, settings } = context(chatId);
  // "The human woman" is meant by her name.
  const chat = written && toldPlainly(written, veilFor(chatId));
  if (!chat) return [];
  // Only those present take turns, and never the character the player plays.
  // The unconscious and the dead don't answer.
  const states = deriveStates(chat, characters);
  const eyes = awarenessOf(chat);
  const about = crowdHere(chat).filter(awareOf(chat));
  // Who hasn't noticed the player has nothing to answer, and a creature that only pricks up its ears does nothing yet.
  // Companions left behind while you sneak off speak up only when you turn to them.
  const words = activeText(chat.messages[chat.messages.length - 1] ?? { swipes: [], activeSwipe: 0 }).toLowerCase();
  const back = !!eyes.sneaking && !eyes.sneaking.group && !/["“”«»]/.test(words);
  const minds = (p: Participant) => (p.status === "group" && (!back || namedIn(words, callName(characters[p.characterId]?.name ?? "")))) || (p.status !== "group" && looks(p));
  const looks = (p: Participant) => !chat.playerCharacterId || eyes.of(p.characterId) === "aware" || (eyes.of(p.characterId) === "suspicious" && !p.monster);
  const npcs = chat.participants.filter(
    (p) => minds(p) && isPresent(p) && !!characters[p.characterId] && p.characterId !== chat.playerCharacterId && !(states[p.characterId] && isDown(characters[p.characterId], states[p.characterId])),
  );
  // Monsters act after everyone else.
  const always = [...npcs.filter((p) => p.turnMode === "always" && !p.monster), ...npcs.filter((p) => p.turnMode === "always" && p.monster)].map((p) => charRef(p.characterId));
  const contextual = npcs.filter((p) => p.turnMode === "contextual").map((p) => p.characterId);
  const crowd = crowdCandidates(chat);
  if (contextual.length === 0 && crowd.length === 0) return always;

  // Something done without a word to anyone may be the narrator's to tell, whoever is around.
  const lastly = chat.messages[chat.messages.length - 1];
  const said = lastly?.role === "user" ? activeText(lastly) : "";
  // Something of theirs lies there, and they know it.
  const finds = new Set(findsTheirs({ chat, characters, world, states }));
  const silent = !!said && !finds.size && !(lastly?.swipes[lastly.activeSwipe]?.events ?? []).some((e) => caughtBy(e).length || e.type === "caught" || (e.type === "notice" && e.now === "aware")) && !fightOf(chat) && !/["“”«»]/.test(said) && !contextual.some((id) => namedIn(said.toLowerCase(), callName(characters[id]?.name ?? ""))) && !calledOut(said.toLowerCase(), about).length;
  const teller = silent && settings.dmDecideTurns ? [TELLER] : [];
  // Alone in the scene with the player: a contextual character always answers.
  if (!teller.length && npcs.length === 1 && contextual.length === 1 && crowd.length === 0) return contextual.map(charRef);

  const last = chat.messages[chat.messages.length - 1];
  const whole = (last?.swipes[last.activeSwipe]?.content ?? "").toLowerCase();
  const text = last?.role === "user" ? withoutTalkOf(whole, [...about.map((m) => m.name), ...contextual.map((id) => callName(characters[id]?.name ?? ""))]) : whole;
  // Someone a game-log action names (a spell cast on them, an item used on them) answers.
  const firstName = (id: ID) => callName(characters[id]?.name ?? "").toLowerCase();
  // So does someone the player speaks to or of by name.
  const caught = new Set(last ? (last.swipes[last.activeSwipe]?.events ?? []).flatMap((e) => (e.type === "notice" && e.now === "aware" ? e.ids : e.type === "caught" ? [e.actorId] : caughtBy(e))) : []);
  const targeted = last?.role === "system" || last?.role === "user" ? contextual.filter((id) => caught.has(id) || finds.has(id) || (!!firstName(id) && text.includes(firstName(id)!))).map(charRef) : [];
  // A background figure the player names or addresses answers first, before anyone set to Always.
  const spokenTo = last?.role === "user" ? calledOut(text, about) : [];
  const addressed = (caught.size && about.some((m) => caught.has(m.id)) ? about.filter((m) => caught.has(m.id)) : last?.role === "user" ? spokenTo : about.filter((m) => namedIn(text, m.name))).slice(0, 2).map((m): SpeakerRef => ({ kind: "crowd", id: m.id }));
  const order = (refs: SpeakerRef[]) => {
    const crowdFirst = [...addressed, ...refs.filter((r) => r.kind === "crowd")];
    const monster = new Set(npcs.filter((p) => p.monster).map((p) => p.characterId));
    const rest = [...targeted, ...always, ...refs.filter((r) => r.kind === "character")];
    const all = [...crowdFirst, ...rest].filter((r, i, list) => list.findIndex((x) => sameRef(x, r)) === i);
    return [...all.filter((r) => !("id" in r) || !monster.has(r.id)), ...all.filter((r) => "id" in r && monster.has(r.id))];
  };

  if (settings.dmDecideTurns) {
    const candidates: Candidate[] = [
      ...contextual.map((id) => ({ key: id, name: characters[id]?.name ?? "", about: [characters[id]?.stats.className, characters[id]?.personality].filter(Boolean).join(". ") })).filter((c) => c.name),
      ...crowd,
      ...teller,
    ];
    const chosen = await dmDecide(chatId, candidates);
    // The story's own voice: nobody present is given words.
    if (chosen?.[0] === TELLER.key) return always;
    if (chosen) {
      // The background stays there: unasked, one of them speaks only where nobody else is around to.
      const refs = chosen.map(keyToRef);
      const extras = npcs.length || addressed.length ? [] : refs.filter((r) => r.kind === "crowd").slice(0, 1);
      return order([...targeted, ...refs.filter((r) => r.kind !== "crowd"), ...extras]);
    }
  }

  // Heuristic: contextual characters reply when named in the last message.
  const named = contextual.filter((id) => !!firstName(id) && text.includes(firstName(id)!));
  return order(named.map(charRef));
}

/** Of those who would answer, the ones there is room for, counting what was told since `from`. */
function withinRoom(chatId: ID, responders: SpeakerRef[], from: number): SpeakerRef[] {
  const { chat, characters, settings } = context(chatId);
  if (!chat) return [];
  const able = responders.filter((r) => canAct(chatId, r));
  return inTurn(chat, able, calledOn(chat, characters, crowdHere(chat), from), Math.max(0, settings.repliesPerTurn - toldSince(chat, from)));
}

/** How many messages of the story go by before the background chimes in unasked again. */
const CROWD_REST = 12;

/** After characters talk among themselves, a background figure may chime in (at most one, and now and then). */
async function crowdReaction(chatId: ID): Promise<SpeakerRef | null> {
  const { chat, settings } = context(chatId);
  if (!chat || !settings.dmDecideTurns) return null;
  if (chat.messages.filter((m) => m.role !== "system").slice(-CROWD_REST).some((m) => m.crowdId)) return null;
  const crowd = crowdCandidates(chat);
  if (crowd.length === 0) return null;
  const chosen = await dmDecide(chatId, crowd, true);
  return chosen?.[0] ? keyToRef(chosen[0]) : null;
}

// ---------------------------------------------------------------------------
// Public actions
// ---------------------------------------------------------------------------


export async function sendMessage(chatId: ID, text: string) {
  if (isBusy() || !state().chats[chatId] || stopped(chatId)) return;
  await exchange(chatId, text);
  // Once everyone has had their say, so nobody changes in the middle of a turn.
  queuePromotions(chatId);
  void rememberSoon(chatId);
}

async function exchange(chatId: ID, text: string) {
  const trimmed = text.trim();
  stopRequested = false;
  {
    const { chat, characters, world } = context(chatId);
    if (chat && crossesLine(trimmed, childHere(chat, characters, world))) return state().setError(`${LINE_CROSSED} Your message wasn't sent.`);
  }

  // Slash commands
  const cmd = trimmed.match(/^\/(\w+)\s*([\s\S]*)$/);
  if (cmd) {
    const [, typed] = cmd;
    const rest = veilFor(chatId).faces.told(cmd[2]);
    const name = ALIASES[typed.toLowerCase()] ?? typed.toLowerCase();
    switch (name) {
      case "action":
      case "item":
      case "check":
        return characterCommand(chatId, name, rest);
      case "roll":
        return playerRoll(chatId, rest);
      case "trade": {
        const { chat, characters } = context(chatId);
        const who = rest.trim().replace(/^@/, "");
        const m = chat && who ? targetsFor(chat, characters).find((c) => c.name.toLowerCase() === who.toLowerCase() || callName(c.name).toLowerCase() === callName(who).toLowerCase()) : undefined;
        if (!m) return state().setError(who ? `"${who}" isn't here to trade with.` : "Usage: /trade @name");
        return openShop(chatId, m.id);
      }
      case "narrate":
        return newTurn(chatId, { kind: "narrator" }, rest.trim() || undefined);
      case "describe":
        if (!rest.trim()) return state().setError("Usage: /describe <thing>");
        return newTurn(chatId, { kind: "narrator" }, `Describe ${rest.trim()} in vivid, sensory detail.`);
    }
  }

  const from = context(chatId).chat?.currentLocationId;
  if (trimmed) companionsLoot(chatId, trimmed);
  if (trimmed) {
    const { chat, characters, settings } = context(chatId);
    const player = playerOf(chat, characters, settings);
    const message = appendMessage(chatId, "user", trimmed, player.character ? { characterId: player.character.id } : {});
    // Playing a party member: the DM resolves their spells, items and checks too.
    if (player.character && settings.dmResolveActions) {
      const abort = new AbortController();
      state().setGenerating({ chatId, messageId: message.id, abort, phase: "dm" });
      await resolveMessage(chatId, message.id, 0, abort.signal);
      syncFight(chatId);
      state().setGenerating(null);
      if (stopRequested) return;
    }
  }

  // Asked to come along, they answer that.
  {
    const { chat, characters, settings } = context(chatId);
    const last = chat?.messages[chat.messages.length - 1];
    const whom = trimmed && chat && last?.role === "user" && settings.dmResolveActions && chat.playerCharacterId && !fightOf(chat) && chat.currentLocationId === from ? askedAlong(chat, characters, veilFor(chatId).faces.told(trimmed)) : undefined;
    if (whom && last && (await askAlong(chatId, last.id, whom, trimmed))) return;
    if (stopRequested) return;
  }

  // Something came upon them, on the way or as they slept: that is told before anything else.
  const met = trimmed ? comeUpon(context(chatId).chat) : undefined;
  if (met) return wake(chatId, met);

  const since = context(chatId).chat?.messages.length ?? 0;
  // The message took the group somewhere: a stop on the way is told by the narrator, before anyone speaks.
  const moved = trimmed && context(chatId).chat?.currentLocationId !== from;
  const going = moved ? journeyOf(context(chatId).chat) : undefined;
  if (going) await newTurn(chatId, { kind: "narrator" }, tellStop(chatId, from, going.name));
  if (stopRequested) return;

  const fighting = context(chatId).chat;
  if (fighting && fightOf(fighting)) {
    if (!trimmed) return endTurnNow(chatId);
    if (fighting.messages[fighting.messages.length - 1]?.turn) return fightRound(chatId);
    // Only words: anyone may answer them, but nobody's turn is used. A bystander you call on may come in.
    const { characters: all } = context(chatId);
    const called = sidesOf(fighting, all, fightOf(fighting)).bystanders.filter((c) => !isMonsterCharacter(c) && namedIn(trimmed.toLowerCase(), callName(c.name))).map((c) => c.id);
    if (called.length) await weighFight(chatId, called);
    if (await heardPeace(chatId, trimmed)) return;
    const speaks = (r: SpeakerRef) => r.kind !== "character" || talks(fighting, all, r.id, () => deriveStates(fighting, all));
    for (const ref of (await pickResponders(chatId)).filter(speaks).slice(0, 2)) {
      if (stopRequested) break;
      if (canAct(chatId, ref)) await newTurn(chatId, ref, undefined, true, true);
    }
    await refereed(chatId);
    return;
  }

  // A search that paid off is told first: nobody else may know of it. Then only those called on have something to say.
  const find = trimmed && !moved ? tellFind(chatId) : undefined;
  if (find) await newTurn(chatId, { kind: "narrator" }, find);
  if (stopRequested) return;

  const { chat: shown, characters: all } = context(chatId);
  const now = shown && toldPlainly(shown, veilFor(chatId));
  // Arrived: the narrator shows the place, unless you spoke to someone there or a closed door stopped you.
  const words = now?.messages[since - 1];
  const arrived = !!moved && !going && !!now && !keptOut(words?.swipes[words.activeSwipe]?.events ?? []);
  const called = (find || arrived) && now ? calledOn(now, all, crowdHere(now), since) : undefined;
  if (!called) keepLow(chatId);
  const responders = called ? called.filter((r) => canAct(chatId, r)) : await pickResponders(chatId);
  const unseen = wentUnseen(chatId);
  await tellMove(chatId);
  if (stopRequested || unseen) return;
  if (moved && !going && !responders.length) return newTurn(chatId, { kind: "narrator" }, tellArrival(chatId, from));
  // Nobody here to answer, and nothing told yet: the narrator says what comes of it.
  if (!find && !responders.length && !answered(context(chatId).chat)) return newTurn(chatId, { kind: "narrator" }, tellAlone(chatId));
  for (const ref of withinRoom(chatId, responders, since)) {
    if (stopRequested) break;
    if (canAct(chatId, ref)) await newTurn(chatId, ref);
    if (await brokeOut(chatId)) return;
  }
  const { chat: after, settings } = context(chatId);
  if (!after || toldSince(after, since) >= settings.repliesPerTurn) return;
  // Characters talked; someone in the background may react to what they said.
  if (!stopRequested && responders.some((r) => r.kind === "character") && !responders.some((r) => r.kind === "crowd")) {
    const ref = await crowdReaction(chatId);
    if (ref && !stopRequested) await newTurn(chatId, ref);
  }
}

/**
 * /action, /item and /check: what the party panel's buttons do, for the
 * character you play. Afterwards the party reacts as if you'd spoken.
 */
async function characterCommand(chatId: ID, name: "action" | "item" | "check", rest: string) {
  const { chat, characters, settings } = context(chatId);
  const c = playerOf(chat, characters, settings).character;
  if (!c) return state().setError("You aren't playing a character in this adventure. Pick one in the party panel.");
  const states = deriveStates(chat, characters);
  const st = states[c.id];
  const present = targetsFor(chat, characters);
  const { what, who, target: named, detail } = parseAction(rest, present);
  const target = named ?? (who ? findByName(present, who) : c);
  if (who && !target) return state().setError(`No one called "${who}" is here.`);
  const on = target && target.id !== c.id ? ` on ${target.name}` : "";

  if (name === "check") {
    const ability = findAbility(what, c);
    if (!ability) return state().setError("Usage: /check <ability>, e.g. /check dex or /check wisdom");
    const check: Action = { kind: "check", actor: c.id, ability, label: `${attributeName(ability, rulesFor(c))} check` };
    logAction(chatId, check, `${c.name} makes a ${attributeName(ability, rulesFor(c))} check.`, await askFirst(chatId, check));
  } else if (name === "action") {
    const spell = findByName(c.spells, what);
    if (!spell) return state().setError(what ? `${c.name} has no action called "${what}".` : "Usage: /action <action>. Type /action and a space to see the list.");
    const cast: Action = { kind: "cast", actor: c.id, spell: spell.name, target: target!.id, detail, on: flawNamed(detail, states[target!.id]) };
    logAction(chatId, cast, castText(c, spell, target, detail), await askFirst(chatId, cast));
    // Aimed at someone else: if it took hold, its effect comes first.
    if (target && target.id !== c.id) await applySpellEffect(chatId, detail);
  } else {
    const item = findByName(st?.inventory ?? [], what);
    if (!item) return state().setError(what ? `${c.name} isn't carrying "${what}".` : "Usage: /item <item>. Type /item and a space to see the list.");
    if (item.kind === "armor") {
      const wear: Action = { kind: "equip", actor: c.id, item: item.name, equipped: !item.equipped };
      logAction(chatId, wear, `${c.name} ${item.equipped ? "takes off" : "puts on"} the ${item.name}.`, await askFirst(chatId, wear));
    } else {
      const use: Action = { kind: "use_item", actor: c.id, item: item.name, target: target!.id, on: flawNamed(detail, states[target!.id]) };
      logAction(
        chatId,
        use,
        (item.kind === "weapon" ? `${c.name} attacks with the ${item.name}${on}` : `${c.name} uses ${item.name}${on}`) + (detail ? `: ${detail.replace(/\.?$/, "")}.` : "."),
        await askFirst(chatId, use),
      );
    }
  }
  await letSceneAnswer(chatId);
}

/** Which of their things with a known defect the details speak of. */
const flawNamed = (detail: string | undefined, st?: ParticipantState) => (detail ? knownDefects(st).find((i) => detail.toLowerCase().includes(i.name.toLowerCase()))?.name : undefined);

/** Let the scene answer, as after anything else you do. */
async function letSceneAnswer(chatId: ID) {
  const { chat } = context(chatId);
  // In a fight, everyone else takes their turn once you've used yours.
  if (chat && fightOf(chat)) return chat.messages[chat.messages.length - 1]?.turn ? fightRound(chatId) : undefined;
  const met = comeUpon(chat);
  if (met) return wake(chatId, met);
  // Before anyone is picked to answer: what has turned up may be one of them.
  wildlife(chatId);
  const since = chat?.messages.length ?? 0;
  const responders = await pickResponders(chatId);
  const unseen = wentUnseen(chatId);
  await tellMove(chatId);
  if (unseen) return;
  for (const ref of withinRoom(chatId, responders, since)) {
    if (stopRequested) break;
    if (canAct(chatId, ref)) await newTurn(chatId, ref);
    if (await brokeOut(chatId)) return;
  }
}

// ---------------------------------------------------------------------------
// Fights
// ---------------------------------------------------------------------------

/** Your last move killed from hiding, and no fight came of it: nobody has anything to answer yet. */
function wentUnseen(chatId: ID): boolean {
  const { chat } = context(chatId);
  const last = chat?.messages[chat.messages.length - 1];
  return !!chat && !fightOf(chat) && !!last?.turn && !!last.swipes[last.activeSwipe]?.events?.some((e) => e.type === "contest" && e.label === SNEAK && e.won);
}

/** The narrator tells the blow you just struck (or the escape you tried), before anyone answers it. */
async function tellMove(chatId: ID) {
  const { chat } = context(chatId);
  const last = chat?.messages[chat.messages.length - 1];
  if (!chat || !last?.turn || stopRequested) return;
  const events = last.swipes[last.activeSwipe]?.events ?? [];
  const blow = events.some((e) => (e.type === "roll" && / vs .+ \(AC /.test(e.label)) || e.type === "stunt" || (e.type === "combat" && e.change === "end"));
  if (blow || (fightOf(chat) && events.some((e) => e.type === "roll" || e.type === "contest" || e.type === "item" || e.type === "hp"))) await newTurn(chatId, { kind: "narrator" }, undefined, false, false, last.id);
}

/** Everyone still to act this round takes their turn: your side first, then the foes. */
async function fightRound(chatId: ID) {
  await tellMove(chatId);
  if (await refereed(chatId)) return;
  if (!stopRequested) {
    // Even when nobody can act (all of them stunned), the round goes by.
    syncRules(chatId);
    syncFight(chatId, { now: true });
    await weighFight(chatId);
    await readyMoves(chatId);
  }
  for (;;) {
    const { chat, characters } = context(chatId);
    const fight = chat && fightOf(chat);
    // An offer of a truce waits for your answer.
    if (!chat || !fight || stopRequested || fight.offer) return;
    const next = stillToAct(chat, characters, deriveStates(chat, characters), fight)[0];
    if (!next) {
      if (await refereed(chatId)) return;
      syncFight(chatId, { over: true });
      // Someone made a brawl of the match: that has other moves.
      return readyMoves(chatId, "stale");
    }
    const before = chat.messages.length;
    await newTurn(chatId, charRef(next));
    // Their turn came to nothing (stopped, or the model failed): don't ask again and again.
    if ((context(chatId).chat?.messages.length ?? 0) <= before) return;
  }
}

/** Lets the round go on where it was stopped; on your own turn, lets it pass. */
async function endTurnNow(chatId: ID) {
  const { chat, characters } = context(chatId);
  const fight = chat && fightOf(chat);
  if (!chat || !fight) return;
  const states = deriveStates(chat, characters);
  if (!stillToAct(chat, characters, states, fight).length) {
    const me = characters[chat.playerCharacterId ?? ""];
    appendMessage(chatId, "system", me && states[me.id] && isDown(me, states[me.id]) ? `The fight goes on around ${me.name}.` : `${youName(chatId)} holds back this turn.`, { turn: true });
  }
  await fightRound(chatId);
}

/** Takes an effect or condition off someone by hand. */
export function endEffect(chatId: ID, who: ID, name: string) {
  const { chat, characters } = context(chatId);
  if (!chat || !characters[who] || isBusy()) return;
  appendMessage(chatId, "system", `${characters[who].name} is no longer ${name.toLowerCase()}.`, {}, [{ type: "condition", actorId: who, condition: name, add: false }]);
}

/** The combat card's End turn (and Continue, when a round was stopped halfway). */
export async function endTurn(chatId: ID) {
  if (isBusy()) return;
  stopRequested = false;
  await endTurnNow(chatId);
  void rememberSoon(chatId);
}

/** Starts a fight by hand, before anyone has struck. */
export function startFight(chatId: ID, ids?: ID[]) {
  const { chat, characters } = context(chatId);
  if (!chat || isBusy() || fightOf(chat) || !fightsHere(chat, characters)) return;
  const states = deriveStates(chat, characters);
  const { foes: hostile, bystanders } = sidesOf(chat, characters);
  let foes = hostile.filter((f) => !isDown(f, states[f.id]));
  if (ids) foes = [...foes, ...bystanders].filter((f) => ids.includes(f.id));
  if (!foes.length) return state().setError("There's no one here to fight.");
  // Others of their kind are here and you aren't taking them on: that only works if they don't notice.
  const kin = kinOf(chat, characters, states, foes.map((f) => f.id));
  const events: GameEvent[] = [];
  const name = youName(chatId);
  const now = awarenessOf(chat);
  if (stillHidden(chat, characters, foes) && kin.every((k) => now.of(k.id) === "unaware")) {
    // Some of them left out: those only notice after the first round, as with any ambush.
    appendMessage(chatId, "system", "The group strikes first.", {}, [startEvent(foes, true)]);
  } else if ((!kin.length && foes.some((f) => now.of(f.id) !== "unaware")) || !characters[chat.playerCharacterId ?? ""]) appendMessage(chatId, "system", "Weapons are drawn.", {}, [startEvent(foes)]);
  else if (sneak(chat, characters, [...foes, ...kin], events)) appendMessage(chatId, "system", `${name} closes in unseen.`, {}, [...events, startEvent(foes, true)]);
  else appendMessage(chatId, "system", kin.length ? `${name} is noticed, and the others come running.` : `${name} is noticed.`, {}, [...events, startEvent([...foes, ...kin])]);
}

/** Keeps clear of creatures that haven't noticed the group: on along the road, back the way they came, or out of sight until they've passed. */
export async function slipPast(chatId: ID, back = false) {
  const { chat, characters } = context(chatId);
  if (!chat || isBusy()) return;
  const seen = unawares(chat, characters, deriveStates(chat, characters));
  if (!seen?.passing) return;
  const to = back ? seen.back : seen.goal;
  if (to) return travelTo(chatId, to);
  sceneChange(chatId, "The group keeps still and out of sight until the danger has passed.", seen.ids.map((id) => ({ type: "scene", change: "leave", characterId: id, reason: MOVED_ON })));
}

/** Who keeps watch over long rests; nobody without an id. */
export const setWatch = (chatId: ID, id: ID | undefined) => update(chatId, (c) => ({ ...c, watch: id }));

/** Takes a foe out of the fight: nobody strikes at it, and it takes no turns, unless it's struck again. */
export function leaveOut(chatId: ID, id: ID) {
  const { chat, characters } = context(chatId);
  if (!chat || !characters[id] || isBusy() || !fightOf(chat)?.foes?.has(id)) return;
  appendMessage(chatId, "system", `${characters[id].name} keeps out of the fight.`, {}, [{ type: "combat", change: "leave", foes: [characters[id].name], ids: [id] }]);
  syncFight(chatId);
}

/** The foes still up in a fight. */
function parleyWith(chatId: ID) {
  const { chat, characters } = context(chatId);
  const fight = chat && fightOf(chat);
  if (!chat || !fight) return null;
  const states = deriveStates(chat, characters);
  const foes = sidesOf(chat, characters, fight).foes.filter((c) => states[c.id] && !isOut(c, states[c.id], fight.intent));
  return { chat, characters, fight, states, foes };
}

/** Your words in a fight: if they ask for peace, or answer an offer, it's settled here. False when they mean something else. */
async function heardPeace(chatId: ID, said: string): Promise<boolean> {
  const at = parleyWith(chatId);
  if (!at?.foes.length || (!at.fight.offer && (!PEACE.test(said) || at.fight.asked === at.fight.turns))) return false;
  const { chat, characters, world, settings } = context(chatId);
  if (!chat) return false;
  const abort = new AbortController();
  state().setGenerating({ chatId, messageId: chat.messages[chat.messages.length - 1].id, abort, phase: "dm" });
  let means: Awaited<ReturnType<typeof readPeace>> = "neither";
  try {
    means = await readPeace({ chat, characters, world, settings }, said, at.fight.offer && characters[at.fight.offer]?.name, abort.signal);
  } catch (err) {
    if (!abort.signal.aborted) console.warn("Reading an offer of peace failed", err);
  } finally {
    state().setGenerating(null);
  }
  if (abort.signal.aborted) return true;
  if (means === "peace") {
    await settleTruce(chatId, said);
    return true;
  }
  if (means === "refuse" && at.fight.offer) {
    addEvents(chatId, [{ type: "combat", change: "refuse", foes: [youName(chatId)], ids: chat.playerCharacterId ? [chat.playerCharacterId] : [] }]);
    await fightRound(chatId);
    return true;
  }
  return false;
}

/**
 * Every foe still up answers your offer (whoever made one has agreed
 * already). The fight ends if all of them agree; otherwise those who do step
 * out of it, and the rest fight on. One of them says it.
 */
async function settleTruce(chatId: ID, offer: string) {
  const at = parleyWith(chatId);
  if (!at?.foes.length) return;
  const { characters, fight, states, foes } = at;
  const { world, settings } = context(chatId);
  const you = at.chat.playerCharacterId;
  addEvents(chatId, fight.offer ? [] : [{ type: "combat", change: "offer", foes: [youName(chatId)], ids: you ? [you] : [] }]);
  const chat = context(chatId).chat!;
  const sides = sidesOf(chat, characters, fight);
  const party = sides.party.filter((c) => states[c.id] && !isDown(c, states[c.id])).length;
  const part = sideHealth(sides.foes, states);
  const threat = (id: ID) => chat.monsters?.find((m) => m.id === id)?.sheet.threat;
  const lean = (c: Character) => (c.id === fight.offer ? 100 : truceLean({ part, threat: threat(c.id), like: scoreOf(states, c.id, you ?? PLAYER), aim: fight.intent?.aim, bold: natureOf(c).bold, foes: party, friends: foes.length }));
  const leans = new Map(foes.map((c) => [c.id, lean(c)]));
  // First it has to cross their mind at all. Nobody rolls who wouldn't hear of it, nor whoever offered it.
  const rules = { chat, characters, world, states, catalog: catalogFor(world?.id) };
  const considers = foes.filter((c) => {
    if (c.id === fight.offer || fight.intent?.aim === "spar") return true;
    if (leans.get(c.id)! <= SURE_NO) return false;
    const rolled = seesPeace(c, rules);
    addEvents(chatId, rolled);
    return passed(rolled);
  });
  const mute = (c: Character) => !talks(chat, characters, c.id, states);
  // Creatures without words go by instinct; what was said means nothing to them.
  const yes = new Set(considers.filter((c) => leans.get(c.id)! >= SURE_YES || (mute(c) && Math.random() * 100 < leans.get(c.id)!)).map((c) => c.id));
  const open = considers.filter((c) => !mute(c) && !yes.has(c.id));
  // Those who stop because they must, and not because they'd like to.
  const made = new Set(foes.filter((c) => fight.intent?.aim !== "spar" && c.id !== fight.offer && sideHealth([c], states) < 0.5).map((c) => c.id));
  if (open.length) {
    const abort = new AbortController();
    state().setGenerating({ chatId, messageId: chat.messages[chat.messages.length - 1].id, abort, phase: "dm" });
    try {
      const hp = (c: Character) => {
        const own = sideHealth([c], states);
        return `They are ${own < 0.3 ? "badly hurt" : own < 0.7 ? "hurt" : "in good shape"}, and lean toward ${leans.get(c.id)! >= 50 ? "peace" : "fighting on"}.`;
      };
      const answers = await answerTruce({ chat, characters, world, settings }, open.map((who) => ({ who: voiced(who, tongueOf(chat, characters, states, who.id)), about: hp(who) })), offer, abort.signal);
      open.forEach((c, i) => {
        if (answers[i] !== "refuses" && answers[i]) yes.add(c.id);
        if (answers[i] === "gives in") made.add(c.id);
      });
    } catch (err) {
      if (!abort.signal.aborted) console.warn("Asking about the truce failed; going by how they lean", err);
      for (const c of open) if (leans.get(c.id)! >= 50) yes.add(c.id);
    } finally {
      state().setGenerating(null);
    }
    // Stopped while they thought about it: nothing is agreed.
    if (abort.signal.aborted) return;
  }
  const agreed = foes.filter((c) => yes.has(c.id));
  const refused = foes.filter((c) => !yes.has(c.id));
  const mark = (change: "agree" | "refuse" | "leave", list: Character[]): GameEvent[] => (list.length ? [{ type: "combat", change, foes: list.map((c) => c.name), ids: list.map((c) => c.id) }] : []);
  const all = !refused.length;
  // Hurt in a contest, or with no love lost: they stop, but not as friends.
  const like = Math.min(...foes.map((c) => scoreOf(states, c.id, you ?? PLAYER)));
  const terms = foes.some((c) => made.has(c.id) || sideHealth([c], states) < 0.5) ? "forced" : like <= -20 || (fight.intent?.aim !== "spar" && like < 6) ? "uneasy" : undefined;
  const why = terms === "forced" ? " They do it because they are in no state to go on, or have no choice, and not out of friendship." : terms === "uneasy" ? " They don't trust them any more than before, and it shows." : "";
  addEvents(chatId, [...mark("agree", agreed), ...mark("refuse", refused), ...(all ? [] : mark("leave", agreed))]);
  // Whoever says no speaks for them; else whoever was asked. Someone who offered it has said their piece.
  const voice = refused.find((c) => !mute(c)) ?? refused[0] ?? agreed.find((c) => c.id !== fight.offer && !mute(c)) ?? agreed.find((c) => c.id !== fight.offer);
  if (voice && !stopRequested && mute(voice))
    await newTurn(chatId, { kind: "narrator" }, all ? `${voice.name} gives up the fight: show it in how it moves, without words. It draws back, wary, and lets ${youName(chatId)} be. The fight is over.` : `${youName(chatId)} tried to end the fight, and ${voice.name} won't have it: show it in how it moves, without words. The fight goes on, but no blow is struck yet.`, false);
  else if (voice && !stopRequested) await newTurn(chatId, charRef(voice.id), all && fight.intent?.join ? `${youName(chatId)} lets the matter of travelling together rest. ${voice.name} isn't convinced, and stays: have them say so in a few words. They are not coming along.` : all ? `${voice.name} agrees to the truce ${youName(chatId)} offered, and lowers their guard. The ${fight.intent?.aim === "spar" ? "contest" : "fight"} is over.${why}` : `${voice.name} refuses the truce ${youName(chatId)} offered, in their own words. The fight goes on, but no blow is struck in this reply.`, false, true);
  const now = context(chatId).chat;
  const still = now && fightOf(now);
  if (all && still) return closeFight(chatId, { ...endEvent(now, context(chatId).characters, still, "truce"), ...(terms && { terms }) });
  // They had offered it halfway through a round: whoever is left goes on.
  if (!all && fight.offer) await fightRound(chatId);
}

/** The combat card's Offer a truce: free, once a round. */
export async function offerTruce(chatId: ID) {
  const at = parleyWith(chatId);
  if (!at?.foes.length || isBusy() || at.fight.asked === at.fight.turns) return;
  stopRequested = false;
  const text = `${youName(chatId)} holds back, and offers a truce.`;
  appendMessage(chatId, "system", text, {});
  await settleTruce(chatId, text);
  void rememberSoon(chatId);
}

/** Your answer to a foe's offer, from the combat card. */
export async function answerOffer(chatId: ID, accept: boolean) {
  const at = parleyWith(chatId);
  if (!at?.fight.offer || isBusy()) return;
  stopRequested = false;
  const them = at.characters[at.fight.offer]?.name ?? "them";
  const you = at.chat.playerCharacterId;
  const text = accept ? `${youName(chatId)} accepts ${them}'s truce.` : `${youName(chatId)} refuses ${them}'s truce.`;
  appendMessage(chatId, "system", text, {}, accept ? [] : [{ type: "combat", change: "refuse", foes: [youName(chatId)], ids: you ? [you] : [] }]);
  if (accept) await settleTruce(chatId, text);
  else await fightRound(chatId);
  void rememberSoon(chatId);
}

/** Your whole side tries to get away: your Dexterity against the quickest foe's. Lost, the turn is spent. */
export async function escapeFight(chatId: ID) {
  const { chat, characters } = context(chatId);
  const fight = chat && fightOf(chat);
  const me = chat && characters[chat.playerCharacterId ?? ""];
  if (!chat || !fight || !me || isBusy()) return;
  const states = deriveStates(chat, characters);
  const foes = sidesOf(chat, characters, fight).foes.filter((f) => !isDown(f, states[f.id]));
  const quickest = [...foes].sort((a, b) => b.stats.abilities.dex - a.stats.abilities.dex)[0];
  if (!quickest || isDown(me, states[me.id])) return;
  stopRequested = false;
  const events: GameEvent[] = [];
  const away = contest(asTheyAre(me, states[me.id]), "dex", asTheyAre(quickest, states[quickest.id]), "dex", "Get away", events);
  // With no foe near any more, the fight ends once this is told.
  if (away) for (const f of foes) events.push({ type: "scene", change: "leave", characterId: f.id, reason: LEFT_BEHIND });
  appendMessage(chatId, "system", away ? `${me.name} breaks away from the fight, and gets clear.` : `${me.name} tries to break away from the fight, and is cut off.`, { turn: true }, events);
  await letSceneAnswer(chatId);
  void rememberSoon(chatId);
}

/**
 * After a cast that won its contest: the spell's effect on the target, added
 * to the cast's own log line (so undoing the cast undoes it too).
 */
async function applySpellEffect(chatId: ID, detail?: string) {
  const { chat, characters, world, settings } = context(chatId);
  const msg = chat?.messages[chat.messages.length - 1];
  const events = msg?.swipes[msg.activeSwipe]?.events ?? [];
  const won = events.find((e): e is Extract<GameEvent, { type: "contest" }> => e.type === "contest" && e.won);
  if (!chat || !msg || !won) return;
  const caster = characters[won.actorId];
  const target = characters[won.targetId];
  const spell = caster?.spells.find((s) => s.name === won.label);
  if (!caster || !target || !spell || (spell.effects?.length && !detail)) return;
  const abort = new AbortController();
  state().setGenerating({ chatId, messageId: msg.id, abort, phase: "dm" });
  try {
    const states = deriveStates(chat, characters);
    const actions = await spellEffect({ chat, characters, world, settings }, caster, target, spell, states, abort.signal, detail);
    if (!actions.length) return;
    const extra = resolveActions(actions, { chat, characters, world, states, catalog: catalogFor(world?.id) });
    patchMessage(chatId, msg.id, (m) => ({
      ...m,
      swipes: m.swipes.map((s, i) => (i === m.activeSwipe ? { ...s, events: [...(s.events ?? []), ...extra] } : s)),
    }));
  } catch (err) {
    if (!abort.signal.aborted) console.warn("Spell effect failed", err);
  } finally {
    state().setGenerating(null);
  }
}

/**
 * Casting on someone else from the panel: it's aimed at them, so they (and
 * whoever else would) answer, and the DM reads the effect off their reply.
 */
export async function castOnSomeone(chatId: ID, action: Action, description: string) {
  if (isBusy()) return;
  logAction(chatId, action, description, await askFirst(chatId, action));
  stopRequested = false;
  await applySpellEffect(chatId, action.kind === "cast" ? action.detail : undefined);
  syncFight(chatId);
  await letSceneAnswer(chatId);
  void rememberSoon(chatId);
}

function playerRoll(chatId: ID, args: string) {
  const [expr, ...labelParts] = args.trim().split(/\s+/);
  if (!expr || !isDiceExpression(expr)) {
    state().setError(`"${expr ?? ""}" isn't a dice expression. Try /roll 1d20+3 or /roll 2d6.`);
    return;
  }
  const label = labelParts.join(" ") || "Roll";
  const { chat, characters, settings } = context(chatId);
  const player = playerOf(chat, characters, settings);
  const persona = player.name;
  const r = roll(expr);
  appendMessage(chatId, "system", `${persona} rolls ${label === "Roll" ? expr : `${label} (${expr})`}.`, {}, [
    { type: "roll", actorId: player.character?.id, label: player.character ? label : `${persona}: ${label}`, expression: r.expression, rolls: r.rolls, modifier: r.modifier, total: r.total },
  ]);
}

/**
 * The game-log line for casting: who it's aimed at, and for spells without
 * dice, what it does (the story has to carry it out, so the target and the
 * DM need to know).
 */
export function castText(caster: Character, given: Character["spells"][number], target?: Character, detail?: string): string {
  const spell = asMeant(given);
  const on = target && target.id !== caster.id ? ` on ${target.name}` : "";
  // The player's own words for this use win over the generic description.
  const said = detail?.trim() || (spell.effect !== "damage" ? spell.description.trim() : "");
  const what = said ? `: ${said.replace(/\.?$/, "")}` : "";
  return `${caster.name} ${typeOf(spell, rulesFor(caster)).verb.trim() || "uses"} ${spell.name}${on}${what}.`;
}

/** A mechanical action the player triggered from the UI (cast, use item, rest, check). */
export function performAction(chatId: ID, action: Action, description: string) {
  if (isBusy() || stopped(chatId)) return;
  if (asksSomething(chatId, action)) return void askFirst(chatId, action).then((yes) => finishAction(chatId, action, description, yes));
  finishAction(chatId, action, description);
}

function finishAction(chatId: ID, action: Action, description: string, yes?: ResolveContext["yes"]) {
  logAction(chatId, action, description, yes);
  // Used your turn in a fight: the others take theirs.
  const { chat } = context(chatId);
  if (!chat || !(comeUpon(chat) || (fightOf(chat) && chat.messages[chat.messages.length - 1]?.turn))) return;
  stopRequested = false;
  void letSceneAnswer(chatId);
}

/** Resolves an action and writes its game line. */
function logAction(chatId: ID, action: Action, description: string, yes?: ResolveContext["yes"]) {
  if (isBusy()) return;
  const { chat, characters, world } = context(chatId);
  if (!chat) return;
  const states = deriveStates(chat, characters);
  // What you try uses your turn, unless the engine refused it.
  const mine = "actor" in action && findParticipant({ chat, characters }, action.actor)?.id === chat.playerCharacterId;
  const events = resolveActions([action], { chat, characters, world, states, catalog: catalogFor(world?.id), bestiary: bestiaryFor(world?.id), yes, mayWake: true, round: roundsOf(chat) + (mine && takesTurn(action) ? 1 : 0) });
  const turn = mine && takesTurn(action) && events.some((e) => e.type !== "note");
  const line = appendMessage(chatId, "system", description, { action, ...(turn && { turn }) }, events);
  syncFight(chatId);
  if (!mayBeFresh(chat, world, events)) return;
  const abort = new AbortController();
  state().setGenerating({ chatId, messageId: line.id, abort, phase: "dm" });
  void withFresh(chatId, events, abort.signal, true)
    .then((made) => {
      if (made === events || abort.signal.aborted) return;
      // What came of it since (a fight that began) stays.
      patchMessage(chatId, line.id, (m) => ({ ...m, swipes: m.swipes.map((s, i) => (i === m.activeSwipe ? { ...s, events: (s.events ?? []).map((e) => made[events.indexOf(e)] ?? e) } : s)) }));
    })
    .finally(() => state().setGenerating(null));
}

/** Where something found in a chest or by searching could be new to the world: which of the events, and which item in it. */
function freshSpot(events: GameEvent[], world: World): { at: number; item: Ware } | undefined {
  // Items a table asks for by name are there because they should be.
  const { items } = state();
  const set = new Set(worldLoot(world).tables.flatMap((t) => (t.extras ?? []).map((x) => items[x.itemId]?.name)));
  for (const [at, e] of events.entries()) {
    if (e.type !== "thing" || e.change !== "hold" || !(e.fill || e.reason === FOUND)) continue;
    // Already on its way into a pack or onto the floor, by name: it stays what it is.
    const rest = JSON.stringify(events.filter((_, i) => i !== at));
    const item = e.items.find((w) => w.rarity && !w.recipe && !set.has(w.name) && !rest.includes(w.name));
    if (item) return { at, item };
  }
}
/** The dice for it. Only in a quiet moment: nobody waits for an idea in a fight. */
const mayBeFresh = (chat: Chat, world: World | undefined, events: GameEvent[]) => !!world && !fightOf(chat) && !!freshSpot(events, world) && Math.random() * 100 < FRESH[worldLoot(world).fresh];

/** Now and then one of the things found is newly made up, as fine as the one it stands in for. It joins the world's items. */
async function withFresh(chatId: ID, events: GameEvent[], signal: AbortSignal, sure = false): Promise<GameEvent[]> {
  const { chat, world, settings } = context(chatId);
  if (!chat || !world || signal.aborted || !(sure || mayBeFresh(chat, world, events))) return events;
  const { at, item } = freshSpot(events, world)!;
  const e = events[at] as Extract<GameEvent, { type: "thing"; change: "hold" }>;
  const place = placeOf(chat, world, chat.currentLocationId);
  const inside = deriveThings(chat, world).things.find((t) => t.thing.id === e.holdId)?.thing;
  const table = inside && containerTable(inside, worldLoot(world).tables);
  const only = table ? wants(table, rulesOf(world)) : "";
  try {
    const [made] = await generateItems({
      settings,
      world,
      direction: `One thing found ${inside ? `in this: ${inside.name}${inside.text ? ` (${inside.text})` : ""}, ` : "lying hidden "}at ${place?.name ?? "a place"}${place?.description ? `: ${place.description.slice(0, 300)}` : ""}. Something that would really be there.${only ? ` It must be one of these: ${only}.` : ""}`,
      count: 1,
      rarity: item.rarity,
      kind: item.kind,
      existingNames: catalogFor(world.id).map((i) => i.name),
      signal,
    });
    if (!made || signal.aborted || (table && !fits(made, table, rulesOf(world)))) return events;
    const fresh: CatalogItem = { ...blankItem([world.id]), ...made };
    useStore.getState().saveItem(fresh);
    return events.map((x, i) => (i === at ? { ...e, items: e.items.map((w) => (w === item ? asLeft([{ ...copyFields(fresh), quantity: 1 }], world)[0] : w)) } : x));
  } catch (err) {
    if (!signal.aborted) console.warn("Nothing new was made up", err);
    return events;
  }
}

/** Whether a game line can be rolled again: it has dice, and nothing the player did since depends on it. */
export function canReroll(chat: Chat, messageId: ID): boolean {
  const k = chat.messages.findIndex((m) => m.id === messageId);
  const m = chat.messages[k];
  // (A close look is had once, for better or worse, and gathering has only so many goes.)
  if (!m?.action || m.action.kind === "inspect" || m.action.kind === "discover" || m.action.kind === "gather") return false;
  const ev = m.swipes[m.activeSwipe]?.events ?? [];
  if (!ev.some((e) => e.type === "roll" || e.type === "contest")) return false;
  return chat.messages.slice(k + 1).every((x) => x.role !== "user" && !x.action);
}

/**
 * Rolls an action again: the replies that answered the old roll go, the
 * action is resolved anew from the state just before it, and the scene answers again.
 */
export async function rerollAction(chatId: ID, messageId: ID) {
  if (isBusy()) return;
  const before = context(chatId).chat;
  if (!before || !canReroll(before, messageId)) return;
  const k = before.messages.findIndex((m) => m.id === messageId);
  const action = before.messages[k].action!;
  const answered = before.messages.length > k + 1;
  update(chatId, (c) => ({ ...c, messages: c.messages.slice(0, k + 1) }));
  const { chat, characters, world } = context(chatId);
  if (!chat) return;
  const states = deriveStates(chat, characters, k);
  const yes = await askFirst(chatId, action);
  const events = resolveActions([action], { chat, characters, world, states, catalog: catalogFor(world?.id), now: chatTime(chat, world, k), yes });
  patchMessage(chatId, messageId, (m) => ({
    ...m,
    swipes: m.swipes.map((s, i) => (i === m.activeSwipe ? { ...s, events, createdAt: Date.now() } : s)),
  }));
  stopRequested = false;
  const actorId = "actor" in action ? action.actor : undefined;
  const aimedElsewhere = action.kind === "cast" && action.target && action.target !== actorId && characters[action.target]?.name !== actorId;
  if (aimedElsewhere) await applySpellEffect(chatId, action.detail);
  syncFight(chatId);
  if (answered && !stopRequested) await letSceneAnswer(chatId);
}

/** Brings monsters from the bestiary into the scene (the Monsters section's "Add"). */
export function addMonsters(chatId: ID, monsterId: ID, count = 1) {
  if (isBusy()) return;
  const { chat, world: sceneWorld } = context(chatId);
  const sheet = state().monsters[monsterId];
  if (!chat || !sheet) return;
  const instances = comeForth(chat, sceneWorld, sheet, Math.max(1, Math.min(8, count)), { catalog: catalogFor(sceneWorld?.id) });
  // You brought it back yourself: the DM may track it again.
  update(chatId, (c) => withoutGone(c, sheet.name));
  const names = instances.map((i) => i.name);
  const text = names.length === 1 ? `${names[0]} appears.` : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} appear.`;
  const hurt = instances.filter((i) => i.wound).map((i) => ` ${i.name} is already hurt: ${i.wound}.`).join("");
  appendMessage(chatId, "system", text + hurt, {}, instances.map((instance) => ({ type: "monster", change: "spawn", instance })));
  syncFight(chatId);
}

/** A monster leaves the scene (fled, or cleared away once slain). */
export function dismissMonster(chatId: ID, id: ID) {
  const { characters } = context(chatId);
  const name = characters[id]?.name;
  update(chatId, (c) => {
    const next = { ...c, participants: c.participants.map((p) => (p.characterId === id && p.monster ? { ...p, status: "away" as const } : p)) };
    // Gone for good: the DM won't bring it back (as a monster or a figure) unless you do.
    return name ? withGone(next, name) : next;
  });
  if (name && !isBusy()) appendMessage(chatId, "system", `${name} is gone.`);
}

/** Manually prompt one character to take a turn (for "manual" characters, or anyone). */
// ---------------------------------------------------------------------------
// Trading
// ---------------------------------------------------------------------------

/** Who buys and sells: the character the player plays. */
function shopper(chatId: ID): Character | null {
  const { chat, characters, settings } = context(chatId);
  const c = playerOf(chat, characters, settings).character ?? null;
  if (!c) state().setError("Pick who you play in the party panel first: they do the buying and selling.");
  return c;
}

/** Something done with an object from the panel: open it, pick its lock, break it, light it, take it along. */
export function useThing(chatId: ID, thingId: ID, deed: Deed) {
  const c = shopper(chatId);
  const { chat, characters, world } = context(chatId);
  const t = chat && deriveThings(chat, world).things.find((x) => x.thing.id === thingId);
  if (!c || !t || isBusy()) return;
  const arm = deed === "break" ? breaker(deriveStates(chat, characters)[c.id]?.inventory ?? []) : undefined;
  performAction(chatId, { kind: "thing", actor: c.id, thing: thingId, deed, ...(deed === "break" && { item: arm?.name ?? BARE_HANDS }) }, deed === "open" && t.locked ? `${c.name} tries to open ${theThing(t.thing.name)}.` : deedText(c.name, t.thing, deed, arm?.name));
}

/** Goes up to something to gather from: its card opens in the story. */
export function goGather(chatId: ID, thingId: ID) {
  const c = shopper(chatId);
  const { chat, world } = context(chatId);
  const t = chat && deriveThings(chat, world).things.find((x) => x.thing.id === thingId);
  if (!c || !t || isBusy()) return;
  performAction(chatId, { kind: "gather", actor: c.id, thing: thingId, open: true }, `${c.name} sets to work at ${theThing(t.thing.name)}.`);
}

/** One go from the gathering card. It adds up on the card's own message while that's the latest, else it opens a new one. */
export function gatherAt(chatId: ID, messageId: ID, thingId: ID, who: ID) {
  if (isBusy()) return;
  const { chat, characters, world } = context(chatId);
  const last = chat?.messages[chat.messages.length - 1];
  const t = chat && deriveThings(chat, world).things.find((x) => x.thing.id === thingId);
  if (!chat || !last || !t || !characters[who]) return;
  const action: Action = { kind: "gather", actor: who, thing: thingId };
  if (last.id !== messageId || last.role !== "system") return performAction(chatId, action, `${characters[who].name} sets to work at ${theThing(t.thing.name)}.`);
  const events = followed(chatId, resolveActions([action], { chat, characters, world, states: deriveStates(chat, characters), catalog: catalogFor(world?.id), bestiary: bestiaryFor(world?.id), round: roundsOf(chat) }));
  const why = !events.some((e) => e.type === "gather") && events.find((e) => e.type === "note");
  if (why) return state().setError(`${(why as { text: string }).text}.`);
  patchSwipe(chatId, last.id, last.activeSwipe, { events: [...(last.swipes[last.activeSwipe]?.events ?? []), ...events] });
  applyMoves(chatId, events);
  syncSky(chatId);
  syncRules(chatId);
}

/** Items and coins between your pack and something you can reach here: a chest, the ground, a body. */
export function swapWith(chatId: ID, hold: ID, take: { name: string; quantity: number }[], put: { name: string; quantity: number }[], coins: number) {
  const c = shopper(chatId);
  const { chat, characters, world } = context(chatId);
  if (!c || !chat || isBusy()) return;
  try {
    const from = reach({ chat, characters, world, states: deriveStates(chat, characters) }, deriveThings(chat, world), hold);
    const action = { kind: "swap" as const, actor: c.id, hold, take, put, coins };
    performAction(chatId, action, swapText(c.name, action, from.name));
  } catch (err) {
    state().setError(err instanceof Error ? `${err.message}.` : String(err));
  }
}

/** The companions take what suits them out of one thing: a line in the log, with whatever they put on. */
export function letOthersPick(chatId: ID, hold: ID, asked = true) {
  const { chat, characters, world } = context(chatId);
  if (!chat || isBusy() || fightOf(chat)) return;
  const picks = picksFrom({ chat, characters, world }, hold, asked);
  const shares = coinShares({ chat, characters, world }, hold, asked);
  if (!picks.length && !shares.length) return;
  try {
    const states = deriveStates(chat, characters);
    const { name } = reach({ chat, characters, world, states }, deriveThings(chat, world), hold);
    const events = resolveActions(picksAsActions(picks, hold, shares), { chat, characters, world, states, catalog: catalogFor(world?.id), round: roundsOf(chat) });
    const lines = [...new Set([...picks, ...shares].map((p) => p.who))].map((who) => swapText(who.name, { hold, coins: shares.find((x) => x.who === who)?.coins, take: picks.filter((p) => p.who === who).map((p) => ({ name: p.item, quantity: 1 })) }, name));
    if (events.some((e) => e.type === "item" || e.type === "coins")) appendMessage(chatId, "system", lines.join(" "), {}, events);
  } catch (err) {
    // Something came in between: the loot just stays where it is.
    console.warn("Companions left the loot", err);
  }
}

/** The player is done looting: with other words on their mind (`said`), or on their way out. Then it's the others' turn. */
function companionsLoot(chatId: ID, said?: string) {
  const { chat, characters, world, settings } = context(chatId);
  if (!chat || !settings.companionsLoot || fightOf(chat)) return;
  for (const hold of doneWith({ chat, characters, world }, said)) letOthersPick(chatId, hold, false);
}

/** A present character shows their wares (the Trade button, /trade), then says something about them. */
export async function openShop(chatId: ID, merchantId: ID) {
  if (isBusy()) return;
  const { characters } = context(chatId);
  const m = characters[merchantId];
  if (!m || !shopper(chatId)) return;
  performAction(chatId, { kind: "trade", actor: m.id }, `${m.name} shows what they have for sale.`);
  // What's really on offer, so the pitch doesn't invent stock.
  const { chat } = context(chatId);
  const v = chat && openVisit(chat, m.id, deriveStates(chat, context(chatId).characters));
  const goods = v?.wares.slice(0, 6).map((w) => w.name) ?? [];
  stopRequested = false;
  await newTurn(
    chatId,
    { kind: "character", id: m.id },
    `Offer your wares in a line or two, in character, and wait for an answer.${goods.length ? ` You have, among other things: ${goods.join(", ")}. Mention a thing or two of these at most; no prices or deals.` : " You have only what you carry."}`,
    false,
  );
  void rememberSoon(chatId);
}

/** The visit opened by this message, as it stands now. */
function visitAt(chatId: ID, openMessageId: ID) {
  const { chat, characters } = context(chatId);
  if (!chat) return null;
  const at = chat.messages.findIndex((m) => m.id === openMessageId);
  const states = deriveStates(chat, characters);
  const v = at >= 0 ? shopVisit(chat, at, states) : null;
  return v?.open ? { v, states, chat, characters } : null;
}

/** Something of the group's that a merchant makes better: a level up, or a gem set into it. */
export interface Job {
  how: "upgrade" | "enchant";
  who: ID;
  name: string;
  /** With the group's materials. */
  mine?: boolean;
  gem?: string;
}

/** Settles a trade from the shop card: coins and items both ways, then the merchant answers. */
export async function tradeGoods(chatId: ID, openMessageId: ID, buy: { name: string; quantity: number }[], sell: { name: string; quantity: number }[], mend: { who: ID; name: string }[] = [], order: { recipe: ID; mine: boolean }[] = [], jobs: Job[] = []) {
  if (isBusy()) return;
  const found = visitAt(chatId, openMessageId);
  const buyer = shopper(chatId);
  if (!found || !buyer) return;
  const { v, states, characters, chat } = found;
  const merchant = characters[v.merchantId];
  const world = context(chatId).world;
  const rules = rulesOf(world);
  const mine = states[buyer.id]?.inventory ?? [];
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const bought: TradeLine[] = [];
  const sold: TradeLine[] = [];
  const events: GameEvent[] = [];
  const fields = ({ id: _i, quantity: _q, equipped: _e, at: _a, own: _o, ...rest }: Partial<Item> & { own?: boolean }) => rest as Omit<Item, "id" | "quantity">;
  for (const b of buy) {
    const w = v.wares.find((x) => same(x.name, b.name));
    if (!w || b.quantity < 1 || b.quantity > w.quantity) return state().setError(`${merchant.name} doesn't have ${b.quantity} ${b.name}.`);
    bought.push({ name: w.name, quantity: b.quantity, price: buyPrice(w, v.haggled, worthLeft(w, b.quantity, rules)) });
    events.push({ type: "item", actorId: buyer.id, itemName: w.name, delta: b.quantity, reason: `bought from ${merchant.name}`, item: handed(w, b.quantity, rules, fields) });
    if (w.own) events.push({ type: "item", actorId: merchant.id, itemName: w.name, delta: -b.quantity, reason: `sold to ${buyer.name}`, item: handed(w, b.quantity, rules, fields) });
  }
  for (const s of sell) {
    const it = mine.find((x) => same(x.name, s.name));
    if (!it || s.quantity < 1 || s.quantity > it.quantity) return state().setError(`${buyer.name} doesn't have ${s.quantity} ${s.name}.`);
    if (it.kind === "quest") return state().setError(`${merchant.name} won't buy ${it.name}.`);
    if (s.quantity > it.quantity - ownedBy(it, merchant.id)) return state().setError(`${veilFor(chatId).hide(merchant.name)} knows that ${veilFor(chatId).hide(it.name)}: it was stolen from them.`);
    if (it.equipped && s.quantity >= it.quantity) return state().setError(`Take it off first: ${veilFor(chatId).hide(it.name)}.`);
    sold.push({ name: it.name, quantity: s.quantity, price: sellPrice(it, v.haggled, worthLeft(it, s.quantity, rules)) });
    events.push({ type: "item", actorId: buyer.id, itemName: it.name, delta: -s.quantity, reason: `sold to ${merchant.name}` });
    events.push({ type: "item", actorId: merchant.id, itemName: it.name, delta: s.quantity, reason: `bought from ${buyer.name}`, item: { ...handed(it, s.quantity, rules, fields), veiled: undefined } });
  }
  let fee = 0;
  const done: string[] = [];
  for (const { who, name } of mend) {
    const item = () => states[who]?.inventory.find((x) => same(x.name, name));
    const it = item();
    const ours = who === buyer.id || chat.participants.some((p) => p.characterId === who && p.status === "group" && isPresent(p));
    if (!it || !ours || !repairs(merchant, it, world)) return state().setError(`${merchant.name} can't repair that.`);
    fee += repairPrice(it, world, catalogFor(world?.id), v.haggled);
    done.push(who === buyer.id ? `the ${it.name}` : `${characters[who].name}'s ${it.name}`);
    const push = (e: GameEvent) => void (events.push(e), applyEvent(states, e, characters));
    for (const b of toRepair(it, rules)) changeItemBar({ item, who, rules, push }, b.key, b.max, "repaired", "all");
  }
  // Made to order: from what the group has with it, or all theirs.
  const catalog = catalogFor(world?.id);
  const crafting = craftingOf(world);
  const makes = order.length && crafting.merchants !== "off" ? merchantRecipes(merchant, world, catalog) : [];
  const ordered: TradeLine[] = [];
  let minutes = 0;
  for (const o of order) {
    const it = makes.find((x) => x.recipe.id === o.recipe);
    if (!it || (!o.mine && crafting.merchants !== "both")) return state().setError(`${merchant.name} can't make that.`);
    const { recipe } = it;
    const push = (e: GameEvent) => void (events.push(e), applyEvent(states, e, characters));
    if (o.mine) {
      const got = gather(recipe.parts, packsOf(chat, buyer.id, states), catalog);
      if (!got.ok) return state().setError(`The materials for ${recipe.name} aren't all there.`);
      for (const t of got.takes) push({ type: "item", actorId: t.who, itemName: t.name, delta: -t.quantity, reason: `made into ${recipe.name}` });
    }
    const price = orderPrice(recipe, it.makes, crafting, o.mine, v.haggled);
    fee += price;
    minutes += recipe.minutes;
    push({ type: "item", actorId: buyer.id, itemName: it.makes.name, delta: recipe.count, reason: `made by ${merchant.name}`, item: copyFields(it.makes) });
    const line = ordered.find((l) => l.name === it.makes.name);
    if (line) line.quantity += recipe.count;
    else ordered.push({ name: it.makes.name, quantity: recipe.count, price: Math.round(price / recipe.count) });
  }
  const better: string[] = [];
  for (const j of jobs) {
    const push = (e: GameEvent) => void (events.push(e), applyEvent(states, e, characters));
    const packs = packsOf(chat, buyer.id, states);
    const inv = packs.find((p) => p.who === j.who)?.items ?? [];
    const it = inv.find((x) => same(x.name, j.name));
    if (!it || crafting.merchants === "off") return state().setError(`${merchant.name} can't do that.`);
    if (sell.some((s) => (j.who === buyer.id && same(s.name, it.name)) || (!!j.gem && same(s.name, j.gem)))) return state().setError(`Sell the ${it.name} or have it worked on, not both.`);
    const others = inv.filter((x) => x !== it || x.quantity > 1);
    const rate = rates(v.haggled).buy;
    const whose = j.who === buyer.id ? `the ${it.name}` : `${characters[j.who].name}'s ${it.name}`;
    if (j.how === "upgrade") {
      if (!nextUpgrade(it, crafting) || !dealsIn(merchant, it, world) || (!j.mine && crafting.merchants !== "both")) return state().setError(`${merchant.name} can't upgrade that.`);
      if (j.mine) {
        const got = gather(upgradeParts(it, world, catalog), packs, catalog);
        if (!got.ok) return state().setError(`The materials for the ${it.name} aren't all there.`);
        for (const t of got.takes) push({ type: "item", actorId: t.who, itemName: t.name, delta: -t.quantity, reason: `upgrading the ${it.name}` });
      }
      fee += upgradePrice(it, world, catalog, !!j.mine, rate);
      minutes += upgradeMinutes(it);
      const item = freeName(upgraded(it, rules), others);
      push({ type: "rework", how: "upgrade", actorId: j.who, itemName: it.name, won: true, by: merchant.name, into: item.name, item });
      better.push(`upgrade ${whose}`);
    } else {
      const from = packs.map((p) => ({ who: p.who, gem: p.items.find((x) => x.bears && same(x.name, j.gem ?? "")) })).find((x) => x.gem);
      const made = from?.gem && isEnchanter(merchant, crafting) ? enchanted(it, from.gem.bears!, rules, crafting) : null;
      if (!from?.gem || !made) return state().setError(`${merchant.name} can't do that.`);
      fee += enchantPrice(from.gem, crafting, rate);
      minutes += ENCHANT_MINUTES;
      const item = freeName(made.item, others);
      const lost = made.lost && (made.lost.word ?? effectOf(made.lost, rules)?.name);
      push({ type: "item", actorId: from.who, itemName: from.gem.name, delta: -1, reason: `set into the ${it.name}` });
      push({ type: "rework", how: "enchant", actorId: j.who, itemName: it.name, won: true, by: merchant.name, into: item.name, item, ...(lost && { lost }) });
      better.push(`set the ${from.gem.name} into ${whose}`);
    }
  }
  if (minutes) events.push(timeEvent(minutes, `${merchant.name} at work`));
  if (!bought.length && !sold.length && !done.length && !ordered.length && !better.length) return;
  const net = sold.reduce((n, l) => n + l.price * l.quantity, 0) - bought.reduce((n, l) => n + l.price * l.quantity, 0) - fee;
  const purse = states[buyer.id]?.coins ?? 0;
  const till = states[merchant.id]?.coins ?? 0;
  if (net < 0 && -net > purse) return state().setError(`${buyer.name} has ${purse} coins, not ${-net}.`);
  if (net > 0 && net > till) return state().setError(`${merchant.name} has only ${till} coins to pay with, not ${net}.`);
  if (net)
    events.unshift(
      { type: "coins", actorId: buyer.id, delta: net, reason: net < 0 ? `paid ${merchant.name}` : `paid by ${merchant.name}` },
      { type: "coins", actorId: merchant.id, delta: -net, reason: net < 0 ? `paid by ${buyer.name}` : `paid ${buyer.name}` },
    );
  events.push({ type: "trade", merchantId: merchant.id, buyerId: buyer.id, bought: [...bought, ...ordered], sold, net });
  const what = [bought.length ? `buys ${lineList(bought)} from ${merchant.name}` : "", sold.length ? `sells ${lineList(sold)} to ${bought.length ? "them" : merchant.name}` : "", done.length ? `has ${merchant.name} repair ${done.join(", ")}` : "", ordered.length ? `has ${merchant.name} make ${lineList(ordered)}` : "", better.length ? `has ${merchant.name} ${better.join(" and ")}` : ""].filter(Boolean).join(" and ");
  const pay = net < 0 ? `, paying ${-net} coin${net === -1 ? "" : "s"}` : net > 0 ? ` for ${net} coin${net === 1 ? "" : "s"}` : ", an even swap";
  appendMessage(chatId, "system", `${buyer.name} ${what}${pay}.`, {}, events);
  stopRequested = false;
  await letSceneAnswer(chatId);
  void rememberSoon(chatId);
}

/** Haggling, once a visit: Charisma against the merchant's best of Wisdom or Charisma. */
export async function haggle(chatId: ID, openMessageId: ID) {
  if (isBusy()) return;
  const found = visitAt(chatId, openMessageId);
  const buyer = shopper(chatId);
  if (!found || !buyer || found.v.haggled !== undefined) return;
  const merchant = found.characters[found.v.merchantId];
  const events: GameEvent[] = [];
  const resist = merchant.stats.abilities.wis > merchant.stats.abilities.cha ? "wis" : "cha";
  const won = contest(buyer, "cha", merchant, resist, "Haggle", events);
  events.push({ type: "shop", change: "haggle", merchantId: merchant.id, buyerId: buyer.id, won });
  appendMessage(chatId, "system", `${buyer.name} haggles with ${merchant.name} over the prices.`, {}, events);
  stopRequested = false;
  await letSceneAnswer(chatId);
  void rememberSoon(chatId);
}

/** Done trading: the card closes. */
export function leaveShop(chatId: ID, openMessageId: ID) {
  if (isBusy()) return;
  const found = visitAt(chatId, openMessageId);
  if (!found) return;
  const merchant = found.characters[found.v.merchantId];
  appendMessage(chatId, "system", `${youName(chatId)} is done trading with ${merchant.name}.`, {}, [{ type: "shop", change: "close", merchantId: merchant.id }]);
}

export async function promptCharacter(chatId: ID, characterId: ID) {
  if (isBusy()) return;
  stopRequested = false;
  await newTurn(chatId, { kind: "character", id: characterId });
  void rememberSoon(chatId);
}

export async function narrate(chatId: ID, instruction?: string) {
  if (isBusy()) return;
  stopRequested = false;
  await newTurn(chatId, { kind: "narrator" }, instruction);
  void rememberSoon(chatId);
}

const remembering = new Set<ID>();
/**
 * Every few messages, has the DM write down what the characters present will
 * remember (see lib/memory.ts). Runs after an exchange, not between speakers.
 */
async function rememberSoon(chatId: ID) {
  const { chat, characters, world, settings } = context(chatId);
  if (!chat || stopRequested) return;
  void keepUp(chatId);
  if (remembering.has(chatId)) return;
  const mark = chat.memoriesUpto ? chat.messages.findIndex((m) => m.id === chat.memoriesUpto) + 1 : 0;
  const upto = chat.messages.length;
  if (upto - mark < MEMORY_EVERY) return;
  const from = Math.max(mark, upto - 2 * MEMORY_EVERY);
  const who = rememberers(chat, characters);
  remembering.add(chatId);
  try {
    const ids = new Set(who.map((c) => c.id));
    const existing = (chat.memories ?? [])
      .filter((m) => ids.has(m.characterId))
      .slice(-30)
      .map((m) => ({ name: characters[m.characterId]?.name ?? "", text: m.text }));
    const found = await extractMemories({ chat, characters, world, settings }, from, upto, who, existing);
    const lastId = chat.messages[upto - 1].id;
    const you = characters[chat.playerCharacterId ?? ""];
    const added = found.flatMap((f) => {
      const c = who.find((w) => w.name === f.name);
      // Nor do they remember a theft as yours when nobody saw it.
      if (c && you && f.text.includes(callName(you.name)) && blamesUnseen(chat, characters, c.id, f.text)) return [];
      return c ? [{ ...newMemory(c.id, f.text), upto: lastId }] : [];
    });
    state().updateChat(chatId, (c) => ({ ...c, memoriesUpto: lastId, memories: [...(c.memories ?? []), ...added] }));
  } catch (err) {
    console.warn("Memory pass failed", err);
  } finally {
    remembering.delete(chatId);
  }
}

/** The hour, said again where the narrator is asked to set a new scene: from the world notes alone it gets lost, and every arrival turns to dawn. */
const hourNow = (chat: Chat, world: World | undefined) => `It is now ${timeOfDayLabel(calendarOf(world), chatTime(chat, world))}: keep the light, and what people are busy with, true to that.`;

/** What the narrator is asked at a stop on the way. */
function tellStop(chatId: ID, fromId: ID | undefined, to: string): string {
  const { chat, world } = context(chatId);
  const from = placeOf(chat, world, fromId);
  const here = placeOf(chat, world, chat.currentLocationId);
  const kind = here?.between && landmarkKind(here.between.kind);
  const cal = calendarOf(world);
  const goal = journeyOf(chat)?.id;
  const left = goal && spanLabel(cal, travelMinutes(chatPlaces(chat, world), chat?.currentLocationId, goal, cal));
  return (
    `The group is on the way ${from ? `from ${from.name} ` : ""}to ${to}, and has come as far as ${here?.name ?? "a stop on the road"}. They are NOT at ${to} yet${left ? `: it is still ${left} away` : ""}. In a few sentences, describe the stretch of road behind them and this place${kind ? `: ${kind.tell}` : ""}. ${hourNow(chat, world)} ` +
    `Most stops on a journey are uneventful, and that's fine. Then stop, so the player can look around, rest or go on.`
  );
}
/** Whether the latest thing in the story is already an answer. */
const answered = (chat: Chat | undefined) => ["narrator", "character"].includes(chat?.messages[chat.messages.length - 1]?.role ?? "");

/** What the narrator is asked when the player's search found something: what an errand is after, or what lay there. */
function tellFind(chatId: ID): string | undefined {
  const { chat, characters, settings } = context(chatId);
  const last = [...(chat?.messages ?? [])].reverse().find((m) => m.role !== "system");
  if (!chat || last?.role !== "user") return undefined;
  const events = last.swipes[last.activeSwipe]?.events ?? [];
  const goal = events.flatMap((e) => (e.type === "quest" && e.change === "step" && e.how === "found" ? [e.goal] : []))[0];
  const lay = events.flatMap((e) => (e.type === "thing" && e.change === "hold" && e.reason === FOUND ? [e] : []))[0];
  if (!goal && !lay) return undefined;
  const name = callName(playerOf(chat, characters, settings).name);
  return (
    `The dice decided: ${name}'s search WORKED. In 2 to 4 sentences, tell how it pays off. ` +
    (goal ? `This is what they set out to do, and it is done: "${goal}". Show who or what they were looking for, right here, close enough to deal with. ` : `It turns up exactly this, lying there: ${holdText(lay)}. Nobody has picked it up yet. `) +
    `Go no further than the find: nobody has spoken to anyone about it yet, and nothing has changed hands. Leave ${name}'s words, thoughts and next move to the player.`
  );
}

/** What the narrator is asked when the player does something with nobody around to answer. */
function tellAlone(chatId: ID): string {
  const { chat, characters, settings } = context(chatId);
  const name = callName(playerOf(chat, characters, settings).name);
  const last = chat?.messages[chat.messages.length - 1];
  const events = last?.swipes[last.activeSwipe]?.events ?? [];
  const failed = events.some(failedTry);
  const kept = keptOut(events);
  const hidden = !!chat && !!awarenessOf(chat).sneaking;
  const found = events.flatMap((e) => (e.type === "thing" && e.change === "hold" && e.reason === FOUND ? [e] : []))[0];
  const won = events.some((e) => e.type === "roll" && / vs DC \d+: success/.test(e.label));
  return (
    `${hidden ? `Whoever here has noticed ${name} or not stands above: keep to it, and let ${name} see and overhear what those who haven't noticed are about.` : (chat?.participants ?? []).some((p) => isPresent(p) && p.characterId !== chat?.playerCharacterId) || (chat && crowdHere(chat).length) ? "Nobody here has anything to say to this: give no one any lines, and keep whoever is around in the background at most." : "Nobody else is here to answer."} In 2 to 4 sentences, tell what comes of what ${name} just did. ` +
    (kept ? `They did NOT get into ${kept}: it is closed to them, and nobody has let them in. Show what keeps them out (a lock, a guard, a sign, a bolted gate, whatever suits the place); they are still outside. ` : failed ? `The dice decided: the try FAILED. It turns up nothing and changes nothing, and it shows why. ` : found ? `The dice decided: the search WORKED. It turns up exactly this: ${holdText(found)}${found.items.map((i) => (i.description ? `. ${i.name}: ${i.description.split(/(?<=[.!?])\s/)[0]}` : "")).join("")} Show where it was and how it looks, by its name, and leave it lying there: nobody has picked it up. ` : won ? `The dice decided: the try WORKED. Show plainly what it brings, one concrete thing that fits this place and what ${name} was after. ` : "") +
    `Leave ${name}'s words, thoughts and next move to the player, and stop where they can act.`
  );
}

/** What the narrator is asked on arriving somewhere. */
function tellArrival(chatId: ID, fromId: ID | undefined): string {
  const { chat, world } = context(chatId);
  const from = placeOf(chat, world, fromId);
  const last = [...(chat?.messages ?? [])].reverse().find((m) => m.role === "user");
  const kept = keptOut(last?.swipes[last.activeSwipe]?.events ?? []);
  if (kept)
    return `The group came to ${placeOf(chat, world, chat?.currentLocationId)?.name} to go on into ${kept}, but it is closed to them, and nobody has let them in. In 2 to 4 sentences, show how they get as far as that and what keeps them out (a lock, a guard, a sign, whatever suits the place); they are still outside it. Then stop at a moment that invites the player to act.`;
  if (justBack(chat, world) !== undefined)
    return `The group is back at ${placeOf(chat, world, chat.currentLocationId)?.name}, which it left only a short while ago. Say so in one or two sentences: all is as they left it. Don't describe the place again or bring in anyone new. Then stop at a moment that invites the player to act.`;
  return (
    `The group has just travelled ${from ? `from ${from.name} ` : ""}to ${placeOf(chat, world, chat.currentLocationId)?.name}. In a few sentences, describe the way there and the arrival: ` +
    `what they see, hear and smell, and who is around. ${hourNow(chat, world)} Other places on the map are not part of this one. Then stop at a moment that invites the player to act.`
  );
}

/** Adds a new swipe to a character or narrator message, optionally steered by a direction. */
export async function regenerate(chatId: ID, messageId: ID, direction?: string, reroll = false) {
  if (isBusy()) return;
  const msg = state().chats[chatId]?.messages.find((m) => m.id === messageId);
  if (!msg) return;
  let ref: SpeakerRef;
  // A plain regenerate keeps the direction the shown version was written with, and what its turn came to.
  const shown = msg.swipes[msg.activeSwipe];
  const steered = !!direction?.trim();
  if (!steered) direction = shown?.direction;
  let steer = direction?.trim() || undefined;
  if (msg.role === "character" && msg.characterId) ref = { kind: "character", id: msg.characterId };
  else if (msg.role === "character" && msg.crowdId) {
    // A figure who has since left can't be regenerated.
    if (!state().chats[chatId]?.crowd?.some((m) => m.id === msg.crowdId)) return state().setError(`${msg.speakerName ?? "They"} has left the scene.`);
    ref = { kind: "crowd", id: msg.crowdId };
  } else if (msg.role === "narrator") {
    ref = { kind: "narrator" };
    steer = [msg.instruction, steer].filter(Boolean).join(". Also: ") || undefined;
  } else return;
  // What the game had them answer stands.
  if (msg.cue) steer = [msg.cue, steer].filter(Boolean).join(" Also: ");

  const reopened = reopenFight(chatId, messageId, true);
  if (msg.characterId) unflee(chatId, msg.characterId, shown?.plan);

  const swipeIndex = msg.swipes.length;
  withScene(chatId, () =>
    patchMessage(chatId, messageId, (m) => ({
      ...m,
      swipes: [...m.swipes, { content: "", createdAt: Date.now(), direction: direction?.trim() || undefined }],
      activeSwipe: swipeIndex,
    })),
  );
  await streamInto(chatId, messageId, swipeIndex, ref, steer, { turn: turnOf(shown), steered, reroll });
  if (reopened) await refereed(chatId);
}

/** Whether a character's turn can be rolled again: it was settled by dice, and it's the latest thing in the story. */
export function canRerollTurn(chat: Chat, messageId: ID): boolean {
  const m = chat.messages.find((x) => x.id === messageId);
  if (!m || !isLatest(chat, messageId) || m.role !== "character") return false;
  return !!turnOf(m.swipes[m.activeSwipe])?.events.some((e) => e.type === "roll" || e.type === "contest");
}

/** The same action with new dice, told anew as another version of the message. */
export async function rerollTurn(chatId: ID, messageId: ID) {
  const { chat } = context(chatId);
  if (isBusy() || !chat || !canRerollTurn(chat, messageId)) return;
  await regenerate(chatId, messageId, undefined, true);
}

/** Moves between swipes. Swiping right past the last one on the latest message generates a new one. */
export function swipe(chatId: ID, messageId: ID, delta: 1 | -1) {
  if (isBusy()) return;
  const chat = state().chats[chatId];
  const msg = chat?.messages.find((m) => m.id === messageId);
  if (!chat || !msg) return;
  const next = msg.activeSwipe + delta;
  const isLast = isLatest(chat, messageId);
  if (next >= msg.swipes.length) {
    if (isLast) void regenerate(chatId, messageId);
    return;
  }
  if (next < 0) return;
  if (isLast) reopenFight(chatId, messageId);
  if (msg.characterId) unflee(chatId, msg.characterId, msg.swipes[msg.activeSwipe]?.plan);
  withScene(chatId, () => patchMessage(chatId, messageId, (m) => ({ ...m, activeSwipe: next })));
  refleeShown(chatId, messageId);
  // This version may end the fight too (or no longer).
  if (isLast) syncFight(chatId);
}

export function editMessage(chatId: ID, messageId: ID, content: string) {
  patchMessage(chatId, messageId, (m) => ({
    ...m,
    swipes: m.swipes.map((s, i) => (i === m.activeSwipe ? { ...s, content } : s)),
  }));
}

/** Removes one game event from a message's active swipe (to undo a wrong DM call). */
export function removeEvent(chatId: ID, messageId: ID, eventIndex: number) {
  withScene(chatId, () => patchMessage(chatId, messageId, (m) => ({
    ...m,
    swipes: m.swipes.map((s, i) =>
      i === m.activeSwipe
        ? {
            ...s,
            events: (s.events ?? []).filter((_, j) => j !== eventIndex),
            ...(s.plan && eventIndex < s.plan.rolled && { plan: { ...s.plan, rolled: s.plan.rolled - 1 } }),
          }
        : s,
    ),
  })));
}

export function deleteMessage(chatId: ID, messageId: ID) {
  const reopened = reopenFight(chatId, messageId);
  withScene(chatId, () => update(chatId, (c) => ({ ...c, messages: c.messages.filter((m) => m.id !== messageId) })));
  // Over all the same (only its telling went): the card comes back.
  if (reopened) syncFight(chatId, { now: true });
}

/** Deletes this message and everything after it. */
export function deleteFrom(chatId: ID, messageId: ID) {
  withScene(chatId, () =>
    update(chatId, (c) => {
      const idx = c.messages.findIndex((m) => m.id === messageId);
      return idx < 0 ? c : { ...c, messages: c.messages.slice(0, idx) };
    }),
  );
}

/** Starts a new adventure from this one as it was at a message (included), and opens it. */
export function forkFrom(chatId: ID, messageId: ID) {
  if (isBusy()) return;
  const { chat, characters, world } = context(chatId);
  if (!chat) return;
  const siblings = allHeads(state()).filter((c) => c.forkOf === chatId);
  const fork = buildFork(chat, messageId, { characters, world, siblings });
  if (fork) state().addChat(assignPortraits(fork, Object.values(state().library)));
}

export function stopGeneration() {
  const g = state().generating;
  if (g) {
    stopRequested = true;
    g.abort.abort();
  }
}

/**
 * Switches which present character the player plays. The player is always in
 * the group; someone taken over from outside it goes back where they were
 * when the player switches away.
 */
export function setPlayerRole(chatId: ID, characterId: ID) {
  update(chatId, (c) => ({
    ...c,
    playerCharacterId: characterId,
    participants: c.participants.map((p) => {
      if (p.characterId === characterId) return p.status === "group" ? p : { ...p, status: "group", borrowedFrom: p.status };
      if (p.characterId === c.playerCharacterId && p.borrowedFrom) {
        const { borrowedFrom, ...rest } = p;
        return { ...rest, status: borrowedFrom };
      }
      return p;
    }),
  }));
}

/** Manual scene control from the panel; recorded as a game-log line so it shows in the story. */
function sceneChange(chatId: ID, text: string, events: GameEvent[]) {
  if (isBusy()) return;
  appendMessage(chatId, "system", text, {}, events);
}

export function bringIn(chatId: ID, characterId: ID) {
  const name = state().characters[characterId]?.name ?? "Someone";
  sceneChange(chatId, `${name} joins the scene.`, [{ type: "scene", change: "enter", characterId }]);
}
export function sendAway(chatId: ID, characterId: ID) {
  const name = state().characters[characterId]?.name ?? "Someone";
  sceneChange(chatId, `${name} leaves the scene.`, [{ type: "scene", change: "leave", characterId }]);
}
export function setInGroup(chatId: ID, characterId: ID, inGroup: boolean) {
  update(chatId, (c) => ({ ...c, participants: c.participants.map((p) => (p.characterId === characterId ? { ...p, borrowedFrom: undefined } : p)) }));
  const name = state().characters[characterId]?.name ?? "Someone";
  sceneChange(chatId, inGroup ? `${name} joins the group.` : `${name} parts from the group.`, [
    { type: "scene", change: inGroup ? "join" : "part", characterId },
  ]);
}
/** What comes upon the group on the way to a place, if anything. */
function onTheWay(chatId: ID, goal: Location, stop: ReturnType<typeof nextStop>): GameEvent[] | undefined {
  const { chat, characters, world } = context(chatId);
  const states = deriveStates(chat, characters);
  const now = Object.fromEntries(Object.entries(characters).map(([id, c]) => [id, asTheyAre(c, states[id])]));
  return waylaid({ chat, characters: now, world, states, catalog: catalogFor(world?.id), bestiary: bestiaryFor(world?.id) }, goal, stop);
}

/**
 * Travel picked on the map: the group goes (others stay behind), as far as
 * the first stop when the world's journeys have them, then the narrator
 * describes the way there and the arrival.
 */
export async function travelTo(chatId: ID, locationId: ID) {
  const { chat, world, settings } = context(chatId);
  const loc = placeOf(chat, world, locationId);
  if (!loc || locationId === chat.currentLocationId || isBusy() || stopped(chatId) || barredBy(chat, world, locationId)) return;
  // Nobody strolls out of a fight: that takes getting away.
  if (fightOf(chat)) return;
  companionsLoot(chatId);
  const from = placeOf(chat, world, chat.currentLocationId);
  const stop = nextStop(chat, world, locationId);
  const met = settings.dmResolveActions ? onTheWay(chatId, loc, stop) : undefined;
  if (met) {
    stopRequested = false;
    sceneChange(chatId, `The group ${journeyOf(chat)?.id === locationId ? "goes on toward" : "sets out for"} ${loc.name}, but something is on the way.`, met);
    const upon = comeUpon(context(chatId).chat);
    if (upon) await wake(chatId, upon);
    return void rememberSoon(chatId);
  }
  if (stop && world) {
    // Writing a new landmark takes a moment; Stop calls the journey off.
    const abort = new AbortController();
    state().setGenerating({ chatId, messageId: "", abort, phase: "dm" });
    const place = await makeStop({ settings: state().settings, world, places: chatPlaces(chat, world), stop, signal: abort.signal }).catch(() => undefined);
    state().setGenerating(null);
    if (abort.signal.aborted) return;
    if (place) {
      const places = stop.place ? chatPlaces(chat, world) : [...chatPlaces(chat, world), place];
      sceneChange(chatId, journeyOf(chat)?.id === locationId ? `The group goes on toward ${loc.name}, as far as ${place.name}.` : `The group sets out for ${loc.name}, and comes to ${place.name}.`, [
        { type: "move", locationId: place.id, locationName: place.name, ...(!stop.place && { discovered: place }), toward: { id: loc.id, name: loc.name } },
        travelTime(world, places, chat.currentLocationId, place.id, place.name),
      ]);
      return narrate(chatId, tellStop(chatId, from?.id, loc.name));
    }
  }
  sceneChange(chatId, `The group travels to ${loc.name}.`, [
    { type: "move", locationId, locationName: loc.name },
    travelTime(world, chatPlaces(chat, world), chat.currentLocationId, locationId, loc.name),
  ]);
  await narrate(chatId, tellArrival(chatId, from?.id));
}

/** Puts a place found in this adventure on another map: inside a different place, or out on the world's own. */
export function movePlace(chatId: ID, placeId: ID, insideId: ID | undefined) {
  const { chat, world } = context(chatId);
  const place = chat?.places?.find((l) => l.id === placeId);
  if (!chat || !place || place.parentId === insideId) return;
  const places = chatPlaces(chat, world);
  if (lineage(places, insideId).some((l) => l.id === placeId)) return;
  const level = placesOn(places, insideId);
  // Beside the place it comes out of, if that's on the same map.
  const beside = lineage(places, place.parentId).find((l) => level.includes(l));
  const fix = <T extends { id: ID }>(l: T): T => (l.id === placeId ? { ...l, parentId: insideId, between: undefined, map: beside && freeCellNear(level, layout(level).get(beside.id)!) } : l);
  update(chatId, (c) => ({
    ...c,
    places: (c.places ?? []).map(fix),
    // Where it was found is kept with the message too, for forks.
    messages: c.messages.map((m) =>
      m.swipes.some((s) => s.events?.some((e) => "discovered" in e && e.discovered?.id === placeId))
        ? { ...m, swipes: m.swipes.map((s) => ({ ...s, events: s.events?.map((e) => ("discovered" in e && e.discovered ? { ...e, discovered: fix(e.discovered) } : e)) })) }
        : m,
    ),
  }));
}

/** Adds a place discovered in play to the world map, so other chats and characters can use it. */
export function keepPlace(chatId: ID, placeId: ID) {
  const { chat, world } = context(chatId);
  if (!chat || !world) return;
  // What it lies in comes along, outermost first: a place whose surroundings aren't in the world can't be reached there.
  const places = chatPlaces(chat, world);
  const chain: ID[] = [];
  for (let l = places.find((p) => p.id === placeId); l && !chain.includes(l.id); l = places.find((p) => p.id === l!.parentId)) chain.unshift(l.id);
  for (const id of chain) keepOne(chatId, id);
}
function keepOne(chatId: ID, placeId: ID) {
  const { chat, world } = context(chatId);
  const place = chat?.places?.find((l) => l.id === placeId);
  if (!chat || !world || !place) return;
  // Its roads come along (made fresh, as real roads of the world).
  const roads = chatRoads(chat, world).filter((r) => r.id.startsWith("found:") && (r.from === placeId || r.to === placeId) && [r.from, r.to].every((id) => id === placeId || world.locations.some((l) => l.id === id)));
  // A stop on the way takes the place of the road straight between its neighbours.
  const joined = new Set(roads.flatMap((r) => [r.from, r.to]));
  const kept = (world.roads ?? []).filter((r) => !place.between || !(joined.has(r.from) && joined.has(r.to)));
  state().saveWorld({ ...world, locations: [...world.locations, place], roads: [...kept, ...roads.map((r) => ({ ...r, id: newId() }))], updatedAt: Date.now() });
  update(chatId, (c) => ({ ...c, places: (c.places ?? []).filter((l) => l.id !== placeId) }));
}
/** Closes a place to the group by hand, or opens it. */
export function setAccess(chatId: ID, placeId: ID, open: boolean) {
  const { chat, world } = context(chatId);
  const place = placeOf(chat, world, placeId);
  if (chat && place) sceneChange(chatId, `${place.name} is ${open ? "open to the group" : "off-limits"} now.`, [{ type: "access", placeId, name: place.name, open }]);
}

/** Says whether a place is interior (weather doesn't reach it), on the world's map or found in this adventure. */
export function setInterior(chatId: ID, placeId: ID, interior: boolean | undefined) {
  const { chat, world } = context(chatId);
  if (!chat) return;
  const set = <T extends { id: ID }>(list: T[]) => list.map((l) => (l.id === placeId ? { ...l, interior } : l));
  if (world?.locations.some((l) => l.id === placeId)) state().saveWorld({ ...world, locations: set(world.locations) });
  else update(chatId, (c) => ({ ...c, places: set(c.places ?? []) }));
}

export function dismissCrowd(chatId: ID, name: string) {
  sceneChange(chatId, `${name} slips away.`, [{ type: "crowd", change: "leave", name }]);
  update(chatId, (c) => withGone(c, name));
}
/** A background figure takes a turn in their own voice. */
export async function crowdSpeaks(chatId: ID, crowdId: ID) {
  if (isBusy()) return;
  stopRequested = false;
  await newTurn(chatId, { kind: "crowd", id: crowdId });
}

// ---------------------------------------------------------------------------
// Going down (lib/death.ts)
// ---------------------------------------------------------------------------

/** Nothing can be done until it's settled what becomes of you, nor once the adventure is over. */
function stopped(chatId: ID): boolean {
  const { chat, characters } = context(chatId);
  return !!chat && (isOver(chat) || !!deathNow(chat, characters));
}

const settling = new Set<ID>();
/** Once everyone has had their say: if you are down for good, settles what comes of it. Whoever still stands gets you up; else the screen comes. */
export async function checkFall(chatId: ID) {
  if (settling.has(chatId)) return;
  settling.add(chatId);
  try {
    await allQuiet();
    const { chat, characters, world, settings } = context(chatId);
    const fall = chat && settings.dmResolveActions ? fallOf(chat, characters) : undefined;
    if (!chat || !fall || isBusy()) return;
    const me = characters[chat.playerCharacterId!];
    const rules = deathRules(world, chat);
    const states = deriveStates(chat, characters);
    const helper = rules.helpYou && !isDead(states[me.id]) ? helperOf(chat, characters, states, fall.end) : undefined;
    if (helper) return void appendMessage(chatId, "system", `${helper.name} gets ${me.name} up again.`, {}, [{ type: "hp", actorId: me.id, delta: 1, reason: `helped up by ${helper.name}` }]);
    const dead = rules.mode === "dead" ? livingGroup(chat, characters, states).filter((c) => c.id !== me.id && atZero(c, states[c.id]) && Math.random() * 100 < rules.companions).map((c) => c.id) : [];
    const cost = rules.mode === "out" ? takeLosses(chat, characters, states, rules) : undefined;
    const e: DeathEvent = {
      type: "death", change: "fall", actorId: me.id, mode: rules.mode,
      ...(fall.by && { by: fall.by }), ...(fall.end && { rounds: fall.end.rounds, slain: fall.end.foes }),
      ...(rules.mode !== "back" && { hours: hoursOut(rules) }), ...(cost && { lost: cost.lost }), ...(dead.length && { dead }),
    };
    const die = (id: ID): GameEvent => ({ type: "scene", change: "die", characterId: id, reason: "slain", locationId: chat.currentLocationId });
    appendMessage(chatId, "system", rules.mode === "dead" ? `${[me.name, ...dead.map((id) => characters[id].name)].join(", ")} ${dead.length ? "die" : "dies"}.` : `${me.name} goes down.`, {}, [
      e, ...(cost?.events ?? []), ...(rules.mode === "dead" ? [me.id, ...dead].map(die) : []),
    ]);
  } finally {
    settling.delete(chatId);
  }
}

/** The hours go by and the group is somewhere safe; those who were down are up again. `first`: what else happens to begin with, `last`: once they are there. */
function relocate(chatId: ID, text: (place: string) => string, hours: number, why: string, first: GameEvent[] = [], last: GameEvent[] = [], effects = false): string {
  const { chat, world } = context(chatId);
  const place = wakePlace(chat, world);
  // With nowhere to go, whoever was there goes instead.
  const gone: GameEvent[] = place ? [] : (chat.monsters ?? []).filter((m) => chat.participants.some((p) => p.characterId === m.id && isPresent(p))).map((m) => ({ type: "scene", change: "leave", characterId: m.id, reason: LEFT_BEHIND }));
  const name = place?.name ?? placeOf(chat, world, chat.currentLocationId)?.name ?? "";
  appendMessage(chatId, "system", text(name), {}, [
    ...first, ...(hours > 0 ? [timeEvent(hours * 60, why)] : []), ...gone, ...(place ? [{ type: "move" as const, locationId: place.id, locationName: place.name }] : []), ...last,
  ]);
  // Only now: hunger and the rest have had their hours.
  const { chat: now, characters } = context(chatId);
  const states = deriveStates(now, characters);
  const rules = deathRules(world, now);
  const at = { at: chatTime(now, world), round: roundsOf(now) };
  const events: GameEvent[] = [];
  const me = characters[now.playerCharacterId ?? ""];
  // Before they are healed: one of these may lower the most their HP can be.
  if (effects && me) events.push(...layAll(rules.effects, me, { chat: now, characters, world, states, catalog: catalogFor(world?.id) }));
  const them = now.participants.filter((p) => isPresent(p) && !p.monster && characters[p.characterId] && states[p.characterId] && atZero(characters[p.characterId], states[p.characterId]) && (p.characterId === me?.id || !isDead(states[p.characterId])));
  for (const p of them) events.push(...mend(characters[p.characterId], states[p.characterId], rules.health || DEFAULT_DEATH.health, at));
  addEvents(chatId, events);
  return name;
}

const listed = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? ""));

/** Knocked out: you come round somewhere else, and the narrator tells how you got there. */
export async function comeRound(chatId: ID) {
  const { chat, characters, world } = context(chatId);
  const d = chat && deathNow(chat, characters);
  if (!d || isBusy()) return;
  const me = characters[d.e.actorId];
  const was = placeOf(chat, world, chat.currentLocationId)?.name;
  const others = livingGroup(chat, characters, deriveStates(chat, characters)).filter((c) => c.id !== me.id).map((c) => c.name);
  const name = relocate(chatId, (at) => `${me.name} comes round${at ? ` at ${at}` : ""}.`, d.e.hours ?? 0, "out cold", [{ type: "death", change: "wake", actorId: me.id }], [], true);
  const now = context(chatId);
  const missing = [...(d.e.lost?.items.map((i) => (i.quantity > 1 ? `${i.quantity} × ${i.name}` : i.name)) ?? []), ...(d.e.lost?.coins ? ["some coins"] : [])];
  await narrate(
    chatId,
    `${me.name} was knocked out${was ? ` at ${was}` : ""}${d.e.by ? ` (${d.e.by})` : ""} and knows nothing of what came after. ${d.e.hours ? `${spanLabel(calendarOf(world), d.e.hours * 60)} later ` : "Now "}${me.name}${others.length ? `, along with ${listed(others)},` : ""} comes round${name ? ` at ${name}` : ""}, hurt but alive. ` +
      `In 3 to 5 sentences, tell the waking: what is felt and seen first, and what shows how they came to be here (someone found or carried them, they dragged themselves away, or whatever suits the place). ` +
      `${missing.length ? `Gone, left behind where they fell: ${listed(missing)}. ` : ""}Nobody dangerous is here. ${hourNow(now.chat, world)} Then stop at a moment that invites the player to act.`,
  );
}

/** Checkpoint: the story is taken back to before any of it. */
export function goBack(chatId: ID) {
  const { chat, characters } = context(chatId);
  const d = chat && deathNow(chat, characters);
  if (!d || isBusy()) return;
  const fall = fallOf({ ...chat, messages: chat.messages.slice(0, d.at) }, characters);
  deleteFrom(chatId, chat.messages[Math.min(fall?.from ?? d.at, d.at)].id);
}

/** After a death: the story goes on with someone else, a companion or someone new to it. The dead stay where they fell. */
export async function goOnAs(chatId: ID, characterId: ID) {
  const { chat, characters, world } = context(chatId);
  const d = chat && deathNow(chat, characters);
  const next = state().characters[characterId];
  if (!d || !next || isBusy() || characterId === d.e.actorId) return;
  const late = characters[d.e.actorId];
  const states = deriveStates(chat, characters);
  if (states[characterId] && isDead(states[characterId])) return;
  const where = chat.currentLocationId;
  const was = placeOf(chat, world, where)?.name;
  const group = livingGroup(chat, characters, states).filter((c) => c.id !== late.id);
  const fresh = !group.some((c) => c.id === characterId);
  const hours = d.e.hours ?? 0;
  if (fresh) {
    // The hours go by before they come into it: their hunger has nothing to do with them.
    appendMessage(chatId, "system", `The story goes on with ${next.name}.`, {}, hours ? [timeEvent(hours * 60, "meanwhile")] : []);
    const comes: GameEvent[] = [{ type: "scene", change: "enter", characterId }, { type: "scene", change: "join", characterId }];
    addEvents(chatId, comes);
    applyMoves(chatId, comes);
  }
  setPlayerRole(chatId, characterId);
  const fallen = chat.participants.filter((p) => p.status === "group" && states[p.characterId] && isDead(states[p.characterId])).map((p) => p.characterId);
  const others = group.filter((c) => c.id !== characterId);
  const name = relocate(
    chatId,
    (at) => `${listed((fresh ? [next] : [next, ...others]).map((c) => c.name))} ${!fresh && others.length ? "are" : "is"} at ${at || "another place"}.`,
    fresh ? 0 : hours,
    "out cold",
    fallen.map((id): GameEvent => ({ type: "scene", change: "leave", characterId: id, locationId: where })),
    // They don't know the newcomer yet.
    fresh ? others.map((c): GameEvent => ({ type: "scene", change: "part", characterId: c.id })) : [],
  );
  const now = context(chatId);
  await narrate(
    chatId,
    `${late.name} is dead${was ? `, killed at ${was}` : ""}${d.e.by ? ` (${d.e.by})` : ""}, and stays dead. From here on the player plays ${next.name}. ` +
      (fresh
        ? `${next.name} has had no part in the story so far. In 3 to 5 sentences, show ${next.name}${name ? ` at ${name}` : ""} and what they are about there. ${others.length ? `${listed(others.map((c) => c.name))}, who came away from that fight alive, ${others.length > 1 ? "are" : "is"} here too, hurt, and ${next.name} hasn't met them yet. ` : ""}`
        : `${next.name}${others.length ? ` and ${listed(others.map((c) => c.name))}` : ""} came away alive, and ${others.length ? "are" : "is"}${name ? ` at ${name}` : ""} now, hurt. In 3 to 5 sentences, show this first quiet moment after the loss. `) +
      `${hourNow(now.chat, world)} Then stop at a moment that invites the player to act.`,
  );
}

/** The adventure ends with this death. It can be opened again. */
export function endStory(chatId: ID) {
  const { chat, characters, world } = context(chatId);
  const d = chat && deathNow(chat, characters);
  if (!d || isBusy()) return;
  const days = daysSurvived(chat, world);
  appendMessage(chatId, "system", `The story of ${characters[d.e.actorId].name} ends here${days ? `, after ${days} ${days === 1 ? "day" : "days"}` : ""}.`, {}, [{ type: "death", change: "end", actorId: d.e.actorId }]);
}
export function reopenStory(chatId: ID) {
  const chat = state().chats[chatId];
  const end = chat && [...chat.messages].reverse().find((m) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "death" && e.change === "end"));
  if (end && !isBusy()) deleteMessage(chatId, end.id);
}

// ---------------------------------------------------------------------------
// New stories and crowd promotion
// ---------------------------------------------------------------------------

/** Creates a chat from the New chat dialog and lets the narrator open the scene. */
export async function startStory(opts: NewStory) {
  const { characters } = state();
  const chat = buildChat(opts, characters);
  state().addChat(chat);
  // The first roll of the weather, at the top of the adventure.
  syncSky(chat.id);
  const location = placeOf(chat, opts.world, chat.currentLocationId);
  await narrate(
    chat.id,
    `Open the story${location ? ` at ${location.name}` : ""}${chat.scenario ? `, starting from this situation: ${chat.scenario}` : ""}. ` +
      `Set the scene and show what is happening around ${characters[chat.playerCharacterId!]?.name ?? "the player"}, then stop at a moment that invites them to act.`,
  );
}

const promotionQueue = new Set<ID>();

/** Resolves once nobody has been writing for a moment: between two replies of one round there is a short gap. */
async function allQuiet() {
  for (let quiet = 0; quiet < 4; quiet = isBusy() ? 0 : quiet + 1) await new Promise((r) => setTimeout(r, 300));
}

/** Crowd members the player has dealt with often enough become saved characters (when enabled). */
function queuePromotions(chatId: ID) {
  const { chats, settings, characters } = state();
  const chat = chats[chatId];
  if (!settings.promoteCrowd || !chat?.worldId) return;
  const people = chat.participants.filter((p) => isPresent(p) && p.characterId !== chat.playerCharacterId).flatMap((p) => characters[p.characterId]?.name ?? []);
  for (const m of crowdHere(chat)) {
    // A whole group doesn't turn into one person.
    if (isGroup(m.name)) continue;
    if (timesMet(chat, m, people) >= (settings.promoteAfter || PROMOTE_AFTER) && !promotionQueue.has(m.id)) void promoteCrowd(chatId, m.id);
  }
}

/** Turns a crowd member into a full character of the world, keeping everything the story said about them. */
export async function promoteCrowd(chatId: ID, crowdId: ID) {
  if (promotionQueue.has(crowdId)) return;
  const { chats, worlds, characters, settings } = state();
  const chat = chats[chatId];
  const member = chat?.crowd?.find((m) => m.id === crowdId);
  const world = chat?.worldId ? worlds[chat.worldId] : undefined;
  if (!chat || !member || !world) return;

  promotionQueue.add(crowdId);
  state().setPromoting((ids) => [...ids, crowdId]);
  try {
    const recent = chat.messages
      .slice(-8)
      .map((m) => `${m.role === "narrator" ? "Narrator" : m.role === "system" ? "Game" : m.crowdId ? crowdLabel(m.speakerName ?? member.name) : (characters[m.characterId ?? ""]?.name ?? "Player")}: ${m.swipes[m.activeSwipe]?.content ?? ""}`)
      .join("\n\n");
    // Someone the world has already, met here under another label: they step in, no double is made.
    const cast = worldCast(characters, world.id).filter((c) => c.id !== chat.playerCharacterId && !chat.participants.some((p) => p.characterId === c.id && p.status === "dead"));
    const places = chatPlaces(chat, world);
    const known =
      cast.find((c) => member.name.toLowerCase() === c.name.toLowerCase() || member.details.some((d) => new RegExp(`\\b(named|name is|called)\\s+${callName(c.name).replace(/[^\p{L}\p{N} ]/gu, ".")}(?![\\p{L}])`, "iu").test(d))) ??
      // "The barkeep" of a tavern that has one.
      cast.find((c) => worksAs(c, member.name) && livesAt(c, places, member.locationId ?? chat.currentLocationId));
    // The story called them by the name of someone the world has: that's who it was.
    const twin = (name: string) => cast.find((c) => c.name.toLowerCase() === name.toLowerCase() || (callName(c.name).toLowerCase() === callName(name).toLowerCase() && recent.includes(callName(c.name))));
    // Places found in play aren't on the world map, so don't list them as a haunt.
    const onMap = world.locations.some((l) => l.id === member.locationId);
    const made = known ?? await generateCharacter({
      world,
      locationId: onMap ? member.locationId : undefined,
      settings,
      existingNames: Object.values(characters).map((c) => c.name),
      cast: worldCast(characters, world.id),
      direction:
        `This person already appears in the story as "${member.name}". Keep every known detail and build on them: ${member.details.join("; ") || "no details yet"}.\n` +
        `If the story gave them a name, use it; otherwise invent one that fits. Their greeting should fit the moment they are in.\n\nRecent story:\n${recent}`,
    });
    // Not in the middle of a line of theirs: it would be cut short, and they'd speak again under the new name.
    await allQuiet();
    if (!state().chats[chatId]?.crowd?.some((m) => m.id === crowdId)) return;
    const character = twin(made.name) ?? made;
    const isNew = character === made && !known;
    if (isNew) state().saveCharacter(character);
    // Their quests go with them. Gathered now: next their lines are signed by the character.
    const asked = handOver(state().chats[chatId] ?? chat, member, character);
    // Swap the crowd entry for the new character, at the same place.
    update(chatId, (c) => {
      // Drop the figure, and any other crowd entry the story already tied to this name.
      const first = callName(character.name).toLowerCase();
      const crowd = (c.crowd ?? []).filter(
        (m) => m.id !== crowdId && m.name.toLowerCase() !== first && !(m.locationId === member.locationId && sameLabel(m.name, member.name)) && !m.details.some((d) => new RegExp(`\\b(named|name is|called)\\s+${first}\\b`, "i").test(d)),
      );
      const here = !member.locationId || member.locationId === c.currentLocationId;
      // Their earlier lines become the new character's, so the story stays theirs.
      const messages = c.messages.map((m) => (m.crowdId === crowdId ? { ...m, characterId: character.id, crowdId: undefined, speakerName: undefined } : m));
      const next = { ...c, crowd, messages, whereabouts: { ...(c.whereabouts ?? {}), [character.id]: member.locationId } };
      return here ? applySceneEvents(next, [{ type: "scene", change: "enter", characterId: character.id }], { ...state().characters, [character.id]: character }) : next;
    });
    // What's theirs was taken for the room's while they were a face in the crowd: they have it.
    const now = state().chats[chatId];
    const added = new Set(now?.messages.flatMap((m) => m.swipes[m.activeSwipe]?.events ?? []).flatMap((e) => (e.type === "thing" && e.change === "add" && !e.arrival ? e.things.map((t) => t.id) : [])));
    const theirs = now ? thingsAt(deriveThings(now, world), member.locationId ?? now.currentLocationId).filter((t) => added.has(t.thing.id) && t.thing.takes && !!named(character.inventory, t.thing.name, (i) => i.name)) : [];
    const kept: GameEvent[] = [...asked, ...theirs.map((t): GameEvent => ({ type: "thing", change: "set", thingId: t.thing.id, name: t.thing.name, gone: true, how: "taken" }))];
    const label = member.name.charAt(0).toUpperCase() + member.name.slice(1);
    // Nobody has said what they're called: they go on by what they were.
    const then = context(chatId);
    const stranger = then.chat && strangersIn(then.chat, then.characters, then.world).get(character.id);
    if (stranger && stranger.looked === undefined && !label.toLowerCase().includes(callName(character.name).toLowerCase())) {
      const mark: GameEvent = { type: "glimpse", actorId: then.chat!.playerCharacterId!, how: "told", seen: [{ id: character.id, name: character.name, as: label }] };
      if (isNew) appendMessage(chatId, "system", `${label} is now a saved character of ${world.name}.`, {}, [mark, ...kept]);
      else addEvents(chatId, [mark, ...kept]);
      return;
    }
    const who = label.toLowerCase() === character.name.toLowerCase() ? character.name : `${label} is ${character.name}, and`;
    if (isNew) appendMessage(chatId, "system", `${who} is now a saved character of ${world.name} (${character.stats.className}).`, {}, kept);
    else if (who !== character.name || kept.length) appendMessage(chatId, "system", `${label} is ${character.name}.`, {}, kept);
  } catch (err) {
    console.warn("Crowd promotion failed", err);
  } finally {
    promotionQueue.delete(crowdId);
    state().setPromoting((ids) => ids.filter((x) => x !== crowdId));
  }
}

export function setTurnMode(chatId: ID, characterId: ID, turnMode: TurnMode) {
  update(chatId, (c) => ({
    ...c,
    participants: c.participants.map((p) => (p.characterId === characterId ? { ...p, turnMode } : p)),
  }));
}
