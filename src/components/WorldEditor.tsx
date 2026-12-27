import { useState } from "react";
import { ChevronRight, Globe2, Paintbrush, Plus, ScrollText, Upload, Wand2 } from "lucide-react";
import type { LoreEntry, World } from "../types";
import { useStore } from "../store";
import { DeleteIcon, Field, GenerateButton, Section, TextArea } from "./form";
import { writeLoreEntry } from "../lib/fieldgen";
import { newLore } from "../lib/lore";
import { Empty, SavedBadge } from "./CharacterEditor";
import { GenerateCharacterDialog } from "./GenerateCharacterDialog";
import { ExportWorldButton } from "./WorldTransfer";
import { PictureBox } from "./PictureBox";
import { WorldStyles } from "./StylePicker";
import { DragHandle, DropLine, moved, useSortable } from "./Sortable";
import { useWorldDraft } from "./useWorldDraft";

export function WorldEditor({ worldId }: { worldId: string }) {
  const original = useStore((s) => s.worlds[worldId]);
  if (!original) return <div className="flex flex-1 items-center justify-center text-muted">World not found.</div>;
  return <Editor key={worldId} original={original} />;
}

function Editor({ original }: { original: World }) {
  const deleteWorld = useStore((s) => s.deleteWorld);
  const setView = useStore((s) => s.setView);
  const { w, setW, patch, saved, cancel, flush, busy, applyPicture, paint, upload } = useWorldDraft(original);
  const [generating, setGenerating] = useState(false);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-4 border-b border-white/5 px-6 py-4">
        {w.image || busy[`world:${w.id}`] ? (
          <PictureBox
            size={56}
            image={w.image}
            busy={!!busy[`world:${w.id}`]}
            onPaint={() => paint(null)}
            onUpload={(f) => upload(null, f)}
            onRemove={() => applyPicture(null, { image: undefined, backdrop: undefined })}
          />
        ) : (
          <WorldBadge onPaint={() => paint(null)} onUpload={(f) => upload(null, f)} />
        )}
        <div className="min-w-0 flex-1">
          <input
            className="w-full bg-transparent font-display text-2xl outline-none"
            value={w.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
          <SavedBadge saved={saved} />
        </div>
        <button className="btn-ghost" title="Draft characters who live in this world" onClick={() => (flush(), setGenerating(true))}>
          <Wand2 size={15} /> Generate characters
        </button>
        <ExportWorldButton worldId={w.id} onBefore={flush} />
        <GenerateCharacterDialog open={generating} onClose={() => setGenerating(false)} defaultWorldId={w.id} />
        <DeleteIcon
          className="btn-ghost"
          title="Delete this world"
          confirmTitle="Click again to delete this world"
          size={15}
          onConfirm={() => {
            cancel();
            deleteWorld(w.id);
            setView({ kind: "worlds", editingId: null });
          }}
        />
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl space-y-5 p-6">
          <Section title="The world">
            <Field label="Description" hint="The pitch: genre, tone, era. Sent with every message.">
              <TextArea
                serif
                value={w.description}
                onChange={(v) => patch({ description: v })}
                placeholder="A frontier of ash-forests and old dragon bones…"
              />
            </Field>
          </Section>
          <Section title="Pictures">
            <p className="-mt-3 text-xs text-muted/80">How everything in this world is drawn. Characters, creatures, items, places and scenes can each look their own way. Pictures already drawn stay as they are.</p>
            <WorldStyles world={w} onChange={(art) => patch({ art })} />
          </Section>
          <Lore world={w} onChange={(fn) => setW((x) => ({ ...x, lore: fn(x.lore) }))} />
        </div>
      </div>
    </div>
  );
}

