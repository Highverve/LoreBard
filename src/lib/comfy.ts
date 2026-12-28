/**
 * Image generation through a local ComfyUI server.
 *
 * One queue runs every picture in turn. A 16 GB card can't hold the chat model
 * and an SDXL checkpoint at once, so the GPU belongs to one side at a time
 * (see claim). A picture takes it by asking LM Studio to unload the chat model
 * (when swapChatModel is on) and keeps it afterwards; the next request that
 * needs text gives it back: ComfyUI is restarted to free its memory and LM
 * Studio loads the chat model again with the same settings.
 */
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import type { ImageKind, ImageSettings, ImageSize, Settings } from "../types";
import { isDesktop, readState, writeState } from "./storage";
import { canStart, lms, startComfyUI } from "./services";
import { resizeImage } from "./images";
import { reportLoaded, reportLoading, reportOffline, reportPainting, reportParked, reportRecovering, reportWorking, reportSpeed, reportUnloaded, reportUnloading } from "./status";

const doFetch: typeof fetch = isDesktop ? (tauriFetch as typeof fetch) : window.fetch.bind(window);
const trim = (u: string) => u.replace(/\/+$/, "");

/** Generation size: about one megapixel (what SDXL is trained on) in the saved shape, in steps of 64. */
export function generationSize(size: ImageSize): ImageSize {
  const aspect = size.width / size.height;
  const r64 = (n: number) => Math.max(512, Math.round(n / 64) * 64);
  return { width: r64(Math.sqrt(1024 * 1024 * aspect)), height: r64(Math.sqrt((1024 * 1024) / aspect)) };
}

const NEGATIVE = "text, words, letters, watermark, signature, logo, frame, border, blurry, lowres, jpeg artifacts, deformed, disfigured, extra fingers, extra limbs, bad anatomy, cropped head";

function workflow(img: ImageSettings, prompt: string, negative: string, size: ImageSize, seed: number) {
  return {
    "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: img.checkpoint } },
    "5": { class_type: "EmptyLatentImage", inputs: { width: size.width, height: size.height, batch_size: 1 } },
    "6": { class_type: "CLIPTextEncode", inputs: { text: prompt, clip: ["4", 1] } },
    "7": { class_type: "CLIPTextEncode", inputs: { text: negative, clip: ["4", 1] } },
    "3": {
      class_type: "KSampler",
      inputs: {
        seed, steps: img.steps, cfg: img.cfg, sampler_name: img.sampler, scheduler: img.scheduler, denoise: 1,
        model: ["4", 0], positive: ["6", 0], negative: ["7", 0], latent_image: ["5", 0],
      },
    },
    "8": { class_type: "VAEDecode", inputs: { samples: ["3", 0], vae: ["4", 2] } },
    // PreviewImage writes to ComfyUI's temp folder, which it empties itself: LoreBard keeps its own copy.
    "9": { class_type: "PreviewImage", inputs: { images: ["8", 0] } },
  };
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`${res.status} ${await res.text().catch(() => "")}`.trim());
  return res.json() as Promise<T>;
}

/** Checkpoints ComfyUI can see, for the settings picker. Throws if ComfyUI isn't reachable. */
export async function listCheckpoints(url: string): Promise<string[]> {
  const info = await json<Record<string, { input?: { required?: { ckpt_name?: [string[]] } } }>>(
    await doFetch(`${trim(url)}/object_info/CheckpointLoaderSimple`),
  );
  return info.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] ?? [];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs one prompt in ComfyUI and returns the picture at full generation size. */
const probe = async (url: string): Promise<"up" | "down" | "stuck"> => {
  const limit = AbortSignal.timeout(5000);
  try {
    return (await doFetch(`${trim(url)}/system_stats`, { signal: limit })).ok ? "up" : "down";
  } catch {
    // Refused at once: not running. Taken but never answered: it hangs, and holds the port and its video memory.
    return limit.aborted ? "stuck" : "down";
  }
};
const STUCK = "ComfyUI is stuck: it's running but doesn't answer, and it still holds video memory, so replies are slow too. End it in Task Manager (python.exe), or restart the PC if it won't end.";

