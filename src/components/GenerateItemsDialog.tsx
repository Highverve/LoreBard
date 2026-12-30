import { useEffect, useRef, useState } from "react";
import { Check, Coins, Loader2, Square, Wand2, X } from "lucide-react";
import type { ItemKind, Rarity } from "../types";
import { useStore } from "../store";
import { Modal } from "./PortraitGrid";
import { Field } from "./form";
import { ITEM_KINDS, MATERIALS, RARITIES, blankItem, coins, itemsForWorld, rarityOf } from "../lib/items";
import { generateItems, type ItemDraft } from "../lib/generate";

const MAX = 50;

/** "Generate items": text-only items in bulk, reviewed before they're saved. */
export function GenerateItemsDialog({ open, onClose, defaultWorldId, start, fits }: { open: boolean; onClose: () => void; defaultWorldId?: string; /** What to fill in to begin with. */ start?: { direction: string; count: number; rarity?: Rarity; kind?: ItemKind }; /** Whether one is what was wanted; those that aren't are marked. */ fits?: (d: ItemDraft) => boolean }) {
  const worlds = useStore((s) => s.worlds);
  const settings = useStore((s) => s.settings);
  const items = useStore((s) => s.items);
  const saveItems = useStore((s) => s.saveItems);
  const [direction, setDirection] = useState("");
  const [count, setCount] = useState(10);
  const [worldId, setWorldId] = useState(defaultWorldId ?? "");
  const [rarity, setRarity] = useState<Rarity | "">("");
  const [kind, setKind] = useState<ItemKind | "raw" | "">("");
  const [names, setNames] = useState<"" | "everyday" | "unusual">("");
  const [drafts, setDrafts] = useState<ItemDraft[]>([]);
  const [keep, setKeep] = useState<Set<number>>(new Set());
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    setWorldId(defaultWorldId ?? "");
    if (!start) return;
    setDirection(start.direction);
    setCount(start.count);
    setRarity(start.rarity ?? "");
    setKind(start.kind ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultWorldId]);

  const close = () => {
    abort.current?.abort();
    setDrafts([]);
    setKeep(new Set());
    setError(null);
    setRunning(false);
    onClose();
  };

  const run = async () => {
    const world = worldId ? worlds[worldId] : undefined;
    abort.current = new AbortController();
    setRunning(true);
    setError(null);
    let seen = drafts.length;
    try {
      await generateItems({
        settings,
        direction,
        count: Math.max(1, Math.min(MAX, count)),
        world,
        rarity: rarity || undefined,
        kind: kind && kind !== "raw" ? kind : undefined,
        raw: kind === "raw",
        names: names || undefined,
        existingNames: [...itemsForWorld(Object.values(items), worldId || undefined).map((i) => i.name), ...drafts.map((d) => d.name)],
        signal: abort.current.signal,
        onBatch: (batch) => {
          // State updaters run later, so take this batch's first index now.
          const first = seen;
          seen += batch.length;
          setDrafts((d) => [...d, ...batch]);
          setKeep((k) => {
            const n = new Set(k);
            batch.forEach((_, i) => n.add(first + i));
            return n;
          });
        },
      });
    } catch (err) {
      if (!abort.current.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const save = () => {
    const now = Date.now();
    saveItems(
      drafts
        .filter((_, i) => keep.has(i))
        .map((d, i) => ({ ...blankItem(worldId ? [worldId] : []), ...d, createdAt: now + i, updatedAt: now + i })),
    );
    close();
  };

  const toggle = (i: number) =>
    setKeep((k) => {
      const n = new Set(k);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  const worldList = Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));
  const reviewing = drafts.length > 0;

  return (
    <Modal open={open} onClose={() => !running && close()} width="max-w-3xl">
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-white/5 px-5 py-3">
          <Wand2 size={18} className="text-ember" />
          <h2 className="font-display text-xl text-parchment">Generate items</h2>
          <button className="icon-btn ml-auto" onClick={close}>
            <X size={16} />
          </button>
        </header>

        <div className="space-y-3 border-b border-white/5 p-5">
          <Field label="What to make" hint="The kind of items, any limits, a theme. Each one comes out different.">
            <input
              className="field"
              autoFocus
              placeholder='e.g. "Common daggers", "Logs of different trees", "Potions a hedge-mage would sell", "Cursed jewelry"'
              value={direction}
              disabled={running}
              onChange={(e) => setDirection(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !running && direction.trim() && run()}
            />
          </Field>
          <div className="grid grid-cols-5 gap-2">
            <Field label="How many">
              <input
                type="number"
                min={1}
                max={MAX}
                className="field tabular-nums"
                value={count}
                disabled={running}
                onChange={(e) => setCount(Math.max(1, Math.min(MAX, Number(e.target.value) || 1)))}
              />
            </Field>
            <Field label="World">
              <select className="field" value={worldId} disabled={running} onChange={(e) => setWorldId(e.target.value)}>
                <option value="">Any world</option>
                {worldList.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Rarity">
              <select className={`field ${rarity ? rarityOf(rarity).text : ""}`} value={rarity} disabled={running} onChange={(e) => setRarity(e.target.value as Rarity | "")}>
                <option value="">Automatic</option>
                {RARITIES.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Kind">
              <select className="field" value={kind} disabled={running} onChange={(e) => setKind(e.target.value as ItemKind | "raw" | "")}>
                <option value="">Automatic</option>
                {ITEM_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k[0].toUpperCase() + k.slice(1)}
                  </option>
                ))}
                <option value="raw">Material</option>
              </select>
            </Field>
            <Field label="Names">
              <select className="field" value={names} disabled={running} onChange={(e) => setNames(e.target.value as typeof names)}>
                <option value="">Automatic</option>
                <option value="everyday">Everyday</option>
                <option value="unusual">Unusual</option>
              </select>
            </Field>
          </div>
          {worldId && <p className="text-xs text-muted">Saved to {worlds[worldId]?.name}.{names !== "everyday" && " Unusual ones draw on its lore."}</p>}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          {!reviewing && !running && (
            <p className="py-10 text-center text-sm text-muted">Items are text only; draw their icons later from the Items page. About a minute per 10 items.</p>
          )}
          <div className="space-y-1.5">
            {drafts.map((d, i) => {
              const r = rarityOf(d.rarity);
              const on = keep.has(i);
              return (
                <button
                  key={i}
                  onClick={() => toggle(i)}
                  className={`flex w-full gap-3 rounded-xl border p-2.5 text-left transition ${on ? `${r.border} bg-ink-950/40` : "border-white/5 opacity-45"}`}
                >
                  <span className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border ${on ? "border-ember bg-ember text-ink-950" : "border-white/25"}`}>
                    {on && <Check size={12} strokeWidth={3} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="font-semibold text-parchment">{d.name}</span>
                      <span className={`text-xs ${r.text}`}>{r.label}</span>
                      <span className="text-xs text-muted capitalize">{MATERIALS.find((m) => m.key === d.material)?.name ?? d.kind}</span>
                      {fits && !fits(d) && <span className="shrink-0 text-xs text-amber-300">Doesn't fit the table</span>}
                      {(d.dice || d.effect) && <span className="truncate text-xs text-muted">· {[d.dice, d.effect].filter(Boolean).join(" · ")}</span>}
                      <span className="ml-auto flex shrink-0 items-center gap-1 text-[11px] text-amber-200/80">
                        <Coins size={11} /> {coins(d.value)}
                      </span>
                    </div>
                    <p className="font-serif text-[13px] leading-snug text-parchment/75">{d.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
          {running && (
            <div className="flex items-center gap-2 py-3 text-sm text-muted">
              <Loader2 size={14} className="animate-spin" /> Writing items… {drafts.length} done
            </div>
          )}
          {error && <p className="mt-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        </div>

        <footer className="flex items-center gap-2 border-t border-white/5 px-5 py-3">
          {reviewing && !running && (
            <>
              <button className="btn-ghost" onClick={() => setKeep(new Set(drafts.map((_, i) => i)))}>
                All
              </button>
              <button className="btn-ghost" onClick={() => setKeep(new Set())}>
                None
              </button>
            </>
          )}
          <div className="ml-auto flex gap-2">
            {running ? (
              <button className="btn-ghost" onClick={() => abort.current?.abort()}>
                <Square size={13} /> Stop
              </button>
            ) : (
              <button className={reviewing ? "btn-ghost" : "btn-primary"} disabled={!direction.trim()} onClick={run}>
                <Wand2 size={14} /> {reviewing ? `Generate ${count} more` : "Generate"}
              </button>
            )}
            {reviewing && (
              <button className="btn-primary" disabled={running || keep.size === 0} onClick={save}>
                Save {keep.size} item{keep.size === 1 ? "" : "s"}
              </button>
            )}
          </div>
        </footer>
      </div>
    </Modal>
  );
}
