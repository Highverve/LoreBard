/**
 * Creatures that talk: aloud, straight into your mind, or only to someone an
 * effect lets understand them. Who can talk with whom is settled here; the
 * model only writes how it sounds.
 */
import type { Character, Chat, Effect, ID, Monster } from "../types";
import type { States } from "./mechanics";
import { isPresent } from "./scene";

export interface Tongue {
  how: "voice" | "mind" | "effect";
  /** Who takes in what it says. Unset: everyone around. */
  hearers?: Character[];
  /** What makes them understand each other. */
  effect?: Effect;
  sheet: Monster;
}

const low = (s: string) => s.trim().toLowerCase();
/** Whether an effect opens the way to creatures of this type. An empty list: all of them. */
export const reaches = (e: Pick<Effect, "speech">, type: string) => !!e.speech && (!e.speech.length || e.speech.some((t) => low(t) === low(type)));

/** How a creature talks here and now. Undefined: it doesn't, or it's no creature. */
export function tongueOf(chat: Chat, characters: Record<ID, Character>, states: States, id: ID): Tongue | undefined {
  const sheet = chat.monsters?.find((m) => m.id === id)?.sheet;
  if (!sheet) return undefined;
  const opens = (who: ID) => states[who]?.effects?.find((a) => reaches(a.effect, sheet.type))?.effect;
  if (sheet.speaks && !sheet.mind) return { how: "voice", sheet };
  // On the creature itself, it gives it words that anyone can follow.
  const own = opens(id);
  if (own) return { how: "voice", effect: own, sheet };
  const here = chat.participants.filter((p) => isPresent(p) && !p.monster && characters[p.characterId]);
  if (sheet.speaks) {
    const you = here.find((p) => p.characterId === chat.playerCharacterId);
    return { how: "mind", sheet, ...(you && { hearers: [characters[you.characterId]] }) };
  }
  const hearers = here.filter((p) => opens(p.characterId)).map((p) => characters[p.characterId]);
  return hearers.length ? { how: "effect", hearers, effect: opens(hearers[0].id), sheet } : undefined;
}

/** Whether they answer in words: people, and creatures that can talk to someone here. `states` is only looked up when it matters. */
export function talks(chat: Chat, characters: Record<ID, Character>, id: ID, states: States | (() => States)): boolean {
  const sheet = chat.monsters?.find((m) => m.id === id)?.sheet;
  return !sheet || sheet.speaks || !!tongueOf(chat, characters, typeof states === "function" ? states() : states, id);
}

const manner = (m: Monster) => (m.talk?.trim() ? ` How it comes across: ${m.talk.trim().replace(/[.\s]+$/, "")}.` : "");
/** What its sheet says of its speech, wherever it is. */
export const speechText = (m: Monster): string =>
  !m.speaks
    ? "It cannot speak: it acts, moves and makes sounds (growls, hisses, shrieks), but never says words. Write only what it does, in *asterisks*."
    : m.mind
      ? `It talks without a sound, straight into a mind.${manner(m)}`
      : `It can talk, in its own way.${manner(m)}`;

const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]);

/** The same, for those who are here now. */
function nowText(t: Tongue): string {
  if (t.how === "voice" && !t.effect) return speechText(t.sheet);
  const who = list((t.hearers ?? []).map((c) => c.name));
  const wits = t.sheet.abilities.int ?? 10;
  const way =
    t.how === "mind"
      ? `It talks without a sound, straight into ${who ? `the mind of ${who}, and nobody else hears any of it` : "the minds of those around"}. Write its words in "double quotes" all the same.`
      : t.how === "voice"
        ? `By ${t.effect!.name} it has words now, and everyone around understands them. Write them in "double quotes".`
        : `By ${t.effect!.name}, ${who} and it understand each other. Write what it means in "double quotes", as ${who} takes it in; to everyone else it only makes the sounds and moves of its kind.`;
  const knows =
    wits <= 8
      ? ` It stays the creature it is. It knows its own ground, what it needs and fears, and who or what passed by; names, money, politics and the plans of people mean nothing to it.${wits <= 4 ? " It thinks in a few plain words at a time." : " It puts things simply."}`
      : " It stays what it is, and knows only what such a being would.";
  return way + manner(t.sheet) + knows;
}

/** The creature as it is to be written now: able to talk, if someone here can understand it. */
export function voiced(c: Character, t: Tongue | undefined): Character {
  if (!t || (t.how === "voice" && !t.effect)) return c;
  const usual = speechText(t.sheet);
  return { ...c, personality: c.personality.includes(usual) ? c.personality.replace(usual, () => nowText(t)) : `${c.personality} ${nowText(t)}` };
}

/** What someone who doesn't understand it gets of a creature's line: all but the words. */
export function unheard(text: string, name: string): string {
  const rest = text.replace(/["“][^"”]*["”]?/g, " ").replace(/\*\s*\*/g, " ").replace(/\s+/g, " ").trim();
  return `${/\p{L}/u.test(rest) ? `${rest} ` : ""}(${name} seems to be telling something, but not in a way you can hear or understand.)`;
}
