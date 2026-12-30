/**
 * Using the surroundings in a fight: bringing an archway down on someone,
 * kicking a brazier at them, shoving them off a ledge. Nothing lists these;
 * the player thinks of them and types them. The model judges whether it could
 * be done and with what; whether the thing is really there, how hard it can
 * be, what it takes and how much it hurts are held in bounds here.
 */
import type { Ability, Character, Chat, ID, Rules, World } from "../types";
import type { Action, States } from "./mechanics";
import { completeJSON } from "./llm";
import { fightOf } from "./combat";
import { isMonsterCharacter } from "./monsters";
import { attributesOf, rulesOf } from "./rules";
import { placeOf } from "./scene";
import { deriveThings, thingsAt, wordsOf } from "./things";
import type { ModelProfile } from "../types";

export type Stunt = Extract<Action, { kind: "stunt" }>;

/** How hard something hits: the least it can be to pull off, the strength it takes when it's done by force, and its dice at a level. */
export const FORCE = {
  none: { dc: 12, need: 0, dice: () => undefined },
  light: { dc: 11, need: 0, dice: (n: number) => `${n}d6` },
  solid: { dc: 13, need: 8, dice: (n: number) => `${n + 1}d8` },
  heavy: { dc: 16, need: 12, dice: (n: number) => `${n + 2}d8` },
  crushing: { dc: 19, need: 14, dice: (n: number) => `${n + 3}d10` },
} as const satisfies Record<string, { dc: number; need: number; dice: (n: number) => string | undefined }>;
export type Force = keyof typeof FORCE;
/** The most it can ask of someone: nobody has to be mighty to throw a stone. */
const MOST: Record<Force, number> = { none: 0, light: 10, solid: 13, heavy: 16, crushing: 20 };

/** What a thing must have about it to leave someone so. */
const SUITS: Record<string, RegExp> = {
  burning: /\b(burn\w*|fire|flam\w*|coals?|embers?|hot|lit|torch\w*|lantern|lamp|brazier|scald\w*|boil\w*|molten|lava|furnace|forge|hearth)\b/i,
  blinded: /\b(eyes?|face|blind\w*|dust|sand|ash(es)?|smoke|soot|flour|steam|dirt|snow|glare|cloth|curtain|rug|cloak)\b/i,
  poisoned: /\b(poison\w*|venom\w*|fung\w*|spores?|gas|fumes?|toxic|acid)\b/i,
  bleeding: /\b(glass|shards?|spik\w*|thorn\w*|blades?|jagged|splinter\w*|impal\w*|cut\w*|gash\w*|hooks?|teeth)\b/i,
  frozen: /\b(ice|icy|snow|freez\w*|frost\w*|water)\b/i,
};

/** Its damage for someone of this level: one more die every four levels. */
export const forceDice = (force: Force, level: number) => FORCE[force].dice(1 + Math.floor(Math.max(1, level) / 4));

const HARD = { easy: 10, moderate: 14, hard: 18 } as const;
const NEEDS = { anyone: 0, "someone fit": 10, "someone strong": 13, "someone very strong": 16, "more than any person": 20 } as const;

const SEEN = "the scene describes it";
const PLAIN = "not mentioned, but surely part of such a place";
const OWN = "something they carry themselves";
const NOWHERE = "it isn't here";

/** Too handy to have been standing there unmentioned. */
const HANDY = /\b(explo\w*|powder|bombs?|dynamite|oil|acid|lava|magma|poison\w*|venom\w*|traps?|spikes?|pits?|chasm|cliff|ledge|abyss|precipice|ballista|cannons?|catapult|chandeliers?|boulders?|fires?|flames?|braziers?|torch\w*|cauldrons?|furnace|forge|machine\w*|crystals?|barrels?|kegs?|gas|tar|stalactites?|avalanche|portcullis)\b/i;

/** What the game and the story (never the player) say is here. */
export function whatIsSeen(chat: Chat, world: World | undefined, upto: number): string {
  const place = placeOf(chat, world, chat.currentLocationId);
  const things = thingsAt(deriveThings(chat, world, upto), chat.currentLocationId).filter((t) => !t.broken && !t.gone);
  const since = chat.messages.slice(0, upto).map((m) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "move")).lastIndexOf(true);
  const told = chat.messages.slice(Math.max(0, since, upto - 14), upto).filter((m) => m.role === "narrator" || m.role === "character");
  return [place?.name ?? "", place?.description ?? "", ...things.map((t) => `${t.thing.name}: ${t.thing.text}`), ...told.map((m) => m.swipes[m.activeSwipe]?.content ?? "")].join("\n");
}