/**
 * Makes sure ComfyUI answers: if it isn't running, starts it (see lib/services) and waits for it to
 * come up; otherwise throws a plain message. One start at a time.
 */
let comfyStarting: Promise<void> | null = null;
export function ensureComfy(img: ImageSettings): Promise<void> {
  return (comfyStarting ??= (async () => {
    try {
      let now = await probe(img.url);
      // Give a busy one a second chance. A stuck one keeps the port, so starting another can't work.
      if (now === "stuck") now = await probe(img.url);
      if (now === "up") return;
      if (now === "stuck") throw new Error(STUCK);
      const port = Number(new URL(trim(img.url)).port) || 8188;
      let log: string;
      try {
        log = await startComfyUI(img.comfyFolder ?? "", port);
      } catch (err) {
        throw new Error(`ComfyUI isn't running at ${img.url}, and LoreBard couldn't start it: ${err instanceof Error ? err.message : err}`);
      }
      // Starting takes about 10–30 s (longer the first time after an update).
      const deadline = Date.now() + 120_000;
      while (Date.now() < deadline) {
        await sleep(1000);
        if ((await probe(img.url)) === "up") return;
      }
      throw new Error(`ComfyUI was started but didn't answer at ${img.url} within 2 minutes. What it printed is in ${log}.`);
    } finally {
      comfyStarting = null;
    }
  })());
}

async function render(img: ImageSettings, prompt: string, negative: string, size: ImageSize, signal?: AbortSignal): Promise<Blob> {
  const base = trim(img.url);
  const seed = Math.floor(Math.random() * 2 ** 32);
  const { prompt_id } = await json<{ prompt_id: string }>(
    await doFetch(`${base}/prompt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: workflow(img, prompt, negative, size, seed) }),
      signal,
    }),
  );
  for (;;) {
    // Background work finishes the picture it's on: it's kept, and the GPU isn't cut off mid-step.
    if (signal?.aborted && !background.has(signal)) {
      await doFetch(`${base}/interrupt`, { method: "POST" }).catch(() => {});
      throw new DOMException("Cancelled", "AbortError");
    }
    await sleep(600);
    const hist = await json<Record<string, { status?: { status_str?: string; messages?: [string, { exception_message?: string }][] }; outputs?: Record<string, { images?: { filename: string; subfolder: string; type: string }[] }> }>>(
      await doFetch(`${base}/history/${prompt_id}`),
    );
    const job = hist[prompt_id];
    if (!job) continue;
    if (job.status?.status_str === "error") {
      const err = job.status.messages?.find((m) => m[0] === "execution_error")?.[1]?.exception_message;
      throw new Error(`ComfyUI couldn't make the picture${err ? `: ${err.trim()}` : ""}`);
    }
    const out = Object.values(job.outputs ?? {}).flatMap((o) => o.images ?? [])[0];
    if (!out) continue;
    const q = new URLSearchParams({ filename: out.filename, subfolder: out.subfolder, type: out.type });
    const res = await doFetch(`${base}/view?${q}`);
    if (!res.ok) throw new Error(`ComfyUI returned ${res.status} for the picture`);
    return res.blob();
  }
}

// ---------------------------------------------------------------------------
// Sharing the GPU with LM Studio
// ---------------------------------------------------------------------------

interface LoadedModel {
  key: string;
  instanceId: string;
  contextLength?: number;
  flashAttention?: boolean;
  /** Requests it serves at once: kept on reload, or generating several at a time is ~3× slower. */
  parallel?: number;
}

/** LM Studio's native REST API lives beside the OpenAI one: http://host:1234/v1 -> http://host:1234/api/v1 */
const lmsApi = (baseUrl: string) => trim(baseUrl).replace(/\/v1$/, "") + "/api/v1";

async function loadedChatModels(baseUrl: string): Promise<LoadedModel[]> {
  const res = await json<{ models: { key: string; type: string; loaded_instances?: { id: string; config?: { context_length?: number; flash_attention?: boolean; parallel?: number } }[] }[] }>(
    await doFetch(`${lmsApi(baseUrl)}/models`),
  );
  return res.models
    .filter((m) => m.type === "llm")
    .flatMap((m) =>
      (m.loaded_instances ?? []).map((i) => ({ key: m.key, instanceId: i.id, contextLength: i.config?.context_length, flashAttention: i.config?.flash_attention, parallel: i.config?.parallel })),
    );
}

