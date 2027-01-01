/**
 * Asking someone to come along. What they think of you and what they want for
 * themselves set the number to beat; a roll decides. Near it they are in two
 * minds, and can be talked round in a contest. Turned down, it's no use asking
 * again for a while, unless they come to think better of you.
 */
import type { Chat, ID, World } from "../types";
import { chatTime } from "./calendar";

/** What speaks for it or against it, apart from you: their own plans and duties. */
export const PULLS = {
  "it is just what they want for themselves": 6,
  "they would like to": 3,
  "nothing either way": 0,
  "they would rather not": -3,
  "duty, plans or principles hold them here": -6,
} as const;
export type Pull = keyof typeof PULLS;

/** Missed or made by this little, they can't make up their mind. */
export const CLOSE = 3;
/** Hours before someone who said no will hear of it again, and how much better they must think of you to do so sooner. */
const AGAIN = 8;
const WARMER = 10;

export const inviteDc = (like: number, pull: number): number => Math.max(2, Math.round(12 - like / 5 - pull));
export const answerTo = (total: number, dc: number): "yes" | "close" | "no" => (total >= dc + CLOSE ? "yes" : total >= dc - CLOSE ? "close" : "no");

/** Words that may ask someone to come along. Only then is the model asked. */
export const ASKS_ALONG = /\b(join (?:me|us|my|our|the (?:group|party|company))|(?:come|coming) (?:with|along)|travel(?:ling|ing)? (?:with|together)|accompany|go with (?:me|us)|(?:my|our) companion|team up|stick (?:with (?:me|us)|together))\b/i;

/** Minutes until they will hear of it again; 0 when they may be asked. */
export function refusedFor(chat: Chat, world: World | undefined, id: ID, like: number): number {
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const e = chat.messages[i].swipes[chat.messages[i].activeSwipe]?.events?.filter((x) => (x.type === "invite" && x.targetId === id) || (x.type === "scene" && x.characterId === id && x.change === "join")).pop();
    if (e?.type !== "invite") {
      if (e) return 0;
      continue;
    }
    return e.answer === "no" && like < e.like + WARMER ? Math.max(0, chatTime(chat, world, i + 1) + AGAIN * 60 - chatTime(chat, world)) : 0;
  }
  return 0;
}
