/**
 * What someone is called for short: their first name, past any title. "King
 * George Stractus IV" is George, not King, or every king would answer at once.
 * Names put together here come with their parts; others are guessed.
 */
const COMMON =
  "king queen prince princess emperor empress lord lady sir dame madam madame master mistress mister mr mrs miss ms count countess duke duchess baron baroness earl marquis viscount viscountess captain commander general sergeant lieutenant colonel marshal admiral brother sister father mother abbot abbess bishop priest priestess doctor dr professor chief chieftain high grand saint st elder magister archmage".split(" ");
let titles = new Set(COMMON);

/** The titles worlds use in their names, beside the common ones ("Boyar", "Great Khan"). */
export function learnTitles(texts: string[]) {
  titles = new Set([...COMMON, ...texts.flatMap((t) => t.toLowerCase().split(/[\s,;/]+/)).filter((w) => w.length > 1 && !/^(of|the|and|or|von|de)$/.test(w))]);
}

/** First names kept with a character ("king george stractus iv" → "George"), so those needn't be guessed. */
let known = new Map<string, string>();
export function learnNames(people: { name: string; named?: { full: string; first?: string } }[]) {
  known = new Map(people.flatMap((c) => (c.named?.first && c.named.full === c.name ? [[c.name.toLowerCase(), c.named.first] as const] : [])));
}

export function callName(name: string): string {
  const kept = known.get(name.trim().toLowerCase());
  // Given in lower case to compare with, given back in lower case.
  if (kept) return name === name.toLowerCase() ? kept.toLowerCase() : kept;
  const words = name.trim().split(/\s+/);
  const at = words.findIndex((w) => !titles.has(w.toLowerCase().replace(/\.$/, "")));
  // Nothing but titles, or a title with "of the…" after it: the first word is all there is.
  return at < 0 || /^(of|the|von|de)$/i.test(words[at]) ? words[0] : words[at];
}
