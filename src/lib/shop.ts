/**
 * Merchants: who trades, what they have on a visit, and what things cost.
 *
 * A visit starts with a shop "open" event holding the wares the merchant has
 * beyond their own inventory (picked from the world's catalog to suit their
 * trade). What's left, prices and haggling are worked out from the events.
 */
import type { CatalogItem, Character, Chat, GameEvent, ID, Item, LootTable, Ware, World } from "../types";
import { asWhole, toRepair } from "./itembars";
import { rarityOf } from "./items";
import { between, fits, rollItems, tableFor, worldLoot } from "./loot";
import type { States } from "./mechanics";
import { rulesOf } from "./rules";
import { isPresent } from "./scene";
import { cursesOf } from "./unknown";

/** Words that mark someone who sells for a living. */
const TRADE = /\b(merchant|trader|shop|shopkeep|vendor|peddler|pedlar|hawker|smith|blacksmith|armou?rer|weaponsmith|fletcher|bowyer|alchemist|apothecary|herbalist|innkeeper|tavern ?keeper|barkeep|fence|quartermaster|tinker|tailor|clothier|seamstress|hatter|milliner|cobbler|shoemaker|bootmaker|goldsmith|silversmith|wandmaker|baker|brewer|haberdasher|jeweler|jeweller|outfitter|provisioner|chandler|stall|market|wares|sells?)/i;

const traits = (c: Character) => `${c.tags.join(" ")} ${c.stats.className} ${c.description} ${c.personality}`.replace(/_/g, " ");

export const isMerchant = (c: Character) => TRADE.test(`${c.tags.join(" ")} ${c.stats.className}`.replace(/_/g, " ")) || /\b(merchant|shopkeep|trader|sells)\b/i.test(c.description);

/** The table a merchant's wares come from, by their role and tags. Not by how they're described: a botanist in a wide hat sells no hats. */
export const waresTable = (merchant: Character, tables: LootTable[]): LootTable | undefined =>
  tableFor("merchant", `${merchant.tags.join(", ")}, ${merchant.stats.className}`.replace(/_/g, " "), tables);

/**
 * Wares for a visit, by the world's loot tables: what suits their trade, and
 * more often what has to do with them. Someone who doesn't sell for a living
 * has only their own things.
 */
export function pickWares(merchant: Character, catalog: CatalogItem[], world?: Pick<World, "loot" | "rules">): Ware[] {
  if (!isMerchant(merchant)) return [];
  const table = waresTable(merchant, worldLoot(world).tables);
  if (!table) return [];
  return rollItems(table, catalog.filter((i) => !i.effects?.some((u) => u.curse)), traits(merchant), { rules: rulesOf(world), many: (i) => (i.kind === "consumable" ? between([2, 5]) : i.rarity === "common" && Math.random() < 0.4 ? 2 : 1) });
}

/** What something is worth in coins: its own value, else its rarity's. */
export const worth = (i: { value?: number; rarity?: Item["rarity"] }) => Math.max(1, Math.round(i.value ?? rarityOf(i.rarity).value));

/** Prices on this visit: haggling well gets a better deal, badly a worse one. */
export function rates(haggled?: boolean) {
  return haggled === true ? { buy: 0.85, sell: 0.6 } : haggled === false ? { buy: 1.1, sell: 0.4 } : { buy: 1, sell: 0.5 };
}
export const buyPrice = (i: { value?: number; rarity?: Item["rarity"] }, haggled?: boolean, /** What wear has left of its worth. */ left = 1) => Math.max(1, Math.round(worth(i) * left * rates(haggled).buy));
export const sellPrice = (i: { value?: number; rarity?: Item["rarity"]; kind?: Item["kind"] }, haggled?: boolean, left = 1) =>
  i.kind === "quest" ? 0 : Math.max(1, Math.floor(worth(i) * left * rates(haggled).sell));

/** Whether they can repair this: someone whose trade is in such things, and whose trade is not in everything. */
export const repairs = (merchant: Character, i: Item, world?: Pick<World, "loot" | "rules">): boolean => toRepair(i, rulesOf(world)).length > 0 && dealsIn(merchant, i, world);
/** Whether things like this are their trade. */
export function dealsIn(merchant: Character, i: Item, world?: Pick<World, "loot" | "rules">): boolean {
  const table = isMerchant(merchant) ? waresTable(merchant, worldLoot(world).tables) : undefined;
  return !!table?.from?.length && fits(i, table, rulesOf(world));
}

