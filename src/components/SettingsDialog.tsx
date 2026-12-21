import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeftRight, CheckCircle2, Loader2, PlugZap, X, XCircle } from "lucide-react";
import type { ImageKind, ImageSettings, ModelProfile, ResponseLength, Settings } from "../types";
import { generationSize, listCheckpoints } from "../lib/comfy";
import { STYLE_PRESETS } from "../lib/styles";
import { LENGTHS } from "../lib/defaults";
import { useStore } from "../store";
import { listModels } from "../lib/llm";
import { isDesktop } from "../lib/storage";

type Status = { kind: "idle" } | { kind: "testing" } | { kind: "ok"; models: string[] } | { kind: "error"; message: string };

export function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const [draft, setDraft] = useState<Settings>(settings);
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setStatus({ kind: "idle" });
    }
  }, [open, settings]);

  const model = draft.chatModel;
  const setModel = (patch: Partial<ModelProfile>) => setDraft((d) => ({ ...d, chatModel: { ...d.chatModel, ...patch } }));

  const test = async () => {
    setStatus({ kind: "testing" });
    try {
      const models = await listModels(model.baseUrl);
      setStatus({ kind: "ok", models });
    } catch (e) {
      setStatus({
        kind: "error",
        message:
          (e instanceof Error ? e.message : String(e)) +
          (isDesktop ? "" : " (In a plain browser, turn on CORS in LM Studio's server settings.)"),
      });
    }
  };

  const save = () => {
    setSettings(draft);
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            className="panel max-h-full w-full max-w-xl overflow-y-auto rounded-2xl p-6 shadow-2xl"
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 400, damping: 32 }}
          >
            <div className="mb-5 flex items-center justify-between">
              <h2 className="font-display text-xl">Settings</h2>
              <button className="icon-btn" onClick={onClose}>
                <X size={16} />
              </button>
            </div>

            <h3 className="mb-3 text-sm font-semibold text-ember">LM Studio</h3>
            <div className="space-y-3">
              <div>
                <label className="label">Server URL</label>
                <div className="flex gap-2">
                  <input className="field" value={model.baseUrl} onChange={(e) => setModel({ baseUrl: e.target.value })} />
                  <button className="btn-ghost shrink-0 border border-white/8" onClick={test}>
                    {status.kind === "testing" ? <Loader2 size={14} className="animate-spin" /> : <PlugZap size={14} />} Test
                  </button>
                </div>
                {status.kind === "ok" && (
                  <div className="mt-1.5 flex items-center gap-1.5 text-xs text-emerald-400">
                    <CheckCircle2 size={13} /> Connected: {status.models.length} model(s) available
                  </div>
                )}
                {status.kind === "error" && (
                  <div className="mt-1.5 flex items-start gap-1.5 text-xs text-rose-300">
                    <XCircle size={13} className="mt-0.5 shrink-0" /> {status.message}
                  </div>
                )}
              </div>

              <div>
                <label className="label">Model</label>
                {status.kind === "ok" && status.models.length > 0 ? (
                  <select className="field" value={model.model} onChange={(e) => setModel({ model: e.target.value })}>
                    <option value="">Whatever is loaded</option>
                    {status.models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="field"
                    placeholder="Blank = whatever is loaded (press Test to list models)"
                    value={model.model}
                    onChange={(e) => setModel({ model: e.target.value })}
                  />
                )}
              </div>

              <div className="grid grid-cols-3 gap-3">
                <NumberField label="Temperature" step={0.05} value={model.temperature} onChange={(v) => setModel({ temperature: v })} />
                <NumberField label="Top P" step={0.05} value={model.topP} onChange={(v) => setModel({ topP: v })} />
                <NumberField label="Context size" step={1024} value={model.contextSize} onChange={(v) => setModel({ contextSize: v })} />
              </div>
              <p className="text-xs text-muted">Set Context size to match the context length you load the model with in LM Studio.</p>
            </div>

            <h3 className="mt-6 mb-3 text-sm font-semibold text-ember">Response length</h3>
            <div className="space-y-2">
              <LengthPicker label="Characters" value={draft.characterLength} onChange={(v) => setDraft((d) => ({ ...d, characterLength: v }))} />
              <LengthPicker label="Narrator" value={draft.narratorLength} onChange={(v) => setDraft((d) => ({ ...d, narratorLength: v }))} />
            </div>

            <h3 className="mt-6 mb-3 text-sm font-semibold text-ember">Content</h3>
            <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
              <div>
                <div className="text-sm">Allow mature / NSFW content</div>
                <div className="text-xs text-muted">Tells the model explicit content is allowed when the story leads there.</div>
              </div>
              <Toggle checked={draft.allowNsfw} onChange={(v) => setDraft((d) => ({ ...d, allowNsfw: v }))} />
            </label>

            <h3 className="mt-6 mb-3 text-sm font-semibold text-ember">Dungeon Master</h3>
            <div className="space-y-2">
              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
                <div>
                  <div className="text-sm">Resolve actions automatically</div>
                  <div className="text-xs text-muted">After each reply, the DM spots spells, items, damage and checks; the engine rolls and applies them.</div>
                </div>
                <Toggle checked={draft.dmResolveActions} onChange={(v) => setDraft((d) => ({ ...d, dmResolveActions: v }))} />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
                <div>
                  <div className="text-sm">DM decides who speaks</div>
                  <div className="text-xs text-muted">For “Context” characters when several are in a scene. Off = they reply only when named.</div>
                </div>
                <Toggle checked={draft.dmDecideTurns} onChange={(v) => setDraft((d) => ({ ...d, dmDecideTurns: v }))} />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
                <div>
                  <div className="text-sm">Promote crowd members</div>
                  <div className="text-xs text-muted">Once the story has fleshed out a background figure, save them as a full character of the world.</div>
                </div>
                <Toggle checked={draft.promoteCrowd} onChange={(v) => setDraft((d) => ({ ...d, promoteCrowd: v }))} />
              </label>
              {draft.promoteCrowd && (
                <div className="-mt-1 flex items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 px-3 py-2 text-xs text-muted">
                  Known details needed before promoting
                  <input
                    type="number"
                    min={1}
                    max={20}
                    className="field w-16 px-2 py-1 text-center tabular-nums"
                    value={draft.promoteAt ?? 5}
                    onChange={(e) => setDraft((d) => ({ ...d, promoteAt: Math.max(1, Math.min(20, Number(e.target.value) || 5)) }))}
                  />
                </div>
              )}
              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
                <div>
                  <div className="text-sm">Play as anyone</div>
                  <div className="text-xs text-muted">Off = you can only take over characters in your group.</div>
                </div>
                <Toggle checked={draft.playAnyone} onChange={(v) => setDraft((d) => ({ ...d, playAnyone: v }))} />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
                <div>
                  <div className="text-sm">Separate DM model</div>
                  <div className="text-xs text-muted">e.g. a Mistral Nemo 12B loaded alongside. Off = the chat model also plays DM.</div>
                </div>
                <Toggle
                  checked={draft.dmModel !== null}
                  onChange={(v) => setDraft((d) => ({ ...d, dmModel: v ? { ...d.chatModel, model: "", maxTokens: 500 } : null }))}
                />
              </label>
              {draft.dmModel && (
                <div className="pl-3">
                  <label className="label">DM model identifier</label>
                  {status.kind === "ok" && status.models.length > 0 ? (
                    <select
                      className="field"
                      value={draft.dmModel.model}
                      onChange={(e) => setDraft((d) => ({ ...d, dmModel: d.dmModel && { ...d.dmModel, model: e.target.value } }))}
                    >
                      <option value="">Same as loaded</option>
                      {status.models.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className="field"
                      placeholder="Press Test above to pick from LM Studio's models"
                      value={draft.dmModel.model}
                      onChange={(e) => setDraft((d) => ({ ...d, dmModel: d.dmModel && { ...d.dmModel, model: e.target.value } }))}
                    />
                  )}
                </div>
              )}
            </div>

            <ImageSection draft={draft.images} onChange={(images) => setDraft((d) => ({ ...d, images }))} />

            <h3 className="mt-6 mb-3 text-sm font-semibold text-ember">Ambience</h3>
            <div className="flex items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
              <div>
                <div className="text-sm">Background sound volume</div>
                <div className="text-xs text-muted">Each place plays a looping sound that fits it (tavern, forest, rain...). 0 turns it off.</div>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                className="w-32 accent-amber-500"
                value={draft.ambienceVolume}
                onChange={(e) => setDraft((d) => ({ ...d, ambienceVolume: Number(e.target.value) }))}
              />
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button className="btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button className="btn-primary" onClick={save}>
                Save
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function NumberField({ label, value, step, onChange }: { label: string; value: number; step: number; onChange: (v: number) => void }) {
  return (
    <div>
      <label className="label">{label}</label>
      <input
        type="number"
        className="field tabular-nums"
        step={step}
        value={value}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (!Number.isNaN(n)) onChange(n);
        }}
      />
    </div>
  );
}

