/**
 * The rules engine. Everything numeric happens here, in code:
 * the LLM (player or DM) only *requests* actions; this validates and resolves them.
 */
import { meantPlace, shortPlace } from "./scene";
import { callName } from "./callname";
import type { Ability, BodySlot, BarChange, CatalogItem, Character, Chat, Effect, EffectUse, GameEvent, ID, Item, ItemAction, Monster, MonsterInstance, Location, Notice, ParticipantState, Resource, RuleAction, Rules, Spell, Threat, World, QuestEvent, ContestSide, Thing, Ware, Workstation } from "../types";
import { beastName, bestiaryMatch, carriesThings, fairNumber, improvisedMonster, oneOf, swarmThreat, isMonsterCharacter, kindOf, threatOf } from "./monsters";
import { anyPart, dress, fitOf, inTheWay, injuriesOf, letGo, partEffect, partIn, partText, partsOf, PART_STATES, placeFor, ruined, slotsOf, stateIn, tied } from "./body";
import { charged, drawable, enchantDc, enchanted, ENCHANT_MINUTES, extractDc, freeName, gemStock, gemWith, holderPart, isHolder, nextUpgrade, seat, slotsFor, upgradeDc, upgraded, upgradeMinutes, upgradeParts } from "./enchant";
import { catalogMatch, copyFields, rarityOf } from "./items";
import { asWhole, barsOn, burnDown, changeItemBar, fewer, firstOn, handed, inNeed, isOn, more, restoring, settled, switched, timeRuns, toRepair, useBars, valueOf, wearDown, wornBy } from "./itembars";
import { actionNamed, actionsNow, canDrop, usualAction, whyNot, witsKey } from "./itemactions";
import { isDiceExpression, realDice, roll } from "./dice";
import { newId } from "./defaults";
import { isInterior, skyText } from "./climate";
import { holidayText } from "./culture";
import { childHere, ofDesire, ROMANTIC } from "./minors";
import { calendarOf, chatTime, spanLabel, timeEvent, travelMinutes, untilDayPart } from "./calendar";
import { peopleHere } from "./population";
import { difficultyOf } from "./difficulty";
import { aimOf, bringsOn, comeForth, extraXp, mightOf, plainSheet } from "./enhance";
import { GROUPS, MOVED_ON, rollAmbush, whereNow } from "./spawns";
import { WATCH_REST, breather, metBy, watchOver, waylaid } from "./ambush";
import { eased, groupLevel, helpFound } from "./assist";
import { neededHere } from "./errands";
import { applySceneEvents, chatPlaces, crowdHere, findCrowd, isGone, isPresent, newFacts, sameName, toldBy, placeName, placeOf, tidyName, worldCast } from "./scene";
import { foundPlace, guessInside, nextStop } from "./travel";
import { fightOf } from "./combat";
import { AIMS, GRAB, SNATCH, lootOf, plantEvents, takeEvents } from "./intent";
import { answerTo, inviteDc } from "./joining";
import { moreOwners, withOwners } from "./owners";
import { asTheyAre, attributeName, attributeOf, attributeShort, attributesOf, barName, barsFor, catalogOf, costsOf, maxUses, usesBack, usesLeft, effectNamed, effectOf, forTarget, idOfUse, setApart, THEIR_TILL, WITH_TIME, tagsFrom, heldBy, helpFor, itemRules, passTime, rulesFor, roundsOf, rulesOf } from "./rules";
import { bestFor, isSlow, isTried, typeOf, usualResist } from "./actiontypes";
import { barredBy, closedNow } from "./access";
import { glimpseText, strangersIn } from "./strangers";
import { onGuard, plantable, pocketsOf, stealDc } from "./pockets";
import { awarenessOf, sneakRoll } from "./awareness";
import { barsUnder, barsWith, choosePoints, levelRules, pointsLeft, riseBy, roomIn, xpRules } from "./levels";
import { canLearn, chooseSkills, knowsAction, lessonsOf, plainOf, skillsLeft, trainables } from "./skills";
import { wield } from "./weapons";
import { heft } from "./arms";
import { clampScore, MAX_STEP, PLAYER, scoreOf, sensitivityOf } from "./relations";
import { craftingOf, isEnchanter, recipesOf, discoverDc, DISCOVER_MINUTES, FINE, gather, knownRecipes, makesOf, merchantRecipes, packsOf, partName, pondered, recipeAbility, recipeDc, repairPart, someScroll, spoiled, stationOf, stationsToRepair, suits, timesOver, unknownRecipes, type Take } from "./recipes";
import { gatherAbility, gatherDc, GATHERED, gatheringOf, goesLeft, goesUp, goText, mostGoes, spotOf, toolFor, toolText } from "./gathering";
import { between, RESOURCE, rollItems, worldLoot } from "./loot";
import { isMerchant, lineList, lastVisit, pickWares } from "./shop";
import { noticeAt } from "./errands";
import { asLeft, boundTo, curseNames, cursesOf, inspectDc, knownDefects, liftsOne, notices, toLift, triedAlready, veilOf } from "./unknown";
import { applyThing, bodiesAt, bodyIn, coinsHere, deedRoll, deedsFor, deriveThings, describeThing, drawContents, drawSpoils, findHere, groundOf, holdText, isClothes, isGround, isLeft, looseMeant, named, theThing, thingsAt, wareFields, type Deed, type Hold, type SceneThings, type ThingNow } from "./things";

export const ABILITIES: Ability[] = ["str", "dex", "con", "int", "wis", "cha"];
export const abilityMod = (score: number) => Math.floor((score - 10) / 2);
export const fmtMod = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

// ---------------------------------------------------------------------------
// Resources (HP, Mana, Stamina, anything the player defines)
// ---------------------------------------------------------------------------

export const HP = "hp";
export const resourceDefs = (c: Character): Resource[] => c.stats.resources ?? [];
export const resourceDef = (c: Character, key: string) => resourceDefs(c).find((r) => r.key === key);
export const barMin = (r: Resource) => Math.min(r.min ?? 0, r.max);
/** A bar's maximum in an adventure: the character's, plus what levelling up there added. */
export const barMax = (r: Resource, st?: ParticipantState) => r.max + (st?.barBonus?.[r.key] ?? 0);

/** Levels as they were before worlds had rules for them: only for XP from that time. */
const oldNeed = (level: number) => Math.max(1, level) * 100;
const oldGain = (c: Character, r: Resource) => (r.key === HP ? Math.max(1, 4 + abilityMod(c.stats.abilities.con)) : Math.max(1, Math.round(r.max / 10)));
/** Where a bar sits when a character joins a chat, and where rest returns it. */
export const barStart = (r: Resource) => Math.max(barMin(r), Math.min(r.max, r.start ?? r.max));
/** The resource a spell spends. */
export const spellCostKey = (s: Spell) => s.costKey || "mana";
/** A character with an HP bar at 0 is down. Characters without HP can't go down. */
export const DEAD = "dead";
export const isDead = (st: ParticipantState | undefined) => !!st?.conditions.some((x) => x.toLowerCase() === DEAD);
/** At 0 HP, unconscious or dead: can't act or speak. */
export const isDown = (c: Character, st: ParticipantState) =>
  (!!resourceDef(c, HP) && (st.resources[HP] ?? 1) <= 0) || st.conditions.some((x) => /^(dead|unconscious)$/i.test(x));
/** Turns a display name into a resource key: "Stamina" -> "stamina". */
export const toKey = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "bar";

/** The event that changes a resource: HP keeps its own event type for clarity in chips and prompts. */
export const resourceEvent = (actorId: ID, key: string, delta: number, reason: string): GameEvent =>
  key === HP ? { type: "hp", actorId, delta, reason } : { type: "resource", actorId, key, delta, reason };

const eventKey = (e: GameEvent) => (e.type === "hp" ? HP : e.type === "mana" ? "mana" : e.type === "resource" ? e.key : null);

/** Fills in resources added to a character after it joined a chat (they start full). */
export function withAllResources(st: ParticipantState, c: Character | undefined): ParticipantState {
  if (!c) return st;
  for (const r of resourceDefs(c)) if (st.resources[r.key] === undefined) st.resources[r.key] = barStart(r);
  return st;
}

// ---------------------------------------------------------------------------
// Derived state
// ---------------------------------------------------------------------------

export type States = Record<ID, ParticipantState>;

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** A bar's most goes up, and what is in it now goes up with it; not in one that starts out empty or part full, where more isn't better. */
function growBars(s: ParticipantState, c: Character, bars: Record<string, number> = {}) {
  for (const [key, gain] of Object.entries(bars)) {
    const r = resourceDef(c, key);
    if (!r) continue;
    s.barBonus = { ...s.barBonus, [key]: (s.barBonus?.[key] ?? 0) + gain };
    s.resources[key] = (s.resources[key] ?? barStart(r)) + (r.start === undefined ? gain : 0);
  }
}

/** An effect on what a bar grows with moves its most; never below 1. What's in it only gives way. */
function shiftBars(s: ParticipantState, c: Character, by: Record<string, number>): Record<string, number> {
  const done: Record<string, number> = {};
  for (const [key, n] of Object.entries(by)) {
    const r = resourceDef(c, key);
    if (!r) continue;
    done[key] = Math.max(n, 1 - barMax(r, s));
    s.barBonus = { ...s.barBonus, [key]: (s.barBonus?.[key] ?? 0) + done[key] };
    s.resources[key] = Math.min(s.resources[key] ?? barStart(r), barMax(r, s));
  }
  return done;
}
/** Effects that are over: what they did to the bars goes with them. */
function dropEffects(s: ParticipantState, c: Character, over: (x: NonNullable<ParticipantState["effects"]>[number]) => boolean) {
  for (const x of s.effects ?? []) if (over(x) && x.shift) shiftBars(s, c, Object.fromEntries(Object.entries(x.shift).map(([k, n]) => [k, -n])));
  s.effects = s.effects?.filter((x) => !over(x));
}

/** Applies one event to a states map in place. */
export function applyEvent(states: States, e: GameEvent, characters: Record<ID, Character>) {
  // A death is replayed like any other event: they stay in the story at their lowest HP, marked dead,
  // so deleting or regenerating the message that killed them brings them back.
  if (e.type === "scene" && e.change === "die") {
    const s = states[e.characterId];
    const hp = characters[e.characterId] && resourceDef(characters[e.characterId], HP);
    if (s) {
      s.conditions = [...new Set([...s.conditions, DEAD])];
      if (hp) s.resources[HP] = barMin(hp);
    }
    return;
  }
  // A creature has its uses back once a fight is over.
  if (e.type === "combat" && e.change === "end") {
    for (const [id, s] of Object.entries(states)) if (s.used && isMonsterCharacter(characters[id])) s.used = undefined;
    return;
  }
  if (!("actorId" in e) || !e.actorId) return;
  const s = states[e.actorId];
  const c = characters[e.actorId];
  if (!s || !c) return;
  switch (e.type) {
    case "hp":
    case "mana":
    case "resource": {
      const key = eventKey(e)!;
      const def = resourceDef(c, key);
      if (def) s.resources[key] = clamp((s.resources[key] ?? barStart(def)) + e.delta, barMin(def), barMax(def, s));
      // Healed above 0: back on their feet (even from death, if the story says so).
      if (key === HP && e.delta > 0 && (s.resources[HP] ?? 0) > 0) s.conditions = s.conditions.filter((x) => !/^(dead|unconscious)$/i.test(x));
      break;
    }
    case "item": {
      // Off the counter: it was never in their pack.
      if (e.ware) break;
      const existing = s.inventory.find((i) => i.name.toLowerCase() === e.itemName.toLowerCase());
      const put = (next: Item) => (s.inventory = s.inventory.map((i) => (i === existing ? next : i)));
      if (existing && e.delta < 0) {
        const next = fewer(existing, -e.delta, rulesFor(c), e.item?.pieces, e.item && (e.item.owners ?? []));
        if (next.quantity > 0) put(next);
        else s.inventory = s.inventory.filter((i) => i !== existing);
      } else if (existing) {
        const next = { ...asWhole(existing) };
        // One among them is cursed: they can't be told apart, so all of them are.
        if (e.delta > 0 && e.item?.effects?.some((u) => u.curse) && !next.effects?.some((u) => u.curse)) Object.assign(next, { effects: e.item.effects, veiled: e.item.veiled });
        put(withOwners(more(next, e.delta, rulesFor(c), e.item?.pieces), moreOwners(existing.owners, e.item?.owners, e.actorId)));
      } else if (e.delta > 0) {
        s.inventory.push(settled(withOwners<Item>({
          // The same every time the story is replayed: a new one each time would redraw its row, and its picture, with every word written.
          id: `story:${e.itemName.toLowerCase()}`,
          kind: "misc",
          description: "",
          ...e.item,
          name: e.itemName,
          quantity: e.delta,
        }, moreOwners(undefined, e.item?.owners, e.actorId)), rulesFor(c)));
      }
      break;
    }
    case "wear":
      s.inventory = s.inventory.map((i) => (i.name.toLowerCase() === e.itemName.toLowerCase() ? wornBy(i, e, rulesFor(c)) : i));
      break;
    case "switch":
      s.inventory = s.inventory.map((i) => (i.name.toLowerCase() === e.itemName.toLowerCase() ? switched(i, e.on, rulesFor(c)) : i));
      break;
    case "equip": {
      const it = s.inventory.find((i) => i.name.toLowerCase() === e.itemName.toLowerCase());
      if (!it) break;
      // Each slot holds one thing: what was there goes into the pack.
      const at = e.equipped ? placeFor(c, s, it, e.at?.[0]) : undefined;
      if (e.equipped && !at) break;
      const off = at ? inTheWay(s, it, at) : [];
      s.inventory = s.inventory.map((i) => (i === it ? { ...i, equipped: e.equipped, at, yes: e.yes } : off.includes(i) ? { ...i, equipped: false, at: undefined } : i));
      break;
    }
    case "identify": {
      if (!e.won) break;
      // A good look settles it. Knowing what it is doesn't tell whether something is wrong with it.
      for (const [id, st] of Object.entries(states))
        for (const i of st.inventory) if (i.veiled && i.name.toLowerCase() === e.itemName.toLowerCase()) i.veiled = id === e.actorId && (e.how === "inspect" || e.how === "held") ? undefined : "curse";
      break;
    }
    case "rework": {
      const it = e.item && e.into ? s.inventory.find((i) => i.name.toLowerCase() === e.itemName.toLowerCase()) : undefined;
      if (!it) break;
      const rules = rulesFor(c);
      const same = s.inventory.find((i) => i !== it && i.name.toLowerCase() === e.into!.toLowerCase());
      const next = same && !it.equipped ? more(asWhole(same), 1, rules, e.item!.pieces) : settled({ ...e.item!, id: `story:${e.into!.toLowerCase()}`, name: e.into!, quantity: 1, equipped: it.equipped, at: it.at, yes: it.yes }, rules);
      // The rest of the stack stays as it was, in the pack.
      const rest = it.quantity > 1 ? fewer({ ...it, equipped: false, at: undefined }, 1, rules, it.pieces ? [it.pieces[0] ?? {}] : undefined) : undefined;
      s.inventory = s.inventory.flatMap((i) => (i === it ? [...(next.id === same?.id ? [] : [next]), ...(rest ? [rest] : [])] : i === same && next.id === same.id ? [next] : [i]));
      break;
    }
    case "lift": {
      const it = s.inventory.find((i) => i.name.toLowerCase() === e.itemName.toLowerCase());
      if (!it) break;
      const sound = asWhole(it);
      const next = settled({ ...sound, effects: (itemRules(sound).effects ?? []).filter((u) => !u.curse), veiled: it.veiled === "curse" ? undefined : it.veiled }, rulesFor(c));
      s.inventory = s.inventory.map((i) => (i === it ? next : i));
      break;
    }
    case "coins":
      s.coins = Math.max(0, (s.coins ?? 0) + e.delta);
      break;
    case "xp": {
      s.xp = (s.xp ?? 0) + e.amount;
      s.level = s.level ?? c.stats.level;
      if (e.up) {
        s.xp = Math.max(0, s.xp - e.up.cost);
        s.level += e.up.levels;
        growBars(s, c, e.up.bars);
        break;
      }
      // Each level up raises every bar's maximum, and its current value with it.
      while (s.level < 20 && s.xp >= oldNeed(s.level)) {
        s.xp -= oldNeed(s.level);
        s.level++;
        growBars(s, c, Object.fromEntries(resourceDefs(c).map((r) => [r.key, oldGain(c, r)])));
      }
      break;
    }
    case "grow":
      s.raised = { ...s.raised, [e.ability]: (s.raised?.[e.ability] ?? 0) + e.amount };
      growBars(s, c, e.bars);
      break;
    case "train":
      s.trained = { ...s.trained, [e.action]: (s.trained?.[e.action] ?? 0) + e.amount };
      s.skillsSpent = (s.skillsSpent ?? 0) + e.amount;
      break;
    case "uses":
      s.used = { ...s.used, [e.action]: clamp((s.used?.[e.action] ?? 0) - e.delta, 0, e.max) };
      break;
    case "learn":
      s.learned = [...(s.learned ?? []), e.action];
      s.skillsSpent = (s.skillsSpent ?? 0) + (e.cost ?? 0);
      break;
    case "relation":
      s.relations = { ...s.relations, [e.targetId]: clampScore((s.relations?.[e.targetId] ?? 0) + e.delta) };
      break;
    case "condition":
      s.conditions = e.add
        ? [...new Set([...s.conditions, e.condition])]
        : s.conditions.filter((x) => x.toLowerCase() !== e.condition.toLowerCase());
      if (!e.add) dropEffects(s, c, (x) => x.effect.name.toLowerCase() === e.condition.toLowerCase());
      break;
    case "effect": {
      // Laid on again: it starts over.
      const name = e.effect.name.toLowerCase();
      dropEffects(s, c, (x) => x.effect.id === e.effect.id);
      s.conditions = s.conditions.filter((x) => x.toLowerCase() !== name);
      if (e.change === "start") {
        const shift = shiftBars(s, c, barsUnder(e.effect.abilities, c, s));
        s.effects = [...(s.effects ?? []), { effect: e.effect, by: e.by, at: e.at, round: e.round, ...(Object.keys(shift).length && { shift }) }];
        s.conditions.push(name);
        // A maimed part lets go of what it held, and so do tied hands.
        const bad = e.effect.part ? letGo(c, s) : new Set<string>();
        if (bad.size) s.inventory = s.inventory.map((i) => (i.equipped && i.at?.some((k) => bad.has(k)) ? { ...i, equipped: false, at: undefined } : i));
      }
      break;
    }
  }
}

/**
 * Current HP/mana/inventory of every participant, from their joining state plus
 * the events on the active swipe of each message before `upto` (default: all).
 */
export function deriveStates(chat: Chat, characters: Record<ID, Character>, upto = chat.messages.length): States {
  const states: States = {};
  for (const p of chat.participants) {
    const c = characters[p.characterId];
    const st = structuredClone(p.state);
    // Inventory starts from the character as they are now, so editor changes reach chats already
    // running; what happened in the story (gains, losses, equipping) replays on top.
    if (c) st.inventory = dress(c, structuredClone(c.inventory));
    // Coins and level start from the character as they are now too; the story adds to them.
    st.coins = c?.coins ?? 0;
    st.level = c?.stats.level ?? 1;
    st.xp = c?.xp ?? 0;
    st.barBonus = {};
    states[p.characterId] = withAllResources(st, c);
  }
  for (const m of chat.messages.slice(0, upto)) {
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) applyEvent(states, e, characters);
  }
  return states;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

/**
 * An action requested by the player (via UI) or by the DM model.
 * Actor/target fields accept a character id or name.
 */
export type Action =
  /** detail: what exactly they do with it this time (the player's words). */
  /** on: which of the target's things it is for, when it removes defects. */
  | { kind: "cast"; actor: string; spell: string; target?: string; detail?: string; on?: string }
  | { kind: "use_item"; actor: string; item: string; target?: string; on?: string }
  /** One of the things that can be done with an item (lib/itemactions.ts), by its id or name. `how`: the player's own words for it. */
  | { kind: "item_action"; actor: string; item: string; action: string; target?: string; on?: string; quantity?: number; slot?: string; how?: string; /** Takes no turn. */ free?: boolean }
  /** What foes do who don't mean to kill: take hold of someone, lead them off, take what they carry (see lib/intent.ts). */
  | { kind: "grab" | "haul"; actor: string; target: string }
  | { kind: "snatch"; actor: string; target: string; what?: string }
  | { kind: "check"; actor?: string; ability?: Ability; label: string; dc?: number }
  /** An opposed roll: actor (with `ability`) against target (resisting with `resist`). */
  | { kind: "contest"; actor: string; target: string; ability: Ability; resist: Ability; label: string; /** A move of a match or a brawl (see lib/intent.ts). */ free?: boolean; /** What a thief is after, in their words. */ what?: string }
  /** A present character shows their wares: opens a trade card. actor = the seller. */
  | { kind: "trade"; actor: string }
  | { kind: "roll"; actor?: string; expression: string; label: string }
  | { kind: "damage"; target: string; amount: string | number; reason: string }
  /** An NPC/monster attacks a party member: attack roll vs AC, damage only on a hit. */
  | { kind: "enemy_attack"; attacker: string; target: string; damage: string; bonus?: number }
  | { kind: "heal"; target: string; amount: string | number; reason: string }
  /** Changes any resource by key or name, e.g. Stamina -5. Amount may be dice; a leading "-" spends. */
  | { kind: "resource"; target: string; resource: string; amount: string | number; reason: string }
  /** Eats, drinks or uses up something nobody was carrying, of a kind the world's bars go by ("food"). */
  | { kind: "consume"; actor: string; what: string; tag: string }
  | { kind: "gain_item"; actor: string; item: string; quantity?: number; description?: string; itemKind?: Item["kind"] }
  | { kind: "lose_item"; actor: string; item: string; quantity?: number; reason?: string }
  /** A close look at something found, to learn what it is and whether it's cursed. */
  | { kind: "inspect"; actor: string; item: string }
  /** Someone in the story takes the defects off one of their things: the one they brought, or the one picked out. */
  | { kind: "lift_curse"; actor: string; item?: string }
  /** Makes something by a recipe, so many times over (see lib/recipes.ts). */
  | { kind: "craft"; actor: string; recipe: string; times?: number }
  /** Repairs something with materials, at a workstation. `of`: whose it is, when not theirs. */
  | { kind: "fix"; actor: string; item: string; of?: string }
  /** Makes a weapon or armor a level better, with materials (lib/enchant.ts). */
  | { kind: "upgrade"; actor: string; item: string; of?: string }
  /** Puts the effect a gem holds into something. `over`: the enchantment to lose for it, by effect id. */
  | { kind: "enchant"; actor: string; item: string; of?: string; gem: string; over?: ID }
  /** Draws an effect (by id) out of something into a plain gem. It destroys the thing. */
  | { kind: "extract"; actor: string; item: string; of?: string; effect?: ID }
  /** Sits down over an item to work out what could be made with it. */
  | { kind: "discover"; actor: string; item: string }
  /** Sets to work on something that gives something (lib/gathering.ts), by id or name. `open`: only goes up to it. */
  | { kind: "gather"; actor: string; thing: string; open?: boolean }
  /** Takes a caught creature apart for what it leaves. */
  | { kind: "butcher"; actor: string; item: string }
  /** Somebody has repaired a thing of theirs. */
  | { kind: "mend"; actor: string; item?: string }
  /** Puts on / takes off clothing or armor, readies / stows a weapon. */
  | { kind: "equip"; actor: string; item: string; equipped: boolean; /** The slot picked for it, when it fits more than one. */ slot?: string }
  /** by: who brought it on them, when that matters (a charm). */
  | { kind: "condition"; actor: string; condition: string; add: boolean; by?: ID }
  /** detail: a one-line description, used when the place is new. */
  | {
      kind: "move";
      /** The part of the town it's in, when the map has none for it yet. */
      part?: string;
      location: string;
      detail?: string;
      /** For a new place: the one it's inside of (null = the world's own map). Unset = worked out from its name. */
      inside?: ID | null;
      /** For a new place: under a roof or the ground. */
      interior?: boolean;
      /** The group only gets as far as this stop on the way there. */
      stop?: { place: Location; isNew: boolean };
    }
  /** Short: time passes, nothing is restored. Long (the default): every bar back to its start. */
  /** all: the whole group does. watch: who stays awake over it; unset: whoever the group has for that. */
  | { kind: "rest"; actor: string; length?: "short" | "long"; all?: boolean; watch?: ID }
  /** Time passes or skips ahead: by an amount ("2 hours", "half an hour", "3 days") or until a part of the day ("Evening"). */
  | { kind: "wait"; amount?: string; until?: string; reason?: string }
  /** Coins change hands: a signed amount ("+20" received, "-5" paid); dice allowed. */
  | { kind: "coins"; actor: string; amount: string | number; reason: string }
  /** perLevel: the amount is per level of whoever gets it (quest and victory rewards), so it's the same share of a level at any level. */
  /** Puts attribute points where they say. */
  | { kind: "grow"; actor: string; add: Record<Ability, number>; /** Skill points: ranks by action id, and actions of the world to learn. */ train?: Record<ID, number>; learn?: ID[] }
  /** Someone is taught an action by someone who knows it, or by the world. */
  | { kind: "learn"; actor: string; action: string; from?: string }
  | { kind: "xp"; actor: string; amount: number; reason: string; perLevel?: boolean; source?: string[] }
  // Who is in the scene
  | { kind: "enter"; who: string }
  /** inside: as for move, when the destination is new. */
  | { kind: "access"; place: ID; open: boolean; reason?: string }
  | { kind: "leave"; who: string; destination?: string; inside?: ID | null; interior?: boolean }
  | { kind: "join_group"; who: string }
  /** Asking someone to come along. `pull`: what their own wishes add or take off. */
  | { kind: "invite"; actor: string; target: string; pull: number }
  | { kind: "leave_group"; who: string }
  | { kind: "dies"; who: string; reason?: string }
  // Background figures
  | { kind: "crowd_add"; name: string; detail?: string; tags?: string[]; behind?: boolean }
  | { kind: "crowd_note"; name: string; detail: string; /** Who they turn out to be. */ as?: string; tags?: string[] }
  | { kind: "crowd_leave"; name: string }
  /** Monsters appear: one from the world's bestiary by name, else an improvised one of that threat. */
  | { kind: "monster_add"; name: string; count?: number; threat?: Threat; detail?: string }
  /** How `actor` feels about `target` (a character, or the player) changes by `amount`. */
  | { kind: "relationship"; actor: string; target: string; amount: number; reason: string }
  /** Something of the surroundings turned on someone, as judged in lib/stunts.ts. need: the least their score must be. refused: why it can't be tried at all. */
  | { kind: "stunt"; actor: string; what: string; thing?: ID; targets: ID[]; ability: Ability; dc: number; need: number; dice?: string; effect?: ID; spent?: boolean; result: string; refused?: string }
  // Objects (see lib/things.ts)
  /** Something done with an object here, by its id or name. item: what they strike it with. */
  | { kind: "thing"; actor: string; thing: string; deed: Deed; item?: string }
  /** Things taken off someone who mustn't notice, one after the other. */
  /** Looks for what could be stolen off someone. */
  | { kind: "pocket"; actor: string; target: string }
  | { kind: "steal"; actor: string; target: string; take: { name: string; quantity: number; /** From their wares. */ ware?: boolean }[]; coins?: boolean; /** Slipped into their things instead. */ put?: { name: string; quantity: number }[] }
  /** Items and coins taken out of an object, off the ground or a body, and put there. `coins` > 0 takes. */
  | { kind: "swap"; actor: string; hold: ID; take?: { name: string; quantity: number }[]; put?: { name: string; quantity: number }[]; coins?: number; all?: boolean }
  /** The story shows an object in another state. */
  | { kind: "thing_now"; thing: ID; now: ThingChange; state?: string }
  /** The story brings up an object that wasn't known to be here. */
  /** `at`: where it stands, if that is somewhere else. `behind`: passed before the group moved on in the same message. */
  | { kind: "thing_add"; thing: Thing; at?: string; behind?: boolean }
  /** A building near here, told of but not gone to. */
  | { kind: "place_add"; name: string; detail?: string };

