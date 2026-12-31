/**
 * Each world's sounds: ambiences that loop in its places (see lib/ambience.ts)
 * and music that plays when something happens (see lib/music.ts). A world
 * without its own uses the defaults, and gets its own copy with the first change.
 */
import type { Aim, AmbienceDef, GameEvent, ID, MusicCue, MusicDef, Settings, World } from "../types";
import { useStore } from "../store";
import { deleteImage, isImageRef } from "./images";

/** Stands for the defaults where a world's id goes. */
export const DEFAULTS = "default";

/** The music that ships with LoreBard (public/music). */
export const BUILT_IN_MUSIC: MusicDef[] = (
  [
    ["fight", "Battle", ["fight"]],
    ["kill", "To the death", ["fight:kill"]],
    ["brawl", "Tavern brawl", ["fight:brawl"]],
    ["spar", "Festival contest", ["fight:spar"]],
    ["victory", "Victory", ["victory"]],
    ["defeat", "Defeat", ["defeat"]],
    ["truce", "Truce", ["truce"]],
    ["quest-found", "A quest found", ["quest:offer"]],
    ["quest-step", "A step done", ["quest:step"]],
    ["quest-done", "Quest completed", ["quest:complete"]],
    ["quest-failed", "Quest failed", ["quest:fail"]],
    ["level", "A new level", ["level"]],
  ] as [string, string, MusicCue[]][]
).map(([id, name, when], i) => ({ id: `music:${id}`, name, when, src: `/music/${id}.ogg`, level: 1, createdAt: i }));

/** When music can play. The first group loops for as long as the fight lasts; the rest play once. */
export const CUES: { group: string; cues: { key: MusicCue; label: string; about: string }[] }[] = [
  {
    group: "While fighting",
    cues: [
      { key: "fight", label: "Any fight", about: "Any fight without music of its own below" },
      { key: "fight:kill", label: "To the death", about: "They mean to kill" },
      { key: "fight:seize", label: "An arrest", about: "They mean to take you alive" },
      { key: "fight:steal", label: "A robbery", about: "They are after what you carry" },
      { key: "fight:brawl", label: "A brawl", about: "Fists, in anger" },
      { key: "fight:spar", label: "Sparring", about: "A friendly match" },
    ],
  },
  {
    group: "After a fight",
    cues: [
      { key: "victory", label: "Won", about: "The fight is won" },
      { key: "defeat", label: "Lost", about: "The fight is lost, however it ended if nothing below has music" },
      { key: "captured", label: "Captured", about: "They led you away" },
      { key: "robbed", label: "Robbed", about: "They got away with what they wanted" },
      { key: "truce", label: "Truce", about: "Both sides agreed to stop" },
      { key: "escaped", label: "Escaped", about: "You got away" },
    ],
  },
  {
    group: "Quests and more",
    cues: [
      { key: "quest:offer", label: "Quest found", about: "Someone offers you a quest" },
      { key: "quest:accept", label: "Quest taken on", about: "You take a quest on" },
      { key: "quest:step", label: "Step done", about: "A step of a quest is done" },
      { key: "quest:fail", label: "Quest failed", about: "A quest failed" },
      { key: "quest:complete", label: "Quest completed", about: "A quest is done" },
      { key: "level", label: "Level up", about: "Your character reaches a new level" },
    ],
  },
];

// ---------------------------------------------------------------------------
// What a world has
// ---------------------------------------------------------------------------

/** Ambiences in matching order: the first whose keywords fit a place wins. */
export const sortedAmbiences = (all: Record<ID, AmbienceDef>) => Object.values(all).sort((a, b) => a.createdAt - b.createdAt);
export const ambiencesOf = (world: Pick<World, "audio"> | undefined, defaults: Record<ID, AmbienceDef>) => world?.audio?.ambiences ?? sortedAmbiences(defaults);
export const musicOf = (world: Pick<World, "audio"> | undefined, settings: Pick<Settings, "music">) => world?.audio?.music ?? settings.music ?? BUILT_IN_MUSIC;

export interface AudioLists {
  ambiences: AmbienceDef[];
  music: MusicDef[];
}

/** A world's list as it stands (or the defaults'). */
export function listOf<K extends keyof AudioLists>(owner: ID, kind: K): AudioLists[K] {
  const s = useStore.getState();
  const world = owner === DEFAULTS ? undefined : s.worlds[owner];
  return (kind === "ambiences" ? ambiencesOf(world, s.ambiences) : musicOf(world, s.settings)) as AudioLists[K];
}

