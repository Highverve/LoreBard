/**
 * XP for playing on, apart from foes and finished quests: a place never seen
 * before, a step of a quest, something hard pulled off, something found or
 * learned. Each pays once: what it was for is kept on the event.
 */
import type { Character, Chat, GameEvent, ID, World } from "../types";
import { xpRules } from "./levels";
import type { Action } from "./mechanics";
import { rulesOf } from "./rules";
import { FOUND } from "./things";

/** From here on a try is a hard one. */
const HARD_DC = 16;
const KNOWING = /^(Lore|History|Arcana|Nature|Religion|Medicine)$/i;

/** What a message's events bring besides. `chat` is as it was before them, with only the messages before it. */
export function earned(chat: Chat, characters: Record<ID, Character>, world: World | undefined, events: GameEvent[]): Action[] {
  if (!world) return [];
  const worth = xpRules(rulesOf(world));
  const past = chat.messages.flatMap((m) => m.swipes[m.activeSwipe]?.events ?? []);
  const paid = new Set(past.flatMap((e) => (e.type === "xp" ? (e.source ?? []) : [])));
  const group = chat.participants.filter((p) => p.status === "group" && !p.monster && characters[p.characterId]).map((p) => p.characterId);
  const all: { who: ID[]; xp: number; why: string; source: string }[] = [];
  const add = (who: ID[], xp: number, why: string, source: string) => {
    if (xp <= 0 || paid.has(source)) return;
    paid.add(source);
    all.push({ who, xp, why, source });
  };
  const seen = new Set([chat.start?.locationId, chat.currentLocationId, ...past.flatMap((e) => (e.type === "move" ? [e.locationId] : []))]);
  for (const e of events) {
    if (e.type === "move" && !seen.has(e.locationId) && !e.discovered?.between?.spot) add(group, worth.place, `first time in ${e.locationName}`, `place:${e.locationId}`);
    if (e.type === "quest" && e.change === "step") add(group, worth.step, "a step further", `step:${e.stepId}`);
    // Something that was hidden in the quest all along, not a wish added on the way.
    if (e.type === "quest" && e.change === "more" && past.some((x) => x.type === "quest" && x.change === "offer" && x.questId === e.questId && x.quest.steps.some((s) => s.id === e.step.id))) add(group, worth.found, "something learned", `learned:${e.step.id}`);
    if (e.type === "thing" && e.change === "hold" && e.reason === FOUND) add(group, worth.found, "something found", `found:${e.holdId}`);
    if (e.type === "roll" && e.actorId && group.includes(e.actorId)) {
      const m = /^(.+?)(?: \([^)]*\))? vs DC (\d+): success/.exec(e.label);
      if (!m) continue;
      const key = `${chat.currentLocationId ?? ""}:${m[1].toLowerCase()}`;
      if (Number(m[2]) >= HARD_DC) add([e.actorId], worth.hard, `a hard try: ${m[1]}`, `hard:${e.actorId}:${key}`);
      else if (KNOWING.test(m[1])) add(group, worth.found, "something learned", `learned:${key}`);
    }
  }
  // One line for each of them, whatever it was for.
  return [...new Set(all.flatMap((x) => x.who))].map((id) => {
    const theirs = all.filter((x) => x.who.includes(id));
    return { kind: "xp", actor: id, amount: theirs.reduce((n, x) => n + x.xp, 0), reason: [...new Set(theirs.map((x) => x.why))].join(", "), perLevel: true, source: theirs.map((x) => x.source) };
  });
}
