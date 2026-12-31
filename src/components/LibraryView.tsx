import { useEffect, useMemo, useState } from "react";
import { Loader2, RefreshCw, Search, Sparkles, Square, Trash2, Upload, Wand2 } from "lucide-react";
import { LibraryEntryDialog, type EntryDialogMode } from "./LibraryEntryDialog";
import { ConfirmButton } from "./form";
import { useStore } from "../store";
import { useWorldShown } from "../lib/worldshown";
import { TabCount } from "./SubTabs";
import type { LibraryEntry, LibraryKind } from "../types";
import { listCheckpoints } from "../lib/comfy";
import { runBatch, usePaintQueue as useJob, type Spec } from "../lib/paintQueue";
import { framePortrait } from "../lib/imagegen";
import { STYLE_OF } from "../lib/gallery";
import { styleFor } from "../lib/styles";
import { duration, usePictureEstimate } from "../lib/pace";
import { isStarter, starterIcons, starterPortraits, starterPrompt } from "../lib/library";
import { PictureGrid, useGallery, type PaintedPicture } from "./GalleryPictures";
import { GalleryViewer } from "./GalleryViewer";
import { pictureInUse } from "../store";
import { SortControl, useSort, type SortOption } from "./SortControl";

const byLabel = (a: PaintedPicture, b: PaintedPicture) => a.label.localeCompare(b.label);
/** The name of the first world a picture belongs to; those of no world go last. */
const worldOf = (p: PaintedPicture) => useStore.getState().worlds[p.worldIds[0] ?? ""]?.name ?? "\uffff";
const NAME: SortOption<PaintedPicture> = { key: "name", label: "A-Z", cmp: byLabel };
const RECENT: SortOption<PaintedPicture> = { key: "recent", label: "Recent", cmp: (a, b) => b.createdAt - a.createdAt };
const WORLD: SortOption<PaintedPicture> = { key: "world", label: "World", cmp: (a, b) => worldOf(a).localeCompare(worldOf(b)) };
const from = (a: PaintedPicture, b: PaintedPicture) => a.from.localeCompare(b.from);
const SORTS = [NAME, RECENT, { key: "type", label: "Type", cmp: from }, WORLD];
/** Scenes read as a history, newest first unless asked otherwise. */
const SCENE_SORTS = [RECENT, NAME, { key: "adventure", label: "Adventure", cmp: from }, WORLD];

/** Whether every word searched for is somewhere in a picture's name, type, world, tags or description. */
function matches(p: PaintedPicture, words: string[]): boolean {
  if (!words.length) return true;
  const text = [p.label, p.from, p.entry?.label, p.entry?.words, ...(p.entry?.tags ?? [])].join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}

/** What to draw for an entry's name. A character's portrait is named "Mira: a tall woman…", framed as it was the first time. */
const promptOf = (entry: LibraryEntry) => {
  const looks = entry.kind === "portrait" && /^[^:]{1,80}:\s*(\S[\s\S]*)$/.exec(entry.label)?.[1];
  return starterPrompt(entry) ?? (looks ? framePortrait(looks) : entry.label);
};

/** A repaint of an entry, from its original prompt where known. */
const repaintSpec = (entry: LibraryEntry): Spec => ({
  kind: entry.kind,
  tags: entry.tags,
  label: entry.label,
  prompt: promptOf(entry),
  words: entry.words,
  worldId: entry.worldId,
  replaces: entry.id,
});

const TABS: { key: LibraryKind; label: string; empty: string }[] = [
  { key: "portrait", label: "Portraits", empty: "No portraits here yet. Upload or create one, or draw a character's in the Characters tab." },
  { key: "icon", label: "Items", empty: "No item icons here yet. Upload or create one, or draw them in the Items tab." },
  { key: "creature", label: "Creatures", empty: "No creature pictures here yet. Upload or create one, or draw them on the Creatures page of the Characters tab." },
  { key: "location", label: "Places", empty: "No places painted here yet. Upload or create one, paint one in the Places tab, or a place gets painted when the group arrives." },
  { key: "scene", label: "Scenes", empty: 'No scenes here yet. Upload or create one, or use "Picture this moment" on a message in an adventure.' },
];

