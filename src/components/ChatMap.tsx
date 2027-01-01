import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Eye, Footprints, Lock, LockOpen, Maximize2, Moon, Undo2, X } from "lucide-react";
import type { ID } from "../types";
import { useStore } from "../store";
import { barredBy, closedNow } from "../lib/access";
import { setAccess, travelTo } from "../lib/engine";
import { chatPlaces, chatRoads } from "../lib/scene";
import { levelOf, lineage, placesOn, roadsOn } from "../lib/map";
import { calendarOf, spanLabel, travelMinutes } from "../lib/calendar";
import { fightOf } from "../lib/combat";
import { journeyOf, nextStop } from "../lib/travel";
import { riskOf, roadAhead } from "../lib/ambush";
import { groupLevel } from "../lib/assist";
import { deriveStates } from "../lib/mechanics";
import { useRealCharacters } from "../components/useChatCharacters";
import { monstersForWorld } from "../lib/monsters";
import { MapView } from "./MapView";
import { Modal } from "./PortraitGrid";

const RISK = { Low: "text-emerald-300", Medium: "text-amber-300", High: "text-rose-300" };

/**
 * The chat's map: the level the group is on, with a marker where they are.
 * Click a place to travel there, or to look at the places inside it from where
 * you are; a restricted one has a lock, and nobody just walks in. Opens large with the expand button.
 */
