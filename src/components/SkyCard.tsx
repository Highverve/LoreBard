import { motion } from "motion/react";
import type { ID } from "../types";
import { useStore } from "../store";
import { calendarOf } from "../lib/calendar";
import { climateOf, feelOf, isNight, type SkyEvent } from "../lib/climate";
import { degrees, scaleNote, scaleOf } from "../lib/temperature";
import { WeatherIcon, weatherTint } from "./WeatherLayer";

/** What just changed in the sky: the weather, the time of day, the season or a turn in temperature. */
export function SkyCard({ event: e, chatId, fresh }: { event: SkyEvent; chatId: ID; fresh: boolean }) {
  const world = useStore((s) => {
    const id = s.chats[chatId]?.worldId;
    return id ? s.worlds[id] : undefined;
  });
  const scale = scaleOf(world, useStore((s) => s.settings.appearance.temperature));
  const type = world && climateOf(world).weathers.find((w) => w.id === e.weatherId);
  const has = (c: SkyEvent["changed"][number]) => e.changed.includes(c);
  const about = has("opening") || has("weather");
  const title = about ? e.weather : has("season") ? `${e.season} begins` : has("temp") ? (e.temp < (e.tempFrom ?? 0) ? "It turns colder" : "It turns warmer") : `It’s now ${e.part}`;
  const also = has("opening")
    ? [e.part, e.season]
    : [has("weather") && e.from && `After ${e.from.toLowerCase()}`, has("season") && about && `${e.season} begins`, has("part") && (about || has("season") || has("temp")) && `It’s now ${e.part}`];
  const over = also.filter(Boolean).join(" · ");
  const tint = weatherTint(type?.look);
  const small = !about && !has("season");
  return (
    <motion.div
      data-sky={e.changed.join(" ")}
      initial={fresh ? { opacity: 0, y: 8, scale: 0.97 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: "spring", stiffness: 320, damping: 28 }}
      className={`mt-2 flex w-fit max-w-md items-center gap-3 rounded-2xl border border-white/8 bg-ink-950/60 text-left font-sans ${small ? "px-3 py-1.5" : "px-4 py-3"}`}
      style={{ borderColor: `${tint}40`, backgroundImage: `linear-gradient(100deg, ${tint}1f, transparent 65%)` }}
    >
      <span className={`flex shrink-0 items-center justify-center rounded-full ${small ? "size-7" : "size-10"}`} style={{ background: `${tint}22` }}>
        <WeatherIcon look={type?.look} size={small ? 15 : 21} night={isNight(calendarOf(world), e.at)} />
      </span>
      <div className="min-w-0 flex-1">
        {over && <div className="text-[11px] text-muted">{over}</div>}
        <div className={`text-parchment ${small ? "text-sm" : "font-display text-lg leading-tight"}`}>{title}</div>
        {about ? type?.description && <div className="mt-0.5 text-xs text-parchment/65">{type.description}</div> : <div className="text-xs text-muted">{e.weather}</div>}
      </div>
      <div className="shrink-0 pl-2 text-right leading-tight">
        <div className={`tabular-nums text-parchment ${small ? "text-sm" : "text-lg"}`} title={scaleNote(world) || undefined}>{degrees(e.temp, scale)}</div>
        <div className="text-[11px] text-muted">{feelOf(e.temp)}</div>
      </div>
    </motion.div>
  );
}
