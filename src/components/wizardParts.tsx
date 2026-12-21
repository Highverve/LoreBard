/** Small pieces shared by the world generator's pages. */
import { useState, type ReactNode } from "react";
import { Check, ChevronRight, Loader2, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { Field } from "./form";

/** Pick any number from a list, and add your own. */
/**
 * Pickable chips, plus your own. Unticking one of your own keeps it (ticked or not); the × on hover
 * removes it. `added`/`onAdded` keep your own somewhere that outlives the page (else they last while it's open).
 */
export function Chips({
  options,
  value,
  onChange,
  placeholder,
  added,
  onAdded,
}: {
  options: string[];
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  added?: string[];
  onAdded?: (v: string[]) => void;
}) {
  const [typed, setTyped] = useState("");
  const [own, setOwnState] = useState<string[]>(() => value.filter((v) => !options.includes(v)));
  const mine = added ?? own;
  const setMine = (v: string[]) => (onAdded ? onAdded(v) : setOwnState(v));
  const extra = [...mine, ...value.filter((v) => !options.includes(v) && !mine.includes(v))];
  const all = [...options, ...extra.filter((v) => !options.includes(v))];
  const flip = (o: string) => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o]);
  const add = () => {
    const t = typed.trim();
    if (t && !all.some((v) => v.toLowerCase() === t.toLowerCase())) {
      setMine([...mine, t]);
      onChange([...value, t]);
    }
    setTyped("");
  };
  const drop = (o: string) => {
    setMine(mine.filter((x) => x !== o));
    onChange(value.filter((x) => x !== o));
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map((o) => {
        const on = value.includes(o);
        const yours = !options.includes(o);
        return (
          <span key={o} className={`group flex items-center rounded-full border text-xs transition ${on ? "border-ember/60 bg-ember/15 text-amber-100" : "border-white/10 text-muted hover:border-white/20 hover:text-parchment"}`}>
            <button type="button" onClick={() => flip(o)} className={`py-1 pl-2.5 ${yours ? "pr-1" : "pr-2.5"}`}>
              {o}
            </button>
            {yours && (
              <button type="button" title={`Remove ${o}`} onClick={() => drop(o)} className="pr-1.5 opacity-0 transition group-hover:opacity-100 hover:text-rose-300">
                <X size={11} />
              </button>
            )}
          </span>
        );
      })}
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
    <button type="button" onClick={onClick} className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border ${on ? "border-ember bg-ember text-ink-950" : "border-white/25"}`}>
      {on && <Check size={12} strokeWidth={3} />}
    </button>
  );
}

/** A busy line split in two: what's being done, and "about 7 minutes left". */
export function splitRunning(running: string | null): { doing: string; left?: string } {
  if (!running) return { doing: "" };
  const text = running.replace(/…$/, "");
  const at = text.lastIndexOf(" · ");
  const tail = at >= 0 ? text.slice(at + 3) : "";
  return /left$/.test(tail) ? { doing: text.slice(0, at), left: tail } : { doing: text };
}

/** What's being generated right now, in full, above a page's Generate button. */
export function RunDetail({ running }: { running: string | null }) {
  if (!running) return null;
  return (
    <p className="flex items-start gap-2 rounded-lg bg-ember/8 px-3 py-2 text-xs leading-snug text-parchment/85">
      <Loader2 size={13} className="mt-px shrink-0 animate-spin text-ember" />
      <span>{splitRunning(running).doing}…</span>
    </p>
  );
}


/** A titled group in a review list that folds, with how many it holds (and how many are kept, if not all). */
export function FoldSection({ title, note, count, kept, children }: { title: ReactNode; note?: string; count: number; kept?: number; children: ReactNode }) {
  const [closed, setClosed] = useState(false);
  return (
    <div>
      <button className="mb-1.5 flex w-full items-center gap-1.5 text-left text-xs uppercase tracking-wider text-muted hover:text-parchment" onClick={() => setClosed((c) => !c)} title={note}>
        <ChevronRight size={13} className={`shrink-0 transition ${closed ? "" : "rotate-90"}`} />
        <span className="truncate">{title}</span>
        <span className="shrink-0 normal-case tracking-normal text-muted/70">
          {count}
          {kept !== undefined && kept < count ? ` (${kept} kept)` : ""}
        </span>
      </button>
      {!closed && children}
    </div>
  );
}

/** Replace and delete, shown on hover at an idea card's right. */
export function CardButtons({ name, busy, onRedo, onDelete }: { name: string; busy: boolean; onRedo: () => void; onDelete: () => void }) {
  return (
    <div className="flex shrink-0 flex-col gap-0.5 opacity-0 transition group-hover:opacity-100">
      <button className="icon-btn p-1" title={`Replace ${name}`} disabled={busy} onClick={onRedo}>
        <RefreshCw size={13} />
      </button>
      <button className="icon-btn p-1 hover:text-rose-300" title={`Delete ${name}`} onClick={onDelete}>
        <Trash2 size={13} />
      </button>
    </div>
  );
}
