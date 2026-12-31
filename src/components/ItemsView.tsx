import { useEffect, useMemo, useState } from "react";
import { Coins, Gem, Loader2, Paintbrush, Plus, Search, Square, Wand2 } from "lucide-react";
import type { CatalogItem, ItemKind, Rarity } from "../types";
import { useStore } from "../store";
import { ITEM_KINDS, RARITIES, blankItem, coins, rarityOf } from "../lib/items";
import { sharedIn } from "../lib/catalogworld";
import { useWorldShown } from "../lib/worldshown";
import { SubTabs } from "./SubTabs";
import { gatheringOf } from "../lib/gathering";
import { worldLoot } from "../lib/loot";
import { craftingOf } from "../lib/recipes";
import { usePaintQueue } from "../lib/paintQueue";
import { ItemDialog, ItemIconBox, drawIcons, useIconState } from "./ItemDialog";
import { LootPage } from "./LootPage";
import { GatheringPage } from "./GatheringPage";
import { RecipesPage } from "./RecipesPage";
import { GenerateItemsDialog } from "./GenerateItemsDialog";
import { SortControl, useSort, type SortOption } from "./SortControl";

/** Each sort's natural order (A-Z, rarest, newest, by kind, dearest); the arrow flips it. */
const SORTS: SortOption<CatalogItem>[] = [
  { key: "name", label: "A-Z", cmp: () => 0 },
  { key: "rarity", label: "Rarity", cmp: (a, b) => rank(b.rarity) - rank(a.rarity) },
  { key: "created", label: "Created", cmp: (a, b) => b.createdAt - a.createdAt },
  { key: "kind", label: "Kind", cmp: (a, b) => ITEM_KINDS.indexOf(a.kind) - ITEM_KINDS.indexOf(b.kind) },
  { key: "value", label: "Value", cmp: (a, b) => b.value - a.value },
];
const rank = (r?: Rarity) => RARITIES.findIndex((x) => x.key === r);
const byName = (a: CatalogItem, b: CatalogItem) => a.name.localeCompare(b.name);