export function LibraryView() {
  const library = useStore((s) => s.library);
  const settings = useStore((s) => s.settings);
  const job = useJob();
  // Time left: the picture being made and the ones waiting, icons and portraits timed apart.
  const leftSecs = usePictureEstimate(
    [job.current, ...job.queue].filter((s): s is Spec => !!s).map((s) => [s.kind === "icon" ? "pictureItem" : "pictureCreature", 1]),
  );
  const [tab, setTab] = useState<LibraryKind>("portrait");
  // Picked in the sidebar's world list. The starter set belongs to no world, so it's under "All worlds" only.
  const world = useWorldShown("library");
  const worldName = useStore((s) => s.worlds[world]?.name);
  const all = useGallery();
  const mine = (k: LibraryKind) => (world ? all[k].filter((p) => p.worldIds.includes(world)) : all[k]);
  const pictures = mine(tab);
  // The search stays while switching tabs, whose counts show what it finds.
  const [q, setQ] = useState("");
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const sorting = useSort("lorebard.gallerySort", SORTS, byLabel);
  const sceneSorting = useSort("lorebard.gallerySceneSort", SCENE_SORTS, byLabel);
  const sorter = tab === "scene" ? sceneSorting : sorting;
  const shown = pictures.filter((p) => matches(p, words)).sort(sorter.compare);
  // Looked up among all of them, so moving a picture to another world doesn't close it.
  const [viewing, setViewing] = useState<string | null>(null);
  const viewed = viewing ? all[tab].find((p) => p.key === viewing) : undefined;
  // A repaint done while it's open: go on to the new picture.
  const [seen, setSeen] = useState(job.repainted);
  if (job.repainted !== seen) {
    setSeen(job.repainted);
    if (job.repainted && viewing === `entry:${job.repainted.from}`) setViewing(`entry:${job.repainted.to}`);
  }
  const [comfy, setComfy] = useState<"checking" | "ok" | "down">("checking");
  const [dialog, setDialog] = useState<EntryDialogMode | null>(null);

  useEffect(() => {
    listCheckpoints(settings.images.url).then(
      () => setComfy("ok"),
      () => setComfy("down"),
    );
  }, [settings.images.url, job.abort]);

  const entries = useMemo(() => Object.values(library).sort((a, b) => a.label.localeCompare(b.label)), [library]);
  // Those kept in the Gallery itself, rather than on an item, creature or place.
  const kept = pictures.flatMap((p) => (p.entry ? [p.entry] : []));
  // Icons drawn for a catalog item (named and tagged after it) that no item, gear or chat shows any more:
  // older redraws and icons of deleted items. Starters and icons made here are kept; items borrow them by name.
  const items = useStore((s) => s.items);
  const characters = useStore((s) => s.characters);
  const chats = useStore((s) => s.chats);
  const shelf = useStore((s) => s.shelf);
  const monsters = useStore((s) => s.monsters);
  const worlds = useStore((s) => s.worlds);
  const unusedIcons = useMemo(() => {
    const others = { library: {}, worlds, items, characters, chats, shelf, monsters };
    if (tab !== "icon") return [];
    return kept.filter((e) => !isStarter(e) && e.tags.length === 1 && e.tags[0] === e.label.toLowerCase() && !pictureInUse(e.image, others));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, tab, world, worlds, items, characters, chats, shelf, monsters]);
  const have = new Set(entries.map((e) => `${e.kind}:${e.label}`));
  const missing: Spec[] = [
    ...starterPortraits().map((s) => ({ ...s, kind: "portrait" as const })),
    ...starterIcons().map((s) => ({ ...s, kind: "icon" as const })),
  ].filter((s) => !have.has(`${s.kind}:${s.label}`));
  const running = !!job.abort;
  const starters = !world && (tab === "portrait" || tab === "icon");
  // Drawn pictures made in another style than the current one (uploads have no style and are left alone).
  // Starter portraits from before faces had their own hair, skin and expression ("adult human man, guard").
  const oldStarters = tab !== "portrait" ? [] : kept.filter((e) => OLD_STARTER.test(e.label));
  // Not those a character wears: they would keep the old one, and it would drop out of the Gallery.
  const older = pictures.flatMap((p) => (p.entry && !p.links.length ? [p.entry] : [])).filter((e) => e.style !== styleFor(settings, e.worldId ? worlds[e.worldId] : undefined, STYLE_OF[e.kind]).style && (e.style !== undefined || isStarter(e)));
  const waiting = new Set([job.current?.replaces, ...job.queue.map((s) => s.replaces)].filter(Boolean) as string[]);
  const stateOf = ({ entry }: PaintedPicture) => (!entry ? null : job.current?.replaces === entry.id ? "painting" : waiting.has(entry.id) ? "queued" : null);
  // A portrait a character wears stays in the Gallery, in case they looked better before.
  const repaint = (p: PaintedPicture) => p.entry && runBatch([{ ...repaintSpec(p.entry), keepOld: p.links.length > 0 }]);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-white/6 px-6 py-4">
        <div>
          <h1 className="font-display text-2xl text-parchment">{worldName ? `Gallery: ${worldName}` : "Gallery"}</h1>
          <p className="text-sm text-muted">
            Portraits for faces (the DM picks the closest match for each new one), item icons, creatures, and every place and scene painted in your worlds and adventures.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {tab === "icon" && unusedIcons.length > 0 && !running && (
            <span title="Delete old item icons that no item, inventory or adventure uses (earlier redraws, deleted items). Starter icons and ones you made here stay.">
            <ConfirmButton
              confirmLabel={`Click again to delete ${unusedIcons.length}`}
              onConfirm={() => unusedIcons.forEach((e) => useStore.getState().deleteLibraryEntry(e.id))}
            >
              <Trash2 size={14} /> Delete {unusedIcons.length} unused
            </ConfirmButton>
            </span>
          )}
          <button className="btn-ghost" onClick={() => setDialog({ kind: "upload", tab, world })}>
            <Upload size={14} /> Upload
          </button>
          <button className="btn-ghost" disabled={comfy !== "ok"} onClick={() => setDialog({ kind: "create", tab, world })}>
            <Wand2 size={14} /> Create
          </button>
          {starters && oldStarters.length > 0 && !running && (
            <ConfirmButton
              confirmLabel={`Click again to delete all ${oldStarters.length}`}
              onConfirm={() => oldStarters.forEach((e) => useStore.getState().deleteLibraryEntry(e.id))}
            >
              <Trash2 size={14} /> Remove the {oldStarters.length} old starter portraits
            </ConfirmButton>
          )}
          {older.length > 0 && (
            <button
              className="btn-ghost"
              disabled={comfy !== "ok"}
              title="Repaint the pictures on this tab that were made in a different style than the current one"
              onClick={() => runBatch(older.filter((e) => !waiting.has(e.id)).map(repaintSpec))}
            >
              <RefreshCw size={14} /> Repaint {older.length} in the current style
            </button>
          )}
          {running ? (
            <button className="btn-ghost" onClick={() => job.abort?.abort()}>
              <Square size={14} /> Stop
            </button>
          ) : starters && (
            <button className="btn-primary" disabled={!missing.length || comfy !== "ok" || settings.images.idleDraw} title={settings.images.idleDraw ? "Not while missing pictures are drawn by themselves (Settings → Pictures → Draw missing pictures while idle). That draws your worlds' pictures, not this starter set." : undefined} onClick={() => runBatch(missing)}>
              <Sparkles size={14} /> {have.size ? `Make the ${missing.length} missing` : `Make the starter set (${missing.length})`}
            </button>
          )}
        </div>
      </header>

      <div className="space-y-2 px-6 pt-3">
        {comfy === "down" && (
          <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">
            ComfyUI isn't answering at {settings.images.url}. Start it with launch.bat, or check the address in Settings.
          </p>
        )}
        {(running || job.error) && (
          <div className="rounded-lg bg-white/4 px-3 py-2 text-sm">
            {running && (
              <>
                <div className="flex items-center gap-2 text-parchment">
                  <Loader2 size={14} className="animate-spin" />
                  {job.done + 1} of {job.total}: {job.current?.label}
                  <span className="ml-auto text-muted">{duration(leftSecs)} left</span>
                </div>
                <div className="mt-2 h-1 overflow-hidden rounded bg-white/8">
                  <div className="h-full bg-ember transition-all" style={{ width: `${(job.done / job.total) * 100}%` }} />
                </div>
              </>
            )}
            {job.error && (
              <p className="mt-1 text-red-300">
                {job.failed} failed. Last error: {job.error}
              </p>
            )}
            {running && settings.images.swapChatModel && (
              <p className="mt-1 text-xs text-muted">The chat model is unloaded while this runs; adventures wait until it's back.</p>
            )}
          </div>
        )}
      </div>

      <nav className="mx-6 mt-3 flex w-fit gap-1 rounded-xl bg-ink-950/60 p-1 text-sm">
        {TABS.map(({ key: k, label }) => (
          <button
            key={k}
            onClick={() => (setTab(k), setViewing(null))}
            className={`rounded-lg px-3 py-1 ${tab === k ? "bg-white/8 text-parchment" : "text-muted hover:text-parchment"}`}
          >
            {label}
            <TabCount n={mine(k).filter((p) => matches(p, words)).length} open={tab === k} />
          </button>
        ))}
      </nav>

      <div className="flex flex-wrap items-center gap-2 px-6 pt-3">
        <div className="relative w-64">
          <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
          <input className="field py-1.5 pl-7 text-sm" placeholder="Search names, types, tags…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <SortControl {...sorter} />
        <span className="ml-auto text-xs text-muted">
          {shown.length === pictures.length ? `${pictures.length} picture${pictures.length === 1 ? "" : "s"}` : `${shown.length} of ${pictures.length}`}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <PictureGrid pictures={shown} square={tab !== "location" && tab !== "scene"} empty={pictures.length ? "No pictures match." : TABS.find((t) => t.key === tab)!.empty} stateOf={stateOf} onPick={(p) => setViewing(p.key)} />
      </div>
      <GalleryViewer picture={viewed} state={viewed ? stateOf(viewed) : null} error={job.error} onClose={() => setViewing(null)} onRepaint={comfy === "ok" ? repaint : undefined} />
      <LibraryEntryDialog mode={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}

/** Labels of the first starter set, which had no hair, skin or expression of their own. */
const OLD_STARTER = /^(young|adult|old) (human|elf|dwarf|halfling|orc) (man|woman), [a-z ]+$/;
