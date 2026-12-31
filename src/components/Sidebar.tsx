import { type ReactNode, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AudioLines, ChevronLeft, CloudSun, Gem, Globe2, Home, Landmark, Images, MapPin, Plus, Scale, ScrollText, Settings, Users, Wand2 } from "lucide-react";
import { useStore, type View } from "../store";
import { questsIn, sharedIn, useCatalogWorld } from "../lib/catalogworld";
import { inWorld, useCharactersWorld } from "./CharactersView";
import { useImage } from "../lib/images";
import { DEFAULTS } from "../lib/audio";
import { blankWorld } from "../lib/defaults";
import { WorldWizard } from "./WorldWizard";
import { ModelStatus } from "./ModelStatus";
import { PanelSections } from "./AdventurePanels";
import { ImportWorldButton } from "./WorldTransfer";
import { useGalleryCounts } from "./GalleryPictures";


type Tab = View["kind"];

type NavTab = { kind: Exclude<Tab, "library" | "audio">; label: string; icon: typeof Users; soon?: boolean };

/** Rows of three. */
const TAB_ROWS: NavTab[][] = [
  [
    { kind: "chat", label: "Home", icon: Home },
    { kind: "worlds", label: "Worlds", icon: Globe2 },
    { kind: "places", label: "Places", icon: MapPin },
  ],
  [
    { kind: "culture", label: "Culture", icon: Landmark },
    { kind: "climate", label: "Climate", icon: CloudSun },
    { kind: "characters", label: "Characters", icon: Users },
  ],
  [
    { kind: "items", label: "Items", icon: Gem },
    { kind: "quests", label: "Quests", icon: ScrollText },
    { kind: "rules", label: "Rules", icon: Scale },
  ],
];

const openTab = (kind: NavTab["kind"]): View | null => (kind === "characters" || kind === "worlds" ? { kind, editingId: null } : { kind });

export function Sidebar({ onOpenSettings }: { onOpenSettings: () => void }) {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const setActiveChat = useStore((s) => s.setActiveChat);
  const activeChatId = useStore((s) => s.activeChatId);
  const playing = view.kind === "chat" && !!activeChatId;

  return (
    <div className="flex shrink-0 flex-col gap-3" style={{ width: playing ? "var(--panel-left)" : 288 }}>
    <aside className="panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl">
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <div className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="" className="size-10 shrink-0" />
          <div>
            <div className="font-display text-xl tracking-wide text-ember">LoreBard</div>
            <div className="text-[11px] uppercase tracking-[0.2em] text-muted">Tales &amp; Tables</div>
          </div>
        </div>
      </div>

      {/* Out of the adventure; from the Gallery, Audio or an editor, back into it. */}
      {activeChatId && (
        <button className="mx-3 mb-2 flex items-center gap-1 self-start rounded-lg py-1 pr-2.5 pl-1 text-sm text-muted transition hover:bg-white/5 hover:text-parchment" onClick={() => setActiveChat(playing ? null : activeChatId)}>
          <ChevronLeft size={16} /> {playing ? "Leave" : "Back to adventure"}
        </button>
      )}

      {playing ? (
        <div className="flex min-h-0 flex-1 flex-col border-t border-white/5">
          <PanelSections side="left" />
        </div>
      ) : (
      <>
      <nav className="mx-3 mb-3 grid grid-cols-3 gap-0.5 rounded-xl bg-ink-950/60 p-1">
        {TAB_ROWS.flat().map((t) => {
          const active = view.kind === t.kind;
          const target = openTab(t.kind);
          return (
            <button
              key={t.kind}
              disabled={!target}
              title={t.soon ? `${t.label}: coming soon` : undefined}
              onClick={() => (t.kind === "chat" ? setActiveChat(null) : target && setView(target))}
              className={`relative flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs transition disabled:cursor-default disabled:opacity-35 ${
                active ? "text-parchment" : "text-muted enabled:hover:text-parchment"
              }`}
            >
              {active && (
                <motion.span layoutId="nav-tab" className="absolute inset-0 rounded-lg bg-white/8" transition={{ type: "spring", stiffness: 500, damping: 38 }} />
              )}
              <t.icon size={13} className="relative" />
              <span className="relative">{t.label}</span>
            </button>
          );
        })}
      </nav>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={view.kind}
          className="flex min-h-0 flex-1 flex-col"
          initial={{ opacity: 0, x: -10 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 10 }}
          transition={{ duration: 0.15 }}
        >
          {view.kind === "library" && <GalleryWorlds world={view.world ?? ""} />}
          {(view.kind === "items" || view.kind === "quests") && <CatalogWorlds kind={view.kind} />}
          {(view.kind === "culture" || view.kind === "climate" || view.kind === "places" || view.kind === "rules" || view.kind === "audio") && <OneWorld kind={view.kind} worldId={view.worldId} />}
          {view.kind === "characters" && <CharacterWorlds />}
          {view.kind === "worlds" && <WorldList editingId={view.editingId} />}
        </motion.div>
      </AnimatePresence>
      </>
      )}
    </aside>

      {/* What the language model is doing */}
      <ModelStatus />

      {/* Tools: library and settings */}
      <div className="panel flex shrink-0 gap-1.5 rounded-2xl p-1.5">
        <button
          title="Gallery"
          onClick={() => setView({ kind: "library" })}
          className={`flex flex-1 items-center justify-center rounded-xl py-2 transition ${
            view.kind === "library" ? "bg-white/8 text-ember" : "bg-ink-950/60 text-muted hover:bg-white/5 hover:text-parchment"
          }`}
        >
          <Images size={17} />
        </button>
        <button
          title="Audio"
          onClick={() => setView({ kind: "audio" })}
          className={`flex flex-1 items-center justify-center rounded-xl py-2 transition ${
            view.kind === "audio" ? "bg-white/8 text-ember" : "bg-ink-950/60 text-muted hover:bg-white/5 hover:text-parchment"
          }`}
        >
          <AudioLines size={17} />
        </button>
        <button
          title="Settings"
          onClick={onOpenSettings}
          className="flex flex-1 items-center justify-center rounded-xl bg-ink-950/60 py-2 text-muted transition hover:bg-white/5 hover:text-parchment"
        >
          <Settings size={17} />
        </button>
      </div>
    </div>
  );
}

