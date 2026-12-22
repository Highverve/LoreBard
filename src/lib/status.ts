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
  /** Tokens per second at the last reply, all requests running together. */
  speed?: number;
  /** Freeing video memory and reloading the model after a slow reply. */
  recovering: boolean;
  /** What's being drawn because nothing else is going on (lib/idleDraw). */
  idleDraw?: string;
  /** Why drawing while idle last failed, until it's tried again. */
  idleProblem?: string;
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
export const reportIdleDraw = (line: string | undefined) => set({ idleDraw: line });
export const reportIdleProblem = (why: string | undefined) => set({ idleProblem: why });
export const reportSpeed = (tokensPerSecond: number | undefined) => set({ speed: tokensPerSecond === undefined ? undefined : Math.round(tokensPerSecond * 10) / 10 });

/** A model key made readable: "mistral-small-cydonia-24b" → "mistral-small-cydonia-24b", "google/gemma-4" → "gemma-4". */
export const modelLabel = (key: string) => key.split("/").pop() ?? key;
