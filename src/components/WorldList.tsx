import { type ReactNode, useMemo } from "react";
import { motion } from "motion/react";
import { Globe2 } from "lucide-react";
import { allHeads, useStore, type View } from "../store";
import { DEFAULTS } from "../lib/audio";
import { questsIn, sharedIn } from "../lib/catalogworld";
import { adventuresIn, ALL, NONE, worldsByName, worldShown, type Shown } from "../lib/worldshown";
import { useImage } from "../lib/images";
import { inWorld } from "./CharactersView";

type Kind = View["kind"];

/** Tabs that can show every world at once. */
const WIDE: Kind[] = ["chat", "worlds", "library"];

/** The side panel's worlds: the same list for every tab. */
export function WorldList() {
  const view = useStore((s) => s.view);
  const worlds = useStore((s) => s.worlds);
  const shown = useStore(worldShown);
  const homeless = useHomeless(view.kind);
  const kind = view.kind;
  const list = useMemo(() => worldsByName(worlds), [worlds]);

  const row = (key: Shown, label: string, icon: ReactNode, title?: string, disabled = false) => (
    <button
      key={key || "all"}
      disabled={disabled}
      title={title}
      onClick={() => pick(view, key)}
      className={`relative flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition disabled:cursor-default disabled:opacity-35 ${shown === key ? "bg-white/7" : "enabled:hover:bg-white/4"}`}
    >
      {shown === key && <motion.div layoutId="world-shown" className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-ember" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
  const globe = <WorldIcon plain />;

  return (
    <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
      <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted/70">Worlds</div>
      {/* Always a first row, so the worlds stay where they are from tab to tab. */}
      {kind === "audio"
        ? row(DEFAULTS, "Defaults", globe, "What every world without its own sounds uses")
        : WIDE.includes(kind)
          ? row(ALL, "All worlds", globe)
          : row(ALL, "All worlds", globe, "This tab shows one world at a time", true)}
      {list.map((w) => row(w.id, w.name || "Unnamed world", <WorldIcon image={w.image} />))}
      {(homeless || shown === NONE) && row(NONE, "No world", globe)}
    </div>
  );
}

function pick(view: View, key: Shown) {
  const { setView, setHomeWorld } = useStore.getState();
  if (view.kind === "chat") setHomeWorld(key);
  else if (view.kind === "worlds") setView({ kind: "worlds", editingId: key || null });
  else if (view.kind === "library") setView({ kind: "library", world: key || undefined });
  else if (view.kind === "items" || view.kind === "quests") setView({ kind: view.kind, world: key });
  else if (view.kind === "characters") setView({ kind: "characters", editingId: null, world: key, page: view.page });
  else setView({ kind: view.kind, worldId: key });
}

/** Whether anything of what a tab shows has no world, so nothing goes missing. */
function useHomeless(kind: Kind): boolean {
  return useStore((s) => {
    const { worlds } = s;
    if (kind === "chat") return adventuresIn(allHeads(s), NONE, worlds).length > 0;
    if (kind === "characters") return Object.values(s.characters).some((c) => inWorld(c, NONE, worlds)) || sharedIn(Object.values(s.monsters), NONE, worlds).length > 0;
    if (kind === "items") return sharedIn(Object.values(s.items), NONE, worlds).length > 0;
    if (kind === "quests") return questsIn(Object.values(s.quests), NONE, worlds).length > 0;
    return false;
  });
}

/** A world's picture, or the globe while it has none. */
function WorldIcon({ image, plain = false }: { image?: string; plain?: boolean }) {
  const url = useImage(image);
  return url ? (
    <img src={url} alt="" className="size-6 shrink-0 rounded-md object-cover ring-1 ring-white/10" />
  ) : (
    <span className={`flex size-6 shrink-0 items-center justify-center rounded-md ${plain ? "text-muted" : "bg-arcane/15 text-arcane"}`}>
      <Globe2 size={plain ? 15 : 13} />
    </span>
  );
}
