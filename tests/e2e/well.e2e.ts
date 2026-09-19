/**
 * The seven measurements behind `docs/PERFORMANCE.md`'s section "The glass well, form A".
 *
 * ## One form now, and the artefact still says which
 *
 * There were two prototypes and the owner chose between them on these numbers. Form B's
 * four scenarios lived in this file, under the same method paragraph and on the same
 * machine, so the comparison was one run; they were deleted with the prototype on
 * 2026-09-13, and what they measured is in `docs/PERFORMANCE.md` where the decision can
 * still be read. Rows are still recorded under a `form` field in `well.json`, because the
 * artefact holds the runs from before the deletion as well as the ones after it.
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
import { waitForWorkspace } from "./ipc";
import {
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

/**
 * The populations form B published, so the three forms are read at the same counts.
 *
 * Five, twelve and fifty. Fifty was form B's own ceiling, `MAX_BLOCK_INSTANCES`, and it is
 * kept here although form C has no such bound, because a number at a population form B
 * never reached would be a comparison with nothing on the other side of it.
 */
const FORM_C_POPULATIONS = [5, 12, 50];

/** What the form C `before` hook established. */
let methodC = "";
let hookedC = false;

/** One population, one run: form A read first, then form C built out of it. */
interface FormCRow {
  population: number;
  run: number;
  formACards: number;
  formADecorations: number;
  formABufferLines: number;
  formAFrameMs: number;
  formAFramesSampled: number;
  formAResidentKib: number;
  formARung: string;
  cards: number;
  cardRows: number;
  cells: number;
  spans: number;
  elements: number;
  readMs: number;
  renderMs: number;
  wallMs: number;
  scrollMs: number;
  residentAfterBuildKib: number;
  rungAfterBuild: string;
  linesBeforeTheClear: number;
  linesAfterTheClear: number;
  formCFrameMs: number;
  formCFramesSampled: number;
  residentAfterClearKib: number;
  formCRung: string;
}

/** A number out of a reading, or `NaN`, which a summary will carry rather than hide. */
function num(value: unknown): number {
  return typeof value === "number" ? value : Number.NaN;
}

/** The numbers in a list a probe answered with, and nothing else that was in it. */
function numbers(value: unknown): number[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is number => typeof entry === "number")
    : [];
}

/** A rectangle a probe answered with, or null when it answered with nothing. */
function boxFrom(value: unknown): { left: number; top: number; width: number; height: number } | null {
  if (typeof value !== "object" || value === null) return null;
  const box = value as Record<string, unknown>;
  if (typeof box.left !== "number" || typeof box.top !== "number") return null;
  return { left: box.left, top: box.top, width: num(box.width), height: num(box.height) };
}

/** Record one form C row, and say in the run's log what it read. */
function recordC(measurement: number, title: string, reading: ReturnType<typeof taken>): void {
  appendWellRun({
    form: "c",
    measurement,
    title,
    measured_at: new Date().toISOString(),
    method: methodC,
    reading,
  });
  console.log(`[well] C(${measurement}) ${title}: ${JSON.stringify(reading)}`);
}

/** The row is not taken because the prototype's hook is not in this build. */
function noHookC(measurement: number, title: string, needs: string): void {
  recordC(
    measurement,
    title,
    notTaken(
      `this build carries no window.__tervinWellC, and the reading needs ${needs}. The hook ` +
        `is ui/src/terminal/wellc-probe.ts, reached by one import line in main.tsx; both the ` +
        `line and the prototype behind it are the temporary instrument PERFORMANCE.md's ` +
        `form C method paragraph describes, and the line was reverted after the measured run.`,
    ),
  );
}

/** Is the form C instrument in this build? */
async function hookCPresent(): Promise<boolean> {
  return await browser.execute(function () {
    return typeof (window as unknown as { __tervinWellC?: unknown }).__tervinWellC === "object";
  });
}

