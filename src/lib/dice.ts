/**
 * Dice expressions: "1d20", "d20+5", "2d6+1d4+3", "8d6", "2d20kh1" (advantage),
 * "2d20kl1" (disadvantage), "4d6kh3" (stat roll).
 */

export interface RollResult {
  expression: string;
  /** Every die kept, in order. */
  rolls: number[];
  modifier: number;
  total: number;
}

const TERM = /([+-]?)\s*(?:(\d*)d(\d+)(?:(kh|kl)(\d+))?|(\d+))/gi;

const rollDie = (sides: number) => {
  // crypto for a fair, non-repeating feel
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0] % sides) + 1;
};

/** Dice as written in an action or an item: undefined when they come to nothing ("0", "none"). */
export const realDice = (dice: string | undefined) => (!dice || !/\d/.test(dice) || /^\s*[-+]?\s*0+(d\d*)?(\s*[-+]\s*0+)?\s*$/i.test(dice) ? undefined : dice);

export function isDiceExpression(expr: string): boolean {
  const cleaned = expr.replace(/\s+/g, "");
  if (!cleaned || !/d\d/i.test(cleaned)) return false;
  return cleaned.replace(TERM, "") === "";
}

export function roll(expression: string): RollResult {
  const expr = expression.replace(/\s+/g, "").toLowerCase();
  if (!expr) throw new Error("Empty dice expression");

  const rolls: number[] = [];
  let modifier = 0;
  let total = 0;
  let consumed = 0;

  for (const m of expr.matchAll(TERM)) {
    consumed += m[0].length;
    const sign = m[1] === "-" ? -1 : 1;
    if (m[6] !== undefined) {
      const n = Number(m[6]) * sign;
      modifier += n;
      total += n;
      continue;
    }
    const count = Math.min(Number(m[2] || 1), 100);
    const sides = Number(m[3]);
    if (sides < 1) throw new Error(`Invalid die d${sides}`);
    let dice = Array.from({ length: count }, () => rollDie(sides));
    if (m[4]) {
      const keep = Math.min(Number(m[5]), dice.length);
      const sorted = [...dice].sort((a, b) => (m[4] === "kh" ? b - a : a - b));
      dice = sorted.slice(0, keep);
    }
    rolls.push(...dice);
    total += sign * dice.reduce((a, b) => a + b, 0);
  }

  if (consumed !== expr.length) throw new Error(`Couldn't parse dice expression "${expression}"`);
  return { expression: expression.trim(), rolls, modifier, total };
}

/** "2d6+3" → 10. */
export function averageDice(dice?: string): number {
  if (!dice || !isDiceExpression(dice)) return 0;
  let sum = 0;
  for (const [, sign, count, sides, flat] of dice.replace(/\s+/g, "").matchAll(/([+-]?)(?:(\d*)d(\d+)|(\d+))/gi)) {
    const n = flat ? Number(flat) : (Number(count || 1) * (Number(sides) + 1)) / 2;
    sum += sign === "-" ? -n : n;
  }
  return Math.max(0, sum);
}
