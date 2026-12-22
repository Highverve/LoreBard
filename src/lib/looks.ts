/**
 * Makes sure a portrait's words say who is drawn. Left out ("40s, stocky
 * build, scarred face"), the picture model guesses, and draws an old woman as
 * a young man.
 */
export type Gender = "female" | "male" | "nonbinary";

const SAID = /\b(woman|man|male|female|girl|boy|lady|gentleman|person|androgynous)\b/i;

/** Told from how a text speaks of someone; undefined when it doesn't lean clearly one way. */
export function genderOf(text: string): Gender | undefined {
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const she = count(/\b(she|her|hers|herself|woman|girl)\b/gi);
  const he = count(/\b(he|him|his|himself|man|boy)\b/gi);
  if (she > he * 1.5) return "female";
  if (he > she * 1.5) return "male";
  return undefined;
}

/** "stout build, grey hair" → "elderly woman, stout build, grey hair". Words that already say who stay as they are. */
export function withPerson(words: string, gender: Gender | undefined, age?: number): string {
  if (!gender || SAID.test(words)) return words;
  const noun = gender === "female" ? "woman" : gender === "male" ? "man" : "androgynous person";
  const years = age === undefined ? "" : age < 32 ? "young " : age < 58 ? "middle-aged " : "elderly wrinkled ";
  return `${years}${noun}, ${words}`;
}
