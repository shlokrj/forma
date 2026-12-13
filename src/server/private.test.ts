import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { gitEnv } from "../ingest/github.js";
import { cantRead, signedOut, type GithubSignIn, type GithubStatus } from "./githubAuth.js";
import { createSessions } from "./sessions.js";
import { serve, type RunningServer, type ScanPayload } from "./server.js";

const TOKEN = "github_pat_good_token_0123456789";
const APP_TOKEN = "ghu_app_token_0123456789abcdef";

/** A stand-in for api.github.com and github.com: one good token, one private repo. */
function fakeGithub(): Promise<{ url: string; server: Server; asked: string[] }> {
  const asked: string[] = [];
  const server = createServer((req, res) => {
    asked.push(`${req.method} ${req.url}`);
    const auth = req.headers.authorization ?? "";
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const good = auth === `Bearer ${TOKEN}` || auth === `Bearer ${APP_TOKEN}`;
    if (req.url === "/user") return good ? json(200, { login: "octo" }) : json(401, {});
    if (req.url === "/repos/acme/secret")
      return good ? json(200, { private: true }) : json(404, {});
    const repo = (name: string, priv: boolean, pushed: string) => ({
      full_name: name,
      private: priv,
      description: null,
      pushed_at: pushed,
      html_url: `https://github.com/${name}`,
    });
    if (req.url?.startsWith("/user/repos"))
      return good
        ? json(200, [
            repo("octo/old", false, "2025-01-01T00:00:00Z"),
            repo("acme/secret", true, "2026-12-01T00:00:00Z"),
          ])
        : json(401, {});
    if (req.url?.startsWith("/user/installations/7/repositories"))
      return json(200, { repositories: [repo("acme/secret", true, "2026-12-01T00:00:00Z")] });
    if (req.url?.startsWith("/user/installations"))
      return json(200, { total_count: 1, installations: [{ id: 7 }] });
    if (req.url === "/login/oauth/access_token") {
      let body = "";
      req.on("data", (c: Buffer) => (body += c.toString()));
      req.on("end", () => {
        const sent = JSON.parse(body) as { code?: string };
        if (sent.code !== "the-code") return json(200, { error: "bad_verification_code" });
        json(200, { access_token: APP_TOKEN, expires_in: 28800, refresh_token: "r1" });
      });
      return;
    }
    if (req.url?.startsWith("/applications/")) return json(204, {});
    json(404, {});
  });
  return new Promise((done) =>
    server.listen(0, "127.0.0.1", () =>
      done({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server, asked }),
    ),
  );
}

