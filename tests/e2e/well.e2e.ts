/**
 * The seven measurements behind `docs/PERFORMANCE.md`'s section "The glass well, form A",
 * and the four behind "The glass well, form B".
 *
 * ## Two forms, two hooks, one file
 *
 * The forms are two prototypes of the same thing and the owner chooses between them on
 * these numbers, so they are measured in one file, under one method paragraph, on one
 * machine, in one run. The second `describe` is form B's and it begins by putting the
 * window on that form through Settings, Appearance, which is the control the owner uses;
 * its teardown puts the window back on form A. Each form has its own temporary page hook
 * and each records its rows under its own `form` field in `well.json`, because both
 * number their rows from one and a reader of the artefact would otherwise have two
 * measurement 2s and no way to tell the refresh walk from the mount cost.
 *
 * **Form B's last scenario restarts the application**, twice, and starts a daemon: a
 * replay only exists if a window died with a pane still running in a supervisor that
 * outlived it. That is why this file is named in `wdio.conf.ts`'s `RESTART_THE_APP`, and
 * why it is last there.
 *
 * Form A draws every Block as a card out of xterm.js decorations: one bottom-layer
 * `backgroundColor` decoration per row, a top-layer header over the shell's own prompt
 * row, an accent bar the height of the Block, and a curtain when it is collapsed. What
 * that costs is not a thing anybody can reason about from the source, because the cost
 * lives in `BufferDecorationRenderer._doRefreshDecorations`, which walks **every**
 * decoration on the terminal on **every** rendered viewport change. These scenarios are
 * how the section's numbers were taken.
 *
 * The rows are numbered as `PERFORMANCE.md` numbers them, 1 through 7, and each scenario
 * appends its own reading to `artifacts/e2e/well/well.json` through `appendWellRun`. A
 * reading that could not be taken is `notTaken(reason)` and never an estimate. Two of the
 * seven are observations rather than timings, which is how the brief asked for them: (3)
 * and (4) answer with the evidence beside the answer, and (3) leaves its evidence as
 * pictures under `tests/e2e/baselines/well/`. Those pictures are not compared against
 * anything and the README beside them says so.
 *
 * ## This window is hidden, and everything below follows from that
 *
 * `visibility()` below is the instrument, and it is one round trip, a `browser.pause` of a
 * second, and a second round trip: it starts a sampler on the real `requestAnimationFrame`,
 * waits, and reads the count. On the measured run it read **0 frames in that second**,
 * with `document.visibilityState` answering `hidden`, `document.hidden` true,
 * `document.timeline.currentTime` frozen at 168 ms, and `CGSSessionScreenIsLocked` true in
 * `IOConsoleUsers`, which is the cause: **WebKit services no `requestAnimationFrame`
 * callback for the window of a locked session.** A throwaway probe on the same machine
 * added the fact this file cannot show on its own, that five WKWebView snapshots in a row
 * drive no frame either. `visual.ts` records the same behaviour from the other side, where
 * a transition that never advances is what made `settleAnimations` necessary.
 *
 * So a display-frame reading cannot be taken here, and row 6's is written as not taken.
 * What can be taken is the *work* a frame does, because that work is ordinary JavaScript
 * and DOM writes: `installFrameQueue` replaces `window.requestAnimationFrame` with a queue
 * this harness flushes, and every "frame" below is one flush of that queue, timed inside
 * the page. Everything the product would run in a frame runs in it, in order, including
 * the whole decoration walk. What is *not* in the number is the compositing a visible
 * window would then do, so every figure from a pumped frame is a floor rather than the
 * whole cost, and the section says so beside each one.
 *
 * The shim is installed before the Terminal surface is opened, and that ordering is
 * load-bearing: `RenderDebouncer` holds the id of the frame it has already asked for, and
 * a terminal that asked before the shim was installed is wedged behind a callback WebKit
 * will never run. Measured, not reasoned: a shim installed after the pane existed left
 * the pane with one card, no decoration element at all, and a canvas still showing the
 * previous scenario's output.
 *
 * ## The instrument, and why it is not in the build you are reading
 *
 * Five of the seven need the terminal object itself: to register a probe decoration, to
 * read a selection back, to time a path refresh. `TerminalPane.tsx` carried a temporary
 * `window.__tervinWell` for the measured run and the line was reverted before the commit,
 * exactly as the `term.open` measurement above it in `PERFORMANCE.md` reverted its marks.
 * So on the tree as committed these scenarios find no hook and record the row as not
 * taken, naming the hook. That is the honest failure mode: it says the reading is absent
 * and why, rather than passing quietly on a window it could not ask anything.
 *
 * ## The walk, and how it is timed without patching xterm
 *
 * `_doRefreshDecorations` iterates `DecorationService.decorations`, which is a
 * `SortedList` keyed on `marker.line`, so the decoration on the lowest line is visited
 * first and the one on the highest line last. Each visit ends in
 * `decoration.onRenderEmitter.fire(element)` for any decoration that has an element,
 * whether or not it is on screen. So two probe decorations, one on the first line of the
 * buffer and one on the last, bracket the whole walk: the low one stamps
 * `performance.now()` and the high one records the difference. Nothing is patched and
 * nothing is estimated; the number is the time xterm spent between the two ends of its
 * own loop.
 *
 * A probe's element exists only once its row has been inside the viewport during a
 * refresh, which is also true of every row tint form A registers, so the probes are
 * installed only after the final command's output and prompt have parsed and parsing
 * has gone quiet. Registration still parks the viewport on each probe's row. Both must
 * then fire with an attached element before sampling; otherwise row (2) is not taken.
 */
import fs from "node:fs";
import os from "node:os";
import { Key } from "webdriverio";

import { appPid, appWebkitPids, daemonCommand, relaunchApp } from "./app";
import { compare, crop, decode, encode } from "./image";
import { ipc, waitForWorkspace } from "./ipc";
import {
  blocksMatching,
  keepOnlyOnePane,
  openScratchPane,
  openTerminalSurface,
  paneIds,
  runInNamedPane,
  typeInNamedPane,
  waitForBlock,
} from "./pane";
import { median, residentProcesses, residentTotalKib } from "./renderer-comparison";
import { clearRendererState, macosProductVersion, settle } from "./visual";
import {
  FRAME_BUDGET_MS,
  appendWellRun,
  deltasFrom,
  deviceRectFrom,
  frameStats,
  headCommit,
  hexOf,
  methodLine,
  notTaken,
  pixelAt,
  rangeOf,
  registerWalkProbe,
  screenIsLocked,
  spread,
  taken,
  waitForWalkDrain,
  waitForWalkProbes,
  writeWellPicture,
  xtermVersion,
} from "./well";
import type { WalkProbeReadiness, WalkProbeState } from "./well";

/**
 * How many times each timing is taken.
 *
 * Five, which is the register `PERFORMANCE.md` publishes in: a median with the range of
 * the five beside it. Overridable so a debugging pass can take one, and the section says
 * which number it was written from.
 */
const RUNS = Math.max(1, Number(process.env.TERVIN_WELL_RUNS ?? "5") || 1);

/**
 * How many Blocks the second measurement makes, and how many rows of output each prints.
 *
 * 500 and 19 are the brief's own figures, one row short of twenty so that the Block's own
 * prompt row makes it up. 500 is also `MAX_CARDS`, so this is the registry at its ceiling
 * rather than near it, and 500 Blocks of 20 rows is 10,000 rows, which is exactly the
 * default scrollback: what that costs is part of the reading rather than a flaw in it.
 */
const BLOCKS = Math.max(1, Number(process.env.TERVIN_WELL_BLOCKS ?? "500") || 1);
const ROWS_PER_BLOCK = 19;

/**
 * How many commands are typed into the pane before waiting for the shell to catch up.
 *
 * Twenty-five, which is about 350 bytes of `seq 19 ; : <n>` in one `addValue`, comfortably
 * inside the pseudo-terminal's input buffer and far from the point where the far side
 * starts dropping what it was sent. The chunk is also what bounds a failure: each one is
 * waited for by its own last command, matched whole, so a dropped character fails at the
 * chunk that dropped it rather than five hundred commands later with nothing to say which.
 */
const BLOCK_CHUNK = 25;

/** Frames pumped per sampling run. Sixty, which is a second of a display that ran. */
const FRAMES_PER_RUN = 60;

/**
 * Reads of `performance.now()` each sampling run spends establishing what its clock can
 * resolve.
 *
 * Two hundred thousand, which costs a few milliseconds and is enough that a clock ticking
 * once a millisecond still shows its tick several times: the loop only learns the tick
 * when the value changes, so too few reads answers "no tick observed" on a coarse clock,
 * which is the one answer this measurement exists to rule out.
 */
const CLOCK_READS = 200_000;

/**
 * How long the real-frame diagnostic waits for one frame before giving up on the run.
 *
 * Two seconds, which is a hundred and twenty frames of a display that is running: a window
 * being painted at all answers inside one of them, so anything near this bound is a window
 * that stopped being painted rather than a slow one. That is the case this exists for: a
 * screen locking part way through a run leaves WebKit serving no frames at all, and an
 * unbounded wait would turn that into a hang with no reading and no reason.
 */
const REAL_FRAME_WAIT_MS = 2_000;

// A bound on how long a healthy drain may take, not an estimate of how long one takes.
// Measured on 2026-09-13 with the bound raised out of the way: sixteen runs of 500 Blocks
// of twenty rows drained in 11.9 to 18.3 seconds, on a window WebKit was painting. Ten
// seconds was under every one of them, which is why the row refused four runs in five: the
// refusal was honest and the bound was wrong. Sixty is more than three times the slowest
// drain observed, which is the margin a slower or busier machine needs, and it still
// leaves nine of the ten minutes `wdio.conf.ts` allows a scenario against the 80 to 90
// seconds the rest of this one costs. A refusal now means the pane stopped receiving
// rather than that the machine was busy: five runs on a window that had gone hidden
// reached 2,843 to 3,143 of the 10,002 lines a drained pane holds in that minute, and
// that is the case this refuses on.
const WALK_DRAIN_WAIT_MS = 60_000;
// The bound above is a total across round trips rather than one call's, for the reason
// `createElements` below is sliced: a `browser.execute` has thirty seconds before the
// driver kills it, which is the W3C default and is not this file's to set. A sixty second
// bound inside one call was measured doing exactly that on 2026-09-13, twice, and a killed
// script is a red scenario with no row where a bound is an honest refusal with a reason.
// Five seconds is ten of the quiet windows the check needs, so a slice can still certify a
// drain rather than only fail to.
const WALK_DRAIN_SLICE_MS = 5_000;
// Half a second exceeds xterm's 12 ms parsing slices; the final output check below
// also has to pass, so quiet between two delayed chunks cannot certify completion.
const WALK_QUIET_MS = 500;
// Twenty reads per quiet window yield to writes instead of spinning in one page task.
const WALK_POLL_MS = 25;
// Three seconds gives creation many refresh opportunities without waiting forever for
// an off-viewport probe that never had an element and cannot fire in this arrangement.
const WALK_PROBE_WAIT_MS = 3_000;

/** Frames row 6 pumps one at a time, so the shells' output arrives between them. */
const YES_FRAMES = 40;

/**
 * Lines of `yes` each of the twelve panes writes, per run.
 *
 * Bounded, and the bound is not tidiness. `yes` on its own writes as fast as the pipe will
 * take it, the pane's pump reads it into an unbounded channel, and a window WebKit is not
 * painting drains that channel only when this harness asks it to: a first attempt at ten
 * unbounded seconds a run took the application to 2.8 GB resident with the machine at a
 * load average of sixteen, and was stopped rather than finished. A hundred thousand lines
 * is seven hundred kilobytes a pane, which is well past the ten thousand rows a pane's
 * scrollback keeps and ends by itself.
 */
const YES_LINES = 100_000;

/** Panes row 6 opens. Twelve, as the brief says, and as the `term.open` row measured. */
const YES_PANES = 12;

/**
 * Screens the element pass walks per round trip.
 *
 * Twenty-five, because a pass at thirteen thousand decorations costs tens of milliseconds
 * a frame and one WebDriver call has two minutes before it is abandoned.
 */
const ELEMENT_PASS_STEPS = 25;

/**
 * The decoration counts row 2 sweeps through, on top of what the Blocks registered.
 *
 * Zero is the population the product itself reaches, which is the only figure in the sweep
 * a user ever has. Ten thousand is the brief's own number, one bottom-layer decoration per
 * row of 500 Blocks of 20 rows, which is what the row exists to price. Two thousand and
 * five thousand are between them because two points are a line through anything: the shape
 * of the curve is the finding, and it turned out not to be a line. Two thousand is also
 * `MAX_ROW_TINTS`' own value, so that step is the shipped bound doubled.
 */
const EXTRA_DECORATIONS = [0, 2_000, 5_000, 10_000];

/** What the `before` hook established, for the scenarios to read. */
let method = "";
let pane = "";
let hooked = false;

/** The machine, in the form the rest of `PERFORMANCE.md` writes it. */
function machineLine(): string {
  const silicon = os.arch() === "arm64" ? "Apple Silicon" : os.arch();
  return `${silicon}, macOS ${macosProductVersion()}, Darwin ${os.release()}`;
}

/** Is the temporary measurement hook in this build? */
async function hookPresent(): Promise<boolean> {
  return await browser.execute(function () {
    return typeof (window as unknown as { __tervinWell?: unknown }).__tervinWell === "object";
  });
}

/** Record one row, and say in the run's log what it read. */
function record(measurement: number, title: string, reading: ReturnType<typeof taken>): void {
  appendWellRun({
    form: "a",
    measurement,
    title,
    measured_at: new Date().toISOString(),
    method,
    reading,
  });
  console.log(`[well] A(${measurement}) ${title}: ${JSON.stringify(reading)}`);
}

/** The row is not taken because the hook this build does not carry is what it needs. */
function noHook(measurement: number, title: string, needs: string): void {
  record(
    measurement,
    title,
    notTaken(
      `this build carries no window.__tervinWell, and the reading needs ${needs}. The hook ` +
        `is the temporary instrument PERFORMANCE.md's method paragraph describes; it was ` +
        `reverted after the measured run.`,
    ),
  );
}

/** Every process of this window, summed, with the count that makes the sum readable. */
function residentKib(): { kib: number; counted: number } {
  const pid = appPid();
  if (pid === null) return { kib: 0, counted: 0 };
  return residentTotalKib(residentProcesses([pid, ...appWebkitPids()]));
}

/**
 * What the window says about whether anything is painting it.
 *
 * Read rather than assumed, and recorded with every row: a reading taken on a window
 * WebKit is painting and one taken on a window it is not are different measurements, and
 * the difference is not visible in the numbers themselves.
 */
async function visibility(): Promise<{
  state: string;
  hidden: boolean;
  timelineMs: number | null;
  framesInAnIdleSecond: number;
  screenLocked: boolean | null;
}> {
  const before = await browser.execute(function () {
    const w = window as unknown as {
      __idle?: { frames: number; stop: boolean };
      __realRaf?: typeof requestAnimationFrame;
    };
    // A flag rather than an id, because the loop re-arms itself: cancelling the frame it
    // is waiting on leaves the next one already asked for. The teardown sets it, so a
    // window that *is* painting is not left counting frames for the rest of the session.
    const state = { frames: 0, stop: false };
    w.__idle = state;
    const raf = w.__realRaf ?? window.requestAnimationFrame.bind(window);
    const tick = (): void => {
      if (state.stop) return;
      state.frames += 1;
      raf(tick);
    };
    raf(tick);
    return {
      state: document.visibilityState,
      hidden: document.hidden,
      timelineMs:
        typeof document.timeline.currentTime === "number" ? document.timeline.currentTime : null,
    };
  });
  await browser.pause(1_000);
  const frames = await browser.execute(function () {
    const state = (window as unknown as { __idle?: { frames: number; stop: boolean } }).__idle;
    if (!state) return 0;
    state.stop = true;
    return state.frames;
  });
  // Read from outside the window, because it is the reason the two numbers above read
  // the way they do: WebKit paints nothing for the window of a locked session.
  return { ...before, framesInAnIdleSecond: frames, screenLocked: screenIsLocked() };
}

/**
 * Put a queue in front of `requestAnimationFrame`, and keep the real one for the check
 * above.
 *
 * Installed before any terminal exists. See the module comment for what happens when it
 * is not.
 */
async function installFrameQueue(): Promise<void> {
  await browser.execute(function () {
    const w = window as unknown as {
      __pump?: { queue: [number, FrameRequestCallback][]; next: number };
      __realRaf?: typeof requestAnimationFrame;
      __nativeRaf?: typeof requestAnimationFrame;
      __nativeCaf?: typeof cancelAnimationFrame;
    };
    if (w.__pump) return;
    const state = { queue: [] as [number, FrameRequestCallback][], next: 1 };
    w.__pump = state;
    // Two references to the same function and they are not interchangeable. `__realRaf` is
    // bound and is what this spec's own samplers call; `__nativeRaf` and `__nativeCaf` are
    // the property values themselves, which is what the teardown has to put back for the
    // window to be as it was found rather than nearly so.
    w.__realRaf = window.requestAnimationFrame.bind(window);
    w.__nativeRaf = window.requestAnimationFrame;
    w.__nativeCaf = window.cancelAnimationFrame;
    window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      const id = state.next++;
      state.queue.push([id, callback]);
      return id;
    }) as typeof requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) => {
      state.queue = state.queue.filter((entry) => entry[0] !== id);
    }) as typeof cancelAnimationFrame;
  });
}

/**
 * Flush the queue `batches` times, and answer with what each flush cost and how much it
 * had to do.
 *
 * The callback count travels with the cost because without it a zero is two different
 * answers: a frame that did nothing measurable, and a frame with nothing in it at all. On
 * a window that is not painting, the second is common and is not a fast frame.
 */
async function pump(batches: number): Promise<{ ms: number; callbacks: number }[]> {
  return await browser.execute(function (count: number) {
    const state = (window as unknown as { __pump: { queue: [number, FrameRequestCallback][] } })
      .__pump;
    const out: { ms: number; callbacks: number }[] = [];
    for (let i = 0; i < count; i++) {
      const due = state.queue;
      state.queue = [];
      const start = performance.now();
      for (const entry of due) entry[1](start);
      out.push({ ms: performance.now() - start, callbacks: due.length });
    }
    return out;
  }, batches);
}

/**
 * What the pane is drawing right now, counted rather than asked for.
 *
 * The card and tint counts come from the registry, and the element count comes from the
 * DOM, because they answer different questions: the registry says what form A asked xterm
 * for, and `.xterm-decoration` says how many of those xterm has made an element for,
 * which is the population the refresh walk pays the expensive branch for.
 */
