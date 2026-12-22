import { RotateCcw, Heart } from "lucide-react";
import type { Appearance } from "../types";
import { useStore } from "../store";
import { bubbleStyle, storyClass, storyVars } from "../lib/appearance";
import { useImage } from "../lib/images";
import { backdropOf } from "../lib/pictures";
import { chatPlaces, placeOf } from "../lib/scene";
import { STYLE_PRESETS } from "../lib/styles";
import { Avatar } from "./Avatar";
import { RichText } from "./RichText";
import { Backdrop } from "./Backdrop";
import { WeatherCanvas } from "./WeatherLayer";
import { WEATHERS } from "../lib/climate";

const RAIN = WEATHERS.find((w) => w.id === "rain")!.look;

/** A few sample messages in the look being set, over the open adventure's backdrop. */
export function AppearancePreview({ look, onReset }: { look: Appearance; onReset: () => void }) {
  const chat = useStore((s) => (s.activeChatId ? s.chats[s.activeChatId] : undefined));
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const own = useImage(chat ? backdropOf(chatPlaces(chat, world), placeOf(chat, world, chat.currentLocationId), world) : undefined);
  const backdrop = own ?? `/styles/${STYLE_PRESETS[0].id}.webp`;
  const line = (name: string, color: string, text: string, right?: boolean, chip?: string) => (
    <div className={`flex gap-3 ${right ? "flex-row-reverse" : ""}`}>
      {look.showPortraits && <Avatar name={name} color={color} size={30} />}
      <div className={`flex min-w-0 flex-col ${right ? "items-end" : "items-start"}`}>
        <span className="mb-1 font-display text-sm font-semibold" style={{ color }}>
          {name}
        </span>
        <div className={`story-body rounded-2xl border px-4 py-2.5 ${right ? "rounded-tr-md" : "rounded-tl-md"}`} style={bubbleStyle(color, look, right)}>
          <div className="story-text leading-relaxed text-parchment/85">
            <RichText text={text} />
          </div>
          {chip && (
            <span className="event-chip mt-1.5 inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-200">
              <Heart size={12} /> {chip}
            </span>
          )}
        </div>
      </div>
    </div>
  );
  return (
    <div>
      <div className="relative overflow-hidden rounded-xl border border-white/8 bg-ink-900">
        {look.showBackdrop && (
          <div className="absolute inset-0 overflow-hidden" style={{ opacity: look.backdropStrength }}>
            <Backdrop src={backdrop} blur={look.backdropBlur} />
          </div>
        )}
        {look.weatherEffects && !look.reduceMotion && (
          <div className="absolute inset-0" style={{ opacity: look.weatherStrength }}>
            <WeatherCanvas look={RAIN} />
          </div>
        )}
        <div className={`relative space-y-3 p-4 ${storyClass(look)}`} style={storyVars(look)}>
          <div className="flex justify-center">
            <div className={`story-body ${look.narrationBackground ? "rounded-2xl border px-5 py-2.5" : ""}`} style={look.narrationBackground ? bubbleStyle("#94a3b8", look) : undefined}>
              <div className="story-text text-center leading-relaxed text-muted italic">Rain ticks against the shutters.</div>
            </div>
          </div>
          {line("Mira", "#f472b6", '*She slides the map across the table.* "The bridge is out. We go under it."')}
          {line("You", "#38bdf8", '"Under it," *I repeat, reaching for the map.*', true, "You take 2 damage (paper cut)")}
        </div>
      </div>
      <div className="mt-1.5 flex justify-end">
        <button className="btn-ghost text-xs" onClick={onReset}>
          <RotateCcw size={12} /> Back to defaults
        </button>
      </div>
    </div>
  );
}
