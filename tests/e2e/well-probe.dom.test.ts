/**
 * @vitest-environment jsdom
 *
 * Real xterm writes and decorations, because registration without a rendered element
 * is the defect. jsdom supplies no layout, so only cell dimensions stand in for a window.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Terminal } from "@xterm/xterm";
import { registerWalkProbe, waitForWalkDrain, waitForWalkProbes } from "./well";
import type { WalkProbeState } from "./well";

// A small buffer reaches scrollback saturation with a handful of real writes.
const ROWS = 3;
const SCROLLBACK = 5;
// These tests yield to xterm's timers; a second bounds a missing callback under load.
const WAIT_MS = 1_000;
// Shorter than the scenario's quiet window so delayed writes fit in a unit test.
const QUIET_MS = 40;
// Eight observations per quiet window leave timers room to deliver the delayed write.
const POLL_MS = 5;
const PANE = "walk-probe";

let term: Terminal;
let host: HTMLElement;
let nativeRaf: typeof requestAnimationFrame;
let nativeCaf: typeof cancelAnimationFrame;
const w = window as unknown as {
  __tervinWell?: { handles: Map<string, { term: Terminal }> };
  __pump?: { queue: [number, FrameRequestCallback][] };
  __well?: WalkProbeState;
};

beforeAll(() => {
  // jsdom has no layout. The same 8 by 15 cell used by app.harness lets xterm
  // create its own decoration elements; no assertion depends on those pixel values.
  const cellWidth = 8;
  const cellHeight = 15;
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains("xterm-char-measure-element")
        ? cellWidth * (this.textContent?.length || 1) : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains("xterm-char-measure-element") ? cellHeight : 0;
    },
  });
  // CoreBrowserService asks for a media query; jsdom has no display to query.
  window.matchMedia = (media: string) => ({
    media, matches: false, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
    dispatchEvent: () => false,
  });
});

beforeEach(() => {
  nativeRaf = window.requestAnimationFrame;
  nativeCaf = window.cancelAnimationFrame;
  w.__pump = { queue: [] };
  let next = 0;
  window.requestAnimationFrame = (callback) => {
    const id = ++next;
    w.__pump!.queue.push([id, callback]);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    w.__pump!.queue = w.__pump!.queue.filter(([key]) => key !== id);
  };
  term = new Terminal({ allowProposedApi: true, cols: 80, rows: ROWS, scrollback: SCROLLBACK });
  host = document.createElement("div");
  document.body.appendChild(host);
  term.open(host);
  w.__tervinWell = { handles: new Map([[PANE, { term }]]) };
});

afterEach(() => {
  term.dispose();
  host.remove();
  window.requestAnimationFrame = nativeRaf;
  window.cancelAnimationFrame = nativeCaf;
  delete w.__tervinWell;
  delete w.__pump;
  delete w.__well;
});

function write(text: string): Promise<void> {
  return new Promise((resolve) => term.write(text, resolve));
}

describe("the walk waits for parsed output", () => {
  it("does not mistake a quiet partial workload for the final command reaching the pane", async () => {
    await write("tervin % seq 2 ; : 1\r\n1\r\n2\r\ntervin % ");
    const seen = await waitForWalkDrain(PANE, "seq 2 ; : 2", 2, QUIET_MS, POLL_MS, POLL_MS);
    expect(seen.ready).toBe(false);
    expect(seen.finalOutput).toBe(false);
  });

  it("waits for late output even when buffer length cannot grow", async () => {
    await write("old\r\n".repeat(ROWS + SCROLLBACK));
    const length = term.buffer.active.length;
    const waiting = waitForWalkDrain(PANE, "seq 2 ; : 2", 2, WAIT_MS, QUIET_MS, POLL_MS);
    await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
    await write("tervin % seq 2 ; : 2\r\n1\r\n2\r\ntervin % ");
    const seen = await waiting;
    expect(seen.ready).toBe(true);
    expect(seen.parsed).toBeGreaterThan(0);
    expect(seen.bufferLength).toBe(length);
  });
});

describe("the walk waits for both rendered elements", () => {
  it("accepts callbacks from real decorations and retains the bracket's rows", async () => {
    await write("row\r\n".repeat(ROWS + SCROLLBACK));
    term.scrollToTop();
    expect(registerWalkProbe(PANE, "low")).toBe(true);
    const cursor = term.buffer.active.baseY + term.buffer.active.cursorY;
    // The high row is deliberately visited before the wait, as the scenario parks there.
    const due = w.__pump!.queue.splice(0);
    for (const [, callback] of due) callback(performance.now());
    term.scrollToBottom();
    expect(registerWalkProbe(PANE, "high")).toBe(true);
    const seen = await waitForWalkProbes(PANE, WAIT_MS, POLL_MS);
    expect(seen.ready).toBe(true);
    expect(seen.low).toMatchObject({ fired: true, element: true, line: 0 });
    expect(seen.high).toMatchObject({ fired: true, element: true, line: cursor });
    expect(w.__well!.walk).toEqual([]);
    w.__well!.sampling = true;
    term.scrollLines(-1);
    const samplingFrame = w.__pump!.queue.splice(0);
    for (const [, callback] of samplingFrame) callback(performance.now());
    expect(w.__well!.walk.length).toBeGreaterThan(0);
    expect(w.__well!.walk.every((ms) => Number.isFinite(ms) && ms >= 0)).toBe(true);
    w.__well!.sampling = false;
    for (const dispose of w.__well!.probes) dispose();
    expect(w.__well!.evidence().ready).toBe(false);
  });

  it("refuses a high probe that never had an element instead of moving its marker", async () => {
    await write("row\r\n".repeat(ROWS + SCROLLBACK));
    term.scrollToTop();
    expect(registerWalkProbe(PANE, "low")).toBe(true);
    const cursor = term.buffer.active.baseY + term.buffer.active.cursorY;
    expect(registerWalkProbe(PANE, "high")).toBe(true);
    const seen = await waitForWalkProbes(PANE, QUIET_MS, POLL_MS);
    expect(seen.ready).toBe(false);
    expect(seen.low).toMatchObject({ fired: true, element: true });
    expect(seen.high).toMatchObject({ fired: false, element: false, line: cursor });
    expect(w.__well!.walk).toEqual([]);
  });
});
