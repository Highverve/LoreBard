import { createContext, useContext, useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronRight, PictureInPicture2, X } from "lucide-react";

/** Which sections of the panels you've folded or opened yourself, by section id (the same in every adventure). */
const KEY = "lorebard.panelSections";
const read = (): Record<string, boolean> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
};

/** What a section stands in, so its header can be dragged. A section within a section has none. */
export type SectionFrame = { grab: (e: ReactPointerEvent, title: string) => void } & ({ onPop: () => void } | { folded: boolean; onFold: () => void; onClose: () => void });
export const FrameContext = createContext<SectionFrame | null>(null);

/**
 * A folding section of a panel. With someone or something in it, it's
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
  const frame = useContext(FrameContext);
  const win = frame && "onClose" in frame ? frame : undefined;
  const open = win ? adding || !win.folded : adding || (empty ? peek : (kept ?? !startFolded));

  const toggle = () => {
    if (adding) onStopAdding?.();
    if (win) return win.onFold();
    if (empty) return setPeek(!open);
    setKept(!open);
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: !open }));
  };

  return (
    <div className={win ? "flex min-h-0 flex-1 flex-col" : undefined}>
      <div className={`group/head flex items-center gap-1 ${win ? "shrink-0 px-3 py-1" : ""}`}>
        <button className={`group flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left ${frame ? "cursor-grab" : ""}`} aria-expanded={open} onClick={toggle} onPointerDown={frame ? (e) => frame.grab(e, title) : undefined}>
          <ChevronRight size={12} className={`shrink-0 text-muted transition-transform group-hover:text-parchment ${open ? "rotate-90" : ""}`} />
          <span className={`label mb-0 flex shrink-0 items-center gap-1.5 group-hover:text-parchment ${empty ? "opacity-60" : ""}`}>
            {icon}
            {title}
          </span>
          {(empty || !!count) && <span className={`shrink-0 rounded-full bg-white/8 px-1.5 text-[10px] tabular-nums ${empty ? "text-muted" : "text-parchment/80"}`}>{empty ? "Empty" : count}</span>}
          {hint && <span className="truncate text-[11px] text-muted/70">{hint}</span>}
        </button>
        {action}
        {frame && "onPop" in frame && (
          <button className="icon-btn p-1 opacity-0 transition group-hover/head:opacity-100 focus-visible:opacity-100" title="Pop out over the story (or drag it there)" onClick={frame.onPop}>
            <PictureInPicture2 size={13} />
          </button>
        )}
        {win && (
          <button className="icon-btn p-1" title="Put back in its panel" onClick={win.onClose}>
            <X size={14} />
          </button>
        )}
      </div>
      <FrameContext value={null}>
      {win ? (
        open && <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-0.5 pb-3">{children}</div>
      ) : (
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }} className="overflow-hidden">
            <div className="pt-1.5">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
      )}
      </FrameContext>
    </div>
  );
}
