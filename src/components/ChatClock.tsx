import { PartyPopper } from "lucide-react";
import type { Chat, World } from "../types";
import { calendarOf, chatTime, dateLabel, dateOf, dayLabel, dayPartOf, clockLabel, moonPhase, weekdayOf, yearLabel } from "../lib/calendar";
import { holidaysAhead, holidaysOn, inDaysLabel } from "../lib/culture";
import { MoonDisc } from "./CultureView";
import { useStore } from "../store";
import { chatSky, feelOf, isInterior, isNight } from "../lib/climate";
import { degrees, scaleNote, scaleOf } from "../lib/temperature";
import { chatPlaces } from "../lib/scene";
import { WeatherIcon } from "./WeatherLayer";

/** The adventure's date and time, from the game's clock, with its moons. */
export function ChatClock({ chat, world }: { chat: Chat; world?: World }) {
  const cal = calendarOf(world);
  const time = chatTime(chat, world);
  const d = dateOf(cal, time);
  const part = dayPartOf(cal, d.minute);
  const moons = cal.moons.map((m) => ({ m, p: moonPhase(cal, m, time) }));
  const sky = chatSky(chat, world);
  const scale = scaleOf(world, useStore((s) => s.settings.appearance.temperature));
  const inside = isInterior(chatPlaces(chat, world), chat.currentLocationId);
  const places = chatPlaces(chat, world);
  const today = holidaysOn(world, time, places, chat.currentLocationId);
  const next = holidaysAhead(world, time, places, chat.currentLocationId)[0];
  const coming = next ? `Next holiday: ${next.holiday.name}, ${inDaysLabel(next.inDays)}` : "";
  return (
    <div
      className="flex shrink-0 items-center gap-2.5 rounded-xl border border-white/6 bg-ink-950/50 px-3 py-1.5 @max-lg:gap-1.5 @max-lg:px-2"
      title={`${dateLabel(cal, time)}\n${part ? `${part.name}, ` : ""}${clockLabel(d.minute)}${moons.length ? `\n${moons.map(({ m, p }) => `${m.name}: ${p.name.toLowerCase()}`).join("\n")}` : ""}${coming ? `\n${coming}` : ""}`}
    >
      {sky && (
        <div className="flex items-center gap-2 border-r border-white/8 pr-2.5" title={`${sky.weather.name}, ${degrees(sky.temp, scale)}, ${feelOf(sky.temp)}${inside ? " (outside)" : ""}\n${sky.weather.description}${world?.temperature ? `\n${scaleNote(world)}` : ""}`}>
          <WeatherIcon look={sky.weather.look} size={18} night={isNight(cal, time)} />
          <div className="leading-tight @max-lg:hidden">
            <div className="text-xs tabular-nums text-parchment">{degrees(sky.temp, scale)}</div>
            <div className="max-w-28 truncate text-[11px] text-muted">{sky.weather.name}</div>
          </div>
        </div>
      )}
      {today.length > 0 && (
        <div className="flex items-center gap-1.5 border-r border-white/8 pr-2.5 text-ember" title={today.map(({ holiday: h, nth }) => `${h.name}${h.days > 1 ? ` (day ${nth} of ${h.days})` : ""}\n${h.description}`).join("\n\n")}>
          <PartyPopper size={16} />
          <span className="max-w-28 truncate text-xs @max-xl:hidden">{today[0].holiday.name}</span>
        </div>
      )}
      <div className="text-right leading-tight">
        <div className="text-xs text-parchment">
          {part?.name ?? "Day"} <span className="tabular-nums text-muted">{clockLabel(d.minute)}</span>
        </div>
        <div className="text-[11px] text-muted @max-xl:hidden">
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
