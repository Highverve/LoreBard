import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Coins, Link2, MapPin, Plus, ScrollText, Search, Star, Wand2 } from "lucide-react";
import type { Quest, QuestTier } from "../types";
import { useStore } from "../store";
import { QUEST_TIERS, blankQuest, groupQuests, tierInfo } from "../lib/quests";
import { questsIn } from "../lib/catalogworld";
import { useWorldShown } from "../lib/worldshown";
import { Avatar } from "./Avatar";
import { DeleteIcon } from "./form";
import { QuestDialog } from "./QuestDialog";
import { GenerateQuestsDialog } from "./GenerateQuestsDialog";
import { SortControl, useSort, type SortOption } from "./SortControl";

const tierRank = (q: Quest) => QUEST_TIERS.findIndex((t) => t.key === q.tier);
/** Each sort's natural order; the arrow flips it. Parts of a quest line stay in play order. */
const SORTS: SortOption<Quest>[] = [
  { key: "tier", label: "Tier", cmp: (a, b) => tierRank(a) - tierRank(b) },
  { key: "name", label: "A-Z", cmp: () => 0 },
  { key: "created", label: "Created", cmp: (a, b) => b.createdAt - a.createdAt },
  { key: "xp", label: "Reward", cmp: (a, b) => b.reward.xp - a.reward.xp || b.reward.coins - a.reward.coins },
  { key: "steps", label: "Length", cmp: (a, b) => b.steps.length - a.steps.length },
];
const byTitle = (a: Quest, b: Quest) => a.title.localeCompare(b.title);

/** The Quests tab: each world's quests, quest lines first (in play order), then the rest. */
export function QuestsView() {
  const quests = useStore((s) => s.quests);
  const worlds = useStore((s) => s.worlds);
  const [editing, setEditing] = useState<Quest | null>(null);
  const [generating, setGenerating] = useState(false);
  const [q, setQ] = useState("");
  const worldList = useMemo(() => Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name)), [worlds]);
  const world = useWorldShown("quests");
  const [tier, setTier] = useState<QuestTier | "">("");
  const sorting = useSort("lorebard.questSort", SORTS, byTitle);

  // Opened from elsewhere: show that quest's editor.
  const openId = useStore((s) => (s.view.kind === "quests" ? s.view.editingId : null));
  useEffect(() => {
    if (!openId) return;
    const found = useStore.getState().quests[openId];
    if (found) setEditing(found);
    useStore.getState().setView({ kind: "quests", world });
  }, [openId]);

  const all = useMemo(() => questsIn(Object.values(quests), world, worlds), [quests, world, worlds]);
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase();
    return all
      .filter((x) => (!tier || x.tier === tier))
      .filter((x) => !words || `${x.title} ${x.hook} ${x.arc ?? ""} ${x.steps.map((s) => s.goal).join(" ")}`.toLowerCase().includes(words));
  }, [all, q, tier]);
  const groups = useMemo(() => {
    const all = groupQuests(shown);
    const lines = all.filter((g) => g.arc);
    const loose = all.find((g) => !g.arc);
    // A line sorts by its best part, under the line's own name.
    const rep = (g: (typeof all)[number]) => ({ ...[...g.quests].sort(sorting.compare)[0], title: g.arc! });
    lines.sort((a, b) => sorting.compare(rep(a), rep(b)));
    return [...lines, ...(loose ? [{ quests: [...loose.quests].sort(sorting.compare) }] : [])];
  }, [shown, sorting.compare]);
  const defaultWorld = worlds[world]?.id ?? worldList[0]?.id;

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-white/6 px-6 py-4">
        <div>
          <h1 className="font-display text-2xl text-parchment">Quests<span className="text-muted"> · {worlds[world]?.name ?? "No world"}</span></h1>
          <p className="text-sm text-muted">Tasks people in your worlds can give: main quests, side quests and errands, built from the world's places, people and items.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button className="btn-ghost border border-ember/25 text-ember" disabled={!worldList.length} onClick={() => setGenerating(true)}>
            <Wand2 size={14} /> Generate quests
          </button>
          <button className="btn-primary" disabled={!defaultWorld} onClick={() => defaultWorld && setEditing(blankQuest(defaultWorld, tier || "side", worldList.find((w) => w.id === defaultWorld)?.rules))}>
            <Plus size={14} /> Create a quest
          </button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 px-6 pt-3">
        <div className="relative w-64">
          <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
          <input className="field py-1.5 pl-7 text-sm" placeholder="Search quests…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className={`field w-auto py-1.5 text-sm ${tier ? tierInfo(tier).text : ""}`} value={tier} onChange={(e) => setTier(e.target.value as QuestTier | "")}>
          <option value="">Any tier</option>
          {QUEST_TIERS.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
        <SortControl {...sorting} />
        <span className="ml-auto text-xs text-muted">{shown.length === all.length ? `${all.length} quest${all.length === 1 ? "" : "s"}` : `${shown.length} of ${all.length}`}</span>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4">
        {shown.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted">
            <ScrollText size={28} />
            <p>{all.length ? "No quests match these filters." : worldList.length ? "No quests yet. Create one, or generate some for a world." : "Make a world first: quests are built from its places and people."}</p>
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.arc ?? "_loose"}>
              {g.arc ? (
                <h2 className="group mb-2 flex items-center gap-2 text-xs uppercase tracking-wider text-muted">
                  <Link2 size={12} /> {g.arc} <span className="normal-case tracking-normal text-muted/70">· quest line, {g.quests.length} parts</span>
                  <DeleteLine arc={g.arc} worldIds={[...new Set(g.quests.map((x) => x.worldId))]} />
                </h2>
              ) : (
                groups.length > 1 && <h2 className="mb-2 text-xs uppercase tracking-wider text-muted">Other quests</h2>
              )}
              <div className={g.arc ? "flex items-stretch gap-2 overflow-x-auto pb-1" : "grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3"}>
                {g.quests.map((x, i) => (
                  <div key={x.id} className={g.arc ? "flex shrink-0 items-center gap-2" : "contents"}>
                    {g.arc && i > 0 && <ArrowRight size={14} className="shrink-0 text-muted/60" />}
                    <QuestCard quest={x} part={g.arc ? i + 1 : undefined} showWorld={world === "none"} onOpen={() => setEditing(x)} />
                  </div>
                ))}
              </div>
            </section>
          ))
        )}
      </div>

      <QuestDialog quest={editing} onClose={() => setEditing(null)} />
      <GenerateQuestsDialog open={generating} onClose={() => setGenerating(false)} defaultWorldId={defaultWorld} />
    </div>
  );
}

