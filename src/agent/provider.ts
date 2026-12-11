/**
 * Language models the agent can use, all free to start with and all spoken to through the same
 * OpenAI-style chat API (decision 015): Groq, Google Gemini and OpenRouter with a free key, or
 * Ollama on this computer with no key. No SDK: one `fetch` per call.
 */
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

export type ProviderId = "groq" | "gemini" | "openrouter" | "ollama" | "custom";

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  baseUrl: string;
  /** Where to get a free key. Absent when none is needed. */
  keyUrl?: string;
  /** The environment variable read for the key. */
  env?: string;
  /** One line on what it costs and what it needs. */
  note: string;
}

export const PROVIDERS: Record<Exclude<ProviderId, "custom">, ProviderInfo> = {
  groq: {
    id: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    keyUrl: "https://console.groq.com/keys",
    env: "GROQ_API_KEY",
    note: "Free key, no card. Fast open models.",
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    keyUrl: "https://aistudio.google.com/apikey",
    env: "GEMINI_API_KEY",
    note: "Free key from Google AI Studio, with a daily limit.",
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    keyUrl: "https://openrouter.ai/keys",
    env: "OPENROUTER_API_KEY",
    note: "Free key; uses its free models only.",
  },
  ollama: {
    id: "ollama",
    label: "Ollama",
    baseUrl: "http://127.0.0.1:11434/v1",
    note: "Runs on this computer. No key, nothing leaves it.",
  },
};

/** A provider ready to call. */
export interface ModelConfig {
  provider: ProviderId;
  label: string;
  baseUrl: string;
  apiKey?: string;
  /** Chosen by the user; otherwise picked from what the provider offers. */
  model?: string;
}

/** Where the configuration came from. */
export type ConfigSource = "saved" | "env" | "local";

/** What a user saves from the page: a provider, its key, and a model if they want one. */
export interface SavedConfig {
  provider: ProviderId;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

export const defaultConfigPath = () =>
  path.join(process.env.XDG_CONFIG_HOME || path.join(homedir(), ".config"), "forma", "agent.json");

export async function readSaved(file: string | null): Promise<SavedConfig | null> {
  if (!file) return null;
  try {
    const raw = JSON.parse(await readFile(file, "utf8")) as Partial<SavedConfig>;
    if (typeof raw.provider !== "string") return null;
    return raw as SavedConfig;
  } catch {
    return null;
  }
}

/** Save the key for the user only (mode 600), or forget it with null. */
export async function writeSaved(file: string, saved: SavedConfig | null) {
  if (!saved) return rm(file, { force: true });
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(saved, null, 2) + "\n", { mode: 0o600 });
  await chmod(file, 0o600);
}

export function configFrom(saved: SavedConfig): ModelConfig | null {
  if (saved.provider === "custom") {
    if (!saved.baseUrl) return null;
    return { provider: "custom", label: "Custom", baseUrl: saved.baseUrl, ...rest(saved) };
  }
  const info = PROVIDERS[saved.provider];
  if (!info) return null;
  if (info.env && !saved.apiKey) return null;
  return { provider: info.id, label: info.label, baseUrl: info.baseUrl, ...rest(saved) };
}

const rest = (s: SavedConfig) => ({
  ...(s.apiKey ? { apiKey: s.apiKey } : {}),
  ...(s.model ? { model: s.model } : {}),
});

/**
 * The model to use, first found: one saved from the page, then the environment
 * (`FORMA_LLM_BASE_URL`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`), then Ollama if it
 * is running. `FORMA_MODEL` picks the model.
 */
export async function resolveConfig(opts: {
  saved: SavedConfig | null;
  env: Record<string, string | undefined>;
  /** Look for Ollama on this computer. */
  probeLocal?: boolean;
}): Promise<{ config: ModelConfig; source: ConfigSource } | null> {
  const { env } = opts;
  const model = env.FORMA_MODEL ? { model: env.FORMA_MODEL } : {};
  const fromSaved = opts.saved && configFrom(opts.saved);
  if (fromSaved) return { config: fromSaved, source: "saved" };
  if (env.FORMA_LLM_BASE_URL) {
    return {
      config: {
        provider: "custom",
        label: "Custom",
        baseUrl: env.FORMA_LLM_BASE_URL.replace(/\/+$/, ""),
        ...(env.FORMA_LLM_API_KEY ? { apiKey: env.FORMA_LLM_API_KEY } : {}),
        ...model,
      },
      source: "env",
    };
  }
  const keyed: [Exclude<ProviderId, "custom" | "ollama">, string | undefined][] = [
    ["groq", env.GROQ_API_KEY],
    ["gemini", env.GEMINI_API_KEY ?? env.GOOGLE_API_KEY],
    ["openrouter", env.OPENROUTER_API_KEY],
  ];
  for (const [id, key] of keyed) {
    if (!key) continue;
    const info = PROVIDERS[id];
    return {
      config: { provider: id, label: info.label, baseUrl: info.baseUrl, apiKey: key, ...model },
      source: "env",
    };
  }
  if (opts.probeLocal !== false) {
    const info = PROVIDERS.ollama;
    const models = await listModels(
      { provider: "ollama", label: info.label, baseUrl: info.baseUrl },
      600,
    ).catch(() => null);
    if (models?.length) {
      return {
        config: { provider: "ollama", label: info.label, baseUrl: info.baseUrl, ...model },
        source: "local",
      };
    }
  }
  return null;
}

