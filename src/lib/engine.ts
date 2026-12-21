/**
 * Chat engine: turn-taking, streaming generation, DM resolution and message operations.
 * UI components call these; they read/write state through the store.
 */
import { useStore } from "../store";
import type { Chat, GameEvent, ID, Message, MessageRole, TurnMode } from "../types";
import { newId } from "./defaults";
import { streamChat } from "./llm";
import { buildPrompt, cleanReply, crowdLabel, playerOf, replyLength, type Speaker } from "./prompt";
import { deriveStates, findParticipant, isDown, resolveActions, type Action } from "./mechanics";
import { decideResponders, detectActions, detectPeople, extractMemories, type Candidate } from "./dm";
import { MEMORY_EVERY, newMemory, rememberers } from "./memory";
import { assignPortraits } from "./library";
import { applySceneEvents, buildChat, crowdHere, isPresent, placeOf, PROMOTE_AT, type NewStory } from "./scene";
import { generateCharacter } from "./generate";
import { roll, isDiceExpression } from "./dice";
import { PLAYER } from "./relations";
import { ABILITY_NAMES, ALIASES, findAbility, findByName, splitTarget, targetsFor } from "./commands";
import { itemsForWorld } from "./items";
import { monstersForWorld, newInstances, withMonsters } from "./monsters";

/** The item catalog a world uses. */
const catalogFor = (worldId?: ID) => itemsForWorld(Object.values(useStore.getState().items), worldId);
/** The monsters a world uses. */
const bestiaryFor = (worldId?: ID) => monstersForWorld(Object.values(useStore.getState().monsters), worldId);

type SpeakerRef = { kind: "character"; id: ID } | { kind: "narrator" } | { kind: "crowd"; id: ID };

const state = () => useStore.getState();
const isBusy = () => state().generating !== null;

/** Set by Stop so a group round doesn't continue to the next character. */
let stopRequested = false;

function update(chatId: ID, fn: (chat: Chat) => Chat) {
  state().updateChat(chatId, fn);
}

function patchMessage(chatId: ID, messageId: ID, fn: (m: Message) => Message) {
  update(chatId, (c) => ({ ...c, messages: c.messages.map((m) => (m.id === messageId ? fn(m) : m)) }));
}

function patchSwipe(chatId: ID, messageId: ID, swipeIndex: number, patch: { content?: string; events?: GameEvent[] }) {
  patchMessage(chatId, messageId, (m) => ({
    ...m,
    swipes: m.swipes.map((s, i) => (i === swipeIndex ? { ...s, ...patch } : s)),
  }));
}

function appendMessage(chatId: ID, role: MessageRole, content: string, extra: Partial<Message> = {}, events?: GameEvent[]): Message {
  const now = Date.now();
  const message: Message = {
    id: newId(),
    role,
    swipes: [{ content, createdAt: now, events }],
    activeSwipe: 0,
    createdAt: now,
    ...extra,
  };
  update(chatId, (c) => ({ ...c, messages: [...c.messages, message] }));
  if (events) applyMoves(chatId, events);
  return message;
}

/**
 * Location, scene and crowd changes are stored on the chat directly (not
 * replayed like HP), so apply them when they happen.
 */
function applyMoves(chatId: ID, events: GameEvent[]) {
  if (!events.some((e) => e.type === "move" || e.type === "scene" || e.type === "crowd" || e.type === "monster")) return;
  update(chatId, (c) => assignPortraits(applySceneEvents(c, events, state().characters), Object.values(state().library)));
  queuePromotions(chatId);
}

function reportError(err: unknown, what: string) {
  console.error(err);
  const msg = err instanceof Error ? err.message.replace(/\.?$/, ".") : `${what} failed.`;
  state().setError(`${msg} Is LM Studio's server running with a model loaded?`);
}