export interface ShopVisit {
  /** Index of the message that opened it. */
  at: number;
  merchantId: ID;
  /** Still trading: not closed, not replaced by a later visit, merchant still here, nothing came up. */
  open: boolean;
  /** Why it closed by itself ("the group moved on", "a Ghoul appeared"); unset when closed by hand or still open. */
  closedBy?: string;
  /** Undefined until they haggle; then whether it went their way. */
  haggled?: boolean;
  /** For sale now: the visit's wares left, then the merchant's own spare things (including what they bought). */
  wares: (Ware & { own?: boolean })[];
  /** How many of the wares were stolen since. */
  stolen: number;
  /** Trades made on this visit. */
  trades: Extract<GameEvent, { type: "trade" }>[];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

type Opening = { merchantId: ID; wares: Ware[]; haggled?: boolean; shop: boolean };
/** Where a merchant's goods were laid out: to trade, or for you to eye them with other things in mind. */
const opening = (e: GameEvent): Opening | undefined =>
  e.type === "shop" && e.change === "open" ? { merchantId: e.merchantId, wares: e.wares, haggled: e.haggled, shop: true } : e.type === "pocket" && e.wares ? { merchantId: e.targetId, wares: e.wares, haggled: e.haggled, shop: false } : undefined;
const openingIn = (m: Chat["messages"][number] | undefined) => m?.swipes[m.activeSwipe]?.events?.flatMap((e) => opening(e) ?? [])[0];

/** The visit that started at message `at`, as it stands now. */
export function shopVisit(chat: Chat, at: number, states: States): ShopVisit | null {
  const opened = openingIn(chat.messages[at]);
  if (!opened) return null;
  const merchantId = opened.merchantId;
  const left = opened.wares.map((w) => ({ ...w }));
  const trades: ShopVisit["trades"] = [];
  let haggled = opened.haggled;
  let open = opened.shop;
  let stolen = 0;
  let closedBy: string | undefined;
  const stop = (why: string) => {
    if (open) closedBy = why;
    open = false;
  };
  for (const later of chat.messages.slice(at + 1)) {
    for (const e of later.swipes[later.activeSwipe]?.events ?? []) {
      // No shopping on the road or with danger at hand.
      if (e.type === "move") stop(`moved on to ${e.locationName}`);
      if (e.type === "monster" && e.change === "spawn" && (e.instance.sheet.threat ?? "standard") !== "harmless") stop(`${e.instance.name} appeared`);
      if (e.type === "shop" && e.merchantId === merchantId) {
        if (e.change === "open" || e.change === "close") open = false;
        if (e.change === "haggle" && open) haggled = e.won;
      }
      // What was taken off the counter is gone, with the shop open or not.
      if (e.type === "item" && e.ware && e.actorId === merchantId && e.delta < 0) {
        const w = left.find((x) => same(x.name, e.itemName));
        if (w) w.quantity += e.delta;
        stolen++;
      }
      if (e.type === "trade" && e.merchantId === merchantId) {
        if (open) trades.push(e);
        for (const b of e.bought) {
          const w = left.find((x) => same(x.name, b.name));
          if (w) w.quantity -= b.quantity;
        }
      }
    }
  }
  const here = chat.participants.find((p) => p.characterId === merchantId);
  if (open && (!here || !isPresent(here))) stop("they left");
  // Their own spare things: not worn or held, not quest items. Bought-up visit wares are gone from `left`;
  // their own things that were bought left their inventory with the trade.
  const st = states[merchantId];
  const own = (st?.inventory ?? [])
    .filter((i) => !i.equipped && i.kind !== "quest" && !cursesOf(i).length && !left.some((w) => w.quantity > 0 && same(w.name, i.name)))
    .map(asWhole)
    .map(({ id: _id, veiled: _v, ...rest }) => ({ ...rest, own: true }));
  return { at, merchantId, open, stolen, closedBy, haggled, wares: [...left.filter((w) => w.quantity > 0), ...own], trades };
}

/** The latest visit with this merchant, over or not. */
export function lastVisit(chat: Chat, merchantId: ID, states: States): ShopVisit | null {
  for (let i = chat.messages.length - 1; i >= 0; i--) if (openingIn(chat.messages[i])?.merchantId === merchantId) return shopVisit(chat, i, states);
  return null;
}

/** The open visit with this merchant, if any (the latest one). */
export function openVisit(chat: Chat, merchantId: ID, states: States): ShopVisit | null {
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const m = chat.messages[i];
    if (m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "shop" && e.change === "open" && e.merchantId === merchantId)) {
      const v = shopVisit(chat, i, states);
      return v?.open ? v : null;
    }
  }
  return null;
}

/** "a Dagger", "3 Healing Draughts" for a trade line list. */
export function lineList(lines: { name: string; quantity: number }[]): string {
  const parts = lines.map((l) => (l.quantity > 1 ? `${l.quantity} × ${l.name}` : l.name));
  return parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}
