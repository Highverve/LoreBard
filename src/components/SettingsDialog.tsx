import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeftRight, AudioLines, BookOpen, Brain, CheckCircle2, Cpu, Image as ImageIcon, Loader2, Palette, PlugZap, Search, X, XCircle } from "lucide-react";
import type { Appearance, ImageKind, ImageSettings, ModelProfile, ResponseLength, Settings } from "../types";
import { generationSize, listCheckpoints } from "../lib/comfy";
import { StylePicker } from "./StylePicker";
import { defaultAppearance, LENGTHS } from "../lib/defaults";
import { AppearancePreview } from "./AppearancePreview";
import { useStore } from "../store";
import { listModels } from "../lib/llm";
import { isDesktop } from "../lib/storage";

type Status = { kind: "idle" } | { kind: "testing" } | { kind: "ok"; models: string[] } | { kind: "error"; message: string };

type SectionKey = "appearance" | "model" | "story" | "dm" | "pictures" | "sound";
const SECTIONS: { key: SectionKey; label: string; about: string; icon: typeof Cpu }[] = [
  { key: "model", label: "Language model", about: "The LM Studio server and the model that writes the story.", icon: Cpu },
  { key: "story", label: "Story", about: "How long replies are, what's allowed, and who you can play.", icon: BookOpen },
  { key: "dm", label: "Dungeon Master", about: "The pass after each reply that spots actions, rolls dice and runs the scene.", icon: Brain },
  { key: "appearance", label: "Appearance", about: "How the story looks on screen.", icon: Palette },
  { key: "pictures", label: "Pictures", about: "Portraits, icons, places and scenes, drawn by a local ComfyUI.", icon: ImageIcon },
  { key: "sound", label: "Sound", about: "Background sound for each place.", icon: AudioLines },
];

/** One setting: where it lives, the words a search matches, and how it draws. */
interface Item {
  id: string;
  section: SectionKey;
  /** Title, hint and other words to search by. */
  words: string;
  render: () => ReactNode;
}

const SECTION_KEY = "lorebard.settingsSection";

/** The idle times offered before drawing missing pictures, in minutes. */
const IDLE_TIMES = [0.25, 0.5, 1, 3, 5, 10, 15];
/** The offered time nearest to a saved one. */
const idleStep = (minutes: number) => IDLE_TIMES.reduce((best, t, i) => (Math.abs(t - minutes) < Math.abs(IDLE_TIMES[best] - minutes) ? i : best), 0);
const idleLabel = (minutes: number) => (minutes < 1 ? `${minutes * 60} s` : `${minutes} min`);

