import { motion } from "motion/react";
import { ArrowDown, ArrowUp, Heart, HeartCrack, HeartHandshake, Meh, ThumbsDown, X } from "lucide-react";
import type { Character, GameEvent, ID } from "../types";
import { useStore } from "../store";
import { PLAYER, tierOf } from "../lib/relations";
import { Avatar } from "./Avatar";

const MOOD_ICON = { hate: HeartCrack, dislike: ThumbsDown, neutral: Meh, like: HeartHandshake, love: Heart };

/** Who `id` is, for the card: a character, or the player's persona. */
function usePerson(id: ID, characters: Record<ID, Character>) {
  const persona = useStore((s) => (id === PLAYER ? s.settings.persona : undefined));
  const c = id === PLAYER ? undefined : (characters[id] as Character | undefined);
  if (id === PLAYER) return { name: persona?.name || "You", color: persona?.color || "#e8a33d", avatar: persona?.avatar };
  return c ? { name: c.name, color: c.color, avatar: c.avatar } : { name: "Someone", color: "#9d93a8", avatar: undefined };
}

/**
 * A big change in how one character feels about another (or about you):
 * both faces, the new standing, the score before and after, and why.
 */
export function RelationCard({
  event,
  characters,
  before,
  fresh,
  delay = 0,
  onRemove,
}: {
  event: Extract<GameEvent, { type: "relation" }>;
  characters: Record<ID, Character>;
  before: number;
  fresh: boolean;
  delay?: number;
  onRemove?: () => void;
}) {
  const from = usePerson(event.actorId, characters);
  const to = usePerson(event.targetId, characters);
  const after = Math.max(-100, Math.min(100, before + event.delta));
  const tier = tierOf(after);
  const Icon = MOOD_ICON[tier.mood];
  const up = event.delta > 0;
  return (
    <motion.div
      initial={fresh ? { opacity: 0, y: 10, scale: 0.96 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ delay, type: "spring", stiffness: 360, damping: 26 }}
      className="group/card relative mt-2 w-full max-w-md rounded-2xl border border-white/8 bg-ink-950/70 p-3 text-left font-sans shadow-[0_8px_30px_-14px_rgba(0,0,0,0.9)]"
      style={{ borderColor: `${tier.color}33` }}
    >
      <div className="flex items-center gap-3">
        <div className="flex shrink-0 items-center">
          <Avatar name={from.name} color={from.color} src={from.avatar} size={44} />
          <div className="-ml-4 rounded-full ring-2 ring-ink-950">
            <Avatar name={to.name} color={to.color} src={to.avatar} size={44} />
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-display text-[15px] leading-snug text-parchment">
            {from.name}'s relationship with {event.targetId === PLAYER && to.name === "You" ? "you" : to.name}{" "}
            <span style={{ color: up ? "#86efac" : "#fb7185" }}>{up ? "improved" : "worsened"}</span>
          </div>
          <div className="mt-1 flex items-center gap-2 text-sm">
            <Icon size={15} style={{ color: tier.color }} />
            <span style={{ color: tier.color }}>{tier.label}</span>
            <span className="tabular-nums text-muted/70">{before}</span>
            <span className="text-muted/50">→</span>
            <span className="tabular-nums text-parchment">{after}</span>
            <span className={`inline-flex items-center tabular-nums ${up ? "text-emerald-300" : "text-rose-300"}`}>
              {up ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
              {Math.abs(event.delta)}
            </span>
          </div>
        </div>
      </div>
      {event.reason && <p className="mt-2 font-serif text-sm italic leading-relaxed text-muted">{event.reason}</p>}
      {onRemove && (
        <button
          className="absolute top-2 right-2 hidden rounded-full p-1 text-muted opacity-60 hover:bg-white/10 hover:opacity-100 group-hover/card:inline-flex"
          title="Undo this change"
          onClick={onRemove}
        >
          <X size={12} />
        </button>
      )}
    </motion.div>
  );
}
