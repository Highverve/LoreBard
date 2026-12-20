import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Loader2, Sparkles, Wand2, X } from "lucide-react";
import { useStore } from "../store";
import { generateCharacter } from "../lib/generate";

const IDEAS = [
  "A grumpy blacksmith who secretly writes poetry",
  "A charming smuggler with a debt to the wrong people",
  "A young acolyte who has started hearing voices",
  "A retired adventurer running the local tavern",
  "A rival mage who wants what the party is after",
];

/**
 * "Generate in world": pick a world (and optionally a place), give a short
 * direction, and the model drafts a full character that opens in the editor.
 */
export function GenerateCharacterDialog({
  open,
  onClose,
  defaultWorldId,
  stay,
}: {
  open: boolean;
  onClose: () => void;
  defaultWorldId?: string;
  /** Keep the current view instead of opening the new character in the editor. */
  stay?: boolean;
}) {
  const worlds = useStore((s) => s.worlds);
  const characters = useStore((s) => s.characters);
  const settings = useStore((s) => s.settings);
  const activeWorldId = useStore((s) => (s.activeChatId ? s.chats[s.activeChatId]?.worldId : undefined));
  const saveCharacter = useStore((s) => s.saveCharacter);
  const setView = useStore((s) => s.setView);

  const worldList = Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));
  const [worldId, setWorldId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [direction, setDirection] = useState("");
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  // Reset when opened: prefer the given world, then the current chat's, then the first.
  useEffect(() => {
    if (!open) return;
    const pick = [defaultWorldId, activeWorldId, worldList[0]?.id].find((id) => id && worlds[id]) ?? "";
    setWorldId(pick);
    setLocationId("");
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 250);
    return () => clearInterval(t);
  }, [busy]);

  const world = worlds[worldId];

  const close = () => {
    abort.current?.abort();
    setBusy(false);
    onClose();
  };

  const run = async () => {
    if (!world || busy) return;
    setBusy(true);
    setElapsed(0);
    setError(null);
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      const character = await generateCharacter({
        world,
        locationId: locationId || undefined,
        direction,
        settings,
        existingNames: Object.values(characters).map((c) => c.name),
        signal: ctrl.signal,
      });
      if (ctrl.signal.aborted) return;
      saveCharacter(character);
      if (!stay) setView({ kind: "characters", editingId: character.id });
      setDirection("");
      onClose();
    } catch (err) {
      if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6"
          onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}
        >
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
            className="w-full max-w-lg rounded-2xl border border-white/8 bg-ink-900 shadow-2xl"
          >
            <header className="flex items-center gap-3 border-b border-white/5 px-5 py-4">
              <span className="flex size-9 items-center justify-center rounded-xl bg-ember/15 text-ember">
                <Wand2 size={18} />
              </span>
              <div className="flex-1">
                <h2 className="font-display text-lg">Generate in world</h2>
                <p className="text-xs text-muted">A full character drafted from the world's lore. You can edit everything after.</p>
              </div>
              <button className="icon-btn" onClick={close} title="Close">
                <X size={16} />
              </button>
            </header>

            <div className="space-y-4 p-5">
              {worldList.length === 0 ? (
                <p className="rounded-xl border border-white/5 bg-ink-950/40 p-4 text-sm text-muted">Create a world first, in the Worlds tab.</p>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label">World</label>
                    <select
                      className="field"
                      value={worldId}
                      disabled={busy}
                      onChange={(e) => {
                        setWorldId(e.target.value);
                        setLocationId("");
                      }}
                    >
                      {worldList.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label">Found at</label>
                    <select className="field" value={locationId} disabled={busy || !world?.locations.length} onChange={(e) => setLocationId(e.target.value)}>
                      <option value="">Anywhere</option>
                      {world?.locations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="label">Direction</label>
                <textarea
                  className="field min-h-24 resize-y font-serif"
                  placeholder="Who should they be? A few words is plenty. Blank = surprise me."
                  value={direction}
                  disabled={busy}
                  onChange={(e) => setDirection(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void run();
                  }}
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {IDEAS.map((idea) => (
                    <button
                      key={idea}
                      disabled={busy}
                      onClick={() => setDirection(idea)}
                      className="rounded-full border border-white/8 px-2.5 py-1 text-[11px] text-muted transition hover:border-ember/30 hover:text-parchment"
                    >
                      {idea}
                    </button>
                  ))}
                </div>
              </div>

              {error && <p className="rounded-xl border border-blood/30 bg-blood/10 p-3 text-xs text-rose-200">{error}</p>}
            </div>

            <footer className="flex items-center justify-between gap-3 border-t border-white/5 px-5 py-4">
              <span className="text-xs text-muted">
                {busy ? `Writing their story… ${elapsed}s (usually under a minute)` : "Ctrl+Enter to generate"}
              </span>
              <div className="flex gap-2">
                <button className="btn-ghost" onClick={close}>
                  {busy ? "Cancel" : "Close"}
                </button>
                <button className="btn-primary" disabled={!world || busy} onClick={run}>
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                  {busy ? "Generating" : "Generate"}
                </button>
              </div>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
