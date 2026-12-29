import { useState } from "react";
import { ChevronRight, Maximize, Minimize, Move, Route, X } from "lucide-react";
import type { ID, World } from "../types";
import { newId } from "../lib/defaults";
import { lineage, moveOnMap, nearestRoads, placesOn, roadsOn, spreadMap, toggleRoad } from "../lib/map";
import { MapView } from "./MapView";
import { Modal } from "./PortraitGrid";

/**
 * Arrange one level of a world's map: drag places to new squares, or join
 * them with roads. `level` is the place whose inside is shown (undefined = the
 * world map itself). Changes go straight to `onChange`.
 */
export function MapEditor({
  world,
  level,
  onLevel,
  onChange,
  onClose,
}: {
  world: World;
  level: ID | undefined | null;
  onLevel: (level: ID | undefined) => void;
  onChange: (next: Pick<World, "locations" | "roads">) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"edit" | "roads">("edit");
  const [first, setFirst] = useState<ID | undefined>();
  const open = level !== null;
  const here = level ?? undefined;
  const places = placesOn(world.locations, here);
  const trail = lineage(world.locations, here).reverse();
  const inside = (id: ID) => world.locations.filter((l) => l.parentId === id).length;
  const missing = nearestRoads(places, world.roads, newId);

  const spread = (apart: boolean) => {
    const moved = new Map(spreadMap(places, apart).map((l) => [l.id, l]));
    onChange({ locations: world.locations.map((l) => moved.get(l.id) ?? l), roads: world.roads });
  };
  const go = (to: ID | undefined) => {
    setFirst(undefined);
    onLevel(to);
  };

  return (
    <Modal open={open} onClose={onClose} width="max-w-5xl">
      <header className="flex items-center gap-3 border-b border-white/5 p-4">
        <div className="min-w-0 flex-1">
          <div className="font-display text-lg text-parchment">Edit map</div>
          {/* Where this map is: the world, then each place inside it. */}
          <nav className="flex flex-wrap items-center gap-1 text-xs text-muted">
            <button className={here ? "hover:text-parchment" : "text-parchment"} onClick={() => go(undefined)}>
              {world.name || "World"}
            </button>
            {trail.map((l) => (
              <span key={l.id} className="flex items-center gap-1">
                <ChevronRight size={11} />
                <button className={l.id === here ? "text-parchment" : "hover:text-parchment"} onClick={() => go(l.id)}>
                  {l.name}
                </button>
              </span>
            ))}
          </nav>
        </div>
        {places.length > 1 && (
          <div className="flex gap-1">
            <button className="btn-ghost text-xs" title="Put twice the distance between these places: longer journeys, and room for landmarks" onClick={() => spread(true)}>
              <Maximize size={13} /> Spread out
            </button>
            <button className="btn-ghost text-xs" title="Bring these places closer together" onClick={() => spread(false)}>
              <Minimize size={13} /> Closer
            </button>
          </div>
        )}
        <div className="flex gap-1 rounded-xl bg-ink-950/60 p-1 text-sm">
          <button
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1 ${mode === "edit" ? "bg-white/8 text-parchment" : "text-muted hover:text-parchment"}`}
            onClick={() => (setMode("edit"), setFirst(undefined))}
          >
            <Move size={13} /> Move places
          </button>
          <button
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1 ${mode === "roads" ? "bg-white/8 text-parchment" : "text-muted hover:text-parchment"}`}
            onClick={() => setMode("roads")}
          >
            <Route size={13} /> Roads
          </button>
        </div>
        <button className="icon-btn" onClick={onClose}>
          <X size={16} />
        </button>
      </header>

      <p className="border-b border-white/5 px-4 py-2 text-xs text-muted">
        {mode === "edit"
          ? "Drag a place to another square; dropping it on a taken square swaps the two. Double-click a place to arrange what's inside it. Drag the paper to scroll, wheel to zoom."
          : first
            ? `Now click the place to join to ${world.locations.find((l) => l.id === first)?.name}. Click it again to cancel.`
            : "Click two places to draw a road between them. Click two joined places to remove their road."}
        {mode === "roads" && missing.length > 0 && (
          <button className="ml-2 text-ember hover:underline" onClick={() => onChange({ locations: world.locations, roads: [...(world.roads ?? []), ...missing] })}>
            Join the rest to their nearest ({missing.length} road{missing.length === 1 ? "" : "s"})
          </button>
        )}
      </p>

      <div className="min-h-0 flex-1">
        {open && (
          <MapView
            key={here ?? "world"}
            places={places}
            roads={roadsOn(world.roads, places)}
            mode={mode}
            selected={first}
            inside={inside}
            locked={(id) => !!world.locations.find((l) => l.id === id)?.restricted}
            empty={here ? "Nothing inside this place yet. Add places inside it in the world editor." : "No places yet. Add some in the world editor."}
            onOpen={mode === "edit" ? (id) => go(id) : undefined}
            onMove={(id, to) => {
              const moved = new Map(moveOnMap(places, id, to).map((l) => [l.id, l]));
              onChange({ locations: world.locations.map((l) => moved.get(l.id) ?? l), roads: world.roads });
            }}
            onPick={(id) => {
              if (mode !== "roads") return;
              if (!first) return setFirst(id);
              if (first !== id) onChange({ locations: world.locations, roads: toggleRoad(world.roads, first, id, newId) });
              setFirst(undefined);
            }}
          />
        )}
      </div>
    </Modal>
  );
}
