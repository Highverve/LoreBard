import { NumberField } from "./NumberField";

/** From and to. The other end gives way, so the first never passes the second. */
export function Range({ label, value, max, onChange }: { label: string; value: [number, number]; max: number; onChange: (v: [number, number]) => void }) {
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted">
      <NumberField integer min={0} max={max} className="field w-16 px-2 py-1 text-center" aria-label={`${label}, from`} value={value[0]} onChange={(n) => onChange([n, Math.max(n, value[1])])} />
      –
      <NumberField integer min={0} max={max} className="field w-16 px-2 py-1 text-center" aria-label={`${label}, to`} value={value[1]} onChange={(n) => onChange([Math.min(n, value[0]), n])} />
    </span>
  );
}

export function Chance({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted">
      <NumberField min={0} max={100} className="field w-16 px-2 py-1 text-center" aria-label="Chance" title="Chance" value={value} onChange={onChange} />%
    </span>
  );
}
