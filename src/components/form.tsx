import { useEffect, useRef, type ReactNode } from "react";

export function Field({ label, hint, children, className = "" }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label className="label">{label}</label>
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

/** Two-click delete confirmation. */
export function ConfirmButton({ onConfirm, children, confirmLabel = "Click again to confirm", className = "" }: { onConfirm: () => void; children: ReactNode; confirmLabel?: string; className?: string }) {
  const armed = useRef(false);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <button
      ref={btn}
      className={`btn-ghost ${className}`}
      onMouseLeave={() => {
        armed.current = false;
        btn.current?.classList.remove("!bg-blood/20", "!text-rose-200");
        if (btn.current) btn.current.title = "";
      }}
      onClick={() => {
        if (armed.current) return onConfirm();
        armed.current = true;
        btn.current?.classList.add("!bg-blood/20", "!text-rose-200");
        if (btn.current) btn.current.title = confirmLabel;
      }}
    >
      {children}
    </button>
  );
}

/** Downscales an image file to a square-ish data URL thumbnail. */
export async function fileToThumbnail(file: File, size = 320): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const scale = Math.min(1, size / Math.min(img.width, img.height));
    const w = Math.round(img.width * scale);
    const h = Math.round(img.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")!.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/webp", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}
