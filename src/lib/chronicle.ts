/**
 * The Chronicle: each day of an adventure in a short paragraph. A day runs
 * from dawn to dawn, so a night in a tavern still belongs to the day before
 * it, and a long rest closes one.
 */
import { create } from "zustand";
import type { Calendar, Character, Chat, ChronicleDay, ID, Message, Settings, World } from "../types";
import { chatHolds, useStore } from "../store";
import { calendarOf, chatTime, dateLabel, dayMinutes } from "./calendar";
import { newId } from "./defaults";
import { completeJSON } from "./llm";
import { describeEvent } from "./mechanics";
import { placeOf } from "./scene";
import { withMonsters } from "./monsters";
import { pagesOf, todayOf, untold } from "./pages";
import { activeText, authorName, estimateTokens, playerOf } from "./prompt";

export { pagesOf, todayOf };

/** Story messages a day needs to be worth telling. Shorter ones are told with the day after. */
const ENOUGH = 4;
/** How much of a day is read at a time, in characters. A longer one is noted down in parts first. */
const READ = 11000;

/** The minute of the day a new one begins: the first part of the day, if that comes in the morning. */
const dawn = (cal: Calendar) => {
  const first = Math.min(...cal.dayParts.map((p) => p.start).filter((h) => h > 0 && h < cal.hoursPerDay / 2));
  return Number.isFinite(first) ? first * 60 : 0;
};
/** Which day a time belongs to, from dawn to dawn. */
export const storyDay = (cal: Calendar, time: number) => Math.floor((time - dawn(cal)) / dayMinutes(cal));
/** "3rd of Frostmoot, 412", or the days it runs over. */
export function chronicleDate(cal: Calendar, d: ChronicleDay): string {
  const at = (day: number) => dateLabel(cal, day * dayMinutes(cal) + dawn(cal) + 60);
  return d.from === d.to ? at(d.from) : `${at(d.from)} to ${at(d.to)}`;
}

/** Story messages needed to tell the day so far. */
const STARTED = 2;
const isStory = (m: Message) => m.role !== "system" && !!activeText(m).trim();

/** The next day to tell: the first one over that has no page. Days with little in them are told with the one after. */
export function dayToTell(chat: Chat, world: World | undefined): { from: number; to: number; messages: Message[] } | undefined {
  const cal = calendarOf(world);
  const pages = pagesOf(chat);
  const start = pages.length ? chat.messages.findIndex((m) => m.id === pages[pages.length - 1].last) + 1 : 0;
  let time = chat.startTime ?? cal.present;
  // The day each message starts in: a night's rest belongs to the day it ends.
  const days = chat.messages.map((m) => {
    const day = storyDay(cal, time);
    time += m.minutes ?? 0;
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) if (e.type === "time") time += e.minutes;
    return day;
  });
  days.push(storyDay(cal, time));
  let told = 0;
  for (let i = start; i < chat.messages.length; i++) {
    const m = chat.messages[i];
    if (m.role !== "system" && activeText(m).trim()) told++;
    if (days[i + 1] > days[i] && told >= ENOUGH) return { from: days[start], to: days[i], messages: chat.messages.slice(start, i + 1) };
  }
  return undefined;
}

type Told = Pick<ChronicleDay, "text" | "facts">;

/**
 * What the game itself knows happened, message by message, in words nobody can
 * misread: where they went and with whom, who stayed behind, what was finished.
 */
function ledger(chat: Chat, characters: Record<ID, Character>, world: World | undefined): Map<ID, string[]> {
  const nameOf = (id: ID) => characters[id]?.name ?? "someone";
  const list = (ids: ID[]) => ids.map(nameOf).join(" and ");
  const with_ = new Set((chat.start?.group ?? []).filter((id) => id !== chat.playerCharacterId));
  let at = placeOf(chat, world, chat.start?.locationId)?.name ?? "";
  const out = new Map<ID, string[]>();
  for (const m of chat.messages) {
    const lines: string[] = [];
    for (const e of m.swipes[m.activeSwipe]?.events ?? []) {
      if (e.type === "scene" && e.characterId !== chat.playerCharacterId) {
        const was = with_.has(e.characterId);
        if (e.change === "join") with_.add(e.characterId);
        else if (e.change !== "enter") with_.delete(e.characterId);
        if (e.change === "join") lines.push(`${nameOf(e.characterId)} came along with you`);
        else if (e.change === "part" || (e.change === "leave" && was)) lines.push(`${nameOf(e.characterId)} stopped traveling with you${e.change === "part" && at ? ` and stayed at ${at}` : ""}`);
        else if (e.change === "die") lines.push(`${nameOf(e.characterId)} died`);
      } else if (e.type === "move") {
        at = e.locationName;
        lines.push(`You went to ${at}, ${with_.size ? `with ${list([...with_])}` : "alone"}`);
      } else if (e.type === "quest" && (e.change === "complete" || e.change === "fail")) lines.push(`You ${e.change === "complete" ? "finished" : "failed"} the quest "${e.title}"`);
      else if (e.type === "combat" && e.change === "end") lines.push(describeEvent(e, characters));
    }
    if (lines.length) out.set(m.id, lines);
  }
  return out;
}

