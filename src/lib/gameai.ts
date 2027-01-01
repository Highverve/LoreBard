/**
 * The game AI: what a character could do on their turn, scored in plain code
 * from their needs, means, nature and feelings. No model is asked here. The
 * model then picks one of the best few (dm.ts chooseAction), the rules engine
 * rolls it, and the reply is written knowing how it went.
 */
import { placeFor, slotsOf } from "./body";
import { deriveThings, groundOf } from "./things";
import type { Aim, Character, Chat, ID, Item, Spell, Threat } from "../types";
import { WITH_LOOT, BARE_HANDS, HP, abilityMod, asMeant, barMax, findParticipant, healsHp, isDown, resistOf, resourceDef, type Action, type States } from "./mechanics";
import { isSlow } from "./actiontypes";
import { blockedBy, costsOf, roundsOf, rulesFor, usesLeft } from "./rules";
import { GRAB, OVERPOWER, SNATCH, canYield, freeMoves, isCaught, isGuard, isHeld, isOut, isThief, lootName, lootOf, theftsIn } from "./intent";
import { fightOf, freeAction, SNEAK, SPOT, sidesOf } from "./combat";
import { THREATS, isMonsterCharacter, isPeaceful } from "./monsters";
import { averageDice } from "./dice";
import { difficultyOf, fleeLean, inMind, inSight } from "./difficulty";
import { enhancementsOf } from "./enhance";
import { heft } from "./arms";
import { rankBonus, wield } from "./weapons";
import { isPresent } from "./scene";
import { scoreOf } from "./relations";
import { talks } from "./speech";

export type OptionKind = "talk" | "attack" | "hinder" | "heal" | "call" | "flee" | "truce";

export interface Option {
  kind: OptionKind;
  /** What it is, as the model and the player read it: "Attack Goblin with Dagger". */
  label: string;
  /** 0-100: how strongly their situation and nature pull them to it. */
  score: number;
  /** What pulls them, for the model: "badly hurt (4/20 HP)". */
  why?: string;
  /** What the engine resolves. None: nothing to roll (talk, a call for help). */
  action?: Action;
  /** Set on what would start a fight: what it would be for. */
  aim?: Aim;
}

/** How far back a blow still counts as a fight going on. */
const FIGHT_MESSAGES = 6;
/** Options weaker than this aren't worth mentioning. */
const WEAK = 15;
/** How many options besides "just talk" the model gets to pick from. */
const MOST = 4;

type Actors = { chat: Chat; characters: Record<ID, Character> };


/** Talk of a friendly match. */
const SPORT = /\b(wrestl\w*|spar|spars|sparring|bouts?|match|contest|tussl\w*|roughhous\w*|play[- ]?fight\w*|pillow fight|tourneys?|tournaments?|duel\w*|box(ing)?)\b/i;

/** Who struck at whom in the last few messages, or since `from` (hit or miss), newest last. */
export function recentBlows({ chat, characters }: Actors, upto = chat.messages.length, from = upto - FIGHT_MESSAGES): { from: ID; to: ID }[] {
  const here = chat.participants.filter(isPresent).map((p) => characters[p.characterId]).filter(Boolean);
  const out: { from: ID; to: ID }[] = [];
  const sport = (m: Chat["messages"][number]) => {
    const at = chat.messages.indexOf(m);
    return chat.messages.slice(Math.max(0, at - 2), at + 1).some((x) => SPORT.test(x.swipes[x.activeSwipe]?.content ?? ""));
  };
  // What came before a truce is settled, and a friendly match leaves no grudge.
  const peace = chat.messages.slice(0, upto).map((m) => !!m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "combat" && (e.outcome === "truce" || (e.change === "end" && e.intent?.aim === "spar")))).lastIndexOf(true);
  for (const m of chat.messages.slice(Math.max(0, from, peace + 1), upto)) {
    const by = m.characterId ?? (m.action && "actor" in m.action ? findParticipant({ chat, characters }, m.action.actor)?.id : undefined);
    if (!by) continue;
    const hit = new Set<ID>();
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) {
      if (e.type === "roll") for (const c of here) if (e.label.includes(`vs ${c.name} (AC `)) hit.add(c.id);
      if (e.type === "stunt" && e.actorId === by) for (const id of e.targetIds) hit.add(id);
      if (e.type === "contest" && e.actorId === by && e.free) hit.add(e.targetId);
      // A throw or a pin is a move like any other once there's a match on.
      if (e.type === "contest" && e.actorId === by && e.label === OVERPOWER && sport(m)) hit.add(e.targetId);
      if (e.type === "contest" && e.actorId === by && (e.label === GRAB || e.label === SNATCH)) hit.add(e.targetId);
      if (e.type === "contest" && e.actorId === by && resourceDef(characters[e.targetId] ?? characters[by], HP) && m.swipes[m.activeSwipe]?.events?.some((x) => x.type === "hp" && x.actorId === e.targetId && x.delta < 0)) hit.add(e.targetId);
    }
    hit.delete(by);
    for (const to of hit) out.push({ from: by, to });
  }
  return out;
}