/** A chat with everything needed to run it. `characters` includes the chat's monsters. */
function context(chatId: ID) {
  const { chats, characters, worlds, settings } = state();
  const chat = chats[chatId];
  return { chat, characters: withMonsters(chat, characters), settings, world: chat?.worldId ? worlds[chat.worldId] : undefined };
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

/**
 * Streams a reply into swipe `swipeIndex` of `messageId`, then lets the DM
 * resolve any mechanics in it. History is every message before `messageId`.
 */
async function streamInto(chatId: ID, messageId: ID, swipeIndex: number, ref: SpeakerRef, direction?: string) {
  const { chat, characters, world, settings } = context(chatId);
  if (!chat) return;
  const member = ref.kind === "crowd" ? chat.crowd?.find((m) => m.id === ref.id) : undefined;
  const speaker: Speaker | null =
    ref.kind === "narrator"
      ? { kind: "narrator" }
      : ref.kind === "crowd"
        ? member
          ? { kind: "crowd", member }
          : null
        : characters[ref.id]
          ? { kind: "character", character: characters[ref.id] }
          : null;
  if (!speaker) return;
  const name = speaker.kind === "character" ? speaker.character.name : speaker.kind === "crowd" ? crowdLabel(speaker.member.name) : "Narrator";

  const idx = chat.messages.findIndex((m) => m.id === messageId);
  const history = chat.messages.slice(0, idx);
  const states = deriveStates(chat, characters, idx);
  const { messages, stop } = buildPrompt({ chat, history, speaker, characters, world, settings, states, direction, items: catalogFor(world?.id) });

  const abort = new AbortController();
  state().setGenerating({ chatId, messageId, abort, phase: "writing" });
  state().setError(null);

  let text = "";
  let ok = false;
  try {
    await streamChat({
      profile: { ...settings.chatModel, maxTokens: replyLength(settings, speaker).maxTokens },
      messages,
      stop,
      signal: abort.signal,
      onToken: (t) => {
        text += t;
        patchSwipe(chatId, messageId, swipeIndex, { content: cleanReply(text, name) });
      },
    });
    const final = cleanReply(text, name).trim();
    if (final) {
      patchSwipe(chatId, messageId, swipeIndex, { content: final });
      ok = !abort.signal.aborted;
    } else if (!abort.signal.aborted) {
      throw new Error("The model returned an empty reply.");
    }
  } catch (err) {
    reportError(err, "Generation");
  }

  // Drop a swipe that never received any text, so failures don't leave blank bubbles.
  const m = state().chats[chatId]?.messages.find((x) => x.id === messageId);
  if (m && !m.swipes[swipeIndex]?.content.trim()) {
    state().setGenerating(null);
    if (m.swipes.length <= 1) deleteMessage(chatId, messageId);
    else
      patchMessage(chatId, messageId, (msg) => {
        const swipes = msg.swipes.filter((_, i) => i !== swipeIndex);
        return { ...msg, swipes, activeSwipe: Math.min(msg.activeSwipe, swipes.length - 1) };
      });
    return;
  }

  if (ok && settings.dmResolveActions) {
    state().setGenerating({ chatId, messageId, abort, phase: "dm" });
    await resolveMessage(chatId, messageId, swipeIndex, abort.signal);
  }
  state().setGenerating(null);
}

/** Asks the DM what mechanically happened in a message and attaches the resolved events. */
async function resolveMessage(chatId: ID, messageId: ID, swipeIndex: number, signal: AbortSignal) {
  const { chat, characters, world, settings } = context(chatId);
  if (!chat || chat.participants.length === 0) return;
  const idx = chat.messages.findIndex((m) => m.id === messageId);
  if (idx < 0) return;
  try {
    const states = deriveStates(chat, characters, idx);
    const dmCtx = { chat, characters, world, settings, bestiary: bestiaryFor(world?.id) };
    // Mechanics first, then who is here (LM Studio runs one request at a time anyway).
    const mechanics = await detectActions(dmCtx, idx, states, signal);
    const people = signal.aborted ? [] : await detectPeople(dmCtx, idx, signal).catch((err) => (console.warn("People pass failed", err), []));
    const actions = [...mechanics, ...people];
    if (actions.length === 0 || signal.aborted) return;
    // Characters use their own spells and items on their own turns only.
    const msg = chat.messages[idx];
    const speakerId = (msg.role === "character" || msg.role === "user") && msg.characterId ? msg.characterId : msg.role === "system" ? undefined : null;
    // Drop pickups that just happened in the previous few messages (the DM re-reading context).
    const recentGains = new Set(
      chat.messages
        .slice(Math.max(0, idx - 3), idx)
        .flatMap((m) => m.swipes[m.activeSwipe]?.events ?? [])
        .flatMap((e) => (e.type === "item" && e.delta > 0 ? [`${e.actorId}|${e.itemName.toLowerCase()}`] : [])),
    );
    // Drop a feeling change the DM already recorded for this pair in the last few messages (it re-reads them).
    const recentFeelings = chat.messages
      .slice(Math.max(0, idx - 4), idx)
      .flatMap((m) => m.swipes[m.activeSwipe]?.events ?? [])
      .flatMap((e) => (e.type === "relation" ? [`${e.actorId}|${e.targetId}|${Math.sign(e.delta)}`] : []));
    // Drop a blow that was already counted a moment ago: same person, same cause (the DM re-reading context).
    const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{4,}/g) ?? []);
    const recentHurts = chat.messages
      .slice(Math.max(0, idx - 3), idx)
      .flatMap((m) => m.swipes[m.activeSwipe]?.events ?? [])
      .flatMap((e) => (e.type === "hp" && e.delta < 0 ? [{ id: e.actorId, words: words(e.reason) }] : []));
    const fresh = actions.filter((a) => {
      if (a.kind === "damage") {
        const id = findParticipant({ chat, characters }, a.target)?.id;
        const w = words(a.reason);
        return !recentHurts.some((h) => h.id === id && [...w].some((x) => h.words.has(x)));
      }
      if (a.kind === "relationship") {
        const from = findParticipant({ chat, characters }, a.actor)?.id;
        const to = a.target === PLAYER ? PLAYER : findParticipant({ chat, characters }, a.target)?.id;
        return !recentFeelings.includes(`${from}|${to}|${Math.sign(a.amount)}`);
      }
      if (a.kind !== "gain_item") return true;
      const c = findParticipant({ chat, characters }, a.actor);
      return !c || ![...recentGains].some((k) => k.startsWith(`${c.id}|`) && (k.endsWith(a.item.toLowerCase()) || a.item.toLowerCase().includes(k.split("|")[1])));
    });
    const events = resolveActions(fresh, { chat, characters, world, states: structuredClone(states), catalog: catalogFor(world?.id), bestiary: bestiaryFor(world?.id) }, { ignoreOutsiders: true, speakerId });
    if (events.length) {
      patchSwipe(chatId, messageId, swipeIndex, { events });
      applyMoves(chatId, events);
    }
  } catch (err) {
    if (!signal.aborted) console.warn("DM resolution failed", err);
  }
}

