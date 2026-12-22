import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ImagePlus, Loader2, Paintbrush, X } from "lucide-react";
import type { LibraryEntry } from "../types";
import { useStore } from "../store";
import { resizeImage, saveImage, useImage } from "../lib/images";
import { LOOKS } from "../lib/library";
import { generateImage } from "../lib/comfy";
import { newId } from "../lib/defaults";

export type EntryDialogMode = { kind: "upload" } | { kind: "create" } | { kind: "edit"; entry: LibraryEntry };

/**
 * Add a picture to the library (upload your own, or describe one to draw) or
 * edit an entry's name and tags. Tags are what the DM matches against: for a
 * portrait, gender, age, ancestry and role; for an icon, the words of item
 * names it should show for.
 */
export function LibraryEntryDialog({ mode, onClose }: { mode: EntryDialogMode | null; onClose: () => void }) {
  const save = useStore((s) => s.saveLibraryEntry);
  const settings = useStore((s) => s.settings);
  const worlds = useStore((s) => s.worlds);
  const [worldId, setWorldId] = useState("");
  const [kind, setKind] = useState<"portrait" | "icon">("portrait");
  const [label, setLabel] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [prompt, setPrompt] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | undefined>();
  const [working, setWorking] = useState(false);
  // Create: the latest drawing, shown here and kept only once saved.
  const [drawn, setDrawn] = useState<Blob | null>(null);
  const [drawing, setDrawing] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const editing = mode?.kind === "edit" ? mode.entry : null;
  const existing = useImage(editing?.image);

  useEffect(() => {
    if (!mode) return;
    setKind(editing?.kind ?? "portrait");
    setLabel(editing?.label ?? "");
    setTags(editing?.tags ?? []);
    setWorldId(editing?.worldId ?? "");
    setPrompt("");
    setFile(null);
    setPreview(undefined);
    setError(null);
    setWorking(false);
    setDrawn(null);
    setDrawing(false);
    // Closing (or reopening) stops a drawing still under way.
    return () => abort.current?.abort();
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const blob = file ?? drawn;
    if (!blob) return setPreview(undefined);
    const url = URL.createObjectURL(blob);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file, drawn]);

  // A drawing is made for one kind's framing and size; switching kind starts over.
  useEffect(() => setDrawn(null), [kind]);

  const size = settings.images.sizes[kind];
  const canSave = !working && !drawing && tags.length > 0 && (mode?.kind === "edit" || (mode?.kind === "upload" ? !!file : !!drawn));
  const canDraw = !drawing && !working && prompt.trim().length > 0;

  const draw = async () => {
    if (!canDraw) return;
    const lead = kind === "portrait" ? "head and shoulders portrait of" : "game item icon of";
    const tail =
      kind === "portrait" ? "looking at the viewer, plain dark background, centered face" : "single object centered, on a plain dark background";
    abort.current = new AbortController();
    setDrawing(true);
    setError(null);
    try {
      const { image } = await generateImage(settings, { kind, prompt: `${lead} ${prompt.trim()}, ${tail}`, signal: abort.current.signal });
      setDrawn(image);
    } catch (err) {
      if (!abort.current.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (!abort.current.signal.aborted) setDrawing(false);
    }
  };

  const submit = async () => {
    if (!mode || !canSave) return;
    setWorking(true);
    setError(null);
    try {
      const name = label.trim() || (mode.kind === "create" ? shorten(prompt.trim()) : file?.name.replace(/\.\w+$/, "")) || "Untitled";
      if (mode.kind === "edit") {
        save({ ...mode.entry, label: name, tags, worldId: worldId || undefined });
      } else if (mode.kind === "upload") {
        const image = await saveImage(await resizeImage(file!, size.width, size.height));
        save({ id: newId(), kind, image, tags, label: name, worldId: worldId || undefined, createdAt: Date.now() });
      } else {
        save({ id: newId(), kind, image: await saveImage(drawn!), tags, label: name, style: settings.images.style, worldId: worldId || undefined, createdAt: Date.now() });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setWorking(false);
    }
  };

  const title = mode?.kind === "upload" ? "Upload a picture" : mode?.kind === "create" ? "Create a picture" : "Edit picture";

  return (
    <AnimatePresence>
      {mode && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && !working && onClose()}
        >
          <motion.div
            className="panel w-full max-w-lg rounded-2xl p-5 shadow-2xl"
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl text-parchment">{title}</h2>
              <button className="icon-btn" onClick={onClose} disabled={working}>
                <X size={16} />
              </button>
            </div>

            <div className="flex gap-4">
              {/* Picture */}
              <button
                className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-ink-950/60 text-muted ring-1 ring-white/8 hover:text-parchment disabled:cursor-default ${mode.kind === "create" ? "size-40" : "size-28"}`}
                disabled={mode.kind !== "upload"}
                onClick={() => fileRef.current?.click()}
                title={mode.kind === "upload" ? "Choose a picture" : undefined}
              >
                {preview || existing ? (
                  <img src={preview ?? existing} alt="" className={`size-full object-cover transition ${drawing ? "opacity-40" : ""}`} />
                ) : mode.kind === "create" ? (
                  !drawing && <div className="px-4 text-center text-xs">Describe it below, then Paint.</div>
                ) : (
                  <div className="flex flex-col items-center gap-1 text-xs">
                    <ImagePlus size={20} /> Choose…
                  </div>
                )}
                {drawing && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-xs text-parchment">
                    <Loader2 size={20} className="animate-spin" /> Painting…
                  </div>
                )}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />

              <div className="min-w-0 flex-1 space-y-3">
                {mode.kind !== "edit" && (
                  <div className="flex w-fit gap-1 rounded-xl bg-ink-950/60 p-1 text-sm">
                    {(["portrait", "icon"] as const).map((k) => (
                      <button
                        key={k}
                        onClick={() => setKind(k)}
                        className={`rounded-lg px-3 py-1 ${kind === k ? "bg-white/8 text-parchment" : "text-muted hover:text-parchment"}`}
                      >
                        {k === "portrait" ? "Portrait" : "Item icon"}
                      </button>
                    ))}
                  </div>
                )}
                <div>
                  <label className="label">Name</label>
                  <input
                    className="field"
                    value={label}
                    placeholder={kind === "portrait" ? "e.g. scarred mercenary captain" : "e.g. silver hand mirror"}
                    onChange={(e) => setLabel(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">World</label>
                  <select className="field" value={worldId} onChange={(e) => setWorldId(e.target.value)}>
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
              </div>
            </div>

            {mode.kind === "create" && (
              <div className="mt-3">
                <label className="label">Describe it</label>
                <textarea
                  className="field min-h-20"
                  value={prompt}
                  placeholder={
                    kind === "portrait"
                      ? "an old elf woman with silver braids, a ranger in a green hooded cloak"
                      : "a curved bone dagger with runes on the blade"
                  }
                  onChange={(e) => setPrompt(e.target.value)}
                />
                <div className="mt-1.5 flex items-center justify-between gap-3">
                  <p className="text-[11px] text-muted">
                    Drawn in your Pictures style, at {size.width}×{size.height}. Change the words and paint again until you like it.
                  </p>
                  <button className="btn-ghost shrink-0" disabled={!canDraw} onClick={draw}>
                    {drawing ? <Loader2 size={14} className="animate-spin" /> : <Paintbrush size={14} />}
                    {drawing ? "Painting…" : drawn ? "Paint again" : "Paint"}
                  </button>
                </div>
              </div>
            )}

            <div className="mt-3">
              <label className="label">Tags</label>
              <TagInput
                tags={tags}
                onChange={setTags}
                suggestions={kind === "portrait" ? [...LOOKS.gender, ...LOOKS.age, ...LOOKS.ancestry, ...LOOKS.role] : []}
              />
              <p className="mt-1 text-[11px] text-muted">
                {kind === "portrait"
                  ? "The DM matches new faces by these: gender, age, ancestry and role. Add any of your own too."
                  : "Item names containing any of these words get this icon (e.g. sword, blade, saber)."}
              </p>
            </div>

            {error && <p className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

            <div className="mt-5 flex justify-end gap-2">
              <button className="btn-ghost" onClick={onClose} disabled={working}>
                Cancel
              </button>
              <button className="btn-primary" disabled={!canSave} onClick={submit}>
                {working && <Loader2 size={14} className="animate-spin" />}
                {mode.kind === "upload" ? "Add" : "Save"}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Tags as removable chips; Enter or comma adds one. Suggestions not yet used show below. */
export function TagInput({
  tags,
  onChange,
  suggestions,
  placeholder = "Type a tag, press Enter",
}: {
  tags: string[];
  onChange: (t: string[]) => void;
  suggestions: string[];
  placeholder?: string;
}) {
  const [text, setText] = useState("");
  const add = (raw: string) => {
    const t = raw.trim().toLowerCase();
    if (t && !tags.includes(t)) onChange([...tags, t]);
    setText("");
  };
  const left = suggestions.filter((s) => !tags.includes(s) && (!text || s.startsWith(text.trim().toLowerCase())));
  return (
    <div>
      <div className="field flex min-h-10 flex-wrap items-center gap-1.5 py-1.5">
        {tags.map((t) => (
          <span key={t} className="flex items-center gap-1 rounded-md bg-ember/15 px-2 py-0.5 text-xs text-ember">
            {t}
            <button className="opacity-70 hover:opacity-100" onClick={() => onChange(tags.filter((x) => x !== t))}>
              <X size={11} />
            </button>
          </span>
        ))}
        <input
          className="min-w-24 flex-1 bg-transparent text-sm outline-none"
          value={text}
          placeholder={tags.length ? "" : placeholder}
          onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value.slice(0, -1)) : setText(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(text);
            } else if (e.key === "Backspace" && !text && tags.length) onChange(tags.slice(0, -1));
          }}
          onBlur={() => text.trim() && add(text)}
        />
      </div>
      {left.length > 0 && (
        <div className="mt-1.5 flex max-h-16 flex-wrap gap-1 overflow-y-auto">
          {left.map((s) => (
            <button
              key={s}
              className="rounded-md bg-white/4 px-1.5 py-0.5 text-[11px] text-muted hover:bg-white/8 hover:text-parchment"
              onClick={() => add(s)}
            >
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The first part of a description, cut at a word or comma, as a name. */
const shorten = (s: string) => (s.length <= 60 ? s : s.slice(0, 60).replace(/[\s,]+\S*$/, ""));
