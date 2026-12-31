/**
 * Writes a world's rules: its bars, attributes, effects and actions, and the
 * rules behind what items and actions so far only say in words. The model
 * picks from lists; everything it says is checked and tidied here.
 */
import { natureOf } from "./itemactions";
import { PERSON, racesOf, settled, slotTypesOf } from "./body";
import type { AttributeDef, BarChange, BarMark, BarRule, CatalogItem, Character, Effect, EffectUse, RuleAction, Race, Rules, Settings, Spell, World } from "../types";
import { typeGuide, typeKey, typesOf, USES_RULE, fewLimited, limited } from "./actiontypes";
import { newId } from "./defaults";
import { ABILITY_RULE, settleEffect } from "./generate";
import { completeJSON } from "./llm";
import { loreOf } from "./lore";
import { HP, toKey } from "./mechanics";
import { CLASSIC, JOBS, attributesOf, barName, cleanAmount, effectDoes, effectOf, hasRules, lengthText, rulesOf, signed, tagsFrom, withBars } from "./rules";
import { taughtBy } from "./skills";
import { withFeel } from "./worldgen";

const str = { type: "string" } as const;
const int = { type: "integer" } as const;
const yes = { type: "boolean" } as const;
const NOTHING = "nothing";
const oneOf = (names: string[]) => ({ type: "string", enum: [...new Set(names)] });
const clamp = (n: unknown, lo: number, hi: number, fallback = 0) => (typeof n === "number" && Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : fallback);
const COLORS = ["#f59e0b", "#38bdf8", "#a3e635", "#e879f9", "#fb7185", "#8b5cf6", "#22c55e", "#2dd4bf", "#f97316", "#94a3b8"];
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export interface RulesAsk {
  settings: Settings;
  world: World;
  count: number;
  /** What to write about; empty = whatever the lore suggests. */
  idea?: string;
  signal?: AbortSignal;
  /** Names already in use elsewhere, not to come up with again. */
  known?: string[];
}

const aboutWorld = (w: World) => [`## World: ${w.name}\n${withFeel(w).description}`, loreOf(w) && `## Lore\n${loreOf(w).slice(0, 3500)}`].filter(Boolean).join("\n\n");
const request = (idea = "") => (idea.trim() ? `\n\n## The request, which comes first\n${idea.trim()}` : "");

/** Asks for a list of `count` things, each with these fields, and gives what came back. */
async function listFrom<T>({ settings, world, count, idea, signal }: RulesAsk, what: string, guide: string, properties: Record<string, object>, perItem: number, temperature = 0.8): Promise<T[]> {
  const r = await completeJSON<{ list: T[] }>({
    profile: settings.chatModel,
    signal,
    schemaName: `rules_${what}`,
    maxTokens: perItem * count + 150,
    temperature,
    schema: {
      type: "object",
      properties: { list: { type: "array", minItems: count, maxItems: count, items: { type: "object", properties, required: Object.keys(properties) } } },
      required: ["list"],
    },
    messages: [
      { role: "system", content: guide },
      { role: "user", content: aboutWorld(world) + request(idea) },
    ],
  });
  return r.list ?? [];
}

// ---------------------------------------------------------------------------
// Bars
// ---------------------------------------------------------------------------

