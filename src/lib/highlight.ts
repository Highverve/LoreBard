/**
 * Names picked out in the story's text: people in their own color, items in
 * their rarity's, places in one of their own. Only names the game knows, so
 * nothing the model writes can color itself.
 */
import { veilOf } from "./unknown";
import type { CatalogItem, Character, Chat, ID, World } from "../types";
import { callName } from "./callname";
import { isPresent, chatPlaces } from "./scene";
import { deriveStates } from "./mechanics";

export interface Mark {
  color: string;
  kind: "person" | "item" | "place";
}
export interface Marks {
  /** Finds any of the names; undefined when there are none. */
  find?: RegExp;
  of: (word: string, before: string) => Mark | undefined;
}

export const NO_MARKS: Marks = { of: () => undefined };

/** First names that are everyday words too: not colored where a sentence starts with them. */
const WORDS = new Set(["will", "may", "hope", "grace", "faith", "dawn", "mark", "art", "bill", "rose", "hunter", "joy", "ash", "sage", "raven", "wren", "ivy", "pearl", "ruby", "scout", "reed", "rue", "ember", "storm", "star", "sky", "june", "april", "summer", "winter", "autumn"]);
const RARITY: Record<string, string> = { common: "#d6d3d1", uncommon: "#86efac", rare: "#7dd3fc", epic: "#c4b5fd", legendary: "#fdba74" };
const PLACE = "#a7d8c0";
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `past`: for looking back, so also what people had and gave away, and creatures no longer here. */
export function marksFor(chat: Chat, characters: Record<ID, Character>, world: World | undefined, catalog: CatalogItem[], past = false): Marks {
  const by = new Map<string, Mark>();
  const add = (name: string, mark: Mark) => {
    const n = name.trim();
    if (n.length >= 3 && !by.has(n)) by.set(n, mark);
  };
  for (const p of chat.participants) {
    const c = characters[p.characterId];
    if (!c || (p.monster && !past && !isPresent(p))) continue;
    add(c.name, { color: c.color, kind: "person" });
    if (!p.monster) add(callName(c.name), { color: c.color, kind: "person" });
  }
  // A figure of the crowd with a name of its own ("Mara"), not a label ("the serving woman").
  for (const m of chat.crowd ?? []) if (/^\p{Lu}[\p{L}'-]+( \p{Lu}[\p{L}'-]+)*$/u.test(m.name)) add(m.name, { color: "#b8b0c2", kind: "person" });
  for (const l of chatPlaces(chat, world)) add(l.name.replace(/^the\s+/i, ""), { color: PLACE, kind: "place" });
  // What people here carry, and the world's own things. One plain word ("dagger") would color half the page.
  const states = deriveStates(chat, characters);
  // (What nobody knows goes by its plain name.)
  const veil = veilOf(chat, characters, world);
  const carried: { name: string; rarity?: string }[] = chat.participants.filter((p) => past || isPresent(p)).flatMap((p) => (states[p.characterId]?.inventory ?? []).map((i) => veil.item(i)));
  if (past)
    for (const m of chat.messages)
      for (const e of m.swipes[m.activeSwipe]?.events ?? []) if (e.type === "item") carried.push({ name: veil.hide(e.itemName), rarity: e.item?.rarity });
  for (const i of past ? [...catalog, ...carried] : [...carried, ...catalog]) if (/\s/.test(i.name.trim())) add(i.name, { color: RARITY[i.rarity ?? "common"] ?? RARITY.common, kind: "item" });
  if (!by.size) return NO_MARKS;
  const names = [...by.keys()].sort((a, b) => b.length - a.length);
  const loose = new Map([...by].filter(([, m]) => m.kind === "item").map(([n, m]) => [n.toLowerCase(), m]));
  return {
    find: new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "giu"),
    of: (word, before) => {
      const exact = by.get(word);
      if (!exact) return loose.get(word.toLowerCase());
      if (WORDS.has(word.toLowerCase()) && /(^|[.!?…"“*\n]\s*)$/.test(before)) return undefined;
      return exact;
    },
  };
}
