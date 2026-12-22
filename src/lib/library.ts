/**
 * The image library: pre-made portraits for background figures and icons for
 * items. The DM tags each new crowd figure (gender, age, ancestry, role) and
 * the closest-matching portrait is picked; items find an icon by keyword.
 */
import type { Chat, CrowdMember, LibraryEntry } from "../types";

/** The tag vocabulary the DM picks from when it meets someone new. */
export const LOOKS = {
  gender: ["man", "woman"],
  age: ["young", "adult", "old"],
  ancestry: ["human", "elf", "dwarf", "halfling", "orc"],
  role: [
    "barkeep", "guard", "merchant", "noble", "commoner", "scholar", "priest", "sailor",
    "thief", "soldier", "farmer", "bard", "servant", "hunter", "smith", "mage", "beggar", "noble lady",
  ],
} as const;

/** How each role dresses, so portraits read at a glance. */
const OUTFIT: Record<string, string> = {
  barkeep: "tavern keeper in an apron, rolled sleeves",
  guard: "town guard in a padded gambeson and steel cap",
  merchant: "merchant in a fine wool coat with a coin purse",
  noble: "nobleman in embroidered velvet",
  "noble lady": "noble in an elegant embroidered gown and jewelry",
  commoner: "commoner in plain homespun clothes",
  scholar: "scholar in robes with ink-stained fingers",
  priest: "priest in simple vestments with a holy symbol",
  sailor: "weathered sailor with a knit cap",
  thief: "rogue in a dark hood",
  soldier: "soldier in chainmail and a tabard",
  farmer: "farmer in a straw hat and work clothes",
  bard: "bard in a colorful doublet with a feathered cap",
  servant: "servant in a plain tunic",
  hunter: "hunter in leather and furs",
  smith: "blacksmith in a leather apron, soot on the skin",
  mage: "mage in a hooded robe with arcane embroidery",
  beggar: "beggar in patched rags",
};

export interface PortraitSpec {
  tags: string[];
  label: string;
  prompt: string;
}

// ---------------------------------------------------------------------------
// Appearance: so two "adult human men" don't come out as the same face
// ---------------------------------------------------------------------------

type Ancestry = (typeof LOOKS.ancestry)[number];

/** Natural hair colours for each people; the old ones are for old age. */
const HAIR_COLOR: Record<Ancestry, { young: string[]; old: string[] }> = {
  human: {
    young: ["black", "dark brown", "chestnut brown", "light brown", "auburn", "copper red", "sandy blond", "golden blond", "ash blond"],
    old: ["grey", "white", "salt-and-pepper", "iron grey", "thinning grey"],
  },
  elf: {
    young: ["silver", "white-blond", "pale gold", "honey blond", "raven black", "copper", "ash blond", "dark chestnut"],
    old: ["silver", "white", "moonlight silver"],
  },
  dwarf: {
    young: ["rust red", "copper", "ginger", "chestnut brown", "dark brown", "black", "sandy brown"],
    old: ["grey", "white", "iron grey", "grey-streaked red"],
  },
  halfling: {
    young: ["curly brown", "sandy", "auburn", "chestnut", "dark brown", "light brown", "honey"],
    old: ["grey", "white", "salt-and-pepper"],
  },
  orc: {
    young: ["black", "dark brown", "coarse black", "dark auburn"],
    old: ["grey", "white", "grey-streaked black"],
  },
};

const HAIR_STYLE = {
  man: ["short cropped hair", "shaggy hair", "long hair tied back", "curly hair", "a shaved head", "braided hair", "a top knot", "messy hair", "slicked-back hair", "hair to the shoulders"],
  woman: ["a long braid", "hair in a bun", "loose wavy hair", "short cropped hair", "a high ponytail", "curly hair", "braids wound around the head", "long straight hair", "a messy bun", "hair tucked under a headscarf"],
};

/** Facial hair for men, by people. Dwarf men are always bearded. */
const FACIAL_HAIR: Record<Ancestry, string[]> = {
  human: ["clean-shaven", "stubble", "a full beard", "a short beard", "a thick mustache", "a goatee", "clean-shaven", "sideburns"],
  elf: ["clean-shaven", "clean-shaven", "clean-shaven", "light stubble"],
  dwarf: ["a long braided beard", "a bushy beard", "a forked beard", "a beard with metal rings", "a broad braided beard"],
  halfling: ["clean-shaven", "clean-shaven", "long sideburns", "stubble"],
  orc: ["clean-shaven", "stubble", "a short rough beard", "a braided chin beard"],
};

