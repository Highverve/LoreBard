import { useEffect, useMemo, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import type { Chat, ID } from "../types";
import { useStore } from "../store";
import { calendarOf } from "../lib/calendar";
import { marksFor, NO_MARKS } from "../lib/highlight";
import { itemsForWorld } from "../lib/items";
import { withMonsters } from "../lib/monsters";
import { MarksContext, Named } from "./RichText";
import { chronicleDate, closeChronicle, pagesOf, todayOf, useChronicle } from "../lib/chronicle";

/** Where the stars sit: the same each time, by chance of their number. */
const STARS = Array.from({ length: 70 }, (_, i) => {
  const r = (n: number) => ((Math.sin((i + 1) * n) * 43758.5453) % 1 + 1) % 1;
  return { left: `${r(12.9898) * 100}%`, top: `${r(78.233) * 100}%`, size: 1 + r(39.425) * 1.8, wait: `${-r(94.673) * 7}s`, take: `${3.5 + r(11.135) * 5}s` };
});

/** How fast the scroll catches up, a second. Low: it drifts after your hand, as in a dream. */
const DRIFT = 2.1;
/** Seconds without scrolling before the nearest day settles in the middle. */
const SETTLE = 0.9;
/** How strongly a day shows that isn't the one in the middle. */
const FADED = 0.16;

/** Every day of the adventure in one long scroll, told over the story as in a dream. Click, Escape or Enter to wake. */
export function Chronicle({ chatId }: { chatId: ID }) {
  const shown = useChronicle((s) => s.chatId === chatId);
  const chat = useStore((s) => s.chats[chatId]);
  // Leaving the story closes it.
  useEffect(() => () => closeChronicle(), [chatId]);
  return <AnimatePresence>{shown && chat && <Dream key="chronicle" chat={chat} />}</AnimatePresence>;
}

function Dream({ chat }: { chat: Chat }) {
  const { page: focus, writing } = useChronicle();
  const world = useStore((s) => (chat.worldId ? s.worlds[chat.worldId] : undefined));
  const still = useStore((s) => s.settings.appearance.reduceMotion);
  const cal = calendarOf(world);
  const today = useMemo(() => todayOf(chat), [chat]);
  const days = useMemo(() => [...pagesOf(chat), ...(today ? [today] : [])], [chat, today]);

  const characters = useStore((s) => s.characters);
  const catalog = useStore((s) => s.items);
  const colored = useStore((s) => s.settings.appearance.highlightNames);
  const marks = useMemo(
    () => (colored ? marksFor(chat, withMonsters(chat, characters), world, itemsForWorld(Object.values(catalog), world?.id), true) : NO_MARKS),
    [colored, chat, characters, world, catalog],
  );

  const frame = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  /** Where the scroll is, where it is heading, and the day it keeps to until you scroll. */
  const at = useRef({ now: NaN, to: 0, keep: focus as ID | undefined, touched: false, idle: 0 });

  const middles = () => [...(column.current?.children ?? [])].map((el) => (el as HTMLElement).offsetTop + (el as HTMLElement).offsetHeight / 2);
  const nearest = (y: number, all: number[]) => all.reduce((best, m, i) => (Math.abs(m - y) < Math.abs(all[best] - y) ? i : best), 0);
  const move = (by: number) => {
    const all = middles();
    const s = at.current;
    s.to = Math.max(all[0] ?? 0, Math.min(all[all.length - 1] ?? 0, s.to + by));
    s.touched = true;
    s.idle = 0;
  };
  const go = (i: number) => {
    const all = middles();
    at.current.to = all[Math.max(0, Math.min(all.length - 1, i))] ?? 0;
    at.current.touched = true;
    at.current.idle = 0;
  };
  const step = (by: number) => go(nearest(at.current.to, middles()) + by);

  useEffect(() => {
    at.current.keep = focus;
    at.current.touched = false;
  }, [focus]);

  useEffect(() => {
    let id = 0;
    let last = performance.now();
    const tick = (time: number) => {
      id = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (time - last) / 1000);
      last = time;
      const box = frame.current;
      const col = column.current;
      if (!box || !col || !col.children.length) return;
      const s = at.current;
      const all = middles();
      const h = box.clientHeight;
      s.idle += dt;
      if (!s.touched) {
        // Not scrolled yet: the day it was opened at, or the latest, also when that is only just written.
        const i = s.keep ? [...col.children].findIndex((el) => (el as HTMLElement).dataset.day === s.keep) : -1;
        s.to = all[i >= 0 ? i : all.length - 1];
      } else if (s.idle > SETTLE) {
        const i = nearest(s.to, all);
        // One taller than the window is left where you're reading.
        if ((col.children[i] as HTMLElement).offsetHeight < h * 0.8) s.to = all[i];
      }
      if (Number.isNaN(s.now)) s.now = s.to;
      s.now = still ? s.to : s.now + (s.to - s.now) * (1 - Math.exp(-dt * DRIFT));
      if (Math.abs(s.to - s.now) < 0.05) s.now = s.to;
      col.style.transform = `translate3d(0, ${h / 2 - s.now}px, 0)`;
      all.forEach((m, i) => {
        const el = col.children[i] as HTMLElement;
        // Full within its own height, then fading into the haze.
        const off = Math.max(0, Math.abs(m - s.now) - el.offsetHeight * 0.3);
        const near = Math.max(0, 1 - off / (h * 0.26));
        el.style.opacity = String(FADED + (1 - FADED) * near * near * (3 - 2 * near));
      });
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [still]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "PageUp") step(-1);
      else if (e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "PageDown") step(1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(Infinity);
      else if (e.key === "Escape" || e.key === "Enter") closeChronicle();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });

  /** A finger or the mouse drawing the days along. */
  const drag = useRef<{ y: number; moved: boolean } | null>(null);

  return (
    <motion.div
      ref={frame}
      role="dialog"
      aria-label="Chronicle"
      className={`chronicle absolute inset-0 z-30 cursor-pointer touch-none overflow-hidden select-none ${still ? "chronicle-still" : ""}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: still ? 0 : 0.25, ease: "easeIn" } }}
      transition={{ duration: still ? 0 : 0.4, ease: "easeOut" }}
      onWheel={(e) => move(e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY)}
      onPointerDown={(e) => (drag.current = { y: e.clientY, moved: false })}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !e.buttons) return;
        const by = d.y - e.clientY;
        if (!d.moved && Math.abs(by) < 5) return;
        d.moved = true;
        d.y = e.clientY;
        move(by * 1.6);
      }}
      onClick={(e) => {
        const dragged = drag.current?.moved;
        drag.current = null;
        if (dragged) return;
        // A faded day comes to the middle; anywhere else, you wake.
        const day = (e.target as HTMLElement).closest<HTMLElement>("[data-day]");
        const i = day ? [...column.current!.children].indexOf(day) : -1;
        if (i >= 0 && i !== nearest(at.current.now, middles())) go(i);
        else closeChronicle();
      }}
    >
      <div className="chronicle-haze chronicle-haze-a" />
      <div className="chronicle-haze chronicle-haze-b" />
      <div className="chronicle-haze chronicle-haze-c" />
      {STARS.map((s, i) => (
        <span key={i} className="chronicle-star" style={{ left: s.left, top: s.top, width: s.size, height: s.size, animationDelay: s.wait, animationDuration: s.take }} />
      ))}
      <MarksContext value={marks}>
      <div className="chronicle-veil absolute inset-0">
        <div ref={column} className="absolute inset-x-0 top-0 flex flex-col items-center gap-24 px-10 will-change-transform">
          {days.map((d) => (
            <div key={d.id} data-day={d.id} className="w-full max-w-2xl text-center" style={{ opacity: 0 }}>
              <div className="mb-5 font-display text-sm tracking-[0.18em] text-pink-200/80">
                {chronicleDate(cal, d)}
                {d === today && " · so far"}
              </div>
              <p className="chronicle-text px-2 font-serif text-[21px] leading-[1.75] text-balance">
                <Named text={d.text} />
              </p>
            </div>
          ))}
        </div>
      </div>
      </MarksContext>
      {days.length === 0 && (
        <p className="chronicle-text absolute inset-0 grid place-items-center px-10 text-center font-serif text-[21px]">{writing ? "" : "Nothing to remember yet. The first day has only begun."}</p>
      )}
      {writing && <div className="chronicle-writing pointer-events-none absolute inset-x-0 bottom-6 text-center font-serif text-sm text-pink-100/70 italic">The day is still taking shape…</div>}
      <button className="icon-btn absolute top-4 right-4 text-parchment/60" title="Close (Escape)" onClick={closeChronicle}>
        <X size={16} />
      </button>
    </motion.div>
  );
}