/** Call one of the prototype's functions on the pane under measurement. */
async function probeC(fn: string, ...params: unknown[]): Promise<Record<string, unknown>> {
  return await browser.execute(
    function (name: string, paneId: string, args: unknown[]) {
      const api = (
        window as unknown as {
          __tervinWellC: Record<string, (...rest: unknown[]) => Record<string, unknown>>;
        }
      ).__tervinWellC;
      return api[name]!(paneId, ...args);
    },
    fn,
    pane,
    params,
  );
}

/**
 * A pane with nothing in it and a registry holding nothing, so a population is what it says.
 *
 * `clear` first, because that is the shell's own way of emptying a pane and it leaves the
 * prompt where a person would find it; then the prototype's own `clearGrid`, which disposes
 * form A's cards for the Blocks that came before and empties the buffer. Without the second,
 * "at twelve" would be the cost of the thirteenth through the twenty-fourth.
 */
async function resetPaneC(): Promise<void> {
  await runInNamedPane(pane, "clear");
  await browser.pause(600);
  await pump(4);
  await probeC("forget");
  await pump(4);
}

/**
 * Type `count` commands into the pane and wait for the shell to run them.
 *
 * `seq 19 ; : <tag>-<n>` is form B's own population, one row short of twenty so the Block's
 * prompt row makes it up. `withNeedle` prints the tag on every output row instead, which is
 * what the search and selection rows need: form C's card draws a Block's *output*, and its
 * command line is in the header rather than in the rows, so a needle that is only on the
 * command line is a needle no card holds.
 */
async function makeBlocksC(count: number, tag: string, withNeedle = false): Promise<void> {
  for (let first = 1; first <= count; first += BLOCK_CHUNK) {
    const last = Math.min(first + BLOCK_CHUNK - 1, count);
    let typed = "";
    for (let k = first; k <= last; k++) {
      typed += withNeedle
        ? `seq ${ROWS_PER_BLOCK} | sed 's/^/${tag} /' ; : ${k}\n`
        : `seq ${ROWS_PER_BLOCK} ; : ${tag}-${k}\n`;
    }
    await typeInNamedPane(pane, typed);
    await waitForBlock(
      withNeedle
        ? `seq ${ROWS_PER_BLOCK} | sed 's/^/${tag} /' ; : ${last}`
        : `seq ${ROWS_PER_BLOCK} ; : ${tag}-${last}`,
      180_000,
    );
    await pump(2);
  }
}

/**
 * What the work in a frame costs at this population, for whichever form is on the pane.
 *
 * The scroll is the instrument: `_doRefreshDecorations` runs on a rendered viewport change,
 * so a viewport that never moves is a walk that never runs and a figure that means nothing.
 * Nothing is written into the buffer by it.
 *
 * The whole sweep is one round trip, because sixty round trips at fifteen populations is
 * the measurement spending its time in the driver. And the mean is over the flushes that
 * had a callback in them: a flush with an empty queue is not a fast frame, it is no frame.
 *
 * `performance.now()` here is clamped to a millisecond, measured on this WebView by form
 * A's row 2, so a mean of samples that are each 0 or 1 is a count of clock boundaries
 * crossed rather than a duration. It is published as what it is.
 */
