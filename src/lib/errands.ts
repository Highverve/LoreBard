/**
 * Small quests that wait at a place: someone there has a worry, a notice hangs
 * on a wall, a letter lies in a crate. Written once, when the group first
 * comes there, and kept in the story as "plant" events. Nobody hears of one
 * until they talk to the right person or look at the right thing.
 */
import type { Character, Chat, CrowdMember, GameEvent, ID, Item, Quest, QuestEvent, Thing, World } from "../types";
import { formerLabels, isGroup, sameLabel } from "./alike";
import { newId } from "./defaults";
import { xpRules } from "./levels";
import { deriveQuestLog, givenBy, withReport, type QuestLog } from "./questlog";
import { sameName } from "./scene";

export type Planted = Extract<QuestEvent, { change: "plant" }> & { /** Whoever it was has died, and someone else asks it, wherever they are. */ late?: boolean };

export function plantedIn(chat: Chat, upto = chat.messages.length): Planted[] {
  const out = new Map<ID, Planted>();
  for (const m of chat.messages.slice(0, upto))
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) {
      if (e.type !== "quest") continue;
      if (e.change === "plant") out.set(e.questId, e);
      const p = e.change === "giver" && out.get(e.questId);
      if (p && e.change === "giver") out.set(e.questId, { ...p, quest: givenBy(p.quest, e), ...(e.late && { late: true }) });
    }
  return [...out.values()];
}

/** Those nobody has come across yet, at the place the group is at. */
const waiting = (chat: Chat, log: QuestLog, upto?: number) => plantedIn(chat, upto).filter((p) => (p.late || p.placeId === chat.currentLocationId) && !log[p.questId]);

/** Is this figure the one an errand was written for? They may have given their name since. */
const isThem = (m: CrowdMember, name: string) =>
  sameName(m.name, name) || m.details.some((d) => d === `known before as "${name}"`) || (!isGroup(m.name) && sameLabel(m.name, name));

/** The errands someone could bring up now: a figure or character their own, the narrator what's there to be seen. */
export function errandsOf(chat: Chat, log: QuestLog, who: "narrator" | CrowdMember | Character, upto?: number): Quest[] {
  const all = waiting(chat, log, upto);
  if (who === "narrator") return all.filter((p) => p.by === "notice").map((p) => p.quest);
  const mine = (p: Planted) => ("details" in who ? !p.quest.giverId && isThem(who, p.name) : p.quest.giverId ? p.quest.giverId === who.id : formerLabels(chat).some((f) => f.name === who.name && (sameName(f.label, p.name) || sameLabel(f.label, p.name))));
  return all.filter((p) => p.by === "person" && mine(p)).map((p) => p.quest);
}

/** What a figure has asked, or has yet to ask, goes with them as they become a character. */
export function handOver(chat: Chat, member: CrowdMember, to: Character): GameEvent[] {
  const log = deriveQuestLog(chat);
  const labels = [member.name, ...member.details.flatMap((d) => d.match(/^known before as "(.+)"$/)?.[1] ?? [])];
  const theirs = new Map<ID, string>();
  for (const p of plantedIn(chat)) if (p.by === "person" && !p.quest.giverId && isThem(member, p.name)) theirs.set(p.questId, p.title);
  // Asked in their own words, on one of their turns.
  for (const m of chat.messages) if (m.crowdId === member.id) for (const e of m.swipes[m.activeSwipe]?.events ?? []) if (e.type === "quest" && e.change === "offer" && !log[e.questId]?.quest.giverId) theirs.set(e.questId, e.title);
  return [...theirs].map(([questId, title]) => ({ type: "quest", change: "giver", questId, title, characterId: to.id, name: to.name, labels }));
}

/** People an errand still hangs on: they aren't crowded out, and are about at any hour. */
export function neededHere(chat: Chat): string[] {
  const log = deriveQuestLog(chat);
  const over = (id: ID) => ["completed", "failed", "abandoned"].includes(log[id]?.status ?? "");
  return plantedIn(chat).filter((p) => p.by === "person" && !over(p.questId)).map((p) => p.name);
}

