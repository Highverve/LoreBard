import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Gem, Heart, Loader2, MapPin, Paintbrush, Plus, Search, Shield, Skull, Square, Wand2 } from "lucide-react";
import type { ID, Monster, Threat } from "../types";
import { useStore } from "../store";
import { THREATS, blankMonster, threatOf } from "../lib/monsters";
import { sharedIn } from "../lib/catalogworld";
import { writeHome } from "../lib/spawngen";
import { writeCarries } from "../lib/creatureitems";
import { AT_ONCE, inParallel } from "../lib/pool";
import { usePaintQueue } from "../lib/paintQueue";
import { MonsterDialog, MonsterPortrait, drawPortraits, usePortraitState } from "./MonsterDialog";
import { GenerateMonstersDialog } from "./GenerateMonstersDialog";
import { SortControl, useSort, type SortOption } from "./SortControl";

const threatRank = (m: Monster) => THREATS.findIndex((t) => t.key === m.threat);
/** Each sort's natural order; the arrow flips it. */
const SORTS: SortOption<Monster>[] = [
  { key: "threat", label: "Threat", cmp: (a, b) => threatRank(a) - threatRank(b) },
  { key: "name", label: "A-Z", cmp: () => 0 },
  { key: "level", label: "Level", cmp: (a, b) => a.level - b.level },
  { key: "type", label: "Type", cmp: (a, b) => a.type.localeCompare(b.type) },
  { key: "created", label: "Created", cmp: (a, b) => b.createdAt - a.createdAt },
];
const byName = (a: Monster, b: Monster) => a.name.localeCompare(b.name);

