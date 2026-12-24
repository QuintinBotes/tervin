/**
 * The terminal renderer's frames, counted outside React (spec 016 E7).
 *
 * Every pane's `term.onRender` asks for the next animation frame and that frame's timestamp
 * is noted here. Diagnostics reads and clears the counts once a second; nothing here is
 * state, because a store update per frame is the cost this exists to measure.
 *
 * A gap is late when it is over twice the mean gap of the first second of drawing. A gap
 * over a second is the output pausing, not a frame drawn late, and starts a new run.
 */

const IDLE_MS = 1000;

let frames = 0;
let late = 0;
let last: number | null = null;
let baseline: number | null = null;
let firstAt: number | null = null;
let firstGaps = 0;
let firstSum = 0;

export function noteFrame(at: number): void {
  frames += 1;
  const gap = last === null ? null : at - last;
  last = at;
  if (gap === null || gap > IDLE_MS) return;
  if (baseline === null) {
    firstAt ??= at - gap;
    firstGaps += 1;
    firstSum += gap;
    if (at - firstAt >= 1000) baseline = firstSum / firstGaps;
  } else if (gap > 2 * baseline) {
    late += 1;
  }
}

/** The frames and late frames since the last read, and nothing kept of them. */
export function readFrames(): { frames: number; late: number } {
  const read = { frames, late };
  frames = 0;
  late = 0;
  return read;
}

export function resetFrames(): void {
  readFrames();
  last = baseline = firstAt = null;
  firstGaps = firstSum = 0;
}

let asked = false;

/** For `term.onRender`: at most one animation frame asked for at a time, across panes. */
export function frameDrawn(): void {
  if (asked || typeof requestAnimationFrame !== "function") return;
  asked = true;
  requestAnimationFrame((at) => {
    asked = false;
    noteFrame(at);
  });
}
