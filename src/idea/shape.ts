/**
 * A connected model gives an idea form, or answers a question about it. Forma's own rules give it
 * form when no model can; there is no such stand-in for an answer.
 */
import { withVague } from "./vague.js";
import { conventionsIn } from "./conventions.js";
import { MAX_SUGGESTIONS } from "./suggest.js";
import { chat as defaultChat, ModelError } from "../agent/provider.js";
import type { ChatFn } from "../agent/agent.js";
import { lastsLong, modelKey, type ModelPool, type ReadyModel } from "../agent/pool.js";
import { parseJson } from "../reader/prompt.js";
import {
  ASK_SYSTEM,
  askAbout,
  askFor,
  checkForm,
  checkTurn,
  SYSTEM,
  type IdeaQuery,
} from "./prompt.js";
import { shapeByRules } from "./rules.js";
import type { IdeaAnswer, IdeaForm, IdeaTurn } from "./types.js";

const TIMEOUT = 60_000;
/** A per-minute limit longer than this is not waited out: someone is watching the page. */
const WAIT_MAX = 20;

interface Asking {
  pool: Pick<ModelPool, "pick" | "spend">;
  chat?: ChatFn;
  signal?: AbortSignal;
  /** How a rate limit is waited out; tests make it instant. */
  wait?: (seconds: number) => Promise<void>;
}

/** Asks the first model that can answer, and the next when it is out; or says why none could. */
async function askModel<T>(
  opts: Asking,
  system: string,
  user: string,
  read: (raw: unknown) => T,
): Promise<{ read: T; by: { provider: string; model: string } } | { why: string | undefined }> {
  const { pool, signal } = opts;
  const chat = opts.chat ?? defaultChat;
  const wait = opts.wait ?? ((s: number) => new Promise((go) => setTimeout(go, s * 1000)));
  const tried = new Set<string>();
  let why: string | undefined;

  const ask = async (config: ReadyModel) => {
    for (let tries = 0; ; tries++) {
      try {
        const reply = await chat(
          config,
          [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          null,
          signal,
          { json: true, timeoutMs: TIMEOUT },
        );
        return {
          read: read(parseJson(reply.content ?? "")),
          by: { provider: config.label, model: config.model },
        };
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
  return { why };
}

export async function shapeIdea(
  opts: Asking & { text: string; answers?: IdeaAnswer[] },
): Promise<IdeaForm> {
  const { text, answers = [] } = opts;
  const got = await askModel(opts, SYSTEM, askFor(text, answers), (raw) =>
    checkForm(raw, text, answers),
  );
  // The words the idea leaves vague are asked about whoever shaped it.
  if ("read" in got) return withVague({ ...got.read, by: got.by }, text, answers);
  return withVague(
    { ...shapeByRules(text, answers), ...(got.why ? { note: got.why } : {}) },
    text,
    answers,
  );
}

/** Answers a question about an idea. Throws, saying why, when no model could. */
export async function askIdea(opts: Asking & { query: IdeaQuery }): Promise<IdeaTurn> {
  const { query } = opts;
  const got = await askModel(opts, ASK_SYSTEM, askAbout(query), (raw) => checkTurn(raw, query));
  if ("read" in got) return { ...got.read, by: got.by };
  const local = byRules(query);
  if (local) return local;
  throw new Error(got.why ?? "No model is connected, so there is no one to ask.");
}

/**
 * Without a model, what Forma can answer itself: how the agent should work, when it is said
 * plainly enough to recognise. Anything else waits for a model rather than being guessed at.
 */
export function byRules(query: IdeaQuery): IdeaTurn | null {
  const found = conventionsIn(query.question).slice(0, MAX_SUGGESTIONS);
  if (!found.length) return null;
  const one = found.length === 1;
  return {
    question: query.question,
    answer: `That's about how your coding agent works, so it belongs in AGENTS.md, the file it reads first. Add ${one ? "it" : "them"} and the prompt asks your agent to write ${one ? "it" : "them"} down.`,
    suggestions: found,
    by: { provider: "Forma", model: "rules" },
  };
}
