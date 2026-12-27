import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Palette, Pencil, Plus, Trash2, Wand2, X } from "lucide-react";
import type { ArtStyle, ID, OwnStyle, StyleKind, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { testStyle } from "../lib/imagegen";
import { deleteImage, saveImage, useImage } from "../lib/images";
import { STYLE_KINDS, STYLE_PRESETS, styleFor } from "../lib/styles";

const sameStyle = (a: ArtStyle, b: ArtStyle) => a.style.trim() === b.style.trim() && a.avoid.trim() === b.avoid.trim();
const ownStyles = () => useStore.getState().settings.styles ?? [];
const saveOwn = (styles: OwnStyle[]) => useStore.getState().setSettings({ styles });

function Tile({ title, words, active, src, onClick }: { title: string; words: string; active: boolean; src?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      title={words}
      aria-pressed={active}
      onClick={onClick}
      className={`block w-full overflow-hidden rounded-xl bg-ink-950/60 text-left ring-2 transition ${active ? "ring-ember" : "ring-transparent hover:ring-white/15"}`}
    >
      {src ? <img src={src} alt="" className="aspect-square w-full object-cover" /> : <span className="grid aspect-square w-full place-items-center text-muted/60"><Palette size={22} /></span>}
      <div className={`truncate px-1.5 py-1 text-center text-[11px] ${active ? "text-ember" : "text-muted"}`}>{title}</div>
    </button>
  );
}

/** A style of your own among the others, with ways to change and remove it. */
function OwnTile({ own, active, onPick, onEdit }: { own: OwnStyle; active: boolean; onPick: () => void; onEdit: () => void }) {
  const src = useImage(own.image);
  const [sure, setSure] = useState(false);
  const remove = () => {
    if (!sure) return setSure(true);
    saveOwn(ownStyles().filter((s) => s.id !== own.id));
    void deleteImage(own.image);
  };
  return (
    <div className="group/own relative" onMouseLeave={() => setSure(false)}>
      <Tile title={own.title} words={own.style} active={active} src={src} onClick={onPick} />
      <div className="absolute top-1 right-1 flex gap-1 opacity-0 transition group-focus-within/own:opacity-100 group-hover/own:opacity-100">
        <button type="button" className="rounded-md bg-ink-950/85 p-1 text-muted hover:text-parchment" title={`Change ${own.title}`} onClick={onEdit}>
          <Pencil size={11} />
        </button>
        <button type="button" className={`rounded-md bg-ink-950/85 p-1 ${sure ? "text-rose-300" : "text-muted hover:text-parchment"}`} title={sure ? "Click again to delete it. Worlds drawn in it keep its words." : `Delete ${own.title}`} onClick={remove}>
          {sure ? <Check size={11} /> : <Trash2 size={11} />}
        </button>
      </div>
    </div>
  );
}

interface Test {
  url: string;
  blob: Blob;
  look: ArtStyle;
  label: string;
}

/** The styles as pictures, yours among them, the words of the one picked, free to change, and test drawings. `kind` = what tests draw; left out, you choose. */
export function StylePicker({ value, onChange, kind }: { value: ArtStyle; onChange: (v: ArtStyle) => void; kind?: StyleKind }) {
  const settings = useStore((s) => s.settings);
  const mine = settings.styles ?? [];
  /** The name being given to the words below: for a new style, or one of yours. */
  const [naming, setNaming] = useState<{ id?: ID; title: string } | null>(null);
  const [tests, setTests] = useState<Test[]>([]);
  const [drawing, setDrawing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const urls = useRef<string[]>([]);
  useEffect(
    () => () => {
      abort.current?.abort();
      urls.current.forEach((u) => URL.revokeObjectURL(u));
    },
    [],
  );

  const test = async (k: StyleKind) => {
    const look = { style: value.style, avoid: value.avoid };
    const ctrl = new AbortController();
    abort.current = ctrl;
    setError(null);
    setDrawing(k);
    try {
      const blob = await testStyle(useStore.getState().settings, look, k, ctrl.signal);
      if (ctrl.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      urls.current.push(url);
      setTests((t) => [{ url, blob, look, label: STYLE_KINDS.find((x) => x.key === k)!.label }, ...t].slice(0, 8));
      // A style of yours without a picture yet gets this one.
      const bare = ownStyles().find((s) => !s.image && sameStyle(s, look));
      if (bare) await wear(bare.id, blob);
    } catch (err) {
      if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (abort.current === ctrl) setDrawing(null);
    }
  };
  /** Puts a test picture on the tile of one of your styles. */
  const wear = async (id: ID, blob: Blob) => {
    const image = await saveImage(blob);
    const old = ownStyles().find((s) => s.id === id)?.image;
    saveOwn(ownStyles().map((s) => (s.id === id ? { ...s, image } : s)));
    if (old) void deleteImage(old);
  };
  const keep = async () => {
    const title = naming?.title.trim();
    if (!naming || !title || !value.style.trim()) return;
    const look = { style: value.style.trim(), avoid: value.avoid.trim() };
    const id = naming.id ?? newId();
    saveOwn(naming.id ? ownStyles().map((s) => (s.id === id ? { ...s, ...look, title } : s)) : [...ownStyles(), { id, title, ...look }]);
    onChange(look);
    setNaming(null);
    const drawn = tests.find((t) => sameStyle(t.look, look));
    if (drawn) await wear(id, drawn.blob);
  };
  const current = mine.find((s) => sameStyle(s, value));

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2">
        {STYLE_PRESETS.map((p) => (
          <Tile key={p.id} title={p.title} words={p.style} active={!current && value.style.trim() === p.style} src={`/styles/${p.id}.webp`} onClick={() => onChange({ style: p.style, avoid: p.avoid })} />
        ))}
        {mine.map((s) => (
          <OwnTile
            key={s.id}
            own={s}
            active={current?.id === s.id}
            onPick={() => onChange({ style: s.style, avoid: s.avoid })}
            onEdit={() => {
              onChange({ style: s.style, avoid: s.avoid });
              setNaming({ id: s.id, title: s.title });
            }}
          />
        ))}
        <button
          type="button"
          title="Keep the words below as a style of your own, for every world"
          onClick={() => setNaming({ title: "" })}
          className="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/15 py-4 text-[11px] text-muted transition hover:border-ember/50 hover:text-ember"
        >
          <Plus size={20} /> New style
        </button>
      </div>

      {naming && (
        <div className="space-y-1.5 rounded-xl bg-ink-950/60 p-3">
          <div className="flex gap-2">
            <input
              className="field"
              autoFocus
              aria-label="Name of the style"
              placeholder="Name, such as Charcoal sketch"
              value={naming.title}
              onChange={(e) => setNaming({ ...naming, title: e.target.value })}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                void keep();
              }}
            />
            <button type="button" className="btn-primary shrink-0 px-3 text-sm" disabled={!naming.title.trim() || !value.style.trim()} onClick={() => void keep()}>
              Save
            </button>
            <button type="button" className="btn-ghost shrink-0 px-2 text-sm" onClick={() => setNaming(null)}>
              Cancel
            </button>
          </div>
          <p className="text-xs text-muted">Write how it looks in the fields below. Test it first, and the test becomes its picture.</p>
        </div>
      )}

      <textarea className="field min-h-16" aria-label="Style" placeholder="How it looks: technique, colors, light, mood" value={value.style} onChange={(e) => onChange({ ...value, style: e.target.value })} />
      <input className="field" aria-label="Avoid" title="What pictures should never show" placeholder="Avoid: what they should never show" value={value.avoid} onChange={(e) => onChange({ ...value, avoid: e.target.value })} />

      {settings.images.enabled && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
          <Wand2 size={13} /> Test it on
          {STYLE_KINDS.filter((k) => !kind || k.key === kind).map((k) => (
            <button key={k.key} type="button" className="btn-ghost border border-white/8 px-2 py-1 text-xs" disabled={!!drawing || !value.style.trim()} onClick={() => void test(k.key)}>
              {drawing === k.key && <Loader2 size={12} className="animate-spin" />} {k.label}
            </button>
          ))}
          {drawing && (
            <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => (abort.current?.abort(), setDrawing(null))}>
              <X size={12} /> Stop
            </button>
          )}
        </div>
      )}
      {error && <p className="text-xs text-rose-300">{error}</p>}
      {tests.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2">
          {tests.map((t) => {
            const owner = mine.find((s) => sameStyle(s, t.look));
            return (
              <figure key={t.url} className="overflow-hidden rounded-xl bg-ink-950/60" title={t.look.style}>
                <img src={t.url} alt={`Test: ${t.label}`} className="aspect-square w-full object-cover" />
                <figcaption className="flex items-center justify-between gap-2 px-2 py-1 text-[11px] text-muted">
                  {t.label}
                  {owner && (
                    <button type="button" className="truncate text-ember hover:underline" onClick={() => void wear(owner.id, t.blob)}>
                      Use on tile
                    </button>
                  )}
                </figcaption>
              </figure>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** How a world's pictures are drawn: one style for all of them, and one of its own for any kind. */
export function WorldStyles({ world, onChange }: { world: World; onChange: (art: World["art"]) => void }) {
  const settings = useStore((s) => s.settings);
  const [tab, setTab] = useState<"base" | (typeof STYLE_KINDS)[number]["key"]>("base");
  const art = world.art ?? {};
  const own = art[tab];
  const set = (v: ArtStyle | undefined) => {
    const next = { ...art, [tab]: v };
    for (const k of Object.keys(next) as (keyof typeof next)[]) if (!next[k]) delete next[k];
    onChange(Object.keys(next).length ? next : undefined);
  };
  const used = tab === "base" ? (art.base ?? settings.images) : styleFor(settings, world, tab);
  const from = tab === "base" || !art.base ? "the style in Settings" : "this world's style";
  const title = [...(settings.styles ?? []), ...STYLE_PRESETS].find((p) => p.style === used.style.trim())?.title;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1 rounded-lg bg-ink-950/70 p-0.5 text-xs">
        {[{ key: "base" as const, label: "Everything" }, ...STYLE_KINDS].map((k) => (
          <button
            key={k.key}
            type="button"
            onClick={() => setTab(k.key)}
            className={`flex-1 rounded-md px-2.5 py-1 whitespace-nowrap transition-colors ${tab === k.key ? "bg-ember text-ink-950" : art[k.key] ? "text-ember hover:text-ember-soft" : "text-muted hover:text-parchment"}`}
            title={art[k.key] ? "Has a style of its own" : undefined}
          >
            {k.label}
          </button>
        ))}
      </div>
      {own ? (
        <>
          <StylePicker key={tab} value={own} onChange={set} kind={tab === "base" ? undefined : tab} />
          <button type="button" className="text-xs text-ember hover:underline" onClick={() => set(undefined)}>
            Use {from} instead
          </button>
        </>
      ) : (
        <div className="flex items-center gap-3 text-sm text-muted">
          <span className="min-w-0 flex-1 truncate" title={used.style}>
            Drawn in {from}: <span className="text-parchment">{title ?? used.style}</span>
          </span>
          <button type="button" className="btn-ghost shrink-0 border border-white/8 text-xs" onClick={() => set({ style: used.style, avoid: used.avoid })}>
            {tab === "base" ? "Give this world its own" : "Give them their own"}
          </button>
        </div>
      )}
    </div>
  );
}