async function newTurn(chatId: ID, ref: SpeakerRef, instruction?: string) {
  const crowdName = ref.kind === "crowd" ? state().chats[chatId]?.crowd?.find((m) => m.id === ref.id)?.name : undefined;
  if (ref.kind === "crowd" && !crowdName) return;
  const message = appendMessage(
    chatId,
    ref.kind === "narrator" ? "narrator" : "character",
    "",
    ref.kind === "narrator" ? { instruction } : ref.kind === "crowd" ? { crowdId: ref.id, speakerName: crowdName } : { characterId: ref.id },
  );
  await streamInto(chatId, message.id, 0, ref, instruction);
}

const charRef = (id: ID): SpeakerRef => ({ kind: "character", id });
const keyToRef = (key: string): SpeakerRef => (key.startsWith("crowd:") ? { kind: "crowd", id: key.slice(6) } : charRef(key));
const crowdCandidates = (chat: Chat): Candidate[] =>
  crowdHere(chat).map((m) => ({ key: `crowd:${m.id}`, name: crowdLabel(m.name), about: `background figure${m.details.length ? `: ${m.details.join("; ")}` : ""}` }));

/** A crowd member is named in the text ("the bard", "Madam Grey"). */
const namedIn = (text: string, name: string) => {
  const n = name.toLowerCase().replace(/^(the|a|an)\s+/, "");
  return n.length > 2 && text.includes(n);
};

/** DM decision with the "thinking" indicator; null if it failed. */
async function dmDecide(chatId: ID, candidates: Candidate[], followUp = false): Promise<string[] | null> {
  const { chat, characters, world, settings } = context(chatId);
  const abort = new AbortController();
  state().setGenerating({ chatId, messageId: "", abort, phase: "dm" });
  try {
    return await decideResponders({ chat, characters, world, settings }, candidates, abort.signal, followUp);
  } catch (err) {
    console.warn("DM turn decision failed; falling back to name mentions", err);
    return null;
  } finally {
    state().setGenerating(null);
  }
}

