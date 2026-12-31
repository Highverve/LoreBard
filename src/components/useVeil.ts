import type { ID } from "../types";
import { useStore } from "../store";
import { CLEAR, veilOf, type Veil } from "../lib/unknown";
import { useRealCharacters } from "./useChatCharacters";

/** What the group doesn't know yet in an adventure: names and items as they may be shown. */
export function useVeil(chatId?: ID): Veil {
  const characters = useRealCharacters(chatId);
  const chat = useStore((s) => (chatId ? s.chats[chatId] : undefined));
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  return chat ? veilOf(chat, characters, world) : CLEAR;
}