export function ChatMap({ chatId }: { chatId: ID }) {
  const chat = useStore((s) => s.chats[chatId]);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const busy = useStore((s) => s.generating !== null);
  const [big, setBig] = useState(false);
  const current = chat?.currentLocationId;
  // Where an ambush broke off a journey is only on the map while they stand there.
  const places = chat ? chatPlaces(chat, world).filter((l) => !l.between?.spot || l.id === current) : [];
  const monsters = useStore((s) => s.monsters);
  const characters = useRealCharacters(chatId);
  const [level, setLevel] = useState<ID | undefined>(() => levelOf(places, current));
  const [asking, setAsking] = useState<ID | undefined>();

  // Follow the group when it moves.
  useEffect(() => {
    setLevel(levelOf(places, current));
    setAsking(undefined);
  }, [current]); // eslint-disable-line react-hooks/exhaustive-deps

  const goal = asking ?? (chat && journeyOf(chat)?.id);
  const ahead = useMemo(() => (chat && goal ? roadAhead(chat, world, monstersForWorld(Object.values(monsters), world?.id), goal, groupLevel({ chat, characters, states: deriveStates(chat, characters) })) : undefined), [chat, world, monsters, goal, characters]);

  if (!chat || !world) return null;
  const shown = placesOn(places, level);
  const trail = lineage(places, level).reverse();
  // The group's place on this map: where it is, or the place on this map it's somewhere inside of.
  const marker = lineage(places, current).find((l) => shown.includes(l));
  const inside = (id: ID) => places.filter((l) => l.parentId === id).length;
  // Standing at a stop: going on is offered without asking for it on the map.
  const journey = asking ? undefined : journeyOf(chat);
  const target = places.find((l) => l.id === (asking ?? journey?.id));
  const closed = closedNow(chat, world);
  const gate = target && barredBy(chat, world, target.id);
  const atIt = target?.id === current;
  const shut = !!target && closed.has(target.id);
  const stop = target && !atIt && !gate && nextStop(chat, world, target.id);
  const cal = calendarOf(world);
  const trip = target && `${spanLabel(cal, travelMinutes(places, current, target.id, cal))}${stop ? `, ${stop.left > 1 ? `${stop.left} stops` : "a stop"} on the way` : ""}`;

  const fighting = !!fightOf(chat);
  const risk = ahead && riskOf(ahead.chance);
  // Stopped between two places: back is as easy as on.
  const spot = places.find((l) => l.id === current)?.between;
  const back = journey && spot?.spot && places.find((l) => l.id === spot.from);
  const travel = (id: ID) => {
    setAsking(undefined);
    setBig(false);
    void travelTo(chatId, id);
  };

  const look = (id: ID) => (setLevel(id), setAsking(undefined));

  /** The way to a place from where the group is, for the map's hover. */
  const wayTo = (id: ID) => (id === current ? "you are here" : barredBy(chat, world, id) ? "restricted" : `${spanLabel(cal, travelMinutes(places, current, id, cal))} away`);

  const pane = (large: boolean) => (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 px-1 pb-1.5 text-[11px] text-muted">
        {level !== undefined && (
          <button className="icon-btn size-5 shrink-0" title="Up a level" onClick={() => setLevel(levelOf(places, level))}>
            <ChevronLeft size={12} />
          </button>
        )}
        <nav className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden whitespace-nowrap">
          <button className={`truncate ${level ? "hover:text-parchment" : "text-parchment"}`} onClick={() => setLevel(undefined)}>
            {world.name}
          </button>
          {trail.map((l) => (
            <span key={l.id} className="flex min-w-0 items-center gap-1">
              <ChevronRight size={10} className="shrink-0" />
              <button className={`truncate ${l.id === level ? "text-parchment" : "hover:text-parchment"}`} onClick={() => setLevel(l.id)}>
                {l.name}
              </button>
            </span>
          ))}
        </nav>
        {!large && (
          <button className="icon-btn size-5 shrink-0" title="Open the map large" onClick={() => setBig(true)}>
            <Maximize2 size={11} />
          </button>
        )}
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-xl ring-1 ring-black/40">
        <MapView
          key={`${level ?? "world"}:${large}`}
          places={shown}
          roads={roadsOn(chatRoads(chat, world), shown)}
          marker={marker?.id}
          markerInside={!!marker && marker.id !== current}
          inside={inside}
          locked={(id) => closed.has(id)}
          note={wayTo}
          scale={large ? 1 : 0.62}
          empty="Nothing on this map yet."
          onPick={setAsking}
          onOpen={(id) => inside(id) > 0 && look(id)}
        />
        {target && (
          <div className="absolute inset-x-2 top-2 rounded-xl bg-ink-950/90 px-3 py-2 text-xs text-parchment shadow-lg ring-1 ring-white/10">
            <div className="flex items-center gap-2">
              {gate ? <Lock size={14} className="shrink-0 text-ember" /> : <Footprints size={14} className="shrink-0 text-ember" />}
              <span className="min-w-0 flex-1">
                {gate || atIt ? "" : journey ? "On the way to " : "Go to "}
                <b className="font-semibold">{target.name}</b>
                {!gate && !atIt && !journey && "?"}{" "}
                <span className="block text-muted">{atIt ? "You are here" : gate ? (gate.id === target.id ? "Restricted" : `${gate.name} is restricted`) : trip}</span>
                {!atIt && !gate && (risk || ahead?.dark) && (
                  <span className="mt-0.5 flex items-center gap-2 text-[11px]">
                    {risk && <span className={RISK[risk]}>{risk} risk</span>}
                    {ahead?.dark && (
                      <span className="flex items-center gap-1 text-sky-200">
                        <Moon size={10} /> {ahead.dark === "now" ? "By night" : "Night falls on the way"}
                      </span>
                    )}
                  </span>
                )}
              </span>
              {!journey && (
                <button className="icon-btn size-6" title="Close" onClick={() => setAsking(undefined)}>
                  <X size={12} />
                </button>
              )}
            </div>
            <div className="mt-1.5 flex items-center gap-1.5">
              {!atIt && !gate && (
                <button
                  className="btn-primary px-2.5 py-1 text-xs"
                  disabled={busy || fighting}
                  title={busy ? "Wait for the current reply to finish" : fighting ? "Get away from the fight first" : undefined}
                  onClick={() => travel(target.id)}
                >
                  {journey ? "Go on" : "Go"}
                </button>
              )}
              {back && (
                <button className="btn-ghost px-2.5 py-1 text-xs" disabled={busy || fighting} title={fighting ? "Get away from the fight first" : `To ${back.name}`} onClick={() => travel(back.id)}>
                  <Undo2 size={12} /> Turn back
                </button>
              )}
              {inside(target.id) > 0 && target.id !== level && (
                <button className="btn-ghost px-2.5 py-1 text-xs" onClick={() => look(target.id)}>
                  <Eye size={13} /> Look inside
                </button>
              )}
              {!journey && (
                <button className="icon-btn ml-auto size-6" disabled={busy} title={shut ? "Open it to the group" : "Restrict it"} onClick={() => setAccess(chatId, target.id, shut)}>
                  {shut ? <LockOpen size={12} /> : <Lock size={12} />}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div className="h-[var(--map-height,15rem)]">{pane(false)}</div>
      <Modal open={big} onClose={() => setBig(false)} width="max-w-5xl">
        <header className="flex items-center justify-between border-b border-white/5 px-4 py-3">
          <div className="font-display text-lg text-parchment">Map</div>
          <button className="icon-btn" onClick={() => setBig(false)}>
            <X size={16} />
          </button>
        </header>
        <div className="min-h-0 flex-1 p-3">{pane(true)}</div>
      </Modal>
    </>
  );
}
