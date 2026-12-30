// Who gets a word in after the player's message, when only so many may answer.

import type { Character, Chat, ID } from "../types";
import { calledOut, withoutTalkOf } from "./alike";
import { callName } from "./callname";
import { isPresent } from "./scene";

export type SpeakerRef = { kind: "character"; id: ID } | { kind: "narrator" } | { kind: "crowd"; id: ID };

export const sameRef = (a: SpeakerRef, b: SpeakerRef) => a.kind === b.kind && ("id" in a ? a.id : "") === ("id" in b ? b.id : "");

/** Those the player's words just before `from` name or turns to. They always get to answer. */
export function calledOn(chat: Chat, characters: Record<ID, Character>, crowd: NonNullable<Chat["crowd"]>, from: number): SpeakerRef[] {
  // Their message and what the game log says of it. None, when they only let the story go on.
  let at = from;
  while (at > 0 && chat.messages[at - 1].role === "system") at--;
  if (at > 0 && chat.messages[at - 1].role === "user") at--;
  const whole = chat.messages.slice(at, from).map((m) => m.swipes[m.activeSwipe]?.content ?? "").join("\n").toLowerCase();
  const text = withoutTalkOf(whole, [...crowd.map((m) => m.name), ...chat.participants.map((p) => callName(characters[p.characterId]?.name ?? ""))]);
  if (!text) return [];
  const words = new Set(text.match(/[\p{L}\p{N}'’-]+/gu)?.map((w) => w.replace(/['’]s$/, "")) ?? []);
  const named = chat.participants
    .filter((p) => isPresent(p) && p.characterId !== chat.playerCharacterId)
    .filter((p) => {
      const name = callName(characters[p.characterId]?.name ?? "").toLowerCase();
      return !!name && (name.includes(" ") ? text.includes(name) : words.has(name));
    });
  return [...calledOut(text, crowd).map((m): SpeakerRef => ({ kind: "crowd", id: m.id })), ...named.map((p): SpeakerRef => ({ kind: "character", id: p.characterId }))];
}

/** How far back it counts who spoke, in messages. */
const LATELY = 30;

/**
 * The ones who answer when there is room for only so many: whoever was called on,
 * then those who have gone longest without a word. They keep the order they came in.
 */
export function inTurn(chat: Chat, refs: SpeakerRef[], called: SpeakerRef[], room: number): SpeakerRef[] {
  if (refs.length <= room) return refs;
  const by = (r: SpeakerRef, m: Chat["messages"][number]) => (r.kind === "crowd" ? m.crowdId === r.id : r.kind === "character" ? m.role === "character" && !m.crowdId && m.characterId === r.id : m.role === "narrator");
  const recent = chat.messages.slice(-LATELY);
  // Which round they last spoke in, not who came first in it: that would always favor the same one.
  const round = (r: SpeakerRef) => {
    const at = recent.map((m) => by(r, m)).lastIndexOf(true);
    return at < 0 ? -1 : recent.slice(0, at).filter((m) => m.role === "user").length;
  };
  const must = refs.filter((r) => called.some((c) => sameRef(c, r)));
  const rest = refs
    .filter((r) => !must.includes(r))
    .map((r) => ({ r, at: round(r), often: recent.filter((m) => by(r, m)).length }))
    .sort((a, b) => a.at - b.at || a.often - b.often)
    .slice(0, Math.max(0, room - must.length))
    .map(({ r }) => r);
  return refs.filter((r) => must.includes(r) || rest.includes(r));
}

/** How many have spoken since a point in the story, the narrator too. */
export const toldSince = (chat: Chat, from: number) => chat.messages.slice(from).filter((m) => m.role === "character" || m.role === "narrator").length;
