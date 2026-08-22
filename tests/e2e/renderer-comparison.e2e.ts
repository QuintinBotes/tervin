/**
 * Tervin's row in the renderer comparison `COMPETITIVE-SPEC.md` §3.7 asks for.
 *
 * §3.7 says "xterm.js in a WebView will not match Ghostty on latency or memory. Do not
 * pretend otherwise", and instructs Tervin to publish a measured comparison *including
 * the cases where Tervin loses*. `scripts/renderer-comparison.sh` measures every other
 * terminal on the machine. This measures Tervin, through a real window, a real pane and
 * a real pseudo-terminal, using the runner that script generates — so the two halves of
 * the published table are the same instrument pointed at different terminals.
 *
 * ## What is being claimed, and what is not
 *
 * The runner is `bash` timing its own `cat` with `%R`. That means these scenarios claim
 * how long the **writer** took, which is how long Tervin took to *drain* the
 * pseudo-terminal — not how long it took to draw. Tervin's pump reads into an unbounded
 * `std::sync::mpsc` channel and hands batches to the webview, so `cat` can return with
 * xterm.js still parsing; the same is true of every emulator in the table, to a
 * different degree. The published section leads with that caveat and this file will not
 * assert anything it does not measure. Input-to-paint is not measured here or anywhere,
 * and `docs/PERFORMANCE.md` says what measuring it would take.
 *
 * Memory *is* a fair fight, and it is the one Tervin loses: the figure below sums the
 * app process and every WebKit XPC service that appeared when the window opened, which
 * is four processes to a native terminal's one — and it is now also recorded *per
 * process, by name*, so which helper costs what is read off `ps` rather than inferred.
 *
 * ## Launches
 *
 * One run of this spec measures one launch and **appends** it to `tervin.json`, so five
 * runs are five launches collected. `TERVIN_E2E_LAUNCHES=5` measures five in one run
 * instead, restarting the application between them — with one difference worth knowing:
 * launches after the first restore the session the previous one saved, where five
 * separate runs each start from a fresh profile. The corpus pane is closed before every
 * restart, so what a restored launch carries over is one idle pane, not the corpus.
 * `pnpm exec tsx tests/e2e/renderer-comparison.ts --aggregate` takes the medians.
 */
import fs from "node:fs";
import { Key } from "webdriverio";
import { appPid, appWebkitPids, relaunchApp } from "./app";
import { waitForWorkspace } from "./ipc";
import {
  openScratchPane,
  openTerminalSurface,
  paneIds,
  typeInNamedPane,
  waitForBlock,
} from "./pane";
import {
  CORPUS_BYTES,
  mibPerSecond,
  median,
  residentProcesses,
  residentTotalKib,
  roundsFrom,
  runnerFiles,
  writeRunner,
  appendTervinLaunch,
} from "./renderer-comparison";

/**
 * Five rounds of 16 MB, plus the runner's own idle and loaded holds, plus whatever
 * xterm.js is still doing when the last `cat` returns. Six minutes is well past what
 * this has ever taken and short enough that a wedged renderer fails the run rather than
 * hanging it.
 */
const RUNNER_TIMEOUT_MS = 360_000;

/** Poll interval while waiting on the runner's marker files. */
const POLL_MS = 500;

/**
 * How many launches this run measures. One by default, because the full e2e suite runs
 * this spec on the way to everything else and a five-launch measurement is something a
 * person asks for. Read from the harness's own environment — `launchEnv` strips
 * `TERVIN_E2E_*` from the *app's* environment, not from this worker's.
 */
const LAUNCHES = Math.max(1, Number(process.env.TERVIN_E2E_LAUNCHES ?? "1") || 1);

/**
 * Pin the renderer, and answer with what the window will draw with.
 *
 * Left alone, the pane picks whatever rung of the `webgl → canvas → dom` ladder the
 * last run left behind — and this run found `dom`, because a previous run of the suite
 * was killed while a marker was set and a killed run is indistinguishable from a GPU
 * crash by design. A throughput figure taken on the DOM renderer would be published as
 * Tervin's and be nobody's: `webgl` is the default a user gets. So it is pinned, and the
 * pin and any fallback recorded beside the number are what the reader is owed.
 */
