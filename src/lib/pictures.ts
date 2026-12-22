/**
 * Picture actions wired to the store: paint a place, picture a moment, give a
 * crowd figure a new portrait. Each runs in the background; usePictureBusy
 * tells buttons what's in progress.
 */
import { create } from "zustand";
import type { ID, Location } from "../types";
import { chatHolds, releaseImages, useStore } from "../store";
import { crowdPortrait, paintLocation, pictureMoment } from "./imagegen";
import { placeOf } from "./scene";
import { withMonsters } from "./monsters";

export const usePictureBusy = create<Record<string, true>>(() => ({}));
chatHolds.push(() => Object.keys(usePictureBusy.getState()).length > 0);
const busy = (key: string, on: boolean) =>
  usePictureBusy.setState((s) => {
    const next = { ...s };
    if (on) next[key] = true;
    else delete next[key];
    return next;
  }, true);

export async function track<T>(key: string, fn: () => Promise<T>): Promise<T | undefined> {
  if (usePictureBusy.getState()[key]) return;
  busy(key, true);
  try {
    return await fn();
  } catch (err) {
    console.error(err);
    useStore.getState().setError(`Couldn't make the picture: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    busy(key, false);
  }
}

/**
 * The picture a place shows: its own, else its nearest parent's, else the
 * world's. `from` names where an inherited one came from.
 */
export function pictureOf(
  places: Location[],
  place: Location | undefined,
  world?: { name: string; image?: string; backdrop?: string },
): { image?: string; backdrop?: string; from?: string } {
  for (let p = place, hops = 0; p && hops < 8; p = places.find((l) => l.id === p!.parentId), hops++) {
    if (p.image || p.backdrop) return { image: p.image, backdrop: p.backdrop, from: p === place ? undefined : p.name };
  }
  if (world?.image || world?.backdrop) return { image: world.image, backdrop: world.backdrop, from: world.name };
  return {};
}

/** The backdrop to show behind a chat at this place. */
export const backdropOf = (places: Location[], place?: Location, world?: { name: string; image?: string; backdrop?: string }) =>
  pictureOf(places, place, world).backdrop;

/** Paints a place of a chat's world (or a place found in the story) and saves it where the place lives. */
export function paintPlace(chatId: ID, locationId: ID) {
  return track(`place:${locationId}`, async () => {
    const s = useStore.getState();
    const chat = s.chats[chatId];
    const world = chat?.worldId ? s.worlds[chat.worldId] : undefined;
    const place = chat && placeOf(chat, world, locationId);
    if (!chat || !place) return;
    const parent = place.parentId ? placeOf(chat, world, place.parentId) : undefined;
    const worldText = [parent && `${parent.name}: ${parent.description}`, world?.description].filter(Boolean).join("\n");
    const pic = await paintLocation(s.settings, place, worldText);
    const patch = (l: Location) => (l.id === locationId ? { ...l, ...pic } : l);
    const now = useStore.getState();
    const w = world && now.worlds[world.id];
    const onMap = w?.locations.find((l) => l.id === locationId);
    const old = onMap ?? now.chats[chatId]?.places?.find((l) => l.id === locationId);
    if (w && onMap) now.saveWorld({ ...w, locations: w.locations.map(patch) });
    else now.updateChat(chatId, (c) => ({ ...c, places: (c.places ?? []).map(patch) }));
    releaseImages(old?.image, old?.backdrop);
  });
}

/** Sets a place's ambience ("none" = silent, undefined = guess). */
export function setPlaceAmbience(chatId: ID, locationId: ID, ambience: string | undefined) {
  const s = useStore.getState();
  const chat = s.chats[chatId];
  const w = chat?.worldId ? s.worlds[chat.worldId] : undefined;
  const patch = (l: Location) => (l.id === locationId ? { ...l, ambience } : l);
  if (w?.locations.some((l) => l.id === locationId)) s.saveWorld({ ...w, locations: w.locations.map(patch) });
  else s.updateChat(chatId, (c) => ({ ...c, places: (c.places ?? []).map(patch) }));
}

/** A picture of one message, shown on its current swipe. */
export function pictureMessage(chatId: ID, messageId: ID) {
  return track(`msg:${messageId}`, async () => {
    const s = useStore.getState();
    const chat = s.chats[chatId];
    const message = chat?.messages.find((m) => m.id === messageId);
    if (!chat || !message) return;
    const world = chat.worldId ? s.worlds[chat.worldId] : undefined;
    const place = placeOf(chat, world, chat.currentLocationId);
    const placeText = place ? `${place.name}. ${place.description}` : "unknown";
    const swipe = message.activeSwipe;
    const image = await pictureMoment(s.settings, chat, message, withMonsters(chat, s.characters), placeText);
    const old = useStore.getState().chats[chatId]?.messages.find((m) => m.id === messageId)?.swipes[swipe]?.image;
    useStore.getState().updateChat(chatId, (c) => ({
      ...c,
      messages: c.messages.map((m) => {
        if (m.id !== messageId) return m;
        const swipes = [...m.swipes];
        if (!swipes[swipe]) return m;
        swipes[swipe] = { ...swipes[swipe], image };
        return { ...m, swipes };
      }),
    }));
    releaseImages(old);
  });
}

export function removeMessagePicture(chatId: ID, messageId: ID) {
  const msg = useStore.getState().chats[chatId]?.messages.find((m) => m.id === messageId);
  const old = msg?.swipes[msg.activeSwipe]?.image;
  useStore.getState().updateChat(chatId, (c) => ({
    ...c,
    messages: c.messages.map((m) => {
      if (m.id !== messageId) return m;
      const swipes = [...m.swipes];
      const sw = swipes[m.activeSwipe];
      if (!sw?.image) return m;
      swipes[m.activeSwipe] = { ...sw, image: undefined };
      return { ...m, swipes };
    }),
  }));
  releaseImages(old);
}

/** Sets a crowd figure's portrait (a library image, an upload or undefined). */
export function setCrowdPortrait(chatId: ID, crowdId: ID, portrait: string | undefined) {
  useStore.getState().updateChat(chatId, (c) => ({
    ...c,
    crowd: (c.crowd ?? []).map((m) => (m.id === crowdId ? { ...m, portrait } : m)),
  }));
}

/** Makes a new portrait for a crowd figure from what the story has told about them. */
export function newCrowdPortrait(chatId: ID, crowdId: ID) {
  return track(`crowd:${crowdId}`, async () => {
    const s = useStore.getState();
    const member = s.chats[chatId]?.crowd?.find((m) => m.id === crowdId);
    if (!member) return;
    setCrowdPortrait(chatId, crowdId, await crowdPortrait(s.settings, member));
  });
}
