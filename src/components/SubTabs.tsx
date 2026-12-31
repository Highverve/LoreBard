export interface SubTab<K extends string> {
  key: K;
  label: string;
  /** How many there are of what it lists. Unset for pages that list nothing. */
  count?: number;
}

/** How many, beside a tab's name: a badge like the adventure sections', plain on the open tab. */
export function TabCount({ n, open }: { n: number; open: boolean }) {
  return <span className={`ml-1 inline-block min-w-4 rounded-full px-1 text-center text-[10px] leading-4 tabular-nums transition ${open ? "text-muted" : "bg-white/8 text-parchment/80"}`}>{n}</span>;
}

/** The pages within a tab. */
export function SubTabs<K extends string>({ tabs, value, onPick }: { tabs: readonly SubTab<K>[]; value: K; onPick: (key: K) => void }) {
  return (
    <div className="flex flex-wrap gap-0.5 pt-3 pr-2 pl-6">
      {tabs.map((t) => (
        <button key={t.key} aria-pressed={value === t.key} onClick={() => onPick(t.key)} className={`rounded-lg px-2 py-1.5 text-sm transition ${value === t.key ? "bg-white/8 text-parchment" : "text-muted hover:text-parchment"}`}>
          {t.label}
          {t.count !== undefined && <TabCount n={t.count} open={value === t.key} />}
        </button>
      ))}
    </div>
  );
}