/**
 * The chat models last loaded, kept in a file (state/chat-models.json): a page closed while a
 * picture was being made would otherwise leave LM Studio with nothing loaded and no record of how
 * to load it back.
 */
let rememberedModels: { baseUrl: string; models: LoadedModel[] } | null = null;
const rememberedReady = readState<{ baseUrl: string; models: LoadedModel[] }>("chat-models", "lorebard:chat-models").then((r) => {
  rememberedModels ??= r;
});
const remembered = (baseUrl: string): LoadedModel[] => (rememberedModels?.baseUrl === baseUrl ? rememberedModels.models : []);
const remember = (baseUrl: string, models: LoadedModel[]) => {
  if (!models.length || JSON.stringify(rememberedModels) === JSON.stringify({ baseUrl, models })) return;
  rememberedModels = { baseUrl, models };
  void writeState("chat-models", rememberedModels).catch(() => {});
};

/** Requests served at once when nothing says otherwise (see lib/pool's AT_ONCE). */
const DEFAULT_PARALLEL = 4;

/** Waits until LM Studio lists `key` as loaded. */
async function waitLoaded(baseUrl: string, key: string, secs = 20): Promise<boolean> {
  for (let i = 0; i < secs; i++) {
    if ((await loadedChatModels(baseUrl).catch(() => [])).some((m) => m.key === key)) return true;
    await sleep(1000);
  }
  return false;
}

/**
 * Loads chat models, with their context size and parallel requests. Through LM Studio's `lms` tool
 * when LoreBard can run it (its REST API doesn't take the parallel count), else the REST API. Each is
 * checked afterwards and tried once more if it didn't load; throws if it still isn't there.
 */
/**
 * Unloads extra copies of a model (LM Studio names them "key:2"), keeping
 * one. Two pages, or LM Studio loading a model by itself for a request while
 * LoreBard loads it too, can each load a copy; two copies of a 13 GB model
 * spill out of video memory and replies come back empty or crawl.
 */
async function dropCopies(baseUrl: string, key: string) {
  const copies = (await loadedChatModels(baseUrl)).filter((x) => x.key === key);
  if (copies.length > 1) await unloadModels(baseUrl, copies.filter((c) => c.instanceId !== key).slice(copies.some((c) => c.instanceId === key) ? 0 : 1));
}

async function loadModels(baseUrl: string, models: LoadedModel[]) {
  for (const m of models) {
    // Another page (or LM Studio itself) may have loaded it meanwhile.
    if ((await loadedChatModels(baseUrl).catch(() => [])).some((x) => x.key === m.key)) {
      await dropCopies(baseUrl, m.key).catch(() => {});
      continue;
    }
    reportLoading(m.key);
    try {
      let lastError = "";
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (await canStart) {
            await lms(["load", m.key, "--gpu", "max", "-y", "--parallel", String(m.parallel ?? DEFAULT_PARALLEL), ...(m.contextLength ? ["-c", String(m.contextLength)] : []), ...(m.instanceId && m.instanceId !== m.key ? ["--identifier", m.instanceId] : [])]);
          } else {
            await json(await doFetch(`${lmsApi(baseUrl)}/models/load`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ model: m.key, context_length: m.contextLength, flash_attention: m.flashAttention }),
            }));
          }
        } catch (err) {
          lastError = err instanceof Error ? err.message : String(err);
        }
        if (await waitLoaded(baseUrl, m.key)) {
          lastError = "";
          break;
        }
      }
      if (lastError || !(await waitLoaded(baseUrl, m.key, 1))) throw new Error(`LM Studio couldn't load ${m.key}${lastError ? `: ${lastError.slice(0, 300)}` : ""}`);
      await dropCopies(baseUrl, m.key).catch(() => {});
    } finally {
      reportLoading(undefined);
    }
  }
  void checkChatModel(baseUrl);
}

