import { useMemo, type ReactNode, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AudioLines, CloudSun, Gem, Globe2, Landmark, Images, MessagesSquare, Plus, ScrollText, Settings, Skull, Users, Wand2 } from "lucide-react";
import { DeleteIcon } from "./form";
import { useStore, type View } from "../store";
import { Avatar } from "./Avatar";
import { inWorld } from "./CharactersView";
import { activeText } from "../lib/prompt";
import { useImage } from "../lib/images";
import { blankWorld } from "../lib/defaults";
import { WorldWizard } from "./WorldWizard";
import { GenerateStartDialog } from "./GenerateStartDialog";
import { ModelStatus } from "./ModelStatus";import { ImportWorldButton } from "./WorldTransfer";


type Tab = View["kind"];

type NavTab = { kind: Exclude<Tab, "library" | "ambiences">; label: string; icon: typeof Users; soon?: boolean };

/** Rows of three. */
const TAB_ROWS: NavTab[][] = [
  [
    { kind: "chat", label: "Adventures", icon: MessagesSquare },
    { kind: "worlds", label: "Worlds", icon: Globe2 },
    { kind: "characters", label: "Characters", icon: Users },
  ],
  [
    { kind: "items", label: "Items", icon: Gem },
    { kind: "monsters", label: "Creatures", icon: Skull },
    { kind: "quests", label: "Quests", icon: ScrollText },
  ],
  [
    { kind: "culture", label: "Culture", icon: Landmark },
    { kind: "climate", label: "Climate", icon: CloudSun, soon: true },
  ],
];

const openTab = (kind: NavTab["kind"]): View | null =>
  kind === "chat" ? { kind: "chat" } : kind === "items" || kind === "monsters" || kind === "quests" || kind === "culture" ? { kind } : kind === "characters" || kind === "worlds" ? { kind, editingId: null } : null;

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
          {(view.kind === "chat" || view.kind === "library" || view.kind === "ambiences" || view.kind === "climate") && <ChatList />}
          {(view.kind === "items" || view.kind === "monsters" || view.kind === "quests") && <CatalogWorlds kind={view.kind} world={view.world ?? ""} />}
          {view.kind === "culture" && <CultureWorlds worldId={view.worldId} />}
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

  const sorted = useMemo(() => Object.values(chats).sort((a, b) => b.updatedAt - a.updatedAt), [chats]);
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
                <DeleteIcon
                  className="icon-btn shrink-0 opacity-0 group-hover:opacity-100"
                  armedClassName="opacity-100"
                  title="Delete adventure"
                  onConfirm={() => deleteChat(chat.id)}
                />
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </>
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

/** The Culture tab's worlds: pick one to see how it lives. */
function CultureWorlds({ worldId }: { worldId?: string }) {
  const worlds = useStore((s) => s.worlds);
  const setView = useStore((s) => s.setView);
  const list = Object.values(worlds).sort((a, b) => a.name.localeCompare(b.name));
  const current = worldId && worlds[worldId] ? worldId : list[0]?.id;
  return (
    <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
      <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted/70">Worlds</div>
      {list.length === 0 && <p className="px-2.5 text-xs text-muted">No worlds yet.</p>}
      {list.map((w) => (
        <button
          key={w.id}
          onClick={() => setView({ kind: "culture", worldId: w.id })}
          className={`relative flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition ${current === w.id ? "bg-white/7" : "hover:bg-white/4"}`}
        >
          {current === w.id && <motion.div layoutId="culture-world" className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-ember" />}
          <WorldIcon image={w.image} small />
          <span className="min-w-0 flex-1 truncate">{w.name}</span>
          {!w.calendar && <span className="text-[10px] text-muted" title="Uses the default calendar">default</span>}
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
