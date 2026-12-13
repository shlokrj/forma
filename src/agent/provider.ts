/**
 * Language models the agent can use, all free to start with and all spoken to through the same
 * OpenAI-style chat API (decision 015): Groq, Google Gemini and OpenRouter with a key in the
 * environment, or Ollama on this computer with no key. Without one, Forma's own reader answers. No SDK: one `fetch` per call.
 */

export type ProviderId = "groq" | "gemini" | "openrouter" | "ollama" | "custom";

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  baseUrl: string;
  /** The environment variable read for the key. */
  env?: string;
}

export const PROVIDERS: Record<Exclude<ProviderId, "custom">, ProviderInfo> = {
  groq: {
    id: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    env: "GROQ_API_KEY",
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    env: "GEMINI_API_KEY",
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    env: "OPENROUTER_API_KEY",
  },
  ollama: {
    id: "ollama",
    label: "Ollama",
    baseUrl: "http://127.0.0.1:11434/v1",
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
export type ConfigSource = "env" | "local";

export interface FoundConfig {
  config: ModelConfig;
  source: ConfigSource;
}

/** The first of `resolveConfigs`. */
export async function resolveConfig(
  opts: Parameters<typeof resolveConfigs>[0],
): Promise<FoundConfig | null> {
  return (await resolveConfigs(opts))[0] ?? null;
}

/**
 * The models that can be used, in order: the environment's
 * (`FORMA_LLM_BASE_URL` alone, or each of `GROQ_API_KEY`, `GEMINI_API_KEY` and
 * `OPENROUTER_API_KEY`), or without any of them Ollama if it is running. `FORMA_MODEL` picks the
 * first one's model; the others don't have a model of that name.
 */
export async function resolveConfigs(opts: {
  env: Record<string, string | undefined>;
  /** Look for Ollama on this computer. */
  probeLocal?: boolean;
}): Promise<FoundConfig[]> {
  const { env } = opts;
  const model = env.FORMA_MODEL ? { model: env.FORMA_MODEL } : {};
  if (env.FORMA_LLM_BASE_URL) {
    const custom: FoundConfig = {
      config: {
        provider: "custom",
        label: "Custom",
        baseUrl: env.FORMA_LLM_BASE_URL.replace(/\/+$/, ""),
        ...(env.FORMA_LLM_API_KEY ? { apiKey: env.FORMA_LLM_API_KEY } : {}),
        ...model,
      },
      source: "env",
    };
    return [custom];
  }
  const keyed: [Exclude<ProviderId, "custom" | "ollama">, string | undefined][] = [
    ["groq", env.GROQ_API_KEY],
    ["gemini", env.GEMINI_API_KEY ?? env.GOOGLE_API_KEY],
    ["openrouter", env.OPENROUTER_API_KEY],
  ];
  const found: FoundConfig[] = [];
  for (const [id, key] of keyed) {
    if (!key) continue;
    const { label, baseUrl } = PROVIDERS[id];
    const config = { provider: id, label, baseUrl, apiKey: key, ...(found.length ? {} : model) };
    found.push({ config, source: "env" });
  }
  if (found.length) return found;
  if (opts.probeLocal !== false) {
    const info = PROVIDERS.ollama;
    const models = await listModels(
      { provider: "ollama", label: info.label, baseUrl: info.baseUrl },
      600,
    ).catch(() => null);
    if (models?.length) {
      const config: ModelConfig = {
        provider: "ollama",
        label: info.label,
        baseUrl: info.baseUrl,
        ...model,
      };
      return [{ config, source: "local" }];
    }
  }
  return [];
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

/** Models tried on one key, best first. */
const MAX_MODELS = 4;

/**
 * The models to use from what a provider offers, best first. Free limits are counted for each
 * model, so when one is used up the next still answers on the same key. Model names change often
 * on free tiers, so they are chosen by shape rather than written down: general chat models that
 * can call tools, the largest or newest first.
 */
export function pickModels(provider: ProviderId, models: ModelEntry[]): string[] {
  const NOT_CHAT =
    /embed|whisper|tts|audio|speech|image|vision-only|guard|moderation|transcri|live|veo|imagen|aqa|learnlm|gemma|compound|-native-/i;
  const chat = models.filter((m) => !NOT_CHAT.test(m.id));
  const ids = chat.map((m) => m.id);
  const newest = (re: RegExp) =>
    ids.filter((id) => re.test(id)).sort((a, b) => version(b) - version(a));
  const byShape = (shapes: RegExp[]) =>
    shapes.flatMap((re) => ids.filter((id) => re.test(id)).slice(0, 1));
  const first = (list: string[]) => [...new Set(list)].slice(0, MAX_MODELS);
  switch (provider) {
    case "gemini": {
      const found = first([
        ...newest(/^gemini-[\d.]+-flash$/).slice(0, 2),
        ...newest(/^gemini-[\d.]+-flash-lite$/).slice(0, 2),
      ]);
      if (found.length) return found;
      const flash = newest(/^gemini-.*flash/).filter((id) => !/preview|exp/.test(id));
      return first(flash.length ? flash : newest(/^gemini/)).slice(0, 2);
    }
    case "groq": {
      const found = byShape([
        /gpt-oss-120b/,
        /llama-3\.3-70b/,
        /llama-4-maverick/,
        /qwen/,
        /70b/,
        /gpt-oss-20b/,
      ]);
      return found.length ? first(found) : ids.slice(0, 1);
    }
    case "openrouter":
      return first(
        chat
          .filter((m) => m.id.endsWith(":free") && m.tools !== false)
          .sort((a, b) => (b.context ?? 0) - (a.context ?? 0))
          .map((m) => m.id),
      );
    default: {
      // Nothing runs out on your own computer: one model is enough.
      const found = byShape([
        /qwen3|qwen2\.5/,
        /gpt-oss/,
        /llama3\.[1-9]|llama4/,
        /mistral|granite/,
      ]);
      return (found.length ? found : ids).slice(0, 1);
    }
  }
}

/** The best of `pickModels`. */
export const pickModel = (provider: ProviderId, models: ModelEntry[]): string | null =>
  pickModels(provider, models)[0] ?? null;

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
    /** Seconds the provider asks to wait before trying again (a rate limit). */
    readonly retryAfter?: number,
    /** The limit hit is for the day: waiting a minute won't help. */
    readonly daily?: boolean,
    /**
     * The model wrote something the provider couldn't read, as a tool call that isn't JSON
     * (Groq's "tool_use_failed"). Another try, or another model, usually does better.
     */
    readonly badOutput?: boolean,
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
    // Gemini says how long in its body ("Please retry in 41.2s", "retryDelay": "41s").
    const said =
      Number(res.headers.get("retry-after")) ||
      Number(text.match(/retry in ([\d.]+)\s*s/i)?.[1]) ||
      Number(text.match(/"retryDelay"\s*:\s*"([\d.]+)s"/)?.[1]);
    const after = Number.isFinite(said) && said > 0 ? Math.ceil(said) : undefined;
    // A daily quota: "PerDay" in Gemini's quota id, "per day" or "RPD" elsewhere.
    if (/per ?day|perday|daily|\brpd\b|requests per day/i.test(text)) {
      // Groq's day is the last 24 hours, so room comes back bit by bit, and it says when.
      const back =
        cfg.provider === "groq" && after
          ? `There is room again in about ${after < 5400 ? `${Math.max(1, Math.round(after / 60))} min` : `${Math.round(after / 3600)} hours`}`
          : "They come back tomorrow";
      return new ModelError(
        `${cfg.label}'s free requests for today are used up. ${back}; adding billing or another provider's key lifts the limit.`,
        429,
        after,
        true,
      );
    }
    return new ModelError(
      `${cfg.label}'s free limit is used up for now. Try again in a minute, or switch provider.`,
      429,
      after,
    );
  }
  const garbled =
    res.status === 400 &&
    /tool_use_failed|failed_generation|parsing failed|could not be parsed|tool call validation|output_parse_failed|invalid tool call/i.test(
      text,
    );
  return new ModelError(
    garbled
      ? `${cfg.label}'s model wrote a step Forma couldn't read.`
      : `${cfg.label} answered ${res.status}${detail ? `: ${detail.slice(0, 240)}` : ""}`,
    res.status,
    undefined,
    undefined,
    garbled,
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

export interface ChatOptions {
  /** Ask for a JSON object as the answer (the provider's JSON mode). */
  json?: boolean;
  temperature?: number;
  /** How long the answer may take. Default 90 s. */
  timeoutMs?: number;
}

/** One chat completion. Without tools, the model has to answer in words. */
export async function chat(
  cfg: ModelConfig & { model: string },
  messages: ChatMessage[],
  tools: ToolSpec[] | null,
  signal?: AbortSignal,
  opts: ChatOptions = {},
): Promise<ChatReply> {
  const limit = AbortSignal.timeout(opts.timeoutMs ?? 90_000);
  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: "POST",
    headers: headers(cfg),
    body: JSON.stringify({
      model: cfg.model,
      messages,
      ...(tools ? { tools, tool_choice: "auto" } : {}),
      ...(opts.json ? { response_format: { type: "json_object" } } : {}),
      temperature: opts.temperature ?? 0.2,
    }),
    signal: signal ? AbortSignal.any([signal, limit]) : limit,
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