const words = (s: string) => s.toLowerCase().match(/[\p{L}'’-]+/gu) ?? [];
/** Is this object what the words are about: by its whole name, or "the notice" for a Bounty Notice? */
function speaksOf(text: string, name: string): boolean {
  const said = ` ${words(text).join(" ")} `;
  const n = words(name);
  return said.includes(` ${n.join(" ")} `) || new RegExp(` (the|that|this|a|an|its) (\\p{L}+ )?${n[n.length - 1]} `, "u").test(said);
}

const PAPER = /\b(notice|poster|bill|sign|note|message|board|plaque|parchment|letter|list|flyer|placard|scrawl|carving|inscription|screen|display)\b/i;
/** Something with its errand written on it: a notice, or a letter from a crate, but no locket. */
const readable = (p: Planted) => p.by === "notice" || (p.by === "inside" && PAPER.test(p.name));
export const offerOf = (p: Planted): QuestEvent => ({ type: "quest", change: "offer", questId: p.questId, title: p.title, quest: p.quest, invented: true });
/** The notice a quest was read from, if it was. */
export const noticeFor = (chat: Chat, questId: ID) => plantedIn(chat).find((p) => p.questId === questId && readable(p));
/** The quest to be read on an object. */
export const noticeAt = (chat: Chat, thingId: ID): ID | undefined => plantedIn(chat).find((p) => p.by === "notice" && p.thingId === thingId)?.questId;
/** The quest to be read on something carried. (Those taken before that was noted down go by their name, among those that came up.) */
export function noticeOn(chat: Chat, i: Pick<Item, "name" | "reads">): ID | undefined {
  if (i.reads) return noticeFor(chat, i.reads)?.questId;
  const log = deriveQuestLog(chat);
  return plantedIn(chat).filter((p) => readable(p) && log[p.questId] && sameName(p.name, i.name)).pop()?.questId;
}

/** What the player's words and deeds bring to light: an errand on something looked at, or in something looked into. */
export function comesUp(chat: Chat, log: QuestLog, events: GameEvent[], text = "", carried: Item[] = []): GameEvent[] {
  if (events.some((e) => e.type === "move")) return [];
  // Put aside before, and read again.
  const again = !/\b(?:re-?)?read(?:s|ing)?\b/i.test(text) ? [] : plantedIn(chat).filter((p) => readable(p) && log[p.questId]?.status === "declined" && speaksOf(text, p.name) && ((p.by === "notice" && p.placeId === chat.currentLocationId) || carried.some((i) => noticeOn(chat, i) === p.questId)));
  return [...again.slice(0, 1).map(offerOf), ...waiting(chat, log).flatMap((p): GameEvent[] => {
    if (p.by === "person" || !p.thingId) return [];
    const offer = offerOf(p);
    if (p.by === "inside") {
      if (!events.some((e) => e.type === "thing" && e.change === "hold" && e.holdId === p.thingId && e.fill)) return [];
      return [{ type: "thing", change: "hold", holdId: p.thingId, items: [{ name: p.name, quantity: 1, kind: "quest", description: p.quest.hook, reads: p.questId }] }, offer];
    }
    const touched = events.some((e) => e.type === "thing" && e.change === "set" && e.thingId === p.thingId);
    return touched || speaksOf(text, p.name) ? [offer] : [];
  })];
}

/** What the model says of an errand (see lib/errandgen.ts). */
export interface RawErrand { found: "person" | "notice" | "item"; name: string; looks: string; title: string; hook: string; steps: string[]; coins: number }

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The events that put an errand in its place. `box`: a container nobody has looked into, for something tucked away. */
export function plant(e: RawErrand, a: { world: World; placeId: ID; box?: Thing }): GameEvent[] {
  const now = Date.now();
  const plain = e.name.trim().replace(/^(a|an|the)\s+/i, "").replace(/[.:;]+$/, "");
  const shown = e.found === "notice" && !PAPER.test(plain) ? `${plain.replace(/^\p{Lu}+:\s*/u, "")} Notice` : plain;
  const name = shown === shown.toUpperCase() ? shown.toLowerCase().replace(/(^|\s)\p{L}/gu, (x) => x.toUpperCase()) : shown;
  const person = e.found === "person";
  const steps = e.steps.map((s) => s.trim()).filter(Boolean);
  const quest: Quest = {
    id: newId(),
    worldId: a.world.id,
    tier: "errand",
    title: e.title.trim(),
    hook: ended(e.hook),
    notes: "",
    locationId: a.placeId,
    steps: (person ? withReport(steps, `the ${name.toLowerCase()}`) : steps).map((goal) => ({ id: newId(), kind: "other" as const, goal: cap(whole(goal)), approaches: [] })),
    reward: { coins: Math.max(0, Math.min(25, Math.round(e.coins) || 0)), xp: xpRules(a.world.rules).errand, itemIds: [] },
    requires: [],
    createdAt: now,
    updatedAt: now,
  };
  const base = { type: "quest", change: "plant", questId: quest.id, title: quest.title, quest, placeId: a.placeId } as const;
  if (person) return [{ type: "crowd", change: "add", name: cap(name), detail: e.looks.trim() || undefined, comes: false, own: true }, { ...base, by: "person", name: cap(name) }];
  if (e.found === "item" && a.box) return [{ ...base, by: "inside", name: cap(name), thingId: a.box.id }];
  const thing: Thing = { id: newId(), name: cap(name), text: e.looks.trim(), durability: 1, takes: true };
  return [{ type: "thing", change: "add", placeId: a.placeId, things: [thing] }, { ...base, by: "notice", name: thing.name, thingId: thing.id }];
}

/** A text cut off at its length limit, back to its last whole sentence. */
export function ended(text: string): string {
  const t = text.trim();
  if (/[.!?…]["”)]?$/.test(t)) return t;
  const end = Math.max(0, ...[...t.matchAll(/[.!?…]["”)]?(?=\s)/g)].map((m) => m.index + m[0].length));
  return end > 20 ? t.slice(0, end) : whole(t);
}

/** A goal cut off at its length limit, back to its last whole thought ("Find the merchant, who is somewhere wearing"). */
export function whole(goal: string): string {
  const g = goal.trim();
  if (g.length < 85 || /[.!?)"\u201d]$/.test(g)) return g.replace(/\.$/, "");
  const at = Math.max(...[", ", "\u2014", " - ", "; ", ". ", " ("].map((c) => g.lastIndexOf(c)));
  return at > 20 ? g.slice(0, at).trim() : g;
}