/** A model the provider offers, with what it says about it. */
export interface ModelEntry {
  id: string;
  context?: number;
  tools?: boolean;
}

/** GET /models. Throws a ModelError with a plain message when the provider refuses. */
export async function listModels(cfg: ModelConfig, timeoutMs = 8000): Promise<ModelEntry[]> {
  const res = await fetch(`${cfg.baseUrl}/models`, {
    headers: headers(cfg),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw await modelError(cfg, res);
  const body = (await res.json()) as {
    data?: { id: string; context_length?: number; supported_parameters?: string[] }[];
  };
  return (body.data ?? []).map((m) => ({
    id: m.id.replace(/^models\//, ""),
    ...(m.context_length ? { context: m.context_length } : {}),
    ...(m.supported_parameters ? { tools: m.supported_parameters.includes("tools") } : {}),
  }));
}

/**
 * The model to use from what a provider offers. Model names change often on free tiers, so they
 * are chosen by shape rather than written down: a general chat model that can call tools, the
 * largest or newest first.
 */
export function pickModel(provider: ProviderId, models: ModelEntry[]): string | null {
  const NOT_CHAT =
    /embed|whisper|tts|audio|speech|image|vision-only|guard|moderation|transcri|live|veo|imagen|aqa|learnlm|gemma|compound|-native-/i;
  const chat = models.filter((m) => !NOT_CHAT.test(m.id));
  const byVersion = (a: string, b: string) => version(b) - version(a);
  switch (provider) {
    case "gemini": {
      const flash = chat.filter((m) => /^gemini-[\d.]+-flash$/.test(m.id));
      const any = chat.filter(
        (m) => /^gemini-.*flash/.test(m.id) && !/lite|preview|exp/.test(m.id),
      );
      const pool = flash.length
        ? flash
        : any.length
          ? any
          : chat.filter((m) => /^gemini/.test(m.id));
      return pool.map((m) => m.id).sort(byVersion)[0] ?? null;
    }
    case "groq": {
      for (const re of [
        /gpt-oss-120b/,
        /llama-3\.3-70b/,
        /llama-4-maverick/,
        /qwen/,
        /70b/,
        /gpt-oss/,
      ]) {
        const hit = chat.find((m) => re.test(m.id));
        if (hit) return hit.id;
      }
      return chat[0]?.id ?? null;
    }
    case "openrouter": {
      const free = chat.filter((m) => m.id.endsWith(":free") && m.tools !== false);
      return free.sort((a, b) => (b.context ?? 0) - (a.context ?? 0))[0]?.id ?? null;
    }
    default: {
      for (const re of [/qwen3|qwen2\.5/, /gpt-oss/, /llama3\.[1-9]|llama4/, /mistral|granite/]) {
        const hit = chat.find((m) => re.test(m.id));
        if (hit) return hit.id;
      }
      return chat[0]?.id ?? null;
    }
  }
}

/** "gemini-3.5-flash" → 3.5, for sorting newest first. */
function version(id: string): number {
  const m = id.match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : 0;
}

/** A failure to show as it is: a refused key, a rate limit, a provider that is down. */
export class ModelError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

async function modelError(cfg: ModelConfig, res: Response): Promise<ModelError> {
  const text = await res.text().catch(() => "");
  let detail: string;
  try {
    const body = JSON.parse(text) as { error?: { message?: string } | string } | unknown[];
    const err = Array.isArray(body)
      ? (body[0] as { error?: { message?: string } })?.error
      : body.error;
    detail = typeof err === "string" ? err : (err?.message ?? "");
  } catch {
    detail = text.slice(0, 200);
  }
  if (res.status === 401 || res.status === 403) {
    return new ModelError(`${cfg.label} refused the key. Check it, or make a new one.`, res.status);
  }
  if (res.status === 429) {
    return new ModelError(
      `${cfg.label}'s free limit is used up for now. Try again in a minute, or switch provider.`,
      429,
    );
  }
  return new ModelError(
    `${cfg.label} answered ${res.status}${detail ? `: ${detail.slice(0, 240)}` : ""}`,
    res.status,
  );
}

function headers(cfg: ModelConfig): Record<string, string> {
  return {
    "content-type": "application/json",
    ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}),
    // OpenRouter asks apps to name themselves; no personal details.
    ...(cfg.provider === "openrouter" ? { "x-title": "forma" } : {}),
  };
}

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ToolSpec {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ChatReply {
  content: string | null;
  toolCalls: ToolCall[];
}

/** One chat completion. Without tools, the model has to answer in words. */
export async function chat(
  cfg: ModelConfig & { model: string },
  messages: ChatMessage[],
  tools: ToolSpec[] | null,
  signal?: AbortSignal,
): Promise<ChatReply> {
  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: "POST",
    headers: headers(cfg),
    body: JSON.stringify({
      model: cfg.model,
      messages,
      ...(tools ? { tools, tool_choice: "auto" } : {}),
      temperature: 0.2,
    }),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(90_000)])
      : AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw await modelError(cfg, res);
  const body = (await res.json()) as {
    choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[];
  };
  const message = body.choices?.[0]?.message;
  if (!message) throw new ModelError(`${cfg.label} sent no answer.`);
  return {
    content: message.content ?? null,
    toolCalls: (message.tool_calls ?? []).filter((c) => c.function?.name),
  };
}