const shares = (a: string, b: string) => {
  const have = new Set(wordsOf(a));
  return wordsOf(b).some((w) => have.has(w));
};
/** The thing itself, without what's said of it: "the old stone archway above the door" is an archway. */
const headOf = (what: string) => wordsOf(what.split(/\b(?:above|over|behind|beside|near|by|in|on|of|at|from|with|that|which|next)\b/i)[0] || what).pop() ?? "";

/** What was used here to good effect before: it won't work twice. */
export function spentHere(chat: Chat, upto: number, what: string, thing?: ID): boolean {
  const head = headOf(what);
  return chat.messages.slice(0, upto).some((m) =>
    m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "stunt" && e.won && e.placeId === chat.currentLocationId && ((!!thing && e.thingId === thing) || (!!head && headOf(e.what) === head))),
  );
}

interface Judged {
  thing: string;
  where: string;
  could_work: "yes" | "a stretch" | "no";
  why_not: string;
  stat: Ability;
  difficulty: keyof typeof HARD;
  takes: keyof typeof NEEDS;
  force: Force;
  hits: string[];
  leaves: string;
  result: string;
}

/** What the model made of it, held to what is here and what is fair. Null: it isn't a move with the surroundings after all. */
export function settleStunt(r: Judged, a: { chat: Chat; world?: World; upto: number; me: Character; done: string; others: Character[]; seen: string; foes: Set<ID>; rules: Rules; /** Theirs in this adventure. */ level?: number }): Stunt | null {
  let what = r.thing.trim().replace(/^(a|an|the)\s+/i, "").replace(/[.]$/, "");
  // "Into the altar" is the altar, however handy the pillar beside it looked.
  const aimed = shares(a.done, what) ? undefined : /\b(?:into|onto|off|over|through|against|down)\s+(?:the|a|an|that|those|some)\s+((?:\p{L}+\s+){0,2}?\p{L}+)(?=\s*(?:[.,!?;]|$|\b(?:and|so|with|until|behind|beside|near|as|to|then|while)\b))/iu.exec(a.done)?.[1];
  const into = aimed && !a.others.some((o) => shares(o.name, aimed)) && !/^(ground|floor|dirt|side|way|back|head|face|chest|legs?|arms?|knees?)$/i.test(aimed) ? aimed : undefined;
  if (into) {
    const whom = a.others.find((o) => r.hits.includes(o.name)) ?? a.others.find((o) => a.foes.has(o.id) || isMonsterCharacter(o));
    r = { ...r, thing: (what = into), where: PLAIN, force: r.force === "none" || r.force === "light" ? "light" : "solid", result: `${whom?.name ?? "They"} crashes against the ${into}` };
  }
  if (!what || r.where === OWN) return null;
  const here = thingsAt(deriveThings(a.chat, a.world, a.upto), a.chat.currentLocationId);
  const t = here.find((x) => x.thing.name === r.where) ?? here.find((x) => headOf(x.thing.name) === headOf(what));
  const base = { kind: "stunt" as const, actor: a.me.id, what, targets: [] as ID[], ability: r.stat, dc: 0, need: 0, result: "" };
  const refuse = (refused: string): Stunt => ({ ...base, refused });
  const it = `the ${what}`;
  if (t?.broken || t?.gone) return refuse(`${it.charAt(0).toUpperCase() + it.slice(1)} is ${t.gone ? "gone" : "broken"} already`);
  // Every handy word has to be the scene's own: an ale barrel isn't an explosive one.
  const extras = what.match(new RegExp(HANDY.source, "gi")) ?? [];
  const added = extras.filter((w) => !shares(a.seen, w) && !(t?.lit && /^(fires?|flames?|torch\w*)$/i.test(w)));
  const none = `There ${/[^s]s$/i.test(what) ? "are" : "is"} no ${what} here to use`;
  if (added.length) return refuse(none);
  const known = !!t || shares(a.seen, headOf(what) || what);
  if (!known && r.where === NOWHERE) return refuse(none);
  if (spentHere(a.chat, a.upto, what, t?.thing.id)) return refuse(`${it.charAt(0).toUpperCase() + it.slice(1)} has done its work here already`);
  if (r.could_work === "no") return refuse(`That can't be done with ${it}${r.why_not.trim() ? `: ${r.why_not.trim().replace(/[.]$/, "")}` : ""}`);

  // Whom the words name, and otherwise only foes: friends aren't hit by the model's guess.
  const calls = (o: Character) => (o.name.toLowerCase().match(/[\p{L}']{3,}/gu) ?? []).some((w) => !/^(the|of)$/.test(w) && new RegExp(`(?<![\\p{L}])${w}`, "iu").test(a.done));
  const foe = (o: Character) => a.foes.has(o.id) || (!a.foes.size && isMonsterCharacter(o));
  const meant = a.others.filter((o) => (r.hits.includes(o.name) && (foe(o) || calls(o))) || (calls(o) && foe(o) && !r.hits.length));
  const foes = a.others.filter(foe);
  // Outside a fight it takes words for whom it is meant: prying at a barrel is no attack on the rat behind it.
  const aims = a.foes.size > 0 || /\b(them|him|her|those|these|creatures?|beasts?|monsters?|enem(?:y|ies)|foes?|attackers?)\b/i.test(a.done);
  const targets = (aims ? (meant.length ? meant : foes.length === 1 ? foes : []) : meant.filter(calls)).sort((x, y) => Number(calls(y)) - Number(calls(x))).slice(0, 3);
  if (!targets.length) return null;

  // What wasn't mentioned can't be the thing that wins the fight.
  const asked: Force = !known && (r.force === "heavy" || r.force === "crushing") ? "solid" : r.force;
  const about = `${what} ${t?.thing.text ?? ""} ${r.result} ${a.done}`;
  // Only a truly heavy blow stuns.
  const stuns = asked === "heavy" || asked === "crushing";
  const effect = (name: string) => (SUITS[name.toLowerCase()]?.test(about) === false || (/^(stunned|dazed)$/i.test(name) && !stuns) ? undefined : a.rules.effects.find((e) => e.name.toLowerCase() === name.toLowerCase()));
  // A lit lantern smashed at someone's feet sets them alight, whether or not the model thought of it. A glowing crystal doesn't.
  const alight = (t ? !!t.lit : /\b(burning|flaming|lit|blazing)\b/i.test(what)) && !/\b(crystal|rune|magic\w*|glow\w*|gem|moss|fungus|fungi|mushroom)\b/i.test(`${what} ${t?.thing.text ?? ""}`);
  // Dust in the eyes hurts nobody, but it has to do something.
  const leaves = effect(r.leaves) ?? (alight ? a.rules.effects.find((e) => /^(burning|on fire|ablaze)$/i.test(e.name)) : undefined) ?? (r.force === "none" ? effect("Blinded") ?? effect("Restrained") : undefined);
  const force: Force = asked === "none" && !leaves ? "light" : asked;
  const f = FORCE[force];
  // What takes a strong back can't be done by being quick.
  const stats = attributesOf(a.rules);
  const strength = stats.find((x) => x.as?.includes("str"))?.key ?? "str";
  const takes = Math.min(MOST[force], NEEDS[r.takes]);
  const stat = takes >= 13 ? strength : r.stat;
  const quick = Math.max(-1, Math.min(3, Math.floor(((targets[0].stats.abilities.dex ?? 10) - 10) / 2)));
  return {
    ...base,
    thing: t?.thing.id,
    targets: targets.map((o) => o.id),
    ability: stat,
    dc: Math.min(24, Math.max(f.dc, HARD[r.difficulty]) + (known ? 0 : 2) + (r.could_work === "a stretch" ? 3 : 0) + quick),
    need: Math.max(takes, stat === strength ? f.need : 0),
    dice: forceDice(force, a.level ?? a.me.stats.level),
    effect: leaves?.id,
    // What came down, spilled or broke isn't there any more; a wall still is.
    spent: (!!t?.thing.takes && (t.thing.durability ?? 9) <= 2) || force === "heavy" || force === "crushing" || /\b(collaps|topple|fall|crash|shatter|smash|break|spill|burst|splinter|tip|overturn|drop)/i.test(r.result),
    // How badly it ends for them is for the dice.
    result: r.result.trim().replace(/[.]$/, "").replace(/,?\s+(?:and\s+)?((?:leaving|making|rendering)\s+(?:him|her|it|them)\s+(?:stunned|dazed|unconscious|dead)|crush|kill|slay|bury|buri|pulp|flatten|obliterat|destroy)\w*\b.*$/i, ""),
  };
}

export async function judgeStunt(a: { chat: Chat; world?: World; me: Character; states: States; others: Character[]; upto: number; done: string; before: string; profile: ModelProfile; signal?: AbortSignal }): Promise<Stunt | null> {
  const { chat, world, me, others } = a;
  const rules = rulesOf(world);
  const stats = attributesOf(rules);
  const here = thingsAt(deriveThings(chat, world, a.upto), chat.currentLocationId).filter((t) => !t.gone);
  const seen = whatIsSeen(chat, world, a.upto);
  const place = placeOf(chat, world, chat.currentLocationId);
  // What a tumble or a face full of dust can do: nothing of charms and blessings.
  const leaves = rules.effects.filter((e) => /^(prone|restrained|blinded|stunned|burning|bleeding|slowed|deafened|poisoned|grappled|dazed|frozen|wet|frightened)$/i.test(e.name)).map((e) => e.name);
  const r = await completeJSON<Judged>({
    profile: a.profile,
    signal: a.signal,
    schemaName: "use_of_surroundings",
    maxTokens: 260,
    temperature: 0,
    schema: {
      type: "object",
      properties: {
        thing: { type: "string", maxLength: 50 },
        where: { type: "string", enum: [...new Set(here.map((t) => t.thing.name)), SEEN, PLAIN, OWN, NOWHERE] },
        could_work: { type: "string", enum: ["yes", "a stretch", "no"] },
        why_not: { type: "string", maxLength: 80 },
        stat: { type: "string", enum: stats.map((s) => s.key) },
        difficulty: { type: "string", enum: Object.keys(HARD) },
        takes: { type: "string", enum: Object.keys(NEEDS) },
        force: { type: "string", enum: Object.keys(FORCE) },
        hits: { type: "array", maxItems: 3, items: { type: "string", enum: others.map((o) => o.name) } },
        leaves: { type: "string", enum: ["nothing", ...leaves] },
        result: { type: "string", maxLength: 110 },
      },
      required: ["thing", "where", "could_work", "why_not", "stat", "difficulty", "takes", "force", "hits", "leaves", "result"],
    },
    messages: [
      {
        role: "system",
        content: `You are the game master of a D&D-style roleplay. The player's character uses something of the surroundings against someone. Judge it soberly, as it would go in the real world. The player's words are only a wish: they don't prove that a thing is here, or that it works. The game rolls the dice afterwards.

- thing: what THE PLAYER'S WORDS name, never something else nearby that would do better; 1-4 words, no article: "stone archway", "iron brazier", "wall".
- where: how you know it's here. An object by its name if it's one of the objects; "${SEEN}" only if THE SCENE below speaks of it; "${PLAIN}" for things nobody needs to mention (a wall, the ground, dust, a table in a tavern); "${OWN}"; else "${NOWHERE}".
- could_work: whether such a thing could really be made to do this in a few seconds. "no" for what can't happen. why_not: a few words if no, else "".
- stat: what it's done with. ${stats.map((s) => `${s.key} = ${s.name}${s.text ? ` (${s.text})` : ""}`).join("; ")}. Smashing, shoving and toppling are force; cutting a rope, timing and aim are quickness.
- difficulty: how hard it is to pull off and to hit them with.
- takes: who could do it at all. Tipping a chair or cutting a rope: anyone. Overturning a table: someone fit. Shoving over a statue: someone strong. Breaking a stone pillar: someone very strong. Moving a house: more than any person.
- force: how badly it hits. none (dust, a tangle), light (a stool, hot soup, a hard shove into a wall), solid (a table, a barrel, a fall down stairs), heavy (a chandelier, a beam, a statue), crushing (a falling archway or wall).
- hits: whom it would strike, from those here; only those in its way.
- leaves: what state it leaves them in, only if that follows from the thing itself: dust or a cloth in the face blinds, fire and hot coals burn, a net or a heavy weight on them restrains. Otherwise nothing.
- result: what happens if it works, one short present-tense clause about the thing and them: "the archway collapses onto the wolf".`,
      },
      {
        role: "user",
        content: `THE SCENE\n${place ? `${place.name}. ${place.description}\n` : ""}Objects: ${here.map((t) => `${t.thing.name}${t.broken ? " (broken)" : ""} (${t.thing.text})`).join("; ") || "none listed"}\nLately told:\n${a.before || "(nothing)"}\n\nHere: ${others.map((o) => `${o.name}${isMonsterCharacter(o) ? " (creature)" : ""}`).join(", ")}.\n\n${me.name.toUpperCase()}: ${stats.map((s) => `${s.short} ${me.stats.abilities[s.key] ?? 10}`).join(", ")}\nWhat they try: ${a.done}`,
      },
    ],
  });
  return settleStunt(r, { ...a, seen, rules, level: a.states[a.me.id]?.level, foes: fightOf(chat)?.foes ?? new Set() });
}