/** The Creatures page of the Characters tab. `tabs`: the row to its other pages. */
export function MonstersView({ world, tabs }: { world: ID | "none"; tabs: ReactNode }) {
  const monsters = useStore((s) => s.monsters);
  const worlds = useStore((s) => s.worlds);
  const imagesOn = useStore((s) => s.settings.images.enabled);
  const idleDraw = useStore((s) => s.settings.images.idleDraw);
  const job = usePaintQueue();
  const [editing, setEditing] = useState<Monster | null>(null);
  // Opened from elsewhere (the Gallery): show that creature's editor.
  const openId = useStore((s) => (s.view.kind === "characters" ? s.view.creatureId : undefined));
  useEffect(() => {
    if (!openId) return;
    const m = useStore.getState().monsters[openId];
    if (m) setEditing(m);
    useStore.getState().setView({ kind: "characters", editingId: null, world, page: "creatures" });
  }, [openId]);
  const [generating, setGenerating] = useState(false);
  const [q, setQ] = useState("");
  const [threat, setThreat] = useState<Threat | "">("");
  const [type, setType] = useState("");
  const sorting = useSort("lorebard.creatureSort", SORTS, byName);

  const all = useMemo(() => sharedIn(Object.values(monsters), world, worlds), [monsters, world, worlds]);
  const types = useMemo(() => [...new Set(all.map((m) => m.type))].sort(), [all]);
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase();
    return all
      .filter((m) => (!threat || m.threat === threat) && (!type || m.type === type))
      .filter((m) => !words || `${m.name} ${m.description} ${m.behavior} ${m.type}`.toLowerCase().includes(words))
      .sort(sorting.compare);
  }, [all, q, threat, type, sorting.compare]);
  const noImage = shown.filter((m) => !m.image);
  const noItems = shown.filter((m) => !m.carries && m.description.trim());
  const homeless = shown.filter((m) => !m.homes && m.description.trim());
  const [outfit, setOutfit] = useState<{ done: number; total: number; failed: number } | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  /** Items for every creature shown that has none, each saved as it's done. */
  const giveItems = async () => {
    const { signal } = (stop.current = new AbortController());
    const list = noItems;
    let [done, failed] = [0, 0];
    setOutfit({ done, total: list.length, failed });
    await inParallel(list, AT_ONCE, async (m) => {
      try {
        const st = useStore.getState();
        const carries = await writeCarries(st.settings, m, st.worlds[m.worldIds.includes(world) ? world : m.worldIds[0]], signal);
        const now = useStore.getState().monsters[m.id];
        // An empty list says it was asked: it has nothing.
        if (!signal.aborted && now && !now.carries) st.saveMonster({ ...now, carries });
      } catch (err) {
        if (signal.aborted) return;
        console.warn(`No items for ${m.name}`, err);
        failed++;
      }
      done++;
      if (!signal.aborted) setOutfit({ done, total: list.length, failed });
    }, signal);
    setOutfit(null);
    if (failed && !signal.aborted) useStore.getState().setError(`Couldn't write items for ${failed} of ${list.length} creatures. Try again for those.`);
  };
  const [settling, setSettling] = useState<{ done: number; total: number } | null>(null);
  /** A home for every creature shown that has none. */
  const settle = async () => {
    const { signal } = (stop.current = new AbortController());
    const list = homeless;
    let [done, failed] = [0, 0];
    setSettling({ done, total: list.length });
    await inParallel(list, AT_ONCE, async (m) => {
      try {
        const st = useStore.getState();
        const home = await writeHome(st.settings, m, st.worlds[m.worldIds.includes(world) ? world : m.worldIds[0]], sharedIn(Object.values(st.monsters), world, st.worlds), signal);
        const now = useStore.getState().monsters[m.id];
        if (!signal.aborted && now && !now.homes && home.homes) st.saveMonster({ ...now, ...home });
      } catch (err) {
        if (signal.aborted) return;
        console.warn(`No home for ${m.name}`, err);
        failed++;
      }
      if (!signal.aborted) setSettling({ done: ++done, total: list.length });
    }, signal);
    setSettling(null);
    if (failed && !signal.aborted) useStore.getState().setError(`Couldn't find homes for ${failed} of ${list.length} creatures. Try again for those.`);
  };
  const drawing = !!job.abort && (!!job.current?.monsterId || job.queue.some((s) => s.monsterId));
  const preset = worlds[world]?.id;

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-white/6 px-6 py-4">
        <div>
          <h1 className="font-display text-2xl text-parchment">Characters<span className="text-muted"> · {worlds[world]?.name ?? "No world"}</span></h1>
          <p className="text-sm text-muted">Monsters and beasts the DM can bring into your worlds. In an adventure they act on their own turns, after your group.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {imagesOn && noImage.length > 0 && (
            <button className="btn-ghost" disabled={idleDraw} title={idleDraw ? "They are drawn by themselves while nothing else is going on (Settings → Pictures → Draw missing pictures while idle)" : "Draw a portrait for every creature shown that has none"} onClick={() => drawPortraits(noImage)}>
              <Paintbrush size={14} /> Draw {noImage.length} missing portrait{noImage.length === 1 ? "" : "s"}
            </button>
          )}
          {homeless.length > 0 && !settling && !outfit && (
            <button className="btn-ghost" title="Work out where every creature shown lives, so it can turn up there" onClick={() => void settle()}>
              <MapPin size={14} /> Homes for {homeless.length}
            </button>
          )}
          {noItems.length > 0 && !outfit && !settling && (
            <button className="btn-ghost" title="Make items for every creature shown that has none: hide, fangs, meat, and what it carries" onClick={() => void giveItems()}>
              <Gem size={14} /> Items for {noItems.length}
            </button>
          )}
          <button className="btn-ghost border border-ember/25 text-ember" onClick={() => setGenerating(true)}>
            <Wand2 size={14} /> Generate creatures
          </button>
          <button className="btn-primary" onClick={() => setEditing(blankMonster(preset ? [preset] : []))}>
            <Plus size={14} /> Create a creature
          </button>
        </div>
      </header>
      {tabs}

      {settling && (
        <div className="mx-6 mt-3 flex items-center gap-2 rounded-lg bg-white/4 px-3 py-2 text-sm text-parchment">
          <Loader2 size={14} className="animate-spin" />
          Finding homes: {settling.done} of {settling.total} creatures
          <button className="btn-ghost ml-auto py-0.5" onClick={() => (stop.current?.abort(), setSettling(null))}>
            <Square size={12} /> Stop
          </button>
        </div>
      )}
      {outfit && (
        <div className="mx-6 mt-3 flex items-center gap-2 rounded-lg bg-white/4 px-3 py-2 text-sm text-parchment">
          <Loader2 size={14} className="animate-spin" />
          Writing items: {outfit.done} of {outfit.total} creatures
          <button className="btn-ghost ml-auto py-0.5" onClick={() => (stop.current?.abort(), setOutfit(null))}>
            <Square size={12} /> Stop
          </button>
        </div>
      )}
      {drawing && (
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

      <div className="flex flex-wrap items-center gap-2 px-6 pt-3">
        <div className="relative w-64">
          <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
          <input className="field py-1.5 pl-7 text-sm" placeholder="Search creatures…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className={`field w-auto py-1.5 text-sm ${threat ? threatOf(threat).text : ""}`} value={threat} onChange={(e) => setThreat(e.target.value as Threat | "")}>
          <option value="">Any threat</option>
          {THREATS.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
        <select className="field w-auto py-1.5 text-sm" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Any type</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <SortControl {...sorting} />
        <span className="ml-auto text-xs text-muted">
          {shown.length === all.length ? `${all.length} creature${all.length === 1 ? "" : "s"}` : `${shown.length} of ${all.length}`}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {shown.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted">
            <Skull size={28} />
            <p>{all.length ? "No creatures match these filters." : "No creatures yet. Create one, or generate a batch for a world."}</p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
            {shown.map((m) => (
              <MonsterCard key={m.id} monster={m} worldNames={m.worldIds.map((id) => worlds[id]?.name).filter(Boolean) as string[]} onOpen={() => setEditing(m)} />
            ))}
          </div>
        )}
      </div>

      <MonsterDialog monster={editing} onClose={() => setEditing(null)} />
      <GenerateMonstersDialog open={generating} onClose={() => setGenerating(false)} defaultWorldId={preset} />
    </div>
  );
}

