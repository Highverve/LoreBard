/**
 * What's kept of an adventure that isn't loaded: enough to list it in the left
 * panel, show its pictures in the Gallery and know which pictures it needs.
 * Its messages, memories and scene stay in its file until it's opened.
 */
import type { Chat, ID, Location } from "../types";
import { activeText } from "./prompt";
import { chatTime } from "./calendar";

/** The part the left panel lists. */
export interface ChatHead {
  id: ID;
  title: string;
  worldId?: ID;
  forkOf?: ID;
  playerCharacterId?: ID;
  /** Whose portrait stands for it: the player's character, else the first in it. */
  leadId?: ID;
  updatedAt: number;
  /** The start of the last message. */
  last?: string;
  /** Where it stands. */
  placeId?: ID;
  /** The places found in it, by the id above or as what that is inside of. */
  places?: Location[];
  startTime?: number;
  /** Time gone by since the start, in minutes. */
  minutes: number;
}

/** A "Picture this moment" picture in an adventure. */
export interface ScenePicture {
  chatId: ID;
  messageId: ID;
  swipe: number;
  image: string;
  label: string;
  createdAt: number;
}

/** A painted place found while playing. */
export interface FoundPicture {
  chatId: ID;
  id: ID;
  name: string;
  image: string;
  backdrop?: string;
}

export interface ChatInfo extends ChatHead {
  /** Every stored picture or sound it mentions, so none is deleted while it needs it. */
  refs: string[];
  scenes: ScenePicture[];
  found: FoundPicture[];
  /** Catalog items its characters started with (their icons follow the catalog's). */
  carries: ID[];
}

const heads = new WeakMap<Chat, ChatHead>();
export function headOf(chat: Chat): ChatHead {
  let h = heads.get(chat);
  if (!h) {
    const last = chat.messages[chat.messages.length - 1];
    h = {
      id: chat.id,
      title: chat.title,
      worldId: chat.worldId,
      forkOf: chat.forkOf,
      playerCharacterId: chat.playerCharacterId,
      leadId: chat.playerCharacterId ?? chat.participants[0]?.characterId,
      updatedAt: chat.updatedAt,
      placeId: chat.currentLocationId,
      places: chat.places,
      startTime: chat.startTime,
      minutes: chatTime({ ...chat, startTime: 0 }, undefined),
      last: last && activeText(last).replace(/\*/g, "").slice(0, 100),
    };
    heads.set(chat, h);
  }
  return h;
}

const firstWords = (text: string) => {
  const plain = text.replace(/[*"“”]/g, "").replace(/\s+/g, " ").trim();
  return plain.length > 70 ? `${plain.slice(0, 70).replace(/\s\S*$/, "")}…` : plain || "A moment";
};

export const scenesOf = (chat: Chat): ScenePicture[] =>
  chat.messages.flatMap((m) =>
    m.swipes.flatMap((s, swipe) => (s.image ? [{ chatId: chat.id, messageId: m.id, swipe, image: s.image, label: firstWords(s.content), createdAt: s.createdAt }] : [])),
  );

export const foundOf = (chat: Chat): FoundPicture[] =>
  (chat.places ?? []).flatMap((l) => (l.image ? [{ chatId: chat.id, id: l.id, name: l.name, image: l.image, backdrop: l.backdrop }] : []));

export const infoOf = (chat: Chat): ChatInfo => ({
  ...headOf(chat),
  refs: [...new Set(JSON.stringify(chat).match(/\b(?:img|snd):[\w-]+/g) ?? [])],
  scenes: scenesOf(chat),
  found: foundOf(chat),
  carries: [...new Set(chat.participants.flatMap((p) => p.state.inventory.flatMap((i) => (i.catalogId ? [i.catalogId] : []))))],
});