/** The Characters page's side panel: pick a world to see who lives there. */
function CharacterWorlds() {
  const world = useCharactersWorld();
  const characters = useStore((s) => s.characters);
  const worlds = useStore((s) => s.worlds);
  const setView = useStore((s) => s.setView);
  const monsters = useStore((s) => s.monsters);
  const page = useStore((s) => (s.view.kind === "characters" ? s.view.page : undefined));
  const count = (w: string) => (page === "creatures" ? sharedIn(Object.values(monsters), w, worlds).length : Object.values(characters).filter((c) => inWorld(c, w, worlds)).length);
  const list = Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));
  const homeless = count("none");
  const pick = (w: string) => setView({ kind: "characters", editingId: null, world: w, page });
  const row = (key: string, label: string, n: number, icon: ReactNode) => (
    <button
      key={key}
      onClick={() => pick(key)}
      className={`relative flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition ${world === key ? "bg-white/7" : "hover:bg-white/4"}`}
    >
      {world === key && <motion.div layoutId="char-world" className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-ember" />}
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="text-xs text-muted tabular-nums">{n}</span>
    </button>
  );
  return (
    <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
      <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted/70">Worlds</div>
      {list.map((w) => row(w.id, w.name, count(w.id), <WorldIcon image={w.image} small />))}
      {(homeless > 0 || world === "none") && row("none", "No world", homeless, <Globe2 size={15} className="text-muted/50" />)}
    </div>
  );
}

/** The world list for Items and Quests. */
function CatalogWorlds({ kind }: { kind: "items" | "quests" }) {
  const world = useCatalogWorld(kind);
  const worlds = useStore((s) => s.worlds);
  const items = useStore((s) => s.items);
  const quests = useStore((s) => s.quests);
  const setView = useStore((s) => s.setView);
  const list = Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));
  const count = (key: string) => (kind === "items" ? sharedIn(Object.values(items), key, worlds) : questsIn(Object.values(quests), key, worlds)).length;
  const homeless = count("none");
  const pick = (w: string) => setView({ kind, world: w });
  const row = (key: string, label: string, n: number, icon: ReactNode) => (
    <button
      key={key || "all"}
      onClick={() => pick(key)}
      className={`relative flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition ${world === key ? "bg-white/7" : "hover:bg-white/4"}`}
    >
      {world === key && <motion.div layoutId="catalog-world" className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-ember" />}
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="text-xs text-muted tabular-nums">{n}</span>
    </button>
  );
  return (
    <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
      <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted/70">Worlds</div>
      {list.map((w) => row(w.id, w.name, count(w.id), <WorldIcon image={w.image} small />))}
      {(homeless > 0 || world === "none") && row("none", "No world", homeless, <Globe2 size={15} className="text-muted/50" />)}
    </div>
  );
}

