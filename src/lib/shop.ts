/**
 * Merchants: who trades, what they have on a visit, and what things cost.
 *
 * A visit starts with a shop "open" event holding the wares the merchant has
 * beyond their own inventory (picked from the world's catalog to suit their
 * trade). What's left, prices and haggling are worked out from the events.
 */
import type { CatalogItem, Character, Chat, GameEvent, ID, Item, Ware } from "../types";
import { copyFields, rarityOf } from "./items";
import type { States } from "./mechanics";
import { isPresent } from "./scene";

/** Words that mark someone who sells for a living. */
const TRADE = /\b(merchant|trader|shop|shopkeep|vendor|peddler|pedlar|hawker|smith|blacksmith|armou?rer|weaponsmith|fletcher|bowyer|alchemist|apothecary|herbalist|innkeeper|tavern ?keeper|barkeep|fence|quartermaster|tinker|tailor|haberdasher|jeweler|jeweller|outfitter|provisioner|chandler|stall|market|wares|sells?)/i;

const traits = (c: Character) => `${c.tags.join(" ")} ${c.stats.className} ${c.description} ${c.personality}`.replace(/_/g, " ");

export const isMerchant = (c: Character) => TRADE.test(`${c.tags.join(" ")} ${c.stats.className}`.replace(/_/g, " ")) || /\b(merchant|shopkeep|trader|sells)\b/i.test(c.description);

/** What kinds of goods their trade suggests (none = a bit of everything). */
function kindsFor(c: Character): Item["kind"][] {
  const t = traits(c).toLowerCase();
  const kinds = new Set<Item["kind"]>();
  if (/smith|armou?r|weapon|fletch|bow|blade|forge/.test(t)) kinds.add("weapon").add("armor");
  if (/tailor|haberdash|outfit|cloth|garment|seamstress|leather/.test(t)) kinds.add("armor");
  if (/alchem|apothec|herb|potion|healer|tavern|inn|barkeep|provision|chandler/.test(t)) kinds.add("consumable");
  if (/jewel|curio|antiqu|fence|tinker/.test(t)) kinds.add("misc");
  return [...kinds];
}

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{4,}/g) ?? []);

/**
 * Wares for a visit: catalog items that suit their trade and their world, by
 * rarity (common things often, rare ones now and then, nothing legendary).
 * Someone who doesn't sell for a living has only their own things.
 */
export function pickWares(merchant: Character, catalog: CatalogItem[], count = 10): Ware[] {
  if (!isMerchant(merchant)) return [];
  const kinds = kindsFor(merchant);
  const theirs = words(traits(merchant));
  const pool = catalog
    .filter((i) => i.kind !== "quest" && i.rarity !== "legendary" && i.rarity !== "artifact")
    .map((i) => {
      const fits = !kinds.length || kinds.includes(i.kind) ? 3 : 0.4;
      const echo = [...words(`${i.name} ${i.description}`)].some((w) => theirs.has(w)) ? 2 : 1;
      return { i, w: rarityOf(i.rarity).weight * fits * echo };
    });
  const out: Ware[] = [];
  while (out.length < count && pool.length) {
    const total = pool.reduce((s, p) => s + p.w, 0);
    let r = Math.random() * total;
    const k = pool.findIndex((p) => (r -= p.w) <= 0);
    const { i } = pool.splice(k < 0 ? pool.length - 1 : k, 1)[0];
    const many = i.kind === "consumable" ? 2 + Math.floor(Math.random() * 4) : i.rarity === "common" && Math.random() < 0.4 ? 2 : 1;
    out.push({ ...copyFields(i), quantity: many });
  }
  return out;
}

/** What something is worth in coins: its own value, else its rarity's. */
export const worth = (i: { value?: number; rarity?: Item["rarity"] }) => Math.max(1, Math.round(i.value ?? rarityOf(i.rarity).value));

/** Prices on this visit: haggling well gets a better deal, badly a worse one. */
export function rates(haggled?: boolean) {
  return haggled === true ? { buy: 0.85, sell: 0.6 } : haggled === false ? { buy: 1.1, sell: 0.4 } : { buy: 1, sell: 0.5 };
}
export const buyPrice = (i: { value?: number; rarity?: Item["rarity"] }, haggled?: boolean) => Math.max(1, Math.round(worth(i) * rates(haggled).buy));
export const sellPrice = (i: { value?: number; rarity?: Item["rarity"]; kind?: Item["kind"] }, haggled?: boolean) =>
  i.kind === "quest" ? 0 : Math.max(1, Math.floor(worth(i) * rates(haggled).sell));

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
  /** Trades made on this visit. */
  trades: Extract<GameEvent, { type: "trade" }>[];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The visit a shop "open" event at message `at` started, as it stands now. */
export function shopVisit(chat: Chat, at: number, states: States): ShopVisit | null {
  const m = chat.messages[at];
  const opened = m?.swipes[m.activeSwipe]?.events?.find((e): e is Extract<GameEvent, { type: "shop"; change: "open" }> => e.type === "shop" && e.change === "open");
  if (!opened) return null;
  const merchantId = opened.merchantId;
  const left = opened.wares.map((w) => ({ ...w }));
  const trades: ShopVisit["trades"] = [];
  let haggled: boolean | undefined;
  let open = true;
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
      if (e.type === "trade" && e.merchantId === merchantId && open) {
        trades.push(e);
        for (const b of e.bought) {
          const w = left.find((x) => same(x.name, b.name));
          if (w) w.quantity -= b.quantity;
        }
      }
    }
    if (!open) break;
  }
  const here = chat.participants.find((p) => p.characterId === merchantId);
  if (open && (!here || !isPresent(here))) stop("they left");
  // Their own spare things: not worn or held, not quest items. Bought-up visit wares are gone from `left`;
  // their own things that were bought left their inventory with the trade.
  const st = states[merchantId];
  const own = (st?.inventory ?? [])
    .filter((i) => !i.equipped && i.kind !== "quest" && !left.some((w) => w.quantity > 0 && same(w.name, i.name)))
    .map(({ id: _id, ...rest }) => ({ ...rest, own: true }));
  return { at, merchantId, open, closedBy, haggled, wares: [...left.filter((w) => w.quantity > 0), ...own], trades };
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
