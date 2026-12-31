import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Search, X } from "lucide-react";
import type { LibraryEntry } from "../types";
import { useStore } from "../store";
import { useImage } from "../lib/images";

const PAGE = 48;

/**
 * Library portraits with a filter box and infinite scroll. The filter
 * matches every word against an entry's name and tags ("old dwarf" finds old
 * dwarves). Entries come in the order given, so callers can rank them.
 */
export function PortraitGrid({
  entries,
  selected,
  onPick,
  empty = "The library has no portraits yet. Fill it from the Gallery.",
}: {
  entries?: LibraryEntry[];
  selected?: string;
  onPick: (e: LibraryEntry) => void;
  empty?: string;
}) {
  const library = useStore((s) => s.library);
  const all = useMemo(
    () =>
      entries ??
      Object.values(library)
        .filter((e) => e.kind === "portrait")
        .sort((a, b) => a.label.localeCompare(b.label)),
    [entries, library],
  );
  const [filter, setFilter] = useState("");
  const [shown, setShown] = useState(PAGE);
  const end = useRef<HTMLDivElement>(null);

  const words = filter
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  const matches = useMemo(
    () => (words.length ? all.filter((e) => words.every((w) => e.label.toLowerCase().includes(w) || e.tags.some((t) => t.includes(w)))) : all),
    [all, filter], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Back to the first page when the filter changes.
  useEffect(() => setShown(PAGE), [filter]);

  // Load the next page as the end of the grid scrolls into view.
  useEffect(() => {
    const el = end.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && setShown((n) => n + PAGE), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [matches.length, shown]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative px-4 pt-3 pb-2">
        <Search size={14} className="pointer-events-none absolute top-1/2 left-7 -translate-y-1/2 text-muted" />
        <input
          className="field pl-9"
          placeholder="Filter by name or tag: old dwarf, guard, elf woman…"
          value={filter}
          autoFocus
          onChange={(e) => setFilter(e.target.value)}
        />
        {filter && (
          <button className="icon-btn absolute top-1/2 right-6 size-6 -translate-y-1/2" title="Clear" onClick={() => setFilter("")}>
            <X size={12} />
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {all.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">{empty}</p>
        ) : matches.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">No portraits match “{filter}”.</p>
        ) : (
          <>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2">
              {matches.slice(0, shown).map((e) => (
                <Choice key={e.id} entry={e} active={e.image === selected} onPick={() => onPick(e)} />
              ))}
            </div>
            {shown < matches.length && <div ref={end} className="h-8" />}
            <p className="mt-3 text-center text-[11px] text-muted">
              {Math.min(shown, matches.length)} of {matches.length}
              {words.length ? ` matching (${all.length} in all)` : ""}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function Choice({ entry, active, onPick }: { entry: LibraryEntry; active: boolean; onPick: () => void }) {
  const url = useImage(entry.image);
  return (
    <button
      onClick={onPick}
      title={`${entry.label}\n${entry.tags.join(", ")}`}
      className={`aspect-square overflow-hidden rounded-lg bg-ink-950 ring-2 transition hover:ring-ember/60 ${active ? "ring-ember" : "ring-transparent"}`}
    >
      {url && <img src={url} alt={entry.label} loading="lazy" className="size-full object-cover" />}
    </button>
  );
}

/** A centered modal shell: header, then whatever body. */
export function Modal({ open, onClose, children, width = "max-w-2xl", height = "h-[min(720px,100%)]" }: { open: boolean; onClose: () => void; children: ReactNode; width?: string; height?: string }) {
  // Over everything, wherever it was opened from: a panel, or a window over the story.
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            className={`panel flex ${height} w-full ${width} flex-col overflow-hidden rounded-2xl shadow-2xl`}
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