async function frameSweep(samples: number): Promise<{ meanMs: number; busy: number; callbacks: number }> {
  const flushes = await browser.execute(
    function (paneId: string, count: number) {
      const w = window as unknown as {
        __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
        __pump: { queue: [number, FrameRequestCallback][] };
      };
      const term = w.__tervinWell.handles.get(paneId)!.term;
      const out: { ms: number; callbacks: number }[] = [];
      for (let i = 0; i < count; i++) {
        if (i % 2 === 0) term.scrollToTop();
        else term.scrollToBottom();
        const due = w.__pump.queue;
        w.__pump.queue = [];
        const start = performance.now();
        for (const entry of due) entry[1](start);
        out.push({ ms: performance.now() - start, callbacks: due.length });
      }
      return out;
    },
    pane,
    samples,
  );
  const busy = flushes.filter((flush) => flush.callbacks > 0);
  const total = busy.reduce((sum, flush) => sum + flush.ms, 0);
  return {
    meanMs: busy.length === 0 ? 0 : total / busy.length,
    busy: busy.length,
    callbacks: flushes.reduce((sum, flush) => sum + flush.callbacks, 0),
  };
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

/**
 * The six measurements behind `docs/PERFORMANCE.md`'s section "The glass well, form C".
 *
 * Form C is the third prototype of the Block well and the first that is not a terminal: a
 * finished Block drawn as plain DOM — a `div` per row and a `span` per run of cells that
 * agree on every attribute, read out of xterm's own buffer API — with the finished rows
 * taken *out* of the live grid, so only the running Block is in it. That second half is the
 * ruling form B did not make: form B copied the rows and kept them, which is why a search
 * counted them twice, and it is why rows 3 to 6 below are worth taking rather than
 * inheriting.
 *
 * **Nothing here replaces form A, which ships.** `ui/src/terminal/wellc.ts`,
 * `WellColumn.tsx` and `wellc-probe.ts` are the whole of the prototype, nothing in the
 * shipped tree imports them, and the one line that reached them —
 * `import "./terminal/wellc-probe"` in `ui/src/main.tsx` — was reverted after the measured
 * run exactly as form A's and form B's instruments were. So on the tree as committed these
 * scenarios find no hook and record every row as not taken, naming it.
 *
 * Form A is read in the same loop, at the same populations, in the same run: what it holds
 * and what its frame costs is taken immediately before the column is built out of it and
 * again after the grid is cleared. That is the comparison the owner asked for, and taking
 * it any other way would be two machines wearing one sentence.
 */
describe("The glass well, form C, measured", () => {
  before(async () => {
    await waitForWorkspace();
    // Before the Terminal surface, for the reason the module comment gives.
    await installFrameQueue();
    await openTerminalSurface();
    await clearRendererState();
    await browser.execute(function () {
      localStorage.setItem("tervin.renderer.force", "webgl");
    });
    pane = await keepOnlyOnePane();
    if (!pane) pane = await openScratchPane();
    await pump(8);
    hookedC = await hookCPresent();
    const seen = await visibility();
    methodC = methodLine({
      machine: machineLine(),
      commit: headCommit(),
      xterm: xtermVersion(),
      renderer: "webgl",
      note:
        `document.visibilityState ${seen.state}, screen locked ${String(seen.screenLocked)}, ` +
        `${seen.framesInAnIdleSecond} animation frames in an idle second, so frames are ` +
        `pumped by the harness` +
        (hookedC
          ? "; a temporary window.__tervinWellC from ui/src/terminal/wellc-probe.ts, reached " +
            "by one import line in main.tsx and reverted after the run"
          : ""),
    });
    console.log(`[wellC] ${methodC}`);
    recordC(0, "the window every form C row was read on", taken(seen));
    // **No `PROMPT=` here, and that is a finding rather than a tidy.** Form A's own spec
    // sets a prompt of its own so a picture of a card carries no hostname; this section
    // takes no pictures, and with the assignment in place the pane registered no card at
    // all — zero at five Blocks, at twelve and at fifty, with the Blocks themselves in the
    // store and their rows in the buffer. What is published below is a pane running the
    // shell's own prompt, which is what a user has.
    await pump(4);
    if (hookedC) {
      // Once, before any population: the column takes half the well and the terminal
      // reflows into what is left. Attaching per population would price a reflow per
      // reading, and a real form C — one scroller holding the cards and the grid together —
      // pays that reflow never.
      const attached = await probeC("attach", 0.5);
      console.log(`[wellC] column attached: ${JSON.stringify(attached)}`);
      recordC(0, "the column, and what it took from the grid", taken(attached));
    }
  });

  after(async () => {
    try {
      await clearRendererState();
      if (hookedC) {
        await probeC("detach");
        await runInNamedPane(pane, "clear");
        await pump(4);
      }
    } finally {
      // Unconditional and in a `finally`, for the reason form A's teardown gives: the queue
      // is installed before anything decides whether the hook exists, and a window left
      // queueing frames nobody flushes is a window every spec after this one would inherit.
      const restored = await browser.execute(function () {
        const w = window as unknown as {
          __pump?: unknown;
          __nativeRaf?: typeof requestAnimationFrame;
          __nativeCaf?: typeof cancelAnimationFrame;
          __idle?: { stop: boolean };
        };
        if (w.__nativeRaf) window.requestAnimationFrame = w.__nativeRaf;
        if (w.__nativeCaf) window.cancelAnimationFrame = w.__nativeCaf;
        if (w.__idle) w.__idle.stop = true;
        delete w.__pump;
        return {
          installed: w.__nativeRaf !== undefined,
          rafIsTheOriginal: window.requestAnimationFrame === w.__nativeRaf,
          queueGone: w.__pump === undefined,
        };
      });
      const survivor = (await paneIds())[0];
      if (survivor) {
        const textarea = await $(`[data-pane="${survivor}"] .xterm-helper-textarea`);
        if (await textarea.isExisting()) await textarea.click();
      }
      expect(restored.installed).toBe(true);
      expect(restored.rafIsTheOriginal).toBe(true);
      expect(restored.queueGone).toBe(true);
    }
  });

  it("(1) builds a column of DOM cards, and this is what fifty of them cost", async function () {
    this.timeout(60 * 60_000);
    if (!hookedC) {
      noHookC(1, "the column's build cost at 5, 12 and 50 finished Blocks", "the card column");
      noHookC(2, "the resident set at 5, 12 and 50 finished Blocks", "the card column");
      return;
    }

    const rows: FormCRow[] = [];
    for (const population of FORM_C_POPULATIONS) {
      for (let run = 0; run < RUNS; run++) {
        await resetPaneC();
        await makeBlocksC(population, `c${population}-${run}`);
        await pump(6);

        // Form A, on this population, immediately before form C is built out of it.
        const formA = await drawing();
        const formARung = await probeC("renderer");
        const formAFrames = await frameSweep(FRAMES_PER_RUN);
        const formAResident = residentKib();

        const built = await probeC("build");
        await pump(6);
        const afterBuild = residentKib();
        const builtRung = await probeC("renderer");
        const scroll = await probeC("scrollCost", 20);

        // And now the half of form C that is not the cards.
        const cleared = await probeC("clearGrid");
        await pump(6);
        const formCFrames = await frameSweep(FRAMES_PER_RUN);
        const afterClear = residentKib();
        const formCRung = await probeC("renderer");

        rows.push({
          population,
          run,
          formACards: formA.cards,
          formADecorations: formA.elements,
          formABufferLines: formA.bufferLength,
          formAFrameMs: formAFrames.meanMs,
          formAFramesSampled: formAFrames.busy,
          formAResidentKib: formAResident.kib,
          formARung: String(formARung.rung),
          cards: num(built.cards),
          cardRows: num(built.rows),
          cells: num(built.cells),
          spans: num(built.spans),
          elements: num(built.elements),
          readMs: num(built.readMs),
          renderMs: num(built.renderMs),
          wallMs: num(built.wallMs),
          scrollMs: median(numbers(scroll.steps)),
          residentAfterBuildKib: afterBuild.kib,
          rungAfterBuild: String(builtRung.rung),
          linesBeforeTheClear: num(cleared.linesBefore),
          linesAfterTheClear: num(cleared.linesAfter),
          formCFrameMs: formCFrames.meanMs,
          formCFramesSampled: formCFrames.busy,
          residentAfterClearKib: afterClear.kib,
          formCRung: String(formCRung.rung),
        });
        console.log(`[wellC] ${population}/${run}: ${JSON.stringify(rows[rows.length - 1])}`);
      }
    }

    const timings: Record<string, unknown> = {};
    const memory: Record<string, unknown> = {};
    for (const population of FORM_C_POPULATIONS) {
      const at = rows.filter((row) => row.population === population);
      timings[population] = {
        cards_drawn: at.map((row) => row.cards),
        read_out_of_the_buffer_ms: spread(at.map((row) => row.readMs)),
        react_commit_ms: spread(at.map((row) => row.renderMs)),
        the_column_wall_clock_ms: spread(at.map((row) => row.wallMs)),
        a_scroll_of_the_column_ms: spread(at.map((row) => row.scrollMs)),
        elements_in_the_column: spread(at.map((row) => row.elements)),
        spans: spread(at.map((row) => row.spans)),
        rows_read: spread(at.map((row) => row.cardRows)),
        cells_read: spread(at.map((row) => row.cells)),
        form_a_pumped_frame_ms: spread(at.map((row) => row.formAFrameMs)),
        form_a_frames_that_did_work: at.map((row) => row.formAFramesSampled),
        form_a_decoration_elements: spread(at.map((row) => row.formADecorations)),
        form_c_pumped_frame_ms: spread(at.map((row) => row.formCFrameMs)),
        form_c_frames_that_did_work: at.map((row) => row.formCFramesSampled),
        the_pane_was_on_before_the_column: at.map((row) => row.formARung),
        the_pane_ended_on: at.map((row) => row.formCRung),
      };
      memory[population] = {
        form_a_resident_kib: spread(at.map((row) => row.formAResidentKib)),
        after_the_column_was_built_kib: spread(at.map((row) => row.residentAfterBuildKib)),
        after_the_grid_was_cleared_kib: spread(at.map((row) => row.residentAfterClearKib)),
        lines_in_the_grid_before_the_clear: at.map((row) => row.linesBeforeTheClear),
        lines_in_the_grid_after_it: at.map((row) => row.linesAfterTheClear),
        form_a_buffer_lines: at.map((row) => row.formABufferLines),
      };
    }

    recordC(1, "the column's build cost at 5, 12 and 50 finished Blocks", taken({ populations: timings, runs: rows }));
    recordC(2, "the resident set at 5, 12 and 50 finished Blocks", taken({ populations: memory }));

    expect(rows.length).toBe(FORM_C_POPULATIONS.length * RUNS);
  });

  it("(3) is asked for a selection that starts in a card and ends in the live grid", async function () {
    this.timeout(20 * 60_000);
    if (!hookedC) {
      noHookC(3, "selection and copy across the boundary", "a card to start a drag in");
      return;
    }

    const tag = `sel-${Date.now().toString(36)}`;
    await resetPaneC();
    await makeBlocksC(3, tag, true);
    await pump(6);
    await probeC("build");
    await probeC("clearGrid");
    // Something in the live grid to end a drag in, which after the clear is all there is.
    await runInNamedPane(pane, `printf 'live-${tag}\\n'`);
    await waitForBlock(`printf 'live-${tag}\\n'`, 60_000);
    await pump(8);

    const where = await probeC("boxes");
    const card = boxFrom(where.firstRow);
    const within = boxFrom(where.thirdRow);
    const screen = boxFrom(where.screen);

    // **The control first.** A drag that selects nothing inside one card says nothing about
    // a boundary, and that is exactly the trap form A's row (4) fell into: its drag and its
    // control both selected nothing, so what it had was an instrument that could not select
    // rather than a finding about the header. This row refuses to publish the boundary
    // reading without the control beside it.
    let inside: Record<string, unknown> = { attempted: false };
    if (card && within) {
      const from = { x: Math.round(card.left + 6), y: Math.round(card.top + card.height / 2) };
      const to = { x: Math.round(within.left + within.width / 2), y: Math.round(within.top + within.height / 2) };
      try {
        await browser
          .action("pointer")
          .move({ x: from.x, y: from.y, duration: 0 })
          .down({ button: 0 })
          .move({ x: from.x + 30, y: from.y, duration: 40 })
          .move({ x: to.x, y: to.y, duration: 80 })
          .up({ button: 0 })
          .perform();
        await pump(4);
        inside = { attempted: true, from, to, ...(await probeC("selectionNow")) };
      } catch (error) {
        inside = { attempted: true, from, to, failed: String(error) };
      }
    }

    // A real pointer, driven by the driver rather than dispatched by the page. Form A's row
    // (4) recorded its drag as not taken because a synthetic mouse press selects nothing in
    // this WebView, and a row about a boundary cannot rest on an instrument that selects on
    // neither side of it. If the embedded driver does not implement W3C Actions this row
    // says so and publishes the range reading beside it.
    let pointer: Record<string, unknown> = { attempted: false };
    if (card && screen) {
      const from = { x: Math.round(card.left + 8), y: Math.round(card.top + card.height / 2) };
      const to = { x: Math.round(screen.left + 60), y: Math.round(screen.top + screen.height / 2) };
      try {
        await browser
          .action("pointer")
          .move({ x: from.x, y: from.y, duration: 0 })
          .down({ button: 0 })
          .move({ x: from.x + 40, y: from.y, duration: 60 })
          .move({ x: to.x, y: to.y, duration: 120 })
          .up({ button: 0 })
          .perform();
        await pump(4);
        pointer = { attempted: true, from, to, ...(await probeC("selectionNow")) };
      } catch (error) {
        pointer = { attempted: true, from, to, failed: String(error) };
      }
    }

    // And the same question asked of the Selection API directly, which needs no pointer:
    // can a range even name an end inside the live grid?
    const range = await probeC("selectAcross");
    const terminalSelection = await selectionText();

    recordC(
      3,
      "selection and copy across the boundary",
      taken({
        a_real_drag_inside_one_card_which_is_the_control: inside,
        a_real_drag_from_a_card_into_the_grid: pointer,
        a_range_asked_for_directly: range,
        what_the_terminal_thinks_is_selected_after_both: terminalSelection,
        boxes: where,
      }),
    );

    expect(range.cardStartFound).toBe(true);
  });

  it("(4) is asked one search question about a pane whose rows are in two places", async function () {
    this.timeout(20 * 60_000);
    if (!hookedC) {
      noHookC(4, "search across the boundary", "the cards to search");
      return;
    }

    const needle = `needle-${Date.now().toString(36)}`;
    await resetPaneC();
    await makeBlocksC(6, needle, true);
    await pump(6);
    const built = await probeC("build");
    const beforeClear = await probeC("search", needle);
    const cleared = await probeC("clearGrid");
    await runInNamedPane(pane, `printf 'live ${needle}\\n'`);
    await waitForBlock(`printf 'live ${needle}\\n'`, 60_000);
    await pump(8);
    const afterClear = await probeC("search", needle);

    // The search a user runs: ⌘F, the needle, and what the overlay says it found.
    await browser.keys([Key.Command, "f"]);
    const field = await $('[aria-label="Find in terminal"]');
    let overlaySaid = "the overlay did not open";
    if (await field.isExisting()) {
      await field.setValue(needle);
      await pump(4);
      await settle();
      overlaySaid = await $('[role="search"] [role="status"]').getText();
      await browser.keys([Key.Escape]);
      await pump(4);
    }

    recordC(
      4,
      "search across the boundary",
      taken({
        cards: built.cards,
        while_the_rows_were_still_in_the_grid: beforeClear,
        the_clear: cleared,
        once_only_the_live_Block_was_in_the_grid: afterClear,
        what_the_product_s_own_overlay_said: overlaySaid,
      }),
    );

    expect(num(built.cards)).toBeGreaterThan(0);
  });

  it("(5) is asked to walk vi-mode scrollback into a Block the grid no longer holds", async function () {
    this.timeout(20 * 60_000);
    if (!hookedC) {
      noHookC(5, "vi-mode scrollback across the boundary", "the grid to be cleared");
      return;
    }

    const tag = `vi-${Date.now().toString(36)}`;
    await resetPaneC();
    await makeBlocksC(12, tag, true);
    await pump(6);
    const built = await probeC("build");

    const beforeClear = await probeC("viMode");
    // Off again, so the reading after the clear is the mode being entered rather than left.
    await probeC("viMode");
    await pump(4);

    const cleared = await probeC("clearGrid");
    await runInNamedPane(pane, `printf 'live ${tag}\\n'`);
    await waitForBlock(`printf 'live ${tag}\\n'`, 60_000);
    await pump(8);

    const afterClear = await probeC("viMode");
    // Real keystrokes, exactly as form B's row (2) took them: `scrollbackKey` sees every
    // keydown before the keymap does, and `k` carries no modifier for this driver to lose.
    for (let press = 0; press < 40; press++) await browser.keys(["k"]);
    await pump(4);
    const walked = await probeC("stats");
    const strip = await $('[data-testid="scrollback-label"]');
    const stripSaid = (await strip.isExisting()) ? await strip.getText() : "no scrollback strip";
    const columnScroll = await browser.execute(function () {
      const column = document.querySelector<HTMLElement>(".wellc-column");
      return column ? { scrollTop: column.scrollTop, scrollHeight: column.scrollHeight } : null;
    });
    await browser.keys([Key.Escape]);
    await pump(4);

    recordC(
      5,
      "vi-mode scrollback across the boundary",
      taken({
        cards: built.cards,
        with_the_rows_still_in_the_grid: beforeClear,
        the_clear: cleared,
        with_only_the_live_Block_in_the_grid: afterClear,
        after_forty_k_presses: walked,
        what_the_strip_said: stripSaid,
        the_column_did_not_move: columnScroll,
      }),
    );

    expect(num(cleared.linesAfter)).toBeLessThan(num(cleared.linesBefore));
  });

  it("(6) is killed with a live daemon under it, and asked what came back", async function () {
    this.timeout(40 * 60_000);
    if (!hookedC) {
      noHookC(6, "the reattach replay", "the column to come back, or not");
      return;
    }

    const tag = `re-${Date.now().toString(36)}`;
    // A real daemon, started the way `reattach.e2e.ts` starts one, and the window relaunched
    // because the supervisor is chosen once, at startup.
    const started = daemonCommand("start");
    await relaunchApp();
    await waitForWorkspace();
    await installFrameQueue();
    await openTerminalSurface();
    pane = await keepOnlyOnePane();
    if (!pane) pane = await openScratchPane();
    await pump(8);
    const hookAfterRelaunch = await hookCPresent();
    if (!hookAfterRelaunch) {
      recordC(6, "the reattach replay", notTaken("the relaunched window carries no hook"));
      return;
    }
    await probeC("attach", 0.5);

    await makeBlocksC(6, tag);
    await pump(6);
    const built = await probeC("build");
    const cleared = await probeC("clearGrid");
    // The flood, so the replay is bigger than the daemon's own bound and the trim is visible.
    await runInNamedPane(pane, `seq 20000 | sed 's/^/${tag} /'`);
    await waitForBlock(`seq 20000 | sed 's/^/${tag} /'`, 180_000);
    await pump(10);
    const beforeTheKill = await probeC("stats");

    // The store saves the session on a layout change and on nothing else, which form B's
    // row (4) found the hard way: without this the next window reads the previous launch's
    // snapshot and a lost replay looks identical to a clean start.
    await browser.keys([Key.Command, "d"]);
    await browser.pause(1_500);
    await browser.keys([Key.Command, "w"]);
    await browser.pause(1_500);

    const killedPid = appPid();
    await relaunchApp("SIGKILL");
    await waitForWorkspace();
    await installFrameQueue();
    await openTerminalSurface();
    await browser.pause(4_000);
    await pump(8);

    const restored = await browser.execute(function () {
      const host = document.querySelector("[data-pane]") as HTMLElement | null;
      // `innerText` rather than `textContent`: the prototype's own stylesheet is in the
      // document and `textContent` handed the first reading a `<style>` element's rules
      // where the pane's sentence should have been.
      const text = host?.innerText ?? "";
      return {
        paneFound: host !== null,
        paneId: host?.dataset.pane ?? null,
        saysTheSessionIsLive: text.includes("is still running"),
        saysBlocksResume: text.includes("Blocks resume"),
        saysItWasReplayed: text.includes("replayed") || text.includes("saved"),
        // The pane's own words, rather than three guesses at them: a boolean that is false
        // because the sentence was worded differently reads exactly like a pane that said
        // nothing, and those are not the same pane.
        whatTheStripsSay: text.slice(0, 400),
      };
    });
    const afterTheKill = restored.paneId
      ? await browser.execute(
          function (paneId: string) {
            const w = window as unknown as {
              __tervinWell: {
                handles: Map<string, { term: import("@xterm/xterm").Terminal }>;
                cardsOn: (term: unknown) => unknown[];
              };
              __tervinWellC: { stats: (p: string) => Record<string, unknown> };
            };
            const term = w.__tervinWell.handles.get(paneId)?.term;
            if (!term) return { noTerminal: true };
            let carrying = 0;
            // The pane's own restore sentence is drawn *into the grid*, so a WebGL pane
            // draws it on a canvas and no DOM read can see it. The buffer can, and that is
            // the difference between a row that establishes a reattach and one that reports
            // a silence it caused itself.
            let saysStillRunning = false;
            let saysBlocksResume = false;
            let saysReplayed = false;
            for (let line = 0; line < term.buffer.active.length; line++) {
              const text = term.buffer.active.getLine(line)?.translateToString(true) ?? "";
              if (text.length > 0) carrying += 1;
              if (text.includes("is still running")) saysStillRunning = true;
              if (text.includes("Blocks resume")) saysBlocksResume = true;
              if (text.includes("replayed") || text.includes("saved")) saysReplayed = true;
            }
            return {
              bufferLines: term.buffer.active.length,
              nonEmptyLines: carrying,
              theGridSaysTheSessionIsStillRunning: saysStillRunning,
              theGridSaysBlocksResume: saysBlocksResume,
              theGridSaysItWasReplayed: saysReplayed,
              formACards: w.__tervinWell.cardsOn(term).length,
              columnCards: document.querySelectorAll('[data-testid="wellc-card"]').length,
            };
          },
          restored.paneId,
        )
      : { noPane: true };

    // And the question form C alone has to answer: the replayed rows are in the grid and no
    // card holds them, so what happens to them when the next Block finishes and form C
    // clears the grid the way it does after every Block?
    let theNextBlockWouldTake: Record<string, unknown> = { notReached: true };
    if (restored.paneId) {
      pane = restored.paneId;
      await probeC("attach", 0.5);
      await runInNamedPane(pane, `printf 'after the reattach\\n'`);
      await waitForBlock("printf 'after the reattach\\n'", 60_000);
      await pump(8);
      const rebuilt = await probeC("build");
      const wouldClear = await probeC("clearGrid");
      theNextBlockWouldTake = {
        cards_the_column_could_build_from_the_replay: rebuilt.cards,
        rows_in_the_grid_before_that_Block_ended: wouldClear.linesBefore,
        rows_left_after_form_C_cleared_the_grid: wouldClear.linesAfter,
      };
    }

    recordC(
      6,
      "the reattach replay",
      taken({
        daemon_start: started,
        cards_before_the_kill: built.cards,
        the_clear_before_the_kill: cleared,
        the_pane_before_the_kill: beforeTheKill,
        killed_pid: killedPid,
        what_the_restored_pane_says: restored,
        what_came_back: afterTheKill,
        what_the_next_finished_Block_would_take_with_it: theNextBlockWouldTake,
      }),
    );

    expect(restored.paneFound).toBe(true);
  });
});