/** New bars for a world: things everyone there has to live with, or powers they spend. */
export async function generateBars(ask: RulesAsk): Promise<BarRule[]> {
  const rules = rulesOf(ask.world);
  // A bar at its bad end harms ("Warmth" once shielded whoever was freezing), but never so that nothing can be done about it.
  const effects = rules.effects.filter((e) => e.lasts !== "once" && !e.good && !e.held && !e.calm);
  const taken = rules.bars.map((b) => b.name);
  const made = await listFrom<{ name: string; means: string; kind: string; starts: string; per_hour: number; filled_by: string; filled_amount: number; grows_with: string; low_effect: string; high_effect: string }>(
    ask,
    "bars",
    `You write rules for a roleplay game set in the world below. Invent ${ask.count} bar${ask.count === 1 ? "" : "s"}: a number from 0 to 100 that everyone in this world has, besides their health.
Good bars come from what is special about living in this world: its dangers, its climate, its magic, its faith. Each one must matter in play.
${taken.length ? `Already there, don't repeat them or anything like them: ${taken.join(", ")}.` : ""}
- name: one or two words, a noun ("Warmth", "Taint", "Favour").
- means: what it stands for, under 14 words.
- kind: need = it runs down (or builds up) by itself and has to be looked after; power = people spend it on what they do; state = only events change it.
- starts: full or empty. Something bad that builds up starts empty.
- per_hour: change each hour by itself, -10 to 10. Only for a need; 0 otherwise.
- filled_by: ONE lowercase word for the kind of ordinary thing people eat, drink, burn or use that changes it ("food", "drink", "firewood", "incense"), or "" if nothing does.
- filled_amount: how much one such thing changes it, -50 to 50 (0 without one).
- grows_with: the one attribute that would give someone more of it (the body for breath, the mind or will for magic).
- low_effect: what being nearly empty does to someone, from the list, or "${NOTHING}". For a bar where empty is good: "${NOTHING}".
- high_effect: what being nearly full does, or "${NOTHING}". For a bar where full is good: "${NOTHING}".
Effects: ${effects.map((e) => `${e.name} (${e.text.toLowerCase()})`).join("; ")}.`,
    {
      name: str,
      means: str,
      kind: oneOf(["need", "power", "state"]),
      starts: oneOf(["full", "empty"]),
      per_hour: int,
      filled_by: str,
      filled_amount: int,
      grows_with: oneOf(attributesOf(rules).map((a) => a.name)),
      low_effect: oneOf([NOTHING, ...effects.map((e) => e.name)]),
      high_effect: oneOf([NOTHING, ...effects.map((e) => e.name)]),
    },
    150,
  );
  const out: BarRule[] = [];
  for (const m of made) {
    const name = m.name?.trim();
    const key = name && toKey(name);
    if (!key || key === HP || key === "health" || [...rules.bars, ...out].some((b) => b.key === key || same(b.name, name))) continue;
    // A power that starts empty, with nothing to fill it, could never be used.
    const empty = m.starts === "empty" && m.kind !== "power";
    const drift = m.kind === "need" ? clamp(m.per_hour, -10, 10) || (empty ? 3 : -3) : 0;
    // One word, as it would stand in an item's name: "grounding_herbs" is herbs.
    const tag = m.filled_by?.toLowerCase().split(/[^a-z]+/).filter(Boolean).slice(-1)[0] ?? "";
    // What people use on it works against the way it drifts.
    const push = clamp(m.filled_amount, -50, 50) || 25;
    const amount = drift ? -Math.sign(drift) * Math.abs(push) : push;
    // The good end does nothing to anyone.
    const mark = (name: string, side: BarMark["side"]): BarMark[] => {
      const e = effects.find((x) => x.name === name);
      return e && (side === "below") !== empty ? [{ at: side === "below" ? 20 : 80, side, effect: e.id }] : [];
    };
    out.push({
      key,
      name,
      text: m.means?.trim() || undefined,
      max: m.kind === "power" ? 20 : 100,
      // What people look after stays the same size; what they spend grows with them.
      grows: m.kind === "power" ? { add: 2, by: attributesOf(rules).find((a) => a.name === m.grows_with)?.key } : { add: 0 },
      ...(empty && { start: 0 }),
      color: COLORS[(rules.bars.length + out.length) % COLORS.length],
      who: "people",
      ...(drift && { drift: { amount: drift, hours: 1 }, /* Without something to use against it, sleeping it off has to do. */ ...(tag && { keep: true }) }),
      ...(tag && { tags: [{ tag, amount: amount > 0 ? `+${amount}` : `${amount}` }] }),
      marks: [...mark(m.low_effect, "below"), ...mark(m.high_effect, "above")],
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Attributes
// ---------------------------------------------------------------------------

/** A world's own attributes, in place of the classic six. Together they always cover all the engine rolls. */
export async function generateAttributes({ settings, world, count, idea, signal }: RulesAsk): Promise<AttributeDef[]> {
  const jobs = Object.entries(JOBS);
  const made = await listFrom<{ name: string; short: string; means: string; used_for: string[] }>(
    { settings, world, count, idea, signal },
    "attributes",
    `You write rules for a roleplay game set in the world below. Name the ${count} attributes its people are measured by, in place of Strength, Dexterity, Constitution, Intelligence, Wisdom and Charisma. They should sound like this world's own words for what a person is made of, and still be clear at a glance.
- name: one word, Title Case.
- short: its first three or four letters, capitals.
- means: what it covers, under 12 words.
- used_for: which of these the game rolls it for. Every one of the six belongs to exactly one attribute:
${jobs.map(([, j]) => `  - ${j}`).join("\n")}`,
    { name: str, short: str, means: str, used_for: { type: "array", minItems: 1, maxItems: 3, items: oneOf(jobs.map(([, j]) => j)) } },
    90,
  );
  return tidyAttributes(
    made.map((m) => ({ key: "", name: m.name ?? "", short: m.short ?? "", text: m.means?.trim() || undefined, as: jobs.filter(([, j]) => m.used_for?.includes(j)).map(([k]) => k) })),
  );
}

/** Gives each its own key, each of the six to one attribute only, and none of them to nobody. */
export function tidyAttributes(list: AttributeDef[]): AttributeDef[] {
  const out: AttributeDef[] = [];
  const given = new Set<string>();
  for (const a of list) {
    const name = a.name.trim();
    if (!name || out.some((x) => same(x.name, name))) continue;
    const classic = CLASSIC.find((c) => same(c.name, name));
    const key = a.key || classic?.key || toKey(name);
    if (out.some((x) => x.key === key)) continue;
    const as = a.as.filter((k) => !given.has(k));
    as.forEach((k) => given.add(k));
    out.push({ ...a, key, name, short: a.short.trim().toUpperCase().slice(0, 4) || name.slice(0, 3).toUpperCase(), as });
  }
  // Strength goes to whichever stands in for it by name, the rest to those with the least to do.
  for (const { key } of CLASSIC) if (!given.has(key) && out.length) [...out].sort((a, b) => Number(b.key === key) - Number(a.key === key) || a.as.length - b.as.length)[0].as.push(key);
  return out;
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

const UNITS = ["rounds", "minutes", "hours", "days"] as const;

export async function generateEffects(ask: RulesAsk): Promise<Effect[]> {
  const rules = rulesOf(ask.world);
  const attributes = attributesOf(rules);
  const bars = [{ key: HP, name: "HP" }, ...rules.bars];
  const made = await listFrom<{ name: string; feels: string; good: boolean; lasts: number; unit: string; bar: string; bar_amount: string; how_often: string; attribute: string; attribute_change: number; armor: number; to_hit: number; damage: number; cannot_act: boolean; ends_when_hurt: boolean; shaken_off_with: string }>(
    ask,
    "effects",
    `You write rules for a roleplay game set in the world below. Invent ${ask.count} effect${ask.count === 1 ? "" : "s"}: states that hold a person or creature for a while, brought on by this world's own dangers, magic, creatures, blessings and goods. Mostly harmful, some helpful.
Already there, don't repeat them or anything like them: ${rules.effects.map((e) => e.name).join(", ")}.
- name: an adjective that fits "He is …" ("Ashblind", "Moonstruck", "Oathbound"), one or two words, Title Case.
- feels: how it shows on them, under 12 words, starting with a capital.
- good: true if it helps them.
- lasts and unit: how long. In a fight: 1 to 5 rounds. Slower things: minutes, hours or days.
- bar, bar_amount, how_often: a bar it changes, like "-1d4" or "+2" (HP loss at most -1d8), once as it starts or each round, hour or day. "${NOTHING}", "" and once if none.
- attribute, attribute_change: one attribute it changes, -4 to 4. "${NOTHING}" and 0 if none.
- armor, to_hit, damage: changes to their armor, their attack rolls and the damage of their blows, -4 to 4; 0 for none.
- cannot_act: true only if they can't do anything at all in a fight. Rare, and at most 2 rounds.
- ends_when_hurt: true if a blow snaps them out of it.
- shaken_off_with: the attribute they roll each round to be rid of it, or "${NOTHING}".
Every effect must do something by number, and one or two things are enough.`,
    {
      name: str,
      feels: str,
      good: yes,
      lasts: int,
      unit: oneOf([...UNITS]),
      bar: oneOf([NOTHING, ...bars.map((b) => b.name)]),
      bar_amount: str,
      how_often: oneOf(["once", "round", "hour", "day"]),
      attribute: oneOf([NOTHING, ...attributes.map((a) => a.name)]),
      attribute_change: int,
      armor: int,
      to_hit: int,
      damage: int,
      cannot_act: yes,
      ends_when_hurt: yes,
      shaken_off_with: oneOf([NOTHING, ...attributes.map((a) => a.name)]),
    },
    220,
  );
  const out: Effect[] = [];
  for (const m of made) {
    const name = m.name?.trim();
    if (!name || [...rules.effects, ...out].some((e) => same(e.name, name))) continue;
    // Helping raises, harming lowers: the model mixes up its signs.
    const lean = (n: unknown) => (m.good ? Math.abs(clamp(n, -4, 4)) : -Math.abs(clamp(n, -4, 4))) || undefined;
    const bar = bars.find((b) => b.name === m.bar);
    const raw = bar && cleanAmount(m.bar_amount ?? "");
    const amount = raw && bar.key === HP ? `${m.good ? "+" : "-"}${raw.slice(1)}` : raw;
    const attribute = attributes.find((a) => a.name === m.attribute);
    const change = lean(m.attribute_change);
    const unit = UNITS.find((u) => u === m.unit) ?? "rounds";
    const held = !!m.cannot_act && !m.good;
    const shake = m.good ? undefined : attributes.find((a) => a.name === m.shaken_off_with)?.key;
    const e: Effect = {
      id: newId(),
      name,
      text: m.feels?.trim() ?? "",
      ...(m.good && { good: true }),
      lasts: { n: clamp(m.lasts, 1, held ? 2 : unit === "rounds" ? 10 : unit === "minutes" ? 120 : 30, 3), unit: held ? "rounds" : unit },
      ...(amount && { bars: [{ key: bar!.key, amount }], ...(m.how_often !== "once" && { every: m.how_often as Effect["every"] }) }),
      ...(attribute && change && { abilities: { [attribute.key]: change } }),
      armor: lean(m.armor),
      hit: lean(m.to_hit),
      damage: lean(m.damage),
      ...(held && { held }),
      ...(m.ends_when_hurt && { breaks: true }),
      ...(shake && { shake }),
    };
    // One that does nothing by rule is only a word.
    if (effectDoes(e, rules) === effectDoes({ ...e, bars: undefined, abilities: undefined, armor: undefined, hit: undefined, damage: undefined, held: undefined }, rules)) continue;
    out.push(e);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export async function generateActions(ask: RulesAsk): Promise<RuleAction[]> {
  const rules = rulesOf(ask.world);
  const attributes = attributesOf(rules);
  // What they can be paid with: the world's own powers, or the usual ones.
  // Not what they have to look after: magic paid for in Hunger, or in whatever keeps the ground from shifting, makes no sense.
  const powers = rules.bars.filter((b) => !b.drift?.amount && b.start === undefined);
  const pay = powers.length ? powers : [{ key: "mana", name: "Mana" }, { key: "stamina", name: "Stamina" }];
  const made = await listFrom<{ name: string; does: string; group: string; effect: string; dice: string; cost: number; cost_bar: string; uses: number; uses_back: string; leaves: string; resisted_by: string; everyone: boolean; type: string }>(
    ask,
    "actions",
    `You write rules for a roleplay game set in the world below. Invent ${ask.count} action${ask.count === 1 ? "" : "s"} its people can learn or simply do: spells, techniques, prayers, customs, tricks of a trade.
Already there, don't repeat them or anything like them: ${[...new Set([...rules.actions.map((a) => a.name), ...(ask.known ?? [])])].slice(0, 80).join(", ") || "none"}.
- name: 1-3 words, Title Case.
- does: one plain sentence on what it does, clear enough to tell what changes when it works.
- type: what sort of action it is: ${typeGuide(rules)}.
- group: a short heading such as "Martial", "Prayers", "Tricks".
- ${ABILITY_RULE}
- cost and cost_bar: what it spends; 0 for something free. Bars of 100 cost 5-20, bars of 20 cost 1-6.
- ${USES_RULE}
- leaves: the effect it leaves on whoever it takes hold of, or "${NOTHING}": ${rules.effects.map((e) => e.name).join(", ")}.
- resisted_by: the attribute someone unwilling resists it with, or "${NOTHING}" when nobody would, or when it is a plain blow.
- everyone: true only for something any person there can do without training.`,
    {
      name: str,
      does: str,
      type: oneOf(typesOf(rules).map((t) => t.name)),
      group: str,
      effect: oneOf(["damage", "healing", "utility"]),
      dice: str,
      cost: int,
      cost_bar: oneOf(pay.map((b) => b.name)),
      uses: int,
      uses_back: oneOf(["short", "long"]),
      leaves: oneOf([NOTHING, ...rules.effects.map((e) => e.name)]),
      resisted_by: oneOf([NOTHING, ...attributes.map((a) => a.name)]),
      everyone: yes,
    },
    150,
  );
  const out: RuleAction[] = [];
  for (const m of made) {
    const name = m.name?.trim();
    if (!name || [...rules.actions, ...out].some((a) => same(a.name, name))) continue;
    const resist = attributes.find((a) => a.name === m.resisted_by)?.key;
    // Harm nobody would resist is a mix-up: it would land on whoever does it.
    const leaves = rules.effects.find((e) => e.name === m.leaves && (e.good || resist || m.effect === "damage"));
    // A share of the bar it's paid from: 20 out of a bar of 20 would be all they have.
    const from = pay.find((b) => b.name === m.cost_bar) ?? pay[0];
    const max = "max" in from ? Number(from.max) : 20;
    const cost = clamp(max < 100 && m.cost > max * 0.3 ? Math.max(1, Math.min(max * 0.3, (m.cost * max) / 100)) : m.cost, 0, Math.max(1, Math.round(max * 0.3)));
    const settled = settleEffect({ name, description: m.does, effect: m.effect, dice: m.dice });
    out.push({
      id: newId(),
      name,
      description: m.does?.trim() ?? "",
      group: m.group?.trim() || undefined,
      type: typeKey(m.type, rules),
      ...settled,
      ...withBars(cost ? [{ key: from.key, amount: `-${cost}` }] : []),
      ...limited(m.uses, m.uses_back),
      ...(leaves && { effects: [{ effect: leaves.id, when: "use" }] }),
      ...(settled.effect !== "healing" && !leaves?.good && resist ? { resist } : settled.effect === "utility" && { resist: "none" }),
      ...(m.everyone && { everyone: true }),
    });
  }
  return fewLimited(out);
}

// ---------------------------------------------------------------------------
// Races
// ---------------------------------------------------------------------------

/** Peoples for a world, beside those it has: what they add to scores, which of its actions they share, and what their bodies have more or less than a person's. */
export async function generateRaces(ask: RulesAsk): Promise<Race[]> {
  const rules = rulesOf(ask.world);
  const have = racesOf(rules);
  const attributes = attributesOf(rules);
  const none = "none";
  const made = await listFrom<{ name: string; looks: string; better_at: string; worse_at: string; action: string; extra_part: string; missing_part: string }>(
    ask,
    "races",
    `You write rules for a roleplay game set in the world below. Invent ${ask.count} race${ask.count === 1 ? "" : "s"}: whole peoples who live there beside ${have.map((r) => r.name).join(", ")}, born that way. Not a job, a guild, a faith or a nation. They come from this world's lore and genre: other species, engineered or built people, or far kin of humans, whatever fits it.
- name: what one of them is called, singular, 1-2 words, Title Case.
- looks: one sentence: how you'd know one at a glance, then how they tend to be.
- better_at and worse_at: the attribute they're born stronger and weaker in; never the same one.
- action: one of the actions that all of them could do from birth, or "${none}" when none truly fits.
- extra_part: a limb or part that sticks out of their body and people don't have: "tail", "wings", "horns", "antennae". Never skin, scales, bones, blood or anything inside. One word, or "${none}" for most.
- missing_part: a part a person has and they don't, or "${none}" for most.`,
    {
      name: str,
      looks: str,
      better_at: oneOf(attributes.map((a) => a.name)),
      worse_at: oneOf(attributes.map((a) => a.name)),
      action: oneOf([none, ...rules.actions.filter((a) => !a.everyone).map((a) => a.name)]),
      extra_part: str,
      missing_part: oneOf([none, "head", "back", "legs", "feet", "hands"]),
    },
    130,
  );
  const out: Race[] = [];
  const people = slotTypesOf(rules).find((t) => t.id === PERSON)!.slots;
  for (const m of made) {
    const name = m.name?.trim();
    if (!name || [...have, ...out].some((r) => same(r.name, name))) continue;
    const key = (n: string) => attributes.find((a) => a.name === n)?.key;
    const [up, down] = [key(m.better_at), key(m.worse_at)];
    const part = m.extra_part?.trim().toLowerCase().replace(/[^\p{L} ]/gu, "");
    const own = part && part !== none && part.split(" ").length <= 2 && !/\b(bones?|veins?|blood|skin|scales?|hide|eyes?|heart|lungs?|glands?|organs?|voice|hair|fur|patch(es)?|vestigial|nonfunctional|useless)\b/.test(part) && !people.some((s) => s.name.toLowerCase() === part || s.fits === part) ? part : undefined;
    const slots = structuredClone(people).filter((s) => s.fits !== m.missing_part);
    if (own) slots.splice(Math.max(0, slots.length - 3), 0, { key: `slot_${newId().slice(0, 6)}`, name: own.charAt(0).toUpperCase() + own.slice(1), fits: own });
    const action = rules.actions.find((a) => a.name === m.action);
    out.push({ id: newId(), name, text: m.looks?.trim() ?? "", abilities: { ...(down && down !== up && { [down]: -1 }), ...(up && { [up]: 2 }) }, ...(action && { actions: [action.id] }), ...(!own && slots.length === people.length ? { slotType: PERSON } : { slots }) });
  }
  return out;
}

