/** Finds what a world has no pictures for yet, and draws it (the world generator, and lib/idleDraw). */
import type { Chat, ID, Item, Monster, World } from "../types";
import { releaseImages, useStore } from "../store";
import { loreOf } from "./lore";
import { monsterAvoid, monsterPrompt, monstersForWorld, withMonsters } from "./monsters";
import { deriveStates } from "./mechanics";
import { chatPlaces, isPresent, placeOf } from "./scene";
import { iconKey, iconOf, iconPrompt, itemsForWorld } from "./items";
import { deriveThings, thingsAt } from "./things";
import { gatheringOf, spotOf, spotPrompt } from "./gathering";
import { setSpotIcon } from "./paintQueue";
import { characterLooks, drawCharacterPortrait, drawLocation, drawWorld, locationLooks, worldLooks } from "./imagegen";
import { generateImage, holdGpu } from "./comfy";
import { deleteImage, saveImage } from "./images";
import { batchEstimate, left, pictureEstimate, runSpeed, tally, timedPicture, type PictureTimeKind } from "./pace";
import { AT_ONCE, inParallel } from "./pool";
import { styled } from "./styles";

const placeNameIn = (world: World, id?: ID) => world.locations.find((l) => l.id === id)?.name;

export type PictureKind = "world" | "places" | "characters" | "creatures" | "items";
export const PICTURE_KINDS: { key: PictureKind; label: string; timed: PictureTimeKind }[] = [
  { key: "world", label: "The world's picture", timed: "pictureWorld" },
  { key: "places", label: "Places", timed: "picturePlace" },
  { key: "characters", label: "Character portraits", timed: "pictureCharacter" },
  { key: "creatures", label: "Creature portraits", timed: "pictureCreature" },
  { key: "items", label: "Item icons", timed: "pictureItem" },
];

/** A place with a name of its own can be drawn from that and what's around it: places found in play often have no description. */
const namedPlace = (l: { name: string }) => !!l.name.trim() && !/^(new|unnamed) place$/i.test(l.name.trim());

/**
 * What an adventure itself has no pictures for: places found while playing
 * that aren't on the world's map, and what the people here carry that has no
 * icon (gained in play, or theirs from the start), and objects where they
 * are, and creatures here that aren't in the Creatures tab. One picture for each item name, and for each kind.
 */
export function missingInAdventure(chat: Chat): { places: ID[]; items: Item[]; creatures: Monster[] } {
  const s = useStore.getState();
  const world = chat.worldId ? s.worlds[chat.worldId] : undefined;
  const states = deriveStates(chat, withMonsters(chat, s.characters));
  const items = new Map<string, Item>();
  for (const p of chat.participants) {
    if (!isPresent(p) || p.monster) continue;
    for (const i of states[p.characterId]?.inventory ?? []) {
      const key = iconKey(i.name);
      if (!key || i.quantity <= 0 || iconOf(i, chat.itemIcons) || items.has(key)) continue;
      // The world's own items get theirs in the catalog, and copies follow it.
      const own = i.catalogId ? s.items[i.catalogId] : undefined;
      if (own && world && own.worldIds?.includes(world.id)) continue;
      items.set(key, i);
    }
  }
  // An object taken along becomes an item of that name, and keeps its picture.
  for (const { thing, broken } of thingsAt(deriveThings(chat, world), chat.currentLocationId)) {
    const key = iconKey(thing.name);
    if (spotOf(thing, gatheringOf(world))?.spot.icon) continue;
    if (key && !broken && !chat.itemIcons?.[key] && !items.has(key)) items.set(key, { id: thing.id, name: thing.name, description: thing.text, kind: "misc", quantity: 1 });
  }
  const kinds = new Map<string, Monster>();
  for (const m of chat.monsters ?? []) {
    const p = chat.participants.find((x) => x.characterId === m.id);
    if (p && isPresent(p) && !m.sheet.image && !(m.monsterId && s.monsters[m.monsterId]) && !kinds.has(m.sheet.name)) kinds.set(m.sheet.name, m.sheet);
  }
  return { creatures: [...kinds.values()], places: (chat.places ?? []).filter((l) => !l.image && namedPlace(l)).map((l) => l.id), items: [...items.values()] };
}

