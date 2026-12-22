import type { World } from "../types";
import { calendarOf, dateLabel, timeOfDayLabel } from "../lib/calendar";
import { DateInput } from "./DateInput";

/** When an adventure begins: the world's present, or a date of your own. `value` null = the present. */
export function StartWhen({ world, value, onChange }: { world: World; value: number | null; onChange: (v: number | null) => void }) {
  const cal = calendarOf(world);
  const time = value ?? cal.present;
  return (
    <div>
      <div className="flex items-center justify-between">
        <label className="label">When</label>
        {value !== null && (
          <button type="button" className="text-[11px] text-ember hover:underline" onClick={() => onChange(null)}>
            Back to the present
          </button>
        )}
      </div>
      <DateInput cal={cal} value={time} onChange={onChange} time />
      <p className="mt-1 text-xs text-muted">
        {dateLabel(cal, time)}, {timeOfDayLabel(cal, time).toLowerCase()}
        {value === null ? " (the world's present)" : ""}
      </p>
    </div>
  );
}