const LENGTH_ORDER: ResponseLength[] = ["brief", "moderate", "long"];

function LengthPicker({ label, value, onChange }: { label: string; value: ResponseLength; onChange: (v: ResponseLength) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
      <div>
        <div className="text-sm">{label}</div>
        <div className="text-xs text-muted">{LENGTHS[value].hint} · up to {LENGTHS[value].maxTokens} tokens</div>
      </div>
      <div className="flex shrink-0 rounded-lg bg-ink-950/70 p-0.5 text-xs">
        {LENGTH_ORDER.map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => onChange(l)}
            className={`relative rounded-md px-3 py-1 transition ${value === l ? "text-ink-950" : "text-muted hover:text-parchment"}`}
          >
            {value === l && (
              <motion.span layoutId={`length-${label}`} className="absolute inset-0 rounded-md bg-ember" transition={{ type: "spring", stiffness: 500, damping: 35 }} />
            )}
            <span className="relative">{LENGTHS[l].label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? "bg-ember" : "bg-ink-600"}`}
    >
      <motion.span
        className="absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow"
        animate={{ x: checked ? 20 : 0 }}
        transition={{ type: "spring", stiffness: 600, damping: 35 }}
      />
    </button>
  );
}

const KIND_LABEL: Record<ImageKind, string> = { portrait: "Character portraits", icon: "Item icons", location: "Places", scene: "Scenes" };

function ImageSection({ draft, onChange }: { draft: ImageSettings; onChange: (v: ImageSettings) => void }) {
  const [checkpoints, setCheckpoints] = useState<string[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const set = (patch: Partial<ImageSettings>) => onChange({ ...draft, ...patch });
  const setSize = (k: ImageKind, w: number, h: number) =>
    set({ sizes: { ...draft.sizes, [k]: { width: Math.max(64, Math.min(2048, w || 64)), height: Math.max(64, Math.min(2048, h || 64)) } } });

  const test = async () => {
    setErr(null);
    try {
      setCheckpoints(await listCheckpoints(draft.url));
    } catch (e) {
      setCheckpoints(null);
      setErr((e instanceof Error ? e.message : String(e)) + " (Is ComfyUI running? launch.bat starts it.)");
    }
  };

  return (
    <>
      <h3 className="mt-6 mb-3 text-sm font-semibold text-ember">Pictures (ComfyUI)</h3>
      <div className="space-y-3">
        <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
          <div>
            <div className="text-sm">Make pictures</div>
            <div className="text-xs text-muted">Portraits, item icons, places and scenes, made on your GPU by a local ComfyUI.</div>
          </div>
          <Toggle checked={draft.enabled} onChange={(v) => set({ enabled: v })} />
        </label>
        {draft.enabled && (
          <>
            <div>
              <label className="label">ComfyUI address</label>
              <div className="flex gap-2">
                <input className="field" value={draft.url} onChange={(e) => set({ url: e.target.value })} />
                <button className="btn-ghost shrink-0" onClick={test}>
                  <PlugZap size={14} /> Test
                </button>
              </div>
              {err && <p className="mt-1 text-xs text-red-300">{err}</p>}
            </div>
            <div>
              <label className="label">Image model (checkpoint)</label>
              {checkpoints ? (
                <select className="field" value={draft.checkpoint} onChange={(e) => set({ checkpoint: e.target.value })}>
                  {!checkpoints.includes(draft.checkpoint) && <option value={draft.checkpoint}>{draft.checkpoint} (not found)</option>}
                  {checkpoints.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              ) : (
                <input className="field" placeholder="Press Test to pick from ComfyUI's models" value={draft.checkpoint} onChange={(e) => set({ checkpoint: e.target.value })} />
              )}
            </div>
            <div>
              <label className="label">Style</label>
              <div className="mb-2 grid grid-cols-4 gap-2">
                {STYLE_PRESETS.map((p) => {
                  const active = draft.style.trim() === p.style;
                  return (
                    <button
                      key={p.id}
                      title={p.style}
                      onClick={() => set({ style: p.style, avoid: p.avoid })}
                      className={`overflow-hidden rounded-xl bg-ink-950/60 text-left ring-2 transition ${active ? "ring-ember" : "ring-transparent hover:ring-white/15"}`}
                    >
                      <img src={`/styles/${p.id}.webp`} alt="" className="aspect-square w-full object-cover" />
                      <div className={`truncate px-1.5 py-1 text-center text-[11px] ${active ? "text-ember" : "text-muted"}`}>{p.title}</div>
                    </button>
                  );
                })}
              </div>
              <textarea className="field min-h-16" value={draft.style} onChange={(e) => set({ style: e.target.value })} />
            </div>
            <div>
              <label className="label">Avoid</label>
              <textarea className="field min-h-12" value={draft.avoid} onChange={(e) => set({ avoid: e.target.value })} />
            </div>
            <div className="grid grid-cols-4 gap-2">
              <NumberField label="Steps" value={draft.steps} step={1} onChange={(v) => set({ steps: Math.max(1, Math.round(v)) })} />
              <NumberField label="CFG" value={draft.cfg} step={0.5} onChange={(v) => set({ cfg: v })} />
              <div>
                <label className="label">Sampler</label>
                <input className="field" value={draft.sampler} onChange={(e) => set({ sampler: e.target.value })} />
              </div>
              <div>
                <label className="label">Scheduler</label>
                <input className="field" value={draft.scheduler} onChange={(e) => set({ scheduler: e.target.value })} />
              </div>
            </div>

            <div>
              <label className="label">Sizes (width × height)</label>
              <div className="space-y-1.5 rounded-xl border border-white/5 bg-ink-950/40 p-3">
                {(Object.keys(KIND_LABEL) as ImageKind[]).map((k) => {
                  const s = draft.sizes[k];
                  const g = generationSize(s);
                  return (
                    <div key={k} className="flex items-center gap-2 text-sm">
                      <span className="flex-1">{KIND_LABEL[k]}</span>
                      <input type="number" className="field w-20 px-2 py-1 text-center tabular-nums" value={s.width} onChange={(e) => setSize(k, Number(e.target.value), s.height)} />
                      <span className="text-muted">×</span>
                      <input type="number" className="field w-20 px-2 py-1 text-center tabular-nums" value={s.height} onChange={(e) => setSize(k, s.width, Number(e.target.value))} />
                      <button className="icon-btn" title="Swap landscape / portrait" onClick={() => setSize(k, s.height, s.width)}>
                        <ArrowLeftRight size={14} />
                      </button>
                      <span className="w-28 whitespace-nowrap text-right text-[11px] text-muted tabular-nums" title="Made at this size, then shrunk: the image model needs about 1024 px to draw well">
                        made at {g.width}×{g.height}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
              <div>
                <div className="text-sm">Backdrop blur</div>
                <div className="text-xs text-muted">How soft the place's picture is behind the story. 0 = sharp.</div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0}
                  max={24}
                  step={1}
                  className="w-32 accent-amber-500"
                  value={draft.backdropBlur}
                  onChange={(e) => set({ backdropBlur: Number(e.target.value) })}
                />
                <span className="w-9 text-right text-xs text-muted tabular-nums">{draft.backdropBlur}px</span>
              </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
              <div>
                <div className="text-sm">Swap the chat model out while drawing</div>
                <div className="text-xs text-muted">Unloads the chat model in LM Studio while pictures are made, then loads it back. Needed when the GPU can't hold both.</div>
              </div>
              <Toggle checked={draft.swapChatModel} onChange={(v) => set({ swapChatModel: v })} />
            </label>
          </>
        )}
      </div>
    </>
  );
}