/** Skin, as a word that goes before the person ("a dark-skinned man"), where the model takes notice of it. */
const SKIN: Record<Ancestry, string[]> = {
  human: ["pale-skinned", "fair-skinned", "freckled", "olive-skinned", "tanned", "light brown-skinned", "brown-skinned", "dark-skinned", "dark-skinned"],
  elf: ["pale-skinned", "fair-skinned", "golden-skinned", "dusky-skinned", "olive-skinned", "brown-skinned"],
  dwarf: ["ruddy", "tanned", "weathered", "brown-skinned", "pale-skinned", "dark-skinned"],
  halfling: ["rosy-cheeked", "fair-skinned", "tanned", "brown-skinned", "freckled", "olive-skinned"],
  orc: ["green-skinned", "grey-green-skinned", "olive-green-skinned", "dark green-skinned", "ashen grey-skinned"],
};

/** How old they look, so "adult" isn't always thirty. */
const AGE: Record<string, string[]> = {
  young: ["young, about twenty", "youthful, in their early twenties", "young, barely grown"],
  adult: ["about thirty", "in their late thirties", "middle-aged, about forty-five", "in their forties, crow's feet"],
  old: ["elderly, deeply wrinkled", "old, in their sixties", "very old, in their eighties, frail", "aged, lined face"],
};

/** Face shapes and features. Ancestry adds its own (pointed ears, tusks) separately. */
const FACE = [
  "an angular face with high cheekbones",
  "a round face",
  "a square jaw",
  "a narrow face and a hooked nose",
  "soft features and dimples",
  "a scar across the cheek",
  "a heavy brow and deep-set eyes",
  "a sharp nose and thin lips",
  "a broad face with ruddy cheeks",
  "a gaunt face with hollow cheeks",
  "a crooked, once-broken nose",
  "wide-set eyes and full lips",
  "a strong chin and a cleft",
  "a weathered, lined face",
  "a long face and a pointed chin",
  "a button nose",
];

const ANCESTRY_FEATURE: Record<Ancestry, string> = {
  human: "",
  elf: "long pointed elven ears, elegant elven features",
  dwarf: "(fantasy dwarf:1.5), (short, stocky and broad-shouldered:1.3), big nose, thick neck, round human ears",
  halfling: "(adult halfling:1.4), grown-up face, small and plump, curly hair",
  orc: "(fantasy orc:1.5), (two small tusks jutting up from the lower jaw:1.4), heavy brow, flat broad nose",
};

/** Expressions, so a crowd of faces doesn't all wear the same blank look. */
const EXPRESSION = [
  "smiling warmly",
  "grinning",
  "laughing",
  "a faint smirk",
  "a calm, neutral look",
  "a stern frown",
  "an angry scowl",
  "looking sad",
  "looking tired",
  "looking worried",
  "a suspicious squint",
  "a curious, raised eyebrow",
  "looking bored",
  "a wary glance",
  "a proud, haughty look",
  "a gentle, kind look",
];

export interface Appearance {
  hair: string;
  facialHair?: string;
  skin: string;
  face: string;
  age: string;
  expression: string;
}

/** A random-looking but repeatable pick: the same seed always gives the same face. */
function picker(seed: number) {
  // Scramble the seed first, so neighbouring seeds don't start with similar picks.
  let s = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  s = Math.imul(s ^ (s >>> 13), 0xc2b2ae35) >>> 0;
  const next = () => {
    // mulberry32
    s = (s + 0x6d2b79f5) >>> 0;
    let x = s;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 4; i++) next();
  return <T,>(list: readonly T[]) => list[Math.floor(next() * list.length)];
}

/** A face for these tags (gender, age, ancestry, role). Pass a seed for a repeatable one; otherwise it's random. */
export function appearance(tags: string[], seed = Math.floor(Math.random() * 2 ** 31)): Appearance {
  const [gender, age, ancestryTag] = tags;
  const ancestry = ((LOOKS.ancestry as readonly string[]).includes(ancestryTag) ? ancestryTag : "human") as Ancestry;
  const pick = picker(seed);
  const colors = HAIR_COLOR[ancestry];
  const color = pick(age === "old" ? colors.old : colors.young);
  const style = pick(gender === "woman" ? HAIR_STYLE.woman : HAIR_STYLE.man);
  // Old men lose some hair now and then.
  const hair = style === "a shaved head" ? "a shaved head" : gender === "man" && age === "old" && pick([0, 0, 0, 1]) ? `balding with ${color} hair at the sides` : `${color} hair, ${style}`;
  const beard = gender === "man" ? pick(age === "young" && ancestry !== "dwarf" ? ["clean-shaven", "clean-shaven", "light stubble"] : FACIAL_HAIR[ancestry]) : undefined;
  const facialHair = beard && beard !== "clean-shaven" ? `${color.replace(/^(curly|coarse|thinning) /, "")} ${beard.replace(/^an? /, "")}` : beard;
  return { hair, facialHair, skin: pick(SKIN[ancestry]), face: pick(FACE), age: pick(AGE[age] ?? AGE.adult), expression: pick(EXPRESSION) };
}

