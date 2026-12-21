/**
 * Starting the programs LoreBard talks to, which a page can't do itself: LM Studio's
 * server (and loading its model with LM Studio's `lms` tool) and ComfyUI. The desktop
 * app does it in Rust (src-tauri/src/services.rs); in a browser the dev server does
 * (dataServer.ts). A static build in a plain browser can do neither.
 */
import { invoke } from "@tauri-apps/api/core";
import { backend } from "./storage";

/** Whether LoreBard can start programs here. */
export const canStart: Promise<boolean> = backend.then((b) => b !== "browser");

async function call(route: "comfy" | "lms", ask: Record<string, unknown>): Promise<string> {
  const where = await backend;
  if (where === "tauri") {
    try {
      return route === "comfy" ? await invoke<string>("start_comfy", ask) : await invoke<string>("run_lms", ask);
    } catch (err) {
      throw new Error(String(err));
    }
  }
  if (where !== "disk") throw new Error("LoreBard can't start programs from a plain browser page. Start them yourself, or use launch.bat.");
  const res = await fetch(`/__services/${route}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ask) });
  const out = (await res.json().catch(() => ({ ok: false, error: `The dev server answered ${res.status}` }))) as { ok: boolean; text?: string; error?: string };
  if (!out.ok) throw new Error(out.error ?? "Failed");
  return out.text ?? "";
}

/** Runs LM Studio's `lms` tool: `server`, `load`, `ps` or `ls`. */
export const lms = (args: string[]) => call("lms", { args });

/** Starts ComfyUI from its portable folder (blank = the usual place). Returns where its output goes. */
export const startComfyUI = (folder: string, port: number) => call("comfy", { folder, port });
