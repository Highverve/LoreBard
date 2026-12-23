import { useEffect, useMemo, type ReactNode, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AudioLines, ChevronRight, CloudSun, Gem, GitFork, Globe2, Landmark, Images, MapPin, MessagesSquare, Plus, Scale, ScrollText, Settings, Skull, Users, Wand2 } from "lucide-react";
import { DeleteIcon } from "./form";
import { allHeads, useStore, type View } from "../store";
import { Avatar } from "./Avatar";
import { inWorld } from "./CharactersView";
import { useImage } from "../lib/images";
import { DEFAULTS } from "../lib/audio";
import { blankWorld } from "../lib/defaults";
import { WorldWizard } from "./WorldWizard";
import { GenerateStartDialog } from "./GenerateStartDialog";
import { ModelStatus } from "./ModelStatus";
import type { ChatHead } from "../lib/chatinfo";
import { ImportWorldButton } from "./WorldTransfer";
import { useGalleryCounts } from "./GalleryPictures";


type Tab = View["kind"];

type NavTab = { kind: Exclude<Tab, "library" | "audio">; label: string; icon: typeof Users; soon?: boolean };

/** Rows of three. */
const TAB_ROWS: NavTab[][] = [
  [
    { kind: "chat", label: "Adventures", icon: MessagesSquare },
    { kind: "worlds", label: "Worlds", icon: Globe2 },
    { kind: "places", label: "Places", icon: MapPin },
  ],
  [
    { kind: "culture", label: "Culture", icon: Landmark },
    { kind: "climate", label: "Climate", icon: CloudSun },
    { kind: "characters", label: "Characters", icon: Users },
  ],
  [
    { kind: "monsters", label: "Creatures", icon: Skull },
    { kind: "items", label: "Items", icon: Gem },
    { kind: "quests", label: "Quests", icon: ScrollText },
  ],
  [
    { kind: "rules", label: "Rules", icon: Scale },
  ],
];

const openTab = (kind: NavTab["kind"]): View | null => (kind === "characters" || kind === "worlds" ? { kind, editingId: null } : { kind });

export function Sidebar({ onOpenSettings }: { onOpenSettings: () => void }) {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);

  return (
    <div className="flex w-72 shrink-0 flex-col gap-3">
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

      <nav className="mx-3 mb-3 grid grid-cols-3 gap-0.5 rounded-xl bg-ink-950/60 p-1">
        {TAB_ROWS.flat().map((t) => {
          const active = view.kind === t.kind;
          const target = openTab(t.kind);
          return (
            <button
              key={t.kind}
              disabled={!target}
              title={t.soon ? `${t.label}: coming soon` : undefined}
              onClick={() => target && setView(target)}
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
          {view.kind === "chat" && <ChatList />}
          {view.kind === "library" && <GalleryWorlds world={view.world ?? ""} />}
          {(view.kind === "items" || view.kind === "monsters" || view.kind === "quests") && <CatalogWorlds kind={view.kind} world={view.world ?? ""} />}
          {(view.kind === "culture" || view.kind === "climate" || view.kind === "places" || view.kind === "rules" || view.kind === "audio") && <OneWorld kind={view.kind} worldId={view.worldId} />}
          {view.kind === "characters" && <CharacterWorlds world={view.world} />}
          {view.kind === "worlds" && <WorldList editingId={view.editingId} />}
        </motion.div>
      </AnimatePresence>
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

const FORKS_OPEN = "lorebard.forksOpen";

/** Which adventures show their forks (all start closed). Kept between visits. */
function useOpenForks() {
  const [open, setOpen] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(FORKS_OPEN) ?? "[]") as string[]);
    } catch {
      return new Set();
    }
  });
  useEffect(() => localStorage.setItem(FORKS_OPEN, JSON.stringify([...open])), [open]);
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  return { open, toggle };
}

function ChatList() {
  const loaded = useStore((s) => s.chats);
  const shelf = useStore((s) => s.shelf);
  const openNewChat = useStore((s) => s.openNewChat);
  const forks = useOpenForks();

  // Forks sit under the adventure they came from. One played recently brings its whole family up the list.
  const { roots, under } = useMemo(() => {
    const under = new Map<string, ChatHead[]>();
    const roots: ChatHead[] = [];
    for (const c of allHeads({ chats: loaded, shelf })) {
      if (c.forkOf && (loaded[c.forkOf] ?? shelf[c.forkOf])) under.set(c.forkOf, [...(under.get(c.forkOf) ?? []), c]);
      else roots.push(c);
    }
    const latest = (c: ChatHead): number => Math.max(c.updatedAt, ...(under.get(c.id) ?? []).map(latest));
    const sort = (l: ChatHead[]) => l.sort((a, b) => latest(b) - latest(a));
    under.forEach(sort);
    return { roots: sort(roots), under };
  }, [loaded, shelf]);
  const [generateStart, setGenerateStart] = useState(false);

  return (
    <>
      <div className="flex gap-1.5 px-3">
        <button className="btn-primary min-w-0 flex-1 whitespace-nowrap px-2.5 text-sm" onClick={() => openNewChat({})}>
          <Plus size={15} /> New adventure
        </button>
        <button className="btn-ghost shrink-0 whitespace-nowrap px-2.5 text-sm" title="Generate start: answer a few questions, and your character and the opening are made for you" onClick={() => setGenerateStart(true)}>
          <Wand2 size={14} /> Generate start
        </button>
      </div>
      <GenerateStartDialog open={generateStart} onClose={() => setGenerateStart(false)} />

      <div className="mt-4 px-4 pb-1 text-[11px] uppercase tracking-wider text-muted">Adventures</div>
      <div className="flex-1 overflow-y-auto px-2 pb-3">
        <ChatRows list={roots} under={under} open={forks.open} toggle={forks.toggle} />
      </div>
    </>
  );
}

