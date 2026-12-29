import type { Location, Population } from "../types";
import { POPULATIONS, populationOf } from "../lib/population";

/** How many people are about at a place, at most. Until picked, it's guessed. */
export function PopulationSelect({ loc, onChange }: { loc: Location; onChange: (population: Population | undefined) => void }) {
  return (
    <select className="field w-36" title="How many people can be about here at once" value={loc.population ?? ""} onChange={(e) => onChange((e.target.value || undefined) as Population | undefined)}>
      <option value="">Auto: {populationOf({ ...loc, population: undefined }).label.toLowerCase()}</option>
      {POPULATIONS.map((p) => (
        <option key={p.key} value={p.key}>
          {p.label}
        </option>
      ))}
    </select>
  );
}