async function pinRenderer(mode: "webgl" | "canvas" | "dom"): Promise<void> {
  await browser.execute((value: string) => {
    localStorage.setItem("tervin.renderer.force", value);
    localStorage.removeItem("tervin.renderer.fellBack");
    localStorage.removeItem("tervin.renderer.fellBackFrom");
    localStorage.removeItem("tervin.renderer.attempt");
  }, mode);
}

/**
 * Take the pin back off, and it has to be taken off by hand.
 *
 * `TERVIN_E2E_HOME` relocates everything Tervin persists and relocates none of this:
 * WKWebView keeps a page's localStorage under the *real* home, at
 * `~/Library/WebKit/tervin/WebsiteData/...`, so a pin written here outlives the throwaway
 * profile, the run, and every run after it. What that cost was a permanent second row in
 * the notice rail — "Renderer pinned to webgl in settings." — which `appearance.e2e.ts`
 * and `visual.e2e.ts` correctly refuse to photograph a window with. `wdio.conf.ts` clears
 * the same keys once per session for the pins already on the machine; this is the half
 * that stops this spec writing a new one.
 */
async function unpinRenderer(): Promise<void> {
  await browser.execute(() => {
    localStorage.removeItem("tervin.renderer.force");
    localStorage.removeItem("tervin.renderer.fellBack");
    localStorage.removeItem("tervin.renderer.fellBackFrom");
    localStorage.removeItem("tervin.renderer.attempt");
  });
}

/** What the renderer records say after the measurement: the pin, and any step down. */
async function rendererRecord(): Promise<{ pinned: string | null; fellBack: string | null }> {
  return await browser.execute(() => ({
    pinned: localStorage.getItem("tervin.renderer.force"),
    fellBack: localStorage.getItem("tervin.renderer.fellBack"),
  }));
}

