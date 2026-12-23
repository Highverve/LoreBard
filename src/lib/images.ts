/**
 * Image storage. Pictures are kept apart from the JSON data, which only holds
 * a short ref: "img:<id>". They are files under images/ (and sounds/) in the
 * app's data folder, written by the desktop app or, in a browser, by the dev
 * server. Only without either do they live in the browser's IndexedDB, and
 * pictures found there from before are moved to the files when first shown. Older data URLs and plain URLs still work
 * as refs, so uploaded avatars keep showing.
 */
import { useEffect, useState } from "react";
import { BaseDirectory, exists, mkdir, readFile, remove, writeFile } from "@tauri-apps/plugin-fs";
import { backend, disk } from "./storage";
import { newId } from "./defaults";

const baseDir = BaseDirectory.AppData;
const PREFIX = "img:";
const SOUND = "snd:";
/** True for a stored picture or sound (as opposed to a URL). */
export const isImageRef = (ref?: string) => !!ref && (ref.startsWith(PREFIX) || ref.startsWith(SOUND));

/** Where a stored ref lives: IndexedDB key, or file path in the app's data folder. */
function locate(ref: string) {
  const sound = ref.startsWith(SOUND);
  const id = ref.slice(4);
  return { key: sound ? ref : id, path: sound ? `sounds/${id}.bin` : `images/${id}.webp`, dir: sound ? "sounds" : "images", type: sound ? "" : "image/webp" };
}

// ---------------------------------------------------------------------------
// Browser store (IndexedDB)
// ---------------------------------------------------------------------------

let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  return (dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("lorebard-images", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("images");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}
async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction("images", mode).objectStore("images"));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Stores a picture and returns its ref. */
async function store(ref: string, blob: Blob): Promise<string> {
  const at = locate(ref);
  const where = await backend;
  if (where === "disk") {
    await disk.write(at.path, blob);
  } else if (where === "tauri") {
    if (!(await exists(at.dir, { baseDir }))) await mkdir(at.dir, { baseDir, recursive: true });
    await writeFile(at.path, new Uint8Array(await blob.arrayBuffer()), { baseDir });
  } else {
    await idb("readwrite", (s) => s.put(blob, at.key));
  }
  return ref;
}

/** Stores a picture or sound under a ref it already has (for importing). */
export const storeRef = (ref: string, blob: Blob) => store(ref, blob);

/** A stored picture or sound's bytes, for exporting (undefined if missing). */
export async function readRef(ref: string): Promise<Blob | undefined> {
  const at = locate(ref);
  try {
    const where = await backend;
    if (where === "tauri") return new Blob([await readFile(at.path, { baseDir })], { type: at.type });
    if (where === "disk") {
      const blob = await disk.read(at.path);
      if (blob) return blob;
    }
    return (await idb<Blob | undefined>("readonly", (s) => s.get(at.key))) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Stores a picture and returns its ref. */
export const saveImage = (blob: Blob) => store(PREFIX + newId(), blob);
/** Stores a sound file (any format the browser decodes) and returns its ref. */
export const saveSound = (blob: Blob) => store(SOUND + newId(), blob);

export async function deleteImage(ref?: string): Promise<void> {
  if (!isImageRef(ref)) return;
  const at = locate(ref!);
  urls.delete(ref!);
  try {
    const where = await backend;
    if (where === "disk") {
      await disk.remove(at.path);
      await idb("readwrite", (s) => s.delete(at.key)).catch(() => {});
    } else if (where === "tauri") {
      if (await exists(at.path, { baseDir })) await remove(at.path, { baseDir });
    } else {
      await idb("readwrite", (s) => s.delete(at.key));
    }
  } catch (err) {
    console.error("Couldn't delete image", err);
  }
}

const urls = new Map<string, Promise<string | undefined>>();
/** Those already loaded: shown at once, without a blank first. */
const ready = new Map<string, string>();

/** A URL an <img> can show, for any ref (stored image, data URL or web URL). */
export function imageUrl(ref?: string): Promise<string | undefined> {
  if (!ref) return Promise.resolve(undefined);
  if (!isImageRef(ref)) return Promise.resolve(ref);
  let p = urls.get(ref);
  if (!p) {
    const at = locate(ref);
    p = (async () => {
      try {
        const where = await backend;
        let blob: Blob | null | undefined;
        if (where === "tauri") blob = new Blob([await readFile(at.path, { baseDir })], { type: at.type });
        else if (where === "disk") {
          blob = await disk.read(at.path);
          if (blob && at.type) blob = new Blob([blob], { type: at.type });
          if (!blob) {
            // Saved in the browser before pictures went to files: move it over.
            blob = await idb<Blob | undefined>("readonly", (s) => s.get(at.key)).catch(() => undefined);
            if (blob) await disk.write(at.path, blob);
          }
        } else blob = await idb<Blob | undefined>("readonly", (s) => s.get(at.key));
        const url = blob ? URL.createObjectURL(blob) : undefined;
        if (url) ready.set(ref, url);
        return url;
      } catch {
        return undefined;
      }
    })();
    urls.set(ref, p);
  }
  return p;
}

/** React hook: the showable URL for a ref, or undefined while loading. */
export function useImage(ref?: string): string | undefined {
  const [url, setUrl] = useState<string | undefined>(ref && (isImageRef(ref) ? ready.get(ref) : ref));
  useEffect(() => {
    let live = true;
    if (!ref) setUrl(undefined);
    else imageUrl(ref).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [ref]);
  return url;
}

// ---------------------------------------------------------------------------
// Resizing
// ---------------------------------------------------------------------------

async function toBitmap(src: Blob): Promise<ImageBitmap> {
  return createImageBitmap(src);
}

/** Scales (cover-crops) a picture to an exact size and encodes it as WebP. */
export async function resizeImage(src: Blob, width: number, height: number, opts: { blur?: number; dim?: number; quality?: number } = {}): Promise<Blob> {
  const bmp = await toBitmap(src);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  const scale = Math.max(width / bmp.width, height / bmp.height);
  const w = bmp.width * scale;
  const h = bmp.height * scale;
  if (opts.blur) g.filter = `blur(${opts.blur}px)`;
  // Draw a little past the edges when blurring, so the borders don't fade in.
  const pad = opts.blur ? opts.blur * 2 : 0;
  g.drawImage(bmp, (width - w) / 2 - pad, (height - h) / 2 - pad, w + pad * 2, h + pad * 2);
  g.filter = "none";
  if (opts.dim) {
    g.fillStyle = `rgba(10, 8, 14, ${opts.dim})`;
    g.fillRect(0, 0, width, height);
  }
  bmp.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't encode image"))), "image/webp", opts.quality ?? 0.86),
  );
}

/** A backdrop made from a picture: wide, modest size, slightly dimmed. The blur is applied when shown. */
export function makeBackdrop(src: Blob): Promise<Blob> {
  return resizeImage(src, 1024, 640, { dim: 0.35, quality: 0.82 });
}
