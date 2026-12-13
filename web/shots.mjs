/**
 * The pictures on the home page, taken from the app itself so they can be taken again when it
 * changes: `pnpm build && pnpm shots && pnpm build`. Shows the sample project the tests use, and a
 * made-up idea, each at the size of a window and of a phone, in light and in dark.
 * Needs Chrome; CHROME names it when it isn't in the usual place.
 */
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "web/src/shots");
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 4790;
const SIZES = [
  { suffix: "", width: 1200, height: 720, deviceScaleFactor: 1.5, mobile: false },
  { suffix: "-phone", width: 390, height: 480, deviceScaleFactor: 2, mobile: true },
];

const IDEA = {
  id: "shot",
  text: "A web app for birdwatchers. They upload a recording from a walk, an AI model names the birds in it, and it keeps a list of what they heard, where and when.",
  answers: [{ ask: "How long can a recording be?", answer: "5 minutes" }],
  choices: {},
  shapedFrom: "",
  form: {
    name: "Dawn Chorus",
    summary:
      "A web app that tells birdwatchers which birds are in the recordings they make on a walk.",
    by: null,
    features: [
      { name: "Upload a recording", what: "Add an audio file from a walk." },
      { name: "Name the birds", what: "See which birds were heard, and when." },
      { name: "Keep a list", what: "Every bird heard, with where and when." },
    ],
    parts: [
      { name: "Web app", what: "Where people upload and read their list.", uses: ["Server"] },
      { name: "Server", what: "Takes uploads.", uses: ["Job queue", "Database", "Recordings"] },
      { name: "Job queue", what: "Holds recordings.", uses: ["Bird model"] },
      { name: "Bird model", what: "Names the birds.", uses: ["Recordings"] },
      { name: "Recordings", what: "Keeps the audio files.", uses: [] },
      { name: "Database", what: "Keeps the lists.", uses: [] },
    ],
    questions: [
      {
        ask: "What happens when the model isn't sure of a bird?",
        why: "It decides whether the list can be trusted.",
        options: ["Ask the person", "Show its best guess", "Leave it out"],
      },
      {
        ask: "How long can a recording be?",
        why: "It sets what each one costs.",
        options: ["5 minutes", "An hour"],
      },
    ],
    files: [
      ["docs/spec.md", "spec", "The line between hearing a bird and listing it has to be exact."],
      ["docs/architecture.md", "architecture", "The parts and what uses what."],
      ["docs/roadmap.md", "roadmap", "The order to build in, one working step at a time."],
      ["AGENTS.md", "agent-instructions", "The rules every coding agent reads first."],
    ].map(([p, kind, why]) => ({ path: p, kind, why, covers: ["What it settles"], picked: true })),
  },
};

const SHOTS = [
  // Pages with a narrow column, taken in a narrower window so it starts near the edge.
  {
    id: "idea",
    hash: "#/idea?id=shot",
    wait: 1600,
    width: 820,
    run: `for (const q of [".site-back", ".idea-copybar"]) document.querySelector(q).style.display = "none"; document.querySelector(".idea-main .ws-head").style.visibility = "hidden"; const p = document.querySelector(".site"); p.scrollTo(0, document.querySelector(".idea-section-head").getBoundingClientRect().top + p.scrollTop - document.querySelector(".site-bar").offsetHeight - 40)`,
    after: 900,
  },
  {
    id: "prompt",
    width: 820,
    hash: "#/idea?id=shot&show=questions",
    wait: 1200,
    run: `document.querySelector(".site-back").style.display = "none"; [...document.querySelectorAll(".idea-chip")].find((b) => b.textContent === "Ask the person").click()`,
    after: 700,
  },
  { id: "architecture", hash: "#/architecture", wait: 2400 },
  { id: "timeline", hash: "#/timeline", wait: 1600 },
  { id: "checks", hash: "#/checks", wait: 1600 },
  {
    id: "ask",
    width: 960,
    hash: "#/ask?q=" + encodeURIComponent("What is affected if I change the API server?"),
    wait: 3500,
  },
];

const sleep = (ms) => new Promise((go) => setTimeout(go, ms));
const env = { ...process.env, FORMA_READ: "off" };
for (const key of Object.keys(env))
  if (/_API_KEY$|^FORMA_LLM|^FORMA_MODEL$/.test(key)) delete env[key];
// A copy with the project's own name, which is what the app calls it.
const temp = mkdtempSync(path.join(tmpdir(), "forma-shots-"));
const project = path.join(temp, "Taskflow");
cpSync(path.join(root, "test/fixtures/medium"), project, { recursive: true });
const server = spawn(
  process.execPath,
  [path.join(root, "dist/cli.js"), "serve", project, "--port", String(PORT), "--no-watch"],
  { env, stdio: "ignore" },
);
const profile = path.join(temp, "chrome");
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--remote-debugging-port=9377",
    `--user-data-dir=${profile}`,
    "--hide-scrollbars",
    "about:blank",
  ],
  { stdio: "ignore" },
);

try {
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    await sleep(250);
    const up = await fetch(`http://localhost:${PORT}/api/scan`).catch(() => null);
    const targets = await fetch("http://127.0.0.1:9377/json").catch(() => null);
    if (up?.ok && targets) page = (await targets.json()).find((t) => t.type === "page");
  }
  if (!page) throw new Error("The app or Chrome did not start.");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((go) => ws.addEventListener("open", go));
  let n = 0;
  const waiting = new Map();
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(m.data);
    waiting.get(d.id)?.(d.result);
  });
  const send = (method, params = {}) =>
    new Promise((go) => {
      waiting.set(++n, go);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const run = (expression) => send("Runtime.evaluate", { expression });

  await send("Page.enable");
  await send("Page.navigate", { url: `http://localhost:${PORT}/` });
  await sleep(1500);
  await run(`localStorage.setItem("forma.ideas", ${JSON.stringify(JSON.stringify([IDEA]))})`);
  mkdirSync(out, { recursive: true });
  for (const look of ["light", "dark"]) {
    await run(`localStorage.setItem("forma.look", "${look}")`);
    const tail = look === "dark" ? "-dark" : "";
    for (const { suffix, ...size } of SIZES) {
      for (const s of SHOTS) {
        const width = size.mobile ? size.width : (s.width ?? size.width);
        await send("Emulation.setDeviceMetricsOverride", { ...size, width });
        await run(`location.hash = ${JSON.stringify(s.hash)}; location.reload()`);
        await sleep(s.wait + 1000);
        if (s.run) {
          await run(`{ ${s.run} }`);
          await sleep(s.after);
        }
        const { data } = await send("Page.captureScreenshot", { format: "webp", quality: 82 });
        const bytes = Buffer.from(data, "base64");
        writeFileSync(path.join(out, `${s.id}${suffix}${tail}.webp`), bytes);
        console.log(`${s.id}${suffix}${tail}.webp  ${Math.round(bytes.length / 1024)} KB`);
      }
    }
  }
  ws.close();
} finally {
  chrome.kill();
  server.kill();
  await sleep(300);
  rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
