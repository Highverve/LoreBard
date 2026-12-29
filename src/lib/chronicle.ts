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
import { withMonsters } from "./monsters";
import { pagesOf, todayOf, untold } from "./pages";
import { activeText, authorName, estimateTokens, playerOf } from "./prompt";

export { pagesOf, todayOf };

/** Story messages a day needs to be worth telling. Shorter ones are told with the day after. */
const ENOUGH = 4;
/** How much of a day is read, in characters: its beginning and, mostly, its end. */
const READ = 14000;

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

async function tell(settings: Settings, chat: Chat, characters: Record<ID, Character>, messages: Message[], over = true): Promise<Told> {
  const player = playerOf(chat, characters, settings).name;
  const lines = messages.filter((m) => activeText(m).trim()).map((m) => (m.role === "system" ? `[${activeText(m).trim()}]` : `${authorName(m, characters, settings)}: ${activeText(m).trim().slice(0, 1200)}`));
  let text = lines.join("\n\n");
  if (text.length > READ) text = `${text.slice(0, READ * 0.35)}\n\n[…]\n\n${text.slice(-READ * 0.65)}`;
  const res = await completeJSON<{ happened: string[]; day: string }>({
    profile: settings.dmModel ?? settings.chatModel,
    schemaName: "chronicle",
    maxTokens: 600,
    temperature: 0.4,
    schema: {
      type: "object",
      properties: {
        // What happened first, so the paragraph covers the whole day and not only its last scene.
        happened: { type: "array", minItems: over ? 3 : 1, maxItems: 6, items: { type: "string", maxLength: 140 } },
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
          `- happened: the ${over ? "3 to 6" : "1 to 6"} things that mattered most, in order, from the morning to the end. Plain short facts. A try that failed, failed.\n` +
          `- day: those as one paragraph of ${over ? "3 to 5" : "2 to 5"} sentences, as ${player} might remember them in a dream that night. Past tense throughout; ${player} is "you", everyone else goes by name. ` +
          `Where the day led, what was won, lost, promised or found out, and what is left hanging. Lyrical but plain, no quotes, no scene description that nothing came of. ` +
          `Nothing that didn't happen above, no advice, no question, no numbers or game terms. Anything intimate in a few discreet words.`,
      },
    ],
  });
  return { text: (res.day ?? "").trim().replace(/\s*\n+\s*/g, " "), facts: (res.happened ?? []).map((f) => f.trim()).filter(Boolean) };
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