async function drawing(): Promise<{
  cards: number;
  tints: number;
  headers: number;
  elements: number;
  headerSlots: number;
  accentSlots: number;
  pathSpans: number;
  census: Record<string, number>;
  bufferLength: number;
  cols: number;
  rows: number;
  jsHeapKib: number | null;
}> {
  return await browser.execute(function (paneId: string) {
    const hook = (
      window as unknown as {
        __tervinWell: {
          handles: Map<string, { term: import("@xterm/xterm").Terminal }>;
          cardsOn: (term: unknown) => { tints: unknown[] }[];
          pathSpansOn: (term: unknown) => unknown[];
        };
      }
    ).__tervinWell;
    const term = hook.handles.get(paneId)!.term;
    const cards = hook.cardsOn(term);
    let tints = 0;
    for (const card of cards) tints += card.tints.length;
    const host = document.querySelector(`[data-pane="${paneId}"]`)!;
    const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    // Every decoration element by the classes on it, so the population a walk figure is
    // published against is a description rather than a count. A reader comparing two
    // counts is comparing two numbers that do not say what they are made of.
    const census: Record<string, number> = {};
    for (const element of host.querySelectorAll(".xterm-decoration")) {
      const classes = Array.from(element.classList)
        .filter((name) => name !== "xterm-decoration")
        .sort()
        .join(" ");
      // A decoration form A registers wears a class; one nothing listens to does not, and
      // those are told apart by the box xterm wrote on them, which is its `width` and
      // `height` options in pixels: a row tint and a harness decoration are the pane's
      // full width and one row tall, a file path's span is as wide as the path, and an
      // accent bar is one cell wide and as tall as its Block.
      const box = element as HTMLElement;
      const key =
        classes.length > 0
          ? classes
          : `(no class, ${box.style.width || "auto"} by ${box.style.height || "auto"})`;
      census[key] = (census[key] ?? 0) + 1;
    }
    return {
      cards: cards.length,
      tints,
      headers: host.querySelectorAll(".block-card-header").length,
      elements: host.querySelectorAll(".xterm-decoration").length,
      // An element count alone does not predict the walk, because the walk fires each
      // decoration's own `onRender` and form A's three kinds do different amounts of work
      // in theirs: an accent writes a data attribute on every frame, a header adds a
      // class it already has, and a row tint listens to nothing at all.
      headerSlots: host.querySelectorAll(".xterm-decoration.block-card-header-slot").length,
      accentSlots: host.querySelectorAll(".xterm-decoration.block-card-accent-slot").length,
      // The other module on this terminal that registers decorations, counted from its own
      // index: a file path's span wears no class, so the census below cannot tell one from
      // anything else that does not, and an element nobody can name is not a population.
      pathSpans: hook.pathSpansOn(term).length,
      census,
      bufferLength: term.buffer.active.length,
      cols: term.cols,
      rows: term.rows,
      jsHeapKib: memory ? Math.round(memory.usedJSHeapSize / 1024) : null,
    };
  }, pane);
}

/** Move the viewport without writing anything, and draw a frame there. */
async function park(where: "top" | "bottom"): Promise<void> {
  await browser.execute(
    function (paneId: string, edge: string) {
      const w = window as unknown as {
        __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
      };
      const term = w.__tervinWell.handles.get(paneId)!.term;
      if (edge === "top") term.scrollToTop();
      else term.scrollToBottom();
    },
    pane,
    where,
  );
  await pump(4);
}

/** The viewport stays parked while registration's queued refresh creates the element. */
async function installProbe(where: "low" | "high"): Promise<boolean> {
  const made = await browser.execute(registerWalkProbe, pane, where);
  await pump(4);
  return made;
}

/**
 * One sampling run: `FRAMES_PER_RUN` frames, each one a scroll and a flush.
 *
 * A line up, then a line back down. A viewport change is what `onRenderedViewportChange`
 * is, and it is the event the refresh walk hangs off, so this is the cheapest honest way
 * to ask for frames without writing bytes that would scroll the Blocks being measured out
 * of the buffer. Everything happens inside one round trip, because a WebDriver call
 * between two frames would put its own latency in the gap.
 *
 * **The whole run is timed as well as each frame, and the run is the figure to publish.**
 * `performance.now()` in this WKWebView is clamped to a millisecond, so a single frame
 * that costs 1.4 ms reads as 1 or 2 and a median over sixty of those is an integer. The
 * total across sixty frames is a number in the hundreds measured with the same clock, so
 * dividing it is a mean with a tenth of a percent of quantisation in it rather than fifty.
 */
async function sampleFrames(frames = FRAMES_PER_RUN): Promise<{
  totalMs: number;
  batchMs: number[];
  walkMs: number[];
  walkTotalMs: number;
  clock: { tickMs: number; reads: number; ticks: number; spanMs: number };
  probes: WalkProbeReadiness;
}> {
  return await browser.execute(
    function (paneId: string, count: number, clockReads: number) {
      const w = window as unknown as {
        __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
        __well: WalkProbeState;
        __pump: { queue: [number, FrameRequestCallback][] };
      };
      const term = w.__tervinWell.handles.get(paneId)!.term;
      const state = w.__well;
      const pumpState = w.__pump;
      // What this clock can resolve, read here rather than assumed, and read in the same
      // round trip and the same page task the walk below is timed in: the smallest
      // difference `performance.now()` returns between two reads that are not equal. A
      // walk shorter than one tick is a boundary crossing rather than a duration, and
      // which of the two a figure is cannot be told from the figure.
      const clock = { tickMs: Infinity, reads: clockReads, ticks: 0, spanMs: 0 };
      {
        const clockStart = performance.now();
        let previous = clockStart;
        for (let i = 0; i < clockReads; i++) {
          const at = performance.now();
          const gap = at - previous;
          if (gap > 0) {
            clock.ticks++;
            if (gap < clock.tickMs) clock.tickMs = gap;
            previous = at;
          }
        }
        clock.spanMs = performance.now() - clockStart;
        if (!Number.isFinite(clock.tickMs)) clock.tickMs = -1;
      }
      state.walk = [];
      state.lowAt = 0;
      const probes = state.evidence();
      if (!probes.ready) {
        return { totalMs: 0, batchMs: [], walkMs: [], walkTotalMs: 0, clock, probes };
      }
      state.sampling = true;
      const batches: number[] = [];
      let direction = -1;
      const runStart = performance.now();
      try {
        for (let i = 0; i < count; i++) {
          term.scrollLines(direction);
          direction = -direction;
          const due = pumpState.queue;
          pumpState.queue = [];
          const start = performance.now();
          for (const entry of due) entry[1](start);
          batches.push(performance.now() - start);
        }
      } finally {
        // A callback that throws must not leave later warm-up frames in the sample list.
        state.sampling = false;
        state.lowAt = 0;
      }
      const total = performance.now() - runStart;
      let walkTotal = 0;
      for (const one of state.walk) walkTotal += one;
      return {
        totalMs: total,
        batchMs: batches,
        walkMs: state.walk.slice(),
        walkTotalMs: walkTotal,
        clock,
        probes,
      };
    },
    pane,
    frames,
    CLOCK_READS,
  );
}

/**
 * The same walk, with a real animation frame between one flush and the next.
 *
 * The diagnostic that separates the two things a walk figure could be a property of: the
 * population it walks, and the arrangement it is walked in. `sampleFrames` above flushes
 * sixty batches back to back inside one page task, so nothing between them is ever styled,
 * laid out or painted. This waits for a frame WebKit actually served before each flush, on
 * the same probes, the same population and the same clock. A walk that costs the same in
 * both is a property of the population; one that does not is a property of the
 * arrangement, and no arithmetic over a single arrangement could have told the two apart.
 *
 * Bounded by `REAL_FRAME_WAIT_MS` per frame, because a screen that locks part way through
 * a run stops WebKit serving frames at all and an unbounded wait would then be a hang
 * rather than a reading. A short run is reported as the count it reached.
 */
async function sampleAcrossRealFrames(frames = FRAMES_PER_RUN): Promise<{
  walkMs: number[];
  walkTotalMs: number;
  realFrames: number;
  timedOut: boolean;
  probes: WalkProbeReadiness;
}> {
  return await browser.execute(
    async function (paneId: string, count: number, waitMs: number) {
      const w = window as unknown as {
        __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
        __well: WalkProbeState;
        __pump: { queue: [number, FrameRequestCallback][] };
        __realRaf?: typeof requestAnimationFrame;
      };
      const term = w.__tervinWell.handles.get(paneId)!.term;
      const state = w.__well;
      const pumpState = w.__pump;
      state.walk = [];
      state.lowAt = 0;
      const probes = state.evidence();
      if (!probes.ready) {
        return { walkMs: [], walkTotalMs: 0, realFrames: 0, timedOut: false, probes };
      }
      const raf = w.__realRaf ?? window.requestAnimationFrame.bind(window);
      let realFrames = 0;
      let timedOut = false;
      state.sampling = true;
      try {
        for (let i = 0; i < count; i++) {
          const served = await new Promise<boolean>((resolve) => {
            const timer = setTimeout(() => resolve(false), waitMs);
            raf(() => {
              clearTimeout(timer);
              resolve(true);
            });
          });
          if (!served) {
            timedOut = true;
            break;
          }
          realFrames++;
          term.scrollLines(i % 2 === 0 ? -1 : 1);
          const due = pumpState.queue;
          pumpState.queue = [];
          const start = performance.now();
          for (const entry of due) entry[1](start);
        }
      } finally {
        state.sampling = false;
        state.lowAt = 0;
      }
      let walkTotal = 0;
      for (const one of state.walk) walkTotal += one;
      return { walkMs: state.walk.slice(), walkTotalMs: walkTotal, realFrames, timedOut, probes };
    },
    pane,
    frames,
    REAL_FRAME_WAIT_MS,
  );
}

/**
 * Watch the *real* animation frame for as long as the caller lets it run.
 *
 * This is the instrument row 6 is actually about, and it is separate from `pump` for the
 * reason the row exists: a frame delta is a property of a window that is painting, and
 * pumping a queue cannot produce one. On the measured run it returned nothing, because
 * the machine's screen was locked. On a machine that is awake it returns the timestamps
 * the row asks to be told the fraction of, and the scenario publishes those instead.
 *
 * `__realRaf` rather than `window.requestAnimationFrame`, which by this point is the
 * harness's queue.
 */
async function startRealFrames(): Promise<void> {
  await browser.execute(function () {
    const w = window as unknown as {
      __realRaf?: typeof requestAnimationFrame;
      __realFrames?: { stamps: number[]; stop: boolean };
    };
    const raf = w.__realRaf ?? window.requestAnimationFrame.bind(window);
    const state = { stamps: [] as number[], stop: false };
    w.__realFrames = state;
    const tick = (stamp: number): void => {
      if (state.stop) return;
      state.stamps.push(stamp);
      raf(tick);
    };
    raf(tick);
  });
}

/** The timestamps that sampler collected, and it stops when they are read. */
async function readRealFrames(): Promise<number[]> {
  return await browser.execute(function () {
    const state = (window as unknown as { __realFrames?: { stamps: number[]; stop: boolean } })
      .__realFrames;
    if (!state) return [];
    state.stop = true;
    return state.stamps.slice();
  });
}

/**
 * Register `count` more decorations of the shape a row tint has, spread over the buffer.
 *
 * The same options `blockcards.ts` registers a tint with, because the walk's cost is a
 * property of the population rather than of who asked for it: one bottom-layer,
 * full-width, one-row decoration carrying a background colour. Spread over the whole
 * buffer rather than piled on the viewport, which is where a real card's rows are.
 */
async function addDecorations(count: number): Promise<number> {
  return await browser.execute(
    function (paneId: string, howMany: number) {
      const w = window as unknown as {
        __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
        __well: { extra: (() => void)[] };
      };
      const term = w.__tervinWell.handles.get(paneId)!.term;
      const state = w.__well;
      const buffer = term.buffer.active;
      const cursor = buffer.baseY + buffer.cursorY;
      const lines = buffer.length;
      let made = 0;
      for (let i = 0; i < howMany; i++) {
        const line = Math.floor((i * lines) / howMany);
        const marker = term.registerMarker(line - cursor);
        if (!marker) continue;
        const decoration = term.registerDecoration({
          marker,
          x: 0,
          width: term.cols,
          height: 1,
          layer: "bottom",
          backgroundColor: "#12131A",
        });
        if (!decoration) {
          marker.dispose();
          continue;
        }
        state.extra.push(() => {
          decoration.dispose();
          marker.dispose();
        });
        made++;
      }
      return made;
    },
    pane,
    count,
  );
}

/** Take every decoration this spec registered back off the terminal. */
async function removeExtras(): Promise<void> {
  await browser.execute(function () {
    const state = (window as unknown as { __well?: { extra?: (() => void)[] } }).__well;
    if (!state?.extra) return;
    for (const dispose of state.extra) dispose();
    state.extra = [];
  });
}

/**
 * Walk the viewport from the top of the buffer to the bottom, a screen and a frame at a
 * time, and answer with how many decoration elements exist afterwards.
 *
 * `BufferDecorationRenderer` makes a decoration's element the first time its row is in
 * the viewport during a refresh, and skips a decoration that has never had one. A real
 * card's tints get their elements as the output is printed under them, so a synthetic
 * population has to be shown to the viewport once or the walk it is measured with is a
 * walk over a cheaper thing.
 */
async function createElements(): Promise<number> {
  // Sliced, because one round trip has 120 seconds before WebDriver gives up on it and a
  // pass over ten thousand rows at thirteen thousand decorations took longer than that.
  // The slices are frames of the same pass; nothing is reset between them.
  //
  // Two hundred slices of `ELEMENT_PASS_STEPS` screens is 5,000 screens, which at this
  // pane's sixteen rows is eighty thousand lines and eight times the largest buffer this
  // spec makes. It is a bound rather than a budget: a buffer that stopped advancing ends
  // the loop with an element count the caller can fail on instead of running for ever.
  for (let slice = 0; slice < 200; slice++) {
    const done = await browser.execute(function (paneId: string, steps: number, first: boolean) {
      const w = window as unknown as {
        __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
        __pump: { queue: [number, FrameRequestCallback][] };
      };
      const term = w.__tervinWell.handles.get(paneId)!.term;
      const flush = (): void => {
        const due = w.__pump.queue;
        w.__pump.queue = [];
        for (const entry of due) entry[1](performance.now());
      };
      if (first) {
        term.scrollToTop();
        flush();
      }
      for (let step = 0; step < steps; step++) {
        const buffer = term.buffer.active;
        if (buffer.viewportY >= buffer.baseY) return true;
        term.scrollLines(term.rows);
        flush();
      }
      return false;
    }, pane, ELEMENT_PASS_STEPS, slice === 0);
    if (done) break;
  }
  await browser.execute(function (paneId: string) {
    const w = window as unknown as {
      __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
      __pump: { queue: [number, FrameRequestCallback][] };
    };
    w.__tervinWell.handles.get(paneId)!.term.scrollToBottom();
    const due = w.__pump.queue;
    w.__pump.queue = [];
    for (const entry of due) entry[1](performance.now());
  }, pane);
  return await browser.execute(function (paneId: string) {
    return document.querySelectorAll(`[data-pane="${paneId}"] .xterm-decoration`).length;
  }, pane);
}

/**
 * Every decoration the refresh walk visits, attributed.
 *
 * The census in `drawing` reads the DOM, which is what the walk pays the expensive branch
 * for; this reads `DecorationService.decorations`, which is the list the walk iterates,
 * and asks each entry whether anything still owns it. `Decoration` extends
 * `DisposableStore`, so `isDisposed` is the direct answer: a decoration the product has
 * disposed and xterm is still holding is one nothing will ever dispose again.
 */
async function attribute(): Promise<{
  held: number;
  disposed: number;
  live: number;
  elements: number;
  elementsOfDisposed: number;
  elementsUnheld: number;
  cards: number;
  byStatus: Record<string, number>;
  rowsMin: number;
  rowsMedian: number;
  rowsMax: number;
  census: Record<string, number>;
}> {
  return await browser.execute(function (paneId: string) {
    const w = window as unknown as {
      __tervinWell: {
        handles: Map<
          string,
          {
            term: import("@xterm/xterm").Terminal & {
              _core: {
                _decorationService: {
                  decorations: IterableIterator<{
                    marker: { line: number; isDisposed: boolean };
                    element?: HTMLElement;
                    isDisposed: boolean;
                    options: {
                      width?: number;
                      height?: number;
                      layer?: string;
                      backgroundColor?: string;
                      foregroundColor?: string;
                    };
                  }>;
                };
              };
            };
          }
        >;
      };
    };
    const term = w.__tervinWell.handles.get(paneId)!.term;
    const held = [...term._core._decorationService.decorations];
    const census: Record<string, number> = {};
    let disposed = 0;
    let elementsOfDisposed = 0;
    const known = new Set<HTMLElement>();
    for (const decoration of held) {
      if (decoration.element) known.add(decoration.element);
      if (decoration.isDisposed) disposed += 1;
      if (decoration.isDisposed && decoration.element?.isConnected) elementsOfDisposed += 1;
      const options = decoration.options;
      const key = [
        decoration.isDisposed ? "DISPOSED" : "live",
        `w=${options.width ?? 1}`,
        `h=${options.height ?? 1}`,
        options.layer ?? "bottom",
        options.backgroundColor ? "bg" : "",
        options.foregroundColor ? "fg" : "",
        decoration.marker.isDisposed ? "marker-gone" : "marker-live",
        decoration.element
          ? decoration.element.isConnected
            ? `in-dom [${decoration.element.className}]`
            : "detached"
          : "no-element",
      ]
        .filter(Boolean)
        .join(" ");
      census[key] = (census[key] ?? 0) + 1;
    }
    const elements = [
      ...document.querySelectorAll<HTMLElement>(`[data-pane="${paneId}"] .xterm-decoration`),
    ];
    let elementsUnheld = 0;
    for (const element of elements) if (!known.has(element)) elementsUnheld += 1;
    // How tall the cards are, because that is what decides how many decorations a Block
    // asks for: a card is one decoration per row of the Block, so a card that covers the
    // whole buffer asks for the whole buffer. The 2026-09-13 run found exactly that.
    const cards = (
      w.__tervinWell as unknown as {
        cardsOn: (term: unknown) => { status: string; rows: number }[];
      }
    ).cardsOn(term);
    const byStatus: Record<string, number> = {};
    const rows: number[] = [];
    for (const card of cards) {
      byStatus[card.status] = (byStatus[card.status] ?? 0) + 1;
      rows.push(card.rows);
    }
    rows.sort((a, b) => a - b);
    return {
      held: held.length,
      disposed,
      live: held.length - disposed,
      elements: elements.length,
      elementsOfDisposed,
      elementsUnheld,
      cards: cards.length,
      byStatus,
      rowsMin: rows[0] ?? 0,
      rowsMedian: rows[Math.floor(rows.length / 2)] ?? 0,
      rowsMax: rows[rows.length - 1] ?? 0,
      census,
    };
  }, pane);
}

/** Type `count` commands into the pane, in chunks, and wait for the shell to run them. */
async function makeBlocks(count: number): Promise<void> {
  for (let first = 1; first <= count; first += BLOCK_CHUNK) {
    const last = Math.min(first + BLOCK_CHUNK - 1, count);
    let typed = "";
    for (let k = first; k <= last; k++) typed += `seq ${ROWS_PER_BLOCK} ; : ${k}\n`;
    await typeInNamedPane(pane, typed);
    // Waited for by the *last* command of the chunk, matched whole: a Block appearing is
    // the weak claim, and the one that matters is that the shell ran the line that was
    // typed rather than a line the terminal dropped a character from.
    await waitForBlock(`seq ${ROWS_PER_BLOCK} ; : ${last}`, 180_000);
    // A frame per chunk, so the rows just printed get their decoration elements the way
    // they would on a window somebody is looking at.
    await pump(2);
  }
}

/** The text the pane's ⌘C would put on the clipboard. */
async function selectionText(): Promise<string> {
  return await browser.execute(function (paneId: string) {
    const w = window as unknown as {
      __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
    };
    return w.__tervinWell.handles.get(paneId)!.term.getSelection();
  }, pane);
}

