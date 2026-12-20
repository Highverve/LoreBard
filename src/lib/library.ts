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

export function portraitPrompt(tags: string[]): string {
  const [gender, age, ancestry, role] = tags;
  const who = `${age === "adult" ? "" : age + " "}${ancestry} ${gender}`.trim();
  return `head and shoulders portrait of a ${who}, ${OUTFIT[role] ?? role}, looking at the viewer, plain dark background, centered face`;
}

/**
 * The starter set: every role in a few looks, leaning human, so most figures a
 * story introduces have a near match. 72 portraits.
 */
export function starterPortraits(): PortraitSpec[] {
  const out: PortraitSpec[] = [];
  const others = ["elf", "dwarf", "halfling", "orc"];
  LOOKS.role.forEach((role, i) => {
    const gender = role === "noble lady" ? ["woman", "woman"] : i % 2 ? ["woman", "man"] : ["man", "woman"];
    const looks: [string, string, string][] = [
      [gender[0], "adult", "human"],
      [gender[1], i % 3 === 0 ? "old" : "young", "human"],
      [gender[0], i % 3 === 1 ? "old" : "adult", others[i % 4]],
      [gender[1], "adult", i % 2 ? "human" : others[(i + 1) % 4]],
    ];
    for (const [g, age, ancestry] of looks) {
      const tags = [g, age, ancestry, role];
      out.push({ tags, label: `${age} ${ancestry} ${g}, ${role}`, prompt: portraitPrompt(tags) });
    }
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