/** The world's lore: titled entries, in an order you choose. */
function Lore({ world, onChange }: { world: World; onChange: (fn: (lore: LoreEntry[]) => LoreEntry[]) => void }) {
  const { lore } = world;
  // Entries start closed, showing only their titles; one you add opens.
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const add = () => {
    const e = newLore();
    onChange((l) => [...l, e]);
    toggle(e.id);
  };
  const drag = useSortable(lore.length, (from, to) => onChange((l) => moved(l, from, to)));
  const upd = (id: string, p: Partial<LoreEntry>) => onChange((l) => l.map((e) => (e.id === id ? { ...e, ...p } : e)));
  return (
    <Section
      title="Lore"
      action={
        <button className="btn-ghost" onClick={add}>
          <Plus size={14} /> Add entry
        </button>
      }
    >
      <p className="-mt-3 text-xs text-muted/80">Factions, history, how magic works, what's taboo: an entry for each. The narrator and characters draw on them, in this order.</p>
      {lore.length === 0 && <Empty icon={<ScrollText size={18} />} text="No lore yet. Add an entry, give it a title, and write or generate it." />}
      <div className="space-y-2">
        {lore.map((e, i) => (
          <div key={e.id} className="relative">
            {drag.lineBefore(i) && <div className="absolute inset-x-0 -top-2"><DropLine /></div>}
            <div ref={drag.rowRef(i)} className={`rounded-xl border border-white/5 bg-ink-950/40 ${open.has(e.id) ? "p-3" : "px-3 py-1.5"} ${drag.dragging === i ? "opacity-40" : ""}`}>
              <div className="flex items-center gap-1.5">
                <DragHandle onStart={(ev) => drag.start(ev, i)} />
                <button className="icon-btn size-6 shrink-0" title={open.has(e.id) ? "Close" : "Open"} onClick={() => toggle(e.id)}>
                  <ChevronRight size={15} className={`transition ${open.has(e.id) ? "rotate-90" : ""}`} />
                </button>
                {open.has(e.id) ? (
                <input className="field min-w-0 flex-1 font-semibold" value={e.title} placeholder="Title, e.g. The Lantern Guild" onChange={(ev) => upd(e.id, { title: ev.target.value })} />
                ) : (
                  <button className={`min-w-0 flex-1 truncate py-1 text-left text-sm ${e.title.trim() ? "font-semibold text-parchment" : "text-muted italic"}`} onClick={() => toggle(e.id)}>
                    {e.title.trim() || (e.text.trim() ? `Untitled: ${e.text.trim().slice(0, 90)}` : "Untitled")}
                  </button>
                )}
                <DeleteIcon title="Remove entry" confirmTitle="Click again to remove this entry" onConfirm={() => onChange((l) => l.filter((x) => x.id !== e.id))} />
              </div>
              {open.has(e.id) && (
              <div className="mt-1.5 pl-[26px]">
                <div className="mb-1 flex justify-end">
                  <GenerateButton
                    disabled={!e.title.trim()}
                    title={e.title.trim() ? `Write about ${e.title.trim()}, set in the rest of the lore (text already here is kept as a draft)` : "Give it a title first: that's what it writes about"}
                    run={async () => {
                      const text = await writeLoreEntry(useStore.getState().settings, world, e);
                      if (text) upd(e.id, { text });
                    }}
                  />
                </div>
                <TextArea serif minRows={2} value={e.text} onChange={(text) => upd(e.id, { text })} placeholder="What people in this world would know of it, and what they wouldn't." />
              </div>
              )}
            </div>
            {i === lore.length - 1 && drag.lineAtEnd && <div className="absolute inset-x-0 -bottom-2"><DropLine /></div>}
          </div>
        ))}
      </div>
    </Section>
  );
}

/** The world's header badge when it has no picture yet: paint or upload one. */
function WorldBadge({ onPaint, onUpload }: { onPaint: () => void; onUpload: (f: File) => void }) {
  const imagesOn = useStore((s) => s.settings.images.enabled);
  return (
    <div className="group relative flex size-14 shrink-0 items-center justify-center rounded-2xl bg-arcane/15 text-arcane shadow-[0_0_24px_-8px] shadow-arcane">
      <Globe2 size={26} className="group-hover:opacity-0" />
      <div className="absolute inset-0 hidden items-center justify-center gap-0.5 group-hover:flex">
        {imagesOn && (
          <button className="icon-btn size-6" title="Paint the world" onClick={onPaint}>
            <Paintbrush size={13} />
          </button>
        )}
        <label className="icon-btn size-6 cursor-pointer" title="Upload a picture">
          <Upload size={13} />
          <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} />
        </label>
      </div>
    </div>
  );
}