/** What a story can make of an object without anyone rolling for it. */
export type ThingChange = "open" | "closed" | "unlocked" | "lit" | "out" | "damaged" | "broken" | "gone" | "changed";

export interface ResolveContext {
  chat: Chat;
  characters: Record<ID, Character>;
  world?: World;
  /** State before these actions; mutated as actions resolve so later actions see earlier ones. */
  states: States;
  /** The world's item catalog: an item gained by its name arrives as a copy of it. */
  catalog?: CatalogItem[];
  /** The world's bestiary, for monsters the DM brings in. */
  bestiary?: Monster[];
  /** The in-game time the actions happen at (for "wait until evening"). Unset = the end of the chat. */
  now?: number;
  /** The round it is, when that isn't plain from the chat yet (your own turn, not written down). */
  round?: number;
  /**
   * These come from the player's own words, and this is what the story has said lately. They can take only what
   * is here or was spoken of: saying there's a crown on the floor doesn't put one there.
   */
  told?: string;
  /** What the model answered to the questions effects hang on. Unasked counts as no. */
  yes?: (question: string) => boolean;
  /** Which thing an effect that removes defects is for. */
  lifting?: string;
  /** You sneak while you do it, by these words or since before. */
  sneaks?: { group: boolean };
  /** Something may break into a rest or a journey: nobody has told yet that it went by quietly. */
  mayWake?: boolean;
}

/** How many of a creature the group can take on, going by its health now. */
function fairFor(ctx: ResolveContext, sheet: Monster, wanted: number): number {
  const group = ctx.chat.participants.filter((p) => p.characterId === ctx.chat.playerCharacterId || p.status === "group").flatMap((p) => {
    const st = ctx.states[p.characterId];
    return st ? [{ hp: st.resources[HP] ?? 0, level: levelOf(ctx, p.characterId) }] : [];
  });
  return fairNumber(sheet, wanted, group);
}

/**
 * What the game rolled comes into the scene: a card of its own, for the story
 * to tell. Only as many as bring the living here up to the number rolled, so
 * a place fills and empties, but never piles up. `leaving`: on their way out.
 */
export function turnUp(ctx: ResolveContext, { sheet, count }: { sheet: Monster; count: number }, leaving: ID[] = []): GameEvent[] {
  const here = ctx.chat.participants.filter((p) => p.monster && p.status === "scene" && !leaving.includes(p.characterId) && ctx.states[p.characterId] && ctx.characters[p.characterId] && !isDown(ctx.characters[p.characterId], ctx.states[p.characterId])).length;
  const level = levelNow(ctx);
  // After what the group can take on, or a harder level would bring no more than an easy one.
  const extra = sheet.threat !== "harmless" && GROUPS[sheet.threat] > 1 ? level.group : 0;
  const more = eased(ctx, sheet, Math.max(1, fairFor(ctx, sheet, count) + extra)) - here;
  return more <= 0 ? [] : comeForth(ctx.chat, ctx.world, sheet, more, { catalog: ctx.catalog }).map((instance) => ({ type: "monster", change: "spawn", instance, auto: true }));
}

const norm = (s: string) => s.trim().toLowerCase();

/** The adventure's difficulty. */
const levelNow = (ctx: Pick<ResolveContext, "chat" | "world">) => difficultyOf(ctx.chat, rulesOf(ctx.world));
/** Creatures, and whoever is against you in a fight: what the difficulty says of foes goes for them. */
const isFoe = (ctx: Pick<ResolveContext, "chat">, c: Character | undefined) => !!c && (isMonsterCharacter(c) || !!fightOf(ctx.chat)?.foes?.has(c.id));
/** What a blow of theirs comes to on this difficulty. */
const dealtBy = (ctx: Pick<ResolveContext, "chat" | "world">, c: Character | undefined, amount: number) => (isFoe(ctx, c) ? Math.max(1, Math.round((amount * levelNow(ctx).damage * mightOf(ctx.chat, c!.id)) / 100)) : amount);
/** Where nobody fights, no blow falls; a fight that is on already goes on. */
function mayStrike(ctx: Pick<ResolveContext, "chat" | "world">) {
  const level = levelNow(ctx);
  if (!level.combat && !fightOf(ctx.chat)) throw new NotInPartyError(`Nobody comes to blows on ${level.name}`);
}

const itemText = (i: Item) => `${i.effect ?? ""} ${i.description}`.toLowerCase();

/** The bars besides HP an item restores for someone, read from its text ("restores 10 mana"). */
export function otherBars(item: Item, c: Character): { key: string; amount: number }[] {
  return resourceDefs(c).flatMap((r) => {
    const m = r.key !== HP && itemText(item).match(new RegExp(`(\\d+)\\s*(?:${escapeRe(r.name.toLowerCase())}|${escapeRe(r.key)})`));
    return m ? [{ key: r.key, amount: Number(m[1]) }] : [];
  });
}

const HEALS = /\b(?:restor\w*|heal\w*|regain\w*|recover\w*)\s+(?:up to\s+)?(\d+d\d+(?:\s*\+\s*\d+)?)\s*(?:hit points?|hp|health)\b/;
/** The dice it heals with: its own, or those its words give. */
export const healDice = (item: Item): string | undefined => realDice(item.dice) ?? (item.kind === "consumable" ? itemText(item).match(HEALS)?.[1].replace(/\s/g, "") : undefined);

/** Whether using this item gives someone HP back. */
export const healsHp = (item: Item, c: Character): boolean =>
  itemRules(item).bars ? !!resourceDef(c, HP) && itemRules(item).bars!.some((b) => b.key === HP && !b.amount.startsWith("-")) : !!healDice(item) && /(hp|heal|health|restore)/.test(itemText(item)) && !!resourceDef(c, HP) && !otherBars(item, c).length;

/** The item name of a blow with no weapon. */
export const BARE_HANDS = "bare hands";

// ---------------------------------------------------------------------------
// Objects
// ---------------------------------------------------------------------------

/** The objects here with what these events have done to them so far. */
function sceneNow(ctx: Pick<ResolveContext, "chat" | "world">, events: GameEvent[]): SceneThings {
  const scene = deriveThings(ctx.chat, ctx.world);
  for (const e of events) applyThing(scene, e);
  return scene;
}

/** A try against the world that the dice went against. */
/** What is said when the way is closed; told apart by these words. */
export const offLimits = (name: string) => `${name} is off-limits`;
export const keptOut = (events: GameEvent[]) => events.flatMap((e) => (e.type === "note" && e.text.endsWith(" is off-limits") ? [e.text.slice(0, -" is off-limits".length)] : []))[0];
/** A try of any kind that came to nothing, moving something too heavy among them. */
export const cameToNothing = (e: GameEvent) => failedTry(e) || (e.type === "stunt" && !e.won);
export const failedTry = (e: GameEvent) => e.type === "roll" && / vs DC \d+: failure/.test(e.label);

