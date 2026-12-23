/**
 * World files: a world and everything assigned to it, as one .zip.
 *
 *   lorebard-world.json   what this is (format, version, name, counts)
 *   world.json
 *   characters/, items/, monsters/, quests/, chats/, ambiences/   one JSON file per record
 *   media/img_<id>.webp, media/snd_<id>.bin                        every picture and sound they use
 *
 * Importing puts it all back. A world that's already here can be replaced, or
 * kept beside the import, which then gets new ids throughout.
 */
import { unzip, zip, strFromU8, strToU8, type Unzipped } from "fflate";
import { BaseDirectory, exists, mkdir, writeFile } from "@tauri-apps/plugin-fs";
import { appDataDir, join } from "@tauri-apps/api/path";
import type { AmbienceDef, CatalogItem, Character, Chat, ID, Monster, Quest, World } from "../types";
import { readChatsOf, useStore } from "../store";
import * as storage from "./storage";
import { isImageRef, readRef, storeRef } from "./images";
import { migrateWorld } from "./lore";
import { migrateCharacter, migrateChat, newId } from "./defaults";

const FORMAT = "lorebard-world";
const VERSION = 1;

export interface WorldBundle {
  world: World;
  characters: Character[];
  items: CatalogItem[];
  monsters: Monster[];
  quests: Quest[];
  chats: Chat[];
  ambiences: AmbienceDef[];
}

export interface Manifest {
  format: typeof FORMAT;
  version: number;
  name: string;
  exportedAt: number;
  counts: Record<Exclude<keyof WorldBundle, "world">, number> & { media: number };
}

const livesIn = (c: Character, id: ID) => c.homes?.some((h) => h.worldId === id) || c.worldId === id;

/** Everything assigned to a world; adventures (and their players) only if asked. */
export async function collectWorld(worldId: ID, withChats: boolean): Promise<WorldBundle> {
  const chats = withChats ? await readChatsOf(worldId) : [];
  const s = useStore.getState();
  const world = s.worlds[worldId];
  const inChats = new Set(chats.flatMap((c) => [c.playerCharacterId, ...c.participants.map((p) => p.characterId)]).filter(Boolean) as ID[]);
  const characters = Object.values(s.characters).filter((c) => livesIn(c, worldId) || inChats.has(c.id));
  // Sounds of its own that its places use (the built-in ones come with the app).
  // Its own list, if it has one, is in the world itself.
  const used = new Set(world.audio?.ambiences ? [] : world.locations.map((l) => l.ambience).filter(Boolean));
  const ambiences = Object.values(s.ambiences).filter((a) => used.has(a.id) && isImageRef(a.src));
  return {
    world,
    characters,
    items: Object.values(s.items).filter((i) => i.worldIds?.includes(worldId)),
    monsters: Object.values(s.monsters).filter((m) => m.worldIds?.includes(worldId)),
    quests: Object.values(s.quests).filter((q) => q.worldId === worldId),
    chats,
    ambiences,
  };
}

