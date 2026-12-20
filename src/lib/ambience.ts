/**
 * Looping background sound for the current place. Each place either names its
 * ambience or gets one guessed from its name and description. Web Audio loops
 * the decoded sound with no gap (an <audio loop> stutters on MP3s) and
 * crossfades when the place changes.
 */
import type { Location } from "../types";

export const SOUNDS = {
  tavern: { label: "Tavern", file: "/ambience/tavern.ogg" },
  forest: { label: "Forest", file: "/ambience/forest.mp3" },
  night: { label: "Night", file: "/ambience/night.mp3" },
  cave: { label: "Cave / dungeon", file: "/ambience/cave.ogg" },
  city: { label: "City / market", file: "/ambience/city.ogg" },
  rain: { label: "Rain", file: "/ambience/rain.ogg" },
  sea: { label: "Sea / harbor", file: "/ambience/sea.ogg" },
  wind: { label: "Wind", file: "/ambience/wind.ogg" },
  fire: { label: "Fireside", file: "/ambience/fire.ogg" },
} as const;
export type Ambience = keyof typeof SOUNDS;
/** Stored on a place to mean "no sound here". */
export const SILENT = "none";

/** Words that point at each sound, most specific first. */
const HINTS: [Ambience, RegExp][] = [
  ["tavern", /\b(tavern|inn|alehouse|taproom|pub|common room|brothel|hall|feast|kitchen|bar)\b/],
  ["sea", /\b(sea|ocean|harbou?r|port|dock|docks|pier|beach|shore|coast|wharf|ship|boat|lake)\b/],
  ["cave", /\b(cave|cavern|dungeon|crypt|tomb|catacomb|mine|tunnel|sewer|cellar|vault|underground|grotto|undercroft)\b/],
  ["rain", /\b(rain|rainy|storm|stormy|marsh|swamp|bog)\b/],
  ["fire", /\b(campfire|camp|hearth|fireside|fireplace|forge|smithy|cottage|hut|cabin|bedroom|room|chamber|study|library|lodge)\b/],
  ["forest", /\b(forest|wood|woods|woodland|grove|glade|jungle|garden|meadow|orchard|farm|field|clearing|thicket|valley|river|road|trail)\b/],
  ["city", /\b(city|town|market|bazaar|square|street|streets|alley|plaza|village|district|quarter|capital|gate)\b/],
  ["wind", /\b(mountain|peak|cliff|pass|plains|steppe|desert|tundra|tower|rooftop|ridge|highland|moor|hill|ruins|wasteland)\b/],
  ["night", /\b(night|graveyard|cemetery|midnight)\b/],
];

/** The sound for a place: its own pick, else a guess from its name, then its description. */
export function ambienceFor(place?: Pick<Location, "name" | "description" | "ambience">): Ambience | null {
  if (!place) return null;
  if (place.ambience === SILENT) return null;
  if (place.ambience && place.ambience in SOUNDS) return place.ambience as Ambience;
  for (const text of [place.name, place.description]) {
    const t = (text ?? "").toLowerCase();
    for (const [sound, re] of HINTS) if (re.test(t)) return sound;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------

const FADE = 2.5;
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let playing: { sound: Ambience; src: AudioBufferSourceNode; gain: GainNode } | null = null;
let wanted: Ambience | null = null;
let volume = 0;
const buffers = new Map<Ambience, Promise<AudioBuffer>>();

function audio(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
    // Browsers start audio suspended until the page is clicked.
    const wake = () => ctx?.state === "suspended" && ctx.resume();
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
  }
  return ctx;
}

function load(sound: Ambience): Promise<AudioBuffer> {
  let p = buffers.get(sound);
  if (!p) {
    p = fetch(SOUNDS[sound].file)
      .then((r) => {
        if (!r.ok) throw new Error(`${SOUNDS[sound].file}: ${r.status}`);
        return r.arrayBuffer();
      })
      .then((b) => audio().decodeAudioData(b));
    p.catch(() => buffers.delete(sound));
    buffers.set(sound, p);
  }
  return p;
}

function fadeOut(node: { src: AudioBufferSourceNode; gain: GainNode }) {
  const c = audio();
  node.gain.gain.cancelScheduledValues(c.currentTime);
  node.gain.gain.setValueAtTime(node.gain.gain.value, c.currentTime);
  node.gain.gain.linearRampToValueAtTime(0, c.currentTime + FADE);
  node.src.stop(c.currentTime + FADE + 0.1);
}

/** Plays this sound (or silence), crossfading from whatever is playing. */
export async function setAmbience(sound: Ambience | null) {
  wanted = sound;
  if (playing?.sound === sound) return;
  if (!sound || volume <= 0) {
    if (playing) fadeOut(playing);
    playing = null;
    return;
  }
  let buffer: AudioBuffer;
  try {
    buffer = await load(sound);
  } catch (err) {
    console.warn("Couldn't load ambience", err);
    return;
  }
  // The place changed again while this loaded.
  if (wanted !== sound || playing?.sound === sound) return;
  const c = audio();
  if (playing) fadeOut(playing);
  const src = c.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0, c.currentTime);
  gain.gain.linearRampToValueAtTime(1, c.currentTime + FADE);
  src.connect(gain).connect(master!);
  // Start somewhere in the loop, so revisiting a place doesn't always replay the same opening.
  src.start(0, Math.random() * buffer.duration);
  playing = { sound, src, gain };
}

export function setAmbienceVolume(v: number) {
  const was = volume;
  volume = Math.max(0, Math.min(1, v));
  if (master && ctx) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.2);
  if (was <= 0 && volume > 0 && wanted) setAmbience(wanted);
  if (volume <= 0 && playing) {
    const w = wanted;
    setAmbience(null);
    wanted = w;
  }
}
