/**
 * A Thread's token line: tokens per turn, plotted against the clock rather than against
 * the count of turns.
 *
 * **This exists because of ruling R8, and it is one term of the design's own arithmetic.**
 * `design/tervin/sparkline-path.ts` is the design's `path()` ported unchanged, and its
 * horizontal step is `i * (w / (n - 1))` — every reading the same distance from the last.
 * That is the right picture for a series sampled on a timer, which is what the design file
 * draws: 22 points, one per second. It is the wrong picture for ours. A `cost.updated`
 * arrives once per *turn*, so a six-minute turn and a ten-second turn each contribute one
 * point, and drawing them the same distance apart is the interface claiming a sampling
 * interval nobody measured.
 *
 * So the vertical is the design's, character for character, and the horizontal is the
 * fraction of the elapsed span each reading actually landed at.
 * `tokenline.test.ts::is_the_designs_own_line_exactly_when_the_readings_are_evenly_spaced`
 * is what holds the two together: the string this produces and the string `path()`
 * produces are compared for a series whose stamps are uniform, so the one term that
 * differs cannot quietly become two.
 *
 * **The axis is reported rather than assumed.** Two things put a series back on the even
 * spacing — a stamp that would not parse, and a whole series inside one millisecond — and
 * each of them is a real answer rather than an error: the line is still every reading that
 * was taken, it is just no longer a claim about when. The caller is told which it got so
 * the card can say so.
 *
 * There used to be a third, and it is gone because it became unwritable rather than because
 * it stopped mattering. The store held the deltas and their stamps in two maps read by
 * index, so a pair of different lengths was a real state and this module refused an axis
 * from it; handover H-C collapsed the two into one array of `{ delta, at }`, and a pairing
 * that cannot be expressed needs no guard. The type holds it now.
 */

import type { CostPoint } from "../../lib/store";

/** The line, and what its horizontal axis turned out to be. */
export interface TokenLine {
  /** The SVG path, in the box's own user units. */
  d: string;
  /**
   * `time` when the horizontal axis is elapsed wall-clock, `turns` when it is the
   * readings themselves. Never guessed: `turns` is only ever the fallback below.
   */
  axis: "time" | "turns";
}

/**
 * The line for one Thread, or null where there is nothing a line could be drawn through.
 *
 * @param points the readings the store recorded for this Thread, oldest first
 * @param w the box's width in user units
 * @param h the box's height in user units
 */
export function tokenLine(
  points: readonly CostPoint[] | undefined,
  w: number,
  h: number,
): TokenLine | null {
  // One reading is not a line, and the arithmetic below divides by `n - 1`. The absence is
  // the caller's to describe: a single point is *tokens were reported*, which is a
  // different sentence from *no tokens were reported*.
  if (!points || points.length < 2) return null;

  // Against the series' own tallest point rather than a fixed ceiling, which is
  // `TokenSparkline`'s reason and is unchanged here: there is no number of tokens per turn
  // that means "full", so the only honest vertical scale is the one the data brings.
  const peak = Math.max(...points.map((point) => point.delta));
  const values = points.map((point) => (peak > 0 ? point.delta / peak : 0));

  const xs = elapsedFractions(points);
  return {
    axis: xs === null ? "turns" : "time",
    d: values
      .map((v, i) => {
        const x = xs === null ? i / (values.length - 1) : xs[i]!;
        // The vertical is `sparkline-path.ts`'s, which is `Components.dc.html` line 302's:
        // half a stroke reserved at the top and half at the bottom, so a reading at the
        // peak is drawn against the box rather than clipped by it.
        return `${i ? "L" : "M"}${(x * w).toFixed(1)} ${(h - 1 - v * (h - 2)).toFixed(1)}`;
      })
      .join(" "),
  };
}

/**
 * Each reading's position along the elapsed span, 0 to 1, or null where the clock cannot
 * carry the axis.
 *
 * Null rather than a repaired array, because every repair available here is an invention:
 * a missing stamp interpolated from its neighbours is a moment nobody observed, and a
 * series pinned to `Date.now()` is timed by when this window read it rather than by when
 * the runtime said it.
 */
function elapsedFractions(points: readonly CostPoint[]): number[] | null {
  // One unreadable stamp takes the whole axis, not just its own point: the alternative is
  // placing the readings around it, which is a picture built on a moment nobody observed.
  if (!points.every((point) => Number.isFinite(point.at))) return null;
  const first = points[0]!.at;
  const span = points[points.length - 1]!.at - first;
  // Zero span is every reading inside one millisecond, which is real on a replayed or
  // held batch; a negative one is a clock that went backwards. Neither is an axis.
  if (!(span > 0)) return null;
  return points.map((point) => (point.at - first) / span);
}
