import { callName } from "../lib/callname";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Check, Coins, Handshake, LogOut, Store } from "lucide-react";
import type { GameEvent, ID } from "../types";
import { useStore } from "../store";
import { deriveStates } from "../lib/mechanics";
import { playerOf } from "../lib/prompt";
import { buyPrice, dealsIn, rates, repairs, sellPrice, shopVisit } from "../lib/shop";
import { enchanted, enchantPrice, nextUpgrade, upgradeParts, upgradePrice, workText } from "../lib/enchant";
import { craftingOf, gather, isEnchanter, merchantRecipes, orderPrice, packsOf, partsLine, repairPrice, timesOver } from "../lib/recipes";
import { toRepair, worthLeft } from "../lib/itembars";
import { effectOf, rulesOf } from "../lib/rules";
import { isPresent } from "../lib/scene";
import { barText, tileBars } from "./ItemBars";
import { haggle, leaveShop, tradeGoods } from "../lib/engine";
import { Avatar } from "./Avatar";
import { ItemTile, type TileItem } from "./ItemTile";
import { iconOf, itemsForWorld } from "../lib/items";
import { ownedBy } from "../lib/owners";
import { useVeil } from "./useVeil";
import { useChatCharacters } from "./useChatCharacters";

type Tile = TileItem & { price: number; /** What so many of them come to, one by one. */ each?: (n: number) => number; /** What it goes by in the basket, when not its name. */ basket?: string; owner?: ID; /** Not enough to make it from. */ short?: boolean };

