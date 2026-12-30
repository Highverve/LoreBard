import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Hand, Pickaxe } from "lucide-react";
import type { GameEvent, ID } from "../types";
import { useStore } from "../store";
import { chatTime } from "../lib/calendar";
import { callName } from "../lib/callname";
import { fightOf } from "../lib/combat";
import { gatherAt } from "../lib/engine";
import { gatherAbility, gatherDc, gatheringOf, goesLeft, goesUp, haul, isGo, mostGoes, PICKED_CLEAN, spotOf, toolFor, toolText } from "../lib/gathering";
import { useImage } from "../lib/images";
import { iconKey, itemsForWorld, rarityOf } from "../lib/items";
import { deriveStates, isDown } from "../lib/mechanics";
import { playerOf } from "../lib/prompt";
import { packsOf } from "../lib/recipes";
import { attributesOf, rulesOf } from "../lib/rules";
import { deriveThings } from "../lib/things";
import { ItemIconBox } from "./ItemDialog";
import { useChatCharacters } from "./useChatCharacters";
import { useVeil } from "./useVeil";

const lasts = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}` : `${min} min`);

/** Something being gathered from in the story: how many goes are left, what it takes, and what came of it so far. */
export function GatherCard({ chatId, messageId, thingId, events, fresh }: { chatId: ID; messageId: ID; thingId: ID; /** The message's own. */ events: GameEvent[]; fresh: boolean }) {
  const chat = useStore((s) => s.chats[chatId]);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const settings = useStore((s) => s.settings);
  const busy = useStore((s) => s.generating !== null);
  const all = useStore((s) => s.items);
  const characters = useChatCharacters(chatId);
  const veil = useVeil(chatId);
  const [picked, setPicked] = useState<ID | null>(null);
  const catalog = useMemo(() => itemsForWorld(Object.values(all), world?.id), [all, world?.id]);
  const now = useMemo(() => {
    if (!chat) return null;
    const t = deriveThings(chat, world).things.find((x) => x.thing.id === thingId);
    const it = t && spotOf(t.thing, gatheringOf(world));
    const has = (m: (typeof chat.messages)[number]) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "gather" && e.thingId === thingId);
    const latest = [...chat.messages].reverse().find(has)?.id === messageId;
    return { t, it, latest, states: deriveStates(chat, characters), left: t && it ? goesLeft(t, it.type, chatTime(chat, world), world) : 0 };
  }, [chat, world, characters, thingId, messageId]);
  const url = useImage(now?.it?.spot.icon);
  if (!chat || !now) return null;

  const rules = rulesOf(world);
  const goes = events.filter(isGo).filter((e) => e.thingId === thingId);
  const last = goes[goes.length - 1];
  const got = haul(events);
  const minutes = goes.reduce((n, e) => n + (e.minutes ?? 0), 0);
  const name = veil.hide(now.t?.thing.name ?? last?.name ?? "");
  const { it, t, latest, states, left } = now;
  const me = playerOf(chat, characters, settings).character;
  const group = me ? packsOf(chat, me.id, states).map((p) => characters[p.who]).filter((c) => c && states[c.id] && !isDown(c, states[c.id])) : [];
  const who = group.find((c) => c.id === picked) ?? group.find((c) => c.id === last?.actorId) ?? group[0];
  const type = it?.type;
  const tool = type && who && type.tools.length ? toolFor(type, packsOf(chat, who.id, states), rules) : undefined;
  const lacks = !!type?.tools.length && !tool;
  const byHand = lacks && !!it?.spot.gives.some((x) => x.hand);
  const live = latest && !!it && !!t;
  const why = !live ? null : t.gone || t.broken ? "Gone" : t.placeId !== chat.currentLocationId ? "Not here" : left <= 0 ? PICKED_CLEAN : fightOf(chat) ? "In a fight" : !who ? "Nobody can" : lacks && !byHand ? "No tool" : null;
  const ability = type && attributesOf(rules).find((a) => a.key === gatherAbility(type, rules));
  const most = t && type ? mostGoes(t.thing, type) : 0;

  return (
    <motion.section initial={fresh ? { opacity: 0, y: 8 } : false} animate={{ opacity: 1, y: 0 }} className="mt-2 w-full max-w-xl rounded-xl border border-ember/20 bg-ink-950/50 p-2.5 font-sans not-italic" aria-label={`Gather from ${name}`}>
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-white/4">{url ? <img src={url} alt="" className={`size-full object-cover ${live && left <= 0 ? "opacity-50 grayscale" : ""}`} /> : <Pickaxe size={18} className="text-muted" />}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm text-parchment">{name}</span>
            {live && (
              <span className="flex shrink-0 gap-1" title={`${left} of ${most} left`} aria-label={`${left} of ${most} left`}>
                {Array.from({ length: most }, (_, n) => (
                  <span key={n} className={`size-1.5 rounded-full transition-colors duration-500 ${n < left ? "bg-ember" : "bg-white/12"}`} />
                ))}
              </span>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[11px] text-muted">
            {live && type && it && (
              <>
                {type.tools.length > 0 && <span className={lacks ? "text-rose-300" : ""}>{tool ? `${veil.hide(tool.item.name)}${tool.who !== who?.id ? ` (${callName(characters[tool.who]?.name ?? "")})` : ""}${goesUp(tool.item) ? ", used up" : ""}` : `Needs ${toolText(type.tools)}`}</span>}
                {byHand && <span>By hand</span>}
                {type.fails && !lacks && <span className="tabular-nums">{ability?.short ?? type.ability.toUpperCase()} {gatherDc(it.spot, type, catalog)}</span>}
                {type.minutes > 0 && <span className="tabular-nums">{lasts(type.minutes)}</span>}
              </>
            )}
            {last?.roll && (
              <motion.span key={goes.length} initial={fresh ? { scale: 1.4 } : false} animate={{ scale: 1 }} className={`tabular-nums ${last.won ? "text-emerald-300" : "text-rose-300"}`}>
                {last.won ? "Success" : "Failure"}: {last.roll.total}
              </motion.span>
            )}
          </div>
        </div>
        {live && (
          <div className="flex shrink-0 items-center gap-1.5">
            {group.length > 1 && !why && (
              <select className="field w-24 px-2 py-1 text-xs" aria-label="Who gathers" value={who?.id} onChange={(e) => setPicked(e.target.value)}>
                {group.map((c) => (
                  <option key={c.id} value={c.id}>
                    {callName(c.name)}
                  </option>
                ))}
              </select>
            )}
            <button className="btn-primary px-3 py-1.5 text-xs" disabled={!!why || busy || !who} onClick={() => who && gatherAt(chatId, messageId, thingId, who.id)}>
              {!why && <Hand size={13} />} {why ?? "Gather"}
            </button>
          </div>
        )}
      </div>
      {goes.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/6 pt-2 text-xs">
          {got.map((g) => {
            const i = catalog.find((x) => x.name === g.name);
            const w = veil.item({ ...(i ?? {}), name: g.name });
            return (
              <motion.span key={`${g.name}-${g.quantity}`} initial={fresh ? { scale: 0.8, opacity: 0 } : false} animate={{ scale: 1, opacity: 1 }} className="flex items-center gap-1.5 rounded-lg bg-white/4 py-0.5 pr-2 pl-0.5">
                <ItemIconBox icon={i?.icon ?? chat.itemIcons?.[iconKey(g.name)]} size={22} />
                <span className={rarityOf(i?.rarity).text}>{w.name}</span>
                {g.quantity > 1 && <span className="tabular-nums text-muted">×{g.quantity}</span>}
              </motion.span>
            );
          })}
          {!got.length && <span className="text-muted">{live && left > 0 ? "Nothing yet" : "Nothing"}</span>}
          <span className="ml-auto text-[11px] tabular-nums text-muted">
            {goes.length} {goes.length === 1 ? "try" : "tries"}{minutes > 0 && ` · ${lasts(minutes)}`}
          </span>
        </div>
      )}
    </motion.section>
  );
}
