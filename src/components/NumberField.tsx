import { useState, type InputHTMLAttributes } from "react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "min" | "max" | "type"> & {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  /** Round to a whole number. */
  integer?: boolean;
};

/**
 * A number box you can type freely in: nothing is saved (or worked out from
 * it) while you type. The number is kept when you leave the box or press
 * Enter, kept within min and max; an empty or broken entry goes back to what
 * it was, as does Escape.
 */
export function NumberField({ value, onChange, min, max, integer = false, onBlur, onKeyDown, ...rest }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    const n = Number(draft);
    if (!draft.trim() || !Number.isFinite(n)) return;
    let v = integer ? Math.round(n) : n;
    if (min !== undefined) v = Math.max(min, v);
    if (max !== undefined) v = Math.min(max, v);
    if (v !== value) onChange(v);
  };
  return (
    <input
      {...rest}
      type="number"
      min={min}
      max={max}
      value={draft ?? String(value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => {
        commit();
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        else if (e.key === "Escape") {
          setDraft(null);
          e.currentTarget.blur();
        }
        onKeyDown?.(e);
      }}
    />
  );
}
