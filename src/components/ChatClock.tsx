import type { Chat, World } from "../types";
import { calendarOf, chatTime, dateLabel, dateOf, dayLabel, dayPartOf, clockLabel, moonPhase, weekdayOf, yearLabel } from "../lib/calendar";
import { MoonDisc } from "./CultureView";

/** The adventure's date and time, from the game's clock, with its moons. */
export function ChatClock({ chat, world }: { chat: Chat; world?: World }) {
  const cal = calendarOf(world);
  const time = chatTime(chat, world);
  const d = dateOf(cal, time);
  const part = dayPartOf(cal, d.minute);
  const moons = cal.moons.map((m) => ({ m, p: moonPhase(cal, m, time) }));
  return (
    <div
      className="flex shrink-0 items-center gap-2.5 rounded-xl border border-white/6 bg-ink-950/50 px-3 py-1.5"
      title={`${dateLabel(cal, time)}\n${part ? `${part.name}, ` : ""}${clockLabel(d.minute)}${moons.length ? `\n${moons.map(({ m, p }) => `${m.name}: ${p.name.toLowerCase()}`).join("\n")}` : ""}`}
    >
      <div className="text-right leading-tight">
        <div className="text-xs text-parchment">
          {part?.name ?? "Day"} <span className="tabular-nums text-muted">{clockLabel(d.minute)}</span>
        </div>
        <div className="text-[11px] text-muted">
          {weekdayOf(cal, time) ? `${weekdayOf(cal, time)}, ` : ""}
          {dayLabel(cal, d.day).replace(/, [^,]+$/, "")} · {yearLabel(cal, d.year)}
        </div>
      </div>
      {moons.length > 0 && (
        <div className="flex -space-x-1">
          {moons.map(({ m, p }) => (
            <MoonDisc key={m.id} at={p.at} color={m.color ?? "#e8e4d8"} size={18} />
          ))}
        </div>
      )}
    </div>
  );
}
