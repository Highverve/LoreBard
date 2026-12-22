import { callName } from "../lib/callname";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Coins, Handshake, LogOut, Minus, Store } from "lucide-react";
import type { GameEvent, ID, Item } from "../types";
import { useStore } from "../store";
import { deriveStates } from "../lib/mechanics";
import { playerOf } from "../lib/prompt";
import { buyPrice, sellPrice, shopVisit } from "../lib/shop";
import { rarityOf } from "../lib/items";
import { haggle, leaveShop, tradeGoods } from "../lib/engine";
import { Avatar } from "./Avatar";
import { ItemIconBox } from "./ItemDialog";
import { iconKey } from "../lib/items";
import { useChatCharacters } from "./useChatCharacters";

type Tile = Pick<Item, "name" | "description" | "kind" | "rarity" | "icon" | "dice" | "effect"> & { quantity: number; price: number; note?: string };

/**
 * A merchant's wares in the story: a grid to buy from, your pack to sell
 * from, haggling once a visit, and one Confirm for the whole basket.
 */
export function ShopCard({ chatId, messageId, event, fresh }: { chatId: ID; messageId: ID; event: Extract<GameEvent, { type: "shop"; change: "open" }>; fresh: boolean }) {
  const chat = useStore((s) => s.chats[chatId]);
  const settings = useStore((s) => s.settings);
  const busy = useStore((s) => s.generating !== null);
  const characters = useChatCharacters(chatId);
  const merchant = characters[event.merchantId];
  const [tab, setTab] = useState<"buy" | "sell">("buy");
  const [buy, setBuy] = useState<Record<string, number>>({});
  const [sell, setSell] = useState<Record<string, number>>({});

  const { visit, states, buyer } = useMemo(() => {
    if (!chat) return { visit: null, states: {}, buyer: undefined };
    const states = deriveStates(chat, characters);
    const at = chat.messages.findIndex((m) => m.id === messageId);
    return { visit: at >= 0 ? shopVisit(chat, at, states) : null, states, buyer: playerOf(chat, characters, settings).character };
  }, [chat, characters, messageId, settings]);

  if (!visit || !merchant) return null;
  const h = visit.haggled;
  const wares: Tile[] = visit.wares.map((w) => ({ ...w, price: buyPrice(w, h) }));
  const pack: Tile[] = (buyer ? states[buyer.id]?.inventory ?? [] : []).map((i) => ({
    ...i,
    price: sellPrice(i, h),
    note: i.kind === "quest" ? "Not for sale" : i.equipped ? "Take it off first" : undefined,
  }));
  const total = (list: Tile[], cart: Record<string, number>) => list.reduce((n, t) => n + (cart[t.name] ?? 0) * t.price, 0);
  const cost = total(wares, buy);
  const gain = total(pack, sell);
  const net = gain - cost;
  const purse = buyer ? states[buyer.id]?.coins ?? 0 : 0;
  const till = states[merchant.id]?.coins ?? 0;
  const count = (cart: Record<string, number>) => Object.values(cart).reduce((n, x) => n + x, 0);
  const problem = !buyer
    ? "Pick who you play first"
    : net < 0 && -net > purse
      ? `You have ${purse} coins`
      : net > 0 && net > till
        ? `${callName(merchant.name)} has only ${till} coins`
        : null;
  const lines = (cart: Record<string, number>) => Object.entries(cart).filter(([, q]) => q > 0).map(([name, quantity]) => ({ name, quantity }));
  const confirm = async () => {
    const b = lines(buy);
    const s = lines(sell);
    setBuy({});
    setSell({});
    await tradeGoods(chatId, messageId, b, s);
  };

  // Closed: a short summary of the visit.
  if (!visit.open) {
    const n = visit.trades.length;
    return (
      <div className="mt-2 flex max-w-2xl items-center gap-2.5 rounded-xl border border-yellow-400/15 bg-ink-950/50 px-3 py-2 font-sans text-xs text-muted">
        <Store size={14} className="text-yellow-300/70" />
        {merchant.name}'s wares · {n ? `${n} trade${n === 1 ? "" : "s"}` : "nothing traded"} · closed{visit.closedBy ? `: ${visit.closedBy}` : ""}
      </div>
    );
  }

  const list = tab === "buy" ? wares : pack;
  const cart = tab === "buy" ? buy : sell;
  const setCart = tab === "buy" ? setBuy : setSell;
  const add = (t: Tile, d: number) => setCart((c) => ({ ...c, [t.name]: Math.max(0, Math.min(t.quantity, (c[t.name] ?? 0) + d)) }));

  return (
    <motion.div
      initial={fresh ? { opacity: 0, y: 8, scale: 0.97 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      className="mt-2 w-[42rem] max-w-full rounded-xl border border-yellow-400/25 bg-ink-950/70 p-3 text-left font-sans not-italic"
    >
      {/* Who, purses, haggling */}
      <div className="flex items-center gap-2.5">
        <Avatar name={merchant.name} color={merchant.color} src={merchant.avatar} size={36} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-yellow-300/80">
            <Store size={12} /> Trading
          </div>
          <div className="truncate font-display text-lg leading-tight text-parchment">{merchant.name}</div>
        </div>
        <div className="flex flex-col items-end gap-0.5 text-[11px] text-muted">
          <span className="flex items-center gap-1" title="Your coins">
            You <Coins size={11} className="text-yellow-300/80" /> <span className="tabular-nums text-yellow-100">{purse.toLocaleString()}</span>
          </span>
          <span className="flex items-center gap-1" title={`${merchant.name}'s coins: what they can pay for what you sell`}>
            {callName(merchant.name)} <Coins size={11} className="text-yellow-300/80" /> <span className="tabular-nums text-yellow-100">{till.toLocaleString()}</span>
          </span>
        </div>
      </div>

      {/* Tabs and haggling */}
      <div className="mt-3 flex items-center gap-2">
        <div className="flex rounded-lg bg-ink-900/80 p-0.5 text-xs">
          {(["buy", "sell"] as const).map((k) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`rounded-md px-3 py-1 transition-colors ${tab === k ? "bg-yellow-300 text-ink-950" : "text-muted hover:text-parchment"}`}
            >
              <span>
                {k === "buy" ? "Their wares" : "Your pack"}
                {count(k === "buy" ? buy : sell) > 0 && ` · ${count(k === "buy" ? buy : sell)}`}
              </span>
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1.5 text-[11px]">
          {h === undefined ? (
            <button
              className="btn-ghost border border-white/8 px-2 py-1 text-xs"
              disabled={busy || !buyer}
              title={`Charisma against ${merchant.name}'s ${merchant.stats.abilities.wis > merchant.stats.abilities.cha ? "Wisdom" : "Charisma"}. Win: better prices for this visit. Lose: worse ones. Once a visit.`}
              onClick={() => void haggle(chatId, messageId)}
            >
              <Handshake size={13} /> Haggle
            </button>
          ) : (
            <span className={h ? "text-emerald-300" : "text-rose-300"}>{h ? "Haggled: better prices" : "Haggled badly: worse prices"}</span>
          )}
          <button className="btn-ghost px-2 py-1 text-xs" disabled={busy} title="Done trading" onClick={() => leaveShop(chatId, messageId)}>
            <LogOut size={13} /> Done
          </button>
        </div>
      </div>

      {/* The grid */}
      <div className="mt-2.5 grid h-72 auto-rows-min grid-cols-5 gap-2 overflow-y-auto pr-1">
        {list.length === 0 && (
          <div className="col-span-5 py-6 text-center text-xs text-muted">{tab === "buy" ? `${merchant.name} has nothing left to sell.` : "Your pack is empty."}</div>
        )}
        {list.map((t) => {
          const n = cart[t.name] ?? 0;
          const r = rarityOf(t.rarity);
          const blocked = tab === "sell" && !!t.note;
          return (
            <div key={t.name} className="group/tile relative">
              <button
                disabled={blocked || n >= t.quantity}
                onClick={() => add(t, 1)}
                title={[t.name, `${r.label} ${t.kind}${t.dice ? `, ${t.dice}` : ""}${t.effect ? `, ${t.effect}` : ""}`, t.description, t.note].filter(Boolean).join("\n")}
                className={`flex w-full flex-col items-center gap-1 rounded-xl border p-2 transition ${n ? "border-yellow-300/70 bg-yellow-300/10" : `${r.border} bg-ink-900/60 hover:bg-white/5`} ${blocked ? "opacity-40" : ""} disabled:cursor-default`}
              >
                <ItemIconBox icon={t.icon ?? chat?.itemIcons?.[iconKey(t.name)]} size={52} />
                <span className={`line-clamp-2 min-h-[2lh] text-center text-[11px] leading-tight ${r.text}`}>{t.name}</span>
                <span className="flex items-center gap-1 text-[11px] tabular-nums text-yellow-100">
                  <Coins size={10} className="text-yellow-300/80" />
                  {blocked ? "—" : t.price.toLocaleString()}
                </span>
              </button>
              {t.quantity > 1 && <span className="pointer-events-none absolute top-1 left-1.5 text-[10px] text-muted tabular-nums">×{t.quantity}</span>}
              <AnimatePresence>
                {n > 0 && (
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    exit={{ scale: 0 }}
                    className="pointer-events-none absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-yellow-300 text-[11px] font-bold text-ink-950 tabular-nums"
                  >
                    {n}
                  </motion.span>
                )}
              </AnimatePresence>
              {n > 0 && (
                <button className="absolute top-1 right-5 hidden rounded-full bg-ink-950/80 p-0.5 text-muted hover:text-parchment group-hover/tile:block" title="One less" onClick={() => add(t, -1)}>
                  <Minus size={11} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* The basket */}
      <div className="mt-3 flex items-center gap-3 border-t border-white/6 pt-2.5 text-xs">
        <div className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-muted">
          {cost > 0 && <span>Buying {count(buy)} for <span className="text-yellow-100 tabular-nums">{cost.toLocaleString()}</span></span>}
          {gain > 0 && <span>Selling {count(sell)} for <span className="text-yellow-100 tabular-nums">{gain.toLocaleString()}</span></span>}
          {(cost > 0 || gain > 0) && (
            <span className={`font-semibold ${net < 0 ? "text-rose-200" : net > 0 ? "text-emerald-200" : "text-parchment"}`}>
              {net < 0 ? `You pay ${(-net).toLocaleString()}` : net > 0 ? `You get ${net.toLocaleString()}` : "Even swap"}
            </span>
          )}
          {!cost && !gain && <span>Click things to add them. Sell from your pack in the same trade.</span>}
          {problem && (cost > 0 || gain > 0) && <span className="text-rose-300">{problem}</span>}
        </div>
        <button className="btn-primary px-3 py-1.5 text-sm" disabled={busy || (!cost && !gain) || !!problem} onClick={() => void confirm()}>
          <Check size={14} /> Trade
        </button>
      </div>
    </motion.div>
  );
}
