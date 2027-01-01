/**
 * The DM brain: small JSON-constrained calls that make game decisions.
 * Narration (streamed prose) lives in prompt.ts / engine.ts; this file decides
 * *who* acts and *what mechanically happened*.
 */
import { actionsOf } from "./itemactions";
import { plantable } from "./pockets";
import { PULLS, type Pull } from "./joining";
import { memoriesForPrompt } from "./memory";
import { ABOUT_ACCESS, closedNow, placesAbout } from "./access";
import { wornAs } from "./body";
import { stateOf, toRepair } from "./itembars";
import { callName } from "./callname";
import { judgeStunt } from "./stunts";
import { looksOf, plainNoun, strangersIn } from "./strangers";
import { genderIn, goesByName, isDim, isGroup, livesAt, sameLabel, worksAs, formerLabels } from "./alike";
import type { Aim, Ability, GameEvent, Location, FightIntent, FreeMove, Character, Chat, ID, Item, Monster, Settings, Spell, Threat, World } from "../types";
import { THREATS, isMonsterCharacter } from "./monsters";
import { ASKS_TO_TRADE, HOURS, JOINS, MONEY as PAYS, RESTS, SUM } from "./cues";
import { completeJSON } from "./llm";
import { cursesOf, knownDefects, triedAlready } from "./unknown";
import { activeText, authorName, contentRules, playerOf, purpose, spellCost } from "./prompt";
import { AIM_KEYS, OVERPOWER, STANCES, fitRolls, freeMoves, type Weighed } from "./intent";
import { PLAYER, scoreOf, tierOf } from "./relations";
import { isSlow, typeNote, typeOf } from "./actiontypes";
import { barName, barsFor, JOBS, attributeOf, catalogOf, WITH_TIME, attributesOf, quiet, rulesFor, rulesOf } from "./rules";
import { canLearn, knowsAction, lessonsOf } from "./skills";
import { drawable, nextUpgrade, seat, wordOf } from "./enchant";
import { newId } from "./defaults";
import { craftingOf, packsOf, recipesOf, repairable, stationOf, stationsTold, unknownRecipes } from "./recipes";
import { BARE_HANDS, deriveStates, isDead, resistOf, type Action, type States, type ThingChange, barMax, describeEvent, resourceDefs, HP } from "./mechanics";
import { chatPlaces, crowdHere, findCrowd, isGone, isPresent, placeName, placeOf, worldCast } from "./scene";
import { fightOf, freeAction } from "./combat";
import { gatheringOf, GATHERS, PLAINLY, spotOf } from "./gathering";
import { deedsFor, deriveThings, groundOf, named, stateWords, theThing, thingsAt, type Deed, type ThingNow } from "./things";
import { THING_GUIDE, THING_SCHEMA, isBuilding, thingFrom, type RawThing } from "./thinggen";
import { LOOKS } from "./library";
import { calendarOf } from "./calendar";
import { isInterior } from "./climate";
import { lineage, placesOn } from "./map";
import { childHere, ofDesire } from "./minors";
import { checkInside, guessInside } from "./travel";
import type { Option } from "./gameai";

export const dmProfile = (settings: Settings) => settings.dmModel ?? settings.chatModel;

interface Ctx {
  chat: Chat;
  characters: Record<ID, Character>;
  world?: World;
  settings: Settings;
  /** The world's bestiary: monsters the DM can bring in. */
  bestiary?: Monster[];
}

const nameOf = (ctx: Ctx, m: Chat["messages"][number]) => authorName(m, ctx.characters, ctx.settings);

/** What the game counts by itself as time passes. Shown to the pass that looks for what happens, it gets reported as happening again. */
const passing = (e: GameEvent) => e.type === "time" || e.type === "sky" || e.type === "holiday" || (e.type === "resource" && e.reason === WITH_TIME);

/** Plain-text transcript of the last `count` messages before `upto`. */
function transcript(ctx: Ctx, upto: number, count: number, timeless = false): string {
  return ctx.chat.messages
    .slice(Math.max(0, upto - count), upto)
    // Eyeing someone's things is between you and the card.
    .filter((m) => m.action?.kind !== "pocket")
    .map((m) => {
      const events = (m.swipes[m.activeSwipe]?.events ?? []).filter((e) => !quiet(e) && !(timeless && passing(e)));
      const ev = events.length ? `\n  [${events.map((e) => describeEvent(e, ctx.characters)).join("; ")}]` : "";
      return `${nameOf(ctx, m)}: ${activeText(m)}${ev}`;
    })
    .join("\n\n");
}

/** " (broken)", " (4/6 portions)". */
const inState = (i: Item, c: Character) => (stateOf(i, rulesFor(c)) ? ` (${stateOf(i, rulesFor(c))})` : "");

function partySheet(ctx: Ctx, states: States): string {
  return ctx.chat.participants
    .filter(isPresent)
    .map((p) => {
      const c = ctx.characters[p.characterId];
      const s = states[p.characterId];
      if (!c || !s) return "";
      const spells = c.spells.map((sp) => `${sp.name} (${spellCost(c, sp, s)})`).join(", ") || "none";
      // What they have on: undressing is read against it.
      const inv =
        s.inventory
          .map((i) => `${i.name}${i.quantity > 1 ? ` x${i.quantity}` : ""}${i.equipped ? wornAs(i) : ""}${inState(i, c)}`)
          .join(", ") || "nothing";
      const bars = resourceDefs(c).map((r) => `${r.name} ${s.resources[r.key] ?? barMax(r, s)}/${barMax(r, s)}`).join(", ") || "no tracked bars";
      const role = p.characterId === ctx.chat.playerCharacterId ? " [the player]" : p.monster ? " [monster]" : p.status === "group" ? " [in the group]" : " [here, not in the group]";
      return `- ${c.name}${role}: ${bars}.${p.monster ? "" : ` Coins: ${s.coins ?? 0}.`} Actions/spells: ${spells}. Inventory: ${inv}.${
        s.conditions.length ? ` Conditions: ${s.conditions.join(", ")}.` : ""
      }`;
    })
    .filter(Boolean)
    .join("\n");
}

// ---------------------------------------------------------------------------
// Who speaks next
// ---------------------------------------------------------------------------

/** Someone who might speak: a character (key = their id) or a background figure (key = "crowd:<id>"). */
export interface Candidate {
  key: string;
  name: string;
  about: string;
}

/** Offered beside those present when the player only acts: nobody has to have something to say. */
export const TELLER: Candidate = { key: "narrator", name: "Narrator", about: "tells what comes of it, when nobody has a reason to speak" };

/**
 * Picks who reacts to the latest message. `followUp`: the round already
 * happened, so only pick someone who would clearly chime in (usually no one).
 */
export async function decideResponders(ctx: Ctx, candidates: Candidate[], signal?: AbortSignal, followUp = false): Promise<string[]> {
  if (candidates.length === 0) return [];

  const result = await completeJSON<{ responders: string[] }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "turn_decision",
    maxTokens: 120,
    temperature: 0.1,
    schema: {
      type: "object",
      properties: {
        responders: { type: "array", items: { type: "string", enum: candidates.map((c) => c.name) } },
      },
      required: ["responders"],
    },
    messages: [
      {
        role: "system",
        content: followUp
          ? "You are the game master of a group roleplay. The latest message was between other characters. Would any of the listed background figures naturally speak up right now, " +
            "because they were addressed, the talk concerns their job or business, or it would be odd for them to stay silent? Usually the answer is nobody. Pick at most one."
          : "You are the game master of a group roleplay. Decide which of the listed characters would naturally react to the latest message. " +
            "Pick a character if they are addressed, if the message concerns them, their work, their place or their belongings (whoever runs the tavern, when it or its furniture is talked of), or if their personality would make them chime in. " +
            "Background figures speak only when addressed or directly involved. Pick nobody if no one would plausibly react. Order them by who reacts first." +
            (candidates.includes(TELLER)
              ? " Pick only the Narrator when the latest message speaks to nobody and does nothing to anyone listed: looking around, walking, waiting, resting, handling things, thinking; and whenever the story says the player is alone, or the people listed aren't near."
              : ""),
      },
      {
        role: "user",
        content:
          `Who may respond:\n${candidates.map((c) => `- ${c.name}: ${c.about}`).join("\n")}\n\n` +
          `Recent conversation:\n${transcript(ctx, ctx.chat.messages.length, 8)}\n\nWho responds?`,
      },
    ],
  });

  const byName = new Map(candidates.map((c) => [c.name.toLowerCase(), c.key]));
  const picked = [...new Set(result.responders.map((n) => byName.get(n.toLowerCase())).filter((x): x is string => !!x))];
  return followUp ? picked.slice(0, 1) : picked;
}

// ---------------------------------------------------------------------------
// What mechanically happened
// ---------------------------------------------------------------------------

const ACTION_KINDS = [
  "cast",
  "use_item",
  "check",
  "contest",
  "enemy_attack",
  "damage",
  "heal",
  "gain_item",
  "lose_item",
  "coins",
  "equip_item",
  "unequip_item",
  "lift_curse",
  "repair_item",
  "add_condition",
  "remove_condition",
  "resource",
  "consume",
  "learn",
  "move",
  "leave",
  "join_group",
  "trade",
  "leave_group",
  "dies",
  "crowd_leave",
  "short_rest",
  "long_rest",
  "wait",
] as const;

/** A change in how the speaker feels about someone, asked for separately so the DM always weighs it. */
interface RawFeeling {
  toward: string;
  change: number;
  why: string;
}

interface RawAction {
  kind: (typeof ACTION_KINDS)[number];
  actor?: string;
  target?: string;
  name?: string;
  amount?: string;
  quantity?: number;
  ability?: Ability;
  /** For a contest: the ability the target resists with. */
  resist?: Ability;
  dc?: number;
  detail?: string;
}

