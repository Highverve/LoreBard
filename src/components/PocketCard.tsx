import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { HandGrab, LogOut } from "lucide-react";
import type { GameEvent, ID, Item } from "../types";
import { useStore } from "../store";
import { awarenessOf } from "../lib/awareness";
import { closePockets, openPockets, stealFrom } from "../lib/engine";
import { fightOf } from "../lib/combat";
import { iconOf } from "../lib/items";
import { deriveStates, fmtMod, isDead, plantBonus, stealBonus } from "../lib/mechanics";
import { calendarOf, spanLabel } from "../lib/calendar";
import { chanceOf, onGuard, plantable, pocketCard, pocketsOf, stealDc } from "../lib/pockets";
import { lastVisit } from "../lib/shop";
import { rulesOf } from "../lib/rules";
import { workText } from "../lib/enchant";
import { barText, tileBars } from "./ItemBars";
import { ItemTile, type TileItem } from "./ItemTile";
import { NoticeEye } from "./NoticeEye";
import { Avatar } from "./Avatar";
import { useKnown } from "./MemberCard";
import { useChatCharacters, useRealCharacters } from "./useChatCharacters";
import { useVeil } from "./useVeil";

const PURSE = " purse";
const WARE = "ware|";
const MINE = "mine|";
type Tab = "worn" | "wares" | "mine";
const TABS: Record<Tab, string> = { worn: "On them", wares: "Their wares", mine: "Your pack" };
const tabOf = (key: string): Tab => (key.startsWith(WARE) ? "wares" : key.startsWith(MINE) ? "mine" : "worn");
/** Unknown things lie in no telling order. */
const jumble = (s: string) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7);

/**
 * What someone has on them, in the story, for a quick hand: what you can't see
 * is a question mark, what you can shows your chance. A merchant's wares lie
 * open, on a tab of their own. On the last one is what you could slip to them.
 */