/** A short description of an appearance, for labels and filters. */
export const describeLook = (a: Appearance) => [a.hair.replace(/, .*$/, ""), a.facialHair !== "clean-shaven" ? a.facialHair : undefined, a.expression].filter(Boolean).join(", ");

export function portraitPrompt(tags: string[], look: Appearance = appearance(tags)): string {
  const [gender, , ancestryTag, role] = tags;
  const ancestry = ((LOOKS.ancestry as readonly string[]).includes(ancestryTag) ? ancestryTag : "human") as Ancestry;
  // Face first: the model pays most attention to the start of the prompt. Skin, age and expression are
  // weighted up (ComfyUI's "(words:1.3)"), or the painting style drowns them out.
  return [
    `head and shoulders portrait of a (${look.skin}:1.4) ${ancestry} ${gender}`,
    `(${look.age}:1.2)`,
    ANCESTRY_FEATURE[ancestry],
    `(${look.expression}:1.35)`,
    look.face,
    look.hair,
    look.facialHair,
    OUTFIT[role] ?? role,
    "looking at the viewer, plain dark background, centered face",
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * The starter set: every role in five looks (three human, two of the other peoples), so most figures a
 * story introduces have a near match, and each with its own face, hair and
 * expression (the same every time, so "missing" ones can be found by label).
 * 90 portraits.
 */
export function starterPortraits(): PortraitSpec[] {
  const out: PortraitSpec[] = [];
  const others = ["elf", "dwarf", "halfling", "orc"];
  LOOKS.role.forEach((role, i) => {
    const lady = role === "noble lady";
    const [a, b] = lady ? ["woman", "woman"] : i % 2 ? ["woman", "man"] : ["man", "woman"];
    // Two of the other peoples per role, taking turns so each gets both men and women.
    const g = lady ? "woman" : ["man", "woman"][Math.floor(i / 4) % 2];
    const other = lady ? "woman" : g === "man" ? "woman" : "man";
    const looks: [string, string, string][] = [
      [a, "adult", "human"],
      [b, i % 3 === 0 ? "old" : "young", "human"],
      [lady ? "woman" : i % 4 < 2 ? "man" : "woman", i % 3 === 2 ? "old" : "adult", "human"],
      [g, i % 3 === 1 ? "old" : "adult", others[i % 4]],
      [other, i % 5 === 3 ? "young" : "adult", others[(i + 2) % 4]],
    ];
    looks.forEach(([g, age, ancestry], j) => {
      const tags = [g, age, ancestry, role];
      const look = appearance(tags, (i + 1) * 1000 + j * 37 + 11);
      out.push({ tags, label: `${age} ${ancestry} ${g}, ${role}: ${describeLook(look)}`, prompt: portraitPrompt(tags, look) });
    });
  });
  return out;
}

export interface IconSpec {
  tags: string[];
  label: string;
  prompt: string;
}

/** Common items, with the words that point at them. */
const ICONS: [string, string[]][] = [
  ["a steel longsword", ["sword", "blade", "longsword", "saber", "rapier", "cutlass"]],
  ["a dagger", ["dagger", "knife", "dirk", "stiletto"]],
  ["a battle axe", ["axe", "hatchet"]],
  ["a hunting bow with arrows", ["bow", "arrow", "quiver", "crossbow"]],
  ["a wooden staff", ["staff", "quarterstaff", "walking stick", "cane"]],
  ["a magic wand", ["wand", "rod"]],
  ["a round wooden shield", ["shield", "buckler"]],
  ["a steel helmet", ["helmet", "helm", "cap"]],
  ["leather armor", ["armor", "armour", "leathers", "breastplate", "mail", "gambeson", "jerkin"]],
  ["a hooded cloak", ["cloak", "cape", "mantle", "hood"]],
  ["leather boots", ["boots", "boot", "shoes"]],
  ["a linen shirt", ["shirt", "tunic", "blouse", "chemise"]],
  ["a dress", ["dress", "gown", "skirt", "apron"]],
  ["a gold ring", ["ring", "band", "signet"]],
  ["an amulet on a chain", ["amulet", "necklace", "pendant", "talisman", "locket"]],
  ["a red healing potion", ["potion", "healing", "elixir", "tonic", "draught"]],
  ["a blue glass vial", ["vial", "flask", "mana", "phial", "poison"]],
  ["a rolled parchment scroll", ["scroll", "parchment", "decree"]],
  ["a leather-bound book", ["book", "tome", "journal", "spellbook", "diary", "grimoire"]],
  ["a folded map", ["map", "chart"]],
  ["an iron key", ["key"]],
  ["a lantern", ["lantern", "lamp"]],
  ["a burning torch", ["torch"]],
  ["a coil of rope", ["rope", "cord"]],
  ["a coin pouch", ["coin", "coins", "purse", "pouch", "gold", "silver", "money"]],
  ["a cut gemstone", ["gem", "jewel", "ruby", "sapphire", "emerald", "diamond", "crystal"]],
  ["a loaf of bread", ["bread", "loaf", "ration", "rations", "food"]],
  ["a red apple", ["apple", "fruit"]],
  ["a wedge of cheese", ["cheese"]],
  ["a wine bottle", ["wine", "bottle"]],
  ["a frothing ale mug", ["ale", "beer", "mug", "tankard", "mead"]],
  ["a bundle of herbs", ["herb", "herbs", "flower", "leaf", "root"]],
  ["a bandage roll", ["bandage", "bandages", "cloth", "linen"]],
  ["a set of lockpicks", ["lockpick", "lockpicks", "picks", "thieves' tools"]],
  ["a sealed letter", ["letter", "note", "envelope", "message"]],
  ["a quill and inkpot", ["quill", "ink", "pen"]],
  ["a lute", ["lute", "instrument", "flute", "harp", "fiddle"]],
  ["a wooden chest", ["chest", "box", "crate", "strongbox"]],
  ["a skull", ["skull", "bone", "bones"]],
  ["a crown", ["crown", "tiara", "circlet"]],
  ["a backpack", ["backpack", "pack", "bag", "satchel", "sack"]],
  ["a hand mirror", ["mirror"]],
];

export function starterIcons(): IconSpec[] {
  return ICONS.map(([label, tags]) => ({
    tags,
    label,
    prompt: `game item icon of ${label}, single object centered, on a plain dark background, soft rim light`,
  }));
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

/**
 * Best portrait for someone with these tags. Gender must not contradict, the
 * rest score a point each (role counts double). Portraits already worn by
 * someone else in the chat lose out, so the barmaid and the cook differ.
 */
export function pickPortrait(entries: LibraryEntry[], tags: string[], taken: Set<string> = new Set()): LibraryEntry | null {
  const want = new Set(tags);
  const gender = tags.find((t) => (LOOKS.gender as readonly string[]).includes(t));
  let best: LibraryEntry | null = null;
  let bestScore = -Infinity;
  for (const e of entries) {
    if (e.kind !== "portrait") continue;
    const eg = e.tags.find((t) => (LOOKS.gender as readonly string[]).includes(t));
    if (gender && eg && eg !== gender) continue;
    let score = 0;
    for (const t of e.tags) if (want.has(t)) score += (LOOKS.role as readonly string[]).includes(t) ? 2 : 1;
    if (taken.has(e.image)) score -= 10;
    score += Math.random() * 0.5; // vary between equally good matches
    if (score > bestScore) {
      best = e;
      bestScore = score;
    }
  }
  return best;
}

/** Gives every crowd figure without a portrait one from the library. Returns the same chat if nothing changed. */
export function assignPortraits(chat: Chat, library: LibraryEntry[]): Chat {
  const crowd = chat.crowd ?? [];
  if (!crowd.some((m) => !m.portrait) || !library.some((e) => e.kind === "portrait")) return chat;
  const taken = new Set(crowd.map((m) => m.portrait).filter((p): p is string => !!p));
  const next: CrowdMember[] = crowd.map((m) => {
    if (m.portrait) return m;
    const pick = pickPortrait(library, m.tags ?? [], taken);
    if (!pick) return m;
    taken.add(pick.image);
    return { ...m, portrait: pick.image };
  });
  return { ...chat, crowd: next };
}

/** An icon for an item, by the words in its name. */
export function iconFor(entries: LibraryEntry[], itemName: string): LibraryEntry | null {
  const words = itemName.toLowerCase();
  let best: LibraryEntry | null = null;
  let bestLen = 0;
  for (const e of entries) {
    if (e.kind !== "icon") continue;
    for (const t of e.tags) {
      // Whole-word match; the longest keyword wins ("healing potion" over "potion").
      if (t.length > bestLen && new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?\\b`).test(words)) {
        best = e;
        bestLen = t.length;
      }
    }
  }
  return best;
}

let starterPrompts: Map<string, string> | undefined;
/** The prompt a starter picture was drawn from, found by its label. Undefined for any other. */
export function starterPrompt(e: Pick<LibraryEntry, "kind" | "label">): string | undefined {
  starterPrompts ??= new Map([...starterPortraits().map((s) => [`portrait:${s.label}`, s.prompt] as const), ...starterIcons().map((s) => [`icon:${s.label}`, s.prompt] as const)]);
  return starterPrompts.get(`${e.kind}:${e.label}`);
}

/** Whether an entry is one of the starter set (drawn by the app, so it has a style even if it wasn't recorded). */
export const isStarter = (e: Pick<LibraryEntry, "kind" | "label">) => starterPrompt(e) !== undefined;