/** The plain facts of one part of a long day. */
async function note(settings: Settings, player: string, text: string, sofar: string[]): Promise<string[]> {
  const res = await completeJSON<{ happened: string[] }>({
    profile: settings.dmModel ?? settings.chatModel,
    schemaName: "chronicle_part",
    maxTokens: 400,
    temperature: 0.2,
    schema: { type: "object", properties: { happened: { type: "array", minItems: 1, maxItems: 5, items: { type: "string", maxLength: 140 } } }, required: ["happened"] },
    messages: [
      { role: "system", content: "You read part of a day of someone's adventure and note what happened. You answer in JSON." },
      {
        role: "user",
        content:
          `${sofar.length ? `Noted already:\n${sofar.map((f) => `- ${f}`).join("\n")}\n\n` : ""}What came next:\n\n${text}\n\n---\n` +
          `- happened: the 1 to 5 things in it that matter most for later, in order. Plain short facts, ${player} is "you", everyone else goes by name. What was planned or offered but not done is no fact. ` +
          `Lines in [brackets] are noted by themselves and certain: leave them out, and write nothing that goes against them. Nothing noted already, in other words either.`,
      },
    ],
  });
  return (res.happened ?? []).map((f) => f.trim()).filter(Boolean);
}

async function tell(settings: Settings, chat: Chat, characters: Record<ID, Character>, all: Message[], over = true): Promise<Told> {
  const player = playerOf(chat, characters, settings).name;
  // Told before, up to a point: only what came after is read.
  const known = todayOf(chat);
  const start = known?.facts?.length && known.first === all[0].id ? all.findIndex((m) => m.id === known.last) + 1 : 0;
  const facts = start ? [...known!.facts!] : [];
  const world = chat.worldId ? useStore.getState().worlds[chat.worldId] : undefined;
  const sure = ledger(chat, characters, world);
  const parts: string[] = [];
  /** The certain part of each stretch. */
  const certain: string[][] = [];
  for (const m of all.slice(start).filter((m) => activeText(m).trim())) {
    const told = sure.get(m.id) ?? [];
    const line = [...(m.role === "system" ? (told.length ? [] : [`[${activeText(m).trim()}]`]) : [`${authorName(m, characters, settings)}: ${activeText(m).trim().slice(0, 1200)}`]), ...told.map((r) => `[${r}]`)].join("\n");
    if (parts.length && parts[parts.length - 1].length + line.length < READ) parts[parts.length - 1] += `\n\n${line}`;
    else {
      parts.push(line);
      certain.push([]);
    }
    certain[certain.length - 1].push(...told);
  }
  for (const [i, p] of parts.slice(0, -1).entries()) facts.push(...(await note(settings, player, p, facts)), ...certain[i]);
  const text = `${facts.length ? `Earlier that day:\n${facts.map((f) => `- ${f}`).join("\n")}\n\nThen:\n\n` : ""}${parts[parts.length - 1] ?? ""}`;
  const res = await completeJSON<{ happened: string[]; day: string }>({
    profile: settings.dmModel ?? settings.chatModel,
    schemaName: "chronicle",
    maxTokens: 600,
    temperature: 0.4,
    schema: {
      type: "object",
      properties: {
        // What happened first, so the paragraph covers the whole day and not only its last scene.
        happened: { type: "array", minItems: over && !facts.length ? 3 : 1, maxItems: 6, items: { type: "string", maxLength: 140 } },
        day: { type: "string", maxLength: 800 },
      },
      required: ["happened", "day"],
    },
    messages: [
      { role: "system", content: "You read a day of someone's adventure and sum it up. You answer in JSON." },
      {
        role: "user",
        content:
          `The day, from its start to its end:\n\n${text}\n\n---\n${over ? "The day is over." : "The day isn't over yet; this is how far it has come."} Don't go on with the story: look back on it.\n` +
          `- happened: the ${over && !facts.length ? "3 to 6" : "1 to 6"} things that mattered most, in order${facts.length ? ", in what is told under \"Then\"" : ", from the morning to the end"}. Plain short facts. A try that failed, failed. Lines in [brackets] are certain: nothing you write goes against them.\n` +
          `- day: ${facts.length ? "the whole day" : "those"} as one paragraph of ${over ? "3 to 5" : "2 to 5"} sentences, as ${player} might remember them in a dream that night. Past tense throughout; ${player} is "you", everyone else goes by name. ` +
          `Where the day led, what was won, lost, promised or found out, and what is left hanging. Lyrical but plain, no quotes, no scene description that nothing came of. ` +
          `Nothing that didn't happen above, no advice, no question, no numbers or game terms. Anything intimate in a few discreet words.`,
      },
    ],
  });
  return { text: (res.day ?? "").trim().replace(/\s*\n+\s*/g, " "), facts: [...facts, ...(res.happened ?? []).map((f) => f.trim()).filter(Boolean), ...(certain[certain.length - 1] ?? [])] };
}