export function PocketCard({ chatId, messageId, event, fresh }: { chatId: ID; messageId: ID; event: Extract<GameEvent, { type: "pocket" }>; fresh: boolean }) {
  const id = event.targetId;
  const chat = useStore((s) => s.chats[chatId]);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const busy = useStore((s) => s.generating !== null);
  const characters = useRealCharacters(chatId);
  const shownAs = useChatCharacters(chatId);
  const veil = useVeil(chatId);
  const known = useKnown(chatId, id);
  const [tab, setTab] = useState<Tab>("worn");
  /** In the order they were picked: that's the order you reach for them. */
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [got, setGot] = useState<{ got: string[]; put: string[] }>({ got: [], put: [] });
  const rules = rulesOf(world);

  const now = useMemo(() => {
    const card = chat && pocketCard(chat, messageId);
    if (!card) return null;
    const states = deriveStates(chat, characters);
    const ctx = { chat, characters, world, states };
    const me = characters[chat.playerCharacterId ?? ""];
    const them = characters[id];
    if (!them) return null;
    const open = card.open && !!me && !!states[id] && !isDead(states[id]) && !fightOf(chat);
    return { card: { ...card, open }, ctx, them, st: states[id], bonus: open ? stealBonus(ctx, me) : 0, puts: open ? plantBonus(ctx, me) : 0, pack: open ? plantable(ctx, me.id, rules) : [], items: pocketsOf(ctx, id, rules), wares: open && event.wares ? (lastVisit(chat, id, states)?.wares ?? []).filter((w) => !w.own) : [], eyes: awarenessOf(chat).of(id) };
  }, [chat, characters, world, id, rules, messageId, event.wares]);
  const person = shownAs[id];
  if (!now || !person) return null;

  // Over: one line of what came of it.
  if (!now.card.open)
    return (
      <div className="mt-2 flex max-w-2xl items-center gap-2.5 rounded-xl border border-rose-400/15 bg-ink-950/50 px-3 py-2 font-sans text-xs text-muted">
        <HandGrab size={14} className="text-rose-300/70" />
        {person.name}'s things · {[now.card.taken && `${now.card.taken} stolen`, now.card.put && `${now.card.put} slipped in`].filter(Boolean).join(", ") || "nothing stolen"} · closed
      </div>
    );

  const { ctx, them, st, bonus, puts, pack, items, wares, eyes } = now;
  const count = Object.values(picked).reduce((n, x) => n + x, 0);
  const sees = (i: Item) => known.depth >= 3 || (known.depth >= 1 && !!i.equipped);
  const odds = (what: Item | "coins", mod = bonus) => {
    const { dc, odds } = stealDc(ctx, them, what);
    return { chance: chanceOf(dc, mod), note: `DC ${dc}: ${odds.map((o, i) => `${i ? fmtMod(o.n) : o.n} ${o.why}`).join(", ")}\nYou roll d20 ${fmtMod(mod)}` };
  };
  type Tile = TileItem & { key: string; chance?: number };
  const worn: Tile[] = ([
    ...items.map((i) =>
      sees(i)
        ? { ...(veil.hides(i.name) ? { ...veil.item(i), name: i.name, as: veil.item(i).name } : { ...i, strip: tileBars(i, rules), state: [workText(i, rules), barText(i, rules)].filter(Boolean).join("\n") }), key: i.id, ...odds(i) }
        : { key: i.id, name: i.name, description: "", kind: "misc" as const, quantity: 1, unseen: true },
    ),
    ...(st.coins ? [known.depth >= 2 ? { key: PURSE, name: PURSE, as: `${st.coins} coins`, description: "", kind: "misc" as const, quantity: 1, money: true, ...odds("coins") } : { key: PURSE, name: PURSE, description: "", kind: "misc" as const, quantity: 1, unseen: true }] : []),
  ] as Tile[]).sort((a, b) => Number(!!a.unseen) - Number(!!b.unseen) || (a.unseen ? jumble(a.key) - jumble(b.key) : 0));

  const goods: Tile[] = wares.map((w) => ({ ...w, name: `${WARE}${w.name}`, as: w.name, strip: tileBars(w, rules), state: [workText(w, rules), barText(w, rules)].filter(Boolean).join("\n"), key: `${WARE}${w.name}`, ...odds({ ...w, id: w.name }) }));
  const mine: Tile[] = pack.map((i) => ({
    ...(veil.hides(i.name) ? { ...veil.item(i), as: veil.item(i).name } : { ...i, as: i.name, strip: tileBars(i, rules), state: [workText(i, rules), barText(i, rules)].filter(Boolean).join("\n") }),
    name: `${MINE}${i.name}`,
    quantity: i.quantity - (i.equipped ? 1 : 0),
    key: `${MINE}${i.id}`,
    ...odds({ ...i, equipped: false }, puts),
  }));
  const tabs: Tab[] = event.wares ? ["worn", "wares", "mine"] : ["worn", "mine"];
  const shown = tabs.includes(tab) ? tab : "worn";
  const tiles = { worn, wares: goods, mine }[shown];
  const on = (of: Tab) => Object.entries(picked).reduce((n, [k, q]) => n + (tabOf(k) === of ? q : 0), 0);

  const steal = () => {
    const chosen = Object.entries(picked).filter(([n, q]) => q > 0 && n !== PURSE);
    const put = chosen.filter(([n]) => tabOf(n) === "mine").map(([name, quantity]) => ({ name: name.slice(MINE.length), quantity }));
    const take = chosen.filter(([n]) => tabOf(n) !== "mine").map(([name, quantity]) => (name.startsWith(WARE) ? { name: name.slice(WARE.length), quantity, ware: true } : { name, quantity }));
    const result = stealFrom(chatId, id, take, !!picked[PURSE], put);
    setPicked({});
    if (result && !result.caught) setGot(result);
  };

  const told = (names: string[]) => names.map((g) => (veil.hides(g) ? veil.hide(g) : g)).join(", ");
  const done = (
    <button className="btn-ghost px-2 py-1 text-xs" disabled={busy} title="Done stealing" onClick={() => closePockets(chatId, messageId)}>
      <LogOut size={13} /> Done
    </button>
  );
  return (
    <motion.div
      initial={fresh ? { opacity: 0, y: 8, scale: 0.97 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      className="mt-2 w-[42rem] max-w-full rounded-xl border border-rose-400/25 bg-ink-950/70 p-3 text-left font-sans not-italic"
    >
      <div className="flex items-center gap-2.5">
        <Avatar name={person.name} color={person.color} src={person.avatar} size={36} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-rose-300/80">
            <HandGrab size={12} /> Stealing
          </div>
          <div className="flex items-center gap-2">
            <span className="truncate font-display text-lg leading-tight text-parchment">{person.name}</span>
            <NoticeEye now={eyes} />
          </div>
        </div>
      </div>
        <div className="mt-3 flex items-center gap-2">
          <div className="flex shrink-0 rounded-lg bg-ink-900/80 p-0.5 text-xs whitespace-nowrap">
            {tabs.map((k) => (
              <button key={k} aria-pressed={shown === k} onClick={() => setTab(k)} className={`rounded-md px-3 py-1 transition-colors ${shown === k ? "bg-rose-300 text-ink-950" : "text-muted hover:text-parchment"}`}>
                {TABS[k]}
                {on(k) > 0 && ` · ${on(k)}`}
              </button>
            ))}
          </div>
          <div className="ml-auto">{done}</div>
        </div>
      <div className="mt-2.5 grid max-h-72 auto-rows-min grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2 overflow-y-auto pt-1.5 pr-1.5">
        {tiles.length === 0 && <div className="col-span-full py-6 text-center text-xs text-muted">{shown === "mine" ? "Nothing to slip them." : "Nothing to take."}</div>}
        {tiles.map((t) => (
          <ItemTile key={t.key} item={t} icon={t.unseen || t.key === PURSE ? undefined : iconOf(t.as ? { ...t, name: t.as } : t, chat.itemIcons)} n={picked[t.name] ?? 0} chance={t.unseen ? undefined : t.chance} onAdd={(d) => setPicked((c) => ({ ...c, [t.name]: Math.max(0, Math.min(t.quantity, (c[t.name] ?? 0) + d)) }))} />
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3 border-t border-white/6 pt-2.5 text-xs text-muted">
        <span className="flex-1">{count ? `${count} picked, one roll each` : [got.got.length && `Got ${told(got.got)}`, got.put.length && `Slipped in ${told(got.put)}`].filter(Boolean).join(". ")}</span>
        <button className="btn-primary px-3 py-1.5 text-sm" disabled={busy || !count} onClick={steal}>
          <HandGrab size={14} /> {(count ? on("mine") === 0 : tab !== "mine") ? "Steal" : on("mine") === count ? "Plant" : "Steal and plant"}
        </button>
      </div>
    </motion.div>
  );
}

/** The button that opens it, on people and creatures. */
export function StealButton({ chatId, id, busy, size = 14 }: { chatId: ID; id: ID; busy: boolean; size?: number }) {
  const chat = useStore((s) => s.chats[chatId]);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const left = useMemo(() => (chat ? onGuard(chat, world, id) : 0), [chat, world, id]);
  if (!chat?.playerCharacterId || fightOf(chat)) return null;
  return (
    <button className="icon-btn p-1" title={left ? `On guard for ${spanLabel(calendarOf(world), left)}` : "Steal"} disabled={busy || left > 0} onClick={() => openPockets(chatId, id)}>
      <HandGrab size={size} />
    </button>
  );
}
