/**
 * The models Forma can use, when more than one is connected. Free tiers run out: reading a
 * project takes most of Groq's tokens for a day but one or two of Gemini's requests, so each use
 * has its own order, and one that is used up is passed over until its limit should be back.
 */
import {
  listModels,
  ModelError,
  pickModel,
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

const HOUR = 3_600_000;

export interface ModelPool {
  /** The model to use now. When all are used up, the first one, so its own message is shown. */
  pick(
    use: ModelUse,
  ): Promise<{ config: ReadyModel | null; source?: ConfigSource; error?: string }>;
  /** Every model that can be reached, for readings any of them made before. */
  all(): Promise<ReadyModel[]>;
  /** This one refused for longer than a minute: pass over it for a while. */
  spend(config: ModelConfig, err?: unknown): void;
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
  const ready = new Map<string, Promise<ReadyModel>>();
  const spentUntil = new Map<string, number>();

  const configs = () =>
    (found ??= resolveConfigs({
      env: opts.env,
      ...(opts.probeLocal === undefined ? {} : { probeLocal: opts.probeLocal }),
    }));

  const withModel = (cfg: ModelConfig): Promise<ReadyModel> => {
    const hit = ready.get(cfg.provider);
    if (hit) return hit;
    const made = (async () => {
      if (cfg.model) return { ...cfg, model: cfg.model };
      const model = pickModel(cfg.provider, await list(cfg));
      if (!model) throw new Error(`${cfg.label} offers no model that can answer questions.`);
      return { ...cfg, model };
    })();
    ready.set(cfg.provider, made);
    // Asked again next time: the provider may be back, or the key fixed.
    made.catch(() => ready.delete(cfg.provider));
    return made;
  };

  return {
    async pick(use) {
      const order = ORDER[use];
      const sorted = [...(await configs())].sort(
        (a, b) => order.indexOf(a.config.provider) - order.indexOf(b.config.provider),
      );
      const fresh = sorted.filter((c) => (spentUntil.get(c.config.provider) ?? 0) <= now());
      let error: string | undefined;
      let source: ConfigSource | undefined;
      for (const c of [...fresh, ...sorted.filter((c) => !fresh.includes(c))]) {
        try {
          return { config: await withModel(c.config), source: c.source };
        } catch (err) {
          error ??= err instanceof Error ? err.message : String(err);
          source ??= c.source;
        }
      }
      return { config: null, ...(source ? { source } : {}), ...(error ? { error } : {}) };
    },
    async all() {
      const tried = await Promise.allSettled((await configs()).map((c) => withModel(c.config)));
      return tried.flatMap((t) => (t.status === "fulfilled" ? [t.value] : []));
    },
    spend(config, err) {
      // Groq's day is a rolling one and it says when there is room again; others reset once a day,
      // so they are tried again every hour.
      const after = err instanceof ModelError && config.provider === "groq" ? err.retryAfter : 0;
      spentUntil.set(config.provider, now() + (after ? Math.max(after * 1000, 300_000) : HOUR));
    },
  };
}

/** Whether a failure will go on for hours or until a key is fixed, so another model should try. */
export function lastsLong(err: unknown): err is ModelError {
  return err instanceof ModelError && (err.daily || err.status === 401 || err.status === 403);
}
