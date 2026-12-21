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
import { recoverSpeed, SLOW, withChatModel } from "./comfy";
import { reportSpeed } from "./status";
import { countTokens } from "./pace";

const doFetch: typeof fetch = isDesktop ? (tauriFetch as typeof fetch) : window.fetch.bind(window);

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface StreamOptions {
  profile: ModelProfile;
  messages: ChatMessage[];
  stop?: string[];
  signal?: AbortSignal;
  onToken: (token: string) => void;
}

const trimSlash = (url: string) => url.replace(/\/+$/, "");

export async function listModels(baseUrl: string): Promise<string[]> {
  const res = await doFetch(`${trimSlash(baseUrl)}/models`);
  if (!res.ok) throw new Error(`LM Studio returned ${res.status}`);
  const json = (await res.json()) as { data?: { id: string }[] };
  return (json.data ?? []).map((m) => m.id);
}

/**
 * Non-streaming call constrained to a JSON schema (LM Studio enforces it with a
 * grammar, so the output always parses). Used by the DM for decisions.
 */
export function completeJSON<T>(opts: Parameters<typeof rawCompleteJSON>[0]): Promise<T> {
  return withChatModel(() => rawCompleteJSON<T>(opts), opts.profile);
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
  const started = performance.now();
  const res = await doFetch(`${trimSlash(opts.profile.baseUrl)}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: opts.signal,
    body: JSON.stringify({
      model: opts.profile.model || undefined,
      messages: opts.messages,
      stream: false,
      temperature: opts.temperature ?? 0.2,
      max_tokens: opts.maxTokens ?? 500,
      response_format: {
        type: "json_schema",
        json_schema: { name: opts.schemaName, strict: true, schema: opts.schema },
      },
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`LM Studio error ${res.status}${detail ? `: ${detail.slice(0, 300)}` : ""}`);
  }
  const json = (await res.json()) as { choices?: { message?: { content?: string }; finish_reason?: string }[]; usage?: { completion_tokens?: number } };
  const content = json.choices?.[0]?.message?.content ?? "";
  // For time estimates (a rough count from the text if the server doesn't say).
  const made = json.usage?.completion_tokens ?? Math.ceil(content.length / 3.5);
  countTokens(made);
  // Generation uses these calls, not streams, so watch their speed too. The time includes reading
  // the prompt, so only longer answers count; far below normal means the model spilled out of VRAM.
  const secs = (performance.now() - started) / 1000;
  if (made >= 150 && secs > 0) {
    const speed = made / secs;
    reportSpeed(speed);
    if (speed < SLOW) void recoverSpeed();
  }
  if (json.choices?.[0]?.finish_reason === "length") throw new Error(`The reply ran past its ${opts.maxTokens ?? 500}-token limit and was cut off`);
  // Be forgiving if a model wraps JSON in prose or code fences.
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("DM returned no JSON");
  return JSON.parse(content.slice(start, end + 1)) as T;
}

/** Streams a chat completion. Resolves with the full text when done (or aborted). */
export function streamChat(opts: StreamOptions): Promise<string> {
  return withChatModel(() => rawStreamChat(opts), opts.profile);
}

async function rawStreamChat({ profile, messages, stop, signal, onToken }: StreamOptions): Promise<string> {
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
  // Speed of this reply (one streamed chunk is about one token), shown in the sidebar.
  let chunks = 0;
  let first = 0;
  const measure = () => {
    const secs = (performance.now() - first) / 1000;
    if (chunks > 20 && secs > 0) {
      const speed = (chunks - 1) / secs;
      reportSpeed(speed);
      // Far below normal: the model has spilled out of VRAM. Free it up and reload (after this reply).
      if (chunks > 40 && speed < SLOW) void recoverSpeed();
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
          const token: string | undefined = JSON.parse(data).choices?.[0]?.delta?.content;
          if (token) {
            if (!chunks++) first = performance.now();
            countTokens(1);
            full += token;
            onToken(token);
          }
        } catch {
          /* ignore keep-alives / partial JSON */
        }
      }
    }
  } catch (err) {
    if (signal?.aborted) return full;
    throw err;
  }
  return full;
}