/** Changes a world's list, or the defaults'. Sounds nothing uses any more are deleted. */
export function changeList<K extends keyof AudioLists>(owner: ID, kind: K, fn: (list: AudioLists[K]) => AudioLists[K]) {
  const s = useStore.getState();
  const before = listOf(owner, kind);
  const after = fn(before);
  if (owner !== DEFAULTS) {
    const w = s.worlds[owner];
    if (!w) return;
    s.saveWorld({ ...w, audio: { ...w.audio, [kind]: after }, updatedAt: Date.now() });
  } else if (kind === "music") s.setSettings({ music: after as MusicDef[] });
  else {
    // Kept as records of their own, in order of their times.
    const old = before as AmbienceDef[];
    const now = Date.now();
    (after as AmbienceDef[]).forEach((d, i) => {
      const next = { ...d, createdAt: old[i]?.createdAt ?? now + i };
      if (JSON.stringify(next) !== JSON.stringify(old.find((o) => o.id === d.id))) s.saveAmbience(next);
    });
    for (const o of old) if (!after.some((d) => d.id === o.id)) s.deleteAmbience(o.id);
  }
  dropSounds(before.map((d) => d.src));
}

/** Back to the defaults (for the defaults' own music: to what ships with LoreBard). */
export function resetList(owner: ID, kind: keyof AudioLists) {
  const s = useStore.getState();
  const before = listOf(owner, kind);
  const w = s.worlds[owner];
  if (w) {
    const { [kind]: _, ...rest } = w.audio ?? {};
    s.saveWorld({ ...w, audio: Object.keys(rest).length ? rest : undefined, updatedAt: Date.now() });
  } else if (owner === DEFAULTS && kind === "music") s.setSettings({ music: undefined });
  else return;
  dropSounds(before.map((d) => d.src));
}

/** Deletes uploaded sounds that nothing plays any more. Worlds that copied a list share its files. */
export function dropSounds(refs: string[]) {
  const s = useStore.getState();
  const used = new Set([...Object.values(s.worlds).flatMap((w) => [...(w.audio?.ambiences ?? []), ...(w.audio?.music ?? [])]), ...Object.values(s.ambiences), ...(s.settings.music ?? [])].map((d) => d.src));
  for (const ref of new Set(refs)) if (isImageRef(ref) && !used.has(ref)) void deleteImage(ref);
}

// ---------------------------------------------------------------------------
// What plays when
// ---------------------------------------------------------------------------

/** The cues something that happened sets off, the closest first. */
export function cuesOf(e: GameEvent, playerId?: ID): MusicCue[] {
  if (e.type === "combat" && e.change === "end")
    switch (e.outcome) {
      case "victory":
      case "defeat":
      case "truce":
      case "escaped":
        return [e.outcome];
      case "seized":
        return ["captured", "defeat"];
      case "robbed":
        return ["robbed", "defeat"];
      default:
        return [];
    }
  if (e.type === "quest" && (e.change === "offer" || e.change === "accept" || e.change === "step" || e.change === "fail" || e.change === "complete")) return [`quest:${e.change}`];
  // A fight that was lost has been heard already.
  if (e.type === "death" && e.change === "fall" && !e.rounds) return ["defeat"];
  if (e.type === "xp" && e.levelTo && e.actorId === playerId) return ["level"];
  return [];
}
/** When several things happen at once, the first of these is heard. */
const WEIGHT: MusicCue[] = ["victory", "defeat", "captured", "robbed", "truce", "escaped", "quest:complete", "quest:fail", "level", "quest:offer", "quest:accept", "quest:step"];

/** The track for the first of these cues that has any; `pick` settles it when several do. */
export function trackFor(list: MusicDef[], cues: MusicCue[], pick = Math.random()): MusicDef | undefined {
  for (const cue of cues) {
    const fit = list.filter((t) => t.src && t.when.includes(cue));
    if (fit.length) return fit[Math.floor(pick * fit.length) % fit.length];
  }
  return undefined;
}

/** What to play for a handful of things that just happened. */
export function trackForEvents(list: MusicDef[], events: GameEvent[], playerId?: ID): MusicDef | undefined {
  const all = events.map((e) => cuesOf(e, playerId)).filter((c) => c.length);
  all.sort((a, b) => WEIGHT.indexOf(a[0]) - WEIGHT.indexOf(b[0]));
  for (const cues of all) {
    const t = trackFor(list, cues);
    if (t) return t;
  }
  return undefined;
}

/** The track that loops during a fight: the same one all through it. */
export const fightTrack = (list: MusicDef[], aim: Aim | undefined, from: number) => trackFor(list, aim ? [`fight:${aim}`, "fight"] : ["fight"], (from * 0.618034) % 1);
