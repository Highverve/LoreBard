import { useMemo, useRef, useState, type ReactNode } from "react";
import { readNotice } from "../lib/engine";
import { noticeOn } from "../lib/errands";
import { Bandage, BookOpen, FlaskConical, Footprints, Gem, Hammer, Hand, HardHat, Link2, Package, PersonStanding, Shirt, Swords, X } from "lucide-react";
import type { BodySlot, Character, Item, ItemAction, ParticipantState } from "../types";
import { useStore } from "../store";
import { partsOf, PART_STATES, placeFor, ruined, slotsOf, tied } from "../lib/body";
import { iconFor } from "../lib/library";
import { useImage } from "../lib/images";
import { iconOf, rarityOf } from "../lib/items";
import { workText } from "../lib/enchant";
import { effectDoes, rulesFor } from "../lib/rules";
import { boundTo, cursesOf, curseNames, triedAlready } from "../lib/unknown";
import { isOn } from "../lib/itembars";
import { fightOf } from "../lib/combat";
import { barText, BarStrip, tileBars } from "./ItemBars";
import { ItemCard, type CardAnchor } from "./ItemCard";
import { useVeil } from "./useVeil";

const SLOT_ICONS: Record<string, typeof Shirt> = { head: HardHat, chest: Shirt, back: PersonStanding, hands: Hand, hand: Hand, legs: PersonStanding, feet: Footprints, accessory: Gem };
const KIND_ICONS: Record<Item["kind"], typeof Shirt> = { weapon: Swords, armor: Shirt, consumable: FlaskConical, quest: BookOpen, misc: Package };

/** An item's picture filling its tile, or a plain glyph when it has none. */
function Picture({ item, icon }: { item: Item; icon?: string }) {
  const library = useStore((s) => s.library);
  const entry = useMemo(() => (icon ? null : iconFor(Object.values(library), item.name)), [library, item.name, icon]);
  const url = useImage(icon ?? entry?.image);
  const Glyph = KIND_ICONS[item.kind];
  return url ? <img src={url} alt="" className="size-full object-cover" /> : <Glyph size={18} className="text-muted" />;
}

const about = (i: Item, first?: string) => [i.name, [rarityOf(i.rarity).label, i.kind, i.dice].filter(Boolean).join(" · "), i.effect, i.description, first].filter(Boolean).join("\n");

/** One square: a picture or a sign of what goes there, with a word under it. */
function Tile({ label, title, tone = "", disabled, onClick, corner, open, item, children }: { /** It has a card, which is open. */ open?: boolean; item?: boolean; label: string; title: string; tone?: string; disabled?: boolean; onClick?: (tile: HTMLElement) => void; corner?: ReactNode; children: ReactNode }) {
  return (
    <button type="button" disabled={disabled} title={title} aria-expanded={item ? !!open : undefined} data-item-tile={item || undefined} onClick={(e) => onClick?.(e.currentTarget)} className="group/gear relative flex w-full min-w-0 flex-col items-center gap-0.5 text-left transition enabled:hover:brightness-125 disabled:cursor-default">
      <span className={`relative grid aspect-square w-full place-items-center overflow-hidden rounded-lg border bg-ink-950/60 ${tone} ${open ? "ring-1 ring-ember/70" : ""}`}>
        {children}
        {corner}
      </span>
      <span className="line-clamp-2 w-full text-center text-[10px] leading-tight break-words text-muted">{label}</span>
    </button>
  );
}

/** It's on: lit, running. */
const Glow = () => <span aria-hidden className="absolute top-1 right-1 size-2 rounded-full bg-amber-300 shadow-[0_0_6px_2px] shadow-amber-400/70" />;