/** Whether the story has spoken of such a thing lately. */
function spokenOf(item: string, told: string): boolean {
  const words = item.toLowerCase().match(/[a-z']{3,}/g) ?? [];
  const last = words.pop()?.replace(/s$/, "");
  const text = told.toLowerCase();
  // "The oilcloth bundle" is the thing wrapped in oilcloth: a word for any package goes by what it's of.
  return !!last && (text.includes(last) || (/^(bundle|parcel|package|packet|object|thing|item|piece|wrapping|pack)$/.test(last) && words.some((w) => w.length > 3 && text.includes(w))));
}

/** What a check gets added, before the die. */
function bonusFor(actor: Character | undefined, ability: Ability | undefined, label: string, ctx: ResolveContext) {
  const { amount, help } = actor ? helpFor(actor, ctx.states[actor.id], label, ctx.yes) : { amount: 0, help: undefined };
  const level = levelNow(ctx);
  // For you and yours only.
  const eased = actor && !isFoe(ctx, actor) && (actor.id === ctx.chat.playerCharacterId || ctx.chat.participants.some((p) => p.characterId === actor.id && p.status === "group")) ? level.checks : 0;
  return { amount, help, level, eased, mod: (actor && ability ? abilityMod(actor.stats.abilities[ability] ?? 10) : 0) + amount + eased };
}
/** What you add to a try at someone's pocket. */
export const stealBonus = (ctx: ResolveContext, me: Character) => bonusFor(asTheyAre(me, ctx.states[me.id]), "dex", STEAL_CHECK, ctx).mod;
const STEAL_CHECK = "Steal";
export const plantBonus = (ctx: ResolveContext, me: Character) => bonusFor(asTheyAre(me, ctx.states[me.id]), "dex", PLANT_CHECK, ctx).mod;
const PLANT_CHECK = "Plant";

/** What a merchant has out now: what was left of it, further back; fresh goods come in a day, not by leaving and coming back. */
function stockOf(seller: Character, ctx: ResolveContext, push: (e: GameEvent) => void): { wares: Ware[]; haggled?: boolean } {
  const visit = lastVisit(ctx.chat, seller.id, ctx.states);
  if (visit) {
    const since = (ctx.now ?? chatTime(ctx.chat, ctx.world)) - chatTime(ctx.chat, ctx.world, visit.at + 1);
    const stock = visit.wares.filter((w) => !w.own);
    if (since < calendarOf(ctx.world).hoursPerDay * 60 && (visit.open || visit.stolen || stock.length || visit.trades.length)) return { wares: stock, ...(visit.haggled !== undefined && { haggled: visit.haggled }) };
  }
  // A merchant with an empty till gets one, so they can buy what you sell.
  if (isMerchant(seller) && (ctx.states[seller.id]?.coins ?? 0) < 100)
    push({ type: "coins", actorId: seller.id, delta: 150 + Math.floor(Math.random() * 6) * 50, reason: THEIR_TILL });
  const wares = pickWares(seller, ctx.catalog ?? [], ctx.world);
  // Half the time they'll part with a recipe of their trade, too.
  const fresh = new Set(unknownRecipes(ctx.chat, ctx.world).map((r) => r.id));
  const me = ctx.chat.playerCharacterId;
  const scroll = Math.random() < 0.5 ? someScroll(merchantRecipes(seller, ctx.world, ctx.catalog ?? []).map((x) => x.recipe).filter((r) => fresh.has(r.id)), ctx.catalog ?? [], me && ctx.states[me] ? packsOf(ctx.chat, me, ctx.states) : []) : undefined;
  // Someone who enchants for a living has a gem or two that hold something; others now and then a thing that does.
  const goods = [...charged(wares, ctx.world), ...(isEnchanter(seller, craftingOf(ctx.world)) ? gemStock(ctx.world, ctx.catalog ?? [], 2) : []), ...(scroll ? [scroll] : [])];
  return { wares: goods.filter((w, i) => goods.findIndex((x) => x.name === w.name) === i) };
}

/** Someone who caught you keeps an eye on their things, for hours. */
function stillOnGuard(actor: Character, target: Character, ctx: ResolveContext, push: (e: GameEvent) => void): boolean {
  const left = actor.id === ctx.chat.playerCharacterId ? onGuard(ctx.chat, ctx.world, target.id, ctx.now) : 0;
  if (left) push({ type: "note", text: `${target.name} caught ${actor.name} stealing and is on guard: no chance of that for ${spanLabel(calendarOf(ctx.world), left)}` });
  return left > 0;
}

/** One thing after the other, until the first miss: that one stays where it is, and they know. */
function pickPockets(a: Extract<Action, { kind: "steal" }>, actor: Character, target: Character, ctx: ResolveContext, push: (e: GameEvent) => void) {
  if (actor.id === target.id || isDead(ctx.states[target.id])) return;
  if (stillOnGuard(actor, target, ctx, push)) return;
  const rules = rulesOf(ctx.world);
  const wares = (lastVisit(ctx.chat, target.id, ctx.states)?.wares ?? []).filter((w) => !w.own).map((w) => ({ ...w }));
  const known = strangersIn(ctx.chat, ctx.characters, ctx.world).get(target.id)?.depth ?? 3;
  const tries: ({ coins: true } | { name: string; ware?: boolean; mine?: boolean })[] = a.take.flatMap((l) => Array.from({ length: Math.min(99, Math.max(0, l.quantity)) }, () => ({ name: l.name, ware: l.ware })));
  if (a.coins) tries.push({ coins: true });
  for (const l of a.put ?? []) for (let k = 0; k < Math.min(99, l.quantity); k++) tries.push({ name: l.name, mine: true });
  // Those taken so far are in the adventure only once this is done.
  let taken = 0;
  for (const t of tries) {
    const st = ctx.states[target.id];
    if ("name" in t && t.mine) {
      const own = plantable(ctx, actor.id, rules).find((i) => i.name === t.name) ?? fuzzyFind(plantable(ctx, actor.id, rules), t.name);
      if (!own) {
        push({ type: "note", text: `${actor.name} has nothing like that to slip them` });
        continue;
      }
      const { dc } = stealDc(ctx, target, { ...own, equipped: false }, taken);
      const rolled: GameEvent[] = [];
      const { total } = rollCheck(actor, "dex", `${PLANT_CHECK} the ${own.name} on ${target.name}`, dc, ctx, rolled);
      rolled.forEach(push);
      if (total < dc) {
        push({ type: "caught", actorId: target.id, by: actor.id, planting: true });
        if (!isMonsterCharacter(target)) push({ type: "relation", actorId: target.id, targetId: actor.id, delta: CAUGHT_STEALING, reason: "caught with a hand in their things" });
        return;
      }
      plantEvents(actor, target, own).forEach(push);
      taken++;
      continue;
    }
    const ware = "name" in t && t.ware ? wares.find((w) => w.quantity > 0 && w.name.toLowerCase() === t.name.toLowerCase()) : undefined;
    const item: Item | undefined = ware ? { ...ware, id: "ware" } : "name" in t && !t.ware ? pocketsOf(ctx, target.id, rules).find((i) => i.name === t.name) ?? fuzzyFind(pocketsOf(ctx, target.id, rules), t.name) : undefined;
    if ("name" in t ? !item : !st.coins) {
      push({ type: "note", text: `${target.name} has nothing like that to take` });
      continue;
    }
    const { dc } = stealDc(ctx, target, item ?? "coins", taken);
    // Reaching blindly: it's told what it was once it's in your hand.
    const seen = ware ? true : item ? known >= 3 || (known >= 1 && item.equipped) : known >= 2;
    const name = !seen ? "something" : item ? `the ${item.name}` : "coins";
    const rolled: GameEvent[] = [];
    const { total } = rollCheck(actor, "dex", `${STEAL_CHECK} ${name} from ${target.name}`, dc, ctx, rolled);
    rolled.forEach(push);
    if (total < dc) {
      push({ type: "caught", actorId: target.id, by: actor.id });
      if (!isMonsterCharacter(target)) push({ type: "relation", actorId: target.id, targetId: actor.id, delta: CAUGHT_STEALING, reason: "caught stealing" });
      return;
    }
    const [lost, got] = takeEvents(target, actor, item ? { item } : { coins: st.coins });
    push(lost.type === "item" ? { ...lost, ...(ware && { ware: true as const }), ...(!ware && item?.equipped && { worn: true as const }) } : lost);
    push(got);
    if (ware) ware.quantity--;
    taken++;
  }
}

/** A d20 with an ability against a difficulty, and what helps or hinders them counted in. */
function rollCheck(actor: Character | undefined, ability: Ability | undefined, label: string, dc: number | undefined, ctx: ResolveContext, events: GameEvent[], extra = 0): { total: number; nat: number } {
  const { amount, help, level, eased, mod: own } = bonusFor(actor, ability, label, ctx);
  const mod = own + extra;
  const r = roll(`1d20${mod ? fmtMod(mod) : ""}`);
  const verdict = dc !== undefined ? ` vs DC ${dc}: ${r.total >= dc ? "success" : "failure"}` : "";
  const nat = r.rolls[0] === 20 ? " (natural 20!)" : r.rolls[0] === 1 ? " (natural 1)" : "";
  events.push({
    type: "roll",
    actorId: actor?.id,
    label: `${label}${ability ? ` (${attributeShort(ability, rulesOf(ctx.world))})` : ""}${help ? `, ${fmtMod(amount)} from ${help}` : ""}${eased ? `, ${fmtMod(eased)} from ${level.name}` : ""}${verdict}${nat}`,
    expression: r.expression,
    rolls: r.rolls,
    modifier: r.modifier,
    total: r.total,
  });
  return { total: r.total, nat: r.rolls[0] };
}

/** What's in it is settled the moment it can be seen: set by hand, or drawn now and kept. */
function settleInside(t: ThingNow, ctx: ResolveContext, push: (e: GameEvent) => void) {
  if (t.filled || !t.thing.holds) return;
  const me = ctx.chat.playerCharacterId;
  const inside = drawContents(t.thing, placeOf(ctx.chat, ctx.world, t.placeId), ctx.catalog ?? [], me && ctx.characters[me] ? levelOf(ctx, me) : 1, ctx.world, levelNow(ctx).loot / 100);
  if (!t.thing.contents) {
    inside.items.push(...writtenDown(ctx));
    const help = helpFound(ctx, inside.items, t.thing);
    if (help) inside.items.push(help);
  }
  push({ type: "thing", change: "hold", holdId: t.thing.id, items: inside.items, coins: inside.coins || undefined, fill: true });
}

/** It breaks: whatever was in it scatters over the floor. Nothing is left to look into. */
function smash(t: ThingNow, hurt: number | undefined, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  settleInside(t, ctx, push);
  const held = sceneNow(ctx, events).holds[t.thing.id];
  push({ type: "thing", change: "set", thingId: t.thing.id, name: t.thing.name, ...(hurt && { hurt, left: 0 }), broken: true, ...(held && (held.items.length || held.coins) && { spill: holdText(held) }) });
}

/** The weapon someone would swing at a door: the one in hand, else the heaviest they have. */
export function breaker(inventory: Item[], name?: string): Item | undefined {
  const arms = inventory.filter((i) => i.kind === "weapon");
  const size = (i: Item) => { const m = /(\d*)d(\d+)/.exec(i.dice ?? ""); return m ? (Number(m[1]) || 1) * Number(m[2]) : 0; };
  return (name && fuzzyFind(arms, name)) || arms.find((i) => i.equipped) || [...arms].sort((a, b) => size(b) - size(a))[0];
}

/** Someone turns the surroundings on their foes: one roll, and the turn is spent whether or not it works. */
function pullOff(a: Extract<Action, { kind: "stunt" }>, actor: Character, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  if (a.refused) throw new Error(a.refused);
  const targets = a.targets.flatMap((id) => (ctx.characters[id] && ctx.states[id] && !isDead(ctx.states[id]) ? [ctx.characters[id]] : []));
  if (!targets.length) throw new Error("There is nobody there to use it on");
  const has = actor.stats.abilities[a.ability] ?? 10;
  const mark = (won: boolean, weak?: boolean) =>
    push({ type: "stunt", actorId: actor.id, what: a.what, ...(a.thing && { thingId: a.thing }), placeId: ctx.chat.currentLocationId, targetIds: targets.map((t) => t.id), won, ...(weak && { weak }), result: weak ? `It takes ${attributeShort(a.ability, rulesOf(ctx.world))} ${a.need}, and ${actor.name} has ${has}` : a.result });
  if (has < a.need) return mark(false, true);
  const { total, nat } = rollCheck(actor, a.ability, `Use the ${a.what}`, a.dc, ctx, events);
  // A natural 20 always does it, a natural 1 never.
  const won = nat === 20 || (nat !== 1 && total >= a.dc);
  mark(won);
  if (!won) return;
  const amount = a.dice ? Math.max(1, amountOf(nat === 20 ? doubleDice(a.dice) : a.dice, `${cap(a.what)} damage`, actor.id, events)) : 0;
  targets.forEach((t, i) => {
    // The first bears the brunt of it.
    if (amount && resourceDef(t, HP)) push({ type: "hp", actorId: t.id, delta: -dealtBy(ctx, actor, Math.max(1, i ? Math.floor(amount / 2) : amount)), reason: a.what });
    if (a.effect && (i === 0 || !amount) && !isDown(t, ctx.states[t.id])) takeHold([{ effect: a.effect, when: "use" }], "use", actor, t, ctx, push, events);
  });
  const t = a.thing && thingsAt(sceneNow(ctx, events), ctx.chat.currentLocationId).find((x) => x.thing.id === a.thing);
  if (t && a.spent && !t.broken && !t.gone) smash(t, t.left, ctx, push, events);
}

/** Someone does something with an object here. */
function doDeed(a: Extract<Action, { kind: "thing" }>, actor: Character, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  const here = thingsAt(sceneNow(ctx, events), ctx.chat.currentLocationId);
  const t = here.find((x) => x.thing.id === a.thing) ?? named(here, a.thing, (x) => x.thing.name);
  if (!t) throw new Error(`There is no ${a.thing} here`);
  const x = t.thing;
  const it = theThing(x.name);
  const set = (e: Omit<Extract<GameEvent, { type: "thing"; change: "set" }>, "type" | "change" | "thingId" | "name">) => push({ type: "thing", change: "set", thingId: x.id, name: x.name, ...e });
  const inventory = ctx.states[actor.id]?.inventory ?? [];
  // Opened already: then it's looked into.
  const deed = a.deed === "open" && t.open && x.holds ? "search" : a.deed === "pick" && !t.locked && !t.open ? "open" : a.deed;
  if (t.jammed && deed === "pick") throw new Error(`The lock of ${it} is jammed: only a key or force will do now`);
  if (!deedsFor(t).includes(deed)) {
    if (t.broken) throw new Error(`${cap(it)} is broken`);
    if (deed === "light" || deed === "douse") throw new Error(x.light ? `${cap(it)} is ${t.lit ? "lit" : "out"} already` : `${cap(it)} can't be lit`);
    if (deed === "open" || deed === "close" || deed === "search") throw new Error(x.opens ? `${cap(it)} is ${t.open ? "open" : "closed"}` : `${cap(it)} doesn't open`);
    throw new Error(deed === "take" ? `${cap(it)} can't be carried off` : deed === "break" ? `${cap(it)} can't be broken` : `${cap(it)} isn't locked`);
  }
  switch (deed) {
    case "open": {
      const key = t.locked && x.key ? named(inventory, x.key, (i) => i.name) : undefined;
      if (t.locked && !key) throw new Error(`${cap(it)} is locked`);
      set({ open: true, ...(key && { locked: false, how: key.name }), look: x.holds || undefined });
      return settleInside(t, ctx, push);
    }
    case "search":
      set({ look: true });
      return settleInside(t, ctx, push);
    case "close":
      return set({ open: false });
    case "light":
    case "douse":
      return set({ lit: deed === "light" });
    case "pick": {
      const r = deedRoll(x, deed)!;
      const { total, nat } = rollCheck(actor, r.ability, r.label, r.dc, ctx, events);
      if (total >= r.dc) {
        set({ locked: false, open: true, look: x.holds || undefined });
        return settleInside(t, ctx, push);
      }
      if (nat === 1 || total <= r.dc - 8) set({ jammed: true });
      return;
    }
    case "break": {
      const r = deedRoll(x, deed)!;
      const arm = a.item && norm(a.item) === BARE_HANDS ? undefined : breaker(inventory, a.item);
      // Steel tells more than a shoulder; a heavy blow tells double.
      const { total, nat } = rollCheck(actor, r.ability, r.label, r.dc, ctx, events, arm ? 2 : 0);
      if (total < r.dc && nat !== 20) return;
      const hurt = Math.min(t.left ?? 1, 1 + (total >= r.dc + 5 ? 1 : 0) + (nat === 20 ? 1 : 0));
      const left = (t.left ?? 1) - hurt;
      return left <= 0 ? smash(t, hurt, ctx, push, events) : set({ hurt, left });
    }
    case "take": {
      const listed = catalogMatch(ctx.catalog ?? [], x.name);
      set({ gone: true, how: "taken" });
      const reads = noticeAt(ctx.chat, x.id);
      push({ type: "item", actorId: actor.id, itemName: x.name, delta: 1, reason: "taken", item: reads ? { name: x.name, description: x.text, kind: "misc", reads } : listed ? copyFields(listed) : { name: x.name, description: x.text, ...guessItem(x.name) } });
      return;
    }
  }
}

/** What the story made of an object. */
function becomes(t: ThingNow, now: ThingChange, state: string | undefined, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  const x = t.thing;
  const set = (e: Omit<Extract<GameEvent, { type: "thing"; change: "set" }>, "type" | "change" | "thingId" | "name">) => push({ type: "thing", change: "set", thingId: x.id, name: x.name, ...e });
  // A try that just failed stays failed, whatever the telling of it makes of it.
  const failed = [...ctx.chat.messages.slice(-3).flatMap((m) => m.swipes[m.activeSwipe]?.events ?? []), ...events].some((e) => e.type === "roll" && e.label.includes(x.name) && /: failure/.test(e.label));
  const shut = t.locked && failed;
  // A blow that was just counted is only being told: it doesn't land twice.
  const struck = ctx.chat.messages.slice(-4).some((m) => (m.role === "system" || m.role === "user") && (m.swipes[m.activeSwipe]?.events ?? []).some((e) => e.type === "thing" && e.change === "set" && e.thingId === x.id && e.hurt));
  if (now === "open" && x.opens && !t.open && !shut) {
    set({ open: true, ...(t.locked && { locked: false }), look: x.holds || undefined });
    settleInside(t, ctx, push);
  } else if (now === "closed" && x.opens && t.open && !t.broken) set({ open: false });
  else if (now === "unlocked" && t.locked && !shut) set({ locked: false });
  else if (now === "lit" && x.light && !t.lit && !t.broken) set({ lit: true });
  else if (now === "out" && x.light && t.lit) set({ lit: false });
  else if (now === "damaged" && t.left !== undefined && t.left > 1 && !failed && !struck) set({ hurt: 1, left: t.left - 1 });
  else if (now === "broken" && !t.broken && !failed && !struck) smash(t, t.left, ctx, push, events);
  else if (now === "gone") set({ gone: true });
  else if (now === "changed" && state?.trim() && norm(state) !== norm(t.state ?? "")) set({ state: cap(state.trim().slice(0, 40)) });
}

/** What's in a hold someone can reach now, and what it's called. Throws when they can't. */
export function reach(ctx: Pick<ResolveContext, "chat" | "characters" | "states" | "world">, scene: SceneThings, hold: ID): Hold & { name: string } {
  const place = ctx.chat.currentLocationId;
  const body = bodyIn(hold);
  if (body) {
    const c = ctx.characters[body];
    if (!c || !bodiesAt(ctx.chat, place, (id) => isDead(ctx.states[id])).includes(body)) throw new Error("They aren't lying here");
    return { name: c.name, items: (ctx.states[body]?.inventory ?? []).map((i) => ({ ...wareFields(i), quantity: i.quantity })), coins: ctx.states[body]?.coins ?? 0 };
  }
  const lies = scene.holds[hold] ?? { items: [], coins: 0 };
  const has = { ...lies, items: lies.items.map((w) => settled(w, rulesOf(ctx.world))) };
  if (isGround(hold)) {
    if (hold !== groundOf(place)) throw new Error("That lies somewhere else");
    return { ...has, name: "the ground" };
  }
  const t = thingsAt(scene, place).find((x) => x.thing.id === hold);
  if (!t) throw new Error("That isn't here");
  if (t.broken) throw new Error(`${cap(theThing(t.thing.name))} is broken`);
  if (!t.open || !t.thing.holds) throw new Error(`${cap(theThing(t.thing.name))} is ${t.locked ? "locked" : "closed"}`);
  return { ...has, name: theThing(t.thing.name) };
}

/** Items and coins between someone and what they can reach here. */
function swapGoods(a: Extract<Action, { kind: "swap" }>, actor: Character, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  const from = reach(ctx, sceneNow(ctx, events), a.hold);
  const body = bodyIn(a.hold);
  const take = a.all ? from.items.map((i) => ({ name: i.name, quantity: i.quantity })) : (a.take ?? []);
  const coins = a.all ? from.coins : (a.coins ?? 0) > 0 ? Math.min(a.coins!, from.coins) : (a.coins ?? 0);
  const where = isGround(a.hold) ? "" : from.name;
  const moved: Ware[] = [];
  const rules = rulesOf(ctx.world);
  for (const l of take) {
    const w = from.items.find((i) => norm(i.name) === norm(l.name));
    if (!w || l.quantity < 1 || l.quantity > w.quantity) throw new Error(`There is no ${l.quantity > 1 ? `${l.quantity} × ` : ""}${l.name} ${where ? "in" : "on"} ${from.name}`);
    // Whoever helps themselves takes the best of them.
    const source = (body && ctx.states[body]?.inventory.find((i) => norm(i.name) === norm(w.name))) || w;
    const given = handed(source, l.quantity, rules, wareFields, true, actor.id);
    moved.push({ ...given, quantity: -l.quantity });
    // Someone knows it on sight: only whether it's sound is still open.
    const seen = w.veiled === "all" && !veilOf(ctx.chat, ctx.characters, ctx.world).hides(w.name) && !events.some((e) => e.type === "thing" && e.change === "hold" && e.fill);
    push({ type: "item", actorId: actor.id, itemName: w.name, delta: l.quantity, reason: where ? `from ${where}` : "picked up", item: { ...given, ...(seen && { veiled: "curse" as const }) } });
    if (body) push({ type: "item", actorId: body, itemName: w.name, delta: -l.quantity, reason: `taken by ${actor.name}`, item: given });
  }
  for (const l of a.put ?? []) {
    const i = ctx.states[actor.id]?.inventory.find((x) => norm(x.name) === norm(l.name));
    if (!i || l.quantity < 1 || l.quantity > i.quantity) throw new Error(`${actor.name} has no ${l.quantity > 1 ? `${l.quantity} × ` : ""}${l.name}`);
    if (l.quantity >= i.quantity) mustComeOff(actor, i, ctx);
    const given = handed(i, l.quantity, rules, wareFields);
    moved.push({ ...given, quantity: l.quantity });
    push({ type: "item", actorId: actor.id, itemName: i.name, delta: -l.quantity, reason: where ? `left with ${where}` : "dropped" });
    if (body) push({ type: "item", actorId: body, itemName: i.name, delta: l.quantity, reason: `from ${actor.name}`, item: given });
  }
  if (coins) {
    if (coins < 0 && -coins > (ctx.states[actor.id]?.coins ?? 0)) throw new Error(`${actor.name} has only ${ctx.states[actor.id]?.coins ?? 0} coins`);
    push({ type: "coins", actorId: actor.id, delta: coins, reason: coins > 0 ? (where ? `from ${where}` : "picked up") : where ? `left with ${where}` : "dropped" });
    if (body) push({ type: "coins", actorId: body, delta: -coins, reason: coins > 0 ? `taken by ${actor.name}` : `from ${actor.name}` });
  }
  if (!moved.length && !coins) throw new Error(`There is nothing to take ${where ? "from" : "on"} ${from.name}`);
  if (!body) push({ type: "thing", change: "hold", holdId: a.hold, items: moved, ...(coins && { coins: -coins }) });
}

/** The game-log line for a swap. */
export function swapText(who: string, a: Pick<Extract<Action, { kind: "swap" }>, "take" | "put" | "coins" | "hold">, name: string): string {
  const c = a.coins ?? 0;
  const take = { items: a.take ?? [], coins: Math.max(0, c) };
  const put = { items: a.put ?? [], coins: Math.max(0, -c) };
  const ground = isGround(a.hold);
  const got = take.items.length || take.coins ? (ground ? `picks up ${holdText(take)}` : `takes ${holdText(take)} from ${name}`) : "";
  const left = put.items.length || put.coins ? (ground ? `drops ${holdText(put)}` : `leaves ${holdText(put)} ${bodyIn(a.hold) ? "with" : "in"} ${got ? "it" : name}`) : "";
  return `${who} ${[got, left].filter(Boolean).join(" and ")}.`;
}

/** Finds a character by id, full name, first name, or partial match. */
export function findByName(chars: Character[], who?: string): Character | undefined {
  if (!who) return undefined;
  const q = norm(who);
  return (
    chars.find((c) => c.id === who) ??
    chars.find((c) => norm(c.name) === q) ??
    chars.find((c) => norm(callName(c.name)) === q) ??
    chars.find((c) => norm(c.name).includes(q) || q.includes(norm(callName(c.name))))
  );
}

/** Finds someone present in the scene (the player, the group, or characters here). */
export function findParticipant(ctx: Pick<ResolveContext, "chat" | "characters">, who?: string): Character | undefined {
  const chars = ctx.chat.participants.filter(isPresent).map((p) => ctx.characters[p.characterId]).filter(Boolean);
  return findByName(chars, who);
}

const fuzzyFind = <T extends { name: string }>(list: T[], name: string) => {
  const q = norm(name);
  return list.find((x) => norm(x.name) === q) ?? list.find((x) => norm(x.name).includes(q) || q.includes(norm(x.name)));
};

/** The place a name in the story means, if the map has it. */
export function knownPlace(chat: Chat, world: World | undefined, name: string): Location | undefined {
  const all = chatPlaces(chat, world).filter((l) => !l.between?.spot || (l.id === chat.currentLocationId && norm(l.name) === norm(name)));
  const here = placeOf(chat, world, chat.currentLocationId);
  const around = (id?: ID): ID[] => { const up: ID[] = []; for (let l = all.find((x) => x.id === id); l && !up.includes(l.id); l = all.find((x) => x.id === l!.parentId)) up.push(l.id); return up; };
  const mine = around(here?.id);
  const m = chat.messages[chat.messages.length - 1];
  const said = ` ${norm(m?.swipes[m.activeSwipe]?.content ?? "")} `;
  // "The workshop" is a room of the building they're in or before, not of one across town: unless it's called
  // by all of a longer name, or they go back to it, or say whose it is.
  const elsewhere = (l: Location, q: string) => {
    const house = all.find((x) => x.id === l.parentId);
    if (!here || !house || mine.includes(l.id) || mine.includes(house.id) || (house.parentId && house.parentId === here.id) || !isInterior(all, house.id)) return false;
    // One that's closed to them isn't got around by finding another of its name out in the open.
    if (!isInterior(all, here.id) && barredBy(chat, world, l.id)) return false;
    if (norm(l.name) === norm(q) && norm(l.name).split(" ").length > 1) return false;
    return !/ (back|return|returns|again) /.test(said) && !norm(house.name).split(" ").some((w) => w.length > 3 && (said.includes(` ${w}`) || norm(q).includes(w)));
  };
  const find = (q: string) => {
    const places = all.filter((l) => !elsewhere(l, q));
    // Of two with the same name, the nearer one.
    const near = (l: Location) => around(l.id).filter((id) => mine.includes(id)).length;
    const same = places.filter((l) => norm(l.name) === norm(q)).sort((a, b) => near(b) - near(a));
    return same[0] ?? fuzzyFind(places, q);
  };
  return find(name) ?? find(placeName(name, here));
}
/** "Away", "home": no place in particular. */
export const isVague = (to: string | undefined) => !to || /^(away|off|out|elsewhere|somewhere|anywhere|home|gone|nowhere|the scene|the room)$/i.test(to.trim());

/**
 * Pulls a number or dice expression out of what the DM wrote: "2d6", "-5",
 * "0 (knocked the breath out)", "1d4 fire". Null when there is none
 * ("psychological trauma (no HP change)").
 */
export function parseAmount(amount: string | number): string | null {
  if (typeof amount === "number") return Number.isFinite(amount) ? String(Math.round(amount)) : null;
  const s = amount.replace(/\([^)]*\)/g, " ").toLowerCase();
  const m = s.match(/[-+]?\s*(?:\d*d\d+(?:\s*[-+]\s*(?:\d*d\d+|\d+(?!\s*d)))*|\d+)/);
  if (!m) return null;
  const expr = m[0].replace(/\s+/g, "");
  return /^[-+]?\d+$/.test(expr) || isDiceExpression(expr.replace(/^[-+]/, "")) ? expr : null;
}

/** Rolls/reads an amount. Unreadable or zero amounts are skipped quietly (nothing happened). */
function amountOf(amount: string | number, label: string, actorId: ID | undefined, events: GameEvent[]): number {
  const expr = parseAmount(amount);
  if (expr === null) throw new NotInPartyError(`No amount in "${amount}"`);
  if (/^[-+]?\d+$/.test(expr)) {
    if (Number(expr) === 0) throw new NotInPartyError("Zero amount");
    return Number(expr);
  }
  const sign = expr.startsWith("-") ? -1 : 1;
  const r = roll(expr.replace(/^[-+]/, ""));
  events.push({ type: "roll", actorId, label, expression: r.expression, rolls: r.rolls, modifier: r.modifier, total: r.total });
  return sign * r.total;
}

/** Torn clothes, fear, shame: not bodily harm, so no HP loss. */
const NOT_INJURY = /\b(cloth|clothing|clothes|garment|dress|shirt|blouse|skirt|robe|cloak|corset|bodice|torn away|ripped (off|away)|tears? (off|away)|no hp|trauma|psycholog|emotion|embarrass|humiliat|shame|fear|fright|shock|winded|breath|slap|spank|pinch|grope|shove|push|trip|stumbl|faceplant|sprawl|insult|mock|taunt|words?|remark)/i;
const INJURY =
  /\b(wound|injur|hurt|cut|slash|stab|gash|lacerat|burn|fire|flame|scorch|scald|bleed|blood|bruis|bite|claw|fang|sting|venom|poison|acid|frost|freez|lightning|thunder|struck|strike|hit|punch|kick|blow|smash|bash|club|mace|hammer|axe|sword|blade|dagger|knife|spear|arrow|bolt|shot|crush|fall|fell|pierc|impal|maul|gor|trampl|fractur|broke|break|explo|spell|magic|missile)/i;

/** "trauma" -> "traumatized": conditions read as states. */
const CONDITION_WORDS: Record<string, string> = {
  trauma: "traumatized", fear: "frightened", terror: "terrified", poison: "poisoned", exhaustion: "exhausted", fatigue: "fatigued",
  paralysis: "paralyzed", blindness: "blinded", deafness: "deafened", unconsciousness: "unconscious", confusion: "confused",
  sleep: "asleep", shock: "in shock", charm: "charmed", stun: "stunned", intoxication: "intoxicated", drunkenness: "drunk",
  arousal: "aroused", nausea: "nauseated", panic: "panicked", grief: "grieving", injury: "injured", bleed: "bleeding",
  restraint: "restrained", invisibility: "invisible", hunger: "hungry", embarrassment: "embarrassed", humiliation: "humiliated",
};
export const conditionWord = (c: string) => {
  const s = c.trim().replace(/\.$/, "");
  return CONDITION_WORDS[s.toLowerCase()] ?? s;
};

/** "a rusty dagger" -> "Rusty Dagger". */
const itemName = (s: string) => tidyName(s.replace(/^(a|an|the|some|her|his|their|my|your)\s+/i, ""));

/** Guesses what a found item is, so a picked-up dagger can be fought with. Whole words: a bowl is no bow, and a calendar no ale. */
const WEAPON_DICE: [RegExp, string][] = [
  [/\bgreat ?(sword|axe)s?\b|\b(maul|halberd)s?\b/, "2d6"],
  [/\b(longsword|battleaxe|warhammer|longbow|rapier)s?\b/, "1d8"],
  [/(sword|axe)s?\b|\b(hammer|mace|spear|(quarter)?staff|club|cudgel|(short|cross)?bow|scimitar|sabre|saber|trident|flail)s?\b/, "1d6"],
  [/\b(dagger|knife|dirk|stiletto|shiv|sling(shot)?|whip|\w*blade)s?\b|\bknives\b/, "1d4"],
];
const WEARABLE = /\b(shirt|blouse|dress|gown|cloak|robe|boots?|gloves?|hat|coat|tunic|trousers|pants|breeches|skirt|corset|bodice|stockings|belt|hood|scarf|jacket|vest|leathers|armou?r|mail|helm|helmet|bracers|gauntlets|shield|mask|veil|sash|lingerie|chemise|smallclothes|underclothes|sandals|shoes)\b/i;
export function guessItem(name: string): { kind: Item["kind"]; dice?: string } {
  const n = name.toLowerCase();
  for (const [re, dice] of WEAPON_DICE) if (re.test(n)) return { kind: "weapon", dice };
  if (WEARABLE.test(n)) return { kind: "armor" };
  if (/\b(potion|elixir|draught|tonic|salve|ration|\w*bread|wine|ale|scroll)s?\b/.test(n)) return { kind: "consumable" };
  return { kind: "misc" };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether a child is in the scene as it stands. */
const childAbout = (ctx: ResolveContext) => childHere(ctx.chat, ctx.characters, ctx.world);

/** Thrown when an action names someone outside the party (e.g. an NPC or monster), or a bar they don't have. */
class NotInPartyError extends Error {}

/** Where the group was before it came here, counting moves just now. */
function lastLeft(chat: Chat, events: GameEvent[]): ID | undefined {
  const moves = [...chat.messages.flatMap((m) => m.swipes[m.activeSwipe]?.events ?? []), ...events].flatMap((e) => (e.type === "move" ? [e.locationId] : []));
  const trail = [chat.start?.locationId, ...moves];
  const here = trail[trail.length - 1];
  return trail.reverse().find((id) => id && id !== here);
}

/** Told of in other words, the same creature: "a dark shape" where "something dark" was moving under the water. */
export function sameBeast(name: string, looks: string, i: MonsterInstance): boolean {
  if (sameName(name, i.name) || sameName(name, i.sheet.name)) return true;
  const own = `${i.sheet.name} ${i.sheet.description}`;
  if (i.name.includes(" ") && looks.toLowerCase().includes(i.name.toLowerCase())) return true;
  const enough = (looks.match(/\p{L}{4,}/gu) ?? []).length >= 5;
  const shared = Math.max(toldBy(looks, own), toldBy(own, looks));
  return enough && (shared >= 0.6 || (toldBy(name, i.sheet.name) >= 0.5 && shared >= 0.25));
}

/**
 * Resolves actions into events, validating against current state. Never throws.
 * `ignoreOutsiders`: silently skip actions aimed at non-party characters (the DM
 * often tries to damage monsters, whose HP isn't tracked) instead of noting them.
 */
export function resolveActions(
  actions: Action[],
  ctx: ResolveContext,
  opts: {
    ignoreOutsiders?: boolean;
    /**
     * Whose message this is. Characters cast spells and use items only on their
     * own turn, so cast/use_item for anyone else is dropped. null = narrator or
     * a background figure: no one's actions.
     */
    speakerId?: ID | null;
  } = {},
): GameEvent[] {
  const events: GameEvent[] = [];
  // Whatever goes by "Unknown cloak" is meant by its real name.
  const veil = veilOf(ctx.chat, ctx.characters, ctx.world);
  if (veil.any)
    actions = actions.map((a) => {
      const lines = (l?: { name: string; quantity: number }[]) => l?.map((x) => ({ ...x, name: veil.real(x.name) }));
      if ("who" in a && typeof a.who === "string") a = { ...a, who: veil.real(a.who) };
      if ("actor" in a && typeof a.actor === "string") a = { ...a, actor: veil.real(a.actor) } as Action;
      if ("target" in a && typeof a.target === "string") a = { ...a, target: veil.real(a.target) } as Action;
      return a.kind === "swap" ? { ...a, take: lines(a.take), put: lines(a.put) } : a.kind === "steal" ? { ...a, take: lines(a.take) ?? [], ...(a.put && { put: lines(a.put) }) } : { ...a, ...("item" in a && a.item && { item: veil.real(a.item) }), ...("on" in a && a.on && { on: veil.real(a.on) }) };
    });
  // What someone tries to steal from a creature that carries things is theirs when the roll says so, not before.
  const robbed = actions.flatMap((a) => {
    const from = a.kind === "contest" && a.label === "Steal" ? findParticipant(ctx, a.target) : undefined;
    return from && isMonsterCharacter(from) && lootOf(ctx.states[from.id], a.kind === "contest" ? a.what : "") ? [findParticipant(ctx, (a as { actor: string }).actor)?.id] : [];
  });
  if (robbed.length) actions = actions.filter((a) => a.kind !== "gain_item" || !robbed.includes(findParticipant(ctx, a.actor)?.id));
  // Pick-ups first, so "grabs the dagger and stabs" works in either order,
  // and drop a "lose" that just mirrors a "gain" of the same thing (the DM
  // often attributes the giver's loss to the receiver).
  const gained = actions.filter((a): a is Extract<Action, { kind: "gain_item" }> => a.kind === "gain_item");
  // How it fares isn't part of a creature's name, and one that is a creature is no background figure too.
  actions = actions.map((a) => (a.kind === "monster_add" && beastName(a.name) !== a.name ? { ...a, name: beastName(a.name), detail: [a.detail, a.name].filter(Boolean).join(", ") } : a));
  const beasts = [...actions.flatMap((a) => (a.kind === "monster_add" ? [a.name] : [])), ...(ctx.chat.monsters ?? []).filter((i) => ctx.chat.participants.some((p) => p.characterId === i.id && isPresent(p))).map((i) => i.sheet.name)];
  actions = actions.filter((a) => a.kind !== "crowd_add" || !beasts.some((n) => sameName(n, beastName(a.name))));
  // Someone who steps into the scene isn't an object as well.
  const figures = actions.flatMap((a) => (a.kind === "crowd_add" || a.kind === "monster_add" ? [a.name] : []));
  actions = actions.filter((a) => a.kind !== "thing_add" || !figures.some((n) => sameName(n, a.thing.name)));
  // What is told of on arriving stands at the new place: it comes after the move. What was passed before setting out stays behind.
  const moves = actions.some((a) => a.kind === "move");
  const behind = (a: Action) => (a.kind === "thing_add" || a.kind === "crowd_add") && !!a.behind;
  const there = (a: Action) => moves && a.kind === "thing_add" && !a.behind;
  const opens = (a: Action) => a.kind === "thing" || (a.kind === "thing_add" && !there(a)) || a.kind === "thing_now" || (moves && behind(a));
  // What the player tries comes before what they write comes of it.
  const tries = (a: Action) => ctx.told !== undefined && a.kind === "check";
  actions = [
    ...actions.filter(tries),
    // The lid comes off before anything is taken out.
    ...actions.filter(opens),
    ...gained,
    ...actions.filter(
      (a) =>
        !opens(a) &&
        !there(a) &&
        !tries(a) &&
        a.kind !== "gain_item" &&
        !(a.kind === "lose_item" && gained.some((g) => norm(g.actor) === norm(a.actor) && (norm(g.item).includes(norm(a.item)) || norm(a.item).includes(norm(g.item))))),
    ),
    ...actions.filter(there),
  ];
  if (opts.speakerId !== undefined) {
    actions = actions.filter((a) => {
      // A character's message holds only their own checks (others roll on their turn; the narrator may call for anyone's).
      // Feelings change only in the feeler's own message, where they show them (not the narrator's, the crowd's or yours).
      if (a.kind === "relationship") return !!opts.speakerId && findParticipant(ctx, a.actor)?.id === opts.speakerId;
      if (a.kind === "check") return !opts.speakerId || !a.actor || !findParticipant(ctx, a.actor) || findParticipant(ctx, a.actor)?.id === opts.speakerId;
      if (a.kind !== "cast" && a.kind !== "use_item") return true;
      if (opts.speakerId === null) return false;
      return findParticipant(ctx, a.actor)?.id === opts.speakerId;
    });
  }
  // Everyone as they are now, with what's on them counted in.
  const given = ctx;
  ctx = { ...ctx, characters: Object.fromEntries(Object.entries(ctx.characters).map(([id, c]) => [id, asTheyAre(c, ctx.states[id])])) };
  // Time skips last: a journey or a rest in the same message already passes the time.
  actions = [...actions.filter((a) => a.kind !== "wait"), ...actions.filter((a) => a.kind === "wait")];
  const push = (told: GameEvent) => {
    const e = pulled(ctx, told);
    if (!e) return;
    events.push(e);
    applyEvent(ctx.states, e, ctx.characters);
  };

  // Coins handed over in someone's own message come out of their purse: the DM tends to list only
  // the receiver ("hands Lyra twenty coins"). Only when nobody is already paying that sum, and they can.
  const speaker = opts.speakerId ? ctx.characters[opts.speakerId] : undefined;
  if (speaker) {
    const coinActs = actions.filter((a): a is Extract<Action, { kind: "coins" }> => a.kind === "coins");
    const sum = (a: Extract<Action, { kind: "coins" }>) => Number(String(a.amount).replace(/[^\d-]/g, "")) || 0;
    for (const a of coinActs) {
      const n = sum(a);
      const to = findParticipant(ctx, a.actor);
      if (n <= 0 || !to || to.id === speaker.id || coinActs.some((b) => sum(b) === -n)) continue;
      const have = ctx.states[speaker.id]?.coins ?? 0;
      if (have >= n) actions.push({ kind: "coins", actor: speaker.name, amount: `-${n}`, reason: `given to ${to.name}` });
      else {
        actions = actions.filter((x) => x !== a);
        push({ type: "note", text: `${speaker.name} has only ${have} coin${have === 1 ? "" : "s"} to give, not ${n}` });
      }
    }
  }

  // Someone paying more than they have pays nothing, so nobody receives it either.
  for (const pay of actions.filter((a): a is Extract<Action, { kind: "coins" }> => a.kind === "coins")) {
    const n = Number(String(pay.amount).replace(/[^\d-]/g, "")) || 0;
    const payer = n < 0 ? findParticipant(ctx, pay.actor) : undefined;
    if (!payer || (ctx.states[payer.id]?.coins ?? 0) >= -n) continue;
    actions = actions.filter((a) => a.kind !== "coins" || a === pay || Number(String(a.amount).replace(/[^\d-]/g, "")) !== -n);
  }

  // Coins you say you pick up come out of what's here; ones nobody spoke of aren't there.
  if (ctx.told !== undefined) {
    const amounts = actions.flatMap((a) => (a.kind === "coins" ? [Number(String(a.amount).replace(/[^\d-]/g, "")) || 0] : []));
    actions = actions.flatMap((a): Action[] => {
      const n = a.kind === "coins" ? Number(String(a.amount).replace(/[^\d-]/g, "")) || 0 : 0;
      if (a.kind !== "coins" || n <= 0 || amounts.includes(-n) || findParticipant(ctx, a.actor)?.id !== ctx.chat.playerCharacterId) return [a];
      const hold = coinsHere(sceneNow(ctx, events), ctx.chat.currentLocationId);
      if (hold) return [{ kind: "swap", actor: a.actor, hold, coins: n }];
      if (/\b(coins?|gold|silver|copper|purse|pouch|pay(ment)?|reward|price)\b/i.test(ctx.told!)) return [a];
      push({ type: "note", text: "There are no coins here to take" });
      return [];
    });
  }

  // One blow per person per message: the DM sometimes lists the same hit several times.
  const struck = new Set<string>();
  actions = actions.filter((a) => {
    if (a.kind !== "damage") return true;
    const key = findParticipant(ctx, a.target)?.id ?? norm(a.target);
    if (struck.has(key)) return false;
    struck.add(key);
    return true;
  });

  let failed = false;
  for (const a of actions) {
    const before = events.length;
    // The hatch held: nobody has climbed down through it, or taken what lies below.
    if (failed && (a.kind === "move" || a.kind === "gain_item")) {
      const text = `It didn't work, so ${a.kind === "move" ? `nobody gets to ${a.location}` : `${a.item} stays out of reach`}`;
      if (a.kind === "gain_item" || norm(a.location) !== norm(placeOf(ctx.chat, ctx.world, ctx.chat.currentLocationId)?.name ?? "")) push({ type: "note", text });
      continue;
    }
    const snapshot = structuredClone(ctx.states);
    try {
      resolveOne(a, ctx, push, events);
    } catch (err) {
      // Roll back partial results (e.g. mana spent on a heal aimed at an NPC).
      events.length = before;
      for (const id of Object.keys(ctx.states)) ctx.states[id] = snapshot[id];
      if (err instanceof NotInPartyError && opts.ignoreOutsiders) continue;
      push({ type: "note", text: err instanceof Error ? err.message : String(err) });
    }
    // Stopped on the way: whatever they meant to do there has to wait.
    if (a.kind === "move" && events.slice(before).some((e) => e.type === "spawn" && e.ambush)) break;
    if (ctx.told !== undefined && (a.kind === "thing" || (a.kind === "check" && /^(Athletics|Acrobatics|Sleight of hand)\b/.test(a.label)))) failed ||= events.slice(before).some((e) => failedTry(e));
  }

  injuries(ctx, events, push);
  fallen(ctx, events, push);
  // Places found and figures added along the way count for whatever is resolved next.
  given.chat = ctx.chat;
  return setApart(events);
}

/**
 * What HP lost in these events brings: a non-player character at 0 falls
 * unconscious (dying takes the DM saying so), a monster is slain, and effects
 * that a blow ends are over.
 */
function fallen(ctx: ResolveContext, events: GameEvent[], push: (e: GameEvent) => void) {
  const hurt = new Set(events.filter((e) => e.type === "hp" && e.delta < 0).map((e) => (e as { actorId: ID }).actorId));
  for (const id of hurt) {
    const c = ctx.characters[id];
    for (const a of ctx.states[id]?.effects ?? [])
      if (a.effect.breaks && !events.some((e) => e.type === "effect" && e.actorId === id && e.effect.id === a.effect.id)) push({ type: "effect", change: "end", actorId: id, effect: a.effect, at: a.at, round: a.round, reason: "hurt" });
    if (id === ctx.chat.playerCharacterId || !c || !isDown(c, ctx.states[id])) continue;
    if (events.some((e) => e.type === "scene" && e.characterId === id && e.change === "die")) continue;
    if (isMonsterCharacter(c)) {
      if (!ctx.states[id].conditions.includes(DEAD)) {
        push({ type: "scene", change: "die", characterId: id, reason: "slain", locationId: ctx.chat.currentLocationId });
        victory(ctx, push, c);
      }
      continue;
    }
    if (ctx.states[id].conditions.some((x) => norm(x) === "unconscious")) continue;
    push({ type: "condition", actorId: id, condition: "unconscious", add: true });
  }
}

/** Carries the rules forward to the end of the story: what time and rounds did to everyone since they last were. */
export function catchUp(ctx: ResolveContext): GameEvent[] {
  const events: GameEvent[] = [];
  const push = (told: GameEvent) => {
    const e = pulled(ctx, told);
    if (!e) return;
    events.push(e);
    applyEvent(ctx.states, e, ctx.characters);
  };
  passTime({ ...ctx, dayMinutes: calendarOf(ctx.world).hoursPerDay * 60, still: childAbout(ctx) ? ofDesire : undefined, burst: (i, holder) => goOff(i, holder, [holder], ctx, push, events), loose: burning(ctx, push, events) }, { at: ctx.now ?? chatTime(ctx.chat, ctx.world), round: roundsOf(ctx.chat) }, push);
  fallen(ctx, events, push);
  for (const e of notices(ctx.chat, ctx.characters, ctx.states, ctx.world, ctx.now ?? chatTime(ctx.chat, ctx.world))) push(e);
  return setApart(events, true);
}

/** Lays an effect on someone. What only changes bars and leaves nothing behind just does that. */
function layOn(effect: Effect, target: Character, by: ID | undefined, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  if (!ctx.states[target.id] || isDead(ctx.states[target.id])) return;
  if (effect.lifts) {
    const one = effect.liftsAll ? undefined : toLift(target, ctx.states[target.id], ctx.lifting).item;
    if (effect.liftsAll || one) liftCurses(target, ctx, push, one);
  }
  if (effect.restores) {
    const { key, amount } = effect.restores;
    const items = inNeed(ctx.states[target.id].inventory, key, rulesOf(ctx.world));
    const one = (ctx.lifting && fuzzyFind(items, ctx.lifting)) || items[0];
    if (one) changeItemBar(wearing(target, one.name, ctx, push), key, amount, effect.name, "worst");
  }
  if (!effect.every) for (const b of effect.bars ?? []) changeBar(b, target, effect.name, push, events);
  if (effect.lasts === "once") return;
  push({ type: "effect", change: "start", actorId: target.id, effect, by: by === target.id ? undefined : by, at: ctx.now ?? chatTime(ctx.chat, ctx.world), round: ctx.round ?? roundsOf(ctx.chat) });
}

/** Effects laid on someone by the game itself. */
export function layAll(uses: EffectUse[], target: Character, ctx: ResolveContext): GameEvent[] {
  const events: GameEvent[] = [];
  const push = (e: GameEvent) => {
    events.push(e);
    applyEvent(ctx.states, e, ctx.characters);
  };
  for (const u of uses) {
    const effect = effectOf(u, rulesOf(ctx.world));
    if (effect && !(childAbout(ctx) && ofDesire(effect))) layOn(effect, target, undefined, ctx, push, events);
  }
  return events;
}

/** A bar filled or drained by rule. Someone without that bar is left alone. */
function changeBar(b: BarChange, target: Character, reason: string, push: (e: GameEvent) => void, events: GameEvent[]) {
  const def = resourceDef(target, b.key);
  if (!def) return;
  const amount = amountOf(b.amount, `${reason} ${def.name}`, target.id, events);
  if (amount) push(resourceEvent(target.id, b.key, amount, reason));
}

/** The effects an item or action brings when it takes hold of someone. */
function takeHold(uses: EffectUse[] | undefined, when: EffectUse["when"], from: Character, target: Character | undefined, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  const rules = rulesOf(ctx.world);
  for (const u of uses ?? []) {
    const effect = u.when === when ? effectOf(u, rules) : undefined;
    const whom = u.self ? from : target;
    if (effect && u.chance !== undefined && Math.random() * 100 >= u.chance) continue;
    if (effect && whom && (!u.only?.trim() || ctx.yes?.(u.only.trim()))) layOn(effect, whom, from.id, ctx, push, events);
  }
}

/** Before anything is paid or used up: whether what removes a defect has one to remove. Says so when it hasn't. */
function nothingToLift(uses: EffectUse[] | undefined, more: boolean, from: Character, target: Character, on: string | undefined, ctx: ResolveContext, push: (e: GameEvent) => void): boolean {
  const rules = rulesOf(ctx.world);
  if (!liftsOne(uses, rules)) return false;
  const u = uses!.find((x) => liftsOne([x], rules))!;
  const whom = u.self ? from : target;
  const { problem } = toLift(whom, ctx.states[whom.id], on);
  // What does something else as well can be used for that.
  if (!problem || ((more || uses!.length > 1) && !on && !knownDefects(ctx.states[whom.id]).length)) return false;
  push({ type: "note", text: problem });
  return true;
}

/** The same for what repairs or refills one thing. */
function nothingToRestore(uses: EffectUse[] | undefined, more: boolean, from: Character, target: Character, on: string | undefined, ctx: ResolveContext, push: (e: GameEvent) => void): boolean {
  const rules = rulesOf(ctx.world);
  const r = restoring(uses, rules);
  if (!r || more || uses!.length > 1) return false;
  const whom = uses!.some((u) => u.self) ? from : target;
  const items = inNeed(ctx.states[whom.id].inventory, r.key, rules);
  if (on ? fuzzyFind(items, on) : items.length) return false;
  const bar = rules.itemBars?.find((b) => b.key === r.key);
  push({ type: "note", text: on ? `The ${on} doesn't need that` : `${whom.name} carries nothing that is short of ${bar?.name.toLowerCase() ?? r.key}` });
  return true;
}

/** Someone's item, for its bars to change. */
const wearing = (c: Character, name: string, ctx: ResolveContext, push: (e: GameEvent) => void) => ({ burst: (i: Item) => goOff(i, c, [c], ctx, push, { push } as unknown as GameEvent[]), item: () => ctx.states[c.id]?.inventory.find((i) => i.name === name), who: c.id, rules: rulesOf(ctx.world), catalog: ctx.catalog, push });

/** What it takes to get clear of something that goes off nearby. */
const CLEAR_DC = 12;
const HEALING = /\b(heal\w*|restor\w*|cur(e|es|ing)|mend\w*)\b/i;
/** Something goes off: what it does by rule, and its dice as damage, to everyone it reaches. `clear`: they may get clear of it. */
function goOff(i: Item | Ware, by: Character | undefined, reached: Character[], ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[], clear = false) {
  const rules = itemRules(i as Item);
  push({ type: "note", text: `The ${veilOf(ctx.chat, ctx.characters, ctx.world).item(i as Item).name} goes off${by && reached.includes(by) ? ` on ${by.name}` : ""}` });
  for (const c of reached) {
    if (isDead(ctx.states[c.id])) continue;
    if (clear && rollCheck(c, "dex", `Get clear of the ${i.name}`, CLEAR_DC, ctx, events).total >= CLEAR_DC) continue;
    const dice = realDice(i.dice);
    if (dice && resourceDef(c, HP) && !rules.bars?.some((b) => b.key === HP) && !HEALING.test(i.effect ?? "")) push({ type: "hp", actorId: c.id, delta: -dealtBy(ctx, by, Math.max(1, Math.abs(amountOf(dice, `${i.name} damage`, c.id, events)))), reason: i.name });
    for (const b of rules.bars ?? []) changeBar(b, c, i.name, push, events);
    for (const when of ["use", "hit"] as const) takeHold(rules.effects, when, by ?? c, c, ctx, push, events);
  }
}

/** What burns down where it lies, with nobody holding it: dropped, or left in a chest. */
function burning(ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]): { keys: string[]; tick: (rounds: number, counted: string[]) => void } {
  const rules = rulesOf(ctx.world);
  const lying = Object.entries(deriveThings(ctx.chat, ctx.world).holds).flatMap(([hold, h]) =>
    h.items.flatMap((w) => (w.pieces ?? []).filter(isOn).flatMap((p) => barsOn(w, rules).flatMap((b) => (b.round && timeRuns(w as Item, b, rules) ? [{ hold, w, p, b }] : [])))),
  );
  return {
    keys: [...new Set(lying.map((x) => x.b.key))],
    tick: (rounds, counted) => {
      for (const { hold, w, p, b } of rounds > 0 ? lying.filter((x) => counted.includes(x.b.key)) : []) {
        const left = burnDown(p, b, rounds);
        const { pieces: _p, quantity: _q, ...rest } = w;
        push({ type: "thing", change: "hold", holdId: hold, items: [{ ...rest, pieces: [p], quantity: -1 }, ...(left ? [{ ...rest, pieces: [left], quantity: 1 }] : [])] });
        if (left || b.empty !== "bursts") continue;
        // Nobody is hurt by what goes off where they no longer are.
        if (hold !== groundOf(ctx.chat.currentLocationId)) continue;
        goOff(w, undefined, ctx.chat.participants.filter((x) => isPresent(x)).map((x) => ctx.characters[x.characterId]).filter(Boolean), ctx, push, events, true);
      }
    },
  };
}

/** A blow tells on one thing they have on. Not in a match or a brawl: nobody means harm by those. */
function takesBlow(target: Character, ctx: ResolveContext, push: (e: GameEvent) => void) {
  if (["spar", "brawl"].includes(fightOf(ctx.chat)?.intent?.aim ?? "")) return;
  const on = (ctx.states[target.id]?.inventory ?? []).filter((i) => i.equipped && !i.out && barsOn(i, rulesOf(ctx.world)).some((b) => b.struck) && i.kind !== "weapon");
  const one = on[Math.floor(Math.random() * on.length)];
  if (one) wearDown(wearing(target, one.name, ctx, push), "struck");
}

/** Ends the defects of one thing someone carries, or of everything. */
function liftCurses(c: Character, ctx: ResolveContext, push: (e: GameEvent) => void, only?: string) {
  for (const i of [...(ctx.states[c.id]?.inventory ?? [])]) if (cursesOf(i).length && (!only || norm(i.name) === norm(only))) push({ type: "lift", actorId: c.id, itemName: i.name });
}

/** Throws when something on them won't come off. */
function mustComeOff(actor: Character, item: Item, ctx: ResolveContext) {
  if (boundTo(item, rulesOf(ctx.world)) && !isDead(ctx.states[actor.id])) throw new Error(`${actor.name} can't ${item.kind === "weapon" || fitOf(item) === "hand" ? "let go of" : "take off"} the ${item.name}: it won't come loose`);
}

/** Whether these are someone the group shares what it knows with. */
const oneOfUs = (ctx: ResolveContext, id: ID) => id === ctx.chat.playerCharacterId || ctx.chat.participants.some((p) => p.characterId === id && p.status === "group");

/** Using something nobody knows may tell what it is, once until they've slept. */
function learnByUse(actor: Character, item: Item, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  const veil = veilOf(ctx.chat, ctx.characters, ctx.world);
  if (item.veiled !== "all" || !veil.hides(item.name) || !oneOfUs(ctx, actor.id) || triedAlready(ctx.chat, actor.id, item.name, "use")) return;
  if (events.some((e) => e.type === "identify" && e.itemName === item.name)) return;
  const dc = inspectDc(item, true);
  const won = rollCheck(actor, witsKey(rulesOf(ctx.world)), `Work out the ${item.name}`, dc, ctx, events).total >= dc;
  push({ type: "identify", actorId: actor.id, itemName: item.name, how: "use", won, as: veil.item(item).name });
}

/** Now and then a recipe nobody knows yet lies among what's found. */
function writtenDown(ctx: Pick<ResolveContext, "chat" | "characters" | "world" | "catalog" | "states">): Ware[] {
  const me = ctx.chat.playerCharacterId;
  if (!me || !ctx.states[me] || Math.random() * 100 >= craftingOf(ctx.world).scrolls) return [];
  const one = someScroll(unknownRecipes(ctx.chat, ctx.world), ctx.catalog ?? [], packsOf(ctx.chat, me, ctx.states), levelOf(ctx, me));
  return one ? [one] : [];
}

/** The workstations that stand here and still can be used. */
const stationsHere = (ctx: ResolveContext, events: GameEvent[]) => thingsAt(sceneNow(ctx, events), ctx.chat.currentLocationId).flatMap((t) => (t.broken || t.gone ? [] : (stationOf(t.thing, craftingOf(ctx.world)) ?? [])));
const useUp = (takes: Take[], reason: string, push: (e: GameEvent) => void) => {
  for (const t of takes) push({ type: "item", actorId: t.who, itemName: t.name, delta: -t.quantity, reason });
};
const short = (lines: ReturnType<typeof gather>["lines"]) => lines.filter((l) => l.have < l.need).map((l) => `${l.need} ${partName(l.part)} (${l.have} at hand)`).join(", ");

/** Makes something by a recipe. The dice say whether it comes out, the packs pay for it. */
function craft(a: Extract<Action, { kind: "craft" }>, actor: Character, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  const crafting = craftingOf(ctx.world);
  const catalog = ctx.catalog ?? [];
  const all = recipesOf(ctx.world);
  const recipe = all.find((r) => r.id === a.recipe) ?? named(all, a.recipe, (r) => r.name);
  const makes = recipe && makesOf(recipe, catalog);
  if (!recipe || !makes) throw new Error(`There is no way to make ${a.recipe}`);
  if (fightOf(ctx.chat)) throw new Error("Not in the middle of a fight");
  if (!knownRecipes(ctx.chat, ctx.world).includes(recipe)) throw new Error(`Nobody here knows how to make ${recipe.name}`);
  const station = recipe.station ? crafting.stations.find((s) => s.key === recipe.station) : undefined;
  if (station && !stationsHere(ctx, events).some((s) => s.key === station.key)) throw new Error(`Making ${recipe.name} takes a ${station.name.toLowerCase()}, and there is none here`);
  const packs = packsOf(ctx.chat, actor.id, ctx.states);
  const times = Math.max(1, Math.min(a.times ?? 1, Math.max(1, timesOver(recipe.parts, packs, catalog))));
  const got = gather(recipe.parts, packs, catalog, times);
  if (!got.ok) throw new Error(`${recipe.name} takes ${short(got.lines)}`);
  const fee = (recipe.coins ?? 0) * times;
  if (fee > (ctx.states[actor.id].coins ?? 0)) throw new Error(`${recipe.name} takes ${fee} coins`);
  let won = true;
  let fine = false;
  if (crafting.rolls && rarityOf(makes.rarity).key !== "common") {
    const dc = recipeDc(recipe, makes);
    const r = rollCheck(actor, recipeAbility(recipe, rulesOf(ctx.world)), `Make ${recipe.name}`, dc, ctx, events);
    won = r.total >= dc;
    fine = won && (r.nat === 20 || r.total >= dc + FINE);
  }
  const before = packs.flatMap((p) => p.items);
  useUp(won ? got.takes : spoiled(got.takes), won ? `made into ${recipe.name}` : "spoiled", push);
  if (fee) push({ type: "coins", actorId: actor.id, delta: -fee, reason: `making ${recipe.name}` });
  const count = recipe.count * times;
  // What lasts lasts longer; of what doesn't, there's one more.
  // An enchanted gem is the plain one that went into it, with the effect in it.
  const stone = recipe.made?.bears && got.takes.map((t) => ctx.states[t.who].inventory.find((i) => i.name === t.name) ?? before.find((i) => i.name === t.name)).find((i) => i && isHolder(i, crafting, catalog));
  const fields = stone ? gemWith({ ...stone, quantity: 1 }, recipe.made!.bears!, rulesOf(ctx.world)) : copyFields(makes);
  const like = { ...fields, id: "", quantity: 1 } as Item;
  const lasting = fine && count === 1 ? barsOn(like, rulesOf(ctx.world)).find((b) => b.repair) : undefined;
  const name = lasting ? `Fine ${makes.name}` : fields.name;
  const made = count + (fine && !lasting ? 1 : 0);
  push({ type: "craft", actorId: actor.id, recipeId: recipe.id, name, count: made, won, ...(fine && { fine }), ...(station && { station: station.name }) });
  if (won) {
    push({ type: "item", actorId: actor.id, itemName: name, delta: made, reason: "made", item: { ...fields, name, ...(lasting && { gauges: { ...makes.gauges, [lasting.key]: Math.round(lasting.max * 1.3) }, value: Math.round((makes.value || 1) * 1.3) }) } });
    const left = recipe.leaves && makesOf(recipe.leaves, catalog);
    if (left) push({ type: "item", actorId: actor.id, itemName: left.name, delta: recipe.leaves!.count * times, reason: "left over", item: copyFields(left) });
  }
  if (recipe.minutes) push(timeEvent(recipe.minutes * times, `making ${recipe.name}`));
}

/** Has one go at a gathering spot: a tool, a roll, and everything it gives rolled by itself. */
function gatherFrom(a: Extract<Action, { kind: "gather" }>, actor: Character, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  const g = gatheringOf(ctx.world);
  const rules = rulesOf(ctx.world);
  const catalog = ctx.catalog ?? [];
  const here = thingsAt(sceneNow(ctx, events), ctx.chat.currentLocationId).filter((t) => !t.broken && spotOf(t.thing, g));
  const t = here.find((x) => x.thing.id === a.thing) ?? named(here, a.thing, (x) => x.thing.name);
  if (!t) throw new Error(`There is no ${a.thing} here to gather from`);
  const { spot, type } = spotOf(t.thing, g)!;
  const { id: thingId, name } = t.thing;
  if (a.open) return push({ type: "gather", change: "open", actorId: actor.id, thingId, name });
  if (fightOf(ctx.chat)) throw new Error("Not in the middle of a fight");
  const at = ctx.now ?? chatTime(ctx.chat, ctx.world);
  const had = goesLeft(t, type, at, ctx.world);
  if (had <= 0) throw new Error(`${cap(theThing(name))} is picked clean`);
  const tool = type.tools.length ? toolFor(type, packsOf(ctx.chat, actor.id, ctx.states), rules) : undefined;
  const byHand = type.tools.length > 0 && !tool;
  const rows = byHand ? spot.gives.filter((x) => x.hand) : spot.gives;
  if (byHand && !rows.length) throw new Error(`Getting anything out of ${theThing(name)} takes ${toolText(type.tools)}`);
  let roll: { total: number; dc: number } | undefined;
  if (type.fails && !byHand) {
    const dc = gatherDc(spot, type, catalog);
    roll = { dc, total: rollCheck(actor, gatherAbility(type, rules), `Gather from ${theThing(name)}`, dc, ctx, events).total };
  }
  const won = !roll || roll.total >= roll.dc;
  const got: Ware[] = [];
  if (won) {
    for (const x of rows) {
      const i = catalog.find((c) => c.id === x.itemId);
      const n = i && Math.random() * 100 < x.chance ? between(x.items) : 0;
      if (i && n > 0) got.push(...charged([{ ...copyFields(i), quantity: n }], ctx.world));
    }
    const { tables } = worldLoot(ctx.world);
    for (const x of byHand ? [] : type.tables) {
      const table = Math.random() * 100 < x.chance ? tables.find((l) => l.id === x.id) : undefined;
      if (!table) continue;
      const more = rollItems(table, catalog, `${name} ${spot.description}`, { rules, many: () => 1 });
      const raw = (w: Ware) => !!catalog.find((i) => i.id === w.catalogId && (i.material || i.tags?.includes(RESOURCE)));
      got.push(...charged(more.filter(raw), ctx.world), ...asLeft(more.filter((w) => !raw(w)), ctx.world));
    }
  }
  push({ type: "gather", change: "go", actorId: actor.id, thingId, name, used: mostGoes(t.thing, type) - had + 1, at, left: had - 1, won, items: got.map(({ name, quantity }) => ({ name, quantity })), ...(tool && { tool: tool.item.name }), ...(roll && { roll }), ...(type.minutes > 0 && { minutes: type.minutes }) });
  for (const { quantity, ...item } of got) push({ type: "item", actorId: actor.id, itemName: item.name, delta: quantity, reason: GATHERED, item });
  if (tool && goesUp(tool.item)) push({ type: "item", actorId: tool.who, itemName: tool.item.name, delta: -1, reason: "used up gathering" });
  else if (tool && ctx.characters[tool.who]) wearDown(wearing(ctx.characters[tool.who], tool.item.name, ctx, push), "hit");
  if (type.minutes > 0) push(timeEvent(type.minutes, `gathering from ${theThing(name)}`));
}

const BUTCHER_MINUTES = 10;
/** Takes a caught creature apart: it gives what that creature's body leaves. */
function butcher(a: Extract<Action, { kind: "butcher" }>, actor: Character, ctx: ResolveContext, push: (e: GameEvent) => void) {
  const item = fuzzyFind(ctx.states[actor.id].inventory, a.item);
  if (!item) throw new NotInPartyError(`${actor.name} has no "${a.item}"`);
  if (fightOf(ctx.chat)) throw new Error("Not in the middle of a fight");
  const from = catalogOf(item)?.creature;
  const parts = (from && ctx.bestiary?.find((m) => m.id === from)?.carries?.filter((x) => x.body !== false && x.itemId !== item.catalogId)) || [];
  if (!parts.length) throw new Error(`There is nothing to be had from cutting up the ${item.name}`);
  push({ type: "item", actorId: actor.id, itemName: item.name, delta: -1, reason: "butchered" });
  let any = false;
  for (const x of parts) {
    const i = ctx.catalog?.find((c) => c.id === x.itemId);
    const n = i && Math.random() * 100 < x.chance ? between(x.items) : 0;
    if (!i || n <= 0) continue;
    any = true;
    push({ type: "item", actorId: actor.id, itemName: i.name, delta: n, reason: `from the ${item.name}`, item: copyFields(i) });
  }
  if (!any) push({ type: "note", text: "Nothing of it is of any use" });
  push(timeEvent(BUTCHER_MINUTES, `butchering the ${item.name}`));
}

const REPAIR_MINUTES = 15;
/** Repairs something with what it's made of: all of it, or as far as the materials go. */
function fix(a: Extract<Action, { kind: "fix" }>, actor: Character, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  const owner = (a.of && findParticipant(ctx, a.of)) || actor;
  const rules = rulesOf(ctx.world);
  const catalog = ctx.catalog ?? [];
  const item = fuzzyFind(ctx.states[owner.id].inventory, a.item);
  if (!item) throw new NotInPartyError(`${owner.name} has no "${a.item}"`);
  const bars = toRepair(item, rules);
  if (!bars.length) return push({ type: "note", text: `There is nothing to repair on the ${item.name}` });
  if (fightOf(ctx.chat)) throw new Error("Not in the middle of a fight");
  const at = stationsToRepair(item, craftingOf(ctx.world));
  if (!at.length || !stationsHere(ctx, events).some((s) => at.some((x) => x.key === s.key))) throw new Error(at.length ? `Repairing the ${item.name} takes a ${at.map((s) => s.name.toLowerCase()).join(" or ")}, and there is none here` : `The ${item.name} can't be repaired by hand`);
  const part = repairPart(item, ctx.world, catalog);
  const packs = packsOf(ctx.chat, actor.id, ctx.states);
  const have = gather([part], packs, catalog).lines[0].have;
  if (!have) throw new Error(`Repairing the ${item.name} takes ${part.count} ${partName(part)}`);
  const n = Math.min(have, part.count);
  useUp(gather([{ ...part, count: n }], packs, catalog).takes, `repairing the ${item.name}`, push);
  for (const b of bars) changeItemBar(wearing(owner, item.name, ctx, push), b.key, n >= part.count ? b.max : Math.ceil((b.max * n) / 4), "repaired", n >= part.count ? "all" : "worst");
  push(timeEvent(REPAIR_MINUTES * n, `repairing the ${item.name}`));
}

/** Someone's thing to be worked on at a workstation that does this, or why it can't be. */
function toWorkOn(a: { item: string; of?: string }, actor: Character, doing: string, stations: Workstation[], ctx: ResolveContext, events: GameEvent[]): { owner: Character; item: Item; packs: ReturnType<typeof packsOf> } {
  const packs = packsOf(ctx.chat, actor.id, ctx.states);
  const owner = (a.of && findParticipant(ctx, a.of)) || actor;
  const item = packs.some((p) => p.who === owner.id) ? fuzzyFind(ctx.states[owner.id].inventory, a.item) : undefined;
  if (!item) throw new NotInPartyError(`${owner.name} has no "${a.item}"`);
  if (fightOf(ctx.chat)) throw new Error("Not in the middle of a fight");
  if (item.veiled === "all") throw new Error("First find out what it is");
  if (item.out) throw new Error(`The ${item.name} has to be repaired first`);
  const here = stationsHere(ctx, events);
  if (!stations.some((s) => here.some((x) => x.key === s.key))) throw new Error(stations.length ? `${doing} the ${item.name} takes ${stations.map((s) => withArticle(s.name.toLowerCase())).join(" or ")}, and there is none here` : `${doing} the ${item.name} can't be done here`);
  return { owner, item, packs };
}
const withArticle = (s: string) => `${/^[aeiou]/i.test(s) ? "an" : "a"} ${s}`;

/** Makes a weapon or armor a level better. Falling short costs the materials, never the thing. */
function upgrade(a: Extract<Action, { kind: "upgrade" }>, actor: Character, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  const crafting = craftingOf(ctx.world);
  const catalog = ctx.catalog ?? [];
  const rules = rulesOf(ctx.world);
  if (!crafting.upgrades) throw new Error("Nothing can be upgraded in this world");
  const mine = fuzzyFind(ctx.states[((a.of && findParticipant(ctx, a.of)) || actor).id].inventory, a.item);
  const { owner, item, packs } = toWorkOn(a, actor, "Upgrading", mine ? stationsToRepair(mine, crafting) : [], ctx, events);
  const level = nextUpgrade(item, crafting);
  if (!level) throw new Error(`The ${item.name} can't be made any better`);
  const got = gather(upgradeParts(item, ctx.world, catalog), packs, catalog);
  if (!got.ok) throw new Error(`Upgrading the ${item.name} takes ${short(got.lines)}`);
  const dc = upgradeDc(item);
  const won = !crafting.rolls || rollCheck(actor, attributeOf("dex", rules)?.key ?? "dex", `Upgrade the ${item.name}`, dc, ctx, events).total >= dc;
  useUp(got.takes, won ? `upgrading the ${item.name}` : "spoiled", push);
  const minutes = upgradeMinutes(item);
  const better = won ? freeName(upgraded(item, rules), ctx.states[owner.id].inventory.filter((i) => i !== item || i.quantity > 1)) : undefined;
  push({ type: "rework", how: "upgrade", actorId: owner.id, itemName: item.name, won, ...(owner.id !== actor.id && { by: actor.name }), ...(better && { into: better.name, item: better }) });
  push(timeEvent(minutes, `upgrading the ${item.name}`));
}

/** Puts the effect of a gem into something. Falling short costs the gem. */
function enchant(a: Extract<Action, { kind: "enchant" }>, actor: Character, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  const crafting = craftingOf(ctx.world);
  const rules = rulesOf(ctx.world);
  if (!crafting.enchanting) throw new Error("Nothing can be enchanted in this world");
  const { owner, item, packs } = toWorkOn(a, actor, "Enchanting", crafting.stations.filter((s) => s.enchants), ctx, events);
  const from = packs.map((p) => ({ who: p.who, gem: fuzzyFind(p.items.filter((i) => i.bears), a.gem) })).find((x) => x.gem);
  if (!from?.gem) throw new Error(`Nobody here has "${a.gem}" with an effect in it`);
  const gem = from.gem;
  if (gem.veiled === "all") throw new Error("First find out what it is");
  const made = enchanted(item, gem.bears!, rules, crafting, a.over);
  if (!made) throw new Error(slotsFor(item, crafting) < 1 ? `The ${item.name} can't hold an effect` : seat(gem.bears!, item, rules, crafting) ? `The ${item.name} has that already` : `What the ${gem.name} holds doesn't go on the ${item.name}`);
  let won = true;
  let flaw: Effect | undefined;
  if (crafting.rolls) {
    const dc = enchantDc(item);
    const r = rollCheck(actor, attributeOf(crafting.enchantAbility, rules)?.key ?? crafting.enchantAbility, `Enchant the ${item.name}`, dc, ctx, events);
    won = r.total >= dc && r.nat !== 1;
    const flaws = (rules.defects ?? []).filter((d) => !d.stuck && !cursesOf(item).some((u) => u.effect === d.id));
    if (r.nat === 1 && crafting.enchantFlaws) flaw = flaws[Math.floor(Math.random() * flaws.length)];
  }
  push({ type: "item", actorId: from.who, itemName: gem.name, delta: -1, reason: won ? `set into the ${item.name}` : "shattered" });
  const lost = made.lost && (made.lost.word ?? effectOf(made.lost, rules)?.name);
  const next = won ? made.item : flaw ? { ...made.plain, effects: [...(itemRules(item).effects ?? []), { effect: flaw.id, when: "worn" as const, curse: true }] } : undefined;
  const named = next && freeName(next, ctx.states[owner.id].inventory.filter((i) => i !== item || i.quantity > 1));
  push({ type: "rework", how: "enchant", actorId: owner.id, itemName: item.name, won, ...(owner.id !== actor.id && { by: actor.name }), ...(named && { into: named.name, item: named }), ...(won && lost && { lost }), ...(flaw && { flaw: flaw.name }) });
  push(timeEvent(ENCHANT_MINUTES, `enchanting the ${item.name}`));
}

/** Draws an effect out of something and into a plain gem. The thing is gone; falling short wears it down, or is the end of it too. */
function extract(a: Extract<Action, { kind: "extract" }>, actor: Character, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  const crafting = craftingOf(ctx.world);
  const rules = rulesOf(ctx.world);
  const catalog = ctx.catalog ?? [];
  if (!crafting.enchanting || !crafting.extract) throw new Error("Effects can't be drawn out of things in this world");
  const { owner, item, packs } = toWorkOn(a, actor, "Drawing an effect out of", crafting.stations.filter((s) => s.enchants), ctx, events);
  const all = drawable(item, rules);
  const use = all.find((u) => idOfUse(u) === a.effect) ?? all[0];
  if (!use) throw new Error(`There is no effect to draw out of the ${item.name}`);
  if (item.equipped && item.quantity < 2) mustComeOff(owner, item, ctx);
  const take = holderPart(crafting).map((p) => gather([p], packs, catalog)).find((g) => g.ok)?.takes[0];
  const plain = take && ctx.states[take.who].inventory.find((i) => i.name === take.name);
  if (!take || !plain) throw new Error(`It takes 1 ${holderPart(crafting).map(partName).join(" or ")} to hold the effect (0 at hand)`);
  const dc = extractDc(item, crafting);
  const won = !crafting.rolls || rollCheck(actor, attributeOf(crafting.enchantAbility, rules)?.key ?? crafting.enchantAbility, `Draw the effect out of the ${item.name}`, dc, ctx, events).total >= dc;
  const gem = won ? freeName(gemWith({ ...plain, quantity: 1 }, use, rules, item.base ?? item.name), ctx.states[actor.id].inventory) : undefined;
  push({ type: "rework", how: "extract", actorId: owner.id, itemName: item.name, won, ...(owner.id !== actor.id && { by: actor.name }), ...(gem && { into: gem.name }) });
  useUp([take], won ? "holds the effect now" : "shattered", push);
  if (gem) push({ type: "item", actorId: actor.id, itemName: gem.name, delta: 1, reason: "made", item: gem });
  const bar = won || crafting.extractFail === "lose" ? undefined : barsOn(item, rules).find((b) => b.repair);
  if (won || crafting.extractFail === "lose") push({ type: "item", actorId: owner.id, itemName: item.name, delta: -1, reason: "destroyed" });
  else if (bar) changeItemBar(wearing(owner, item.name, ctx, push), bar.key, -Math.ceil(bar.max / 2), "drawing the effect out", undefined, true);
  push(timeEvent(ENCHANT_MINUTES, `drawing the effect out of the ${item.name}`));
}

/** An hour over an item, for a use nobody here knows yet. */
function discover(a: Extract<Action, { kind: "discover" }>, actor: Character, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  const catalog = ctx.catalog ?? [];
  const item = fuzzyFind(ctx.states[actor.id].inventory, a.item);
  if (!item) throw new NotInPartyError(`${actor.name} has no "${a.item}"`);
  if (fightOf(ctx.chat)) throw new Error("Not in the middle of a fight");
  if (item.veiled === "all") return push({ type: "note", text: "First find out what it is" });
  if (pondered(ctx.chat, ctx.world, actor.id)) return push({ type: "note", text: `${actor.name} can look for another recipe tomorrow, or after a long rest` });
  const open = unknownRecipes(ctx.chat, ctx.world).flatMap((r) => {
    const makes = makesOf(r, catalog);
    return makes && r.parts.some((p) => suits(p, item, catalog)) ? [{ r, dc: discoverDc(makes) }] : [];
  });
  if (!open.length) return push({ type: "note", text: `${actor.name} can think of no new use for the ${item.name}` });
  const least = Math.min(...open.map((o) => o.dc));
  const { total } = rollCheck(actor, "int", `Find a use for the ${item.name}`, least, ctx, events);
  const within = open.filter((o) => o.dc <= total);
  const got = within[Math.floor(Math.random() * within.length)]?.r;
  push(got ? { type: "recipe", change: "learn", actorId: actor.id, recipeId: got.id, name: got.name, how: "discovered", from: item.name } : { type: "recipe", change: "tried", actorId: actor.id, itemName: item.name });
  push(timeEvent(DISCOVER_MINUTES, `studying the ${item.name}`));
}

/** Puts something on or takes it off. What was in its slots comes off first, and is told too. */
function wear(actor: Character, item: Item, on: boolean, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[], want?: string, yes: ID[] = []) {
  const st = ctx.states[actor.id];
  const at = on ? placeFor(actor, st, item, want) : undefined;
  const fit = fitOf(item);
  // Nothing to wear or hold: it stays in the pack.
  if (on && !fit) return;
  if (!on) mustComeOff(actor, item, ctx);
  // What's under the ropes stays there.
  const fast = !on && item.at?.find((k) => tied(st).has(k));
  if (fast) throw new Error(`${actor.name} can't take the ${item.name} off: it's held fast there`);
  if (on && fit && !at) {
    const gone = slotsOf(actor).find((s) => s.fits === (fit === "two-handed" ? "hand" : fit) && ruined(actor, st).has(s.key));
    throw new Error(gone ? `${actor.name} can't use the ${item.name} now: their ${gone.name.toLowerCase()} ${/s$|feet$/i.test(gone.name) ? "are" : "is"} ${partsOf(st).find((a) => a.effect.part!.slot === gone.key)?.effect.part!.state ?? "hurt"}` : `${actor.name} has nowhere to put the ${item.name}`);
  }
  for (const i of at ? inTheWay(st, item, at) : []) mustComeOff(actor, i, ctx);
  for (const i of at ? inTheWay(st, item, at) : []) push({ type: "equip", actorId: actor.id, itemName: i.name, equipped: false });
  push({ type: "equip", actorId: actor.id, itemName: item.name, equipped: on, ...(at?.length && { at }), ...(yes.length && { yes }) });
  if (on) learnByUse(actor, item, ctx, push, events);
}

/** What a day's rest takes off the time an injury needs, in days. */
const RESTED = 1;
/** Healing goes to the worst injury too, and mends it. */
function mend(id: ID, ctx: ResolveContext, push: (e: GameEvent) => void, reason: string) {
  const worst = [...injuriesOf(ctx.states[id])].sort((a, b) => Number(!!PART_STATES[b.effect.part!.state].useless) - Number(!!PART_STATES[a.effect.part!.state].useless))[0];
  if (worst) push({ type: "effect", change: "end", actorId: id, effect: worst.effect, at: worst.at, round: worst.round, reason });
}

/**
 * What these blows did to bodies: words that say a part is broken injure it, and
 * a critical hit or one that takes a third of someone's health may. Armor on the
 * part makes that half as likely. A part already hurt is maimed. One each at most,
 * never in a friendly match. Healing mends the worst one.
 */
function injuries(ctx: ResolveContext, events: GameEvent[], push: (e: GameEvent) => void) {
  const done = new Set<ID>();
  for (const [n, e] of [...events].entries()) {
    if (e.type !== "hp" || !e.delta || done.has(e.actorId)) continue;
    const c = ctx.characters[e.actorId];
    const st = ctx.states[e.actorId];
    const hp = c && resourceDef(c, HP);
    if (!c || !st || !hp || isDead(st)) continue;
    if (e.delta > 0) {
      if (e.reason === "long rest" || e.reason === WITH_TIME || !injuriesOf(st).length) continue;
      done.add(c.id);
      mend(c.id, ctx, push, e.reason);
      continue;
    }
    if (isDown(c, st) || fightOf(ctx.chat)?.intent?.aim === "spar") continue;
    const said = partIn(e.reason, c);
    const lost = -e.delta / Math.max(1, barMax(hp, st));
    let crit = false;
    for (let i = n - 1; i >= 0 && events[i].type !== "hp"; i--) crit ||= events[i].type === "roll" && (events[i] as { label: string }).label.endsWith("critical hit!");
    const part = said ?? (crit || lost >= 1 / 3 ? anyPart(c, st) : undefined);
    if (!part) continue;
    const covered = st.inventory.some((i) => i.equipped && i.kind === "armor" && i.at?.includes(part.key));
    if (!said && Math.random() >= (crit ? 0.5 : 0.25) * (covered ? 0.5 : 1)) continue;
    done.add(c.id);
    hurtPart(c, part, !!said || lost >= 1 / 2, ctx, push, events);
  }
}
/** Injures a part of someone; one already hurt gets worse. */
function hurtPart(c: Character, part: BodySlot, bad: boolean, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  const had = injuriesOf(ctx.states[c.id]).find((a) => a.effect.part!.slot === part.key);
  const worse = had && PART_STATES[had.effect.part!.state].worse;
  if (had && !worse) return;
  layOn(partEffect(part, worse ?? (bad ? "maimed" : "hurt")), c, undefined, ctx, push, events);
}

/** A thief's way out: getting off with it is no win of yours. */
export const WITH_LOOT = "Get away with the loot";

/** What a defeated monster is worth: XP, and what it leaves on the ground. In a fight that waits for the end, and comes with the card that says how it went. */
function victory(ctx: ResolveContext, push: (e: GameEvent) => void, monster: Character) {
  if (fightOf(ctx.chat)) return;
  shareXp(ctx, push, [monster], []);
  dropSpoils(ctx, push, [monster]);
}

/** What the slain leave lying where they fell. */
function dropSpoils(ctx: Pick<ResolveContext, "chat" | "characters" | "world" | "catalog" | "states">, push: (e: GameEvent) => void, slain: Character[]) {
  const place = placeOf(ctx.chat, ctx.world, ctx.chat.currentLocationId);
  if (!place) return;
  let helped = false;
  for (const c of slain) {
    const m = ctx.chat.monsters?.find((x) => x.id === c.id);
    const loot = m && drawSpoils(m, place, ctx.catalog ?? [], ctx.world, { items: ctx.states[c.id]?.inventory ?? [], coins: ctx.states[c.id]?.coins ?? 0 }, levelNow(ctx).loot / 100);
    if (m && carriesThings(m.sheet)) loot?.items.push(...writtenDown(ctx));
    const help: Ware | undefined = loot && carriesThings(m.sheet) && !helped ? helpFound(ctx, loot.items) : undefined;
    if (help) loot!.items.push(help);
    helped ||= !!help;
    if (loot && (loot.items.length || loot.coins)) push({ type: "thing", change: "hold", holdId: groundOf(place.id), items: loot.items, coins: loot.coins || undefined, reason: `${c.name} leaves behind` });
  }
}

/** Everyone in the group shares in the victory, per their level: once for all of the slain. */
function shareXp(ctx: Pick<ResolveContext, "chat" | "characters" | "states" | "world">, push: (e: GameEvent) => void, slain: Character[], fled: Character[]) {
  const foes = [...slain.map((c) => ({ id: c.id, xp: worthOf(ctx.chat, c) })), ...fled.map((c) => ({ id: c.id, xp: fleeWorth(ctx.chat, c) }))]
    // Each one pays its worth once: what it brought when it ran off comes off the rest.
    .map((f) => ({ ...f, xp: f.xp - paidFor(ctx.chat, f.id) }))
    .filter((f) => f.xp > 0);
  const xp = foes.reduce((n, f) => n + f.xp, 0);
  if (!xp) return;
  const list = (verb: string, of: Character[]) => (of.length ? [`${verb} ${of.map((c) => c.name).join(", ")}`] : []);
  const paying = (c: Character) => foes.some((f) => f.id === c.id);
  const reason = [...list("defeated", slain.filter(paying)), ...list("drove off", fled.filter(paying))].join(", ");
  for (const p of ctx.chat.participants)
    if (p.status === "group" && !p.monster && ctx.states[p.characterId] && !isDead(ctx.states[p.characterId]))
      giveXp(ctx, push, p.characterId, xp * levelOf(ctx, p.characterId), reason, foes);
}

/** What a creature is worth in all, per level of whoever beats it. */
const worthOf = (chat: Chat, c: Character) => Math.round(xpRules(rulesFor(c))[threatOf(chat.monsters?.find((m) => m.id === c.id)?.sheet.threat).key] * extraXp(chat, c.id, rulesFor(c)));

/** One that ran: up to half of its worth, by how much it was hurt, and never nothing. */
export function fleeWorth(chat: Chat, c: Character): number {
  const max = chat.monsters?.find((m) => m.id === c.id)?.sheet.hp ?? 1;
  const lost = chat.messages.flatMap((m) => m.swipes[m.activeSwipe]?.events ?? []).reduce((n, e) => (e.type === "hp" && e.actorId === c.id && e.delta < 0 ? n - e.delta : n), 0);
  return Math.max(1, Math.round((worthOf(chat, c) / 2) * Math.min(1, lost / Math.max(1, max))));
}

/** What a creature has paid so far. The whole group is paid at once, so one share per message counts. */
const paidFor = (chat: Chat, id: ID) =>
  chat.messages.reduce((n, m) => n + Math.max(0, ...(m.swipes[m.activeSwipe]?.events ?? []).map((e) => (e.type === "xp" ? (e.foes?.find((f) => f.id === id)?.xp ?? 0) : 0))), 0);

/** What a fight that ends now earns: XP for each one slain in it that nobody has had any for yet, some for those driven off, and what the slain leave behind. */
export function spoilsOf(chat: Chat, characters: Record<ID, Character>, from: number, world?: World, catalog?: CatalogItem[], settled: GameEvent[] = []): GameEvent[] {
  const slain = chat.messages.slice(from).flatMap((m) => {
    const events = m.swipes[m.activeSwipe]?.events ?? [];
    return events.flatMap((e) => (e.type === "scene" && e.change === "die" && isMonsterCharacter(characters[e.characterId]) && !events.some((x) => x.type === "xp" && x.reason === `defeated ${characters[e.characterId].name}`) ? [characters[e.characterId]] : []));
  });
  // Ran from you, that is: not left behind by you, not off with what they came for, and no friend of yours.
  const fled = chat.messages.slice(from).flatMap((m) => {
    const s = m.swipes[m.activeSwipe];
    const plan = s?.plan;
    return plan?.kind === "flee" && plan.was !== "group" && plan.label !== WITH_LOOT ? (s.events ?? []).flatMap((e) => (e.type === "scene" && e.change === "leave" && isMonsterCharacter(characters[e.characterId]) ? [characters[e.characterId]] : [])) : [];
  }).filter((c, i, all) => all.indexOf(c) === i && !slain.includes(c));
  const events: GameEvent[] = [];
  if (slain.length || fled.length) {
    const states = deriveStates(chat, characters);
    // What a thief gave back is no longer on them.
    for (const e of settled) applyEvent(states, e, characters);
    const push = (e: GameEvent) => {
      events.push(e);
      applyEvent(states, e, characters);
    };
    shareXp({ chat, characters, states, world }, push, slain, fled);
    dropSpoils({ chat, characters, world, catalog, states }, (e) => events.push(e), slain);
  }
  return events;
}

/** Someone's level now in this adventure. */
const levelOf = (ctx: Pick<ResolveContext, "characters" | "states">, id: ID) => Math.max(1, ctx.states[id]?.level ?? ctx.characters[id]?.stats.level ?? 1);

/** Experience for someone, marking the event when it takes them up a level. */
function giveXp(ctx: Pick<ResolveContext, "chat" | "characters" | "states" | "world">, push: (e: GameEvent) => void, id: ID, amount: number, reason: string, foes?: { id: ID; xp: number }[], source?: string[]) {
  const c = ctx.characters[id];
  const st = ctx.states[id];
  if (!c || !st || amount <= 0 || isDead(st)) return;
  // The adventure's own pace and its difficulty, on everything.
  amount = Math.max(1, Math.round((amount * (ctx.chat.xpRate ?? 1) * levelNow(ctx).xp) / 100));
  const up = riseBy(c, st, amount);
  push({ type: "xp", actorId: id, amount, reason, ...(foes && { foes }), ...(source && { source }), ...(up.levels && { levelTo: (st.level ?? c.stats.level) + up.levels }), up });
  // You choose for yourself; anyone else does as suits them. Pushing it has already played it out on `st`.
  if (id !== ctx.chat.playerCharacterId && !isMonsterCharacter(c)) {
    putPoints(c, st, choosePoints(c, st), push);
    train(c, st, chooseSkills(c, st), push);
  }
}

/** Skill points into actions, one event each. */
function train(c: Character, st: ParticipantState, add: Record<ID, number>, push: (e: GameEvent) => void) {
  for (const t of trainables(c, st)) if (add[t.id] > 0) push({ type: "train", actorId: c.id, action: t.id, name: t.name, amount: add[t.id] });
}

/** A new action of theirs, as it is before any rank. */
function teach(c: Character, lesson: Spell | RuleAction, from: string | undefined, push: (e: GameEvent) => void, cost?: number) {
  const { everyone: _, ...action } = plainOf(lesson) as RuleAction;
  push({ type: "learn", actorId: c.id, action, ...(cost && { cost }), ...(from && { from }) });
}

/** Points into attributes, one event each. */
function putPoints(c: Character, st: ParticipantState, add: Record<Ability, number>, push: (e: GameEvent) => void) {
  for (const [ability, amount] of Object.entries(add)) {
    if (amount <= 0) continue;
    const bars = barsWith(ability, amount, c, st);
    push({ type: "grow", actorId: c.id, ability, amount, ...(Object.keys(bars).length && { bars }) });
  }
}

/** Bare hands: in a brawl or a match they are meant to count, elsewhere it's what's left. A weak arm takes nothing off. */
export function fists(c: Character, st: ParticipantState | undefined, brawl: boolean): { mod: number; damage: string } {
  const { mod, rank } = wield(c, st, undefined, undefined);
  const more = (brawl ? Math.max(0, mod - rank) : 0) + rank;
  return { mod, damage: `${brawl ? "1d4" : "1d2"}${more ? fmtMod(more) : ""}` };
}

/**
 * An attack on someone whose HP is tracked: roll to hit against their armor,
 * and on a hit the damage comes off their HP. Returns false when there's no
 * such target (then only the dice are shown, as before).
 */
function strike(
  attacker: Character,
  target: Character | undefined,
  bonus: number,
  dice: string,
  label: string,
  push: (e: GameEvent) => void,
  events: GameEvent[],
  ctx: ResolveContext,
  onHit?: (target: Character) => void,
): boolean {
  if (!target || target.id === attacker.id || !resourceDef(target, HP)) return false;
  mayStrike(ctx);
  const atk = roll(`1d20${fmtMod(bonus + (attacker.stats.bonus?.hit ?? 0) + (isFoe(ctx, attacker) ? levelNow(ctx).hit : 0) + aimOf(ctx.chat, attacker.id))}`);
  const nat = atk.rolls[0];
  const hit = nat === 20 || (nat !== 1 && atk.total >= target.stats.armorClass);
  events.push({
    type: "roll",
    actorId: attacker.id,
    label: `${label} vs ${target.name} (AC ${target.stats.armorClass}): ${nat === 20 ? "critical hit!" : hit ? "hit" : "miss"}`,
    expression: atk.expression,
    rolls: atk.rolls,
    modifier: atk.modifier,
    total: atk.total,
  });
  if (hit) {
    const amt = dealtBy(ctx, attacker, Math.max(1, amountOf(nat === 20 ? doubleDice(dice) : dice, `${label} damage`, attacker.id, events) + (attacker.stats.bonus?.damage ?? 0)));
    push({ type: "hp", actorId: target.id, delta: -amt, reason: label });
    onHit?.(target);
    takeHold(bringsOn(ctx.chat, attacker.id), "hit", attacker, target, ctx, push, events);
    takesBlow(target, ctx, push);
  }
  return true;
}

/**
 * Who an attack with no target named is aimed at: for a monster, the
 * player's character; for anyone else, the first monster still standing.
 */
function foeOf(ctx: ResolveContext, attacker: Character): Character | undefined {
  if (isMonsterCharacter(attacker)) return ctx.chat.playerCharacterId ? ctx.characters[ctx.chat.playerCharacterId] : undefined;
  const p = ctx.chat.participants.find((p) => p.monster && isPresent(p) && ctx.characters[p.characterId] && !isDown(ctx.characters[p.characterId], ctx.states[p.characterId]));
  return p && ctx.characters[p.characterId];
}

/** The one they face in a fight or a contest, when there is only one: whom something resisted is meant for when nobody is named. */
function rivalOf(ctx: ResolveContext, who: Character): Character | undefined {
  const foes = fightOf(ctx.chat)?.foes;
  if (!foes) return undefined;
  const ours = !foes.has(who.id);
  const them = ctx.chat.participants.filter((p) => isPresent(p) && ctx.characters[p.characterId] && !isDown(ctx.characters[p.characterId], ctx.states[p.characterId]) && (ours ? foes.has(p.characterId) : p.characterId === ctx.chat.playerCharacterId || p.status === "group"));
  return them.length === 1 ? ctx.characters[them[0].characterId] : undefined;
}

/** In a friendly match blows are pulled: nothing takes the last of anyone's health. Null when that leaves nothing of it. */
function pulled(ctx: Pick<ResolveContext, "chat" | "states">, e: GameEvent): GameEvent | null {
  if (e.type !== "hp" || e.delta >= 0 || fightOf(ctx.chat)?.intent?.aim !== "spar") return e;
  const most = (ctx.states[e.actorId]?.resources[HP] ?? Infinity) - 1;
  return most <= 0 ? null : -e.delta > most ? { ...e, delta: -most } : e;
}

/** An action as it works: with dice of "0" it has none, and a "damage" action without any hurts nobody. */
export function asMeant(spell: Spell): Spell {
  if (!spell.dice || realDice(spell.dice)) return spell;
  return { ...spell, dice: undefined, effect: spell.effect === "damage" ? "utility" : spell.effect };
}

/** "1d8+3" → "2d8+3", for a critical hit. */
const doubleDice = (dice: string) => dice.replace(/(\d*)d(\d+)/g, (_, n, d) => `${(Number(n) || 1) * 2}d${d}`);

/** What an action is resisted with: set on it, the usual for its kind, or guessed from what it does. Damage is aimed at armor instead. */
export function resistOf(given: Spell, rules: Rules): Ability | undefined {
  const spell = asMeant(given);
  if (spell.resist === "none") return undefined;
  if (spell.resist) return spell.resist;
  if (spell.effect === "damage" || spell.effect === "healing" || (!spell.effect && !spell.effects?.length)) return undefined;
  return usualResist(given, rules) ?? guessResist(`${spell.name} ${spell.description}`);
}

/** The ability that resists an effect, from its words; undefined for things nobody resists (a buff, a light). */
export function guessResist(text: string): Ability | undefined {
  const t = text.toLowerCase();
  // Word starts only: "strip" is not "trip", "spine" is not "pin".
  const has = (words: string) => new RegExp(`\\b(${words})`).test(t);
  // The mind first: "compel her to strip" is a compulsion, not a trip.
  if (has("charm|coerc|compel|command|convinc|persuad|suggest|seduc|domin|fear|frighten|terrif|sleep|calm|beguil|hypno|control|obey|strip|undress")) return "wis";
  if (has("poison|disease|sicken|nause|exhaust|drain|wither|paraly")) return "con";
  if (has("illusion|confus|deceiv|trick|befuddl|mislead|disguise")) return "int";
  if (has("trip|net|entangl|snare|trap|dodge|blind|flash")) return "dex";
  if (has("shove|push|grappl|pin|knock|restrain|disarm|throw|lift")) return "str";
  return undefined;
}

/**
 * The caster's side of a contest, matched to what it's resisted with: force
 * against Strength, a snare against Dexterity, a trick with Intelligence,
 * will against Wisdom; a poison or curse with their best mental ability.
 */
const contestAbility = (c: Character, resist: Ability): Ability => {
  const pick = (from: Ability[]) => from.reduce((best, a) => (c.stats.abilities[a] > c.stats.abilities[best] ? a : best));
  switch (resist) {
    case "str":
      return "str";
    case "dex":
      return pick(["dex", "int"]);
    case "int":
      return pick(["int", "cha"]);
    case "wis":
    case "cha":
      return "cha";
    default:
      return pick(["int", "wis", "cha"]);
  }
};

const COINS_MEANT = /\b(?:coins?|purse|pouch|money|wallet|cash|gold|silver)\b/i;
const sharesWord = (said: string, name: string) => (name.toLowerCase().match(/\p{L}{4,}/gu) ?? []).some((w) => said.toLowerCase().includes(w));
/** What being caught does to how someone feels about you. */
const CAUGHT_STEALING = -10;
const CAUGHT_INSIDE = -8;
/** Lost trust, for those who catch you where you may not be. */
export const trespass = (ctx: Pick<ResolveContext, "chat" | "characters">, ids: ID[]): GameEvent[] => {
  const me = ctx.chat.playerCharacterId;
  return me ? ids.filter((id) => ctx.characters[id] && !isMonsterCharacter(ctx.characters[id])).map((id) => ({ type: "relation", actorId: id, targetId: me, delta: CAUGHT_INSIDE, reason: "caught where they may not be" })) : [];
};

/** Sneaking into a closed place: past whoever is about, or past whatever keeps it shut. */
function slipsIn(ctx: ResolveContext, name: string, push: (e: GameEvent) => void): boolean {
  const me = ctx.characters[ctx.chat.playerCharacterId ?? ""];
  if (!ctx.sneaks || !me) return false;
  const e = sneakRoll(ctx, { group: ctx.sneaks.group, odds: [{ n: -1, why: "moving" }] });
  if (e.watch) {
    push(e);
    trespass(ctx, e.watch.filter((w) => w.now === "aware").map((w) => w.id)).forEach(push);
    // A beast keeps no doors.
    return e.watch.every((w) => w.now !== "aware" || isMonsterCharacter(ctx.characters[w.id]));
  }
  const rolled: GameEvent[] = [];
  const dc = 12 + levelNow(ctx).watch;
  const { total } = rollCheck(me, "dex", `Slip into ${name}`, dc, ctx, rolled);
  rolled.forEach(push);
  return total >= dc;
}

/** Rolls a contest and records it. True when the actor wins. */
export function contest(actor: Character, ability: Ability, target: Character, resist: Ability, label: string, events: GameEvent[], ctx?: Pick<ResolveContext, "states" | "yes">, skill = 0): boolean {
  const side = (c: Character, ab: Ability, extra = 0) => {
    const { amount, help } = helpFor(c, ctx?.states[c.id], label, ctx?.yes);
    const mod = abilityMod(c.stats.abilities[ab] ?? 10) + amount + extra;
    const r = roll("1d20");
    return { ability: ab, roll: r.total, mod, total: r.total + mod, ...(help && { help }) };
  };
  const a = side(actor, ability, skill);
  const t = side(target, resist);
  const won = a.total > t.total;
  events.push({ type: "contest", actorId: actor.id, targetId: target.id, label, actor: a, target: t, won });
  return won;
}

/** Attack bonus for an action: proficiency plus the best attribute for its kind (for a creature, its best of all). */
const spellBonus = (c: Character, spell: Spell) => {
  const by = isMonsterCharacter(c) ? undefined : bestFor(c, typeOf(spell, rulesFor(c)));
  return 2 + (spell.rank ?? 0) + (by ? abilityMod(c.stats.abilities[by] ?? 10) : Math.max(...ABILITIES.map((a) => abilityMod(c.stats.abilities[a]))));
};
/** An ordinary try at something they know how to do. */
const KNOWN_DC = 10;
const PLAIN_USE = "ia:use";

const THROWN_OUT = /\b(drop\w*|toss\w*|thr(?:ow|ew)\w*|discard\w*|flung|flings?|abandon\w*|left behind|leaves? behind|hurl\w*)\b/i;
/** Quest items and the like stay with whoever has them. */
function mayDrop(item: Item | undefined) {
  if (item && !canDrop(item)) throw new Error(`The ${item.name} can't be dropped`);
}

/** One of an item's actions, carried out. `meant`: said outright, so a bomb that is thrown was lit first. */
function itemAct(a: Extract<Action, { kind: "item_action" }>, actor: Character, act: ItemAction, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[], meant = false): void {
  const rules = rulesOf(ctx.world);
  const has = () => ctx.states[actor.id].inventory.find((i) => i.name === a.item) ?? fuzzyFind(ctx.states[actor.id].inventory, a.item);
  const item = has()!;
  const before = item.quantity;
  const called = veilOf(ctx.chat, ctx.characters, ctx.world).item(item).name;
  const no = whyNot(meant ? { ...act, needs: undefined } : act, item, rules, !!fightOf(ctx.chat));
  if (no) return push({ type: "note", text: act.does === "drop" || act.does === "give" ? `The ${called} can't be ${act.does === "drop" ? "dropped" : "given away"}` : `${act.name}, ${called}: ${no.charAt(0).toLowerCase()}${no.slice(1)}` });
  if (act.does === "equip") return resolveOne({ kind: "equip", actor: actor.id, item: item.name, equipped: !item.equipped, slot: a.slot }, ctx, push, events);
  if (act.does === "inspect" || act.does === "butcher") return resolveOne({ kind: act.does, actor: actor.id, item: item.name }, ctx, push, events);
  if (act.does === "give") {
    const to = a.target ? findParticipant(ctx, a.target) : undefined;
    if (!to || to.id === actor.id || isDead(ctx.states[to.id])) return push({ type: "note", text: `Give the ${called}: to whom?` });
    const n = Math.min(item.quantity, Math.max(1, a.quantity ?? 1));
    if (n >= item.quantity) mustComeOff(actor, item, ctx);
    const given = handed(item, n, rules, wareFields, false, to.id);
    push({ type: "item", actorId: actor.id, itemName: item.name, delta: -n, reason: `given to ${to.name}`, item: given });
    return push({ type: "item", actorId: to.id, itemName: item.name, delta: n, reason: `from ${actor.name}`, item: given });
  }
  if (act.does === "drop") return swapGoods({ kind: "swap", actor: actor.id, hold: groundOf(ctx.chat.currentLocationId), put: [{ name: item.name, quantity: Math.min(item.quantity, Math.max(1, a.quantity ?? 1)) }] }, actor, ctx, push, events);

  const meantFor = a.target ? findParticipant(ctx, a.target) : undefined;
  if (a.target && !meantFor) throw new NotInPartyError(`"${a.target}" isn't in this scene`);
  const target = act.target === "other" ? (meantFor && meantFor.id !== actor.id ? meantFor : rivalOf(ctx, actor) ?? foeOf(ctx, actor)) : act.target || act.does === "use" ? (meantFor ?? actor) : actor;
  if (!target || (act.target === "other" && target.id === actor.id)) return push({ type: "note", text: `${act.name} the ${called}: at whom?` });
  if (target.id !== actor.id && ROMANTIC.test(`${act.name} ${act.verb ?? ""} ${called} ${a.how ?? ""}`) && childAbout(ctx)) throw new NotInPartyError("Not with a child");

  // What it takes out of whoever does it.
  const bars = (act.bars ?? []).map((b) => ({ b, on: forTarget({ effect: "utility", effects: act.effects }, b) ? target : actor }));
  for (const { b, on } of bars) {
    const def = on === actor && Number(b.amount) < 0 && b.key !== HP ? resourceDef(actor, b.key) : undefined;
    if (def && (ctx.states[actor.id].resources[b.key] ?? 0) < -Number(b.amount)) return push({ type: "note", text: `${actor.name} lacks the ${def.name} to ${act.name.toLowerCase()} the ${called}` });
  }
  if (act.does !== "use" && nothingToLift(act.effects, !!(act.bars?.length || act.turns || act.gauges?.length), actor, target, a.on, ctx, push)) return;

  const which = act.does === "burst" ? firstOn(item) : undefined;
  const spend = (reason: string) => push({ type: "item", actorId: actor.id, itemName: item.name, delta: -1, reason, ...(which && { item: { name: item.name, description: item.description, kind: item.kind, pieces: [which] } }) });
  const leaves = () => {
    const name = act.into?.replace(/\{item\}/gi, called).replace(/\s+/g, " ").trim();
    const gone = before - (has()?.quantity ?? 0);
    if (!name || gone < 1) return;
    const listed = catalogMatch(ctx.catalog ?? [], name);
    push({ type: "item", actorId: actor.id, itemName: listed?.name ?? name, delta: gone, reason: `was ${called}`, item: listed ? copyFields(listed) : { name, description: `Left of the ${called}.`, kind: "misc", slot: "none", rarity: "common", value: 1, gauges: {} } });
  };

  if (act.resist && target.id !== actor.id) {
    const won = contest(actor, act.ability ?? contestAbility(actor, act.resist), target, act.resist, `${act.name} the ${called}`, events, ctx);
    // Thrown and missed, it's gone all the same.
    if (!won) return act.does === "burst" ? (spend("missed"), leaves()) : undefined;
  } else if (act.ability && rollCheck(actor, act.ability, `${act.name} the ${called}`, act.dc ?? KNOWN_DC, ctx, events).total < (act.dc ?? KNOWN_DC)) return;

  for (const { b, on } of bars) if (!(childAbout(ctx) && ofDesire({ name: resourceDef(on, b.key)?.name ?? b.key }))) changeBar(b, on, called, push, events);
  for (const g of act.gauges ?? []) changeItemBar(wearing(actor, item.name, ctx, push), g.key, g.amount, "used", undefined, true);
  if (act.turns && has()) push({ type: "switch", actorId: actor.id, itemName: item.name, on: act.turns === "on", word: act.state?.trim() || act.turns });
  if (act.does !== "burst") learnByUse(actor, item, ctx, push, events);
  if (act.does === "use") useIt(has() ?? item, actor, target, a.on, ctx, push, events);
  if (act.does === "burst") {
    spend("went off");
    goOff(item, actor, [target], ctx, push, events);
  } else if (act.spend && act.does !== "use" && has()) spend("used");
  takeHold(act.effects, "use", actor, target, { ...ctx, lifting: a.on }, push, events);
  leaves();
}

/** Eats, drinks, reads or applies it: what it does by its rules, and what the world's bars make of its kind ("food"). */
function useIt(item: Item, user: Character, target: Character, on: string | undefined, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]): void {
  const rules = itemRules(item);
  const uses = useBars(item, rulesOf(ctx.world));
  const written = item.recipe && recipesOf(ctx.world).find((r) => r.id === item.recipe);
  if (item.recipe) {
    if (!written) return push({ type: "note", text: "Nobody can make sense of it any more" });
    if (knownRecipes(ctx.chat, ctx.world).includes(written)) return push({ type: "note", text: `The group already knows how to make ${written.name}` });
    push({ type: "recipe", change: "learn", actorId: user.id, recipeId: written.id, name: written.name, how: "read" });
    return push({ type: "item", actorId: user.id, itemName: item.name, delta: -1, reason: "read" });
  }
  if (item.out || uses.some((b) => valueOf(item, b) <= 0)) return push({ type: "note", text: `The ${item.name} is ${item.out ?? "empty"}` });
  if (nothingToRestore(rules.effects, !!(rules.bars || rules.teaches || item.dice), user, target, on, ctx, push)) return;
  if (nothingToLift(rules.effects, !!(rules.bars || rules.teaches || item.dice), user, target, on, ctx, push)) return;
  const lesson = rules.teaches ? lessonsOf(rulesOf(ctx.world)).find((x) => x.id === rules.teaches) : undefined;
  const pupil = isMonsterCharacter(target) ? user : target;
  // Nothing to learn from it: it isn't used up for that.
  if (lesson && !canLearn(pupil, ctx.states[pupil.id], lesson)) return push({ type: "note", text: knowsAction(pupil, ctx.states[pupil.id], lesson.name) ? `${pupil.name} already knows ${lesson.name}` : `${pupil.name} can't learn ${lesson.name}` });
  if (lesson) teach(pupil, lesson, item.name, push);
  learnByUse(user, item, ctx, push, events);
  // Bread is food, whether or not anyone has said so.
  const tags = rules.tags ?? tagsFrom(item.name, item.kind, rulesFor(target));
  const burns = item.kind === "misc" && resourceDefs(target).some((r) => r.tags?.some((t) => tags?.some((x) => norm(x) === norm(t.tag))));
  // One slice of the pie. Without portions, the whole of it.
  if (uses.length) wearDown(wearing(user, item.name, ctx, push), "use");
  else if (item.kind === "consumable" || burns) push({ type: "item", actorId: user.id, itemName: item.name, delta: -1, reason: "used" });
  for (const r of resourceDefs(target)) for (const t of r.tags ?? []) if (tags?.some((x) => norm(x) === norm(t.tag)) && !rules.bars?.some((b) => b.key === r.key)) changeBar({ key: r.key, amount: t.amount }, target, item.name, push, events);
  for (const b of rules.bars ?? []) changeBar(b, target, item.name, push, events);
  takeHold(rules.effects, "use", user, target, { ...ctx, lifting: on }, push, events);
  if (rules.bars) return;
  // Without: "Restores 10 mana", "+5 stamina" in its words, for any non-HP bar the target has.
  for (const { key, amount } of otherBars(item, target)) push(resourceEvent(target.id, key, amount, item.name));
  if (healsHp(item, target)) {
    const amt = amountOf(healDice(item)!, `${item.name} healing`, target.id, events);
    push({ type: "hp", actorId: target.id, delta: amt, reason: item.name });
  }
  return;
}


