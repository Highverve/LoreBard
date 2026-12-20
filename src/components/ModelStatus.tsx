import { useEffect } from "react";
import { useStore } from "../store";
import { watchChatModel } from "../lib/comfy";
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

  const name = modelLabel(loading ?? loaded?.[0] ?? wanted ?? "model");
  const fast = speed !== undefined ? ` · ${speed} tok/s` : "";
  const [text, color, pulse, title] = offline
    ? ["LM Studio offline", "text-rose-300", false, "Can't reach LM Studio. Is it running?"]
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

  return (
    <div className={`flex items-center justify-center gap-1.5 truncate px-2 pb-1 text-center text-[11px] ${color}`} title={title}>
      <span className={`size-1.5 shrink-0 rounded-full bg-current ${pulse ? "animate-pulse" : ""}`} />
      <span className="truncate">{text}</span>
    </div>
  );
}
