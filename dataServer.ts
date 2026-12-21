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
 *
 * It also starts the programs LoreBard talks to, which a page can't (the desktop app does this in Rust):
 *
 *   POST   /__services/comfy  { folder, port }  → starts ComfyUI; its output goes to logs/comfyui.log
 *   POST   /__services/lms    { args }          → runs LM Studio's `lms` tool (server, load, ps, ls)
 */
import type { Plugin } from "vite";
import type { IncomingMessage, ServerResponse } from "node:http";
import fs from "node:fs/promises";
import { createWriteStream, existsSync } from "node:fs";
import { execFile, spawn } from "node:child_process";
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

/** ComfyUI's portable folder (the one holding python_embeded): Settings, else COMFY (launch.bat sets it), else the usual place. */
const comfyFolder = (folder?: string) =>
  path.resolve(folder?.trim() || process.env.COMFY || path.join(os.homedir(), "Applications", "AI", "Software", "ComfyUI", "ComfyUI_windows_portable"));

const startedAt = new Map<string, number>();
/** Starts ComfyUI the way launch.bat does (unless it was started a moment ago). Returns its log's path. */
async function startComfy(folder: string | undefined, port: number): Promise<string> {
  const dir = comfyFolder(folder);
  const python = path.join(dir, "python_embeded", "python.exe");
  if (!existsSync(python)) throw new Error(`ComfyUI wasn't found in ${dir} (set its folder in Settings → Pictures).`);
  const log = path.join(DATA_DIR, "logs", "comfyui.log");
  // Still coming up from a start a moment ago: don't start a second one.
  if (Date.now() - (startedAt.get(dir) ?? 0) < 120_000) return log;
  // LoreBard's helper, so LoreBard can restart it to free video memory (launch.bat copies it too).
  await fs.cp(path.resolve("tools", "comfyui", "lorebard_helper"), path.join(dir, "ComfyUI", "custom_nodes", "lorebard_helper"), { recursive: true }).catch(() => {});
  await fs.mkdir(path.dirname(log), { recursive: true });
  const out = createWriteStream(log, { flags: "w" });
  await new Promise((r) => out.once("open", r));
  const child = spawn(python, ["-s", path.join("ComfyUI", "main.py"), "--listen", "127.0.0.1", "--port", String(port), "--enable-cors-header", "*", "--disable-auto-launch"], {
    cwd: dir,
    detached: true,
    windowsHide: true,
    stdio: ["ignore", out, out],
  });
  child.unref();
  startedAt.set(dir, Date.now());
  return log;
}

/** LM Studio's command-line tool, where its installer puts it. */
function lmsPath(): string | undefined {
  const places = [path.join(os.homedir(), ".lmstudio", "bin", "lms.exe"), path.join(os.homedir(), ".lmstudio", "bin", "lms")];
  if (process.env.LOCALAPPDATA) places.push(path.join(process.env.LOCALAPPDATA, "Programs", "LM Studio", "resources", "app", ".webpack", "lms.exe"));
  return places.find((p) => existsSync(p));
}

/** Runs `lms` (only the commands LoreBard needs) and returns what it printed. */
function runLms(args: string[]): Promise<string> {
  if (!["server", "load", "ps", "ls"].includes(args[0])) return Promise.reject(new Error("Not an allowed lms command"));
  const lms = lmsPath();
  if (!lms) return Promise.reject(new Error("LM Studio's command-line tool (lms) wasn't found. Is LM Studio installed?"));
  return new Promise((resolve, reject) => {
    execFile(lms, args, { windowsHide: true, timeout: 180_000 }, (err, stdout, stderr) => {
      const text = `${stdout}${stderr}`;
      if (err) reject(new Error(text.trim() || err.message));
      else resolve(text);
    });
  });
}

export function dataServer(): Plugin {
  return {
    name: "lorebard-data",
    apply: "serve",
    configureServer(server) {
      server.config.logger.info(`  LoreBard data: ${DATA_DIR}`);
      // Starting LM Studio and ComfyUI (see lib/services.ts): POST JSON, reply { ok, text } or { ok: false, error }.
      server.middlewares.use("/__services", async (req, res) => {
        const origin = req.headers.origin;
        if (origin && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin)) return send(res, 403);
        if (req.method !== "POST") return send(res, 405);
        try {
          const ask = JSON.parse((await body(req)).toString() || "{}");
          if (req.url?.startsWith("/comfy")) {
            const log = await startComfy(ask.folder, Number(ask.port) || 8188);
            server.config.logger.info(`  Started ComfyUI; its output: ${log}`);
            return send(res, 200, JSON.stringify({ ok: true, text: log }));
          }
          if (req.url?.startsWith("/lms")) return send(res, 200, JSON.stringify({ ok: true, text: await runLms((ask.args ?? []).map(String)) }));
          return send(res, 404);
        } catch (err) {
          return send(res, 200, JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
        }
      });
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
