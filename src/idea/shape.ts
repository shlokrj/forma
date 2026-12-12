/** Giving an idea form: a connected model does it, and Forma's own rules when none can. */
import { chat as defaultChat, ModelError } from "../agent/provider.js";
import type { ChatFn } from "../agent/agent.js";
import { lastsLong, modelKey, type ModelPool, type ReadyModel } from "../agent/pool.js";
import { parseJson } from "../reader/prompt.js";
import { askFor, checkForm, SYSTEM } from "./prompt.js";
import { shapeByRules } from "./rules.js";
import type { IdeaAnswer, IdeaForm } from "./types.js";

const TIMEOUT = 60_000;
/** A per-minute limit longer than this is not waited out: someone is watching the page. */
const WAIT_MAX = 20;

export async function shapeIdea(opts: {
  text: string;
  answers?: IdeaAnswer[];
  pool: Pick<ModelPool, "pick" | "spend">;
  chat?: ChatFn;
  signal?: AbortSignal;
  /** How a rate limit is waited out; tests make it instant. */
  wait?: (seconds: number) => Promise<void>;
}): Promise<IdeaForm> {
  const { text, pool, signal } = opts;
  const answers = opts.answers ?? [];
  const chat = opts.chat ?? defaultChat;
  const wait = opts.wait ?? ((s: number) => new Promise((go) => setTimeout(go, s * 1000)));
  const tried = new Set<string>();
  let why: string | undefined;

  const ask = async (config: ReadyModel): Promise<IdeaForm> => {
    for (let tries = 0; ; tries++) {
      try {
        const reply = await chat(
          config,
          [
            { role: "system", content: SYSTEM },
            { role: "user", content: askFor(text, answers) },
          ],
          null,
          signal,
          { json: true, timeoutMs: TIMEOUT },
        );
        const form = checkForm(parseJson(reply.content ?? ""), text, answers);
        return { ...form, by: { provider: config.label, model: config.model } };
      } catch (err) {
        if (signal?.aborted || tries > 0) throw err;
        if (err instanceof ModelError) {
          const soon = err.status === 429 && !err.daily && (err.retryAfter ?? 5) <= WAIT_MAX;
          if (!soon) throw err;
          await wait(Math.max(err.retryAfter ?? 5, 1));
        } else if (err instanceof Error && /Timeout|Abort/.test(err.name)) throw err;
        // Anything else is an answer that couldn't be read: ask once more.
      }
    }
  };

  for (;;) {
    const { config, error } = await pool.pick("ask");
    if (!config) why ??= error;
    if (!config || tried.has(modelKey(config))) break;
    tried.add(modelKey(config));
    try {
      return await ask(config);
    } catch (err) {
      if (signal?.aborted) throw err;
      why =
        err instanceof ModelError
          ? err.message
          : err instanceof Error && err.name === "TimeoutError"
            ? `${config.label} took too long to answer.`
            : err instanceof TypeError
              ? `${config.label} could not be reached.`
              : `${config.label}'s answer couldn't be read.`;
      // Out for a while: the next model has a go. Otherwise the same one would be picked again.
      if (!lastsLong(err)) break;
      pool.spend(config, err);
    }
  }
  return { ...shapeByRules(text, answers), ...(why ? { note: why } : {}) };
}
