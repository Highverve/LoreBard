import { useEffect, useState } from "react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useStore } from "./store";
import { startIdleDrawing } from "./lib/idleDraw";
import { Sidebar } from "./components/Sidebar";
import { ChatView } from "./components/ChatView";
import { PartyPanel } from "./components/PartyPanel";
import { SettingsDialog } from "./components/SettingsDialog";
import { CharactersView } from "./components/CharactersView";
import { WorldEditor } from "./components/WorldEditor";
import { LibraryView } from "./components/LibraryView";
import { QuestsView } from "./components/QuestsView";
import { AmbiencesView } from "./components/AmbiencesView";
import { ItemsView } from "./components/ItemsView";
import { MonstersView } from "./components/MonstersView";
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
      : view.kind === "library" || view.kind === "ambiences" || view.kind === "items" || view.kind === "monsters" || view.kind === "characters" || view.kind === "places" || view.kind === "culture" || view.kind === "climate" || view.kind === "rules"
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
  } else if (view.kind === "monsters") {
    content = <MonstersView />;
  } else if (view.kind === "quests") {
    content = <QuestsView />;
  } else if (view.kind === "items") {
    content = <ItemsView />;
  } else if (view.kind === "library") {
    content = <LibraryView />;
  } else if (view.kind === "ambiences") {
    content = <AmbiencesView />;
  } else if (view.kind === "places") {
    content = <PlacesView />;
  } else if (view.kind === "culture") {
    content = <CultureView />;
  } else if (view.kind === "climate") {
    content = <ClimateView />;
  } else if (view.kind === "rules") {
    content = <RulesView />;
  } else {
    content = activeChatId ? <ChatView chatId={activeChatId} /> : <Placeholder title="No tale begun" text="Start a new adventure from the sidebar." />;
  }

  return (
    <MotionConfig reducedMotion={reduceMotion ? "always" : "user"}>
    <div className="flex h-full gap-3 p-3">
      <Sidebar onOpenSettings={() => setSettingsOpen(true)} />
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
        {view.kind === "chat" && activeChatId && (
          <motion.div
            key="party"
            className="flex"
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ type: "spring", stiffness: 380, damping: 36 }}
          >
            <PartyPanel chatId={activeChatId} />
          </motion.div>
        )}
      </AnimatePresence>
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <NewChatDialog />
    </div>
    </MotionConfig>
  );
}
