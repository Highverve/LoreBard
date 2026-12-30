import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Archive, Check, Coins, DoorClosed, Footprints, PackageOpen, Skull, Users, X } from "lucide-react";
import type { ID, Item, Ware } from "../types";
import { workText } from "../lib/enchant";
import { rulesOf } from "../lib/rules";
import { barText, tileBars } from "./ItemBars";
import { useStore } from "../store";
import { deriveStates, reach } from "../lib/mechanics";
import { bodyIn, deriveThings, isGround } from "../lib/things";
import { iconOf } from "../lib/items";
import { coinShares, picksFrom } from "../lib/share";
import { fightOf } from "../lib/combat";
import { playerOf } from "../lib/prompt";
import { letOthersPick, swapWith, useThing as actOn } from "../lib/engine";
import { ItemTile, type TileItem } from "./ItemTile";
import { Modal } from "./PortraitGrid";
import { useVeil } from "./useVeil";
import { useChatCharacters } from "./useChatCharacters";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * What's in a chest, on the ground or on a body, and your own pack beside it:
 * take what you want, leave what you don't, in one go. Shows nothing once you
 * can't reach it any more.
 */
export function HoldCard({ chatId, holdId, fresh, onClose }: { chatId: ID; holdId: ID; fresh?: boolean; onClose?: () => void }) {
  const chat = useStore((s) => s.chats[chatId]);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const settings = useStore((s) => s.settings);
  const busy = useStore((s) => s.generating !== null);
  const characters = useChatCharacters(chatId);
  const ground = isGround(holdId);
  const body = bodyIn(holdId);
  const veil = useVeil(chatId);
  /** As it may be shown; it stays itself underneath. */
  const shown = (i: Item | Ware): TileItem => (veil.hides(i.name) ? { ...veil.item(i), name: i.name, as: veil.item(i).name } : { ...i, strip: tileBars(i, rulesOf(world)), state: [workText(i, rulesOf(world)), barText(i, rulesOf(world))].filter(Boolean).join("\n") });
  const [picked, setTab] = useState<"there" | "pack" | null>(null);
  const [take, setTake] = useState<Record<string, number>>({});
  const [put, setPut] = useState<Record<string, number>>({});
  /** Coins to take, or to leave there. */
  const [coins, setCoins] = useState<{ there: number; pack: number }>({ there: 0, pack: 0 });

  const { from, me, pack, purse } = useMemo(() => {
    const none = { from: null, me: undefined, pack: [], purse: 0 };
    if (!chat) return none;
    const states = deriveStates(chat, characters);
    const me = playerOf(chat, characters, settings).character;
    const st = me && states[me.id];
    try {
      return { from: reach({ chat, characters, world, states }, deriveThings(chat, world), holdId), me, pack: st?.inventory ?? [], purse: st?.coins ?? 0 };
    } catch {
      return none;
    }
  }, [chat, characters, world, settings, holdId]);

  /** What the others would take now. */
  const theirs = useMemo(() => (chat && from && !fightOf(chat) ? [...picksFrom({ chat, characters, world }, holdId, true).map((p) => ({ who: p.who.name, what: p.item })), ...coinShares({ chat, characters, world }, holdId, true).map((x) => ({ who: x.who.name, what: `${x.coins} coins` }))] : []), [chat, characters, world, holdId, from]);

  if (!from) return null;
  // Nothing lies there: you came to leave something.
  const tab = picked ?? (onClose && !from.items.length && !from.coins ? "pack" : "there");
  const there: TileItem[] = from.items.map(shown);
  const mine: TileItem[] = pack.map((i) => ({ ...shown(i), note: i.equipped ? "In use: it comes off if you leave it" : undefined }));
  const list = tab === "there" ? there : mine;
  const cart = tab === "there" ? take : put;
  const setCart = tab === "there" ? setTake : setPut;
  const add = (t: TileItem, d: number) => setCart((c) => ({ ...c, [t.name]: Math.max(0, Math.min(t.quantity, (c[t.name] ?? 0) + d)) }));
  const lines = (cart: Record<string, number>) => Object.entries(cart).filter(([, q]) => q > 0).map(([name, quantity]) => ({ name, quantity }));
  const count = (cart: Record<string, number>) => Object.values(cart).reduce((n, x) => n + x, 0);
  const got = Math.min(coins.there, from.coins);
  const left = Math.min(coins.pack, purse);
  const nothing = !count(take) && !count(put) && !got && !left;
  const settle = (t: typeof take, p: typeof put, c: number) => {
    setTake({});
    setPut({});
    setCoins({ there: 0, pack: 0 });
    swapWith(chatId, holdId, lines(t), lines(p), c);
  };
  // A chest can be shut again from here.
  const closes = !ground && !body && deriveThings(chat!, world).things.some((t) => t.thing.id === holdId && t.thing.opens && t.open);
  const Icon = ground ? Footprints : body ? Skull : PackageOpen;
  const title = ground ? "On the ground" : cap(from.name.replace(/^the /, ""));
  const verb = ground ? "Drop" : "Leave";
  const max = tab === "there" ? from.coins : purse;

  return (
    <motion.div
      initial={fresh ? { opacity: 0, y: 8, scale: 0.97 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      className={onClose ? "p-4 font-sans" : "mt-2 w-[42rem] max-w-full rounded-xl border border-amber-700/40 bg-ink-950/70 p-3 text-left font-sans not-italic"}
    >
      <div className="flex items-center gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-amber-700/20 text-amber-300">
          <Icon size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300/80">{ground ? "Lying about" : body ? "The dead" : "Looking inside"}</div>
          <div className="truncate font-display text-lg leading-tight text-parchment">{title}</div>
        </div>
        {(from.items.length > 0 || from.coins > 0) && (
          <button
            className="btn-ghost border border-white/8 px-2 py-1 text-xs"
            disabled={busy || !me}
            onClick={() => settle(Object.fromEntries(from.items.map((i) => [i.name, i.quantity])), {}, from.coins)}
          >
            Take everything
          </button>
        )}
        {theirs.length > 0 && (
          <button className="btn-ghost border border-white/8 px-2 py-1 text-xs" title={theirs.map((p) => `${p.who}: ${veil.hide(p.what)}`).join("\n")} disabled={busy} onClick={() => letOthersPick(chatId, holdId)}>
            <Users size={13} /> Others pick
          </button>
        )}
        {closes && (
          <button className="btn-ghost border border-white/8 px-2 py-1 text-xs" title={`Close ${from.name}`} disabled={busy || !me} onClick={() => (actOn(chatId, holdId, "close"), onClose?.())}>
            <DoorClosed size={13} /> Close
          </button>
        )}
        {onClose && (
          <button className="icon-btn" title="Leave this window" onClick={onClose}>
            <X size={16} />
          </button>
        )}
      </div>

      <div className="mt-3 flex items-center gap-3">
        <div className="flex rounded-lg bg-ink-900/80 p-0.5 text-xs">
          {(["there", "pack"] as const).map((k) => (
            <button key={k} onClick={() => setTab(k)} className={`rounded-md px-3 py-1 transition-colors ${tab === k ? "bg-amber-300 text-ink-950" : "text-muted hover:text-parchment"}`}>
              {k === "there" ? (ground ? "Here" : body ? "On them" : "Inside") : "Your pack"}
              {count(k === "there" ? take : put) > 0 && ` · ${count(k === "there" ? take : put)}`}
            </button>
          ))}
        </div>
        {max > 0 && (
          <label className="ml-auto flex items-center gap-1.5 text-[11px] text-muted" title={tab === "there" ? `${from.coins} coins ${ground ? "here" : "there"}` : `You have ${purse} coins`}>
            <Coins size={12} className="text-yellow-300/80" />
            {tab === "there" ? "Take" : verb}
            <input
              type="number"
              min={0}
              max={max}
              className="field w-20 px-2 py-0.5 text-right text-xs tabular-nums"
              value={(tab === "there" ? got : left) || ""}
              placeholder="0"
              onChange={(e) => {
                const n = Math.max(0, Math.min(max, Math.round(Number(e.target.value) || 0)));
                setCoins((c) => ({ ...c, [tab]: n }));
              }}
            />
            of {max.toLocaleString()}
          </label>
        )}
      </div>

      <div className="mt-2.5 grid max-h-72 min-h-28 auto-rows-min grid-cols-5 gap-2 overflow-y-auto pt-1.5 pr-1.5">
        {list.length === 0 && (
          <div className="col-span-5 py-8 text-center text-xs text-muted">
            {tab === "pack" ? "Your pack is empty." : from.coins ? "Only coins." : ground ? "Nothing lies here." : "Empty."}
          </div>
        )}
        {list.map((t) => (
          <ItemTile key={t.name} item={t} icon={iconOf(t, chat?.itemIcons)} n={cart[t.name] ?? 0} onAdd={(d) => add(t, d)} />
        ))}
      </div>

      <div className="mt-3 flex items-center gap-3 border-t border-white/6 pt-2.5 text-xs text-muted">
        <span className="flex-1">
          {nothing
            ? "Click things to pick them."
            : [
                count(take) || got ? `Taking ${[count(take) ? `${count(take)} thing${count(take) === 1 ? "" : "s"}` : "", got ? `${got} coins` : ""].filter(Boolean).join(" and ")}` : "",
                count(put) || left ? `${ground ? "Dropping" : "Leaving"} ${[count(put) ? `${count(put)} thing${count(put) === 1 ? "" : "s"}` : "", left ? `${left} coins` : ""].filter(Boolean).join(" and ")}` : "",
              ]
                .filter(Boolean)
                .join(", ")}
        </span>
        <button className="btn-primary px-3 py-1.5 text-sm" disabled={busy || nothing || !me} title={me ? undefined : "Pick who you play first"} onClick={() => settle(take, put, got - left)}>
          {count(put) || left ? count(take) || got ? <Check size={14} /> : <Archive size={14} /> : <Check size={14} />}
          {count(take) || got || nothing ? (count(put) || left ? "Swap" : "Take") : verb}
        </button>
      </div>
    </motion.div>
  );
}

/** The same card in a window of its own, opened from the panel. */
export function HoldDialog({ chatId, holdId, onClose }: { chatId: ID; holdId: ID | null; onClose: () => void }) {
  return (
    <Modal open={!!holdId} onClose={onClose} width="max-w-2xl" height="h-auto">
      {holdId && <HoldCard key={holdId} chatId={chatId} holdId={holdId} onClose={onClose} />}
    </Modal>
  );
}
