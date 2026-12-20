/**
 * Image storage. Pictures are kept apart from the JSON data, which only holds
 * a short ref: "img:<id>". In the desktop app they are files under
 * images/ in the app's data folder; in a browser they live in IndexedDB
 * (localStorage is far too small). Older data URLs and plain URLs still work
 * as refs, so uploaded avatars keep showing.
 */
import { useEffect, useState } from "react";
import { BaseDirectory, exists, mkdir, readFile, remove, writeFile } from "@tauri-apps/plugin-fs";
import { isDesktop } from "./storage";
import { newId } from "./defaults";

const baseDir = BaseDirectory.AppData;
const PREFIX = "img:";
export const isImageRef = (ref?: string) => !!ref?.startsWith(PREFIX);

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
export async function saveImage(blob: Blob): Promise<string> {
  const id = newId();
  if (isDesktop) {
    if (!(await exists("images", { baseDir }))) await mkdir("images", { baseDir, recursive: true });
    await writeFile(`images/${id}.webp`, new Uint8Array(await blob.arrayBuffer()), { baseDir });
  } else {
    await idb("readwrite", (s) => s.put(blob, id));
  }
  return PREFIX + id;
}

export async function deleteImage(ref?: string): Promise<void> {
  if (!isImageRef(ref)) return;
  const id = ref!.slice(PREFIX.length);
  urls.delete(ref!);
  try {
    if (isDesktop) {
      const path = `images/${id}.webp`;
      if (await exists(path, { baseDir })) await remove(path, { baseDir });
    } else {
      await idb("readwrite", (s) => s.delete(id));
    }
  } catch (err) {
    console.error("Couldn't delete image", err);
  }
}

const urls = new Map<string, Promise<string | undefined>>();

/** A URL an <img> can show, for any ref (stored image, data URL or web URL). */
export function imageUrl(ref?: string): Promise<string | undefined> {
  if (!ref) return Promise.resolve(undefined);
  if (!isImageRef(ref)) return Promise.resolve(ref);
  let p = urls.get(ref);
  if (!p) {
    const id = ref.slice(PREFIX.length);
    p = (async () => {
      try {
        const blob = isDesktop
          ? new Blob([await readFile(`images/${id}.webp`, { baseDir })], { type: "image/webp" })
          : await idb<Blob | undefined>("readonly", (s) => s.get(id));
        return blob ? URL.createObjectURL(blob) : undefined;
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
  const [url, setUrl] = useState<string | undefined>(ref && !isImageRef(ref) ? ref : undefined);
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

/** A dim, blurred backdrop made from a picture, small because it's blurred anyway. */
export function makeBackdrop(src: Blob): Promise<Blob> {
  return resizeImage(src, 640, 400, { blur: 10, dim: 0.55, quality: 0.8 });
}
