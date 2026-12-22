/**
 * How a world's people are named. Each kind of name has a sound ("Slavic,
 * -ov and -ava endings"), a structure (title + first + last…), a weight, and
 * may belong to some places or some people only. The app picks the kind for
 * each new person and puts the name together; the model only writes the parts,
 * so the structure always holds.
 */
import type { ID, Location, NamePart, NamePartKind, NameType, PersonName, Settings, World } from "../types";
import { newId } from "./defaults";
import { completeJSON } from "./llm";
import { loreOf } from "./lore";
import { lineage, placesOn } from "./map";
import { feelLine } from "./worldgen";

const str = { type: "string" } as const;

/** The pillboxes a structure is built from. `field` is what the model fills in; the others the app writes itself. */
export const PARTS: Record<NamePartKind, { label: string; field?: string; ask?: string; note?: string }> = {
  title: { label: "Title", field: "honorific", ask: 'the title before the name, fitting their gender and station ("King", "Dame")', note: "Titles to pick from, with commas" },
  first: { label: "First name", field: "firstName", ask: "their given name alone, fitting their gender", note: "Anything special about it" },
  middle: { label: "Middle name", field: "middleName", ask: "one middle name", note: "What it is: the father's name, a saint…" },
  last: { label: "Last name", field: "lastName", ask: "the family name alone", note: "What it is: a clan, a trade…" },
  byname: { label: "Byname", field: "byname", ask: 'a name earned or given, 1-2 words, without "the" ("Grey", "Twice-Drowned")', note: "What it's given for" },
  place: { label: "Place", field: "homePlace", ask: 'the small place they are known by, 1-3 words, without "the" ("Water Mill", "Salt Stair")', note: "What sort of place: an old wooden building, a star station…" },
  number: { label: "Number", field: "number", ask: "the number, in the form asked for", note: "II-VII" },
  word: { label: "Words", note: "of the" },
};
export const PART_KINDS = Object.keys(PARTS) as NamePartKind[];

type Shape = [NamePartKind, string?][];
/** Ready-made structures, also what the model picks from. */
export const STRUCTURES: { label: string; parts: Shape }[] = [
  { label: "First Last", parts: [["first"], ["last"]] },
  { label: "First", parts: [["first"]] },
  { label: "First Middle Last", parts: [["first"], ["middle"], ["last"]] },
  { label: "Last First", parts: [["last"], ["first"]] },
  { label: "Title First Last", parts: [["title"], ["first"], ["last"]] },
  { label: "Title First Last Number", parts: [["title"], ["first"], ["last"], ["number"]] },
  { label: "First of the Place", parts: [["first"], ["word", "of the"], ["place"]] },
  { label: "First the Byname", parts: [["first"], ["word", "the"], ["byname"]] },
  { label: "First Last of the Place", parts: [["first"], ["last"], ["word", "of the"], ["place"]] },
];
export const structureOf = (label: string): NamePart[] => (STRUCTURES.find((s) => s.label === label) ?? STRUCTURES[0]).parts.map(([kind, text]) => ({ id: newId(), kind, ...(text && { text }) }));

export const blankNameType = (patch: Partial<NameType> = {}): NameType => ({ id: newId(), name: "New names", style: "", parts: structureOf("First Last"), weight: 5, ...patch });

export const WEIGHTS = [
  { label: "Very common", weight: 10 },
  { label: "Common", weight: 6 },
  { label: "Uncommon", weight: 3 },
  { label: "Rare", weight: 1 },
];