/** Every stored picture or sound ("img:…", "snd:…") anywhere in the records. */
function mediaRefs(value: unknown, out = new Set<string>()): Set<string> {
  if (typeof value === "string") {
    if (isImageRef(value)) out.add(value);
  } else if (Array.isArray(value)) value.forEach((v) => mediaRefs(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => mediaRefs(v, out));
  return out;
}
const mediaPath = (ref: string) => `media/${ref.replace(":", "_")}${ref.startsWith("img:") ? ".webp" : ".bin"}`;
const refOfPath = (path: string) => path.slice(6).replace(/\.(webp|bin)$/, "").replace("_", ":");

const COLLECTIONS = ["characters", "items", "monsters", "quests", "chats", "ambiences"] as const;
const json = (v: unknown) => strToU8(JSON.stringify(v, null, 2));
const safeName = (s: string) => s.replace(/[<>:"/\\|?*\x00-\x1f]+/g, "").trim() || "World";

/** The world as a .zip; `missing` counts pictures or sounds that couldn't be read. */
export async function exportWorld(worldId: ID, withChats: boolean): Promise<{ data: Uint8Array; fileName: string; manifest: Manifest; missing: number }> {
  const b = await collectWorld(worldId, withChats);
  const files: Record<string, Uint8Array> = { "world.json": json(b.world) };
  for (const c of COLLECTIONS) for (const r of b[c]) files[`${c}/${r.id}.json`] = json(r);
  let missing = 0;
  let media = 0;
  for (const ref of mediaRefs(b)) {
    const blob = await readRef(ref);
    if (!blob) {
      missing++;
      continue;
    }
    files[mediaPath(ref)] = new Uint8Array(await blob.arrayBuffer());
    media++;
  }
  const manifest: Manifest = {
    format: FORMAT,
    version: VERSION,
    name: b.world.name,
    exportedAt: Date.now(),
    counts: { characters: b.characters.length, items: b.items.length, monsters: b.monsters.length, quests: b.quests.length, chats: b.chats.length, ambiences: b.ambiences.length, media },
  };
  files["lorebard-world.json"] = json(manifest);
  // Pictures are already compressed; squeezing them again only costs time.
  const data = await new Promise<Uint8Array>((resolve, reject) =>
    zip(
      Object.fromEntries(Object.entries(files).map(([k, v]) => [k, [v, { level: k.startsWith("media/") ? 0 : 6 }]])),
      (err, out) => (err ? reject(err) : resolve(out)),
    ),
  );
  const day = new Date().toISOString().slice(0, 10);
  return { data, fileName: `${safeName(b.world.name)} ${day}.zip`, manifest, missing };
}

/**
 * Keeps an export in the data folder's exports/ (beside everything else, so it
 * survives the browser) and returns where. In a plain browser it's also downloaded.
 */
export async function saveExport(data: Uint8Array, fileName: string): Promise<string> {
  const where = await storage.backend;
  const path = `exports/${fileName}`;
  if (where === "tauri") {
    if (!(await exists("exports", { baseDir: BaseDirectory.AppData }))) await mkdir("exports", { baseDir: BaseDirectory.AppData, recursive: true });
    await writeFile(path, data, { baseDir: BaseDirectory.AppData });
    return join(await appDataDir(), "exports", fileName);
  }
  const blob = new Blob([data as BlobPart], { type: "application/zip" });
  if (where === "disk") await storage.disk.write(path, blob);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return where === "disk" && storage.dataFolder ? `${storage.dataFolder}\\exports\\${fileName}` : `your downloads (${fileName})`;
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export interface WorldFile {
  manifest: Manifest;
  bundle: WorldBundle;
  /** media/… path → bytes */
  media: Record<string, Uint8Array>;
}

/** Reads a world .zip (throws with a plain message if it isn't one). */
export async function readWorldFile(file: Blob): Promise<WorldFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const files = await new Promise<Unzipped>((resolve, reject) => unzip(bytes, (err, out) => (err ? reject(new Error("That isn't a .zip file LoreBard can read.")) : resolve(out))));
  const read = <T,>(path: string) => JSON.parse(strFromU8(files[path])) as T;
  if (!files["lorebard-world.json"] || !files["world.json"]) throw new Error("That .zip isn't a LoreBard world export.");
  const manifest = read<Manifest>("lorebard-world.json");
  if (manifest.format !== FORMAT) throw new Error("That .zip isn't a LoreBard world export.");
  if (manifest.version > VERSION) throw new Error("That world was exported by a newer LoreBard. Update this one to import it.");
  const bundle: WorldBundle = { world: migrateWorld(read<World>("world.json")), characters: [], items: [], monsters: [], quests: [], chats: [], ambiences: [] };
  for (const c of COLLECTIONS)
    for (const path of Object.keys(files).filter((p) => p.startsWith(`${c}/`) && p.endsWith(".json"))) (bundle[c] as unknown[]).push(read(path));
  const media = Object.fromEntries(Object.entries(files).filter(([p]) => p.startsWith("media/")));
  return { manifest, bundle, media };
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Ids defined inside the bundle: any "id" field, and the pictures and sounds. */
function definedIds(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => definedIds(v, out));
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) {
      if (k === "id" && typeof v === "string") out.add(v.toLowerCase());
      else definedIds(v, out);
    }
  return out;
}

/**
 * Gives everything defined in the bundle a new id, and every reference to it
 * the same new id. References to things outside it (a catalog item for any
 * world, say) are left alone.
 */
function renumber(file: WorldFile): WorldFile {
  const ids = definedIds(file.bundle);
  for (const p of Object.keys(file.media)) ids.add(refOfPath(p).slice(4).toLowerCase());
  const map = new Map([...ids].map((id) => [id, newId()]));
  const swap = (text: string) => text.replace(UUID, (m) => map.get(m.toLowerCase()) ?? m);
  const bundle = JSON.parse(swap(JSON.stringify(file.bundle))) as WorldBundle;
  const media = Object.fromEntries(Object.entries(file.media).map(([p, v]) => [swap(p), v]));
  return { manifest: file.manifest, bundle, media };
}

export type ImportMode = "replace" | "copy";

/** Whether this world (by id) is already here. */
export const alreadyHere = (file: WorldFile) => !!useStore.getState().worlds[file.bundle.world.id];

/** Puts a world file's contents into the app. Returns the imported world's id. */
export async function importWorld(original: WorldFile, mode: ImportMode): Promise<ID> {
  const file = mode === "copy" && alreadyHere(original) ? renumber(original) : original;
  const b = file.bundle;
  if (file !== original) b.world = { ...b.world, name: `${b.world.name} (imported)` };
  const now = Date.now();

  // Pictures and sounds first, so nothing shows up missing.
  for (const [path, bytes] of Object.entries(file.media)) {
    const ref = refOfPath(path);
    await storeRef(ref, new Blob([bytes as BlobPart], { type: ref.startsWith("img:") ? "image/webp" : "" }));
  }

  const st = useStore.getState();
  // A character who also lives in other worlds here keeps those homes.
  const characters = b.characters.map((c) => {
    const mine = st.characters[c.id];
    if (!mine) return migrateCharacter(c);
    const homes = [...(mine.homes ?? []).filter((h) => !c.homes?.some((x) => x.worldId === h.worldId)), ...(c.homes ?? [])];
    return migrateCharacter({ ...c, homes });
  });
  // Catalog items and creatures shared with other worlds here stay shared.
  const keepWorlds = <T extends { id: ID; worldIds: ID[] }>(r: T, mine?: T): T => (mine ? { ...r, worldIds: [...new Set([...mine.worldIds, ...r.worldIds])] } : r);

  st.saveWorld({ ...b.world, updatedAt: now });
  if (b.items.length) st.saveItems(b.items.map((i) => keepWorlds(i, st.items[i.id])));
  if (b.monsters.length) st.saveMonsters(b.monsters.map((m) => keepWorlds(m, st.monsters[m.id])));
  if (b.quests.length) st.saveQuests(b.quests);
  for (const c of characters) st.saveCharacter(c);
  for (const a of b.ambiences) st.saveAmbience(a);
  for (const raw of b.chats) await st.putChat(migrateChat(raw));
  return b.world.id;
}
