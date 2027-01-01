import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { AlertCircle, Backpack, Hourglass, Mountain, Coins, Dices, ScrollText, Star, Droplet, Gauge, Heart, HeartHandshake, MapPin, Shirt, Skull, Sparkles, Swords, UserRound, UsersRound, X, Store, CloudSun, PartyPopper, Box } from "lucide-react";
import { useChatCharacters, useRealCharacters } from "./useChatCharacters";
import type { GameEvent, ID } from "../types";
import { useStore } from "../store";
import { useVeil } from "./useVeil";
import { glimpseText, type Glimpse } from "../lib/strangers";
import type { Character } from "../types";
import { effectDoes, effectLasts, quiet, rulesFor } from "../lib/rules";
import { applyEvent, deriveStates, describeEvent, resourceDef, whoNoticed } from "../lib/mechanics";
import { BIG_CHANGE, scoreOf } from "../lib/relations";
import { RelationCard } from "./RelationCard";
import { QuestOfferCard } from "./QuestPanel";
import { ShopCard } from "./ShopCard";
import { PocketCard } from "./PocketCard";
import { HoldCard } from "./HoldCard";
import { ContestCard } from "./ContestCard";
import { HolidayCard } from "./HolidayCard";
import { SkyCard } from "./SkyCard";
import { GatherCard } from "./GatherCard";
import { isGo } from "../lib/gathering";
import { Eye, EyeOff, Gem, HandGrab, GraduationCap, Hammer, Pickaxe, Power, Lock, Search, TrendingUp } from "lucide-react";
import { CombatBanner } from "./CombatCard";