/** Where an element is, in CSS pixels, or null when it is not on screen. */
async function boxOf(selector: string): Promise<{
  left: number;
  top: number;
  width: number;
  height: number;
} | null> {
  return await browser.execute(function (css: string) {
    const found = document.querySelector(css);
    if (!found) return null;
    const box = found.getBoundingClientRect();
    return { left: box.left, top: box.top, width: box.width, height: box.height };
  }, selector);
}

/** The viewport, for a picture's sidecar. */
async function viewport(): Promise<{
  cssWidth: number;
  cssHeight: number;
  devicePixelRatio: number;
}> {
  return await browser.execute(function () {
    return {
      cssWidth: window.innerWidth,
      cssHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
    };
  });
}

/** Photograph one element and answer with the crop. */
async function photograph(
  selector: string,
): Promise<{ png: Buffer; width: number; height: number }> {
  const box = await boxOf(selector);
  if (!box) throw new Error(`nothing matches ${selector}, so there is nothing to photograph`);
  const view = await viewport();
  const frame = decode(Buffer.from(await browser.takeScreenshot(), "base64"));
  const rect = deviceRectFrom(box, view.devicePixelRatio);
  const cropped = crop(frame, rect);
  return { png: encode(cropped), width: cropped.width, height: cropped.height };
}

