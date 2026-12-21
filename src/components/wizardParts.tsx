/** Small pieces shared by the world generator's pages. */
import { useState, type ReactNode } from "react";
import { Check, Plus } from "lucide-react";
import { Field } from "./form";

/** Pick any number from a list, and add your own. */
export function Chips({ options, value, onChange, placeholder }: { options: string[]; value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [typed, setTyped] = useState("");
  const all = [...options, ...value.filter((v) => !options.includes(v))];
  const flip = (o: string) => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o]);
  const add = () => {
    const t = typed.trim();
    if (t && !value.some((v) => v.toLowerCase() === t.toLowerCase())) onChange([...value, t]);
    setTyped("");
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map((o) => (
        <button
          key={o}
          type="button"
          onClick={() => flip(o)}
          className={`rounded-full border px-2.5 py-1 text-xs transition ${value.includes(o) ? "border-ember/60 bg-ember/15 text-amber-100" : "border-white/10 text-muted hover:border-white/20 hover:text-parchment"}`}
        >
          {o}
        </button>
      ))}
      <span className="flex items-center rounded-full border border-dashed border-white/15 pl-2.5">
        <input
          className="w-28 bg-transparent py-1 text-xs outline-none placeholder:text-muted/60"
          placeholder={placeholder ?? "Add your own"}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
        />
        <button type="button" className="px-1.5 text-muted hover:text-parchment" onClick={add} title="Add">
          <Plus size={12} />
        </button>
      </span>
    </div>
  );
}

export function Slider({ left, right, value, onChange }: { left: string; right: string; value: number; onChange: (v: number) => void }) {
  return (
    <div>
      <input type="range" min={0} max={100} step={5} className="w-full accent-amber-500" value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <div className="flex justify-between text-[11px] text-muted">
        <span>{left}</span>
        <span>{right}</span>
      </div>
    </div>
  );
}

export function Range({ label, value, onChange, min = 1, max = 10 }: { label: string; value: [number, number]; onChange: (v: [number, number]) => void; min?: number; max?: number }) {
  const set = (i: 0 | 1, n: number) => {
    const v: [number, number] = [...value];
    v[i] = Math.max(min, Math.min(max, n || min));
    if (v[0] > v[1]) v[i === 0 ? 1 : 0] = v[i];
    onChange(v);
  };
  return (
    <Field label={label}>
      <div className="flex items-center gap-2 text-xs text-muted">
        <input type="number" className="field w-16 px-2 py-1 text-center tabular-nums" min={min} max={max} value={value[0]} onChange={(e) => set(0, Number(e.target.value))} />
        to
        <input type="number" className="field w-16 px-2 py-1 text-center tabular-nums" min={min} max={max} value={value[1]} onChange={(e) => set(1, Number(e.target.value))} />
      </div>
    </Field>
  );
}

/** Options on the left, the review on the right. */
export function Split({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <div className="grid h-full min-h-0 grid-cols-[22rem_1fr]">
      <div className="min-h-0 space-y-4 overflow-y-auto border-r border-white/5 p-5">{left}</div>
      <div className="min-h-0 overflow-y-auto p-5">{right}</div>
    </div>
  );
}

export function Empty({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-sm text-muted">{icon}<div className="max-w-sm">{children}</div></div>;
}

export function Count({ label, value, onChange, max }: { label: string; value: number; onChange: (n: number) => void; max: number }) {
  return (
    <Field label={label} action={<span className="text-sm tabular-nums text-parchment">{value}</span>}>
      <input type="range" min={1} max={max} className="w-full accent-amber-500" value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </Field>
  );
}

export function Tick({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border ${on ? "border-ember bg-ember text-ink-950" : "border-white/25"}`}>
      {on && <Check size={12} strokeWidth={3} />}
    </button>
  );
}
