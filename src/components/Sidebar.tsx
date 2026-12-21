import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AudioLines, Gem, Globe2, Images, MessagesSquare, Plus, ScrollText, Search, Settings, Skull, Trash2, Users, Wand2 } from "lucide-react";
import { useStore, type View } from "../store";
import { Avatar } from "./Avatar";
import { GenerateCharacterDialog } from "./GenerateCharacterDialog";
import { activeText } from "../lib/prompt";
import { useImage } from "../lib/images";
import { blankCharacter, blankWorld } from "../lib/defaults";
import { ModelStatus } from "./ModelStatus";

type Tab = View["kind"];

type NavTab = { kind: Exclude<Tab, "library" | "ambiences"> | "quests"; label: string; icon: typeof Users; soon?: boolean };

/** Two rows of three. Quests is still to come. */
const TAB_ROWS: NavTab[][] = [
  [
    { kind: "chat", label: "Adventures", icon: MessagesSquare },
    { kind: "worlds", label: "Worlds", icon: Globe2 },
    { kind: "characters", label: "Characters", icon: Users },
  ],
  [
    { kind: "items", label: "Items", icon: Gem },
    { kind: "monsters", label: "Creatures", icon: Skull },
    { kind: "quests", label: "Quests", icon: ScrollText, soon: true },
  ],
];