describe("The glass well, form A, measured", () => {
  before(async () => {
    await waitForWorkspace();
    // Before the Terminal surface, which is where panes mount. See the module comment.
    await installFrameQueue();
    await openTerminalSurface();
    // Cleared and then pinned, for the reason `renderer-comparison.e2e.ts` gives: a
    // number taken on the DOM renderer would be published as Tervin's and be nobody's.
    // Pinned before the pane exists, because `chooseRenderer` runs when a pane mounts.
    await clearRendererState();
    await browser.execute(function () {
      localStorage.setItem("tervin.renderer.force", "webgl");
    });
    // One pane, full width, rather than a scratch pane beside whatever this session
    // already had: a card's rows are as wide as the pane, so a pane sharing the window
    // with three others is a smaller measurement wearing the same name.
    pane = await keepOnlyOnePane();
    if (!pane) pane = await openScratchPane();
    await pump(8);
    hooked = await hookPresent();
    const seen = await visibility();
    method = methodLine({
      machine: machineLine(),
      commit: headCommit(),
      xterm: xtermVersion(),
      renderer: "webgl",
      note:
        `document.visibilityState ${seen.state}, screen locked ${String(seen.screenLocked)}, ` +
        `${seen.framesInAnIdleSecond} animation frames in an idle second, so frames are ` +
        `pumped by the harness` +
        (hooked
          ? "; a temporary window.__tervinWell in TerminalPane.tsx, reverted after the run"
          : ""),
    });
    console.log(`[well] ${method}`);
    record(0, "the window every row below was read on", taken(seen));
    // A prompt of this spec's own, so a picture of a card carries no hostname and no path
    // out of the machine that took it. Everything else about the pane is the product's.
    await runInNamedPane(pane, "PROMPT='tervin %# '");
    await waitForBlock("PROMPT='tervin %# '", 60_000);
    await pump(4);
  });

  after(async () => {
    try {
      // The pin comes off unconditionally: WKWebView keeps this page's localStorage under
      // the developer's own home, so a pin left here outlives the run and every run after
      // it. See `unpinRenderer` in renderer-comparison.e2e.ts.
      await clearRendererState();
      if (hooked) {
        await removeExtras();
        await browser.execute(function (paneId: string) {
          const w = window as unknown as {
            __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
            __well?: { probes?: (() => void)[] };
          };
          for (const dispose of w.__well?.probes ?? []) dispose();
          if (w.__well) w.__well.probes = [];
          const term = w.__tervinWell.handles.get(paneId)?.term;
          if (term) term.options.allowTransparency = false;
        }, pane);
      }
      // Every pane this spec opened goes back, so the specs after it photograph a window
      // this one did not fill with ten thousand rows.
      for (let attempt = 0; attempt < YES_PANES + 4; attempt++) {
        const open = await paneIds();
        if (open.length <= 1) break;
        await browser.keys([Key.Command, "w"]);
        await browser.waitUntil(async () => (await paneIds()).length < open.length, {
          timeout: 20_000,
          timeoutMsg: "⌘W did not close a pane this spec opened",
        });
      }
    } finally {
      // **Unconditional, and in a `finally`.** `installFrameQueue` runs in `before`,
      // ahead of anything that could decide whether the measurement hook exists, so
      // gating this on `hooked` left the window of a hookless build with a
      // `requestAnimationFrame` that queues and nobody flushing it: every spec after this
      // one in the same session would have had a terminal that never renders and a
      // transition that never ends. `cancelAnimationFrame` was replaced too and was
      // restored on neither branch.
      //
      // The property values go back rather than bound copies of them, and the check below
      // is identity: "nearly the original" is the kind of restore nobody notices is wrong.
      const restored = await browser.execute(function () {
        const w = window as unknown as {
          __pump?: unknown;
          __nativeRaf?: typeof requestAnimationFrame;
          __nativeCaf?: typeof cancelAnimationFrame;
          __idle?: { stop: boolean };
          __realFrames?: { stop: boolean };
        };
        if (w.__nativeRaf) window.requestAnimationFrame = w.__nativeRaf;
        if (w.__nativeCaf) window.cancelAnimationFrame = w.__nativeCaf;
        // Both self-rearming samplers are told to stop. On a window that is painting they
        // would otherwise run for the rest of the session.
        if (w.__idle) w.__idle.stop = true;
        if (w.__realFrames) w.__realFrames.stop = true;
        delete w.__pump;
        return {
          installed: w.__nativeRaf !== undefined,
          rafIsTheOriginal: window.requestAnimationFrame === w.__nativeRaf,
          cafIsTheOriginal: window.cancelAnimationFrame === w.__nativeCaf,
          queueGone: w.__pump === undefined,
        };
      });

      // And the keyboard goes back into a terminal, which is the other thing this spec
      // changes about the window for everyone after it. Row 7 ends on a real click on the
      // header's chevron, and a click on a button is DOM focus leaving the terminal, so
      // xterm drops the `focus` class that `pane.ts`'s `typeInPane` resolves through.
      // Measured rather than reasoned: run straight after this spec, `persistence.e2e.ts`
      // failed its own `before` hook with "no terminal pane had keyboard focus".
      //
      // After the globals above and before the assertions below, so that a window this
      // cannot re-focus still gets its animation frame back.
      const survivor = (await paneIds())[0];
      if (survivor) {
        const textarea = await $(`[data-pane="${survivor}"] .xterm-helper-textarea`);
        if (await textarea.isExisting()) {
          await textarea.click();
          await browser.waitUntil(
            async () =>
              (await $$(`[data-pane="${survivor}"] .xterm.focus`).getElements()).length === 1,
            {
              timeout: 20_000,
              timeoutMsg: `the surviving pane ${survivor} would not take the keyboard back`,
            },
          );
        }
      }

      expect(restored.installed).toBe(true);
      expect(restored.rafIsTheOriginal).toBe(true);
      expect(restored.cafIsTheOriginal).toBe(true);
      expect(restored.queueGone).toBe(true);
    }
  });

  it("(1) draws no blur over the well, so there is no compositing pass to time", async () => {
    // The row the brief asked for is the frame cost of `backdrop-filter` on the glass
    // panel while a build streams under it. Task 2 did not build the panel, and the
    // controller's ruling is that this row is written as not taken with that reason
    // rather than estimated. What can still be established is the premise: that the
    // running window has no blur over the terminal stack at all. So this reads the
    // computed style of every ancestor of the well, which is the same walk
    // `app.zones.dom.test.tsx` makes in jsdom, against the real thing.
    const chain = await browser.execute(function () {
      const stack =
        document.querySelector('[data-testid="pane-well"]') ??
        document.querySelector(".terminal-surface");
      const out: { tag: string; className: string; backdropFilter: string; filter: string }[] = [];
      let node: Element | null = stack;
      while (node) {
        const style = getComputedStyle(node);
        out.push({
          tag: node.tagName.toLowerCase(),
          className: typeof node.className === "string" ? node.className : "",
          backdropFilter:
            style.backdropFilter ||
            (style as unknown as { webkitBackdropFilter?: string }).webkitBackdropFilter ||
            "none",
          filter: style.filter,
        });
        node = node.parentElement;
      }
      return out;
    });

    const blurred = chain.filter(
      (row) => row.backdropFilter !== "none" && row.backdropFilter !== "",
    );
    expect(blurred).toEqual([]);
    record(
      1,
      "the blur's frame cost over the WebGL canvas under a streaming build",
      notTaken(
        `form A ships no glass panel around the well, so there is no backdrop-filter to ` +
          `turn on and off: every one of the ${chain.length} ancestors of the terminal ` +
          `stack answers backdrop-filter none in the running window. The panel was not ` +
          `built because the well sits on a flat page and blur over a flat background ` +
          `composites to nothing; if that ruling is overturned the row is taken then.`,
      ),
    );
  });

  it("(2) walks every decoration on every frame, and this is what that walk costs", async function () {
    this.timeout(40 * 60_000);
    if (!hooked) {
      noHook(2, "the refresh walk per frame at 500 Blocks", "a probe decoration on the terminal");
      return;
    }

    const idle = residentKib();
    const before = await drawing();

    const startedAt = Date.now();
    await makeBlocks(BLOCKS);
    const blocksMs = Date.now() - startedAt;
    // Timed from outside the page, because how long the drain takes is the evidence
    // `WALK_DRAIN_WAIT_MS` is set from and a bound nobody measured is a guess.
    const drainStartedAt = Date.now();
    let drain: Awaited<ReturnType<typeof waitForWalkDrain>>;
    for (;;) {
      drain = await browser.execute(
        waitForWalkDrain, pane, `seq ${ROWS_PER_BLOCK} ; : ${BLOCKS}`, ROWS_PER_BLOCK,
        WALK_DRAIN_SLICE_MS, WALK_QUIET_MS, WALK_POLL_MS,
      );
      if (drain.ready || Date.now() - drainStartedAt >= WALK_DRAIN_WAIT_MS) break;
    }
    const drainMs = Date.now() - drainStartedAt;
    console.log(`[well] drain ${drain.ready ? "finished" : "refused"} after ${drainMs} ms`);
    if (!drain.ready) {
      record(2, "the refresh walk per frame at 500 Blocks", notTaken(
        `the pane did not finish draining within ${WALK_DRAIN_WAIT_MS} ms: the final ` +
        `command's output and prompt must be parsed and parsing quiet for ${WALK_QUIET_MS} ms; ` +
        `no walk probes were installed and no timing was taken`,
        { drain, drain_ms: drainMs },
      ));
      return;
    }
    const beforeThePass = await drawing();
    // A pass over the buffer, because this window paints only when it is pumped and a
    // decoration whose row was never on screen during a refresh has no element. On a
    // window somebody is looking at, every row of every Block was on screen as it was
    // printed. Without this the population being measured is a tenth of the real one.
    await createElements();

    const after = await drawing();
    // What the walk actually iterates, which the element count above is not. Row 2 was
    // published against `.xterm-decoration` until 2026-09-13, when this attribution found
    // 68,466 decorations on the list behind those 1,977 elements, 67,466 of them already
    // disposed. A population is a description or it is nothing, and the DOM is only the
    // part of it that has an element.
    const attributed = await attribute();
    console.log(`[well] attribution: ${JSON.stringify(attributed)}`);
    const loaded = residentKib();

    // The probes go on after the Blocks, because they have to bracket the population
    // being measured rather than a population that grew around them.
    await park("top");
    const low = await installProbe("low");
    await park("bottom");
    const high = await installProbe("high");
    const probes = await browser.execute(waitForWalkProbes, pane, WALK_PROBE_WAIT_MS, WALK_POLL_MS);
    if (!probes.ready) {
      record(2, "the refresh walk per frame at 500 Blocks", notTaken(
        `the walk probes were not ready within ${WALK_PROBE_WAIT_MS} ms: ` +
        `low fired ${probes.low?.fired ?? false}, element attached ${probes.low?.element ?? false}; ` +
        `high fired ${probes.high?.fired ?? false}, element attached ${probes.high?.element ?? false}; ` +
        `an off-viewport decoration without an element cannot fire onRender; no timing was taken`,
        { drain, registered: { low, high }, probes },
      ));
      return;
    }

    const sweep: {
      extra: number;
      elements: number;
      cards: number;
      tints: number;
      rssKib: number;
      jsHeapKib: number | null;
      walkMs: number[];
      frameMs: number[];
      walkSamples: number[];
      clockTickMs: number[];
      walkHistogram: Record<string, number>;
      kinds: {
        headerSlots: number;
        accentSlots: number;
        other: number;
        pathSpans: number;
        cards: number;
        tints: number;
        census: Record<string, number>;
      };
    }[] = [];

    // Read again here rather than trusted from the `before` hook: a screen that locks part
    // way through a run changes what the numbers below are, and the row that says which
    // window it was taken on has to have looked at the window it was taken on.
    const windowAtTheWalk = await visibility();
    let realFrameWalk: {
      walkMs: number[];
      walkTotalMs: number;
      realFrames: number;
      timedOut: boolean;
    } | null = null;

    let already = 0;
    for (const target of EXTRA_DECORATIONS) {
      if (target > already) {
        expect(await addDecorations(target - already)).toBeGreaterThan(0);
        expect(await createElements()).toBeGreaterThan(0);
        already = target;
      }
      const counted = await drawing();
      const kinds = {
        headerSlots: counted.headerSlots,
        accentSlots: counted.accentSlots,
        other: counted.elements - counted.headerSlots - counted.accentSlots,
        pathSpans: counted.pathSpans,
        cards: counted.cards,
        tints: counted.tints,
        census: counted.census,
      };
      const walks: number[] = [];
      const frames: number[] = [];
      const samples: number[] = [];
      const ticks: number[] = [];
      // Every individual sample this step read, counted by value. Without it a mean is
      // published with no way to tell a duration from a count of clock boundaries
      // crossed: 0.495 over samples that are each 0 or 1 and 5.50 over samples that are
      // each 5 or 6 are the same field and are not the same kind of number.
      const histogram: Record<string, number> = {};
      for (let run = 0; run < RUNS; run++) {
        const reading = await sampleFrames();
        ticks.push(reading.clock.tickMs);
        for (const one of reading.walkMs) {
          const key = one.toFixed(3);
          histogram[key] = (histogram[key] ?? 0) + 1;
        }
        if (!reading.probes.ready || reading.walkMs.length === 0) {
          await removeExtras();
          record(2, "the refresh walk per frame at 500 Blocks", notTaken(
            `the walk probes did not record a paired onRender sample at ${counted.elements} ` +
            `elements in sampling run ${run + 1}; no timing is published for this row`,
            { drain, probes: reading.probes, extra: already, walkSamples: reading.walkMs.length },
          ));
          return;
        }
        expect(reading.batchMs.length).toBe(FRAMES_PER_RUN);
        // The run divided by its frames rather than the median of the frames. See
        // `sampleFrames`: this clock is clamped to a millisecond and the per-frame
        // figures are integers, so a median of them is a claim the clock cannot make.
        frames.push(reading.totalMs / FRAMES_PER_RUN);
        samples.push(reading.walkMs.length);
        walks.push(reading.walkTotalMs / reading.walkMs.length);
      }
      // The arrangement diagnostic, at the population the product itself reaches and
      // nowhere else: asking the same question at ten thousand synthetic decorations
      // would answer it about a population no user has.
      if (already === 0) {
        const real = await sampleAcrossRealFrames();
        realFrameWalk = {
          walkMs: real.walkMs,
          walkTotalMs: real.walkTotalMs,
          realFrames: real.realFrames,
          timedOut: real.timedOut,
        };
        const mean =
          real.walkMs.length > 0 ? (real.walkTotalMs / real.walkMs.length).toFixed(2) : "none";
        console.log(
          `[well] the same walk across ${real.realFrames} real frames: ` +
            `${real.walkMs.length} samples, mean ${mean} ms, ` +
            `timed out ${String(real.timedOut)}`,
        );
      }
      sweep.push({
        extra: already,
        elements: counted.elements,
        cards: counted.cards,
        tints: counted.tints,
        rssKib: residentKib().kib,
        jsHeapKib: counted.jsHeapKib,
        walkMs: walks,
        frameMs: frames,
        walkSamples: samples,
        clockTickMs: ticks,
        walkHistogram: histogram,
        kinds,
      });
    }

    await removeExtras();

    // A later empty sample refuses the whole row, including the log's timings.
    for (const step of sweep) {
      console.log(
        `[well] ${step.elements} decoration elements ` +
          `(${step.kinds.headerSlots} headers, ${step.kinds.accentSlots} accents, ` +
          `${step.kinds.other} other, ${step.kinds.pathSpans} path spans, ` +
          `${step.kinds.cards} cards, ${step.kinds.tints} tints, ` +
          `census ${JSON.stringify(step.kinds.census)}): ` +
          `walk ${median(step.walkMs).toFixed(2)} ms, frame ` +
          `${median(step.frameMs).toFixed(2)} ms, clock tick ${median(step.clockTickMs)} ms, ` +
          `samples ${JSON.stringify(step.walkHistogram)}`,
      );
    }

    record(
      2,
      "the refresh walk per frame at 500 Blocks",
      taken({
        drain,
        drain_ms: drainMs,
        drain_bound_ms: WALK_DRAIN_WAIT_MS,
        probes,
        blocks_asked: BLOCKS,
        rows_per_block: ROWS_PER_BLOCK,
        blocks_typed_in_ms: blocksMs,
        before,
        before_the_pass: beforeThePass,
        after,
        idle_rss_kib: idle.kib,
        idle_processes: idle.counted,
        loaded_rss_kib: loaded.kib,
        loaded_processes: loaded.counted,
        js_heap_available: after.jsHeapKib !== null,
        runs: RUNS,
        frames_per_run: FRAMES_PER_RUN,
        window_at_the_walk: windowAtTheWalk,
        walk_across_real_frames: realFrameWalk,
        attributed,
        sweep,
      }),
    );

    // Deliberately weak, as `renderer-comparison.e2e.ts` argues: this scenario exists to
    // produce a number a person reads, and a threshold taken on somebody else's laptop is
    // the check PERFORMANCE.md refuses to put in CI. What is asserted is that the reading
    // describes work that happened.
    expect(after.cards).toBeGreaterThan(0);
    expect(after.elements).toBeGreaterThan(before.elements);
    expect(sweep.every((step) => step.walkMs.length > 0)).toBe(true);
  });

  // Out of numerical order on purpose, and this is the only scenario that is: it needs
  // the ten thousand rows and five hundred cards row 2 made, and rows 3 and 4 each begin
  // with a `clear`. Ordering it by its number would have measured a reflow of two hundred
  // lines and published it as a reflow at 500 Blocks.
  it("(5) drops and re-registers every path span when the columns change", async function () {
    this.timeout(10 * 60_000);
    if (!hooked) {
      noHook(5, "the path refresh on a column change", "the path module's own functions");
      return;
    }

    // Rows with paths on them, which is what a path span is registered for. Three per row
    // over more than a screenful, which is the shape a `cargo` or a `grep` run has.
    //
    // `./src/a1.rs` rather than `src/a1.rs`, and the difference is the product's own: the
    // matcher behind these decorations does not match a bare relative path, which
    // `blockcards`' own report states and which a first run of this scenario confirmed by
    // registering nothing at all for two hundred rows of them. What is cyan is exactly
    // what is clickable.
    const paths = `for i in $(seq 1 200); do echo "./src/a$i.rs ./crates/b$i.rs /tmp/c$i.rs"; done`;
    await runInNamedPane(pane, paths);
    await waitForBlock(paths, 120_000);
    await pump(8);

    const churn: {
      spansBefore: number;
      disposeMs: number;
      refreshMs: number;
      spansAfter: number;
      resizeMs: number;
      cols: number;
      bufferLength: number;
      pathColour: string;
      topRow: string;
      topRowLength: number;
    }[] = [];

    for (let run = 0; run < RUNS; run++) {
      const reading = await browser.execute(
        function (paneId: string, shrink: boolean) {
          const w = window as unknown as {
            __tervinWell: {
              handles: Map<string, { term: import("@xterm/xterm").Terminal }>;
              refreshPaths: (term: unknown) => void;
              disposePathsOn: (term: unknown) => void;
              pathSpansOn: (term: unknown) => unknown[];
            };
          };
          const hook = w.__tervinWell;
          const term = hook.handles.get(paneId)!.term;
          hook.refreshPaths(term);
          const spansBefore = hook.pathSpansOn(term).length;
          // What the module reads before it colours anything, so a run that finds no span
          // says which of the two reasons it was: no colour, or no path on screen.
          const root = document.documentElement;
          const colour =
            root.style.getPropertyValue("--tervin-well-path").trim() ||
            getComputedStyle(root).getPropertyValue("--tervin-well-path").trim();
          const buffer = term.buffer.active;
          const top = buffer.getLine(buffer.viewportY);
          const topRow = top ? top.translateToString(false) : "";

          // The column change itself, which is xterm reflowing every line it holds.
          const cols = term.cols + (shrink ? -1 : 1);
          const resizeAt = performance.now();
          term.resize(cols, term.rows);
          const resizeMs = performance.now() - resizeAt;

          // What the pane's own `onResize` does, timed either side. `disposePathsOn` is
          // the whole of the pane's reaction and `refreshPaths` is what the next frame
          // runs.
          const disposeAt = performance.now();
          hook.disposePathsOn(term);
          const disposeMs = performance.now() - disposeAt;

          const refreshAt = performance.now();
          hook.refreshPaths(term);
          const refreshMs = performance.now() - refreshAt;

          return {
            spansBefore,
            disposeMs,
            refreshMs,
            spansAfter: hook.pathSpansOn(term).length,
            resizeMs,
            cols: term.cols,
            bufferLength: term.buffer.active.length,
            pathColour: colour,
            topRow: topRow.trimEnd(),
            topRowLength: topRow.length,
          };
        },
        pane,
        run % 2 === 0,
      );
      churn.push(reading);
      await pump(4);
    }

    const cards = await drawing();
    record(
      5,
      "the path spans dropped and re-registered on a column change",
      taken({
        runs: RUNS,
        cards: cards.cards,
        tints: cards.tints,
        elements: cards.elements,
        buffer_length: cards.bufferLength,
        churn,
        dispose_ms: {
          median: median(churn.map((c) => c.disposeMs)),
          range: rangeOf(churn.map((c) => c.disposeMs)),
        },
        refresh_ms: {
          median: median(churn.map((c) => c.refreshMs)),
          range: rangeOf(churn.map((c) => c.refreshMs)),
        },
        resize_ms: {
          median: median(churn.map((c) => c.resizeMs)),
          range: rangeOf(churn.map((c) => c.resizeMs)),
        },
      }),
    );

    expect(churn.every((c) => c.spansBefore > 0)).toBe(true);
  });

  it("(3) needs allowTransparency for a tint behind the glyphs, and here is the pair", async function () {
    this.timeout(10 * 60_000);
    if (!hooked) {
      noHook(3, "a tint behind the glyphs", "the terminal's own options");
      return;
    }

    // A screen of this scenario's own, so the pictures show a card rather than whatever
    // the scenario before it left on the grid.
    await runInNamedPane(pane, "clear");
    await pump(4);
    const shown = "printf 'tint probe %s\\n' one two three four five six";
    await runInNamedPane(pane, shown);
    await waitForBlock(shown, 60_000);
    await pump(8);

    const view = await viewport();
    const shipped = await photograph(`[data-pane="${pane}"] .xterm-screen`);
    const asShipped = writeWellPicture("tint-as-a-cell-colour", shipped.png, {
      shows:
        "form A as built: the card's fill is a bottom-layer backgroundColor decoration, " +
        "resolved per cell inside the renderer, under the glyphs",
      method,
      cssWidth: view.cssWidth,
      cssHeight: view.cssHeight,
      devicePixelRatio: view.devicePixelRatio,
    });

    // The alternative the row asks about: a translucent theme background, transparency
    // turned on, and the card's own decoration elements painted behind the canvas.
    const flipped = await browser.execute(function (paneId: string) {
      const w = window as unknown as {
        __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
      };
      const term = w.__tervinWell.handles.get(paneId)!.term;
      const theme = term.options.theme ?? {};
      const background = theme.background ?? "#000000";
      term.options.allowTransparency = true;
      term.options.theme = { ...theme, background: `${background.slice(0, 7)}80` };
      const host = document.querySelector(`[data-pane="${paneId}"]`)!;
      const tints = Array.from(
        host.querySelectorAll<HTMLElement>(".xterm-decoration:not(.xterm-decoration-top-layer)"),
      );
      for (const element of tints) {
        element.style.background = "#12131A";
        element.style.zIndex = "-1";
      }
      const canvas = host.querySelector("canvas");
      const screen = host.querySelector(".xterm-screen");
      const xterm = host.querySelector(".xterm");
      // Where a tint is, so the pictures can be read at a coordinate that is inside a
      // card rather than at one that happens to be. The right-hand end of the row, which
      // holds no glyph.
      const box = tints.length > 0 ? tints[tints.length - 1]!.getBoundingClientRect() : null;
      const screenBox = screen?.getBoundingClientRect() ?? null;
      return {
        tints: tints.length,
        background: term.options.theme.background,
        canvasZIndex: canvas ? getComputedStyle(canvas).zIndex : null,
        canvases: host.querySelectorAll("canvas").length,
        screenBackground: screen ? getComputedStyle(screen).backgroundColor : null,
        xtermBackground: xterm ? getComputedStyle(xterm).backgroundColor : null,
        tintAt:
          box && screenBox
            ? { x: box.left + box.width * 0.92 - screenBox.left, y: box.top + box.height / 2 - screenBox.top }
            : null,
      };
    }, pane);
    await pump(8);

    const behind = await photograph(`[data-pane="${pane}"] .xterm-screen`);
    const asUnderlay = writeWellPicture("tint-behind-a-transparent-canvas", behind.png, {
      shows:
        "the same screen with allowTransparency on, the theme background carrying an " +
        "alpha byte, and the card's decoration elements pushed behind the canvas at " +
        "z-index -1",
      method,
      cssWidth: view.cssWidth,
      cssHeight: view.cssHeight,
      devicePixelRatio: view.devicePixelRatio,
    });

    // How much of the picture moved, and what colour two named pixels hold on each side.
    // The count alone would not answer the row: the tint and the well are four units
    // apart per channel, which is under any colour threshold worth setting, so the
    // reading that matters is the pixel itself. `colourThreshold: 0` for the same reason,
    // which `image.ts` says is what a comparison asking *which* token painted a surface
    // has to pass.
    let differing: number | null = null;
    let fraction: number | null = null;
    let pixels: Record<string, string> | null = null;
    if (shipped.width === behind.width && shipped.height === behind.height) {
      const first = decode(shipped.png);
      const second = decode(behind.png);
      const comparison = compare(first, second, { colourThreshold: 0, maxDifferingFraction: 1 });
      differing = comparison.differing;
      fraction = comparison.fraction;
      // Two coordinates: one inside a tinted row at its right-hand end, which holds no
      // glyph, and one well below the card, which is outside it. The difference between
      // those two is what a tint is, and the first is read off the tint's own box rather
      // than guessed at a fraction of the crop.
      const insideX = Math.min(
        first.width - 4,
        Math.round((flipped.tintAt?.x ?? first.width * 0.9) * view.devicePixelRatio),
      );
      const insideY = Math.min(
        first.height - 4,
        Math.round((flipped.tintAt?.y ?? 30) * view.devicePixelRatio),
      );
      const outsideY = Math.min(first.height - 4, Math.round(first.height * 0.9));
      pixels = {
        inside_the_block_as_shipped: hexOf(pixelAt(first, insideX, insideY)),
        inside_the_block_with_transparency: hexOf(pixelAt(second, insideX, insideY)),
        below_the_block_as_shipped: hexOf(pixelAt(first, insideX, outsideY)),
        below_the_block_with_transparency: hexOf(pixelAt(second, insideX, outsideY)),
        at: `${insideX},${insideY} and ${insideX},${outsideY} in a ${first.width}x${first.height} crop`,
      };
    }

    // Put it back before anything else looks at this pane.
    await browser.execute(function (paneId: string) {
      const w = window as unknown as {
        __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
      };
      const term = w.__tervinWell.handles.get(paneId)!.term;
      const theme = term.options.theme ?? {};
      term.options.allowTransparency = false;
      term.options.theme = { ...theme, background: (theme.background ?? "#000000").slice(0, 7) };
      const host = document.querySelector(`[data-pane="${paneId}"]`)!;
      for (const element of host.querySelectorAll<HTMLElement>(".xterm-decoration")) {
        element.style.background = "";
        element.style.zIndex = "";
      }
    }, pane);
    await pump(8);

    record(
      3,
      "a tint behind the glyphs, and what the atlas does to their edges",
      taken({
        pictures: [asShipped.picture, asUnderlay.picture],
        tint_elements_moved: flipped.tints,
        theme_background: flipped.background,
        canvas_z_index: flipped.canvasZIndex,
        canvases: flipped.canvases,
        screen_background: flipped.screenBackground,
        xterm_background: flipped.xtermBackground,
        crop: { width: shipped.width, height: shipped.height },
        differing_pixels: differing,
        differing_fraction: fraction,
        pixels,
      }),
    );

    expect(fs.existsSync(asShipped.picture)).toBe(true);
    expect(fs.existsSync(asUnderlay.picture)).toBe(true);
    expect(flipped.tints).toBeGreaterThan(0);
  });

  it("(4) leaves the prompt row selectable, copyable and searchable under its header", async function () {
    this.timeout(10 * 60_000);
    if (!hooked) {
      noHook(
        4,
        "selection, copy, search and composition under the header",
        "the terminal's selection",
      );
      return;
    }

    await runInNamedPane(pane, "clear");
    await pump(4);
    const command = "printf 'under the header\\n'";
    await runInNamedPane(pane, command);
    await waitForBlock(command, 60_000);
    await pump(8);

    const header = await boxOf(`[data-pane="${pane}"] .block-card-header`);
    expect(header).not.toBeNull();

    // A drag that starts inside the header and ends a few rows below it, delivered to
    // whatever `document.elementFromPoint` says is under the pointer at that spot. That
    // detail is the measurement: `elementFromPoint` honours `pointer-events: none`, so
    // what it answers over the header row is the whole of the claim the split makes.
    // Dispatching straight at the terminal instead would prove nothing about the header.
    //
    // Mouse events rather than pointer events, because that is what xterm's
    // `SelectionService` listens for; `resize.e2e.ts` documents the opposite case, a
    // Tervin divider that listens for `pointerdown` and cannot be driven this way.
    const dragged = await browser.execute(
      function (
        paneId: string,
        box: { left: number; top: number; width: number; height: number },
      ) {
        const w = window as unknown as {
          __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
        };
        const term = w.__tervinWell.handles.get(paneId)!.term;
        term.clearSelection();
        const named = (element: Element | null): string =>
          element === null
            ? "nothing"
            : `${element.tagName.toLowerCase()}.${
                typeof element.className === "string"
                  ? element.className.trim().split(/\s+/).join(".")
                  : ""
              }`;

        const fromX = Math.round(box.left + box.width * 0.55);
        const fromY = Math.round(box.top + box.height / 2);
        const toX = Math.round(box.left + box.width * 0.9);
        const toY = Math.round(box.top + box.height * 3.5);

        const overHeader = document.elementFromPoint(fromX, fromY);
        const overOutput = document.elementFromPoint(toX, toY);
        const send = (kind: string, x: number, y: number): void => {
          const target = document.elementFromPoint(x, y) ?? document.body;
          target.dispatchEvent(
            new MouseEvent(kind, {
              bubbles: true,
              cancelable: true,
              clientX: x,
              clientY: y,
              button: 0,
              // The button that is *held*, which is a different field from the one that
              // changed and is the one a drag is recognised by. Without it the move
              // events read as a pointer with nothing pressed.
              buttons: 1,
            }),
          );
        };
        const drag = (x1: number, y1: number, x2: number, y2: number): string => {
          term.clearSelection();
          send("mousedown", x1, y1);
          send("mousemove", Math.round((x1 + x2) / 2), Math.round((y1 + y2) / 2));
          send("mousemove", x2, y2);
          send("mouseup", x2, y2);
          return term.getSelection();
        };

        const throughTheHeader = drag(fromX, fromY, toX, toY);
        // The control, and it is what makes the line above readable: the same synthetic
        // drag two rows higher, where no header is drawn. A drag that selects nothing in
        // both places is an instrument that cannot select; one that selects only here is
        // a header that swallowed it.
        const controlY = Math.max(1, Math.round(box.top - box.height * 2));
        const control = drag(fromX, controlY, toX, Math.round(controlY + box.height * 2));
        term.clearSelection();
        return {
          selected: throughTheHeader,
          control_two_rows_higher: control,
          over_the_header_row: named(overHeader),
          over_the_output_row: named(overOutput),
        };
      },
      pane,
      header!,
    );
    await pump(4);

    // What ⌘C would put on the clipboard for the Block's own row, which is the row the
    // header is drawn over. Selected through the terminal rather than through the mouse,
    // because the claim is about what the buffer still holds under an opaque element.
    const promptRow = await browser.execute(function (paneId: string) {
      const w = window as unknown as {
        __tervinWell: {
          handles: Map<string, { term: import("@xterm/xterm").Terminal }>;
          cardsOn: (term: unknown) => { startLine: number; command: string }[];
        };
      };
      const term = w.__tervinWell.handles.get(paneId)!.term;
      const cards = w.__tervinWell.cardsOn(term);
      const card = cards[cards.length - 1];
      if (!card) return { selected: "", line: -1, command: "", rows: [] as string[] };
      term.selectLines(card.startLine, card.startLine);
      // The rows around the card's own first row, as text. What the header is drawn over
      // is the claim this row is about, and a selection on its own cannot say whether the
      // row under it is the command's or somebody else's.
      const buffer = term.buffer.active;
      const rows: string[] = [];
      for (let line = card.startLine - 2; line <= card.startLine + 2; line++) {
        if (line < 0 || line >= buffer.length) continue;
        rows.push(`${line}: ${buffer.getLine(line)?.translateToString(true) ?? ""}`);
      }
      return { selected: term.getSelection(), line: card.startLine, command: card.command, rows };
    }, pane);

    // The search a user runs: ⌘F, the command's own text, and the overlay's own answer.
    await browser.keys([Key.Command, "f"]);
    const field = await $('[aria-label="Find in terminal"]');
    await field.waitForDisplayed({ timeout: 10_000, timeoutMsg: "⌘F did not open the search" });
    await field.setValue("under the header");
    await pump(4);
    await settle();
    const searchSaid = await $('[role="search"] [role="status"]').getText();
    await browser.keys([Key.Escape]);
    await pump(4);

    // The composition view is where an IME draws what is being typed before it is
    // committed. xterm positions it at the cursor, which on a pane at a prompt is the row
    // the newest card's header is drawn over.
    const composition = await browser.execute(function (paneId: string) {
      const host = document.querySelector(`[data-pane="${paneId}"]`)!;
      const textarea = host.querySelector<HTMLTextAreaElement>(".xterm-helper-textarea")!;
      textarea.focus();
      textarea.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      textarea.value = "にほんご";
      textarea.dispatchEvent(
        new CompositionEvent("compositionupdate", { bubbles: true, data: "にほんご" }),
      );
      const view = host.querySelector<HTMLElement>(".composition-view");
      const headerElement = host.querySelector<HTMLElement>(".block-card-header-slot");
      const box = view?.getBoundingClientRect();
      const headerBox = headerElement?.getBoundingClientRect();
      return {
        present: view !== null,
        active: view?.classList.contains("active") ?? false,
        zIndex: view ? getComputedStyle(view).zIndex : null,
        headerZIndex: headerElement ? getComputedStyle(headerElement).zIndex : null,
        view: box ? { top: box.top, left: box.left, width: box.width, height: box.height } : null,
        header: headerBox
          ? {
              top: headerBox.top,
              left: headerBox.left,
              width: headerBox.width,
              height: headerBox.height,
            }
          : null,
      };
    }, pane);

    await browser.execute(function (paneId: string) {
      const host = document.querySelector(`[data-pane="${paneId}"]`)!;
      const textarea = host.querySelector<HTMLTextAreaElement>(".xterm-helper-textarea")!;
      textarea.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
      textarea.value = "";
    }, pane);

    const overlaps =
      composition.view !== null &&
      composition.header !== null &&
      composition.view.top < composition.header.top + composition.header.height &&
      composition.view.top + composition.view.height > composition.header.top;

    record(
      4,
      "selection, copy, search and composition under the header",
      taken({
        // A refusal rather than a field reading `empty: true`, which is what this used to
        // be: the drag selected nothing *and so did the control two rows above it*, so
        // what this sub-claim has is an instrument that cannot select rather than a
        // finding about the header. `notTaken` is what says that, and it carries what was
        // seen so the next person has the elements the pointer actually found.
        drag_through_the_header: notTaken(
          "a synthetic mouse press and two moves make no selection in this WebView. The " +
            "control, the identical drag two rows higher where no header is drawn, " +
            "selected nothing either, so this measures the instrument and not the card. " +
            "The row needs a real pointer and has not had one.",
          { ...dragged, empty: dragged.selected.length === 0 },
        ),
        copy_of_the_prompt_row: promptRow,
        search_for_the_output_said: searchSaid,
        composition: { ...composition, overlaps_the_header: overlaps },
      }),
    );

    expect(promptRow.line).toBeGreaterThanOrEqual(0);
  });

  it("(6) is asked about sixty frames a second, and answers only if the window paints", async function () {
    this.timeout(30 * 60_000);
    if (!hooked) {
      noHook(6, "sixty frames a second at twelve panes of yes", "the terminals of twelve panes");
      return;
    }

    while ((await paneIds()).length < YES_PANES) {
      await openScratchPane();
      await pump(2);
    }
    const panes = await paneIds();
    expect(panes.length).toBeGreaterThanOrEqual(YES_PANES);

    // What a frame costs with twelve idle shells, so the flooded reading has something to
    // be a number against. One frame per round trip, because the point of the exercise is
    // that the shells' output arrives *between* frames, and a loop inside one round trip
    // would starve the write buffer that is delivering it.
    const idleFrames: { ms: number; callbacks: number }[] = [];
    for (let i = 0; i < YES_FRAMES; i++) idleFrames.push((await pump(1))[0]!);
    const idleRss = residentKib();

    const runs: (ReturnType<typeof frameStats> | null)[] = [];
    const carried: number[] = [];
    let floodedRss = idleRss;
    // Started before the first flood and read after the last, so it spans every second of
    // load rather than a window inside it. What it collects is the row's own question.
    await startRealFrames();
    for (let run = 0; run < RUNS; run++) {
      for (const id of panes) {
        await typeInNamedPane(id, `yes tervin | head -n ${YES_LINES}\n`);
      }
      await browser.pause(2_000);
      const flushes: { ms: number; callbacks: number }[] = [];
      for (let i = 0; i < YES_FRAMES; i++) flushes.push((await pump(1))[0]!);
      floodedRss = residentKib();
      // Only the flushes that had something to run. A flush of an empty queue is not a
      // fast frame, it is a frame that did not happen, and averaging those in would
      // publish an idle window as a fast one.
      const costs = flushes.filter((f) => f.callbacks > 0).map((f) => Math.max(f.ms, 0.0001));
      carried.push(flushes.filter((f) => f.callbacks > 0).length);
      runs.push(costs.length > 0 ? frameStats(costs) : null);
      // Interrupted between runs rather than only at the end, so a pane that is still
      // being written to is not the next run's starting condition.
      await browser.execute(function (ids: string[]) {
        const w = window as unknown as {
          __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
        };
        for (const id of ids) w.__tervinWell.handles.get(id)?.term.input(String.fromCharCode(3));
      }, panes);
      await browser.pause(2_000);
    }
    const grew = await drawing();
    const measured = runs.filter((run): run is ReturnType<typeof frameStats> => run !== null);
    expect(measured.length).toBeGreaterThan(0);

    // The reading the row was asked for, if this window painted anything at all while
    // twelve shells were writing to it.
    const stamps = await readRealFrames();
    const deltas = deltasFrom(stamps);
    const painted = deltas.length > 0 ? frameStats(deltas) : null;

    // An interrupt through `term.input`, which is the door `onData` watches and the one
    // typing ends on, so each shell is asked to stop the way a person asks it to. Written
    // as a character code rather than as the byte itself, because a control character in
    // a source file is a file `git` and `grep` go quiet about.
    await browser.execute(function (ids: string[]) {
      const w = window as unknown as {
        __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
      };
      for (const id of ids) w.__tervinWell.handles.get(id)?.term.input(String.fromCharCode(3));
    }, panes);
    await browser.pause(3_000);
    await pump(4);

    // What the row saw, either way. It is the same object under `readings` when the
    // window painted and under `observed` when it did not, so a reader comparing two runs
    // is comparing the same fields.
    const seen = {
      budget_ms: FRAME_BUDGET_MS,
      painted_frames: stamps.length,
      painted: painted,
      yes_lines_per_pane_per_run: YES_LINES,
      panes: panes.length,
      runs: RUNS,
      frames_pumped_per_run: YES_FRAMES,
      frames_that_carried_work: carried,
      idle_frames_that_carried_work: idleFrames.filter((f) => f.callbacks > 0).length,
      idle_frame_ms: {
        median: median(idleFrames.map((f) => f.ms)),
        range: rangeOf(idleFrames.map((f) => f.ms)),
      },
      flooded_frame_ms: {
        median: median(measured.map((r) => r.medianMs)),
        range: rangeOf(measured.map((r) => r.medianMs)),
      },
      flooded_worst_frame_ms: rangeOf(measured.map((r) => r.maxMs))[1],
      flooded_runs: runs,
      idle_rss_kib: idleRss.kib,
      flooded_rss_kib: floodedRss.kib,
      processes: floodedRss.counted,
      measured_pane_after: grew,
    };

    // Not `taken({ asked_for: notTaken(...) })`, which is what this row used to be: that
    // wrote a refusal inside a reading and left `well.json` saying measurement 6 was
    // taken. The row is refused or it is not, and the observations ride along either way.
    record(
      6,
      "sixty frames a second at twelve panes of yes",
      painted
        ? taken(seen)
        : notTaken(
            "the fraction of frame deltas under 16.7 ms, which needs a window WebKit is " +
              "painting. This one is hidden, is served no animation frame at all, and " +
              "collected no timestamp in the whole of the load, so there are no deltas " +
              "to take a fraction of. What is under `observed` is the work a frame does, " +
              "pumped by the harness, which is a floor on the cost and not a frame rate.",
            seen,
          ),
    );

    expect(measured.every((r) => r.frames > 0)).toBe(true);

    // The panes go back here rather than in `after`, so the row below measures a window
    // that is not still draining twelve shells. Down to one and then whichever survived,
    // rather than each named pane in turn: ⌘W closes the pane that has the keyboard, and
    // asking a particular one to take the keyboard first is the race `openScratchPane`
    // documents and this scenario lost once.
    pane = await keepOnlyOnePane();
    expect(pane.length).toBeGreaterThan(0);
    await pump(4);
  });

  it("(7) takes a click on the header's control without starting a selection", async () => {
    await runInNamedPane(pane, "printf 'collapse me\\n'");
    await waitForBlock("printf 'collapse me\\n'", 60_000);
    await pump(8);

    const before = hooked ? await selectionText() : "";
    const toggles = await $$(
      `[data-pane="${pane}"] [data-testid="block-card-toggle"]`,
    ).getElements();
    expect(toggles.length).toBeGreaterThan(0);
    // The newest card, which is the one this scenario just made: the pane holds a column
    // of these and the first in the document is whatever is furthest up the screen.
    const toggle = toggles[toggles.length - 1]!;
    const overTheChevron = await browser.execute(function (paneId: string) {
      const button = Array.from(
        document.querySelectorAll<HTMLElement>(
          `[data-pane="${paneId}"] [data-testid="block-card-toggle"]`,
        ),
      ).pop();
      if (!button) return { at: "nothing", pointerEvents: null as string | null };
      const box = button.getBoundingClientRect();
      const under = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return {
        at:
          under === null
            ? "nothing"
            : `${under.tagName.toLowerCase()}.${
                typeof under.className === "string"
                  ? under.className.trim().split(/\s+/).join(".")
                  : ""
              }`,
        pointerEvents: getComputedStyle(button).pointerEvents,
      };
    }, pane);

    const expandedBefore = await toggle.getAttribute("aria-expanded");
    await toggle.click();
    await pump(4);
    const expandedAfter = await toggle.getAttribute("aria-expanded");
    const after = hooked ? await selectionText() : "";
    const curtains = await $$(`[data-pane="${pane}"] .block-card-curtain`).getElements();

    // And back, so the pane is left the way it was found.
    await toggle.click();
    await pump(4);

    record(
      7,
      "the header's control takes a click without starting a selection",
      taken({
        expanded_before: expandedBefore,
        expanded_after: expandedAfter,
        curtains_after_the_click: curtains.length,
        what_is_under_the_pointer_at_the_chevron: overTheChevron,
        selection_before: before,
        selection_after: after,
        selection_stayed_empty: hooked ? after.length === 0 : null,
        selection_readable: hooked,
      }),
    );

    expect(expandedBefore).toBe("true");
    expect(expandedAfter).toBe("false");
    if (hooked) expect(after).toBe("");
  });
});