const STYLE: Record<GameEvent["type"], { icon: typeof Dices; cls: string }> = {
  roll: { icon: Dices, cls: "text-amber-400" },
  contest: { icon: Swords, cls: "text-amber-400" },
  hp: { icon: Heart, cls: "text-rose-400" },
  mana: { icon: Droplet, cls: "text-violet-400" },
  resource: { icon: Gauge, cls: "text-violet-400" },
  item: { icon: Backpack, cls: "text-sky-400" },
  wear: { icon: Gauge, cls: "text-slate-400" },
  switch: { icon: Power, cls: "text-sky-400" },
  coins: { icon: Coins, cls: "text-yellow-400" },
  xp: { icon: Star, cls: "text-amber-400" },
  grow: { icon: TrendingUp, cls: "text-amber-400" },
  train: { icon: TrendingUp, cls: "text-amber-400" },
  uses: { icon: Hourglass, cls: "text-sky-400" },
  learn: { icon: GraduationCap, cls: "text-amber-400" },
  equip: { icon: Shirt, cls: "text-sky-400" },
  condition: { icon: Sparkles, cls: "text-amber-400" },
  scene: { icon: UserRound, cls: "text-teal-400" },
  monster: { icon: Skull, cls: "text-rose-400" },
  sneak: { icon: EyeOff, cls: "text-emerald-300" },
  glimpse: { icon: Eye, cls: "text-sky-300" },
  caught: { icon: Eye, cls: "text-rose-300" },
  invite: { icon: UsersRound, cls: "text-teal-400" },
  pocket: { icon: HandGrab, cls: "text-rose-300" },
  notice: { icon: Eye, cls: "text-amber-300" },
  hours: { icon: UsersRound, cls: "text-zinc-300" },
  assist: { icon: UsersRound, cls: "text-zinc-300" },
  spawn: { icon: UsersRound, cls: "text-zinc-300" },
  crowd: { icon: UsersRound, cls: "text-zinc-300" },
  move: { icon: MapPin, cls: "text-emerald-400" },
  relation: { icon: HeartHandshake, cls: "text-pink-400" },
  quest: { icon: ScrollText, cls: "text-orange-400" },
  effect: { icon: Sparkles, cls: "text-amber-400" },
  clock: { icon: Hourglass, cls: "" },
  death: { icon: Skull, cls: "text-rose-400" },
  note: { icon: AlertCircle, cls: "text-muted" },
  time: { icon: Hourglass, cls: "text-indigo-400" },
  combat: { icon: Swords, cls: "text-rose-400" },
  sky: { icon: CloudSun, cls: "text-sky-400" },
  holiday: { icon: PartyPopper, cls: "text-amber-400" },
  shop: { icon: Store, cls: "text-yellow-400" },
  identify: { icon: Search, cls: "text-amber-400" },
  recipe: { icon: ScrollText, cls: "text-amber-400" },
  gather: { icon: Pickaxe, cls: "text-amber-400" },
  craft: { icon: Hammer, cls: "text-amber-400" },
  rework: { icon: Gem, cls: "text-amber-400" },
  lift: { icon: Sparkles, cls: "text-emerald-400" },
  trade: { icon: Store, cls: "text-yellow-400" },
  stunt: { icon: Mountain, cls: "text-amber-400" },
  place: { icon: MapPin, cls: "text-emerald-400" },
  access: { icon: Lock, cls: "text-ember" },
  thing: { icon: Box, cls: "text-amber-400" },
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

/** The dice behind a try at staying unseen. */
const sneakTitle = (e: Extract<GameEvent, { type: "sneak" }>) => {
  const sign = (n: number) => (n < 0 ? `${n}` : `+${n}`);
  return e.total === undefined ? undefined : [`${e.roll} ${sign(e.mod ?? 0)} = ${e.total}`, ...(e.odds ?? []).map((o) => `${sign(o.n)} ${o.why}`), ...(e.watch ?? []).map((w) => `${w.name}: ${w.roll} ${sign(w.mod)} = ${w.total}`)].join("\n");
};

const glimpseTitle = (e: Glimpse, characters: Record<ID, Character>) =>
  e.total === undefined
    ? undefined
    : [`Perception: ${e.roll} ${(e.mod ?? 0) < 0 ? e.mod : `+${e.mod ?? 0}`} = ${e.total}`, ...(e.seen.length > 1 ? e.seen.map((s) => `${s.named ? characters[s.id]?.name ?? s.name : s.as}: ${TOLD[s.depth ?? 0]}`) : [])].join("\n");
const TOLD = ["little", "something", "a lot", "everything"];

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
  auto = false,
}: {
  events: GameEvent[];
  /** Only what came about by itself, for the card of its own (AutoCard). */
  auto?: boolean;
  fresh: boolean;
  onRemove?: (index: number) => void;
  /** Needed to show big relationship changes as cards with before/after scores. */
  chatId?: ID;
  messageId?: ID;
}) {
  const characters = useChatCharacters(chatId);
  const veil = useVeil(chatId);
  // A name on its own, without "the".
  const asCard = (n: string) => characters[Object.values(real).find((c) => c.name === n)?.id ?? ""]?.name ?? n;
  // Told with the real names, for the veil to take out what nobody has given.
  const real = useRealCharacters(chatId);
  const before = useScoresBefore(chatId, messageId, events);
  if (!events.some((e) => !!e.auto === auto)) return null;
  const cards = events.map((e, i) => [e, i] as const).filter(([e]) => isBig(e) && chatId);
  // Everything after a fight's end came of it: it goes under that card.
  const gathered = events.some(isGo);
  const spots = [...new Set(events.flatMap((e) => (e.type === "gather" ? [e.thingId] : [])))];
  const over = events.findIndex((e) => e.type === "combat" && e.change === "end");
  const chips = (from: number, to: number, cls = "mt-2") => (
    <div className={`${cls} flex flex-wrap gap-x-4 gap-y-1`}>
      {events.map((e, i) => {
        if (i < from || i >= to || !!e.auto !== auto) return null;
        if (isBig(e) && chatId) return null;
        // Bars drifting with the hours show in the panel; a line for each would drown the rest.
        if (quiet(e) || (e.type === "glimpse" && !glimpseText(e))) return null;
        // Offers and contests show as cards below.
        if (e.type === "quest" && e.change === "offer" && chatId && messageId) return null;
        if (e.type === "contest" || (e.type === "combat" && (e.change === "start" || e.change === "end")) || ((e.type === "sky" || e.type === "holiday") && chatId)) return null;
        // The shop card shows the visit; a trade's coins and items have their own chips.
        if ((e.type === "shop" && e.change === "open" && chatId && messageId) || e.type === "trade") return null;
        // The gathering card has the rolls, the time and what came of it.
        if (e.type === "gather" && chatId && messageId) return null;
        if (gathered && ((e.type === "roll" && e.label.startsWith("Gather from ")) || (e.type === "time" && e.reason.startsWith("gathering from ")))) return null;
        const { icon: Icon, cls } = STYLE[e.type];
        const told = e.type === "sneak" && e.on ? whoNoticed(e, "you") : "";
        const text = veil.hide(told ? told.charAt(0).toUpperCase() + told.slice(1) : describeEvent(e, real));
        // Custom bars use their own color.
        const bar = e.type === "resource" || e.type === "mana" ? characters[e.actorId] && resourceDef(characters[e.actorId], e.type === "mana" ? "mana" : e.key) : undefined;
        const tint = bar ? { color: bar.color } : undefined;
        return (
          <motion.span
            key={`${i}-${e.type}`}
            initial={fresh ? { opacity: 0, y: 6, scale: 0.9 } : false}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ delay: fresh ? i * 0.12 : 0, type: "spring", stiffness: 420, damping: 26 }}
            className="event-chip group/chip inline-flex items-start gap-1.5 py-0.5 text-left font-sans text-xs text-parchment/70 not-italic"
            title={e.type === "sneak" ? sneakTitle(e) : e.type === "glimpse" ? glimpseTitle(e, real) : e.type === "roll" ? `Dice: [${e.rolls.join(", ")}]${e.modifier ? ` ${e.modifier > 0 ? "+" : ""}${e.modifier}` : ""}` : e.type === "effect" && e.change === "start" ? `${effectDoes(e.effect, rulesFor(characters[e.actorId]))}. Lasts ${effectLasts(e.effect, rulesFor(characters[e.actorId]))}.` : undefined}
          >
            <Icon size={12} className={`mt-0.5 shrink-0 ${cls}`} style={tint} />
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
  if (auto) return chips(0, events.length, "justify-center");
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
        ) : e.type === "pocket" ? (
          <PocketCard key={`pocket-${i}`} chatId={chatId} messageId={messageId} event={e} fresh={fresh} />
        ) : e.type === "thing" && e.change === "set" && e.look ? (
          <LookInside key={`look-${i}`} chatId={chatId} messageId={messageId} thingId={e.thingId} fresh={fresh} />
        ) : null,
      )}
    {chatId && messageId && spots.map((id) => <GatherCard key={`gather-${id}`} chatId={chatId} messageId={messageId} thingId={id} events={events} fresh={fresh} />)}
    {events.map((e, i) =>
      e.type === "contest" ? (
        <ContestCard key={`contest-${i}`} event={e} characters={characters} fresh={fresh} delay={fresh ? i * 0.12 : 0} onRemove={onRemove ? () => onRemove(i) : undefined} />
      ) : null,
    )}
    {cards.map(([e, i]) => (
      <RelationCard
        key={`card-${i}`}
        event={e as Extract<GameEvent, { type: "relation" }>}
        characters={characters}
        before={before[i] ?? 0}
        fresh={fresh}
        delay={fresh ? i * 0.12 : 0}
        onRemove={onRemove ? () => onRemove(i) : undefined}
      />
    ))}
    {events.map((e, i) => (e.type === "combat" && (e.change === "start" || e.change === "end") ? <CombatBanner key={`combat-${i}`} event={{ ...e, foes: e.foes.map(asCard), beaten: e.beaten?.map(asCard) }} fresh={fresh}>{i === over && events.slice(over + 1).some((x) => !x.auto) && chips(over + 1, events.length, "mt-2.5 border-t border-white/8 pt-2.5")}</CombatBanner> : null))}
    {chatId && events.map((e, i) => (e.type === "sky" ? <SkyCard key={`sky-${i}`} event={e} chatId={chatId} fresh={fresh} /> : e.type === "holiday" ? <HolidayCard key={`holiday-${i}`} event={e} fresh={fresh} /> : null))}
    </>
  );
}

/** What came about by itself (a bar at its mark, an effect, a defect, something breaking): a card between the messages. */
export function AutoCard(props: { events: GameEvent[]; fresh: boolean; onRemove?: (index: number) => void; chatId: ID; messageId: ID }) {
  if (!props.events.some((e) => e.auto && !quiet(e))) return null;
  return (
    <motion.div
      data-auto={props.messageId}
      initial={props.fresh ? { opacity: 0, y: 8, scale: 0.97 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0 }}
      transition={{ type: "spring", stiffness: 320, damping: 28 }}
      className="flex justify-center px-6 py-2"
    >
      <div className="max-w-2xl rounded-2xl border border-ember/20 bg-ink-950/60 px-4 py-2">
        <EventChips {...props} auto />
      </div>
    </motion.div>
  );
}