const openTab = (kind: NavTab["kind"]): View | null =>
  kind === "chat" ? { kind: "chat" } : kind === "items" || kind === "monsters" ? { kind } : kind === "characters" || kind === "worlds" ? { kind, editingId: null } : null;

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
          {(view.kind === "chat" || view.kind === "library" || view.kind === "ambiences" || view.kind === "items" || view.kind === "monsters") && <ChatList />}
          {view.kind === "characters" && <CharacterList editingId={view.editingId} />}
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
          title="Ambiences"
          onClick={() => setView({ kind: "ambiences" })}
          className={`flex flex-1 items-center justify-center rounded-xl py-2 transition ${
            view.kind === "ambiences" ? "bg-white/8 text-ember" : "bg-ink-950/60 text-muted hover:bg-white/5 hover:text-parchment"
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

function ChatList() {
  const chats = useStore((s) => s.chats);
  const characters = useStore((s) => s.characters);
  const activeChatId = useStore((s) => s.activeChatId);
  const setActiveChat = useStore((s) => s.setActiveChat);
  const openNewChat = useStore((s) => s.openNewChat);
  const deleteChat = useStore((s) => s.deleteChat);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const sorted = useMemo(() => Object.values(chats).sort((a, b) => b.updatedAt - a.updatedAt), [chats]);

  return (
    <>
      <div className="px-3">
        <button className="btn-primary w-full" onClick={() => openNewChat({})}>
          <Plus size={16} /> New adventure
        </button>
      </div>

      <div className="mt-4 px-4 pb-1 text-[11px] uppercase tracking-wider text-muted">Adventures</div>
      <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
        <AnimatePresence initial={false}>
          {sorted.map((chat) => {
            const lead = characters[chat.playerCharacterId ?? chat.participants[0]?.characterId ?? ""];
            const last = chat.messages[chat.messages.length - 1];
            const active = chat.id === activeChatId;
            return (
              <motion.div
                key={chat.id}
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12, height: 0 }}
                className={`group relative flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 transition ${active ? "bg-white/7" : "hover:bg-white/4"}`}
                onClick={() => setActiveChat(chat.id)}
              >
                {active && <motion.div layoutId="chat-active" className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-ember" />}
                {lead && <Avatar name={lead.name} color={lead.color} src={lead.avatar} size={32} />}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm">{chat.title}</div>
                  <div className="truncate text-xs text-muted">{last ? activeText(last).replace(/\*/g, "") : "—"}</div>
                </div>
                <button
                  className={`icon-btn shrink-0 opacity-0 group-hover:opacity-100 ${confirmDelete === chat.id ? "!bg-blood/20 !text-blood opacity-100" : ""}`}
                  title={confirmDelete === chat.id ? "Click again to delete" : "Delete adventure"}
                  onMouseLeave={() => setConfirmDelete(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (confirmDelete === chat.id) deleteChat(chat.id);
                    else setConfirmDelete(chat.id);
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </>
  );
}

function CharacterList({ editingId }: { editingId: string | null }) {
  const characters = useStore((s) => s.characters);
  const saveCharacter = useStore((s) => s.saveCharacter);
  const setView = useStore((s) => s.setView);
  const worlds = useStore((s) => s.worlds);
  const [filter, setFilter] = useState("");
  const q = filter.trim().toLowerCase();
  const worldNames = (c: (typeof characters)[string]) => (c.homes ?? []).map((h) => worlds[h.worldId]?.name ?? "").join(" · ");
  const sorted = Object.values(characters)
    .filter((c) => !q || c.name.toLowerCase().includes(q) || worldNames(c).toLowerCase().includes(q) || c.stats.className.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
  const [generating, setGenerating] = useState(false);
  return (
    <>
      <div className="flex gap-2 px-3">
        <button
          className="btn-primary flex-1"
          onClick={() => {
            const c = blankCharacter();
            saveCharacter(c);
            setView({ kind: "characters", editingId: c.id });
          }}
        >
          <Plus size={16} /> New
        </button>
        <button className="btn-ghost flex-[1.6] whitespace-nowrap border border-ember/25 text-ember" title="Draft characters from a world's lore and places" onClick={() => setGenerating(true)}>
          <Wand2 size={15} /> Generate characters
        </button>
        <GenerateCharacterDialog open={generating} onClose={() => setGenerating(false)} />
      </div>
      {Object.keys(characters).length > 4 || q ? (
        <div className="relative mx-3 mt-3">
          <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
          <input className="field py-1.5 pl-7 text-sm" placeholder="Filter by name or world…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
      ) : null}
      <div className="mt-3 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
        {sorted.map((c) => (
          <button
            key={c.id}
            onClick={() => setView({ kind: "characters", editingId: c.id })}
            className={`relative flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${editingId === c.id ? "bg-white/7" : "hover:bg-white/4"}`}
          >
            {editingId === c.id && <motion.div layoutId="char-active" className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-ember" />}
            <Avatar name={c.name} color={c.color} src={c.avatar} size={34} />
            <div className="min-w-0">
              <div className="truncate text-sm">{c.name || "Unnamed"}</div>
              <div className="truncate text-xs text-muted">
                Lv {c.stats.level} {c.stats.className}
                {c.homes?.length ? ` · ${worldNames(c)}` : ""}
              </div>
            </div>
          </button>
        ))}
      </div>
    </>
  );
}

function WorldList({ editingId }: { editingId: string | null }) {
  const worlds = useStore((s) => s.worlds);
  const saveWorld = useStore((s) => s.saveWorld);
  const setView = useStore((s) => s.setView);
  const sorted = Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      <div className="px-3">
        <button
          className="btn-primary w-full"
          onClick={() => {
            const w = blankWorld();
            saveWorld(w);
            setView({ kind: "worlds", editingId: w.id });
          }}
        >
          <Plus size={16} /> New world
        </button>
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
                {w.locations.length} location{w.locations.length === 1 ? "" : "s"}
              </div>
            </div>
          </button>
        ))}
      </div>
    </>
  );
}

/** A world's picture, or the globe while it has none. */
function WorldIcon({ image }: { image?: string }) {
  const url = useImage(image);
  return url ? (
    <img src={url} alt="" className="size-8 shrink-0 rounded-lg object-cover ring-1 ring-white/10" />
  ) : (
    <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-arcane/15 text-arcane">
      <Globe2 size={16} />
    </div>
  );
}
