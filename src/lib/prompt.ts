/**
 * Builds the message list sent to the model for one turn, either a character's
 * reply or the narrator's.
 */
import { raceOf, racesOf, wornAs } from "./body";
import { childHere, ofDesire } from "./minors";
import { callName } from "./callname";
import { nameGuide } from "./names";
import { loreOf } from "./lore";
import type { ParticipantState, Calendar, CatalogItem, Character, Chat, CrowdMember, GameEvent, Location, Message, Quest, Settings, TurnPlan, World, Monster } from "../types";
import { ageAt, calendarOf, dateLabel, isBirthday, moonsLabel, spanLabel, timeOfDayLabel, travelMinutes } from "./calendar";
import { activeQuests, currentStep, isReport, questBriefing, type ChatQuest, type QuestLog, type QuestNames } from "./questlog";
import { itemLine, mentionedItems } from "./items";
import { workText } from "./enchant";
import { stateOf } from "./itembars";
import { isMonsterCharacter } from "./monsters";
import { awareBriefing } from "./awareness";
import { theftBriefing } from "./pockets";
import { SNEAK, SPOT, fightOf, sidesOf } from "./combat";
import { PLANTED, fightLine } from "./intent";
import { TRUCE_CHECK } from "./gameai";
import type { ChatMessage } from "./llm";
import { storySoFar } from "./pages";
import { strangersIn } from "./strangers";
import { talks, tongueOf, unheard, voiced } from "./speech";
import { HP, barMax, describeEvent, failedTry, isDown, resourceDefs, resourceDef, type States } from "./mechanics";
import { typeNote, typeOf } from "./actiontypes";
import { asTheyAre, attributesOf, costText, effectsOn, quiet, rulesFor, rulesOf, usesLeft } from "./rules";
import { LENGTHS } from "./defaults";
import { closedNow, placesAbout } from "./access";
import { peopleHere } from "./population";
import { PEACE_BRIEFING, difficultyOf } from "./difficulty";
import { spawnBriefing, whereNow } from "./spawns";
import { justBack } from "./visits";
import { chatPlaces, crowdHere, isPresent, placeOf } from "./scene";
import { feelingsLines, PLAYER } from "./relations";
import { lineage, placesOn } from "./map";
import { ASKS_ALONG } from "./joining";
import { daysAgo, memoriesForPrompt, memoryTime } from "./memory";
import { skyBriefing } from "./climate";
import { journeyOf, travelOf } from "./travel";
import { deriveThings, thingBriefing } from "./things";
import { chatTime } from "./calendar";
import { goesText, spotBrief } from "./gathering";
import { historyBriefing, holidayBriefing, turnText } from "./culture";

/** Length preset (instruction + token cap) for a speaker. */
export function replyLength(settings: Settings, speaker: { kind: "character" | "narrator" | "crowd" }) {
  // Background figures keep it short.
  if (speaker.kind === "crowd") return LENGTHS.brief;
  return LENGTHS[speaker.kind === "narrator" ? settings.narratorLength : settings.characterLength];
}

/** "the bard" -> "The bard". */
export const crowdLabel = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

export const activeText = (m: Message) => {
  const text = m.swipes[m.activeSwipe]?.content ?? "";
  return m.role === "user" ? text : stripOOC(text);
};

/**
 * Removes out-of-character asides the model sometimes writes ("[OOC: …]",
 * "(OOC: …)"), including one still being streamed. Your own messages keep theirs.
 */