/** LM Studio's server answers (it's started if it doesn't and LoreBard can start it). */
async function ensureServer(baseUrl: string) {
  try {
    await loadedChatModels(baseUrl);
    return;
  } catch {
    /* not answering */
  }
  if (!(await canStart)) throw new Error(`Can't reach LM Studio at ${baseUrl}. Start its server (with CORS on), or start LoreBard with launch.bat.`);
  reportLoading("LM Studio");
  try {
    await lms(["server", "start", "--cors"]);
    for (let i = 0; i < 20; i++) {
      try {
        await loadedChatModels(baseUrl);
        return;
      } catch {
        await sleep(1000);
      }
    }
    throw new Error(`LM Studio's server was started but doesn't answer at ${baseUrl}. Check the address in Settings.`);
  } catch (err) {
    throw new Error(`Can't reach LM Studio at ${baseUrl}, and starting it failed: ${err instanceof Error ? err.message : err}`);
  } finally {
    reportLoading(undefined);
  }
}

let watching: { baseUrl: string; timer: ReturnType<typeof setInterval> } | null = null;
async function checkChatModel(baseUrl: string) {
  try {
    const models = await loadedChatModels(baseUrl);
    reportLoaded(models.map((m) => m.key));
    // Whatever is loaded is what to load back later (however it was loaded: here, launch.bat or LM Studio).
    if (models.length) void rememberedReady.then(() => remember(baseUrl, models));
  } catch {
    reportOffline();
  }
}
/** Keeps the sidebar's model status current: asks LM Studio what's loaded every few seconds. */
export function watchChatModel(baseUrl: string) {
  if (watching?.baseUrl === baseUrl) return;
  if (watching) clearInterval(watching.timer);
  void checkChatModel(baseUrl);
  watching = { baseUrl, timer: setInterval(() => void checkChatModel(baseUrl), 5000) };
}

/** Notes which chat model LM Studio has loaded (at startup), so it can be loaded back if it goes missing. */
export async function noteChatModel(baseUrl: string) {
  await rememberedReady;
  remember(baseUrl, await loadedChatModels(baseUrl).catch(() => []));
}

let reloading: Promise<void> | null = null;
/**
 * Loads the chat model back when LM Studio has none loaded: the one last
 * unloaded for pictures, or else the profile's model at its context size.
 */
function reloadChatModel(profile: ChatProfile): Promise<void> {
  reloading ??= (async () => {
    try {
      await ensureServer(profile.baseUrl);
      if ((await loadedChatModels(profile.baseUrl)).length) return;
      await rememberedReady;
      const models = remembered(profile.baseUrl);
      if (!models.length && !profile.model) throw new Error("LM Studio has no model loaded. Load one in LM Studio, or pick the model in Settings.");
      await loadModels(profile.baseUrl, models.length ? models : [{ key: profile.model, instanceId: "", contextLength: profile.contextSize }]);
    } finally {
      reloading = null;
    }
  })();
  return reloading;
}

type ChatProfile = { baseUrl: string; model: string; contextSize?: number };
const NOT_LOADED = /no models loaded|model (?:is |was |has been )?unloaded|model .*not loaded/i;
/** Couldn't connect at all (LM Studio's server is down): nothing was sent, so retrying is safe. */
const NO_SERVER = /failed to fetch|error sending request|connection refused|ECONNREFUSED|NetworkError when attempting/i;

/**
 * Who has the GPU: the chat model ("text") or ComfyUI ("images"). It changes
 * hands only when the other side needs it, so pictures drawn one after another
 * don't load the chat model back in between, and replies don't wait for it.
 */
let owner: "text" | "images" = "text";
/** The chat models unloaded for pictures, and where ComfyUI is, to swap back. */
let parked: { baseUrl: string; models: LoadedModel[]; comfyUrl: string } | null = null;
/**
 * Kept in a file (state/gpu.json): a page reloaded while ComfyUI holds the GPU still takes it
 * back before its first reply (the models come from the remembered ones).
 */
const gpuReady = readState<{ baseUrl: string; comfyUrl: string } | null>("gpu", "lorebard.gpuParked").then((saved) => {
  if (saved?.baseUrl && saved.comfyUrl && !parked) {
    parked = { ...saved, models: [] };
    owner = "images";
    reportParked(true);
  }
});
const saveParked = (p: { baseUrl: string; comfyUrl: string } | null) => void writeState("gpu", p).catch(() => {});
/** A hand-over in progress. */
let handing: Promise<void> | null = null;

