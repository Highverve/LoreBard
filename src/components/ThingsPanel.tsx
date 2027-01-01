import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Anvil, Archive, Box, Coins, DoorClosed, DoorOpen, Flame, FlameKindling, Hammer, Hand, KeyRound, Lock, Package, PackageOpen, Pickaxe, ScrollText, Search, Skull } from "lucide-react";
import type { ID, Workstation } from "../types";
import { useStore } from "../store";
import { goGather, readNotice, useThing } from "../lib/engine";
import { noticeAt } from "../lib/errands";
import { chatTime } from "../lib/calendar";
import { gatheringOf, goesLeft, mostGoes, PICKED_CLEAN, spotOf } from "../lib/gathering";
import { deriveStates, isDead } from "../lib/mechanics";
import { bodiesAt, bodyOf, deedRoll, deedsFor, deriveThings, groundOf, stateWords, thingsAt, type Deed, type ThingNow } from "../lib/things";
import { useImage } from "../lib/images";
import { iconKey, iconOf, rarityOf } from "../lib/items";
import { PanelSection } from "./PanelSection";
import { HoldDialog } from "./HoldCard";
import { CraftDialog } from "./CraftDialog";
import { craftingOf, stationOf } from "../lib/recipes";
import { ItemIconBox } from "./ItemDialog";
import { Avatar } from "./Avatar";
import { useChatCharacters } from "./useChatCharacters";
import { useVeil } from "./useVeil";

const DEED: Record<Deed, { label: string; icon: typeof Box }> = {
  open: { label: "Open", icon: DoorOpen },
  search: { label: "Look inside", icon: PackageOpen },
  close: { label: "Close", icon: DoorClosed },
  pick: { label: "Pick the lock", icon: KeyRound },
  break: { label: "Break", icon: Hammer },
  light: { label: "Light", icon: Flame },
  douse: { label: "Put out", icon: FlameKindling },
  take: { label: "Take", icon: Hand },
};

