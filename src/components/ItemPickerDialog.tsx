import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Gem, Search, X } from "lucide-react";
import type { CatalogItem, ID, ItemKind, Rarity } from "../types";
import { useStore } from "../store";
import { Modal } from "./PortraitGrid";
import { ItemIconBox } from "./ItemDialog";
import { ITEM_KINDS, RARITIES, coins, itemsForWorld, rarityOf } from "../lib/items";

const PAGE = 30;

/**
 * "Add item": pick items from the catalog to put in an inventory, with
 * search and filters, loading more as you scroll. Stays open so several can
 * be added; picking one again adds another of it.
 */
export function ItemPickerDialog({
  open,
  onClose,
  worldId,
  onPick,
  have,
}: {
  open: boolean;
  onClose: () => void;
  /** Start filtered to this world's items (its own and any-world ones). */
  worldId?: ID;
  onPick: (item: CatalogItem) => void;
  /** How many of each catalog item the inventory holds now, by catalog id. */
  have: Record<ID, number>;
}) {
  const items = useStore((s) => s.items);
  const worlds = useStore((s) => s.worlds);
  const [q, setQ] = useState("");
  const [world, setWorld] = useState("");
  const [kind, setKind] = useState<ItemKind | "">("");
  const [rarity, setRarity] = useState<Rarity | "">("");
  const [limit, setLimit] = useState(PAGE);
  const sentinel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQ("");
    setWorld(worldId && worlds[worldId] ? worldId : "");
    setKind("");
    setRarity("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const shown = useMemo(() => {
    const words = q.trim().toLowerCase();
    const all = Object.values(items);
    return (world ? itemsForWorld(all, world) : all)
      .filter((i) => (!kind || i.kind === kind) && (!rarity || i.rarity === rarity))
      .filter((i) => !words || `${i.name} ${i.description} ${i.effect ?? ""}`.toLowerCase().includes(words))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [items, q, world, kind, rarity]);

  // A new search starts from the top.
  useEffect(() => {
    setLimit(PAGE);
    list.current?.scrollTo({ top: 0 });
  }, [q, world, kind, rarity]);

  // Load the next page when the end of the list scrolls into view.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !open) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setLimit((l) => l + PAGE), { root: list.current, rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [open, shown.length, limit]);

  const worldList = Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Modal open={open} onClose={onClose} width="max-w-2xl">
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-white/5 px-5 py-3">
          <Gem size={18} className="text-ember" />
          <h2 className="font-display text-xl text-parchment">Add items</h2>
          <span className="text-xs text-muted">Click to add; click again for another.</span>
          <button className="icon-btn ml-auto" onClick={onClose}>
            <X size={16} />
          </button>
        </header>

        <div className="flex flex-wrap items-center gap-2 border-b border-white/5 px-5 py-3">
          <div className="relative min-w-48 flex-1">
            <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
            <input className="field py-1.5 pl-7 text-sm" autoFocus placeholder="Search items…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="field w-auto py-1.5 text-sm" value={world} onChange={(e) => setWorld(e.target.value)}>
            <option value="">All worlds</option>
            {worldList.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          <select className="field w-auto py-1.5 text-sm" value={kind} onChange={(e) => setKind(e.target.value as ItemKind | "")}>
            <option value="">Any kind</option>
            {ITEM_KINDS.map((k) => (
              <option key={k} value={k}>
                {k.charAt(0).toUpperCase() + k.slice(1)}
              </option>
            ))}
          </select>
          <select className={`field w-auto py-1.5 text-sm ${rarity ? rarityOf(rarity).text : ""}`} value={rarity} onChange={(e) => setRarity(e.target.value as Rarity | "")}>
            <option value="">Any rarity</option>
            {RARITIES.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-5 py-3" style={{ maxHeight: "60vh" }}>
          {shown.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted">{Object.keys(items).length ? "No items match." : "The catalog is empty. Make items in the Items tab."}</p>
          ) : (
            <div className="space-y-1.5">
              {shown.slice(0, limit).map((i) => {
                const r = rarityOf(i.rarity);
                const n = have[i.id] ?? 0;
                return (
                  <button key={i.id} onClick={() => onPick(i)} className={`flex w-full items-center gap-3 rounded-xl border bg-ink-950/40 p-2 text-left transition hover:bg-white/5 ${r.border}`}>
                    <ItemIconBox icon={i.icon} size={40} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="truncate font-semibold text-parchment">{i.name}</span>
                        <span className={`shrink-0 text-xs ${r.text}`}>{r.label}</span>
                        <span className="shrink-0 text-xs text-muted capitalize">{i.kind}</span>
                        {i.dice && <span className="shrink-0 text-xs text-muted">{i.dice}</span>}
                      </div>
                      <p className="truncate text-xs text-muted">{i.effect || i.description}</p>
                    </div>
                    <span className="shrink-0 text-[11px] text-muted">{coins(i.value)}</span>
                    {n > 0 && (
                      <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-ember/15 px-2 py-0.5 text-[11px] text-amber-100" title="Already in this inventory">
                        <Check size={11} /> {n}
                      </span>
                    )}
                  </button>
                );
              })}
              {limit < shown.length && <div ref={sentinel} className="py-3 text-center text-xs text-muted">Loading more…</div>}
            </div>
          )}
        </div>
        <footer className="flex items-center border-t border-white/5 px-5 py-3 text-xs text-muted">
          {shown.length} item{shown.length === 1 ? "" : "s"}
          <button className="btn-primary ml-auto" onClick={onClose}>
            Done
          </button>
        </footer>
      </div>
    </Modal>
  );
}
