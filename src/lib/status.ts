/**
 * What the language model is doing right now, for the status line in the
 * sidebar: loading, busy with a request, set aside while a picture is drawn,
 * or idle and ready. The model code reports into this; nothing here talks to
 * LM Studio itself (see watchChatModel in comfy.ts).
 */
import { create } from "zustand";

interface ModelStatus {
  /** What LM Studio has loaded, from the last check (undefined = not checked yet). */
  loaded?: string[];
  /** LM Studio couldn't be reached on the last check. */
  offline: boolean;
  /** Name of a model being loaded by this page, if any. */
  loading?: string;
  /** Requests to the model in flight. */
  working: number;
  /** Pictures are being drawn. */
  painting: boolean;
  /** The chat model is unloaded so ComfyUI has the GPU; it's loaded back for the next reply. */
  parked: boolean;
  /** Tokens per second of the last streamed reply. */
  speed?: number;
  /** Freeing video memory and reloading the model after a slow reply. */
  recovering: boolean;
}

export const useModelStatus = create<ModelStatus>(() => ({ offline: false, working: 0, painting: false, parked: false, recovering: false }));

const set = (p: Partial<ModelStatus>) => useModelStatus.setState(p);

export const reportLoaded = (models: string[]) => set({ loaded: models, offline: false });
export const reportOffline = () => set({ offline: true });
export const reportLoading = (model: string | undefined) => set({ loading: model });
export const reportWorking = (n: number) => set({ working: n });
export const reportPainting = (on: boolean) => set({ painting: on });
export const reportParked = (on: boolean) => set({ parked: on });
export const reportRecovering = (on: boolean) => set({ recovering: on });
export const reportSpeed = (tokensPerSecond: number) => set({ speed: Math.round(tokensPerSecond * 10) / 10 });

/** A model key made readable: "mistral-small-cydonia-24b" → "mistral-small-cydonia-24b", "google/gemma-4" → "gemma-4". */
export const modelLabel = (key: string) => key.split("/").pop() ?? key;