/** Whether what's on this tab can be had for coins alone. */
const shownCoins = (tab: string, made: boolean, raised: boolean) => (tab === "upgrade" ? raised : made);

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
  const veil = useVeil(chatId);
  const [tab, setTab] = useState<"buy" | "sell" | "mend" | "make" | "upgrade" | "enchant">("buy");
  const [better, setBetter] = useState<Record<string, number>>({});
  const [gemName, setGem] = useState("");
  const [mend, setMend] = useState<Record<string, number>>({});
  const [make, setMake] = useState<Record<string, number>>({});
  const [mine, setMine] = useState(true);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const rules = rulesOf(world);
  const items = useStore((s) => s.items);
  const catalog = useMemo(() => itemsForWorld(Object.values(items), world?.id), [items, world?.id]);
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
  const wares: Tile[] = visit.wares.map((w) => ({ ...w, strip: tileBars(w, rules), state: [workText(w, rules), barText(w, rules)].filter(Boolean).join("\n"), price: buyPrice(w, h, worthLeft(w, 1, rules)), each: (n) => buyPrice(w, h, worthLeft(w, n, rules)) }));
  const pack: Tile[] = (buyer ? states[buyer.id]?.inventory ?? [] : []).map((i) => ({
    ...(veil.hides(i.name) ? { ...veil.item(i), name: i.name, as: veil.item(i).name } : { ...i, strip: tileBars(i, rules), state: [workText(i, rules), barText(i, rules)].filter(Boolean).join("\n") }),
    // What was stolen from them they won't pay for.
    quantity: i.quantity - ownedBy(i, merchant.id),
    price: sellPrice(i, h, worthLeft(i, 1, rules)),
    each: (n) => sellPrice(i, h, worthLeft(i, n, rules)),
    note: ownedBy(i, merchant.id) >= i.quantity ? "Stolen from them" : i.kind === "quest" ? "Not for sale" : i.equipped ? "Take it off first" : undefined,
  }));
  // What they can repair, of yours and your companions'.
  const ours = buyer && chat ? [buyer.id, ...chat.participants.filter((p) => p.status === "group" && !p.monster && isPresent(p) && p.characterId !== buyer.id).map((p) => p.characterId)] : [];
  const worn: Tile[] = ours.flatMap((id) =>
    (states[id]?.inventory ?? [])
      .filter((i) => toRepair(i, rules).length && !veil.hides(i.name) && repairs(merchant, i, world))
      .map((i) => ({ ...i, quantity: 1, basket: `${id}|${i.name}`, owner: id, strip: tileBars(i, rules), state: barText(i, rules), price: repairPrice(i, world, catalog, h), note: id !== buyer?.id ? characters[id]?.name : undefined })),
  );
  // What they'd make to order: from what the group has with it, or from their own.
  const crafting = craftingOf(world);
  const packs = buyer && chat ? packsOf(chat, buyer.id, states) : [];
  const trade = crafting.merchants === "off" ? [] : merchantRecipes(merchant, world, catalog);
  const orders = (own: boolean): Tile[] =>
    trade.map(({ recipe, makes }) => {
      const most = own ? timesOver(recipe.parts, packs, catalog) : 9;
      return { ...makes, quantity: Math.max(1, most), basket: `${own ? "mine" : "all"}|${recipe.id}`, price: orderPrice(recipe, makes, crafting, own, h), as: recipe.count > 1 ? `${recipe.count} × ${makes.name}` : undefined, note: own ? partsLine(recipe.parts) : undefined, short: !most };
    });
  const fromMine = orders(true);
  const allTheirs = crafting.merchants === "both" ? orders(false) : [];
  // What they'd make better, of the group's things: a level up, or a gem of yours set into it.
  const works = crafting.merchants !== "off";
  const rate = rates(h).buy;
  const theirs = ours.flatMap((id) => (states[id]?.inventory ?? []).filter((i) => i.veiled !== "all" && !i.out).map((i) => ({ id, i })));
  const tileOf = ({ id, i }: (typeof theirs)[number], key: string, more: Pick<Tile, "price" | "note" | "short">): Tile => ({ ...i, quantity: 1, basket: `${key}|${id}|${i.name}`, owner: id, strip: tileBars(i, rules), state: workText(i, rules), ...more, note: [id !== buyer?.id && characters[id]?.name, more.note].filter(Boolean).join("\n") || undefined });
  const raises = works ? theirs.filter(({ i }) => nextUpgrade(i, crafting) && dealsIn(merchant, i, world)) : [];
  const ups = (own: boolean) => raises.map((x) => { const parts = upgradeParts(x.i, world, catalog); return tileOf(x, own ? "mine" : "all", { price: upgradePrice(x.i, world, catalog, own, rate), note: `To +${(x.i.upgrade ?? 0) + 1}${own ? `: ${partsLine(parts)}` : ""}`, short: own && !gather(parts, packs, catalog).ok }); });
  const gems = works && isEnchanter(merchant, crafting) ? theirs.filter(({ i }) => i.bears) : [];
  const gem = (gems.find(({ i }) => i.name === gemName) ?? gems[0])?.i;
  const sets = gem ? theirs.flatMap((x) => { const made = enchanted(x.i, gem.bears!, rules, crafting); return made ? [tileOf(x, "gem", { price: enchantPrice(gem, crafting, rate), note: made.lost ? `Replaces ${made.lost.word ?? effectOf(made.lost, rules)?.name}` : undefined })] : []; }) : [];
  const coinsToo = shownCoins(tab, allTheirs.length > 0, crafting.merchants === "both" && raises.length > 0);
  const own = mine || !coinsToo;
  const upgrades = ups(own);
  const keyOf = (t: Tile) => t.basket ?? t.name;
  const total = (list: Tile[], cart: Record<string, number>) => list.reduce((n, t) => n + (cart[keyOf(t)] ?? 0) * (t.each && cart[keyOf(t)] ? t.each(cart[keyOf(t)]) : t.price), 0);
  const cost = total(wares, buy);
  const gain = total(pack, sell);
  const fee = total(worn, mend);
  const work = total([...fromMine, ...allTheirs], make) + total([...ups(true), ...ups(false), ...sets], better);
  const net = gain - cost - fee - work;
  const filled = cost > 0 || gain > 0 || fee > 0 || work > 0;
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
    const m = worn.filter((t) => mend[keyOf(t)]).map((t) => ({ who: t.owner!, name: t.name }));
    setMend({});
    const o = lines(make).flatMap(({ name, quantity }) => Array.from({ length: quantity }, () => ({ recipe: name.split("|")[1], mine: name.startsWith("mine") })));
    setMake({});
    const j = lines(better).map(({ name }) => { const [how, who, ...rest] = name.split("|"); return how === "gem" ? { how: "enchant" as const, who, name: rest.join("|"), gem: gem?.name } : { how: "upgrade" as const, who, name: rest.join("|"), mine: how === "mine" }; });
    setBetter({});
    await tradeGoods(chatId, messageId, b, s, m, o, j);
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

  const shown = (tab === "mend" && !worn.length) || (tab === "make" && !trade.length) || (tab === "upgrade" && !raises.length) || (tab === "enchant" && !gems.length) ? "sell" : tab;
  const part = (has: (k: string) => boolean) => Object.fromEntries(Object.entries(better).filter(([k]) => has(k)));
  const carts = { buy, sell, mend, make, upgrade: part((k) => !k.startsWith("gem|")), enchant: part((k) => k.startsWith("gem|")) };
  const tabs = (["buy", "sell", "mend", "make", "upgrade", "enchant"] as const).filter((k) => (k !== "mend" || worn.length) && (k !== "make" || trade.length) && (k !== "upgrade" || raises.length) && (k !== "enchant" || gems.length));
  const list = shown === "buy" ? wares : shown === "sell" ? pack : shown === "mend" ? worn : shown === "upgrade" ? upgrades : shown === "enchant" ? sets : own ? fromMine : allTheirs;
  const cart = carts[shown];
  const setCart = shown === "buy" ? setBuy : shown === "sell" ? setSell : shown === "mend" ? setMend : shown === "make" ? setMake : setBetter;
  const add = (t: Tile, d: number) => setCart((c) => ({
    // A thing is worked on once a visit's basket, and a gem goes into one.
    ...(shown === "upgrade" || shown === "enchant" ? Object.fromEntries(Object.entries(c).filter(([k]) => k.split("|").slice(1).join("|") !== keyOf(t).split("|").slice(1).join("|") && !(shown === "enchant" && k.startsWith("gem|")))) : c), [keyOf(t)]: Math.max(0, Math.min(t.quantity, (c[keyOf(t)] ?? 0) + d)) }));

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
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="flex shrink-0 rounded-lg bg-ink-900/80 p-0.5 text-xs whitespace-nowrap">
          {tabs.map((k) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`rounded-md px-3 py-1 transition-colors ${shown === k ? "bg-yellow-300 text-ink-950" : "text-muted hover:text-parchment"}`}
            >
              <span>
                {{ buy: "Their wares", sell: "Your pack", mend: "Repairs", make: "Crafting", upgrade: "Upgrades", enchant: crafting.enchantName || "Enchanting" }[k]}
                {count(carts[k]) > 0 && ` · ${count(carts[k])}`}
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

      {(shown === "make" || shown === "upgrade") && coinsToo && (
        <div className="mt-2.5 flex w-fit rounded-lg bg-ink-900/80 p-0.5 text-[11px]">
          {([true, false] as const).map((x) => (
            <button key={String(x)} aria-pressed={own === x} onClick={() => setMine(x)} className={`rounded-md px-2.5 py-0.5 transition-colors ${own === x ? "bg-white/12 text-parchment" : "text-muted hover:text-parchment"}`}>
              {x ? "Your materials" : "Coins only"}
            </button>
          ))}
        </div>
      )}
      {shown === "enchant" && gem && (
        <select className="field mt-2.5 w-auto py-1 text-xs" aria-label="Gem" value={gem.name} onChange={(e) => (setGem(e.target.value), setBetter((c) => Object.fromEntries(Object.entries(c).filter(([k]) => !k.startsWith("gem|")))))}>
          {[...new Set(gems.map(({ i }) => i.name))].map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      )}
      {/* The grid */}
      <div className="mt-2.5 grid max-h-72 auto-rows-min grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2 overflow-y-auto pr-1">
        {list.length === 0 && (
          <div className="col-span-full py-6 text-center text-xs text-muted">{shown === "buy" ? `${merchant.name} has nothing left to sell.` : shown === "enchant" ? "Nothing here can hold it." : "Your pack is empty."}</div>
        )}
        {list.map((t) => {
          const blocked = shown === "sell" ? !!t.note : !!t.short;
          return <ItemTile key={keyOf(t)} item={t} icon={iconOf(t, chat?.itemIcons)} n={cart[keyOf(t)] ?? 0} price={t.price} blocked={blocked} onAdd={(d) => add(t, d)} />;
        })}
      </div>

      {/* The basket */}
      <div className="mt-3 flex items-center gap-3 border-t border-white/6 pt-2.5 text-xs">
        <div className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-muted">
          {cost > 0 && <span>Buying {count(buy)} for <span className="text-yellow-100 tabular-nums">{cost.toLocaleString()}</span></span>}
          {gain > 0 && <span>Selling {count(sell)} for <span className="text-yellow-100 tabular-nums">{gain.toLocaleString()}</span></span>}
          {fee > 0 && <span>Repairs for <span className="text-yellow-100 tabular-nums">{fee.toLocaleString()}</span></span>}
          {work > 0 && <span>Work for <span className="text-yellow-100 tabular-nums">{work.toLocaleString()}</span></span>}
          {filled && (
            <span className={`font-semibold ${net < 0 ? "text-rose-200" : net > 0 ? "text-emerald-200" : "text-parchment"}`}>
              {net < 0 ? `You pay ${(-net).toLocaleString()}` : net > 0 ? `You get ${net.toLocaleString()}` : "Even swap"}
            </span>
          )}
          {!filled && <span>Click things to add them. Sell from your pack in the same trade.</span>}
          {problem && filled && <span className="text-rose-300">{problem}</span>}
        </div>
        <button className="btn-primary px-3 py-1.5 text-sm" disabled={busy || !filled || !!problem} onClick={() => void confirm()}>
          <Check size={14} /> Trade
        </button>
      </div>
    </motion.div>
  );
}