const harmless = (chat: Chat, id: ID) => chat.monsters?.find((m) => m.id === id)?.sheet.threat === "harmless";

const peaceful = (chat: Chat, id: ID) => {
  const sheet = chat.monsters?.find((m) => m.id === id)?.sheet;
  return !!sheet && isPeaceful(sheet);
};

/** They agreed to a truce, and no blow has passed between them and anyone since. */
function atPeace({ chat, characters }: Actors, id: ID): boolean {
  const at = chat.messages.map((m) => !!m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "combat" && e.change === "agree" && e.ids?.includes(id))).lastIndexOf(true);
  return at >= 0 && !recentBlows({ chat, characters }, chat.messages.length, at + 1).some((b) => b.from === id || b.to === id);
}

/** Whether these two are on opposite sides: a monster and a person, or people who have come to blows. */
export function opposed({ chat, characters }: Actors, a: ID, b: ID, blows: { from: ID; to: ID }[]): boolean {
  const [ma, mb] = [isMonsterCharacter(characters[a]), isMonsterCharacter(characters[b])];
  if (ma !== mb && !peaceful(chat, ma ? a : b) && !atPeace({ chat, characters }, ma ? a : b)) return true;
  if (ma && mb) return false;
  // A blow against one of the group is a blow against all of it.
  const inGroup = (id: ID) => id === chat.playerCharacterId || chat.participants.some((p) => p.characterId === id && p.status === "group");
  const side = (id: ID) => (x: ID) => x === id || (inGroup(id) && inGroup(x));
  if (inGroup(a) && inGroup(b)) return blows.some((x) => (x.from === a && x.to === b) || (x.from === b && x.to === a));
  const [ofA, ofB] = [side(a), side(b)];
  return blows.some((x) => (ofA(x.from) && ofB(x.to)) || (ofB(x.from) && ofA(x.to)));
}

/** What their written personality says about a fight, -1 to 1 (0 when it says nothing). */
export function natureOf(c: Character): { bold: number; caring: number } {
  const t = c.personality.toLowerCase();
  const count = (re: RegExp) => new Set(t.match(re) ?? []).size;
  const lean = (yes: number, no: number) => Math.max(-1, Math.min(1, (yes - no) / 2));
  return {
    bold: lean(
      count(/\b(brave|bold|fearless|fierce|reckless|courag\w*|zeal\w*|fanatic\w*|aggressive|hot-?headed|bloodthirsty|savage|ruthless|relentless|stubborn|proud|warrior|vengeful|territorial)\b/g),
      count(/\b(coward\w*|timid|fearful|cautious|skittish|nervous|anxious|meek|gentle|shy|craven|pacifist|careful|frightened|wary)\b/g),
    ),
    caring: lean(
      count(/\b(kind|caring|compassion\w*|protective|loyal|devoted|selfless|gentle|nurturing|motherly|fatherly|healer|generous|warm)\b/g),
      count(/\b(selfish|cruel|cold|greedy|callous|ruthless|sadistic|indifferent|treacherous|self-serving)\b/g),
    ),
  };
}

