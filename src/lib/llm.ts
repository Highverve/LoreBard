/**
 * Minimal client for LM Studio's OpenAI-compatible server.
 *
 * Inside Tauri we use the http plugin's fetch (no CORS restrictions).
 * In a plain browser we fall back to window.fetch, which needs
 * "Enable CORS" switched on in LM Studio's server settings.
 */
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import type { ModelProfile } from "../types";
import { isDesktop } from "./storage";
import { recoverSpeed, tooSlow, withChatModel } from "./comfy";
import { recordRun } from "./speeds";
import { reportDoing, reportSpeed, useModelStatus } from "./status";
import { countTokens, tokensSoFar } from "./pace";

const doFetch: typeof fetch = isDesktop ? (tauriFetch as typeof fetch) : window.fetch.bind(window);

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** Keeps what nobody in the story knows from the model: names go out plain, and come back as what they stand for. */
export interface Cover {
  any: boolean;
  hide: (text: string) => string;
  real: (name: string) => string;
}
let cover: () => Cover | undefined = () => undefined;
export const coverWith = (fn: typeof cover) => void (cover = fn);

const covered = (messages: ChatMessage[], c: Cover) => messages.map((m) => ({ ...m, content: c.hide(m.content) }));
type Json = string | number | boolean | null | undefined | Json[] | { [key: string]: Json };
const eachText = (x: Json, fn: (s: string) => string): Json =>
  typeof x === "string" ? fn(x) : Array.isArray(x) ? x.map((y) => eachText(y, fn)) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, eachText(y, fn)])) : x;

export interface StreamOptions {
  profile: ModelProfile;
  messages: ChatMessage[];
  stop?: string[];
  signal?: AbortSignal;
  /** For a writer who knows more, or less, than the group does. */
  as?: Cover;
  onToken: (token: string) => void;
}

const trimSlash = (url: string) => url.replace(/\/+$/, "");

/** LM Studio can turn a request down in the middle of a stream, with the reason as one more line of it. */
function refusal(error: unknown): string {
  const said = typeof error === "string" ? error : ((error as { message?: string })?.message ?? JSON.stringify(error));
  const over = said.match(/request \((\d+) tokens\) exceeds the available context size \((\d+)/);
  return over ? `The story sent was too long for the model: ${over[1]} tokens, with room for ${over[2]}. Load it with a larger context, or lower Context size in Settings.` : `LM Studio error: ${said.slice(0, 300)}`;
}

export async function listModels(baseUrl: string): Promise<string[]> {
  const res = await doFetch(`${trimSlash(baseUrl)}/models`);
  if (!res.ok) throw new Error(`LM Studio returned ${res.status}`);
  const json = (await res.json()) as { data?: { id: string }[] };
  return (json.data ?? []).map((m) => m.id);
}

/** What a request cost, for the console: how long the prompt took to read, and the whole of it. */
function noteCost(what: string, messages: ChatMessage[], start: number, first: number, chunks: number) {
  const s = (ms: number) => (ms / 1000).toFixed(1);
  const now = performance.now();
  console.debug(`[model] ${what}: ${s(now - start)} s (${s((first || now) - start)} s to read about ${Math.round(messages.reduce((n, m) => n + m.content.length, 0) / 3.5)} tokens, then ${chunks} written)`);
}

/**
 * Non-streaming call constrained to a JSON schema (LM Studio enforces it with a
 * grammar, so the output always parses). Used by the DM for decisions.
 */
export function completeJSON<T>(opts: Parameters<typeof rawCompleteJSON>[0]): Promise<T> {
  const c = cover();
  if (!c?.any) return completed<T>(opts);
  // Choices come back as they went out, so each is told by its plain wording.
  const choices = new Map<string, string>();
  const schema = eachText(opts.schema as Json, (s) => {
    const plain = c.hide(s);
    if (plain !== s) choices.set(plain, s);
    return plain;
  }) as object;
  return completed<Json>({ ...opts, schema, messages: covered(opts.messages, c) }).then((x) => eachText(x, (s) => choices.get(s) ?? c.real(s)) as T);
}

function completed<T>(opts: Parameters<typeof rawCompleteJSON>[0]): Promise<T> {
  return withChatModel(
    () => {
      const done = reportDoing(opts.schemaName);
      return rawCompleteJSON<T>(opts).finally(done);
    },
    opts.profile,
    opts.signal,
  );
}

async function rawCompleteJSON<T>(opts: {
  profile: ModelProfile;
  messages: ChatMessage[];
  schemaName: string;
  schema: object;
  signal?: AbortSignal;
  maxTokens?: number;
  /** Default 0.2 (decisions). Raise for creative output. */
  temperature?: number;
}): Promise<T> {
  const began = performance.now();
  const res = await doFetch(`${trimSlash(opts.profile.baseUrl)}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: opts.signal,
    body: JSON.stringify({
      model: opts.profile.model || undefined,
      messages: opts.messages,
      // Streamed (still held to the schema), so tokens are counted as they come: live speed while generating.
      stream: true,
      temperature: opts.temperature ?? 0.2,
      max_tokens: opts.maxTokens ?? 500,
      response_format: {
        type: "json_schema",
        json_schema: { name: opts.schemaName, strict: true, schema: opts.schema },
      },
    }),
  });
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => "");
    throw new Error(`LM Studio error ${res.status}${detail ? `: ${detail.slice(0, 300)}` : ""}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let finish: string | undefined;
  let failed = "";
  let chunks = 0;
  let first = 0;
  let before = 0;
  read: for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") break read;
      try {
        const said = JSON.parse(data);
        if (said.error) failed = refusal(said.error);
        const choice = said.choices?.[0];
        const token: string | undefined = choice?.delta?.content;
        if (token) {
          if (!chunks++) [first, before] = [performance.now(), tokensSoFar()];
          content += token;
          countTokens(1);
        }
        if (choice?.finish_reason) finish = choice.finish_reason;
      } catch {
        /* keep-alives, partial lines */
      }
      if (failed) throw new Error(failed);
    }
  }
  noteCost(opts.schemaName, opts.messages, began, first, chunks);
  // Watch the speed (after the prompt was read): far below normal means the model spilled out of VRAM.
  // Requests running together share the speed, so it's judged on all of them together.
  const secs = (performance.now() - first) / 1000;
  if (chunks >= 100 && secs > 0) {
    // Counted, not multiplied by how many are running: near the end of a batch the others are already done.
    const together = (tokensSoFar() - before - 1) / secs;
    reportSpeed(together);
    recordRun(together, opts.profile.model || useModelStatus.getState().loaded?.[0] || "model");
    if (tooSlow(together)) void recoverSpeed();
  }
  if (finish === "length") throw new Error(`The reply ran past its ${opts.maxTokens ?? 500}-token limit and was cut off`);
  // Be forgiving if a model wraps JSON in prose or code fences.
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("DM returned no JSON");
  return JSON.parse(ownScript(content.slice(start, end + 1), opts.messages)) as T;
}