async function waitForFile(file: string, timeoutMs: number, what: string): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!fs.existsSync(file)) {
    if (Date.now() > deadline) {
      throw new Error(`${what}: ${file} was never written`);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/**
 * Measure one launch of the window against the corpus, and append what it cost.
 *
 * `launch` names the runner, and through it the command line, uniquely within this
 * profile — `waitForBlock` matches on the whole command, and a second launch typing
 * the exact line the first did would be answered with the first launch's Block.
 */
async function measureOneLaunch(launch: number): Promise<void> {
  const pid = appPid();
  expect(pid).not.toBeNull();

  const runner = writeRunner(`tervin-${launch}`);
  const files = runnerFiles(runner);
  expect(fs.existsSync(runner)).toBe(true);

  // A pane of its own, named rather than "the last one". Anything an earlier scenario
  // left running in a shared pane would be output this measurement could not tell from
  // the corpus, and sixteen megabytes typed into the pane a later spec asserts about
  // would take that spec with it.
  const pane = await openScratchPane();
  const command = `bash ${runner}`;
  await typeInNamedPane(pane, `${command}\n`);

  // The runner's idle hold is what this window is sampled in: it has drawn a prompt
  // and nothing else. Sampled before the first round rather than at `before()`,
  // because a WebKit helper that has not started yet is not an empty measurement, it
  // is a missing one.
  await waitForFile(files.ready, 60_000, "the runner never started in the pane");
  const idleProcesses = residentProcesses([pid!, ...appWebkitPids()]);
  const idle = residentTotalKib(idleProcesses);

  await waitForFile(files.done, RUNNER_TIMEOUT_MS, "the runner never finished its rounds");

  // Sampled while the runner still holds the window open, so the scrollback is as
  // full as `appearance.scrollback` — ten thousand rows — allows it to be.
  const loadedProcesses = residentProcesses([pid!, ...appWebkitPids()]);
  const loaded = residentTotalKib(loadedProcesses);

  const rounds = roundsFrom(fs.readFileSync(files.elapsed, "utf8"));
  expect(rounds.length).toBe(5);

  const seconds = median(rounds);
  const throughput = mibPerSecond(seconds);

  // The Block the pane recorded for the same command, timed independently by the
  // Block engine off the shell's `133;C` and `133;D` marks. It is a cross-check on
  // the runner rather than the published figure: it spans the whole runner, holds
  // included, so it can only ever be the larger of the two.
  const block = await waitForBlock(command, 60_000);
  const blockDuration = block.duration_ms ?? null;
  const shellTotalMs = rounds.reduce((a, b) => a + b, 0) * 1000;
  if (blockDuration !== null) {
    expect(blockDuration).toBeGreaterThan(shellTotalMs);
  }

  const renderer = await rendererRecord();

  appendTervinLaunch({
    measured_at: new Date().toISOString(),
    machine: `${process.platform} ${process.arch}`,
    renderer_pinned: renderer.pinned,
    renderer_fell_back_to: renderer.fellBack,
    binary: process.env.TERVIN_E2E_BINARY ?? "target/debug/tervin",
    profile: (process.env.TERVIN_E2E_BINARY ?? "").includes("/release/") ? "release" : "debug",
    corpus_bytes: CORPUS_BYTES,
    rounds,
    median_seconds: seconds,
    mib_per_second: Number(throughput.toFixed(1)),
    block_duration_ms: blockDuration,
    idle_rss_kib: idle.kib,
    loaded_rss_kib: loaded.kib,
    processes: loaded.counted,
    idle_processes: idleProcesses,
    loaded_processes: loadedProcesses,
  });

  // Deliberately weak bounds. This scenario exists to *produce* a number a person
  // reads, and a threshold on somebody else's laptop is the check `PERFORMANCE.md`
  // already refuses to put in CI. What is asserted is that the number describes work
  // that happened: five rounds, each of them real, and a window that grew while it
  // took sixteen megabytes five times over — attributed to processes `ps` could name.
  expect(throughput).toBeGreaterThan(0);
  expect(Number.isFinite(throughput)).toBe(true);
  expect(loaded.counted).toBeGreaterThan(1);
  expect(loaded.kib).toBeGreaterThan(idle.kib);
  expect(loadedProcesses.length).toBe(loaded.counted);
  expect(idleProcesses.every((sample) => sample.command.length > 0)).toBe(true);

  // The pane goes back, and it is asserted gone. Eighty megabytes of scrollback left on
  // screen is what every spec after this one would be photographing, and the memory it
  // holds is what a later measurement would be reading.
  await browser.keys([Key.Command, "w"]);
  await browser.waitUntil(async () => !(await paneIds()).includes(pane), {
    timeout: 20_000,
    timeoutMsg: "⌘W did not close the pane this scenario opened",
  });
}

describe("Tervin against the terminals on the same machine", () => {
  before(async () => {
    await waitForWorkspace();
    await openTerminalSurface();
  });

  it("drains a large corpus at a rate the published comparison can quote", async function () {
    this.timeout((RUNNER_TIMEOUT_MS + 120_000) * LAUNCHES);

    for (let launch = 1; launch <= LAUNCHES; launch++) {
      if (launch > 1) {
        // The session save is debounced 1200ms behind a layout change and SIGTERM skips
        // the pagehide flush, so a restart on the heels of the ⌘W above would restore a
        // session saved *before* the close — the corpus pane, scrollback included, in
        // next launch's idle sample. Twice the debounce, so the save has both fired
        // and finished writing.
        await new Promise((resolve) => setTimeout(resolve, 2_400));
        // A fresh launch, because "across launches" means cold starts rather than one
        // increasingly warm process sampled five times. SIGTERM, the orderly form —
        // the crash form is `reattach.e2e.ts`'s claim, not this one's.
        await relaunchApp();
        await waitForWorkspace();
        await openTerminalSurface();
      }
      // Pinned before the pane exists, because `chooseRenderer` runs when a pane
      // mounts — and pinned again after every restart, because a relaunch draws its
      // first pane before anything here can reach the new window.
      await pinRenderer("webgl");
      await measureOneLaunch(launch);
    }
  });

  // Unconditionally, and after the measurement rather than inside it: the number above
  // is only Tervin's if it was taken on the renderer a user gets, so the pin has to
  // stand for the whole of the run — and then not one spec longer. See `unpinRenderer`
  // for why leaving it is not a mess confined to this process.
  after(async () => {
    await unpinRenderer();
  });
});
