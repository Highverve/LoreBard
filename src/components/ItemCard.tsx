import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ScrollText } from "lucide-react";
import type { Character, Item, ItemAction, Rules } from "../types";
import { workText } from "../lib/enchant";
import { rarityOf } from "../lib/items";
import { barsOn, isOn, valueOf } from "../lib/itembars";
import { actionsNow, canDrop, switchWord, whyNot } from "../lib/itemactions";
import { coins } from "../lib/items";
import { curseNames, cursesOf, witsName } from "../lib/unknown";
import { typeOf } from "../lib/actiontypes";
import { iconOf as typeIcon } from "./ActionTypes";
import { NumberField } from "./NumberField";

/** How long the mouse may be away before the card closes. */
const AWAY = 330;
const GAP = 4;
const WIDEST = 360;

export interface CardAnchor {
  id: string;
  /** The tile it belongs to, and the grid it is as wide as. */
  tile: HTMLElement;
  grid: HTMLElement;
}

/** What an item is and what can be done with it, right under its row, over the rows below. */
export function ItemCard({ anchor, item: i, shown, c, rules, picture, locked, tried, fighting, others, mates, stolen, count, onAct, onRead, onClose }: {
  /** There is a quest written on it. */
  onRead?: () => void;
  anchor: CardAnchor;
  item: Item;
  /** As it is known: an unknown thing goes by its plain name. */
  shown: Item;
  c: Character;
  rules: Rules;
  picture: React.ReactNode;
  /** They can't be told what to do now. */
  locked: boolean;
  /** Already looked over since the last rest. */
  tried: boolean;
  fighting: boolean;
  /** Who else is here to aim at, foes first. */
  others: Character[];
  /** Those of them in the group. */
  mates: string[];
  /** Whom it was stolen from, as it's told. */
  stolen?: string;
  /** How many there are to drop. */
  count: number;
  onAct: (action: ItemAction, more: { target?: string; quantity?: number }) => void;
  onClose: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; width: number } | null>(null);
  const [whole, setWhole] = useState(false);
  const [many, setMany] = useState(1);
  const [aim, setAim] = useState("");
  const [to, setTo] = useState("");
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const place = () => {
      const t = anchor.tile.getBoundingClientRect();
      const g = anchor.grid.getBoundingClientRect();
      const h = card.current?.offsetHeight ?? 0;
      const below = t.bottom + GAP;
      // Near the bottom of the window it opens upward, where there's more room there.
      const up = below + h > window.innerHeight - 8 && t.top - GAP - h > 8;
      // As wide as the items' grid, or by the item in a wide one.
      const width = Math.min(g.width, WIDEST);
      setAt({ left: Math.max(g.left, Math.min(g.right - width, t.left + t.width / 2 - width / 2)), width, top: Math.max(8, up ? t.top - GAP - h : Math.min(below, window.innerHeight - 8 - h)) });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor, i, whole]);

  useEffect(() => {
    let timer: number | undefined;
    const inside = (n: EventTarget | null) => n instanceof Node && (!!card.current?.contains(n) || anchor.tile.contains(n));
    // Typing an amount or picking from a list keeps it open.
    const busy = () => !!card.current?.contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement?.tagName ?? "");
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      if (inside(e.target)) {
        window.clearTimeout(timer);
        timer = undefined;
      } else if (timer === undefined) {
        timer = window.setTimeout(() => {
          timer = undefined;
          if (!busy()) close.current();
        }, AWAY);
      }
    };
    const out = (e: MouseEvent) => !e.relatedTarget && move({ pointerType: "mouse", target: null } as unknown as PointerEvent);
    // (Another item moves it there by its own click; this one's own tile closes it itself.)
    const down = (e: PointerEvent) => !inside(e.target) && !(e.target instanceof Element && e.target.closest("[data-item-tile]")) && close.current();
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close.current();
    };
    // The rows move from under it. (The story scrolling on its own doesn't matter.)
    const scroll = (e: Event) => e.target instanceof Node && e.target.contains(anchor.tile) && close.current();
    document.addEventListener("pointermove", move);
    document.addEventListener("mouseout", out);
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key, true);
    document.addEventListener("scroll", scroll, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("mouseout", out);
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("scroll", scroll, true);
    };
  }, [anchor]);

  const known = i.veiled !== "all";
  const r = rarityOf(i.rarity);
  const bars = known ? barsOn(i, rules) : [];
  const lit = (i.pieces ?? []).filter(isOn).length;
  const word = switchWord(i, rules);
  const acts = actionsNow(i, rules).filter((a) => !(onRead && a.does === "use"));
  const aimed = acts.some((a) => a.target && a.does !== "give");
  const near = [...others.filter((o) => mates.includes(o.id)), ...others.filter((o) => !mates.includes(o.id))];
  const taker = near.find((o) => o.id === to) ?? near[0];
  const target = others.find((o) => o.id === aim) ?? others[0];
  // How many, in front of the first of the two that ask it.
  const moves = acts.find((a) => a.does === "give" || a.does === "drop");
  const why = (a: ItemAction) => (a.does === "inspect" && tried ? "After a long rest" : a.target === "other" && !others.length ? "Nobody here" : whyNot(a, i, rules, fighting));
  const label = (a: ItemAction) => (a.does === "equip" ? (i.equipped ? "Take off" : a.name) : a.name);
  const does = known ? [i.effect, workText(i, rules)].filter(Boolean).join("\n") : "";
  const wrong = !i.veiled && cursesOf(i).length ? curseNames(i, rules) : "";

  return createPortal(
    <div ref={card} role="dialog" aria-label={shown.name} className={`fixed z-40 rounded-xl border bg-ink-900 p-2.5 text-xs shadow-2xl shadow-black/60 ${r.border}`} style={at ? { left: at.left, top: at.top, width: at.width } : { left: -9999, top: 0, width: anchor.grid.offsetWidth }}>
      <div className="flex gap-2.5">
        <span className={`relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg border bg-ink-950/60 ${r.border}`}>{picture}</span>
        <div className="min-w-0 flex-1">
          <div className="font-display text-sm leading-tight break-words text-parchment">
            {shown.name}
            {i.quantity > 1 && <span className="text-muted"> ×{i.quantity}</span>}
          </div>
          <div className="mt-0.5 text-[11px] text-muted">
            <span className={r.text}>{r.label}</span>
            {shown.dice && <span className="font-mono"> · {shown.dice}</span>}
            {known && !!i.value && <span> · {coins(i.value)}</span>}
            {word && <span className={lit ? "text-amber-300" : ""}> · {lit && lit < i.quantity ? `${lit} ${word}` : word}</span>}
          </div>
        </div>
      </div>
      {shown.description && (
        <button type="button" className={`mt-2 block w-full text-left leading-snug text-parchment/80 ${whole ? "max-h-48 overflow-y-auto" : "line-clamp-3"}`} onClick={() => setWhole(!whole)}>
          {shown.description}
        </button>
      )}
      {does && <div className="mt-1.5 whitespace-pre-line text-amber-100/85">{does}</div>}
      {stolen && <div className="mt-1.5 text-muted">Stolen from {stolen}</div>}
      {wrong && <div className="mt-1.5 text-rose-300">Defects: {wrong}</div>}
      {bars.length > 0 && (
        <div className="mt-2 space-y-1">
          {bars.map((b) => (
            <div key={b.key} className="flex items-center gap-2 text-[11px] text-muted" title={b.text}>
              <span className="w-16 shrink-0 truncate">{b.name}</span>
              <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-ink-950">
                <span className="block h-full rounded-full" style={{ width: `${(valueOf(i, b) / b.max) * 100}%`, background: b.color }} />
              </span>
              <span className="tabular-nums">
                {valueOf(i, b)}/{b.max}
              </span>
            </div>
          ))}
        </div>
      )}
      {!locked && (
        <>
          {aimed && others.length > 1 && (
            <label className="mt-2 flex items-center gap-2 text-[11px] text-muted">
              Target
              <select className="field py-1 text-xs" value={target?.id} onChange={(e) => (setAim(e.target.value), e.target.blur())}>
                {others.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {onRead && (
              <button type="button" onClick={onRead} className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/4 px-2.5 py-1 text-parchment transition hover:border-ember/50 hover:bg-ember/15">
                <ScrollText size={11} /> Read
              </button>
            )}
            {acts.map((a) => {
              const no = why(a);
              const Icon = a.type ? typeIcon(typeOf({ type: a.type } as Parameters<typeof typeOf>[0], rules)) : null;
              return (
                <span key={a.id} className="flex items-center gap-1">
                  {a === moves && count > 1 && canDrop(i) && <NumberField aria-label="How many" className="field w-12 px-1.5 py-1 text-center text-xs" integer min={1} max={count} value={Math.min(many, count)} onChange={setMany} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />}
                  <button
                    type="button"
                    disabled={!!no}
                    title={a.does === "inspect" ? `${witsName(c)} roll` : undefined}
                    onClick={() => onAct(a, { ...(a.does === "give" ? { target: taker?.id } : a.target && target && { target: target.id }), ...((a.does === "drop" || a.does === "give") && { quantity: Math.min(many, count) }) })}
                    className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/4 px-2.5 py-1 text-parchment transition enabled:hover:border-ember/50 enabled:hover:bg-ember/15 disabled:opacity-45"
                  >
                    {Icon && <Icon size={11} />}
                    {label(a)}
                    {no && <span className="text-[10px] text-muted">{no}</span>}
                  </button>
                  {a.does === "give" && !no && near.length > 0 && (
                    <select aria-label="To whom" title="To whom" className="field w-auto max-w-32 py-1 text-xs" value={taker?.id} onChange={(e) => (setTo(e.target.value), e.target.blur())}>
                      {near.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  )}
                </span>
              );
            })}
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}