/** Adventures, each with its forks folded beneath it. */
function ChatRows({ list, under, open, toggle }: { list: ChatHead[]; under: Map<string, ChatHead[]>; open: Set<string>; toggle: (id: string) => void }) {
  const characters = useStore((s) => s.characters);
  const activeChatId = useStore((s) => s.activeChatId);
  const setActiveChat = useStore((s) => s.setActiveChat);
  const deleteChat = useStore((s) => s.deleteChat);
  const holds = (c: ChatHead, id: string | null): boolean => (under.get(c.id) ?? []).some((f) => f.id === id || holds(f, id));
  return (
    <div className="space-y-0.5">
      <AnimatePresence initial={false}>
        {list.map((chat) => {
          const lead = characters[chat.leadId ?? ""];
          const active = chat.id === activeChatId;
          const forks = under.get(chat.id) ?? [];
          const shown = open.has(chat.id);
          // The open adventure is one of the forks folded away here.
          const inside = !shown && holds(chat, activeChatId);
          return (
            <motion.div key={chat.id} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12, height: 0 }}>
              <div
                className={`group relative flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 transition ${active ? "bg-white/7" : "hover:bg-white/4"}`}
                onClick={() => setActiveChat(chat.id)}
              >
                {active && <motion.div layoutId="chat-active" className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-ember" />}
                {lead && <Avatar name={lead.name} color={lead.color} src={lead.avatar} size={chat.forkOf ? 26 : 32} />}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm" title={chat.title}>{chat.title}</div>
                  <div className="truncate text-xs text-muted">{chat.last ?? "—"}</div>
                </div>
                <DeleteIcon
                  className="icon-btn shrink-0 opacity-0 group-hover:opacity-100"
                  armedClassName="opacity-100"
                  title={forks.length ? "Delete adventure (its forks stay)" : "Delete adventure"}
                  onConfirm={() => deleteChat(chat.id)}
                />
                {forks.length > 0 && (
                  <button
                    className={`flex h-7 shrink-0 items-center gap-0.5 rounded-lg px-1.5 text-xs tabular-nums transition hover:bg-white/8 hover:text-parchment ${inside ? "text-ember" : "text-muted"}`}
                    title={`${shown ? "Hide" : "Show"} its ${forks.length} fork${forks.length === 1 ? "" : "s"}${inside ? " (you're playing one)" : ""}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggle(chat.id);
                    }}
                  >
                    <GitFork size={12} /> {forks.length}
                    <ChevronRight size={13} className={`transition ${shown ? "rotate-90" : ""}`} />
                  </button>
                )}
              </div>
              <AnimatePresence initial={false}>
                {forks.length > 0 && shown && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                    <div className="mt-0.5 ml-4 border-l border-white/8 pl-1.5">
                      <ChatRows list={forks} under={under} open={open} toggle={toggle} />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

/** The Characters page's side panel: pick a world to see only who lives there. */
function CharacterWorlds({ world }: { world?: string | null }) {
  const characters = useStore((s) => s.characters);
  const worlds = useStore((s) => s.worlds);
  const setView = useStore((s) => s.setView);
  const all = Object.values(characters);
  const count = (w: string | null) => all.filter((c) => inWorld(c, w)).length;
  const list = Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));
  const homeless = count("none");
  const pick = (w: string | null) => setView({ kind: "characters", editingId: null, world: w });
  const row = (key: string | null, label: string, n: number, icon: ReactNode) => (
    <button
      key={key ?? "all"}
      onClick={() => pick(key)}
      className={`relative flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition ${(world ?? null) === key ? "bg-white/7" : "hover:bg-white/4"}`}
    >
      {(world ?? null) === key && <motion.div layoutId="char-world" className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-ember" />}
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="text-xs text-muted tabular-nums">{n}</span>
    </button>
  );
  return (
    <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
      <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted/70">Worlds</div>
      {row(null, "All characters", all.length, <Users size={15} className="text-muted" />)}
      {list.map((w) => row(w.id, w.name, count(w.id), <WorldIcon image={w.image} small />))}
      {homeless > 0 && row("none", "No world", homeless, <Globe2 size={15} className="text-muted/50" />)}
    </div>
  );
}

/** The world list for Items, Creatures and Quests: all, those for any world, or one world's. */
function CatalogWorlds({ kind, world }: { kind: "items" | "monsters" | "quests"; world: string }) {
  const worlds = useStore((s) => s.worlds);
  const items = useStore((s) => s.items);
  const monsters = useStore((s) => s.monsters);
  const quests = useStore((s) => s.quests);
  const setView = useStore((s) => s.setView);
  const list = Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));
  // Items and creatures for any world count toward every world, as the list shows them there.
  const shared: { worldIds: string[] }[] = kind === "items" ? Object.values(items) : kind === "monsters" ? Object.values(monsters) : [];
  const all = kind === "quests" ? Object.values(quests).length : shared.length;
  const count = (key: string) =>
    kind === "quests"
      ? Object.values(quests).filter((q) => q.worldId === key).length
      : key === "any"
        ? shared.filter((x) => x.worldIds.length === 0).length
        : shared.filter((x) => x.worldIds.length === 0 || x.worldIds.includes(key)).length;
  const noun = kind === "items" ? "items" : kind === "monsters" ? "creatures" : "quests";
  const pick = (w: string) => setView({ kind, world: w || undefined });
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
      {row("", `All ${noun}`, all, <Globe2 size={15} className="text-muted" />)}
      {kind !== "quests" && row("any", "For any world", count("any"), <Globe2 size={15} className="text-muted/50" />)}
      {list.map((w) => row(w.id, w.name, count(w.id), <WorldIcon image={w.image} small />))}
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
