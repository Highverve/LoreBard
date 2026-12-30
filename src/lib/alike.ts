/**
 * Telling people apart. New people, met in play or generated, are held up to
 * those a world has already: the same name or nearly so, the same work in the
 * same place, the same looks as everyone else.
 */
import type { Character, Chat, CrowdMember, ID, Location, World } from "../types";
import { callName } from "./callname";

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^\p{L}\s-]/gu, "").trim();

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** Two given names a reader would mix up: Lucia and Luciana, Corvus and Corvinus. */
export function soundsLike(a: string, b: string): boolean {
  const [x, y] = [plain(a), plain(b)];
  if (!x || !y) return false;
  if (x === y) return true;
  let same = 0;
  while (same < Math.min(x.length, y.length) && x[same] === y[same]) same++;
  return (same >= 3 && distance(x, y) <= 2) || (same >= 4 && same / Math.max(x.length, y.length) >= 0.6);
}

/** The one of `others` this full name would be mixed up with. Families may share a last name. */
export function nameClash(name: string, others: string[]): string | undefined {
  const mine = callName(name);
  const words = plain(name).split(/\s+/);
  return others.find((o) => soundsLike(mine, callName(o)) || (callName(o).length > 3 && words.includes(plain(callName(o)))));
}

/** The world or place whose name this is, or all but: in Terra Memoria, neither "Terra Memoria" nor "Terra Memoriae" is a person. */
export function placeNamed(name: string, world: Pick<World, "name" | "locations">): string | undefined {
  const bare = (s: string) => plain(s).replace(/^(the|a|an)\s+/, "").replace(/\s+/g, " ");
  const mine = bare(name);
  if (!mine) return undefined;
  return [world.name, ...world.locations.map((l) => l.name)].find((n) => bare(n) === mine || (mine.length > 7 && distance(bare(n), mine) <= 2));
}

// ---------------------------------------------------------------------------
// Work, and the labels people without a name go by
// ---------------------------------------------------------------------------

/** Different words for the same work. */
const TRADES = [
  /^(bar-?keep(er)?|bartender|barman|tavern-?keep(er)?|inn-?keep(er)?|publican|tapster|landlord|landlady)$/,
  /^(barmaid|waitress|waiter|server|serving-?(girl|woman|maid|man|boy))$/,
  /^(guard|guardsman|guardswoman|watchman|sentry|sentinel|soldier)$/,
  /^(merchant|trader|vendor|shop-?keep(er)?|seller|peddler|stallkeeper)$/,
  /^(bard|minstrel|musician|singer|lutenist|troubadour)$/,
  /^(blacksmith|smith)$/,
  /^(priest|priestess|cleric)$/,
  /^(sailor|seaman|deckhand)$/,
  /^(baker|bread-?maker)$/,
];
const join = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/\b(bar|tavern|inn|shop|serving|stall) (keep(?:er)?|tender|maid|man|girl|woman|boy)\b/g, "$1$2");
const trade = (word: string) => {
  const w = word.replace(/s$/, "");
  const i = TRADES.findIndex((t) => t.test(w) || t.test(word));
  return i < 0 ? w : `#${i}`;
};

interface Label {
  /** What they are: the main word, or the trade it stands for. */
  head: string;
  /** Everything else said of them: old, tall, in a red cloak. */
  marks: string[];
  /** "another guard" is someone new, whoever is here. */
  other: boolean;
}

