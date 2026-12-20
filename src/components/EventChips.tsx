import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { AlertCircle, Backpack, Dices, Droplet, Gauge, Heart, MapPin, Shirt, Sparkles, UserRound, UsersRound, X } from "lucide-react";
import type { GameEvent } from "../types";
import { useStore } from "../store";
import { describeEvent, resourceDef } from "../lib/mechanics";

const STYLE: Record<GameEvent["type"], { icon: typeof Dices; cls: string }> = {
  roll: { icon: Dices, cls: "border-ember/30 bg-ember/10 text-amber-200" },
  hp: { icon: Heart, cls: "border-rose-400/30 bg-rose-500/10 text-rose-200" },
  mana: { icon: Droplet, cls: "border-arcane/30 bg-arcane/10 text-violet-200" },
  resource: { icon: Gauge, cls: "border-arcane/30 bg-arcane/10 text-violet-200" },
  item: { icon: Backpack, cls: "border-sky-400/25 bg-sky-500/10 text-sky-200" },
  equip: { icon: Shirt, cls: "border-sky-400/25 bg-sky-500/10 text-sky-200" },
  condition: { icon: Sparkles, cls: "border-amber-300/25 bg-amber-300/10 text-amber-100" },
  scene: { icon: UserRound, cls: "border-teal-300/25 bg-teal-400/10 text-teal-100" },
  crowd: { icon: UsersRound, cls: "border-white/12 bg-white/5 text-zinc-300" },
  move: { icon: MapPin, cls: "border-emerald-400/25 bg-emerald-500/10 text-emerald-200" },
  note: { icon: AlertCircle, cls: "border-white/10 bg-white/5 text-muted" },
};

/** Counts through random values before landing on the real total. */
function RollingNumber({ value, max, animate }: { value: number; max: number; animate: boolean }) {
  const [shown, setShown] = useState(animate ? 1 : value);
  useEffect(() => {
    if (!animate) return;
    let n = 0;
    const t = setInterval(() => {
      n++;
      if (n >= 12) {
        clearInterval(t);
        setShown(value);
      } else setShown(1 + Math.floor(Math.random() * Math.max(max, 6)));
    }, 45);
    return () => clearInterval(t);
  }, [animate, value, max]);
  return (
    <motion.span key={shown === value ? "final" : "rolling"} initial={shown === value && animate ? { scale: 1.6 } : false} animate={{ scale: 1 }} className="inline-block font-semibold tabular-nums text-parchment">
      {shown}
    </motion.span>
  );
}

export function EventChips({ events, fresh, onRemove }: { events: GameEvent[]; fresh: boolean; onRemove?: (index: number) => void }) {
  const characters = useStore((s) => s.characters);
  if (!events.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {events.map((e, i) => {
        const { icon: Icon, cls } = STYLE[e.type];
        const text = describeEvent(e, characters);
        // Custom bars use their own color.
        const bar = e.type === "resource" || e.type === "mana" ? characters[e.actorId] && resourceDef(characters[e.actorId], e.type === "mana" ? "mana" : e.key) : undefined;
        const tint = bar ? { borderColor: `${bar.color}55`, background: `${bar.color}1a`, color: `color-mix(in srgb, ${bar.color} 45%, #fff)` } : undefined;
        return (
          <motion.span
            key={`${i}-${e.type}`}
            initial={fresh ? { opacity: 0, y: 6, scale: 0.9 } : false}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ delay: fresh ? i * 0.12 : 0, type: "spring", stiffness: 420, damping: 26 }}
            className={`group/chip inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-sans text-xs ${cls}`}
            style={tint}
            title={e.type === "roll" ? `Dice: [${e.rolls.join(", ")}]${e.modifier ? ` ${e.modifier > 0 ? "+" : ""}${e.modifier}` : ""}` : undefined}
          >
            <Icon size={12} />
            {e.type === "roll" ? (
              <span>
                {text.slice(0, text.lastIndexOf("=") + 1)}{" "}
                <RollingNumber value={e.total} max={e.rolls.length ? Math.max(...e.rolls) * e.rolls.length : e.total} animate={fresh} />
              </span>
            ) : (
              <span>{text}</span>
            )}
            {onRemove && e.type !== "move" && e.type !== "scene" && e.type !== "crowd" && (
              <button
                className="-mr-1 hidden rounded-full p-0.5 opacity-60 hover:bg-white/10 hover:opacity-100 group-hover/chip:inline-flex"
                title="Undo this effect"
                onClick={() => onRemove(i)}
              >
                <X size={10} />
              </button>
            )}
          </motion.span>
        );
      })}
    </div>
  );
}