export function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const [draft, setDraft] = useState<Settings>(settings);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [section, setSectionState] = useState<SectionKey>(() => (localStorage.getItem(SECTION_KEY) as SectionKey) || "model");
  const setSection = (s: SectionKey) => {
    setSectionState(s);
    localStorage.setItem(SECTION_KEY, s);
    setQ("");
  };
  const [q, setQ] = useState("");
  // Pictures: ComfyUI's checkpoints once tested.
  const [checkpoints, setCheckpoints] = useState<string[] | null>(null);
  const [comfyErr, setComfyErr] = useState<string | null>(null);

  const wasOpen = useRef(false);
  useEffect(() => {
    const already = wasOpen.current;
    wasOpen.current = open;
    // Styles of your own are kept as you make them; the rest of the draft stays as it is.
    if (open && already) return setDraft((d) => ({ ...d, styles: settings.styles }));
    if (open) {
      setDraft(settings);
      setStatus({ kind: "idle" });
      setQ("");
    }
  }, [open, settings]);

  const model = draft.chatModel;
  const setModel = (patch: Partial<ModelProfile>) => setDraft((d) => ({ ...d, chatModel: { ...d.chatModel, ...patch } }));
  const look = draft.appearance;
  const setLook = (patch: Partial<Appearance>) => setDraft((d) => ({ ...d, appearance: { ...d.appearance, ...patch } }));
  const img = draft.images;
  const setImg = (patch: Partial<ImageSettings>) => setDraft((d) => ({ ...d, images: { ...d.images, ...patch } }));
  const setSize = (k: ImageKind, w: number, h: number) =>
    setImg({ sizes: { ...img.sizes, [k]: { width: Math.max(64, Math.min(2048, w || 64)), height: Math.max(64, Math.min(2048, h || 64)) } } });

  const test = async () => {
    setStatus({ kind: "testing" });
    try {
      const models = await listModels(model.baseUrl);
      setStatus({ kind: "ok", models });
    } catch (e) {
      setStatus({
        kind: "error",
        message: (e instanceof Error ? e.message : String(e)) + (isDesktop ? "" : " (In a plain browser, turn on CORS in LM Studio's server settings.)"),
      });
    }
  };
  const testComfy = async () => {
    setComfyErr(null);
    try {
      setCheckpoints(await listCheckpoints(img.url));
    } catch (e) {
      setCheckpoints(null);
      setComfyErr((e instanceof Error ? e.message : String(e)) + " (Is ComfyUI running? launch.bat starts it.)");
    }
  };

  const save = () => {
    setSettings(draft);
    onClose();
  };

  const modelList = status.kind === "ok" && status.models.length > 0 ? status.models : null;
  const picturesOff = !img.enabled;
  const needsPictures = (node: ReactNode) => (picturesOff ? <Disabled>Turn on “Make pictures” to set this.</Disabled> : node);

  const items: Item[] = [
    // Language model
    {
      id: "server",
      section: "model",
      words: "server url address lm studio test connect",
      render: () => (
        <div>
          <label className="label">LM Studio server URL</label>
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
      ),
    },
    {
      id: "model",
      section: "model",
      words: "model chat model identifier loaded",
      render: () => (
        <div>
          <label className="label">Model</label>
          {modelList ? (
            <select className="field" value={model.model} onChange={(e) => setModel({ model: e.target.value })}>
              <option value="">Whatever is loaded</option>
              {modelList.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          ) : (
            <input className="field" placeholder="Blank = whatever is loaded (press Test to list models)" value={model.model} onChange={(e) => setModel({ model: e.target.value })} />
          )}
        </div>
      ),
    },
    {
      id: "sampling",
      section: "model",
      words: "temperature top p context size sampling tokens",
      render: () => (
        <div>
          <div className="grid grid-cols-3 gap-3">
            <NumberField label="Temperature" step={0.05} value={model.temperature} onChange={(v) => setModel({ temperature: v })} />
            <NumberField label="Top P" step={0.05} value={model.topP} onChange={(v) => setModel({ topP: v })} />
            <NumberField label="Context size" step={1024} value={model.contextSize} onChange={(v) => setModel({ contextSize: v })} />
          </div>
          <p className="mt-1.5 text-xs text-muted">Set Context size to match the context length you load the model with in LM Studio.</p>
        </div>
      ),
    },

    // Story
    {
      id: "length-characters",
      section: "story",
      words: "response length reply characters brief moderate long tokens",
      render: () => <LengthPicker label="Character replies" value={draft.characterLength} onChange={(v) => setDraft((d) => ({ ...d, characterLength: v }))} />,
    },
    {
      id: "length-narrator",
      section: "story",
      words: "response length narrator brief moderate long tokens",
      render: () => <LengthPicker label="Narrator" value={draft.narratorLength} onChange={(v) => setDraft((d) => ({ ...d, narratorLength: v }))} />,
    },
    {
      id: "play-anyone",
      section: "story",
      words: "play as anyone take over characters group player",
      render: () => (
        <ToggleRow title="Play as anyone" hint="Off = you can only take over characters in your group." checked={draft.playAnyone} onChange={(v) => setDraft((d) => ({ ...d, playAnyone: v }))} />
      ),
    },

    // Dungeon Master
    {
      id: "dm-resolve",
      section: "dm",
      words: "resolve actions automatically spells items damage checks dice rolls engine",
      render: () => (
        <ToggleRow
          title="Resolve actions automatically"
          hint="After each reply, the DM spots spells, items, damage and checks; the engine rolls and applies them."
          checked={draft.dmResolveActions}
          onChange={(v) => setDraft((d) => ({ ...d, dmResolveActions: v }))}
        />
      ),
    },
    {
      id: "dm-decide",
      section: "dm",
      words: "decide first roll before writing game ai fight combat choose action dice needs flee heal",
      render: () => (
        <ToggleRow
          title="Decide and roll before writing"
          hint="In a fight, or when someone is badly hurt, characters and creatures choose what to do and the dice fall first, so the reply is written knowing how it went. Off = the dice follow the reply. Needs the setting above."
          checked={draft.decideFirst}
          onChange={(v) => setDraft((d) => ({ ...d, decideFirst: v }))}
        />
      ),
    },
    {
      id: "companions-loot",
      section: "dm",
      words: "companions party group loot take items chest gear potions share",
      render: () => (
        <ToggleRow
          title="Companions take loot"
          hint="Once you're done with a chest, a body or the ground, your companions take better gear that suits them, a potion if they have none, and an even share of the coins."
          checked={draft.companionsLoot}
          onChange={(v) => setDraft((d) => ({ ...d, companionsLoot: v }))}
        />
      ),
    },
    {
      id: "contest-rounds",
      section: "dm",
      words: "contest rounds sparring match debate trial length random",
      render: () => (
        <div className="flex items-center gap-4 py-2">
          <div className="min-w-0 flex-1">
            <div className="text-sm text-parchment">Rounds in a contest</div>
            <div className="text-xs text-muted">Sparring, debates, trials: each lasts one of the lengths picked here, at random. Pick one to always have that.</div>
          </div>
          <div className="flex gap-1">
            {[3, 5, 7].map((n) => {
              const list = draft.contestRounds ?? [3, 5, 7];
              const on = list.includes(n);
              return (
                <button key={n} type="button" aria-pressed={on} disabled={on && list.length === 1} title={on && list.length === 1 ? "At least one" : undefined} onClick={() => setDraft((d) => ({ ...d, contestRounds: on ? list.filter((x) => x !== n) : [...list, n].sort((a, b) => a - b) }))} className={`rounded-lg border px-2.5 py-1 text-xs transition ${on ? "border-ember/50 bg-ember/10 text-amber-100" : "border-white/10 text-muted hover:text-parchment"}`}>
                  {n}
                </button>
              );
            })}
          </div>
        </div>
      ),
    },
    {
      id: "dm-turns",
      section: "dm",
      words: "dm decides who speaks turns context characters",
      render: () => (
        <ToggleRow
          title="DM decides who speaks"
          hint="For “Context” characters when several are in a scene. Off = they reply only when named."
          checked={draft.dmDecideTurns}
          onChange={(v) => setDraft((d) => ({ ...d, dmDecideTurns: v }))}
        />
      ),
    },
    {
      id: "dm-replies",
      section: "dm",
      words: "replies per turn maximum follow-up messages answers limit narrator characters speak",
      render: () => <SliderRow title="Replies per turn" hint="How many messages can follow yours, the narrator's too. Whoever you speak to always answers." min={1} max={8} step={1} value={draft.repliesPerTurn} shown={`${draft.repliesPerTurn}`} onChange={(v) => setDraft((d) => ({ ...d, repliesPerTurn: v }))} />,
    },
    {
      id: "dm-furnish",
      section: "dm",
      words: "objects furnish places arrival chests doors torches environment things",
      render: () => (
        <ToggleRow
          title="Furnish places on arrival"
          hint="The first time a story comes to a place with no objects of its own, the DM notes a few that stand there: a chest, a torch, a door. Takes about ten seconds, once for each place. Off = only a place's own objects, and those the story brings up."
          checked={draft.furnish}
          onChange={(v) => setDraft((d) => ({ ...d, furnish: v }))}
        />
      ),
    },
    {
      id: "dm-errands",
      section: "dm",
      words: "errands small quests places arrival notice letter discover hidden",
      render: () => (
        <ToggleRow
          title="Errands at new places"
          hint="Each place a story newly comes to has a small quest or two waiting: a worried face, a notice on a wall, a letter in a crate. You hear of it once you talk to the right person or look at the right thing."
          checked={draft.placeErrands}
          onChange={(v) => setDraft((d) => ({ ...d, placeErrands: v }))}
        />
      ),
    },
    {
      id: "dm-promote",
      section: "dm",
      words: "promote crowd members background figures save as character talk interact times",
      render: () => (
        <div className="space-y-1">
          <ToggleRow
            title="Promote crowd members"
            hint="Someone in the background becomes a full character of the world once you've dealt with them a few times. What the story says of them on its own doesn't count."
            checked={draft.promoteCrowd}
            onChange={(v) => setDraft((d) => ({ ...d, promoteCrowd: v }))}
          />
          {draft.promoteCrowd && (
            <div className="flex items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 px-3 py-2 text-xs text-muted">
              Times you speak to or of them first
              <input
                type="number"
                min={1}
                max={20}
                className="field w-16 px-2 py-1 text-center tabular-nums"
                value={draft.promoteAfter ?? 3}
                onChange={(e) => setDraft((d) => ({ ...d, promoteAfter: Math.max(1, Math.min(20, Number(e.target.value) || 3)) }))}
              />
            </div>
          )}
        </div>
      ),
    },
    {
      id: "dm-model",
      section: "dm",
      words: "separate dm model mistral nemo identifier second model",
      render: () => (
        <div className="space-y-2">
          <ToggleRow
            title="Separate DM model"
            hint="e.g. a Mistral Nemo 12B loaded alongside. Off = the chat model also plays DM."
            checked={draft.dmModel !== null}
            onChange={(v) => setDraft((d) => ({ ...d, dmModel: v ? { ...d.chatModel, model: "", maxTokens: 500 } : null }))}
          />
          {draft.dmModel && (
            <div className="pl-3">
              <label className="label">DM model identifier</label>
              {modelList ? (
                <select className="field" value={draft.dmModel.model} onChange={(e) => setDraft((d) => ({ ...d, dmModel: d.dmModel && { ...d.dmModel, model: e.target.value } }))}>
                  <option value="">Same as loaded</option>
                  {modelList.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  className="field"
                  placeholder="Press Test under Language model to pick from LM Studio's models"
                  value={draft.dmModel.model}
                  onChange={(e) => setDraft((d) => ({ ...d, dmModel: d.dmModel && { ...d.dmModel, model: e.target.value } }))}
                />
              )}
            </div>
          )}
        </div>
      ),
    },

    // Appearance
    {
      id: "look-preview",
      section: "appearance",
      words: "appearance preview reset defaults look theme",
      render: () => <AppearancePreview look={look} onReset={() => setLook(defaultAppearance())} />,
    },
    {
      id: "panel-layout",
      section: "appearance",
      words: "panels layout sections windows popped width reset default",
      render: () => (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
          <div className="text-sm">Panels in an adventure</div>
          <button className="btn-ghost shrink-0 border border-white/8 text-xs" disabled={!draft.panels} onClick={() => setDraft((d) => ({ ...d, panels: undefined }))}>
            Reset layout
          </button>
        </div>
      ),
    },
    {
      id: "message-opacity",
      section: "appearance",
      words: "message background opacity bubble transparent solid",
      render: () => <SliderRow title="Message background" hint="How solid message bubbles are. Higher is easier to read over a bright backdrop." min={0} max={1} step={0.05} value={look.messageOpacity} shown={`${Math.round(look.messageOpacity * 100)}%`} onChange={(v) => setLook({ messageOpacity: v })} />,
    },
    {
      id: "narration-background",
      section: "appearance",
      words: "narrator narration background bubble",
      render: () => <ToggleRow title="Background behind narration" hint="Gives the narrator a bubble too, as solid as the messages." checked={look.narrationBackground} onChange={(v) => setLook({ narrationBackground: v })} />,
    },
    {
      id: "neutral-colors",
      section: "appearance",
      words: "neutral bubble colors black white gray grayscale actions chips",
      render: () => <ToggleRow title="Neutral bubble colors" hint="Bubbles, *actions* and effect tags turn gray, as bright as before. Names keep their color." checked={look.neutralColors} onChange={(v) => setLook({ neutralColors: v })} />,
    },
    {
      id: "highlight-names",
      section: "appearance",
      words: "highlight names colored text people items places",
      render: () => <ToggleRow title="Highlight names" hint="People, items and places the game knows stand out in color in the story." checked={look.highlightNames} onChange={(v) => setLook({ highlightNames: v })} />,
    },
    {
      id: "chronicle",
      section: "appearance",
      words: "chronicle day summary recap dream",
      render: () => <ToggleRow title="Open the Chronicle at a day's end" hint="Each day of an adventure is told in a paragraph once it's over. Off: it's still written, and the moon button above the story opens it." checked={look.showChronicle} onChange={(v) => setLook({ showChronicle: v })} />,
    },
    {
      id: "show-backdrop",
      section: "appearance",
      words: "show backdrop background picture place",
      render: () => <ToggleRow title="Show the backdrop" hint="The place’s picture behind the story." checked={look.showBackdrop} onChange={(v) => setLook({ showBackdrop: v })} />,
    },
    {
      id: "backdrop-strength",
      section: "appearance",
      words: "backdrop strength brightness opacity background picture",
      render: () => (look.showBackdrop ? <SliderRow title="Backdrop strength" hint="How strongly the picture shows through." min={0.1} max={1} step={0.05} value={look.backdropStrength} shown={`${Math.round(look.backdropStrength * 100)}%`} onChange={(v) => setLook({ backdropStrength: v })} /> : <Disabled>Turn on “Show the backdrop” to set this.</Disabled>),
    },
    {
      id: "backdrop-blur",
      section: "appearance",
      words: "backdrop blur background soft",
      render: () => (look.showBackdrop ? <SliderRow title="Backdrop blur" hint="How soft the picture is. 0 = sharp." min={0} max={24} step={1} value={look.backdropBlur} shown={`${look.backdropBlur}px`} onChange={(v) => setLook({ backdropBlur: v })} /> : <Disabled>Turn on “Show the backdrop” to set this.</Disabled>),
    },
    {
      id: "weather-effects",
      section: "appearance",
      words: "weather effects rain snow fog particles background climate",
      render: () => <ToggleRow title="Show weather effects" hint="Rain, snow, mist and so on, between the backdrop and the story. None in interiors, or with Reduce motion on." checked={look.weatherEffects} onChange={(v) => setLook({ weatherEffects: v })} />,
    },
    {
      id: "weather-strength",
      section: "appearance",
      words: "weather effects strength subtle opacity rain snow particles",
      render: () => (look.weatherEffects ? <SliderRow title="Weather strength" hint="How clearly the weather shows." min={0.1} max={1} step={0.05} value={look.weatherStrength} shown={`${Math.round(look.weatherStrength * 100)}%`} onChange={(v) => setLook({ weatherStrength: v })} /> : <Disabled>Turn on “Show weather effects” to set this.</Disabled>),
    },
    {
      id: "temperature-unit",
      section: "appearance",
      words: "temperature unit celsius fahrenheit degrees weather",
      render: () => (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
          <div>
            <div className="text-sm">Temperature</div>
            <div className="text-xs text-muted">For worlds without a scale of their own (Climate tab).</div>
          </div>
          <div className="flex shrink-0 gap-1 rounded-lg bg-ink-950/60 p-1">
            {(["F", "C"] as const).map((u) => (
              <button key={u} onClick={() => setLook({ temperature: u })} className={`rounded-md px-3 py-1 text-sm transition ${look.temperature === u ? "bg-white/10 text-ember" : "text-muted hover:text-parchment"}`}>
                °{u}
              </button>
            ))}
          </div>
        </div>
      ),
    },
    {
      id: "text-size",
      section: "appearance",
      words: "text size font bigger smaller",
      render: () => <SliderRow title="Story text size" hint="For messages and narration." min={13} max={24} step={0.5} value={look.textSize} shown={`${look.textSize}px`} onChange={(v) => setLook({ textSize: v })} />,
    },
    {
      id: "story-font",
      section: "appearance",
      words: "font typeface serif sans text",
      render: () => (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
          <div>
            <div className="text-sm">Story font</div>
            <div className="text-xs text-muted">Book-like, or the plain one the rest of the app uses.</div>
          </div>
          <div className="flex shrink-0 gap-1 rounded-lg bg-ink-950/60 p-1">
            {(["serif", "sans"] as const).map((f) => (
              <button key={f} onClick={() => setLook({ font: f })} className={`rounded-md px-3 py-1 text-sm transition ${f === "serif" ? "font-serif" : "font-sans"} ${look.font === f ? "bg-white/10 text-ember" : "text-muted hover:text-parchment"}`}>
                {f === "serif" ? "Book" : "Plain"}
              </button>
            ))}
          </div>
        </div>
      ),
    },
    {
      id: "story-width",
      section: "appearance",
      words: "story width column wide narrow",
      render: () => <SliderRow title="Story width" hint="The widest the story and the message box get." min={600} max={1600} step={20} value={look.storyWidth} shown={`${look.storyWidth}px`} onChange={(v) => setLook({ storyWidth: v })} />,
    },
    {
      id: "show-portraits",
      section: "appearance",
      words: "portraits avatars faces beside messages",
      render: () => <ToggleRow title="Portraits beside messages" hint="Off leaves more room for text; names still show." checked={look.showPortraits} onChange={(v) => setLook({ showPortraits: v })} />,
    },
    {
      id: "reduce-motion",
      section: "appearance",
      words: "reduce motion animation movement",
      render: () => <ToggleRow title="Reduce motion" hint="Fades instead of slides and springs." checked={look.reduceMotion} onChange={(v) => setLook({ reduceMotion: v })} />,
    },
    {
      id: "recent-messages",
      section: "appearance",
      words: "recent messages loaded shown older scroll history performance",
      render: () => <SliderRow title="Messages kept on screen" hint="Older ones come back as you scroll up." min={10} max={100} step={5} value={look.recentMessages} shown={String(look.recentMessages)} onChange={(v) => setLook({ recentMessages: v })} />,
    },

    // Pictures
    {
      id: "pictures-on",
      section: "pictures",
      words: "make pictures images comfyui gpu portraits icons enable",
      render: () => (
        <ToggleRow title="Make pictures" hint="Portraits, item icons, places and scenes, made on your GPU by a local ComfyUI." checked={img.enabled} onChange={(v) => setImg({ enabled: v })} />
      ),
    },
    {
      id: "comfy-url",
      section: "pictures",
      words: "comfyui address url test connect",
      render: () =>
        needsPictures(
          <div>
            <label className="label">ComfyUI address</label>
            <div className="flex gap-2">
              <input className="field" value={img.url} onChange={(e) => setImg({ url: e.target.value })} />
              <button className="btn-ghost shrink-0 border border-white/8" onClick={testComfy}>
                <PlugZap size={14} /> Test
              </button>
            </div>
            {comfyErr && <p className="mt-1 text-xs text-red-300">{comfyErr}</p>}
            {checkpoints && !comfyErr && (
              <div className="mt-1.5 flex items-center gap-1.5 text-xs text-emerald-400">
                <CheckCircle2 size={13} /> Connected: {checkpoints.length} checkpoint(s)
              </div>
            )}
          </div>,
        ),
    },
    {
      id: "comfy-folder",
      section: "pictures",
      words: "comfyui folder install path start portable",
      render: () =>
        needsPictures(
          <div>
            <label className="label">ComfyUI folder</label>
            <input
              className="field"
              value={img.comfyFolder ?? ""}
              placeholder="Blank = %USERPROFILE%\Applications\AI\Software\ComfyUI\ComfyUI_windows_portable"
              onChange={(e) => setImg({ comfyFolder: e.target.value })}
            />
            <p className="mt-1 text-xs text-muted">The portable folder (the one holding python_embeded). LoreBard starts ComfyUI from here when a picture needs it and it isn't running.</p>
          </div>,
        ),
    },
    {
      id: "checkpoint",
      section: "pictures",
      words: "image model checkpoint",
      render: () =>
        needsPictures(
          <div>
            <label className="label">Image model (checkpoint)</label>
            {checkpoints ? (
              <select className="field" value={img.checkpoint} onChange={(e) => setImg({ checkpoint: e.target.value })}>
                {!checkpoints.includes(img.checkpoint) && <option value={img.checkpoint}>{img.checkpoint} (not found)</option>}
                {checkpoints.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            ) : (
              <input className="field" placeholder="Press Test to pick from ComfyUI's models" value={img.checkpoint} onChange={(e) => setImg({ checkpoint: e.target.value })} />
            )}
          </div>,
        ),
    },
    {
      id: "style",
      section: "pictures",
      words: "style art preset look prompt avoid negative never own test",
      render: () =>
        needsPictures(
          <div>
            <label className="label">Style</label>
            <p className="mb-2 text-xs text-muted">For worlds without a style of their own (set in the Worlds tab).</p>
            <StylePicker value={img} onChange={({ style, avoid }) => setImg({ style, avoid })} />
          </div>,
        ),
    },
    {
      id: "image-sampling",
      section: "pictures",
      words: "steps cfg sampler scheduler",
      render: () =>
        needsPictures(
          <div className="grid grid-cols-4 gap-2">
            <NumberField label="Steps" value={img.steps} step={1} onChange={(v) => setImg({ steps: Math.max(1, Math.round(v)) })} />
            <NumberField label="CFG" value={img.cfg} step={0.5} onChange={(v) => setImg({ cfg: v })} />
            <div>
              <label className="label">Sampler</label>
              <input className="field" value={img.sampler} onChange={(e) => setImg({ sampler: e.target.value })} />
            </div>
            <div>
              <label className="label">Scheduler</label>
              <input className="field" value={img.scheduler} onChange={(e) => setImg({ scheduler: e.target.value })} />
            </div>
          </div>,
        ),
    },
    {
      id: "sizes",
      section: "pictures",
      words: "sizes width height portraits icons places scenes resolution",
      render: () =>
        needsPictures(
          <div>
            <label className="label">Sizes (width × height)</label>
            <div className="space-y-1.5 rounded-xl border border-white/5 bg-ink-950/40 p-3">
              {(Object.keys(KIND_LABEL) as ImageKind[]).map((k) => {
                const s = img.sizes[k];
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
          </div>,
        ),
    },
    {
      id: "swap",
      section: "pictures",
      words: "swap unload chat model while drawing gpu vram memory",
      render: () =>
        needsPictures(
          <ToggleRow
            title="Swap the chat model out while drawing"
            hint="Unloads the chat model in LM Studio while pictures are made, then loads it back. Needed when the GPU can't hold both."
            checked={img.swapChatModel}
            onChange={(v) => setImg({ swapChatModel: v })}
          />,
        ),
    },
    {
      id: "idle-draw",
      section: "pictures",
      words: "idle automatic draw missing icons portraits places creatures items background inactive",
      render: () =>
        needsPictures(
          <ToggleRow
            title="Draw missing pictures while idle"
            hint="When the chat model hasn't been used for a while, draws whatever the active world has no picture for: characters, places, creatures, items and the world itself, and in your adventure, places found and things carried. A message you send waits for the picture being drawn, then the chat model loads back."
            checked={img.idleDraw}
            onChange={(v) => setImg({ idleDraw: v })}
          />,
        ),
    },
    {
      id: "idle-minutes",
      section: "pictures",
      words: "idle wait minutes time inactive draw missing",
      render: () =>
        picturesOff || !img.idleDraw ? (
          <Disabled>Turn on “Draw missing pictures while idle” to set how long to wait.</Disabled>
        ) : (
          <SliderRow title="Idle time before drawing" hint="Typing counts as activity too." min={0} max={IDLE_TIMES.length - 1} step={1} value={idleStep(img.idleMinutes)} shown={idleLabel(IDLE_TIMES[idleStep(img.idleMinutes)])} onChange={(v) => setImg({ idleMinutes: IDLE_TIMES[v] })} />
        ),
    },

    // Sound
    {
      id: "ambience",
      section: "sound",
      words: "ambience background sound volume audio loop",
      render: () => (
        <SliderRow
          title="Background sound volume"
          hint="Each place plays a looping sound that fits it (tavern, forest, rain...). 0 turns it off."
          min={0}
          max={1}
          step={0.05}
          value={draft.ambienceVolume}
          shown={`${Math.round(draft.ambienceVolume * 100)}%`}
          onChange={(v) => setDraft((d) => ({ ...d, ambienceVolume: v }))}
        />
      ),
    },
    {
      id: "music",
      section: "sound",
      words: "music volume audio track jingle combat quest",
      render: () => (
        <SliderRow
          title="Music volume"
          hint="Music plays during fights, and when a fight or a quest takes a turn. Choose the tracks on the Audio page. 0 turns it off."
          min={0}
          max={1}
          step={0.05}
          value={draft.musicVolume}
          shown={`${Math.round(draft.musicVolume * 100)}%`}
          onChange={(v) => setDraft((d) => ({ ...d, musicVolume: v }))}
        />
      ),
    },
  ];

  // A search shows matches from every section; otherwise the picked section.
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (it: Item) => words.every((w) => `${it.words} ${SECTIONS.find((s) => s.key === it.section)?.label ?? ""}`.toLowerCase().includes(w));
  const found = useMemo(() => (words.length ? items.filter(matches) : []), [q, draft, status, checkpoints, comfyErr]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = (key: SectionKey) => found.filter((i) => i.section === key).length;
  const shownSections = words.length ? SECTIONS.filter((s) => counts(s.key) > 0) : SECTIONS.filter((s) => s.key === section);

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
            className="panel flex h-[min(780px,100%)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl"
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 400, damping: 32 }}
          >
            <header className="flex items-center gap-4 border-b border-white/6 px-5 py-3">
              <h2 className="font-display text-xl">Settings</h2>
              <div className="relative ml-auto w-72">
                <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
                <input autoFocus className="field py-1.5 pl-7 text-sm" placeholder="Search settings…" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              <button className="icon-btn" onClick={onClose} title="Close without saving">
                <X size={16} />
              </button>
            </header>

            <div className="flex min-h-0 flex-1">
              <nav className="w-56 shrink-0 space-y-0.5 border-r border-white/6 p-2">
                {SECTIONS.map((s) => {
                  const Icon = s.icon;
                  const active = !words.length && section === s.key;
                  const n = counts(s.key);
                  return (
                    <button
                      key={s.key}
                      onClick={() => setSection(s.key)}
                      className={`relative flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition ${active ? "bg-white/7 text-parchment" : "text-muted hover:bg-white/4 hover:text-parchment"} ${words.length && !n ? "opacity-40" : ""}`}
                    >
                      {active && <motion.div layoutId="settings-section" className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-ember" />}
                      <Icon size={15} className={active ? "text-ember" : ""} />
                      <span className="flex-1">{s.label}</span>
                      {words.length > 0 && n > 0 && <span className="text-xs tabular-nums text-ember">{n}</span>}
                    </button>
                  );
                })}
              </nav>

              <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
                {shownSections.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted">
                    <Search size={24} />
                    <p>No settings match “{q.trim()}”.</p>
                  </div>
                ) : (
                  shownSections.map((s) => (
                    <section key={s.key} className="mb-8 last:mb-0">
                      <h3 className="font-display text-lg text-parchment">{s.label}</h3>
                      <p className="mb-4 text-xs text-muted">{s.about}</p>
                      <div className="space-y-3">
                        {(words.length ? found : items)
                          .filter((i) => i.section === s.key)
                          .map((i) => (
                            <div key={i.id} className={i.id === "look-preview" ? "sticky -top-5 z-10 bg-ink-900 pt-1" : ""}>
                              {i.render()}
                            </div>
                          ))}
                      </div>
                    </section>
                  ))
                )}
              </div>
            </div>

            <footer className="flex justify-end gap-2 border-t border-white/6 px-5 py-3">
              <button className="btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button className="btn-primary" onClick={save}>
                Save
              </button>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const KIND_LABEL: Record<ImageKind, string> = { portrait: "Character portraits", icon: "Item icons", location: "Places", scene: "Scenes" };

/** A setting greyed out until another one turns it on. */
function Disabled({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-white/8 px-3 py-2 text-xs text-muted">{children}</div>;
}

function ToggleRow({ title, hint, checked, onChange }: { title: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
      <div>
        <div className="text-sm">{title}</div>
        <div className="text-xs text-muted">{hint}</div>
      </div>
      <Toggle checked={checked} onChange={onChange} />
    </label>
  );
}

function SliderRow({ title, hint, min, max, step, value, shown, onChange }: { title: string; hint: string; min: number; max: number; step: number; value: number; shown: string; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-white/5 bg-ink-950/40 p-3">
      <div>
        <div className="text-sm">{title}</div>
        <div className="text-xs text-muted">{hint}</div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <input type="range" min={min} max={max} step={step} className="w-36 accent-amber-500" value={value} onChange={(e) => onChange(Number(e.target.value))} />
        <span className="w-12 text-right text-xs text-muted tabular-nums">{shown}</span>
      </div>
    </div>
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
        <div className="text-xs text-muted">
          {LENGTHS[value].hint} · up to {LENGTHS[value].maxTokens} tokens
        </div>
      </div>
      <div className="flex shrink-0 rounded-lg bg-ink-950/70 p-0.5 text-xs">
        {LENGTH_ORDER.map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => onChange(l)}
            className={`relative rounded-md px-3 py-1 transition ${value === l ? "text-ink-950" : "text-muted hover:text-parchment"}`}
          >
            {value === l && <motion.span layoutId={`length-${label}`} className="absolute inset-0 rounded-md bg-ember" transition={{ type: "spring", stiffness: 500, damping: 35 }} />}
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
      <motion.span className="absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow" animate={{ x: checked ? 20 : 0 }} transition={{ type: "spring", stiffness: 600, damping: 35 }} />
    </button>
  );
}
