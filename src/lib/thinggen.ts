/**
 * Writes the objects of a place: when a story first arrives somewhere that
 * has none, from the Places tab, and for a whole world in the wizard. The
 * model says what stands there; the numbers are kept in bounds here, and
 * what's in a chest is drawn by the game when someone looks (lib/things.ts).
 */
import type { ID, Location, Settings, Thing, World } from "../types";
import { newId } from "./defaults";
import { completeJSON } from "./llm";
import { inParallel, AT_ONCE } from "./pool";
import { gatheringOf, rollSpots } from "./gathering";
import { says } from "./loot";
import { craftingOf, stationOf, stationsFor } from "./recipes";
import { withFeel } from "./worldgen";

const STURDY = { fragile: 1, light: 2, solid: 4, heavy: 7, unbreakable: undefined } as const;
const LOCKS = { "not locked": undefined, "simple lock": 10, "good lock": 14, "masterful lock": 18 } as const;

/** What the model says of an object. */
export interface RawThing {
  name: string;
  text: string;
  sturdy: keyof typeof STURDY;
  opens: boolean;
  lock: keyof typeof LOCKS;
  container: boolean;
  light: "no" | "lit" | "unlit";
  portable: boolean;
}

const str = { type: "string" } as const;
const bool = { type: "boolean" } as const;
export const THING_SCHEMA = {
  type: "object",
  properties: {
    name: { ...str, maxLength: 40 },
    text: { ...str, maxLength: 110 },
    sturdy: { type: "string", enum: Object.keys(STURDY) },
    opens: bool,
    lock: { type: "string", enum: Object.keys(LOCKS) },
    container: bool,
    light: { type: "string", enum: ["no", "lit", "unlit"] },
    portable: bool,
  },
  required: ["name", "text", "sturdy", "opens", "lock", "container", "light", "portable"],
};

export const THING_GUIDE = `- name: 1-4 plain words, capitalized: "Iron Chest", "Wall Torch", "Cellar Door". No people, creatures or names of places, and nothing that someone there owns and uses (a bard's lute, a guard's spear).
- text: one short phrase on what it looks like, 4-12 words. Never what is inside it, or that it is locked, open or lit.
- sturdy: fragile (glass, clay), light (a torch, a crate), solid (a door, a chest), heavy (an iron gate, a statue), unbreakable (part of the building, or too big to break).
- opens: whether it has a lid, a door or a shutter that opens.
- lock: only for things that open. Most aren't locked.
- container: whether things are kept in or on it: chests, cupboards, shelves, desks, sacks. Not doors, tables with nothing on them, lamps or statues.
- light: no, unless it burns or glows and can be put out; then whether it's lit now.
- portable: small enough to put in a pack and carry off: a lantern, a book, a bell. Never furniture, chests or doors.`;

const NOT_THINGS = /\b(floor|wall|walls|ceiling|roof|sky|air|street|road|path|room|crowd|people|smell|sound|shadow|shadows|view)$/i;

/** Something one goes into rather than up to: a place on the map, not an object in one. */
export const isBuilding = (name: string) =>
  /\b(house|hall|guildhall|inn|tavern|temple|shrine|church|chapel|cathedral|tower|shop|store|smithy|forge|workshop|warehouse|library|archives?|academy|school|barracks|keep|castle|palace|manor|mansion|lodge|mill|bathhouse|theat(?:er|re)|museum|hospital|clinic|station|office|hotel|bar|factory|building|quarters|bedroom|bedchamber|chambers?|attic|cellar|basement|kitchen|pantry|storeroom)$/i.test(name.trim()) && !/\b(bird|dog|doll|model|toy|chicken|hen)\b/i.test(name);

/** Carried and used in a hand: nothing is ever kept in one, whatever the model says. */
const IN_HAND = /\b(pick|pickaxe|axe|hatchet|sickle|scythe|hammer|mallet|chisel|saw|shovel|spade|trowel|crowbar|wrench|spanner|screwdriver|pliers|tongs|shears|scissors|knife|dagger|sword|spear|bow|staff|club|pistol|rifle|rope|chain|broom|whetstone|spyglass|compass|book|scroll|map|key|bell|flute|lute)s?$/i;

/** Gives light, and keeps nothing: an oven or a fireplace may well. */
const LAMPS = /\b(lantern|lamp|candle|candlestick|candelabra|torch|chandelier|flashlight|light)s?$/i;

/** An object from what the model said, or null when it isn't one. */
export function thingFrom(r: Partial<RawThing>): Thing | null {
  const name = (r.name ?? "").replace(/^(a|an|the)\s+/i, "").replace(/[.:;]+$/, "").trim();
  if (name.length < 2 || NOT_THINGS.test(name)) return null;
  const lock = r.opens && (r.container || !r.light || r.light === "no") ? LOCKS[r.lock ?? "not locked"] : undefined;
  // One that stands open or shut, or is too heavy to lift (a great bell), is no hand tool.
  const inHand = !r.opens && IN_HAND.test(name) && !["heavy", "unbreakable"].includes(r.sturdy ?? "solid");
  const holds = !!r.container && !inHand && !LAMPS.test(name);
  // A lantern has a little door, but nobody opens it for that.
  const opens = !!r.opens && (holds || !r.light || r.light === "no");
  return {
    id: newId(),
    name: name.charAt(0).toUpperCase() + name.slice(1),
    text: (r.text ?? "").trim(),
    durability: STURDY[r.sturdy ?? "solid"],
    ...(opens && { opens: true }),
    ...(lock && { lock }),
    ...(holds && { holds }),
    ...(r.light && r.light !== "no" && { light: r.light }),
    ...((r.portable || (inHand && r.container)) && !holds && !opens && { takes: true }),
  };
}