/** The whole of a world's rules in one go: bars, then effects that know the bars, then actions that use both. */
export async function generateRules({ settings, world, signal, own = false, onStage }: { settings: Settings; world: World; signal?: AbortSignal; /** Its own attributes too, not the classic six. */ own?: boolean; onStage?: (doing: string, soFar: Rules) => void }): Promise<Rules> {
  let rules: Rules = { ...rulesOf(undefined), actionTypes: world.rules?.actionTypes, levels: world.rules?.levels, slotTypes: world.rules?.slotTypes?.filter((t) => !t.id.startsWith("slots:")), attributes: own ? [] : rulesOf(world).attributes };
  const at = () => ({ settings, world: { ...world, rules }, signal, count: 0 });
  if (own) {
    onStage?.("Naming its attributes…", rules);
    rules = { ...rules, attributes: await generateAttributes({ ...at(), count: 5 }) };
  }
  onStage?.("Writing its bars…", rules);
  rules = { ...rules, bars: await generateBars({ ...at(), count: 2 }) };
  onStage?.("Writing its effects…", rules);
  rules = { ...rules, effects: [...(await generateEffects({ ...at(), count: 5 })), ...rules.effects] };
  onStage?.("Writing its actions…", rules);
  rules = { ...rules, actions: await generateActions({ ...at(), count: 5 }) };
  onStage?.("Writing its races…", rules);
  // (A race with a body of its own brings a slot type, which the creatures may have too.)
  rules = settled({ ...rules, races: [...racesOf(rules), ...(await generateRaces({ ...at(), count: 3 }))] });
  return rules;
}

