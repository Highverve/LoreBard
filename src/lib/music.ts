/**
 * Plays music over a place's ambience, one track at a time: a new one fades in
 * while the last fades out. A fight's music loops until the fight is over;
 * anything else plays once, and a fight still going then gets its music back.
 */
import { useEffect, useRef } from "react";
import type { Chat, GameEvent, MusicDef, World } from "../types";
import { useStore } from "../store";
import { audio, duck, loadSound } from "./ambience";
import { fightTrack, musicOf, trackForEvents } from "./audio";
import { fightOf } from "./combat";

const FADE = 1.8;
/** The ambience under music, against its usual volume. */
const UNDER = 0.35;

interface Playing {
  def: MusicDef;
  src: AudioBufferSourceNode;
  gain: GainNode;
  loop: boolean;
  /** When it began, less how far in. */
  since: number;
}
let master: GainNode | null = null;
let volume = 0;
let playing: Playing | null = null;
/** What loops until told otherwise: a fight's music. */
let bed: MusicDef | null = null;
/** How far the bed had got when something else took over. */
let bedAt = 0;
/** The latest thing asked for: what loads slower than something asked for later isn't started. */
let asked = 0;

function out(): GainNode {
  const c = audio();
  if (!master) {
    master = c.createGain();
    master.gain.value = volume;
    master.connect(c.destination);
  }
  return master;
}

function stop() {
  if (!playing) return;
  const c = audio();
  const { src, gain, loop, since } = playing;
  if (loop) bedAt = (c.currentTime - since) % (src.buffer?.duration || 1);
  gain.gain.cancelScheduledValues(c.currentTime);
  gain.gain.setValueAtTime(gain.gain.value, c.currentTime);
  gain.gain.linearRampToValueAtTime(0, c.currentTime + FADE);
  src.onended = null;
  src.stop(c.currentTime + FADE + 0.1);
  playing = null;
}

async function start(def: MusicDef, loop: boolean, at = 0) {
  const mine = ++asked;
  let buffer: AudioBuffer;
  try {
    buffer = await loadSound(def.src);
  } catch (err) {
    console.warn("Couldn't load music", err);
    return;
  }
  if (mine !== asked || volume <= 0) return;
  stop();
  const c = audio();
  const src = c.createBufferSource();
  src.buffer = buffer;
  src.loop = loop;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0, c.currentTime);
  // A cue's first notes are its best: it comes in quickly.
  gain.gain.linearRampToValueAtTime(def.level, c.currentTime + (loop ? FADE : 0.25));
  src.connect(gain).connect(out());
  src.start(0, at);
  playing = { def, src, gain, loop, since: c.currentTime - at };
  duck(UNDER);
  src.onended = () => {
    if (playing?.src !== src) return;
    playing = null;
    if (bed) void start(bed, true, bedAt);
    else duck(1);
  };
}

/** The music that loops from here on, or none. */
export function setBed(def: MusicDef | null) {
  if (bed?.id === def?.id && bed?.src === def?.src) {
    bed = def;
    return;
  }
  bed = def;
  bedAt = 0;
  if (def) {
    if (volume > 0) void start(def, true);
  } else if (!playing || playing.loop) {
    // Also drops a bed still loading, but never a cue on its way in.
    if (!cueLoading) asked++;
    stop();
    duck(1);
  }
}

let cueLoading = false;
/** Plays once, over whatever was playing. */
export async function playCue(def: MusicDef) {
  if (volume <= 0) return;
  cueLoading = true;
  try {
    await start(def, false);
  } finally {
    cueLoading = false;
  }
}

export function setMusicVolume(v: number) {
  const was = volume;
  volume = Math.max(0, Math.min(1, v));
  if (master) master.gain.setTargetAtTime(volume, audio().currentTime, 0.2);
  if (volume <= 0) {
    asked++;
    stop();
    duck(1);
  } else if (was <= 0 && bed) void start(bed, true, bedAt);
}

/** What's playing now, for tests and the curious. */
export const nowPlaying = () => (playing ? { id: playing.def.id, loop: playing.loop } : null);

/** Silence: the adventure was left. */
export function stopMusic() {
  asked++;
  bed = null;
  stop();
  duck(1);
}

// ---------------------------------------------------------------------------
// Following the story
// ---------------------------------------------------------------------------

/** Only the last few messages can hold something new. */
const TAIL = 8;
type Seen = { chatId: string; keys: Set<string> };

const keyOf = (messageId: string, swipe: number, e: GameEvent) =>
  [messageId, swipe, e.type, "change" in e ? e.change : "", "outcome" in e ? e.outcome : "", "questId" in e ? e.questId : "", "stepId" in e ? e.stepId : "", e.type === "xp" ? `${e.actorId}|${e.levelTo ?? ""}` : ""].join(":");

/** What happened since the last look. The first look at an adventure finds nothing new: it's all old news. */
export function newEvents(chat: Chat, seen: Seen | null): { events: GameEvent[]; seen: Seen } {
  const first = seen?.chatId !== chat.id;
  const keys = first ? new Set<string>() : seen!.keys;
  const events: GameEvent[] = [];
  for (const m of first ? chat.messages : chat.messages.slice(-TAIL))
    for (const [i, s] of m.swipes.entries())
      for (const e of s.events ?? []) {
        if (e.type !== "combat" && e.type !== "quest" && e.type !== "xp" && e.type !== "death") continue;
        const key = keyOf(m.id, i, e);
        if (keys.has(key)) continue;
        // One on another version of the message waits until that one is shown.
        if (!first && i !== m.activeSwipe) continue;
        keys.add(key);
        if (!first) events.push(e);
      }
  return { events, seen: { chatId: chat.id, keys } };
}

/** Plays an adventure's music as things happen in it. */
export function useMusic(chat: Chat | undefined, world: World | undefined) {
  const settings = useStore((s) => s.settings);
  const list = musicOf(world, settings);
  const level = settings.musicVolume;
  const reading = useStore((s) => s.generating?.chatId === chat?.id && s.generating?.phase === "dm");
  const seen = useRef<Seen | null>(null);

  useEffect(() => setMusicVolume(level), [level]);
  useEffect(() => stopMusic, [chat?.id]);

  useEffect(() => {
    if (!chat) return;
    const r = newEvents(chat, seen.current);
    seen.current = r.seen;
    const cue = r.events.length ? trackForEvents(list, r.events, chat.playerCharacterId) : undefined;
    if (cue) void playCue(cue);
  }, [chat, list]);

  const fight = chat && fightOf(chat);
  const aim = fight?.intent?.aim;
  // Play nobody keeps score of is no occasion for a fight's music.
  const loop = fight && !fight.unscored && !fight.quiet ? fightTrack(list, aim, fight.from) : undefined;
  // What a fight is for is read just after it begins: its music waits for that.
  const unsure = !!fight && !aim && reading;
  useEffect(() => {
    if (unsure) return;
    const t = setTimeout(() => setBed(loop ?? null), loop ? 500 : 0);
    return () => clearTimeout(t);
  }, [loop, unsure, chat?.id]);
}
