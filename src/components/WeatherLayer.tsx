import { useEffect, useRef, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Cloud, CloudFog, CloudHail, CloudLightning, CloudRain, CloudSnow, Flame, Mountain, MoonStar, Sparkles, Sun, ThermometerSun, Tornado, Wind, type LucideIcon } from "lucide-react";
import type { WeatherEffect, WeatherLook } from "../types";
import { useStore } from "../store";
import { hasScene, runWeather } from "../lib/particles";

/** One look, running on a canvas that fills its parent. */
export function WeatherCanvas({ look }: { look: WeatherLook }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = JSON.stringify(look);
  useEffect(() => (ref.current ? runWeather(ref.current, JSON.parse(key) as WeatherLook) : undefined), [key]);
  return <canvas ref={ref} className="absolute inset-0 size-full" />;
}

/** The weather between the backdrop and the story. One kind fades into the next. */
export function WeatherLayer({ look }: { look?: WeatherLook }) {
  const on = useStore((s) => s.settings.appearance.weatherEffects);
  const strength = useStore((s) => s.settings.appearance.weatherStrength);
  const less = useStore((s) => s.settings.appearance.reduceMotion);
  const system = useReducedMotion();
  const shown = on && !less && !system && look && hasScene(look) ? look : undefined;
  const key = shown && JSON.stringify(shown);
  return (
    <AnimatePresence>
      {shown && (
        <motion.div
          key={key}
          data-weather={shown.effect}
          className="pointer-events-none absolute inset-0 overflow-hidden"
          initial={{ opacity: 0 }}
          animate={{ opacity: strength }}
          exit={{ opacity: 0 }}
          transition={{ duration: 2.5 }}
        >
          <WeatherCanvas look={shown} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const ICONS: Record<WeatherEffect, LucideIcon> = {
  none: Mountain,
  clear: Sun,
  clouds: Cloud,
  fog: CloudFog,
  rain: CloudRain,
  storm: CloudLightning,
  snow: CloudSnow,
  hail: CloudHail,
  dust: Tornado,
  ash: Cloud,
  embers: Flame,
  leaves: Wind,
  motes: Sparkles,
  heat: ThermometerSun,
};
const TINTS: Record<WeatherEffect, string> = {
  none: "#a8a29a",
  clear: "#f5cf7a",
  clouds: "#b8c2d2",
  fog: "#c4cdd8",
  rain: "#8fb8e8",
  storm: "#a99cf0",
  snow: "#dcebff",
  hail: "#c6dcf2",
  dust: "#d9b27a",
  ash: "#aaa6a1",
  embers: "#ff9a4a",
  leaves: "#a8cfb4",
  motes: "#b9a2ff",
  heat: "#ffa65c",
};

export const weatherTint = (look?: WeatherLook) => look?.color ?? TINTS[look?.effect ?? "clear"] ?? TINTS.clear;

/** A weather type's icon in its color. At night a clear sky has a moon. */
export function WeatherIcon({ look, size = 16, night = false }: { look?: WeatherLook; size?: number; night?: boolean }): ReactNode {
  const Icon = night && (look?.effect ?? "clear") === "clear" ? MoonStar : (ICONS[look?.effect ?? "clear"] ?? Sun);
  return <Icon size={size} style={{ color: night && (look?.effect ?? "clear") === "clear" ? "#c9d6ff" : weatherTint(look) }} className="shrink-0" />;
}
