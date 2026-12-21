/**
 * Dev-server file store. When LoreBard runs in a plain browser (`npm run dev`),
 * its data goes to the same folder the desktop app uses, through these routes,
 * instead of the browser's own storage (which a cache clear or a new browser
 * profile wipes):
 *
 *   GET    /__data/ping              → { dir, empty }
 *   GET    /__data/list?dir=worlds   → every .json file in that folder, as one JSON array
 *   GET    /__data/file?path=…       → the file's bytes (404 if missing)
 *   PUT    /__data/file?path=…       → writes the request body (folders made as needed)
 *   DELETE /__data/file?path=…       → removes the file
 *
 * Only paths inside the data folder are allowed, and only from the app's own page.
 */
import type { Plugin } from "vite";
import type { IncomingMessage, ServerResponse } from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";

/** %APPDATA%\com.lorebard.app on Windows (the Tauri app's folder); LOREBARD_DATA overrides it. */
export const DATA_DIR = path.resolve(
  process.env.LOREBARD_DATA ??
    path.join(
      process.env.APPDATA ?? (process.platform === "darwin" ? path.join(os.homedir(), "Library", "Application Support") : process.env.XDG_DATA_HOME ?? path.join(os.homedir(), ".local", "share")),
      "com.lorebard.app",
    ),
);

function inside(rel: string | null): string {
  if (!rel) throw new Error("No path");
  const full = path.resolve(DATA_DIR, rel);
  if (!full.startsWith(DATA_DIR + path.sep)) throw new Error("Path outside the data folder");
  return full;
}

const body = (req: IncomingMessage) =>
  new Promise<Buffer>((resolve, reject) => {
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => parts.push(c));
    req.on("end", () => resolve(Buffer.concat(parts)));
    req.on("error", reject);
  });

const send = (res: ServerResponse, status: number, data?: string | Buffer, type = "application/json") => {
  res.statusCode = status;
  if (data !== undefined) res.setHeader("Content-Type", type);
  res.end(data);
};

async function isEmpty(dir: string) {
  try {
    const all = await fs.readdir(dir, { recursive: true });
    return !all.some((f) => String(f).endsWith(".json"));
  } catch {
    return true;
  }
}

export function dataServer(): Plugin {
  return {
    name: "lorebard-data",
    apply: "serve",
    configureServer(server) {
      server.config.logger.info(`  LoreBard data: ${DATA_DIR}`);
      server.middlewares.use("/__data", async (req, res) => {
        try {
          // Only the app's own page: another site's script can't reach this.
          const origin = req.headers.origin;
          if (origin && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin)) return send(res, 403);
          const url = new URL(req.url ?? "/", "http://x");
          const route = url.pathname;
          if (route === "/ping") return send(res, 200, JSON.stringify({ dir: DATA_DIR, empty: await isEmpty(DATA_DIR) }));
          if (route === "/list" && req.method === "GET") {
            const dir = inside(url.searchParams.get("dir"));
            let names: string[] = [];
            try {
              names = (await fs.readdir(dir)).filter((n) => n.endsWith(".json"));
            } catch {
              /* no folder yet */
            }
            const texts = await Promise.all(names.map((n) => fs.readFile(path.join(dir, n), "utf8").catch(() => null)));
            return send(res, 200, `[${texts.filter((t): t is string => t !== null && t.trim() !== "").join(",")}]`);
          }
          if (route === "/file") {
            const file = inside(url.searchParams.get("path"));
            if (req.method === "GET") {
              try {
                return send(res, 200, await fs.readFile(file), "application/octet-stream");
              } catch {
                return send(res, 404);
              }
            }
            if (req.method === "PUT") {
              const data = await body(req);
              await fs.mkdir(path.dirname(file), { recursive: true });
              // Write beside it, then swap in, so a crash never leaves half a file.
              const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
              await fs.writeFile(tmp, data);
              await fs.rename(tmp, file);
              return send(res, 204);
            }
            if (req.method === "DELETE") {
              await fs.rm(file, { force: true });
              return send(res, 204);
            }
          }
          send(res, 404);
        } catch (err) {
          send(res, 400, JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
        }
      });
    },
  };
}
