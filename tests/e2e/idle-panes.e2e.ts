/**
 * A pane nobody is looking at lets go of its drawing, and is right when it comes back (#927).
 *
 * The first describe is a check and runs with the suite. It waits out the product's own delay
 * twice, so it takes about three minutes: `REST_AFTER_MS` in `ui/src/terminal/drawing.ts` is a
 * constant, and a door past it for a test would be a different product.
 *
 * The second is a measurement, off unless a cell is named. It asserts nothing about the memory;
 * `docs/PERFORMANCE.md`, "Memory held by panes nobody is looking at", has the readings.
 *
 *   pnpm e2e:build
 *   TERVIN_E2E_IDLE_PANES=20:full pnpm exec wdio run tests/e2e/wdio.conf.ts \
 *     --spec tests/e2e/idle-panes.e2e.ts --mochaOpts.timeout 1800000
 *
 * One cell a run, `<panes>:<fill>`, because WebKit keeps memory it once needed and a second cell
 * in the same process would start from the first one's peak. `<fill>` is `empty`, `full` (a
 * program still running over a full scrollback) or `finished` (the same output, command ended).
 * Each run appends one line to `artifacts/e2e/idle-panes.jsonl`. `TERVIN_E2E_BINARY` names another
 * build to read, which is how the figures from before the release were taken.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Key } from "webdriverio";
import { appBinaryPath, appPid, appWebkitPids, artifactDir, profileHome } from "./app";
import { waitForWorkspace } from "./ipc";
import { blocksMatching, keepOnlyOnePane, openTerminalSurface, paneIds, runInNamedPane, typeInNamedPane } from "./pane";
import { residentProcesses } from "./renderer-comparison";
import { pinTheme } from "./visual";

const [count, fill] = (process.env.TERVIN_E2E_IDLE_PANES ?? "").split(":");
const PANES = Number(count);

/** Over the default `appearance.scrollback` of 10,000, so the grid is full and its oldest rows trimmed. */
const ROWS = 11_000;

/** `REST_AFTER_MS`, and ten seconds for a loaded machine to get round to it. */
const UNTIL_RESTED = 70_000;

/** Recorded with each reading, because a locked screen is a window nobody is drawing for. */
const screenIsLocked = () =>
  execFileSync("/usr/sbin/ioreg", ["-n", "Root", "-d1", "-a"], { encoding: "utf8" }).includes("ScreenIsLocked");

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Pixels two pictures of one pane may differ by: its cursor, which blinks, and is a block or an
 * outline by whether the window has the keyboard. One cell is 705 here; a line
 * of text moved or lost differs in more, and there is never only one.
 *
 * Counts here are as on a display of two pixels to the point, whatever this one has: the same
 * picture on CI's, which has one, is a quarter of them.
 */
const CURSOR = 1_000;

/** The panes that have a WebGL canvas now. xterm's other layers each carry a class. */
const drawnPanes = () =>
  browser.execute(() =>
    Array.from(document.querySelectorAll("[data-pane]"))
      .filter((pane) => pane.querySelector(".xterm-screen > canvas:not([class])"))
      .map((pane) => pane.getAttribute("data-pane")!),
  );

interface Shown {
  /** The click, React's commit and the pane's own drawing, in milliseconds. */
  ms: number;
  webgl: boolean;
  width: number;
  height: number;
  /** Pixels that are not the background, and the background. */
  ink: number;
  ground: number[];
  /** Pixels unlike the picture kept of this pane, or null where there is none of this size. */
  unlike: number | null;
}
interface Eye {
  look(pane: string, ms: number): Shown;
  keep(pane: string): void;
}

/**
 * Give the page a way to read a pane's WebGL canvas.
 *
 * From inside, because a snapshot is taken after the first frame and the first frame is the claim.
 * A canvas can be read only in the turn it was drawn: WebKit empties it once it is on screen.
 */