/** One person's browser: it keeps the cookies the server sets. */
function visitor(base: string) {
  const jar = new Map<string, string>();
  return async (route: string, init: RequestInit & { json?: unknown } = {}) => {
    const { json, ...rest } = init;
    const res = await fetch(`${base}${route}`, {
      redirect: "manual",
      ...rest,
      ...(json !== undefined
        ? {
            method: "POST",
            body: JSON.stringify(json),
            headers: { "content-type": "application/json" },
          }
        : {}),
      headers: {
        ...(json !== undefined ? { "content-type": "application/json" } : {}),
        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
      },
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const at = pair!.indexOf("=");
      jar.set(pair!.slice(0, at), pair!.slice(at + 1));
    }
    return res;
  };
}

describe("private repos on a hosted Forma", () => {
  let work: string;
  let gh: Awaited<ReturnType<typeof fakeGithub>>;
  let app: RunningServer;

  beforeAll(async () => {
    work = await mkdtemp(path.join(tmpdir(), "forma-private-"));
    const remote = path.join(work, "remote");
    await mkdir(path.join(remote, "docs"), { recursive: true });
    await writeFile(path.join(remote, "README.md"), "# Secret\n\nA private project.\n");
    await writeFile(path.join(remote, "docs", "spec.md"), "# Spec\n\n- [ ] Keep it secret\n");
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
        cwd: remote,
        stdio: "pipe",
      });
    git("init", "-q", "-b", "main");
    git("add", ".");
    git("commit", "-q", "-m", "init");
    gh = await fakeGithub();
    app = await serve({
      port: 0,
      host: "0.0.0.0",
      webDir: null,
      watch: false,
      read: false,
      readerCache: false,
      agent: { env: {}, probeLocal: false },
      scanOptions: { remoteUrl: `file://${remote}` },
      github: {
        app: { clientId: "Iv1.test", clientSecret: "shh", slug: "forma-test" },
        endpoints: { api: gh.url, web: gh.url },
        publicUrl: "https://forma.example",
      },
    });
  });

  afterAll(async () => {
    await app.close();
    gh.server.close();
    await rm(work, { recursive: true, force: true });
  });

  it("gives each visitor their own project, so nobody sees what another opened", async () => {
    const a = visitor(app.url);
    const b = visitor(app.url);
    expect((await a("/api/scan")).status).toBe(404);
    expect((await a("/api/github/token", { json: { token: TOKEN } })).status).toBe(200);
    const opened = await a("/api/open", { json: { input: "https://github.com/acme/secret" } });
    expect(opened.status).toBe(200);
    const mine = (await (await a("/api/scan")).json()) as ScanPayload;
    expect(mine.source).toMatchObject({ type: "github", private: true });
    // Another visitor has nothing open, and can't read the private project's docs or files.
    expect((await b("/api/scan")).status).toBe(404);
    expect((await b("/api/doc?path=docs/spec.md")).status).toBe(409);
  });

  it("never sends the token back to the page", async () => {
    const a = visitor(app.url);
    const res = await a("/api/github/token", { json: { token: TOKEN } });
    const text = await res.text();
    expect(text).not.toContain(TOKEN);
    expect(JSON.parse(text)).toMatchObject({ connected: true, login: "octo", via: "token" });
    expect(await (await a("/api/github")).text()).not.toContain(TOKEN);
  });

  it("lists the repos a sign-in can read, the most recently pushed first", async () => {
    const a = visitor(app.url);
    expect((await a("/api/github/repos")).status).toBe(401);
    await a("/api/github/token", { json: { token: TOKEN } });
    const { repos } = (await (await a("/api/github/repos")).json()) as {
      repos: { name: string; private: boolean }[];
    };
    expect(repos.map((r) => r.name)).toEqual(["acme/secret", "octo/old"]);
    expect(repos[0]!.private).toBe(true);
    // Signed out, the list it saw goes too.
    await a("/api/github/sign-out", { json: {} });
    expect((await a("/api/github/repos")).status).toBe(401);
  });

  it("refuses a token GitHub doesn't accept, and says so", async () => {
    const a = visitor(app.url);
    const res = await a("/api/github/token", { json: { token: "github_pat_wrong_0123456789" } });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/doesn't accept/);
    expect(((await (await a("/api/github")).json()) as GithubStatus).connected).toBe(false);
  });

  it("closes a private project when its visitor signs out", async () => {
    const a = visitor(app.url);
    await a("/api/github/token", { json: { token: TOKEN } });
    await a("/api/open", { json: { input: "https://github.com/acme/secret" } });
    const out = await a("/api/github/sign-out", { json: {} });
    expect(((await out.json()) as GithubStatus).connected).toBe(false);
    expect((await a("/api/scan")).status).toBe(404);
  });

  it("keeps a sign-in through a restart, sealed so the page can't read or change it", async () => {
    const a = visitor(app.url);
    const signed = await a("/api/github/token", { json: { token: TOKEN } });
    const kept = signed.headers
      .getSetCookie()
      .map((c) => c.split(";")[0]!)
      .find((c) => c.startsWith("forma_github="))!;
    expect(kept).toBeDefined();
    expect(decodeURIComponent(kept)).not.toContain(TOKEN);
    expect(decodeURIComponent(kept)).not.toContain("octo");
    // The same Forma started again: nothing in memory, only the visitor's cookie.
    const again = await serve({
      port: 0,
      host: "0.0.0.0",
      webDir: null,
      watch: false,
      read: false,
      readerCache: false,
      agent: { env: {}, probeLocal: false },
      github: {
        app: { clientId: "Iv1.test", clientSecret: "shh", slug: "forma-test" },
        endpoints: { api: gh.url, web: gh.url },
        publicUrl: "https://forma.example",
      },
    });
    try {
      const status = async (cookie: string) =>
        (await (
          await fetch(`${again.url}/api/github`, { headers: { cookie } })
        ).json()) as GithubStatus;
      expect(await status(kept)).toMatchObject({ connected: true, login: "octo" });
      // Changed by even one character, it is nobody's.
      const [name, value] = [kept.slice(0, 13), kept.slice(13)];
      const flipped = value.slice(0, -2) + (value.at(-2) === "A" ? "B" : "A") + value.at(-1);
      expect((await status(`${name}${flipped}`)).connected).toBe(false);
      expect((await status("forma_github=nonsense")).connected).toBe(false);
    } finally {
      await again.close();
    }
  });

  it("forgets the kept sign-in on signing out", async () => {
    const a = visitor(app.url);
    await a("/api/github/token", { json: { token: TOKEN } });
    const out = await a("/api/github/sign-out", { json: {} });
    expect(out.headers.getSetCookie().some((c) => /^forma_github=;.*Max-Age=0/.test(c))).toBe(true);
  });

  it("signs in through the GitHub App, checking GitHub answered this sign-in", async () => {
    const a = visitor(app.url);
    const go = await a("/api/github/sign-in");
    expect(go.status).toBe(302);
    const to = new URL(go.headers.get("location")!);
    expect(to.pathname).toBe("/login/oauth/authorize");
    expect(to.searchParams.get("client_id")).toBe("Iv1.test");
    expect(to.searchParams.get("redirect_uri")).toBe("https://forma.example/api/github/callback");
    const state = to.searchParams.get("state")!;

    const forged = await a(`/api/github/callback?code=the-code&state=someone-elses`);
    expect(forged.headers.get("location")).toBe("/#/?github=failed");

    // A forged answer spent the state: sign in again.
    const again = new URL((await a("/api/github/sign-in")).headers.get("location")!);
    const back = await a(
      `/api/github/callback?code=the-code&state=${again.searchParams.get("state")}`,
    );
    expect(state).not.toBe(again.searchParams.get("state"));
    expect(back.headers.get("location")).toBe("/#/?github=connected");
    const status = (await (await a("/api/github")).json()) as GithubStatus;
    expect(status).toMatchObject({ connected: true, login: "octo", via: "app", app: true });
    expect(status.manage).toBe(`${gh.url}/apps/forma-test/installations/new`);
    // An app's sign-in lists the repos it was given.
    const { repos } = (await (await a("/api/github/repos")).json()) as {
      repos: { name: string }[];
    };
    expect(repos.map((r) => r.name)).toEqual(["acme/secret"]);
  });

  it("can't be signed in to from another site", async () => {
    const a = visitor(app.url);
    const res = await fetch(`${app.url}/api/github/token`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://evil.example" },
      body: JSON.stringify({ token: TOKEN }),
    });
    expect(res.status).toBe(403);
    void a;
  });
});