// ---------------------------------------------------------------------------- form B

/**
 * The populations the mount cost is read at, which are the brief's own three.
 *
 * Five is a short session, twelve is a working one, and fifty is `MAX_BLOCK_INSTANCES`
 * itself: the shipped ceiling rather than a number near it, so the top row says what a
 * pane costs when the bound is what is holding it back. Each population is built in a
 * pane whose column was emptied first, so "at twelve" is the cost of twelve cards and not
 * of the seventeenth through the twenty-ninth.
 */
const B_POPULATIONS = [5, 12, 50];

/**
 * The most cards one pane draws, which is `MAX_BLOCK_INSTANCES` in `ui/src/terminal/WellB.tsx`.
 *
 * Written out again rather than imported, for the reason `reattach.e2e.ts` gives for its
 * banner strings: a shared constant would let both move together, and the claim that the
 * top population *is* the shipped ceiling would evaporate without anything failing. The
 * scenario asserts the product agrees.
 */
const B_CEILING = 50;

/**
 * Rows of output each Block prints, so a card has a body worth mounting.
 *
 * Nineteen, which is form A's own figure and for its reason: one short of twenty so the
 * Block's own prompt row makes it up. Using the same shape as row (2) is what lets the two
 * forms' figures be read beside each other at all.
 */
const B_ROWS_PER_BLOCK = 19;

/** What the form B hook's `before` established, for its scenarios to read. */
let bMethod = "";
let bPane = "";
let bHooked = false;
/** Set when scenario (4) starts a daemon, so the teardown stops the one it started. */
let bDaemonStarted = false;

/** Is the temporary form B measurement hook in this build? */
async function wellBHookPresent(): Promise<boolean> {
  return await browser.execute(function () {
    return typeof (window as unknown as { __tervinWellB?: unknown }).__tervinWellB === "object";
  });
}

/** Record one of form B's rows, and say in the run's log what it read. */
function recordB(measurement: number, title: string, reading: ReturnType<typeof taken>): void {
  appendWellRun({
    form: "b",
    measurement,
    title,
    measured_at: new Date().toISOString(),
    method: bMethod,
    reading,
  });
  console.log(`[well] B(${measurement}) ${title}: ${JSON.stringify(reading)}`);
}

/** The row is not taken because the hook this build does not carry is what it needs. */
function noBHook(measurement: number, title: string, needs: string): void {
  recordB(
    measurement,
    title,
    notTaken(
      `this build carries no window.__tervinWellB, and the reading needs ${needs}. The hook ` +
        `is the temporary instrument PERFORMANCE.md's form B method paragraph describes; it ` +
        `was reverted after the measured run.`,
    ),
  );
}

/**
 * The collector each card's mount effect writes into, emptied.
 *
 * Created from here rather than by the product, because the product does not have one:
 * `WellB.tsx` carried, for the measured run only, four `performance.now()` reads around
 * `term.open`, the WebGL addon and the write, and a push into this object. With the
 * instrument reverted the push is gone and this stays empty, which is what makes the rows
 * record themselves as not taken rather than as zero.
 */
async function resetMountProbe(): Promise<void> {
  await browser.execute(function () {
    (
      window as unknown as {
        __tervinWellBMounts?: { mounts: unknown[]; losses: unknown[] };
      }
    ).__tervinWellBMounts = { mounts: [], losses: [] };
  });
}

/** What every card's mount effect recorded since the last reset. */
async function readMountProbe(): Promise<{
  mounts: {
    paneId: string;
    blockId: string;
    rows: number;
    cols: number;
    blockRows: number;
    contentBytes: number;
    mode: string;
    webgl: string;
    canvases: number;
    openMs: number;
    addonMs: number;
    writeMs: number;
    totalMs: number;
    startedAt: number;
    finishedAt: number;
  }[];
  losses: { blockId: string; at: number }[];
}> {
  return await browser.execute(function () {
    const probe = (
      window as unknown as {
        __tervinWellBMounts?: { mounts: unknown[]; losses: unknown[] };
      }
    ).__tervinWellBMounts;
    return {
      mounts: (probe?.mounts ?? []) as never[],
      losses: (probe?.losses ?? []) as never[],
    };
  });
}

/**
 * What form B is drawing on one pane right now.
 *
 * The registry and the DOM again, and again because they answer different questions: the
 * registry says how many finished Blocks the pane is holding, and the DOM says how many of
 * them have a terminal with a canvas in it, which is the WebGL context count the ceiling
 * is really about.
 */
async function wellB(): Promise<{
  blocks: number;
  instances: number;
  collapsed: number;
  notes: number;
  cards: number;
  bodies: number;
  canvasesPerCard: number[];
  cardsOnWebgl: number;
  liveCanvases: number;
  liveRenderer: string;
  bufferLength: number;
  cols: number;
  rows: number;
  columnScrollTop: number;
  columnScrollHeight: number;
  columnClientHeight: number;
}> {
  return await browser.execute(function (paneId: string) {
    const hook = (
      window as unknown as {
        __tervinWellB: {
          blocksOn: (id: string) => { collapsed: boolean; content: string | null }[];
          instancesOn: (id: string) => unknown[];
          handles: Map<string, { term: import("@xterm/xterm").Terminal; renderer: string }>;
        };
      }
    ).__tervinWellB;
    const host = document.querySelector(`[data-pane="${paneId}"]`)!;
    const blocks = hook.blocksOn(paneId);
    const bodies = Array.from(host.querySelectorAll('[data-testid="well-b-instance"]'));
    // The card's own terminal is on the WebGL rung exactly while it has a canvas: xterm's
    // DOM renderer draws rows as elements and makes none, and `WebglAddon.dispose()`,
    // which is what a context loss runs, puts that renderer back and takes the canvas
    // away. So this count is the observation the ceiling question needs.
    const canvases = bodies.map((body) => body.querySelectorAll("canvas").length);
    const column = host.querySelector<HTMLElement>('[data-testid="well-b"]')?.parentElement ?? null;
    const held = hook.handles.get(paneId);
    const term = held?.term;
    const liveHost = term ? (term.element?.parentElement ?? null) : null;
    return {
      blocks: blocks.length,
      instances: hook.instancesOn(paneId).length,
      collapsed: blocks.filter((block) => block.collapsed).length,
      notes: host.querySelectorAll(".block-card-b-note").length,
      cards: host.querySelectorAll('[data-testid="well-b-block"]').length,
      bodies: bodies.length,
      canvasesPerCard: canvases,
      cardsOnWebgl: canvases.filter((count) => count > 0).length,
      liveCanvases: liveHost ? liveHost.querySelectorAll("canvas").length : -1,
      // What the *pane* is drawing with, as the pane itself records it. `Handles.renderer`
      // is set to "dom" by the pane's own `onContextLoss` handler, so this is the product's
      // own answer to the question Task 4 left open, and it is the pane's rather than a
      // card's: the cards are the newest contexts and the pane's is the oldest.
      liveRenderer: held?.renderer ?? "none",
      bufferLength: term ? term.buffer.active.length : -1,
      cols: term ? term.cols : -1,
      rows: term ? term.rows : -1,
      columnScrollTop: column ? column.scrollTop : -1,
      columnScrollHeight: column ? column.scrollHeight : -1,
      columnClientHeight: column ? column.clientHeight : -1,
    };
  }, bPane);
}

/**
 * Stamp the live shell's own input target, and answer with the selector for it.
 *
 * **This is a finding rather than a convenience, and it cost this spec a run.** Every pane
 * helper in `tests/e2e/pane.ts` addresses a pane's terminal as
 * `[data-pane="…"] .xterm-helper-textarea`, and on form A that is the pane's one terminal.
 * On form B a pane holds up to fifty-one, the cards come first in document order, and each
 * card's terminal has a helper textarea of its own: the selector resolves a *card*, and a
 * card is `disableStdin`, so twenty-five commands typed at it went nowhere and the shell
 * simply never ran them. What that looked like from the outside was a spec waiting three
 * minutes for a Block that was never asked for.
 *
 * So the live terminal is identified through the pane's own handles, which is the one
 * place that cannot be ambiguous, and marked with an attribute this file selects on.
 * Re-stamped after a relaunch, because that is a new terminal in a new page.
 */
async function markLiveTerminal(): Promise<void> {
  // Polled rather than read once: after a relaunch the pane is in the document before its
  // terminal is, and the two are separate frames.
  await browser.waitUntil(
    async () =>
      await browser.execute(function (paneId: string) {
        const hook = (
          window as unknown as {
            __tervinWellB?: {
              handles: Map<string, { term: import("@xterm/xterm").Terminal }>;
            };
          }
        ).__tervinWellB;
        const term = hook?.handles.get(paneId)?.term;
        const host = document.querySelector(`[data-pane="${paneId}"]`);
        // Without the hook there is no authoritative answer, and the first terminal in the
        // pane is the right one *while the column is empty*, which is the only moment this
        // branch is reached: a build carrying no hook records every row as not taken, and
        // the one line it still types is the prompt, before any Block has finished.
        const textarea =
          term?.element?.querySelector<HTMLTextAreaElement>(".xterm-helper-textarea") ??
          host?.querySelector<HTMLTextAreaElement>(".xterm-helper-textarea") ??
          null;
        if (!textarea) return false;
        textarea.setAttribute("data-well-live", "1");
        return true;
      }, bPane),
    {
      timeout: 60_000,
      interval: 250,
      timeoutMsg: `pane ${bPane} never had a live terminal to type into`,
    },
  );
}

/** The live shell's input target, whatever the column above it holds. See `markLiveTerminal`. */
function liveTextarea() {
  return $(`[data-pane="${bPane}"] [data-well-live="1"]`);
}

/** Type into the live shell of the form B pane. */
async function typeInLivePane(text: string): Promise<void> {
  await liveTextarea().addValue(text);
}

/** Run a command in the live shell of the form B pane. */
async function runInLivePane(command: string): Promise<void> {
  await typeInLivePane(`${command}\n`);
}

/**
 * Flush frames while waiting for something the page has to do.
 *
 * `browser.waitUntil` on its own polls a window that is not painting, and everything form
 * B does on a mount lands in a render callback. Four frames a poll is what makes the wait
 * a wait rather than a deadlock.
 */
async function pumpUntil(
  condition: () => Promise<boolean>,
  timeoutMs: number,
  timeoutMsg: string,
): Promise<void> {
  await browser.waitUntil(
    async () => {
      await pump(4);
      return await condition();
    },
    { timeout: timeoutMs, interval: 250, timeoutMsg },
  );
}

/** One search of a whole pane: what the keystroke cost, what the marks cost, and the hits. */
interface SearchRun {
  /** `searchInPane` itself, which is `findNext` on the live terminal and on every card. */
  directMs: number;
  /** Until every terminal's chunked highlight pass had reported, or null if one never did. */
  settledMs: number | null;
  found: boolean;
  liveHits: number;
  cardHits: number[];
  addons: number;
  attachedNow: number;
}

/**
 * Search the whole pane once, through the product's own `searchInPane`.
 *
 * Two round trips rather than one `executeAsync`: the timing that matters is taken inside
 * the page either way, and polling from here keeps the scenario off a command WebdriverIO
 * has deprecated and the plugin need not implement.
 */