const openEye = () =>
  browser.execute(() => {
    const kept = new Map<string, Uint8Array>();
    const pixels = (pane: string) => {
      const canvas = document.querySelector<HTMLCanvasElement>(
        `[data-pane="${pane}"] .xterm-screen > canvas:not([class])`,
      );
      const gl = canvas?.getContext("webgl2");
      if (!canvas || !gl || gl.isContextLost()) return null;
      const px = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return { width: canvas.width, height: canvas.height, px };
    };
    (window as unknown as { __eye: Eye }).__eye = {
      keep: (pane) => void kept.set(pane, pixels(pane)!.px),
      look(pane, ms) {
        const seen = pixels(pane);
        if (!seen) return { ms, webgl: false, width: 0, height: 0, ink: 0, ground: [], unlike: null };
        const { px, width, height } = seen;
        const before = kept.get(pane);
        // The top right corner, which no line here reaches.
        const ground = Array.from(px.slice(-4));
        let ink = 0;
        let unlike = 0;
        for (let i = 0; i < px.length; i += 4) {
          if (px[i] !== ground[0] || px[i + 1] !== ground[1] || px[i + 2] !== ground[2]) ink++;
          if (before && (px[i] !== before[i] || px[i + 1] !== before[i + 1] || px[i + 2] !== before[i + 2])) unlike++;
        }
        const each = (2 / devicePixelRatio) ** 2;
        const differ = before?.length === px.length ? unlike * each : null;
        return { ms, webgl: true, width, height, ink: ink * each, ground, unlike: differ };
      },
    };
  });

/**
 * Press a tab and read its pane at the end of the first frame's callbacks, which is what that
 * frame paints. React commits a click in a microtask, so the clock stops in the one after it, and
 * the read is asked for there so that it runs behind whatever the pane asked for.
 */
const show = ({ pane, tab }: { pane: string; tab: string }): Promise<Shown> =>
  browser.executeAsync(
    (paneId: string, tabId: string, done: (shown: Shown) => void) => {
      const began = performance.now();
      document.querySelector<HTMLElement>(`[data-tab="${tabId}"]`)!.click();
      queueMicrotask(() => {
        const ms = performance.now() - began;
        requestAnimationFrame(() => done((window as unknown as { __eye: Eye }).__eye.look(paneId, ms)));
      });
    },
    pane,
    tab,
  );

/**
 * Read the pane in front once it has settled, and keep the picture if asked to.
 *
 * Given the keyboard afresh, which has xterm draw the whole pane in the next frame with its
 * cursor lit; the read is asked for after that drawing and so runs behind it in the same frame.
 */
const look = (pane: string, keep = false): Promise<Shown> =>
  browser.executeAsync(
    (paneId: string, keepIt: boolean, done: (shown: Shown) => void) => {
      const eye = (window as unknown as { __eye: Eye }).__eye;
      const keyboard = document.querySelector<HTMLElement>(`[data-pane="${paneId}"] .xterm-helper-textarea`)!;
      keyboard.blur();
      keyboard.focus();
      requestAnimationFrame(() => {
        if (keepIt) eye.keep(paneId);
        done(eye.look(paneId, 0));
      });
    },
    pane,
    keep,
  );

const frontTab = () =>
  browser.execute(() => document.querySelector('[data-tab][aria-selected="true"]')!.getAttribute("data-tab")!);

/** Open a tab with one pane, and wait for its prompt: a command typed sooner can miss its Block. */
async function openPane(): Promise<{ pane: string; tab: string }> {
  const before = await paneIds();
  await browser.keys([Key.Command, "t"]);
  await browser.waitUntil(async () => (await paneIds()).length === before.length + 1, {
    timeout: 30_000,
    timeoutMsg: `⌘T did not open pane ${before.length + 1}`,
  });
  await pause(3_000);
  return { pane: (await paneIds()).find((id) => !before.includes(id))!, tab: await frontTab() };
}

/** Red pixels on the image addon's own layer, which is a 2D canvas over the pane's. */
const imagePixels = (pane: string) =>
  browser.execute((id: string) => {
    const layer = document.querySelector<HTMLCanvasElement>(`[data-pane="${id}"] .xterm-image-layer`);
    if (!layer) return 0;
    const { data } = layer.getContext("2d")!.getImageData(0, 0, layer.width, layer.height);
    let red = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! > 150 && data[i + 1]! < 80) red++;
    return red;
  }, pane);

/** Wait until the pane in front is the only one with a WebGL canvas. */
const othersRested = (front: string) =>
  browser.waitUntil(async () => (await drawnPanes()).join() === front, {
    timeout: UNTIL_RESTED + 20_000,
    interval: 1_000,
    timeoutMsg: "a pane out of sight kept its WebGL canvas, or the pane in front lost its own",
  });

/**
 * The window's four processes by role. Taken once, at the start: a WebKit process seen later is
 * another application's, and so would a fifth one be now, which is why it is a throw.
 */
