/**
 * Restricted places: which are closed to the group right now, and what stands
 * between them and somewhere they want to go. A place may be closed from the
 * start, and the story closes and opens them (kept as events, so it replays).
 */
import type { Chat, ID, Location, World } from "../types";
import { lineage } from "./map";
import { chatPlaces } from "./scene";

/** The places closed to the group, after the messages up to `upto`. */
export function closedNow(chat: Chat, world: World | undefined, upto = chat.messages.length): Set<ID> {
  const closed = new Set(chatPlaces(chat, world).filter((l) => l.restricted).map((l) => l.id));
  for (const m of chat.messages.slice(0, upto))
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) if (e.type === "access") e.open ? closed.delete(e.placeId) : closed.add(e.placeId);
  return closed;
}

/** What keeps the group out of a place: itself, or the outermost closed place around it that they aren't in already. */
export function barredBy(chat: Chat, world: World | undefined, toId: ID | undefined): Location | undefined {
  const closed = closedNow(chat, world);
  if (!closed.size) return undefined;
  const places = chatPlaces(chat, world);
  const within = new Set(lineage(places, chat.currentLocationId).map((l) => l.id));
  return lineage(places, toId).filter((l) => closed.has(l.id) && !within.has(l.id)).pop();
}

/** Places a word about coming and going could be about from here: this one, those around it, inside it and beside it. */
export function placesAbout(chat: Chat, world: World | undefined): Location[] {
  const places = chatPlaces(chat, world);
  const chain = lineage(places, chat.currentLocationId);
  const here = chain[0];
  if (!here) return [];
  const up = new Set(chain.map((l) => l.id));
  return places.filter((l) => !l.between && (up.has(l.id) || l.parentId === here.id || (l.parentId && up.has(l.parentId))));
}

/** Words that may close or open a place. */
export const ABOUT_ACCESS =
  /\b(off[- ]limits|forbid\w*|forbade|prohibit\w*|restricted|permission|permit\w*|authori[sz]\w*|access|(?:not|n't|never|no longer) (?:be )?(?:allowed|let|welcome)|(?:no one|nobody|none) (?:is|may|can|goes|gets|enters|passes|will|sets)|allow\w*|(?:stay|keep) (?:out|away)|clos(?:e|es|ed|ing)|seal(?:s|ed|ing)?|bar(?:s|red)|lock(?:s|ed|ing)?|unlock\w*|(?:may|can|free to) (?:enter|pass|go|come|use)|let(?:s|ting)? (?:you|them|him|her|\p{Lu}\S+) (?:in|into|through|pass|inside|down|up|by)|step(?:s|ped)? aside|wav(?:es?|ed|ing) (?:you|them|him|her|\p{Lu}\S+) (?:in|through|on|past)|grant\w*)\b/iu;
