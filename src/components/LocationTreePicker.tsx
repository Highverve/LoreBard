import { useMemo, useState } from "react";
import { Check, ChevronRight, MapPin, Search, X } from "lucide-react";
import type { ID, Location } from "../types";

/**
 * Pick any number of a world's places from its tree: places with places
 * inside start closed, and searching shows the matches with the places
 * they're in.
 */
export function LocationTreePicker({
  locations,
  selected,
  onChange,
  disabled,
  counts,
  note,
}: {
  locations: Location[];
  selected: ID[];
  onChange: (ids: ID[]) => void;
  disabled?: boolean;
  /** A number to show on places, like how many characters live there ("3 characters" with `note`). */
  counts?: Map<ID, number>;
  note?: (n: number) => string;
}) {
  const [open, setOpen] = useState<Set<ID>>(() => new Set());
  const [q, setQ] = useState("");
  const byId = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations]);
  const childrenOf = useMemo(() => {
    const m = new Map<ID | undefined, Location[]>();
    for (const l of locations) {
      const parent = l.parentId && byId.has(l.parentId) ? l.parentId : undefined;
      m.set(parent, [...(m.get(parent) ?? []), l]);
    }
    return m;
  }, [locations, byId]);

  // Searching: the matches and every place they sit in, all shown open.
  const words = q.trim().toLowerCase();
  const shown = useMemo(() => {
    if (!words) return null;
    const keep = new Set<ID>();
    for (const l of locations) {
      if (!l.name.toLowerCase().includes(words)) continue;
      for (let x: Location | undefined = l; x && !keep.has(x.id); x = x.parentId ? byId.get(x.parentId) : undefined) keep.add(x.id);
    }
    return keep;
  }, [words, locations, byId]);

  const picked = new Set(selected);
  const toggle = (id: ID) => onChange(picked.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const flip = (id: ID) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  /** How many places inside this one (at any depth) are picked. */
  const pickedInside = (id: ID): number => (childrenOf.get(id) ?? []).reduce((n, c) => n + (picked.has(c.id) ? 1 : 0) + pickedInside(c.id), 0);

  const rows: { loc: Location; depth: number; kids: number }[] = [];
  const walk = (parent: ID | undefined, depth: number) => {
    for (const l of [...(childrenOf.get(parent) ?? [])].sort((a, b) => a.name.localeCompare(b.name))) {
      if (shown && !shown.has(l.id)) continue;
      const kids = (childrenOf.get(l.id) ?? []).length;
      rows.push({ loc: l, depth, kids });
      if (kids && (shown || open.has(l.id))) walk(l.id, depth + 1);
    }
  };
  walk(undefined, 0);

  return (
    <div className="rounded-xl border border-white/8 bg-ink-950/40">
      <div className="flex items-center gap-2 border-b border-white/5 px-2 py-1.5">
        <Search size={13} className="shrink-0 text-muted" />
        <input className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted/60" placeholder="Search places…" value={q} onChange={(e) => setQ(e.target.value)} />
        {selected.length > 0 && (
          <button className="flex shrink-0 items-center gap-1 rounded-full bg-ember/15 px-2 py-0.5 text-[11px] text-amber-100 hover:bg-ember/25" disabled={disabled} onClick={() => onChange([])} title="Clear the picked places">
            {selected.length} picked <X size={11} />
          </button>
        )}
      </div>
      <div className="max-h-44 overflow-y-auto p-1">
        {rows.length === 0 && <p className="px-2 py-3 text-center text-xs text-muted">{words ? "No place matches." : "This world has no places yet."}</p>}
        {rows.map(({ loc, depth, kids }) => {
          const on = picked.has(loc.id);
          const inside = kids && !(shown || open.has(loc.id)) ? pickedInside(loc.id) : 0;
          return (
            <div key={loc.id} className="flex items-center gap-1 rounded-md pr-2 hover:bg-white/4" style={{ paddingLeft: depth * 16 }}>
              <button
                className={`flex size-5 shrink-0 items-center justify-center rounded text-muted hover:text-parchment ${kids ? "" : "invisible"}`}
                onClick={() => flip(loc.id)}
                disabled={!!shown}
                title={open.has(loc.id) ? "Hide the places inside" : `Show the ${kids} place${kids === 1 ? "" : "s"} inside`}
              >
                <ChevronRight size={13} className={`transition ${shown || open.has(loc.id) ? "rotate-90" : ""}`} />
              </button>
              <button className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left text-sm disabled:opacity-60" disabled={disabled} onClick={() => toggle(loc.id)} title={loc.description?.trim() || undefined}>
                <span className={`flex size-4 shrink-0 items-center justify-center rounded border ${on ? "border-ember bg-ember text-ink-950" : "border-white/25"}`}>
                  {on && <Check size={11} strokeWidth={3} />}
                </span>
                <MapPin size={12} className={on ? "text-ember" : "text-muted"} />
                <span className={`truncate ${on ? "text-parchment" : "text-parchment/80"}`}>{loc.name}</span>
                {kids > 0 && <span className="shrink-0 text-[11px] text-muted/70">{kids} inside</span>}
                {inside > 0 && <span className="shrink-0 rounded-full bg-ember/15 px-1.5 text-[10px] text-amber-100">{inside} picked</span>}
                {!!counts?.get(loc.id) && <span className="ml-auto shrink-0 text-[11px] text-sky-300/80">{note ? note(counts.get(loc.id)!) : counts.get(loc.id)}</span>}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
