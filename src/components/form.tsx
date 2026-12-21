import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Loader2, Sparkles, Trash2 } from "lucide-react";

/** A label, the control, and a hint. `action` sits at the right end of the label line (e.g. a Generate button). */
export function Field({ label, hint, children, className = "", action }: { label: string; hint?: string; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <div className={className}>
      {action ? (
        <div className="flex items-center justify-between gap-2">
          <label className="label">{label}</label>
          {action}
        </div>
      ) : (
        <label className="label">{label}</label>
      )}
      {children}
      {hint && <p className="mt-1 text-xs text-muted/80">{hint}</p>}
    </div>
  );
}

export function TextInput({ value, onChange, placeholder, className = "" }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return <input className={`field ${className}`} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}

export function NumberInput({ value, onChange, min, max, className = "" }: { value: number; onChange: (v: number) => void; min?: number; max?: number; className?: string }) {
  return (
    <input
      type="number"
      className={`field tabular-nums ${className}`}
      value={value}
      min={min}
      max={max}
      onChange={(e) => {
        const n = Number(e.target.value);
        if (!Number.isNaN(n)) onChange(n);
      }}
    />
  );
}

/** Textarea that grows with its content. */
export function TextArea({ value, onChange, placeholder, minRows = 3, serif = false }: { value: string; onChange: (v: string) => void; placeholder?: string; minRows?: number; serif?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight + 2}px`;
    }
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={minRows}
      className={`field resize-none leading-relaxed ${serif ? "font-serif text-[15px]" : ""}`}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-white/5 bg-ink-950/30 p-5">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="font-display text-lg text-ember">{title}</h3>
        {action}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

/** Armed after a first click; disarms by itself after `ms`. */
function useArmed(ms = 3000) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const arm = () => {
    setArmed(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setArmed(false), ms);
  };
  const disarm = () => {
    clearTimeout(timer.current);
    setArmed(false);
  };
  return { armed, arm, disarm };
}

/**
 * Two-click delete with words: "Delete" turns into "Confirm" (a checkmark in
 * place of the trash can) for a few seconds; a second click does it.
 */
export function ConfirmButton({
  onConfirm,
  children,
  confirmLabel = "Click again to confirm",
  className = "",
  disabled,
}: {
  onConfirm: () => void;
  children: ReactNode;
  confirmLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  const { armed, arm, disarm } = useArmed();
  return (
    <button
      className={`btn-ghost ${armed ? "!bg-blood/20 !text-rose-200" : ""} ${className}`}
      title={armed ? confirmLabel : undefined}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!armed) return arm();
        disarm();
        onConfirm();
      }}
    >
      {armed ? (
        <>
          <Check size={14} /> Confirm
        </>
      ) : (
        children
      )}
    </button>
  );
}

/**
 * Two-click delete as a small icon: the trash can (or `icon`) turns into a
 * checkmark for a few seconds; a second click does it.
 */
export function DeleteIcon({
  onConfirm,
  title = "Delete",
  confirmTitle = "Click again to delete",
  size = 14,
  icon,
  className = "icon-btn",
  armedClassName = "",
  disabled,
}: {
  onConfirm: () => void;
  title?: string;
  confirmTitle?: string;
  size?: number;
  icon?: ReactNode;
  className?: string;
  /** Extra classes while armed (e.g. to stay visible on a hover-only row). */
  armedClassName?: string;
  disabled?: boolean;
}) {
  const { armed, arm, disarm } = useArmed();
  return (
    <button
      className={`${className} ${armed ? `!bg-blood/20 !text-rose-200 ${armedClassName}` : ""}`}
      title={armed ? confirmTitle : title}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!armed) return arm();
        disarm();
        onConfirm();
      }}
    >
      {armed ? <Check size={size} /> : (icon ?? <Trash2 size={size} />)}
    </button>
  );
}

/**
 * Writes a field with the model. Shows a spinner while it runs, and turns red
 * with the reason (on hover) if it fails.
 */
export function GenerateButton({ run, disabled, title = "Generate", label = "Generate" }: { run: () => Promise<void>; disabled?: boolean; title?: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await run();
    } catch (e) {
      console.warn(`${title} failed`, e);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      className={`-my-1 flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] transition disabled:opacity-40 ${error ? "text-rose-300 hover:bg-rose-500/10" : "text-ember/80 hover:bg-ember/10 hover:text-ember"}`}
      title={error ? `Couldn't write it: ${error}. Click to try again.` : title}
      disabled={busy || disabled}
      onClick={go}
    >
      {busy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} {busy ? "Writing…" : label}
    </button>
  );
}
