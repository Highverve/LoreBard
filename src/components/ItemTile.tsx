import { AnimatePresence, motion } from "motion/react";
import { Coins, Minus } from "lucide-react";
import type { Item } from "../types";
import { rarityOf } from "../lib/items";
import { BarStrip, type TileBar } from "./ItemBars";
import { ItemIconBox } from "./ItemDialog";

export type TileItem = Pick<Item, "name" | "description" | "kind" | "rarity" | "icon" | "dice" | "effect" | "base"> & { quantity: number; /** Why it can't be picked, or a word about it. */ note?: string; /** What to call it, when that isn't its name: nobody knows what it is. */ as?: string; /** Nobody can see what it is. */ unseen?: boolean; /** Not an item but money. */ money?: boolean; strip?: TileBar[]; /** Those bars in words. */ state?: string };

/** One item in a grid to pick from: click for one more, the small minus for one less. Used for trading, chests and the ground. */
export function ItemTile({ item: t, icon, n, price, chance, blocked, onAdd }: { item: TileItem; icon?: string; /** How many are picked. */ n: number; /** Worth in coins; left out where nothing is paid. */ price?: number; /** Of getting it, in percent. */ chance?: number; blocked?: boolean; onAdd: (d: 1 | -1) => void }) {
  const r = rarityOf(t.rarity);
  return (
    <div className="group/tile relative">
      <button
        disabled={blocked || n >= t.quantity}
        onClick={() => onAdd(1)}
        title={t.unseen ? "Unknown" : [t.as ?? t.name, !t.money && `${r.label} ${t.kind}${t.dice ? `, ${t.dice}` : ""}${t.effect ? `, ${t.effect}` : ""}`, t.state, t.description, t.note].filter(Boolean).join("\n")}
        className={`flex w-full flex-col items-center gap-1 rounded-xl border p-2 transition ${n ? "border-yellow-300/70 bg-yellow-300/10" : `${r.border} bg-ink-900/60 hover:bg-white/5`} ${blocked ? "opacity-40" : ""} disabled:cursor-default`}
      >
        <span className="relative">
          {t.unseen ? <span className="grid size-[52px] place-items-center rounded-xl bg-ink-950 font-display text-2xl text-muted ring-1 ring-white/8">?</span> : t.money ? <span className="grid size-[52px] place-items-center rounded-xl bg-ink-950 text-yellow-300/80 ring-1 ring-white/8"><Coins size={22} /></span> : <ItemIconBox icon={icon} size={52} />}
          <BarStrip bars={t.strip} />
        </span>
        <span className={`line-clamp-2 min-h-[2lh] text-center text-[11px] leading-tight ${r.text}`}>{t.unseen ? "Unknown" : t.as ?? t.name}</span>
        {chance !== undefined && <span className={`text-[11px] tabular-nums ${chance >= 65 ? "text-emerald-300" : chance >= 35 ? "text-amber-200" : "text-rose-300"}`}>{chance}%</span>}
        {price !== undefined && (
          <span className="flex items-center gap-1 text-[11px] tabular-nums text-yellow-100">
            <Coins size={10} className="text-yellow-300/80" />
            {blocked ? "—" : price.toLocaleString()}
          </span>
        )}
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
        <button className="absolute top-1 right-5 hidden rounded-full bg-ink-950/80 p-0.5 text-muted hover:text-parchment group-hover/tile:block" title="One less" onClick={() => onAdd(-1)}>
          <Minus size={11} />
        </button>
      )}
    </div>
  );
}
