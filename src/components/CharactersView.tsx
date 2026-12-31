import { useMemo, useState } from "react";
import { Plus, Search, Users, Wand2 } from "lucide-react";
import type { Character, World } from "../types";
import { useStore } from "../store";
import { blankCharacter } from "../lib/defaults";
import { Avatar } from "./Avatar";
import { Modal } from "./PortraitGrid";
import { CharacterEditor } from "./CharacterEditor";
import { useOwnView, useWorldShown } from "../lib/worldshown";
import { SubTabs } from "./SubTabs";
import { sharedIn } from "../lib/catalogworld";
import { racesOf, slotTypesOf } from "../lib/body";
import { rulesOf } from "../lib/rules";
import { MonstersView } from "./MonstersView";
import { NamesPage } from "./NamesPage";
import { RacesPage } from "./RacesPage";
import { CrowdPage } from "./CrowdPage";
import { rolesOf } from "../lib/crowdroles";
import { SlotsPage } from "./SlotsPage";
import { GenerateCharacterDialog } from "./GenerateCharacterDialog";
import { SortControl, useSort, type SortOption } from "./SortControl";

/** Each sort's natural order; the arrow flips it. */
const SORTS: SortOption<Character>[] = [
  { key: "name", label: "A-Z", cmp: () => 0 },
  { key: "level", label: "Level", cmp: (a, b) => b.stats.level - a.stats.level },
  { key: "class", label: "Class", cmp: (a, b) => a.stats.className.localeCompare(b.stats.className) },
  { key: "created", label: "Created", cmp: (a, b) => b.createdAt - a.createdAt },
];
const byName = (a: Character, b: Character) => a.name.localeCompare(b.name);

/** Characters in a world: those who live there. "none": those who live nowhere, or only in worlds since deleted. */
export function inWorld(c: Character, world: string, worlds: Record<string, World>): boolean {
  if (world === "none") return !c.homes?.some((h) => worlds[h.worldId]);
  return !!c.homes?.some((h) => h.worldId === world);
}

