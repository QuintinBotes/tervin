#!/usr/bin/env node
/**
 * `pnpm screens`: photograph each redesigned screen so it can be put beside the design.
 *
 * Starts Vite on a free port, opens `ui/screens.html?s=<Name>` in Playwright's cached
 * headless Chromium, and writes `specs/048-redesign-shadcn/screens-now/<Name>.png` at the
 * size the design's own PNG was taken at. The browser is driven over the DevTools
 * protocol with Node's built-in WebSocket, so nothing is fetched and nothing is installed.
 *
 * What it photographs is the real `App` with the backend answered by fixtures
 * (`ui/src/screens.tsx`), not the Tauri window: WKWebView, the macOS title bar and the
 * real shell are absent. See the header of `ui/src/screens.tsx` for the rest.
 *
 *   pnpm screens                 every scenario
 *   pnpm screens Main Board      only these
 *   CHROME=/path/to/chrome pnpm screens
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer as freePort } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT = join(ROOT, "specs/048-redesign-shadcn/screens-now");

// Width and height in CSS pixels at device scale 2, read off each design PNG
// (`sips -g pixelWidth -g pixelHeight`) and halved, so the two images line up.
// Settings is a full-page capture in the design, so its height is the page's own.
const SCENARIOS = {
  Main: [1280, 800],
  TerminalSplit: [1280, 800],
  Approval: [1280, 800],
  ApprovalLight: [1280, 800],
  Board: [1280, 800],
  Agents: [1280, 900],
  Review: [1280, 800],
  Settings: [1280, 800, { fullPage: true }],
  Palette: [1280, 800],
  Narrow: [900, 760],
  Wide: [1600, 900],
  // No design PNG: spec 049's nested agent commands, which the design draws only inside a
  // running card.
  Nested: [1280, 800],
};

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = join(homedir(), "Library/Caches/ms-playwright");
  // The headless shell first: it is the build Playwright itself screenshots with.
  for (const [prefix, rel] of [
    ["chromium_headless_shell-", "chrome-headless-shell-mac-arm64/chrome-headless-shell"],
    ["chromium_headless_shell-", "chrome-mac/headless_shell"],
    ["chromium-", "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium"],
    ["chromium-", "chrome-mac/Chromium.app/Contents/MacOS/Chromium"],
  ]) {
    const dirs = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith(prefix)) : [];
    for (const dir of dirs.sort().reverse()) {
      const path = join(cache, dir, rel);
      if (existsSync(path)) return path;
    }
  }
  throw new Error(`No Chromium under ${cache}. Set CHROME to a Chromium binary.`);
}

function port() {
  return new Promise((resolve, reject) => {
    const server = freePort();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function launchChrome(binary, profile) {
  const child = spawn(
    binary,
    [
      "--headless",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      // Fonts are the shipped @font-face files; no system font smoothing differences.
      "--font-render-hinting=none",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  return new Promise((resolve, reject) => {
    let err = "";
    child.stderr.on("data", (chunk) => {
      err += chunk;
      const found = /DevTools listening on (ws:\/\/\S+)/.exec(err);
      if (found) resolve({ child, ws: found[1] });
    });
    child.once("exit", (code) => reject(new Error(`Chromium exited ${code}:\n${err}`)));
  });
}

/** The smallest CDP client that works: one socket, flat sessions, promises by id. */
async function cdp(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let next = 0;
  const pending = new Map();
  const listeners = [];
  socket.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
      else p.resolve(msg.result);
    } else {
      for (const l of listeners) l(msg);
    }
  };
  return {
    send(method, params = {}, sessionId) {
      const id = ++next;
      socket.send(JSON.stringify({ id, method, params, sessionId }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject, method }));
    },
    on(fn) {
      listeners.push(fn);
    },
    close() {
      socket.close();
    },
  };
}

async function shoot(client, base, name, [width, height, opts = {}]) {
  const { targetId } = await client.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await client.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params) => client.send(method, params, sessionId);
  const errors = [];
  client.on((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === "Runtime.exceptionThrown") {
      errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      errors.push(msg.params.args.map((a) => a.value ?? a.description).join(" "));
    }
  });
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false });
  await send("Page.navigate", { url: `${base}/screens.html?s=${name}` });

  // The page sets `__screensReady` once its scenario has been staged and two frames
  // have painted; a ceiling rather than an expected duration, since Vite transforms on
  // first request and the first scenario pays for the whole module graph.
  const deadline = Date.now() + 60_000;
  let state;
  for (;;) {
    const { result } = await send("Runtime.evaluate", {
      expression: "window.__screensReady ?? null",
      returnByValue: true,
    });
    state = result.value;
    if (state || Date.now() > deadline) break;
    await new Promise((r) => setTimeout(r, 200));
  }

  let clip;
  if (opts.fullPage) {
    // The surface scrolls inside its own column, so the page's own height says nothing.
    // The scenario reports the content height of the scroller it found.
    const h = Math.max(height, state?.contentHeight ?? height);
    await send("Emulation.setDeviceMetricsOverride", { width, height: h, deviceScaleFactor: 2, mobile: false });
    await new Promise((r) => setTimeout(r, 500));
    clip = { x: 0, y: 0, width, height: h, scale: 1 };
  }
  const { data } = await send("Page.captureScreenshot", { format: "png", ...(clip ? { clip } : {}) });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, "base64"));
  await client.send("Target.closeTarget", { targetId });
  return { ready: Boolean(state), errors, notes: state?.notes ?? [] };
}

const wanted = process.argv.slice(2);
const names = wanted.length ? wanted : Object.keys(SCENARIOS);
for (const n of names) if (!SCENARIOS[n]) throw new Error(`Unknown scenario ${n}`);
mkdirSync(OUT, { recursive: true });

const vitePort = await port();
const vite = await createServer({
  configFile: join(ROOT, "vite.config.ts"),
  server: { port: vitePort, strictPort: true, host: "127.0.0.1", hmr: false },
  // Vite forwards the page's console to its own log; page errors are reported per scenario below.
  logLevel: "error",
});
await vite.listen();
const profile = mkdtempSync(join(tmpdir(), "tervin-screens-"));
const { child, ws } = await launchChrome(findChrome(), profile);
const client = await cdp(ws);
let failed = 0;
try {
  for (const name of names) {
    const result = await shoot(client, `http://127.0.0.1:${vitePort}`, name, SCENARIOS[name]);
    const mark = result.ready ? "ok  " : "TIMEOUT";
    if (!result.ready) failed++;
    console.log(`${mark} ${name}.png`);
    for (const note of result.notes) console.log(`       note: ${note}`);
    for (const e of result.errors.slice(0, 5)) console.log(`       page error: ${String(e).split("\n")[0]}`);
  }
} finally {
  client.close();
  child.kill();
  await vite.close();
  rmSync(profile, { recursive: true, force: true });
}
console.log(`wrote ${names.length - failed} of ${names.length} to ${OUT}`);
process.exit(failed ? 1 : 0);