function resolveOne(a: Action, ctx: ResolveContext, push: (e: GameEvent) => void, events: GameEvent[]) {
  const who = (x?: string) => {
    const c = findParticipant(ctx, x);
    if (x && !c) throw new NotInPartyError(`"${x}" isn't in this scene`);
    return c;
  };
  /** Party member with an HP bar (damage to someone without one isn't tracked). */
  const withHp = (x: string) => {
    const c = who(x)!;
    if (!resourceDef(c, HP)) throw new NotInPartyError(`${c.name} has no HP bar`);
    return c;
  };

  // Held by something in a fight: the turn goes by.
  if ((a.kind === "cast" || a.kind === "use_item" || (a.kind === "item_action" && !a.free) || a.kind === "contest" || a.kind === "grab" || a.kind === "snatch" || a.kind === "haul") && fightOf(ctx.chat)) {
    const me = findParticipant(ctx, a.actor);
    const held = me && heldBy(me, ctx.states[me.id]);
    if (held) return push({ type: "note", text: `${me.name} can't act: ${held.toLowerCase()}` });
  }

  switch (a.kind) {
    case "cast": {
      const caster = who(a.actor)!;
      const known = fuzzyFind(caster.spells, a.spell);
      if (!known) return push({ type: "note", text: `${caster.name} doesn't know "${a.spell}"` });
      const spell = asMeant(known);
      const st = ctx.states[caster.id];
      const kinds = rulesFor(caster);
      if (fightOf(ctx.chat) && isSlow(spell, kinds)) return push({ type: "note", text: `${spell.name} takes too long in a fight` });
      if (nothingToLift(spell.effects, !!spell.dice, caster, who(a.target) ?? caster, a.on, ctx, push)) return;
      for (const { key, cost } of costsOf(spell)) {
        const def = resourceDef(caster, key);
        if (!def) return push({ type: "note", text: `${caster.name} has no ${barName(key, undefined, rulesOf(ctx.world))} to pay for ${spell.name}` });
        const have = st.resources[key] ?? 0;
        if (have < cost) return push({ type: "note", text: `${caster.name} lacks the ${def.name} for ${spell.name} (needs ${cost}, has ${have})` });
      }
      const left = usesLeft(spell, st);
      if (left === 0) return push({ type: "note", text: `${caster.name} has no uses of ${spell.name} left until ${isMonsterCharacter(caster) ? "the fight is over" : "they rest"}` });
      if (left) push({ type: "uses", actorId: caster.id, action: spell.id, name: spell.name, delta: -1, left: left - 1, max: maxUses(spell)! });
      const bars = barsFor(spell);
      for (const b of bars.user) changeBar(b, caster, spell.name, push, events);
      // What it does to whoever it takes hold of: their bars, then its effects.
      const land = (target: Character) => {
        for (const b of bars.target) if (!(childAbout(ctx) && ofDesire({ name: resourceDef(target, b.key)?.name ?? b.key }))) changeBar(b, target, spell.name, push, events);
        takeHold(spell.effects, "use", caster, target, { ...ctx, lifting: a.on }, push, events);
      };
      // Aimed at someone who can resist it: an opposed roll. If they win, nothing else happens.
      // The player's details can say what it does this time ("convince her to drop the knife").
      const resist = resistOf(a.detail && !spell.resist ? { ...spell, description: `${spell.description} ${a.detail}`, type: typeOf(spell, kinds).key } : spell, kinds);
      const aimedAt = a.target ? findParticipant(ctx, a.target) : resist ? rivalOf(ctx, caster) : undefined;
      const contested = !!(resist && aimedAt && aimedAt.id !== caster.id);
      if (aimedAt && aimedAt.id !== caster.id && ROMANTIC.test(`${spell.name} ${spell.description} ${a.detail ?? ""}`) && childAbout(ctx)) throw new NotInPartyError("Not with a child");
      if (contested && spell.dice && spell.effect === "damage") mayStrike(ctx);
      if (contested && !contest(caster, bestFor(caster, typeOf(spell, kinds)) ?? contestAbility(caster, resist!), aimedAt!, resist!, spell.name, events, ctx, spell.rank)) return;
      // Nobody resists, but it can go wrong.
      if (!contested && isTried(spell, kinds) && rollCheck(caster, bestFor(caster, typeOf(spell, kinds)), spell.name, KNOWN_DC, ctx, events, spell.rank).total < KNOWN_DC) return;
      // Won the opposed roll: that was the hit, so no armor roll on top. Straight to damage.
      if (contested && spell.dice && spell.effect === "damage" && resourceDef(aimedAt!, HP)) {
        const amt = amountOf(spell.dice, `${spell.name} damage`, caster.id, events);
        push({ type: "hp", actorId: aimedAt!.id, delta: -dealtBy(ctx, caster, Math.max(1, Math.abs(amt) + (caster.stats.bonus?.damage ?? 0))), reason: spell.name });
        land(aimedAt!);
        takeHold(bringsOn(ctx.chat, caster.id), "hit", caster, aimedAt, ctx, push, events);
        return;
      }
      // A damaging action aimed at someone with HP (a monster, or a party member a monster attacks).
      if (spell.dice && spell.effect === "damage" && strike(caster, a.target ? findParticipant(ctx, a.target) : foeOf(ctx, caster), spellBonus(caster, spell), spell.dice, spell.name, push, events, ctx, land)) return;
      if (spell.dice) {
        const r = roll(spell.dice);
        const label = `${spell.name} ${spell.effect === "healing" ? "healing" : spell.effect === "damage" ? "damage" : ""}`.trim();
        events.push({ type: "roll", actorId: caster.id, label, expression: r.expression, rolls: r.rolls, modifier: r.modifier, total: r.total });
        if (spell.effect === "healing") {
          const target = who(a.target) ?? caster;
          if (resourceDef(target, HP)) push({ type: "hp", actorId: target.id, delta: r.total, reason: spell.name });
        }
      }
      land(aimedAt ?? caster);
      return;
    }

    case "use_item": {
      const user = who(a.actor)!;
      const st = ctx.states[user.id];
      if (a.item === BARE_HANDS) {
        const { mod, damage } = fists(user, st, ["brawl", "spar"].includes(fightOf(ctx.chat)?.intent?.aim ?? ""));
        if (!strike(user, a.target ? findParticipant(ctx, a.target) : foeOf(ctx, user), mod + 2, damage, "Unarmed strike", push, events, ctx)) {
          const r = roll(`1d20${fmtMod(mod + 2)}`);
          events.push({ type: "roll", actorId: user.id, label: "Unarmed strike", expression: r.expression, rolls: r.rolls, modifier: r.modifier, total: r.total });
        }
        return;
      }
      let item = fuzzyFind(st.inventory, a.item);
      if (!item) {
        // "Uses" one of their actions: that's a cast.
        if (fuzzyFind(user.spells, a.item)) return resolveOne({ kind: "cast", actor: a.actor, spell: a.item, target: a.target, on: a.on }, ctx, push, events);
        // The story has them holding it, so they picked it up somewhere.
        const guess = guessItem(a.item);
        push({ type: "item", actorId: user.id, itemName: itemName(a.item), delta: 1, reason: "picked up", item: { name: itemName(a.item), description: "", ...guess } });
        item = fuzzyFind(ctx.states[user.id].inventory, a.item)!;
      }
      // What plainly using it comes to: a lantern is lit, a bomb is thrown.
      const main = usualAction(item, rulesOf(ctx.world), !!a.target && findParticipant(ctx, a.target)?.id !== user.id);
      if (main && (main.does === "burst" || (item.kind !== "weapon" && main.id !== PLAIN_USE))) return itemAct({ kind: "item_action", actor: user.id, item: item.name, action: main.id, target: a.target, on: a.on }, user, main, ctx, push, events, true);

      if (item.kind === "weapon") {
        const itemDice = realDice(item.dice);
        const swing = wield(user, st, item, itemDice);
        const mod = swing.mod;
        const damage = heft(user, item, swing.damage);
        // It has to be in hand: drawing it takes no time, but needs a hand to do it.
        if (!item.equipped && slotsOf(user).some((s) => s.fits === "hand")) {
          wear(user, item, true, ctx, push, events);
          item = fuzzyFind(ctx.states[user.id].inventory, item.name)!;
        }
        const arm = item;
        learnByUse(user, arm, ctx, push, events);
        if (damage && strike(user, a.target ? findParticipant(ctx, a.target) : foeOf(ctx, user), mod + 2, damage, item.name, push, events, ctx, (hit) => {
          takeHold(itemRules(arm).effects, "hit", user, hit, ctx, push, events);
          if (fightOf(ctx.chat)?.intent?.aim !== "spar") wearDown(wearing(user, arm.name, ctx, push), "hit");
        })) return void wearDown(wearing(user, arm.name, ctx, push), "use");
        const atk = roll(`1d20${fmtMod(mod)}`);
        events.push({ type: "roll", actorId: user.id, label: `${item.name} attack`, expression: atk.expression, rolls: atk.rolls, modifier: atk.modifier, total: atk.total });
        if (damage) amountOf(damage, `${item.name} damage`, user.id, events);
        return;
      }

      return useIt(item, user, who(a.target) ?? user, a.on, ctx, push, events);
    }

    case "item_action": {
      const actor = who(a.actor)!;
      const item = fuzzyFind(ctx.states[actor.id].inventory, a.item);
      if (!item) throw new NotInPartyError(`${actor.name} has no "${a.item}"`);
      const act = actionNamed(actionsNow(item, rulesOf(ctx.world)), a.action);
      if (!act) return push({ type: "note", text: `That can't be done with the ${veilOf(ctx.chat, ctx.characters, ctx.world).item(item).name} now` });
      return itemAct(a, actor, act, ctx, push, events);
    }

    case "contest": {
      const actor = who(a.actor)!;
      const target = who(a.target)!;
      if (actor.id === target.id) return;
      if (ROMANTIC.test(a.label) && childAbout(ctx)) return;
      // Someone who doesn't know you're there is robbed more easily.
      const mine = a.label === "Steal" && actor.id === ctx.chat.playerCharacterId;
      if (a.label === PLANT_CHECK) return fightOf(ctx.chat) ? undefined : pickPockets({ kind: "steal", actor: actor.id, target: target.id, take: [], put: [{ name: a.what ?? "", quantity: 1 }] }, actor, target, ctx, push);
      // Something they carry, and named: the same roll as reaching for it on the card.
      if (mine && !fightOf(ctx.chat) && !isDead(ctx.states[target.id])) {
        if (stillOnGuard(actor, target, ctx, push)) return;
        const loot = lootOf(ctx.states[target.id], a.what);
        const onSale = !(loot?.item && a.what && sharesWord(a.what, loot.item.name)) && a.what ? lastVisit(ctx.chat, target.id, ctx.states)?.wares.find((w) => !w.own && sharesWord(a.what!, w.name)) : undefined;
        if (onSale) return pickPockets({ kind: "steal", actor: actor.id, target: target.id, take: [{ name: onSale.name, quantity: 1, ware: true }] }, actor, target, ctx, push);
        if (loot && (isMonsterCharacter(target) || (loot.coins ? COINS_MEANT.test(a.what ?? "") : loot.item && !!a.what && sharesWord(a.what, loot.item.name))))
          return pickPockets({ kind: "steal", actor: actor.id, target: target.id, take: loot.item ? [{ name: loot.item.name, quantity: 1 }] : [], coins: !!loot.coins }, actor, target, ctx, push);
      }
      const eyes = mine ? awarenessOf(ctx.chat).of(target.id) : "aware";
      const won = contest(actor, a.ability, target, a.resist, a.label, events, ctx, eyes === "unaware" ? 5 : eyes === "suspicious" ? 2 : 0);
      const rolled = events[events.length - 1];
      if (a.free && rolled.type === "contest") rolled.free = true;
      if (mine && !won) {
        if (!fightOf(ctx.chat)) push({ type: "caught", actorId: target.id, by: actor.id });
        else if (eyes !== "aware") push({ type: "notice", ids: [target.id], names: [target.name], now: "aware", reason: "caught in the act" });
        if (!isMonsterCharacter(target)) push({ type: "relation", actorId: target.id, targetId: actor.id, delta: CAUGHT_STEALING, reason: "caught stealing" });
      }
      // What a creature carries is known: it goes from its pack into theirs.
      // What a person has on them that nobody named is the story's to say.
      if (won && a.label === "Steal" && !isDead(ctx.states[target.id])) {
        const loot = lootOf(ctx.states[target.id], a.what);
        const meant = isMonsterCharacter(target) || (loot?.coins ? COINS_MEANT.test(a.what ?? "") : loot?.item && !!a.what && sharesWord(a.what, loot.item.name));
        if (loot && meant) takeEvents(target, actor, loot).forEach(push);
      }
      // In a brawl it lands like a fist does. In a match it only scores.
      if (a.free && won && fightOf(ctx.chat)?.intent?.aim === "brawl" && resourceDef(target, HP)) push({ type: "hp", actorId: target.id, delta: -Math.max(1, amountOf("1d4", a.label, actor.id, events)), reason: a.label });
      return;
    }

    case "steal":
      return pickPockets(a, who(a.actor)!, who(a.target)!, ctx, push);

    case "grab": {
      const [actor, target] = [who(a.actor)!, who(a.target)!];
      const { str, dex } = target.stats.abilities;
      if (!contest(actor, "str", target, dex > str ? "dex" : "str", GRAB, events, ctx)) return;
      const hold = rulesOf(ctx.world).effects.find((e) => /^(restrained|grappled)$/i.test(e.name));
      if (hold) return layOn(hold, target, actor.id, ctx, push, events);
      return push({ type: "condition", actorId: target.id, condition: "restrained", add: true });
    }

    case "haul":
      return push({ type: "combat", change: "taken", foes: [who(a.actor)!.name], ids: [who(a.target)!.id] });

    case "snatch": {
      const [actor, target] = [who(a.actor)!, who(a.target)!];
      const loot = lootOf(ctx.states[target.id], a.what);
      if (!loot) return push({ type: "note", text: `${target.name} has nothing to take` });
      // Down, or held: nobody stops them.
      if (!isDown(target, ctx.states[target.id]) && !contest(actor, "dex", target, "dex", SNATCH, events, ctx)) return;
      return takeEvents(target, actor, loot).forEach(push);
    }

    case "check":
      if (ROMANTIC.test(a.label) && childAbout(ctx)) return;
      rollCheck(who(a.actor), a.ability, a.label, a.dc, ctx, events);
      return;

    case "stunt":
      return pullOff(a, who(a.actor)!, ctx, push, events);

    case "thing":
      return doDeed(a, who(a.actor)!, ctx, push, events);

    case "swap": {
      const actor = who(a.actor)!;
      if (isGround(a.hold)) for (const l of a.put ?? []) mayDrop(fuzzyFind(ctx.states[actor.id].inventory, l.name));
      return swapGoods(a, actor, ctx, push, events);
    }

    case "thing_now": {
      const t = sceneNow(ctx, events).things.find((x) => x.thing.id === a.thing);
      if (t && !t.gone) becomes(t, a.now, a.state, ctx, push, events);
      return;
    }

    case "place_add": {
      const here = placeOf(ctx.chat, ctx.world, ctx.chat.currentLocationId);
      if (!ctx.world || !here) return;
      const places = chatPlaces(ctx.chat, ctx.world);
      const name = placeName(a.name, here);
      if (norm(name) === norm(here.name) || knownPlace(ctx.chat, ctx.world, name)) return;
      // In the open it stands in the place it was seen from; from indoors, next to the building one is in.
      const inside = isInterior(places, here.id) ? guessInside(places, here.id, name) : here.id;
      const place = foundPlace(places, here.id, { id: newId(), name, description: a.detail?.trim() ?? "", ...{ interior: true } }, inside);
      push({ type: "place", place, inName: places.find((l) => l.id === inside)?.name });
      ctx.chat = { ...ctx.chat, places: [...(ctx.chat.places ?? []), place] };
      return;
    }

    case "thing_add": {
      const came = events.flatMap((e) => (e.type === "move" ? [e.locationId] : [])).pop();
      const here = came ?? ctx.chat.currentLocationId;
      const scene = sceneNow(ctx, events);
      if (a.at) {
        const at = shortPlace(a.at, ctx.world?.name);
        const place = meantPlace(chatPlaces(applySceneEvents(ctx.chat, events.filter((e) => e.type === "move"), ctx.characters), ctx.world), at);
        if (place?.id !== here) {
          const told = [...ctx.chat.messages.flatMap((m) => m.swipes[m.activeSwipe]?.events ?? []), ...events].some((e) => e.type === "thing" && e.change === "add" && !!e.where && e.things.some((t) => sameName(t.name, a.thing.name)));
          if (told || (place && named(thingsAt(scene, place.id), a.thing.name, (t) => t.thing.name))) return;
          return push({ type: "thing", change: "add", placeId: place?.id ?? "", things: [a.thing], where: place?.name ?? at });
        }
      }
      const place = here;
      if (!place || named(thingsAt(scene, place), a.thing.name, (t) => t.thing.name)) return;
      // Someone, or something alive, isn't an object too.
      const alive = [...(ctx.chat.monsters ?? []), ...events.flatMap((e) => (e.type === "monster" ? [e.instance] : []))];
      if ([...crowdHere(ctx.chat).map((m) => m.name), ...events.flatMap((e) => (e.type === "crowd" ? [e.name] : []))].some((n) => sameName(n, a.thing.name)) || alive.some((i) => sameBeast(a.thing.name, a.thing.text, i) || kindOf(a.thing.name) === kindOf(i.sheet.name))) return;
      // "The scarred bar top" is the bar.
      const part = /^(.*\S)\s+(?:top|surface|edge|rim|side)$/i.exec(a.thing.name)?.[1].split(/\s+/).pop()?.toLowerCase();
      if (part && thingsAt(scene, place).some((t) => t.thing.name.toLowerCase().split(/\s+/).pop() === part)) return;
      // What lies in a chest or in someone's pack is an item, and counted there.
      if (findHere(scene, place, a.thing.name) || Object.values(ctx.states).some((s) => named(s.inventory, a.thing.name, (i) => i.name))) return;
      return push({ type: "thing", change: "add", placeId: place, things: [a.thing] });
    }

    case "roll": {
      const actor = who(a.actor);
      const r = roll(a.expression);
      events.push({ type: "roll", actorId: actor?.id, label: a.label, expression: r.expression, rolls: r.rolls, modifier: r.modifier, total: r.total });
      return;
    }

    case "damage":
    case "heal": {
      if (a.kind === "damage" && (!INJURY.test(a.reason) || NOT_INJURY.test(a.reason)))
        throw new NotInPartyError(`Not an injury: ${a.reason}`);
      const target = withHp(a.target);
      const amt = amountOf(a.amount, a.reason, target.id, events);
      push({ type: "hp", actorId: target.id, delta: a.kind === "damage" ? -Math.abs(amt) : Math.abs(amt), reason: a.reason });
      return;
    }

    case "enemy_attack": {
      const target = withHp(a.target);
      mayStrike(ctx);
      const level = levelNow(ctx);
      const bonus = (a.bonus ?? 4) + level.hit;
      const atk = roll(`1d20${fmtMod(bonus)}`);
      const nat = atk.rolls[0];
      const hit = nat === 20 || (nat !== 1 && atk.total >= target.stats.armorClass);
      events.push({
        type: "roll",
        label: `${a.attacker} attacks ${target.name} (AC ${target.stats.armorClass}): ${nat === 20 ? "critical hit!" : hit ? "hit" : "miss"}`,
        expression: atk.expression,
        rolls: atk.rolls,
        modifier: atk.modifier,
        total: atk.total,
      });
      if (hit) {
        // Critical hits double the dice, per D&D rules.
        const dmgExpr = nat === 20 ? a.damage.replace(/(\d*)d(\d+)/gi, (_, n, s) => `${(Number(n) || 1) * 2}d${s}`) : a.damage;
        const amt = amountOf(dmgExpr, `${a.attacker} damage`, target.id, events);
        push({ type: "hp", actorId: target.id, delta: -Math.max(1, Math.round((Math.abs(amt) * level.damage) / 100)), reason: a.attacker });
      }
      return;
    }

    case "resource": {
      const target = who(a.target)!;
      const q = norm(a.resource);
      const def = resourceDefs(target).find((r) => r.key === q || norm(r.name) === q) ?? resourceDefs(target).find((r) => norm(r.name).includes(q));
      if (!def) throw new NotInPartyError(`${target.name} has no "${a.resource}" bar`);
      // What people eat and drink does to them is the engine's to say: the model takes Hunger down for a meal.
      if (def.tags?.length) return;
      const amt = amountOf(a.amount, `${def.name} (${a.reason})`, target.id, events);
      // A bar that is full or empty already goes no further.
      const have = ctx.states[target.id]?.resources[def.key] ?? barStart(def);
      const to = Math.max(barMin(def), Math.min(barMax(def, ctx.states[target.id]), have + amt));
      if (to !== have) push(resourceEvent(target.id, def.key, to - have, a.reason));
      return;
    }

    case "consume": {
      const actor = who(a.actor)!;
      const said = `${a.tag} ${a.what}`.toLowerCase().split(/[^a-z]+/);
      // Told of twice (in your words, then in the answer to them), it's still one meal.
      const { messages } = ctx.chat;
      const from = messages.reduce((n, m, i) => (m.role === "user" || m.action ? i : n), 0);
      const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3);
      const what = words(a.what);
      // Nor is it another one when it's still being talked about a few messages on.
      const early = Math.min(from, Math.max(0, messages.length - 8));
      const had = new Set(
        messages.slice(early).flatMap((m, i) =>
          (m.swipes[m.activeSwipe]?.events ?? []).flatMap((e) => (e.type === "resource" && e.actorId === actor.id && e.reason !== WITH_TIME && (early + i >= from || words(e.reason).some((w) => what.includes(w))) ? [e.key] : [])),
        ),
      );
      for (const r of resourceDefs(actor)) {
        const t = r.tags?.find((t) => said.includes(norm(t.tag)));
        if (t && !had.has(r.key)) changeBar({ key: r.key, amount: t.amount }, actor, a.what, push, events);
      }
      return;
    }

    case "gain_item": {
      // What the game counts by itself is no item.
      if (/^(\d+\s*)?(xp|exp|experience|experience points?|levels?)(\s*[x×]?\s*\d+)?$/i.test(a.item.trim())) return;
      const actor = who(a.actor)!;
      // Something lying here, or in something open: it's that one, and it's gone from there.
      const place = ctx.chat.currentLocationId;
      const found = findHere(sceneNow(ctx, events), place, a.item);
      if (found && "thing" in found) return doDeed({ kind: "thing", actor: actor.id, thing: found.thing.thing.id, deed: "take" }, actor, ctx, push, events);
      if (found) return swapGoods({ kind: "swap", actor: actor.id, hold: found.hold, take: [{ name: found.item.name, quantity: Math.min(found.item.quantity, Math.max(1, a.quantity ?? 1)) }] }, actor, ctx, push, events);
      // "Her clothes", with real ones lying here: those.
      const loose = looseMeant(sceneNow(ctx, events), place, a.item, actor.id);
      if (loose.length) return swapGoods({ kind: "swap", actor: actor.id, hold: loose[0].hold, take: loose.map((x) => ({ name: x.item.name, quantity: x.item.quantity })) }, actor, ctx, push, events);
      if (ctx.told !== undefined && actor.id === ctx.chat.playerCharacterId && !spokenOf(a.item, ctx.told)) throw new Error(`There is no ${itemName(a.item)} here to take`);
      // Looked for and not found: "pick it up if it's there" gets them nothing.
      if (ctx.told !== undefined && actor.id === ctx.chat.playerCharacterId && events.some((e) => failedTry(e) && e.type === "roll" && e.actorId === actor.id && /\b(perception|search|investigat|look|find|notice|spot)/i.test(e.label))) throw new Error(`${actor.name} doesn't find the ${itemName(a.item)}`);
      const known = fuzzyFind(ctx.states[actor.id].inventory, a.item);
      const listed = !known || norm(known.name) !== norm(a.item) ? catalogMatch(ctx.catalog ?? [], a.item) : undefined;
      const name = listed ? listed.name : known && norm(known.name) === norm(a.item) ? known.name : itemName(a.item);
      const guess = guessItem(name);
      push({
        type: "item",
        actorId: actor.id,
        itemName: name,
        delta: Math.max(1, a.quantity ?? 1),
        reason: "gained",
        // By its name, they know what it is. Whether it's cursed is another matter.
        item: listed ? { ...copyFields(listed), ...(listed.effects?.some((u) => u.curse) && { veiled: "curse" as const }) } : { name, description: a.description ?? "", kind: a.itemKind ?? guess.kind, dice: guess.dice },
      });
      return;
    }

    case "lose_item": {
      const actor = who(a.actor)!;
      const item = fuzzyFind(ctx.states[actor.id].inventory, a.item);
      if (!item) throw new NotInPartyError(`${actor.name} has no "${a.item}" to lose`);
      const how = a.reason?.trim() || "lost";
      if (THROWN_OUT.test(how)) mayDrop(item);
      if ((a.quantity ?? 1) >= item.quantity && !/destr|torn|shatter|burn|broke|pieces|used/i.test(how)) mustComeOff(actor, item, ctx);
      if (isLeft(how)) {
        // Put down, not used up: it stays here, in the chest they name or on the ground.
        const scene = sceneNow(ctx, events);
        const place = ctx.chat.currentLocationId;
        const into = thingsAt(scene, place).find((t) => t.open && t.thing.holds && how.toLowerCase().includes(t.thing.name.toLowerCase().split(" ").pop()!));
        if (place) return swapGoods({ kind: "swap", actor: actor.id, hold: into?.thing.id ?? groundOf(place), put: [{ name: item.name, quantity: Math.min(item.quantity, Math.max(1, a.quantity ?? 1)) }] }, actor, ctx, push, events);
      }
      push({ type: "item", actorId: actor.id, itemName: item.name, delta: -Math.max(1, a.quantity ?? 1), reason: how });
      return;
    }

    case "equip": {
      const actor = who(a.actor)!;
      const item = fuzzyFind(ctx.states[actor.id].inventory, a.item);
      if (!item && a.equipped && isClothes(a.item)) {
        // What they just picked up, or else whatever they have that isn't on.
        const off = ctx.states[actor.id].inventory.filter((i) => i.kind === "armor" && !i.equipped);
        const got = off.filter((i) => events.some((e) => e.type === "item" && e.actorId === actor.id && e.delta > 0 && e.itemName === i.name));
        for (const i of got.length ? got : off) if (placeFor(actor, ctx.states[actor.id], i) && !inTheWay(ctx.states[actor.id], i, placeFor(actor, ctx.states[actor.id], i)!).length) wear(actor, i, true, ctx, push, events);
        return;
      }
      if (!item) throw new NotInPartyError(`${actor.name} has no "${a.item}"`);
      if (!!item.equipped === a.equipped) return;
      const yes = a.equipped ? (itemRules(item).effects ?? []).filter((u) => u.when === "worn" && u.only?.trim() && ctx.yes?.(u.only.trim())).map(idOfUse) : [];
      wear(actor, item, a.equipped, ctx, push, events, a.slot, yes);
      return;
    }

    case "inspect": {
      const actor = who(a.actor)!;
      const item = fuzzyFind(ctx.states[actor.id].inventory, a.item);
      if (!item) throw new NotInPartyError(`${actor.name} has no "${a.item}"`);
      if (!item.veiled) return push({ type: "note", text: `There is nothing more to learn about the ${item.name}` });
      if (triedAlready(ctx.chat, actor.id, item.name, "inspect")) return push({ type: "note", text: `${actor.name} can look the ${item.name} over again after a long rest` });
      const veil = veilOf(ctx.chat, ctx.characters, ctx.world);
      const dc = inspectDc(item);
      const won = rollCheck(actor, witsKey(rulesOf(ctx.world)), `Inspect the ${item.name}`, dc, ctx, events).total >= dc;
      const curse = won ? curseNames(item, rulesOf(ctx.world)) : "";
      push({ type: "identify", actorId: actor.id, itemName: item.name, how: "inspect", won, ...(veil.hides(item.name) && { as: veil.item(item).name }), ...(curse && { curse }) });
      return;
    }

    case "craft":
      return craft(a, who(a.actor)!, ctx, push, events);
    case "fix":
      return fix(a, who(a.actor)!, ctx, push, events);
    case "gather":
      return gatherFrom(a, who(a.actor)!, ctx, push, events);
    case "butcher":
      return butcher(a, who(a.actor)!, ctx, push);
    case "upgrade":
      return upgrade(a, who(a.actor)!, ctx, push, events);
    case "enchant":
      return enchant(a, who(a.actor)!, ctx, push, events);
    case "extract":
      return extract(a, who(a.actor)!, ctx, push, events);
    case "discover":
      return discover(a, who(a.actor)!, ctx, push, events);

    case "lift_curse":
    {
      const c = who(a.actor)!;
      const bad = (ctx.states[c.id]?.inventory ?? []).filter((i) => cursesOf(i).length);
      const known = knownDefects(ctx.states[c.id]);
      // The one the story names, whether or not its defect was known. Unnamed: a known one, what they wear first.
      const it = (a.item && fuzzyFind(bad, a.item)) || known.find((i) => i.equipped) || known[0] || (bad.length === 1 ? bad[0] : undefined);
      if (it) liftCurses(c, ctx, push, it.name);
      return;
    }

    case "mend": {
      const c = who(a.actor)!;
      const rules = rulesOf(ctx.world);
      const worn = (ctx.states[c.id]?.inventory ?? []).filter((i) => toRepair(i, rules).length);
      const it = (a.item && fuzzyFind(worn, a.item)) || (worn.length === 1 ? worn[0] : undefined);
      if (it) for (const b of toRepair(it, rules)) changeItemBar(wearing(c, it.name, ctx, push), b.key, b.max, "repaired", "all");
      return;
    }

    case "relationship": {
      const actor = who(a.actor)!;
      // Your own character's feelings are yours to play.
      if (actor.id === ctx.chat.playerCharacterId) return;
      const targetId = a.target === PLAYER ? PLAYER : findParticipant(ctx, a.target)?.id;
      if (!targetId || targetId === actor.id) return;
      const before = ctx.states[actor.id].relations?.[targetId] ?? 0;
      // The DM judges the size; the character's sensitivity scales it (at least 1 point if it moved them at all).
      const raw = (Number(a.amount) || 0) * sensitivityOf(actor);
      const scaled = raw === 0 ? 0 : Math.sign(raw) * Math.max(1, Math.round(Math.abs(raw)));
      const step = Math.max(-MAX_STEP, Math.min(MAX_STEP, sensitivityOf(actor) === 0 ? 0 : scaled));
      const delta = clampScore(before + step) - before;
      if (delta) push({ type: "relation", actorId: actor.id, targetId, delta, reason: a.reason });
      return;
    }

    case "condition": {
      const actor = who(a.actor)!;
      const condition = conditionWord(a.condition);
      // "A broken arm" or "bound feet" is about a part of them, or the end of that.
      const about = stateIn(condition, actor);
      const on = partsOf(ctx.states[actor.id]);
      if (about && a.add) {
        for (const part of about.parts) {
          if (about.state === "maimed") hurtPart(actor, part, true, ctx, push, events);
          else if (!on.some((x) => x.effect.part!.slot === part.key && x.effect.part!.state === about.state)) layOn(partEffect(part, about.state), actor, a.by, ctx, push, events);
        }
        return;
      }
      if (!a.add) {
        const wound = (x: (typeof on)[number]) => !!PART_STATES[x.effect.part!.state].wound;
        // "No longer restrained" frees every part of them.
        const over = on.filter((x) => (about ? about.parts.some((p) => p.key === x.effect.part!.slot) && wound(x) === !!PART_STATES[about.state].wound : !wound(x) && /^(restrained|bound|tied( up)?|shackled|chained|cuffed)$/i.test(condition)));
        for (const x of over) push({ type: "effect", change: "end", actorId: actor.id, effect: x.effect, at: x.at, round: x.round });
        if (over.length && about) return;
      }
      const has = ctx.states[actor.id].conditions.some((x) => norm(x) === norm(condition));
      if (has === a.add) return;
      // One the world has rules for: it does what they say, for as long as they say.
      const ruled = a.add ? effectNamed(rulesOf(ctx.world), condition) : undefined;
      if (ruled) return layOn(ruled, actor, a.by, ctx, push, events);
      push({ type: "condition", actorId: actor.id, condition, add: a.add });
      return;
    }

    case "move": {
      const places = chatPlaces(ctx.chat, ctx.world);
      const here = placeOf(ctx.chat, ctx.world, ctx.chat.currentLocationId);
      const loc = knownPlace(ctx.chat, ctx.world, a.location);
      if (loc?.id === ctx.chat.currentLocationId) throw new NotInPartyError("Already here");
      // Your own words don't get you past a closed door: someone has to let you in.
      const bar = ctx.told !== undefined ? barredBy(ctx.chat, ctx.world, loc?.id) : undefined;
      if (bar && !slipsIn(ctx, bar.name, push)) {
        // As far as its door, if that is somewhere else: into the house, not down to its cellar.
        const door = places.find((l) => l.id === bar.parentId);
        const inside = (id: ID | undefined): boolean => !!id && (id === door?.id || inside(places.find((l) => l.id === id)?.parentId));
        // (Thrown, the roll they were caught by would be lost.)
        if (ctx.sneaks && (!door || inside(ctx.chat.currentLocationId))) return push({ type: "note", text: offLimits(bar.name) });
        if (!door || inside(ctx.chat.currentLocationId)) throw new Error(offLimits(bar.name));
        push({ type: "move", locationId: door.id, locationName: door.name });
        push(travelTime(ctx.world, places, ctx.chat.currentLocationId, door.id, door.name));
        return push({ type: "note", text: offLimits(bar.name) });
      }
      const met = loc && ctx.mayWake ? waylaid(ctx, loc, nextStop(ctx.chat, ctx.world, loc.id)) : undefined;
      if (met) {
        ctx.chat = applySceneEvents(ctx.chat, met.filter((e) => e.type === "move"), ctx.characters);
        return met.forEach(push);
      }
      if (loc && a.stop) {
        const { place, isNew } = a.stop;
        const all = isNew ? [...places, place] : places;
        push({ type: "move", locationId: place.id, locationName: place.name, ...(isNew && { discovered: place }), toward: { id: loc.id, name: loc.name } });
        push(travelTime(ctx.world, all, ctx.chat.currentLocationId, place.id, place.name));
        ctx.chat = { ...ctx.chat, currentLocationId: place.id, ...(isNew && { places: [...(ctx.chat.places ?? []), place] }) };
        return;
      }
      if (loc) {
        push({ type: "move", locationId: loc.id, locationName: loc.name });
        push(travelTime(ctx.world, places, ctx.chat.currentLocationId, loc.id, loc.name));
        return;
      }
      if (!ctx.world) throw new NotInPartyError("No world to explore");
      // A place the map doesn't have yet: discovered, inside the current one or beside it.
      const name = placeName(a.location, here);
      if (here && norm(name) === norm(here.name)) throw new NotInPartyError("Already here");
      // In a part of town the map doesn't have yet either: that goes on it too, with the place inside.
      const around = a.part && a.inside ? foundPlace(places, here?.id, { id: newId(), name: a.part, description: "", ...{ interior: false } }, a.inside) : undefined;
      const known = around ? [...places, around] : places;
      const discovered = foundPlace(known, here?.id, { id: newId(), name, description: a.detail?.trim() ?? "", ...(a.interior !== undefined && { interior: a.interior }) }, around?.id ?? (a.inside === undefined ? guessInside(places, here?.id, name) : (a.inside ?? undefined)));
      push({ type: "move", locationId: discovered.id, locationName: name, discovered, ...(around && { around }) });
      push(travelTime(ctx.world, [...known, discovered], ctx.chat.currentLocationId, discovered.id, name));
      // Later actions in this batch see the new place.
      ctx.chat = { ...ctx.chat, currentLocationId: discovered.id, places: [...(ctx.chat.places ?? []), ...(around ? [around] : []), discovered] };
      return;
    }

    case "access": {
      const place = placeOf(ctx.chat, ctx.world, a.place);
      if (place && closedNow(ctx.chat, ctx.world).has(place.id) === a.open) push({ type: "access", placeId: place.id, name: place.name, open: a.open, ...(a.reason?.trim() && { reason: a.reason.trim() }) });
      return;
    }

    case "enter": {
      // Someone from the world's cast who isn't here yet (or left and comes back).
      const cast = worldCast(ctx.characters, ctx.chat.worldId);
      const dead = new Set(ctx.chat.participants.filter((p) => p.status === "dead").map((p) => p.characterId));
      const candidates = cast.filter((c) => !dead.has(c.id) && !ctx.chat.participants.some((p) => p.characterId === c.id && isPresent(p)));
      const c = findByName(candidates, a.who);
      if (!c) throw new NotInPartyError(`"${a.who}" isn't someone who can enter`);
      push({ type: "scene", change: "enter", characterId: c.id });
      return;
    }

    case "invite": {
      const [actor, them] = [who(a.actor)!, who(a.target)!];
      if (isDown(them, ctx.states[them.id]) || ctx.chat.participants.find((p) => p.characterId === them.id)?.status === "group") return;
      const like = scoreOf(ctx.states, them.id, actor.id);
      const dc = inviteDc(like, a.pull);
      const answer = answerTo(rollCheck(actor, "cha", `Invite ${them.name}`, dc, ctx, events).total, dc);
      push({ type: "invite", actorId: actor.id, targetId: them.id, answer, like });
      return answer === "yes" ? push({ type: "scene", change: "join", characterId: them.id }) : undefined;
    }

    case "leave":
    case "join_group":
    case "leave_group":
    case "dies": {
      const c = who(a.who)!;
      if (c.id === ctx.chat.playerCharacterId) throw new NotInPartyError("The player decides for themselves");
      const p = ctx.chat.participants.find((x) => x.characterId === c.id)!;
      if (a.kind === "leave") {
        const places = chatPlaces(ctx.chat, ctx.world);
        const here = placeOf(ctx.chat, ctx.world, ctx.chat.currentLocationId);
        const loc = a.destination ? knownPlace(ctx.chat, ctx.world, a.destination) : undefined;
        if (loc) return push({ type: "scene", change: "leave", characterId: c.id, locationId: loc.id, reason: `for ${loc.name}` });
        // Somewhere the map doesn't have yet ("the back room"): found now, so following them there finds them.
        const vague = isVague(a.destination);
        if (vague || !ctx.world) return push({ type: "scene", change: "leave", characterId: c.id, reason: a.destination });
        const name = placeName(a.destination!, here);
        if (here && norm(name) === norm(here.name)) return push({ type: "scene", change: "leave", characterId: c.id, reason: a.destination });
        const discovered = foundPlace(places, here?.id, { id: newId(), name, description: "", ...(a.interior !== undefined && { interior: a.interior }) }, a.inside === undefined ? guessInside(places, here?.id, name) : (a.inside ?? undefined));
        push({ type: "scene", change: "leave", characterId: c.id, locationId: discovered.id, reason: `for ${name}`, discovered });
        ctx.chat = { ...ctx.chat, places: [...(ctx.chat.places ?? []), discovered] };
        return;
      }
      if (a.kind === "join_group") return p.status === "group" ? undefined : push({ type: "scene", change: "join", characterId: c.id });
      if (a.kind === "leave_group") return p.status !== "group" ? undefined : push({ type: "scene", change: "part", characterId: c.id });
      // A monster the story kills outright counts as defeated too.
      const wasDead = isDead(ctx.states[c.id]);
      // Nobody dies twice: a later message may only be telling of it.
      if (wasDead) return;
      push({ type: "scene", change: "die", characterId: c.id, reason: a.reason, locationId: ctx.chat.currentLocationId });
      if (isMonsterCharacter(c) && !wasDead) victory(ctx, push, c);
      return;
    }

    case "crowd_add":
      if (isGone(ctx.chat, a.name)) return;
      // A named cast member is not a crowd extra.
      if (findByName(worldCast(ctx.characters, ctx.chat.worldId), a.name)) throw new NotInPartyError(`${a.name} is a known character`);
      {
        // Whoever stood at the place just left and is in the scene now has come along.
        const left = lastLeft(ctx.chat, events);
        const comes = !findCrowd(crowdHere(ctx.chat), a.name) && !!left && !!findCrowd((ctx.chat.crowd ?? []).filter((m) => m.locationId === left), a.name);
        const detail = newFacts(ctx.chat.crowd?.filter((m) => m.locationId === (comes ? left : ctx.chat.currentLocationId)) ?? [], a.name, a.detail?.trim() ?? "");
        // A place has room for so many: someone new takes the place of whoever the story has left alone the longest.
        const now = applySceneEvents(ctx.chat, events.filter((e) => e.type === "move" || e.type === "scene" || e.type === "crowd"), ctx.characters);
        if (!findCrowd(crowdHere(now), a.name)) {
          const { kind, room } = peopleHere(now, ctx.world);
          if (!kind.most) return;
          if (!room) {
            const out = idleFigure(now, events);
            if (!out) return;
            push({ type: "crowd", change: "leave", name: out.name });
          }
        }
        return push({ type: "crowd", change: "add", name: a.name.trim(), detail: detail || undefined, tags: a.tags?.length ? a.tags : undefined, comes });
      }
    case "crowd_note": {
      const detail = newFacts(crowdHere(ctx.chat), a.name, a.detail.trim());
      if (a.as) return push({ type: "crowd", change: "note", name: a.name.trim(), detail: detail || undefined, as: a.as.trim(), tags: a.tags?.length ? a.tags : undefined });
      return detail ? push({ type: "crowd", change: "note", name: a.name.trim(), detail }) : undefined;
    }
    case "crowd_leave":
      return push({ type: "crowd", change: "leave", name: a.name.trim() });

    case "monster_add": {
      // Sent away by the player: it doesn't come back on the DM's say.
      if (isGone(ctx.chat, a.name)) return;
      const sheet = bestiaryMatch(ctx.bestiary ?? [], a.name) ?? ((ctx.chat.monsters ?? []).filter((i) => sameBeast(a.name, a.detail ?? "", i)).map(plainSheet)[0]) ?? improvisedMonster(oneOf(a.name), a.threat && swarmThreat(a.threat, a.count ?? 1), a.detail);
      // Only the ones not already here: "three goblins" with two in the scene brings one more.
      const spawned = events.flatMap((e) => (e.type === "monster" ? [e.instance] : []));
      const alive = (ctx.chat.monsters ?? []).filter((i) => {
        const p = ctx.chat.participants.find((x) => x.characterId === i.id);
        return i.sheet.name === sheet.name && p && isPresent(p) && !ctx.states[i.id]?.conditions.includes(DEAD);
      }).length + spawned.filter((i) => i.sheet.name === sheet.name).length;
      let n = eased(ctx, sheet, fairFor(ctx, sheet, Math.min(8, Math.max(1, Math.round(a.count ?? 1))))) - alive;
      // One that was left behind or slipped away comes back as itself, wounds and all.
      for (const i of ctx.chat.monsters ?? []) {
        if (n <= 0) break;
        const p = ctx.chat.participants.find((x) => x.characterId === i.id);
        if (i.sheet.name !== sheet.name || p?.status !== "away" || ctx.states[i.id]?.conditions.includes(DEAD)) continue;
        push({ type: "scene", change: "enter", characterId: i.id });
        spawned.push(i); // its name is taken again
        n--;
      }
      for (const instance of comeForth(ctx.chat, ctx.world, sheet, Math.max(0, n), { already: spawned, told: a.detail, catalog: ctx.catalog })) push({ type: "monster", change: "spawn", instance });
      return;
    }

    case "rest": {
      const cal = calendarOf(ctx.world);
      // The group rests together: one span of time, however many rest (and even if the DM names no one we know).
      let rest = events.find((e) => e.type === "time" && /rest$/.test(e.reason));
      if (!rest) {
        const [minutes, name] = a.length === "short" ? [cal.shortRest, "short rest"] : [cal.longRest, "long rest"];
        const cut = 0.25 + Math.random() * 0.5;
        const moment = (ctx.now ?? chatTime(ctx.chat, ctx.world)) + minutes * cut;
        const at = ctx.mayWake ? whereNow(ctx.chat, ctx.world, ctx.bestiary ?? [], moment, groupLevel(ctx)) : undefined;
        const how = a.length === "short" ? "short" : "long";
        const rolled = at && !breather(ctx.chat, ctx.world, moment) ? rollAmbush(at, how) : undefined;
        const came = rolled ? turnUp(ctx, rolled) : [];
        const comes = came.length ? rolled : undefined;
        rest = comes ? { type: "time", minutes: Math.round(minutes * cut), reason: "broken rest", cut } : timeEvent(minutes, name);
        push(rest);
        // The rest was this place's roll: no second one the moment they wake.
        if (at && comes) metBy(ctx, came, how, at.place.id, comes.sheet.name, how === "long" ? watchOver(ctx.chat, ctx.characters, ctx.states, a.watch ?? ctx.chat.watch) : undefined).forEach(push);
        else if (at) push({ type: "spawn", placeId: at.place.id });
      }
      const slept = (rest.type === "time" && rest.cut) || 1;
      const one = findParticipant(ctx, a.actor);
      if (!one) return;
      const short = a.length === "short";
      // Those who are down rest as well.
      const group = a.all ? ctx.chat.participants.filter((p) => p.characterId === ctx.chat.playerCharacterId || p.status === "group").map((p) => ctx.characters[p.characterId]).filter(Boolean) : [];
      const watch = short ? undefined : watchOver(ctx.chat, ctx.characters, ctx.states, a.watch ?? ctx.chat.watch);
      for (const actor of group.some((c) => c.id === one.id) ? group : [one]) {
        const st = ctx.states[actor.id];
        if (!st) continue;
        const share = actor.id === watch?.id ? slept * WATCH_REST : slept;
        for (const s of actor.spells) {
          const back = usesBack(s, st, short ? "short" : "long", share);
          if (back > 0) push({ type: "uses", actorId: actor.id, action: s.id, name: s.name, delta: back, left: usesLeft(s, st)! + back, max: maxUses(s)! });
        }
        // An hour's breather fills no bars.
        if (short) continue;
        for (const r of resourceDefs(actor)) {
          if (r.keep) continue;
          // Rest returns every bar to where it starts (full HP, calm Arousal...); a full bar includes levels gained here.
          const start = r.start === undefined ? barMax(r, st) : barStart(r);
          const cur = st.resources[r.key] ?? start;
          const back = Math.trunc((start - cur) * share);
          if (back) push(resourceEvent(actor.id, r.key, back, slept < 1 ? "broken rest" : "long rest"));
        }
        // A night's sleep does an injury more good than a day on their feet.
        if (share === 1) for (const a of injuriesOf(st)) {
          const l = a.effect.lasts;
          if (typeof l === "object") push({ type: "effect", change: "start", actorId: actor.id, effect: { ...a.effect, lasts: { ...l, n: Math.max(1, l.n - RESTED) } }, at: a.at, round: a.round, reason: "mending" });
        }
      }
      return;
    }

    case "wait": {
      const cal = calendarOf(ctx.world);
      let minutes: number | undefined;
      // "until evening": by a part of the day (the model sometimes writes it where the amount goes).
      const partOf = (text?: string) => (text ? (cal.dayParts.find((p) => norm(p.name) === norm(text)) ?? cal.dayParts.find((p) => norm(text).includes(norm(p.name)))) : undefined);
      const part = partOf(a.until) ?? (a.amount && spanMinutes(a.amount, cal.hoursPerDay) === undefined ? partOf(a.amount) : undefined);
      if (part) minutes = untilDayPart(cal, ctx.now ?? chatTime(ctx.chat, ctx.world), part.id);
      if (minutes === undefined && a.amount) minutes = spanMinutes(a.amount, cal.hoursPerDay);
      if (!minutes || minutes <= 0) return;
      // Already a rest or a journey in this batch: that is the time passing.
      if (events.some((e) => e.type === "time")) return;
      push(timeEvent(Math.min(minutes, 60 * cal.hoursPerDay * 60), a.reason?.trim() || (part ? `until ${part.name.toLowerCase()}` : "time passes")));
      return;
    }

    case "trade": {
      const seller = who(a.actor);
      if (!seller) return;
      // Their card is right there.
      const visit = lastVisit(ctx.chat, seller.id, ctx.states);
      if (visit?.open && ctx.chat.messages.length - visit.at <= 5) return;
      return push({ type: "shop", change: "open", merchantId: seller.id, ...stockOf(seller, ctx, push) });
    }

    case "pocket": {
      const them = who(a.target)!;
      return push({ type: "pocket", targetId: them.id, ...(isMerchant(them) && !isMonsterCharacter(them) && stockOf(them, ctx, push)) });
    }

    case "coins": {
      const actor = who(a.actor)!;
      const raw = String(a.amount).trim();
      const spend = raw.startsWith("-");
      const body = raw.replace(/^[+-]\s*/, "");
      const n = /^\d+$/.test(body) ? Number(body) : amountOf(body, `${a.reason} (coins)`, actor.id, events);
      if (!n) return;
      const have = ctx.states[actor.id]?.coins ?? 0;
      if (spend && n > have) throw new Error(`${actor.name} has only ${have} coin${have === 1 ? "" : "s"}, not ${n} (${a.reason})`);
      push({ type: "coins", actorId: actor.id, delta: spend ? -n : n, reason: a.reason });
      return;
    }

    case "grow": {
      const actor = who(a.actor)!;
      const st = ctx.states[actor.id];
      const all = attributesOf(rulesFor(actor));
      const add = Object.fromEntries(Object.entries(a.add).filter(([k, n]) => n > 0 && all.some((x) => x.key === k)));
      if (Object.values(add).reduce((n, x) => n + x, 0) > pointsLeft(actor, st)) return push({ type: "note", text: `${actor.name} doesn't have that many points` });
      const full = Object.entries(add).find(([k, n]) => n > roomIn(k, actor, st));
      if (full) return push({ type: "note", text: `${attributeName(full[0], rulesFor(actor))} can't go that high` });
      const can = trainables(actor, st);
      const more = Object.fromEntries(can.flatMap((t) => (a.train?.[t.id] && a.train[t.id] > 0 ? [[t.id, a.train[t.id]]] : [])));
      const fresh = lessonsOf(rulesFor(actor)).filter((x) => a.learn?.includes(x.id) && canLearn(actor, st, x));
      const { learnCost } = levelRules(rulesFor(actor));
      if (Object.values(more).reduce((n, x) => n + x, 0) + fresh.length * learnCost > skillsLeft(actor, st)) return push({ type: "note", text: `${actor.name} doesn't have that many skill points` });
      const most = can.find((t) => more[t.id] && !t.can(t.rank + more[t.id] - 1));
      if (most) return push({ type: "note", text: `${most.name} can't be made that strong` });
      putPoints(actor, st, add, push);
      train(actor, st, more, push);
      for (const x of fresh) teach(actor, x, undefined, push, learnCost);
      return;
    }

    case "learn": {
      const pupil = who(a.actor)!;
      const teacher = a.from ? findParticipant(ctx, a.from) : undefined;
      const here = ctx.chat.participants.filter((p) => isPresent(p) && !p.monster && p.characterId !== pupil.id).flatMap((p) => ctx.characters[p.characterId]?.spells ?? []);
      const lesson = named([...(teacher && !isMonsterCharacter(teacher) ? teacher.spells : []), ...lessonsOf(rulesOf(ctx.world)), ...here], a.action, (x) => x.name);
      const recipe = /^recipe: /i.test(a.action) && named(unknownRecipes(ctx.chat, ctx.world), a.action.slice(8), (r) => r.name);
      if (recipe) return push({ type: "recipe", change: "learn", actorId: pupil.id, recipeId: recipe.id, name: recipe.name, how: "taught", from: teacher?.name ?? a.from });
      if (isMonsterCharacter(pupil) || !lesson || !canLearn(pupil, ctx.states[pupil.id], lesson)) return;
      return teach(pupil, lesson, teacher?.name ?? a.from, push);
    }

    case "xp": {
      const actor = who(a.actor)!;
      giveXp(ctx, push, actor.id, Math.round(a.amount * (a.perLevel ? levelOf(ctx, actor.id) : 1)), a.reason, undefined, a.source);
      return;
    }
  }
}