// ---------------------------------------------------------------------------
// Rules for what so far is only words
// ---------------------------------------------------------------------------

const own = (name: string, does: Partial<Effect>): Effect => ({ id: newId(), name, text: "", lasts: "cured", ...does });

/** "Advantage on checks to cross unstable ground", "+1 to excavation checks": a help on that sort of roll, when that's all there is to it. */
export function helpIn(text: string, rules: Rules): Effect["helps"] {
  const plain = text.trim().replace(/[.!]$/, "").replace(/^(?:when \w+, )?(?:it )?(?:grants?|gives?)\s+(?:the wearer\s+)?/i, "").replace(LENGTH_TAIL, "");
  if (/[;.]|once per|\b(attack|damage|sav(e|es|ing)|ac|armor)\b/i.test(plain)) return undefined;
  const m = /^(?:([+-]\d+)\s+(?:to|on)|advantage on)\s+(.*?)\s*\b(?:checks?|rolls?)\b\s*(.*)$/i.exec(plain);
  if (!m) return undefined;
  const sort = m[2].replace(/^(any|all|one)\b\s*/i, "").trim();
  const rest = /^(and|or|,)/i.test(m[3]) ? "" : m[3].replace(/^(?:related to|for|about|involving|concerning|regarding|when)\s+/i, "").trim();
  // "Wisdom checks related to old texts" is about the texts; "Wisdom checks" alone is the attribute's own business.
  const attribute = [...attributesOf(rules), ...CLASSIC].some((a) => same(a.name, sort));
  if (attribute && !rest) return undefined;
  const about = attribute || !sort || same(sort, "ability") ? rest : rest ? `${sort}, ${m[3].trim()}` : sort;
  return about ? { with: about, amount: clamp(m[1] ? Number(m[1]) : 2, -5, 5) } : undefined;
}