let pids: Record<string, number> = {};
function findProcesses(): void {
  const found = residentProcesses([appPid()!, ...appWebkitPids()]);
  // By what follows the last dot, and the host's file name without one, whatever build it is.
  pids = Object.fromEntries(found.map((s) => [s.pid === appPid() ? "tervin" : s.command.split(".").at(-1)!, s.pid]));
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
 * Objects the page holds from the start and then lets go of: a full collection is the only thing
 * that takes one that old, so its `WeakRef` going empty is a collection seen.
 */
const plantCanaries = () =>
  browser.execute(() => {
    (window as unknown as { __canaries: object[] }).__canaries = Array.from({ length: 50 }, (_, n) => ({ n }));
  });

/**
 * Have the page collect all its garbage, and fail unless a canary shows that it did.
 *
 * WebKit collects when it likes, so a reading without this is partly of when it last did. A page
 * is offered no call for it, so it is brought about as a busy page would: by allocating buffers
 * and dropping them until a full collection comes. Nothing is written to them.
 */
async function collect(): Promise<void> {
  await browser.execute(() => {
    const w = window as unknown as { __canaries: object[] | null; __watched: WeakRef<object>[] };
    w.__watched = w.__canaries!.map((o) => new WeakRef(o));
    w.__canaries = null;
  });
  await browser.waitUntil(
    async () =>
      // Most of them, since a stale stack slot can keep one or two alive.
      await browser.execute(() => {
        for (let i = 0; i < 64; i++) new ArrayBuffer(16 * 1024 * 1024);
        const watched = (window as unknown as { __watched: WeakRef<object>[] }).__watched;
        return watched.filter((c) => c.deref() === undefined).length > 25;
      }),
    { timeout: 120_000, interval: 500, timeoutMsg: "no full collection was seen" },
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

(PANES > 0 ? describe.skip : describe)("A pane that comes back", () => {
  it("shows_what_it_showed_before_it_rested_from_its_first_frame", async () => {
    await waitForWorkspace();
    await openTerminalSurface();
    await pinTheme("dark");
    await openEye();

    const sixel = `\\ePq"1;1;60;60#0;2;90;10;10${"#0!60~-".repeat(10)}\\e\\\\`;
    // Sent twice for a fault of its own: a pane's first image can come before the image addon has
    // its decoder, and is then lost.
    const contents: [what: string, command: string][] = [
      ["a running command, scrolled up", "seq -f 'row %g of what was printed' 1 500; sleep 86400"],
      ["a full-screen program", "seq -f 'line %g in less' 1 500 | less"],
      ["an inline image", `printf '${sixel}\\n'; sleep 2; printf '${sixel}\\n'; sleep 86400`],
      ["output that comes while it rests", "echo first; sleep 45; seq -f 'later %g' 1 9; sleep 86400"],
    ];
    let imageBefore = 0;
    const panes: { what: string; pane: string; tab: string }[] = [];
    for (const [what, command] of contents) {
      const opened = await openPane();
      await runInNamedPane(opened.pane, command);
      await pause(3_000);
      if (what.endsWith("scrolled up")) {
        // By the wheel: the driver types ⇧PageUp into the program.
        await look(opened.pane, true);
        await browser.execute((id: string) => {
          const wheel = new WheelEvent("wheel", { deltaY: -600, bubbles: true, cancelable: true });
          document.querySelector(`[data-pane="${id}"] .xterm-screen`)!.dispatchEvent(wheel);
        }, opened.pane);
        await pause(1_000);
        expect((await look(opened.pane)).unlike).toBeGreaterThan(5_000);
      }
      const kept = await look(opened.pane, true);
      expect(kept.ink).toBeGreaterThan(500);
      if (what.includes("image")) imageBefore = await imagePixels(opened.pane);
      panes.push({ what, ...opened });
    }
    expect(imageBefore).toBeGreaterThan(1_000);
    const front = await openPane();
    await othersRested(front.pane);

    for (const { what, ...at } of panes) {
      const first = await show(at);
      const settled = await look(at.pane);
      console.log(`[idle-panes] ${what}: ${JSON.stringify({ first, settled })}`);
      expect(first.webgl).toBe(true);
      if (what.startsWith("output")) {
        // Nine lines more than it had, and there from the first frame.
        expect(first.unlike).toBeGreaterThan(5_000);
      } else {
        expect(first.unlike).toBeLessThan(CURSOR);
        expect(settled.unlike).toBeLessThan(CURSOR);
      }
      expect(Math.abs(first.ink - settled.ink)).toBeLessThan(CURSOR);
      expect(first.ink).toBeGreaterThan(500);
      if (what.includes("image")) expect(await imagePixels(at.pane)).toBe(imageBefore);
    }

    // Once more, with the window and the theme changed while they rest.
    await show(front);
    await othersRested(front.pane);
    const size = await browser.getWindowSize();
    try {
      await pinTheme("light");
      await browser.setWindowSize(size.width - 300, size.height - 200);
      await pause(2_000);
      const fresh = await look(front.pane);
      for (const { what, ...at } of panes) {
        const first = await show(at);
        console.log(`[idle-panes] ${what}, resized and light: ${JSON.stringify(first)}`);
        expect(first.webgl).toBe(true);
        expect(first.ink).toBeGreaterThan(500);
        // The width of the pane that never rested, on the light theme's ground, and not corrected
        // after. Its height only for the panes with no bar above the grid, which `less` has.
        expect(first.width).toBe(fresh.width);
        if (!what.startsWith("a full-screen")) expect(first.height).toBe(fresh.height);
        expect(Math.min(...first.ground)).toBeGreaterThan(200);
        await pause(1_000);
        const later = await look(at.pane);
        expect([later.width, later.height, later.ground]).toEqual([first.width, first.height, first.ground]);
        expect(Math.abs(first.ink - later.ink)).toBeLessThan(CURSOR);
      }
    } finally {
      await browser.setWindowSize(size.width, size.height);
      await pinTheme("dark");
    }

    // Nothing on record that the next launch would read as a crash.
    const record = await browser.execute(() =>
      ["attempt", "fellBack"].map((key) => localStorage.getItem(`tervin.renderer.${key}`)),
    );
    expect(record).toEqual([null, null]);
    console.log(`[idle-panes] the screen was ${screenIsLocked() ? "locked" : "unlocked"}`);
  });

  after(async () => {
    // One window for every spec: ⌃C and `q`, so that closing these panes has nothing to ask about,
    // and ⌃C again, because a `q` left at the prompt of the pane that stays is typed into the next spec.
    for (const pane of (await paneIds()).slice(1)) {
      await typeInNamedPane(pane, "\x03");
      await typeInNamedPane(pane, "q");
      await typeInNamedPane(pane, "\x03");
    }
    await pause(1_000);
    await keepOnlyOnePane();
  });
});

(PANES > 0 ? describe : describe.skip)("Memory held by panes nobody is looking at", () => {
  it("records_what_unseen_panes_cost", async () => {
    expect(["empty", "full", "finished"]).toContain(fill);
    await waitForWorkspace();
    await openTerminalSurface();
    findProcesses();
    await openEye();
    await plantCanaries();

    const panes: { pane: string; tab: string }[] = [];
    for (let n = 1; n <= PANES; n++) {
      if (n === 1) await pause(3_000);
      const opened = n === 1 ? { pane: (await paneIds())[0]!, tab: await frontTab() } : await openPane();
      panes.push(opened);
      if (fill === "empty") continue;
      const printed = path.join(profileHome(), `printed-${n}`);
      const command = `seq -f 'row %06g  src/lib/session.ts: warning: a value is assigned and never read' 1 ${ROWS}; touch ${printed}`;
      await runInNamedPane(opened.pane, fill === "full" ? `${command}; sleep 86400` : command);
      await browser.waitUntil(async () => fs.existsSync(printed), {
        timeout: 60_000,
        timeoutMsg: `pane ${n} never printed`,
      });
      // Every byte is on its way to the window; this is for xterm to read them, and for the card.
      await pause(3_000);
    }
    if (fill !== "empty") {
      // A Block is written when its command ends, so a program still running has none.
      expect((await blocksMatching("printed-")).length).toBe(fill === "finished" ? PANES : 0);
    }
    const running = shells();
    expect(running.length).toBeGreaterThanOrEqual(PANES);

    await pause(UNTIL_RESTED);
    const drawnAtRest = (await drawnPanes()).length;
    const phases = [await settled("as found")];
    await collect();
    phases.push(await settled("after a collection"));

    // Back to each. A pane whose context WebKit took for a seventeenth is among them.
    const shown: Shown[] = [];
    for (const at of panes.slice(0, -1)) {
      shown.push(await show(at));
      await pause(500);
    }
    // A release that ended the shells would be measuring closed panes.
    expect(shells()).toEqual(running);

    fs.appendFileSync(
      path.join(artifactDir, "idle-panes.jsonl"),
      JSON.stringify({
        at: new Date().toISOString(),
        build: path.basename(appBinaryPath),
        panes: PANES,
        fill,
        load: os.loadavg()[0],
        visibility: await browser.execute(() => document.visibilityState),
        drawnAtRest,
        // A drawing's cost follows the pane's size on this display, so the size is part of the reading.
        shown,
        phases,
      }) + "\n",
    );
  });
});
