/**
 * How many people a place has about it. It caps the figures and characters
 * met there at once, so a scene doesn't fill up without end. The group itself
 * isn't counted, nor are creatures.
 */
import type { Chat, ID, Location, Population, World } from "../types";
import { chatPlaces, crowdHere } from "./scene";

export const POPULATIONS: { key: Population; label: string; most: number; about: string }[] = [
  { key: "none", label: "None", most: 0, about: "nobody lives, works or lingers there (a sealed vault, a barren waste)" },
  { key: "sparse", label: "Sparse", most: 2, about: "one or two at most (a cellar, a ruin, a lonely road)" },
  { key: "some", label: "Some", most: 4, about: "a few people (a small shop, a home, a workshop)" },
  { key: "busy", label: "Busy", most: 6, about: "people come and go (a tavern, a street, a hall)" },
  { key: "dense", label: "Dense", most: 9, about: "crowded (a market, a festival, a great station)" },
];
export const isPopulation = (x: unknown): x is Population => POPULATIONS.some((p) => p.key === x);

const GUESSES: [Population, RegExp][] = [
  ["dense", /\b(markets?|bazaar|fairground|festival|harbou?r|docks|port|arena|stadium|station|plaza|metropolis|capital)\b/i],
  ["sparse", /\b(cellar|basement|attic|storage|storeroom|ruins?|caves?|cavern|crypt|tomb|catacombs?|mine|sewers?|forest|woods?|grove|swamp|marsh|desert|wastes?|wilds|mountains?|peak|pass|cliffs?|road|trail|path|bridge|crossing|shrine|vault|closet|corridor|wreck|abandoned|deserted|secluded|remote|lonely)\b/i],
  ["busy", /\b(tavern|inn|bar|pub|streets?|square|city|town|village|district|quarter|temple|cathedral|barracks|academy|school|hospital|court|palace|castle|theat(?:er|re)|guildhall|camp)\b/i],
];

/** How peopled a place is: as set, or guessed from its name, then its description. */
export function populationOf(place: Location | undefined): (typeof POPULATIONS)[number] {
  const guess = (s: string) => GUESSES.find(([, r]) => r.test(s))?.[0];
  const key = place?.population ?? (place && (place.between ? "sparse" : (guess(place.name) ?? guess(place.description)))) ?? "some";
  return POPULATIONS.find((p) => p.key === key)!;
}

/** The place the group is at, how many people it can have, and how many are there. */
export function peopleHere(chat: Chat, world: World | undefined, id: ID | undefined = chat.currentLocationId) {
  const kind = populationOf(chatPlaces(chat, world).find((l) => l.id === id));
  const here = crowdHere(chat).length + chat.participants.filter((p) => p.status === "scene" && !p.monster && p.characterId !== chat.playerCharacterId).length;
  return { kind, here, room: Math.max(0, kind.most - here) };
}
