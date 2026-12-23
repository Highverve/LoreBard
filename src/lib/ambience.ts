/**
 * Looping background sound for the current place. Ambiences are saved
 * entries (managed on the Audio page, for each world or as the defaults): a name, keywords that pick it for
 * a place by its name or description, a sound file and a loudness level. A
 * place can also name one directly. Web Audio loops the decoded sound with no
 * gap (an <audio loop> stutters on MP3s) and crossfades when the place changes.
 */
import type { AmbienceDef, Location } from "../types";
import { imageUrl } from "./images";

/** Stored on a place to mean "no sound here". */
export const SILENT = "none";

/** The sounds that ship with LoreBard, added once as ordinary (editable) entries. */
export const BUILT_IN: Omit<AmbienceDef, "createdAt">[] = [
  { id: "tavern", name: "Tavern", src: "/ambience/tavern.ogg", level: 1, keywords: ["tavern", "inn", "alehouse", "taproom", "pub", "common room", "brothel", "hall", "feast", "kitchen", "bar"] },
  { id: "sea", name: "Sea / harbor", src: "/ambience/sea.ogg", level: 1, keywords: ["sea", "ocean", "harbor", "harbour", "port", "dock", "docks", "pier", "beach", "shore", "coast", "wharf", "ship", "boat", "lake"] },
  { id: "cave", name: "Cave / dungeon", src: "/ambience/cave.ogg", level: 1, keywords: ["cave", "cavern", "dungeon", "crypt", "tomb", "catacomb", "mine", "tunnel", "sewer", "cellar", "vault", "underground", "grotto", "undercroft"] },
  { id: "rain", name: "Rain", src: "/ambience/rain.ogg", level: 1, keywords: ["rain", "rainy", "storm", "stormy", "marsh", "swamp", "bog"] },
  { id: "fire", name: "Fireside", src: "/ambience/fire.ogg", level: 1, keywords: ["campfire", "camp", "hearth", "fireside", "fireplace", "forge", "smithy", "cottage", "hut", "cabin", "bedroom", "room", "chamber", "study", "library", "lodge"] },
  { id: "forest", name: "Forest", src: "/ambience/forest.mp3", level: 1, keywords: ["forest", "wood", "woods", "woodland", "grove", "glade", "jungle", "garden", "meadow", "orchard", "farm", "field", "clearing", "thicket", "valley", "river", "road", "trail"] },
  { id: "city", name: "City / market", src: "/ambience/city.ogg", level: 1, keywords: ["city", "town", "market", "bazaar", "square", "street", "streets", "alley", "plaza", "village", "district", "quarter", "capital", "gate"] },
  { id: "wind", name: "Wind", src: "/ambience/wind.ogg", level: 1, keywords: ["mountain", "peak", "cliff", "pass", "plains", "steppe", "desert", "tundra", "tower", "rooftop", "ridge", "highland", "moor", "hill", "ruins", "wasteland"] },
  { id: "night", name: "Night", src: "/ambience/night.mp3", level: 1, keywords: ["night", "graveyard", "cemetery", "midnight"] },
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The ambience for a place: its own pick, else the first whose keywords appear in its name, then its description. */
export function ambienceFor(place: Pick<Location, "name" | "description" | "ambience"> | undefined, defs: AmbienceDef[]): AmbienceDef | null {
  if (!place || place.ambience === SILENT) return null;
  if (place.ambience) {
    const own = defs.find((d) => d.id === place.ambience);
    if (own) return own;
  }
  for (const text of [place.name, place.description]) {
    const t = (text ?? "").toLowerCase();
    for (const d of defs) {
      if (d.keywords.some((k) => k.trim() && new RegExp(`\\b${escape(k.trim().toLowerCase())}\\b`).test(t))) return d;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------

const FADE = 2.5;
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
type Playing = { key: string; src: AudioBufferSourceNode; gain: GainNode };
let playing: Playing | null = null;
let wanted: AmbienceDef | null = null;
let volume = 0;
/** Turned down while music plays. */
let under = 1;
const buffers = new Map<string, Promise<AudioBuffer>>();
const keyOf = (d: AmbienceDef) => `${d.id}|${d.src}`;

export function audio(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = volume * under;
    master.connect(ctx.destination);
    // Browsers start audio suspended until the page is clicked.
    const wake = () => ctx?.state === "suspended" && ctx.resume();
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
  }
  return ctx;
}

/** Decodes a sound (bundled file or uploaded ref), cached. */
export function loadSound(src: string): Promise<AudioBuffer> {
  let p = buffers.get(src);
  if (!p) {
    p = imageUrl(src)
      .then((url) => {
        if (!url) throw new Error(`Sound not found: ${src}`);
        return fetch(url);
      })
      .then((r) => {
        if (!r.ok) throw new Error(`${src}: ${r.status}`);
        return r.arrayBuffer();
      })
      .then((b) => audio().decodeAudioData(b));
    p.catch(() => buffers.delete(src));
    buffers.set(src, p);
  }
  return p;
}

function fadeOut(node: Playing) {
  const c = audio();
  node.gain.gain.cancelScheduledValues(c.currentTime);
  node.gain.gain.setValueAtTime(node.gain.gain.value, c.currentTime);
  node.gain.gain.linearRampToValueAtTime(0, c.currentTime + FADE);
  node.src.stop(c.currentTime + FADE + 0.1);
}

/** Plays this ambience (or silence), crossfading from whatever is playing. */
export async function setAmbience(def: AmbienceDef | null) {
  wanted = def;
  if (def && playing?.key === keyOf(def)) {
    playing.gain.gain.setTargetAtTime(def.level, audio().currentTime, 0.3);
    return;
  }
  if (!def || volume <= 0) {
    if (playing) fadeOut(playing);
    playing = null;
    return;
  }
  let buffer: AudioBuffer;
  try {
    buffer = await loadSound(def.src);
  } catch (err) {
    console.warn("Couldn't load ambience", err);
    return;
  }
  // The place changed again while this loaded.
  if (wanted !== def || playing?.key === keyOf(def)) return;
  const c = audio();
  if (playing) fadeOut(playing);
  const src = c.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0, c.currentTime);
  gain.gain.linearRampToValueAtTime(def.level, c.currentTime + FADE);
  src.connect(gain).connect(master!);
  // Start somewhere in the loop, so revisiting a place doesn't always replay the same opening.
  src.start(0, Math.random() * buffer.duration);
  playing = { key: keyOf(def), src, gain };
}

/** Lowers the ambience under music (1 = as usual again). */
export function duck(to: number) {
  under = to;
  if (master && ctx) master.gain.setTargetAtTime(volume * under, ctx.currentTime, 0.6);
}

export function setAmbienceVolume(v: number) {
  const was = volume;
  volume = Math.max(0, Math.min(1, v));
  if (master && ctx) master.gain.setTargetAtTime(volume * under, ctx.currentTime, 0.2);
  if (was <= 0 && volume > 0 && wanted) setAmbience(wanted);
  if (volume <= 0 && playing) {
    const w = wanted;
    setAmbience(null);
    wanted = w;
  }
}

// ---------------------------------------------------------------------------
// Preview (Audio page): one sound at a time, apart from the place's.
// ---------------------------------------------------------------------------

let asked = 0;
let preview: { id: string; src: AudioBufferSourceNode; gain: GainNode } | null = null;

/** Up to `most` seconds of a sound. */
export async function previewSound(def: Pick<AmbienceDef, "id" | "src" | "level"> | null, onEnd?: () => void, most = 20): Promise<void> {
  const mine = ++asked;
  if (preview) {
    preview.src.stop();
    preview = null;
  }
  if (!def) return;
  const c = audio();
  if (c.state === "suspended") await c.resume();
  const buffer = await loadSound(def.src);
  // Another one was clicked, or the page left, while this loaded.
  if (mine !== asked) return;
  const src = c.createBufferSource();
  src.buffer = buffer;
  const gain = c.createGain();
  gain.gain.value = def.level;
  // Previews play at full app volume, so they can be heard with ambience muted.
  src.connect(gain).connect(c.destination);
  src.onended = () => {
    if (preview?.src === src) preview = null;
    onEnd?.();
  };
  src.start(0, 0, Math.min(buffer.duration, most));
  preview = { id: def.id, src, gain };
}

export function setPreviewLevel(level: number) {
  preview?.gain.gain.setTargetAtTime(level, audio().currentTime, 0.05);
}
