/**
 * Coming back to a place. After a short while it's as it was left, and isn't
 * described all over again; at another time of day, other people are about.
 */
import type { Chat, ID, World } from "../types";
import { calendarOf, chatTime } from "./calendar";
import { isNight } from "./climate";

/** Back within this many minutes: nothing has changed. */
export const SHORT_WHILE = 120;

/** When the group came to where it is now, and how long it had been away. Undefined when it hasn't moved. */
export function arrivalOf(chat: Chat, world: World | undefined): { at: number; /** Minutes away; undefined the first time. */ away?: number; /** It was night when they left. */ night?: boolean } | undefined {
  let here: ID | undefined = chat.start?.locationId;
  let at = -1;
  const left = new Map<ID, number>();
  let before: number | undefined;
  chat.messages.forEach((m, i) => {
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) {
      if (e.type !== "move" || e.locationId === here) continue;
      if (here) left.set(here, i);
      here = e.locationId;
      at = i;
      before = left.get(here);
    }
  });
  if (at < 0 || here !== chat.currentLocationId) return undefined;
  if (before === undefined) return { at };
  const then = chatTime(chat, world, before);
  return { at, away: Math.max(0, chatTime(chat, world, at + 1) - then), night: isNight(calendarOf(world), then) };
}

/** Just back after a short while, with nothing said since but the going: how many minutes they were away. */
export function justBack(chat: Chat, world: World | undefined, upto = chat.messages.length): number | undefined {
  const a = arrivalOf(chat, world);
  return a?.away !== undefined && a.away <= SHORT_WHILE && upto - a.at <= 2 ? a.away : undefined;
}