const LENGTH_TAIL = /\s+(?:for|within|over)\s+(?:the next\s+)?(?:(?:\d+|an?|one|two|three)\s+)?(?:round|minute|hour|day)s?$/i;
/** A length its words give: "for 6 hours", "within the next hour". */
export function lengthIn(text: string): Effect["lasts"] | undefined {
  const m = /\b(?:for|over|within|lasts?|next)\s+(?:up to |about |the next |the )?(\d+|an?|one|two|three|half an)?\s*(round|minute|hour|day)s?\b/i.exec(text);
  if (!m) return undefined;
  const said = m[1]?.toLowerCase() ?? "one";
  if (said === "half an") return { n: 30, unit: "minutes" };
  const n = Number(said) || ({ two: 2, three: 3 } as Record<string, number>)[said] || 1;
  return { n: Math.min(n, 999), unit: `${m[2].toLowerCase()}s` as "rounds" };
}

/** The rules plain from an item's words, without asking the model: "+1 AC", "Restores 10 mana", dice that heal. */
export function readItem(i: Pick<CatalogItem, "name" | "kind" | "dice" | "effect">, rules: Rules): Pick<CatalogItem, "bars" | "effects" | "tags" | "teaches"> {
  const text = i.effect ?? "";
  const bars: BarChange[] = [];
  const effects: EffectUse[] = [];
  if (i.kind === "consumable") {
    if (i.dice && /\b(hp|heal\w*|health|restore\w*)\b/i.test(text)) bars.push({ key: HP, amount: `+${i.dice}` });
    for (const m of text.matchAll(/(?:restores?|gives?|regains?|\+)\s*(\d+)\s+(?:points? of )?([a-z]+)/gi)) {
      const key = rules.bars.find((b) => same(b.name, m[2]))?.key ?? (/^(mana|stamina|hp|health|sanity|resistance)$/i.test(m[2]) ? m[2].toLowerCase().replace("health", HP) : undefined);
      if (key && !bars.some((b) => b.key === key)) bars.push({ key, amount: `+${m[1]}` });
    }
  }
  // "Repairs 10 durability", "Refills 6 fuel".
  if (i.kind === "consumable" || i.kind === "misc")
    for (const m of text.matchAll(/(?:repairs?|restores?|refills?|recharges?|mends?|adds?)\s+(\d+)\s+(?:points? of )?([a-z]+)/gi)) {
      const bar = rules.itemBars?.find((b) => !b.off && same(b.name, m[2]));
      if (bar && Number(m[1]) && !effects.length) effects.push({ effect: "own", when: "use", is: { ...own(i.name, { restores: { key: bar.key, amount: Number(m[1]) } }), lasts: "once", good: true } });
    }
  // "+1 against creatures from the deep" on a weapon: a harder blow, when it is one of those.
  const against = i.kind === "weapon" && /^\+(\d+)\s+(?:(?:bonus |extra )?damage\s+)?against\s+([^;.]+)$/i.exec(text.trim().replace(/[.!]$/, ""));
  if (against) return { effects: [{ effect: "own", when: "hit", is: { ...own(i.name, { bars: [{ key: HP, amount: `-${against[1]}` }] }), lasts: "once" }, only: `the target is one of these: ${against[2].trim()}` }] };
  if (i.kind !== "consumable") {
    const helps = helpIn(text, rules);
    if (helps) effects.push({ effect: "own", when: "worn", is: own(i.name, { helps }) });
  }
  if (!effects.length && (i.kind === "armor" || i.kind === "weapon" || i.kind === "misc")) {
    // Only when it is all there is to it: "+1 AC against undead" is for the model.
    const plain = text.trim().replace(/[.!]$/, "");
    const m = /^([+-]\d+)\s+(?:to\s+)?(.+)$/i.exec(plain);
    const n = m ? Number(m[1]) : 0;
    const what = m?.[2].trim().toLowerCase() ?? "";
    const attribute = attributesOf(rules).find((a) => same(a.name, what) || same(a.short, what));
    const does = !n ? undefined : /^(ac|armou?r( class)?)$/.test(what) ? { armor: n } : /^(hit|attack|attack rolls?)$/.test(what) ? { hit: n } : /^damage$/.test(what) ? { damage: n } : attribute ? { abilities: { [attribute.key]: n } } : undefined;
    if (does) effects.push({ effect: "own", when: "worn", is: own(i.name, does) });
  }
  // What a lantern does for whoever has it, it does while it's lit.
  if (i.kind !== "weapon" && natureOf({ ...i, description: "", quantity: 1, id: "" }).some((t) => t === "light" || t === "device")) for (const u of effects) if (u.when === "worn") u.when = "on";
  const tags = tagsFrom(i.name, i.kind, rules);
  const teaches = i.kind === "weapon" || i.kind === "armor" ? undefined : taughtBy(text, rules);
  return { ...(bars.length && { bars }), ...(effects.length && { effects }), ...(tags && { tags }), ...(teaches && { teaches }) };
}