/** What stands in the place you're in, or what lies about. */
export function ThingsPanel({ chatId, part }: { chatId: ID; part: "objects" | "ground" }) {
  const chat = useStore((s) => s.chats[chatId]);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const furnish = useStore((s) => s.settings.furnish);
  const veil = useVeil(chatId);
  const busy = useStore((s) => s.generating !== null);
  const characters = useChatCharacters(chatId);
  const [open, setOpen] = useState<ID | null>(null);
  const [hold, setHold] = useState<ID | null>(null);
  const [craft, setCraft] = useState<string | null>(null);
  const crafting = craftingOf(world);

  const place = chat?.currentLocationId;
  const { here, loose, bodies, now } = useMemo(() => {
    if (!chat) return { here: [], loose: undefined, bodies: [], now: 0 };
    const scene = deriveThings(chat, world);
    const states = deriveStates(chat, characters);
    // What can be worked at comes first.
    const g = gatheringOf(world);
    const use = (t: ThingNow) => (t.broken ? 2 : spotOf(t.thing, g) ? 0 : stationOf(t.thing, craftingOf(world)) ? 1 : 2);
    return { now: chatTime(chat, world), here: thingsAt(scene, place).sort((a, b) => use(a) - use(b)), loose: scene.holds[groundOf(place)], bodies: bodiesAt(chat, place, (id) => isDead(states[id])).map((id) => characters[id]).filter(Boolean) };
  }, [chat, world, characters, place]);
  // Not in any place on the map: nothing to list.
  if (!chat || !place) return null;
  const player = chat.playerCharacterId ? characters[chat.playerCharacterId] : undefined;
  const items = loose?.items ?? [];
  /** What there is to gather from it. */
  const spot = (t: ThingNow): Spot | undefined => {
    const it = t.broken ? undefined : spotOf(t.thing, gatheringOf(world));
    return it && { label: it.type.name, icon: it.spot.icon, left: goesLeft(t, it.type, now, world), most: mostGoes(t.thing, it.type), onGather: () => goGather(chatId, t.thing.id) };
  };
  const lying = items.length + (loose?.coins ? 1 : 0) + bodies.length;

  return (
    <>
      {part === "objects" && (
      <PanelSection id="things" title="Objects" icon={<Box size={12} />} count={here.length} empty={here.length === 0}>
        {here.length === 0 ? (
          <p className="text-xs text-muted/70">{furnish ? "Objects are noted here on the next reply, and as the story brings them up." : "The story adds objects as they come up. Places can have their own, in the Places tab."}</p>
        ) : (
          <div className="space-y-1.5">
            <AnimatePresence initial={false}>
              {here.map((t, at) => (
                <ThingRow at={at} name={veil.hide(t.thing.name)} key={t.thing.id} t={t} station={stationOf(t.thing, crafting)} onCraft={setCraft} spot={spot(t)} picture={chat.itemIcons?.[iconKey(t.thing.name)]} open={open === t.thing.id} onOpen={() => setOpen((o) => (o === t.thing.id ? null : t.thing.id))} disabled={busy || !player} onRead={noticeAt(chat, t.thing.id) && !t.broken ? () => readNotice(chatId, noticeAt(chat, t.thing.id)!) : undefined} onDeed={(d) => (d === "search" && t.filled ? setHold(t.thing.id) : useThing(chatId, t.thing.id, d))} />
              ))}
            </AnimatePresence>
          </div>
        )}
      </PanelSection>
      )}

      {part === "ground" && (
      <PanelSection
        id="ground"
        title="Items"
        icon={<Package size={12} />}
        count={lying}
        empty={lying === 0}
        action={
          <button className="icon-btn" title="Pick up, or drop something from your pack" disabled={!player} onClick={() => setHold(groundOf(place))}>
            <Archive size={14} />
          </button>
        }
      >
        {lying === 0 ? (
          <p className="text-xs text-muted/70">What you or others drop, and what fallen foes leave behind, lies here. Use the box above to drop something.</p>
        ) : (
          <div className="space-y-1">
            {bodies.map((c) => (
              <button key={c.id} className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-xs hover:bg-white/5" title={`Look through what ${c.name} had on them`} onClick={() => setHold(bodyOf(c.id))}>
                <Avatar name={c.name} color={c.color} src={c.avatar} size={28} />
                <span className="min-w-0 flex-1 truncate text-parchment">{c.name}</span>
                <span className="flex items-center gap-1 text-[10px] text-muted">
                  <Skull size={11} /> dead
                </span>
              </button>
            ))}
            {items.map((i) => (
              <button key={i.name} className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-xs hover:bg-white/5" title={[veil.item(i).effect, veil.item(i).description].filter(Boolean).join(" — ") || undefined} onClick={() => setHold(groundOf(place))}>
                <ItemIconBox icon={iconOf(i, chat.itemIcons)} size={28} />
                <span className={`min-w-0 flex-1 truncate ${rarityOf(i.rarity).text}`}>{veil.item(i).name}</span>
                {i.quantity > 1 && <span className="tabular-nums text-muted">×{i.quantity}</span>}
              </button>
            ))}
            {!!loose?.coins && (
              <button className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-xs hover:bg-white/5" onClick={() => setHold(groundOf(place))}>
                <span className="grid size-7 place-items-center rounded-lg bg-yellow-400/10">
                  <Coins size={14} className="text-yellow-300/80" />
                </span>
                <span className="flex-1 text-yellow-100 tabular-nums">{loose.coins.toLocaleString()} coins</span>
              </button>
            )}
          </div>
        )}
      </PanelSection>
      )}
      <CraftDialog chatId={chatId} who={player?.id} station={craft ?? undefined} open={!!craft} onClose={() => setCraft(null)} />
      <HoldDialog chatId={chatId} holdId={hold} onClose={() => setHold(null)} />
    </>
  );
}

interface Spot {
  label: string;
  icon?: string;
  left: number;
  most: number;
  onGather: () => void;
}