/** Held fast: they can still strike or call out, but not run. */
const HELD = /\b(pinned|restrained(?! (?:left |right )?(?:hand|head|back|chest|body|wings|tail)\b)|grappled|bound|trapped|entangled|rooted|paraly[sz]ed|chained|stuck|petrified)\b/i;
/** Out of it: nothing they do on purpose this turn. */
const HELPLESS = /\b(asleep|sleeping|paraly[sz]ed|petrified|stunned|comatose)\b/i;

/**
 * What someone could do on their turn, best first, always ending with just
 * talking. Null when nothing presses (no foe, nobody badly hurt): then the
 * reply is simply written. `all`: the unlikely ones too, for a turn the player steers.
 */
export function optionsFor(ctx: Actors & { states: States }, actorId: ID, upto = ctx.chat.messages.length, all = false): Option[] | null {
  const { chat, characters, states } = ctx;
  const me = characters[actorId];
  const st = states[actorId];
  if (!me || !st || isDown(me, st) || st.conditions.some((x) => HELPLESS.test(x))) return null;

  const beast = isMonsterCharacter(me);
  const timid = harmless(chat, actorId);
  const speaks = talks(chat, characters, actorId, states);
  // A fight under way keeps its sides, however long ago the first blow fell.
  const then = { ...chat, messages: chat.messages.slice(0, upto) };
  const fight = fightOf(then);
  const inFight = !!fight;
  const blows = recentBlows(ctx, upto, fight ? Math.min(fight.from, upto - FIGHT_MESSAGES) : undefined);
  // In a fight, only those in it are anyone's foes: whoever stands by is left alone.
  const sides = fight && sidesOf(then, characters, fight);
  const isIn = (list: Character[] | undefined, id: ID) => !!list?.some((c) => c.id === id);
  const against = (a: ID, b: ID) => (sides ? (isIn(sides.party, a) && isIn(sides.foes, b)) || (isIn(sides.foes, a) && isIn(sides.party, b)) : opposed(ctx, a, b, blows));
  const { bold, caring } = natureOf(me);
  const level = difficultyOf(chat, rulesFor(me));
  // Where nobody fights, one that is on already is still fought to its end.
  const peace = !level.combat && !fight;
  // What the difficulty makes of them goes for creatures and whoever is against you, not for your friends.
  const hard = !all && !peace && (beast || isIn(sides?.foes, actorId)) && fight?.intent?.aim !== "spar" ? level : undefined;
  const own = enhancementsOf(chat, actorId);
  const fearless = own.some((e) => e.fearless);

  const others = chat.participants.filter((p) => isPresent(p) && p.characterId !== actorId && characters[p.characterId] && states[p.characterId]).map((p) => characters[p.characterId]);
  const health = (c: Character) => {
    const def = resourceDef(c, HP);
    if (!def) return undefined;
    const max = Math.max(1, barMax(def, states[c.id]));
    const now = Math.max(0, states[c.id].resources[HP] ?? max);
    return { now, max, part: now / max };
  };
  const hurtWord = (h: { now: number; max: number; part: number }) =>
    `${h.now <= 0 ? "down" : h.part < 0.3 ? "badly hurt" : h.part < 0.6 ? "hurt" : h.part < 1 ? "lightly hurt" : "unhurt"} (${h.now}/${h.max} HP)`;

  // Someone won a contest over them since they last acted (charmed, shoved, scared): no blow at that one this turn.
  const mineLast = then.messages.map((m) => m.characterId === actorId).lastIndexOf(true);
  // In a match, losing a move costs nobody their turn.
  const swayed = !inFight || fight?.intent?.aim === "spar" ? [] : then.messages.slice(mineLast + 1).flatMap((m) => {
    const events = m.swipes[m.activeSwipe]?.events ?? [];
    if (events.some((e) => e.type === "hp" && e.actorId === actorId && e.delta < 0)) return [];
    return events.flatMap((e) => (e.type === "contest" && e.won && e.targetId === actorId && e.label !== SNEAK && e.label !== SPOT ? [{ by: e.actorId, label: e.label }] : []));
  });
  // The same for as long as a charm lasts.
  for (const a of st.effects ?? []) if (a.effect.calm && a.by) swayed.push({ by: a.by, label: a.effect.name });
  const enemies = peace ? [] : others.filter((c) => !isOut(c, states[c.id], fight?.intent) && against(actorId, c.id));
  const foes = enemies.filter((c) => !swayed.some((s) => s.by === c.id));
  const caught = swayed.find((s) => enemies.some((c) => c.id === s.by));
  const friends = others.filter((c) => !against(actorId, c.id) && isMonsterCharacter(c) === beast && !states[c.id].conditions.some((x) => /^dead$/i.test(x)));
  const mine = health(me);
  const part = mine?.part ?? 1;
  const fighting = inFight || blows.some((b) => b.from === actorId || b.to === actorId || foes.some((f) => f.id === b.from || f.id === b.to));

  /** What they can pay for, and what share of the bar it takes. */
  const price = (s: Spell): number | null => {
    if (blockedBy(s, me, st) || (fight && isSlow(s, rulesFor(me)))) return null;
    // The last use before a rest is worth keeping; a creature has them back after the fight.
    const left = usesLeft(s, st);
    return Math.max(left && !beast ? 0.5 / left : 0, ...costsOf(s).map(({ key, cost }) => cost / Math.max(1, st.resources[key] ?? 0)));
  };
  const canHold = (i: Item) => !slotsOf(me).some((s) => s.fits === "hand") || !!placeFor(me, st, i);
  const out: Option[] = [];

  // --- What the fight is for ------------------------------------------------
  const aim = fight?.intent?.aim;
  const you = characters[chat.playerCharacterId ?? ""];
  const yours = you && you.id !== actorId ? states[you.id] : undefined;
  const mark = sides && isIn(sides.foes, actorId) && you && yours && isIn(sides.party, you.id) && !swayed.some((s) => s.by === you.id) ? you : undefined;
  if (mark && yours && aim === "seize") {
    if (isDown(mark, yours) || isCaught(yours, roundsOf(then))) {
      const haul: Option = { kind: "hinder", label: `Lead ${mark.name} away`, score: 100, why: `they have ${mark.name} fast`, action: { kind: "haul", actor: me.id, target: mark.id } };
      if (!all) return [haul];
      out.push(haul);
    } else if (!isHeld(yours)) out.push({ kind: "hinder", label: `Grab hold of ${mark.name}`, score: 95, why: "they want them alive", action: { kind: "grab", actor: me.id, target: mark.id } });
  }
  if (sides && isIn(sides.foes, actorId) && aim === "steal") {
    const thefts = theftsIn(then, characters, fight!.from);
    if (thefts.length && !st.conditions.some((x) => HELD.test(x))) {
      const away: Option = { kind: "flee", label: WITH_LOOT, score: 100, why: "they have what they came for", action: { kind: "leave", who: me.id } };
      if (!all) return [away];
      out.push(away);
    }
    const loot = mark && yours && lootOf(yours, fight?.intent?.detail);
    if (mark && loot && !thefts.length) out.push({ kind: "hinder", label: `Snatch ${mark.name}'s ${lootName(loot)}`, score: 95, why: "it's what they came for", action: { kind: "snatch", actor: me.id, target: mark.id, what: fight?.intent?.detail } });
  }
  // Nobody has struck yet, but they might: a grudge, an arrest, a robbery. Never someone who travels with you.
  if (!inFight && !peace && !beast && you && yours && !isDown(you, yours) && !chat.participants.some((p) => p.characterId === actorId && p.status === "group")) {
    // Cowed or charmed by you just now: they don't dare.
    const cowed = (st.effects ?? []).some((a) => a.effect.calm && a.by === you.id) || then.messages.slice(mineLast + 1).some((m) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "contest" && e.won && e.actorId === you.id && e.targetId === actorId));
    const calm = !blows.length && !cowed && calmSince(then) > QUIET;
    const like = scoreOf(states, me.id, you.id);
    const start = (o: Option) => out.push(o);
    if (isGuard(me) && isWanted(ctx, you.id, upto)) start({ kind: "hinder", label: `Arrest ${you.name}`, score: 60, why: `${you.name} attacked someone here`, aim: "seize", action: { kind: "grab", actor: me.id, target: you.id } });
    const loot = calm && isThief(me) && like < 21 ? lootOf(yours) : null;
    if (loot) start({ kind: "hinder", label: `Rob ${you.name} of their ${lootName(loot)}`, score: 24 + bold * 10, aim: "steal", action: { kind: "snatch", actor: me.id, target: you.id } });
    if (calm && like > -55 && (like <= -20 || (bold > 0 && like <= -12))) start({ kind: "attack", label: `Throw a punch at ${you.name}`, score: 15 - like / 2 + bold * 15, why: `they can't stand ${you.name}`, aim: "brawl", action: { kind: "use_item", actor: me.id, item: BARE_HANDS, target: you.id } });
    const blade = calm && like <= -55 && st.inventory.find((i) => i.kind === "weapon" && i.dice && i.quantity > 0);
    if (blade) start({ kind: "attack", label: `Go for ${you.name} with ${blade.name}, to kill`, score: -like / 2 + bold * 15, why: `they hate ${you.name}`, aim: "kill", action: { kind: "use_item", actor: me.id, item: blade.name, target: you.id } });
  }

  // --- Attacks -------------------------------------------------------------
  if (foes.length) {
    const means: { name: string; dice: number; cost: number; /** It came with it to use it. */ armed?: boolean; use: (target: ID) => Action }[] = [];
    // In a brawl it's fists, for everyone.
    const fists = canYield(fight?.intent);
    // A match or a brawl has moves of its own; in a match there's nothing else.
    const free = beast ? [] : freeMoves(fight?.intent, (isIn(sides?.foes, actorId) && fight?.theirs) || fight?.moves);
    // Not the same one every turn.
    const did = then.messages.filter((m) => m.characterId === actorId).pop();
    const last = did?.swipes[did.activeSwipe]?.plan?.label;
    for (const f of foes.slice(0, 2)) for (const m of free) {
      const label = `${m.name}: ${f.name}`;
      out.push({ kind: "attack", label, score: 52 + abilityMod(me.stats.abilities[m.ability] ?? 10) * 3 - (label === last ? 20 : 0), why: m.about, action: freeAction(me.id, f.id, m) });
    }
    for (const s of fists ? [] : me.spells.map(asMeant)) {
      const cost = price(s);
      if (s.effect === "damage" && s.dice && cost !== null) means.push({ name: s.name, dice: averageDice(s.dice), cost, use: (target) => ({ kind: "cast", actor: me.id, spell: s.name, target }) });
    }
    for (const i of fists ? [] : st.inventory) if (i.kind === "weapon" && i.dice && i.quantity > 0 && canHold(i)) means.push({ name: i.name, dice: averageDice(heft(me, i, i.dice)) + rankBonus(i.dice, wield(me, st, i, undefined).rank), armed: i.fitted !== undefined && !i.out, cost: 0, use: (target) => ({ kind: "use_item", actor: me.id, item: i.name, target }) });
    // A better weapon lying about: whoever has hands and none of their own picks it up, and strikes with it next time.
    const ground = !fists && fighting && aim !== "spar" && !timid && !st.inventory.some((i) => i.kind === "weapon") ? groundOf(chat.currentLocationId) : undefined;
    const lying = ground && slotsOf(me).some((s) => s.fits === "hand") ? (deriveThings(then, undefined).holds[ground]?.items ?? []).filter((w) => w.kind === "weapon" && w.dice && placeFor(me, st, { ...w, id: w.name })) : [];
    const arm = lying.sort((a, b) => averageDice(b.dice!) - averageDice(a.dice!))[0];
    if (arm && averageDice(arm.dice!) > Math.max(0, ...means.map((m) => m.dice)) + 1) out.push({ kind: "hinder", label: `Pick up the ${arm.name}`, score: 62 + bold * 8, why: "it is a better weapon than any they have", action: { kind: "swap", actor: me.id, hold: ground!, take: [{ name: arm.name, quantity: 1 }] } });
    // Nothing that wounds: fists will have to do.
    if (!means.length && inFight && !(free.length && aim === "spar")) means.push({ name: BARE_HANDS, dice: fists ? 2.5 : 1.5, cost: 0, use: (target) => ({ kind: "use_item", actor: me.id, item: BARE_HANDS, target }) });
    const most = Math.max(1, ...means.map((m) => m.dice));
    const struckMe = blows.filter((b) => b.to === actorId).pop()?.from;
    // Whoever came to seize or rob you goes about that first.
    const busy = out.some((o) => o.action?.kind === "grab" || o.action?.kind === "snatch");
    const open = foes.filter((f) => all || !busy || f.id !== mark?.id);
    const ways = hard ? inMind(means, hard) : means;
    const strikes = (hard ? inSight(open, (id) => states[id].resources[HP] ?? Infinity, own.some((e) => e.preys) ? { ...hard, tactics: 1 } : hard) : open).flatMap((f) =>
      ways.map((m) => {
        const h = health(f);
        const finish = !!h && m.dice >= h.now;
        const like = beast ? 0 : scoreOf(states, me.id, f.id);
        const score =
          (timid ? 5 : beast ? 55 : fighting ? 50 : 30) +
          bold * 15 +
          (m.dice / most) * 12 -
          // Not the best they have on something one blow will finish.
          m.cost * (finish ? 25 : 12) +
          (finish ? 12 : 0) +
          (m.armed ? 8 : 0) +
          (f.id === struckMe ? 8 : 0) -
          (part < 0.3 ? 25 * (1 - bold) : 0) -
          // Whom they want alive, or only robbed, they'd rather not cut down.
          (f.id === mark?.id && (aim === "seize" || aim === "steal") ? 30 : 0) -
          Math.max(0, like) / 2;
        const why = [h && hurtWord(h), f.id === struckMe && "just struck at them", m.cost > 0.5 && "takes most of what they have left"].filter(Boolean).join(", ");
        return { target: f.id, name: m.name, option: { kind: "attack", label: `Attack ${f.name} with ${m.name}`, score, why: why ? `${f.name} is ${why}` : undefined, action: m.use(f.id) } satisfies Option };
      }),
    );
    strikes.sort((a, b) => b.option.score - a.option.score);
    // The best way at each of two foes, and a second way at the first.
    const best = strikes.filter((x, i) => strikes.findIndex((y) => y.target === x.target) === i).slice(0, 2);
    const second = best[0] && strikes.find((x) => x.target === best[0].target && x.name !== best[0].name);
    out.push(...(all ? strikes : [...best, ...(second ? [second] : [])]).map((x) => x.option));

    // Something that hampers a foe instead: they get to resist it.
    const hampers = me.spells.map(asMeant).filter((s) => s.effect !== "damage" && s.effect !== "healing" && resistOf(s, rulesFor(me)) && price(s) !== null);
    const strongest = [...foes].filter((f) => all || !busy || f.id !== mark?.id || foes.length === 1).sort((a, b) => (health(b)?.now ?? 0) - (health(a)?.now ?? 0))[0];
    for (const s of hampers.slice(0, 2)) {
      out.push({
        kind: "hinder",
        label: `Use ${s.name} on ${strongest.name}`,
        score: (fighting ? 45 : 32) - (price(s) ?? 0) * 12 + (part < 0.4 ? 8 : 0) - bold * 5,
        why: s.description.split(/(?<=[.!?])\s/)[0]?.slice(0, 120) || undefined,
        action: { kind: "cast", actor: me.id, spell: s.name, target: strongest.id },
      });
    }
  }

  // --- Healing: themselves first, then the others on their side --------------
  const cures: { name: string; potion: boolean; cost: number; use: (target: ID) => Action; on: (c: Character) => boolean }[] = [];
  for (const i of st.inventory as Item[])
    if (i.kind === "consumable" && i.quantity > 0 && i.veiled !== "all") cures.push({ name: i.name, potion: true, cost: 0, use: (target) => ({ kind: "use_item", actor: me.id, item: i.name, target }), on: (c) => healsHp(i, c) });
  for (const s of me.spells.map(asMeant)) {
    const cost = price(s);
    if (s.effect === "healing" && s.dice && cost !== null) cures.push({ name: s.name, potion: false, cost, use: (target) => ({ kind: "cast", actor: me.id, spell: s.name, target }), on: (c) => !!resourceDef(c, HP) });
  }
  let canMend = false;
  for (const c of [me, ...friends]) {
    const h = health(c);
    if (!h || h.part >= 0.6) continue;
    const self = c.id === me.id;
    // An action that comes back beats a potion that doesn't, unless it's urgent.
    const cure = cures.filter((x) => x.on(c)).sort((a, b) => Number(a.potion) - Number(b.potion) || a.cost - b.cost)[0];
    if (!cure) continue;
    if (self) canMend = true;
    const need = 1 - h.part;
    const like = scoreOf(states, me.id, c.id);
    const close = c.id === chat.playerCharacterId || chat.participants.some((p) => p.characterId === c.id && p.status === "group");
    out.push({
      kind: "heal",
      label: cure.potion ? (self ? `Drink ${cure.name}` : `Give ${c.name} ${cure.name}`) : self ? `Use ${cure.name} on themselves` : `Use ${cure.name} on ${c.name}`,
      score: self ? 25 + need * 70 - Math.max(0, bold) * 10 : 15 + need * 65 + caring * 15 + like / 5 + (close ? 5 : -10),
      why: `${self ? "they are" : `${c.name} is`} ${hurtWord(h)}`,
      action: cure.use(c.id),
    });
  }

  // --- Calling for help, or getting away -------------------------------------
  if (foes.length) {
    const able = friends.filter((c) => !isDown(c, states[c.id]) && !states[c.id].conditions.some((x) => HELD.test(x) || HELPLESS.test(x)));
    const danger = part < 0.4 ? (0.4 - part) * 100 : 0;
    const held = st.conditions.some((x) => HELD.test(x));
    if (speaks && able.length && (danger || held)) {
      const ally = [...able].sort((a, b) => scoreOf(states, me.id, b.id) - scoreOf(states, me.id, a.id))[0];
      out.push({ kind: "call", label: `Call to ${ally.name} for help`, score: 40 + danger - bold * 15 - (canMend ? 25 : 0), why: held ? "they can't get free alone" : mine && `they are ${hurtWord(mine)}` });
    }
    const leader = chat.participants.find((p) => p.characterId === actorId)?.status === "group";
    if (!held && actorId !== chat.playerCharacterId) {
      const outnumbered = Math.max(0, foes.length - able.length - 1);
      const score =
        (timid ? 60 : 5) +
        danger * 1.4 +
        (danger && !canMend ? 10 : 0) +
        (danger && !able.length ? 12 : 0) +
        outnumbered * 4 +
        (fearless ? -999 : hard && !timid ? fleeLean(hard) : 0) -
        bold * 25 -
        (leader ? 15 + Math.max(0, scoreOf(states, me.id, chat.playerCharacterId ?? "")) / 5 : 0);
      out.push({ kind: "flee", label: "Flee the scene", score, why: [mine && part < 0.4 && `they are ${hurtWord(mine)}`, !able.length && "no one is left to help"].filter(Boolean).join(", ") || undefined, action: { kind: "leave", who: me.id } });
    }
  }

  // --- Asking for an end to it ----------------------------------------------
  if (sides && !fearless && aim !== "spar" && isIn(sides.foes, actorId) && you && fight!.offer === undefined && (fight!.begged === undefined || fight!.turns - fight!.begged > 2)) {
    const lean = truceLean({ part: sideHealth(sides.foes, states), threat: chat.monsters?.find((m) => m.id === actorId)?.sheet.threat, like: scoreOf(states, me.id, you.id), aim, bold, foes: foes.length, friends: friends.filter((c) => isIn(sides.foes, c.id) && !isOut(c, states[c.id], fight?.intent)).length + 1 });
    if (lean >= 45) out.push({ kind: "truce", label: "Offer a truce", score: lean, why: part < 0.5 && mine ? `they are ${hurtWord(mine)}` : "it has gone far enough for them" });
  }

  // Nobody else to turn on: the turn goes by.
  if (caught && !foes.length && !all) return [{ kind: "talk", label: `Hesitate (${caught.label})`, score: 100, why: `${characters[caught.by].name}'s ${caught.label} still has hold of them` }];

  const pick = out
    .map((o) => ({ ...o, score: Math.round(Math.max(0, Math.min(100, o.score))) }))
    .filter((o) => all || o.score >= WEAK)
    // Nobody runs from a friendly match, or calls for help in one.
    .filter((o) => !(aim === "spar" && isIn(sides?.foes, actorId) && (o.kind === "flee" || o.kind === "call")))
    .sort((a, b) => b.score - a.score)
    .slice(0, all ? 12 : MOST);
  if (!pick.length) return null;
  // In a fight a turn is for doing something: your companions and your foes don't stand and watch.
  // (Bystanders may, and so may anyone you steer that way.)
  const committed = isIn(sides?.foes, actorId) || chat.participants.some((p) => p.characterId === actorId && p.status === "group");
  if (inFight && !all && committed && !timid && !fight?.unscored && pick.some((o) => o.kind === "attack" || o.kind === "hinder" || o.kind === "heal")) return pick;
  const talk: Option = speaks
    ? { kind: "talk", label: "Talk or react, nothing more", score: fighting ? 25 : 45 }
    : { kind: "talk", label: "Hold back, watchful", score: fighting ? 16 : 30 };
  return [...pick, talk];
}