/** One thing whose words were turned into rules, for you to check. */
export interface RuleDraft {
  key: string;
  kind: "item" | "action";
  /** The catalog item, or the character it belongs to. */
  itemId?: string;
  ownerId?: string;
  /** The carried item or action on that character. */
  thingId?: string;
  name: string;
  owner?: string;
  words: string;
  bars: BarChange[];
  effects: EffectUse[];
  tags: string[];
  teaches?: string;
  /** For an action that deals no damage after all. */
  effect?: Spell["effect"];
}

type Source = Omit<RuleDraft, "bars" | "effects" | "tags"> & { about: string; thing: Pick<CatalogItem, "name" | "kind" | "dice" | "effect"> | Spell };

/** What in a world still does its work in words only. */
export function wordsOnly(world: World, items: CatalogItem[], characters: Character[]): Source[] {
  const wordy = (i: Pick<CatalogItem, "effect" | "kind">) => !!i.effect?.trim() || i.kind === "consumable";
  const out: Source[] = items
    .filter((i) => i.worldIds.includes(world.id) && wordy(i) && !hasRules(i) && !i.effects)
    .map((i) => ({ key: `i:${i.id}`, kind: "item", itemId: i.id, name: i.name, words: i.effect?.trim() || i.description, about: `${i.kind}${i.dice ? `, ${i.dice}` : ""}. Effect: ${i.effect || "none written"}. ${i.description.slice(0, 200)}`, thing: i }));
  for (const c of characters.filter((c) => c.homes?.some((h) => h.worldId === world.id))) {
    // Copies of catalog items follow the catalog.
    for (const i of c.inventory)
      if (wordy(i) && !hasRules(i) && !i.effects && !(i.catalogId && items.some((x) => x.id === i.catalogId)))
        out.push({ key: `c:${c.id}:${i.id}`, kind: "item", ownerId: c.id, thingId: i.id, name: i.name, owner: c.name, words: i.effect?.trim() || i.description, about: `${i.kind}${i.dice ? `, ${i.dice}` : ""}. Effect: ${i.effect || "none written"}. ${i.description.slice(0, 200)}`, thing: i });
    for (const s of c.spells)
      if (!s.effects && s.description.trim())
        out.push({ key: `a:${c.id}:${s.id}`, kind: "action", ownerId: c.id, thingId: s.id, name: s.name, owner: c.name, words: s.description, about: `action, ${s.effect ?? "utility"}${s.dice ? ` ${s.dice}` : ""}. ${s.description.slice(0, 260)}`, thing: s });
  }
  return out;
}

const DRAFT_BATCH = 4;