/** Whose Chronicle lies over the story, the day it opens at (none: the latest), and whether something is being written for it. */
export const useChronicle = create<{ chatId?: ID; page?: ID; writing: boolean }>(() => ({ writing: false }));
/** Opens it, at any time: past days not told yet and the day so far are written while it is open. */
export function openChronicle(chatId: ID, page?: ID) {
  useChronicle.setState({ chatId, page });
  void catchUp(chatId);
}
export const closeChronicle = () => useChronicle.setState({ chatId: undefined, page: undefined });

async function catchUp(chatId: ID) {
  useChronicle.setState({ writing: true });
  try {
    await chronicleSoon(chatId, true);
    await tellToday(chatId);
  } finally {
    useChronicle.setState({ writing: false });
  }
}

/** Tells the day so far, if anything has happened since it was last told. */
async function tellToday(chatId: ID): Promise<void> {
  const st = useStore.getState();
  const chat = st.chats[chatId];
  // Mid-reply it would be told half said.
  if (!chat || writing.has(chatId) || st.generating) return;
  const messages = untold(chat);
  if (messages.filter(isStory).length < STARTED) return;
  const known = todayOf(chat);
  if (known && !messages.slice(messages.findIndex((m) => m.id === known.last) + 1).some(isStory)) return;
  writing.add(chatId);
  try {
    const { text, facts } = await tell(st.settings, chat, withMonsters(chat, st.characters), messages, false);
    const last = messages[messages.length - 1].id;
    if (!text || !useStore.getState().chats[chatId]?.messages.some((m) => m.id === last)) return;
    const cal = calendarOf(chat.worldId ? st.worlds[chat.worldId] : undefined);
    const day = storyDay(cal, chatTime(chat, chat.worldId ? st.worlds[chat.worldId] : undefined));
    st.updateChat(chatId, (c) => ({ ...c, chronicleToday: { id: known?.id ?? newId(), from: day, to: day, first: messages[0].id, last, text, facts, createdAt: Date.now() } }));
  } catch (err) {
    console.warn("Telling the day so far failed", err);
  } finally {
    writing.delete(chatId);
  }
}

const writing = new Set<ID>();
chatHolds.push(() => writing.size > 0);

/** After an exchange: writes a page for each day that is over, and shows the latest (unless turned off, another story is open, or `quiet`). */
export async function chronicleSoon(chatId: ID, quiet = false): Promise<void> {
  if (writing.has(chatId)) return;
  writing.add(chatId);
  let latest: ChronicleDay | undefined;
  try {
    // More than one only in an adventure from before there was a chronicle.
    for (let n = 0; n < 30; n++) {
      const st = useStore.getState();
      const chat = st.chats[chatId];
      const world = chat?.worldId ? st.worlds[chat.worldId] : undefined;
      const day = chat && dayToTell(chat, world);
      if (!day) break;
      const { text, facts } = await tell(st.settings, chat, withMonsters(chat, st.characters), day.messages);
      if (!text) break;
      const page: ChronicleDay = { id: newId(), from: day.from, to: day.to, first: day.messages[0].id, last: day.messages[day.messages.length - 1].id, text, facts, createdAt: Date.now() };
      // Taken back while it was being written: that day didn't end after all.
      if (!useStore.getState().chats[chatId]?.messages.some((m) => m.id === page.last)) break;
      await st.updateChat(chatId, (c) => ({ ...c, chronicle: [...pagesOf(c), page] }));
      latest = page;
    }
    const now = useStore.getState();
    if (!quiet && latest && now.settings.appearance.showChronicle && now.activeChatId === chatId) openChronicle(chatId, latest.id);
  } catch (err) {
    console.warn("Writing the chronicle failed", err);
  } finally {
    writing.delete(chatId);
  }
}

/** The part of a day under way that no page covers yet, in tokens, before it is told in short. */
const LONG = 9000;
/** After an exchange: a long day is told while it goes on, so replies needn't read all of it again. */
export async function keepUp(chatId: ID): Promise<void> {
  await chronicleSoon(chatId);
  const chat = useStore.getState().chats[chatId];
  if (!chat) return;
  const rest = untold(chat);
  const known = todayOf(chat);
  const news = known ? rest.slice(rest.findIndex((m) => m.id === known.last) + 1) : rest;
  if (news.reduce((n, m) => n + estimateTokens(activeText(m)), 0) > LONG) await tellToday(chatId);
}