/** What in this world still has no picture, by kind. `ready` leaves out what has no description yet to draw from. */
export function missingPictures(world: World, ready = false) {
  const s = useStore.getState();
  const told = (x: { name: string; description: string }, picture?: string) => !ready || (!!x.name.trim() && !!(x.description.trim() || picture?.trim()));
  return {
    world: world.image || !told(world) ? [] : [world.id],
    places: world.locations.filter((l) => !l.image && (told(l) || namedPlace(l))).map((l) => l.id),
    characters: Object.values(s.characters).filter((c) => !c.avatar && told(c, c.picture) && c.homes?.some((h) => h.worldId === world.id)).map((c) => c.id),
    creatures: monstersForWorld(Object.values(s.monsters), world.id).filter((m) => !m.image && told(m, m.picture) && m.worldIds.includes(world.id)).map((m) => m.id),
    items: [...itemsForWorld(Object.values(s.items), world.id).filter((i) => !i.icon && told(i, i.picture) && i.worldIds?.includes(world.id)), ...gatheringOf(world).spots.filter((x) => !x.icon && told(x, x.picture))].map((i) => i.id),
  } satisfies Record<PictureKind, ID[]>;
}

/**
 * Draws what the world is missing. Pictures that need the language model to
 * say what to draw (the world, places, characters) get every prompt written
 * first, several at a time, and then everything is drawn in one go: the
 * graphics card changes hands once instead of twice a picture. Prompts are
 * kept in `prompts` as they're written (and dropped once drawn), so a stopped
 * run doesn't write them again.
 */