let inflight = 0;
let idleWaiters: (() => void)[] = [];
const textIdle = () => new Promise<void>((r) => idleWaiters.push(r));
let imageWaiters: (() => void)[] = [];
const imagesIdle = () => new Promise<void>((r) => imageWaiters.push(r));

/**
 * Waits until the GPU is the given side's, handing it over if needed (after
 * the other side's work in progress is done). For text, also counts the
 * request as in flight before returning, so a picture can't take the GPU
 * between the hand-over and the request.
 */
async function claim(to: "text" | "images", settings?: Settings) {
  await gpuReady;
  for (;;) {
    if (handing) {
      await handing;
      continue;
    }
    if (recovering) {
      await recovering;
      continue;
    }
    if (owner === to) {
      if (to === "text") {
        inflight++;
        reportWorking(inflight);
      }
      return;
    }
    if (to === "images" && inflight > 0) {
      await textIdle();
      continue;
    }
    if (to === "text" && (pending > 0 || holds > 0)) {
      await imagesIdle();
      continue;
    }
    handing = (to === "images" ? parkChatModel(settings!) : restoreChatModel()).finally(() => (handing = null));
  }
}

/** Work nobody asked for right now (lib/idleDraw), known by its abort signal: it doesn't count as using the models. */
const background = new WeakSet<AbortSignal>();
export const markBackground = (signal: AbortSignal) => void background.add(signal);
const demandListeners = new Set<() => void>();
/** Calls `fn` whenever something asked for wants a model, so background work can step aside. */
export const onDemand = (fn: () => void) => (demandListeners.add(fn), () => void demandListeners.delete(fn));
/** When the chat model was last used (or the page opened). */
let lastText = Date.now();
/** Requests asked for and not answered yet, those still waiting for the model to load included. */
let asking = 0;
/** When the chat model was last needed: now, while a request is running or waiting. */
export const lastTextUse = () => (asking > 0 ? Date.now() : lastText);

/**
 * Wraps one request to the chat model: waits until the model is loaded, and
 * keeps it from being parked until the request is done.
 */
export async function withChatModel<T>(fn: () => Promise<T>, profile?: ChatProfile, signal?: AbortSignal): Promise<T> {
  const asked = !signal || !background.has(signal);
  if (asked) {
    lastText = Date.now();
    asking++;
    demandListeners.forEach((l) => l());
  }
  try {
    await claim("text");
  } catch (err) {
    if (asked) asking--;
    throw err;
  }
  try {
    // Unloaded with the button: load it as it was, before LM Studio loads it by itself with other settings.
    if (unloaded && profile) {
      await reloadChatModel(profile);
      unloaded = false;
    }
    try {
      return await fn();
    } catch (err) {
      // LM Studio has no model loaded (unloaded for a picture by another window, or one closed mid-picture):
      // load it back and try once more. The error comes before any reply, so retrying is safe.
      const msg = err instanceof Error ? err.message : String(err);
      if (!profile || !(NOT_LOADED.test(msg) || NO_SERVER.test(msg))) throw err;
      await reloadChatModel(profile);
      return await fn();
    }
  } finally {
    if (asked) {
      asking--;
      lastText = Date.now();
    }
    inflight--;
    reportWorking(inflight);
    if (inflight === 0) {
      idleWaiters.forEach((w) => w());
      idleWaiters = [];
    }
  }
}

async function unloadModels(baseUrl: string, models: LoadedModel[]) {
  for (const m of models) {
    await json(await doFetch(`${lmsApi(baseUrl)}/models/unload`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instance_id: m.instanceId }),
    }));
  }
}

/**
 * Makes ComfyUI give back its video memory. With LoreBard's helper installed
 * (tools/comfyui, copied in by launch.bat) it restarts ComfyUI and waits for
 * the old process to exit: on AMD/ROCm, /free alone leaves several GB held.
 * Without the helper, falls back to /free. Returns false if ComfyUI is stuck:
 * it takes connections but never answers, so it still holds its memory.
 */
