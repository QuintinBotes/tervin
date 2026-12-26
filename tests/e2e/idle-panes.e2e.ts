/**
 * What an unseen pane costs in memory, and what releasing its terminal gives back (#927).
 *
 * A measurement: it asserts that the panes hold what the cell asked for and nothing about the
 * figures. `docs/PERFORMANCE.md`, "Memory held by panes nobody is looking at", has the readings.
 *
 * The release is a prototype and is not in the product, so it has to be put in first and taken
 * out after:
 *
 *   git apply tests/e2e/fixtures/idle-panes-probe.patch && pnpm e2e:build
 *   TERVIN_E2E_IDLE_PANES=5:full pnpm exec wdio run tests/e2e/wdio.conf.ts --spec tests/e2e/idle-panes.e2e.ts \
 *     --mochaOpts.timeout 1800000
 *   git apply -R tests/e2e/fixtures/idle-panes-probe.patch
 *
 * One cell a run, `<panes>:<fill>`, because WebKit keeps memory it once needed and a second cell
 * in the same process would start from the first one's peak. `<fill>` is `empty`, `full` (a
 * program still running over a full scrollback) or `finished` (the same output, command ended).
 * Each run appends one line to `artifacts/e2e/idle-panes.jsonl`.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Key } from "webdriverio";
import { appPid, appWebkitPids, artifactDir } from "./app";
import { ipc, waitForWorkspace } from "./ipc";
import { openTerminalSurface, paneIds, runInNamedPane } from "./pane";
import { residentProcesses } from "./renderer-comparison";

const [count, fill] = (process.env.TERVIN_E2E_IDLE_PANES ?? "").split(":");
const PANES = Number(count);

/** The default `appearance.scrollback`, and enough rows over it that the oldest are trimmed. */
const SCROLLBACK = 10_000;
const ROWS = 11_000;

interface PaneInfo {
  id: string;
  renderer: string;
  cols: number;
  rows: number;
  grid: number;
  cards: number;
  cardRows: number;
}
interface Probe {
  info(): PaneInfo[];
  dropRenderer(ids: string[]): void;
  save(ids: string[]): Promise<number>;
  sleep(ids: string[]): void;
}

const info = () =>
  browser.execute(() => (window as unknown as { __tervinIdle: Probe }).__tervinIdle.info());

/** Recorded with each reading, because a locked screen is a window nobody is drawing for. */
const screenIsLocked = () =>
  execFileSync("/usr/sbin/ioreg", ["-n", "Root", "-d1", "-a"], { encoding: "utf8" }).includes("ScreenIsLocked");

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The window's four processes by role. Taken once, at the start: a WebKit process seen later is
 * another application's, and so would a fifth one be now, which is why it is a throw.
 */
let pids: Record<string, number> = {};
function findProcesses(): void {
  const found = residentProcesses([appPid()!, ...appWebkitPids()]);
  pids = Object.fromEntries(found.map((s) => [s.command.split(".").at(-1)!, s.pid]));
  if (found.length !== 4 || Object.keys(pids).length !== 4) {
    throw new Error(`expected the host and three WebKit processes, found ${found.map((s) => s.command).join(", ")}`);
  }
}

/**
 * One process's physical footprint, and what its largest dirty regions are, in bytes.
 *
 * `footprint` and not the `vmmap` reading `physFootprintKib` takes: over 1 GiB that one is printed
 * to a tenth of a GiB, which is more than some of the differences here.
 */
function footprintOf(pid: number): { total: number; regions: Record<string, number> } {
  const raw = execFileSync("/usr/bin/footprint", ["-f", "bytes", "-p", String(pid)], { encoding: "utf8" });
  const total = /Footprint: (\d+) B/.exec(raw);
  if (!total) throw new Error(`footprint did not name a total for ${pid}: ${raw.slice(0, 200)}`);
  const regions: Record<string, number> = {};
  for (const row of raw.matchAll(/^\s*(\d+) B\s+\d+ B\s+\d+ B\s+\d+\s+(.+)$/gm)) {
    if (Number(row[1]) >= 1024 * 1024 && row[2] !== "TOTAL") regions[row[2]!.trim()] = Number(row[1]);
  }
  return { total: Number(total[1]), regions };
}

/** The host's own children, which are the panes' shells. */
const shells = () =>
  execFileSync("/usr/bin/pgrep", ["-P", String(pids.tervin), "zsh"], { encoding: "utf8" }).trim().split("\n").sort();

/**
 * Objects the page holds from the start and lets go of a few at a time: a full collection is
 * the only thing that takes one that old, so its `WeakRef` going empty is a collection seen.
 */
const plantCanaries = () =>
  browser.execute(() => {
    const w = window as unknown as { __canaries: object[][] };
    w.__canaries = [0, 1, 2, 3].map(() => Array.from({ length: 50 }, (_, n) => ({ n })));
  });

/**
 * Have the page collect all its garbage, and fail unless a canary shows that it did.
 *
 * An idle web view was seen to keep more than a gigabyte of garbage through a minute of doing
 * nothing. Without this a reading is of when WebKit last collected rather than of what the panes
 * hold. A page is offered no call for it, so the patch asks WebKit from the host.
 */