function readLabel(label: string): Label {
  const text = join(label).replace(/[^\p{L}\s'-]/gu, " ").trim();
  const other = /^(another|a second|a third|the other|a new|a different)\b/.test(text);
  const [main, ...rest] = text.replace(/^(another|a second|a third|the other|a new|a different|the|a|an)\s+/, "").split(/\s+(?:with|in|at|of|by|from|on|behind|near|wearing)\s+/);
  const words = main.split(/\s+/).filter(Boolean);
  const small = /^(the|a|an|his|her|their|and)$/;
  return { head: trade(words[words.length - 1] ?? ""), marks: [...words.slice(0, -1), ...rest.join(" ").split(/\s+/)].filter((w) => w && !small.test(w)), other };
}

/**
 * Two labels for one person: "the barkeep" and "the grizzled bartender". Not
 * "the tall guard" and "the short guard", nor "another guard".
 */
export function sameLabel(a: string, b: string, genders: [string | undefined, string | undefined] = [undefined, undefined]): boolean {
  const [x, y] = [readLabel(a), readLabel(b)];
  if (x.other || y.other || !x.head || x.head !== y.head) return false;
  if (genders[0] && genders[1] && genders[0] !== genders[1]) return false;
  // One of a crowd told apart from it isn't the crowd.
  if (isGroup(a) !== isGroup(b) && (x.marks.length || y.marks.length)) return false;
  return !x.marks.length || !y.marks.length || x.marks.some((m) => y.marks.includes(m));
}

/** The labels people of this adventure went by as background figures, before they were made characters. */
export function formerLabels(chat: Chat): { label: string; name: string }[] {
  return chat.messages.flatMap((m) => {
    const [, label, name] = (m.role === "system" && m.swipes[m.activeSwipe]?.content.match(/^(.+?) is (.+?)(?:, and is now a saved character of .*|\.)$/)) || [];
    return label && name ? [{ label, name }] : [];
  });
}

/** The nameless one here whom a new name belongs to, going by the work both are said to do: Margit "works as a baker", and a harried bread-maker stands in the kitchen. */
export function goesByName<T extends { name: string; tags?: string[]; details: string[] }>(crowd: T[], name: string, fact: string, gender?: string): T | undefined {
  if (!/^\p{Lu}/u.test(name) || readLabel(name).head.startsWith("#") || isGroup(name)) return undefined;
  const does = new Set(join(fact).split(/[^\p{L}'-]+/u).filter(Boolean).map(trade).filter((t) => t.startsWith("#")));
  const fits = crowd.filter((m) => {
    const theirs = genderIn(m.tags);
    return does.has(readLabel(m.name).head) && !isGroup(m.name) && !m.details.some((d) => /\bnamed? (?:is )?\p{Lu}/u.test(d)) && !(theirs && genderIn([gender ?? ""]) && theirs !== gender);
  });
  return fits.length === 1 ? fits[0] : undefined;
}

/** The gender among the looks kept with a background figure. */
export const genderIn = (tags?: string[]) => tags?.find((t) => t === "man" || t === "woman");

/** A label like "the barkeep" is what this person does. "A guard" is only that for the one who keeps the place. */
export function worksAs(c: Character, label: string): boolean {
  if (!/^(the|a|an)\s/i.test(label)) return false;
  const l = readLabel(label);
  if (l.other || !l.head) return false;
  const definite = /^the\s/i.test(label);
  if (!definite && l.head !== "#0") return false;
  const work = [c.stats.className, ...(c.tags ?? [])].flatMap((t) => join(t).split(/[^\p{L}'-]+/u)).filter(Boolean);
  return work.some((w) => trade(w) === l.head);
}

/** How a text could call a background figure: their labels so far, and a name it learned. */
function labelsOf(m: CrowdMember) {
  const before = m.details.flatMap((d) => d.match(/known before as "(.+)"/)?.[1] ?? []);
  const told = m.details.flatMap((d) => d.match(/\b(?:named|name is|called|goes by)\s+(\p{Lu}[\p{L}'-]+)/u)?.[1] ?? []);
  const names = [...told, ...[m.name, ...before].filter((l) => /^\p{Lu}\S*(\s+\p{Lu}\S*)*$/u.test(l) && !/^(the|a|an)\s/i.test(l) && !isGroup(l)).map(callName)];
  return { names, labels: [m.name, ...before].map(readLabel) };
}

/** "Merchants", "divers in rain gear", "a crew of fishermen": several people, not someone. */
export function isGroup(label: string): boolean {
  const main = join(label).replace(/[^\p{L}\s'-]/gu, " ").trim().split(/\s+(?:with|in|at|of|by|from|on|behind|near|wearing)\s+/)[0];
  const last = main.split(/\s+/).pop() ?? "";
  return /^(crowd|group|crew|gang|band|pair|couple|trio|family|folk|people|children|men|women|patrol|squad|audience|staff)$/.test(last) || /(men|women|folk|people|[^siu]s)$/.test(last) && !/(woman|as)$/.test(last);
}

/** "An approaching person", "a hooded figure", "someone": nobody can tell yet who or what they are. */
export function isDim(label: string): boolean {
  if (isGroup(label)) return false;
  const main = join(label).replace(/[^\p{L}\s'-]/gu, " ").trim().split(/\s+(?:with|in|at|of|by|from|on|behind|near|wearing)\s+/)[0];
  return /^(person|figure|stranger|someone|somebody|newcomer|visitor|silhouette|shape|shadow|voice|individual|arrival|passer-?by|presence)$/.test(main.split(/\s+/).pop() ?? "");
}

/**
 * The words without the names of those only talked about: "Margit asks if there
 * is cider" is said to somebody else. Names outside of speech stay, and so does
 * "Margit, is there cider?".
 */
export function withoutTalkOf(text: string, names: string[]): string {
  const all = names.map((n) => n.trim().replace(/^(the|an?)\s+/i, "").replace(/[^\p{L}\p{N} ]/gu, ".")).filter((n) => n.length > 2);
  if (!all.length) return text;
  const who = `(?:the\\s+)?(?:${all.sort((a, b) => b.length - a.length).join("|")})(?!\\p{L})`;
  const does = "(?:asks?|asked|says?|said|told|tells|needs?|needed|wants?|wanted|sent|sends|seems|thinks|knows|gave|gives|promised|mentioned|(?:is|was|has|had|will|would)(?!\\s+(?:you|there|it|this|that)\\b))";
  const only = new RegExp(`(?<!\\p{L})(?:(?:for|from|about|of|with)\\s+${who}|${who}['’]s|${who}(?=\\s+${does}(?!\\p{L})))`, "giu");
  return text.replace(/"[^"]*"|“[^”]*”|«[^»]*»/g, (speech) => speech.replace(only, " "));
}

/** Which of these background figures a text speaks of: by name, or by what they are when that fits only one. */
export function calledOut(text: string, crowd: CrowdMember[]): CrowdMember[] {
  // Called just what they're called here: that's who it is, and those words don't also mean "the vendors" beside them.
  let left = join(text);
  const plainly = [...crowd]
    .map((m) => ({ m, label: join(m.name).replace(/^(the|a|an)\s+/, "").trim() }))
    .sort((a, b) => b.label.length - a.label.length)
    .filter(({ label }) => {
      if (label.length < 3) return false;
      const found = new RegExp(`(?<!\\p{L})${label.replace(/[^\p{L}\p{N} ]/gu, ".")}(?!\\p{L})`, "gu");
      if (!found.test(left)) return false;
      left = left.replace(found, " ");
      return true;
    })
    .map(({ m }) => m);
  crowd = crowd.filter((m) => !plainly.includes(m));
  const words = left.match(/[\p{L}'-]+/gu)?.map((w) => w.replace(/'s$/, "")) ?? [];
  const has = new Set(words);
  const trades = new Set(words.map(trade));
  const byName = crowd.filter((m) => labelsOf(m).names.some((n) => has.has(n.toLowerCase())));
  const byWork = crowd.filter((m) => !byName.includes(m) && labelsOf(m).labels.some((l) => l.head && trades.has(l.head)));
  const lone = byWork.filter((m) => {
    const heads = labelsOf(m).labels.map((l) => l.head);
    const rivals = [...byName, ...byWork].filter((x) => x !== m && labelsOf(x).labels.some((l) => heads.includes(l.head)));
    // Two guards here: "the tall guard" is one of them, "the guard" could be either.
    return !rivals.length || labelsOf(m).labels.some((l) => l.marks.some((w) => has.has(w)));
  });
  return [...plainly, ...byName, ...lone];
}

/**
 * How many of the player's own messages had to do with a background figure:
 * they spoke of them, or carried on a talk with them, naming nobody else. What
 * the story says of them on its own counts for nothing. Read from the chat, so
 * undoing a message undoes it here too.
 */
export function timesMet(chat: Chat, member: CrowdMember, people: string[] = []): number {
  const others = (chat.crowd ?? []).filter((m) => m.locationId === member.locationId);
  const words = (m: Chat["messages"][number]) => m.swipes[m.activeSwipe];
  // They may have come into the story with the message that first spoke of them. Under their own label if there is
  // one: the divers at the docks are not the diver met in a tavern long before.
  const came = (fits: (name: string) => boolean) => chat.messages.map((m) => !!words(m)?.events?.some((e) => e.type === "crowd" && e.change === "add" && fits(e.name))).lastIndexOf(true);
  const own = came((n) => [member.name, ...member.details.flatMap((d) => d.match(/known before as "(.+)"/)?.[1] ?? [])].some((l) => plain(l) === plain(n)));
  const added = own >= 0 ? own : came((n) => labelsOf(member).labels.some((l) => l.head === readLabel(n).head));
  const from = added >= 0 ? added : chat.messages.findIndex((m) => m.createdAt >= member.createdAt);
  if (from < 0) return 0;
  const told = chat.messages.slice(from).filter((m) => m.role !== "system");
  // Whether they spoke since the player's message before this one.
  let spoke = false;
  let times = 0;
  for (const [i, m] of told.entries()) {
    if (m.role === "user") {
      const text = words(m)?.content ?? "";
      const spoken = calledOut(text, others);
      const named = people.some((n) => new RegExp(`(?<![\\p{L}])${callName(n).replace(/[^\p{L}\p{N} ]/gu, ".")}(?![\\p{L}])`, "iu").test(text));
      if (spoken.includes(member) || (spoke && !spoken.length && !named && (told[i - 1]?.crowdId === member.id || told[i + 1]?.crowdId === member.id))) times++;
      spoke = false;
    } else if (m.crowdId === member.id) spoke = true;
  }
  return times;
}

/** Whether a place, the one around it or one inside it is among someone's haunts. */
export function livesAt(c: Character, places: Location[], at?: ID): boolean {
  if (!at) return false;
  const around = places.find((l) => l.id === at)?.parentId;
  return !!c.homes?.some((h) => h.locationIds?.some((id) => id === at || id === around));
}

// ---------------------------------------------------------------------------
// Telling the model whom not to write again
// ---------------------------------------------------------------------------

const DULL = new Set("about after again against always another around because before behind being between could every though through under where which while whose their there these those would other wears wearing dressed carries keeps years standing stands appears seems makes speaks moves woman women person people young adult human eyes hands with that have from this they them into over like when what your than then only been more most such very both each near here down".split(" "));

/** Words that keep coming back in how a world's people look ("weathered", "silver-streaked"), most used first. */
export function wornLooks(cast: Character[], world = "", most = 10): string[] {
  if (cast.length < 4) return [];
  const own = new Set((world.toLowerCase().match(/[\p{L}-]{4,}/gu) ?? []));
  const names = new Set(cast.flatMap((c) => plain(c.name).split(/\s+/)));
  const count = new Map<string, number>();
  for (const c of cast) for (const w of new Set(c.description.toLowerCase().match(/[\p{L}]+(?:-[\p{L}]+)*/gu) ?? [])) if (w.length > 4 && !DULL.has(w) && !own.has(w) && !names.has(w)) count.set(w, (count.get(w) ?? 0) + 1);
  const least = Math.max(3, Math.ceil(cast.length * 0.2));
  return [...count].filter(([, n]) => n >= least).sort((a, b) => b[1] - a[1]).slice(0, most).map(([w]) => w);
}

/** Who a world has already, for whoever writes someone new. Those around the place come first. */
export function castNotes(cast: Character[], places: Location[], at?: ID, world = ""): string {
  if (!cast.length) return "";
  const near = [...cast].sort((a, b) => Number(livesAt(b, places, at)) - Number(livesAt(a, places, at))).slice(0, 14);
  const place = (c: Character) => places.find((l) => c.homes?.some((h) => h.locationIds?.includes(l.id)))?.name;
  // The world's own words (its bells, its marshes) aren't worn out, they're what it is about.
  const looks = wornLooks(cast, `${world} ${places.map((l) => l.name).join(" ")}`);
  return (
    `Already in this world; someone new must be told apart from each of them at once, by a name that neither looks nor sounds like theirs, by other work, and by other looks:\n${near.map((c) => `- ${c.name}, ${c.stats.className}${place(c) ? ` (${place(c)})` : ""}`).join("\n")}` +
    (looks.length ? `\nWorn out by now in how people here look, so find something else: ${looks.join(", ")}.` : "")
  );
}