/** The entries of a comma list: words or titles to pick from. */
export const listOf = (text?: string) => (text ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

const ROMAN: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
const toRoman = (n: number) => ROMAN.reduce((out, [v, r]) => { while (n >= v) { out += r; n -= v; } return out; }, "");
const fromRoman = (s: string) => { for (let n = 1; n < 4000; n++) if (toRoman(n) === s) return n; return undefined; };

/** Ways to write a number the app knows by itself, for the editor. */
export const NUMBER_FORMATS = ["II-VII", "1-99", "#.###", "@#-@#"];
/**
 * A number from its format: a range ("II-VII", "1-99"), or a pattern with #
 * for a digit and @ for a letter ("#.###", "MK-##"); several with commas, one
 * is picked. Undefined when it's a description, which the model follows.
 */
export function rollNumber(format?: string): string | undefined {
  const forms = listOf(format?.trim() || "II-VII");
  const made = forms.map((f) => {
    const roman = f.match(/^([IVXLCDM]+)\s*(?:-|–|to)\s*([IVXLCDM]+)$/);
    const plain = f.match(/^(\d+)\s*(?:-|–|to)\s*(\d+)$/);
    const [lo, hi] = roman ? [fromRoman(roman[1]), fromRoman(roman[2])] : plain ? [Number(plain[1]), Number(plain[2])] : [];
    if (lo !== undefined && hi !== undefined && hi >= lo) {
      // Of a long line of kings, the early ones are more often met.
      const n = lo + Math.floor((roman ? Math.random() ** 1.6 : Math.random()) * (hi - lo + 1));
      return roman ? toRoman(n) : String(n);
    }
    if (/^(\d[\d.]*|[IVXLCDM]+)$/.test(f)) return f;
    if (/[#@]/.test(f) && !/[a-z]{3,}/.test(f)) return f.replace(/#/g, () => String(Math.floor(Math.random() * 10))).replace(/@/g, () => pick([..."ABCDEFGHJKLMNPQRSTUVWXYZ"]));
    return undefined;
  });
  return made.length && made.every((m) => m !== undefined) ? pick(made as string[]) : undefined;
}

/** What the model fills in for a part; undefined for the ones the app writes. */
const fieldOf = (p: NamePart) => (p.kind === "number" && rollNumber(p.text) !== undefined ? undefined : PARTS[p.kind].field);
/** Something in it that makes a name, not only words between. */
export const isUsable = (t: NameType) => t.parts.some((p) => p.kind !== "word" && (p.kind !== "number" || !!p.text?.trim()));

/** "title + first name + last name", with its words and notes, for a prompt where the model writes the whole name. */
export const structureLine = (t: NameType) =>
  t.parts
    .map((p) => {
      if (p.kind === "word") return listOf(p.text).map((w) => `"${w}"`).join(" or ");
      if (p.kind === "number") return `number (like ${rollNumber(p.text) ?? p.text})`;
      const note = p.text?.trim();
      return `${PARTS[p.kind].label.toLowerCase()}${note ? ` (${p.kind === "title" ? "one of" : "always"}: ${note})` : ""}`;
    })
    .filter(Boolean)
    .join(" + ");

const placed = (t: NameType, places: Location[]) => (t.placeIds ?? []).filter((id) => places.some((l) => l.id === id));

/**
 * The kinds of names used in a place. One that belongs to the place, or to
 * somewhere it's inside, takes over from the world's own kinds there, unless
 * it's set to mix with them. No place = the world's own kinds.
 */
export function namesAt(types: NameType[] | undefined, places: Location[], here?: ID): NameType[] {
  const usable = (types ?? []).filter((t) => t.weight > 0 && isUsable(t));
  const wide = usable.filter((t) => !placed(t, places).length);
  if (!here) return wide.length ? wide : usable;
  const up = new Set(lineage(places, here).map((l) => l.id));
  const local = usable.filter((t) => placed(t, places).some((id) => up.has(id)));
  if (!local.length) return wide;
  return local.every((t) => t.mixes) ? [...local, ...wide] : local;
}

/** Do these two speak of the same people ("nobles and heirs", "a noble court")? */
const alike = (who: string, text: string) => who.toLowerCase().split(/[^\p{L}]+/u).some((w) => w.length > 3 && new RegExp(`(^|[^\\p{L}])${w.replace(/(ies|es|s|y)$/, "")}`, "iu").test(text));

/**
 * The kinds to deal from when certain people are asked for. A kind only some
 * people have comes up more when they're asked for, and not at all when only
 * others are.
 */
export function namesFor(types: NameType[], roles: string[], request: string): NameType[] {
  const asked = (t: NameType) => !!t.who?.trim() && (alike(t.who, roles.join(" ")) || alike(t.who, request));
  const open = types.filter((t) => !t.who?.trim());
  const fits = types.filter(asked);
  // Only nobles were asked for: nobody gets a commoner's name.
  if (fits.length && roles.length && roles.every((r) => fits.some((t) => alike(t.who!, r)))) return fits;
  const pool = roles.length ? [...open, ...fits] : types;
  return (pool.length ? pool : types).map((t) => (asked(t) ? { ...t, weight: t.weight * 4 } : t));
}

/** One of them at random, the heavier ones more often. */
export function dealName(types: NameType[]): NameType | undefined {
  let at = Math.random() * types.reduce((sum, t) => sum + t.weight, 0);
  return types.find((t) => (at -= t.weight) < 0) ?? types[types.length - 1];
}

/** How the model fills in the parts of these kinds of names: the fields, and what each is. */
export function partFields(types: NameType[]) {
  const has = (t: NameType, k: NamePartKind) => t.parts.some((p) => p.kind === k && fieldOf(p));
  const kinds = PART_KINDS.filter((k) => types.some((t) => has(t, k)));
  return {
    properties: Object.fromEntries(kinds.map((k) => [PARTS[k].field!, types.every((t) => has(t, k)) ? { ...str, minLength: 1 } : str])),
    required: kinds.map((k) => PARTS[k].field!),
    guide: kinds.map((k) => `- ${PARTS[k].field}: ${PARTS[k].ask}. "" where their kind of name has none.`).join("\n"),
  };
}

/** The same in brief, to stand beside each person in a list: only named there, a small model follows the world's look instead. */
export function typeBrief(t: NameType): string {
  const notes = t.parts.filter((p) => fieldOf(p) && p.kind !== "title" && p.text?.trim()).map((p) => `${PARTS[p.kind].field} = ${p.kind === "place" ? "the name of a place that is: " : ""}${p.text!.trim()}`);
  const bits = [t.style.trim(), ...notes].filter(Boolean);
  return `${t.name}${bits.length ? ` (${bits.join("; ")})` : ""}`;
}

/** A kind of name, told to the model that writes its parts. Notes are rules of their own, or a strong sound ("whimsical") drowns them out. */
export function typeLine(t: NameType): string {
  const parts = t.parts.filter(fieldOf);
  const notes = parts.filter((p) => p.text?.trim());
  const spoken = parts.filter((p) => ["first", "middle", "last"].includes(p.kind)).map((p) => PARTS[p.kind].field);
  return [
    `- ${t.name}${t.who?.trim() ? `, only for ${t.who.trim()} (make them one)` : ""}. Fill in ${parts.map((p) => PARTS[p.kind].field).join(", ") || "nothing"}.`,
    `  Sound${spoken.length ? ` of ${spoken.join(" and ")}` : ""}: ${t.style.trim() || "fits the world"}.`,
    ...notes.map((p) => (p.kind === "title" ? `  honorific: one of these, exactly: ${p.text!.trim()}.` : p.kind === "place"
          ? `  homePlace: what each is must fit "${p.text!.trim()}", whatever the sound. Give a short proper name for one, 1-3 words, never the words of this note ("Water Mill" for "somewhere with a river"). Each one different.`
          : `  ${PARTS[p.kind].field}: must be this, whatever the sound: ${p.text!.trim()}. Each one different.`)),
  ].join("\n");
}

const clean = (s: unknown) => (typeof s === "string" ? s.trim().replace(/^["']+|["'.,]+$/g, "").replace(/\s+/g, " ") : "");

/** Puts the pieces in a row. A piece that is only a mark (".", "-") joins its neighbours without spaces: "NOVA.2.739". */
const joined = (pieces: string[]) => pieces.reduce((out, x, i) => (i && !/^[-._/:·']+$/.test(x) && !/^[-._/:·']+$/.test(pieces[i - 1]) ? `${out} ${x}` : out + x), "");

/** Puts a name together from the parts the model wrote, keeping them; undefined when its main part is missing. */
export function buildName(t: NameType, written: Record<string, unknown>): PersonName | undefined {
  const get = (k: NamePartKind) => clean(written[PARTS[k].field ?? ""]);
  const out: string[] = [];
  const parts: Partial<PersonName> = {};
  let words: string[] = [];
  for (const p of t.parts) {
    if (p.kind === "word") {
      const w = pick(listOf(p.text));
      if (w) words.push(w);
      continue;
    }
    let text = p.kind === "number" ? (rollNumber(p.text) ?? get("number")) : get(p.kind);
    if (p.kind === "first") {
      if (!text) return undefined;
      // Or puts a number of its own on it, where the kind has one already.
      if (t.parts.some((x) => x.kind === "number")) text = text.replace(/[\s._-]+\d[\d.]*$/, "") || text;
      // Sometimes it writes the whole name here: keep the given name.
      for (const other of [get("last"), get("middle")]) if (other && text.toLowerCase().endsWith(` ${other.toLowerCase()}`)) text = text.slice(0, -other.length - 1).trim();
    }
    if (p.kind === "place" || p.kind === "byname") text = text.replace(/^(of\s+)?(the\s+)?/i, "");
    // "old watchtower overlooking the marsh" → "Old Watchtower".
    if (p.kind === "place") {
      if (text.split(" ").length > 3) text = text.split(/,|\s(?:at|overlooking|near|in|on|by|with|where|beside|outside)\s/i)[0];
      text = text.replace(/(^|\s)(?!of\b|the\b|and\b)\p{Ll}/gu, (m) => m.toUpperCase());
    }
    // "of the" with nothing after it goes too.
    if (text) {
      out.push(...words, text);
      parts[p.kind] = text;
    }
    words = [];
  }
  return out.length ? { ...parts, full: joined([...out, ...words]), typeId: t.id } : undefined;
}

/** The parts of a name the model wrote whole, from the first and last name it says are in it. */
export function partsOf(full: string, first?: string, last?: string): PersonName | undefined {
  const within = (s: unknown) => (clean(s) && ` ${full} `.toLowerCase().includes(` ${clean(s).toLowerCase()} `) ? clean(s) : undefined);
  const f = within(first);
  const l = within(last);
  return f ? { full, first: f, ...(l && l.toLowerCase() !== f.toLowerCase() && { last: l }) } : undefined;
}

/** The kinds of names in a place, for a prompt where the model writes the whole name itself (someone met in play, the player). Empty when the world has none. */
export function nameGuide(types: NameType[] | undefined, places: Location[], here?: ID): string {
  const at = namesAt(types, places, here).sort((a, b) => b.weight - a.weight);
  const total = at.reduce((n, t) => n + t.weight, 0);
  return at
    .slice(0, 6)
    .map((t) => `- ${t.name}${t.who?.trim() ? ` (only ${t.who.trim()})` : ` (about ${Math.max(1, Math.round((t.weight / total) * 10))} in 10 people)`}: ${structureLine(t)}. ${t.style.trim()}`.trim())
    .join("\n");
}

const EVERYWHERE = "the whole world";
const placesFor = (w: World) => {
  const top = placesOn(w.locations, undefined);
  return [...top, ...top.flatMap((l) => placesOn(w.locations, l.id))].slice(0, 40);
};

/** A few names of one kind, to show what it gives. */
export async function sampleNames(settings: Settings, world: World, type: NameType, signal?: AbortSignal, count = 5): Promise<string[]> {
  const f = partFields([type]);
  // Nothing for the model to write: a kind that is only a number, or a number and words.
  if (!f.required.length) return [...new Set(Array.from({ length: count }, () => buildName(type, {})?.full ?? []).flat())];
  const res = await completeJSON<{ names: Record<string, unknown>[] }>({
    profile: settings.chatModel,
    signal,
    schemaName: "sample_names",
    maxTokens: 80 + count * 60,
    temperature: 0.95,
    schema: {
      type: "object",
      properties: { names: { type: "array", minItems: count, maxItems: count, items: { type: "object", properties: { gender: { type: "string", enum: ["female", "male"] }, ...f.properties }, required: ["gender", ...f.required] } } },
      required: ["names"],
    },
    messages: [
      { role: "system", content: `You name people for a roleplay world. Write ${count} different names of the one kind given, about half women and half men, with different first letters.\n${f.guide}` },
      { role: "user", content: `## World: ${world.name}\n${world.description}\n${feelLine(world.feel)}\n\n## The kind of name\n${typeLine(type)}` },
    ],
  });
  return [...new Set((res.names ?? []).flatMap((n) => buildName(type, n)?.full ?? []))];
}

/** New kinds of names for a world (its own aren't included), each with a few samples. */
export async function generateNameTypes({ settings, world, count, idea = "", signal }: { settings: Settings; world: World; count: number; idea?: string; signal?: AbortSignal }): Promise<NameType[]> {
  const places = placesFor(world);
  const have = world.names ?? [];
  const one = count === 1;
  const overall = world.feel?.naming && world.feel.naming !== "Invented" ? world.feel.naming : "";
  const res = await completeJSON<{ kinds: { name: string; place: string; who: string; style: string; structure: string; titles: string; often: string }[] }>({
    profile: settings.chatModel,
    signal,
    schemaName: "name_types",
    maxTokens: 200 + count * 180,
    temperature: 0.85,
    schema: {
      type: "object",
      properties: {
        kinds: {
          type: "array",
          minItems: count,
          maxItems: count,
          items: {
            type: "object",
            properties: {
              name: str,
              place: { type: "string", enum: [...new Set([EVERYWHERE, ...places.map((l) => l.name)])] },
              who: str,
              style: str,
              structure: { type: "string", enum: STRUCTURES.map((s) => s.label) },
              titles: str,
              often: { type: "string", enum: WEIGHTS.map((w) => w.label) },
            },
            required: ["name", "place", "who", "style", "structure", "titles", "often"],
          },
        },
      },
      required: ["kinds"],
    },
    messages: [
      {
        role: "system",
        content: `You decide how the people of a roleplay world are named: ${one ? "one kind of name" : `${count} kinds of names`}, true to its lore and places.
${one || have.length ? "" : `- The first is what most ordinary people have: place "${EVERYWHERE}", who "", often "Very common". The others are set apart from it by who has them (nobles, clergy, outcasts) or where (one land or city with its own ways), and each uses a different structure.\n`}- name: what to call this kind, 1-3 words ("Common folk", "Marsh clans").
- place: where people are named so. Pick a place only when its people are truly different; otherwise "${EVERYWHERE}".
- who: the only people who have such names, in 1-4 words ("nobles and heirs"), or "" for anyone.
- style: one sentence on how they sound: the language they resemble, typical sounds and endings. No example names.${overall ? ` The world's names are ${overall}; keep every kind in that family, each in its own way.` : ""}
- structure: how a full name is built. "Place" is a small place such as a mill; "Byname" is one earned ("the Grey").
- titles: only for a structure with a Title: 3-8 titles of this world, for women and men, with commas. Otherwise "".
- often: how many people have one. Kinds for few people (nobles, clergy) are Rare or Uncommon.`,
      },
      {
        role: "user",
        content: [
          `## World: ${world.name}\n${world.description}\n${feelLine(world.feel)}`,
          loreOf(world) && `## Lore\n${loreOf(world).slice(0, 3500)}`,
          places.length > 0 && `## Places\n${places.map((l) => `- ${l.name}: ${l.description.slice(0, 120)}`).join("\n")}`,
          have.length > 0 && `## Already there (write something different)\n${have.map((t) => `- ${t.name}: ${structureLine(t)}. ${t.style}`).join("\n")}`,
          idea.trim() && `## Asked for\n${idea.trim()}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
  });
  const taken = new Set(have.map((t) => t.name.toLowerCase()));
  const made = (res.kinds ?? []).flatMap((k): NameType[] => {
    const name = clean(k.name);
    if (!name || taken.has(name.toLowerCase())) return [];
    taken.add(name.toLowerCase());
    const at = places.find((l) => l.name === k.place)?.id;
    const who = /^(any|every|all\b|none|n\/a)/i.test(k.who?.trim() ?? "") ? "" : (k.who?.trim() ?? "");
    const parts = structureOf(k.structure).map((p) => (p.kind === "title" && k.titles?.trim() ? { ...p, text: k.titles.trim() } : p));
    return [blankNameType({ name, style: k.style?.trim() ?? "", parts, // Names only some people have are never as common as everyone's.
        weight: Math.min(who ? 3 : 10, WEIGHTS.find((w) => w.label === k.often)?.weight ?? 5), ...(who && { who }), ...(at && { placeIds: [at] }) })];
  });
  // Somebody has to be ordinary: without a kind for anyone, anywhere, everyone would be a noble.
  if (made.length && ![...have, ...made].some((t) => !t.who && !t.placeIds?.length)) made.unshift(blankNameType({ name: "Common folk", style: overall || made[0].style, weight: 10 }));
  await Promise.all(
    made.map(async (t) => {
      // Only for show: a kind without samples works the same.
      t.samples = await sampleNames(settings, world, t, signal).catch(() => []);
    }),
  );
  return made;
}