/** Turns words into rules, a few at a time. What needs no rule comes back empty, and says so. */
export async function draftRules({ settings, world, sources, signal, onBatch }: { settings: Settings; world: World; sources: Source[]; signal?: AbortSignal; onBatch: (made: RuleDraft[]) => void }): Promise<void> {
  const rules = rulesOf(world);
  const attributes = attributesOf(rules);
  const bars = [{ key: HP, name: "HP" }, ...rules.bars, ...["mana", "stamina"].filter((k) => !rules.bars.some((b) => b.key === k)).map((key) => ({ key, name: barName(key) }))];
  const tags = [...new Set(["food", "drink", "alcohol", ...rules.bars.flatMap((b) => (b.tags ?? []).map((t) => t.tag))])];
  const plain: RuleDraft[] = [];
  const left = sources.filter((s) => {
    if (s.kind !== "item") return true;
    const read = readItem(s.thing as CatalogItem, rules);
    if (!read.bars && !read.effects && !read.teaches && !(read.tags && !(s.thing as CatalogItem).effect?.trim())) return true;
    plain.push({ ...bare(s), bars: read.bars ?? [], effects: read.effects ?? [], tags: read.tags ?? [], teaches: read.teaches });
    return false;
  });
  if (plain.length) onBatch(plain);
  for (let i = 0; i < left.length && !signal?.aborted; i += DRAFT_BATCH) {
    const batch = left.slice(i, i + DRAFT_BATCH);
    const r = await completeJSON<{ list: { thing: string; bar: string; amount: string; effect: string; when: string; attribute: string; attribute_change: number; armor: number; to_hit: number; damage: number; helps_with: string; helps_amount: number; only_if: string; kind: string }[] }>({
      profile: settings.dmModel ?? settings.chatModel,
      signal,
      schemaName: "rules_draft",
      maxTokens: 200 * batch.length + 100,
      temperature: 0.2,
      schema: {
        type: "object",
        properties: {
          list: {
            type: "array",
            minItems: batch.length,
            maxItems: batch.length,
            items: {
              type: "object",
              properties: {
                thing: oneOf(batch.map((s) => s.name)),
                bar: oneOf([NOTHING, ...bars.map((b) => b.name)]),
                amount: str,
                effect: oneOf([NOTHING, ...rules.effects.map((e) => e.name)]),
                when: oneOf(["used", "blow lands", "worn or held"]),
                attribute: oneOf([NOTHING, ...attributes.map((a) => a.name)]),
                attribute_change: int,
                armor: int,
                to_hit: int,
                damage: int,
                helps_with: str,
                helps_amount: int,
                only_if: str,
                kind: oneOf([NOTHING, ...tags]),
              },
              required: ["thing", "bar", "amount", "effect", "when", "attribute", "attribute_change", "armor", "to_hit", "damage", "helps_with", "helps_amount", "only_if", "kind"],
            },
          },
        },
        required: ["list"],
      },
      messages: [
        {
          role: "system",
          content: `You turn the words of a roleplay game's items and actions into rules. For each thing below, give one entry, in order. Only what its words clearly say; most have only one part, and many have none: then everything is "${NOTHING}", "" or 0. An action with dice already hurts or heals by them: a bolt of fire or a dirty strike leaves nothing more behind unless its words say that something lasts ("sets them alight", "leaves them reeling").
- bar, amount: a bar it fills or drains when used, like "+10" or "+2d4". Never the damage of an attack, and never what it costs.
- effect: the state it puts someone in, only if one of these really matches: ${rules.effects.map((e) => `${e.name} (${effectDoes(e, rules)})`).join("; ")}.
- when: used = drunk, eaten, cast or used up; blow lands = when a weapon hits; worn or held = for as long as someone has it on or in hand (clothes, armor, jewelry, charms).
- attribute, attribute_change, armor, to_hit, damage: numbers it changes for as long as it holds, and for everything they do with it: "+2 Wisdom". Never for a bonus on one sort of check. The attributes: ${attributes.map((a) => `${a.name} (${a.text || a.as.map((k) => JOBS[k]).join(", ")})`).join("; ")}.
- helps_with, helps_amount: a bonus on ONE sort of check only, as what the check is about: "Advantage on wisdom checks related to deciphering ancient texts" is "deciphering ancient texts" and 2; "+1 to excavation checks" is "excavation" and 1; "saving throws against poison" is "resisting poison" and 2; "insight into lies about bells" is "seeing through lies about bells" and 2. "" and 0 if none. Never for attacks, armor, saves or casting in general.
- only_if: a condition it hangs on, as a statement that is true or false of whoever uses it or is struck by it ("the wearer is Celestine", "the target is undead"), or "".
- kind: what sort of thing it is, only if one of the words fits.`,
        },
        { role: "user", content: batch.map((s, n) => `${n + 1}. ${s.name}: ${s.about}`).join("\n") },
      ],
    });
    onBatch(
      batch.map((s, n) => {
        const m = r.list?.find((x) => x.thing === s.name) ?? r.list?.[n];
        const item = s.kind === "item" ? (s.thing as CatalogItem) : undefined;
        const out: RuleDraft = { ...bare(s), bars: [], effects: [], tags: item ? (tagsFrom(item.name, item.kind, rules) ?? []) : [] };
        if (!item && (s.thing as Spell).effect === "damage" && !(s.thing as Spell).dice) out.effect = "utility";
        if (!m) return out;
        const bar = bars.find((b) => b.name === m.bar);
        const amount = bar && cleanAmount(m.amount ?? "");
        const worn = !!item && (item.kind === "armor" || (m.when === "worn or held" && item.kind !== "consumable"));
        if (bar && amount && !worn && item?.kind !== "weapon" && (item || bar.key !== HP)) out.bars.push({ key: bar.key, amount });
        const when: EffectUse["when"] = worn ? "worn" : item?.kind === "weapon" ? "hit" : "use";
        const only = m.only_if?.trim().replace(/\.$/, "") || undefined;
        const length = lengthIn(s.words);
        // Its dice already say how much it hurts or heals.
        const rolled = !item && !!(s.thing as Spell).dice;
        // Worn things are asked about when put on, before anyone has struck: who is striking can't be known.
        if (worn && /\b(ac|armou?r)\b[^;.]*\bagainst\b/i.test(s.words)) return out;
        if (worn && only && /\b(attack\w*|attacker|against|foe|enemy|enemies|target|creatures?)\b/i.test(only)) return out;
        const found = rules.effects.find((e) => e.name === m.effect);
        const plainHelp = s.words.split(/[;.]/).map((x) => helpIn(x, rules)).find(Boolean);
        // A knack for one thing isn't a blessing on everything they do.
        const knack = !!found?.good && !found.bars && !new RegExp(`\\b${found.name.slice(0, 5)}|\\b(attack|hit)`, "i").test(s.words) && (!!plainHelp || !!m.helps_with?.trim() || /\b(checks?|advantage|insight|reveals?|senses?)\b/i.test(s.words));
        const known = knack || (rolled && found?.good && found.bars?.some((b) => b.key === HP)) ? undefined : found;
        if (known) out.effects.push({ effect: known.id, when, ...(when !== "worn" && length && { lasts: length }), ...(only && { only }), ...(known.good && when !== "worn" && item?.kind === "weapon" && { self: true }) });
        // "+2 damage against undead" on a weapon is a harder blow, not a stronger victim.
        const written = /\+\s*(\d+)\s+(?:extra |bonus )?damage/i.exec(s.words);
        const harder = when === "hit" ? (written ? Number(written[1]) : clamp(m.damage, 0, 10)) : 0;
        if (harder && !known) out.effects.push({ effect: "own", when, is: { ...own(s.name, { bars: [{ key: HP, amount: `-${harder}` }] }), lasts: "once" }, ...(only && { only }) });
        // Its own words first; the model for what they say less plainly.
        const about = (m.helps_with ?? "").trim().replace(/\.$/, "").replace(/^(?:ability )?(?:checks?|rolls?)\s+(?:related to|about|for|to)\s+/i, "").replace(/^sav(?:es?|ing throws?)\s+(?:against|vs\.?)\s+/i, "resisting ").replace(LENGTH_TAIL, "");
        // "Strength checks" is Strength itself.
        const whole = attributes.find((a) => same(a.name, about.replace(/\s+(checks?|rolls?)$/i, "")));
        const armored = /\b(ac|armou?r)\b/i.test(s.words) && !/\b(checks?|advantage|insight)\b/i.test(s.words);
        const helps = rolled || when === "hit" || (item?.kind === "weapon" && !/\b(checks?|advantage|insight)\b/i.test(s.words)) ? undefined : (plainHelp ?? (about && !whole && !armored && !same(about, NOTHING) ? { with: about, amount: clamp(m.helps_amount, -5, 5) || 2 } : undefined));
        const attribute = whole ?? attributes.find((a) => a.name === m.attribute);
        const change = whole ? clamp(m.helps_amount, -5, 5) || 2 : clamp(m.attribute_change, -6, 6);
        // Numbers its words don't give are made up.
        const numbered = /\d|advantage/i.test(s.words);
        const does: Partial<Effect> = helps ? { helps } : harder || rolled ? {} : {
          ...(attribute && change && { abilities: { [attribute.key]: change } }),
          ...(numbered && clamp(m.armor, -5, 5) && { armor: clamp(m.armor, -5, 5) }),
          ...(numbered && clamp(m.to_hit, -5, 5) && { hit: clamp(m.to_hit, -5, 5) }),
          ...(numbered && clamp(m.damage, -5, 5) && { damage: clamp(m.damage, -5, 5) }),
        };
        // An effect it already brings has its own numbers.
        if (Object.keys(does).length && !known) out.effects.push({ effect: "own", when, is: { ...own(s.name, does), ...(when !== "worn" && { lasts: length ?? { n: 10, unit: "minutes" } }) }, ...(when === "hit" && Object.values({ ...does, ...does.abilities }).some((n) => typeof n === "number" && n > 0) && { self: true }), ...(only && { only }) });
        if (item?.kind === "consumable" && m.kind !== NOTHING && tags.includes(m.kind) && !out.tags.includes(m.kind)) out.tags.push(m.kind);
        return out;
      }),
    );
  }
}