/** Who replies after the player speaks: characters present, and background figures when addressed. */
async function pickResponders(chatId: ID): Promise<SpeakerRef[]> {
  const { chat, characters, settings } = context(chatId);
  if (!chat) return [];
  // Only those present take turns, and never the character the player plays.
  // The unconscious and the dead don't answer.
  const states = deriveStates(chat, characters);
  const npcs = chat.participants.filter(
    (p) => isPresent(p) && p.characterId !== chat.playerCharacterId && !(characters[p.characterId] && states[p.characterId] && isDown(characters[p.characterId], states[p.characterId])),
  );
  // Monsters act after everyone else.
  const always = [...npcs.filter((p) => p.turnMode === "always" && !p.monster), ...npcs.filter((p) => p.turnMode === "always" && p.monster)].map((p) => charRef(p.characterId));
  const contextual = npcs.filter((p) => p.turnMode === "contextual").map((p) => p.characterId);
  const crowd = crowdCandidates(chat);
  if (contextual.length === 0 && crowd.length === 0) return always;

  // Alone in the scene with the player: a contextual character always answers.
  if (npcs.length === 1 && contextual.length === 1 && crowd.length === 0) return contextual.map(charRef);

  const last = chat.messages[chat.messages.length - 1];
  const text = (last?.swipes[last.activeSwipe]?.content ?? "").toLowerCase();
  // A background figure the player names or addresses answers first, before anyone set to Always.
  const addressed = crowdHere(chat).filter((m) => namedIn(text, m.name)).map((m): SpeakerRef => ({ kind: "crowd", id: m.id }));
  const sameRef = (a: SpeakerRef, b: SpeakerRef) => a.kind === b.kind && "id" in a && "id" in b && a.id === b.id;
  const order = (refs: SpeakerRef[]) => {
    const crowdFirst = [...addressed, ...refs.filter((r) => r.kind === "crowd")];
    const monster = new Set(npcs.filter((p) => p.monster).map((p) => p.characterId));
    const rest = [...always, ...refs.filter((r) => r.kind === "character")];
    const all = [...crowdFirst, ...rest].filter((r, i, list) => list.findIndex((x) => sameRef(x, r)) === i);
    return [...all.filter((r) => !("id" in r) || !monster.has(r.id)), ...all.filter((r) => "id" in r && monster.has(r.id))];
  };

  if (settings.dmDecideTurns) {
    const candidates: Candidate[] = [
      ...contextual.map((id) => ({ key: id, name: characters[id]?.name ?? "", about: characters[id]?.personality ?? "" })).filter((c) => c.name),
      ...crowd,
    ];
    const chosen = await dmDecide(chatId, candidates);
    if (chosen) return order(chosen.map(keyToRef));
  }

  // Heuristic: contextual characters reply when named in the last message.
  const named = contextual.filter((id) => {
    const first = characters[id]?.name.split(/\s+/)[0]?.toLowerCase();
    return !!first && text.includes(first);
  });
  return order(named.map(charRef));
}

/** After characters talk among themselves, a background figure may chime in (at most one). */
async function crowdReaction(chatId: ID): Promise<SpeakerRef | null> {
  const { chat, settings } = context(chatId);
  if (!chat || !settings.dmDecideTurns) return null;
  const crowd = crowdCandidates(chat);
  if (crowd.length === 0) return null;
  const chosen = await dmDecide(chatId, crowd, true);
  return chosen?.[0] ? keyToRef(chosen[0]) : null;
}

// ---------------------------------------------------------------------------
// Public actions
// ---------------------------------------------------------------------------


export async function sendMessage(chatId: ID, text: string) {
  if (isBusy() || !state().chats[chatId]) return;
  await exchange(chatId, text);
  void rememberSoon(chatId);
}

async function exchange(chatId: ID, text: string) {
  const trimmed = text.trim();
  stopRequested = false;

  // Slash commands
  const cmd = trimmed.match(/^\/(\w+)\s*([\s\S]*)$/);
  if (cmd) {
    const [, typed, rest] = cmd;
    const name = ALIASES[typed.toLowerCase()] ?? typed.toLowerCase();
    switch (name) {
      case "action":
      case "item":
      case "check":
        return characterCommand(chatId, name, rest);
      case "roll":
        return playerRoll(chatId, rest);
      case "narrate":
        return newTurn(chatId, { kind: "narrator" }, rest.trim() || undefined);
      case "describe":
        if (!rest.trim()) return state().setError("Usage: /describe <thing>");
        return newTurn(chatId, { kind: "narrator" }, `Describe ${rest.trim()} in vivid, sensory detail.`);
    }
  }

  if (trimmed) {
    const { chat, characters, settings } = context(chatId);
    const player = playerOf(chat, characters, settings);
    const message = appendMessage(chatId, "user", trimmed, player.character ? { characterId: player.character.id } : {});
    // Playing a party member: the DM resolves their spells, items and checks too.
    if (player.character && settings.dmResolveActions) {
      const abort = new AbortController();
      state().setGenerating({ chatId, messageId: message.id, abort, phase: "dm" });
      await resolveMessage(chatId, message.id, 0, abort.signal);
      state().setGenerating(null);
      if (stopRequested) return;
    }
  }

  const responders = await pickResponders(chatId);
  for (const ref of responders) {
    if (stopRequested) break;
    await newTurn(chatId, ref);
  }
  // Characters talked; someone in the background may react to what they said.
  if (!stopRequested && responders.some((r) => r.kind === "character") && !responders.some((r) => r.kind === "crowd")) {
    const ref = await crowdReaction(chatId);
    if (ref && !stopRequested) await newTurn(chatId, ref);
  }
}

