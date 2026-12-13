/**
 * The models Forma can use, when more than one is connected. Free tiers run out: reading a
 * project takes most of Groq's tokens for a day but one or two of Gemini's requests, so each use
 * has its own order, and one that is used up is passed over until its limit should be back.
 */
import {
  listModels,
  ModelError,
  pickModels,
  resolveConfigs,
  type ConfigSource,
  type ModelConfig,
} from "./provider.js";

export type ReadyModel = ModelConfig & { model: string };
export type ModelUse = "ask" | "read";

/** Questions are many and short, which Groq allows; docs are long, which Gemini allows. */
const ORDER: Record<ModelUse, string[]> = {
  ask: ["custom", "groq", "gemini", "openrouter", "ollama"],
  read: ["custom", "gemini", "openrouter", "groq", "ollama"],
};

const MINUTE = 60_000;

export interface ModelPool {
  /** The model to use now. When all are used up, the first one, so its own message is shown. */
  pick(
    use: ModelUse,
    /** Models already tried for this question, by `modelKey`: another one, if there is one. */
    skip?: Set<string>,
  ): Promise<{ config: ReadyModel | null; source?: ConfigSource; error?: string }>;
  /** Every model that can be reached, for readings any of them made before. */
  all(): Promise<ReadyModel[]>;
  /** This one refused for longer than a minute: pass over it for a while. */
  spend(config: ReadyModel, err?: unknown): void;
  /** This one asked to wait a little (a per-minute limit): pass over it for that long. */
  rest(config: ReadyModel, ms: number): void;
}

export function createPool(opts: {
  env: Record<string, string | undefined>;
  probeLocal?: boolean;
  /** For tests: the models a provider offers. */
  list?: typeof listModels;
  now?: () => number;
}): ModelPool {
  const list = opts.list ?? listModels;
  const now = opts.now ?? Date.now;
  let found: ReturnType<typeof resolveConfigs> | null = null;
  const ready = new Map<string, Promise<ReadyModel[]>>();
  const spentUntil = new Map<string, number>();

  const configs = () =>
    (found ??= resolveConfigs({
      env: opts.env,
      ...(opts.probeLocal === undefined ? {} : { probeLocal: opts.probeLocal }),
    }));

  /** The models to use on one key, best first. */
  const modelsOf = (cfg: ModelConfig): Promise<ReadyModel[]> => {
    const hit = ready.get(cfg.provider);
    if (hit) return hit;
    const made = (async () => {
      const ids = cfg.model ? [cfg.model] : pickModels(cfg.provider, await list(cfg));
      if (!ids.length) throw new Error(`${cfg.label} offers no model that can answer questions.`);
      return ids.map((model) => ({ ...cfg, model }));
    })();
    ready.set(cfg.provider, made);
    // Asked again next time: the provider may be back, or the key fixed.
    made.catch(() => ready.delete(cfg.provider));
    return made;
  };

  const isSpent = (m: ReadyModel) => (spentUntil.get(modelKey(m)) ?? 0) > now();

  return {
    async pick(use, skip) {
      const order = ORDER[use];
      const sorted = [...(await configs())].sort(
        (a, b) => order.indexOf(a.config.provider) - order.indexOf(b.config.provider),
      );
      let fallback: { config: ReadyModel; source: ConfigSource } | null = null;
      let error: string | undefined;
      let source: ConfigSource | undefined;
      for (const c of sorted) {
        try {
          const models = await modelsOf(c.config);
          const config = models.find((m) => !isSpent(m) && !skip?.has(modelKey(m)));
          if (config) return { config, source: c.source };
          if (!skip?.has(modelKey(models[0]!)))
            fallback ??= { config: models[0]!, source: c.source };
        } catch (err) {
          error ??= err instanceof Error ? err.message : String(err);
          source ??= c.source;
        }
      }
      if (fallback) return fallback;
      return { config: null, ...(source ? { source } : {}), ...(error ? { error } : {}) };
    },
    async all() {
      const tried = await Promise.allSettled((await configs()).map((c) => modelsOf(c.config)));
      return tried.flatMap((t) => (t.status === "fulfilled" ? t.value : []));
    },
    spend(config, err) {
      const status = err instanceof ModelError ? err.status : undefined;
      // Groq's day is a rolling one and it says when there is room again; others reset once a day,
      // so they are tried again every hour. An overloaded model is back in minutes.
      const after = err instanceof ModelError && config.provider === "groq" ? err.retryAfter : 0;
      const ms = after
        ? Math.max(after * 1000, 5 * MINUTE)
        : isDown(status)
          ? 5 * MINUTE
          : 60 * MINUTE;
      spentUntil.set(modelKey(config), now() + ms);
    },
    rest(config, ms) {
      const until = now() + ms;
      if ((spentUntil.get(modelKey(config)) ?? 0) < until) spentUntil.set(modelKey(config), until);
    },
  };
}

/** Tells one model from another, whichever key it is on. */
export const modelKey = (m: ReadyModel) => `${m.provider}|${m.baseUrl}|${m.model}`;

/** The provider's own trouble, such as "this model is overloaded": worth another try shortly. */
export const isDown = (status?: number) => status !== undefined && status >= 500;

/**
 * Whether a failure will go on for a while, so another model should try: a day's limit, a refused
 * key, a model this key can't use (providers list ones they have retired), or one that is down.
 */
export function lastsLong(err: unknown): err is ModelError {
  if (!(err instanceof ModelError)) return false;
  return Boolean(err.daily) || [401, 403, 404].includes(err.status ?? 0) || isDown(err.status);
}