async function collect(): Promise<void> {
  await browser.execute(() => {
    const w = window as unknown as { __canaries: object[][]; __watched: WeakRef<object>[] };
    w.__watched = w.__canaries.pop()!.map((o) => new WeakRef(o));
  });
  await browser.waitUntil(
    async () => {
      await ipc("idle_probe_collect");
      // Most of them, since a stale stack slot can keep one or two alive.
      return await browser.execute(
        () =>
          (window as unknown as { __watched: WeakRef<object>[] }).__watched.filter((c) => c.deref() === undefined)
            .length > 25,
      );
    },
    { timeout: 60_000, interval: 2_000, timeoutMsg: "no full collection was seen" },
  );
}

/**
 * The first reading within 2% of the two before it, ten seconds apart, or the one at three
 * minutes. WebKit collects garbage and returns pages on its own timers, so a reading taken
 * straight after a change is of the change's garbage.
 */
async function settled(phase: string) {
  const totals: number[] = [];
  for (;;) {
    await pause(10_000);
    const now = Object.fromEntries(Object.entries(pids).map(([role, pid]) => [role, footprintOf(pid)]));
    const total = Object.values(now).reduce((sum, p) => sum + p.total, 0);
    totals.push(total);
    const last = totals.slice(-3);
    const steady = last.length === 3 && Math.max(...last) - Math.min(...last) < total * 0.02;
    if (steady || totals.length >= 18) {
      console.log(`[idle-panes] ${phase}: ${Math.round(total / 1024 / 1024)} MiB, steady ${steady}`);
      return { phase, steady, readings: totals.length, total, processes: now, locked: screenIsLocked() };
    }
  }
}

(PANES > 0 ? describe : describe.skip)("Memory held by panes nobody is looking at", () => {
  it("records_what_unseen_panes_cost_and_what_a_release_gives_back", async () => {
    expect(["empty", "full", "finished"]).toContain(fill);
    await waitForWorkspace();
    await openTerminalSurface();
    findProcesses();
    await plantCanaries();

    for (let n = 1; n <= PANES; n++) {
      if (n > 1) {
        await browser.keys([Key.Command, "t"]);
        await browser.waitUntil(async () => (await paneIds()).length === n, {
          timeout: 30_000,
          timeoutMsg: `⌘T did not open pane ${n}`,
        });
      }
      const pane = (await paneIds()).at(-1)!;
      // The prompt: a command typed before the shell is up can miss its Block.
      await browser.waitUntil(async () => (await info()).some((p) => p.id === pane), { timeout: 30_000 });
      await pause(3_000);
      if (fill === "empty") continue;
      const output = `seq -f 'row %06g  src/lib/session.ts: warning: a value is assigned and never read' 1 ${ROWS}`;
      await runInNamedPane(pane, fill === "full" ? `${output}; sleep 86400` : output);
      await browser.waitUntil(
        async () => {
          const p = (await info()).find((q) => q.id === pane)!;
          return fill === "full" ? p.grid >= SCROLLBACK + p.rows : p.cards > 0 && p.grid < SCROLLBACK;
        },
        { timeout: 60_000, timeoutMsg: `pane ${pane} never held what "${fill}" means` },
      );
    }

    const before = await info();
    expect(before.length).toBe(PANES);
    // Every pane but the one in front, which is the last one opened.
    const unseen = (await paneIds()).slice(0, -1);
    const canvases = () => browser.execute(() => document.querySelectorAll("[data-pane] canvas").length);

    const running = shells();
    expect(running.length).toBeGreaterThanOrEqual(PANES);

    // As found, before anything here asks the page to collect.
    const phases = [await settled("as found")];
    await collect();
    phases.push(await settled("today"));
    // Again with nothing released, so that what one more collection and a few minutes give back by
    // themselves is not counted as a saving.
    await collect();
    phases.push(await settled("today, again"));
    let savedChars = 0;
    const drawing = [await canvases()];
    if (unseen.length > 0) {
      await browser.execute((ids: string[]) => {
        (window as unknown as { __tervinIdle: Probe }).__tervinIdle.dropRenderer(ids);
      }, unseen);
      await collect();
      phases.push(await settled("drawing released"));
      drawing.push(await canvases());

      // One at a time, as panes that go idle at different moments would go. All of them in one turn
      // left more garbage behind than the terminals had held.
      for (const pane of unseen) {
        const chars = await browser.executeAsync((id: string, done: (n: number) => void) => {
          void (window as unknown as { __tervinIdle: Probe }).__tervinIdle.save([id]).then(done, () => done(-1));
        }, pane);
        expect(chars).toBeGreaterThan(0);
        savedChars += chars;
        await browser.execute((id: string) => {
          (window as unknown as { __tervinIdle: Probe }).__tervinIdle.sleep([id]);
        }, pane);
        await pause(1_000);
      }
      phases.push(await settled("terminal released, as found"));
      await collect();
      phases.push(await settled("terminal released"));
      drawing.push(await canvases());
      expect((await info()).length).toBe(1);
      // A release that ended the shells would be measuring closed panes.
      expect(shells()).toEqual(running);
    }

    fs.appendFileSync(
      path.join(artifactDir, "idle-panes.jsonl"),
      JSON.stringify({
        at: new Date().toISOString(),
        panes: PANES,
        fill,
        load: os.loadavg()[0],
        visibility: await browser.execute(() => document.visibilityState),
        renderers: before.map((p) => p.renderer),
        first: before[0],
        canvases: drawing,
        // A drawing's cost follows the pane's size on this display, so the size is part of the reading.
        canvasPixels: await browser.execute(() =>
          Array.from(document.querySelectorAll<HTMLCanvasElement>("[data-pane] canvas"), (c) => [c.width, c.height]),
        ),
        savedChars,
        phases,
      }) + "\n",
    );
  });
});