export async function detectActions(ctx: Ctx, messageIndex: number, states: States, signal?: AbortSignal): Promise<Action[]> {
  const msg = ctx.chat.messages[messageIndex];
  if (!msg) return [];
  const speaker = nameOf(ctx, msg);
  const locName = (id?: string) => placeOf(ctx.chat, ctx.world, id)?.name;
  const here = ctx.chat.currentLocationId;
  const presentIds = new Set(ctx.chat.participants.filter((p) => isPresent(p) || p.status === "dead").map((p) => p.characterId));
  const cast = worldCast(ctx.characters, ctx.chat.worldId).filter((c) => !presentIds.has(c.id));
  const castLines = cast.map((c) => {
    const at = ctx.chat.whereabouts?.[c.id];
    return `- ${c.name} (${c.stats.className}), ${at ? (at === here ? "HERE, not yet noticed" : `at ${locName(at) ?? "somewhere"}`) : "whereabouts unknown"}`;
  });
  const crowd = crowdHere(ctx.chat);
  const customBars = [...new Set(ctx.chat.participants.flatMap((p) => resourceDefs(ctx.characters[p.characterId] ?? { stats: {} } as never).filter((r) => r.key !== HP && !r.tags?.length).map((r) => r.name)))];
  const names = ctx.chat.participants.filter(isPresent).map((p) => ctx.characters[p.characterId]?.name).filter(Boolean) as string[];
  const locations = chatPlaces(ctx.chat, ctx.world).filter((l) => !l.between?.spot || l.id === here).map((l) => l.name);
  const player = playerOf(ctx.chat, ctx.characters, ctx.settings);
  const feelings = feelingsSheet(ctx, states, player);
  const dayPartNames = calendarOf(ctx.world).dayParts.map((p) => p.name).join(", ");
  // Only a character's own message changes their feelings (where they show them).
  const feeler =
    msg.role === "character" && msg.characterId && msg.characterId !== player.character?.id && !isMonsterCharacter(ctx.characters[msg.characterId]) ? ctx.characters[msg.characterId] : undefined;
  const others = feeler
    ? [player.name, ...names.filter((n) => n !== feeler.name && n !== player.name)]
    : [];

  const rules = rulesOf(ctx.world);
  const attributes = attributesOf(rules);
  const key = (k: Ability) => attributeOf(k, rules)?.key ?? k;
  /** What the world's bars go by: "food", "drink". */
  const kinds = [...new Set(rules.bars.flatMap((b) => (b.tags ?? []).map((t) => t.tag)).filter(Boolean))];
  // What could be taught here: the world's own, and what someone present knows. Never by the player's own word.
  const pupils = ctx.chat.participants.filter((p) => isPresent(p) && !p.monster).flatMap((p) => ctx.characters[p.characterId] ?? []);
  const lessons = msg.role === "user" ? [] : [...new Map([...lessonsOf(rules), ...pupils.flatMap((c) => c.spells)].filter((s) => pupils.some((c) => canLearn(c, states[c.id], s))).map((s) => [norm(s.name), s.name])).values()].slice(0, 40);
  if (msg.role !== "user" && TEACHES.test(activeText(msg))) lessons.push(...unknownRecipes(ctx.chat, ctx.world).filter((r) => namesSpell(activeText(msg), r.name)).slice(0, 6).map((r) => `Recipe: ${r.name}`));
  // What the words rule out isn't explained, and can't be answered: reading the rules is most of the wait.
  const words = activeText(msg);
  const parts = calendarOf(ctx.world).dayParts.some((p) => words.toLowerCase().includes(p.name.toLowerCase()));
  const beasts = ctx.chat.participants.some((p) => p.monster && isPresent(p));
  const worn = ctx.chat.participants.filter(isPresent).flatMap((p) => states[p.characterId]?.inventory ?? []);
  const may = {
    cast: !!msg.characterId || beasts,
    contest: !!msg.characterId,
    coins: msg.role === "user" || PAYS.test(words) || SUM.test(words),
    equip: msg.role === "user" || msg.role === "character" && !!msg.characterId || worn.some((i) => namesSpell(words.toLowerCase(), i.name)),
    rest: RESTS.test(words),
    wait: HOURS.test(words) || parts,
    trade: ctx.chat.messages.slice(Math.max(0, messageIndex - 4), messageIndex + 1).some((m) => m.role === "user" && ASKS_TO_TRADE.test(activeText(m))),
    join: JOINS.test(words),
    // Never by the player's own word: it takes an action, an item or someone in the story.
    // Nor what a repair just paid for, or done with a kit, already did.
    mend: msg.role !== "user" && MENDS.test(words) && worn.some((i) => i.pieces && toRepair(i, rules).length) && !ctx.chat.messages.slice(Math.max(0, messageIndex - 2), messageIndex + 1).some((m) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "wear" && e.delta > 0)),
    lift: msg.role !== "user" && LIFTS.test(words) && worn.some((i) => cursesOf(i).length),
  };
  const ruledOut = new Set<string>([
    ...(may.cast ? [] : ["cast"]),
    ...(may.contest ? [] : ["contest"]),
    ...(may.coins ? [] : ["coins"]),
    ...(may.equip ? [] : ["equip_item", "unequip_item"]),
    ...(may.rest ? [] : ["short_rest", "long_rest"]),
    ...(may.wait ? [] : ["wait"]),
    ...(may.trade ? [] : ["trade"]),
    ...(may.join ? [] : ["join_group"]),
    ...(may.lift ? [] : ["lift_curse"]),
    ...(may.mend ? [] : ["repair_item"]),
  ]);
  const result = await completeJSON<{ actions: RawAction[]; feelings?: RawFeeling[] }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "game_actions",
    maxTokens: 600,
    schema: {
      type: "object",
      properties: {
        actions: {
          type: "array",
          maxItems: 8,
          items: {
            type: "object",
            properties: {
              kind: { type: "string", enum: ACTION_KINDS.filter((k) => !ruledOut.has(k) && (k !== "consume" || kinds.length) && (k !== "learn" || lessons.length)) },
              actor: { type: "string", enum: names.length ? names : undefined },
              target: { type: "string" },
              name: { type: "string" },
              amount: { type: "string" },
              quantity: { type: "integer" },
              ability: { type: "string", enum: attributes.map((a) => a.key) },
              resist: { type: "string", enum: attributes.map((a) => a.key) },
              dc: { type: "integer" },
              detail: { type: "string" },
            },
            required: ["kind"],
          },
        },
        ...(feeler && {
          feelings: {
            type: "array",
            maxItems: 2,
            items: {
              type: "object",
              properties: { toward: { type: "string", enum: others }, change: { type: "integer" }, why: { type: "string" } },
              required: ["toward", "change", "why"],
            },
          },
        }),
      },
      required: feeler ? ["actions", "feelings"] : ["actions"],
    },
    messages: [
      {
        role: "system",
        content: `You track game mechanics for a D&D-style roleplay. Read the LATEST message and list the mechanical actions that actually happen in it. A game engine will roll the dice and apply the results.

Action kinds:
${may.cast ? `- cast: the actor DELIBERATELY uses a spell or technique from THEIR actions list, and the text clearly shows it being used (named, or unmistakably described). A mood, a whisper, smoke or a glance is not a cast. Only the speaker of the latest message can cast. name = exact action name. target = party member for healing actions; for damaging ones, who it's aimed at (a monster, or for a monster, who it attacks).\n` : ""}- use_item: the speaker uses/drinks/attacks with an item they hold. name = item name. target = who they attack or use it on (always name the monster they attack; the engine rolls to hit).
- check: an uncertain, risky attempt against the world (climbing, picking a lock, spotting, recalling lore). actor, ability (${attributes.map((a) => (a.key === a.short.toLowerCase() ? a.key : `${a.key}: ${a.text || a.as.map((x) => JOBS[x]).join(", ")}`)).join("/")}), name = short label like "Athletics", optional dc.
${may.contest ? `- contest: someone in the scene TRIES to force something on another present character, who resists: grappling, shoving, pinning, intimidating, deceiving, charming, seducing, pickpocketing them, sneaking past them while they watch, or a creature's poison, fear or grab. Only the speaker of the latest message can start one, and only when the message shows them actually attempting it, with the outcome left open (both sides roll; the dice decide what happens next). Talking, arguing, shouting, insults, jokes, questions and denials are NOT contests. At most one contest per message. actor = who tries, target = who resists, ability = the actor's ability, resist = the target's ability (${key("str")} to break a grip, ${key("dex")} to dodge, ${key("con")} against poison, ${key("int")} to see through a trick, ${key("wis")} against fear, charm or compulsion, ${key("cha")} against intimidation), name = short label like "Grapple" or "Intimidate". Use contest instead of check when a person is on the other side. Not for a cast: the engine already rolls contests for resisted spells.\n` : ""}- enemy_attack: an NPC or monster attacks a PARTY MEMBER and the text does NOT already say whether it hits. The engine rolls to hit against armor. name = attacker (e.g. "goblin"), target = party member, amount = damage dice for the weapon (e.g. "1d6" knife, "1d8" sword, "2d6" greataxe, "1d4" punch).
- damage / heal: the text EXPLICITLY says a party member is hit, wounded, burned etc. (or healed) by something other than their own spell/item. target, amount (dice or number), name = the cause, naming the injury (e.g. "sword cut", "burned by the torch", "punched in the jaw"). One entry per blow that lands, never the same blow twice.
  Only real bodily injury (cuts, burns, blows that land with force). Words, insults, torn clothing, fear, shame, a slap, being groped, shoved, tripped or falling over are NOT damage. amount must be dice or a number.
  A party member who attacks, parries, dodges or blocks is NOT damaged. Attacks that miss or are deflected deal no damage. If unsure whether an attack lands, use enemy_attack instead of damage.
- gain_item: actor clearly receives, buys, takes or picks up an item. name = item (short noun, e.g. "Dagger"), quantity.
- lose_item: actor gives away, drops, sells, uses up or has stolen an item, or it is DESTROYED (shredded, torn to pieces, shattered, burned up). name = item, detail = how ("torn to pieces", "given to Mira"). The actor is the one who had it, never the receiver.
${may.lift ? `- lift_curse: someone in the story has just ENDED a curse or defect on what the actor wears or carries: lifted, cleansed, repaired. Not a promise, a price or a try. actor = whose item it is, name = that item.\n` : ""}${may.mend ? `- repair_item: someone in the story has just FINISHED repairing a damaged thing: mended, sharpened, fixed. Not a promise, a price or a try. actor = whose item it is, name = that item, one of: ${[...new Set(worn.filter((i) => i.pieces && toRepair(i, rules).length).map((i) => i.name))].join(", ")}.\n` : ""}${may.coins ? `- coins: coins clearly change hands: paid, paying, buying, selling, a bribe, a tip, loot, a reward, theft. actor = whose purse, amount = signed whole number ("+20" received, "-5" paid), name = what for ("bought a dagger", "paid the ferryman"). Coins passed between two present characters (a payment, a share, a sale) are two entries: the giver's "-N" and the receiver's "+N". Coins are never items: never gain_item or lose_item for coins, gold or money. Buying an item is coins (-price) plus gain_item; selling is coins (+price) plus lose_item. Only exact sums the text makes clear; no coins for prices merely mentioned or haggled over.\n` : ""}${may.equip ? `- equip_item / unequip_item: actor puts on or takes off clothing or armor, or readies or stows a weapon. They still have it. name = item from their inventory. Clothing removed or pulled off but not ruined is unequip_item, not lose_item and not damage.
  Being told, asked or ordered to dress or undress ("Get dressed", "Take that off") is not equip_item or unequip_item for anyone: only someone actually doing it. Talking about undressing isn't undressing.
  Undressing in general terms counts piece by piece, against what the inventory marks (worn): "strips down to her lingerie" takes off every worn piece except the lingerie; "strips naked" or "takes everything off" takes off every worn piece. One unequip_item per piece, by its inventory name, even when the text doesn't name it. Setting a weapon down is unequip_item for the weapon.\n` : ""}- add_condition / remove_condition: actor gains/loses a lasting condition. A body part the text plainly says is broken, crushed or useless is one too, named with its part: "broken left arm", "crushed foot". So is a part tied up or held fast ("bound hands", "bound feet", "pinned right arm"); remove_condition with the same words once it is freed. name = an adjective or state, e.g. poisoned, frightened, traumatized, exhausted, drunk, invisible (never a noun like "trauma"). When one of these fits, use its exact name: ${rules.effects.filter((e) => e.lasts !== "once" && !e.stuck).map((e) => e.name.toLowerCase()).join(", ")}.${kinds.length ? `\n- consume: someone present eats, drinks or uses up something that is NOT in their inventory: a meal at an inn, water from a stream. Only as the latest message shows it happen: not a meal already over, offered or talked about. actor = who, name = what ("bowl of stew"), detail = what kind of thing it is, one of: ${kinds.join(", ")}. The game works out what it does to them: never add a resource for it.` : ""}
${lessons.length ? `- learn: someone present has now MASTERED an action new to them: a teacher's lesson that ends in success, a secret handed on and understood. A recipe counts once it has been told or shown in full. Not for a lesson offered, begun, promised or only talked about, and never for watching someone use it. actor = who learned it, target = who taught it, name = the action, exactly one of: ${lessons.join(", ")}.\n` : ""}- resource: a party member's bar other than HP clearly changes for a reason other than their own spell/item${customBars.length ? ` (bars in play: ${customBars.join(", ")})` : ""}. target = party member, name = bar name, amount = signed number or dice ("-5" spent/drained, "+3" or "1d4" recovered).
${may.trade ? `- trade: the PLAYER asks a present character what they have for sale, or says they want to buy from or sell to them. actor = the seller. Never because someone shows, handles, studies or offers things without being asked. Not for a single item and price the text already settles (that's coins plus gain_item), and not when someone just mentions buying.\n` : ""}- move: the player has actually ARRIVED somewhere other than where they are now (the group comes along). Not for plans or intentions, and never for moving around within the same place: stepping closer to someone, crossing the room, going to the door, the bar, a table or a window is not a move. name = a known location's exact name if it matches; otherwise a short proper place name like "Upstairs Room", "Back Alley", "Market Square" (never a bare direction like "upstairs" or "outside", and never with the area it lies in: "Textile Quarter", not "Eastern Island - Textile Quarter"). detail = one short sentence describing a new place.${msg.role === "user" ? " This message is the player's own: setting out for a known location counts too (\"we head for Portus\", \"let's keep going to the mine\" as they walk on); the game works out how far they get." : ""}

${may.rest || may.wait ? "Time (only when the latest message makes it clear; talking and short actions need nothing):\n" : ""}${may.rest ? `- short_rest: the group actually stops for a breather of about an hour (catching their breath, bandaging up, a meal). actor = one of them.\n` : ""}${may.rest ? `- long_rest: the group actually beds down and sleeps the night (or a long sleep by day). actor = one of them.\n` : ""}${may.wait ? `- wait: the latest message plainly skips time ahead beyond the moment: "an hour later", "they wait until dusk", "by morning", "three days on the road", "the afternoon wears on". amount = how long ("2 hours", "30 minutes", "3 days"), OR name = the part of the day it skips to (${dayPartNames}). detail = what fills the time ("waiting for the tide"). Never together with move, short_rest or long_rest (those already pass the time), and not for time that is only mentioned or planned.\n` : ""}
Who is in the scene (only when the latest message makes it clear):
- leave: a present non-player character leaves, e.g. says they are heading somewhere and goes. name = them, target = destination if known.
${may.join ? "- join_group / leave_group: a present character agrees to travel with the player, or parts ways while staying here." : "- leave_group: a present character traveling with the player parts ways while staying here."} name = them.
- dies: a present non-player character is killed. name = them, detail = how.
- crowd_leave: a background figure listed below walks out of the scene. name = them.

${
  feeler
    ? `Feelings (the "feelings" list, separate from actions; scores run from -100 to 100, current ones under "Feelings" below):
- List how ${feeler.name}'s feelings toward ${others.join(" or ")} change in the latest message, judging by how ${feeler.name} reacts: warmed by a kindness, a rescue, a gift, flattery, a promise kept; hurt or angered by an insult, a threat, a lie found out, a betrayal, harm done. Anger, hurt or gratitude aimed at someone is a feeling change, not just a condition. toward = who it's about (${player.name} for the player), change = signed whole number, why = one sentence from ${feeler.name}'s point of view (e.g. "${feeler.name} is grateful that ${player.name} shared a last ration.").
  Size: 1 to 5 for small warmth or friction, 6 to 15 for something that matters to them, 16 to 30 only for life-changing acts (saving their life, a betrayal, an assault). Fit it to their personality and what they already feel. The scores under "Feelings" already include everything before the latest message: score only a NEW change shown in the latest message, never one for something that happened earlier. Ordinary chat changes nothing. Background figures have no scores.
  Most messages change nothing: then return an empty feelings list.\n`
    : ""
}

Rules:
- "Earlier context" is background only. Never list an action that happened in an earlier message, even if it was missed then; only actions written in the LATEST message count.
- Do not repeat what already happened earlier (gaining an item they already have, moving where they already are).
- Only things that DEFINITELY happen in the latest message. Not plans, offers, threats, or hypotheticals.
- Only party members and monsters (marked [monster]) have HP. Never emit damage for anyone else. Attacks on monsters are cast or use_item with that monster as target (the engine rolls to hit and applies the damage); don't also emit damage for them.
- Use names exactly as written in the party sheet.
- When in doubt, return an empty list. Most messages contain no actions.

Present (the player, their group, and others here):
${partySheet(ctx, states)}
${here ? `\nThe player is at: ${locName(here)}` : ""}
${locations.length ? `Known locations: ${locations.join(", ")}` : ""}
${castLines.length ? `\nWorld cast not in the scene (can enter):\n${castLines.join("\n")}` : ""}
${feelings ? `\nFeelings:\n${feelings}` : ""}
${crowd.length ? `\nBackground figures here:\n${crowd.map((m) => `- ${m.name}${m.details.length ? `: ${m.details.join("; ")}` : ""}`).join("\n")}` : ""}`,
      },
      {
        role: "user",
        content:
          `Earlier context:\n${transcript(ctx, messageIndex, 4, true) || "(none)"}\n\n` +
          `LATEST MESSAGE (${speaker}):\n${activeText(msg)}\n\nList the actions.`,
      },
    ],
  });

  const text = activeText(msg).toLowerCase();
  const monsters = new Set(ctx.chat.participants.filter((p) => p.monster).map((p) => norm(ctx.characters[p.characterId]?.name ?? "")));
  const actions = (result.actions ?? [])
    .map(toAction)
    .filter((a): a is Action => a !== null)
    // A character's cast has to show in the text: some word of the spell's name ("Scorching Ray": scorch…, ray).
    // The DM otherwise reads magic done TO someone as them casting. Monsters' attacks are often only described.
    .filter((a) => a.kind !== "cast" || monsters.has(norm(a.actor)) || namesSpell(text, a.spell))
    // Only the speaker casts, and only what they know ("coercive magic" in Voss's mouth isn't Voss casting Bram's spell).
    .filter((a) => a.kind !== "cast" || (sameName(a.actor, speaker) && knows(ctx, a.actor, a.spell)))
    // Desire moves a bar only when the words have it.
    .filter((a) => a.kind !== "resource" || !ofDesire({ name: a.resource }) || ofDesire({ name: text }))
    // No second contest for what was just rolled between the same two (the reply only plays out the result).
    .filter((a) => a.kind !== "contest" || !justContested(ctx, messageIndex, a.actor, a.target))
    // A lesson has to be about something there is, named in the text, and new to them.
    .filter((a) => {
      if (a.kind !== "learn") return true;
      const who = pupils.find((c) => sameName(c.name, a.actor));
      if (/^recipe: /i.test(a.action)) return !!who && lessons.some((n) => norm(n) === norm(a.action));
      return !!who && !knowsAction(who, states[who.id], a.action) && lessons.some((n) => norm(n) === norm(a.action)) && namesSpell(text, a.action);
    })
    // Only the speaker starts a contest, and only one per message.
    .filter((a) => a.kind !== "contest" || sameName(a.actor, speaker))
    // Strength against strength takes words of force: leading someone by the hand is none.
    .filter((a) => a.kind !== "contest" || a.ability !== "str" || a.resist !== "str" || !!fightOf(ctx.chat) || byForce(text))
    .filter((a, i, list) => a.kind !== "contest" || list.findIndex((b) => b.kind === "contest") === i)
    // Putting on or taking off: the message has to name the item, and it has to change something
    // (the DM otherwise repeats an earlier undressing on a message that doesn't mention it).
    .filter((a) => {
      if (a.kind !== "equip") return true;
      const who = Object.values(ctx.characters).find((c) => sameName(c.name, a.actor));
      const item = who && states[who.id]?.inventory.find((i) => norm(i.name) === norm(a.item) || norm(i.name).includes(norm(a.item)));
      if (item && !!item.equipped === a.equipped) return false;
      return namesSpell(text, a.item);
    })
  forWhich(actions, text, ctx, states);
  // The first look takes any talk of teaching for a lesson learned, so how far it got is asked by itself.
  for (const a of actions.filter((x) => x.kind === "learn")) if (!(await hasMastered(ctx, messageIndex, a.actor, a.action, signal))) actions.splice(actions.indexOf(a), 1);
  // Undressing in general words ("strips down to her lingerie") is read against what the speaker has on.
  const me = msg.characterId ? ctx.characters[msg.characterId] : undefined;
  if (me && msg.role === "character") {
    const worn = (states[me.id]?.inventory ?? []).filter((i) => i.kind === "armor" && i.equipped);
    const already = new Set(actions.filter((a) => a.kind === "equip" && norm(a.actor) === norm(me.name)).map((a) => norm((a as { item: string }).item)));
    for (const name of undressed(activeText(msg), worn.map((i) => i.name)))
      if (!already.has(norm(name))) actions.push({ kind: "equip", actor: me.name, item: name, equipped: false });
  }
  const presentNames = ctx.chat.participants.filter(isPresent).map((p) => ctx.characters[p.characterId]?.name).filter(Boolean) as string[];
  for (const f of feeler ? (result.feelings ?? []) : []) {
    let amount = Math.round(Number(f.change));
    if (!amount || !f.toward) continue;
    const why = f.why?.trim() ?? "";
    // A reason about someone else's feelings ("Serra is embarrassed…" for Voss) was copied from another character: skip it.
    const feels = "\\s+(?:is|was|feels|felt|seems|grows|becomes|finds|likes|dislikes|resents|appreciates)\\b";
    const about = presentNames.find((n) => new RegExp(`^(?:${n}|${callName(n)})${feels}`, "i").test(why));
    if (about && !sameName(about, feeler!.name) && !why.toLowerCase().startsWith(callName(feeler!.name).toLowerCase())) continue;
    // The sign follows the reason: "furious at Bram" is never warmer.
    const mood = moodOf(why);
    if (mood && Math.sign(amount) !== mood) amount = -amount;
    const target = norm(f.toward) === norm(player.name) ? (player.character?.name ?? PLAYER) : f.toward;
    actions.push({ kind: "relationship", actor: feeler!.name, target, amount, reason: f.why?.trim() || "" });
  }
  return actions;
}

const norm = (s: string) => s.trim().toLowerCase();
/** Something put where someone else has their things. */
const SLIPS = /\b(?:plant|slip|tuck|sneak|slid|hid|stash|stuff|drop|plac|put)\w*\b[^.!?]{0,80}\b(?:in|into|inside|on|onto|among|under)\b/i;
const MAKES = /\b(craft\w*|forg(?:e|es|ing)|smith\w*|brew\w*|mak(?:e|es|ing)|bak(?:e|es|ing)|cook\w*|sew\w*|weav\w*|build\w*|carv\w*|mix\w*|distil\w*|fletch\w*|assembl\w*|prepar\w*|stitch\w*|construct\w*|whittl\w*|hammer\w*|shap(?:e|es|ing)|smelt\w*|melt\w*|boil\w*|knit\w*|tailor\w*|mou?ld\w*|into (?:an?|the|some|my|our|new|\d+|two|three))\b/i;
const CUTS_UP = /\b(butcher\w*|gut(?:s|ting)?|fillet\w*|clean\w*|carv\w*|cut\w*|skin\w*|scal(?:e|es|ing)|dress(?:es|ing)?|prepar\w*)\b/i;
const UPGRADES = /\b(upgrad\w*|improv\w*|reinforc\w*|temper(?:s|ed|ing)?|strengthen\w*|enhanc\w*|hon(?:e|es|ed|ing)|better)\b/i;
const ENCHANTS = /\b(enchant\w*|imbu\w*|infus\w*|socket\w*|slot\w*|set(?:s|ting)?|install\w*|embed\w*|fit(?:s|ted|ting)?|bind\w*|fus(?:e|es|ed|ing)|appl(?:y|ies|ied))\b/i;
const DRAWS_OUT = /\b(extract\w*|disenchant\w*|dismantl\w*|salvag\w*|siphon\w*|(?:draw|pull|tak)\w*\b.{0,60}\b(?:out|apart|from))\b/i;
const PONDERS = /\b(recipe|deduc\w*|(?:work|figur|puzzl)\w* out|use for|uses for|could be made|can be made|could make|can make|made (?:of|with|from) (?:it|this|these)|experiment\w*)\b/i;
const TEACHES = /\b(recipe|formula|teach\w*|taught|how to|show(?:s|ed|n)? (?:you|them|him|her)|method|secret of)\b/i;
const MENDS = /\b(mend\w*|repair\w*|fix(es|ed)?|sharpen\w*|re-?forg\w*|patch(es|ed)?|whetstone|restor\w*|good as new)\b/i;
const LIFTS = /\b(curses?|cursed|hex(es|ed)?|jinx(ed)?|malice|bound|binding|defects?|mend\w*|repair\w*|fix(es|ed)?|cleans\w*|purif\w*|exorci\w*)\b/i;

/** -1 for a reason that's plainly bad feeling, +1 for plainly good, 0 when mixed or unclear. */
export function moodOf(why: string): number {
  const t = why.toLowerCase();
  const bad = /\b(furious|angry|anger|annoyed|irritat|disgust|resent|hurt|betray|offend|insult|humiliat|embarrass|appall|outrag|distrust|suspicio|wary|disappoint|frustrat|contempt|hate|hates|hatred|fear|afraid|scared|uneasy|upset|indignan|livid|enraged|violated|disturbed|uncomfortable)/.test(t);
  const good = /\b(grateful|gratitude|thankful|pleased|delight|happy|warm|fond|admir|impress|amused|touched|relieved|trust|respect|appreciat|charmed|flattered|proud|enjoy|likes|love|affection)/.test(t);
  return bad && !good ? -1 : good && !bad ? 1 : 0;
}

/** Whether this character has an action by that name. */
const knows = (ctx: Ctx, who: string, spell: string) => {
  const c = Object.values(ctx.characters).find((x) => sameName(x.name, who));
  const q = norm(spell);
  return !!c?.spells.some((s) => norm(s.name) === q || norm(s.name).startsWith(q) || q.startsWith(norm(s.name)));
};
/** "Lyra" and "Lyra Ashvale" are the same person. */
const sameName = (a: string, b: string) => norm(a) === norm(b) || norm(a) === callName(norm(b)) || norm(b) === callName(norm(a));

/** Words of an item's name that pick it out in prose ("drakebone", "corset"), not filler like "set". */
const GARMENT_FILLER = new Set(["set", "pair", "the", "of", "and", "with", "fine", "old", "new", "simple", "plain"]);
const nameWords = (name: string) => name.toLowerCase().split(/[^a-z']+/).filter((w) => w.length >= 4 && !GARMENT_FILLER.has(w));

/**
 * Worn pieces a message has its speaker take off: ones named right after a
 * removal word ("unfastens her drakebone corset"), and, when it says so only
 * in general words, all of them ("strips naked") or all but what they're left
 * in ("strips down to her lingerie", "stands in only the lingerie set").
 */
export function undressed(text: string, worn: string[]): string[] {
  // Only what they do, never what anyone says: "you forced her to strip naked" is talk.
  const t = text
    .replace(/"[^"]*"|“[^”]*”/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ");
  const off = new Set<string>();
  // Named: a removal word, then the garment within a few words.
  const removal =
    /\b(?:unfasten|unfastens|unfastened|unlace|unlaces|unlaced|unbutton|unbuttons|unbuttoned|unhook|unhooks|unhooked|untie|unties|untied|unbuckle|unbuckles|unbuckled|removes?|removed|removing|takes? off|took off|taking off|pulls? off|pulled off|peels? off|peeled off|shrugs? off|shrugged off|slips? (?:out of|off)|slipped (?:out of|off)|steps? out of|stepped out of|discards?|discarded|sheds?)\b((?:\s+\S+){1,6})/g;
  for (const m of t.matchAll(removal)) for (const n of worn) if (nameWords(n).some((w) => m[1].includes(w))) off.add(n);

  const strip = "(?:strip|strips|stripped|stripping|undress|undresses|undressed|undressing)";
  // What they're left in.
  const keptIn =
    t.match(new RegExp(`\\b${strip}\\s+(?:herself\\s+|himself\\s+|themselves\\s+)?(?:down\\s+)?to\\s+(?:just\\s+|only\\s+|nothing but\\s+)?(?:her|his|their|the|a)?\\s*([a-z' -]{3,60})`)) ??
    t.match(/\b(?:stands?|stood|standing|is|was|left|remains?|remained|wearing|wears|clad|dressed) (?:there )?(?:in )?(?:only|just|nothing but|nothing except|nothing save) (?:in )?(?:her|his|their|the|a)?\s*([a-z' -]{3,60})/);
  const all =
    new RegExp(`\\b${strip}\\s+(?:herself\\s+|himself\\s+|themselves\\s+)?(?:naked|nude|bare|completely|fully|entirely|off everything)\\b`).test(t) ||
    /\b(?:takes|took|pulls|pulled|peels|peeled) (?:off )?(?:everything|all (?:of )?(?:her|his|their) cloth\w*)\b/.test(t) ||
    /\b(?:stands|stood|is|was|left) (?:completely |entirely |stark )?(?:naked|nude)\b/.test(t);
  if (keptIn) {
    const kept = keptIn[1].split(/[^a-z']+/).filter((w) => w.length >= 4);
    for (const n of worn) if (!kept.some((w) => n.toLowerCase().includes(w))) off.add(n);
  } else if (all) for (const n of worn) off.add(n);
  return worn.filter((n) => off.has(n));
}

/** A contest between these two (either way round) in the last few messages. */
function justContested(ctx: Ctx, idx: number, a: string, b: string): boolean {
  const id = (x: string) => Object.values(ctx.characters).find((c) => c.id === x || norm(c.name) === norm(x) || norm(callName(c.name)) === norm(x))?.id;
  const pair = new Set([id(a), id(b)]);
  return ctx.chat.messages
    .slice(Math.max(0, idx - 3), idx)
    .some((m) => (m.swipes[m.activeSwipe]?.events ?? []).some((e) => e.type === "contest" && pair.has(e.actorId) && pair.has(e.targetId)));
}

/**
 * "Closer to Bram and Lyra", "by the door", "across the room": a spot within
 * the current place, not somewhere to travel to.
 */
/** A piece of furniture or a corner of a room: "Older Diver's Card Table". Nobody travels there. */
export const isSpot = (name: string) => /\b(table|booth|stool|bench|chair|armchair|couch|sofa|bedside|desk|fireside|windowsill|seat|rug|doorway|threshold|doorstep)s?$/i.test(name.trim());

export function isPosition(name: string): boolean {
  const n = norm(name).replace(/^the\s+/, "");
  return (
    /^(closer|close|near|nearer|next|beside|besides|by|behind|in front|across|toward|towards|away|over|up to|around|against|at|on|under|beneath|between|among|facing|opposite)\b/.test(n) ||
    /\b(the|her|his|their|my) (door|doorway|window|table|bar|counter|fire|fireplace|hearth|corner|wall|bed|chair|stool)$/.test(n) ||
    /\b(the room|the hall|the street)$/.test(n) && /^(across|other side|far side|middle|centre|center)/.test(n)
  );
}

const SPELL_FILLER = new Set(["the", "of", "and", "a", "an", "on", "to", "in", "with", "for"]);
/** The text mentions the spell: a word of its name, or that word's stem (first 5 letters). */
/** Which of someone's things an action is for, where it removes defects: read off the words. */
function forWhich(actions: Action[], said: string, ctx: Ctx, states: States): Action[] {
  const text = said.toLowerCase();
  const aimedAt = [...text.matchAll(/\b(?:on|onto|over|at|to|from|against|upon)\s+((?:\S+\s*){1,5})/g)].map((m) => m[1]).join(" . ");
  for (const a of actions) {
    if (a.kind !== "use_item" && a.kind !== "cast" && a.kind !== "lift_curse") continue;
    const whose = (a.kind !== "lift_curse" && a.target) || a.actor;
    const st = states[whose] ?? states[Object.values(ctx.characters).find((c) => states[c.id] && sameName(c.name, whose))?.id ?? ""];
    const all = (st?.inventory ?? []).filter((i) => a.kind !== "use_item" || norm(i.name) !== norm(a.item));
    if (a.kind === "lift_curse") a.item = thingNamed(text, all.filter((i) => cursesOf(i).length)) ?? a.item;
    else a.on = thingNamed(text, knownDefects(st)) ?? thingNamed(aimedAt, all) ?? thingNamed(text, all.filter((i) => i.pieces));
  }
  return actions;
}

/** The one of these things a text speaks of: by its full name, or by a word no other goes by. */
function thingNamed(text: string, things: { name: string }[]): string | undefined {
  const full = things.filter((i) => text.includes(norm(i.name)));
  if (full.length) return full.length === 1 ? full[0].name : undefined;
  const some = things.filter((i) => namesSpell(text, i.name));
  return some.length === 1 ? some[0].name : undefined;
}

function namesSpell(text: string, spell: string): boolean {
  const words = spell.toLowerCase().split(/[^a-z']+/).filter((w) => w.length >= 3 && !SPELL_FILLER.has(w));
  return !words.length || words.some((w) => new RegExp(`\\b${w.length > 5 ? w.slice(0, 5) : w}`).test(text));
}

/** Current feelings of each present character toward the player and the others, for the DM. */
function feelingsSheet(ctx: Ctx, states: States, player: { name: string; character?: Character }): string {
  const present = ctx.chat.participants.filter((p) => isPresent(p) && !p.monster).map((p) => ctx.characters[p.characterId]).filter(Boolean) as Character[];
  const you = { id: player.character?.id ?? PLAYER, name: player.name };
  return present
    .filter((c) => c.id !== player.character?.id)
    .map((c) => {
      const others = [you, ...present.filter((o) => o.id !== c.id && o.id !== you.id)];
      return `- ${c.name}: ${others.map((o) => `${o.name} ${scoreOf(states, c.id, o.id)} (${tierOf(scoreOf(states, c.id, o.id)).label})`).join(", ")}`;
    })
    .join("\n");
}

/** Places big enough to have parts, and what such a part is called. */
const TOWN = /\b(city|town|capital|metropolis|port|harbou?r town|megacity|colony|station)\b/i;
const PART = /\b(district|quarter|ward|row|docks?|market|harbou?r|borough|sector|block|side|end|hill|heights|yards?|streets?|square|plaza|gate|town)\b/i;
const ROOMY = /\b(room|upstairs|cellar|basement|attic|kitchen|chamber|stairs|corridor|balcony|roof|cell)\b/i;

const WAY_IN = /\b(door|doorway|hatch|entrance|threshold|trapdoor|portal)$/i;
const WHAT_IT_IS = ["a place of its own", "a spot in the room they were in", "no place: people or a thing"];

/**
 * Which place a new one is inside of: a room is in the tavern, the square
 * outside it is in the town. null = none of the places around the group, so
 * it goes on the world's own map.
 */
export async function placeInside(ctx: Ctx, messageIndex: number, name: string, detail: string, signal?: AbortSignal): Promise<{ inside: ID | null; interior?: boolean; called?: string; nowhere?: boolean; /** A part of town to put on the map too, with the place inside. */ part?: string }> {
  const places = chatPlaces(ctx.chat, ctx.world);
  const around = lineage(places, ctx.chat.currentLocationId);
  if (!around.length) return { inside: null };
  // Named for the way in ("The Marble Door"): what lies behind it needs a name of its own.
  const way = WAY_IN.test(name);
  // In a town big enough to have parts, a shop goes in the part it belongs to rather than beside the main square.
  const town = around.find((l) => TOWN.test(`${l.name} ${l.description.split(/(?<=[.!?])\s/)[0]}`) && !isInterior(places, l.id) && !PART.test(l.name));
  const parts = town ? placesOn(places, town.id).filter((l) => PART.test(l.name) && !around.includes(l) && !isInterior(places, l.id)).slice(0, 8) : [];
  const NONE = "none of these";
  const msg = ctx.chat.messages[messageIndex];
  try {
    const res = await completeJSON<{ is: string; called?: string; inside: string; roofed: boolean; part?: string }>({
      profile: dmProfile(ctx.settings),
      signal,
      schemaName: "place_inside",
      maxTokens: 140,
      temperature: 0,
      schema: {
        type: "object",
        properties: {
          is: { type: "string", enum: way ? [WHAT_IT_IS[0]] : WHAT_IT_IS },
          ...(way && { called: { type: "string", maxLength: 40 } }),
          inside: { type: "string", enum: [...new Set([...around.map((l) => l.name), NONE])] },
          roofed: { type: "boolean" },
          ...(town && { part: { type: "string", maxLength: 40 } }),
        },
        required: ["is", ...(way ? ["called"] : []), "inside", "roofed", ...(town ? ["part"] : [])],
      },
      messages: [
        {
          role: "system",
          content: `You keep the map of a roleplay game. Places can hold smaller places. The story seems to have reached a new place.
- is: "${WHAT_IT_IS[0]}" for any room, building, street or stretch of land they have gone to, however near; also what lies behind a door they went through. "${WHAT_IT_IS[1]}" for a table, a seat or a corner of the very room they were in already. "${WHAT_IT_IS[2]}" when it only names people or things.
${way ? '- called: they went through it, so this is the place BEHIND it. A short proper name for that place, as a map would have it ("Sunken Hall"), never the way in itself.\n' : ""}- roofed: true if it is under a roof or underground, where rain can't reach.
- inside: which place it is inside of: the smallest one below that really contains it.
- A room, cellar, back room, stairs or balcony of a building is inside that building.
- A street, square, market, yard, other building or gate that was reached by going OUT of a building is not inside that building. It is inside whatever holds them both: the town, or the land.
- Going from one outdoor spot to another, or into a building from a square: the new place is beside the old one, so it is inside whatever holds them both.
- "${NONE}" only when it lies outside all of them.${
            town
              ? `
- part: only for a shop, workshop, temple, house or other building in ${town.name} that they crossed town to reach: the part of ${town.name} it stands in. ${parts.length ? `Use one of these if it fits: ${parts.map((l) => l.name).join(", ")}. Otherwise a` : "A"} short proper name that suits what is found there ("Crafters' District", "Lantern Row", "The Docks"). "" for anything else: a street, a square, a room, or a building right where they already were.`
              : ""
          }`,
        },
        {
          role: "user",
          content: `Places, smallest first:
${around.map((l, i) => `- ${l.name}${i === 0 ? " (where they were until now)" : ""}: ${l.description.slice(0, 160)}`).join("\n")}

What happened:
${msg ? activeText(msg).slice(-1200) : ""}

The new place: ${name}${detail ? ` (${detail})` : ""}

What is it, and what is it inside of?`,
        },
      ],
    });
    const picked = around.find((l) => l.name === res.inside);
    const rest = { interior: res.roofed, ...(way && { called: res.called?.trim() && !WAY_IN.test(res.called.trim()) ? placeName(res.called, around[0]) : `Beyond ${name.replace(/^The /, "the ")}` }), ...(res.is !== WHAT_IT_IS[0] && { nowhere: true }) };
    // Its own part of town: one the map has, or a new one.
    const part = town && res.roofed && res.is === WHAT_IT_IS[0] && (picked === town || (picked === around[0] && !isInterior(places, picked.id)) || !picked) && !ROOMY.test(name) ? res.part?.trim().replace(/[.]+$/, "") : "";
    if (town && part) {
      const known = parts.find((l) => sameName(l.name, part));
      if (known) return { inside: known.id, ...rest };
      if (!places.some((l) => sameName(l.name, part)) && !sameName(part, name) && /^\p{Lu}/u.test(part)) return { inside: town.id, ...rest, part };
    }
    if (picked || res.inside === NONE) return { inside: checkInside(places, picked?.id, name) ?? null, ...rest };
  } catch (err) {
    if (signal?.aborted) throw err;
    console.warn("Placing a new place failed", err);
  }
  return { inside: guessInside(places, ctx.chat.currentLocationId, name) ?? null };
}

/** An item name that is really money: "Coins", "20 gold", "a pouch of coins". */
const MONEY = /^(an?\s+)?((small |heavy |leather )?(pouch|purse|bag|handful|stack) of\s+)?(\d+\s+)?(coins?|gold|gold (pieces|coins)|silver( (pieces|coins))?|copper( (pieces|coins))?|gp|money)$/i;
const moneyIn = (name: string) => Number(name.match(/\d+/)?.[0] ?? 0);

function toAction(r: RawAction): Action | null {
  const name = r.name?.trim() ?? "";
  const actor = r.actor?.trim() ?? "";
  switch (r.kind) {
    case "cast":
      return actor && name ? { kind: "cast", actor, spell: name, target: r.target || undefined } : null;
    case "use_item":
      return actor && name ? { kind: "use_item", actor, item: name, target: r.target || undefined } : null;
    case "check":
      // A check has to say what's being tried.
      return name && norm(name) !== "check" ? { kind: "check", actor: actor || undefined, ability: r.ability, label: name, dc: r.dc } : null;
    case "trade":
      return actor ? { kind: "trade", actor } : null;
    case "contest":
      // A contest has to say what's being tried ("Grapple", "Intimidate").
      return actor && r.target && r.ability && r.resist && name && norm(name) !== "contest" ? { kind: "contest", actor, target: r.target, ability: r.ability, resist: r.resist, label: name } : null;
    case "enemy_attack": {
      const target = r.target || actor;
      return target ? { kind: "enemy_attack", attacker: name || "An enemy", target, damage: r.amount || "1d6" } : null;
    }
    case "damage":
    case "heal": {
      const target = r.target || actor;
      return target && r.amount ? { kind: r.kind, target, amount: r.amount, reason: name || r.kind } : null;
    }
    case "coins": {
      const amount = r.amount?.replace(/\s|coins?|gold|gp|silver|copper/gi, "") ?? "";
      return actor && amount && /\d/.test(amount) ? { kind: "coins", actor, amount, reason: name || r.detail?.trim() || "coins" } : null;
    }
    case "gain_item":
      // Money listed as an item is coins.
      if (actor && MONEY.test(name)) return { kind: "coins", actor, amount: `+${r.quantity || moneyIn(name) || 1}`, reason: r.detail?.trim() || "received" };
      return actor && name ? { kind: "gain_item", actor, item: name, quantity: r.quantity } : null;
    case "lose_item":
      if (actor && MONEY.test(name)) return { kind: "coins", actor, amount: `-${r.quantity || moneyIn(name) || 1}`, reason: r.detail?.trim() || "paid" };
      return actor && name ? { kind: "lose_item", actor, item: name, quantity: r.quantity, reason: r.detail?.trim() || undefined } : null;
    case "equip_item":
    case "unequip_item":
      return actor && name ? { kind: "equip", actor, item: name, equipped: r.kind === "equip_item" } : null;
    case "add_condition":
    case "remove_condition":
      return actor && name ? { kind: "condition", actor, condition: name, add: r.kind === "add_condition" } : null;
    case "resource": {
      const target = r.target || actor;
      return target && name && r.amount ? { kind: "resource", target, resource: name, amount: r.amount, reason: "the scene" } : null;
    }
    case "consume":
      return actor && name ? { kind: "consume", actor, what: name, tag: r.detail?.trim() || "" } : null;
    case "learn":
      return actor && name ? { kind: "learn", actor, action: name, from: r.target?.trim() || undefined } : null;
    case "move":
      return name && !isPosition(name) ? { kind: "move", location: name, detail: r.detail } : null;
    case "lift_curse":
      return actor ? { kind: "lift_curse", actor, item: name || undefined } : null;
    case "repair_item":
      return actor ? { kind: "mend", actor, item: name || undefined } : null;
    case "join_group":
    case "leave_group": {
      const who = name || actor || r.target || "";
      return who ? { kind: r.kind, who } : null;
    }
    case "leave": {
      const who = name || actor;
      return who ? { kind: "leave", who, destination: r.target || undefined } : null;
    }
    case "dies": {
      const who = name || actor || r.target || "";
      return who ? { kind: "dies", who, reason: r.detail || undefined } : null;
    }
    case "crowd_leave":
      return name ? { kind: "crowd_leave", name } : null;
    case "short_rest":
    case "long_rest":
      return actor ? { kind: "rest", actor, length: r.kind === "short_rest" ? "short" : "long" } : null;
    case "wait":
      return r.amount || name ? { kind: "wait", amount: r.amount || undefined, until: name || undefined, reason: r.detail?.trim() || undefined } : null;
    default:
      return null;
  }
}

/**
 * A resisted spell or technique took hold: what it does to the target right
 * away, from its description ("remove all of their clothes" → each worn piece
 * comes off). Applied before anyone replies, so the story starts from it.
 */
export async function spellEffect(ctx: Ctx, caster: Character, target: Character, spell: Spell, states: States, signal?: AbortSignal, detail?: string): Promise<Action[]> {
  const st = states[target.id];
  const inv = (st?.inventory ?? []).map((i) => `${i.name}${i.equipped ? wornAs(i) : ""}`).join(", ") || "nothing";
  const KINDS = ["unequip_item", "equip_item", "lose_item", "add_condition", "remove_condition", "resource", "damage", "heal"] as const;
  const result = await completeJSON<{ actions: RawAction[] }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "spell_effect",
    maxTokens: 400,
    temperature: 0.2,
    schema: {
      type: "object",
      properties: {
        actions: {
          type: "array",
          maxItems: 8,
          items: {
            type: "object",
            properties: { kind: { type: "string", enum: [...KINDS] }, name: { type: "string" }, amount: { type: "string" } },
            required: ["kind", "name"],
          },
        },
      },
      required: ["actions"],
    },
    messages: [
      {
        role: "system",
        content: `You apply the effects of what people do in a D&D-style game. ${caster.name} used "${spell.name}" on ${target.name}, and it took hold. What it does: ${spell.description || spell.name}\n${typeNote(spell, rulesFor(caster))}${detail ? `\nHow ${caster.name} used it this time (this decides the effect): ${detail}` : ""}

${target.name} right now: inventory ${inv}.${st?.conditions.length ? ` Conditions: ${st.conditions.join(", ")}.` : ""}

List what it does to ${target.name} immediately, exactly as described, nothing more:
- unequip_item / equip_item: a piece of clothing, armor or a weapon comes off (or goes on). name = the exact inventory name. Taking off "all clothes" is one unequip_item for EVERY item marked (worn); "armor" means the armor pieces.
- lose_item: something is taken, destroyed or dropped for good. name = exact inventory name.
- add_condition / remove_condition: a lasting state, name = adjective (charmed, frightened, asleep, slowed, compelled, restrained, pinned, prone, grappled…). When one of these fits, use its exact name: ${rulesOf(ctx.world).effects.filter((e) => e.lasts !== "once").map((e) => e.name.toLowerCase()).join(", ")}.
- resource: a bar other than HP changes. name = bar, amount = signed number or dice.
- damage / heal: HP changes. amount = dice or number, name = the cause.
Only what the description and how it was used say. Clothing or gear comes off ONLY if they say so: pinning, tackling, grabbing or hurting someone doesn't undress them.
An effect that only makes them say or feel something has no entries.`,
      },
      { role: "user", content: "List the effects." },
    ],
  });
  // Gear changes need the spell's own words to call for them (the model reaches for "unequip" on anything).
  const said = `${spell.name} ${spell.description} ${detail ?? ""}`;
  const gearWords = /\b(strip|undress|disrob|unequip|remove|take off|takes off|off with|disarm|steal|snatch|grab (?:the|her|his|their)|drop|naked|nude|cloth|garment|armou?r|weapon|equip|wear|dress|melt|dissolv|vanish)/i.test(said);
  // Bars it changes by rule have changed already.
  const did = new Set(barsFor(spell).target.map((b) => barName(b.key, target).toLowerCase()));
  return (result.actions ?? [])
    .map((r) => toAction({ ...r, actor: target.name, target: target.name }))
    .filter((a): a is Action => a !== null)
    .filter((a) => !(a.kind === "resource" && did.has(a.resource.toLowerCase())))
    .map((a) => (a.kind === "condition" ? { ...a, by: caster.id } : a))
    .filter((a) => (a.kind !== "equip" && a.kind !== "lose_item") || gearWords || namesSpell(said, "item" in a ? a.item : ""));
}

/** How far a lesson got by the end of a message: only one that's over has taught anything. */
async function hasMastered(ctx: Ctx, upto: number, who: string, action: string, signal?: AbortSignal): Promise<boolean> {
  const recipe = /^recipe: /i.test(action);
  const stages = ["not being taught", "offered or promised", recipe ? "told a part of it" : "practising, not there yet", recipe ? "has been told or shown all of it" : "can do it alone now"];
  if (recipe) action = `how to make ${action.slice(8)}`;
  const r = await completeJSON<{ quote: string; stage: string }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "lesson",
    maxTokens: 120,
    temperature: 0,
    schema: { type: "object", properties: { quote: { type: "string" }, stage: { type: "string", enum: stages } }, required: ["quote", "stage"] },
    messages: [
      { role: "system", content: `You read a roleplay scene and say how far ${who} has come in learning "${action}" by the end of the last message.\n- quote: the few words that show it, copied from the last message.\n- stage: one of ${stages.map((s) => `"${s}"`).join(", ")}. The last one only if the message plainly shows ${who} succeeding at it, or says that ${who} has learned it.` },
      { role: "user", content: `${transcript(ctx, upto, 2) || "(nothing)"}\n\nLAST MESSAGE:\n${activeText(ctx.chat.messages[upto])}` },
    ],
  });
  return r.stage === stages[3];
}

/** One small question about a character, which an effect hangs on: "the wearer is Celestine". */
export async function judge(ctx: Ctx, question: string, thing: { name: string; description: string }, user: Character, target: Character, signal?: AbortSignal): Promise<boolean> {
  const who = (c: Character) => `${c.name}: ${c.description.slice(0, 700)}`;
  const r = await completeJSON<{ why: string; answer: "yes" | "no" }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "judge",
    maxTokens: 80,
    temperature: 0,
    schema: { type: "object", properties: { why: { type: "string" }, answer: { type: "string", enum: ["yes", "no"] } }, required: ["why", "answer"] },
    messages: [
      { role: "system", content: "You judge one condition in a roleplay game: is it true right now? Go by what is written, and answer no when nothing says so.\n- why: under 12 words.\n- answer: yes or no." },
      {
        role: "user",
        content: `${thing.name}: ${thing.description}\n\nUsed or worn by ${who(user)}${target.id !== user.id ? `\n\nUsed on ${who(target)}` : ""}\n\nJust before:\n${transcript(ctx, ctx.chat.messages.length, 3) || "(nothing)"}\n\nThe condition: ${question}\nIs it true?`,
      },
    ],
  });
  return r.answer === "yes";
}

const WHILE = /\b(?:(?:only\s+)?(?:while|when|whenever|during)\s+.+|(?:at|by) (?:night|day)|under ?water|in the .+|on (?:the )?.+)$/i;
/** Which of these bear on a roll about to be made: "deciphering old texts" on reading a stone tablet. In the order given. */
export async function bearsOn(ctx: Ctx, roll: string, who: Character, about: string[], signal?: AbortSignal): Promise<boolean[]> {
  const FITS = ["it is this very task, right now", "related, but another task", "nothing to do with it"];
  // "Balance, while diving": whether they are diving is asked on its own, or it gets overlooked.
  const only = about.map((a) => WHILE.exec(a)?.[0]);
  const place = placeOf(ctx.chat, ctx.world, ctx.chat.currentLocationId);
  const r = await completeJSON<{ trying: string } & Record<string, string>>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "bears_on",
    maxTokens: 80 + about.length * 30,
    temperature: 0,
    schema: {
      type: "object",
      properties: {
        trying: { type: "string", maxLength: 120 },
        ...Object.fromEntries(about.flatMap((_, i) => [...(only[i] ? [[`now_${i + 1}`, { type: "string", enum: ["yes", "no"] }]] : []), [`knack_${i + 1}`, { type: "string", enum: FITS }]])),
      },
      required: ["trying", ...about.flatMap((_, i) => [...(only[i] ? [`now_${i + 1}`] : []), `knack_${i + 1}`])],
    },
    messages: [
      {
        role: "system",
        content: `In a roleplay game, someone is about to roll dice. Each knack below gives a bonus or a penalty on tasks it fits.
- trying: what they are trying to do, under 12 words.
- knack_1 and so on: how each knack stands to this task. "${FITS[0]}" when an ordinary reader would say the task is a case of it, even if the words differ: digging out a wall is excavation, reading runes is deciphering old texts. A knack with a condition ("while swimming", "at night") needs that condition met at this moment too: talking about the sea is not swimming. Playing cards is not balance; arguing is not concentration, and lifting or forcing something is not balance. Often none fit.${only.some(Boolean) ? `\n- now_1 and so on: whether that knack's condition is true at this very moment, where they are and as they roll. Having done it earlier, or being dressed for it, is "no".` : ""}`,
      },
      { role: "user", content: `Just before:\n${transcript(ctx, ctx.chat.messages.length, 3) || "(nothing)"}\n\n${place ? `Where they are: ${place.name}\n` : ""}${who.name} rolls: ${roll}\n\nKnacks:\n${about.map((a, i) => `knack_${i + 1}: ${a}${only[i] ? ` (now_${i + 1}: is it true right now: "${only[i]}"?)` : ""}`).join("\n")}` },
    ],
  });
  return about.map((_, i) => r[`knack_${i + 1}`] === FITS[0] && (!only[i] || r[`now_${i + 1}`] === "yes"));
}

// ---------------------------------------------------------------------------
// What the player's own words try to do
// ---------------------------------------------------------------------------

/** Tries against the world, and the ability each is rolled on. */
const FEATS: [string, string, Ability][] = [
  ["Climb, jump, swim or force something", "Athletics", "str"],
  ["Balance, tumble, dodge past or squeeze through", "Acrobatics", "dex"],
  ["Hide or move unseen", "Stealth", "dex"],
  ["Pick a lock, disarm a trap or do fine handwork", "Sleight of hand", "dex"],
  ["Endure pain, poison, cold or strain", "Endurance", "con"],
  ["Recall lore or work something out", "Lore", "int"],
  ["Search, listen or look closely for something", "Perception", "wis"],
  ["Track, forage, tend a wound or calm an animal", "Survival", "wis"],
  ["Perform for an audience", "Performance", "cha"],
];
/** Tries against someone who resists: what each side rolls. The last says whether words alone can do it. */
const BOUTS: [string, string, Ability, Ability, boolean][] = [
  ["Grapple, pin, shove or trip someone", OVERPOWER, "str", "str", false],
  ["Threaten or frighten someone", "Intimidate", "cha", "wis", true],
  ["Lie to, trick or bluff someone", "Deceive", "cha", "wis", true],
  ["Charm, seduce or talk an unwilling person into something", "Persuade", "cha", "wis", true],
  ["Pick someone's pocket or snatch what they hold", "Steal", "dex", "wis", false],
];
/** What a move rests on, in plain words. */
const RESTS_ON: Record<string, Ability> = { strength: "str", "quickness or a deft hand": "dex", stamina: "con", "reason or knowledge": "int", "insight or will": "wis", "charm or nerve": "cha" };
/** A move of the match or brawl that's on, by name; and one of the player's own making. */
const FREE = "Move: ";
const OWN_MOVE = "Move: another one of their own, in the spirit of the match";
interface Own { name?: string; by?: string; against?: string }
const ownMove = (me: Character, target: ID, own?: Own, plain?: { label: string; ability: Ability; resist: Ability }): Action => {
  const name = own?.name?.trim().replace(/[.:]+$/, "").slice(0, 40);
  if (name && RESTS_ON[own!.by ?? ""] && RESTS_ON[own!.against ?? ""]) return freeAction(me.id, target, { name, ability: RESTS_ON[own!.by!], resist: RESTS_ON[own!.against!] });
  if (plain) return freeAction(me.id, target, { name: plain.label, ability: plain.ability, resist: plain.resist });
  const { str, dex } = me.stats.abilities;
  const by = dex > str ? "dex" : "str";
  return freeAction(me.id, target, { name: "A move of their own", ability: by, resist: by });
};
const STUNT = "Use something of the surroundings against someone";
/** Answers that roll nothing. They come first on the menu: most messages are one of these. */
const NO_DICE = {
  ordinary: "No dice: talk, a question, a gesture, a look, walking, taking the stairs or a ladder, sitting, eating or drinking",
  waits: "No dice: gets ready, draws a weapon, waits or holds back",
  asks: "No dice: tells or asks someone else to act",
  tells: "No dice: speaks of something past, planned or joked about",
};

/** A message as what is said and what is done: speech in quotes, the rest is doing. */
export function saidAndDone(text: string): { said: string; done: string } {
  const said: string[] = [];
  const done = text.replace(/"([^"]*)"?|“([^”]*)”?/g, (_, a, b) => (said.push((a ?? b ?? "").trim()), " "));
  return { said: said.filter(Boolean).join(" … "), done: done.replace(/[*_]/g, "").replace(/\s+/g, " ").trim() };
}

const deedLabel = (name: string, deed: Deed): string => {
  const it = theThing(name);
  return { open: `Open ${it}`, search: `Look through what's in ${it}`, close: `Close ${it}`, pick: `Pick the lock of ${it}`, break: `Break or smash ${it}`, light: `Light ${it}`, douse: `Put out ${it}`, take: `Take, pocket or carry off ${it}` }[deed];
};

/** Words worth matching on, cut to their stem ("restrained", "restrains"). */
const stems = (text: string) => new Set((text.toLowerCase().match(/[a-z']{4,}/g) ?? []).filter((w) => !COMMON.has(w)).map((w) => w.slice(0, 5)));
const COMMON = new Set("with that this from their them they your into over when while then than have what where target someone something against".split(" "));
const sharesWord = (text: string, about: string) => {
  const want = stems(about);
  return [...stems(text)].some((w) => want.has(w));
};
/** Words of using something up, whatever they call it. */
const USES_UP = /\b(heal\w*|cur(e|es|ing)|drink\w*|drank|sip\w*|swallow\w*|quaff\w*|gulp\w*|swig\w*|eat\w*|ate|bit(e|es|ing)|chew\w*|nibble\w*|munch\w*|appl(y|ies|ied|ying)|smear\w*|rub\w*|us(e|es|ed|ing)|read\w*|unroll\w*|recit\w*|uncork\w*|pour\w*|sprinkl\w*|burn\w*|light\w*|crush\w*|throw\w*|hurl\w*|toss\w*|break\w*|smash\w*|inhal\w*|sniff\w*|activat\w*|trigger\w*)\b/i;
/** "a mana elixir" isn't their healing potion; "the vial" may well be. */
export function meansItem(text: string, about: string): boolean {
  const m = /\b([a-z']+) (?:potion|elixir|vial|flask|bottle|draught|tonic|salve|scroll|philter)s?\b/i.exec(text);
  const plain = /^(a|an|the|his|her|their|my|one|last|small|little|another|its|this|that|old|glass)$/i;
  // Picking apples uses up nothing they carry.
  if (!m) return USES_UP.test(text) || sharesWord(text, about);
  return plain.test(m[1]) || about.toLowerCase().includes(m[1].toLowerCase());
}

const EVERYTHING = /\b(everything|anything|whatever|all of (it|them)|(it|them) all|take all|the lot|contents|loot|empt(y|ies)|clear|ransack)\b/i;
const TAKES = /\b(?:take|takes|taking|grab|grabs|grabbing|pocket|pockets|snatch|snatches|scoop|scoops|collect|collects|gather|gathers|pick up|picks up|help myself to)\b(.*)/i;

/** A rubbing, a sketch or a copy of something leaves it where it is. */
const COPIES = /\b(rubbings?|cop(y|ies)|sketch(es)?|tracings?|drawings?|notes?|measure(ments?)?|impressions?|imprint|likeness|pictures?|readings?|samples?)\s+(of|from)\b/i;
const CARRIES = /\b(tak(e|es|ing)|took|grab\w*|pocket(s|ed|ing)?|snatch\w*|scoop\w*|collect\w*|gather\w*|pick\w* (\S+ ){0,4}up|lift\w*|carr(y|ies|ying|ied)|haul\w*|pull\w*|pry\w*|pries|unhook\w*|unscrew\w*|remov\w*|steal\w*|stole|swip\w*|slip\w*|tuck\w*|stow\w*|put\w*|pack(s|ed|ing)?|keep\w*|claim\w*|help myself|fetch\w*|bring\w*|shoulder(s|ed|ing)|drag\w*|extract\w*|pris(es?|ing)|(?<!\b(?:feel|feels|felt|am|is|are) )free(s|ing)? (it|the|this|that|an?|one)|(dig|dug|chip|chisel|cut|work|ease)\w* (\S+ ){0,6}(out|loose|free))\b/i;
/** Words of breaking something, by any wording. */
const BREAKS = /\b(break(s|ing)?|smash\w*|shatter\w*|crush\w*|destroy\w*|splinter\w*|batter\w*|hack\w*|kick\w*|bash\w*|demolish\w*|snap(s|ping)?|crack(s|ing)?|ruin(s|ing)?|cleav\w*|chop\w*|hammer\w*|ram(s|ming)?|slam\w*|hit(s|ting)?|strik\w*|punch\w*|wreck\w*|tear\w*|force\w*)\b/i;
/** Whether these words carry something off, by any wording. */
export const carriesOff = (words: string) => CARRIES.test(words) && !COPIES.test(words);

/** The things and coins their words name, of what a place holds. */
function namedIn(words: string, hold: { items: { name: string; quantity: number; description: string }[]; coins: number }, actor: ID, id: ID): Extract<Action, { kind: "swap" }> | undefined {
  const lots = /\b(all|every|each|both)\b/i.test(words);
  const has = (of: string) => (of.toLowerCase().match(/[a-z']{4,}/g) ?? []).some((w) => new RegExp(`\\b${w}s?\\b`, "i").test(words));
  let named = hold.items.filter((i) => has(i.name));
  if (!named.length && lots) named = hold.items.filter((i) => has(i.description));
  const money = hold.coins > 0 && /\b(coins?|gold|money)\b/i.test(words);
  if (!named.length && !money) return undefined;
  return { kind: "swap", actor, hold: id, take: named.map((i) => ({ name: i.name, quantity: lots ? i.quantity : 1 })), coins: money ? hold.coins : 0 };
}

/** Words of real harm: in a match, only these make a typed move more than a move. */
const IN_EARNEST = /\b(kill\w*|murder\w*|maim\w*|cripple\w*|wound\w*|injure\w*|for real|in earnest|draw(s|ing)? blood|break(s|ing)? (his|her|their|its) (nose|jaw|arm|leg|neck|ribs?|bones?|fingers?|skull|face|wrist|knee)|(stab|slash|gut|slit)(s|bing|ting|ing)? (him|her|them|it|his|her|their|\p{Lu}\w*)|as hard as|with all (my|his|her|their) (might|strength)|no longer (playing|a game)|enough (games|playing))\b/iu;
/** Blows meant to hurt, whoever strikes them. Any other rough handling is a shove or a hold, and wounds nobody. */
const BLOWS = /\b(attack\w*|punch\w*|hit(s|ting)?|str(ike|ikes|iking|uck)|kick\w*|head-?butt\w*|elbow(s|ed|ing)|knee(s|d|ing)?|fists?|smash\w*|bash\w*|beat(s|ing)?|slug(s|ged|ging)?|sock(s|ed)|jab\w*|uppercut\w*|haymaker|swing(s|ing)? (at|for|my|his|her|their|a)|chok\w*|strangl\w*|throttl\w*|claw(s|ed|ing)?|goug\w*|bit(e|es|ing)|lash\w* out|pummel\w*|batter\w*|clobber\w*|thrash\w*|maul\w*|lung(e|es|ing) (at|for)|squeez\w* (his|her|their|its) (throat|neck)|stomp\w*|deck(s|ed)|hurt\w*|brain(s|ed)|crack(s|ing)? (him|her|them|his|her|their))\b/i;
/** Ladders and stairs are made for climbing: only haste, danger or a bad ladder makes a feat of it. */
const EASY_WAY = /\b(ladders?|stairs?|stairway|staircase|ramp|gangplank)\b/i;
const HARD_WAY = /\b(?:(?:no|without|instead of|rather than|before (?:anybody|anyone|somebody|someone)\b.*?)\s+(?:an?y?\s+|the\s+)?(?:[\p{L}-]+\s+)?(?:ladders?|stair\p{L}*|ramp|gangplank)|run\w*|rac(e|es|ing)|sprint\w*|jump\w*|leap\w*|swing\w*|dash\w*|hurr\w*|chas\w*|broken|rotten|rickety|crumbl\w*|collaps\w*|slick|slippery|icy|burning|storm\w*|missing rungs?|carry\w*|dodg\w*|sway\w*)\b/iu;
export const easyClimb = (words: string) => EASY_WAY.test(words) && !HARD_WAY.test(words);
const WALKS = /\b(?:go(?:es)?|walks?|heads?|steps?|climbs?|returns?|leaves?|makes? (?:my|his|her|their|your|our) way|descends?|hurr(?:y|ies)|strolls?|wanders?|slips?|sneaks?|creeps?|tiptoes?|crawls?|slinks?|enters?|comes?|follows?|leads?)\b/i;
const NOT_NOW = /\b(?:if|when|before|unless|until|want\w*|would|could|will|won't|wonder\w*|think\w*|plan\w*|hop(?:e|es|ing)|tr(?:y|ies) to|look\w* (?:back|up|down|toward\w*|to)|don't|doesn't|not|never)\b/i;
/**
 * The neighbouring place (around this one, inside it or beside it) the player
 * plainly walks to in their own words, by its name.
 */
export function walksTo(done: string, places: Location[], currentId?: ID): Location | undefined {
  const here = places.find((l) => l.id === currentId);
  if (!here) return undefined;
  const near = places.filter((l) => l.id !== here.id && (l.id === here.parentId || l.parentId === here.id || (here.parentId && l.parentId === here.parentId)));
  let to: Location | undefined;
  for (const part of done.split(/[.!?;]+\s*|,\s*(?:and |then )?/)) {
    const verb = WALKS.exec(part);
    if (!verb || NOT_NOW.test(part)) continue;
    const after = part.slice(verb.index).toLowerCase();
    for (const l of near) {
      const name = l.name.toLowerCase().replace(/^the /, "");
      const at = name.length > 3 ? after.indexOf(name) : -1;
      if (at > 0 && at < 60 && /\b(?:to|into|in|inside|enters?|leaves? for|for|down|up)\s+(?:the )?$/.test(after.slice(0, at))) to = l;
    }
  }
  return to;
}
const ENTRANCE = /^(?:main |front )?(?:entrance|entry(?:way)?|foyer|lobby|front door|vestibule)\b/;
/**
 * The neighbouring place where the thing stands that the player plainly walks
 * to ("back to the notice board"), or the way in of the building this room is
 * in. Nothing when something here goes by that name, or two places have one.
 */
export function walksToThing(done: string, places: Location[], currentId: ID | undefined, thingsOf: (place: ID) => string[]): Location | undefined {
  const here = places.find((l) => l.id === currentId);
  if (!here) return undefined;
  const near = places.filter((l) => l.id !== here.id && (l.id === here.parentId || l.parentId === here.id || (here.parentId && l.parentId === here.parentId)));
  /** "the weathered notice board", "the notice board": the whole name, or its last two words. */
  const names = (thing: string, words: string) => {
    const all = thing.toLowerCase().replace(/^the /, "").split(/\s+/);
    return [all.join(" "), ...(all.length > 2 ? [all.slice(-2).join(" ")] : [])].some((n) => n.length > 3 && words.startsWith(n) && !/^[\p{L}'’]/u.test(words.slice(n.length)));
  };
  let to: Location | undefined;
  for (const part of done.split(/[.!?;]+\s*|,\s*(?:and |then )?/)) {
    const verb = WALKS.exec(part);
    if (!verb || NOT_NOW.test(part)) continue;
    const goal = /\b(?:to|towards?|for)\s+(?:the |its |an? )?(.+)$/.exec(part.slice(verb.index).toLowerCase())?.[1];
    if (!goal || thingsOf(here.id).some((t) => names(t, goal))) continue;
    const with_ = near.filter((l) => thingsOf(l.id).some((t) => names(t, goal)));
    const house = near.find((l) => l.id === here.parentId);
    if (with_.length === 1) to = with_[0];
    else if (!with_.length && house && ENTRANCE.test(goal) && isInterior(places, here.id) && isInterior(places, house.id)) to = house;
  }
  return to;
}
const INTO_ROOM = /\b(?:into|inside|enters?)\s+(?:the|an?|its|their)\s+((?:(?!of\b|and\b)[\p{L}'’-]+\s+){0,3}(wing|room|hall|chamber|office|study|gallery|vault|cellar|basement|attic|kitchen|pantry|library|archives?|laboratory|workshop|storeroom|crypt|chapel|dormitory|infirmary))\b(?!\s+(?:of|door|wall|floor)\b)/u;
/** Under a roof, the room the player plainly walks into, in their own words, whether or not the map has it. */
export function walksInto(done: string, places: Location[], currentId?: ID): string | undefined {
  const here = places.find((l) => l.id === currentId);
  if (!here || !isInterior(places, here.id)) return undefined;
  for (const part of done.split(/[.!?;]+\s*|,\s*(?:and |then )?/).reverse()) {
    const verb = WALKS.exec(part);
    if (!verb || NOT_NOW.test(part)) continue;
    const [, name, kind] = INTO_ROOM.exec(part.slice(verb.index).toLowerCase()) ?? [];
    // "Into the room" is any room, and into the one they're in is nowhere new.
    if (!name || (name === kind && /^(wing|room|hall|chamber)$/.test(kind)) || here.name.toLowerCase().includes(kind)) continue;
    return name;
  }
  return undefined;
}
const PUTS = /\b(?:sets?|puts?|la(?:y|ys|id)|plac(?:e|es|ed)|leav(?:e|es)|deposits?|drops?)\b(?!\s+(?:off|out|up|about|to|for)\b)/i;
const SURFACE = /\b(?:desk|table|counter|bench|shelf|shelves|floor|ground|bar|altar|bed|chair|stool|crate|chest|barrel|sill|steps?|tray|cart|rug|deck)\b/i;
/** What the player's words put down here, and on what. In someone's hand, or worn, is something else. */
export function setsDown<T extends { name: string; quantity: number }>(done: string, pack: T[], things: string[]): { item: T; quantity: number; where: string }[] {
  const out: { item: T; quantity: number; where: string }[] = [];
  for (const part of done.split(/[.!?;]+\s*|,\s*(?:and |then )|\s+then\s+/)) {
    const verb = PUTS.exec(part);
    if (!verb || NOT_NOW.test(part)) continue;
    const after = part.slice(verb.index + verb[0].length).toLowerCase();
    const on = /\b(?:down|aside|on|onto|upon|in|into|inside|at)\b/.exec(after);
    if (!on && !/^drops?$/i.test(verb[0])) continue;
    // "I set down the seal on the desk" names it after the "down".
    const down = !!on && /^\s*$/.test(after.slice(0, on.index));
    const rest = on ? after.slice(on.index + on[0].length) : "";
    const spot = down ? (/\b(?:on|onto|upon|in|into|inside|at)\b(.*)$/.exec(rest)?.[1] ?? "") : rest;
    const what = down ? rest.slice(0, rest.length - spot.length) : on ? after.slice(0, on.index) : after;
    const thing = things.find((n) => new RegExp(`\\b${n.toLowerCase().split(/\s+/).pop()!.replace(/[^\p{L}]/gu, ".")}\\b`, "u").test(spot));
    const surface = SURFACE.exec(spot)?.[0];
    if (/\b(?:hands?|palms?|arms|lap|fingers?|shoulders?|head|neck|belt|pocket|pack|bag|backpack|satchel|pouch)\b/.test(spot)) continue;
    // "I put on the robe" is dressing.
    if (down && on![0] === "on") continue;
    if (!thing && !surface && !/^(?:down|aside)$/.test(on?.[0] ?? "") && on) continue;
    for (const item of pack) {
      const last = item.name.toLowerCase().replace(/\s*\([^)]*\)/g, "").match(/[\p{L}'-]+/gu)?.pop();
      if (last && last.length > 2 && new RegExp(`(?<![\\p{L}])${last}(?![\\p{L}])`, "u").test(what) && !out.some((x) => x.item === item)) out.push({ item, quantity: new RegExp(`\\b(?:a|an|one)\\s+(?:[\\p{L}'-]+\\s+){0,2}${last}(?![\\p{L}])`, "u").test(what) ? 1 : item.quantity, where: thing ? `the ${thing.toLowerCase()}` : surface ? `the ${surface.toLowerCase()}` : "the ground" });
    }
  }
  return out;
}
const HOLDS_OUT = /\b(?:giv(?:e|es|ing)|gave|hand(?:s|ed|ing)?|pass(?:es|ed|ing)?|offer(?:s|ed|ing)?|present(?:s|ed|ing)?|hold(?:s|ing)?\b[^.!?"]*\bout|held\b[^.!?"]*\bout|deliver\w*)\b/i;
/** Someone taking what is held out to them, and keeping it. */
const TAKES_IT = /(?<!\b(?:you|not|never)\s)\b(?:snatch\w*|tak(?:es|ing)|took|accept\w*|grab\w*|receiv\w*|seiz\w*|pluck\w*|collect\w*|relieves you of)\s+([^.!?"]{0,60})/gi;
const LOOKS_AT_IT = /\b(examin\w*|inspect\w*|stud(?:y|ies|ying)|apprais\w*|squint\w*|weigh\w*|turn(?:s|ing) (?:it|them) (?:over|in)|(?:hand|giv|pass|slid)\w* (?:it|them) back|coins?|price|worth)\b/i;
/** What the player held out that the reply shows being taken. Only shown for a price, or for a look, stays theirs. */
export function handedOver<T extends { name: string; quantity: number }>(offer: string, reply: string, pack: T[]): { item: T; quantity: number }[] {
  if (LOOKS_AT_IT.test(reply) || /\b(sell|buy|price|worth|how much|trade|have a look|take a look|look at)\b/i.test(offer)) return [];
  const parts = saidAndDone(offer).done.split(/[.!?;]+\s*/).filter((p) => HOLDS_OUT.test(p) && !NOT_NOW.test(p));
  const taken = [...reply.matchAll(TAKES_IT)].map((m) => m[1].toLowerCase());
  return pack.flatMap((item) => {
    const last = item.name.toLowerCase().replace(/\s*\([^)]*\)/g, "").match(/[\p{L}'-]+/gu)?.pop();
    if (!last || last.length < 3) return [];
    const word = `(?<![\\p{L}])${last.replace(/s$/, "")}s?(?![\\p{L}])`;
    const part = parts.find((p) => new RegExp(word, "iu").test(p));
    if (!part || !taken.some((t) => new RegExp(word, "iu").test(t) || /^(it|them|these|those|both)\b/.test(t))) return [];
    return [{ item, quantity: new RegExp(`\\b(?:a|an|one)\\s+(?:[\\p{L}'-]+\\s+){0,2}${word}`, "iu").test(part) ? 1 : item.quantity }];
  });
}
const FORCE = /\b(shov\w*|push\w*|grab\w*|grappl\w*|wrestl\w*|tackl\w*|trip(s|ped|ping)?|pin(s|ned|ning)?|restrain\w*|drag\w*|yank\w*|haul\w*|seiz\w*|throw\w*|threw|hurl\w*|slam\w*|forc\w*|wrench\w*|tear\w*|rip(s|ped|ping)?|overpower\w*|twist\w*|knock\w*|block\w*|chok\w*|strangl\w*|jerk\w*|pull\w*|catch\w*|tie(s|d)?|bind\w*|bound|kick\w*|shoulder(s|ed|ing)|ram(s|med|ming)?|charg\w*|bowl(s|ed|ing)? over|sweep\w*|lung\w*|hold(s|ing)? \S+( \S+)? (down|back|still|fast)|struggl\w*|against (his|her|their) will)\b/i;
/** Taking someone's hand, or drawing them close, is no wrestling hold. */
const HANDS = /\b(grab|catch|seiz|pull|tak|hold|clasp|squeez)\w*\s+(?:gently |softly |quickly )?(?:(?:his|her|their|your|both|the|\p{Lu}[\p{L}'’]*['’]s?)\s+)+(?:\p{L}+\s+)?hands?\b/giu;
/** Whether these words lay hold of someone by strength. */
export const byForce = (words: string) => FORCE.test(words.replace(HANDS, " "));
const PLAYFUL = /\b(playful\w*|gent(ly|le)|light(ly)?|soft(ly)?|teasing\w*|jok(ing|ingly)|friendly|affectionate\w*|tender(ly)?|fond(ly)?|mock(ing)?ly|pretend\w*|in jest|barely)\b/i;

const DIFFICULTY = { easy: 10, moderate: 14, hard: 18 } as const;

/**
 * What the player's message has their character try, picked from what that
 * character can really do. One narrow question, asked beside the broad
 * "what happened" pass, which tends to miss an attack among everything else.
 */
export async function readAttempt(ctx: Ctx, messageIndex: number, me: Character, states: States, signal?: AbortSignal): Promise<Action[]> {
  return forWhich(await attemptIn(ctx, messageIndex, me, states, signal), activeText(ctx.chat.messages[messageIndex]), ctx, states);
}

async function attemptIn(ctx: Ctx, messageIndex: number, me: Character, states: States, signal?: AbortSignal, noThings = false, noStunt = false): Promise<Action[]> {
  const msg = ctx.chat.messages[messageIndex];
  const st = states[me.id];
  if (!msg || !st) return [];
  const { said, done } = saidAndDone(activeText(msg));
  // A slain creature is no target any more.
  const others = ctx.chat.participants.filter((p) => isPresent(p) && p.characterId !== me.id && !(p.monster && isDead(states[p.characterId]))).map((p) => ctx.characters[p.characterId]).filter(Boolean) as Character[];
  const creatures = others.filter((o) => ctx.chat.participants.some((p) => p.characterId === o.id && p.monster));
  // Left out by the model: the only one it could be.
  const sole = creatures.length === 1 ? creatures[0].id : others.length === 1 ? others[0].id : undefined;
  // In a match or a brawl, what they do is one of its moves, unless they plainly mean harm.
  const fight = fightOf({ ...ctx.chat, messages: ctx.chat.messages.slice(0, messageIndex) });
  const match = fight?.intent?.aim === "spar" && !IN_EARNEST.test(done);
  // In a contest, words are moves too.
  const free = (done || match) && (match || fight?.intent?.aim === "brawl") ? freeMoves(fight?.intent, fight?.moves) : [];
  const foes = fight?.foes ? others.filter((o) => fight.foes!.has(o.id)) : [];
  const rival = (t: string | undefined) => (t && t !== me.id ? t : (foes[0]?.id ?? sole));
  if (match) noStunt = true;
  let own: Own | undefined;
  const menu = new Map<string, (target: string | undefined, difficulty: keyof typeof DIFFICULTY) => Action | null>();
  // Objects here, and what can be done with each as it stands.
  const scene = deriveThings(ctx.chat, ctx.world, messageIndex);
  const place = ctx.chat.currentLocationId;
  const here = noThings ? [] : thingsAt(scene, place).slice(0, 10);
  const locked = here.filter((t) => t.locked);
  // Plainly taking something that lies here, or in something open: no need to ask.
  const taking = TAKES.exec(done)?.[1];
  // Not out of someone's hands, nor with a foe in the sentence; and a deep breath isn't taken from a shelf.
  const theirs = others.some((o) => {
    const n = callName(o.name).toLowerCase();
    const at = done.toLowerCase();
    return creatures.includes(o) ? at.includes(n) : at.includes(`${n}'s`) || at.includes(`from ${n}`) || at.includes(`off ${n}`);
  });
  if (taking && !COPIES.test(taking) && !noThings && !theirs && !EVERYTHING.test(taking) && !/^\s*(a|an|another|one|my|the)?\s*((deep|long|quick|slow|small|closer|careful|good|last|step|few)\s+)*(breath|look|step|steps|moment|seat|sip|swig|swing|bow|break|walk|guess|cover|aim|care|stock|in)\b/i.test(taking)) {
    const open = [place && groundOf(place), ...here.filter((t) => t.thing.holds && !t.locked && (!t.thing.opens || t.open)).map((t) => t.thing.id)];
    for (const id of open) {
      const within = id && scene.holds[id];
      const got = within && namedIn(taking, within, me.id, id);
      if (got) return [got];
    }
  }
  let things = false;
  let spots: ({ t: ThingNow } & NonNullable<ReturnType<typeof spotOf>>)[] = [];
  // Words alone don't strike, cast or climb.
  if (match) {
    for (const f of free) menu.set(`${FREE}${f.name}`, (t) => { const target = rival(t); return target ? freeAction(me.id, target, f) : null; });
    menu.set(OWN_MOVE, (t) => { const target = rival(t); return target ? ownMove(me, target, own) : null; });
  }
  if (done) {
  if (!match) for (const f of free) menu.set(`${FREE}${f.name}`, (t) => { const target = rival(t); return target ? freeAction(me.id, target, f) : null; });
  for (const i of st.inventory.filter((i) => i.kind === "weapon" && !actionsOf(i, rulesFor(me)).some((x) => x.does === "burst"))) menu.set(`Attack with ${i.name}`, (target) => ({ kind: "use_item", actor: me.id, item: i.name, target }));
  if (others.length && !noStunt) menu.set(STUNT, () => ({ kind: "stunt", actor: me.id, what: "", targets: [], ability: "str", dc: 0, need: 0, result: "" }));
  menu.set(`Attack with ${BARE_HANDS}`, (target) => ({ kind: "use_item", actor: me.id, item: BARE_HANDS, target }));
  for (const s of me.spells) if (!fight || !isSlow(s, rulesFor(me))) menu.set(`Use their action "${s.name}"`, (target) => ({ kind: "cast", actor: me.id, spell: s.name, target }));
  for (const i of st.inventory) if (i.veiled && !triedAlready(ctx.chat, me.id, i.name, "inspect")) menu.set(`Look the ${i.name} over closely to learn what it is or does`, () => ({ kind: "inspect", actor: me.id, item: i.name }));
  // What can be done with a thing at someone else, by its own word: throwing what burns down.
  for (const i of st.inventory) for (const x of i.veiled === "all" ? [] : actionsOf(i, rulesFor(me))) if (x.target && x.does !== "give" && others.length) menu.set(`${x.name} their ${i.name}${x.target === "other" ? " at someone" : ""}`, (target) => ({ kind: "item_action", actor: me.id, item: i.name, action: x.id, target: target === me.id && x.target === "other" ? undefined : target, how: done }));
  for (const i of st.inventory.filter((i) => i.kind === "consumable" && !actionsOf(i, rulesFor(me)).some((x) => x.does === "burst"))) menu.set(`Drink, eat or use up their ${i.name}`, (target) => ({ kind: "use_item", actor: me.id, item: i.name, target: target ?? me.id }));
  for (const [text, label, ability] of FEATS) menu.set(locked.length ? text.replace("Pick a lock, disarm", "Disarm") : text, (_, d) => ({ kind: "check", actor: me.id, ability, label, dc: DIFFICULTY[d] ?? DIFFICULTY.moderate }));
  // Work with the hands: what the words name, whether or not they can. The game says what it lacks.
  const last = (name: string) => name.toLowerCase().match(/[\p{L}'-]+/gu)?.pop()?.replace(/s$/, "") ?? "";
  const says = (name: string) => last(name).length > 2 && done.toLowerCase().includes(last(name));
  if (!fight && MAKES.test(done)) {
    // (One of the gems only when its effect is named: they all end in the same word.)
    const made = recipesOf(ctx.world).filter((r) => says(r.name) && (!r.made || done.toLowerCase().includes(r.name.split(" ")[0].toLowerCase())));
    // "I forge a longsword" isn't the dagger too: the names that match in full come first.
    const full = made.filter((r) => done.toLowerCase().includes(r.name.toLowerCase()));
    for (const r of (full.length ? full : made).slice(0, 8)) menu.set(`Make ${r.name}, by crafting, brewing or cooking it`, () => ({ kind: "craft", actor: me.id, recipe: r.id }));
  }
  if (!fight && others.length && SLIPS.test(done)) for (const i of plantable({ states }, me.id, rulesOf(ctx.world))) if (says(i.name)) menu.set(`Slip their ${i.name} into someone's own pocket or bag, in secret`, (t) => { const on = t && t !== me.id ? t : sole; return on ? { kind: "contest", actor: me.id, target: on, ability: "dex", resist: "wis", label: "Plant", what: i.name } : null; });
  if (!fight && MENDS.test(done)) for (const i of repairable(st.inventory, rulesOf(ctx.world))) if (says(i.name)) menu.set(`Repair their ${i.name}`, () => ({ kind: "fix", actor: me.id, item: i.name }));
  if (!fight && UPGRADES.test(done)) for (const i of st.inventory) if (says(i.name) && nextUpgrade(i, craftingOf(ctx.world))) menu.set(`Upgrade their ${i.name}: make it better than it is`, () => ({ kind: "upgrade", actor: me.id, item: i.name }));
  if (!fight && ENCHANTS.test(done) && craftingOf(ctx.world).enchanting)
    for (const g of packsOf(ctx.chat, me.id, states).flatMap((p) => p.items).filter((g) => g.bears && g.veiled !== "all" && (says(g.name) || done.toLowerCase().includes(g.name.split(" ")[0].toLowerCase()))).slice(0, 3))
      for (const i of st.inventory) if (i !== g && says(i.name) && seat(g.bears!, i, rulesOf(ctx.world), craftingOf(ctx.world))) menu.set(`Put the effect of the ${g.name} into their ${i.name}`, () => ({ kind: "enchant", actor: me.id, item: i.name, gem: g.name }));
  if (!fight && DRAWS_OUT.test(done) && craftingOf(ctx.world).extract)
    for (const i of st.inventory) if (says(i.name)) for (const u of drawable(i, rulesOf(ctx.world))) menu.set(`Draw ${wordOf(u, rulesOf(ctx.world), i.base ?? i.name)} out of their ${i.name} into a gem, which destroys it`, () => ({ kind: "extract", actor: me.id, item: i.name, effect: u.is?.id ?? u.effect }));
  if (!fight && PONDERS.test(done)) for (const i of st.inventory) if (says(i.name) && i.veiled !== "all") menu.set(`Study the ${i.name} to work out what could be made with it`, () => ({ kind: "discover", actor: me.id, item: i.name }));
  spots = fight || !GATHERS.test(done) ? [] : here.flatMap((t) => { const s = spotOf(t.thing, gatheringOf(ctx.world)); return s && !t.broken ? [{ t, ...s }] : []; });
  if (!fight && CUTS_UP.test(done)) for (const i of st.inventory) if (says(i.name) && catalogOf(i)?.creature) menu.set(`Butcher the ${i.name} for its meat and parts`, () => ({ kind: "butcher", actor: me.id, item: i.name }));
  const before = menu.size;
  for (const { t, type } of spots) menu.set(`Gather from ${theThing(t.thing.name)} (${type.name.toLowerCase()}): set to work on it for what it gives`, () => ({ kind: "gather", actor: me.id, thing: t.thing.id }));
  for (const t of here)
    for (const deed of deedsFor(t)) menu.set(deedLabel(t.thing.name, deed), () => ({ kind: "thing", actor: me.id, thing: t.thing.id, deed, ...(deed === "break" && { item: st.inventory.find((i) => i.kind === "weapon" && done.toLowerCase().includes(i.name.toLowerCase().split(" ").pop()!))?.name }) }));
  for (const [hold, where] of [[groundOf(place), "off the ground"], ...here.filter((t) => t.open && t.thing.holds).map((t) => [t.thing.id, `in ${theThing(t.thing.name)}`])])
    if (scene.holds[hold]?.items.length || scene.holds[hold]?.coins) menu.set(`Take everything ${where}: all of it, not one thing`, () => ({ kind: "swap", actor: me.id, hold: hold!, all: true }));
  things = menu.size > before;
  }
  for (const [text, label, ability, resist, byWord] of BOUTS)
    if (done || byWord)
      menu.set(text, (t) => {
        const target = t && t !== me.id ? t : sole;
        return target ? { kind: "contest", actor: me.id, target, ability, resist, label } : null;
      });

  const SELF = "themselves";
  const NOBODY = "nobody here";
  const about = (label: string) => {
    const s = me.spells.find((x) => label === `Use their action "${x.name}"`);
    const i = st.inventory.find((x) => label === `Drink, eat or use up their ${x.name}`);
    const text = (s?.description || (i?.veiled !== "all" && (i?.effect || i?.description)) || "").split(/(?<=[.!?])\s/)[0].slice(0, 110);
    return s ? ` (${s.effect === "damage" && s.dice ? "an attack" : s.effect === "healing" ? "heals" : typeOf(s, rulesFor(me)).name.toLowerCase()}${text ? `: ${text}` : ""})` : i && text ? ` (${text})` : "";
  };
  const result = await completeJSON<{ words: string; does: string; target: string; difficulty: keyof typeof DIFFICULTY; own?: Own }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "player_attempt",
    maxTokens: match ? 200 : 140,
    temperature: 0,
    schema: {
      type: "object",
      properties: {
        words: { type: "string" },
        does: { type: "string", enum: [...Object.values(NO_DICE), ...menu.keys()] },
        target: { type: "string", enum: [...others.map((o) => o.name), SELF, NOBODY] },
        difficulty: { type: "string", enum: Object.keys(DIFFICULTY) },
        ...(match && { own: { type: "object", properties: { name: { type: "string", maxLength: 34 }, by: { type: "string", enum: Object.keys(RESTS_ON) }, against: { type: "string", enum: Object.keys(RESTS_ON) } }, required: ["name", "by", "against"] } }),
      },
      required: ["words", "does", "target", "difficulty", ...(match ? ["own"] : [])],
    },
    messages: [
      {
        role: "system",
        content: `You read a player's message in a D&D-style roleplay and say which ONE thing their character, ${me.name}, does in it. Most messages need no dice. The game rolls the rest afterwards, so the message never says how it turns out.

What it can be:
${[...Object.values(NO_DICE), ...menu.keys()].map((k) => `- ${k}${about(k)}`).join("\n")}

Here with them: ${others.map((o) => `${o.name}${creatures.includes(o) ? " (creature)" : ""}`).join(", ") || "nobody"}.

- words: the few words of the message that matter most.
- does: one from the list, exactly.
- target: who it's aimed at.
- difficulty: how hard it is.

How to choose:
${menu.has(STUNT) ? `- "${STUNT}" is for hurting or hindering someone with something that belongs to the place, not with what they carry: making it fall, tip, spill or burn on them, driving them into it or off it, throwing what stands there. Smashing something SO THAT it hits someone is this too, whatever they smash it with.
` : ""}${match ? `- They are in a contest or a shared moment with ${foes.map((f) => f.name).join(" and ") || "someone"}: ${fight?.called ?? fight?.intent?.detail ?? "a friendly match"}. Whatever they do or say to win it, sway them or draw them in is a "Move": an argument, an appeal, a trick, a touch, a hold, a strike. Pick the listed one only if it says the same thing; else "${OWN_MOVE}". Never an attack. Small talk, a plain question or getting ready is no move.
- own: that move in 1 to 4 words, taken from what they do ("Appeal to mercy", "Hook the ankle"), what it rests on, and what the other needs to withstand it.
` : free.length ? `- They are in a brawl. A blow that fits one of the "Move" entries is that one.
` : ""}- Shoving, pushing, grabbing, wrestling, tripping or tackling someone is not an attack: that is "${BOUTS[0][0]}". A pat, a poke, a nudge, a playful slap or a hug is ordinary.
- A blow struck now${match ? " outside the match" : ", meant to hurt,"} is an attack, however it's worded. Use the weapon that fits best, whatever the player calls it, unless the blow is plainly one of their actions. Fists, kicks and headbutts are ${BARE_HANDS}.
- Drinking, applying or breaking open something they carry from the list is using it up, not ordinary. If it isn't on the list they don't have it: ordinary.
- Casting, invoking or speaking a spell's or action's name, or doing plainly what it describes, is using that action. Don't pick an action the message neither names nor describes.
${things ? `- Opening, searching, lighting, putting out, breaking, gathering from or carrying off an object from the list is that entry, not ordinary, and not an attack. An object that isn't on the list isn't here: ordinary. Picking up one thing among others, or putting something down, is ordinary too.
` : ""}${match ? "- Speaking counts as much as doing here: a claim, an answer, an argument, a taunt or a confession aimed at the contest is a Move." : "- Look at what they do before what they say. If they only speak, it is almost always no dice."}
- A threat, lie or charm needs dice only when it's meant to move someone against their will, now. Friendly talk, teasing and requests don't.
- Looking at someone, or out of a window, is ordinary. Searching for what's hidden needs dice.

Examples:
- Does: "nods and pours the tea" → ${NO_DICE.ordinary}
- Does: "readies the bow", says: "Nobody move." → ${NO_DICE.waits}
- Says: "Mira, heal him, quick!" → ${NO_DICE.asks}
${match ? `- Says: "The gate was locked all night. Ask the guard." in a trial → a Move
- Says: "What time is it?" → ${NO_DICE.ordinary}` : `- Says: "I once fought three wolves with a ladle." → ${NO_DICE.tells}`}
- Does: "lashes out at the wolf" → an attack
${menu.has(STUNT) ? `- Does: "cuts the rope so the chandelier falls on the ogre" → ${STUNT}
- Does: "hurls a chair at the thug", "flings sand in his eyes" or "slams him into the wall" → ${STUNT}
- Does: "kicks the door open" → not that: nobody is hit
` : ""}- Does: "quaffs the elixir" → that elixir, if it's on the list
- Does: "calls on the Ward of Thorns" → that action, if it's on the list
- Does: "grabs the guard by the collar", says: "Talk, or you go out the window." → Threaten or frighten someone`,
      },
      {
        role: "user",
        content: `Just before:\n${transcript(ctx, messageIndex, 2) || "(nothing)"}\n\n${me.name.toUpperCase()}'S MESSAGE\nDoes: ${done || "(nothing but speak)"}\nSays: ${said || "(nothing)"}\n\nWhich one thing is it?`,
      },
    ],
  });
  own = result.own;
  // In an argument or a tender moment, what it rolls on fits that too.
  const fitted = (x: Action | null) => (x?.kind === "contest" && x.free && fight ? fitRolls(x, fight) : x);
  let target = result.target === SELF ? me.id : others.find((o) => o.name === result.target)?.id;
  // What they do names one creature, and a friend was picked: go by the words.
  const calls = (o: Character) => (o.name.toLowerCase().match(/[a-z']{3,}/g) ?? []).some((w) => new RegExp(`\\b${w}\\b`, "i").test(done));
  const named = others.filter(calls);
  if (named.length === 1 && creatures.includes(named[0]) && target && !creatures.some((c) => c.id === target) && target !== me.id) target = named[0].id;
  let a = menu.get(result.does)?.(target, result.difficulty) ?? null;
  const strikes = a?.kind === "use_item" && (a.item === BARE_HANDS || st.inventory.some((i) => i.kind === "weapon" && i.name === (a as { item: string }).item));
  // In a battle of words, having a real say is a move, even when it was read as mere talk.
  const speech = match && !a && fight?.quiet && !fight.unscored && result.does !== NO_DICE.asks && said.split(/\s+/).length >= 8;
  if (speech && rival(undefined)) a = ownMove(me, foes[0]?.id ?? rival(target)!, own);
  // Swaying or outdoing them in a match is a move of it, not a check of its own.
  if (match && a?.kind === "check" && !locked.length && rival(target)) a = ownMove(me, foes.some((f) => f.id === target) ? target! : rival(undefined) ?? target!, own, { label: a.label, ability: a.ability as Ability, resist: "wis" });
  // In a match a blow or a hold is a move of it, whatever the model made of it.
  if (match && a && (strikes || (a.kind === "contest" && !a.free && a.label !== "Steal"))) {
    const at = rival("target" in a ? a.target : undefined);
    if (at) a = ownMove(me, at, own, a.kind === "contest" ? a : undefined);
  } else if (strikes && a?.kind === "use_item" && !(fight && !free.length) && !creatures.some((c) => c.id === (a as { target?: string }).target)) {
    // Rough isn't the same as meant to hurt: nobody is wounded by a shove, or in play.
    if (PLAYFUL.test(done) && !free.length) a = null;
    else if (a.item === BARE_HANDS && !BLOWS.test(done)) a = /\b(slap|smack|pat|poke|nudge|pinch|tickl|hug|kiss|tap|spank|strok|caress)\w*/i.test(done) ? null : (menu.get(BOUTS[0][0])?.(a.target, "moderate") ?? null);
  }
  if (a?.kind === "check" && /^(Athletics|Acrobatics)$/.test(a.label) && (easyClimb(done) || (!HARD_WAY.test(done) && walksTo(done, chatPlaces(ctx.chat, ctx.world), place)))) a = null;
  // Neither does a hand held out and taken: a hold takes force.
  if (!fight && a?.kind === "contest" && a.label === OVERPOWER && !byForce(done)) a = null;
  // Horseplay between friends takes no dice.
  if (!fight && a?.kind === "contest" && a.label === OVERPOWER && PLAYFUL.test(done) && !creatures.some((c) => c.id === (a as { target?: string }).target)) a = null;
  // "I smash the pillar so it comes down on the wolf": breaking it is only how.
  const onto = !noStunt && (a?.kind === "check" || (a?.kind === "thing" && a.deed === "break")) && others.some((o) => (creatures.includes(o) || calls(o)) && calls(o)) && /\b(on|onto|into|at|over|against|toward|towards|upon|under|beneath|down)\b/i.test(done);
  // "I slam it into the altar" is more than getting hold of it.
  const against = !noStunt && a?.kind === "contest" && a.label === OVERPOWER && !!/\b(?:into|onto|off|over|through|against|down)\s+(?:the|a|an|that|those|some)\s+(?!ground\b|floor\b|dirt\b|side\b|way\b|back\b)\p{L}/iu.test(done);
  if (a?.kind === "stunt" || onto || against) {
    const found = await judgeStunt({ chat: ctx.chat, world: ctx.world, me, states, others, upto: messageIndex, done, before: transcript(ctx, messageIndex, 6), profile: dmProfile(ctx.settings), signal });
    if (found) return [found];
    if (a?.kind === "stunt") return attemptIn(ctx, messageIndex, me, states, signal, noThings, true);
  }
  const all = `${done} ${said}`;
  // An object has to be in their words, by its name or its looks ("it" will do): a brazier that isn't here is no reason to open the chest.
  const meant = a?.kind === "thing" ? here.find((t) => t.thing.id === (a as { thing: string }).thing) : undefined;
  // "I free the gem with my pick" is getting it out whole, not breaking it.
  if (a?.kind === "thing" && a.deed === "break" && meant?.thing.takes && carriesOff(done) && !BREAKS.test(done)) a = { kind: "thing", actor: me.id, thing: meant.thing.id, deed: "take" };
  // Taking it takes words of taking: a rubbing of the plate leaves the plate on the wall.
  const kept = a?.kind === "thing" && a.deed === "take" && !carriesOff(done);
  if (meant && (kept || (!sharesWord(done, `${meant.thing.name} ${meant.thing.text}`) && !/\b(it|its|lid|lock)\b/i.test(done)))) return attemptIn(ctx, messageIndex, me, states, signal, true, noStunt);
  // Nor is a tree felled that nobody spoke of.
  const worked = a?.kind === "gather" ? spots.find((x) => x.t.thing.id === (a as { thing: string }).thing) : undefined;
  if (worked && !sharesWord(done, `${worked.t.thing.name} ${worked.t.thing.text} ${worked.type.name} ${worked.type.words.join(" ")} ${worked.spot.gives.map((x) => catalogOf({ catalogId: x.itemId })?.name ?? "").join(" ")}`) && !/\b(it|its|them)\b/i.test(done) && !(spots.length === 1 && PLAINLY.test(done))) return attemptIn(ctx, messageIndex, me, states, signal, true, noStunt);
  // A try on an object by another name: working at the only lock here, or pocketing something that lies there, not someone's.
  if (a?.kind === "check" && locked.length && /\b(lock\w*|pick(s|ing|ed)?|tumblers?)\b/i.test(done) && a.label === "Sleight of hand") {
    const t = locked.length === 1 ? locked[0] : locked.find((x) => done.toLowerCase().includes(x.thing.name.toLowerCase().split(" ").pop()!));
    if (t) a = { kind: "thing", actor: me.id, thing: t.thing.id, deed: "pick" };
  }
  if (a?.kind === "contest" && a.label === "Steal" && !others.some((o) => done.toLowerCase().includes(callName(o.name).toLowerCase()))) {
    const t = here.find((x) => x.thing.takes && !x.broken && done.toLowerCase().includes(x.thing.name.toLowerCase().split(" ").pop()!));
    if (t) a = { kind: "thing", actor: me.id, thing: t.thing.id, deed: "take" };
  }
  if (a?.kind === "contest" && a.label === "Steal") a = { ...a, what: done };
  // "I grab every bottle" is only the bottles.
  if (a?.kind === "swap" && a.all && !EVERYTHING.test(done)) {
    const within = scene.holds[a.hold];
    if (within) a = { ...(namedIn(done, within, me.id, a.hold) ?? a) };
  }
  // An action or a drink has to be in their words, by its name or what it does.
  const spell = a?.kind === "cast" ? me.spells.find((s) => s.name === (a as { spell: string }).spell) : undefined;
  const drink = a?.kind === "use_item" ? st.inventory.find((i) => i.kind === "consumable" && i.name === (a as { item: string }).item) : undefined;
  if (spell && !sharesWord(all, `${spell.name} ${spell.description}`)) a = null;
  if (drink && !meansItem(all, `${drink.name} ${drink.effect ?? ""} ${drink.description}`)) a = null;
  // Something was done, but not that: an item called by its full name is the likelier reading.
  if (spell && !a) {
    const held = st.inventory.find((i) => i.kind === "consumable" && done.toLowerCase().includes(i.name.toLowerCase()));
    if (held) a = { kind: "use_item", actor: me.id, item: held.name, target: others.find((o) => done.toLowerCase().includes(callName(o.name).toLowerCase()))?.id ?? me.id };
  }
  // Nobody strikes or hexes themselves: that's the model leaving out whom they mean.
  if (a && (a.kind === "cast" || a.kind === "use_item") && a.target === me.id) {
    const hostile = a.kind === "cast" ? !!spell && spell.effect !== "healing" && (spell.effect === "damage" || !!resistOf(spell, rulesFor(me))) : !drink && !st.inventory.some((i) => i.kind === "consumable" && i.name === (a as { item: string }).item);
    if (hostile) a = { ...a, target: sole };
  }
  a = fitted(a);
  return a && !(a.kind === "contest" && !a.free && justContested(ctx, messageIndex, a.actor, a.target)) ? [a] : [];
}

/** What readAttempt answers for: the broad pass leaves these to it. */
export const ATTEMPT_KINDS: ReadonlySet<Action["kind"]> = new Set(["cast", "use_item", "stunt", "check", "contest", "thing", "swap", "inspect", "craft", "fix", "upgrade", "enchant", "extract", "discover", "gather", "butcher", "item_action"]);
/** Whether it uses up a turn. */
export const takesTurn = (a: Action) => ATTEMPT_KINDS.has(a.kind) && !(a.kind === "item_action" && a.free) && !(a.kind === "stunt" && a.refused);

// ---------------------------------------------------------------------------
// What a character does on their turn
// ---------------------------------------------------------------------------

/**
 * One of the options the game AI found, picked as the character would, with
 * what's on their mind. This is their moment of thought before the reply.
 */
export async function chooseAction(ctx: Ctx, idx: number, who: Character, options: Option[], states: States, signal?: AbortSignal, direction?: string): Promise<{ option: Option; intent: string }> {
  const player = playerOf(ctx.chat, ctx.characters, ctx.settings);
  const st = states[who.id];
  const bars = resourceDefs(who).map((r) => `${r.name} ${st?.resources[r.key] ?? barMax(r, st)}/${barMax(r, st)}`).join(", ");
  const you = { id: player.character?.id ?? PLAYER, name: player.name };
  const others = ctx.chat.participants.filter((p) => isPresent(p) && !p.monster && p.characterId !== who.id && p.characterId !== you.id).map((p) => ctx.characters[p.characterId]).filter(Boolean) as Character[];
  const feelings = isMonsterCharacter(who) || who.id === you.id ? "" : [you, ...others].map((o) => `${o.name}: ${tierOf(scoreOf(states, who.id, o.id)).label}`).join(", ");
  const result = await completeJSON<{ mind: string; choice: string }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "turn_choice",
    maxTokens: 140,
    temperature: 0.7,
    schema: {
      type: "object",
      properties: { mind: { type: "string" }, choice: { type: "string", enum: options.map((o) => o.label) } },
      required: ["mind", "choice"],
    },
    messages: [
      {
        role: "system",
        content: `You decide what ${who.name} does this turn in a D&D-style roleplay with ${player.name}.

${who.name}: ${who.personality || who.description}
Right now: ${bars || "unhurt"}.${st?.conditions.length ? ` ${st.conditions.join(", ")}.` : ""}${feelings ? `\nFeelings: ${feelings}.` : ""}${purpose(ctx.chat, ctx.characters, ctx.settings) ? `\n${purpose(ctx.chat, ctx.characters, ctx.settings)}` : ""}

Their options, the strongest instinct first:
${options.map((o) => `- ${o.label}${o.why ? ` (${o.why})` : ""}`).join("\n")}

- mind: what ${who.name} wants and feels at this moment, in under 20 words. The aim or feeling behind it, not a description of the action.
- choice: the option that fits who ${who.name} is and what was just said. If someone asked them for something, weigh it by how they feel about that person.${options.some((o) => o.kind === "talk") ? " Talking is right when words matter more than blows now: a parley, a plea, a surrender." : " They are in a fight, and this is their move."}${options.some((o) => o.aim) ? " Starting a fight has a price: they do it only if they have truly been pushed to it, here and now." : ""}`,
      },
      {
        role: "user",
        content: `${transcript(ctx, idx, 4) || "(The scene begins.)"}\n\n${direction?.trim() ? `The player has decided how this turn goes, whatever ${who.name}'s instincts say: ${direction.trim()}\nPick the option closest to that.\n\n` : ""}What does ${who.name} do?`,
      },
    ],
  });
  const option = options.find((o) => o.label === result.choice) ?? options[0];
  return { option, intent: (result.mind ?? "").trim() };
}

// ---------------------------------------------------------------------------
// Who is in the scene
// ---------------------------------------------------------------------------

interface RawPerson {
  name: string;
  /** Physically here in the latest message (not only talked about). */
  present: boolean;
  /** One new concrete fact the latest message reveals about them, or "". */
  new_fact: string;
  /** Their look, as far as the story shows it: picks a portrait from the library. */
  gender: string;
  age: string;
  ancestry: string;
  role: string;
}

/**
 * A small, focused pass: everyone who appears in the latest message. Known
 * world characters who show up enter the scene; anyone else becomes (or adds
 * a detail to) a background figure. Kept apart from the mechanics pass, which
 * missed people when asked to track both.
 */
/** "Name's Corren", "they call me Corren": the speaker gives their own name. */
export const saysTheirName = (text: string, name: string) =>
  /^\p{Lu}/u.test(name) && new RegExp(`(?:\\bname['’]?s|\\bname is|\\bcalls? me|\\bI['’]m|\\bI am|\\bgo by)\\s+(?:the name of\\s+)?${callName(name).replace(/[^\p{L}\p{N} ]/gu, ".")}(?![\\p{L}])`, "iu").test(text);

/** What it takes to look the part: a baker isn't dressed as a thief for want of a better word. */
const TELLS: Record<string, RegExp> = {
  thief: /\b(thie(f|ves)|rogue|steal\w*|pickpocket|cutpurse|burglar|robber|bandit|smuggler|outlaw|hooded|shady|furtive)\b/i,
  barkeep: /\b(bar|barkeep\w*|barmaid|bartender|barman|inn|innkeep\w*|tavern|serv(es|er|ing)|landlord|landlady|publican|host(ess)?|kitchen|cook|bak(er|es|ing))\b/i,
  beggar: /\b(beg\w*|ragged|rags|destitute|homeless|vagrant|poor)\b/i,
};

export async function detectPeople(ctx: Ctx, messageIndex: number, signal?: AbortSignal): Promise<Action[]> {
  const msg = ctx.chat.messages[messageIndex];
  if (!msg || msg.role === "system") return [];
  const present = ctx.chat.participants.filter(isPresent).map((p) => ctx.characters[p.characterId]).filter(Boolean);
  const presentIds = new Set(present.map((c) => c.id));
  const dead = new Set(ctx.chat.participants.filter((p) => p.status === "dead").map((p) => p.characterId));
  const cast = worldCast(ctx.characters, ctx.chat.worldId).filter((c) => !presentIds.has(c.id) && !dead.has(c.id));
  const crowd = crowdHere(ctx.chat);
  const former = formerLabels(ctx.chat);
  const wasCalled = (c: Character) => [...new Set([...former.filter((f) => f.name === c.name).map((f) => f.label), ...looksOf(ctx.chat, c.id)])];
  // Only those the story names, or who are about here, can be the one it means: from a list of the whole
  // world, "the archivist" turns into an archivist who lives a day's journey away.
  const lately = ctx.chat.messages.slice(Math.max(0, messageIndex - 2), messageIndex + 1).map(activeText).join("\n").toLowerCase();
  // Someone met here as "the quartermaster" keeps to the rooms around, too: the cellar is theirs as much as the hall.
  const places = chatPlaces(ctx.chat, ctx.world);
  const here = places.find((l) => l.id === ctx.chat.currentLocationId);
  const about = (c: Character) => {
    const at = places.find((l) => l.id === ctx.chat.whereabouts?.[c.id]);
    return !!here && !!at && (at.id === here.id || at.id === here.parentId || at.parentId === here.id);
  };
  // "Quintus" is the one who is here, not another of that name.
  const named = new Set(present.flatMap((c) => c.name.toLowerCase().match(/\p{L}[\p{L}'’-]{2,}/gu) ?? []));
  const near = cast.filter(
    (c) =>
      (wasCalled(c).length > 0 && about(c)) ||
      (c.name.toLowerCase().match(/\p{L}[\p{L}'’-]{2,}/gu) ?? []).some((w) => !/^(the|of|von|van|der)$/.test(w) && !named.has(w) && new RegExp(`(^|[^\\p{L}])${w}([^\\p{L}]|$)`, "u").test(lately)) ||
      ctx.chat.whereabouts?.[c.id] === ctx.chat.currentLocationId ||
      livesAt(c, chatPlaces(ctx.chat, ctx.world), ctx.chat.currentLocationId),
  );

  // Figures the story hasn't made out yet: whoever shows up next may be them.
  const dim = crowd.filter((m) => isDim(m.name));
  const NEW = "someone else";
  const bestiary = ctx.bestiary ?? [];
  const result = await completeJSON<{ people: (RawPerson & { was?: string })[]; creatures: { name: string; count: number; threat: Threat; looks: string; in_sight?: boolean }[] }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "people_in_scene",
    maxTokens: 640,
    temperature: 0.1,
    schema: {
      type: "object",
      properties: {
        people: {
          type: "array",
          maxItems: 6,
          items: {
            type: "object",
            properties: {
              name: { type: "string", maxLength: 40 },
              present: { type: "boolean" },
              new_fact: { type: "string", maxLength: 110 },
              gender: { type: "string", enum: [...LOOKS.gender, "unknown"] },
              age: { type: "string", enum: [...LOOKS.age, "unknown"] },
              ancestry: { type: "string", enum: [...LOOKS.ancestry, "unknown"] },
              role: { type: "string", enum: [...LOOKS.role, "other"] },
              ...(dim.length && { was: { type: "string", enum: [NEW, ...dim.map((m) => m.name)] } }),
            },
            required: ["name", "present", "new_fact", "gender", "age", "ancestry", "role", ...(dim.length ? ["was"] : [])],
          },
        },
        creatures: {
          type: "array",
          maxItems: 3,
          items: {
            type: "object",
            properties: {
              name: { type: "string", maxLength: 40 },
              count: { type: "integer" },
              threat: { type: "string", enum: THREATS.map((t) => t.key) },
              looks: { type: "string", maxLength: 110 },
              in_sight: { type: "boolean" },
            },
            required: ["name", "count", "threat", "looks", "in_sight"],
          },
        },
      },
      required: ["people", "creatures"],
    },
    messages: [
      {
        role: "system",
        content:
          "You keep track of who is in a roleplay scene. List every person, other than the ones in IGNORE, who speaks, acts, or is described as being present in the LATEST message. " +
          "Also list people only talked about, with present=false. name = their name if the text gives one, else a short label as the text calls them (\"the serving woman\", \"a guard\"); " +
          "if they match someone under KNOWN, use that exact name, even if the text now gives them a proper name (then put \"named <Name>\" in new_fact). new_fact = one short concrete fact the LATEST message reveals about them (look, job, attitude, history, their name), or \"\" if nothing new. " +
          "gender, age, ancestry and role describe how they look and what they do, as far as the story tells or implies it (a barmaid is a woman and a barkeep; guess human when unsaid). " +
          "One person gets one entry, under the clearest words the text has for them: a figure who comes closer and turns out to be a guard is \"a guard\", nothing else. " +
          (dim.length ? `${dim.map((m) => m.name).join(" and ")} (under KNOWN) could not be made out before. was = that exact name for whoever the LATEST message now shows them to be, else "${NEW}". ` : "") +
          "Ignore animals and crowds without a single person singled out. Someone from a group under KNOWN (\"Guards\") uses that group's name rather than a new entry (\"a guard\", \"the guard's companion\"). Return an empty list if no one qualifies.\n\n" +
          "creatures: monsters, hostile beasts or enemies who arrive ready to fight or threaten in the LATEST message (attacking, charging, emerging, surrounding), and are NOT already under IGNORE. Not people who are merely rude or armed. " +
          "name = the exact name from BESTIARY if one fits, else a short kind name (\"Wolf\", \"Ash Wraith\"); count = how many are in the fight; threat = how dangerous (harmless, minion, standard, elite, boss, legendary); looks = a short description. in_sight = true when it is where the group is and can be seen; false when it is only heard, guessed at, or still somewhere else (noises below, a howl far off). " +
          "A creature listed under creatures is not also listed under people. Usually creatures is empty.\n\n" +
          `IGNORE (already tracked, also when the text calls them by their work): ${present.map((c) => `${c.name} (${[c.stats.className, ...wasCalled(c).map((l) => `also called "${l}"`)].join(", ")})`).join(", ") || "nobody"}\n` +
          `KNOWN: ${[...near.map((c) => `${c.name} (${[c.stats.className, ...wasCalled(c).map((l) => `also called "${l}"`)].join(", ")})`), ...crowd.map((m) => m.name)].join(", ") || "nobody"}\n` +
          `BESTIARY: ${bestiary.slice(0, 60).map((m) => m.name).join(", ") || "empty"}`,
      },
      {
        role: "user",
        content: `Earlier context:\n${transcript(ctx, messageIndex, 2) || "(none)"}\n\nLATEST MESSAGE (${nameOf(ctx, msg)}):\n${activeText(msg)}\n\nWho appears?`,
      },
    ],
  });

  const actions: Action[] = [];
  const presentNames = present.map((c) => c.name.toLowerCase());
  // Creatures (any in this chat, or the world's) aren't people, and anyone you dismissed stays gone.
  const strangers = [...strangersIn(ctx.chat, ctx.characters, ctx.world).values()].filter((k) => !k.named && presentIds.has(k.id)).flatMap((k) => plainNoun(k.label) ?? []);
  const beastNames = [...ctx.chat.participants.filter((p) => p.monster).map((p) => ctx.characters[p.characterId]?.name ?? ""), ...bestiary.map((m) => m.name)].filter(Boolean);
  const isBeast = (name: string) => isGone({ ...ctx.chat, gone: beastNames }, name);
  for (const p of result.people ?? []) {
    const name = p.name?.replace(/\s*\([^)]*\)\s*$/, "").trim();
    if (!name || presentNames.some((n) => n === name.toLowerCase() || callName(n) === name.toLowerCase())) continue;
    if (isGone(ctx.chat, name) || isBeast(name) || ON_THEM.test(name)) continue;
    // "The weathered woman" who is Marina by now is no one new.
    if (!findCrowd(crowd, name) && present.some((c) => wasCalled(c).some((l) => sameLabel(l, name)))) continue;
    // "The thin man", where someone known only as a human man stands: that is him, once.
    const plainly = !findCrowd(crowd, name) && strangers.findIndex((s) => sameLabel(s, name));
    if (typeof plainly === "number" && plainly >= 0) {
      strangers.splice(plainly, 1);
      continue;
    }
    // Nor is one who is only out of sight.
    const back = !findCrowd(crowd, name) && near.find((c) => about(c) && wasCalled(c).some((l) => sameLabel(l, name)));
    if (back) {
      if (p.present) actions.push({ kind: "enter", who: back.name });
      continue;
    }
    const fact = p.new_fact?.trim();
    // The same figure under another label is no one new.
    const member = findCrowd(crowd, name) ?? crowd.find((m) => sameLabel(m.name, name, [genderIn(m.tags), genderIn([p.gender])]));
    const known = near.find((c) => c.name.toLowerCase() === name.toLowerCase() || callName(c.name).toLowerCase() === name.toLowerCase());
    // "Name's Corren," says the bard: that's the bard's name, not someone else.
    const speaker = msg.crowdId ? crowd.find((m) => m.id === msg.crowdId) : undefined;
    if (speaker && !known && saysTheirName(activeText(msg), name)) {
      if (speaker.name !== name) actions.push({ kind: "crowd_note", name: speaker.name, detail: `named ${name}` });
      continue;
    }
    const nameless = known || member || !p.present ? undefined : goesByName(crowd, name, fact ?? "", p.gender);
    if (nameless) {
      actions.push({ kind: "crowd_note", name: nameless.name, detail: `named ${name}` });
      continue;
    }
    if (known) {
      if (p.present) actions.push({ kind: "enter", who: known.name });
    } else if (member) {
      if (fact) actions.push({ kind: "crowd_note", name: member.name, detail: fact });
    } else if (p.present && !isDim(name) && !isGroup(name) && dim.some((m) => m.name === p.was && !actions.some((a) => a.kind === "crowd_note" && a.as && a.name === m.name))) {
      actions.push({ kind: "crowd_note", name: p.was!, detail: fact ?? "", as: name });
    } else if (p.present) {
      // "The barkeep" where the tavern keeper stands already is no one new; and in their own tavern, it's them.
      if (present.some((c) => worksAs(c, name))) continue;
      const owner = cast.find((c) => worksAs(c, name) && livesAt(c, chatPlaces(ctx.chat, ctx.world), ctx.chat.currentLocationId));
      if (owner) {
        actions.push({ kind: "enter", who: owner.name });
        continue;
      }
      // The rest of the crowd is scenery: two new figures a message, and one group of people.
      const fresh = actions.flatMap((a) => (a.kind === "crowd_add" ? [a.name] : []));
      if (fresh.length >= 2 || (isGroup(name) && (fresh.some(isGroup) || crowd.filter((m) => isGroup(m.name)).length >= 2))) continue;
      actions.push({ kind: "crowd_add", name, detail: fact || undefined, tags: [p.gender, p.age, p.ancestry, p.role].filter((t) => t && t !== "unknown" && t !== "other" && !(TELLS[t] && !TELLS[t].test(`${name} ${fact ?? ""}`))) });
    }
  }
  for (const m of result.creatures ?? []) {
    // "Rats or small creature": the first will do.
    const name = m.name?.split(/\s+or\s+|\s*\/\s*/i)[0].trim();
    if (m.in_sight === false) continue;
    if (!name || presentNames.some((n) => n === name.toLowerCase() || n.replace(/ \d+$/, "") === name.toLowerCase())) continue;
    if (isGone(ctx.chat, name)) continue;
    actions.push({ kind: "monster_add", name, count: m.count, threat: m.threat, detail: m.looks?.trim() || undefined });
  }
  return actions;
}

// ---------------------------------------------------------------------------
// What stands in the scene
// ---------------------------------------------------------------------------

const CHANGES: ThingChange[] = ["open", "closed", "unlocked", "lit", "out", "damaged", "broken", "gone", "changed"];

/** Words that show something being opened, or standing open. */
const OPENS = /\b(open\w*|unlatch\w*|unlock\w*|unseal\w*|lids?|ajar|swings?|swung|pr(y|ies|ied|ying)|drawers?|creaks?|creaked|lift\w*|raise[sd]?|forc(es|ed|ing)|broke|breaks?)\b/i;

/** Worn or carried by someone, even when it can hold things. */
const ON_THEM = /\b(hat|cap|hood|cloak|coat|boots?|gloves?|belt|ring|robe|bag|satchel|pouch|purse|backpack|pack|case|quiver|scabbard)s?$/i;

/** The words give this to someone, or show it in their hands. */
export function belongs(text: string, thing: string): boolean {
  const t = thing.replace(/[^\p{L}\p{N}'-]/gu, "");
  if (!t) return false;
  const theirs = new RegExp(`(?:\\b(?:his|her|their|my|your)|[\\p{L}]['’]s)\\s+(?:[\\p{L}'-]+,?\\s+){0,3}${t}\\b`, "iu");
  const held = new RegExp(`\\b(?:strum|play|pluck|tun|hold|held|carry|carri|clutch|grip|cradl|wield|wear|wore|brandish|sip|drink|drain|polish|sling|slung|shoulder)\\p{L}*\\b[^.!?"]{0,40}\\b${t}\\b`, "iu");
  return theirs.test(text) || held.test(text);
}

/**
 * Whether the latest message closes a place to the group or opens one. Only
 * asked when its words may be about that, and only of places near.
 */
export async function detectAccess(ctx: Ctx, messageIndex: number, signal?: AbortSignal): Promise<Action[]> {
  const msg = ctx.chat.messages[messageIndex];
  if (!msg || (msg.role !== "character" && msg.role !== "narrator") || !ABOUT_ACCESS.test(activeText(msg))) return [];
  const closed = closedNow(ctx.chat, ctx.world, messageIndex);
  // Telling where they are shuts nobody out of it: only someone there can send them away.
  const inside = msg.role === "narrator" ? new Set(lineage(chatPlaces(ctx.chat, ctx.world), ctx.chat.currentLocationId).map((l) => l.id)) : undefined;
  const near = placesAbout(ctx.chat, ctx.world).filter((l) => !inside?.has(l.id) || closed.has(l.id)).slice(0, 24);
  if (!near.length) return [];
  const here = near.find((l) => l.id === ctx.chat.currentLocationId);
  // Asked how it stands after this, not whether it changed: asked that, the model always says no. The game compares.
  const NOW = ["they must stay out", "they may go in"];
  const res = await completeJSON<{ place: string; by: string; in_charge: boolean; now: string }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "place_access",
    maxTokens: 110,
    temperature: 0,
    schema: {
      type: "object",
      properties: {
        place: { type: "string", enum: ["none", ...new Set(near.map((l) => l.name))] },
        by: { type: "string", maxLength: 80 },
        in_charge: { type: "boolean" },
        now: { type: "string", enum: NOW },
      },
      required: ["place", "by", "in_charge", "now"],
    },
    messages: [
      {
        role: "system",
        content: `In a roleplay story, some places are closed to the player's group. Say whether the LATEST message closes one of these places to them, or lets them into one.
${near.map((l) => `- ${l.name}: ${closed.has(l.id) ? "CLOSED to them" : "open to them"}${l === here ? " (they are here)" : ""}`).join("\n")}

- place: the place the message closes or opens as a whole; "none" when it's about something else (a chest, a shop's hours, a topic, a person, a part of a place that isn't listed).
- by: who closes or opens it and how, in a few words ("the quartermaster puts the cellar off-limits").
- in_charge: true if that person decides who goes in there, or the way in really is shut or opened in the scene. False for a warning, a rumour, advice, a threat, a wish or a question.
- now: how it stands for the group once this message is over. A condition they haven't met yet (a writ to bring, a price to pay) means they must stay out.`,
      },
      { role: "user", content: `Earlier context:\n${transcript(ctx, messageIndex, 3) || "(none)"}\n\nLATEST MESSAGE (${nameOf(ctx, msg)}):\n${activeText(msg)}\n\nWhat about the places?` },
    ],
  });
  const place = near.find((l) => l.name === res.place);
  const open = res.now === NOW[1];
  if (!place || !res.in_charge || closed.has(place.id) !== open) return [];
  return [{ kind: "access", place: place.id, open, reason: res.by }];
}

/**
 * What a reply does to the objects here, and which ones it brings up that
 * weren't known. Never asked of the player's own messages: their words don't
 * put things in the world.
 */
/** "Fresh apples tumble into your palms": what is in the player's hands is theirs, not lying about. */
export function inHands(text: string, name: string, player: string): boolean {
  const last = name.toLowerCase().split(/\s+/).pop() ?? "";
  const whose = `(?:your|${callName(player).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ".")}['’]s)`;
  const holds = new RegExp(`\\b(?:in|into|to|onto|fills?|filling)\\s+${whose}\\s+(?:\\p{L}+\\s+)?(?:hands?|palms?|arms|grasp|fingers)\\b`, "iu");
  return !!last && text.toLowerCase().split(/(?<=[.!?])\s+/).some((s) => {
    const at = holds.exec(s)?.index;
    // It has to come before the hands: "in your hand the lantern shows a chest" gives nobody a chest.
    return at !== undefined && s.slice(0, at).includes(last) && !/\b(not?|never|almost|nearly|if|would|could|out of|from)\b/.test(s.slice(0, at));
  });
}

export async function detectThings(ctx: Ctx, messageIndex: number, signal?: AbortSignal): Promise<Action[]> {
  const msg = ctx.chat.messages[messageIndex];
  if (!msg || msg.role === "system" || msg.role === "user") return [];
  const place = placeOf(ctx.chat, ctx.world, ctx.chat.currentLocationId);
  if (!place) return [];
  const scene = deriveThings(ctx.chat, ctx.world);
  const here = thingsAt(scene, place.id);
  const full = here.length >= 12;
  const names = here.map((t) => t.thing.name);
  const text = activeText(msg);
  const result = await completeJSON<{ changes?: { object: string; now: ThingChange; how: string }[]; new_objects: (RawThing & { where?: string })[] }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "objects_in_scene",
    maxTokens: 380,
    temperature: 0,
    schema: {
      type: "object",
      properties: {
        ...(names.length && {
          changes: {
            type: "array",
            maxItems: 3,
            items: { type: "object", properties: { object: { type: "string", enum: [...new Set(names)] }, now: { type: "string", enum: CHANGES }, how: { type: "string", maxLength: 60 } }, required: ["object", "now", "how"] },
          },
        }),
        new_objects: { type: "array", maxItems: full ? 0 : 2, items: { ...THING_SCHEMA, properties: { ...THING_SCHEMA.properties, where: { type: "string", maxLength: 40 } }, required: [...THING_SCHEMA.required, "where"] } },
      },
      required: [...(names.length ? ["changes"] : []), "new_objects"],
    },
    messages: [
      {
        role: "system",
        content: `You keep track of the objects in a roleplay scene, at ${place.name}. Read the LATEST message.
${names.length ? `
KNOWN OBJECTS
${here.map((t) => `- ${t.thing.name}: ${stateWords(t).join(", ").toLowerCase() || "as ever"}`).join("\n")}

- changes: known objects that the latest message shows ending up in ANOTHER state than the one listed. now = open, closed, unlocked, lit, out (no longer lit), damaged (struck, but holding), broken (of no more use), gone (carried away or destroyed without a trace), changed (anything else that lasts). how = for "changed", the new state in 1-3 words ("overturned", "soaked"); else "". Only what really happens in it: not plans, tries, orders, or an object being looked at or mentioned. Usually empty.
` : ""}
- new_objects: objects standing or lying in the scene that the latest message describes and that aren't known yet, which someone could walk up to and open, light, break, search or pick up. At most two, the ones that matter most. Usually empty.
  Never: what lies inside a container that is opened or looked into; anything someone wears, holds, plays, carries, eats or drinks, or that is theirs ("his lute", "the guard's spear"); furniture mentioned in passing; parts of the building; people, animals, plants, food; things only talked about or remembered.
  where = "here" if it stands where the group is, or where they arrive in the message. If someone only points to it or tells of it in another place they could go to, the short name of that place ("Textile Quarter").
${THING_GUIDE}`,
      },
      { role: "user", content: `Earlier context:\n${transcript(ctx, messageIndex, 2) || "(none)"}\n\nLATEST MESSAGE (${nameOf(ctx, msg)}):\n${text}\n\nWhat about the objects?` },
    ],
  });
  const actions: Action[] = [];
  // How the people here look, by their own sheets: a seaweed hood that shifts has someone under it.
  const looks = ctx.chat.participants.filter(isPresent).map((p) => ctx.characters[p.characterId]?.description ?? "").join(" ").toLowerCase();
  // Just arrived: what the way here led through (the marble door) stayed behind.
  const came = ctx.chat.messages.slice(Math.max(0, messageIndex - 3), messageIndex).reverse().find((m) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "move"));
  const left = came ? activeText(came).toLowerCase() : "";
  for (const c of result.changes ?? []) {
    const t = here.find((x) => x.thing.name === c.object);
    // The object has to be in the words, and a new state too.
    if (!sharesWord(text, c.object)) continue;
    // Taking something from an apron opens no desk.
    if (c.now === "open" && !OPENS.test(text)) continue;
    // A flicker isn't going out.
    if (c.now === "out" && !/\b(out|dark\w*|die[sd]?|dying|dead|extinguish\w*|snuff\w*|dous\w*|smother\w*|gutters?|guttered|cold|unlit|quench\w*)\b/i.test(text)) continue;
    if (c.now === "changed" && !sharesWord(text, c.how ?? "")) continue;
    if (t) actions.push({ kind: "thing_now", thing: t.thing.id, now: c.now, state: c.how });
  }
  // What someone here has on them isn't lying about, whether they came with it or got it since.
  const now = deriveStates(ctx.chat, ctx.characters);
  const carried = ctx.chat.participants.filter(isPresent).flatMap((p) => now[p.characterId]?.inventory ?? ctx.characters[p.characterId]?.inventory ?? []);
  for (const r of result.new_objects ?? []) {
    const thing = thingFrom(r);
    // "Try the guild house over there": somewhere to go. "A house" is only part of the view.
    if (isBuilding(r.name ?? "")) {
      const name = r.name.trim().replace(/^(the|an?)\s+/i, "");
      if (/\s/.test(name) && text.toLowerCase().includes(name.toLowerCase())) actions.push({ kind: "place_add", name, detail: thing?.text ?? r.text });
      continue;
    }
    // It has to be in the words, and be told of for the first time.
    const last = thing?.name.toLowerCase().split(/\s+/).pop() ?? "";
    if (!thing || !text.toLowerCase().includes(last) || named(here, thing.name, (t) => t.thing.name) || named(carried, thing.name, (i) => i.name)) continue;
    if (left && last.length > 2 && new RegExp(`\\b${last.replace(/[^\p{L}]/gu, ".")}\\b`, "u").test(left) && !place.description.toLowerCase().includes(last)) continue;
    if (last.length > 2 && ON_THEM.test(thing.name) && looks.includes(last)) continue;
    // "The bard strums his lute": it's the bard's, not the room's.
    if (((thing.takes || (thing.durability ?? 9) <= 2) && /\p{L}['’]s\s/u.test(r.name)) || (thing.takes || ON_THEM.test(thing.name)) && (/\p{L}['’]s\s/u.test(r.name) || belongs(text, last) || crowdHere(ctx.chat).some((m) => m.details.some((d) => d.toLowerCase().includes(last))))) continue;
    const at = r.where?.trim() ?? "";
    // What lies in the barrel is the barrel's, and counted there.
    const within = at.match(/^(?:inside|in|within)\s+(?:of\s+)?(?:the\s+|an?\s+)?(.+)$/i)?.[1];
    if (named(here, within ?? at, (t) => t.thing.name) && at) continue;
    const tells = text.toLowerCase().split(/(?<=[.!?])\s+/).find((x) => x.includes(last)) ?? "";
    if (/\b(inside|contents|within|contain(?:s|ing)|holds|filled with)\b/.test(tells) && here.some((x) => x.open && x.thing.holds && sharesWord(tells, x.thing.name))) continue;
    const away = at && !/\b(paces?|steps?|meters?|metres?|feet|yards?|away|near|beside|behind|corner|middle|center|centre|table|stall|floor|wall|ground)\b/i.test(at) && !/^(here|there|over there|nearby|unknown|none|scene|this place|same)$/i.test(at) && !sharesWord(place.name, at) ? at : undefined;
    const player = playerOf(ctx.chat, ctx.characters, ctx.settings);
    if (player.character && thing.takes !== false && (thing.durability ?? 9) <= 3 && inHands(text, thing.name, player.name)) {
      actions.push({ kind: "gain_item", actor: player.name, item: thing.name });
      continue;
    }
    actions.push({ kind: "thing_add", thing, ...(away && { at: away }) });
  }
  // A forge or a loom told of in a workshop stands there, whatever became of it above.
  const crafting = craftingOf(ctx.world);
  const there = new Set([...here.map((t) => t.thing), ...actions.flatMap((a) => (a.kind === "thing_add" && !a.at ? [a.thing] : []))].map((t) => stationOf(t, crafting)?.key));
  for (const s of full ? [] : stationsTold(text, place, crafting)) if (!there.has(s.key)) actions.push({ kind: "thing_add", thing: { id: newId(), name: s.name, text: "Worn from years of use", durability: 7 } });
  return actions;
}

// ---------------------------------------------------------------------------
// Memories
// ---------------------------------------------------------------------------

/**
 * What each present character would remember of the given messages, as short
 * sentences. `existing` keeps the DM from writing the same memory twice.
 */
export async function extractMemories(
  ctx: Ctx,
  from: number,
  upto: number,
  who: Character[],
  existing: { name: string; text: string }[],
  signal?: AbortSignal,
): Promise<{ name: string; text: string }[]> {
  if (!who.length || upto <= from) return [];
  const player = playerOf(ctx.chat, ctx.characters, ctx.settings);
  const result = await completeJSON<{ memories: { who: string; memory: string }[] }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "memories",
    maxTokens: 500,
    temperature: 0.2,
    schema: {
      type: "object",
      properties: {
        memories: {
          type: "array",
          maxItems: who.length * 2,
          items: {
            type: "object",
            properties: { who: { type: "string", enum: who.map((c) => c.name) }, memory: { type: "string", maxLength: 300 } },
            required: ["who", "memory"],
          },
        },
      },
      required: ["memories"],
    },
    messages: [
      {
        role: "system",
        content:
          `You keep the long-term memories of characters in a roleplay. Read the passage and write what each listed character would still remember weeks later: ` +
          `important events, what others did to or for them, promises and debts, secrets and facts they learned (about ${player.name} especially), where they went, and how they felt about it. ` +
          `Each memory is one sentence in the past tense and the third person, with full names, concrete and specific (e.g. "Sela Ruebright used an illusion of an obsidian demon to distract the bandits, letting Tavia escape."). ` +
          `At most 2 per character, only about things in this passage that this character saw, heard or did. Small talk and moment-to-moment detail are not memories: return an empty list if nothing lasting happened. ` +
          `Never repeat a memory they already have.\n\n` +
          `Characters: ${who.map((c) => c.name).join(", ")}\n` +
          (existing.length ? `They already remember:\n${existing.map((m) => `- ${m.name}: ${m.text}`).join("\n")}` : "They remember nothing yet."),
      },
      { role: "user", content: `Passage:\n${transcript(ctx, upto, upto - from)}\n\nWrite the memories.` },
    ],
  });
  const names = new Set(who.map((c) => c.name));
  return (result.memories ?? []).filter((m) => names.has(m.who) && m.memory?.trim()).map((m) => ({ name: m.who, text: m.memory.trim() }));
}

// ---------------------------------------------------------------------------
// Quests
// ---------------------------------------------------------------------------

export interface QuestFindings {
  /** Titles of quests the speaker offered. */
  offered: string[];
  progress: { quest: string; accepts?: string; step: "done" | "failed" | "none"; how: string; /** What the step still needs. */ left?: string; /** Something new came up that the quest doesn't need. */ aside?: boolean; change: string; instead: string; ended: "no" | "completed" | "failed"; why: string; /** A bonus step that got done. */ bonus?: string; /** A hidden one that came to light. */ found?: string }[];
  /** A small task someone asked of the player that isn't a known quest. */
  errand?: { title: string; hook: string; steps: string[]; coins: number };
}

/**
 * Reads the latest message for quests: was one offered, did the current step
 * of a quest get done (any way counts) or become impossible, did the story
 * change what's needed, did a quest end. Also notices a small favour someone
 * asks that isn't a known quest. `briefing` lists the active quests.
 */
export async function detectQuests(
  ctx: Ctx,
  messageIndex: number,
  args: { active: { title: string; now: string; later: string[]; bonus?: string[]; hidden?: string[]; notes: string; /** Asked of them, but not taken on yet. */ open?: boolean }[]; offerable: { title: string; hook: string }[]; canInvent: boolean },
  signal?: AbortSignal,
): Promise<QuestFindings> {
  const msg = ctx.chat.messages[messageIndex];
  const none: QuestFindings = { offered: [], progress: [] };
  if (!msg || (!args.active.length && !args.offerable.length && !args.canInvent)) return none;
  const speaker = nameOf(ctx, msg);
  const player = playerOf(ctx.chat, ctx.characters, ctx.settings);
  const str = { type: "string" } as const;
  const props: Record<string, object> = {};
  const required: string[] = [];
  if (args.offerable.length) {
    props.offered = { type: "array", maxItems: args.offerable.length, items: { type: "string", enum: args.offerable.map((q) => q.title) } };
    required.push("offered");
  }
  const open = args.active.some((q) => q.open);
  const hidden = args.active.flatMap((q) => q.hidden ?? []);
  const bonus = args.active.flatMap((q) => [...(q.bonus ?? []), ...(q.hidden ?? [])]);
  if (args.active.length) {
    props.progress = {
      type: "array",
      maxItems: args.active.length,
      items: {
        type: "object",
        properties: {
          quest: { type: "string", enum: args.active.map((q) => q.title) },
          ...(open && { accepts: { type: "string", enum: ["yes", "no"] } }),
          left: str,
          step: { type: "string", enum: ["done", "failed", "none"] },
          how: str,
          ...(hidden.length && { found: { type: "string", enum: ["none", ...hidden] } }),
          ...(bonus.length && { bonus: { type: "string", enum: ["none", ...bonus] } }),
          aside: { type: "boolean" },
          change: str,
          instead: str,
          ended: { type: "string", enum: ["no", "completed", "failed"] },
          why: str,
        },
        required: ["quest", ...(open ? ["accepts"] : []), "left", "step", "how", ...(hidden.length ? ["found"] : []), ...(bonus.length ? ["bonus"] : []), "aside", "change", "instead", "ended", "why"],
      },
    };
    required.push("progress");
  }
  if (args.canInvent) {
    props.errand = {
      type: "object",
      properties: { asked: { type: "boolean" }, takes_time: { type: "boolean" }, title: str, hook: str, steps: { type: "array", maxItems: 3, items: str }, coins: { type: "integer" } },
      required: ["asked", "takes_time", "title", "hook", "steps", "coins"],
    };
    required.push("errand");
  }
  const result = await completeJSON<{ offered?: string[]; progress?: QuestFindings["progress"]; errand?: { asked: boolean; takes_time: boolean; title: string; hook: string; steps: string[]; coins: number } }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "quest_progress",
    maxTokens: 160 + 170 * args.active.length + (args.canInvent ? 120 : 0),
    temperature: 0.1,
    schema: { type: "object", properties: props, required },
    messages: [
      {
        role: "system",
        content: `You track quests in a fantasy roleplay. Read the LATEST message (by ${speaker}) and report what it does to ${player.name}'s quests. Judge only what the LATEST message shows actually happening, never plans, promises or hopes.
${
  args.offerable.length
    ? `
offered: quests ${speaker} clearly asks ${player.name} to take on in the LATEST message (asks for help with it, explains the job, names a reward). Hinting at trouble, or merely mentioning it, is not an offer. Usually empty.
Quests ${speaker} could offer:
${args.offerable.map((q) => `- ${q.title}: ${q.hook}`).join("\n")}
`
    : ""
}${
  args.active.length
    ? `
progress: one entry per quest below.${open ? `
- accepts: for a quest marked (NOT ACCEPTED YET), "yes" when ${player.name} agrees to do it in the latest message ("I'll fetch them", "leave it to me") or sets about doing it; "no" when they only ask about it, put it off or refuse. For the others: "no".` : ""}

- left: what the CURRENT step still needs after the latest message, in a few words ("the ledger is still missing"); "nothing" when its goal is reached. Learning a clue, a culprit or where to look is not reaching it, unless that is the goal.
- step: "done" when the latest message shows the CURRENT step's goal achieved, by ANY means (the known ways are only examples; any way the story finds counts); "failed" when it became impossible (the person died, the thing was destroyed, the chance is gone for good); else "none". Most messages: "none".
- how: a few words on how it was done or why it failed ("bribed the guard", "the ledger burned"), else "".${hidden.length ? `
- found: the hidden matter the latest message brings to light, even if only in part, else "none".` : ""}${bonus.length ? `
- bonus: the bonus or hidden matter the latest message settles for good (learned, done), else "none". It stands apart: settling it never completes the quest.` : ""}
- aside: true only when the latest message brings up a NEW matter that the quest does not need and that someone could take on besides it (a stranger in trouble, a second culprit, something stolen). A clue, a direction, a place to look or another way to do the quest is false. Usually false.
- change: when aside is true, what could be done about it, in a few words ("Free the caged birds"), else "".
- instead: when the step failed but the quest can go on another way, that new goal in a few words, else "".
- ended: "completed" when the quest's whole aim is achieved in the latest message (even skipping steps), "failed" when it can never be achieved now (failure is rare: prefer a failed step with "instead"), else "no". why: a few words when it ended, else "".
Quests under way:
${args.active.map((q) => `- ${q.title}${q.open ? " (NOT ACCEPTED YET)" : ""}. CURRENT step: ${q.now}${q.later.length ? `. Later: ${q.later.join("; ")}` : ""}${q.bonus?.length ? `. Bonus, not needed: ${q.bonus.join("; ")}` : ""}${q.hidden?.length ? `. Hidden, not known to them: ${q.hidden.join("; ")}` : ""}${q.notes ? `. DM notes: ${q.notes}` : ""}`).join("\n")}
`
    : ""
}${
  args.canInvent
    ? `
errand: asked = true only when ${speaker} directly asks ${player.name} for a specific favour or small job in the LATEST message that is NOT one of the quests above (deliver this, find that, deal with someone), or gives them one they offered to take (tells them the trouble, hands over a key, settles the pay). takes_time = true only when it can't be done right here and now: it needs going somewhere, finding something, or time. Orders and requests carried out on the spot (follow me, come along, wait, sit, leave, clean up, hand me that, answer a question) are never errands: asked = false. title: 2-5 words; hook: one sentence in ${speaker}'s terms; steps: what must be done, 1 to 3 separate parts in order, each one thing in a few words ("Clear the bandits from the mill", "Report back to the miller"); going back is a part of its own only if they have to; coins: a fair payment (0 if none was mentioned or implied, usually 5-50). Usually asked = false, with the other fields empty and 0.
`
    : ""
}`,
      },
      { role: "user", content: `Earlier context:\n${transcript(ctx, messageIndex, 3) || "(none)"}\n\nLATEST MESSAGE (${speaker}):\n${activeText(msg)}\n\nReport.` },
    ],
  });
  const errand = result.errand?.asked && result.errand.takes_time && result.errand.title?.trim() && result.errand.steps?.some((x) => x.trim()) ? { ...result.errand, steps: result.errand.steps.map((x) => x.trim()).filter(Boolean), coins: Math.max(0, Math.min(200, Math.round(result.errand.coins || 0))) } : undefined;
  const progress = (result.progress ?? []).map((p) => {
    // One deed settles the side matter or the step, not both: read as the side matter, it leaves the quest where it was.
    const side = !!p.bonus && bonus.includes(p.bonus);
    return { ...p, change: p.aside ? p.change : "", ...(side && { step: "none" as const, ended: p.ended === "completed" ? ("no" as const) : p.ended }) };
  });
  return { offered: result.offered ?? [], progress, errand };
}

/** One reading of the scene as a fight begins: what it's for, and what the bystanders do. */
export async function weighIntent(a: { chat: Chat; characters: Record<ID, Character>; world?: World; settings: Settings; states: States; player: Character; foes: Character[]; near: Character[]; aim?: Aim; signal?: AbortSignal }): Promise<Weighed> {
  const { player, foes, near, states } = a;
  const about = (c: Character) => `- ${c.name}${isMonsterCharacter(c) ? "" : `, ${c.stats.className || "commoner"}`}: ${(c.personality || c.description).slice(0, 220)}${isMonsterCharacter(c) ? "" : ` Toward ${player.name}: ${tierOf(scoreOf(states, c.id, player.id)).label}.${near.includes(c) ? foes.map((f) => ` Toward ${f.name}: ${tierOf(scoreOf(states, c.id, f.id)).label}.`).join("") : ""}`}`;
  return completeJSON<Weighed>({
    profile: dmProfile(a.settings),
    signal: a.signal,
    schemaName: "fight_intent",
    maxTokens: 260,
    temperature: 0,
    schema: {
      type: "object",
      properties: {
        detail: { type: "string", maxLength: 90 },
        aim: { type: "string", enum: a.aim ? [a.aim] : AIM_KEYS },
        agreed: { type: "boolean" },
        sides: { type: "array", minItems: near.length, maxItems: near.length, items: { type: "object", properties: { name: { type: "string", enum: near.length ? near.map((c) => c.name) : [""] }, stance: { type: "string", enum: STANCES } }, required: ["name", "stance"] } },
      },
      required: ["detail", "aim", "agreed", "sides"],
    },
    messages: [
      {
        role: "system",
        content: `You are the game master of a D&D-style roleplay. A fight has just begun between ${player.name} (the player) and ${foes.map((f) => f.name).join(", ")}. Read from the scene what it is for.

Against ${player.name}:
${foes.map(about).join("\n")}
${near.length ? `\nAlso here:\n${near.map(about).join("\n")}\n` : ""}
- detail: what it's about, from THEIR side, in under 12 words. Take it from the scene itself: what was said, who they are, what they asked for. What started the quarrel, where they'd take a prisoner, or what exactly they want to have. Invent nothing the scene doesn't hint at; if it says little, keep to what it says.
- aim: what ${foes.map((f) => f.name).join(" and ")} would want out of it.
  kill = deadly hatred, or fighting for their own life against blades or deadly magic.
  seize = guards and the like, or anyone who wants the player caught alive.
  steal = robbers, after coins or a certain thing.
  brawl = a quarrel settled with fists, a tavern fight. The usual thing between angry people when nobody has drawn a weapon.
  spar = no quarrel at all: practice, a wrestling or boxing match, a festival contest, a duel for sport, a debate, a trial, horseplay or an intimate moment both want.
- agreed: true only for a match both sides consented to beforehand (sparring, wrestling, a festival contest). Someone attacked out of nowhere, or in anger, agreed to nothing.
- sides: for each person also here, what they do. Most people keep out of a stranger's fight. They help only someone they care for, or against someone they can't stand.`,
      },
      { role: "user", content: `${transcript(a, a.chat.messages.length, 6)}\n\nWhat is this fight for?` },
    ],
  });
}

/** A move's name, short, and never ending on a word that leaves it hanging ("Offer a trade: bell resonance for"). */
export function shortName(name: string): string {
  let words = name.trim().split(/\s+/);
  if (words.length > 8 || name.length >= 58) {
    const head = name.split(/:|,|;|\s+(?:and|then|while)\s+/)[0].trim().split(/\s+/);
    words = (head.length > 1 && head.length < words.length ? head : words).slice(0, 8);
    while (words.length > 2 && /^(an?|the|of|for|to|and|or|with|in|on|at|by|from|into|his|her|their|its|your|my|that|as|but|\p{L}+['’]s)$/iu.test(words[words.length - 1])) words.pop();
  }
  return words.join(" ").replace(/[.,:;\s]+$/, "");
}

const KINDS_OF_CONTEST = ["a match of bodies or blades: someone wins", "a battle of words, wits or skill: someone wins", "closeness or play: nobody wins"] as const;

/** Moves that cost nothing, made for what is going on right now: some for the player, some for whoever is across from them. */
export async function inventMoves(ctx: Ctx, intent: FightIntent, player: Character, foes: Character[], old: string[], signal?: AbortSignal, stays?: { quiet?: boolean; called?: string }, termed = false): Promise<{ moves: FreeMove[]; theirs: FreeMove[]; called?: string; unscored: boolean; quiet: boolean; ends?: string; doer?: "wins" | "loses" | "neither" }> {
  const spar = intent.aim === "spar";
  // Only once, and only where its words may say.
  const asks = !termed && !intent.join && CONDITION.test(intent.detail ?? "");
  const child = childHere(ctx.chat, ctx.characters, ctx.world);
  const place = placeOf(ctx.chat, ctx.world, ctx.chat.currentLocationId);
  const them = foes.map((f) => f.name).join(" and ");
  const move = { type: "object", properties: { name: { type: "string", maxLength: 60 }, about: { type: "string", maxLength: 70 }, by: { type: "string", enum: Object.keys(RESTS_ON) }, against: { type: "string", enum: Object.keys(RESTS_ON) } }, required: ["name", "about", "by", "against"] };
  type Raw = { name: string; about?: string; by: string; against: string };
  const about = (c: Character) => `- ${c.name}, ${c.stats.className || "commoner"}: ${(c.personality || c.description).slice(0, 240)}`;
  const r = await completeJSON<{ now: string; ends?: string; doer?: string; called: string; kind: string; moves: Raw[]; theirs: Raw[] }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "free_moves",
    maxTokens: 700,
    temperature: 0.7,
    schema: {
      type: "object",
      properties: {
        now: { type: "string", maxLength: 120 },
        ...(asks && { ends: { type: "string", maxLength: 90 }, doer: { type: "string", enum: ["wins", "loses", "nobody wins by it"] } }),
        called: { type: "string", maxLength: 28 },
        kind: { type: "string", enum: stays ? [KINDS_OF_CONTEST[stays.quiet ? 1 : 0]] : spar ? [...KINDS_OF_CONTEST] : [KINDS_OF_CONTEST[0]] },
        moves: { type: "array", minItems: 4, maxItems: 5, items: move },
        theirs: { type: "array", minItems: 3, maxItems: 3, items: { ...move, required: ["name", "by", "against"], properties: { name: move.properties.name, by: move.properties.by, against: move.properties.against } } },
      },
      required: ["now", ...(asks ? ["ends", "doer"] : []), "called", "kind", "moves", "theirs"],
    },
    messages: [
      {
        role: "system",
        content: `You are the game master of a roleplay. ${
          spar
            ? `${player.name} and ${them} are in a contest or a shared moment that both are in willingly. It can be anything at all: a wrestling match, a debate, a court trial, haggling, a dance, a riddle game, ${child ? "a race, a game" : "a drinking bout, flirting, a tender or intimate moment"}. The scene says which; never assume it is combat.`
            : `${player.name} and ${them} are in a brawl: fists, no blades.`
        } You write the moves each could make next.${intent.detail ? `\nIt began as: ${intent.detail}.` : ""}${stays ? " It is still that, and there is a score. Whatever else they talk of, each move is something one does IN that contest to win it (at cards: a bluff, a raise, reading their face), coloured by the talk." : ""}

${[player, ...foes].map(about).join("\n")}

- now: what is really going on between them at this moment, and what ${player.name} wants from it. The latest messages count most: a match may have turned into something else.
${asks ? `- ends: only if "${intent.detail}" itself says what ends it or who wins ("whoever laughs first loses", "until one of us falls in the water"): what has to happen, in under 12 words, without who wins ("someone laughs", "someone falls in the water"). If it says nothing of the kind: "".
- doer: whoever does that, or to whom it happens, wins or loses by it ("whoever laughs first loses": loses. "First to touch the wall": wins).
` : ""}- called: what it is, in 1 to 3 words ("Court trial", "Arm wrestling", "Stolen moment").
- kind: what it is by its nature, going by "now". Wrestling, fencing, boxing, a race or a practice bout, however friendly, is a match of bodies or blades. A debate, a trial, haggling, riddles or cards is a battle of words, wits or skill. ${child ? "A game, a secret shared or a dance" : "Flirting, seduction, tenderness, a secret shared by candlelight, a dance together or a pillow fight"} is closeness or play, even when it began as a match.
- moves: 4 or 5 things ${player.name} could do next. theirs: 3 for ${them}, from their place in it (in a trial, the accuser's moves and not the accused's).
  Each picks up something from the scene: what was just said or done, what is at hand, who they are. "Question the missing ledger" is better than "Strong argument". They differ in kind and mood, from careful to bold.
  In a contest of words, a move is a line of argument or a way of saying it. In a contest of bodies, a hold, a throw, a feint. In a shared moment, a gesture, a word or a touch that suits its mood, and that the other may welcome or turn down.
  name = 2 to 5 words, whole and without a colon, no names of people. about (only for moves) = what one does, under 10 words, not whether it works.
  by = what it rests on. against = what the other needs to see through it, hold out or get away. Vary these with the move.
${spar ? "- Nothing that wounds anyone.\n" : "- Rough and dirty, but nothing that kills, and no blades.\n"}${old.length ? `- Offered before; now find others, for how things stand now: ${old.join(", ")}.\n` : ""}
${contentRules(child)}`,
      },
      { role: "user", content: `${place ? `Where: ${place.name}.\n\n` : ""}${transcript(ctx, ctx.chat.messages.length, 6)}\n\nWhat is going on, and which moves fit it?` },
    ],
  });
  const tidy = (list: Raw[] | undefined): FreeMove[] => {
    const names = new Set<string>();
    return (list ?? []).flatMap((m): FreeMove[] => {
      const name = shortName(m.name ?? "");
      if (!name || !RESTS_ON[m.by] || !RESTS_ON[m.against] || names.has(name.toLowerCase())) return [];
      names.add(name.toLowerCase());
      return [{ name, ...(m.about?.trim() && { about: m.about.trim().replace(/\.$/, "") }), ability: RESTS_ON[m.by], resist: RESTS_ON[m.against] }];
    });
  };
  const of = { unscored: spar && r.kind === KINDS_OF_CONTEST[2], quiet: spar && r.kind === KINDS_OF_CONTEST[1] };
  const fit = (list: FreeMove[]) => list.map((f) => fitRolls(f, of));
  return { moves: fit(tidy(r.moves)).slice(0, 5), theirs: fit(tidy(r.theirs)), called: stays?.called || r.called?.trim().replace(/\.$/, "") || undefined, ...of, ...(!termed && { ends: asks && !/^(none|nothing|n\/a|unclear|-)?[.\s]*$/i.test(r.ends ?? "") ? r.ends!.trim().replace(/[.\s]+$/, "") : "" }), ...(asks && r.doer && { doer: r.doer === "wins" || r.doer === "loses" ? r.doer : ("neither" as const) }) };
}

/** Whether the player asks this one to come along from now on, and what their own wishes say to it. */
export async function weighJoining(ctx: Ctx, them: Character, said: string | undefined, signal?: AbortSignal): Promise<{ asked: boolean; pull: number; why: string }> {
  const player = playerOf(ctx.chat, ctx.characters, ctx.settings).name;
  const ASKED = `${player} asks ${them.name} to travel along from now on`;
  const r = await completeJSON<{ asked?: string; why: string; own: Pull }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "weigh_joining",
    maxTokens: 120,
    temperature: 0,
    schema: {
      type: "object",
      properties: { ...(said && { asked: { type: "string", enum: [ASKED, "something else, or only to go somewhere near"] } }), why: { type: "string", maxLength: 110 }, own: { type: "string", enum: Object.keys(PULLS) } },
      required: [...(said ? ["asked"] : []), "why", "own"],
    },
    messages: [
      {
        role: "system",
        content: `You are the game master of a roleplay. ${said ? `Does ${player} ask ${them.name} to join them? And how` : `${player} asks ${them.name} to join the group and travel along. How`} does that sit with what ${them.name} wants for themselves? Whether they like or trust ${player} is counted elsewhere: leave it out. Only their own goals, duties, work, home, and what the group is after matter.\n- why: under 14 words, what ${them.name} wants or is bound to that bears on it.\n- own: which of these it comes to. "nothing either way" when nothing says.\n\n${them.name}: ${them.description.slice(0, 900)}\nPersonality: ${them.personality.slice(0, 500)}\nRemembers: ${memoriesForPrompt(ctx.chat, them.id, "").slice(-6).map((m) => m.text).join(" ") || "nothing of note"}`,
      },
      { role: "user", content: `${transcript(ctx, ctx.chat.messages.length, 6)}${said ? `\n\n${player}'s words: ${said}` : ""}` },
    ],
  });
  return { asked: !said || r.asked === ASKED, pull: PULLS[r.own] ?? 0, why: r.why?.trim().replace(/[.\s]+$/, "") ?? "" };
}

/** Whether what was to end a contest has come about, and through whom. What that means for the winner is the game's to say. */
export async function contestOver(ctx: Ctx, about: string, ends: string, us: string, them: string, signal?: AbortSignal): Promise<"us" | "them" | "both" | undefined> {
  const SAYS = { "not yet": undefined, [`yes: ${us}`]: "us", [`yes: ${them}`]: "them", "yes: both at once": "both" } as const;
  const r = await completeJSON<{ seen: string; over: keyof typeof SAYS }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "contest_over",
    maxTokens: 90,
    temperature: 0,
    schema: { type: "object", properties: { seen: { type: "string", maxLength: 120 }, over: { type: "string", enum: Object.keys(SAYS) } }, required: ["seen", "over"] },
    messages: [
      { role: "system", content: `You referee a contest in a roleplay between ${us} and ${them}: ${about}.\nWhat ends it: ${ends}.\n- seen: what in the latest messages bears on that, under 15 words.\n- over: whether exactly that has HAPPENED by now, in what was told or rolled, and who did it or had it happen to them. Trying, threatening or coming near it is "not yet". When in doubt, "not yet".` },
      { role: "user", content: transcript(ctx, ctx.chat.messages.length, 5) },
    ],
  });
  return (SAYS as Record<string, "us" | "them" | "both" | undefined>)[r.over];
}

/** Words in what a contest is about that may say what ends it. */
const CONDITION = /\b(first|last|until|till|who(?:ever|soever)?|best of|if|once|when(?:ever)?|unless|los(?:es?|er|ing)|win(?:s|ner|ning)?|ends?|must|has to|have to|needs? to|gets? to|mak(?:es?|ing)|convinc\w*|persuad\w*|admit\w*|confess\w*|yields?|gives? (?:up|in)|blood|to the)\b/i;

/** Words that may be about ending a fight. Only then is the model asked. */
export const PEACE = /\b(truce|yield\w*|surrender\w*|peace\w*|parley|enough|stop|stand down|back down|back off|give up|lower (your|the|our)|drop (your|the|it)|put (it|that|them|your|the|away|down)\b.*\b(down|away)|lay down|sheathe|no more|call it|end this|don'?t have to|needn'?t|no need|walk away|let(?:'s| us) (not|talk)|spare|mercy|quits|even)\b/i;

/** What your words mean for a truce: an offer (or taking theirs), a refusal, or something else. */
export async function readPeace(ctx: Ctx, said: string, offeredBy: string | undefined, signal?: AbortSignal): Promise<"peace" | "refuse" | "neither"> {
  const yes = offeredBy ? "accepts the truce" : "asks the other side to end the fight, or offers to";
  const r = await completeJSON<{ means: string }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "peace_words",
    maxTokens: 40,
    temperature: 0,
    schema: { type: "object", properties: { means: { type: "string", enum: [yes, "wants the fight to go on", "neither"] } }, required: ["means"] },
    messages: [
      { role: "system", content: `In a roleplay, a fight is going on${offeredBy ? `, and ${offeredBy} has just offered the player a truce` : ""}. What do the player's words mean for it?\n- "${yes}": plainly, in any wording. Demanding that they yield counts too${offeredBy ? ", and so do conditions they can live with" : ""}.\n- "wants the fight to go on": they turn peace down, or threaten more.\n- "neither": anything else: a taunt, a question, a word to a friend.` },
      { role: "user", content: `Just before:\n${transcript(ctx, ctx.chat.messages.length - 1, 3) || "(nothing)"}\n\nThe player: ${said}` },
    ],
  });
  return r.means === yes ? "peace" : r.means === "neither" ? "neither" : "refuse";
}

/** Whether each of these foes takes a truce offered to them, going by who they are and what was said. */
export async function answerTruce(ctx: Ctx, foes: { who: Character; about: string }[], offer: string, signal?: AbortSignal): Promise<("agrees" | "gives in" | "refuses" | undefined)[]> {
  const player = playerOf(ctx.chat, ctx.characters, ctx.settings).name;
  const r = await completeJSON<{ answers: { why: string; answer: "agrees" | "gives in" | "refuses" }[] }>({
    profile: dmProfile(ctx.settings),
    signal,
    schemaName: "truce_answer",
    maxTokens: 60 + foes.length * 60,
    temperature: 0.3,
    schema: {
      type: "object",
      properties: { answers: { type: "array", minItems: foes.length, maxItems: foes.length, items: { type: "object", properties: { why: { type: "string", maxLength: 90 }, answer: { type: "string", enum: ["agrees", "gives in", "refuses"] } }, required: ["why", "answer"] } } },
      required: ["answers"],
    },
    messages: [
      { role: "system", content: `You are the game master of a D&D-style roleplay. In the middle of a fight, ${player} offers a truce. Decide whether each foe takes it, as they really would.\n${purpose(ctx.chat, ctx.characters, ctx.settings)}\n\nThe foes, in order:\n${foes.map((f, i) => `${i + 1}. ${f.who.name}: ${(f.who.personality || f.who.description).slice(0, 260)} ${f.about}`).join("\n")}\n\n- answers: one for each, in that order. why: under 12 words. Weigh how the fight goes for them, what they came for, and whether what was said gives them a reason to stop.\n- answer: "agrees" when they stop because they want to. "gives in" when they stop only because they have no choice: beaten, hurt, afraid, outnumbered or forced.` },
      { role: "user", content: `${transcript(ctx, ctx.chat.messages.length, 5)}\n\nThe offer: ${offer}` },
    ],
  });
  return foes.map((_, i) => r.answers?.[i]?.answer);
}
