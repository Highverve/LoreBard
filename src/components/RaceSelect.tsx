import type { ID, World } from "../types";
import { raceOf, racesOf } from "../lib/body";
import { rulesOf } from "../lib/rules";
import { Field } from "./form";

/**
 * One of a world's races. With `any`, it can be left open, for people still to be made.
 * Always there, so a world with only humans says where more come from.
 */
export function RaceSelect({ world, value, onChange, any, disabled, className }: { world: World | undefined; value: ID | undefined; onChange: (race: ID | undefined) => void; any?: boolean; disabled?: boolean; className?: string }) {
  const rules = rulesOf(world);
  const races = racesOf(rules);
  const picked = any ? races.find((r) => r.id === value) : raceOf({ race: value }, rules);
  const only = races.length < 2;
  return (
    <Field
      label="Race"
      className={className}
      hint={!world ? "Races come from a world. Pick one under Worlds first." : only ? `${world.name} has only ${races[0].name} so far. Add more under Characters > Races.` : picked ? picked.text || undefined : "Whatever is usual where they live."}
    >
      <select className="field" value={only ? races[0].id : (picked?.id ?? "")} disabled={disabled || only} onChange={(e) => onChange(e.target.value || undefined)}>
        {any && !only && <option value="">Any</option>}
        {races.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
    </Field>
  );
}
