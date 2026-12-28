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
  /** What the DM's requests in flight are for, oldest first. */
  doing: string[];
  /** Pictures are being drawn. */
  painting: boolean;
  /** The chat model is unloaded so ComfyUI has the GPU; it's loaded back for the next reply. */
  parked: boolean;
  /** Tokens per second at the last reply, all requests running together. */
  speed?: number;
  /** Freeing video memory and reloading the model after a slow reply. */
  recovering: boolean;
  /** The Unload button is taking the chat model out of memory, or waiting for a reply to end first. */
  unloading: boolean;
  /** The model was unloaded with the button; it's loaded back when something needs it. */
  unloaded: boolean;
  /** What's being drawn because nothing else is going on (lib/idleDraw). */
  idleDraw?: string;
  /** Why drawing while idle last failed, until it's tried again. */
  idleProblem?: string;
}

export const useModelStatus = create<ModelStatus>(() => ({ offline: false, working: 0, doing: [], painting: false, parked: false, recovering: false, unloading: false, unloaded: false }));

const set = (p: Partial<ModelStatus>) => useModelStatus.setState(p);

export const reportLoaded = (models: string[]) => set({ loaded: models, offline: false, ...(models.length ? { unloaded: false } : {}) });
export const reportOffline = () => set({ offline: true });
export const reportLoading = (model: string | undefined) => set({ loading: model });
export const reportWorking = (n: number) => set({ working: n });
/** What each request of the DM's is for, in the player's words. Those not here go without. */
const DOING: Record<string, string> = {
  player_attempt: "Judging what you try…",
  judge: "Judging what you try…",
  spell_effect: "Working out the magic…",
  use_of_surroundings: "Looking at what's at hand…",
  bears_on: "Weighing the outcome…",
  game_actions: "Working out what changed…",
  turn_decision: "Deciding who speaks…",
  turn_choice: "Choosing a move…",
  people_in_scene: "Seeing who is here…",
  objects_in_scene: "Looking over the objects…",
  objects: "Creating objects…",
  place_inside: "Drawing a new place on the map…",
  locations: "Creating places…",
  interior: "Creating places…",
  landmark: "Creating a stop on the road…",
  landmarks: "Creating a stop on the road…",
  character: "Creating a character…",
  another_name: "Finding a name…",
  character_ideas: "Creating characters…",
  character_picture: "Imagining a face…",
  items: "Creating items…",
  monster: "Creating a creature…",
  quest_progress: "Checking the quests…",
  quest_step: "Writing a quest…",
  quest: "Writing a quest…",
  free_moves: "Thinking up moves…",
  fight_intent: "Reading the fight…",
  truce_answer: "Weighing the truce…",
  peace_words: "Weighing the truce…",
  opening: "Setting the scene…",
};
/** Tells what a request is for while it runs; call the returned function once it's done. */
export function reportDoing(schema: string): () => void {
  const line = DOING[schema];
  if (!line) return () => {};
  set({ doing: [...useModelStatus.getState().doing, line] });
  return () => {
    const list = [...useModelStatus.getState().doing];
    const at = list.indexOf(line);
    if (at >= 0) list.splice(at, 1);
    set({ doing: list });
  };
}
/** What the DM is busy with, or what it waits for; undefined when it's nothing with a name. */
export const useDoing = () => useModelStatus((s) => (s.loading ? "Waiting for the model to load…" : s.painting && !s.doing.length ? "Waiting for a picture to be finished…" : s.doing[s.doing.length - 1]));
export const reportPainting = (on: boolean) => set({ painting: on });
export const reportParked = (on: boolean) => set({ parked: on });
export const reportRecovering = (on: boolean) => set({ recovering: on });
export const reportUnloading = (on: boolean) => set({ unloading: on });
export const reportUnloaded = () => set({ loaded: [], unloaded: true });
export const reportIdleDraw = (line: string | undefined) => set({ idleDraw: line });
export const reportIdleProblem = (why: string | undefined) => set({ idleProblem: why });
export const reportSpeed = (tokensPerSecond: number | undefined) => set({ speed: tokensPerSecond === undefined ? undefined : Math.round(tokensPerSecond * 10) / 10 });

/** A model key made readable: "mistral-small-cydonia-24b" → "mistral-small-cydonia-24b", "google/gemma-4" → "gemma-4". */
export const modelLabel = (key: string) => key.split("/").pop() ?? key;