/** One world's characters as cards; the world is picked in the side panel. The editor opens in a modal. */
export function CharactersView() {
  const characters = useStore((s) => s.characters);
  const worlds = useStore((s) => s.worlds);
  const view = useOwnView("characters");
  const setView = useStore((s) => s.setView);
  const saveCharacter = useStore((s) => s.saveCharacter);
  const world = useWorldShown("characters");
  const editingId = view.editingId ?? null;
  const [q, setQ] = useState("");
  const [generating, setGenerating] = useState(false);
  const page = view.page || "people";
  const sorting = useSort("lorebard.characterSort", SORTS, byName);

  const all = useMemo(() => Object.values(characters).filter((c) => inWorld(c, world, worlds)), [characters, world, worlds]);
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase();
    return all
      .filter((c) => !words || `${c.name} ${c.stats.className} ${c.tags.join(" ")} ${c.description}`.toLowerCase().includes(words))
      .sort(sorting.compare);
  }, [all, q, sorting.compare]);
  const open = (id: string | null) => setView({ kind: "characters", editingId: id, world, page });
  const here = worlds[world];
  const worldName = here?.name ?? "No world";
  const monsters = useStore((s) => s.monsters);
  const creatures = useMemo(() => sharedIn(Object.values(monsters), world, worlds).length, [monsters, world, worlds]);

  const tabs = (
    <SubTabs
      value={page}
      onPick={(p) => setView({ kind: "characters", editingId: null, world, page: p })}
      tabs={[
        { key: "people", label: "People", count: all.length },
        { key: "creatures", label: "Creatures", count: creatures },
        { key: "races", label: "Races", count: here && racesOf(rulesOf(here)).length },
        { key: "slots", label: "Slots", count: here && slotTypesOf(rulesOf(here)).length },
        { key: "crowd", label: "Crowd", count: here && rolesOf(rulesOf(here)).length },
        { key: "names", label: "Names", count: here && (here.names?.length ?? 0) },
      ]}
    />
  );
  if (page === "creatures") return <MonstersView world={world} tabs={tabs} />;

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-white/6 px-6 py-4">
        <div>
          <h1 className="font-display text-2xl text-parchment">Characters<span className="text-muted"> · {worldName}</span></h1>
          <p className="text-sm text-muted">The people of your worlds: companions, quest givers, and the ones you play. Pick a world on the left to see who lives there.</p>
        </div>
        {page === "people" && <div className="flex shrink-0 items-center gap-2">
          <button className="btn-ghost border border-ember/25 text-ember" title="Draft characters from a world's lore and places" onClick={() => setGenerating(true)}>
            <Wand2 size={14} /> Generate characters
          </button>
          <button
            className="btn-primary"
            onClick={() => {
              const c = blankCharacter();
              // Created while looking at a world: they live there.
              if (world !== "none") c.homes = [{ worldId: world, locationIds: [] }];
              saveCharacter(c);
              open(c.id);
            }}
          >
            <Plus size={14} /> New character
          </button>
        </div>}
      </header>
      <GenerateCharacterDialog open={generating} onClose={() => setGenerating(false)} defaultWorldId={worlds[world]?.id} />

      {tabs}

      {page !== "people" && (
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {worlds[world] ? (
            <div key={world} className="mx-auto max-w-4xl space-y-4">
              {page === "races" ? <RacesPage world={worlds[world]} /> : page === "slots" ? <SlotsPage world={worlds[world]} /> : page === "crowd" ? <CrowdPage world={worlds[world]} /> : <NamesPage world={worlds[world]} />}
            </div>
          ) : (
            <p className="flex h-full items-center justify-center text-center text-sm text-muted">
              {Object.keys(worlds).length ? `${page === "races" ? "Races" : page === "slots" ? "Slots" : page === "crowd" ? "Crowd roles" : "Names"} belong to a world. Pick one on the left.` : "Create a world first, in the Worlds tab."}
            </p>
          )}
        </div>
      )}

      {page === "people" && <div className="flex flex-wrap items-center gap-2 px-6 pt-3">
        <div className="relative w-64">
          <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
          <input className="field py-1.5 pl-7 text-sm" placeholder="Search characters…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <SortControl {...sorting} />
        <span className="ml-auto text-xs text-muted">
          {shown.length === all.length ? `${all.length} character${all.length === 1 ? "" : "s"}` : `${shown.length} of ${all.length}`}
        </span>
      </div>}

      {page === "people" && <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {shown.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted">
            <Users size={28} />
            <p>{all.length ? "No characters match." : world === "none" ? "Everyone has a world." : "Nobody lives here yet. Create someone, or generate a few."}</p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
            {shown.map((c) => (
              <CharacterCard key={c.id} character={c} worldNames={(c.homes ?? []).map((h) => worlds[h.worldId]?.name).filter(Boolean) as string[]} onOpen={() => open(c.id)} />
            ))}
          </div>
        )}
      </div>}

      <Modal open={!!editingId && !!characters[editingId]} onClose={() => open(null)} width="max-w-5xl" height="h-[min(900px,100%)]">
        {editingId && <CharacterEditor characterId={editingId} onClose={() => open(null)} />}
      </Modal>
    </div>
  );
}

function CharacterCard({ character: c, worldNames, onOpen }: { character: Character; worldNames: string[]; onOpen: () => void }) {
  return (
    <button onClick={onOpen} className="group flex flex-col gap-2 rounded-xl border border-white/6 bg-ink-950/40 p-3 text-left transition hover:bg-white/4">
      <div className="flex w-full gap-3">
        <Avatar name={c.name} color={c.color} src={c.avatar} size={72} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold" style={{ color: c.color }} title={c.name}>
            {c.name || "Unnamed"}
          </div>
          <div className="text-xs text-muted">
            Lv {c.stats.level} {c.stats.className}
          </div>
          {c.tags.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {c.tags.slice(0, 4).map((t) => (
                <span key={t} className="rounded-full bg-white/5 px-1.5 py-0.5 text-[10px] text-muted">
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      {c.description && <p className="line-clamp-2 font-serif text-[13px] leading-snug text-parchment/75">{c.description}</p>}
      <div className="mt-auto truncate text-[11px] text-muted">{worldNames.length ? worldNames.join(" · ") : "No world"}</div>
    </button>
  );
}