/** Minutes in a span as written: "2 hours", "half an hour", "a few minutes", "3 days", "a week". */
export function spanMinutes(text: string, hoursPerDay = 24): number | undefined {
  const t = text.toLowerCase();
  if (/half an? hour/.test(t)) return 30;
  if (/quarter of an? hour/.test(t)) return 15;
  const m = t.match(/(\d+(?:\.\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|few|several|couple of)\s*(?:more\s+)?(minute|min|hour|hr|day|night|week|month)/);
  if (!m) return undefined;
  const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, few: 3, several: 4, "couple of": 2 };
  const n = WORDS[m[1]] ?? Number(m[1]);
  // A night is a night's sleep, not a whole day.
  const unit = m[2].startsWith("min") ? 1 : m[2].startsWith("h") ? 60 : m[2] === "night" ? 20 * hoursPerDay : m[2] === "week" ? 7 * 60 * hoursPerDay : m[2] === "month" ? 30 * 60 * hoursPerDay : 60 * hoursPerDay;
  return Number.isFinite(n) ? n * unit : undefined;
}

/** The time a journey takes, scaled by the world's time scale. */
export function travelTime(world: World | undefined, places: Location[], from: ID | undefined, to: ID, name: string): GameEvent {
  return timeEvent(travelMinutes(places, from, to, calendarOf(world)), `the way to ${name}`);
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

/** What a try at staying unseen came to, in a few words: those who know, else those who wonder. Only one alone is named. */
export function whoNoticed(e: Extract<GameEvent, { type: "sneak" }>, of: string): string {
  if (!e.watch?.length) return "";
  const at = (n: Notice) => e.watch!.filter((w) => w.now === n).map((w) => (/^\p{Ll}/u.test(w.name) ? `the ${w.name.replace(/^(?:the|an?) /, "")}` : w.name));
  const [aware, wary] = [at("aware"), at("suspicious")];
  const who = aware.length ? aware : wary;
  return who.length ? `${who.length > 1 ? `${who.length} are` : `${who[0]} is`} ${aware.length ? `aware of ${of}` : "suspicious"}` : "unnoticed";
}

/** One-line description, used in event chips and in the prompt so the model knows what happened. */
export function describeEvent(e: GameEvent, characters: Record<ID, Character>): string {
  const name = "actorId" in e && e.actorId ? characters[e.actorId]?.name ?? "Someone" : "";
  switch (e.type) {
    case "roll":
      return `${name ? `${name}: ` : ""}${e.label} — ${e.expression} = ${e.total}`;
    case "stunt":
      return e.won ? cap(e.result) : e.weak ? `The ${e.what} is too much for ${name}: ${e.result.charAt(0).toLowerCase()}${e.result.slice(1)}` : `Nothing comes of the ${e.what}`;
    case "contest": {
      const t = characters[e.targetId]?.name ?? "Someone";
      const side = (s: ContestSide) => `${attributeShort(s.ability, rulesFor(characters[e.actorId]))} ${s.total}`;
      return `${e.label}: ${name} (${side(e.actor)}) vs ${t} (${side(e.target)}): ${e.label === "Get away" ? (e.won ? `${name} gets away` : `${t} cuts them off`) : e.won ? `${name} wins, it succeeds against ${t}` : `${t} resists`}`;
    }
    case "hp":
      return `${name} ${e.delta >= 0 ? "regains" : "loses"} ${Math.abs(e.delta)} HP (${e.reason})`;
    case "mana":
    case "resource": {
      const key = e.type === "mana" ? "mana" : e.key;
      const c = characters[e.actorId];
      const bar = (c && resourceDef(c, key)?.name) ?? key;
      return `${name} ${e.delta >= 0 ? "gains" : "loses"} ${Math.abs(e.delta)} ${bar} (${e.reason})`;
    }
    case "item":
      // Told by the making of it.
      if (e.reason === "made") return "";
      return e.delta > 0
        ? `${name} gains ${e.itemName}${e.delta > 1 ? ` ×${e.delta}` : ""}`
        : e.reason === "used"
          ? `${name} uses ${e.itemName}`
          : `${name} loses ${e.itemName}${e.delta < -1 ? ` ×${-e.delta}` : ""}${e.reason && e.reason !== "lost" ? ` (${e.reason})` : ""}`;
    case "equip":
      return `${name} ${e.equipped ? "equips" : "unequips"} ${e.itemName}`;
    case "recipe":
      if (e.change === "tried") return `${name} finds no new use for the ${e.itemName}`;
      return `${name} learns the recipe for ${e.name}${e.from ? ` (${e.how === "discovered" ? `from the ${e.from}` : e.from})` : ""}`;
    case "gather":
      return e.change === "go" ? goText(name, e) : "";
    case "craft":
      if (!e.won) return `${name} fails to make ${e.name}`;
      return `${name} makes ${e.count > 1 ? `${e.count} ` : ""}${e.name}${e.fine ? ", and it comes out better than expected" : ""}`;
    case "identify": {
      if (!e.won && e.how === "held") return "";
      if (!e.won) return `${name} can't tell more about the ${e.itemName}`;
      const wrong = e.curse ? `Its defect: ${e.curse}` : "";
      if (e.how === "held") return `${name} feels something wrong with the ${e.itemName}. ${wrong}`.trim();
      const what = e.how === "sight" ? `${name} recognizes ${e.as ? `the ${e.as}: it is the ${e.itemName}` : `the ${e.itemName}`}` : e.as ? `${e.as} is known now: ${e.itemName}` : wrong ? "" : `${name} finds nothing wrong with the ${e.itemName}`;
      return [what, wrong && (what ? wrong : `The ${e.itemName} has a defect: ${e.curse}`)].filter(Boolean).join(". ");
    }
    case "wear": {
      if (!e.say) return "";
      const whose = `${name}'s ${e.itemName}`;
      return e.say === "broken" ? `${whose} is broken` : e.say === "empty" ? `${whose} is empty` : `${whose}${e.say === "low" ? " is wearing out" : ""}: ${e.bar} ${e.left}/${e.max}`;
    }
    case "switch":
      return `${name}'s ${e.itemName}: ${e.word}`;
    case "rework": {
      const whose = e.by ? `${name}'s ${e.itemName}` : `the ${e.itemName}`;
      const who = e.by ?? name;
      if (!e.won) return `${who} fails to ${e.how === "extract" ? `draw the effect out of ${whose}` : `${e.how} ${whose}`}${e.flaw ? `, and leaves a defect in it: ${e.flaw.toLowerCase()}` : ""}`;
      if (e.how === "extract") return `${who} draws the effect out of ${whose}, and the ${e.into} holds it now`;
      return `${who} ${e.how === "upgrade" ? "upgrades" : "enchants"} ${whose}: it is ${withArticle(e.into!)} now${e.lost ? `, without ${e.lost}` : ""}`;
    }
    case "lift":
      return `Nothing is wrong with ${name}'s ${e.itemName} any more`;
    case "condition":
      return `${name} ${e.add ? "is now" : "is no longer"} ${conditionWord(e.condition)}`;
    case "effect":
      if (e.effect.part) return e.change === "end" ? `${name} no longer has ${partText(e.effect)}${e.reason ? ` (${e.reason})` : ""}` : e.reason === "mending" ? `${name} rests ${partText(e.effect)}: it heals sooner` : `${name} has ${partText(e.effect)}`;
      return e.change === "start" ? `${name} is ${e.effect.name.toLowerCase()} now` : `${name} is no longer ${e.effect.name.toLowerCase()}${e.reason ? ` (${e.reason})` : ""}`;
    case "clock":
      return "";
    case "coins":
      return `${name} ${e.delta >= 0 ? "gets" : /^(stolen|lost)/.test(e.reason) ? "loses" : "pays"} ${Math.abs(e.delta)} coin${Math.abs(e.delta) === 1 ? "" : "s"}${e.reason ? ` (${e.reason})` : ""}`;
    case "xp":
      return e.amount < 0 ? `${name} loses ${-e.amount} XP (${e.reason})` : `${name} gains ${e.amount} XP (${e.reason})${e.levelTo ? ` and reaches level ${e.levelTo}!` : ""}`;
    case "grow":
      return `${name}: ${attributeName(e.ability, rulesFor(characters[e.actorId]))} +${e.amount}`;
    case "train":
      return `${name}: ${e.name} +${e.amount} ${e.amount === 1 ? "rank" : "ranks"}`;
    case "uses":
      return e.delta < 0 ? `${e.name}: ${e.left} of ${e.max} uses left` : `${name} can use ${e.name} again (${e.left} of ${e.max})`;
    case "learn":
      return `${name} learns ${e.action.name}${e.from ? ` (${e.from})` : ""}`;
    case "relation": {
      const whom = e.targetId === PLAYER ? "you" : characters[e.targetId]?.name ?? "someone";
      return `${name} feels ${e.delta > 0 ? "warmer" : "colder"} toward ${whom} (${e.delta > 0 ? "+" : ""}${e.delta}: ${e.reason})`;
    }
    case "move":
      if (e.toward && e.discovered?.between?.spot) return `Stopped on the way to ${e.toward.name}`;
      if (e.toward) return `The group comes to ${e.locationName}, on the way to ${e.toward.name}`;
      return e.discovered ? `The group finds ${e.locationName}${e.around ? `, in ${e.around.name}` : ""}` : `The group moves to ${e.locationName}`;
    case "scene": {
      const who = characters[e.characterId]?.name ?? "Someone";
      switch (e.change) {
        case "enter":
          return `${who} enters the scene`;
        case "leave":
          if (e.reason === MOVED_ON) return `${who} has moved on`;
          return `${who} leaves${e.reason ? ` ${e.reason}` : ""}`;
        case "join":
          return `${who} joins the group`;
        case "part":
          return `${who} parts from the group`;
        case "die":
          return `${who} dies${e.reason ? ` (${e.reason})` : ""}`;
      }
      break;
    }
    case "place":
      return `${e.place.name} is on the map now${e.inName ? `, in ${e.inName}` : ""}`;
    case "access":
      return `${e.name} is ${e.open ? "open to the group" : "off-limits"} now${e.reason ? ` (${e.reason})` : ""}`;
    case "monster":
      return `${e.instance.name}${e.instance.title ? `, ${e.instance.title},` : ""} appears${e.instance.wound ? `, already hurt: ${e.instance.wound}` : ""}`;
    case "hours":
    case "assist":
    case "spawn":
      return "";
    case "sneak": {
      if (!e.on) return `${name} stops sneaking`;
      const found = whoNoticed(e, e.group ? "the group" : name);
      return `${name} sneaks${e.group ? ", with the group" : ""}${e.total !== undefined ? ` (${e.total})` : ""}${found ? `: ${found}` : ""}`;
    }
    case "pocket":
      return "";
    case "invite": {
      const them = characters[e.targetId]?.name ?? "Someone";
      return e.answer === "yes" ? `${them} agrees to come along` : e.answer === "close" ? `${them} is in two minds about coming along` : `${them} won't come along`;
    }
    case "caught":
      return `${name} catches ${characters[e.by]?.name ?? "someone"} ${e.planting ? "slipping them something" : "stealing"}`;
    case "glimpse":
      return glimpseText(e);
    case "notice":
      return `${e.now === "aware" ? "Noticed by" : e.now === "suspicious" ? "Suspicious now:" : "Lost sight of by"} ${e.names.join(", ")} (${e.reason})`;
    case "crowd":
      return e.change === "add"
        ? `${cap(e.name)} is here${e.detail ? `: ${e.detail}` : ""}`
        : e.change === "note"
          ? e.as
            ? `${cap(e.name)} is ${/^((the|an?|The|An?)\s|\p{Lu})/u.test(e.as) ? e.as : `${/^[aeiou]/.test(e.as) ? "an" : "a"} ${e.as}`}${e.detail ? `: ${e.detail}` : ""}`
            : `${cap(e.name)}: ${e.detail}`
          : `${cap(e.name)} leaves`;
    case "quest":
      return describeQuestEvent(e);
    case "note":
      return e.text;
    case "death":
      return e.change === "fall" ? `${name} ${e.mode === "dead" ? "is dead" : "is knocked out"}${e.by ? ` (${e.by})` : ""}` : e.change === "wake" ? `${name} comes round` : "The adventure ends";
    case "combat":
      if (e.change === "intent") return AIMS[e.intent?.aim ?? "kill"].now;
      if (e.change === "moves") return "";
      if (e.change === "offer") return `${e.foes.join(", ")} offers a truce`;
      if (e.change === "agree") return `${e.foes.join(", ")} ${e.foes.length > 1 ? "agree" : "agrees"} to the truce`;
      if (e.change === "refuse") return `${e.foes.join(", ")} ${e.foes.length > 1 ? "refuse" : "refuses"} the truce`;
      if (e.change === "taken") return `${characters[e.ids?.[0] ?? ""]?.name ?? "Someone"} is led off by ${e.foes.join(", ")}`;
      if (e.change === "join" && e.side) return `${e.foes.join(", ")} ${e.foes.length > 1 ? "take" : "takes"} your side`;
      if (e.change === "join") return `${e.foes.join(", ")} ${e.foes.length > 1 ? "join" : "joins"} the fight`;
      if (e.change === "leave") return `${e.foes.join(", ")} ${e.foes.length > 1 ? "stay" : "stays"} out of the fight`;
      if (e.change === "start") return `Combat begins${e.foes.length ? ` against ${e.foes.join(", ")}` : ""}`;
      return `Combat ends: ${e.outcome === "victory" ? "victory" : e.outcome === "defeat" ? "defeat" : e.outcome === "escaped" ? "they got away" : e.outcome === "seized" ? "captured" : e.terms === "forced" ? "they give in" : e.outcome === "robbed" ? "robbed" : e.outcome === "truce" ? "a truce" : "it is over"}`;
    case "sky":
      return skyText(e);
    case "holiday":
      return holidayText(e);
    case "time": {
      const span = spanLabel(calendarOf(), e.minutes);
      return `${span} pass${span.startsWith("1 ") ? "es" : ""}${e.reason ? ` (${e.reason})` : ""}`;
    }
    case "shop": {
      const m = characters[e.merchantId]?.name ?? "The merchant";
      return e.change === "open" ? `${m} shows their wares` : e.change === "close" ? `Done trading with ${m}` : `Haggling with ${m}: ${e.won ? "a better price" : "a worse price"}`;
    }
    case "thing":
      return describeThing(e);
    case "trade": {
      const m = characters[e.merchantId]?.name ?? "the merchant";
      const b = characters[e.buyerId]?.name ?? "Someone";
      const parts = [e.bought.length ? `buys ${lineList(e.bought)}` : "", e.sold.length ? `sells ${lineList(e.sold)}` : ""].filter(Boolean).join(" and ");
      return `${b} ${parts} (${m}): ${e.net < 0 ? `pays ${-e.net}` : e.net > 0 ? `gets ${e.net}` : "even"}`;
    }
  }
}

/** The figure here who has been out of the story the longest, if any has for a while and no errand hangs on them. */
function idleFigure(chat: Chat, events: GameEvent[]) {
  const needed = neededHere(chat);
  const lately = chat.messages.slice(-6);
  const told = lately.map((m) => m.swipes[m.activeSwipe]?.content ?? "").join("\n").toLowerCase();
  const head = (n: string) => n.toLowerCase().match(/[\p{L}'’-]+/gu)?.pop() ?? n.toLowerCase();
  return crowdHere(chat).find(
    (m) => !told.includes(head(m.name)) && !lately.some((x) => x.crowdId === m.id) && !events.some((e) => e.type === "crowd" && sameName(e.name, m.name)) && !needed.some((n) => sameName(n, m.name) || m.details.includes(`known before as "${n}"`)),
  );
}

function describeQuestEvent(e: QuestEvent): string {
  switch (e.change) {
    case "plant":
      return "";
    case "giver":
      return e.late ? `${e.title}: ${e.name} asks it now, in place of ${e.late.name}` : "";
    case "offer":
      return `${e.invented ? "New errand" : "Quest offered"}: ${e.title}`;
    case "accept":
      return `Quest accepted: ${e.title}`;
    case "decline":
      return `Quest turned down for now: ${e.title}`;
    case "abandon":
      return `Quest abandoned: ${e.title}`;
    case "step":
      return `${e.title}: done, ${lower(e.goal)}${e.how ? ` (${e.how})` : ""}`;
    case "step_failed":
      return `${e.title}: failed, ${lower(e.goal)} (${e.reason})${e.fallback ? `. Instead: ${lower(e.fallback.goal)}` : ""}`;
    case "more":
      return `${e.title}: bonus step, ${lower(e.step.goal)}`;
    case "revise":
      return `${e.title}: now ${lower(e.goal)} (${e.reason})`;
    case "complete":
      return `Quest complete: ${e.title}`;
    case "fail":
      return `Quest failed: ${e.title} (${e.reason})`;
  }
}
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
