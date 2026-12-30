import { useMemo, useState, type ReactNode } from "react";
import { Bandage, BookOpen, Search, FlaskConical, Footprints, Gem, Hammer, Hand, HardHat, Link2, Package, PersonStanding, Shirt, Slice, Swords, X } from "lucide-react";
import type { BodySlot, Character, Item, ParticipantState } from "../types";
import { useStore } from "../store";
import { fitLabel, fitOf, partsOf, PART_STATES, placeFor, ruined, slotsOf, tied } from "../lib/body";
import { iconFor } from "../lib/library";
import { useImage } from "../lib/images";
import { iconOf, rarityOf } from "../lib/items";
import { workText } from "../lib/enchant";
import { catalogOf, effectDoes, rulesFor } from "../lib/rules";
import { boundTo, cursesOf, curseNames, triedAlready, witsName } from "../lib/unknown";
import { barText, BarStrip, tileBars } from "./ItemBars";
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
function Tile({ label, title, tone = "", disabled, onClick, corner, children }: { label: string; title: string; tone?: string; disabled?: boolean; onClick?: () => void; corner?: ReactNode; children: ReactNode }) {
  return (
    <button type="button" disabled={disabled} title={title} onClick={onClick} className="group/gear relative flex w-full min-w-0 flex-col items-center gap-0.5 text-left transition enabled:hover:brightness-125 disabled:cursor-default">
      <span className={`relative grid aspect-square w-full place-items-center overflow-hidden rounded-lg border bg-ink-950/60 ${tone}`}>
        {children}
        {corner}
      </span>
      <span className="line-clamp-2 w-full text-center text-[10px] leading-tight break-words text-muted">{label}</span>
    </button>
  );
}

/** What someone has on, slot by slot, and under it their pack. Click a thing in the pack to put it on or use it, one that's on to take it off, and an empty slot to see what fits. */
export function Gear({ chatId, c, st, locked, onWear, onUse, onInspect, onButcher, onCraft }: { onCraft: () => void; onButcher: (item: Item) => void; onInspect: (item: Item) => void; chatId: string; c: Character; st: ParticipantState; /** They can't be told what to do now. */ locked: boolean; onWear: (item: Item, on: boolean, slot?: string) => void; onUse: (item: Item) => void }) {
  const icons = useStore((s) => s.chats[chatId]?.itemIcons);
  const chat = useStore((s) => s.chats[chatId]);
  const veil = useVeil(chatId);
  const rules = rulesFor(c);
  /** What the tile says of it: its plain name while nobody knows it, and what's wrong with it once that's found out. */
  const say = (i: Item, first?: string) => about(veil.item(i), [i.veiled !== "all" && workText(i, rules), barText(i, rules), !i.veiled && cursesOf(i).length > 0 && `Defects: ${curseNames(i, rules)}`, first].filter(Boolean).join("\n"));
  const look = (i: Item) => {
    if (!i.veiled && catalogOf(i)?.creature)
      return (
        <button
          type="button"
          aria-label={`Butcher ${i.name}`}
          title="Butcher"
          disabled={locked}
          onClick={() => onButcher(i)}
          className="absolute top-0.5 right-0.5 z-10 grid size-5 place-items-center rounded-full bg-ink-950/85 text-amber-200 transition enabled:hover:bg-ember enabled:hover:text-ink-950 disabled:text-muted/50"
        >
          <Slice size={11} />
        </button>
      );
    if (!i.veiled || !chat) return null;
    const tried = triedAlready(chat, c.id, i.name, "inspect");
    return (
      <button
        type="button"
        aria-label={`Inspect ${veil.item(i).name}`}
        title={tried ? "Inspected. Try again after a long rest." : `Inspect: ${witsName(c)} roll`}
        disabled={locked || tried}
        onClick={() => onInspect(i)}
        className="absolute top-0.5 right-0.5 z-10 grid size-5 place-items-center rounded-full bg-ink-950/85 text-amber-200 transition enabled:hover:bg-ember enabled:hover:text-ink-950 disabled:text-muted/50"
      >
        <Search size={11} />
      </button>
    );
  };
  const [picking, setPicking] = useState<string | null>(null);
  const icon = (i: Item) => iconOf(i, icons);
  const slots = slotsOf(c);
  const bad = ruined(c, st);
  const fast = tied(st);
  const inSlot = (s: BodySlot) => st.inventory.find((i) => i.equipped && i.at?.includes(s.key));
  // One of three daggers in hand leaves two in the pack.
  const pack = st.inventory.map((i) => ({ i, n: i.quantity - (i.equipped ? 1 : 0) })).filter((x) => x.n > 0);
  const open = slots.find((s) => s.key === picking && !bad.has(s.key));
  const fitting = open ? pack.filter(({ i }) => !i.equipped && placeFor(c, st, i, open.key)?.includes(open.key)) : [];

  return (
    <div className="space-y-2 px-1 pb-1">
      {slots.length > 0 && (
        <div className="grid grid-cols-4 gap-1.5">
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
                title={i ? say(i, [`${s.name}. ${locked || bound ? "" : "Click to take it off."}`, wrong].filter(Boolean).join("\n")) : [`${s.name}: empty`, wrong, !locked && !bad.has(s.key) && "Click to see what fits."].filter(Boolean).join("\n")}
                tone={wound ? (wound.part!.state === "maimed" ? "border-rose-400" : "border-rose-400/50") : bound ? "border-sky-300/60" : i ? rarityOf(i.rarity).border : picking === s.key ? "border-ember/60" : "border-dashed border-white/10"}
                disabled={locked || bound || (bad.has(s.key) && !i)}
                onClick={() => (i ? (setPicking(null), onWear(i, false)) : setPicking(picking === s.key ? null : s.key))}
                corner={(wound || bound) && <span className="absolute right-0.5 bottom-0.5 flex rounded bg-ink-950/80">{wound && <Bandage size={12} className="text-rose-300" />}{bound && <Link2 size={12} className="text-sky-300" />}</span>}
              >
                {i ? <><Picture item={i} icon={icon(i)} /><BarStrip bars={tileBars(i, rules)} /></> : bad.has(s.key) ? <X size={16} className={wound ? "text-rose-300/70" : "text-sky-300/70"} /> : <Glyph size={15} className="text-muted/35" />}
              </Tile>
              {i && look(i)}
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
        <div className="grid grid-cols-4 gap-1.5">
          {pack.map(({ i, n }) => {
            const fit = fitOf(i);
            const goes = fit ? placeFor(c, st, i) : undefined;
            const todo = fit ? (goes ? `Click to put it on (${fitLabel(fit).toLowerCase()}).` : `${c.name} has nowhere to put it.`) : "Click to use it.";
            return (
              <div key={i.id} className="relative min-w-0">
              <Tile label={veil.item(i).name} title={say(i, locked ? undefined : todo)} tone={rarityOf(i.rarity).border} disabled={locked || (!!fit && (!goes || !!i.equipped))} onClick={() => (setPicking(null), fit ? onWear(i, true) : onUse(i))} corner={n > 1 && <span className="absolute top-0.5 left-1 rounded bg-ink-950/80 px-0.5 text-[10px] tabular-nums">×{n}</span>}>
                <Picture item={i} icon={icon(i)} />
                {!i.equipped && <BarStrip bars={tileBars(i, rules)} />}
              </Tile>
              {look(i)}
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
