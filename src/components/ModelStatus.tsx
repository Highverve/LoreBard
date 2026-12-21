import { useEffect, useState } from "react";
import { Loader2, Wrench } from "lucide-react";
import { useStore } from "../store";
import { repairAll, watchChatModel } from "../lib/comfy";
import { modelLabel, useModelStatus } from "../lib/status";

/**
 * One line above the sidebar's tool buttons saying what the language model is
 * doing, so a slow reply can be told apart from a model still loading.
 */
export function ModelStatus() {
  const baseUrl = useStore((s) => s.settings.chatModel.baseUrl);
  const wanted = useStore((s) => s.settings.chatModel.model);
  const { loaded, offline, loading, working, painting, parked, speed, recovering } = useModelStatus();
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

  const name = modelLabel(loading ?? loaded?.[0] ?? wanted ?? "model");
  const fast = speed !== undefined ? ` · ${speed} tok/s` : "";
  const [text, color, pulse, title] = offline
    ? ["LM Studio offline", "text-rose-300", false, "Can't reach LM Studio. Is it running?"]
    : fixing && !loading
      ? ["Starting LM Studio and ComfyUI…", "text-amber-300", true, "Starting what isn't running and loading the chat model."]
    : recovering
      ? [`Speeding up: reloading ${name}…`, "text-amber-300", true, "The last reply was slow, so the model had spilled out of video memory. Freeing ComfyUI's memory and loading the model back."]
      : loading
      ? [`Loading ${name}…`, "text-amber-300", true, "LM Studio is loading the model into memory."]
      : painting
        ? [`Drawing${parked ? ` (${name} set aside)` : ""}…`, "text-violet-300", true, "ComfyUI is drawing. Replies wait until it's done."]
        : parked
          ? [`Pictures ready · ${name} loads on next reply`, "text-violet-300/80", false, "ComfyUI has the GPU, so more pictures start at once. The chat model is loaded back when something needs text (about 20 seconds)."]
        : loaded === undefined
          ? ["Checking the model…", "text-muted", true, ""]
          : !loaded.length
            ? ["No model loaded", "text-rose-300", false, "LM Studio has no model loaded. LoreBard loads it back on the next message."]
            : working
              ? [`Thinking: ${name}${fast}`, "text-sky-300", true, "The model is writing a reply or making a DM decision."]
              : [`Ready: ${name}${fast}`, "text-emerald-300", false, `Loaded: ${loaded.map(modelLabel).join(", ")}. Speed is from the last reply; well under 10 tok/s usually means the model spilled out of VRAM.`];

  // Something's down: offer to start it all (LM Studio's server, the chat model, ComfyUI).
  const broken = offline || (loaded !== undefined && !loaded.length && !parked && !loading);
  return (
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
    </div>
  );
}