/**
 * /action, /item and /check: what the party panel's buttons do, for the
 * character you play. Afterwards the party reacts as if you'd spoken.
 */
async function characterCommand(chatId: ID, name: "action" | "item" | "check", rest: string) {
  const { chat, characters, settings } = context(chatId);
  const c = playerOf(chat, characters, settings).character;
  if (!c) return state().setError("You aren't playing a character in this adventure. Pick one in the party panel.");
  const states = deriveStates(chat, characters);
  const st = states[c.id];
  const { what, who } = splitTarget(rest);
  const present = targetsFor(chat, characters);
  const target = who ? findByName(present, who) : c;
  if (who && !target) return state().setError(`No one called "${who}" is here.`);
  const on = target && target.id !== c.id ? ` on ${target.name}` : "";

  if (name === "check") {
    const ability = findAbility(what);
    if (!ability) return state().setError("Usage: /check <ability>, e.g. /check dex or /check wisdom");
    performAction(chatId, { kind: "check", actor: c.id, ability, label: `${ABILITY_NAMES[ability]} check` }, `${c.name} makes a ${ABILITY_NAMES[ability]} check.`);
  } else if (name === "action") {
    const spell = findByName(c.spells, what);
    if (!spell) return state().setError(what ? `${c.name} has no action called "${what}".` : "Usage: /action <action>. Type /action and a space to see the list.");
    performAction(chatId, { kind: "cast", actor: c.id, spell: spell.name, target: target!.id }, `${c.name} casts ${spell.name}${on}.`);
  } else {
    const item = findByName(st?.inventory ?? [], what);
    if (!item) return state().setError(what ? `${c.name} isn't carrying "${what}".` : "Usage: /item <item>. Type /item and a space to see the list.");
    if (item.kind === "armor") {
      performAction(chatId, { kind: "equip", actor: c.id, item: item.name, equipped: !item.equipped }, `${c.name} ${item.equipped ? "takes off" : "puts on"} the ${item.name}.`);
    } else {
      performAction(
        chatId,
        { kind: "use_item", actor: c.id, item: item.name, target: target!.id },
        item.kind === "weapon" ? `${c.name} attacks with the ${item.name}${on}.` : `${c.name} uses ${item.name}${on}.`,
      );
    }
  }
  // Let the scene answer, as after anything else you do.
  const responders = await pickResponders(chatId);
  for (const ref of responders) {
    if (stopRequested) break;
    await newTurn(chatId, ref);
  }
}

function playerRoll(chatId: ID, args: string) {
  const [expr, ...labelParts] = args.trim().split(/\s+/);
  if (!expr || !isDiceExpression(expr)) {
    state().setError(`"${expr ?? ""}" isn't a dice expression. Try /roll 1d20+3 or /roll 2d6.`);
    return;
  }
  const label = labelParts.join(" ") || "Roll";
  const { chat, characters, settings } = context(chatId);
  const player = playerOf(chat, characters, settings);
  const persona = player.name;
  const r = roll(expr);
  appendMessage(chatId, "system", `${persona} rolls ${label === "Roll" ? expr : `${label} (${expr})`}.`, {}, [
    { type: "roll", actorId: player.character?.id, label: player.character ? label : `${persona}: ${label}`, expression: r.expression, rolls: r.rolls, modifier: r.modifier, total: r.total },
  ]);
}

/** A mechanical action the player triggered from the UI (cast, use item, rest, check). */
export function performAction(chatId: ID, action: Action, description: string) {
  if (isBusy()) return;
  const { chat, characters, world } = context(chatId);
  if (!chat) return;
  const states = deriveStates(chat, characters);
  const events = resolveActions([action], { chat, characters, world, states, catalog: catalogFor(world?.id) });
  appendMessage(chatId, "system", description, {}, events);
}

