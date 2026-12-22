/**
 * Writes landmarks for a world's list, and the details of one when a journey
 * comes to it. The game draws which; the model only says what this one is like.
 */
import type { ID, Landmark, LandmarkKind, Location, Settings, World } from "../types";
import { newId } from "./defaults";
import { completeJSON } from "./llm";
import { loreOf } from "./lore";
import { placesOn } from "./map";
import { drawLandmark, isBuiltIn, landmarkKind, LANDMARK_KINDS, travelOf, type Stop } from "./travel";
import { withFeel } from "./worldgen";

const str = { type: "string" } as const;
const ANYWHERE = "anywhere";
/** Words of a landmark's name that don't say what it is. */
const PLAIN = new Set(["wooden", "stone", "standing", "wayside", "roadside", "abandoned", "broken", "ruins", "ruined", "lone", "shallow", "bare", "travellers"]);
const OFTEN = { common: 10, uncommon: 5, rare: 1.5 } as const;
const MAPS = { "between lands": ["world"], "within a land": ["land"], both: undefined } as const;

/** New landmarks for a world's list (its own aren't included). */
export async function generateLandmarks({ settings, world, count, idea = "", avoid = [], signal }: { settings: Settings; world: World; count: number; idea?: string; avoid?: string[]; signal?: AbortSignal }): Promise<Landmark[]> {
  const lands = placesOn(world.locations, undefined);
  const have = travelOf(world).landmarks;
  const one = count === 1;
  const res = await completeJSON<{ landmarks: { name: string; hint: string; kind: LandmarkKind; often: keyof typeof OFTEN; found: keyof typeof MAPS; land: string }[] }>({
    profile: settings.chatModel,
    signal,
    schemaName: "landmarks",
    maxTokens: 200 + count * 130,
    temperature: 0.9,
    schema: {
      type: "object",
      properties: {
        landmarks: {
          type: "array",
          minItems: count,
          maxItems: count,
          items: {
            type: "object",
            properties: {
              name: str,
              hint: str,
              kind: { type: "string", enum: LANDMARK_KINDS.map((k) => k.key) },
              often: { type: "string", enum: Object.keys(OFTEN) },
              found: { type: "string", enum: Object.keys(MAPS) },
              land: { type: "string", enum: [ANYWHERE, ...new Set(lands.map((l) => l.name))] },
            },
            required: ["name", "hint", "kind", "often", "found", "land"],
          },
        },
      },
      required: ["landmarks"],
    },
    messages: [
      {
        role: "system",
        content: `You list the small things travellers pass on the roads of a roleplay world: ${one ? "one of them" : `${count} of them`}. Each is a kind of place that could turn up many times, not one famous place: "Wooden Bridge", "Watchtower Ruins", never a proper name. Mostly mundane; the world's own nature shows in what they're made of and what wears them down.
- name: 1-3 plain words.
- hint: ONE short phrase of 4-10 words, never a sentence: "Over a stream, a gully or a dry bed". Leave the details open.
- kind: landmark (an ordinary thing by the road), stopover (people, rest, a bit of trade), dungeon (a way in to somewhere dangerous).${one ? "" : " Most are landmarks; one or two stopovers; two dungeons at most."}
- often: how often you'd come across one. Dungeons are rare.
- found: between lands (long roads through the wild), within a land (shorter ways between its places), or both.
- land: the one land it's found in, or "${ANYWHERE}"${one ? "" : " (about half of them)"}.`,
      },
      {
        role: "user",
        content: [
          `## World: ${world.name}\n${withFeel(world).description}`,
          loreOf(world) && `## Lore\n${loreOf(world).slice(0, 3000)}`,
          lands.length > 0 && `## Lands\n${lands.map((l) => `- ${l.name}: ${l.description.slice(0, 160)}`).join("\n")}`,
          `## Already on the list (don't repeat)\n${[...have.map((l) => l.name), ...avoid].join(", ")}`,
          idea.trim() && `## Asked for\n${idea.trim()}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
  });
  const taken = new Set([...have.map((l) => l.name), ...avoid].map((n) => n.trim().toLowerCase()));
  return (res.landmarks ?? []).flatMap((l): Landmark[] => {
    const name = l.name?.trim();
    if (!name || taken.has(name.toLowerCase())) return [];
    taken.add(name.toLowerCase());
    const land = lands.find((x) => x.name === l.land)?.id;
    const maps = MAPS[l.found];
    const kind = landmarkKind(l.kind).key;
    // Danger stays rare, whatever the model says.
    const weight = Math.min(OFTEN[l.often] ?? 5, kind === "dungeon" ? 2 : 10);
    return [{ id: newId(), name, hint: (l.hint?.trim() ?? "").split(/(?<=[.!?])\s+/)[0].replace(/\.$/, ""), kind, weight, ...(maps && { maps: [...maps] }), ...(land && { placeIds: [land] }) }];
  });
}

/** A different landmark in the place of one. */
export async function replaceLandmark(settings: Settings, world: World, landmark: Landmark, signal?: AbortSignal): Promise<Landmark> {
  const landmarks = travelOf(world).landmarks.filter((l) => l.id !== landmark.id);
  const [made] = await generateLandmarks({ settings, world: { ...world, travel: { ...world.travel, landmarks } }, count: 1, avoid: [landmark.name], signal });
  if (!made) throw new Error("It came back the same as before. Try again.");
  return made;
}

/** A world's list with new ones for it: the built-in ones stay, ones generated before go when `fresh`. */
export const withLandmarks = (world: World, made: Landmark[], fresh = false): World => {
  const have = travelOf(world).landmarks;
  return { ...world, travel: { ...world.travel, landmarks: [...made, ...(fresh ? have.filter(isBuiltIn) : have)] }, updatedAt: Date.now() };
};

/** Draws a landmark for a stop and writes what this one is like. Without an answer from the model it keeps its plain name. */
export async function makeStop({ settings, world, places, stop, signal }: { settings: Settings; world: World; places: Location[]; stop: Stop; signal?: AbortSignal }): Promise<Location | undefined> {
  if (stop.place) return stop.place;
  const met = places.flatMap((l) => (l.between ? [l.between.landmarkId] : []));
  const drawn = drawLandmark(world, stop.depth, stop.touches, met);
  if (!drawn) return undefined;
  const nameOf = (id: ID | undefined) => places.find((l) => l.id === id);
  const [from, to, land] = [nameOf(stop.between.from), nameOf(stop.between.to), nameOf(stop.parentId)];
  const taken = new Set(places.map((l) => l.name.trim().toLowerCase()));
  const kind = landmarkKind(drawn.kind);
  let name = drawn.name;
  let description = drawn.hint.trim().replace(/\.?$/, ".");
  try {
    const got = await completeJSON<{ name: string; description: string }>({
      profile: settings.chatModel,
      signal,
      schemaName: "landmark",
      maxTokens: 220,
      temperature: 0.9,
      schema: { type: "object", properties: { name: str, description: str }, required: ["name", "description"] },
      messages: [
        {
          role: "system",
          content: `You add small places to the map of a roleplay world. This one is a ${drawn.name}${drawn.hint ? ` (${drawn.hint})` : ""}, and nothing else: ${kind.tell}.
- name: 2-4 words that say plainly it is a ${drawn.name}, and tell it from others: an Iron Gate might be "Chained Gate" or "Crooked Gate" (don't use those). Not grand, not poetic.
- description: 2 short sentences of what is there to see, hear or smell, with one small particular detail. True at any hour, in any season and weather: no dawn, dusk, sun, rain or snow. Present tense. No characters by name, no events, nothing about travellers arriving.`,
        },
        {
          role: "user",
          content: [
            `World: ${world.name}. ${withFeel(world).description}`,
            land ? `In ${land.name}: ${land.description.slice(0, 300)}` : undefined,
            `On the way between ${from?.name} (${from?.description.slice(0, 200)}) and ${to?.name} (${to?.description.slice(0, 200)}).`,
            `Write the ${drawn.name}.`,
            `Names already used: ${places.filter((l) => l.parentId === stop.parentId).map((l) => l.name).join(", ")}.`,
          ]
            .filter(Boolean)
            .join("\n\n"),
        },
      ],
    });
    // It has to be what was drawn: a cart that came back as a shrine keeps its plain name and hint.
    const about = `${got.name} ${got.description}`.toLowerCase();
    const words = drawn.name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3 && !PLAIN.has(w));
    if (!words.length || words.some((w) => about.includes(w.slice(0, 4)))) {
      if (got.name?.trim()) name = got.name.trim().replace(/[.]+$/, "");
      if (got.description?.trim()) description = got.description.trim();
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    console.warn("Landmark details failed", err);
  }
  if (taken.has(name.toLowerCase())) name = `${name} near ${(from ?? to)?.name ?? "the Road"}`;
  return { id: newId(), name, description, parentId: stop.parentId, map: stop.cell, interior: false, between: { ...stop.between, landmarkId: drawn.id, kind: drawn.kind } };
}
