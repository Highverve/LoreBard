/**
 * Draws missing pictures while nobody needs the language model: once it has
 * been idle for a while (Settings → Pictures), the world being played or
 * looked at gets the pictures it lacks, as does the open adventure (places
 * found in it, things carried in it). Anything you ask for (a reply, a
 * picture) stops it after the picture it's on, and what's left is drawn the next time.
 */
import type { World } from "../types";
import { useStore } from "../store";
import { ensureComfy, lastTextUse, listCheckpoints, markBackground, onDemand, withChatModel } from "./comfy";
import { drawPictures, missingInAdventure, missingPictures, PICTURE_KINDS } from "./drawMissing";
import { reportIdleDraw, reportIdleProblem, useModelStatus } from "./status";

const CHECK_EVERY = 5_000;
/** After a failure (ComfyUI can't be started, a picture went wrong), leave it alone this long. */
const RETRY_AFTER = 5 * 60_000;

/** The world on screen if one is picked there, then the open adventure's. */
function activeWorlds(): World[] {
  const s = useStore.getState();
  const v = s.view;
  const viewed = v.kind === "worlds" ? v.editingId : v.kind === "library" ? v.world : v.kind === "chat" ? undefined : (("worldId" in v ? v.worldId : "world" in v ? v.world : undefined) ?? s.world);
  const played = s.activeChatId ? s.chats[s.activeChatId]?.worldId : undefined;
  return [...new Set([viewed, played])].flatMap((id) => (id && s.worlds[id] ? [s.worlds[id]] : []));
}

const lacks = (w: World) => Object.values(missingPictures(w, true)).some((ids) => ids.length > 0);

/** Starts watching; returns a function that stops it. */
export function startIdleDrawing(): () => void {
  const stop = new AbortController();
  let run: AbortController | null = null;
  let mine = false;
  let lastKey = 0;
  let waitUntil = 0;
  /** Prompts written before a run was interrupted, by world. */
  const prompts = new Map<string, Record<string, string>>();

  // One window draws, or two would draw the same pictures. The others take over when it closes.
  navigator.locks
    ?.request("lorebard.idle-draw", { signal: stop.signal }, () => {
      mine = true;
      return new Promise<void>((done) => stop.signal.addEventListener("abort", () => done()));
    })
    .catch(() => {});

  // Typing counts as being busy: a message is probably on its way.
  const typed = () => (lastKey = Date.now());
  window.addEventListener("keydown", typed, true);
  const offDemand = onDemand(() => run?.abort());

  const check = async () => {
    const s = useStore.getState();
    const { images } = s.settings;
    const m = useModelStatus.getState();
    const now = Date.now();
    if (run || !mine || !images.enabled || !images.idleDraw || now < waitUntil) return;
    if (now - Math.max(lastTextUse(), lastKey) < images.idleMinutes * 60_000) return;
    if (s.generating || m.working || m.painting || m.loading || m.recovering) return;
    // With no chat model loaded you've closed or unloaded it yourself: don't bring it back for this.
    if (m.offline || !(m.loaded?.length || m.parked)) return;
    const world = activeWorlds().find(lacks);
    const chat = s.activeChatId ? s.chats[s.activeChatId] : undefined;
    const own = chat && missingInAdventure(chat);
    const chatId = own && own.places.length + own.items.length + own.creatures.length > 0 ? chat.id : undefined;
    if (!world && !chatId) return;
    const key = `${world?.id}:${chatId}`;

    run = new AbortController();
    const { signal } = run;
    markBackground(signal);
    let drawn = 0;
    try {
      reportIdleProblem(undefined);
      reportIdleDraw("Getting ready to draw…");
      // Is there a picture model to use? Checked before the chat model is touched.
      await ensureComfy(images);
      const have = await listCheckpoints(images.url);
      if (!have.includes(images.checkpoint)) throw new Error(`ComfyUI doesn't have ${images.checkpoint}`);
      if (signal.aborted) return;
      await drawPictures({
        worldId: world?.id,
        chatId,
        kinds: PICTURE_KINDS.map((k) => k.key),
        ready: true,
        signal,
        prompts: prompts.get(key) ?? {},
        onPrompts: (p) => prompts.set(key, p),
        onProgress: reportIdleDraw,
        onDrawn: () => drawn++,
      });
      if (!signal.aborted && !drawn) waitUntil = Date.now() + RETRY_AFTER;
    } catch (err) {
      if (!signal.aborted) {
        console.warn("Drawing while idle stopped", err);
        reportIdleProblem(err instanceof Error ? err.message : String(err));
        waitUntil = Date.now() + RETRY_AFTER;
      }
    } finally {
      reportIdleDraw(undefined);
      // Done: load the chat model back now, so the next reply doesn't wait for it.
      if (!signal.aborted) await withChatModel(async () => {}, undefined, signal).catch(() => {});
      run = null;
    }
  };
  const timer = setInterval(() => void check(), CHECK_EVERY);

  return () => {
    clearInterval(timer);
    window.removeEventListener("keydown", typed, true);
    offDemand();
    run?.abort();
    reportIdleProblem(undefined);
    stop.abort();
  };
}
