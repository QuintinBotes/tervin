/**
 * Bringing the application back up, and what happens when it does not come.
 *
 * `persistence.e2e.ts` cannot claim anything about surviving a restart without
 * performing one, so the restart is load-bearing for the desktop lane — and it was
 * the one part of it with no test. It went red one run in three: a second process
 * raced the dying one for the WebDriver port, and `startApp` polled a URL for a
 * minute and then reported a timeout with no cause, so the same diagnosis had to be
 * done by hand from three log files each time.
 *
 * The claims below are about the three ways a start fails and the one way it
 * succeeds. Real subprocesses and a real socket throughout: a mocked `spawn` would
 * pass while the thing that actually races — the kernel handing a port over — was
 * exactly what went wrong.
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startAppOnce } from "./app";

/** Where this file's throwaway launchers and pid files live. */
let scratch: string;

/** Cleanups for whatever a claim left running, run whether or not it asserted. */
const opened: Array<() => void | Promise<void>> = [];

beforeAll(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "tervin-restart-"));
  // `startAppOnce` builds the app's environment from the run's profile and refuses to
  // guess at one. A directory of this file's own keeps that honest without any part of
  // the suite writing into a developer's real home.
  process.env.TERVIN_E2E_HOME ??= scratch;
});

afterEach(async () => {
  while (opened.length) await opened.pop()?.();
});

// So runs do not pile up in `$TMPDIR` (#400).
afterAll(() => {
  fs.rmSync(scratch, { recursive: true, force: true });
});

/** A port nothing is using, from the kernel rather than from a guess. */
async function freePort(): Promise<number> {
  const probe = net.createServer();
  const port = await new Promise<number>((resolve) => {
    probe.listen({ host: "127.0.0.1", port: 0 }, () => {
      resolve((probe.address() as net.AddressInfo).port);
    });
  });
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/**
 * An executable launcher that runs `source` under this Node, in the shape of the
 * generated one: it records its own process id first, so a test can stop whatever it
 * started. `source` must not contain a single quote — the script embeds it in one.
 */
function launcher(name: string, source: string): string {
  const script = path.join(scratch, `${name}.sh`);
  const pidFile = path.join(scratch, `${name}.pid`);
  const body = `require("fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); ${source}`;
  fs.writeFileSync(script, `#!/bin/bash\nexec '${process.execPath}' -e '${body}'\n`);
  fs.chmodSync(script, 0o755);
  opened.push(() => {
    try {
      process.kill(Number(fs.readFileSync(pidFile, "utf8").trim()), "SIGKILL");
    } catch {
      // Already gone, or never started: both are the state this wanted.
    }
  });
  return script;
}

describe("restarting the application", () => {
  it("reports a process that died rather than waiting out the whole timeout", async () => {
    const port = await freePort();
    const started = Date.now();

    const failure = await startAppOnce(port, {
      launcher: launcher("dies", `process.exit(3)`),
      timeoutMs: 30_000,
    });

    // The cause, not "timed out": whoever reads this knows the app never opened, and
    // does not spend the next run looking for a port conflict that never existed.
    expect(failure).toContain("exited with status 3");
    // And it says so at once. Sitting out the deadline for a process that is already
    // gone is how one broken start became a three-minute mocha failure.
    expect(Date.now() - started).toBeLessThan(20_000);
  });

  it("names the port when something else is still holding it", async () => {
    const port = await freePort();
    const squatter = net.createServer();
    await new Promise((resolve) => squatter.listen({ host: "127.0.0.1", port }, () => resolve(null)));
    opened.push(() => new Promise<void>((resolve) => squatter.close(() => resolve())));

    // The app is never spawned in this case. A second window that came up and found
    // the port taken is worse than no window: its WebDriver server gives up silently,
    // and every later command fails as though the assertion were wrong.
    const failure = await startAppOnce(port, {
      launcher: launcher("never-runs", `setInterval(() => {}, 1000)`),
      portWaitMs: 1_000,
      timeoutMs: 5_000,
    });

    expect(failure).toContain(`port ${port} was still bound`);
    expect(fs.existsSync(path.join(scratch, "never-runs.pid"))).toBe(false);
  });

  it("says the plugin never initialised when the process is up but silent", async () => {
    const port = await freePort();

    const failure = await startAppOnce(port, {
      launcher: launcher("silent", `setInterval(() => {}, 1000)`),
      timeoutMs: 2_000,
    });

    // The third distinct failure, and the one the flake actually produced: a process
    // that is alive and has bound nothing.
    expect(failure).toContain("still starting");
    expect(failure).toContain("WebDriver plugin had not initialised");
  });

  it("returns success as soon as the port answers, and not on a fixed wait", async () => {
    const port = await freePort();
    // A WebDriver server is an HTTP server answering /status. Standing a real one up is
    // the only way to show readiness is decided by the socket rather than by a sleep.
    const server = `
      const http = require("http");
      http.createServer((req, res) => {
        res.writeHead(req.url === "/status" ? 200 : 404).end("{}");
      }).listen(${port}, "127.0.0.1");
    `.replace(/\s+/g, " ");
    const started = Date.now();

    const failure = await startAppOnce(port, {
      launcher: launcher("serves", server),
      timeoutMs: 30_000,
    });

    expect(failure).toBeNull();
    expect(Date.now() - started).toBeLessThan(20_000);
  });
});
