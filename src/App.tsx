import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useStore } from "./store";
import { startIdleDrawing } from "./lib/idleDraw";
import { Sidebar } from "./components/Sidebar";
import { ChatView } from "./components/ChatView";
import { HomeView } from "./components/HomeView";
import { PanelSections, SceneProvider } from "./components/AdventurePanels";
import { PanelHandle, usePanelWidths } from "./components/PanelHandle";
import { SettingsDialog } from "./components/SettingsDialog";
import { CharactersView } from "./components/CharactersView";
import { WorldEditor } from "./components/WorldEditor";
import { LibraryView } from "./components/LibraryView";
import { QuestsView } from "./components/QuestsView";
import { AudioView } from "./components/AudioView";
import { ItemsView } from "./components/ItemsView";
import { NewChatDialog } from "./components/NewChatDialog";
import { PlacesView } from "./components/PlacesView";
import { CultureView } from "./components/CultureView";
import { ClimateView } from "./components/ClimateView";
import { RulesView } from "./components/RulesView";

function Placeholder({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 text-muted">
      <div className="font-display text-2xl text-parchment">{title}</div>
      <div className="text-sm">{text}</div>
    </div>
  );
}

export default function App() {
  const loaded = useStore((s) => s.loaded);
  const init = useStore((s) => s.init);
  const activeChatId = useStore((s) => s.activeChatId);
  const view = useStore((s) => s.view);
  const reduceMotion = useStore((s) => s.settings.appearance.reduceMotion);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const frame = useRef<HTMLDivElement>(null);
  const playing = view.kind === "chat" && !!activeChatId;
  usePanelWidths(frame, loaded && playing);

  useEffect(() => {
    void init();
  }, [init]);

  const idleDraw = useStore((s) => s.loaded && s.settings.images.enabled && s.settings.images.idleDraw);
  useEffect(() => (idleDraw ? startIdleDrawing() : undefined), [idleDraw]);

  if (!loaded) {
    return (
      <div className="flex h-full items-center justify-center">
        <motion.div
          className="font-display text-3xl tracking-wide text-ember"
          animate={{ opacity: [0.3, 1, 0.3] }}
          transition={{ duration: 1.8, repeat: Infinity }}
        >
          LoreBard
        </motion.div>
      </div>
    );
  }

  const key =
    view.kind === "chat"
      ? `chat-${activeChatId}`
      : view.kind === "library" || view.kind === "audio" || view.kind === "items" || view.kind === "characters" || view.kind === "places" || view.kind === "culture" || view.kind === "climate" || view.kind === "rules"
        ? view.kind
        : `${view.kind}-${view.editingId ?? "none"}`;

  let content;
  if (view.kind === "characters") {
    content = <CharactersView />;
  } else if (view.kind === "worlds") {
    content = view.editingId ? (
      <WorldEditor worldId={view.editingId} />
    ) : (
      <Placeholder title="Worlds" text="Pick a world to edit, or create a new one." />
    );
  } else if (view.kind === "quests") {
    content = <QuestsView />;
  } else if (view.kind === "items") {
    content = <ItemsView />;
  } else if (view.kind === "library") {
    content = <LibraryView />;
  } else if (view.kind === "audio") {
    content = <AudioView />;
  } else if (view.kind === "places") {
    content = <PlacesView />;
  } else if (view.kind === "culture") {
    content = <CultureView />;
  } else if (view.kind === "climate") {
    content = <ClimateView />;
  } else if (view.kind === "rules") {
    content = <RulesView />;
  } else {
    content = activeChatId ? <ChatView chatId={activeChatId} /> : <HomeView />;
  }

  return (
    <MotionConfig reducedMotion={reduceMotion ? "always" : "user"}>
    <SceneProvider chatId={playing ? activeChatId : undefined}>
    <div ref={frame} className="flex h-full p-3">
      <Sidebar onOpenSettings={() => setSettingsOpen(true)} />
      {playing ? <PanelHandle side="left" frame={frame} /> : <div className="w-3 shrink-0" />}
      <main className="panel flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl">
        <AnimatePresence mode="wait">
          <motion.div
            key={key}
            className="flex min-h-0 flex-1 flex-col"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
          >
            {content}
          </motion.div>
        </AnimatePresence>
      </main>
      <AnimatePresence>
        {playing && (
          <motion.div
            key="party"
            className="flex"
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ type: "spring", stiffness: 380, damping: 36 }}
          >
            <PanelHandle side="right" frame={frame} />
            <aside className="panel flex shrink-0 flex-col overflow-hidden rounded-2xl" style={{ width: "var(--panel-right)" }}>
              <PanelSections side="right" />
            </aside>
          </motion.div>
        )}
      </AnimatePresence>
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <NewChatDialog />
    </div>
    </SceneProvider>
    </MotionConfig>
  );
}