async function searchOnce(needle: string): Promise<SearchRun> {
  const started = await browser.execute(
    function (paneId: string, query: string) {
      const hook = (
        window as unknown as {
          __tervinWellB: {
            handles: Map<string, { term: unknown; search: unknown }>;
            instancesOn: (id: string) => { term: unknown; search: unknown }[];
            attachSearch: (target: { term: unknown; search: unknown }) => {
              onDidChangeResults: (
                listener: (event: { resultIndex: number; resultCount: number }) => void,
              ) => { dispose: () => void };
            } | null;
            searchInPane: (id: string, query: string, forward?: boolean) => boolean;
            clearSearch: (id: string) => void;
          };
        }
      ).__tervinWellB;
      const w = window as unknown as {
        __wellSearch?: {
          counts: number[];
          reportedAt: number[];
          startedAt: number;
          subs: { dispose: () => void }[];
        };
      };
      for (const sub of w.__wellSearch?.subs ?? []) sub.dispose();
      hook.clearSearch(paneId);
      const live = hook.handles.get(paneId)!;
      const instances = hook.instancesOn(paneId);
      // Attached first and outside the timing, because the addon's constructor is a
      // one-off and the row is about what a keystroke costs. `searchInPane` attaches them
      // itself on its first call; doing it here is the same call, earlier.
      const targets = [live, ...instances];
      const addons = targets.map((target) => hook.attachSearch(target));
      const state = {
        counts: addons.map(() => -1),
        reportedAt: addons.map(() => -1),
        startedAt: 0,
        subs: [] as { dispose: () => void }[],
      };
      w.__wellSearch = state;
      addons.forEach((addon, index) => {
        if (!addon) return;
        state.subs.push(
          addon.onDidChangeResults((event) => {
            state.counts[index] = event.resultCount;
            state.reportedAt[index] = performance.now();
          }),
        );
      });

      state.startedAt = performance.now();
      const found = hook.searchInPane(paneId, query, true);
      return {
        directMs: performance.now() - state.startedAt,
        found,
        addons: addons.filter((addon) => addon !== null).length,
        attachedNow: targets.length,
      };
    },
    bPane,
    needle,
  );

  // The highlight pass is chunked behind timers inside each addon, so the counts are not
  // there when `findNext` returns. This waits for every terminal to have answered, which is
  // what the *pane* pays rather than what the keystroke does.
  let settled = { counts: [] as number[], settledMs: null as number | null };
  await browser
    .waitUntil(
      async () => {
        settled = await browser.execute(function () {
          const state = (
            window as unknown as {
              __wellSearch?: {
                counts: number[];
                reportedAt: number[];
                startedAt: number;
              };
            }
          ).__wellSearch;
          if (!state) return { counts: [], settledMs: null };
          const done = state.counts.every((count) => count >= 0);
          return {
            counts: state.counts.slice(),
            settledMs: done ? Math.max(...state.reportedAt) - state.startedAt : null,
          };
        });
        return settled.settledMs !== null;
      },
      { timeout: 30_000, interval: 100 },
    )
    .catch(() => {
      // Recorded as a refusal by the row rather than thrown: a highlight pass that never
      // reports is itself the reading.
    });
  await browser.execute(function () {
    const w = window as unknown as {
      __wellSearch?: { subs: { dispose: () => void }[] };
    };
    for (const sub of w.__wellSearch?.subs ?? []) sub.dispose();
    delete w.__wellSearch;
  });

  return {
    directMs: started.directMs,
    settledMs: settled.settledMs,
    found: started.found,
    liveHits: settled.counts[0] ?? -1,
    cardHits: settled.counts.slice(1),
    addons: started.addons,
    attachedNow: started.attachedNow,
  };
}

/**
 * Make sure the search addon's module has arrived before anything is timed.
 *
 * `attachSearch` answers null while the dynamic `import()` is still in flight, and
 * `searchInPane` treats that as "no match yet", which is honest in the product and useless
 * in a measurement: the first population of the sweep read six terminals, zero addons and
 * a zero-millisecond search. The fetch is kicked the way the product kicks it, by opening
 * the overlay, and then waited for.
 */
async function warmSearchAddon(): Promise<boolean> {
  await browser.keys([Key.Command, "f"]);
  await settle();
  await browser.keys([Key.Escape]);
  await settle();
  let ready = false;
  await browser
    .waitUntil(
      async () => {
        ready = await browser.execute(function (paneId: string) {
          const hook = (
            window as unknown as {
              __tervinWellB: {
                handles: Map<string, { term: unknown; search: unknown }>;
                attachSearch: (target: { term: unknown; search: unknown }) => unknown | null;
              };
            }
          ).__tervinWellB;
          const live = hook.handles.get(paneId);
          return live ? hook.attachSearch(live) !== null : false;
        }, bPane);
        return ready;
      },
      { timeout: 30_000, interval: 200 },
    )
    .catch(() => {
      // The row records `addons_attached` either way, which is what says whether this
      // worked; throwing here would lose the populations that follow.
    });
  return ready;
}

/** The route a person takes: Command-F, the needle typed, and the overlay's own answer. */
async function searchThroughTheOverlay(
  needle: string,
): Promise<{ said: string; ms: number } | null> {
  await browser.keys([Key.Command, "f"]);
  const field = await $('[aria-label="Find in terminal"]');
  try {
    await field.waitForDisplayed({
      timeout: 10_000,
      timeoutMsg: "the find overlay did not open",
    });
  } catch {
    // Null rather than a throw: this is the second half of a row whose first half is the
    // timing, and an overlay that will not open should not take the population's numbers
    // with it. The row prints the null.
    return null;
  }
  const at = Date.now();
  await field.setValue(needle);
  await pump(4);
  await settle();
  const said = await $('[role="search"] [role="status"]').getText();
  const ms = Date.now() - at;
  await browser.keys([Key.Escape]);
  await pump(4);
  await browser.execute(function (paneId: string) {
    (
      window as unknown as {
        __tervinWellB: { clearSearch: (id: string) => void };
      }
    ).__tervinWellB.clearSearch(paneId);
  }, bPane);
  return { said, ms };
}

/**
 * Put the window back if it went away, and say whether it had to.
 *
 * Here because one of these scenarios can genuinely end the application: fifty-one WebGL
 * contexts in one page is past what WebKit keeps, and the first run of scenario (3) at the
 * ceiling lost the whole process rather than a context. A spec that stops there records
 * nothing after it, and the rows below it are worth having.
 */
async function recoverApp(): Promise<boolean> {
  if (appPid() !== null) return false;
  await relaunchApp();
  await waitForWorkspace();
  await installFrameQueue();
  await openTerminalSurface();
  bPane = await keepOnlyOnePane();
  if (!bPane) bPane = await openScratchPane();
  await pump(8);
  bHooked = await wellBHookPresent();
  await resetMountProbe();
  await markLiveTerminal();
  console.log(`[well] the application had gone and was started again; pane ${bPane}`);
  return true;
}

/**
 * The panes the last session save recorded, with the supervisor's id for each.
 *
 * `reattach.e2e.ts` has the same reader, and it is written out again here rather than
 * exported from there for that file's own reason about shared constants: what the two
 * specs share is the workspace id and the shape, and a helper moved into `pane.ts` would
 * make the reattach spec's claim depend on this one's edits.
 */
async function savedPanes(): Promise<{ id: string; backendId?: string }[]> {
  const json = await ipc<string | null>("workspace_load", {
    id: "last-session",
  });
  if (!json) return [];
  return (JSON.parse(json) as { panes?: { id: string; backendId?: string }[] }).panes ?? [];
}

/**
 * When the last session save happened, as the snapshot records it.
 *
 * Read so a scenario can wait for a *new* save rather than for a condition an older one
 * already satisfies. `reattach.e2e.ts` gives the whole argument: the first save after a
 * restore lands while the panes are still being drawn, so a poll that started immediately
 * after would answer out of the save before it.
 */
async function savedAt(): Promise<string> {
  const json = await ipc<string | null>("workspace_load", {
    id: "last-session",
  });
  if (!json) return "";
  return (JSON.parse(json) as { savedAt?: string }).savedAt ?? "";
}

/** Where vi-mode's cursor is on the form B pane, and where the live viewport is. */
async function scrollbackState(): Promise<{
  cursor: { row: number; col: number } | null;
  viewportY: number;
}> {
  return await browser.execute(function (paneId: string) {
    const hook = (
      window as unknown as {
        __tervinWellB: {
          scrollbackCursor: (id: string) => { row: number; col: number } | null;
          handles: Map<string, { term: import("@xterm/xterm").Terminal }>;
        };
      }
    ).__tervinWellB;
    const term = hook.handles.get(paneId)!.term;
    return {
      cursor: hook.scrollbackCursor(paneId),
      viewportY: term.buffer.active.viewportY,
    };
  }, bPane);
}

/** Empty the pane's column and its scrollback, so the next population starts from nothing. */
async function emptyTheWell(): Promise<void> {
  await browser.execute(function (paneId: string) {
    const hook = (
      window as unknown as {
        __tervinWellB: {
          disposeWell: (id: string) => void;
          handles: Map<string, { term: import("@xterm/xterm").Terminal }>;
        };
      }
    ).__tervinWellB;
    hook.disposeWell(paneId);
    // The live buffer too, because the population's cost is what is being read and a
    // pane carrying the last four populations' rows would put their memory in it.
    hook.handles.get(paneId)?.term.clear();
  }, bPane);
  await pump(4);
}

/**
 * Commands per chunk.
 *
 * Ten rather than form A's twenty-five, because each of these makes a terminal: the pane
 * has to keep up with the column as well as with the shell, and a chunk is what bounds a
 * dropped character to the chunk that dropped it.
 */
const B_BLOCK_CHUNK = 10;

/** Type `count` commands into the form B pane's live shell and wait until every card mounts. */
async function makeBBlocks(count: number, tag: string): Promise<number> {
  const started = Date.now();
  const before = (await wellB()).blocks;
  for (let first = 1; first <= count; first += B_BLOCK_CHUNK) {
    const last = Math.min(first + B_BLOCK_CHUNK - 1, count);
    let typed = "";
    for (let k = first; k <= last; k++) typed += `seq ${B_ROWS_PER_BLOCK} ; : ${tag}-${k}\n`;
    await typeInLivePane(typed);
    const want = Math.min(before + last, B_CEILING);
    await pumpUntil(
      async () => (await wellB()).blocks >= want,
      240_000,
      `the column never reached ${want} cards while ${tag}-${first} to ${tag}-${last} ran`,
    );
  }
  // Waited for by the *last* command, matched whole, which is form A's own argument: a
  // card appearing is the weak claim, and the one that matters is that the shell ran the
  // line that was typed rather than a line the terminal dropped a character from.
  await waitForBlock(`seq ${B_ROWS_PER_BLOCK} ; : ${tag}-${count}`, 60_000);
  const expected = Math.min(before + count, B_CEILING);
  // Every card *published*, which is a stronger wait than every Block finished: a card
  // enters the registry from inside its own `term.write` callback, so a count taken at the
  // Block's end is a count of cards that may still be draining.
  await pumpUntil(
    async () => (await wellB()).instances >= expected,
    240_000,
    `${expected} cards never mounted for ${tag}`,
  );
  return Date.now() - started;
}

/**
 * Put the well on one of its two forms, through the control the owner uses.
 *
 * Settings, Appearance, the segmented control under "Draw a Block as", clicked. Not a
 * store write: the switch is half of what this task ships, and driving it here is the one
 * place its sentence and its notice are read in the running window rather than in jsdom.
 * The sentence is returned so the row can carry it.
 */
async function chooseWellForm(form: "a" | "b"): Promise<{ label: string; why: string }> {
  const label = form === "a" ? "Decorations" : "One terminal each";
  await browser.keys([Key.Command, "5"]);
  const nav = await $('[data-testid="settings-nav-appearance"]');
  await nav.waitForExist({
    timeout: 20_000,
    timeoutMsg: "⌘5 did not reach Settings",
  });
  await nav.click();

  const tabs = await $$('[role="tab"]').getElements();
  let clicked = false;
  for (const tab of tabs) {
    if ((await tab.getText()).trim() !== label) continue;
    await tab.click();
    clicked = true;
    break;
  }
  if (!clicked) throw new Error(`Settings offers no well form called "${label}"`);
  await settle();

  const said = await browser.execute(function (wanted: string) {
    const found = Array.from(document.querySelectorAll('[role="tab"]')).find(
      (tab) => (tab.textContent ?? "").trim() === wanted,
    );
    // The row's own sentence, which `ChoiceRow` draws under the segments rather than in a
    // tooltip, read from the running window so the published sentence is the one on screen
    // and not the one in the source. The last `.meta` in the row: the first is the label
    // the row leads with, and the sentence is a sibling of the segmented control.
    const row = found?.closest<HTMLElement>(".row") ?? null;
    const metas = row ? Array.from(row.querySelectorAll<HTMLElement>(".meta")) : [];
    return {
      selected: found?.getAttribute("aria-selected") ?? "missing",
      why: (metas[metas.length - 1]?.textContent ?? "").trim(),
      hint: (row?.parentElement?.querySelector(".meta")?.textContent ?? "").trim(),
    };
  }, label);
  expect(said.selected).toBe("true");

  await openTerminalSurface();
  return { label, why: said.why };
}

