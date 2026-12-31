import { motion } from "motion/react";
import { AudioLines, ChevronLeft, CloudSun, Gem, Globe2, Home, Landmark, Images, MapPin, Scale, ScrollText, Settings, Users } from "lucide-react";
import { useStore, type View } from "../store";
import { ModelStatus } from "./ModelStatus";
import { PanelSections } from "./AdventurePanels";
import { WorldList } from "./WorldList";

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

      <WorldList />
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