/** What someone has on, slot by slot, and under it their pack. Click a thing for its card and what can be done with it, and an empty slot to see what fits. */
export function Gear({ chatId, c, st, locked, others, onWear, onAct, onCraft }: { onCraft: () => void; /** Who else is here to aim at, foes first. */ others: Character[]; chatId: string; c: Character; st: ParticipantState; /** They can't be told what to do now. */ locked: boolean; onWear: (item: Item, on: boolean, slot?: string) => void; onAct: (item: Item, action: ItemAction, more: { target?: string; quantity?: number }) => void }) {
  const icons = useStore((s) => s.chats[chatId]?.itemIcons);
  const chat = useStore((s) => s.chats[chatId]);
  const veil = useVeil(chatId);
  const rules = rulesFor(c);
  /** What the tile says of it: its plain name while nobody knows it, and what's wrong with it once that's found out. */
  const say = (i: Item, first?: string) => about(veil.item(i), [i.veiled !== "all" && workText(i, rules), barText(i, rules), !i.veiled && cursesOf(i).length > 0 && `Defects: ${curseNames(i, rules)}`, first].filter(Boolean).join("\n"));
  const [picking, setPicking] = useState<string | null>(null);
  const [card, setCard] = useState<CardAnchor | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const show = (i: Item, tile: HTMLElement) => (setPicking(null), setCard(card?.id === i.id && card.tile === tile ? null : { id: i.id, tile, grid: box.current! }));
  const icon = (i: Item) => iconOf(i, icons);
  const slots = slotsOf(c);
  const bad = ruined(c, st);
  const fast = tied(st);
  const inSlot = (s: BodySlot) => st.inventory.find((i) => i.equipped && i.at?.includes(s.key));
  // One of three daggers in hand leaves two in the pack.
  const pack = st.inventory.map((i) => ({ i, n: i.quantity - (i.equipped && i.at?.length ? 1 : 0) })).filter((x) => x.n > 0);
  const open = slots.find((s) => s.key === picking && !bad.has(s.key));
  const fitting = open ? pack.filter(({ i }) => !i.equipped && placeFor(c, st, i, open.key)?.includes(open.key)) : [];

  const ours = !!chat?.participants.some((p) => p.characterId === c.id && p.status === "group") || chat?.playerCharacterId === c.id;
  const held = card && st.inventory.find((i) => i.id === card.id);
  const notice = chat && held && ours ? noticeOn(chat, held) : undefined;

  return (
    <div ref={box} className="space-y-2 px-1 pb-1">
      {card && held && (
        <ItemCard
          key={held.id}
          anchor={card}
          item={held}
          shown={veil.item(held)}
          c={c}
          rules={rules}
          picture={<Picture item={held} icon={icon(held)} />}
          locked={locked}
          tried={!!chat && !!held.veiled && triedAlready(chat, c.id, held.name, "inspect")}
          fighting={!!chat && !!fightOf(chat)}
          others={others}
          mates={chat?.participants.filter((p) => p.status === "group").map((p) => p.characterId) ?? []}
          stolen={ours && held.owners ? veil.hide(held.owners.map((o) => o.name).join(", ")) : undefined}
          count={held.quantity}
          onRead={notice ? () => (setCard(null), readNotice(chatId, notice)) : undefined}
          onAct={(a, more) => (setCard(null), onAct(held, a, more))}
          onClose={() => setCard(null)}
        />
      )}
      {slots.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(56px,1fr))] gap-1.5">
          {slots.map((s) => {
            const i = inSlot(s);
            const states = partsOf(st).filter((a) => a.effect.part!.slot === s.key).map((a) => a.effect);
            const wound = states.find((e) => PART_STATES[e.part!.state].wound);
            const bound = fast.has(s.key) || (!!i && !i.veiled && boundTo(i, rules));
            const Glyph = SLOT_ICONS[s.fits] ?? PersonStanding;
            const wrong = states.map((e) => `${e.name}: ${e.text}. ${effectDoes(e, rulesFor(c))}`).join("\n");
            return (
              <div key={s.key} className="relative min-w-0">
              <Tile
                label={i ? veil.item(i).name : s.name}
                title={i ? say(i, [s.name, wrong].filter(Boolean).join("\n")) : [`${s.name}: empty`, wrong, !locked && !bad.has(s.key) && "Click to see what fits."].filter(Boolean).join("\n")}
                tone={wound ? (wound.part!.state === "maimed" ? "border-rose-400" : "border-rose-400/50") : bound ? "border-sky-300/60" : i ? rarityOf(i.rarity).border : picking === s.key ? "border-ember/60" : "border-dashed border-white/10"}
                item={!!i}
                open={!!i && card?.id === i.id}
                disabled={!i && (locked || bad.has(s.key))}
                onClick={(tile) => (i ? show(i, tile) : (setCard(null), setPicking(picking === s.key ? null : s.key)))}
                corner={(wound || bound) && <span className="absolute right-0.5 bottom-0.5 flex rounded bg-ink-950/80">{wound && <Bandage size={12} className="text-rose-300" />}{bound && <Link2 size={12} className="text-sky-300" />}</span>}
              >
                {i ? <><Picture item={i} icon={icon(i)} /><BarStrip bars={tileBars(i, rules)} />{i.pieces?.some(isOn) && <Glow />}</> : bad.has(s.key) ? <X size={16} className={wound ? "text-rose-300/70" : "text-sky-300/70"} /> : <Glyph size={15} className="text-muted/35" />}
              </Tile>
              </div>
            );
          })}
        </div>
      )}

      {open && (
        <div className="rounded-lg border border-ember/20 bg-ember/5 p-2">
          <div className="mb-1 text-[10px] text-muted">{fitting.length ? `For ${open.name.toLowerCase()}` : `Nothing in the pack fits here (${open.name.toLowerCase()}).`}</div>
          {fitting.map(({ i }) => (
            <button key={i.id} type="button" title={say(i)} className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-xs text-parchment hover:bg-white/5" onClick={() => (setPicking(null), onWear(i, true, open.key))}>
              <span className="min-w-0 flex-1 truncate">{veil.item(i).name}</span>
              {veil.item(i).dice && <span className="font-mono text-muted">{i.dice}</span>}
            </button>
          ))}
        </div>
      )}

      <div className="flex items-baseline justify-between text-[10px] font-semibold tracking-wider text-muted/70 uppercase">
        <span className="flex items-center gap-2">
          Pack
          {!locked && (
            <button type="button" className="flex items-center gap-1 rounded-full border border-white/8 px-2 py-0.5 font-normal tracking-normal text-parchment normal-case transition hover:border-ember/40 hover:bg-ember/10" onClick={onCraft}>
              <Hammer size={10} /> Craft
            </button>
          )}
        </span>
        <span className="font-normal tracking-normal text-yellow-100/80 normal-case tabular-nums">{(st.coins ?? 0).toLocaleString()} coins</span>
      </div>
      {pack.length ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(56px,1fr))] gap-1.5">
          {pack.map(({ i, n }) => {
            return (
              <div key={i.id} className="relative min-w-0">
              <Tile label={veil.item(i).name} title={say(i)} item open={card?.id === i.id} tone={rarityOf(i.rarity).border} onClick={(tile) => show(i, tile)} corner={i.equipped && !i.at?.length ? <span className="absolute right-0.5 bottom-0.5 rounded bg-ink-950/80 px-0.5 text-[10px] text-ember">on</span> : n > 1 && <span className="absolute top-0.5 left-1 rounded bg-ink-950/80 px-0.5 text-[10px] tabular-nums">×{n}</span>}>
                <Picture item={i} icon={icon(i)} />
                {!i.equipped && <BarStrip bars={tileBars(i, rules)} />}
                {!i.equipped && i.pieces?.some(isOn) && <Glow />}
              </Tile>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="text-xs text-muted">Empty.</div>
      )}
    </div>
  );
}