/** Deletes every part of a quest line (in the worlds shown), after a second click. */
function DeleteLine({ arc, worldIds }: { arc: string; worldIds: string[] }) {
  const quests = useStore((s) => s.quests);
  const parts = Object.values(quests).filter((q) => q.arc?.trim() === arc && worldIds.includes(q.worldId));
  return (
    <DeleteIcon
      className="icon-btn p-0.5 opacity-0 transition group-hover:opacity-100 normal-case"
      armedClassName="!opacity-100"
      size={12}
      title={`Delete the whole quest line (${parts.length} quests)`}
      confirmTitle={`Click again to delete all ${parts.length} quests of ${arc}`}
      onConfirm={() => {
        const { deleteQuest } = useStore.getState();
        for (const q of parts) deleteQuest(q.id);
      }}
    />
  );
}

function QuestCard({ quest: x, part, showWorld, onOpen }: { quest: Quest; part?: number; showWorld: boolean; onOpen: () => void }) {
  const t = tierInfo(x.tier);
  const worlds = useStore((s) => s.worlds);
  const quests = useStore((s) => s.quests);
  const giver = useStore((s) => (x.giverId ? s.characters[x.giverId] : undefined));
  const w = worlds[x.worldId];
  const place = w?.locations.find((l) => l.id === x.locationId);
  const after = x.requires.map((id) => quests[id]?.title).filter(Boolean) as string[];
  return (
    <button onClick={onOpen} className={`flex flex-col gap-2 rounded-xl border bg-ink-950/40 p-3 text-left transition hover:bg-white/4 ${t.border} ${part ? "w-72" : ""}`}>
      <div className="flex w-full items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2 text-xs">
            {part && <span className="text-muted">Part {part}</span>}
            <span className={t.text}>{t.label}</span>
            <span className="text-muted">
              {x.steps.filter((s) => !s.bonus).length} step{x.steps.filter((s) => !s.bonus).length === 1 ? "" : "s"}{x.steps.some((s) => s.bonus) && ` + ${x.steps.filter((s) => s.bonus).length} bonus`}
            </span>
          </div>
          <div className="truncate font-semibold text-parchment" title={x.title}>
            {x.title || "Untitled quest"}
          </div>
        </div>
        {giver && (
          <span title={`Given by ${giver.name}`}>
            <Avatar name={giver.name} color={giver.color} src={giver.avatar} size={30} />
          </span>
        )}
      </div>
      {x.hook && <p className="line-clamp-2 font-serif text-[13px] leading-snug text-parchment/75">{x.hook}</p>}
      <div className="mt-auto flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
        {giver && <span className="truncate">{giver.name}</span>}
        {place && (
          <span className="flex items-center gap-1 truncate">
            <MapPin size={10} /> {place.name}
          </span>
        )}
        <span className="flex items-center gap-1 text-yellow-200/80">
          <Coins size={10} /> {x.reward.coins}
        </span>
        <span className="flex items-center gap-1 text-amber-200/80">
          <Star size={10} /> {x.reward.xp} XP/level
        </span>
        {showWorld && w && <span className="ml-auto truncate">{w.name}</span>}
      </div>
      {after.length > 0 && <div className="truncate text-[11px] text-muted/80">After: {after.join(", ")}</div>}
    </button>
  );
}