export async function drawPictures(args: {
  worldId?: ID;
  /** Also what this adventure lacks (see missingInAdventure), before the rest. */
  chatId?: ID;
  kinds: PictureKind[];
  /** Leave out what has no description yet. */
  ready?: boolean;
  signal: AbortSignal;
  prompts: Record<string, string>;
  onPrompts: (prompts: Record<string, string>) => void;
  /** The busy line. */
  onProgress: (line: string) => void;
  onDrawn: (image: string, label: string) => void;
}) {
  const { worldId, chatId, signal } = args;
  const kinds = worldId ? args.kinds : [];
  const st = () => useStore.getState();
  const world = () => st().worlds[worldId!];
  const todo = worldId ? missingPictures(world(), args.ready) : { world: [], places: [], characters: [], creatures: [], items: [] };
  let prompts = { ...args.prompts };
  const setPrompt = (key: string, value?: string) => {
    const next = { ...prompts };
    if (value === undefined) delete next[key];
    else next[key] = value;
    prompts = next;
    args.onPrompts(next);
  };
  /** Each job draws one picture and returns it; `describe` ones first need the language model to write their prompt. */
  const jobs: { key: string; label: string; timed: PictureTimeKind; describe?: () => Promise<string>; run: (looks: string) => Promise<string | undefined> }[] = [];
  const worldText = () => [world().description, loreOf(world())].filter(Boolean).join("\n");
  const chat = () => (chatId ? st().chats[chatId] : undefined);
  const playing = chat();
  if (playing) {
    const lacks = missingInAdventure(playing);
    for (const id of lacks.places) {
      const place = () => chat()?.places?.find((l) => l.id === id);
      jobs.push({
        key: `found:${id}`,
        label: place()?.name ?? "a place",
        timed: "picturePlace",
        describe: async () => {
          const c = chat();
          const loc = place();
          if (!c || !loc) return "";
          const w = c.worldId ? st().worlds[c.worldId] : undefined;
          const parent = loc.parentId ? placeOf(c, w, loc.parentId) : undefined;
          return locationLooks(st().settings, loc, [parent && `${parent.name}: ${parent.description}`, w?.description].filter(Boolean).join("\n"), signal);
        },
        run: async (looks) => {
          const c = chat();
          const w = c?.worldId ? st().worlds[c.worldId] : undefined;
          if (!c || !chatPlaces(c, w).some((l) => l.id === id)) return undefined;
          const pic = await drawLocation(st().settings, looks, w, signal);
          // It may have been added to the world meanwhile.
          const now = w && st().worlds[w.id];
          if (now?.locations.some((l) => l.id === id)) st().saveWorld({ ...now, locations: now.locations.map((l) => (l.id === id ? { ...l, ...pic } : l)), updatedAt: Date.now() });
          else await st().updateChat(c.id, (x) => ({ ...x, places: (x.places ?? []).map((l) => (l.id === id ? { ...l, ...pic } : l)) }));
          return pic.image;
        },
      });
    }
    for (const beast of lacks.creatures)
      jobs.push({
        key: `met:${beast.name}`,
        label: beast.name,
        timed: "pictureCreature",
        run: async () => {
          const home = chat()?.worldId;
          const { image } = await generateImage(styled(st().settings, home ? st().worlds[home] : undefined, "creatures"), { kind: "portrait", prompt: monsterPrompt(beast), signal, creature: { avoid: monsterAvoid(beast) } });
          const ref = await saveImage(image);
          const c = chat();
          if (!c) return void releaseImages(ref);
          await st().updateChat(c.id, (x) => ({ ...x, monsters: x.monsters?.map((m) => (m.sheet.name === beast.name && !m.sheet.image ? { ...m, sheet: { ...m.sheet, image: ref } } : m)) }));
          return ref;
        },
      });
    for (const item of lacks.items) {
      const key = iconKey(item.name);
      jobs.push({
        key: `carried:${key}`,
        label: item.name,
        timed: "pictureItem",
        run: async () => {
          const home = chat()?.worldId;
          const { image } = await generateImage(styled(st().settings, home ? st().worlds[home] : undefined, "items"), { kind: "icon", prompt: iconPrompt({ ...item, rarity: item.rarity ?? "common" }), signal });
          const ref = await saveImage(image);
          const c = chat();
          if (!c) return void releaseImages(ref);
          await st().updateChat(c.id, (x) => ({ ...x, itemIcons: { ...x.itemIcons, [key]: ref } }));
          // The same thing on their own sheets, so it comes along into other adventures.
          for (const p of c.participants) {
            const who = st().characters[p.characterId];
            const blank = (i: Item) => !i.icon && !i.catalogId && iconKey(i.name) === key;
            if (who?.inventory.some(blank)) st().saveCharacter({ ...who, inventory: who.inventory.map((i) => (blank(i) ? { ...i, icon: ref } : i)) });
          }
          return ref;
        },
      });
    }
  }
  if (kinds.includes("world"))
    for (const _ of todo.world)
      jobs.push({
        key: `world:${worldId}`,
        label: world().name,
        timed: "pictureWorld",
        describe: () => worldLooks(st().settings, world(), signal),
        run: async (looks) => {
          const pic = await drawWorld(st().settings, looks, world(), signal);
          st().saveWorld({ ...world(), ...pic, updatedAt: Date.now() });
          return pic.image;
        },
      });
  if (kinds.includes("places"))
    for (const id of todo.places) {
      const place = () => world().locations.find((l) => l.id === id);
      jobs.push({
        key: `place:${id}`,
        label: placeNameIn(world(), id) ?? "a place",
        timed: "picturePlace",
        describe: async () => {
          const w = world();
          const loc = place();
          if (!loc) return "";
          const parent = loc.parentId ? w.locations.find((l) => l.id === loc.parentId) : undefined;
          return locationLooks(st().settings, loc, [parent && `${parent.name}: ${parent.description}`, worldText()].filter(Boolean).join("\n"), signal);
        },
        run: async (looks) => {
          if (!place()) return undefined;
          const pic = await drawLocation(st().settings, looks, world(), signal);
          const now = world();
          st().saveWorld({ ...now, locations: now.locations.map((l) => (l.id === id ? { ...l, ...pic } : l)), updatedAt: Date.now() });
          return pic.image;
        },
      });
    }
  if (kinds.includes("characters"))
    for (const id of todo.characters)
      jobs.push({
        key: `character:${id}`,
        label: st().characters[id]?.name ?? "someone",
        timed: "pictureCharacter",
        describe: async () => {
          const c = st().characters[id];
          return c ? characterLooks(st().settings, c, signal) : "";
        },
        run: async (looks) => {
          const c = st().characters[id];
          if (!c) return undefined;
          const avatar = await drawCharacterPortrait(st().settings, c, looks, signal);
          const now = st().characters[id];
          if (now) st().saveCharacter({ ...now, avatar });
          return avatar;
        },
      });
  if (kinds.includes("creatures"))
    for (const id of todo.creatures)
      jobs.push({
        key: `creature:${id}`,
        label: st().monsters[id]?.name ?? "a creature",
        timed: "pictureCreature",
        run: async () => {
          const m = st().monsters[id];
          if (!m) return undefined;
          const { image } = await generateImage(styled(st().settings, world(), "creatures"), { kind: "portrait", prompt: monsterPrompt(m), signal, creature: { avoid: monsterAvoid(m) } });
          const ref = await saveImage(image);
          const now = st().monsters[id];
          if (now) st().saveMonster({ ...now, image: ref });
          return ref;
        },
      });
  if (kinds.includes("items"))
    for (const id of todo.items)
      jobs.push({
        key: `item:${id}`,
        label: (st().items[id] ?? gatheringOf(world()).spots.find((x) => x.id === id))?.name ?? "an item",
        timed: "pictureItem",
        run: async () => {
          const it = st().items[id];
          const spot = it ? undefined : gatheringOf(world()).spots.find((x) => x.id === id);
          if (spot) {
            const { image } = await generateImage(styled(st().settings, world(), "items"), { kind: "icon", prompt: spotPrompt(spot), signal });
            const ref = await saveImage(image);
            setSpotIcon(worldId, id, ref);
            return ref;
          }
          if (!it) return undefined;
          const { image } = await generateImage(styled(st().settings, world(), "items"), { kind: "icon", prompt: iconPrompt(it), signal });
          const ref = await saveImage(image);
          const now = st().items[id];
          if (now) {
            if (now.icon) deleteImage(now.icon);
            st().saveItem({ ...now, icon: ref });
          }
          return ref;
        },
      });

  // 1. Every prompt still to write, several at a time, while the language model has the card.
  const toDescribe = jobs.filter((j) => j.describe && !prompts[j.key]);
  if (toDescribe.length) {
    const speed = runSpeed();
    const learn = tally("picturePrompt", true);
    const doing = new Set<string>();
    let done = 0;
    const show = () =>
      args.onProgress(`Describing ${[...doing].join(", ")} (${done} of ${toDescribe.length} described, then drawing)${left(batchEstimate("picturePrompt", toDescribe.length - done, done ? speed() : 0) + pictureEstimate(jobs.map((j) => [j.timed, 1])))}…`);
    await inParallel(
      toDescribe,
      AT_ONCE,
      async (job) => {
        doing.add(job.label);
        show();
        try {
          const looks = await job.describe!();
          if (looks && !signal.aborted) setPrompt(job.key, looks);
          done++;
        } finally {
          doing.delete(job.label);
          if (doing.size) show();
        }
      },
      signal,
    );
    learn(done);
  }
  if (signal.aborted) return;

  // 2. Everything drawn in one go: the picture model keeps the card until the last one.
  const release = holdGpu();
  try {
    const ready = jobs.filter((j) => !j.describe || prompts[j.key]);
    for (const [n, job] of ready.entries()) {
      if (signal.aborted) return;
      args.onProgress(`Drawing ${job.label} (${n + 1} of ${ready.length})${left(pictureEstimate(ready.slice(n).map((j) => [j.timed, 1])))}…`);
      const started = performance.now();
      const image = await job.run(prompts[job.key] ?? "");
      if (job.describe) setPrompt(job.key);
      if (image) {
        timedPicture(job.timed, (performance.now() - started) / 1000);
        args.onDrawn(image, job.label);
      }
    }
  } finally {
    release();
  }
}
