/**
 * A small MCP client over stdio: the extension starts Forma's own server and asks it, so the
 * editor and the agent read the folder the same way. No VS Code here, so it is tested in Node.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

export interface ToolAnswer<T = unknown> {
  text: string;
  data: T | undefined;
  isError: boolean;
}

interface Waiting {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

export class McpClient {
  private buffer = "";
  private next = 0;
  private readonly waiting = new Map<number, Waiting>();
  private ended: Error | null = null;

  private constructor(private readonly proc: ChildProcessWithoutNullStreams) {
    proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", (chunk: string) => this.read(chunk));
    let stderr = "";
    proc.stderr.on("data", (chunk: Buffer) => (stderr = (stderr + String(chunk)).slice(-2000)));
    const fail = (why: string) => {
      this.ended = new Error(stderr.trim() ? `${why}: ${stderr.trim()}` : why);
      for (const w of this.waiting.values()) w.reject(this.ended);
      this.waiting.clear();
    };
    proc.on("error", (err) => fail(`Forma's server didn't start (${err.message})`));
    proc.on("exit", (code) => fail(`Forma's server stopped${code ? ` (exit ${code})` : ""}`));
  }

  /** Starts the server and says hello, as MCP asks. */
  static async start(command: string, args: string[], cwd: string): Promise<McpClient> {
    const proc = spawn(command, args, {
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
      shell: process.platform === "win32",
    });
    const client = new McpClient(proc);
    await client.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "forma-vscode", version: "0.1.0" },
    });
    client.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    return client;
  }

  /** Calls one of Forma's tools; its structured answer is `data`. */
  async call<T>(name: string, args: Record<string, unknown> = {}): Promise<ToolAnswer<T>> {
    const r = (await this.request("tools/call", { name, arguments: args })) as {
      content?: { text?: string }[];
      structuredContent?: T;
      isError?: boolean;
    };
    return {
      text: (r.content ?? []).map((c) => c.text ?? "").join("\n"),
      data: r.structuredContent,
      isError: Boolean(r.isError),
    };
  }

  close() {
    this.proc.stdin.end();
    this.proc.kill();
  }

  private request(method: string, params: unknown): Promise<unknown> {
    if (this.ended) return Promise.reject(this.ended);
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.send({ jsonrpc: "2.0", id, method, params });
    });
  }

  private send(message: unknown) {
    this.proc.stdin.write(JSON.stringify(message) + "\n");
  }

  private read(chunk: string) {
    this.buffer += chunk;
    let at: number;
    while ((at = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, at).trim();
      this.buffer = this.buffer.slice(at + 1);
      if (!line) continue;
      let msg: { id?: number; result?: unknown; error?: { message: string } };
      try {
        msg = JSON.parse(line) as typeof msg;
      } catch {
        continue;
      }
      const w = msg.id === undefined ? undefined : this.waiting.get(msg.id);
      if (!w) continue;
      this.waiting.delete(msg.id!);
      if (msg.error) w.reject(new Error(msg.error.message));
      else w.resolve(msg.result);
    }
  }
}