/**
 * How far someone leans toward ending the fight, 0 to 100, from how it goes
 * for them, who they are and what they came for. Near the ends it's settled;
 * in between, what was said decides.
 */
export function truceLean(a: { /** Health of their side, 0 to 1. */ part: number; /** Creatures only: the greater the threat, the less it gives way. */ threat?: Threat; like: number; aim?: Aim; bold: number; foes: number; friends: number }): number {
  // Nobody is held to a game.
  if (a.aim === "spar") return 100;
  const why = { kill: -20, seize: -25, steal: -15, brawl: 20 };
  // A beaten side wants out: below half its health, more and more.
  const n = 40 + (0.65 - a.part) * 70 + Math.max(0, 0.5 - a.part) * 60 - (a.threat ? THREATS.findIndex((t) => t.key === a.threat) * 7 : 0) - a.bold * 15 + a.like / 4 + why[a.aim ?? "kill"] + Math.max(-10, Math.min(15, (a.foes - a.friends) * 6));
  return Math.round(Math.max(0, Math.min(100, n)));
}
/** How a whole side fares, 0 to 1: the average health of everyone on it, the fallen counted in. */
export function sideHealth(side: Character[], states: States): number {
  const parts = side.flatMap((c) => {
    const def = states[c.id] && resourceDef(c, HP);
    return def ? [Math.max(0, states[c.id].resources[HP] ?? barMax(def, states[c.id])) / Math.max(1, barMax(def, states[c.id]))] : [];
  });
  return parts.length ? parts.reduce((n, x) => n + x, 0) / parts.length : 1;
}
/** The Intelligence check to so much as consider a truce: people nearly always see the point, creatures often don't. */
export const TRUCE_CHECK = "Consider a truce";
export const truceDc = (c: Character) => (isMonsterCharacter(c) ? 10 : 5);