describe("The glass well, form B, measured", () => {
  before(async () => {
    await waitForWorkspace();
    // Before the Terminal surface, for the reason the form A hook's `before` gives: a
    // terminal that asked for a frame before the queue existed is wedged behind a callback
    // WebKit will never run.
    await installFrameQueue();
    await openTerminalSurface();
    await clearRendererState();
    await browser.execute(function () {
      localStorage.setItem("tervin.renderer.force", "webgl");
    });
    // Pinned before the cards exist rather than before the pane does, and that is the
    // difference this form makes: `chooseRenderer` runs once per *card* here, so the rung
    // a card lands on is decided fifty times in a session rather than once.
    bPane = await keepOnlyOnePane();
    if (!bPane) bPane = await openScratchPane();
    await pump(8);
    bHooked = await wellBHookPresent();
    await resetMountProbe();
    await markLiveTerminal();

    const chosen = await chooseWellForm("b");
    console.log(`[well] the switch says: ${chosen.why}`);
    const seen = await visibility();
    bMethod = methodLine({
      machine: machineLine(),
      commit: headCommit(),
      xterm: xtermVersion(),
      renderer: "webgl",
      note:
        `document.visibilityState ${seen.state}, screen locked ${String(seen.screenLocked)}, ` +
        `${seen.framesInAnIdleSecond} animation frames in an idle second, so frames are ` +
        `pumped by the harness` +
        (bHooked
          ? "; a temporary window.__tervinWellB in TerminalPane.tsx and four marks in " +
            "WellB.tsx, both reverted after the run"
          : ""),
    });
    console.log(`[well] ${bMethod}`);
    recordB(0, "the window and the switch every row below was read on", taken({ ...seen, chosen }));
    // The same prompt form A's rows were read under, so a card's first row carries no
    // hostname and no path out of the machine that took it.
    await runInLivePane("PROMPT='tervin %# '");
    await waitForBlock("PROMPT='tervin %# '", 60_000);
    await pump(4);
  });

  after(async () => {
    // The daemon scenario's own leavings first, because everything below assumes a window
    // that is answering, and this is true whether or not one is.
    if (bDaemonStarted) daemonCommand("stop");
    // And nothing below is possible without an application. A scenario here can genuinely
    // end one, and the renderer pin is the reason this is a relaunch rather than a return:
    // `localStorage` for this page lives in the developer's own WebKit store, shared by
    // every build with the application's identifier, so a pin left behind would put the
    // owner's next launch on it. That is the ledger's finding 8, and it is worth starting
    // a window to undo.
    try {
      // **Inside the guarded block, not before it.** This used to sit in a `try/catch` of
      // its own that returned on failure, which walked out of the hook past the `finally`
      // below: on the one path where the window had gone, neither the renderer pin nor the
      // animation frame was put back, while the comment there said "unconditional". A
      // window that cannot be started again is exactly the run where those two matter
      // most. Form A's teardown has the same shape and this now matches it.
      await recoverApp();
      await clearRendererState();
      // And the setting goes back to the default, so the next spec in a run does not
      // photograph a window this one put on the second prototype. Through the control
      // again, which is also the second half of the switch's claim: it is not a one-way
      // door while the two are being compared.
      try {
        await chooseWellForm("a");
      } catch {
        // A window that cannot reach Settings is one this hook cannot fix, and the frame
        // queue below matters more than the setting does.
      }
      for (let attempt = 0; attempt < 6; attempt++) {
        const open = await paneIds();
        if (open.length <= 1) break;
        await browser.keys([Key.Command, "w"]);
        await browser.waitUntil(async () => (await paneIds()).length < open.length, {
          timeout: 20_000,
          timeoutMsg: "⌘W did not close a pane this spec opened",
        });
      }
    } finally {
      // Unconditional and in a `finally`, exactly as form A's teardown is, and for the
      // same measured reason: `installFrameQueue` runs in `before` on every build, so a
      // window left with a queue nobody flushes is a window whose terminals never render.
      const restored = await browser.execute(function () {
        const w = window as unknown as {
          __pump?: unknown;
          __nativeRaf?: typeof requestAnimationFrame;
          __nativeCaf?: typeof cancelAnimationFrame;
          __idle?: { stop: boolean };
          __tervinWellBMounts?: unknown;
        };
        if (w.__nativeRaf) window.requestAnimationFrame = w.__nativeRaf;
        if (w.__nativeCaf) window.cancelAnimationFrame = w.__nativeCaf;
        if (w.__idle) w.__idle.stop = true;
        delete w.__pump;
        delete w.__tervinWellBMounts;
        return {
          installed: w.__nativeRaf !== undefined,
          rafIsTheOriginal: window.requestAnimationFrame === w.__nativeRaf,
          cafIsTheOriginal: window.cancelAnimationFrame === w.__nativeCaf,
          queueGone: w.__pump === undefined,
        };
      });

      // And the keyboard goes back into a terminal. Settings takes DOM focus to a
      // navigation button, and a spec that ran after this one would find no focused pane;
      // form A's teardown documents the run where that happened.
      const survivor = (await paneIds())[0];
      if (survivor) {
        const textarea = await $(`[data-pane="${survivor}"] .xterm-helper-textarea`);
        if (await textarea.isExisting()) {
          await textarea.click();
          await browser.waitUntil(
            async () =>
              (await $$(`[data-pane="${survivor}"] .xterm.focus`).getElements()).length === 1,
            {
              timeout: 20_000,
              timeoutMsg: `the surviving pane ${survivor} would not take the keyboard back`,
            },
          );
        }
      }

      expect(restored.installed).toBe(true);
      expect(restored.rafIsTheOriginal).toBe(true);
      expect(restored.cafIsTheOriginal).toBe(true);
      expect(restored.queueGone).toBe(true);
    }
  });

  it("(1) opens a terminal per finished Block, and this is what each one costs", async function () {
    // **No `this.timeout()` here, and that is a fact about this harness rather than a
    // preference.** The bound a scenario runs under is `mochaOpts.timeout` in
    // `wdio.conf.ts`, and a call at the top of a test does not raise it: row (4) called
    // one for forty minutes and was stopped at 181 seconds with a bare `Error: Timeout`
    // and no row recorded, which is what moved that setting from three minutes to ten.
    // A scenario that needs longer is argued for there, where the number actually is.
    if (!bHooked) {
      noBHook(
        1,
        "the per-instance mount cost at 5, 12 and 50 finished Blocks",
        "the four marks WellB.tsx carried around term.open, the WebGL addon and the write",
      );
      return;
    }

    const idle = residentKib();
    const sweep: {
      population: number;
      run: number;
      typedMs: number;
      mounts: number;
      openMs: number[];
      addonMs: number[];
      writeMs: number[];
      totalMs: number[];
      contentBytes: number[];
      /** First `term.open` to last row drained, which is what building the column took. */
      columnWallMs: number;
      frameMs: number;
      frameCallbacks: number;
      rssKib: number;
      state: Awaited<ReturnType<typeof wellB>>;
      losses: { blockId: string; at: number }[];
    }[] = [];

    // The same guard the search row carries, and for the same measured reason: fifty-one
    // WebGL contexts in one page is past what WebKit keeps, and a window that goes away
    // here would take every population with it rather than the one it was on.
    let stoppedAt: {
      population: number;
      run: number;
      reason: string;
      appAlive: boolean;
    } | null = null;
    outer: for (const population of B_POPULATIONS) {
      for (let run = 0; run < RUNS; run++) {
        try {
          await emptyTheWell();
          await resetMountProbe();
          const typedMs = await makeBBlocks(population, `b${population}r${run}`);
          // One frame after the population has landed: the mounts above are `term.open`
          // and the write, and this is the first flush that draws what they made.
          const frame = (await pump(1))[0]!;
          const probe = await readMountProbe();
          const mine = probe.mounts.filter((mount) => mount.paneId === bPane);
          const state = await wellB();
          sweep.push({
            population,
            run,
            typedMs,
            mounts: mine.length,
            openMs: mine.map((m) => m.openMs),
            addonMs: mine.map((m) => m.addonMs),
            writeMs: mine.map((m) => m.writeMs),
            totalMs: mine.map((m) => m.totalMs),
            contentBytes: mine.map((m) => m.contentBytes),
            // Wall clock rather than the sum of the per-card figures, because the cards'
            // writes interleave: each one's callback waits behind whatever else the page
            // was draining, so adding them up counts the same milliseconds several times.
            columnWallMs:
              mine.length > 0
                ? Math.max(...mine.map((m) => m.finishedAt)) -
                  Math.min(...mine.map((m) => m.startedAt))
                : 0,
            frameMs: frame.ms,
            frameCallbacks: frame.callbacks,
            rssKib: residentKib().kib,
            state,
            losses: probe.losses,
          });
          console.log(
            `[well] form B, ${population} Blocks, run ${run + 1}: ${mine.length} mounts, ` +
              `open ${mine.length > 0 ? median(mine.map((m) => m.openMs)).toFixed(2) : "none"} ms, ` +
              `write ${mine.length > 0 ? median(mine.map((m) => m.writeMs)).toFixed(2) : "none"} ms, ` +
              `${state.cardsOnWebgl}/${state.bodies} cards on WebGL, live pane on ` +
              `${state.liveRenderer}`,
          );
        } catch (error) {
          stoppedAt = {
            population,
            run,
            reason: error instanceof Error ? error.message : String(error),
            appAlive: appPid() !== null,
          };
          console.log(
            `[well] form B, ${population} Blocks, run ${run + 1} stopped: ${stoppedAt.reason}`,
          );
          break outer;
        }
      }
    }

    /** Every per-card figure of one kind at one population, across the runs. */
    const across = (population: number, of: (row: (typeof sweep)[number]) => number[]): number[] =>
      sweep.filter((row) => row.population === population).flatMap(of);

    const byPopulation = B_POPULATIONS.filter((population) =>
      sweep.some((row) => row.population === population),
    ).map((population) => {
      const rows = sweep.filter((row) => row.population === population);
      return {
        population,
        runs: rows.length,
        // Per card, across every run at this population: the register the row publishes.
        open_ms: spread(across(population, (row) => row.openMs)),
        addon_ms: spread(across(population, (row) => row.addonMs)),
        write_ms: spread(across(population, (row) => row.writeMs)),
        total_ms: spread(across(population, (row) => row.totalMs)),
        // And per population rather than per card: what the whole column cost to build,
        // which is the number a person waiting for it would feel. Wall clock, from the
        // first card's `term.open` to the last card's rows draining.
        column_ms: spread(rows.map((row) => row.columnWallMs)),
        first_frame_ms: spread(rows.map((row) => row.frameMs)),
        rss_kib: spread(rows.map((row) => row.rssKib)),
        cards_on_webgl: rows.map((row) => row.state.cardsOnWebgl),
        canvases_per_card: rows.map((row) => row.state.canvasesPerCard.join(",")),
        context_losses: rows.map((row) => row.losses.length),
        buffer_lines: rows.map((row) => row.state.bufferLength),
        content_bytes: spread(across(population, (row) => row.contentBytes)),
      };
    });

    const atTheCeiling = sweep.filter((row) => row.population === B_CEILING);
    if (sweep.length === 0) {
      recordB(
        1,
        "the per-instance mount cost at 5, 12 and 50 finished Blocks",
        notTaken(
          `no population could be built: the sweep stopped at ${stoppedAt?.population ?? 0} ` +
            `Blocks with "${stoppedAt?.reason ?? "no reason recorded"}"`,
          { stopped_at: stoppedAt },
        ),
      );
      await recoverApp();
      expect(sweep.length).toBeGreaterThan(0);
      return;
    }
    recordB(
      1,
      "the per-instance mount cost at 5, 12 and 50 finished Blocks",
      taken({
        stopped_at: stoppedAt,
        populations: B_POPULATIONS,
        ceiling: B_CEILING,
        rows_per_block: B_ROWS_PER_BLOCK,
        runs: RUNS,
        idle_rss_kib: idle.kib,
        idle_processes: idle.counted,
        by_population: byPopulation,
        // The WebGL question the ceiling exists for, answered at the ceiling.
        at_the_ceiling: {
          cards: atTheCeiling.map((row) => row.state.bodies),
          on_webgl: atTheCeiling.map((row) => row.state.cardsOnWebgl),
          live_pane_canvases: atTheCeiling.map((row) => row.state.liveCanvases),
          context_loss_events: atTheCeiling.map((row) => row.losses.length),
          lost_blocks: atTheCeiling.flatMap((row) => row.losses.map((loss) => loss.blockId)),
        },
        sweep,
      }),
    );

    await recoverApp();
    // Deliberately weak, as row (2) of form A is: the scenario exists to produce numbers a
    // person reads. What is asserted is that the population was really built and that the
    // bound is the product's rather than this file's.
    expect(sweep.every((row) => row.mounts > 0)).toBe(true);
    // The ceiling's own claim needs its population to exist first. `every` on an empty
    // array is true, so a sweep that stopped before it reached fifty would have passed
    // this line while proving nothing about `MAX_BLOCK_INSTANCES` at all. Either the
    // populations were all built, or the row says which one stopped it and why.
    if (stoppedAt === null) {
      expect(atTheCeiling.length).toBe(RUNS);
      expect(atTheCeiling.every((row) => row.state.blocks === B_CEILING)).toBe(true);
    } else {
      expect(stoppedAt.reason.length).toBeGreaterThan(0);
    }
  });

  it("(2) leaves every row in the live terminal, and vi-mode walks across the boundary", async function () {
    // The bound is `mochaOpts.timeout` rather than a call here; see form B's row (1).
    // Before the hook is asked about, because a window that went away in the row above
    // has no hook and no answer to any other question either.
    await recoverApp();
    if (!bHooked) {
      noBHook(
        2,
        "vi-mode scrollback across the boundary between the cards and the live terminal",
        "the mode's own cursor position",
      );
      return;
    }

    // A population with a needle in the oldest Block, so "the live terminal still holds
    // every row" is a claim about a row that is behind fifty cards rather than about the
    // buffer's length.
    await emptyTheWell();
    const tag = `vi${Date.now().toString(36)}`;
    await runInLivePane(`printf '${tag}-oldest\\n'`);
    await waitForBlock(`printf '${tag}-oldest\\n'`, 60_000);
    await makeBBlocks(B_CEILING - 1, tag);
    await pump(4);

    const before = await wellB();
    // Where the oldest Block's output is in the live terminal, read out of the buffer
    // rather than assumed. A card holding it is not the claim; the live terminal holding
    // it is, because that is what vi-mode, search across panes and the replay all read.
    const inTheLiveBuffer = await browser.execute(
      function (paneId: string, needle: string) {
        const hook = (
          window as unknown as {
            __tervinWellB: {
              handles: Map<string, { term: import("@xterm/xterm").Terminal }>;
            };
          }
        ).__tervinWellB;
        const term = hook.handles.get(paneId)!.term;
        const buffer = term.buffer.active;
        const rows: number[] = [];
        for (let line = 0; line < buffer.length; line++) {
          const text = buffer.getLine(line)?.translateToString(true) ?? "";
          if (text.includes(needle)) rows.push(line);
        }
        return {
          rows,
          length: buffer.length,
          viewportY: buffer.viewportY,
          cursorRow: buffer.baseY + buffer.cursorY,
        };
      },
      bPane,
      `${tag}-oldest`,
    );

    // What the window actually received, at the earliest listener there is.
    //
    // Not diagnostics for their own sake: a mode that does not come on and a chord that
    // never arrived look identical from the outside, and the difference is whether the row
    // is about the product or about the harness. `true` for the capture phase, so this
    // sees the press before `App.tsx`'s own window listener consumes it.
    await browser.execute(function () {
      const w = window as unknown as {
        __wellKeys?: { seen: unknown[]; off?: () => void };
      };
      w.__wellKeys?.off?.();
      const state: { seen: unknown[]; off?: () => void } = { seen: [] };
      const listener = (event: KeyboardEvent): void => {
        if (state.seen.length > 40) return;
        const target = event.target as Element | null;
        state.seen.push({
          key: event.key,
          code: event.code,
          meta: event.metaKey,
          shift: event.shiftKey,
          alt: event.altKey,
          ctrl: event.ctrlKey,
          target: target
            ? `${target.tagName.toLowerCase()}.${
                typeof target.className === "string" ? target.className.trim() : ""
              }`
            : "nothing",
        });
      };
      window.addEventListener("keydown", listener, true);
      state.off = () => window.removeEventListener("keydown", listener, true);
      w.__wellKeys = state;
    });

    // A control chord first, and it is what makes the reading below mean anything.
    // ⌘F is two keys where the mode's chord is three, it is `global` where the mode's is
    // `terminal`, and it has an effect this scenario can see. A window where neither
    // arrives is an instrument that cannot press a chord; a window where this one arrives
    // and the other does not is a fact about the two chords rather than about the harness.
    await browser.keys([Key.Command, "f"]);
    await settle();
    const controlChord = await $('[aria-label="Find in terminal"]').isExisting();
    if (controlChord) {
      await browser.keys([Key.Escape]);
      await settle();
    }

    // The mode, entered the way a person enters it. ⇧⌘Space is its one binding and
    // everything after it is a bare key `lib/scrollback.ts` answers before the keymap.
    //
    // `Key.Space` rather than a literal " ": WebDriver has a key code for the space bar,
    // and a chord array carrying a bare space is a chord whose key half the driver has to
    // guess at. Both orders are tried, because the control above says the modifiers are
    // where this comes apart and the order they are pressed in is the only thing about a
    // three-key chord this side can vary.
    const chordAttempts: { how: string; entered: boolean }[] = [];
    let entered = await scrollbackState();
    for (const attempt of [
      {
        how: "command, shift, space",
        keys: [Key.Command, Key.Shift, Key.Space],
      },
      {
        how: "shift, command, space",
        keys: [Key.Shift, Key.Command, Key.Space],
      },
    ]) {
      if (entered.cursor !== null) break;
      await browser.keys(attempt.keys);
      await settle();
      entered = await scrollbackState();
      chordAttempts.push({
        how: attempt.how,
        entered: entered.cursor !== null,
      });
    }

    // And if no spelling of the chord arrived, the mode is turned on through the action the
    // chord dispatches, which is the product's own `toggleScrollback` and the same call
    // `App.tsx` makes. **The motions below are still real keystrokes**: `scrollbackKey`
    // runs on every keydown before the keymap is consulted, and `k` is a bare key with no
    // modifier for the driver to lose. So what this substitutes for is the entry chord and
    // nothing else, and the row says which route it took.
    let enteredThroughTheAction = false;
    if (entered.cursor === null) {
      const outcome = await browser.execute(function (paneId: string) {
        return (
          window as unknown as {
            __tervinWellB: {
              toggleScrollback: (id: string) => {
                kind: string;
                reason?: string;
              };
            };
          }
        ).__tervinWellB.toggleScrollback(paneId);
      }, bPane);
      await pump(4);
      entered = await scrollbackState();
      enteredThroughTheAction = entered.cursor !== null;
      chordAttempts.push({
        how: `toggleScrollback answered ${outcome.kind}`,
        entered: enteredThroughTheAction,
      });
    }

    // Far enough up to be inside rows a card above is also drawing. The oldest Block is
    // about a thousand rows back, so this walks a chunk of that rather than all of it: the
    // claim is that the mode crosses the boundary, not that `k` can reach line zero.
    const STEPS = 120;
    await browser.keys(new Array(STEPS).fill("k"));
    // Read before a frame is pumped as well as after, because the two can disagree and the
    // difference is not the product's. `showScrollback` scrolls the live viewport to keep
    // the mode's cursor on screen, synchronously, on every motion; xterm 6.0 draws that
    // viewport as a scrollable DOM element whose `scrollTop` is synced in a render
    // callback, and this window renders only when the harness asks. So the position before
    // the flush is what the mode set, and the position after it is what a frame left.
    const walkedBeforeAFrame = await scrollbackState();
    await pump(4);
    const walked = await browser.execute(function (paneId: string) {
      const hook = (
        window as unknown as {
          __tervinWellB: {
            scrollbackCursor: (id: string) => { row: number; col: number } | null;
            handles: Map<string, { term: import("@xterm/xterm").Terminal }>;
            blocksOn: (id: string) => { rows: number }[];
          };
        }
      ).__tervinWellB;
      const term = hook.handles.get(paneId)!.term;
      const buffer = term.buffer.active;
      const cursor = hook.scrollbackCursor(paneId);
      const host = document.querySelector(`[data-pane="${paneId}"]`)!;
      const column =
        host.querySelector<HTMLElement>('[data-testid="well-b"]')?.parentElement ?? null;
      return {
        cursor,
        viewportY: buffer.viewportY,
        // What is on the row the mode's cursor is on, which is how a reader tells whether
        // it walked into a finished Block's output or into blank rows.
        onTheRow:
          cursor === null ? "" : (buffer.getLine(cursor.row)?.translateToString(true) ?? "").trim(),
        columnScrollTop: column ? column.scrollTop : -1,
        columnScrollHeight: column ? column.scrollHeight : -1,
        cards: host.querySelectorAll('[data-testid="well-b-block"]').length,
      };
    }, bPane);

    await browser.keys([Key.Escape]);
    await pump(4);
    const left = await browser.execute(function (paneId: string) {
      const hook = (
        window as unknown as {
          __tervinWellB: {
            scrollbackCursor: (id: string) => { row: number } | null;
          };
        }
      ).__tervinWellB;
      return hook.scrollbackCursor(paneId);
    }, bPane);
    const pressed = await browser.execute(function () {
      const w = window as unknown as {
        __wellKeys?: { seen: unknown[]; off?: () => void };
      };
      const seen = w.__wellKeys?.seen.slice() ?? [];
      w.__wellKeys?.off?.();
      delete w.__wellKeys;
      return seen;
    });

    recordB(
      2,
      "vi-mode scrollback across the boundary between the cards and the live terminal",
      taken({
        cards: before.cards,
        instances: before.instances,
        live_buffer_lines: before.bufferLength,
        // The half of the row that does not need the mode at all, and the one the ruling
        // is about: nothing was removed from the live terminal, so the oldest Block's
        // output is in it as well as in the card fifty rows up the column.
        oldest_block_still_in_the_live_buffer: inTheLiveBuffer.rows.length > 0,
        oldest_block_rows_in_the_live_buffer: inTheLiveBuffer.rows,
        live_cursor_row: inTheLiveBuffer.cursorRow,
        // The column is a scroll box of its own above the live terminal, so the live
        // terminal's own viewport and the column's scroll are two different positions.
        // Whether that reads as one surface is the owner's call and these are under it.
        column_scroll_before: {
          top: before.columnScrollTop,
          height: before.columnScrollHeight,
          client: before.columnClientHeight,
        },
        column_scroll_after: {
          top: walked.columnScrollTop,
          height: walked.columnScrollHeight,
        },
        column_moved_with_the_cursor: walked.columnScrollTop !== before.columnScrollTop,
        vi_mode:
          entered.cursor === null
            ? notTaken(
                "no spelling of ⇧⌘Space turned vi-mode scrollback on and neither did the " +
                  "action behind it, so there was no cursor to walk across the boundary " +
                  "with. Every keydown the window received at the capture phase is under " +
                  "`observed`, with the two-key control chord's result beside them.",
                {
                  entered,
                  steps: STEPS,
                  walked,
                  keydowns: pressed,
                  walked_before_a_frame: walkedBeforeAFrame,
                  chord_attempts: chordAttempts,
                  control_chord_opened_the_find_overlay: controlChord,
                  left_the_mode: left === null,
                },
              )
            : {
                entered,
                steps: STEPS,
                walked,
                keydowns: pressed,
                walked_before_a_frame: walkedBeforeAFrame,
                chord_attempts: chordAttempts,
                // **How the mode was turned on.** False means the chord arrived; true
                // means it did not and the action behind it was called instead, which is
                // the harness's limit rather than the product's. The motions are real
                // keystrokes either way: `scrollbackKey` sees every keydown before the
                // keymap does, and `k` carries no modifier for the driver to lose.
                entered_through_the_action_rather_than_the_chord: enteredThroughTheAction,
                control_chord_opened_the_find_overlay: controlChord,
                rows_walked: walked.cursor ? entered.cursor.row - walked.cursor.row : null,
                left_the_mode: left === null,
              },
      }),
    );

    // The ruling, asserted rather than described: nothing is removed from the live
    // terminal, so the oldest Block's output is in it as well as in its card.
    expect(inTheLiveBuffer.rows.length).toBeGreaterThan(0);
    expect(before.instances).toBeGreaterThan(0);
  });

  it("(3) searches the live terminal and every card, and counts each row twice", async function () {
    // The bound is `mochaOpts.timeout` rather than a call here; see form B's row (1).
    await recoverApp();
    if (!bHooked) {
      noBHook(
        3,
        "search across the live terminal and the cards",
        "the pane's own searchInPane and each card's search addon",
      );
      return;
    }

    // The addon's module first, because a search that has not got one is not a slow
    // search: it is no search, and it reads as nought milliseconds.
    const addonReady = await warmSearchAddon();

    const sweep: {
      population: number;
      needle: string;
      state: Awaited<ReturnType<typeof wellB>>;
      runs: SearchRun[];
      overlay: { said: string; ms: number } | null;
    }[] = [];
    /** The population the sweep did not finish, and what stopped it. */
    let stoppedAt: {
      population: number;
      reason: string;
      appAlive: boolean;
    } | null = null;

    // The same three populations the mount cost is read at, smallest first, so a window
    // that cannot survive the largest has still answered for the two below it. That
    // ordering is not tidiness: the first run of this scenario at fifty cards took the
    // whole application down mid-search, and a sweep that started there would have
    // published nothing at all.
    for (const population of B_POPULATIONS) {
      try {
        await emptyTheWell();
        const tag = `s${population}x${Date.now().toString(36)}`;
        await makeBBlocks(population, tag);
        const state = await wellB();
        // The tag is on the command line of every Block, so it is on one row of every card
        // *and* on the same row of the live terminal. That duplication is the finding
        // rather than a flaw in the needle: the phase's ruling is that the rows are copied
        // and not moved, and a pane-wide count is what that costs a person searching.
        const runs: SearchRun[] = [];
        for (let run = 0; run < RUNS; run++) {
          runs.push(await searchOnce(tag));
          await pump(2);
        }
        const overlay = await searchThroughTheOverlay(tag);
        sweep.push({ population, needle: tag, state, runs, overlay });
        console.log(
          `[well] form B, search at ${population} cards: ` +
            `${runs[runs.length - 1]!.liveHits} live hits, ` +
            `${runs[runs.length - 1]!.cardHits.reduce((sum, n) => sum + Math.max(n, 0), 0)} card ` +
            `hits, first hit ${median(runs.map((r) => r.directMs)).toFixed(1)} ms`,
        );
      } catch (error) {
        // The application going away is a reading rather than an accident here, so the
        // sweep stops and says where. See the row's own `stopped_at`.
        stoppedAt = {
          population,
          reason: error instanceof Error ? error.message : String(error),
          appAlive: appPid() !== null,
        };
        console.log(`[well] form B, search at ${population} cards stopped: ${stoppedAt.reason}`);
        break;
      }
    }

    const rows = sweep.map((row) => {
      const last = row.runs[row.runs.length - 1]!;
      const cardHits = last.cardHits.reduce((sum, count) => sum + Math.max(count, 0), 0);
      return {
        population: row.population,
        cards: row.state.cards,
        instances: row.state.instances,
        terminals_searched: last.attachedNow,
        addons_attached: last.addons,
        live_renderer: row.state.liveRenderer,
        cards_on_webgl: row.state.cardsOnWebgl,
        live_hits: last.liveHits,
        card_hits_total: cardHits,
        card_hits: last.cardHits,
        hits_across_the_pane: last.liveHits + cardHits,
        found: row.runs.every((run) => run.found),
        // What a keystroke costs: `findNext` on the live terminal and on every card.
        first_hit_ms: spread(row.runs.map((run) => run.directMs)),
        // And what the pane costs: every terminal's chunked highlight pass finishing.
        all_marks_ms: row.runs.every((run) => run.settledMs !== null)
          ? spread(row.runs.map((run) => run.settledMs!))
          : notTaken(
              "at least one run's highlight pass had not reported for every terminal " +
                "within thirty seconds",
              row.runs.map((run) => run.settledMs),
            ),
        overlay: row.overlay,
        runs: row.runs,
      };
    });

    recordB(
      3,
      "search across the live terminal and the cards",
      rows.length === 0
        ? notTaken(
            `no population could be searched: the sweep stopped at ${stoppedAt?.population ?? 0} ` +
              `cards with "${stoppedAt?.reason ?? "no reason recorded"}"`,
            { stopped_at: stoppedAt },
          )
        : taken({
            populations: B_POPULATIONS,
            runs: RUNS,
            search_addon_loaded_before_the_first_reading: addonReady,
            needle_is_on_every_command_line: true,
            by_population: rows,
            stopped_at: stoppedAt,
          }),
    );

    // A window that went away takes the rest of the spec with it unless it is put back.
    await recoverApp();
    expect(rows.length).toBeGreaterThan(0);
  });

  it("(4) shows a TUI in the live terminal, and a reattach replays into it and not into a card", async function () {
    // The bound is `mochaOpts.timeout` rather than a call here; see form B's row (1).
    await recoverApp();
    if (!bHooked) {
      noBHook(
        4,
        "the reattach replay and a TUI opening mid-Block",
        "the pane's own terminal and the card registry",
      );
      return;
    }

    // --- the TUI, first, because it needs the window this scenario is about to restart.
    await emptyTheWell();
    const tuiTag = `tui${Date.now().toString(36)}`;
    const tui = `vim -c 'norm i${tuiTag}' -c 'redraw'`;
    await runInLivePane(tui);
    // The alternate screen, waited for rather than paused for: `vim` on a cold start takes
    // as long as it takes, and a fixed pause is how a scenario becomes flaky on a loaded
    // machine.
    let onTheAlternateScreen = false;
    try {
      await browser.waitUntil(
        async () => {
          onTheAlternateScreen = await browser.execute(function (paneId: string) {
            const hook = (
              window as unknown as {
                __tervinWellB: {
                  handles: Map<string, { term: import("@xterm/xterm").Terminal }>;
                };
              }
            ).__tervinWellB;
            return hook.handles.get(paneId)?.term.buffer.active.type === "alternate";
          }, bPane);
          return onTheAlternateScreen;
        },
        { timeout: 60_000, timeoutMsg: "vim never took the alternate screen" },
      );
    } catch {
      // Recorded rather than thrown: a machine without a usable `vim` is a machine this
      // half of the row was not taken on, and the reattach half below is still worth its
      // run.
    }
    const whileTheTuiRan = onTheAlternateScreen
      ? await browser.execute(
          function (paneId: string, needle: string) {
            const hook = (
              window as unknown as {
                __tervinWellB: {
                  handles: Map<string, { term: import("@xterm/xterm").Terminal }>;
                  blocksOn: (id: string) => unknown[];
                };
              }
            ).__tervinWellB;
            const term = hook.handles.get(paneId)!.term;
            const buffer = term.buffer.active;
            const rows: string[] = [];
            for (let line = 0; line < buffer.length; line++) {
              rows.push(buffer.getLine(line)?.translateToString(true).trimEnd() ?? "");
            }
            const host = document.querySelector(`[data-pane="${paneId}"]`)!;
            return {
              bufferType: buffer.type,
              // The live terminal is where the TUI is drawn, which is the claim: a card is
              // never where a running program is.
              showsTheTui: rows.some((row) => row.includes(needle)),
              liveRows: rows.filter((row) => row.length > 0).length,
              cards: host.querySelectorAll('[data-testid="well-b-block"]').length,
              blocks: hook.blocksOn(paneId).length,
            };
          },
          bPane,
          tuiTag,
        )
      : null;

    if (onTheAlternateScreen) {
      // Escape first, and written as an escape sequence rather than as the byte: `norm`
      // ends an incomplete command itself, but a `:q!` typed into insert mode would be
      // four characters of a buffer rather than a command, and this is one keystroke
      // against a scenario that hangs for a minute and records nothing.
      await typeInLivePane("\u001b:q!\n");
      await browser.waitUntil(
        async () =>
          await browser.execute(function (paneId: string) {
            const hook = (
              window as unknown as {
                __tervinWellB: {
                  handles: Map<string, { term: import("@xterm/xterm").Terminal }>;
                };
              }
            ).__tervinWellB;
            return hook.handles.get(paneId)?.term.buffer.active.type === "normal";
          }, bPane),
        {
          timeout: 60_000,
          timeoutMsg: "vim never gave the normal screen back",
        },
      );
    }
    await pump(8);
    const afterTheTui = await browser.execute(function (paneId: string) {
      const hook = (
        window as unknown as {
          __tervinWellB: {
            blocksOn: (id: string) => {
              command: string;
              content: string | null;
              altScreen: boolean;
              rows: number;
            }[];
            instancesOn: (id: string) => unknown[];
          };
        }
      ).__tervinWellB;
      const host = document.querySelector(`[data-pane="${paneId}"]`)!;
      const blocks = hook.blocksOn(paneId);
      return {
        blocks: blocks.map((block) => ({
          command: block.command,
          hasContent: block.content !== null,
          altScreen: block.altScreen,
          rows: block.rows,
        })),
        instances: hook.instancesOn(paneId).length,
        notes: Array.from(host.querySelectorAll(".block-card-b-note")).map((note) =>
          (note.textContent ?? "").trim(),
        ),
      };
    }, bPane);

    // --- and the reattach.
    const started = daemonCommand("start");
    bDaemonStarted = started.code === 0;
    let replay: unknown = notTaken(
      `\`tervin daemon start\` exited ${String(started.code)}, so there is no supervisor ` +
        `to reattach to: ${started.output.trim().slice(0, 400)}`,
    );

    // Wrapped, and the wrap is the row's own honesty: half of this scenario is two
    // application restarts and three bounded waits on things that may not happen, and a
    // throw anywhere in it would leave the row unrecorded. What the harness could not
    // finish is a reading about this window, not a reason to publish nothing.
    try {
      if (bDaemonStarted) {
        // The window chooses its supervisor once, at startup, so it has to be started again
        // now that there is one to find. `reattach.e2e.ts` documents the whole of this.
        await relaunchApp();
        await waitForWorkspace();
        // The queue goes back in front of `requestAnimationFrame` in the *new* page, before
        // the Terminal surface mounts a pane. Without it the teardown has nothing to restore
        // and every terminal in this window renders on a frame that never comes.
        await installFrameQueue();
        await openTerminalSurface();
        bPane = await keepOnlyOnePane();
        if (!bPane) bPane = await openScratchPane();
        await pump(8);
        bHooked = await wellBHookPresent();
        await resetMountProbe();
        await markLiveTerminal();

        const supervisor = await ipc<{
          supervisor: { kind: string; reason: string | null };
        }>("environment");
        const tag = `re${Date.now().toString(36)}`;
        await runInLivePane(`PROMPT='tervin %# '`);
        // The supervisor's own id for this pane, taken from a Block rather than from the
        // snapshot, which is `reattach.e2e.ts`'s argument exactly: a Block is attributed to
        // the pane the shell that ran it is in, by the id the supervisor knows that pane by.
        const session = (await waitForBlock(`PROMPT='tervin %# '`, 60_000)).pane_id;

        // **A layout change, and it is the whole of whether this row can be taken.** The
        // store saves the session on a layout change and on nothing else: running a
        // command provokes no save at all. Without this the snapshot the *next* window
        // reads is still the one the first launch wrote, naming panes that no daemon
        // holds, so the restore cannot ask for this pane and falls back to a fresh shell
        // with the replayed screen and the honest old line. Measured rather than reasoned:
        // the first run of this scenario read exactly that, and its own diagnostics are
        // what named the cause. A pane opened and closed again is the cheapest layout
        // change there is.
        const savedAfterRelaunch = await savedAt();
        const scratch = await openScratchPane();
        await browser.keys([Key.Command, "w"]);
        await browser.waitUntil(async () => !(await paneIds()).includes(scratch), {
          timeout: 30_000,
          timeoutMsg: "the scratch pane opened to provoke a session save would not close",
        });
        await markLiveTerminal();

        // Cards of its own, so "the cards above stay" is a question with something to be
        // asked about.
        await makeBBlocks(6, tag);
        const beforeTheKill = await wellB();

        // More than the daemon's own `MAX_REPLAY_BYTES`, so what comes back is the bound
        // rather than everything: 256 KiB is what the backlog keeps.
        const marker = `${tag}-replayed`;
        const flood = `printf '${marker} %s\\n' $(seq 1 20000)`;
        await runInLivePane(flood);
        await pumpUntil(
          async () => (await blocksMatching(flood)).some((block) => block.command === flood),
          150_000,
          `the pane never finished \`${flood}\``,
        );
        await pump(8);
        const beforeTheKillAgain = await wellB();

        // **The snapshot has to be on disk before the kill**, carrying the id the supervisor
        // knows the pane by, because that id is the whole of the request the next window
        // makes. Waited for rather than assumed: `SIGKILL` gives the store no chance to
        // flush, and the first run of this scenario skipped the wait and read a pane that
        // had been replaced by a fresh shell rather than reattached. It looked exactly like
        // a reattach that had lost the replay.
        let sessionWasSaved = false;
        await browser
          .waitUntil(
            async () => {
              // A save *newer* than the one this window inherited, for the reason the
              // layout change above gives: a stale snapshot can name the right id and
              // still be a snapshot of somebody else's panes, and this wait passed on one
              // before that was understood.
              if ((await savedAt()) === savedAfterRelaunch) return false;
              sessionWasSaved = (await savedPanes()).some((pane) => pane.backendId === session);
              return sessionWasSaved;
            },
            { timeout: 60_000, interval: 500 },
          )
          .catch(() => {
            // Recorded by the row rather than thrown. A window whose layout never reached
            // disk cannot be reattached, and that is a reading about this window.
          });

        const savedBefore = await savedAt();
        const daemonBefore = daemonCommand("status").output.trim();
        const killed = appPid();
        await relaunchApp("SIGKILL");
        await waitForWorkspace();
        await installFrameQueue();
        await openTerminalSurface();
        await browser.waitUntil(async () => (await paneIds()).length > 0, {
          timeout: 60_000,
          timeoutMsg: "the relaunched window drew no pane",
        });
        await pump(8);
        bHooked = await wellBHookPresent();
        await resetMountProbe();
        const restored = (await paneIds())[0]!;
        bPane = restored;
        await markLiveTerminal();
        // The same id the supervisor knew the pane by, or a different one, which is the
        // difference between a pane that was handed back and a pane that was replaced.
        // Waited for, because the restore writes its own snapshot while the panes are still
        // being drawn.
        let sameSession = false;
        await browser
          .waitUntil(
            async () => {
              // A *newer* save than the one before the kill, for `reattach.e2e.ts`'s reason:
              // the snapshot on disk is still the pre-kill one until the restored window
              // writes its own, and reading that would answer with the window that died.
              if ((await savedAt()) === savedBefore) return false;
              sameSession = (await savedPanes()).some((pane) => pane.backendId === session);
              return sameSession;
            },
            { timeout: 45_000, interval: 500 },
          )
          .catch(() => {
            // A reading rather than a failure: a pane that was replaced is what the row
            // records, and everything below still describes where the bytes went. Forty-five
            // seconds rather than two minutes because this and the replay wait below are the
            // two that a window which did not reattach spends in full, and together they have
            // to leave room inside the run's own bound for the two restarts around them.
          });
        // And the replay itself, which arrives as bytes on the pane rather than as an event
        // this side can await. Bounded, and the bound is the reading: a window that never
        // received it reports zero rows and the row says so.
        await pumpUntil(
          async () =>
            await browser.execute(
              function (paneId: string, needle: string) {
                const hook = (
                  window as unknown as {
                    __tervinWellB: {
                      handles: Map<string, { term: import("@xterm/xterm").Terminal }>;
                    };
                  }
                ).__tervinWellB;
                const term = hook.handles.get(paneId)?.term;
                if (!term) return false;
                const buffer = term.buffer.active;
                for (let line = 0; line < buffer.length; line++) {
                  if ((buffer.getLine(line)?.translateToString(true) ?? "").includes(needle)) {
                    return true;
                  }
                }
                return false;
              },
              bPane,
              marker,
            ),
          30_000,
          `no replayed row carrying ${marker} reached the restored pane`,
        ).catch(() => {
          // The row reports `replayedRowsInTheLiveTerminal: 0` and that is the answer.
        });

        const afterTheKill = await browser.execute(
          function (paneId: string, needle: string, banner: string, resumes: string) {
            const hook = (
              window as unknown as {
                __tervinWellB: {
                  handles: Map<string, { term: import("@xterm/xterm").Terminal }>;
                  blocksOn: (id: string) => unknown[];
                  instancesOn: (id: string) => unknown[];
                };
              }
            ).__tervinWellB;
            const term = hook.handles.get(paneId)?.term;
            if (!term) return null;
            const buffer = term.buffer.active;
            let replayed = 0;
            let bytes = 0;
            let sawBanner = false;
            let sawResumes = false;
            for (let line = 0; line < buffer.length; line++) {
              const text = buffer.getLine(line)?.translateToString(true).trimEnd() ?? "";
              bytes += text.length;
              if (text.includes(needle)) replayed++;
              if (text.includes(banner)) sawBanner = true;
              if (text.includes(resumes)) sawResumes = true;
            }
            const host = document.querySelector(`[data-pane="${paneId}"]`);
            // What the restored pane actually says, in its own words, so a row that reports
            // no replay is not a row a reader has to take on trust.
            const firstRows: string[] = [];
            for (let line = 0; line < buffer.length && firstRows.length < 8; line++) {
              const text = (buffer.getLine(line)?.translateToString(true) ?? "").trim();
              if (text.length > 0) firstRows.push(text);
            }
            return {
              firstRows,
              liveBufferLines: buffer.length,
              liveBufferChars: bytes,
              replayedRowsInTheLiveTerminal: replayed,
              saysTheSessionIsStillRunning: sawBanner,
              saysCaptureResumes: sawResumes,
              blocks: hook.blocksOn(paneId).length,
              instances: hook.instancesOn(paneId).length,
              cards: host ? host.querySelectorAll('[data-testid="well-b-block"]').length : -1,
            };
          },
          bPane,
          marker,
          "the session that wrote the output above is still running",
          "Blocks resume from here",
        );

        // And one command in the reattached pane, because what a reader needs to know is
        // not only that the column came back empty but whether it starts again at all.
        const afterTag = `${tag}after`;
        await runInLivePane(`seq ${B_ROWS_PER_BLOCK} ; : ${afterTag}-1`);
        await waitForBlock(`seq ${B_ROWS_PER_BLOCK} ; : ${afterTag}-1`, 120_000);
        await browser.waitUntil(async () => (await wellB()).instances >= 1, {
          timeout: 60_000,
          timeoutMsg: "the reattached pane drew no card for the command that followed",
        });
        const afterTheNextCommand = await wellB();

        replay = {
          supervisor: supervisor.supervisor,
          session,
          session_was_saved_before_the_kill: sessionWasSaved,
          saved_at_the_window_inherited: savedAfterRelaunch,
          // A newer snapshot than the pre-kill one carrying the same supervisor id, which is
          // what says the pane was handed back rather than replaced.
          pane_after_the_kill_is_the_same_session: sameSession,
          saved_at_before_the_kill: savedBefore,
          saved_at_after_the_kill: await savedAt(),
          daemon_status_before_the_kill: daemonBefore,
          daemon_status_after_the_kill: daemonCommand("status").output.trim(),
          supervisor_after_the_kill: (
            await ipc<{ supervisor: { kind: string; reason: string | null } }>("environment")
          ).supervisor,
          saved_panes_after_the_kill: (await savedPanes()).map((pane) => pane.backendId ?? "none"),
          killed_pid: killed,
          new_pid: appPid(),
          max_replay_bytes: 256 * 1024,
          flood_rows_asked_for: 20_000,
          cards_before_the_flood: beforeTheKill.cards,
          cards_after_the_flood: beforeTheKillAgain.cards,
          // A Block twice the pane's scrollback gets no card at all: its own first row has
          // been trimmed out of the buffer by the time it ends, so there is no range to copy
          // and `WellB` draws nothing rather than drawing part of it. Recorded here because
          // it is the first place the spec produces a Block that big.
          the_flood_got_a_card: beforeTheKillAgain.cards > beforeTheKill.cards,
          live_scrollback_rows: beforeTheKillAgain.bufferLength,
          live_buffer_before_the_kill: beforeTheKillAgain.bufferLength,
          after_the_kill: afterTheKill,
          after_the_next_command: {
            cards: afterTheNextCommand.cards,
            instances: afterTheNextCommand.instances,
            replayed_rows_still_in_the_live_terminal:
              afterTheKill?.replayedRowsInTheLiveTerminal ?? 0,
          },
        };
      }
    } catch (error) {
      replay = notTaken(
        `the reattach half did not finish: ${error instanceof Error ? error.message : String(error)}`,
        {
          daemon_started: bDaemonStarted,
          daemon_status_now: daemonCommand("status").output.trim(),
          application_alive: appPid() !== null,
        },
      );
    }

    recordB(
      4,
      "the reattach replay and a TUI opening mid-Block",
      taken({
        tui: onTheAlternateScreen
          ? {
              command: tui,
              while_it_ran: whileTheTuiRan,
              after_it: afterTheTui,
            }
          : notTaken(
              "vim never took the alternate screen in this window, so the mid-Block TUI " +
                "half was not observed",
              { command: tui, after_it: afterTheTui },
            ),
        replay,
      }),
    );

    if (onTheAlternateScreen) {
      // The two claims of the TUI half, asserted rather than only recorded: the live
      // terminal is where a running program is drawn, and the card that follows says
      // where those rows were instead of drawing an empty terminal.
      expect(whileTheTuiRan?.bufferType).toBe("alternate");
      expect(afterTheTui.blocks.some((block) => block.altScreen && !block.hasContent)).toBe(true);
    }
  });
});
