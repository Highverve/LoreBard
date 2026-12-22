/**
 * A world's lore: a list of titled entries (History, Magic, a faction…), in
 * the order you put them. Prompts read it as one text, each entry under its
 * title as a heading.
 */
import type { LoreEntry, World } from "../types";
import { migrateClimates } from "./curves";
import { newId } from "./defaults";

export const newLore = (title = "", text = ""): LoreEntry => ({ id: newId(), title, text });

/** The entries as one text. Empty ones are left out. */
export const loreText = (entries: LoreEntry[]): string =>
  entries
    .filter((e) => e.text.trim())
    .map((e) => (e.title.trim() ? `## ${e.title.trim()}\n${e.text.trim()}` : e.text.trim()))
    .join("\n\n");

/** A world's lore as one text, for prompts. */
export const loreOf = (w: Pick<World, "lore">): string => loreText(w.lore);

/** A lore text into entries, one per "## Heading"; anything before the first heading gets no title. */
export function parseLore(text: string): LoreEntry[] {
  return text
    .split(/^(?=## )/m)
    .filter((block) => block.trim())
    .map((block) => {
      const m = block.match(/^## +(.*)(?:\r?\n|$)/);
      return m ? newLore(m[1].trim(), block.slice(m[0].length).trim()) : newLore("", block.trim());
    });
}

/** Worlds saved when lore was one text box, or climates were tables of numbers. Written back in the new form the next time the world is saved. */
export function migrateWorld(w: World): World {
  const lore = w.lore as LoreEntry[] | string | undefined;
  return migrateClimates(Array.isArray(lore) ? w : { ...w, lore: parseLore(lore ?? "") });
}
