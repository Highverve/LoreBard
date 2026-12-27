/**
 * Character memories: one-sentence notes on what each character remembers of
 * a chat, so the story survives old messages scrolling out of the model's
 * context. The DM writes them every few messages; you can add, edit and
 * delete them. They belong to one character in one chat.
 */
import type { Calendar, Character, Chat, ID, Memory, World } from "../types";
import { chatTime, dayNumber } from "./calendar";
import { newId } from "./defaults";

/** New messages before the DM writes memories again. */
export const MEMORY_EVERY = 8;
/** How many memories, at most, go into one character's prompt. */
const IN_PROMPT = 20;
/** Of those, how many are simply the most recent (the rest are the best matches for what's being said). */
const RECENT = 8;

export const memoriesOf = (chat: Chat, characterId: ID): Memory[] => (chat.memories ?? []).filter((m) => m.characterId === characterId);

export const newMemory = (characterId: ID, text: string, manual = false): Memory => ({ id: newId(), characterId, text, createdAt: Date.now(), manual: manual || undefined });

/**
 * When in the adventure a memory was made: the clock at the last message it was
 * written from. One you added, or from before that was kept, goes by whichever
 * messages had been written by then.
 */
export function memoryTime(chat: Chat, world: World | undefined, m: Memory): number {
  let i = m.upto ? chat.messages.findIndex((x) => x.id === m.upto) : -1;
  if (i < 0) i = chat.messages.reduce((last, x, at) => (x.createdAt <= m.createdAt ? at : last), -1);
  return chatTime(chat, world, i + 1);
}

/** "today", "yesterday", "12 days ago", by the world's own days. */
export function daysAgo(cal: Calendar, then: number, now: number): string {
  const days = dayNumber(cal, now) - dayNumber(cal, then);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

const STOP = new Set("the and that with from this have they them their there were what when where which while would could should about into your just like been than then also only very some more over after before because".split(" "));
const keywords = (s: string) => new Set((s.toLowerCase().match(/[a-z']{4,}/g) ?? []).filter((w) => !STOP.has(w)));

/**
 * The memories to put in a character's prompt, oldest first: the most recent
 * few, plus the ones sharing the most words with the recent conversation.
 */
export function memoriesForPrompt(chat: Chat, characterId: ID, recentText: string): Memory[] {
  const all = memoriesOf(chat, characterId);
  if (all.length <= IN_PROMPT) return all;
  const recent = all.slice(-RECENT);
  const topic = keywords(recentText);
  const scored = all
    .slice(0, -RECENT)
    .map((m, i) => ({ m, i, score: [...keywords(m.text)].filter((w) => topic.has(w)).length }))
    .sort((a, b) => b.score - a.score || b.i - a.i)
    .slice(0, IN_PROMPT - RECENT)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.m);
  return [...scored, ...recent];
}

/** Characters who can form memories now: present, not the one you play. */
export function rememberers(chat: Chat, characters: Record<ID, Character>): Character[] {
  return chat.participants
    .filter((p) => (p.status === "group" || p.status === "scene") && p.characterId !== chat.playerCharacterId && !p.monster)
    .map((p) => characters[p.characterId])
    .filter(Boolean);
}
