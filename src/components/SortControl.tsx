import { useCallback, useState } from "react";
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from "lucide-react";

/** One way to sort a list, in its natural order (A-Z, rarest, newest…); the arrow flips it. */
export interface SortOption<T> {
  key: string;
  label: string;
  cmp: (a: T, b: T) => number;
}

type SortState = { key: string; reverse: boolean };

/**
 * A page's sort, remembered between visits under `storageKey`. `tie` breaks
 * ties (usually by name). `compare` is the full comparator, reverse included.
 */
export function useSort<T>(storageKey: string, options: SortOption<T>[], tie: (a: T, b: T) => number) {
  const [sort, setState] = useState<SortState>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}") as Partial<SortState>;
      return { key: options.some((o) => o.key === saved.key) ? saved.key! : options[0].key, reverse: !!saved.reverse };
    } catch {
      return { key: options[0].key, reverse: false };
    }
  });
  const setSort = (s: SortState) => {
    setState(s);
    localStorage.setItem(storageKey, JSON.stringify(s));
  };
  const by = options.find((o) => o.key === sort.key) ?? options[0];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const compare = useCallback((a: T, b: T) => (sort.reverse ? -1 : 1) * (by.cmp(a, b) || tie(a, b)), [sort.key, sort.reverse]);
  return { sort, setSort, compare, options };
}

/** "Sort: …" and the reverse button, for a page's filter bar. */
export function SortControl<T>({ sort, setSort, options }: Pick<ReturnType<typeof useSort<T>>, "sort" | "setSort" | "options">) {
  return (
    <div className="flex items-center gap-1">
      <select className="field w-auto py-1.5 text-sm" value={sort.key} title="Sort by" onChange={(e) => setSort({ key: e.target.value, reverse: false })}>
        {options.map((s) => (
          <option key={s.key} value={s.key}>
            Sort: {s.label}
          </option>
        ))}
      </select>
      <button className="icon-btn" title={sort.reverse ? "Reversed: click for the usual order" : "Reverse the order"} onClick={() => setSort({ ...sort, reverse: !sort.reverse })}>
        {sort.reverse ? <ArrowUpNarrowWide size={15} /> : <ArrowDownWideNarrow size={15} />}
      </button>
    </div>
  );
}