/** The Gallery's worlds: everything (with the starter set, which belongs to none), or one world's pictures. */
function GalleryWorlds({ world }: { world: string }) {
  const worlds = useStore((s) => s.worlds);
  const setView = useStore((s) => s.setView);
  const counts = useGalleryCounts();
  const current = worlds[world] ? world : "";
  const row = (key: string, label: string, icon: ReactNode) => (
    <button
      key={key || "all"}
      onClick={() => setView({ kind: "library", world: key || undefined })}
      className={`relative flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition ${current === key ? "bg-white/7" : "hover:bg-white/4"}`}
    >
      {current === key && <motion.div layoutId="gallery-world" className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-ember" />}
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="text-xs text-muted tabular-nums">{counts[key] ?? 0}</span>
    </button>
  );
  return (
    <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
      <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted/70">Worlds</div>
      {row("", "All worlds", <Images size={15} className="text-muted" />)}
      {Object.values(worlds)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((w) => row(w.id, w.name, <WorldIcon image={w.image} small />))}
    </div>
  );
}

/** The Places, Culture, Climate, Rules and Audio pages' worlds: they show one at a time. */
function OneWorld({ kind, worldId }: { kind: "places" | "culture" | "climate" | "rules" | "audio"; worldId?: string }) {
  const worlds = useStore((s) => s.worlds);
  const setView = useStore((s) => s.setView);
  const list = Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));
  const defaults = kind === "audio" && (worldId === DEFAULTS || !list.length);
  const current = defaults ? DEFAULTS : worldId && worlds[worldId] ? worldId : list[0]?.id;
  return (
    <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
      <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted/70">Worlds</div>
      {kind === "audio" && (
        <button onClick={() => setView({ kind, worldId: DEFAULTS })} title="What every world without its own sounds uses" className={`relative flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition ${defaults ? "bg-white/7" : "hover:bg-white/4"}`}>
          {defaults && <motion.div layoutId="one-world" className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-ember" />}
          <Globe2 size={15} className="mx-1 text-muted" />
          <span className="min-w-0 flex-1 truncate">Defaults</span>
        </button>
      )}
      {list.length === 0 && <p className="px-2.5 text-xs text-muted">No worlds yet.</p>}
      {list.map((w) => (
        <button
          key={w.id}
          onClick={() => setView({ kind, worldId: w.id })}
          className={`relative flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition ${current === w.id ? "bg-white/7" : "hover:bg-white/4"}`}
        >
          {current === w.id && <motion.div layoutId="one-world" className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-ember" />}
          <WorldIcon image={w.image} small />
          <span className="min-w-0 flex-1 truncate">{w.name}</span>
          {kind === "places" && <span className="text-xs text-muted tabular-nums">{w.locations.length}</span>}
          {kind === "culture" && !w.calendar && <span className="text-[10px] text-muted" title="Uses the default calendar">default</span>}
          {kind === "audio" && !w.audio && <span className="text-[10px] text-muted" title="Uses the default sounds and music">default</span>}
          {kind === "rules" && !w.rules && <span className="text-[10px] text-muted" title="Uses the built-in rules: the classic six attributes and common effects">built-in</span>}
          {kind === "climate" && !w.climate && <span className="text-[10px] text-muted" title="Uses built-in climates, picked from its regions' names">built-in</span>}
        </button>
      ))}
    </div>
  );
}

function WorldList({ editingId }: { editingId: string | null }) {
  const worlds = useStore((s) => s.worlds);
  const saveWorld = useStore((s) => s.saveWorld);
  const setView = useStore((s) => s.setView);
  const sorted = Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));
  const [wizard, setWizard] = useState(false);
  return (
    <>
      <WorldWizard open={wizard} onClose={() => setWizard(false)} />
      <div className="flex gap-2 px-3">
        <button
          className="btn-primary flex-1"
          onClick={() => {
            const w = blankWorld();
            saveWorld(w);
            setView({ kind: "worlds", editingId: w.id });
          }}
        >
          <Plus size={16} /> New world
        </button>
        <button className="btn-ghost shrink-0 border border-white/8" title="Generate a whole world, step by step" onClick={() => setWizard(true)}>
          <Wand2 size={15} /> Generate
        </button>
      </div>
      <div className="mt-1.5 px-3">
        <ImportWorldButton />
      </div>
      <div className="mt-4 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
        {sorted.map((w) => (
          <button
            key={w.id}
            onClick={() => setView({ kind: "worlds", editingId: w.id })}
            className={`relative flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition ${editingId === w.id ? "bg-white/7" : "hover:bg-white/4"}`}
          >
            {editingId === w.id && <motion.div layoutId="world-active" className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-ember" />}
            <WorldIcon image={w.image} />
            <div className="min-w-0">
              <div className="truncate text-sm">{w.name || "Unnamed world"}</div>
              <div className="truncate text-xs text-muted">
                {w.locations.length} place{w.locations.length === 1 ? "" : "s"}
              </div>
            </div>
          </button>
        ))}
      </div>
    </>
  );
}

/** A world's picture, or the globe while it has none. */
function WorldIcon({ image, small = false }: { image?: string; small?: boolean }) {
  const url = useImage(image);
  const box = small ? "size-6 rounded-md" : "size-8 rounded-lg";
  return url ? (
    <img src={url} alt="" className={`${box} shrink-0 object-cover ring-1 ring-white/10`} />
  ) : (
    <div className={`${box} flex shrink-0 items-center justify-center bg-arcane/15 text-arcane`}>
      <Globe2 size={small ? 13 : 16} />
    </div>
  );
}
