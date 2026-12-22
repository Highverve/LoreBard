import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronRight } from "lucide-react";

/** Which sections of the right panel you've folded or opened yourself, by section id (the same in every adventure). */
const KEY = "lorebard.panelSections";
const read = (): Record<string, boolean> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
};

/**
 * A folding section of the right panel. With someone or something in it, it's
 * open unless you folded it. Empty, it's folded: opening it then is just a
 * look, forgotten once it fills or empties again.
 */
export function PanelSection({
  id,
  title,
  icon,
  hint,
  count,
  empty = false,
  startFolded = false,
  action,
  adding = false,
  onStopAdding,
  children,
}: {
  id: string;
  title: string;
  icon?: React.ReactNode;
  hint?: string;
  count?: number;
  empty?: boolean;
  /** Folded until you open it, even with something in it. */
  startFolded?: boolean;
  action?: React.ReactNode;
  /** A picker inside is in use: keeps the section open. */
  adding?: boolean;
  onStopAdding?: () => void;
  children: React.ReactNode;
}) {
  const [kept, setKept] = useState<boolean | undefined>(() => read()[id]);
  const [peek, setPeek] = useState(false);
  useEffect(() => setPeek(false), [empty]);
  const open = adding || (empty ? peek : (kept ?? !startFolded));

  const toggle = () => {
    if (adding) onStopAdding?.();
    if (empty) return setPeek(!open);
    setKept(!open);
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: !open }));
  };

  return (
    <div>
      <div className="flex items-center gap-2">
        <button className="group flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left" aria-expanded={open} onClick={toggle}>
          <ChevronRight size={12} className={`shrink-0 text-muted transition-transform group-hover:text-parchment ${open ? "rotate-90" : ""}`} />
          <span className={`label mb-0 flex shrink-0 items-center gap-1.5 group-hover:text-parchment ${empty ? "opacity-60" : ""}`}>
            {icon}
            {title}
          </span>
          {!!count && <span className="shrink-0 rounded-full bg-white/8 px-1.5 text-[10px] text-parchment/80 tabular-nums">{count}</span>}
          {hint && <span className="truncate text-[11px] text-muted/70">{hint}</span>}
        </button>
        {action}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }} className="overflow-hidden">
            <div className="pt-1.5">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
