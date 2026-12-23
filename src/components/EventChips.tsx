import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { AlertCircle, Backpack, Hourglass, Mountain, Coins, Dices, ScrollText, Star, Droplet, Gauge, Heart, HeartHandshake, MapPin, Shirt, Skull, Sparkles, Swords, UserRound, UsersRound, X, Store, CloudSun, PartyPopper, Box } from "lucide-react";
import { useChatCharacters } from "./useChatCharacters";
import type { GameEvent, ID } from "../types";
import { useStore } from "../store";
import { effectDoes, effectLasts, quiet, rulesFor } from "../lib/rules";
import { applyEvent, deriveStates, describeEvent, resourceDef } from "../lib/mechanics";
import { BIG_CHANGE, scoreOf } from "../lib/relations";
import { RelationCard } from "./RelationCard";
import { QuestOfferCard } from "./QuestPanel";
import { ShopCard } from "./ShopCard";
import { HoldCard } from "./HoldCard";
import { ContestCard } from "./ContestCard";
import { HolidayCard } from "./HolidayCard";
import { SkyCard } from "./SkyCard";
import { CombatBanner } from "./CombatCard";

const STYLE: Record<GameEvent["type"], { icon: typeof Dices; cls: string }> = {
  roll: { icon: Dices, cls: "border-ember/30 bg-ember/10 text-amber-200" },
  contest: { icon: Swords, cls: "border-ember/30 bg-ember/10 text-amber-200" },
  hp: { icon: Heart, cls: "border-rose-400/30 bg-rose-500/10 text-rose-200" },
  mana: { icon: Droplet, cls: "border-arcane/30 bg-arcane/10 text-violet-200" },
  resource: { icon: Gauge, cls: "border-arcane/30 bg-arcane/10 text-violet-200" },
  item: { icon: Backpack, cls: "border-sky-400/25 bg-sky-500/10 text-sky-200" },
  coins: { icon: Coins, cls: "border-yellow-400/30 bg-yellow-500/10 text-yellow-100" },
  xp: { icon: Star, cls: "border-amber-300/35 bg-amber-400/10 text-amber-100" },
  equip: { icon: Shirt, cls: "border-sky-400/25 bg-sky-500/10 text-sky-200" },
  condition: { icon: Sparkles, cls: "border-amber-300/25 bg-amber-300/10 text-amber-100" },
  scene: { icon: UserRound, cls: "border-teal-300/25 bg-teal-400/10 text-teal-100" },
  monster: { icon: Skull, cls: "border-rose-400/30 bg-rose-950/40 text-rose-200" },
  crowd: { icon: UsersRound, cls: "border-white/12 bg-white/5 text-zinc-300" },
  move: { icon: MapPin, cls: "border-emerald-400/25 bg-emerald-500/10 text-emerald-200" },
  relation: { icon: HeartHandshake, cls: "border-pink-300/25 bg-pink-400/10 text-pink-100" },
  quest: { icon: ScrollText, cls: "border-orange-300/30 bg-orange-400/10 text-orange-100" },
  effect: { icon: Sparkles, cls: "border-amber-300/25 bg-amber-300/10 text-amber-100" },
  clock: { icon: Hourglass, cls: "" },
  note: { icon: AlertCircle, cls: "border-white/10 bg-white/5 text-muted" },
  time: { icon: Hourglass, cls: "border-indigo-300/25 bg-indigo-400/10 text-indigo-100" },
  combat: { icon: Swords, cls: "border-rose-400/30 bg-rose-500/10 text-rose-200" },
  sky: { icon: CloudSun, cls: "border-sky-300/25 bg-sky-400/10 text-sky-100" },
  holiday: { icon: PartyPopper, cls: "border-ember/30 bg-ember/10 text-amber-200" },
  shop: { icon: Store, cls: "border-yellow-400/30 bg-yellow-500/10 text-yellow-100" },
  trade: { icon: Store, cls: "border-yellow-400/30 bg-yellow-500/10 text-yellow-100" },
  stunt: { icon: Mountain, cls: "border-ember/30 bg-ember/10 text-amber-200" },
  thing: { icon: Box, cls: "border-amber-600/35 bg-amber-700/15 text-amber-200" },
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

const isBig = (e: GameEvent): e is Extract<GameEvent, { type: "relation" }> => e.type === "relation" && Math.abs(e.delta) >= BIG_CHANGE;

/**
 * Scores right before each big relationship change in this message, so its
 * card can show "before → after". Replays the chat up to here.
 */
function useScoresBefore(chatId: ID | undefined, messageId: ID | undefined, events: GameEvent[]): Record<number, number> {
  const chat = useStore((s) => (chatId ? s.chats[chatId] : undefined));
  const characters = useChatCharacters(chatId);
  const big = events.some(isBig);
  return useMemo(() => {
    const at = chat?.messages.findIndex((m) => m.id === messageId) ?? -1;
    if (!chat || at < 0 || !big) return {};
    const states = deriveStates(chat, characters, at);
    const out: Record<number, number> = {};
    events.forEach((e, i) => {
      if (isBig(e)) out[i] = scoreOf(states, e.actorId, e.targetId);
      applyEvent(states, e, characters);
    });
    return out;
  }, [chat, characters, messageId, events, big]);
}

/** What's in something that was opened: shown under the latest look into it, as long as it's in reach. */
function LookInside({ chatId, messageId, thingId, fresh }: { chatId: ID; messageId: ID; thingId: ID; fresh: boolean }) {
  const latest = useStore((s) => {
    const all = s.chats[chatId]?.messages ?? [];
    for (let i = all.length - 1; i >= 0; i--) if (all[i].swipes[all[i].activeSwipe]?.events?.some((e) => e.type === "thing" && e.change === "set" && e.look && e.thingId === thingId)) return all[i].id;
    return undefined;
  });
  return latest === messageId ? <HoldCard chatId={chatId} holdId={thingId} fresh={fresh} /> : null;
}

export function EventChips({
  events,
  fresh,
  onRemove,
  chatId,
  messageId,
}: {
  events: GameEvent[];
  fresh: boolean;
  onRemove?: (index: number) => void;
  /** Needed to show big relationship changes as cards with before/after scores. */
  chatId?: ID;
  messageId?: ID;
}) {
  const characters = useChatCharacters(chatId);
  const before = useScoresBefore(chatId, messageId, events);
  if (!events.length) return null;
  const cards = events.map((e, i) => [e, i] as const).filter(([e]) => isBig(e) && chatId);
  // Everything after a fight's end came of it: it goes under that card.
  const over = events.findIndex((e) => e.type === "combat" && e.change === "end");
  const chips = (from: number, to: number, cls = "mt-2") => (
    <div className={`${cls} flex flex-wrap gap-1.5`}>
      {events.map((e, i) => {
        if (i < from || i >= to) return null;
        if (isBig(e) && chatId) return null;
        // Bars drifting with the hours show in the panel; a line for each would drown the rest.
        if (quiet(e)) return null;
        // Offers and contests show as cards below.
        if (e.type === "quest" && e.change === "offer" && chatId && messageId) return null;
        if (e.type === "contest" || (e.type === "combat" && (e.change === "start" || e.change === "end")) || ((e.type === "sky" || e.type === "holiday") && chatId)) return null;
        // The shop card shows the visit; a trade's coins and items have their own chips.
        if ((e.type === "shop" && e.change === "open" && chatId && messageId) || e.type === "trade") return null;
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
            className={`event-chip group/chip inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-sans text-xs ${cls}`}
            style={tint}
            title={e.type === "roll" ? `Dice: [${e.rolls.join(", ")}]${e.modifier ? ` ${e.modifier > 0 ? "+" : ""}${e.modifier}` : ""}` : e.type === "effect" && e.change === "start" ? `${effectDoes(e.effect, rulesFor(characters[e.actorId]))}. Lasts ${effectLasts(e.effect, rulesFor(characters[e.actorId]))}.` : undefined}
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
  return (
    <>
    {over !== 0 && chips(0, over < 0 ? events.length : over)}
    {chatId &&
      messageId &&
      events.map((e, i) =>
        e.type === "quest" && e.change === "offer" ? (
          <QuestOfferCard key={`offer-${i}`} chatId={chatId} messageId={messageId} event={e} fresh={fresh} />
        ) : e.type === "shop" && e.change === "open" ? (
          <ShopCard key={`shop-${i}`} chatId={chatId} messageId={messageId} event={e} fresh={fresh} />
        ) : e.type === "thing" && e.change === "set" && e.look ? (
          <LookInside key={`look-${i}`} chatId={chatId} messageId={messageId} thingId={e.thingId} fresh={fresh} />
        ) : null,
      )}
    {events.map((e, i) =>
      e.type === "contest" ? (
        <ContestCard key={`contest-${i}`} event={e} characters={characters} fresh={fresh} delay={fresh ? i * 0.12 : 0} onRemove={onRemove ? () => onRemove(i) : undefined} />
      ) : null,
    )}
    {cards.map(([e, i]) => (
      <RelationCard
        key={`card-${i}`}
        event={e as Extract<GameEvent, { type: "relation" }>}
        before={before[i] ?? 0}
        fresh={fresh}
        delay={fresh ? i * 0.12 : 0}
        onRemove={onRemove ? () => onRemove(i) : undefined}
      />
    ))}
    {events.map((e, i) => (e.type === "combat" && (e.change === "start" || e.change === "end") ? <CombatBanner key={`combat-${i}`} event={e} fresh={fresh}>{i === over && over < events.length - 1 && chips(over + 1, events.length, "mt-2.5 border-t border-white/8 pt-2.5")}</CombatBanner> : null))}
    {chatId && events.map((e, i) => (e.type === "sky" ? <SkyCard key={`sky-${i}`} event={e} chatId={chatId} fresh={fresh} /> : e.type === "holiday" ? <HolidayCard key={`holiday-${i}`} event={e} fresh={fresh} /> : null))}
    </>
  );
}