function ThingRow({ at, t, name, picture, open, onOpen, disabled, onDeed, onRead, station, onCraft, spot }: { onRead?: () => void; /** Its place in the list: only when that changes does it slide, not when a window it's in is moved. */ at: number; spot?: Spot; station?: Workstation; onCraft: (key: string) => void; t: ThingNow; /** As it may be shown. */ name: string; picture?: string; open: boolean; onOpen: () => void; disabled: boolean; onDeed: (d: Deed) => void }) {
  const x = t.thing;
  const url = useImage(spot?.icon ?? picture);
  const Icon = spot ? Pickaxe : t.locked ? Lock : x.light ? Flame : x.holds ? (t.open ? PackageOpen : Package) : x.opens ? (t.open ? DoorOpen : DoorClosed) : Box;
  return (
    <motion.div layout="position" layoutDependency={at} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, height: 0 }} className={`rounded-xl border bg-ink-950/40 ${open ? "border-ember/30" : "border-white/5"}`}>
      <button className="flex w-full items-center gap-2.5 px-2.5 py-2 text-left" onClick={onOpen}>
        <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg bg-white/4">
          {url ? (
            <img src={url} alt="" className={`size-full object-cover ${t.broken ? "opacity-40 grayscale" : ""}`} />
          ) : (
            <Icon size={15} className={t.broken ? "text-muted/50" : t.lit ? "text-amber-300" : "text-muted"} />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-sm ${t.broken ? "text-muted line-through" : "text-parchment"}`}>{name}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1">
            {station && !t.broken && !name.toLowerCase().includes(station.name.toLowerCase()) && <span className="rounded-full bg-ember/10 px-1.5 py-px text-[10px] text-ember">{station.name}</span>}
            {spot && !name.toLowerCase().includes(spot.label.toLowerCase()) && <span className="rounded-full bg-ember/10 px-1.5 py-px text-[10px] text-ember">{spot.label}</span>}
            {[...(spot && spot.left <= 0 ? [PICKED_CLEAN] : []), ...stateWords(t)].map((w) => (
              <span key={w} className={`rounded-full px-1.5 py-px text-[10px] ${w === "Lit" ? "bg-amber-300/15 text-amber-200" : w === "Broken" || w === "Lock jammed" ? "bg-rose-500/15 text-rose-200" : w === "Locked" ? "bg-sky-400/10 text-sky-200" : "bg-white/6 text-muted"}`}>
                {w}
              </span>
            ))}
          </span>
        </span>
        {spot && (
          <span className="shrink-0 text-[11px] tabular-nums text-muted" title="How often it still gives something">
            {spot.left}/{spot.most}
          </span>
        )}
        {!t.broken && !!x.durability && (
          <span className="shrink-0 text-[11px] tabular-nums text-muted" title="Durability: the blows it still stands">
            {t.left}/{x.durability}
          </span>
        )}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="space-y-2 px-2.5 pb-2.5">
              {x.text && <p className="font-serif text-xs text-parchment/80">{x.text}</p>}
              <div className="flex flex-wrap gap-1.5">
                {spot && (
                  <button disabled={disabled || spot.left <= 0} onClick={spot.onGather} className="flex items-center gap-1.5 rounded-lg border border-ember/30 bg-ember/10 px-2 py-1 text-xs text-ember transition hover:bg-ember/20 disabled:opacity-40">
                    <Pickaxe size={12} /> Gather
                  </button>
                )}
                {station && !t.broken && (
                  <button disabled={disabled} onClick={() => onCraft(station.key)} className="flex items-center gap-1.5 rounded-lg border border-ember/30 bg-ember/10 px-2 py-1 text-xs text-ember transition hover:bg-ember/20 disabled:opacity-40">
                    <Anvil size={12} /> Craft
                  </button>
                )}
                {onRead && (
                  <button disabled={disabled} onClick={onRead} className="flex items-center gap-1.5 rounded-lg border border-ember/30 bg-ember/10 px-2 py-1 text-xs text-ember transition hover:bg-ember/20 disabled:opacity-40">
                    <ScrollText size={12} /> Read
                  </button>
                )}
                {deedsFor(t).map((d) => {
                  const { label, icon: I } = DEED[d];
                  const roll = deedRoll(x, d);
                  const shut = d === "open" && t.locked;
                  return (
                    <button
                      key={d}
                      disabled={disabled}
                      title={roll ? `Needs ${roll.dc} or more on a d20 with ${roll.ability === "dex" ? "Dexterity" : "Strength"}${d === "break" ? ". A weapon helps (+2); a strong blow counts double" : ". A bad failure jams the lock"}` : shut ? (x.key ? `Locked. It opens if you carry the ${x.key}` : "Locked") : undefined}
                      onClick={() => onDeed(d)}
                      className="flex items-center gap-1.5 rounded-lg border border-white/8 px-2 py-1 text-xs text-parchment transition hover:border-ember/40 hover:bg-ember/10 disabled:opacity-40"
                    >
                      {d === "search" && !x.opens ? <Search size={12} /> : <I size={12} />}
                      {d === "search" && !x.opens ? "Search" : shut && x.key ? "Unlock" : label}
                      {roll && <span className="text-[10px] tabular-nums text-muted">DC {roll.dc}</span>}
                    </button>
                  );
                })}
                {deedsFor(t).length === 0 && !onRead && !spot && !(station && !t.broken) && <span className="text-[11px] text-muted">There is nothing more to do with it.</span>}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
