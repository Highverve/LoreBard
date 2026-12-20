import type { Character, ID } from "../types";
import { useStore } from "../store";
import { withMonsters } from "../lib/monsters";

/** Saved characters plus the chat's monsters (the same object until either changes). */
export function useChatCharacters(chatId?: ID): Record<ID, Character> {
  const chat = useStore((s) => (chatId ? s.chats[chatId] : undefined));
  const characters = useStore((s) => s.characters);
  return withMonsters(chat, characters);
}