async function releaseComfy(url: string): Promise<boolean> {
  const base = trim(url);
  const limit = AbortSignal.timeout(10_000);
  try {
    const res = await doFetch(`${base}/lorebard/restart`, { method: "POST", signal: limit });
    if (res.ok) {
      const { pid } = (await res.json()) as { pid: number };
      for (let i = 0; i < 40; i++) {
        await sleep(500);
        const wait = AbortSignal.timeout(3000);
        try {
          const now = await json<{ pid: number }>(await doFetch(`${base}/lorebard/ping`, { signal: wait }));
          if (now.pid !== pid) return true; // already back as a new process
        } catch {
          if (wait.aborted) continue; // still holding the port without answering
          return true; // refused: the old process has exited and its memory is free
        }
      }
      return false;
    }
  } catch {
    if (limit.aborted) return false;
    // No helper, or ComfyUI isn't running: fall through.
  }
  await doFetch(`${base}/free`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ unload_models: true, free_memory: true }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {});
  return true;
}

let recovering: Promise<void> | null = null;
let lastRecovery = 0;
/** Replies slower than this (tokens/s) mean the chat model has spilled out of VRAM, before its usual speed is known. */
export const SLOW = 8;
/** The usual speed: the best seen lately, fading by a tenth an hour so a change of model or settings shows up. */
let usual = 0;
let usualAt = 0;
/**
 * Is this speed (tokens/s, all requests together) far below normal? Below 40%
 * of the usual speed (or `SLOW`, whichever is higher) means part of the model
 * spilled out of video memory: 7 tok/s where 37 is usual is slow, though above `SLOW`.
 */
export function tooSlow(speed: number): boolean {
  const now = Date.now();
  const faded = usual * Math.pow(0.9, (now - usualAt) / 3_600_000);
  const slow = speed < Math.max(SLOW, faded * 0.4);
  if (!slow && speed >= faded) {
    usual = speed;
    usualAt = now;
  }
  return slow;
}

/**
 * The chat model is running slowly, almost always because something else
 * (usually ComfyUI) holds video memory and part of the model spilled into
 * system RAM. Frees ComfyUI's memory and loads the chat model back fresh.
 * At most once every few minutes, so a model that is simply slow isn't
 * reloaded over and over.
 */
export function recoverSpeed(): Promise<void> {
  if (Date.now() - lastRecovery < 5 * 60_000) return recovering ?? Promise.resolve();
  return freshReload().then(
    (problem) => void (problem && console.warn(problem)),
    (err) => console.warn("Couldn't reload the chat model", err),
  );
}

/** The Reload button: the same, whenever you ask. Returns what's still in the way, if anything. */
export async function reloadNow(): Promise<string | undefined> {
  await gpuReady;
  if (handing) await handing;
  // ComfyUI has the GPU: taking it back loads the model fresh anyway.
  if (owner === "images") return void (await withChatModel(async () => {}));
  return freshReload();
}

/** The chat model was unloaded with the button, and nothing has needed it since. */
let unloaded = false;
/** The Unload button: takes the chat model out of memory once no reply is being written. The next request loads it back. */
export async function unloadNow(): Promise<void> {
  const { useStore } = await import("../store");
  reportUnloading(true);
  try {
    await gpuReady;
    // A turn is several requests: wait for all of it, or the next one would load the model right back.
    while (handing || recovering || asking > 0 || inflight > 0 || useStore.getState().generating) await sleep(200);
    const baseUrl = useStore.getState().settings.chatModel.baseUrl;
    const run = (async () => {
      const models = await loadedChatModels(baseUrl);
      await rememberedReady;
      remember(baseUrl, models);
      await unloadModels(baseUrl, models);
      unloaded = true;
      reportSpeed(undefined);
      reportUnloaded();
    })().finally(() => (recovering = null));
    // Requests meanwhile wait for this, then load the model again.
    recovering = run.catch(() => {});
    await run;
  } finally {
    reportUnloading(false);
  }
}

