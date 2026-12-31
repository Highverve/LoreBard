import { useMemo, useState } from "react";
import { Globe2, Plus, Wand2 } from "lucide-react";
import type { World } from "../types";
import { allHeads, useStore } from "../store";
import { blankWorld } from "../lib/defaults";
import { useImage } from "../lib/images";
import { adventuresIn, worldsByName } from "../lib/worldshown";
import { ImportWorldButton } from "./WorldTransfer";
import { WorldWizard } from "./WorldWizard";

/** The Worlds tab with none picked: all of them, and the ways to make another. */
export function WorldsView() {
  const worlds = useStore((s) => s.worlds);
  const saveWorld = useStore((s) => s.saveWorld);
  const setView = useStore((s) => s.setView);
  const [wizard, setWizard] = useState(false);
  const list = useMemo(() => worldsByName(worlds), [worlds]);
  const create = () => {
    const w = blankWorld();
    saveWorld(w);
    setView({ kind: "worlds", editingId: w.id });
  };
  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col gap-6 px-8 py-8">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto font-display text-2xl text-parchment">Worlds</h1>
          <ImportWorldButton />
          <button className="btn-ghost border border-white/8 text-sm" title="Generate a whole world, step by step" onClick={() => setWizard(true)}>
            <Wand2 size={14} /> Generate
          </button>
          <button className="btn-primary text-sm" onClick={create}>
            <Plus size={15} /> New world
          </button>
        </div>
        {list.length ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
            {list.map((w) => (
              <WorldCard key={w.id} world={w} onOpen={() => setView({ kind: "worlds", editingId: w.id })} />
            ))}
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center font-display text-xl text-muted">No worlds yet</div>
        )}
      </div>
      <WorldWizard open={wizard} onClose={() => setWizard(false)} />
    </div>
  );
}

function WorldCard({ world, onOpen }: { world: World; onOpen: () => void }) {
  const url = useImage(world.image);
  const adventures = useStore((s) => adventuresIn(allHeads(s), world.id, s.worlds).length);
  const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  return (
    <button className="group relative flex h-40 flex-col justify-end overflow-hidden rounded-2xl border border-white/6 bg-ink-900/70 text-left outline-none transition hover:border-ember/40 focus-visible:border-ember" onClick={onOpen}>
      {url ? (
        <img src={url} alt="" className="absolute inset-0 size-full object-cover opacity-75 transition duration-700 group-hover:scale-[1.03]" />
      ) : (
        <Globe2 size={36} className="absolute inset-x-0 top-10 mx-auto text-arcane/40" />
      )}
      <span className="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/50 to-transparent" />
      <span className="relative p-3">
        <span className="block truncate font-display text-lg text-parchment">{world.name || "Unnamed world"}</span>
        <span className="block truncate text-xs text-parchment/70">
          {many(world.locations.length, "place")} · {many(adventures, "adventure")}
        </span>
      </span>
    </button>
  );
}
