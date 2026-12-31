import type { Character, ID } from "../types";
import { useStore } from "../store";
import { inPlay } from "../lib/rules";
import { asSeen } from "../lib/strangers";

/** The same, with those you don't know yet by what they look like. */
export function useChatCharacters(chatId?: ID): Record<ID, Character> {
  const chat = useStore((s) => (chatId ? s.chats[chatId] : undefined));
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  return asSeen(chat, useRealCharacters(chatId), world);
}

/** Saved characters plus the chat's monsters, under its world's rules (the same object until any of it changes). */
export function useRealCharacters(chatId?: ID): Record<ID, Character> {
  const chat = useStore((s) => (chatId ? s.chats[chatId] : undefined));
  const characters = useStore((s) => s.characters);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  return inPlay(chat, characters, world);
}