let fresh: Promise<string | undefined> | null = null;
function freshReload(): Promise<string | undefined> {
  if (fresh) return fresh;
  if (owner !== "text" || handing) return Promise.resolve(undefined);
  lastRecovery = Date.now();
  let problem: string | undefined;
  recovering = (async () => {
    const { useStore } = await import("../store");
    const settings = useStore.getState().settings;
    const baseUrl = settings.chatModel.baseUrl;
    reportRecovering(true);
    if (inflight > 0) await textIdle();
    try {
      const models = await loadedChatModels(baseUrl);
      await unloadModels(baseUrl, models);
      if (settings.images.enabled && !(await releaseComfy(settings.images.url)))
        problem = STUCK;
      await rememberedReady;
      await loadModels(baseUrl, models.length ? models : remembered(baseUrl));
      reportSpeed(undefined); // the old speed says nothing about the fresh load
    } finally {
      reportRecovering(false);
      recovering = null;
    }
  })();
  // Requests waiting on `recovering` go ahead either way: they load the model themselves if it isn't there.
  const run = recovering;
  recovering = run.catch(() => {});
  return (fresh = run.then(() => problem).finally(() => (fresh = null)));
}

/**
 * Gets everything going again: LM Studio's server, its chat model (unless ComfyUI has the GPU
 * for pictures; it comes back on the next reply), and ComfyUI if pictures are on.
 * Returns what's still wrong, if anything.
 */
export async function repairAll(settings: Settings): Promise<string[]> {
  const problems: string[] = [];
  const profile = { baseUrl: settings.chatModel.baseUrl, model: settings.chatModel.model, contextSize: settings.chatModel.contextSize };
  try {
    if (owner === "text" && !handing) await reloadChatModel(profile);
    else await ensureServer(profile.baseUrl);
  } catch (err) {
    problems.push(err instanceof Error ? err.message : String(err));
  }
  if (settings.images.enabled) {
    try {
      await ensureComfy(settings.images);
    } catch (err) {
      problems.push(err instanceof Error ? err.message : String(err));
    }
  }
  void checkChatModel(profile.baseUrl);
  return problems;
}

/** Gives the GPU to ComfyUI: unloads the chat model (unless Settings say to keep it). */
async function parkChatModel(settings: Settings) {
  const baseUrl = settings.chatModel.baseUrl;
  try {
    const models = settings.images.swapChatModel ? await loadedChatModels(baseUrl) : [];
    await unloadModels(baseUrl, models);
    parked = { baseUrl, models, comfyUrl: settings.images.url };
    remember(baseUrl, models);
  } catch (err) {
    // Couldn't reach LM Studio's model API: draw anyway and hope it fits.
    console.warn("Couldn't unload the chat model", err);
    parked = { baseUrl, models: [], comfyUrl: settings.images.url };
  }
  owner = "images";
  saveParked({ baseUrl, comfyUrl: settings.images.url });
  reportParked(!!settings.images.swapChatModel);
  void checkChatModel(baseUrl);
}

/** Gives the GPU back to the chat model: frees ComfyUI's memory, then loads the model again. */
async function restoreChatModel() {
  const was = parked;
  try {
    if (was) {
      await releaseComfy(was.comfyUrl);
      // Nothing was loaded when this page parked (another window had already unloaded it):
      // bring back the last known chat model, unless something is loaded by now.
      await rememberedReady;
      const models = was.models.length ? was.models : (await loadedChatModels(was.baseUrl)).length ? [] : remembered(was.baseUrl);
      await loadModels(was.baseUrl, models);
    }
  } catch (err) {
    // The request that wanted the model loads it again itself if it still isn't there (withChatModel).
    console.error("Couldn't reload the chat model", err);
  } finally {
    parked = null;
    owner = "text";
    saveParked(null);
    reportParked(false);
  }
}

// ---------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------

export interface ImageJob {
  kind: ImageKind;
  /** What to draw; the style and negative prompt are added here. */
  prompt: string;
  /** Override the saved size for this kind. */
  size?: ImageSize;
  signal?: AbortSignal;
  /** A creature, not a person: skip the face fixes (they block animal ears and horns) and add this to the negative. */
  creature?: { avoid: string };
}

let tail: Promise<unknown> = Promise.resolve();
let pending = 0;
let holds = 0;
/** Wakes text requests waiting for pictures to finish, and keeps the status line current. */
function imagesChanged() {
  reportPainting(pending > 0 || holds > 0);
  if (pending === 0 && holds === 0) {
    imageWaiters.forEach((w) => w());
    imageWaiters = [];
  }
}

