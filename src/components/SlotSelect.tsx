import type { Item, Rules } from "../types";
import { FITS, fitLabel, guessFit, racesOf } from "../lib/body";

/** Where an item is worn or held: read from its name, or set by hand. Races' own slots are among the choices. */
export function SlotSelect({ item: given, rules, onChange, className = "" }: { item: Pick<Item, "name" | "kind" | "slot">; rules: Rules; onChange: (slot: string | undefined) => void; className?: string }) {
  // "under" was a kind of its own once; such things have no slot now.
  const item = given.slot === "under" ? { ...given, slot: "none" } : given;
  const guess = guessFit(item.name, item.kind);
  const own = [...new Set(racesOf(rules).flatMap((r) => r.slots.map((s) => s.fits)))].filter((f) => !FITS.some((x) => x.key === f));
  const all = [...FITS, ...[...own, ...(item.slot && item.slot !== "none" && !own.includes(item.slot) && !FITS.some((x) => x.key === item.slot) ? [item.slot] : [])].map((key) => ({ key, label: fitLabel(key) }))];
  return (
    <select className={`field ${className}`} value={item.slot ?? ""} title="Where it's worn or held" onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">Auto: {guess ? fitLabel(guess).toLowerCase() : "not worn"}</option>
      {all.map((f) => (
        <option key={f.key} value={f.key}>
          {f.label}
        </option>
      ))}
      <option value="none">Not worn or held</option>
    </select>
  );
}