/** Models slip into another script for a word now and then. What the prompt doesn't use has no place in the answer. */
const SCRIPTS = [/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu, /\p{Script=Hangul}+/gu, /\p{Script=Cyrillic}+/gu, /\p{Script=Arabic}+/gu, /\p{Script=Thai}+/gu];
export function ownScript(answer: string, prompt: ChatMessage[]): string {
  const given = JSON.stringify(prompt);
  return SCRIPTS.reduce((s, script) => (given.search(script) >= 0 ? s : s.replace(script, "")), answer);
}

/** Streams a chat completion. Resolves with the full text when done (or aborted). */
export function streamChat(opts: StreamOptions): Promise<string> {
  const c = opts.as ?? cover();
  return withChatModel(() => rawStreamChat(c?.any ? { ...opts, messages: covered(opts.messages, c), stop: opts.stop?.map(c.hide) } : opts), opts.profile, opts.signal);
}

async function rawStreamChat({ profile, messages, stop, signal, onToken }: StreamOptions): Promise<string> {
  const began = performance.now();
  const res = await doFetch(`${trimSlash(profile.baseUrl)}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      model: profile.model || undefined,
      messages,
      stream: true,
      temperature: profile.temperature,
      top_p: profile.topP,
      max_tokens: profile.maxTokens,
      stop: stop?.length ? stop : undefined,
    }),
  });

  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => "");
    throw new Error(`LM Studio error ${res.status}${detail ? `: ${detail.slice(0, 300)}` : ""}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let full = "";
  let failed = "";
  // Speed of this reply (one streamed chunk is about one token), shown in the sidebar.
  let chunks = 0;
  let first = 0;
  let before = 0;
  const measure = () => {
    noteCost("reply", messages, began, first, chunks);
    const secs = (performance.now() - first) / 1000;
    if (chunks > 20 && secs > 0) {
      // Requests running at once (the DM's, other characters') share the speed: count them all, as for the DM's.
      const speed = (tokensSoFar() - before - 1) / secs;
      reportSpeed(speed);
      recordRun(speed, profile.model || useModelStatus.getState().loaded?.[0] || "model");
      // Far below normal: the model has spilled out of VRAM. Free it up and reload (after this reply).
      if (chunks > 40 && tooSlow(speed)) void recoverSpeed();
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        measure();
        break;
      }
      buffer += decoder.decode(value, { stream: true });

      // SSE events are separated by newlines; keep any partial line in the buffer.
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") {
          measure();
          return full;
        }
        try {
          const said = JSON.parse(data);
          if (said.error) failed = refusal(said.error);
          const token: string | undefined = said.choices?.[0]?.delta?.content;
          if (token) {
            if (!chunks++) [first, before] = [performance.now(), tokensSoFar()];
            countTokens(1);
            full += token;
            onToken(token);
          }
        } catch {
          /* ignore keep-alives / partial JSON */
        }
        if (failed) throw new Error(failed);
      }
    }
  } catch (err) {
    if (signal?.aborted) return full;
    throw err;
  }
  return full;
}