/**
 * Marks a batch of pictures as under way until the returned release is
 * called: replies wait for the batch instead of taking the GPU back between
 * its pictures.
 */
export function holdGpu(): () => void {
  holds++;
  imagesChanged();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds--;
    imagesChanged();
  };
}
const listeners = new Set<(n: number) => void>();
/** Number of pictures waiting or being made, for a busy indicator. */
export const onQueueChange = (fn: (n: number) => void) => (listeners.add(fn), () => void listeners.delete(fn));
const setPending = (n: number) => ((pending = n), listeners.forEach((l) => l(n)), imagesChanged());

/** Makes a picture and returns it at the saved size for its kind (WebP), plus the full-size original. */
/** Words in a style that describe books and paper. Fine for a scene, but alone with one small object the model draws a book. */
const BOOKISH = /\b(storybook|story book|paperback|cover art|book|journal|manuscript|vellum|parchment|paper texture|paper|pages?)\b/gi;
/** Items that really are books, scrolls or papers keep them. */
const PAPER_ITEM = /\b(book|tome|grimoire|codex|manual|scroll|journal|diary|ledger|page|map|letter|note|parchment|deed|contract|tract|almanac)s?\b/i;

/** The style for an item icon: the medium and mood without the book and paper words. */
export function iconStyle(style: string): string {
  return style
    .split(",")
    .map((part) =>
      part
        .replace(BOOKISH, "")
        .replace(/\b(an?|the|on|of|in)\s*$/i, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((part) => part && !/^(an?|the)\b|'s$/i.test(part))
    .join(", ");
}

export function generateImage(settings: Settings, job: ImageJob): Promise<{ image: Blob; full: Blob }> {
  const img = settings.images;
  if (!img.enabled) return Promise.reject(new Error("Image generation is turned off in Settings."));
  if (!job.signal || !background.has(job.signal)) demandListeners.forEach((l) => l());
  const want = job.size ?? img.sizes[job.kind];
  setPending(pending + 1);
  const run = tail.then(async () => {
    try {
      job.signal?.throwIfAborted();
      // Not running: start it (or say why not) before the chat model is unloaded for a picture.
      await ensureComfy(img);
      await claim("images", settings);
      job.signal?.throwIfAborted();
      // Faces: the model likes to add horns to elves and orcs (pointed ears, tusks becoming horns) and pointed
      // ears to dwarves, so keep those out unless the prompt asks for them.
      const faceFixes =
        job.kind !== "portrait" || job.creature
          ? ""
          : [!/\bhorn/i.test(job.prompt) && (/\borc/i.test(job.prompt) ? "(horns:1.9), (horned helmet:1.3), animal ears" : "(horns:1.5), animal ears"), !/pointed|\belf|\belven|\borc/i.test(job.prompt) && "pointed ears"]
              .filter(Boolean)
              .join(", ");
      // Icons: no books unless the item is one.
      const icon = job.kind === "icon";
      const noBooks = icon && !PAPER_ITEM.test(job.prompt) ? "book, open book, pages, paper, text, writing" : "";
      // Icons are the object alone: clothing was drawn on a posing model.
      const noPeople = icon ? "(person, woman, man, model, body, skin, mannequin:1.3)" : "";
      const negative = [img.avoid, NEGATIVE, faceFixes, noBooks, noPeople, job.creature?.avoid].filter(Boolean).join(", ") + ", nsfw, nude, nudity";
      const style = icon && !PAPER_ITEM.test(job.prompt) ? iconStyle(img.style) : img.style;
      // The text encoder reads 77 tokens at a time and weighs the first window most, so a long
      // description (written by the DM) goes after the style, or the style is drawn weakly.
      const text = job.prompt.split(/\s+/).length > 35 ? `${style}, ${job.prompt}` : `${job.prompt}, ${style}`;
      const full = await render(img, text, negative, generationSize(want), job.signal);
      const image = await resizeImage(full, want.width, want.height);
      return { image, full };
    } finally {
      // The GPU stays ComfyUI's: the chat model comes back when a reply needs it.
      setPending(pending - 1);
    }
  });
  tail = run.catch(() => {});
  return run;
}