const bare = ({ about: _, thing: __, ...s }: Source): Omit<RuleDraft, "bars" | "effects" | "tags"> => s;
export const isEmptyDraft = (d: RuleDraft) => !d.bars.length && !d.effects.length && !d.tags.length && !d.effect && !d.teaches;

/** A draft in words: "+10 Mana when used; Blessed while worn". */
export function draftText(d: Pick<RuleDraft, "bars" | "effects" | "tags" | "effect" | "teaches">, rules: Rules): string {
  const WHEN = { use: "when used", hit: "when a blow lands", worn: "while worn or held", on: "while it's on" };
  return [
    ...d.bars.map((b) => `${signed(b.amount)} ${barName(b.key, undefined, rules)}`),
    ...d.effects.map((u) => {
      const e = effectOf(u, rules);
      return e ? `${u.is ? effectDoes(e, rules) : `${e.name} (${effectDoes(e, rules)})`} ${u.when === "hit" && !u.self ? "to whoever it hits" : WHEN[u.when]}${u.when !== "worn" && (u.lasts || u.is) && e.lasts !== "once" ? `, ${lengthText(e.lasts)}` : ""}${u.only ? `, only if ${u.only}` : ""}` : "";
    }),
    d.tags.length && `counts as ${d.tags.join(", ")}`,
    d.teaches && `teaches ${rules.actions.find((a) => a.id === d.teaches)?.name ?? "something forgotten"}`,
    d.effect === "utility" && "no damage: a skill, not an attack",
  ]
    .filter(Boolean)
    .join("; ");
}
