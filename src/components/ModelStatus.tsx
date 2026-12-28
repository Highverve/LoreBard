import { useEffect, useState } from "react";
import { Loader2, Power, RotateCw, Wrench } from "lucide-react";
import { useStore } from "../store";
import { reloadNow, repairAll, unloadNow, watchChatModel } from "../lib/comfy";
import { modelLabel, useModelStatus } from "../lib/status";
import { SpeedGraph } from "./SpeedGraph";

/**
 * One line above the sidebar's tool buttons saying what the language model is
 * doing, so a slow reply can be told apart from a model still loading.
 */
export function ModelStatus() {
  const baseUrl = useStore((s) => s.settings.chatModel.baseUrl);
  const wanted = useStore((s) => s.settings.chatModel.model);
  const { loaded, offline, loading, working, painting, parked, recovering, unloading, unloaded, idleDraw, idleProblem } = useModelStatus();
  useEffect(() => watchChatModel(baseUrl), [baseUrl]);
  const [fixing, setFixing] = useState(false);
  const fix = async () => {
    setFixing(true);
    try {
      const problems = await repairAll(useStore.getState().settings);
      useStore.getState().setError(problems.length ? problems.join(" ") : null);
    } finally {
      setFixing(false);
    }
  };

  const [asked, setAsked] = useState(false);
  const reload = async () => {
    setAsked(true);
    try {
      const problem = await reloadNow();
      if (problem) useStore.getState().setError(problem);
    } catch (err) {
      useStore.getState().setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAsked(false);
    }
  };

  const unload = () => unloadNow().catch((err) => useStore.getState().setError(err instanceof Error ? err.message : String(err)));

  const name = modelLabel(loading ?? loaded?.[0] ?? wanted ?? "model");
  const [text, color, pulse, title] = offline
    ? ["LM Studio offline", "text-rose-300", false, "Can't reach LM Studio. Is it running?"]
    : fixing && !loading
      ? ["Starting LM Studio and ComfyUI…", "text-amber-300", true, "Starting what isn't running and loading the chat model."]
    : unloading
      ? working
        ? [`Unloading ${name} after this reply…`, "text-amber-300", true, "The model is unloaded as soon as the reply being written is done."]
        : [`Unloading ${name}…`, "text-amber-300", true, "Taking the model out of memory."]
    : recovering
      ? working
        ? [`Reloading ${name} after this reply…`, "text-amber-300", true, "The model is reloaded as soon as the reply being written is done."]
        : [`Reloading ${name}…`, "text-amber-300", true, "Freeing ComfyUI's video memory and loading the model back, so as much of it as possible fits on the graphics card."]
      : loading
      ? [`Loading ${name}…`, "text-amber-300", true, "LM Studio is loading the model into memory."]
      : idleDraw
        ? [idleDraw, "text-violet-300", true, `${idleDraw} Drawing what has no picture yet while nothing else is going on. Sending a message stops it after this picture; the rest are drawn next time.`]
      : painting
        ? [`Drawing${parked ? ` (${name} set aside)` : ""}…`, "text-violet-300", true, "ComfyUI is drawing. Replies wait until it's done."]
        : parked
          ? [`Pictures ready · ${name} loads on next reply`, "text-violet-300/80", false, "ComfyUI has the GPU, so more pictures start at once. The chat model is loaded back when something needs text (about 20 seconds)."]
        : loaded === undefined
          ? ["Checking the model…", "text-muted", true, ""]
          : !loaded.length && unloaded
            ? ["Model unloaded", "text-muted", false, "You unloaded the chat model. It's loaded back on the next message, or with the button."]
          : !loaded.length
            ? ["No model loaded", "text-rose-300", false, "LM Studio has no model loaded. LoreBard loads it back on the next message."]
            : working
              ? [`Thinking: ${name}`, "text-sky-300", true, "The model is writing a reply or making a DM decision."]
              : [`Ready: ${name}`, "text-emerald-300", false, `Loaded: ${loaded.map(modelLabel).join(", ")}`];

  // Something's down: offer to start it all (LM Studio's server, the chat model, ComfyUI).
  const broken = offline || (loaded !== undefined && !loaded.length && !unloaded && !parked && !loading);
  const canReload = !broken && !fixing && !loading && !recovering && !unloading && !painting && !idleDraw && loaded !== undefined;
  return (
    <>
    {idleProblem && !idleDraw && (
      <div className="line-clamp-4 px-3 pb-1 text-center text-[11px] leading-snug text-amber-300/90" title={idleProblem}>
        Couldn't draw while idle. {idleProblem}
      </div>
    )}
    <div className={`flex items-center justify-center gap-1.5 truncate px-2 pb-1 text-center text-[11px] ${color}`} title={title}>
      <span className={`size-1.5 shrink-0 rounded-full bg-current ${pulse ? "animate-pulse" : ""}`} />
      <span className="truncate">{text}</span>
      {(broken || fixing) && (
        <button
          className="flex shrink-0 items-center gap-1 rounded-full bg-white/8 px-2 py-0.5 text-parchment hover:bg-white/15 disabled:opacity-60"
          disabled={fixing}
          onClick={fix}
          title="Start LM Studio's server and load the chat model, and start ComfyUI if pictures are on"
        >
          {fixing ? <Loader2 size={10} className="animate-spin" /> : <Wrench size={10} />} Fix it
        </button>
      )}
      {canReload && !asked && !!loaded?.length && (
        <button
          className="shrink-0 rounded-full p-1 text-muted hover:bg-white/10 hover:text-parchment"
          onClick={unload}
          aria-label="Unload the chat model"
          title="Unload the chat model: frees its memory for something else. A reply being written is finished first, and the next message loads it back (about 20 seconds)."
        >
          <Power size={11} />
        </button>
      )}
      {(canReload || asked) && (
        <button
          className="shrink-0 rounded-full p-1 text-muted hover:bg-white/10 hover:text-parchment disabled:opacity-60"
          disabled={asked}
          onClick={reload}
          aria-label={unloaded ? "Load the chat model" : "Reload the chat model"}
          title={unloaded ? "Load the chat model back. Takes about 20 seconds." : "Reload the chat model: frees ComfyUI's video memory and loads the model fresh, for when replies get slow. Takes about 20 seconds; a reply being written is finished first."}
        >
          <RotateCw size={11} className={asked ? "animate-spin" : ""} />
        </button>
      )}
    </div>
    <SpeedGraph />
    </>
  );
}
