#!/usr/bin/env node
/**
 * Spike 049's measurements in headless Chromium: `node specs/049-dom-command-cards/spike/measure.mjs`.
 *
 * Serves `ui/spike049.html` from Vite, drives it over the DevTools protocol (the client and
 * the Chromium lookup are `scripts/screens.mjs`'s), and prints one JSON document of numbers,
 * which `spike.md` quotes. Chromium is not WKWebView: every paint and composite number here is
 * Chromium's, and a frame interval in a headless browser is paced by the headless compositor.
 */
import { execSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer as freePort } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const OUT = process.argv[2];

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = join(homedir(), "Library/Caches/ms-playwright");
  for (const [prefix, rel] of [
    ["chromium-", "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium"],
    ["chromium_headless_shell-", "chrome-headless-shell-mac-arm64/chrome-headless-shell"],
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
    ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run",
      "--enable-unsafe-swiftshader", "about:blank"],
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
    } else for (const l of listeners) l(msg);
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

const b64 = (buf) => Buffer.from(buf).toString("base64");
const sh = (cmd) => execSync(cmd, { cwd: ROOT, maxBuffer: 1 << 26 });
// Real styled output, as a Block would store it: the first 60 lines of each, with CRLF as a PTY
// delivers it.
const crlf = (buf) => Buffer.from(buf.toString("latin1").split("\n").slice(0, 60).join("\r\n") + "\r\n", "latin1");
const SOURCES = [
  crlf(sh("CLICOLOR_FORCE=1 ls -G /usr/bin")),
  crlf(sh("git diff --color HEAD~8 HEAD -- docs/PERFORMANCE.md ui/src/components/TerminalPane.tsx")),
].map(b64);
const SESSION = b64(readFileSync(join(ROOT, "ui/src/terminal/fixtures/zsh-session.bin")));

async function page(client, base, renderer) {
  const { targetId } = await client.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await client.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params) => client.send(method, params, sessionId);
  const errors = [];
  const trace = [];
  client.on((msg) => {
    if (msg.method === "Tracing.dataCollected") trace.push(...msg.params.value);
    if (msg.sessionId !== sessionId) return;
    if (msg.method === "Runtime.exceptionThrown") errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") errors.push(msg.params.args.map((a) => a.value ?? a.description).join(" "));
  });
  await send("Runtime.enable");
  await send("Performance.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 800, height: 600, deviceScaleFactor: 2, mobile: false });
  await send("Page.navigate", { url: `${base}/spike049.html?renderer=${renderer}` });
  const deadline = Date.now() + 60_000;
  for (;;) {
    const { result } = await send("Runtime.evaluate", { expression: "window.spikeReady ?? false", returnByValue: true });
    if (result.value) break;
    if (Date.now() > deadline) throw new Error(`harness never loaded: ${errors.join("\n")}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  const call = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(`${expression.slice(0, 60)}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
    return result.value;
  };
  const metrics = async () => {
    await send("HeapProfiler.collectGarbage");
    const { metrics } = await send("Performance.getMetrics");
    const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
    return { jsHeapMB: +(m.JSHeapUsedSize / 2 ** 20).toFixed(1), nodes: m.Nodes };
  };
  /** Main-thread rendering work, from the timeline trace, summed over one call. */
  const traced = async (expression) => {
    trace.length = 0;
    await client.send("Tracing.start", { categories: "devtools.timeline,disabled-by-default-devtools.timeline", transferMode: "ReportEvents" });
    const value = await call(expression);
    const done = new Promise((resolve) => client.on((msg) => msg.method === "Tracing.tracingComplete" && resolve()));
    await client.send("Tracing.end");
    await done;
    const sums = {};
    for (const e of trace) {
      if (e.ph !== "X" || !["UpdateLayoutTree", "Layout", "PrePaint", "Paint", "Layerize", "Commit", "RasterTask", "FunctionCall", "FireAnimationFrame"].includes(e.name)) continue;
      sums[e.name] = (sums[e.name] ?? 0) + e.dur / 1000;
    }
    for (const k of Object.keys(sums)) sums[k] = +sums[k].toFixed(1);
    return { value, traceMs: sums };
  };
  return { call, metrics, traced, errors, close: () => client.send("Target.closeTarget", { targetId }) };
}

const vitePort = await port();
const vite = await createServer({
  configFile: join(ROOT, "vite.config.ts"),
  server: { port: vitePort, strictPort: true, host: "127.0.0.1", hmr: false },
  logLevel: "error",
});
await vite.listen();
const profile = mkdtempSync(join(tmpdir(), "tervin-spike049-"));
const { child, ws } = await launchChrome(findChrome(), profile);
const client = await cdp(ws);
const base = `http://127.0.0.1:${vitePort}`;
const results = { chromium: (await client.send("Browser.getVersion")).product, sources: SOURCES.length };
try {
  for (const renderer of ["dom", "webgl"]) {
    const p = await page(client, base, renderer);
    const r = (results[renderer] = {});
    r.session = await p.call(`spike.session(${JSON.stringify(SESSION)})`);
    r.selectionAcross = await p.call("spike.selectAcross(0, 1)");
    r.selectionWrapped = await p.call("spike.selectAcross(6, 6)");
    r.afterResize = await p.call("spike.resize(60, 20)");
    r.replay = await p.call(`spike.replay(10000, ${JSON.stringify(SESSION)})`);
    r.parseCost = await p.call(`spike.parseCost(500, ${JSON.stringify(SOURCES)})`);
    // `SPIKE_QUICK=1` stops before the populations, which take minutes.
    if (process.env.SPIKE_QUICK) {
      await p.close();
      continue;
    }
    r.baseline = { typing: await p.call("spike.typing(60)"), ...(await p.metrics()) };
    r.build = [];
    for (const [n, folded] of [[50, true], [500, true], [2000, true], [50, false], [500, false]]) {
      for (const cv of [false, true]) {
        const build = await p.call(`spike.build(${n}, ${JSON.stringify(SOURCES)}, ${folded}, ${cv})`);
        const scroll = await p.traced("spike.scroll(300)");
        const typing = await p.call("spike.typing(60)");
        r.build.push({ n, folded, cv, build, scroll, typing, ...(await p.metrics()) });
        process.stderr.write(`${renderer} n=${n} folded=${folded} cv=${cv} done\n`);
      }
    }
    r.pageErrors = p.errors.slice(0, 10);
    await p.close();
  }
} finally {
  client.close();
  child.kill();
  await vite.close();
  rmSync(profile, { recursive: true, force: true });
}
const json = JSON.stringify(results, null, 2);
if (OUT) writeFileSync(OUT, json);
console.log(json);
process.exit(0);
