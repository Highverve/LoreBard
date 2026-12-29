/** The pages of the Chronicle that still hold, and what they let a prompt leave out. */
import type { Chat, ChronicleDay, Message } from "../types";

/** Entries whose messages are all still there: deleting back into a day takes its page out. */
export const pagesOf = (chat: Chat): ChronicleDay[] => {
  const ids = new Set(chat.messages.map((m) => m.id));
  return (chat.chronicle ?? []).filter((d) => ids.has(d.first) && ids.has(d.last));
};

/** Everything since the last page. */
export const untold = (chat: Chat): Message[] => {
  const pages = pagesOf(chat);
  return chat.messages.slice(pages.length ? chat.messages.findIndex((m) => m.id === pages[pages.length - 1].last) + 1 : 0);
};

/** The day still going on, as last told; undefined once it has its page, or was taken back. */
export const todayOf = (chat: Chat): ChronicleDay | undefined => {
  const t = chat.chronicleToday;
  if (!t) return undefined;
  const rest = untold(chat);
  return rest[0]?.id === t.first && rest.some((m) => m.id === t.last) ? t : undefined;
};

const words = (d: ChronicleDay) => (d.facts?.length ? d.facts.map((f) => f.trim().replace(/[.;]*$/, ".")).join(" ") : d.text);

/**
 * The story up to a message in short, for the days told already: `upto` is the
 * index of the first message they don't cover. Only days that lie wholly within
 * `history` count, so an old message written anew learns nothing of the future.
 */
export function storySoFar(chat: Chat, history: Message[]): { upto: number; text: string } {
  const at = new Map(history.map((m, i) => [m.id, i]));
  const today = todayOf(chat);
  const days = [...pagesOf(chat), ...(today ? [today] : [])];
  let upto = 0;
  const told: string[] = [];
  for (const d of days) {
    const last = at.get(d.last);
    if (last === undefined) break;
    upto = last + 1;
    told.push(words(d));
  }
  return { upto, text: told.join("\n") };
}