/** Leaning at least this far, they agree whatever is said; this little, they don't. */
export const SURE_YES = 80;
export const SURE_NO = 12;

/** How long after a fight nobody starts another, in messages. */
const QUIET = 8;
/** How many messages ago the last fight ended. */
function calmSince(chat: Chat): number {
  const ended = chat.messages.map((m) => !!m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "combat" && e.change === "end"));
  const at = ended.lastIndexOf(true);
  return at < 0 ? Infinity : chat.messages.length - 1 - at;
}
/** They struck first at a person here lately, for anyone to see, and haven't been taken for it. */
function isWanted({ chat, characters }: Actors, id: ID, upto: number): boolean {
  const paid = chat.messages.slice(0, upto).map((m) => !!m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "combat" && e.change === "end" && e.intent?.aim === "seize")).lastIndexOf(true);
  const blows = recentBlows({ chat, characters }, upto, Math.max(paid + 1, upto - 20));
  return blows.some((b, i) => b.from === id && !isMonsterCharacter(characters[b.to]) && !blows.slice(0, i).some((x) => x.from === b.to && x.to === id));
}

/** For creatures that act on instinct: one of the options, the stronger the likelier. */
export function byInstinct(options: Option[], random = Math.random): Option {
  const weight = (o: Option) => Math.max(1, o.score - WEAK + 1) ** 2;
  let left = random() * options.reduce((n, o) => n + weight(o), 0);
  for (const o of options) if ((left -= weight(o)) <= 0) return o;
  return options[0];
}
