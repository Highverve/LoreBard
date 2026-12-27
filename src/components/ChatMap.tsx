import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Footprints, Maximize2, X } from "lucide-react";
import type { ID } from "../types";
import { useStore } from "../store";
import { travelTo } from "../lib/engine";
import { chatPlaces, chatRoads } from "../lib/scene";
import { levelOf, lineage, placesOn, roadsOn } from "../lib/map";
import { calendarOf, spanLabel, travelMinutes } from "../lib/calendar";
import { journeyOf, nextStop } from "../lib/travel";
import { MapView } from "./MapView";
import { Modal } from "./PortraitGrid";

/**
 * The chat's map: the level the group is on, with a marker where they are.
 * Click a place to travel there; double-click one with places inside to look
 * at its own map. Opens large with the expand button.
 */
export function ChatMap({ chatId }: { chatId: ID }) {
  const chat = useStore((s) => s.chats[chatId]);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const busy = useStore((s) => s.generating !== null);
  const [big, setBig] = useState(false);
  const places = chat ? chatPlaces(chat, world) : [];
  const current = chat?.currentLocationId;
  const [level, setLevel] = useState<ID | undefined>(() => levelOf(places, current));
  const [asking, setAsking] = useState<ID | undefined>();

  // Follow the group when it moves.
  useEffect(() => {
    setLevel(levelOf(places, current));
    setAsking(undefined);
  }, [current]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!chat || !world) return null;
  const shown = placesOn(places, level);
  const trail = lineage(places, level).reverse();
  // The group's place on this map: where it is, or the place on this map it's somewhere inside of.
  const marker = lineage(places, current).find((l) => shown.includes(l));
  const inside = (id: ID) => places.filter((l) => l.parentId === id).length;
  // Standing at a stop: going on is offered without asking for it on the map.
  const journey = asking ? undefined : journeyOf(chat);
  const target = places.find((l) => l.id === (asking ?? journey?.id));
  const stop = target && nextStop(chat, world, target.id);
  const cal = calendarOf(world);
  const trip = target && `${spanLabel(cal, travelMinutes(places, current, target.id, cal))}${stop ? `, ${stop.left > 1 ? `${stop.left} stops` : "a stop"} on the way` : ""}`;

  /** The way to a place from where the group is, for the map's hover. */
  const wayTo = (id: ID) => (id === current ? "you are here" : `${spanLabel(cal, travelMinutes(places, current, id, cal))} away`);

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
          note={wayTo}
          scale={large ? 1 : 0.62}
          empty="Nothing on this map yet."
          onPick={(id) => setAsking(id === current ? undefined : id)}
          onOpen={(id) => inside(id) > 0 && (setLevel(id), setAsking(undefined))}
        />
        {target && (
          <div className="absolute inset-x-2 top-2 flex items-center gap-2 rounded-xl bg-ink-950/90 px-3 py-2 text-xs text-parchment shadow-lg ring-1 ring-white/10">
            <Footprints size={14} className="shrink-0 text-ember" />
            <span className="min-w-0 flex-1">
              {journey ? "On the way to" : "Take the group to"} <b className="font-semibold">{target.name}</b>
              {!journey && "?"} <span className="whitespace-nowrap text-muted">{trip}</span>
            </span>
            <button
              className="btn-primary px-2.5 py-1 text-xs"
              disabled={busy}
              title={busy ? "Wait for the current reply to finish" : undefined}
              onClick={() => {
                setAsking(undefined);
                setBig(false);
                void travelTo(chatId, target.id);
              }}
            >
              {journey ? "Go on" : "Go"}
            </button>
            {!journey && (
              <button className="icon-btn size-6" title="Stay" onClick={() => setAsking(undefined)}>
                <X size={12} />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div className="h-60">{pane(false)}</div>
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
