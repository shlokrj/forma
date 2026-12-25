/**
 * An idea carried in a link (phase 9): the hand-off, compressed, in the part of the URL after `#`,
 * which browsers never send to a server. A hosted Forma can share an idea, or hand it to the
 * user's own computer (`forma start <link>`), without ever seeing it. Runs in Node and browsers.
 */
import { readHandoff, type IdeaHandoff } from "./handoff.js";

/** Where a shared idea opens, before its code. */
export const SHARED_HASH = "#/idea/shared?d=";
/** The longest code read, so a pasted page of junk is turned away quickly. */
export const MAX_CODE = 100_000;

async function through(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
  const out = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(code: string): Uint8Array {
  const s = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

/** The idea as a code for a link: its JSON, deflated, in URL-safe base64. */
export async function encodeIdea(h: IdeaHandoff): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(h));
  return toBase64Url(await through(json, new CompressionStream("deflate-raw")));
}

/** The idea a code carries, or why it carries none. */
export async function decodeIdea(code: string): Promise<IdeaHandoff | { error: string }> {
  const bad = { error: "That link doesn't carry an idea Forma can read. Copy it again, whole." };
  if (!code || code.length > MAX_CODE || !/^[\w-]+$/.test(code)) return bad;
  try {
    const json = await through(fromBase64Url(code), new DecompressionStream("deflate-raw"));
    const h = readHandoff(JSON.parse(new TextDecoder().decode(json)));
    return "error" in h ? bad : h;
  } catch {
    return bad;
  }
}

/** The link that opens the idea on a Forma at `origin`. */
export const ideaLink = (origin: string, code: string) =>
  `${origin.replace(/\/+$/, "")}/${SHARED_HASH}${code}`;

/** The code in a link to an idea, or a bare code; null when there is none. */
export function codeIn(text: string): string | null {
  const t = text.trim();
  const at = t.indexOf("#/idea/shared?");
  if (at < 0) return /^[\w-]+$/.test(t) ? t : null;
  return new URLSearchParams(t.slice(at + "#/idea/shared?".length)).get("d");
}
