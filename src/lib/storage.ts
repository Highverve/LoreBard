/**
 * JSON file storage.
 *
 * In the Tauri app, files live under the OS app-data folder
 * (Windows: %APPDATA%\com.lorebard.app). In a plain browser (`npm run dev`
 * without Tauri), it falls back to localStorage so the UI can still be worked on.
 */
import { isTauri } from "@tauri-apps/api/core";
import {
  BaseDirectory,
  exists,
  mkdir,
  readDir,
  readTextFile,
  remove,
  writeTextFile,
} from "@tauri-apps/plugin-fs";

export type Collection = "characters" | "worlds" | "chats" | "library" | "ambiences" | "items" | "monsters" | "quests";

const baseDir = BaseDirectory.AppData;
const LS_PREFIX = "lorebard:";
/** Browser storage prefix from before the app was renamed. */
const OLD_LS_PREFIX = "onward-saga:";

const tauri = (() => {
  try {
    return isTauri();
  } catch {
    return false;
  }
})();

/**
 * One-time carry-over in the browser: copies data saved under the old name
 * (Onward Saga) to the new prefix. The old keys are left in place.
 */
function adoptOldBrowserData() {
  try {
    const keys = Object.keys(localStorage);
    if (keys.some((k) => k.startsWith(LS_PREFIX))) return;
    for (const k of keys) {
      if (k.startsWith(OLD_LS_PREFIX)) localStorage.setItem(LS_PREFIX + k.slice(OLD_LS_PREFIX.length), localStorage.getItem(k) ?? "");
    }
  } catch {
    // No localStorage (or it's full): start fresh.
  }
}
if (!tauri) adoptOldBrowserData();

async function ensureDir(dir: string) {
  if (!(await exists(dir, { baseDir }))) {
    await mkdir(dir, { baseDir, recursive: true });
  }
}

/** Writes go through one queue per file, so rapid saves never interleave. */
const writeQueues = new Map<string, Promise<void>>();

async function writeJson(path: string, data: unknown): Promise<void> {
  const text = JSON.stringify(data, null, 2);
  if (!tauri) {
    localStorage.setItem(LS_PREFIX + path, text);
    return;
  }
  const prev = writeQueues.get(path) ?? Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      if (dir) await ensureDir(dir);
      await writeTextFile(path, text, { baseDir });
    });
  writeQueues.set(path, next);
  return next;
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    if (!tauri) {
      const text = localStorage.getItem(LS_PREFIX + path);
      return text ? (JSON.parse(text) as T) : null;
    }
    if (!(await exists(path, { baseDir }))) return null;
    return JSON.parse(await readTextFile(path, { baseDir })) as T;
  } catch (err) {
    console.error(`Failed to read ${path}`, err);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function listAll<T>(collection: Collection): Promise<T[]> {
  if (!tauri) {
    const out: T[] = [];
    const prefix = `${LS_PREFIX}${collection}/`;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) {
        try {
          out.push(JSON.parse(localStorage.getItem(key)!) as T);
        } catch {
          /* skip corrupt entry */
        }
      }
    }
    return out;
  }
  await ensureDir(collection);
  const entries = await readDir(collection, { baseDir });
  const items = await Promise.all(
    entries
      .filter((e) => e.isFile && e.name.endsWith(".json"))
      .map((e) => readJson<T>(`${collection}/${e.name}`)),
  );
  return items.filter((x): x is Awaited<T> => x !== null) as T[];
}

export function saveOne<T extends { id: string }>(collection: Collection, item: T): Promise<void> {
  return writeJson(`${collection}/${item.id}.json`, item);
}

export async function deleteOne(collection: Collection, id: string): Promise<void> {
  const path = `${collection}/${id}.json`;
  if (!tauri) {
    localStorage.removeItem(LS_PREFIX + path);
    return;
  }
  if (await exists(path, { baseDir })) await remove(path, { baseDir });
}

export function loadSettings<T>(): Promise<T | null> {
  return readJson<T>("settings.json");
}

export function saveSettings<T>(settings: T): Promise<void> {
  return writeJson("settings.json", settings);
}

export const isDesktop = tauri;
