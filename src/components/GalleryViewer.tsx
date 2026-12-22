import { useEffect, useState } from "react";
import { ExternalLink, Loader2, RefreshCw, X } from "lucide-react";
import type { LibraryEntry } from "../types";
import { useStore } from "../store";
import { useImage } from "../lib/images";
import { GIVE, givePicture, targetsFor } from "../lib/gallery";
import { DeleteIcon } from "./form";
import type { PaintedPicture } from "./GalleryPictures";
import { TagsField } from "./LibraryEntryDialog";
import { Modal } from "./PortraitGrid";

interface ViewerProps {
  /** Whether it is waiting for, or under, a repaint. */
  state: "queued" | "painting" | null;
  /** Why the last picture couldn't be drawn. */
  error: string | null;
  onClose: () => void;
  onRepaint?: (p: PaintedPicture) => void;
}

/**
 * One Gallery picture, large, whatever its kind: what shows it (with a way
 * there), and for pictures kept in the Gallery itself, their name, world and
 * tags. Changes are kept as they're made.
 */
export function GalleryViewer({ picture, ...rest }: { picture: PaintedPicture | undefined } & ViewerProps) {
  return (
    <Modal open={!!picture} onClose={rest.onClose} width="max-w-5xl">
      {picture && <Viewer key={picture.key} picture={picture} {...rest} />}
    </Modal>
  );
}

function Viewer({ picture, state, error, onClose, onRepaint }: { picture: PaintedPicture } & ViewerProps) {
  const url = useImage(picture.image);
  const { entry, links } = picture;
  // Asked for here, so a failure is told here too. Once done, the new picture takes this one's place.
  const [asked, setAsked] = useState(false);
  const then = (fn: () => void) => () => {
    onClose();
    fn();
  };
  // A Gallery entry something else shows (a character's portrait) can go without them losing it.
  const kept = entry && links.length > 0 ? links.map((l) => l.name).join(", ") : "";
  const wide = entry ? entry.kind === "location" || entry.kind === "scene" : !picture.square;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-2 border-b border-white/5 p-3">
        <div className="min-w-0 flex-1 px-1">
          <div className="truncate font-display text-lg text-parchment">{picture.label}</div>
          <div className="truncate text-xs text-muted">{picture.from}</div>
        </div>
        {links.map((l) => (
          <button key={l.name} className="btn-ghost shrink-0" onClick={then(l.open)}>
            <ExternalLink size={14} /> {links.length > 1 ? `Open ${l.name}` : l.label}
          </button>
        ))}
        {picture.repaintable && onRepaint && (
          <button
            className="btn-ghost shrink-0"
            disabled={!!state}
            title={kept ? `Draw it again for ${kept}, from the description. This one stays in the Gallery.` : "Draw it again. The new one takes its place."}
            onClick={() => {
              setAsked(true);
              onRepaint(picture);
            }}
          >
            <RefreshCw size={14} className={state ? "animate-spin" : ""} /> {state === "painting" ? "Painting…" : state ? "Queued" : "Repaint"}
          </button>
        )}
        <DeleteIcon
          className="btn-ghost shrink-0"
          title={kept ? `Remove it from the Gallery (${kept} keeps it)` : "Delete this picture"}
          confirmTitle={kept ? "Click again to remove it from the Gallery" : "Click again to delete this picture"}
          onConfirm={then(picture.remove)}
        />
        <button className="icon-btn shrink-0" title="Close" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="relative flex min-w-0 flex-1 items-center justify-center bg-black/40 p-3">
          {state && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 text-sm text-parchment">
              <Loader2 size={24} className="animate-spin" /> {state === "painting" ? "Painting…" : "Waiting its turn…"}
            </div>
          )}
          {asked && !state && error && <p className="absolute inset-x-4 bottom-4 z-10 rounded-lg bg-ink-950/90 px-3 py-2 text-sm text-red-300">Couldn’t repaint it: {error}</p>}
          {url && <img src={url} alt={picture.label} className={`max-h-full rounded-lg object-contain transition ${state ? "opacity-40" : ""} ${wide ? "max-w-full" : "w-full max-w-lg"}`} />}
        </div>
        {entry && <EntryDetails entry={entry} worn={links.length > 0} onGiven={onClose} />}
      </div>
    </div>
  );
}

/** What can be changed about a picture kept in the Gallery. */
function EntryDetails({ entry, worn, onGiven }: { entry: LibraryEntry; worn: boolean; onGiven: () => void }) {
  const worlds = useStore((s) => s.worlds);
  const [name, setName] = useState(entry.label);
  const [target, setTarget] = useState("");
  // From the store: another field may have been saved since this was drawn.
  const save = (patch: Partial<LibraryEntry>) => {
    const st = useStore.getState();
    const now = st.library[entry.id];
    if (now) st.saveLibraryEntry({ ...now, ...patch });
  };
  useEffect(() => setTarget(""), [entry.worldId]);
  const tagged = entry.kind === "portrait" || entry.kind === "icon";
  // Icons kept here lend themselves to items by their tags, so they aren't given away.
  const give = entry.kind === "icon" ? undefined : GIVE[entry.kind];
  const worldId = entry.worldId ?? "";
  const targets = give ? targetsFor(entry.kind, worldId) : [];
  return (
    <aside className="w-72 shrink-0 space-y-4 overflow-y-auto border-l border-white/5 p-4">
      <div>
        {/* A portrait someone wears goes by their name; this is what it was drawn from. */}
        <label className="label">{worn ? "Description" : "Name"}</label>
        <textarea
          className="field min-h-10 resize-none [field-sizing:content]"
          rows={1}
          value={name}
          onChange={(e) => setName(e.target.value.replace(/\n/g, " "))}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), e.currentTarget.blur())}
          onBlur={() => {
            const label = name.trim();
            if (!label) setName(entry.label);
            else if (label !== entry.label) save({ label });
          }}
        />
      </div>
      <div>
        <label className="label">World</label>
        <select className="field" value={worldId} onChange={(e) => save({ worldId: e.target.value || undefined })}>
          <option value="">Any world</option>
          {Object.values(worlds)
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
        </select>
      </div>
      {tagged && <TagsField kind={entry.kind} tags={entry.tags} onChange={(tags) => save({ tags })} />}
      {give && (
        <div>
          <label className="label">Use it for</label>
          <select className="field" value={target} disabled={!targets.length} onChange={(e) => setTarget(e.target.value)}>
            <option value="">{entry.kind === "location" && !worldId ? "Pick a world first" : targets.length ? `Pick ${give}…` : `There isn’t ${give} here yet`}</option>
            {targets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.has ? " (replaces its picture)" : ""}
              </option>
            ))}
          </select>
          {target && (
            <button
              className="btn-primary mt-2 w-full"
              onClick={() => {
                onGiven();
                // It moves: the entry goes, and the picture stays with what shows it now.
                givePicture(entry.kind, worldId, target, entry.image, entry.backdrop);
                useStore.getState().deleteLibraryEntry(entry.id);
              }}
            >
              Use it for {targets.find((t) => t.id === target)?.name}
            </button>
          )}
        </div>
      )}
      {entry.words && (
        <div>
          <span className="label">Drawn from</span>
          <p className="text-xs text-muted">{entry.words}</p>
        </div>
      )}
    </aside>
  );
}