function MonsterCard({ monster: m, worldNames, onOpen }: { monster: Monster; worldNames: string[]; onOpen: () => void }) {
  const t = threatOf(m.threat);
  const state = usePortraitState(m.id);
  return (
    <button onClick={onOpen} className={`group flex flex-col gap-2 rounded-xl border bg-ink-950/40 p-3 text-left transition hover:bg-white/4 ${t.border}`}>
      <div className="flex w-full gap-3">
        <MonsterPortrait image={m.image} size={72} state={state} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-parchment" title={m.name}>
            {m.name || "Unnamed creature"}
          </div>
          <div className="text-xs">
            <span className={t.text}>{t.label}</span> <span className="text-muted">{m.type} · Lv {m.level}</span>
          </div>
          <div className="mt-1 flex items-center gap-3 text-xs text-muted">
            <span className="flex items-center gap-1" title="Hit points">
              <Heart size={11} className="text-rose-400/80" /> {m.hp}
            </span>
            <span className="flex items-center gap-1" title="Armor class">
              <Shield size={11} className="text-sky-300/80" /> {m.armorClass}
            </span>
          </div>
          {m.attacks.length > 0 && (
            <div className="truncate text-xs text-muted/90" title={m.attacks.map((a) => `${a.name}${a.dice ? ` (${a.dice})` : ""}`).join(", ")}>
              {m.attacks.map((a) => `${a.name}${a.dice ? ` ${a.dice}` : ""}`).join(" · ")}
            </div>
          )}
        </div>
      </div>
      {m.description && <p className="line-clamp-2 font-serif text-[13px] leading-snug text-parchment/75">{m.description}</p>}
      <div className="mt-auto flex w-full items-center gap-2 text-[11px] text-muted">
        <span className="truncate">{worldNames.length ? worldNames.join(" · ") : "Any world"}</span>
        {m.speaks && <span className="ml-auto shrink-0">{m.mind ? "Mind speech" : "Speaks"}</span>}
      </div>
    </button>
  );
}
