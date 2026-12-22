import type { Location } from "../types";
import { isInterior } from "../lib/climate";

/** Interior or exterior: whether weather reaches a place. Until picked, it's guessed. */
export function InteriorSelect({ places, loc, onChange, className = "field w-40" }: { places: Location[]; loc: Location; onChange: (interior: boolean | undefined) => void; className?: string }) {
  // What it would be if it weren't set.
  const guess = isInterior(
    places.map((l) => (l.id === loc.id ? { ...l, interior: undefined } : l)),
    loc.id,
  );
  return (
    <select
      className={className}
      title="Weather doesn't reach interiors: nothing is drawn behind the story, and characters are only told what it's like outside. Auto goes by the place's name, or the place it's inside."
      value={loc.interior === undefined ? "" : loc.interior ? "in" : "out"}
      onChange={(e) => onChange(e.target.value === "" ? undefined : e.target.value === "in")}
    >
      <option value="">Auto: {guess ? "interior" : "exterior"}</option>
      <option value="in">Interior</option>
      <option value="out">Exterior</option>
    </select>
  );
}
