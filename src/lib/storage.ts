/**
 * JSON file storage.
 *
 * Files live under the OS app-data folder (Windows: %APPDATA%\com.lorebard.app):
 * written by Tauri in the desktop app, and by the dev server (dataServer.ts)
 * when the app runs in a plain browser with `npm run dev`. Only if neither is
 * there (a static build opened in a browser) does it fall back to the
 * browser's localStorage, which a cache clear wipes.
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

/** Where data is kept: the desktop app's files, the dev server's files (same folder), or the browser. */
export type Backend = "tauri" | "disk" | "browser";

/** The dev server's file routes (see dataServer.ts). */
export const disk = {
  url: (route: string, q: Record<string, string>) => `/__data/${route}?${new URLSearchParams(q)}`,
  async read(path: string): Promise<Blob | null> {
    const r = await fetch(disk.url("file", { path }));
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Couldn't read ${path} (${r.status})`);
    return r.blob();
  },
  async write(path: string, data: BodyInit): Promise<void> {
    const r = await fetch(disk.url("file", { path }), { method: "PUT", body: data });
    if (!r.ok) throw new Error(`Couldn't save ${path} (${r.status})`);
  },
  async remove(path: string): Promise<void> {
    const r = await fetch(disk.url("file", { path }), { method: "DELETE" });
    if (!r.ok) throw new Error(`Couldn't delete ${path} (${r.status})`);
  },
};

/** Where the data folder is, when the dev server reports it. */
export let dataFolder: string | undefined;

/**
 * Browser data from before files: copied to the files once, when the data
 * folder is still empty. The browser copy is left as it was.
 */
async function adoptBrowserData() {
  const keys = Object.keys(localStorage);
  const prefix = keys.some((k) => k.startsWith(LS_PREFIX)) ? LS_PREFIX : OLD_LS_PREFIX;
  for (const k of keys) {
    if (!k.startsWith(prefix)) continue;
    const path = k.slice(prefix.length);
    if (path === "settings.json" || /^[a-z]+\/[^/]+\.json$/.test(path)) await disk.write(path, localStorage.getItem(k) ?? "");
  }
}

export const backend: Promise<Backend> = (async () => {
  if (tauri) return "tauri";
  try {
    const r = await fetch("/__data/ping");
    if (r.ok) {
      const info = (await r.json()) as { dir: string; empty: boolean };
      dataFolder = info.dir;
      if (info.empty) await adoptBrowserData().catch((err) => console.error("Couldn't copy browser data to files", err));
      return "disk";
    }
  } catch {
    /* no dev server: a static build */
  }
  // Browser storage only. Data saved under the old name (Onward Saga) is carried over once.
  try {
    const keys = Object.keys(localStorage);
    if (!keys.some((k) => k.startsWith(LS_PREFIX)))
      for (const k of keys) if (k.startsWith(OLD_LS_PREFIX)) localStorage.setItem(LS_PREFIX + k.slice(OLD_LS_PREFIX.length), localStorage.getItem(k) ?? "");
  } catch {
    /* no localStorage: start fresh */
  }
  console.warn("LoreBard: no data folder found; saving in this browser's storage only.");
  return "browser";
})();

async function ensureDir(dir: string) {
  if (!(await exists(dir, { baseDir }))) {
    await mkdir(dir, { baseDir, recursive: true });
  }
}

/** Writes go through one queue per file, so rapid saves never interleave. */
const writeQueues = new Map<string, Promise<void>>();

async function writeJson(path: string, data: unknown): Promise<void> {
  const text = JSON.stringify(data, null, 2);
  const where = await backend;
  if (where === "browser") {
    localStorage.setItem(LS_PREFIX + path, text);
    return;
  }
  const prev = writeQueues.get(path) ?? Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      if (where === "disk") return disk.write(path, text);
      const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      if (dir) await ensureDir(dir);
      await writeTextFile(path, text, { baseDir });
    });
  writeQueues.set(path, next);
  return next;
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    const where = await backend;
    if (where === "browser") {
      const text = localStorage.getItem(LS_PREFIX + path);
      return text ? (JSON.parse(text) as T) : null;
    }
    if (where === "disk") {
      const blob = await disk.read(path);
      return blob ? (JSON.parse(await blob.text()) as T) : null;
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
  const where = await backend;
  if (where === "disk") {
    const r = await fetch(disk.url("list", { dir: collection }));
    if (!r.ok) throw new Error(`Couldn't load ${collection} (${r.status})`);
    return (await r.json()) as T[];
  }
  if (where === "browser") {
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

/** One record, after any save of it still under way (null if it's missing or can't be read). */
export async function readOne<T>(collection: Collection, id: string): Promise<T | null> {
  const path = `${collection}/${id}.json`;
  await (writeQueues.get(path) ?? Promise.resolve()).catch(() => {});
  return readJson<T>(path);
}

export function saveOne<T extends { id: string }>(collection: Collection, item: T): Promise<void> {
  return writeJson(`${collection}/${item.id}.json`, item);
}

export async function deleteOne(collection: Collection, id: string): Promise<void> {
  const path = `${collection}/${id}.json`;
  const where = await backend;
  if (where === "browser") {
    localStorage.removeItem(LS_PREFIX + path);
    return;
  }
  if (where === "disk") {
    await (writeQueues.get(path) ?? Promise.resolve()).catch(() => {});
    return disk.remove(path);
  }
  if (await exists(path, { baseDir })) await remove(path, { baseDir });
}

export function loadSettings<T>(): Promise<T | null> {
  return readJson<T>("settings.json");
}

export function saveSettings<T>(settings: T): Promise<void> {
  return writeJson("settings.json", settings);
}

/** Small files of the app's own state (which model to load back, learned speeds), in state/<name>.json. */
export async function readState<T>(name: string, oldKey?: string): Promise<T | null> {
  const saved = await readJson<T>(`state/${name}.json`);
  if (saved !== null || !oldKey) return saved;
  // Kept in the browser before: moved into the file once.
  try {
    const old = localStorage.getItem(oldKey);
    if (!old) return null;
    const value = JSON.parse(old) as T;
    await writeJson(`state/${name}.json`, value);
    localStorage.removeItem(oldKey);
    return value;
  } catch {
    return null;
  }
}
export const writeState = (name: string, data: unknown) => writeJson(`state/${name}.json`, data);

export const isDesktop = tauri;