export function ItemsView() {
  const items = useStore((s) => s.items);
  const worlds = useStore((s) => s.worlds);
  const imagesOn = useStore((s) => s.settings.images.enabled);
  const job = usePaintQueue();
  const [editing, setEditing] = useState<CatalogItem | null>(null);
  // Opened from elsewhere (the Gallery): show that item's editor.
  const openId = useStore((s) => (s.view.kind === "items" ? s.view.editingId : null));
  useEffect(() => {
    if (!openId) return;
    const st = useStore.getState();
    if (st.items[openId]) setEditing(st.items[openId]);
    st.setView({ kind: "items", world });
  }, [openId]);
  const [generating, setGenerating] = useState(false);
  const [page, setPage] = useState<"items" | "recipes" | "gathering" | "loot">("items");
  const [q, setQ] = useState("");
  const world = useWorldShown("items");
  const preset = worlds[world]?.id;
  const [rarity, setRarity] = useState<Rarity | "">("");
  const [kind, setKind] = useState<ItemKind | "">("");
  const sorting = useSort("lorebard.itemSort", SORTS, byName);

  const all = useMemo(() => sharedIn(Object.values(items), world, worlds), [items, world, worlds]);
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase();
    return all
      .filter((i) => (!rarity || i.rarity === rarity) && (!kind || i.kind === kind))
      .filter((i) => !words || `${i.name} ${i.description} ${i.effect ?? ""}`.toLowerCase().includes(words))
      .sort(sorting.compare);
  }, [all, q, rarity, kind, sorting.compare]);
  // Unset where nothing belongs to a world: only items can be without one.
  const here = worlds[world];
  const noIcon = shown.filter((i) => !i.icon);
  const drawingIcons = !!job.abort && (!!job.current?.itemId || job.queue.some((s) => s.itemId));

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-white/6 px-6 py-4">
        <div>
          <h1 className="font-display text-2xl text-parchment">Items<span className="text-muted"> · {worlds[world]?.name ?? "No world"}</span></h1>
          <p className="text-sm text-muted">Weapons, armor, potions and treasures your worlds can hand out. Characters carry their own copies.</p>
        </div>
        {page === "items" && <div className="flex shrink-0 items-center gap-2">
          {imagesOn && noIcon.length > 0 && (
            <button className="btn-ghost" title="Draw an icon for every item shown that has none" onClick={() => drawIcons(noIcon)}>
              <Paintbrush size={14} /> Draw {noIcon.length} missing icon{noIcon.length === 1 ? "" : "s"}
            </button>
          )}
          <button className="btn-ghost border border-ember/25 text-ember" onClick={() => setGenerating(true)}>
            <Wand2 size={14} /> Generate items
          </button>
          <button className="btn-primary" onClick={() => setEditing(blankItem(preset ? [preset] : []))}>
            <Plus size={14} /> Create an item
          </button>
        </div>}
      </header>
      <SubTabs
        value={page}
        onPick={setPage}
        tabs={[
          { key: "items", label: "Items", count: all.length },
          { key: "recipes", label: "Recipes", count: here && craftingOf(here).recipes.length },
          { key: "gathering", label: "Gathering", count: here && gatheringOf(here).spots.length },
          { key: "loot", label: "Loot", count: here && worldLoot(here).tables.length },
        ]}
      />

      {page !== "items" && (
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {worlds[world] ? (
            <div key={world} className="mx-auto max-w-4xl">
              {page === "loot" ? <LootPage world={worlds[world]} /> : page === "gathering" ? <GatheringPage world={worlds[world]} /> : <RecipesPage world={worlds[world]} />}
            </div>
          ) : (
            <p className="flex h-full items-center justify-center text-center text-sm text-muted">{page === "loot" ? "Loot belongs" : page === "gathering" ? "Gathering belongs" : "Recipes belong"} to a world. Pick one on the left.</p>
          )}
        </div>
      )}

      {drawingIcons && (
        <div className="mx-6 mt-3 rounded-lg bg-white/4 px-3 py-2 text-sm">
          <div className="flex items-center gap-2 text-parchment">
            <Loader2 size={14} className="animate-spin" />
            Drawing {job.done + 1} of {job.total}: {job.current?.label}
            <button className="btn-ghost ml-auto py-0.5" onClick={() => job.abort?.abort()}>
              <Square size={12} /> Stop
            </button>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded bg-white/8">
            <div className="h-full bg-ember transition-all" style={{ width: `${(job.done / job.total) * 100}%` }} />
          </div>
        </div>
      )}

      {page === "items" && <div className="flex flex-wrap items-center gap-2 px-6 pt-3">
        <div className="relative w-64">
          <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
          <input className="field py-1.5 pl-7 text-sm" placeholder="Search items…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className={`field w-auto py-1.5 text-sm ${rarity ? rarityOf(rarity).text : ""}`} value={rarity} onChange={(e) => setRarity(e.target.value as Rarity | "")}>
          <option value="">Any rarity</option>
          {RARITIES.map((r) => (
            <option key={r.key} value={r.key}>
              {r.label}
            </option>
          ))}
        </select>
        <select className="field w-auto py-1.5 text-sm" value={kind} onChange={(e) => setKind(e.target.value as ItemKind | "")}>
          <option value="">Any kind</option>
          {ITEM_KINDS.map((k) => (
            <option key={k} value={k}>
              {k[0].toUpperCase() + k.slice(1)}
            </option>
          ))}
        </select>
        <SortControl {...sorting} />
        <span className="ml-auto text-xs text-muted">
          {shown.length === all.length ? `${all.length} item${all.length === 1 ? "" : "s"}` : `${shown.length} of ${all.length}`}
        </span>
      </div>}

      {page === "items" && <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {shown.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted">
            <Gem size={28} />
            <p>{all.length ? "No items match these filters." : "No items yet. Create one, or generate a batch for a world."}</p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3">
            {shown.map((i) => (
              <ItemCard key={i.id} item={i} worldNames={i.worldIds.map((id) => worlds[id]?.name).filter(Boolean) as string[]} onOpen={() => setEditing(i)} />
            ))}
          </div>
        )}
      </div>}

      <ItemDialog item={editing} onClose={() => setEditing(null)} />
      <GenerateItemsDialog open={generating} onClose={() => setGenerating(false)} defaultWorldId={preset} />
    </div>
  );
}

function ItemCard({ item, worldNames, onOpen }: { item: CatalogItem; worldNames: string[]; onOpen: () => void }) {
  const r = rarityOf(item.rarity);
  const state = useIconState(item.id);
  const stats = [item.dice, item.effect].filter(Boolean).join(" · ");
  return (
    <button onClick={onOpen} className={`group flex flex-col gap-2 rounded-xl border bg-ink-950/40 p-3 text-left transition hover:bg-white/4 ${r.border}`}>
      <div className="flex w-full gap-3">
        <ItemIconBox icon={item.icon} size={56} state={state} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-parchment" title={item.name}>
            {item.name || "Unnamed item"}
          </div>
          <div className="text-xs">
            <span className={r.text}>{r.label}</span> <span className="text-muted capitalize">{item.kind}</span>
          </div>
          {stats && <div className="truncate text-xs text-muted/90" title={stats}>{stats}</div>}
        </div>
      </div>
      {item.description && <p className="line-clamp-2 font-serif text-[13px] leading-snug text-parchment/75">{item.description}</p>}
      <div className="mt-auto flex w-full items-center gap-2 text-[11px] text-muted">
        <span className="truncate">{worldNames.length ? worldNames.join(" · ") : "Any world"}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1 text-amber-200/80">
          <Coins size={11} /> {coins(item.value)}
        </span>
      </div>
    </button>
  );
}
