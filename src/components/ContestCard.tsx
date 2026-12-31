import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Eye, Swords, X } from "lucide-react";
import type { Character, ContestSide, GameEvent, ID } from "../types";
import { fmtMod } from "../lib/mechanics";
import { SPOT } from "../lib/combat";
import { attributeName, rulesFor } from "../lib/rules";
import { Avatar } from "./Avatar";

type Contest = Extract<GameEvent, { type: "contest" }>;

/** A d20 that tumbles through numbers, starting after `delay` ms, before landing on `value`. */
function Die({ value, animate, delay, onLanded }: { value: number; animate: boolean; delay: number; onLanded?: () => void }) {
  const [shown, setShown] = useState<number | null>(animate ? null : value);
  const [rolling, setRolling] = useState(false);
  useEffect(() => {
    if (!animate) return;
    let n = 0;
    let tick: ReturnType<typeof setInterval>;
    const start = setTimeout(() => {
      setRolling(true);
      tick = setInterval(() => {
        n++;
        if (n >= 16) {
          clearInterval(tick);
          setShown(value);
          setRolling(false);
          onLanded?.();
        } else setShown(1 + Math.floor(Math.random() * 20));
      }, 55);
    }, delay);
    return () => {
      clearTimeout(start);
      clearInterval(tick);
    };
  }, [animate, value, delay]); // eslint-disable-line react-hooks/exhaustive-deps
  const crit = shown === value && (value === 20 || value === 1);
  return (
    <motion.div
      animate={rolling ? { rotate: [0, 90, 180, 270, 360] } : { rotate: 0, scale: shown === value && animate ? [1.35, 1] : 1 }}
      transition={rolling ? { repeat: Infinity, duration: 0.35, ease: "linear" } : { duration: 0.25 }}
      className={`relative flex size-12 items-center justify-center ${crit ? (value === 20 ? "text-amber-300" : "text-rose-400") : "text-parchment"}`}
      title="d20"
    >
      {/* A d20 outline. */}
      <svg viewBox="0 0 48 48" className="absolute inset-0 size-full opacity-70">
        <polygon points="24,2 44,13 44,35 24,46 4,35 4,13" fill="currentColor" fillOpacity="0.08" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" />
        <polygon points="24,12 36,32 12,32" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1" />
      </svg>
      <span className="relative font-display text-lg font-semibold tabular-nums">{shown ?? "?"}</span>
    </motion.div>
  );
}

function Side({ c, side, animate, delay, onLanded, winner, align }: { c?: Character; side: ContestSide; animate: boolean; delay: number; onLanded?: () => void; winner: boolean | null; align: "left" | "right" }) {
  return (
    <div className={`flex min-w-0 flex-1 items-center gap-3 ${align === "right" ? "flex-row-reverse text-right" : ""}`}>
      <div className={`rounded-full transition ${winner ? "ring-2 ring-amber-300/70" : winner === false ? "opacity-60" : ""}`}>
        <Avatar name={c?.name ?? "?"} color={c?.color ?? "#888"} src={c?.avatar} size={40} />
      </div>
      <div className="min-w-0">
        <div className="text-sm leading-tight font-semibold break-words" style={{ color: c?.color }}>
          {c?.name ?? "Someone"}
        </div>
        <div className="text-[11px] text-muted">
          {attributeName(side.ability, rulesFor(c))} {fmtMod(side.mod)}
          {side.help && <span className="block text-ember/80">with {side.help}</span>}
        </div>
      </div>
      <Die value={side.roll} animate={animate} delay={delay} onLanded={onLanded} />
      <div className="w-8 text-center">
        <div className="text-[10px] uppercase tracking-wider text-muted">total</div>
        <div className={`font-display text-xl tabular-nums ${winner ? "text-amber-200" : "text-parchment/80"}`}>{animate && winner === null ? "…" : side.total}</div>
      </div>
    </div>
  );
}

/** An opposed roll as a card: both sides roll, then the verdict. */
export function ContestCard({ event: e, characters, fresh, delay = 0, onRemove }: { event: Contest; characters: Record<ID, Character>; fresh: boolean; delay?: number; onRemove?: () => void }) {
  const [landed, setLanded] = useState(fresh ? 0 : 2);
  const done = landed >= 2;
  const a = characters[e.actorId];
  const t = characters[e.targetId];
  const start = delay * 1000;
  return (
    <motion.div
      initial={fresh ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      className="group/card relative mt-2 max-w-2xl rounded-xl border border-ember/25 bg-ink-950/60 p-3 font-sans"
    >
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ember/90">
        {e.label === SPOT ? <Eye size={12} /> : <Swords size={12} />} {e.label}
        <span className="font-normal normal-case tracking-normal text-muted">· opposed roll, ties go to {t?.name ?? "the target"}</span>
        {onRemove && (
          <button className="ml-auto hidden rounded-full p-0.5 text-muted hover:bg-white/10 group-hover/card:inline-flex" title="Undo this roll" onClick={onRemove}>
            <X size={12} />
          </button>
        )}
      </div>
      <div className="flex items-center gap-3">
        <Side c={a} side={e.actor} animate={fresh} delay={start} onLanded={() => setLanded((n) => n + 1)} winner={done ? e.won : null} align="left" />
        <span className="shrink-0 font-display text-sm text-muted">vs</span>
        <Side c={t} side={e.target} animate={fresh} delay={start + 450} onLanded={() => setLanded((n) => n + 1)} winner={done ? !e.won : null} align="right" />
      </div>
      <motion.div
        initial={false}
        animate={{ opacity: done ? 1 : 0, y: done ? 0 : 4 }}
        className={`mt-2 text-center text-sm ${e.won ? "text-amber-200" : "text-sky-200"}`}
      >
        {e.label === SPOT ? (e.won ? `${a?.name ?? "They"} spots them first.` : "Nobody saw them coming.") : e.label === "Get away" ? (e.won ? `${a?.name ?? "They"} gets away.` : `${t?.name ?? "They"} cuts them off.`) : e.won ? `${a?.name ?? "They"} wins: it succeeds against ${t?.name ?? "them"}.` : `${t?.name ?? "They"} resists.`}
      </motion.div>
    </motion.div>
  );
}