export function stripOOC(text: string): string {
  return text
    .replace(/\s*[[(]\s*OOC\b[^\])]*([\])]|$)/gi, "")
    .replace(/^\s*OOC:.*$/gim, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Very rough token estimate (Mistral tokenizer averages ~3.5 chars/token on English prose). */
export const estimateTokens = (s: string) => Math.ceil(s.length / 3.5);

export type Speaker = { kind: "character"; character: Character } | { kind: "narrator" } | { kind: "crowd"; member: CrowdMember };

interface BuildArgs {
  chat: Chat;
  /** History to include: everything before the message being generated. */
  history: Message[];
  speaker: Speaker;
  characters: Record<string, Character>;
  world?: World;
  settings: Settings;
  /** Participant state as of the end of `history`. */
  states: States;
  /** "Regenerate with direction" instruction, or the narrator's instruction. */
  direction?: string;
  /** The world's item catalog; only items the recent conversation names are shown. */
  items?: CatalogItem[];
  /** The creatures of the world, for who may turn up here. */
  bestiary?: Monster[];
  /** The group's quests, and any this speaker could offer now. */
  quests?: { log: QuestLog; offers: Quest[]; names: QuestNames };
  /** What the speaker does this turn, already settled and rolled. `states` has its results in. */
  plan?: { plan: TurnPlan; events: GameEvent[] };
  /** A turn in a fight: told in a sentence or two. */
  beat?: boolean;
}

/** What came about by itself since someone last told of the story: nobody has reacted to it yet. */
export function unanswered({ chat, characters, world, history }: Pick<BuildArgs, "chat" | "characters" | "world" | "history">): string[] {
  const told = history.map((m) => m.role === "narrator" || m.role === "character").lastIndexOf(true);
  const lines = history.slice(Math.max(0, told)).flatMap((m) => (m.swipes[m.activeSwipe]?.events ?? []).filter((e) => e.auto && !quiet(e)).map((e) => describeEvent(e, characters))).filter(Boolean);
  const child = childHere(chat, characters, world);
  return [...new Set(lines)].filter((name) => !child || !ofDesire({ name })).slice(-6);
}

/** The settled turn, told to whoever writes it. */
function planNote({ plan, chat }: BuildArgs, name: string, characters: Record<string, Character>, states: States): string {
  if (!plan) return "";
  const { plan: p, events } = plan;
  const mind = p.intent ? ` On ${name}'s mind: ${p.intent}` : "";
  if (p.kind === "talk") return ` This turn ${name} doesn't attack, cast or use anything: words, looks and small movements only.${mind}`;
  if (p.kind === "call") return ` This turn ${name} does this: ${p.label}. No attack, spell or item.${mind}`;
  if (p.kind === "flee" && !events.some((e) => e.type === "scene" && e.change === "leave")) return ` This turn is settled. Write one or two sentences: ${name} bolts for a way out, finds it blocked, and backs up, alive, unhurt by it and cornered. The one who runs is ${name}, nobody else. Nobody strikes, catches or kills ${name} in this reply, and ${name} strikes nobody.${mind}`;
  if (p.kind === "flee") return ` This turn ${name} flees, and gets away: by the end of the reply ${name} is gone from the scene.${mind}`;
  if (p.kind === "truce") return ` This turn ${name} ${events.some((e) => e.type === "combat") ? "holds back and offers a truce, in words. No attack, spell or item, and nobody has answered yet" : "falters, torn between fighting on and giving way. No attack, spell or item"}.${mind}`;
  const outcome = outcomeNote(chat, p.action, events, characters, states);
  const act = p.action?.kind === "cast" ? p.action : undefined;
  const doer = act && Object.values(characters).find((c) => c.id === act.actor || c.name === act.actor);
  const used = doer?.spells.find((s) => s.name === act!.spell);
  return ` This turn is settled. ${name} does this: ${p.label}.${used ? ` ${typeNote(used, rulesFor(doer))}` : ""}${outcome ? ` The game rolled it: ${outcome}` : ""} Show exactly this action with exactly this result, without numbers or game terms, and no other attack, spell or item. Leave others' answers to their own turns.${mind}`;
}

/** What the fight going on is for, in a line; empty outside one. */
export function purpose(chat: Chat, characters: Record<string, Character>, settings: Settings): string {
  const fight = fightOf(chat);
  return fight ? fightLine(fight.intent, sidesOf(chat, characters, fight).foes.map((f) => f.name), playerOf(chat, characters, settings).name) : "";
}

/** What the dice made of an action, in words the prose can't argue with. No numbers: they'd end up in the story. */
function outcomeNote(chat: Chat, action: TurnPlan["action"], events: GameEvent[], characters: Record<string, Character>, states: States): string {
  const bout = events.find((e): e is Extract<GameEvent, { type: "contest" }> => e.type === "contest" && e.label !== SNEAK && e.label !== SPOT);
  const wound = events.find((e): e is Extract<GameEvent, { type: "hp" }> => e.type === "hp" && e.delta < 0);
  if (events.some((e) => e.type === "combat" && e.change === "offer")) return "They hold back and show that they want the fight to end, in words only if they can speak. No blow is struck, and nobody has answered yet.";
  if (!action && events.some((e) => e.type === "roll" && e.label.startsWith(TRUCE_CHECK))) return "They falter, torn between fighting on and giving way, and do neither.";
  if (action?.kind === "grab" || action?.kind === "snatch" || action?.kind === "haul") {
    const name = characters[action.target]?.name ?? "the target";
    if (action.kind === "haul") return `It WORKS: ${name} is held fast and led away, beaten, and can do nothing about it for now.`;
    if (bout && !bout.won) return `It FAILS: ${name} ${action.kind === "grab" ? "slips free of their grip" : "keeps what is theirs"}, unharmed.`;
    const took = events.find((e) => (e.type === "coins" || e.type === "item") && e.delta > 0);
    return action.kind === "grab" ? `It WORKS: ${name} is held fast, unharmed, and still struggling. Not led away yet.` : took ? `It WORKS: they have ${took.type === "coins" ? `a handful of ${name}'s coins` : took.type === "item" ? `${name}'s ${took.itemName}` : ""} in their hands now. They haven't left yet.` : `It FAILS: there is nothing to take.`;
  }
  const strike = events.find((e): e is Extract<GameEvent, { type: "roll" }> => e.type === "roll" && / vs .+ \(AC /.test(e.label));
  const named = strike?.label.match(/ vs (.+) \(AC /)?.[1];
  const targetId = (action && "target" in action && action.target) || bout?.targetId || wound?.actorId || Object.values(characters).find((c) => c.name === named)?.id;
  const target = targetId ? (characters[targetId] ?? Object.values(characters).find((c) => c.name === targetId)) : undefined;
  const st = target && states[target.id];
  const hp = target && resourceDef(target, HP);
  const part = hp && st ? (st.resources[HP] ?? 0) / Math.max(1, barMax(hp, st)) : 1;
  const shape = part < 0.3 ? "badly hurt" : part < 0.7 ? "hurt" : "barely slowed";
  const out: string[] = [];
  // What else changed: conditions, items, someone leaving.
  out.push(...events.filter((e) => !quiet(e) && ["condition", "effect", "item", "craft", "gather", "recipe", "wear", "switch", "equip", "identify", "rework", "lift", "scene"].includes(e.type) && !(e.type === "scene" && e.change === "die")).map((e) => describeEvent(e, characters)));
  if (action?.kind === "thing" || action?.kind === "swap") {
    const tried = events.find((e): e is Extract<GameEvent, { type: "roll" }> => e.type === "roll" && / vs DC \d+/.test(e.label));
    if (tried && /: failure/.test(tried.label)) out.push("It FAILS: it holds");
    out.push(...events.filter((e) => e.type === "thing" || e.type === "note").map((e) => describeEvent(e, characters)).filter(Boolean));
    return out.join(". ");
  }
  const stunt = events.find((e): e is Extract<GameEvent, { type: "stunt" }> => e.type === "stunt");
  if (stunt) {
    const them = stunt.targetIds.flatMap((id) => (characters[id] ? [characters[id]] : []));
    const names = them.map((c) => c.name).join(" and ");
    if (!stunt.won) return `${[...out, stunt.weak ? `It FAILS: the ${stunt.what} is far too much for them to move; it stays as it was` : `It FAILS: the ${stunt.what} does nothing to anyone, and everything here stands as it did`].join(". ")}. ${names} ${them.length > 1 ? "are" : "is"} untouched by it, and the try is wasted.`;
    const after = them.map((c) => {
      const s = states[c.id];
      const bar = resourceDef(c, HP);
      if (!s || !bar || !events.some((e) => e.type === "hp" && e.actorId === c.id && e.delta < 0)) return `${c.name} is caught by it`;
      if (isDown(c, s)) return `${c.name} goes down${isMonsterCharacter(c) ? ", slain" : ", unconscious"}`;
      const left = (s.resources[HP] ?? 0) / Math.max(1, barMax(bar, s));
      return `${c.name} is ${left < 0.3 ? "badly hurt" : left < 0.7 ? "hurt" : "barely slowed"}, and still up`;
    });
    return `It WORKS: ${stunt.result}. ${[...after, ...out].join(". ")}.`;
  }
  const them = target?.name ?? "the target";
  if (bout?.free && !wound) out.push(fightOf(chat)?.unscored ? (bout.won ? `It WORKS: ${them} is taken with it, and goes along as far as suits who they are` : `It DOESN'T LAND: ${them} turns it around, teases back or lets it pass. Nothing is forced on anyone`) : bout.won ? `It WORKS: they get the better of ${them} with it. ${them} is not hurt` : `It FAILS: ${them} sees it coming, and turns it aside or answers in kind. Nobody is hurt`);
  else if (strike && !bout && /: miss$/.test(strike.label)) out.push(`It MISSES: ${target?.name ?? "the target"} dodges it, or it goes wide. ${target?.name ?? "The target"} is unhurt`);
  else if ((bout && !bout.won) || (strike && /: miss$/.test(strike.label))) out.push(`It FAILS: ${target?.name ?? "the target"} is untouched by it`);
  else if (wound && target && st && wound.actorId === target.id)
    out.push(
      isDown(target, st)
        ? `It lands, and ${target.name} goes down${isMonsterCharacter(target) ? ", slain" : ", unconscious"}`
        : `It lands${strike && /critical/.test(strike.label) ? " perfectly" : ""}: ${target.name} is wounded, ${shape}, and still up`,
    );
  else if (bout) out.push(`${bout.label} WORKS, whatever came of earlier tries: ${target?.name ?? "the target"} gives in to it now, does not resist, and for the moment does nothing back`);
  else if (events.some((e) => e.type === "hp" && e.delta > 0)) out.push(`It works: ${target?.name ?? "they"} ${target ? "is" : "are"} mended${st ? `, now ${part >= 0.99 ? "whole" : part < 0.3 ? "still badly hurt" : "better"}` : ""}`);
  const check = events.find((e) => e.type === "roll" && / vs DC /.test(e.label) && !e.label.startsWith(TRUCE_CHECK));
  if (check?.type === "roll") out.push(/success/.test(check.label) ? "The try succeeds" : "The try fails");
  return out.length ? `${out.join(". ")}.` : "";
}

/** How long a turn in a fight is told: a beat, not a scene. */
export const BEAT = { instruction: "This is a fight: ONE short paragraph of one or two short, punchy sentences, at most 35 words in all.", maxTokens: 130 };

/** A move in a contest gets more room: an argument or a tender moment takes more words than a punch. */
const LIGHT_BEAT = { instruction: "This is one move of a contest or a shared moment: ONE paragraph of two to four sentences, at most 75 words in all.", maxTokens: 220 };
export const beatOf = (chat: Chat) => (fightOf(chat)?.intent?.aim === "spar" ? LIGHT_BEAT : BEAT);

/** The first paragraph of a beat, or the first few if it opens with only a word or two; undefined while there's no such end yet. */
export function beatEnd(text: string): string | undefined {
  for (const m of text.matchAll(/\n\s*\n/g)) if (text.slice(0, m.index).trim().split(/\s+/).length >= 14) return text.slice(0, m.index).trim();
  return undefined;
}

/** Whether someone says something aloud in this: words in quotes, double or (as some write) single. */
export const speaksIn = (text: string) => /["“][^"”]*\p{L}[^"”]*["”]/u.test(text) || /(^|[\s*])['‘]\p{Lu}[^\n]*?[.!?,…—]['’](?=[\s*]|$)/u.test(text);

/** Cuts a beat that ran out of room back to its last whole sentence. */
export function wholeSentences(text: string): string {
  const t = text.trim();
  if (/[.!?…*"”)]$/.test(t)) return t;
  const end = Math.max(...[...t.matchAll(/[.!?…]["”*]?(?=\s|$)/g)].map((m) => m.index + m[0].length), 0);
  if (!end) return t;
  const cut = t.slice(0, end);
  return (cut.match(/\*/g)?.length ?? 0) % 2 ? `${cut}*` : cut;
}

/** The prompt for one blow of a fight, told by the narrator: only that blow, so it's quick and to the point. */
export function beatPrompt(args: Omit<BuildArgs, "speaker" | "quests" | "items">, who: Character, did: string, action: TurnPlan["action"], events: GameEvent[], speaks = false): { messages: ChatMessage[]; stop: string[] } {
  const { chat, characters, settings, history, states, direction } = args;
  const player = playerOf(chat, characters, settings);
  const you = who.id === player.character?.id;
  const place = placeOf(chat, args.world, chat.currentLocationId);
  const outcome = outcomeNote(chat, action, events, characters, states);
  const bout = events.find((e): e is Extract<GameEvent, { type: "contest" }> => e.type === "contest" && e.label !== SNEAK && e.label !== SPOT);
  const targetId = (action && "target" in action && action.target) || bout?.targetId || events.find((e): e is Extract<GameEvent, { type: "stunt" }> => e.type === "stunt")?.targetIds[0];
  const target = targetId ? characters[targetId] : undefined;
  const looks = [who, target].filter((c): c is Character => !!c && c.id !== player.character?.id).filter((c, i, l) => l.indexOf(c) === i).map((c) => `${c.name}: ${c.description.slice(0, 260)}`);
  const light = fightOf(chat)?.intent?.aim === "spar";
  const system =
    `You narrate ${light ? "a contest or a shared moment" : "a fight"} in a fantasy roleplay, one ${light ? "move" : "blow"} at a time. Present tense. ${player.name} is the player: always "you". ` +
    `${light ? "Plain, lively prose in the mood of the scene, whatever kind of contest or moment it is: the move, and what comes of it. In an argument, a move is what is said and how it lands. Nobody is wounded or forced." : "Plain, physical, hard-hitting prose: the move, where it lands, what it does."} No numbers, no game terms, no lead-up, no summing up, no asterisks.\n` +
    `Tell only the move you're given and its result. Nobody else acts, answers or speaks, and nothing told already is told again.\n` +
    (speaks ? `${who.name} ${light ? 'speaks in "quotes" as much as the move calls for (an argument is spoken),' : 'may say one short line in "quotes", if it suits them,'} in their own voice: ${who.personality.slice(0, 300)}${who.exampleDialogue.trim() ? `\nHow they talk: ${who.exampleDialogue.trim().slice(0, 300)}` : ""}\n` : "") +
    `${contentRules(childHere(chat, characters, args.world))}` +
    (purpose(chat, characters, settings) ? `\n\n${purpose(chat, characters, settings)}` : "") +
    (place ? `\n\nWhere: ${place.name}.` : "") +
    (looks.length ? `\n\n${looks.join("\n")}` : "");
  const before = history.filter((m) => m.role !== "system").slice(-3).map((m) => `${authorName(m, characters, settings)}: ${activeText(m).slice(-300)}`).join("\n");
  const names = [who, target].flatMap((c) => (c ? [c.name] : []));
  const news = unanswered(args).filter((s) => names.some((n) => s.includes(n)));
  const user =
    `${before ? `Already told:\n${before}\n\n` : ""}Now: ${you ? `you (${who.name})` : who.name}: ${did}\n` +
    `${direction?.trim() ? `Direction: ${direction.trim()}\n` : ""}` +
    (news.length ? `Just before this, by itself: ${news.join(". ")}. Let it show in how they move.\n` : "") +
    (outcome ? `\nWHAT COMES OF IT, final, whatever happened before: ${outcome}\n` : "") +
    (you
      ? `\nThe player has written their own words and move above: don't repeat or add to what you say. Tell how the move plays out and what it does${target ? ` to ${target.name}, whose reaction must show the result` : ""}. ${beatOf(chat).instruction}`
      : `\nTell this move and its result. ${beatOf(chat).instruction}`);
  return { messages: [{ role: "system", content: system }, { role: "user", content: user }], stop: ["\n\n"] };
}

/** What this speaker asked for and was promised help with: what is done of it, what isn't, and what they said they'd pay. */
function promisedSection(args: Pick<BuildArgs, "quests" | "chat">, mine: (q: ChatQuest) => boolean, player: string): string[] {
  const lines = activeQuests(args.quests?.log ?? {})
    .filter((q) => q.quest.tier === "errand" && mine(q))
    .map((q) => {
      const step = currentStep(q);
      return `- ${q.quest.title}: ${q.quest.hook}${step ? ` ${isReport(step) ? "It is done, all but telling you" : `Still to be done: ${step.goal}`}.` : ""} ${q.quest.reward.coins ? `You pay ${q.quest.reward.coins} coins for it once it's done, that sum and nothing on top.` : "You have no coins to give for it."}`;
    });
  return lines.length ? [`## What ${player} is doing for you\n${lines.join("\n")}`] : [];
}

/** A favour this speaker could ask: steers them toward offering it, once, when it fits. */
function offerSection(args: Pick<BuildArgs, "quests">, asker: string, player: string): string[] {
  const offers = args.quests?.offers ?? [];
  if (!offers.length) return [];
  const lines = offers.map((q) => {
    const before = args.quests!.log[q.id]?.status === "declined";
    return `- ${q.title}: ${q.hook}${q.reward.coins ? ` (it pays about ${q.reward.coins} coins)` : ""}${q.tier === "errand" && q.steps.length ? ` What it takes: ${q.steps.map((x) => x.goal).join("; then ")}. All of it can be settled here or close by, today.` : ""}${before ? ` ${player} turned this down before; raise it again only if things have changed.` : ""}`;
  });
  return [
    asker === "narrator"
      ? `## Something here to be found
${lines.join("\n")}
If the moment allows, let ${player} come across it (a notice, a plea, a discovery, someone in need), without forcing it into an unrelated moment.`
      : `## Something ${asker} could ask of ${player}
${lines.join("\n")}
If the moment allows, ask ${player} for help with it in your own words: what's needed, why it matters to you, what's in it for them. Don't force it into an unrelated moment, and ask once; ${player} decides.`,
  ];
}

/** Who the player is in this chat: their persona, or the party member they play. */
export function playerOf(chat: Chat, characters: Record<string, Character>, settings: Settings): { name: string; character?: Character } {
  const character = chat.playerCharacterId ? characters[chat.playerCharacterId] : undefined;
  if (character && chat.participants.some((p) => p.characterId === character.id)) return { name: character.name, character };
  // Chats from before the player always played a character.
  return { name: settings.persona?.name || "Traveler" };
}

/** Display name for a message's author. Player messages keep the role they were written in. */
export function authorName(m: Message, characters: Record<string, Character>, settings: Settings): string {
  if (m.role === "user") return (m.characterId && characters[m.characterId]?.name) || settings.persona?.name || "Traveler";
  if (m.role === "narrator") return "Narrator";
  if (m.role === "system") return "Game";
  if (m.crowdId || m.speakerName) return crowdLabel(m.speakerName ?? "Someone");
  return characters[m.characterId ?? ""]?.name ?? "Unknown";
}
const speakerName = authorName;

/** The in-game time a prompt is written at: the calendar, and the time at the end of the history. */
interface Clock {
  cal: Calendar;
  time: number;
}

const clockOf = ({ chat, world, history }: BuildArgs): Clock => {
  const cal = calendarOf(world);
  let time = chat.startTime ?? cal.present;
  for (const m of history) {
    time += m.minutes ?? 0;
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) if (e.type === "time") time += e.minutes;
  }
  return { cal, time };
};

/** "Age 34 (born 12th of Frostmoot; today is their birthday)". */
function ageLine(c: Character, clock?: Clock): string {
  if (c.born === undefined || !clock) return "";
  const age = ageAt(clock.cal, c.born, clock.time);
  return `Age ${age}${isBirthday(clock.cal, c.born, clock.time) ? " (today is their birthday)" : ""}.`;
}

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "")}…`);

/** In a hand, not on the body. */
const isHeld = (i: Parameters<typeof wornAs>[0]) => wornAs(i) === " (in hand)";
/** Said where a world has more than one kind of people. */
const raceLine = (c: Character, rules: import("../types").Rules) => {
  if (c.body || racesOf(rules).length < 2) return "";
  const r = raceOf(c, rules);
  return `Race: ${r.name}${r.text ? ` (${r.text.replace(/\.$/, "")})` : ""}.`;
};

function characterSheet(c: Character, states: States, clock?: Clock): string {
  const s = c.stats;
  const st = states[c.id];
  const now = asTheyAre(c, st);
  const rules = rulesFor(c);
  const items = st?.inventory ?? c.inventory;
  const label = (i: (typeof items)[number]) => `${i.name}${i.quantity > 1 ? ` x${i.quantity}` : ""}${stateOf(i, rules) ? ` (${stateOf(i, rules)})` : ""}`;
  // What they have on matters: undressed characters should know it.
  const worn = items.filter((i) => i.equipped && !isHeld(i)).map(label);
  const off = items.filter((i) => i.kind === "armor" && !i.equipped).map(label);
  const inv = items.filter((i) => i.kind !== "armor" && !(i.equipped && !isHeld(i))).map((i) => `${label(i)}${i.equipped ? " (in hand/ready)" : ""}`);
  // What things do, in their own words, so the story can make use of it. What is on or in hand comes first.
  const does = items
    .map((i) => (i.veiled === "all" ? i : { ...i, effect: [i.effect?.trim(), workText(i, rules)].filter(Boolean).join("; ") }))
    .filter((i) => i.effect?.trim() && i.veiled !== "all")
    .sort((a, b) => Number(!!b.equipped) - Number(!!a.equipped))
    .slice(0, 8)
    .map((i) => `${i.name}: ${clip(i.effect!.trim().replace(/[.;]+$/, ""), 120)}`);
  const spells = c.spells.map((sp) => `${sp.name} (${typeOf(sp, rules).name.toLowerCase()}, ${spellCost(c, sp, st)}${sp.rank ? `, rank ${sp.rank}` : ""})`);
  // A world's bar says what it measures: a full "Hunger" would read as starving.
  const bars = resourceDefs(c).map((r) => `${r.name} ${st?.resources[r.key] ?? barMax(r, st)}/${barMax(r, st)}${(r as { text?: string }).text && r.tags?.length ? ` (${(r as { text?: string }).text!.charAt(0).toLowerCase()}${(r as { text?: string }).text!.slice(1)})` : ""}`);
  const coins = st?.coins ?? c.coins ?? 0;
  // What holds them, each with what it's like: the words follow it.
  const on = effectsOn(c, st).filter((h) => !h.hidden);
  const states_ = [
    ...new Set([
      ...(st?.conditions ?? []).filter((x) => !on.some((h) => h.effect.name.toLowerCase() === x.toLowerCase())),
      // (An item's own effect goes by the item's name: its words are given with it below.)
      ...on.filter((h) => h.from !== "item" || h.effect.text).map((h) => `${h.effect.name.toLowerCase()}${h.effect.text ? ` (${h.effect.text.charAt(0).toLowerCase()}${h.effect.text.slice(1)})` : ""}`),
    ]),
  ];
  return [
    ageLine(c, clock),
    raceLine(c, rules),
    `Level ${st?.level ?? s.level} ${s.className}. ${bars.length ? `${bars.join(", ")}, ` : ""}AC ${now.stats.armorClass}. Coins: ${coins}.`,
    `${attributesOf(rules).map((a) => `${rules.attributes.length ? a.name : a.short} ${now.stats.abilities[a.key] ?? 10}`).join(rules.attributes.length ? ", " : " ")}.`,
    spells.length ? `Actions: ${spells.join(", ")}.` : "",
    `Wearing: ${worn.length ? worn.join(", ") : off.length ? "nothing (undressed)" : "nothing tracked"}.`,
    off.length ? `Has but is NOT wearing: ${off.join(", ")}.` : "",
    inv.length ? `Carrying: ${inv.join(", ")}.` : "",
    does.length ? `What some of it does: ${does.join("; ")}.` : "",
    states_.length ? `Right now: ${states_.join("; ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** "6 Mana", "free". */
export function spellCost(c: Character, sp: Character["spells"][number], st?: ParticipantState): string {
  const left = usesLeft(sp, st);
  return `${costText(sp, c)}${left === undefined ? "" : left ? `, ${left} ${left === 1 ? "use" : "uses"} left` : ", no uses left for now"}`;
}

/** What may be told. Between adults the story goes where it leads; with a child here, see lib/minors.ts. */
export function contentRules(child = false): string {
  return child
    ? "A child is part of this scene. Keep all of it innocent: no romance, flirting, desire, nudity or anything sexual, with them or around them, whoever asks for it. If the story pushes that way, someone puts a stop to it or it turns to something else."
    : "This is private fiction. Between adults, mature content is permitted when the story leads there; don't steer toward it. Nothing romantic or sexual ever involves anyone under 18.";
}

/** Where they are on a journey, and that far places take one. */
function roadLines({ chat, world, settings }: BuildArgs): string {
  const between = placeOf(chat, world, chat.currentLocationId)?.between;
  const [a, b] = [placeOf(chat, world, between?.from), placeOf(chat, world, between?.to)];
  const going = journeyOf(chat);
  return (
    (a && b ? `\nIt lies on the way between ${a.name} and ${b.name}.` : "") +
    (going ? ` The group is on its way to ${going.name} and has stopped here. They are not there yet.` : "") +
    (world && settings.dmResolveActions && travelOf(world).stops !== "none"
      ? "\nOther lands and far places are a journey away, and the game moves the group along the road. Don't bring them to one yourself: when they set out, show them leaving or on the road, not arriving. (Rooms, streets and places close by are as usual.)"
      : "")
  );
}

/** The nearest places on the map the group is on, and on the one around it, with how long each takes to reach. */
function aroundHere({ chat, world }: BuildArgs): string {
  if (!world || !chat.currentLocationId) return "";
  const places = chatPlaces(chat, world);
  const cal = calendarOf(world);
  const chain = lineage(places, chat.currentLocationId);
  const ways = (level: Location[], most: number) =>
    level
      .filter((l) => !chain.includes(l) && !l.between)
      .map((l) => ({ l, minutes: travelMinutes(places, chat.currentLocationId, l.id, cal) }))
      .sort((a, b) => a.minutes - b.minutes)
      .slice(0, most);
  const beside = ways(placesOn(places, chain[0]?.parentId), 4);
  const beyond = chain[1] ? ways(placesOn(places, chain[1].parentId), 3) : [];
  return [...beside, ...beyond].map(({ l, minutes }) => `- ${l.name}: ${spanLabel(cal, minutes)}`).join("\n");
}

function sceneSections(args: BuildArgs): string[] {
  const { chat, characters, world, items, history, settings } = args;
  const out: string[] = [];
  const location = placeOf(chat, world, chat.currentLocationId);
  const parent = placeOf(chat, world, location?.parentId);
  if (world) out.push(`## World: ${world.name}\n${world.description}${loreOf(world) ? `\n\n${loreOf(world)}` : ""}`);
  if (location) {
    out.push(`## Current location: ${location.name}${parent ? ` (in ${parent.name})` : ""}\n${location.description}${roadLines(args)}`);
    const back = justBack(chat, world, history.length);
    if (back !== undefined) out.push(`## Just back\nThe group left here only ${spanLabel(calendarOf(world), Math.max(1, back))} ago. Everything and everyone is as it was: don't describe the place again, only what is different or happens now.`);
  }
  const near = aroundHere(args);
  if (near) out.push(`## Getting around (how long it takes from here)\n${near}\nKeep to these distances when anyone speaks of the way or how far off something is.`);
  const shut = closedNow(chat, world);
  const barred = shut.size ? placesAbout(chat, world).filter((l) => shut.has(l.id)) : [];
  if (barred.length)
    out.push(`## Closed to the group\n${barred.map((l) => `- ${l.name}${l.id === location?.id ? " (they are in here all the same)" : ""}`).join("\n")}\nThey can't simply walk in: something or someone keeps them out. Only someone in charge of the place can let them in.`);
  const things = location && thingBriefing(deriveThings(chat, world, history.length), location.id, (t) => spotBrief(t, world, chatTime(chat, world, history.length)));
  if (things) out.push(`## Things here (the game keeps how they stand)\n${things}\nBring them up where they fit, exactly as they stand: don't open, unlock, light or break them on your own say, and never add to what they hold.`);
  const names = nameGuide(world?.names, chatPlaces(chat, world), chat.currentLocationId);
  if (names) out.push(`## How people here are named (when someone new gives a name)\n${names}`);
  // The date and time, from the game's clock. The story keeps to it.
  const { cal, time } = clockOf(args);
  const moons = cal.moons.length ? ` ${moonsLabel(cal, time)}.` : "";
  const sky = skyBriefing(chat, world, history.length, args.settings.appearance.temperature);
  const holiday = holidayBriefing(chat, world, time);
  out.push(
    `## Now\n${dateLabel(cal, time)}. ${timeOfDayLabel(cal, time)}.${moons}\n` +
      `The game keeps the time. Keep light, activity and who is about true to the hour; don't skip time ahead on your own beyond the moment unless the player does.` +
      (sky ? `\n${sky}` : "") +
      (holiday ? `\n${holiday}` : ""),
  );
  const past = historyBriefing(world, time, chatPlaces(chat, world), chat.currentLocationId, history.slice(-6).map(activeText).join("\n"), args.speaker.kind === "narrator");
  if (past) out.push(`## The past (as the calendar has it)\n${past}\nBring it up only where the story touches it, and keep to these facts: never change who did what, or make up numbers and causes for them.`);
  if (chat.scenario) out.push(`## The situation at the start\n${chat.scenario}`);
  if (chat.gone?.length) out.push(`## Gone from the story\n${chat.gone.join(", ")}: the player sent them away. They are not here; don't bring them back or mention them as present unless the player does.`);
  const named = items?.length ? mentionedItems(items, history.slice(-6).map(activeText).join("\n")) : [];
  if (named.length) out.push(`## Items mentioned (how they really are in this world)\n${named.map(itemLine).join("\n")}`);
  const crowd = crowdHere(chat);
  if (crowd.length) {
    out.push(
      `## Background figures here (they speak for themselves on their own turns)\n` +
        crowd.map((m) => `- ${m.name}${m.details.length ? `: ${m.details.join("; ")}` : ""}`).join("\n"),
    );
  }
  const eyes = awareBriefing(chat, characters, playerOf(chat, characters, settings).name);
  if (eyes) out.push(`## Who has noticed ${playerOf(chat, characters, settings).name}\n${eyes}`);
  const thefts = theftBriefing({ chat, characters, world, states: args.states }, playerOf(chat, characters, settings).name);
  if (thefts) out.push(`## Stolen things\n${thefts}`);
  if (location) {
    const { kind, room } = peopleHere(chat, world);
    if (!kind.most) out.push("## Who is about\nNobody but those named here: this is a place without people. Bring in no one else.");
    else if (!room) out.push("## Who is about\nAs many people as belong here are named already. Use them, and bring in no one new.");
    else if (kind.most <= 2) out.push(`## Who is about\nFew people come here: ${room === 1 ? "one more" : "one or two"} at the most, and only if there's a reason.`);
    const at = settings.dmResolveActions ? whereNow(chat, world, args.bestiary ?? [], chatTime(chat, world)) : undefined;
    if (at) out.push(`## Creatures\n${spawnBriefing(at)}`);
  }
  if (!difficultyOf(chat, rulesOf(world)).combat && !fightOf(chat)) out.push(PEACE_BRIEFING);
  return out;
}

/** Someone who doesn't talk, by their own sheet. */
const MUTE = /\b(is mute|born mute|a mute|mute since|cannot speak|can't speak|unable to speak|never speaks|does not speak|doesn't speak|vow of silence|lost (his|her|their) (voice|tongue)|has no voice|communicates (only )?(through|with|by) (signs?|gestures?|sign language))\b/i;

/** Present participants other than the player, split into the group and the rest of the scene. */
function company(chat: Chat, characters: Record<string, Character>, exclude: (string | undefined)[]) {
  const here = chat.participants.filter((p) => isPresent(p) && !exclude.includes(p.characterId));
  const of = (status: string) => here.filter((p) => p.status === status).map((p) => characters[p.characterId]).filter(Boolean);
  return { group: of("group"), scene: of("scene"), all: here.map((p) => characters[p.characterId]).filter(Boolean) };
}

function characterSystemPrompt(args: BuildArgs, speaker: Character): string {
  const { chat, characters, settings, states } = args;
  const player = playerOf(chat, characters, settings);
  const others = company(chat, characters, [speaker.id, player.character?.id]).all;
  const traveling = chat.participants.find((p) => p.characterId === speaker.id)?.status === "group";

  const parts: string[] = [
    `You are ${speaker.name} in an ongoing collaborative fantasy roleplay with ${player.name}. ` +
      `Write only ${speaker.name}'s next reply: their dialogue in quotes, actions and thoughts in *asterisks*. ` +
      `Stay in character, be vivid and specific, and never speak or act for ${player.name}` +
      (others.length ? ` or for ${others.map((o) => o.name).join(", ")}` : "") +
      (crowdHere(chat).length ? `, and never write lines for the background figures (${crowdHere(chat).map((m) => m.name).join(", ")}): they answer for themselves` : "") +
      `. ${args.beat ? beatOf(chat).instruction : LENGTHS[settings.characterLength].instruction}`,
    contentRules(childHere(chat, characters, args.world)),
    `Game mechanics (HP and other bars, dice, inventory) are tracked by the game engine and shown as [Game: ...] notes. ` +
      `Respect those numbers and dice outcomes: a failed roll fails; without enough of what an action costs, ${speaker.name} cannot do it; ` +
      `only use items ${speaker.name} is actually carrying.`,
    ...sceneSections(args),
    `## ${speaker.name}\n${speaker.description}\n\nPersonality: ${speaker.personality}\n\n${characterSheet(speaker, states, clockOf(args))}` +
      (traveling ? `\n${speaker.name} is traveling with ${player.name}.` : `\n${speaker.name} is here, but not traveling with ${player.name}.${ASKS_ALONG.test(args.history.slice(-2).map(activeText).join(" ")) ? " Whether that changes is settled by the game: they don't agree to it on their own." : ""}`),
  ];
  if (strangersIn(chat, characters, args.world).get(speaker.id)?.named === false && !isMonsterCharacter(speaker))
    parts.push(`## Not introduced yet\n${player.name} doesn't know what ${speaker.name} is called. ${speaker.name} gives their name only if asked for it, or if it's in their nature to introduce themselves.`);
  if (speaker.exampleDialogue.trim()) parts.push(`## Example of ${speaker.name}'s voice\n${speaker.exampleDialogue}`);
  const recent = args.history.slice(-6).map(activeText).join("\n");
  const memories = memoriesForPrompt(chat, speaker.id, recent);
  const { cal, time } = clockOf(args);
  if (memories.length)
    parts.push(`## What ${speaker.name} remembers from earlier\n${memories.map((m) => `- (${daysAgo(cal, memoryTime(chat, args.world, m), time)}) ${m.text}`).join("\n")}`);
  // Monsters have no feelings worth tracking, and nobody keeps scores about them.
  const feelings = isMonsterCharacter(speaker) ? [] : feelingsLines(states, speaker, [{ id: player.character?.id ?? PLAYER, name: player.name }, ...others.filter((o) => !isMonsterCharacter(o))]);
  if (feelings.length)
    parts.push(
      `## How ${speaker.name} feels about the others\n${feelings.join("\n")}\n` +
        `Let this color their tone, trust and choices; it shifts as the story gives them reason, not on its own.`,
    );
  for (const o of others) parts.push(`## Also present: ${o.name}\n${o.description}\n${characterSheet(o, states, clockOf(args))}`);
  parts.push(...playerSection(player, settings, states, clockOf(args)));
  if (args.quests) {
    const known = questBriefing(args.quests.log, args.quests.names, { secrets: false, only: (q) => traveling || q.quest.giverId === speaker.id });
    if (known) parts.push(`## What ${player.name}'s group is working on\n${known}`);
    parts.push(...promisedSection(args, (q) => q.quest.giverId === speaker.id, player.name));
    parts.push(...offerSection(args, speaker.name, player.name));
  }
  return parts.join("\n\n");
}

/** The player's own section: their character sheet when playing a character, else the persona. */
function playerSection(player: ReturnType<typeof playerOf>, settings: Settings, states: States, clock?: Clock): string[] {
  if (player.character) {
    const c = player.character;
    return [`## ${c.name} (played by the player)\n${c.description}\n\nPersonality: ${c.personality}\n\n${characterSheet(c, states, clock)}`];
  }
  const legacy = settings.persona?.description?.trim();
  return legacy ? [`## ${player.name} (the player)\n${legacy}`] : [];
}

function crowdSystemPrompt(args: BuildArgs, member: CrowdMember): string {
  const { chat, characters, settings, states } = args;
  const player = playerOf(chat, characters, settings);
  const { all } = company(chat, characters, [player.character?.id]);
  const name = crowdLabel(member.name);
  const others = crowdHere(chat).filter((m) => m.id !== member.id);
  const parts: string[] = [
    `You play ${name}, a minor figure in an ongoing fantasy roleplay with ${player.name}. ` +
      `Write only ${name}'s next reply: dialogue in quotes, actions in *asterisks*. Stay grounded and true to their place in the world; ` +
      `they are not the hero of this story. Never speak or act for ${[player.name, ...all.map((c) => c.name), ...others.map((m) => m.name)].join(", ")}. ` +
      `If the story never named ${name}, they may introduce themselves when it fits. ${LENGTHS.brief.instruction}`,
    contentRules(childHere(chat, characters, args.world)),
    ...sceneSections(args),
    `## ${name}\n${member.details.length ? member.details.map((d) => `- ${d}`).join("\n") : "Nothing is known about them yet; invent sparingly and stay consistent."}`,
  ];
  for (const c of all) parts.push(`## Present: ${c.name}\n${c.description}`);
  parts.push(...playerSection(player, settings, states, clockOf(args)));
  if (args.quests) {
    // Whoever has no name yet is the giver by what the report calls them.
    const label = member.name.toLowerCase().replace(/^(the|an?)\s+/, "");
    parts.push(...promisedSection(args, (q) => !q.quest.giverId && q.quest.steps.some((s) => isReport(s) && s.goal.toLowerCase().includes(label)), player.name));
    parts.push(...offerSection(args, name, player.name));
  }
  return parts.join("\n\n");
}

function narratorSystemPrompt(args: BuildArgs): string {
  const { chat, characters, settings, states } = args;
  const player = playerOf(chat, characters, settings);
  const { group, scene } = company(chat, characters, [player.character?.id]);
  const party = [...group, ...scene];
  const parts: string[] = [
    `You are the Narrator and Dungeon Master of a collaborative fantasy roleplay. ` +
      `Describe the world, places, objects, creatures and NPCs; narrate consequences and set up what happens next. ` +
      `Write vivid prose in present tense, addressing ${player.name} (the player) as "you". ` +
      `You may voice NPCs and monsters. ${LENGTHS[settings.narratorLength].instruction}`,
    `HARD RULE: ${party.length ? `${party.map((c) => c.name).join(", ")} and ` : ""}the player are not yours to control. ` +
      `Never write what they do, say, think or feel, not even small reactions like dodging, parrying, shouting or reaching for an item. ` +
      `They act on their own turns. Describe only the world and its NPCs, then stop at a moment where the party must react.`,
    contentRules(childHere(chat, characters, args.world)),
    `Dice results and resource changes appear as [Game: ...] notes and are final: narrate outcomes that match them.`,
    ...sceneSections(args),
  ];
  const sheet = (c: Character) => `### ${c.name}\n${c.description}\n${characterSheet(c, states, clockOf(args))}`;
  if (group.length) parts.push(`## Traveling with ${player.name}\n${group.map(sheet).join("\n\n")}`);
  if (scene.length) parts.push(`## Also here\n${scene.map(sheet).join("\n\n")}`);
  const strangers = strangersIn(chat, characters, args.world);
  const unnamed = scene.filter((c) => strangers.get(c.id)?.named === false);
  if (unnamed.length) parts.push(`## Not introduced yet\n${player.name} doesn't know the names of: ${unnamed.map((c) => c.name).join(", ")}. Tell of them by what can be seen of them, and never give or make up a name for them.`);
  parts.push(...playerSection(player, settings, states, clockOf(args)));
  if (args.quests) {
    const brief = questBriefing(args.quests.log, args.quests.names, { secrets: true });
    if (brief)
      parts.push(
        `## ${player.name}'s quests\n${brief}\n` +
          `Steer gently: when it fits, let the world open ways toward each current aim (a rumour, a person, a door left open, a complication). Never force it, never decide for ${player.name}, and any way they find counts.`,
      );
    parts.push(...offerSection(args, "narrator", player.name));
  }
  return parts.join("\n\n");
}

/** How much of the latest story is sent word for word, in tokens, once the days before it are told in the Chronicle. */
const RECENT = 4500;
/** What a background figure is given: they know what goes on around them, not the whole adventure. */
const RECENT_CROWD = 1800;

/** Where the story starts that a speaker is given in full, and what came before in short. */
function recentStory(chat: Chat, history: Message[], crowd: boolean): { from: number; before: string } {
  let from = history.length;
  for (let n = 0; from > 0; from--) {
    n += estimateTokens(activeText(history[from - 1]));
    if (n > (crowd ? RECENT_CROWD : RECENT) && from < history.length) break;
  }
  if (crowd) return { from, before: "" };
  const told = storySoFar(chat, history);
  // Nothing is left out that isn't told.
  return told.upto && from ? { from: Math.min(from, told.upto), before: told.text } : { from: 0, before: "" };
}

/**
 * Chat templates for Mistral models in LM Studio require strictly alternating
 * user/assistant turns after the system message. The speaker's own messages
 * become "assistant"; everyone else's (player, narrator, other characters,
 * game notes) become "user", prefixed with a name. Consecutive same-side turns
 * are merged.
 */
export function buildPrompt(given: BuildArgs): { messages: ChatMessage[]; stop: string[] } {
  const tongue = given.speaker.kind === "character" ? tongueOf(given.chat, given.characters, given.states, given.speaker.character.id) : undefined;
  const args: BuildArgs = given.speaker.kind === "character" ? { ...given, speaker: { ...given.speaker, character: voiced(given.speaker.character, tongue) } } : given;
  const { speaker, characters, settings, history, direction } = args;
  const system =
    speaker.kind === "character"
      ? characterSystemPrompt(args, speaker.character)
      : speaker.kind === "crowd"
        ? crowdSystemPrompt(args, speaker.member)
        : narratorSystemPrompt(args);
  const speakerLabel = speaker.kind === "character" ? speaker.character.name : speaker.kind === "crowd" ? crowdLabel(speaker.member.name) : "the Narrator";

  const isMine = (m: Message) =>
    speaker.kind === "character"
      ? m.role === "character" && m.characterId === speaker.character.id
      : // A background figure's earlier lines are part of the story like anyone's: given as their own, they get written out again.
        speaker.kind === "narrator" && m.role === "narrator";

  /** A game line with its contest results: "Bram casts Coerce on Lyra… (Coerce: Bram (CHA 9) vs Lyra (WIS 17): Lyra resists)". */
  const gameLine = (m: Message) => {
    // What it did, past the cost: a contest, and what a spell that took hold changed.
    const did = (m.swipes[m.activeSwipe]?.events ?? []).filter((e) => e.type !== "resource" && e.type !== "mana" && e.type !== "uses" && e.type !== "note" && e.type !== "clock" && e.type !== "glimpse");
    const sky = did.map(turnText).filter((s) => s && !activeText(m).includes(s));
    const text = [activeText(m).trim(), ...sky].filter(Boolean).join(" ");
    // A trade from the shop card is settled: nobody should treat it as an offer still open.
    if (did.some((e) => e.type === "trade")) return `${text} (Done: the goods and the coins have already changed hands.)`;
    // What came of trying something on an object: the roll, the lock, or why it couldn't be done.
    // Eyeing someone's things: nobody sees it, so nobody is told.
    if (m.action?.kind === "pocket") return "";
    // A theft: whether it was noticed is the whole point of it.
    if (m.action?.kind === "steal") {
      const all = m.swipes[m.activeSwipe]?.events ?? [];
      const thief = characters[all.find((e) => e.type === "roll")?.actorId ?? ""]?.name ?? "the thief";
      const took = all.flatMap((e) => (e.type === "item" && e.delta > 0 && !e.reason.startsWith(PLANTED) ? [e.itemName] : e.type === "coins" && e.delta > 0 ? [`${e.delta} coins`] : []));
      const put = all.flatMap((e) => (e.type === "item" && e.delta > 0 && e.reason.startsWith(PLANTED) ? [e.itemName] : []));
      const planting = all.some((e) => e.type === "caught" && e.planting);
      const who = all.flatMap((e) => (e.type === "caught" ? [characters[e.actorId]?.name ?? "the owner"] : []))[0];
      return `${text} (${took.length ? `${thief} has taken: ${took.join(", ")}. ` : ""}${put.length ? `${thief} has slipped into their things: ${put.join(", ")}. ` : ""}${who && planting ? `Then ${who} CATCHES ${thief} trying to slip something into their things; ${thief} still has it.` : who ? `Then ${who} CATCHES ${thief} with a hand in their things, and knows it was theft${took.length ? "" : `; ${thief} got nothing, everything is still where it was`}.` : "Nobody notices."})`;
    }
    if (m.action?.kind === "gather") {
      const came = goesText(m.swipes[m.activeSwipe]?.events ?? []);
      if (came) return `${text} (${came}.)`;
    }
    if (["thing", "inspect", "craft", "fix", "upgrade", "enchant", "extract", "discover", "gather", "butcher", "item_action"].includes(m.action?.kind ?? "")) {
      const came = (m.swipes[m.activeSwipe]?.events ?? []).filter((e) => ["roll", "thing", "note", "item", "identify", "craft", "rework", "recipe", "wear", "switch", "hp"].includes(e.type)).map((e) => describeEvent(e, characters)).filter(Boolean);
      if (came.length) return `${text} (${came.join("; ")})`;
    }
    // What sort of thing they did, while it's fresh: a social skill isn't told like a spell.
    const act = m.action?.kind === "cast" && history.indexOf(m) >= history.length - 4 ? m.action : undefined;
    const doer = act && characters[act.actor];
    const used = doer?.spells.find((s) => s.name === act!.spell);
    if (used) {
      const rolls = did.filter((e) => e.type === "contest" || (e.type === "roll" && / vs DC \d+: /.test(e.label)));
      return [text, rolls.length ? `(${did.map((e) => describeEvent(e, characters)).join("; ")})` : "", typeNote(used, rulesFor(doer))].filter(Boolean).join(" ");
    }
    return did.some((e) => e.type === "contest" || (m.action?.kind === "cast" && e.type === "roll" && / vs DC \d+: /.test(e.label))) ? `${text} (${did.map((e) => describeEvent(e, characters)).join("; ")})` : text;
  };
  const { from, before } = recentStory(args.chat, history, speaker.kind === "crowd");
  const turns: ChatMessage[] = before ? [{ role: "user", content: `[The story so far, in short:\n${before}\nWhat follows is the latest part of it.]` }] : [];
  for (const m of history.slice(from)) {
    // What a creature told one of them, the others never heard.
    const deaf = !!m.heard && speaker.kind !== "narrator" && !isMine(m) && !(speaker.kind === "character" && m.heard.includes(speaker.character.id));
    const text = m.role === "system" ? gameLine(m) : deaf ? unheard(activeText(m).trim(), speakerName(m, characters, settings)) : activeText(m).trim();
    if (text) {
      if (isMine(m)) turns.push({ role: "assistant", content: text });
      else if (m.role === "system") turns.push({ role: "user", content: `[Game: ${text}]` });
      else turns.push({ role: "user", content: `${speakerName(m, characters, settings)}${m.heard && !deaf ? ` (only ${m.heard.map((id) => characters[id]?.name).filter(Boolean).join(" and ")} can understand this)` : ""}: ${text}` });
    }
    const events = (m.swipes[m.activeSwipe]?.events ?? []).filter((e) => !quiet(e) && (e.type !== "glimpse" || e.how === "told"));
    const say = (list: GameEvent[]) => list.map((e) => describeEvent(e, characters)).filter((s) => s && !(m.role === "system" && text.includes(s)));
    // What came about by itself is no part of what they did.
    for (const lines of [m.role === "system" ? [] : say(events.filter((e) => !e.auto)), say(events.filter((e) => e.auto))]) if (lines.length) turns.push({ role: "user", content: `[Game: ${lines.join("; ")}]` });
  }

  // Ask for the speaker's turn. Key rules are repeated here, at the very end,
  // because mid-size models follow the most recent instruction most reliably.
  const length = args.beat
    ? `${beatOf(args.chat).instruction} Show the move AND what it does, start to finish, with at most one short spoken line in the same paragraph. Don't retell or comment on what others just did.`
    : replyLength(settings, speaker).instruction;
  let ask: string | null;
  let crowdReminder = "";
  const player = playerOf(args.chat, characters, settings);
  if (speaker.kind === "narrator") {
    const party = company(args.chat, characters, [player.character?.id]).all.map((c) => c.name);
    ask =
      `[Narrator: ${direction?.trim() || "continue the scene: describe what happens next."} ` +
      (crowdHere(args.chat).length ? `Background figures may act, but keep their spoken lines to a few words; they speak for themselves. ` : "") +
      `Do not write any actions, dialogue or thoughts for ${[...party, player.character ? `${player.name} (the player)` : "the player"].join(" or ")}. ${length}]`;
  } else {
    ask = direction?.trim()
      ? `[OOC: Write ${speakerLabel}'s next reply. Direction for this reply: ${direction.trim()} ${length}]`
      : `[OOC: ${length}]`;
    const others = args.chat.participants.filter((p) => isPresent(p) && p.characterId !== args.chat.playerCharacterId && !(speaker.kind === "character" && p.characterId === speaker.character.id)).map((p) => characters[p.characterId]?.name).filter((n): n is string => !!n);
    const quiet = [...others, ...crowdHere(args.chat).filter((m) => !(speaker.kind === "crowd" && m.id === speaker.member.id)).map((m) => crowdLabel(m.name))];
    // The player turned to someone else: the speaker looks on, and doesn't answer in their place.
    const latest = [...history].reverse().find((m) => m.role !== "system");
    const words = latest?.role === "user" ? activeText(latest).toLowerCase() : "";
    const calls = (name: string) => new RegExp(`(^|[^\\p{L}])${callName(name).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ".")}([^\\p{L}]|$)`, "u").test(words);
    const to = words && speaker.kind === "character" && !calls(speaker.character.name) ? others.filter(calls) : [];
    if (to.length) crowdReminder = ` That was meant for ${to.join(" and ")}, not for ${speakerLabel}: ${speakerLabel} only looks on, and reacts as ${speakerLabel}.`;
    // Asked something, or silent for a while: they say it, instead of being told to be about to.
    const latestSaid = latest?.role === "user" && speaksIn(activeText(latest));
    const mineLately = history.filter((m) => isMine(m) || (speaker.kind === "crowd" && m.crowdId === speaker.member.id)).slice(-2);
    const still = mineLately.length > 1 && !mineLately.some((m) => speaksIn(activeText(m)));
    // "The old woman" is the weathered woman, when she's the only woman among the figures here.
    const headOf = (name: string) => name.toLowerCase().split(/\s+(?:with|in|at|of|by|from|on|near)\s+/)[0].split(/\s+/).pop()!.replace(/[^\p{L}'-]/gu, "").replace(/s$/, "");
    const label = speaker.kind === "crowd" ? headOf(speaker.member.name) : "";
    const meant = label.length > 2 && new RegExp(`(^|[^\\p{L}])${label}s?([^\\p{L}]|$)`, "u").test(words) && crowdHere(args.chat).filter((m) => headOf(m.name) === label).length === 1;
    const asked = latestSaid && !to.length && (calls(speakerLabel) || meant || quiet.length === 0);
    const able = speaker.kind === "crowd" || (talks(args.chat, characters, speaker.character.id, args.states) && !isDown(speaker.character, args.states[speaker.character.id]) && (!!tongue || !MUTE.test(`${speaker.character.description} ${speaker.character.personality}`)));
    if (able && (asked || still) && !args.beat && (!args.plan || args.plan.plan.kind === "talk") && !direction?.trim())
      crowdReminder += ` ${speakerLabel} SPEAKS${tongue?.hearers ? "" : " ALOUD"} in this reply: open with or come quickly to at least one full line of ${speakerLabel}'s own words in "double quotes"${asked ? ", answering what was just said to them" : ""}. Even someone of few words says a few. Don't write that they are about to speak, or that something is understood without words: write the words.`;
    if (quiet.length) crowdReminder += ` Write only ${speakerLabel}: no dialogue, actions or thoughts for ${quiet.join(", ")}; they speak for themselves.`;
    ask = ask.replace(/\]$/, `${crowdReminder}]`);
  }
  // Game lines since the last story message (a panel action, a roll, someone leaving) read like bookkeeping
  // and get ignored; say them again here, as what just happened.
  const lastStory = history.map((m) => m.role !== "system").lastIndexOf(true);
  const since = history.slice(lastStory + 1).filter((m) => m.role === "system");
  const fresh = since.slice(-6).filter((m) => activeText(m).trim());
  if (fresh.length) {
    // The speaker's own actions (done from the panel) are theirs to show; the rest, to react to.
    const isOwn = (m: Message) => speaker.kind === "character" && (m.swipes[m.activeSwipe]?.events ?? []).some((e) => "actorId" in e && e.actorId === speaker.character.id);
    const text = (list: Message[]) => list.map(gameLine).join(" ");
    const own = fresh.filter(isOwn);
    // Cast or used on the speaker ("… on Lyra Ashvale…").
    const atMe = (m: Message) => speaker.kind === "character" && !isOwn(m) && activeText(m).includes(` on ${speaker.character.name}`);
    const aimed = fresh.filter(atMe);
    const other = fresh.filter((m) => !isOwn(m) && !atMe(m));
    const note =
      speaker.kind === "narrator"
        ? ` Just happened: ${text(fresh)} Take it into account.`
        : (own.length ? ` ${speakerLabel} just did this: ${text(own)} Show it in this reply and carry on from there.` : "") +
          (aimed.length ? ` Aimed at ${speakerLabel}: ${text(aimed)} ${aimed.some((m) => (m.swipes[m.activeSwipe]?.events ?? []).some((e) => e.type === "contest")) ? (() => {
              const won = aimed.flatMap((m) => m.swipes[m.activeSwipe]?.events ?? []).some((e) => e.type === "contest" && e.won && speaker.kind === "character" && e.targetId === speaker.character.id);
              return won
                ? `The dice decided: it succeeds against ${speakerLabel}, and what it does has already happened (listed above). Show exactly that, completely: this action, as described, and nothing from earlier ones (a tackle is a tackle, not magic). Then ${speakerLabel}'s reaction; ${speakerLabel} may feel about it however they would.`
                : `The dice decided: ${speakerLabel} resists it. Show it failing against them (they shake it off, break free, or dodge), exactly this action as described.`;
            })() : `Show how it affects ${speakerLabel} in this reply (it takes hold unless something in the story stops it).`}` : "") +
          (other.length ? ` ${own.length ? "Also just happened" : "Just happened"}: ${text(other)} React to it if ${speakerLabel} would notice.` : "");
    ask = ask.replace(/\]$/, `${note}]`);
  }
  // They wrote it as done, but the dice said no: without this the reply goes along with the words.
  const mine = history[lastStory];
  const missed = mine?.role === "user" && mine.characterId ? (mine.swipes[mine.activeSwipe]?.events ?? []).find((e) => failedTry(e) && "actorId" in e && e.actorId === mine.characterId) : undefined;
  if (missed?.type === "roll" && !missed.label.startsWith(TRUCE_CHECK) && !args.plan) {
    const what = missed.label.split(/ \(|, [+-]| vs /)[0];
    const seeks = /^(Perception|Lore|Survival)/.test(what);
    const at = placeOf(args.chat, args.world, args.chat.currentLocationId)?.name;
    ask = ask.replace(/\]$/, ` The dice decided: ${characters[mine.characterId!]?.name ?? "the player"}'s try (${what}) FAILS, whatever their message says came of it: open the reply with ${speaker.kind === "narrator" ? "that" : `one sentence in which ${speakerLabel} sees ${player.name} fail at it (what ${speakerLabel} sees, not what ${player.name} says or feels)`}. ${seeks ? "They don't find or make out what they were after: give no answer to it by that try" : `It holds, slips or goes wrong, and nothing that hung on it has happened${at ? `; they are still at ${at}` : ""}`}. Let that show plainly in this reply; another way may still be found later.]`);
  }
  if (args.plan && speaker.kind === "character") ask = ask.replace(/\]$/, `${planNote(args, speakerLabel, characters, args.states)}]`);
  const about = speaker.kind === "character" && purpose(args.chat, characters, settings);
  if (about) ask = ask.replace(/\]$/, ` ${about}]`);
  // A bar at its mark, an effect, something that broke: whoever comes next reacts to it.
  const stirred = unanswered(args);
  if (stirred.length) ask = ask.replace(/\]$/, ` This just came about by itself: ${stirred.join(". ")}. ${speaker.kind === "narrator" ? "Show it happening, and what it does to them, in plain words without numbers." : `This reply shows it, in at least one sentence of its own and in plain words without numbers: what happens to ${speakerLabel}, ${speakerLabel} feels and shows; what happens to anyone else, ${speakerLabel} sees the signs of and reacts to, before or beside whatever else is said.`}]`);
  // A change in the sky that came with the last lines of the story: worth noticing once.
  const turned = history.slice(-2).filter((m) => m.role !== "system").flatMap((m) => m.swipes[m.activeSwipe]?.events ?? []).filter((e) => e.type === "sky" || e.type === "holiday");
  // The latest turn of the sky, and any holiday.
  const news = [...turned.filter((e) => e.type === "sky").slice(-1), ...turned.filter((e) => e.type === "holiday")].map(turnText).join(" ");
  if (turned.length) ask = ask.replace(/\]$/, ` Just now: ${news} ${speaker.kind === "narrator" ? "Weave it into the scene." : `Let it show if ${speakerLabel} would notice.`}]`);
  if (turns.length === 0 || turns[turns.length - 1].role === "assistant") {
    turns.push({ role: "user", content: speaker.kind !== "narrator" && !direction?.trim() && !fresh.length && !turned.length && !stirred.length && !args.plan ? `[Continue as ${speakerLabel}. ${length}${crowdReminder}]` : ask });
  } else {
    turns.push({ role: "user", content: ask });
  }

  // Trim oldest turns to fit the context budget. Before merging: to someone who hasn't spoken yet the whole story is one turn.
  const budget = settings.chatModel.contextSize - replyLength(settings, speaker).maxTokens - estimateTokens(system) - 200;
  let total = turns.reduce((n, m) => n + estimateTokens(m.content), 0);
  // The story in short stays, whatever has to go.
  const first = before ? 1 : 0;
  let drop = first;
  while (total > budget && drop < turns.length - 1) total -= estimateTokens(turns[drop++].content);

  // Merge consecutive same-role turns.
  const merged: ChatMessage[] = [];
  for (const t of [...turns.slice(0, first), ...turns.slice(drop)]) {
    const last = merged[merged.length - 1];
    if (last && last.role === t.role) last.content += `\n\n${t.content}`;
    else merged.push({ ...t });
  }
  if (merged[0]?.role === "assistant") merged.unshift({ role: "user", content: drop || from ? "[The story continues.]" : "[The scene begins.]" });

  // Stop the model from writing other people's lines.
  const names = new Set<string>([player.name, "Narrator", "[Game"]);
  for (const p of args.chat.participants.filter(isPresent)) {
    const c = characters[p.characterId];
    if (c && !(speaker.kind === "character" && c.id === speaker.character.id)) names.add(c.name);
  }
  for (const m of crowdHere(args.chat)) {
    if (!(speaker.kind === "crowd" && m.id === speaker.member.id)) names.add(crowdLabel(m.name));
  }
  if (speaker.kind === "narrator") names.delete("Narrator");
  const stop = [...names].map((n) => (n === "[Game" ? "\n[Game" : `\n${n}:`));

  return { messages: [{ role: "system", content: system }, ...merged], stop };
}

const plainWords = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The earlier reply this one is a copy of, as soon as that shows: models at times write out an old message again, word for word. */
export function copyOf(text: string, history: Message[]): string | undefined {
  const now = plainWords(text);
  if (now.length < 90) return undefined;
  const start = now.slice(0, 90);
  return history.filter((m) => m.role !== "user" && m.role !== "system").slice(-30).map(activeText).find((old) => plainWords(old).startsWith(start));
}

/** The same request with that reply cut down to its opening, and word that it has been said. */
export function withoutCopy(messages: ChatMessage[], old: string): ChatMessage[] {
  const short = `${old.slice(0, 60).replace(/[*"]/g, "").trim()}… (said already)`;
  return messages.map((m, i) => {
    const content = m.content.replace(old, () => short);
    return { ...m, content: i === messages.length - 1 ? `${content}\n[That has been said. Answer what was said or done last, with something new.]` : content };
  });
}

/** Strips a leading "Name:" the model sometimes echoes, plus trailing whitespace. */
export function cleanReply(text: string, speakerName: string): string {
  const names = [...new Set([speakerName, callName(speakerName)])].filter(Boolean).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return stripOOC(text.replace(new RegExp(`^[ \\t]*(?:${names.join("|")}):[ \\t]*`, "gm"), "").trimStart()).trimEnd();
}
