import { Cake } from "lucide-react";
import type { World } from "../types";
import { ageAt, bornYearsBefore, calendarOf, dateOf, yearLabel, yearMinutes } from "../lib/calendar";
import { DateInput } from "./DateInput";
import { Field } from "./form";
import { NumberField } from "./NumberField";

/**
 * When someone was born, on the calendar of the world they live in, and how
 * old that makes them: in its present, or at `at` (when an adventure starts).
 * `youngest` = no younger than that then.
 */
export function Birthday({ born, world, onChange, at, youngest = 0, label = "Born", usual = 30 }: { born: number | undefined; world?: World; onChange: (born: number) => void; at?: number; youngest?: number; label?: string; /** The age given at first. */ usual?: number }) {
  const cal = calendarOf(world);
  const then = at ?? cal.present;
  if (born === undefined)
    return (
      <div className="flex items-center gap-2 text-sm text-muted">
        <Cake size={14} /> No birthday yet.
        <button type="button" className="text-ember hover:underline" onClick={() => onChange(bornYearsBefore(cal, then, Math.max(usual, youngest)))}>
          Choose one
        </button>
      </div>
    );
  const age = ageAt(cal, born, then);
  // Too young: the same day, in the latest year that makes them old enough.
  const set = (b: number) => {
    const years = ageAt(cal, b, then);
    onChange(b > then || years < youngest ? b - (youngest - years + (b > then ? Math.ceil((b - then) / yearMinutes(cal)) : 0)) * yearMinutes(cal) : b);
  };
  return (
    <Field label={`${label}${world ? ` (${world.name}'s calendar)` : ""}`}>
      <div className="flex flex-wrap items-center gap-3">
        <DateInput cal={cal} value={born} onChange={youngest ? set : onChange} />
        <label className="flex items-center gap-1.5 text-sm text-muted">
          Age
          {/* Same birthday, that many years before. */}
          <NumberField className="field w-20 tabular-nums" min={youngest} integer value={age} onChange={(n) => onChange(born + (age - Math.max(youngest, n)) * yearMinutes(cal))} />
          {at === undefined ? `in ${yearLabel(cal, dateOf(cal, cal.present).year)}` : "when it begins"}
        </label>
      </div>
    </Field>
  );
}
