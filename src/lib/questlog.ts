/**
 * Quests in an adventure. Each adventure keeps its own copy of a quest (the
 * story may change its steps), built by replaying the quest events on every
 * message's active swipe, like HP and coins: deleting or regenerating a
 * message undoes whatever it did to a quest.
 */
import type { CatalogItem, Character, Chat, GameEvent, ID, Location, Quest, QuestEvent, QuestStep, World } from "../types";
import type { Action } from "./mechanics";
import { chatPlaces, isPresent } from "./scene";
import { tierInfo } from "./quests";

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

/** Applies one quest event to a log in place. `at` = the message index it's on. */
export function applyQuestEvent(log: QuestLog, e: QuestEvent, at: number) {
  const q = log[e.questId];
  switch (e.change) {
    case "offer":
      // A quest already under way or finished isn't offered again.
      if (q && q.status !== "declined" && q.status !== "offered") return;
      log[e.questId] = { quest: structuredClone(e.quest), status: "offered", steps: q?.steps ?? {}, invented: e.invented, at };
      return;
    case "accept":
      if (q && (q.status === "offered" || q.status === "declined")) log[e.questId] = { ...q, status: "active", at };
      else if (!q && e.quest) log[e.questId] = { quest: structuredClone(e.quest), status: "active", steps: {}, at };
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

/** The step to do now: the first one neither done nor failed. */
export const currentStep = (q: ChatQuest): QuestStep | undefined => q.quest.steps.find((s) => !q.steps[s.id]);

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
  return templates.filter((t) => {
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
export function questChecks(log: QuestLog, chat: Chat, events: GameEvent[], ctx: { world?: World; catalog: CatalogItem[] }): QuestEvent[] {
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
      events.some((e) => e.type === "scene" && e.change === "die" && chat.monsters?.some((m) => m.id === e.characterId && m.monsterId === s.monsterId))
    )
      how = "defeated";
    if (how) out.push(stepDone(q, s, how));
  }
  return out;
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
      const later = s ? q.quest.steps.slice(q.quest.steps.indexOf(s) + 1).filter((x) => !q.steps[x.id]) : [];
      return [
        `- ${q.quest.title} (${tierInfo(q.quest.tier).label.toLowerCase()}${n.person(q.quest.giverId) ? `, for ${n.person(q.quest.giverId)}` : ""}): ${q.quest.hook}`,
        s ? `  Now: ${stepLine(s, n)}` : "",
        opts.secrets && later.length ? `  After that: ${later.map((x) => x.goal).join("; then ")}` : "",
        opts.secrets && q.quest.notes.trim() ? `  Secret (for you only; let it come out through the story, never state it outright): ${q.quest.notes.trim()}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");
}