/** Brings monsters from the bestiary into the scene (the Monsters section's "Add"). */
export function addMonsters(chatId: ID, monsterId: ID, count = 1) {
  if (isBusy()) return;
  const { chat } = context(chatId);
  const sheet = state().monsters[monsterId];
  if (!chat || !sheet) return;
  const instances = newInstances(chat, sheet, Math.max(1, Math.min(8, count)));
  const names = instances.map((i) => i.name);
  const text = names.length === 1 ? `${names[0]} appears.` : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} appear.`;
  appendMessage(chatId, "system", text, {}, instances.map((instance) => ({ type: "monster", change: "spawn", instance })));
}

/** A monster leaves the scene (fled, or cleared away once slain). */
export function dismissMonster(chatId: ID, id: ID) {
  update(chatId, (c) => ({ ...c, participants: c.participants.map((p) => (p.characterId === id && p.monster ? { ...p, status: "away" } : p)) }));
}

/** Manually prompt one character to take a turn (for "manual" characters, or anyone). */
export async function promptCharacter(chatId: ID, characterId: ID) {
  if (isBusy()) return;
  stopRequested = false;
  await newTurn(chatId, { kind: "character", id: characterId });
  void rememberSoon(chatId);
}

export async function narrate(chatId: ID, instruction?: string) {
  if (isBusy()) return;
  stopRequested = false;
  await newTurn(chatId, { kind: "narrator" }, instruction);
  void rememberSoon(chatId);
}

const remembering = new Set<ID>();
/**
 * Every few messages, has the DM write down what the characters present will
 * remember (see lib/memory.ts). Runs after an exchange, not between speakers.
 */
async function rememberSoon(chatId: ID) {
  const { chat, characters, world, settings } = context(chatId);
  if (!chat || remembering.has(chatId) || stopRequested) return;
  const mark = chat.memoriesUpto ? chat.messages.findIndex((m) => m.id === chat.memoriesUpto) + 1 : 0;
  const upto = chat.messages.length;
  if (upto - mark < MEMORY_EVERY) return;
  const from = Math.max(mark, upto - 2 * MEMORY_EVERY);
  const who = rememberers(chat, characters);
  remembering.add(chatId);
  try {
    const ids = new Set(who.map((c) => c.id));
    const existing = (chat.memories ?? [])
      .filter((m) => ids.has(m.characterId))
      .slice(-30)
      .map((m) => ({ name: characters[m.characterId]?.name ?? "", text: m.text }));
    const found = await extractMemories({ chat, characters, world, settings }, from, upto, who, existing);
    const lastId = chat.messages[upto - 1].id;
    const added = found.flatMap((f) => {
      const c = who.find((w) => w.name === f.name);
      return c ? [newMemory(c.id, f.text)] : [];
    });
    state().updateChat(chatId, (c) => ({ ...c, memoriesUpto: lastId, memories: [...(c.memories ?? []), ...added] }));
  } catch (err) {
    console.warn("Memory pass failed", err);
  } finally {
    remembering.delete(chatId);
  }
}

/** Adds a new swipe to a character or narrator message, optionally steered by a direction. */
export async function regenerate(chatId: ID, messageId: ID, direction?: string) {
  if (isBusy()) return;
  const msg = state().chats[chatId]?.messages.find((m) => m.id === messageId);
  if (!msg) return;
  let ref: SpeakerRef;
  let steer = direction?.trim() || undefined;
  if (msg.role === "character" && msg.characterId) ref = { kind: "character", id: msg.characterId };
  else if (msg.role === "character" && msg.crowdId) {
    // A figure who has since left can't be regenerated.
    if (!state().chats[chatId]?.crowd?.some((m) => m.id === msg.crowdId)) return state().setError(`${msg.speakerName ?? "They"} has left the scene.`);
    ref = { kind: "crowd", id: msg.crowdId };
  } else if (msg.role === "narrator") {
    ref = { kind: "narrator" };
    steer = [msg.instruction, steer].filter(Boolean).join(". Also: ") || undefined;
  } else return;

  const swipeIndex = msg.swipes.length;
  patchMessage(chatId, messageId, (m) => ({
    ...m,
    swipes: [...m.swipes, { content: "", createdAt: Date.now(), direction: direction?.trim() || undefined }],
    activeSwipe: swipeIndex,
  }));
  await streamInto(chatId, messageId, swipeIndex, ref, steer);
}

/** Moves between swipes. Swiping right past the last one on the latest message generates a new one. */
export function swipe(chatId: ID, messageId: ID, delta: 1 | -1) {
  if (isBusy()) return;
  const chat = state().chats[chatId];
  const msg = chat?.messages.find((m) => m.id === messageId);
  if (!chat || !msg) return;
  const next = msg.activeSwipe + delta;
  const isLast = chat.messages[chat.messages.length - 1]?.id === messageId;
  if (next >= msg.swipes.length) {
    if (isLast) void regenerate(chatId, messageId);
    return;
  }
  if (next < 0) return;
  patchMessage(chatId, messageId, (m) => ({ ...m, activeSwipe: next }));
}

export function editMessage(chatId: ID, messageId: ID, content: string) {
  patchMessage(chatId, messageId, (m) => ({
    ...m,
    swipes: m.swipes.map((s, i) => (i === m.activeSwipe ? { ...s, content } : s)),
  }));
}

/** Removes one game event from a message's active swipe (to undo a wrong DM call). */
export function removeEvent(chatId: ID, messageId: ID, eventIndex: number) {
  patchMessage(chatId, messageId, (m) => ({
    ...m,
    swipes: m.swipes.map((s, i) =>
      i === m.activeSwipe ? { ...s, events: (s.events ?? []).filter((_, j) => j !== eventIndex) } : s,
    ),
  }));
}

export function deleteMessage(chatId: ID, messageId: ID) {
  update(chatId, (c) => ({ ...c, messages: c.messages.filter((m) => m.id !== messageId) }));
}

/** Deletes this message and everything after it. */
export function deleteFrom(chatId: ID, messageId: ID) {
  update(chatId, (c) => {
    const idx = c.messages.findIndex((m) => m.id === messageId);
    return idx < 0 ? c : { ...c, messages: c.messages.slice(0, idx) };
  });
}

export function stopGeneration() {
  const g = state().generating;
  if (g) {
    stopRequested = true;
    g.abort.abort();
  }
}

/**
 * Switches which present character the player plays. The player is always in
 * the group; someone taken over from outside it goes back where they were
 * when the player switches away.
 */
export function setPlayerRole(chatId: ID, characterId: ID) {
  update(chatId, (c) => ({
    ...c,
    playerCharacterId: characterId,
    participants: c.participants.map((p) => {
      if (p.characterId === characterId) return p.status === "group" ? p : { ...p, status: "group", borrowedFrom: p.status };
      if (p.characterId === c.playerCharacterId && p.borrowedFrom) {
        const { borrowedFrom, ...rest } = p;
        return { ...rest, status: borrowedFrom };
      }
      return p;
    }),
  }));
}

/** Manual scene control from the panel; recorded as a game-log line so it shows in the story. */
function sceneChange(chatId: ID, text: string, events: GameEvent[]) {
  if (isBusy()) return;
  appendMessage(chatId, "system", text, {}, events);
}

export function bringIn(chatId: ID, characterId: ID) {
  const name = state().characters[characterId]?.name ?? "Someone";
  sceneChange(chatId, `${name} joins the scene.`, [{ type: "scene", change: "enter", characterId }]);
}
export function sendAway(chatId: ID, characterId: ID) {
  const name = state().characters[characterId]?.name ?? "Someone";
  sceneChange(chatId, `${name} leaves the scene.`, [{ type: "scene", change: "leave", characterId }]);
}
export function setInGroup(chatId: ID, characterId: ID, inGroup: boolean) {
  update(chatId, (c) => ({ ...c, participants: c.participants.map((p) => (p.characterId === characterId ? { ...p, borrowedFrom: undefined } : p)) }));
  const name = state().characters[characterId]?.name ?? "Someone";
  sceneChange(chatId, inGroup ? `${name} joins the group.` : `${name} parts from the group.`, [
    { type: "scene", change: inGroup ? "join" : "part", characterId },
  ]);
}
/**
 * Travel picked on the map: the group goes (others stay behind), then the
 * narrator describes the way there and the arrival.
 */
export async function travelTo(chatId: ID, locationId: ID) {
  const { chat, world } = context(chatId);
  const loc = placeOf(chat, world, locationId);
  if (!loc || locationId === chat.currentLocationId || isBusy()) return;
  const from = placeOf(chat, world, chat.currentLocationId);
  sceneChange(chatId, `The group travels to ${loc.name}.`, [{ type: "move", locationId, locationName: loc.name }]);
  await narrate(
    chatId,
    `The group has just travelled ${from ? `from ${from.name} ` : ""}to ${loc.name}. In a few sentences, describe the way there and the arrival: ` +
      `what they see, hear and smell, and who is around. Then stop at a moment that invites the player to act.`,
  );
}

/** Adds a place discovered in play to the world map, so other chats and characters can use it. */
export function keepPlace(chatId: ID, placeId: ID) {
  const { chat, world } = context(chatId);
  const place = chat?.places?.find((l) => l.id === placeId);
  if (!chat || !world || !place) return;
  state().saveWorld({ ...world, locations: [...world.locations, place], updatedAt: Date.now() });
  update(chatId, (c) => ({ ...c, places: (c.places ?? []).filter((l) => l.id !== placeId) }));
}
export function dismissCrowd(chatId: ID, name: string) {
  sceneChange(chatId, `${name} slips away.`, [{ type: "crowd", change: "leave", name }]);
}
/** A background figure takes a turn in their own voice. */
export async function crowdSpeaks(chatId: ID, crowdId: ID) {
  if (isBusy()) return;
  stopRequested = false;
  await newTurn(chatId, { kind: "crowd", id: crowdId });
}

// ---------------------------------------------------------------------------
// New stories and crowd promotion
// ---------------------------------------------------------------------------

/** Creates a chat from the New chat dialog and lets the narrator open the scene. */
export async function startStory(opts: NewStory) {
  const { characters } = state();
  const chat = buildChat(opts, characters);
  state().addChat(chat);
  const location = placeOf(chat, opts.world, chat.currentLocationId);
  await narrate(
    chat.id,
    `Open the story${location ? ` at ${location.name}` : ""}${chat.scenario ? `, starting from this situation: ${chat.scenario}` : ""}. ` +
      `Set the scene and show what is happening around ${characters[chat.playerCharacterId!]?.name ?? "the player"}, then stop at a moment that invites them to act.`,
  );
}

const promotionQueue = new Set<ID>();

/** Crowd members with enough known details become saved characters (when enabled). */
function queuePromotions(chatId: ID) {
  const { chats, settings } = state();
  const chat = chats[chatId];
  if (!settings.promoteCrowd || !chat?.worldId) return;
  for (const m of chat.crowd ?? []) {
    if (m.details.length >= (settings.promoteAt || PROMOTE_AT) && !promotionQueue.has(m.id)) void promoteCrowd(chatId, m.id);
  }
}

/** Turns a crowd member into a full character of the world, keeping everything the story said about them. */
export async function promoteCrowd(chatId: ID, crowdId: ID) {
  if (promotionQueue.has(crowdId)) return;
  const { chats, worlds, characters, settings } = state();
  const chat = chats[chatId];
  const member = chat?.crowd?.find((m) => m.id === crowdId);
  const world = chat?.worldId ? worlds[chat.worldId] : undefined;
  if (!chat || !member || !world) return;

  promotionQueue.add(crowdId);
  state().setPromoting((ids) => [...ids, crowdId]);
  try {
    const recent = chat.messages
      .slice(-8)
      .map((m) => `${m.role === "narrator" ? "Narrator" : m.role === "system" ? "Game" : m.crowdId ? crowdLabel(m.speakerName ?? member.name) : (characters[m.characterId ?? ""]?.name ?? "Player")}: ${m.swipes[m.activeSwipe]?.content ?? ""}`)
      .join("\n\n");
    // Places found in play aren't on the world map, so don't list them as a haunt.
    const onMap = world.locations.some((l) => l.id === member.locationId);
    const character = await generateCharacter({
      world,
      locationId: onMap ? member.locationId : undefined,
      settings,
      existingNames: Object.values(characters).map((c) => c.name),
      direction:
        `This person already appears in the story as "${member.name}". Keep every known detail and build on them: ${member.details.join("; ") || "no details yet"}.\n` +
        `If the story gave them a name, use it; otherwise invent one that fits. Their greeting should fit the moment they are in.\n\nRecent story:\n${recent}`,
    });
    state().saveCharacter(character);
    // Swap the crowd entry for the new character, at the same place.
    update(chatId, (c) => {
      // Drop the figure, and any other crowd entry the story already tied to this name.
      const first = character.name.split(/\s+/)[0].toLowerCase();
      const crowd = (c.crowd ?? []).filter(
        (m) => m.id !== crowdId && m.name.toLowerCase() !== first && !m.details.some((d) => new RegExp(`\\b(named|name is|called)\\s+${first}\\b`, "i").test(d)),
      );
      const here = !member.locationId || member.locationId === c.currentLocationId;
      // Their earlier lines become the new character's, so the story stays theirs.
      const messages = c.messages.map((m) => (m.crowdId === crowdId ? { ...m, characterId: character.id, crowdId: undefined, speakerName: undefined } : m));
      const next = { ...c, crowd, messages, whereabouts: { ...(c.whereabouts ?? {}), [character.id]: member.locationId } };
      return here ? applySceneEvents(next, [{ type: "scene", change: "enter", characterId: character.id }], { ...state().characters, [character.id]: character }) : next;
    });
    const label = member.name.charAt(0).toUpperCase() + member.name.slice(1);
    const who = label.toLowerCase() === character.name.toLowerCase() ? character.name : `${label} is ${character.name}, and`;
    appendMessage(chatId, "system", `${who} is now a saved character of ${world.name} (${character.stats.className}).`);
  } catch (err) {
    console.warn("Crowd promotion failed", err);
  } finally {
    promotionQueue.delete(crowdId);
    state().setPromoting((ids) => ids.filter((x) => x !== crowdId));
  }
}

export function setTurnMode(chatId: ID, characterId: ID, turnMode: TurnMode) {
  update(chatId, (c) => ({
    ...c,
    participants: c.participants.map((p) => (p.characterId === characterId ? { ...p, turnMode } : p)),
  }));
}