/** Objects for one place. `now`: what's going on there, when a story arrives. */
export async function generateThings({ settings, world, places, place, count, avoid = [], idea = "", now = "", spots = true, signal }: { settings: Settings; world: World; places: Location[]; place: Location; count: number; avoid?: string[]; idea?: string; now?: string; /** Roll what there is to gather, too. */ spots?: boolean; signal?: AbortSignal }): Promise<Thing[]> {
  const parent = places.find((l) => l.id === place.parentId);
  const inside = places.filter((l) => l.parentId === place.id);
  const gather = spots ? rollSpots(world, places, place).filter((t) => !avoid.some((x) => x.toLowerCase() === t.name.toLowerCase())) : [];
  avoid = [...avoid, ...gather.map((t) => t.name)];
  const res = await completeJSON<{ objects: RawThing[] }>({
    profile: settings.chatModel,
    signal,
    schemaName: "objects",
    maxTokens: 120 + count * 110,
    temperature: 0.8,
    schema: { type: "object", properties: { objects: { type: "array", minItems: Math.max(1, count - 1), maxItems: count, items: THING_SCHEMA } }, required: ["objects"] },
    messages: [
      {
        role: "system",
        content: `You furnish the places of a roleplay world with objects people can use: open, light, break, search or carry off. For one place, name ${count === 1 ? "one object" : `${Math.max(1, count - 1)} to ${count} objects`} that would really stand there.
${THING_GUIDE}

Choose different kinds: something that holds things, something that gives light where it's dark, something of use in a pinch. Ordinary objects fit ordinary places; a wild place has a hollow log or a loose boulder, not a cupboard. What the description of the place mentions comes first.`,
      },
      {
        role: "user",
        content: [
          `## World: ${world.name}\n${withFeel(world).description.slice(0, 900)}`,
          `## The place: ${place.name}${parent ? ` (in ${parent.name})` : ""}\n${place.description || "(no description)"}`,
          inside.length > 0 && `## Places inside it (they have their own objects)\n${inside.slice(0, 12).map((l) => l.name).join(", ")}`,
          now.trim() && `## Right now\n${now.trim().slice(-900)}`,
          avoid.length > 0 && `## Here already (don't repeat)\n${avoid.join(", ")}`,
          idea.trim() && `## Asked for\n${idea.trim()}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
  });
  const seen = new Set(avoid.map((x) => x.toLowerCase()));
  // A second oak beside the Oak Tree would only be one nobody can fell.
  const g = gatheringOf(world);
  const likeSpot = spots ? [...new Set(gather.flatMap((t) => { const s = g.spots.find((x) => x.id === t.spot); return g.types.find((x) => x.key === s?.type)?.words ?? []; }))] : [];
  const made = (res.objects ?? []).flatMap((r) => {
    const t = thingFrom(r);
    if (!t || seen.has(t.name.toLowerCase()) || (!t.holds && likeSpot.some((w) => says(t.name.split(" ").pop()!, w)))) return [];
    seen.add(t.name.toLowerCase());
    return [t];
  });
  return [...gather, ...missingStations(world, place, [...avoid, ...made.map((t) => t.name)]), ...made];
}

/** A smithy has a forge, whether or not anyone thought of it. */
export function missingStations(world: World, place: Location, there: string[]): Thing[] {
  const crafting = craftingOf(world);
  const has = new Set(there.map((name) => stationOf({ name }, crafting)?.key));
  return stationsFor(place, crafting).filter((s) => !has.has(s.key)).map((s) => ({ id: newId(), name: s.name, text: "Worn from years of use", durability: 7 }));
}

/** The places worth furnishing ahead: ones without objects that aren't just the lands other places lie in. */
export const barePlaces = (world: World): Location[] => world.locations.filter((l) => !l.things?.length && !world.locations.some((x) => x.parentId === l.id && !x.between));

/** The world with these objects in one of its places. */
export const withThings = (w: World, placeId: ID, things: Thing[]): World => ({ ...w, locations: w.locations.map((l) => (l.id === placeId ? { ...l, things } : l)), updatedAt: Date.now() });

/** Objects for many places, several at a time; `onPlace` gets each as it's done. One that fails is left for the story's arrival. */
export async function furnishWorld({ settings, world, places, signal, onPlace }: { settings: Settings; world: World; places: Location[]; signal: AbortSignal; onPlace: (id: ID, things: Thing[]) => void }): Promise<void> {
  await inParallel(
    places,
    AT_ONCE,
    async (place) => {
      const things = await generateThings({ settings, world, places: world.locations, place, count: 4, signal }).catch((err) => {
        if (!signal.aborted) console.warn(`No objects for ${place.name}`, err);
        return [];
      });
      if (!signal.aborted && things.length) onPlace(place.id, things);
    },
    signal,
  );
}
