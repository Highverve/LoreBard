import type { Ability, Spell } from "../types";
import { ABILITIES, guessResist } from "../lib/mechanics";
import { ABILITY_NAMES } from "../lib/commands";

/**
 * Which ability resists an action aimed at someone (they roll against the
 * user). "Guess" reads it from the name and description; damage is aimed at
 * armor unless an ability is picked.
 */
export function ResistSelect({ spell, onChange, className = "" }: { spell: Spell; onChange: (resist: Spell["resist"]) => void; className?: string }) {
  const guess = spell.effect === "utility" || !spell.effect ? guessResist(`${spell.name} ${spell.description}`) : undefined;
  return (
    <select
      className={`field ${className}`}
      title="When this is aimed at someone, they resist with this ability: both roll d20 + their modifier, and it only takes hold if the user wins (ties go to the target)."
      value={spell.resist ?? ""}
      onChange={(e) => onChange((e.target.value || undefined) as Spell["resist"])}
    >
      <option value="">{guess ? `Resisted: guess (${ABILITY_NAMES[guess]})` : spell.effect === "damage" ? "Resisted: armor" : "Resisted: guess (none)"}</option>
      <option value="none">Not resisted</option>
      {ABILITIES.map((a: Ability) => (
        <option key={a} value={a}>
          Resisted by {ABILITY_NAMES[a]}
        </option>
      ))}
    </select>
  );
}
