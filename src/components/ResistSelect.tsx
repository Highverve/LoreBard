import type { Rules, Spell } from "../types";
import { resistOf } from "../lib/mechanics";
import { DEFAULT_RULES, attributeName, attributesOf } from "../lib/rules";

/**
 * Which ability resists an action aimed at someone (they roll against the
 * user). "Guess" reads it from the name and description; damage is aimed at
 * armor unless an ability is picked.
 */
export function ResistSelect({ spell, onChange, className = "", rules = DEFAULT_RULES }: { rules?: Rules; spell: Spell; onChange: (resist: Spell["resist"]) => void; className?: string }) {
  const guess = spell.effect === "utility" || !spell.effect ? resistOf({ ...spell, effect: "utility", resist: undefined }, rules) : undefined;
  return (
    <select
      className={`field ${className}`}
      title="When this is aimed at someone, they resist with this ability: both roll d20 + their modifier, and it only takes hold if the user wins (ties go to the target)."
      value={spell.resist ?? ""}
      onChange={(e) => onChange((e.target.value || undefined) as Spell["resist"])}
    >
      <option value="">{guess ? `Resisted: guess (${attributeName(guess, rules)})` : spell.effect === "damage" ? "Resisted: armor" : "Resisted: guess (none)"}</option>
      <option value="none">Not resisted</option>
      {attributesOf(rules).map((a) => (
        <option key={a.key} value={a.key}>
          Resisted by {a.name}
        </option>
      ))}
    </select>
  );
}