describe("sessions", () => {
  const req = (cookie?: string) => ({ headers: cookie ? { cookie } : {}, socket: {} }) as never;
  const res = () => {
    const set: string[] = [];
    return {
      set,
      getHeader: () => set,
      setHeader: (_: string, v: string[]) => set.splice(0, set.length, ...v),
    } as never as { set: string[] };
  };
  const idOf = (r: { set: string[] }) => r.set[0]!.split(";")[0]!.split("=")[1]!;

  it("keeps a visitor's session, and starts one for anyone new", () => {
    const sessions = createSessions({ start: () => ({}), end: () => {}, max: 5, idleMs: 1000 });
    const first = res();
    const one = sessions.of(req(), first as never);
    expect(first.set[0]).toMatch(/HttpOnly; SameSite=Lax/);
    expect(sessions.of(req(`forma_session=${idOf(first)}`), res() as never)).toBe(one);
    expect(sessions.of(req("forma_session=made-up"), res() as never)).not.toBe(one);
  });

  it("ends the session away longest when full, and any left idle", async () => {
    let t = 0;
    const end = vi.fn();
    const sessions = createSessions({ start: () => ({}), end, max: 2, idleMs: 100, now: () => t });
    const r1 = res();
    sessions.of(req(), r1 as never);
    t = 50;
    sessions.of(req(), res() as never);
    sessions.of(req(`forma_session=${idOf(r1)}`), res() as never);
    sessions.of(req(), res() as never);
    expect(end).toHaveBeenCalledTimes(1);
    expect(sessions.size()).toBe(2);
    t = 500;
    await sessions.sweep();
    expect(sessions.size()).toBe(0);
  });
});

describe("gitEnv", () => {
  it("sends a token to github.com through git's environment only", () => {
    const env = gitEnv("tok");
    expect(env.GIT_TERMINAL_PROMPT).toBe("0");
    expect(env.GIT_CONFIG_KEY_0).toBe("http.https://github.com/.extraheader");
    expect(env.GIT_CONFIG_VALUE_0).toBe(
      `Authorization: Basic ${Buffer.from("x-access-token:tok").toString("base64")}`,
    );
    expect(gitEnv().GIT_CONFIG_COUNT).toBeUndefined();
  });
});

describe("why a repo couldn't be read", () => {
  const signIn = (over: Partial<GithubSignIn>): GithubSignIn => ({ ...signedOut(), ...over });
  const link = "https://github.com/shlokrj/snowglobe";

  it("asks someone signed out to sign in for a private repo", () => {
    expect(cantRead(link, signedOut(), true)).toMatch(
      /couldn’t find a public repo called shlokrj\/snowglobe\. If it’s private, sign in/,
    );
  });

  it("tells someone signed in whose list has it to sign in again", () => {
    const auth = signIn({
      token: "t",
      login: "shlokrj",
      via: "app",
      repos: {
        at: 0,
        list: [
          {
            name: "shlokrj/snowglobe",
            private: true,
            description: null,
            pushedAt: null,
            url: link,
          },
        ],
      },
    });
    expect(cantRead(link, auth, true)).toMatch(
      /though it lists it\. Sign out .* and sign in again/,
    );
  });

  it("points an app sign-in at choosing the repo, and a token at its access", () => {
    expect(cantRead(link, signIn({ token: "t", login: "s", via: "app" }), true)).toMatch(
      /Choose repositories/,
    );
    expect(cantRead(link, signIn({ token: "t", login: "s", via: "token" }), true)).toMatch(
      /Your token can’t read shlokrj\/snowglobe/,
    );
  });

  it("on someone's own computer, points at git there", () => {
    expect(cantRead(link, signedOut(), false)).toMatch(/git on this computer/);
  });
});
