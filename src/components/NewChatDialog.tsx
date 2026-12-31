import { XP_RATES } from "../lib/levels";
import { usualDifficulty } from "../lib/difficulty";
import { rulesOf } from "../lib/rules";
import { DifficultySelect } from "./DifficultyPage";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { BookOpen, Check, Crown, Dices, Loader2, Plus, Sparkles, Wand2, X } from "lucide-react";
import { useStore } from "../store";
import { startStory } from "../lib/engine";
import { StartWhen } from "./StartWhen";
import { Birthday } from "./Birthday";
import { calendarOf, ageAt } from "../lib/calendar";
import { YOUNGEST_PLAYED } from "../lib/minors";
import { worldCast } from "../lib/scene";
import { blankCharacter } from "../lib/defaults";
import { Avatar } from "./Avatar";
import { GenerateCharacterDialog } from "./GenerateCharacterDialog";

/**
 * New chat: choose a world (and optionally where to begin), who you play,
 * who is with you, and the situation. The narrator then opens the scene.
 */
export function NewChatDialog() {
  const preset = useStore((s) => s.newChatDialog);
  const openNewChat = useStore((s) => s.openNewChat);
  const worlds = useStore((s) => s.worlds);
  const characters = useStore((s) => s.characters);
  const saveCharacter = useStore((s) => s.saveCharacter);
  const setView = useStore((s) => s.setView);
  const generating = useStore((s) => s.generating !== null);

  const open = preset !== null;
  const worldList = Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));
  const [worldId, setWorldId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [playerId, setPlayerId] = useState<string>("");
  const [companions, setCompanions] = useState<string[]>([]);
  const [scenario, setScenario] = useState("");
  const [xpRate, setXpRate] = useState(1);
  /** Picked here; until then the world's usual one. */
  const [difficulty, setDifficulty] = useState<string>();
  /** When it starts; null = the world's present. */
  const [startTime, setStartTime] = useState<number | null>(null);
  /** A birthday picked here for who you play; saved to them once it begins. */
  const [born, setBorn] = useState<number | undefined>();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generateOpen, setGenerateOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const w = preset?.worldId && worlds[preset.worldId] ? preset.worldId : worldList[0]?.id ?? "";
    setWorldId(w);
    setLocationId("");
    setPlayerId(preset?.playerId ?? "");
    setCompanions(preset?.companionId ? [preset.companionId] : []);
    setScenario("");
    setStartTime(null);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const world = worlds[worldId];
  const cast = useMemo(() => {
    const inWorld = worldCast(characters, worldId);
    // A world nobody lives in yet: offer everyone.
    return (inWorld.length ? inWorld : Object.values(characters)).sort((a, b) => a.name.localeCompare(b.name));
  }, [characters, worldId]);
  const castIsWorld = worldCast(characters, worldId).length > 0;

  useEffect(() => setBorn(undefined), [playerId]);
  useEffect(() => setDifficulty(undefined), [worldId, open]);
  const level = difficulty ?? usualDifficulty(rulesOf(world)).id;
  const player = characters[playerId];
  const begins = startTime ?? calendarOf(world).present;
  const birthday = born ?? player?.born;
  const tooYoung = !!player && birthday !== undefined && ageAt(calendarOf(world), birthday, begins) < YOUNGEST_PLAYED;

  const close = () => openNewChat(null);

  const start = async () => {
    if (!world || starting || tooYoung) return;
    if (player && born !== undefined && born !== player.born) saveCharacter({ ...player, born, updatedAt: Date.now() });
    setStarting(true);
    setError(null);
    try {
      const run = startStory({ world, locationId: locationId || undefined, playerId: playerId || undefined, companionIds: companions, scenario, startTime: startTime ?? undefined, xpRate, difficulty: level });
      close();
      await run;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };

  const createOwn = () => {
    const c = blankCharacter();
    saveCharacter({ ...c, name: "My Character", homes: world ? [{ worldId: world.id, locationIds: locationId ? [locationId] : [] }] : [] });
    close();
    setView({ kind: "characters", editingId: c.id });
  };

  const toggleCompanion = (id: string) => {
    setCompanions((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
    if (id === playerId) setPlayerId("");
  };

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-6"
            onMouseDown={(e) => e.target === e.currentTarget && close()}
          >
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 420, damping: 34 }}
              className="flex max-h-full w-full max-w-2xl flex-col rounded-2xl border border-white/8 bg-ink-900 shadow-2xl"
            >
              <header className="flex items-center gap-3 border-b border-white/5 px-5 py-4">
                <span className="flex size-9 items-center justify-center rounded-xl bg-ember/15 text-ember">
                  <BookOpen size={18} />
                </span>
                <div className="flex-1">
                  <h2 className="font-display text-lg">Begin a new tale</h2>
                  <p className="text-xs text-muted">Pick a world and who you are. The narrator sets the scene.</p>
                </div>
                <button className="icon-btn" onClick={close} title="Close">
                  <X size={16} />
                </button>
              </header>

              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
                {worldList.length === 0 ? (
                  <p className="rounded-xl border border-white/5 bg-ink-950/40 p-4 text-sm text-muted">Create a world first, in the Worlds tab.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="label">World</label>
                      <select
                        className="field"
                        value={worldId}
                        onChange={(e) => {
                          setWorldId(e.target.value);
                          setLocationId("");
                          setStartTime(null);
                          setPlayerId("");
                          setCompanions([]);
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
                      <label className="label">Begin at</label>
                      <select className="field" value={locationId} disabled={!world?.locations.length} onChange={(e) => setLocationId(e.target.value)}>
                        <option value="">Where your character usually is</option>
                        {world?.locations.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
                {world && <StartWhen world={world} value={startTime} onChange={setStartTime} />}

                <div>
                  <div className="mb-1.5 flex items-end justify-between">
                    <div>
                      <label className="label mb-0">Characters</label>
                      <p className="text-[11px] text-muted">
                        <Crown size={10} className="inline text-ember" /> = you play them. Tick others to start with you. {castIsWorld ? "" : "(Nobody lives in this world yet, so everyone is listed.)"}
                      </p>
                    </div>
                    <div className="flex gap-1">
                      <button className="btn-ghost px-2 py-1 text-xs" onClick={createOwn} title="Make your own character for this world">
                        <Plus size={13} /> Create
                      </button>
                      <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setGenerateOpen(true)} title="Generate a character in this world">
                        <Wand2 size={13} /> Generate
                      </button>
                    </div>
                  </div>
                  <div className="grid max-h-64 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
                    {cast.map((c) => {
                      const isPlayer = playerId === c.id;
                      const withYou = companions.includes(c.id);
                      return (
                        <div
                          key={c.id}
                          className="flex items-center gap-2 rounded-xl border px-2 py-1.5 transition"
                          style={{
                            borderColor: isPlayer ? `${c.color}88` : withYou ? `${c.color}44` : "rgba(255,255,255,0.05)",
                            background: isPlayer ? `${c.color}1c` : withYou ? `${c.color}0c` : "rgba(11,10,15,0.4)",
                          }}
                        >
                          <Avatar name={c.name} color={c.color} src={c.avatar} size={30} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm" style={isPlayer ? { color: c.color } : undefined}>
                              {c.name}
                            </div>
                            <div className="truncate text-[11px] text-muted">
                              {isPlayer ? "You" : withYou ? "With you" : `Lv ${c.stats.level} ${c.stats.className}`}
                            </div>
                          </div>
                          <button
                            className={`icon-btn ${isPlayer ? "!text-ember" : ""}`}
                            title={isPlayer ? "You play this character" : "Play as this character"}
                            onClick={() => {
                              setPlayerId(isPlayer ? "" : c.id);
                              setCompanions((xs) => xs.filter((x) => x !== c.id));
                            }}
                          >
                            <Crown size={14} />
                          </button>
                          <button
                            className={`flex size-6 items-center justify-center rounded-md border transition ${withYou ? "border-transparent bg-white/15" : "border-white/10 hover:border-white/25"}`}
                            title={withYou ? "Starts with you" : "Start with you"}
                            disabled={isPlayer}
                            onClick={() => toggleCompanion(c.id)}
                          >
                            {withYou && <Check size={13} />}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  {!playerId && cast.length > 0 && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
                      <Dices size={13} className="text-ember" /> No one crowned: you'll play someone picked at random.
                    </p>
                  )}
                  {player && (
                    <div className="mt-3">
                      <Birthday born={birthday} world={world} at={begins} youngest={YOUNGEST_PLAYED} label={`${player.name}'s birthday`} usual={25} onChange={setBorn} />
                      {tooYoung && <p className="mt-1 text-xs text-amber-200/80">Whoever you play has to be at least {YOUNGEST_PLAYED} when it begins.</p>}
                    </div>
                  )}
                </div>

                <div>
                  <label className="label">Situation (optional)</label>
                  <textarea
                    className="field min-h-20 resize-y font-serif"
                    placeholder="Where things stand: a heist going wrong, a stranger's letter, a festival night…"
                    value={scenario}
                    onChange={(e) => setScenario(e.target.value)}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <label className="flex items-center gap-2 text-sm text-muted">
                  Difficulty
                  <DifficultySelect rules={rulesOf(world)} value={level} onChange={setDifficulty} className="field w-36 py-1.5" />
                </label>
                <label className="flex items-center gap-2 text-sm text-muted">
                  XP multiplier
                  <select className="field w-20 py-1.5" value={xpRate} onChange={(e) => setXpRate(Number(e.target.value))}>
                    {XP_RATES.map((n) => (
                      <option key={n} value={n}>
                        ×{n}
                      </option>
                    ))}
                  </select>
                </label>
                </div>

                {error && <p className="rounded-xl border border-blood/30 bg-blood/10 p-3 text-xs text-rose-200">{error}</p>}
              </div>

              <footer className="flex items-center justify-end gap-2 border-t border-white/5 px-5 py-4">
                <button className="btn-ghost" onClick={close}>
                  Cancel
                </button>
                <button className="btn-primary" disabled={!world || tooYoung || cast.length === 0 || starting || generating} onClick={start}>
                  {starting ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                  Begin
                </button>
              </footer>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <GenerateCharacterDialog
        open={generateOpen}
        onClose={() => setGenerateOpen(false)}
        defaultWorldId={worldId}
        stay
      />
    </>
  );
}
