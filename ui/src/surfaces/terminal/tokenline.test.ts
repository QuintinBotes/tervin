/**
 * The token line's axis, and the one term that separates it from the design's own.
 *
 * Ruling R8 is what this file holds: the picture may plot tokens per turn against elapsed
 * time, and it may not plot them against an axis nobody measured. Every claim below is
 * about which of those two a given series gets, and the first one is the binding between
 * this module and `design/glow/sparkline-path.ts` — without it the "one term differs"
 * argument in `tokenline.ts`'s own header is a comment rather than a fact.
 */

import { describe, expect, it } from "vitest";
import { path } from "../../design/glow/sparkline-path";
import { tokenLine } from "./tokenline";

/** The design's own box for this line, `Tervin.dc.html:182`. */
const W = 44;
const H = 16;

/** `n` stamps, one every `every` milliseconds, from an arbitrary epoch. */
function evenly(n: number, every: number): number[] {
  return Array.from({ length: n }, (_, i) => 1_767_225_600_000 + i * every);
}

describe("the line against the design's own", () => {
  it("is_the_designs_own_line_exactly_when_the_readings_are_evenly_spaced", () => {
    // The whole argument for a second path function in one assertion. The vertical is
    // ported unchanged and the horizontal is the only term that moves, so a series whose
    // readings really did arrive on a uniform interval has to produce the design's string
    // character for character. A re-derivation that drifted in the fourth decimal place
    // would fail here rather than being noticed by nobody.
    const series = [400, 1200, 300, 900];
    const line = tokenLine(series, evenly(4, 30_000), W, H)!;
    expect(line.axis).toBe("time");
    expect(line.d).toBe(path([0.4 / 1.2, 1, 0.25, 0.75], W, H));
  });

  it("puts_a_reading_where_the_clock_says_rather_than_where_its_turn_number_says", () => {
    // Three turns: the first two twenty seconds apart, the third four minutes later. The
    // middle point belongs at a twelfth of the way along, and on the design's even spacing
    // it would sit at the halfway mark — which is the picture saying the long turn and the
    // short one took the same time.
    const line = tokenLine([100, 100, 100], [0, 20_000, 240_000], W, H)!;
    expect(line.axis).toBe("time");
    // The second point's x, which is the third token in `M<x> <y> L<x> <y> …`.
    expect(line.d.split(" ")[2]).toBe(`L${((20_000 / 240_000) * W).toFixed(1)}`);
    expect(line.d.split(" ")[2]).not.toBe(`L${(W / 2).toFixed(1)}`);
  });
});

describe("what happens when the clock cannot carry the axis", () => {
  it("falls_back_to_the_turns_and_says_so_rather_than_drawing_time_it_does_not_have", () => {
    // A stamp the host wrote in a format `Date.parse` did not take. The delta beside it
    // was still observed, so the reading stays in the line; what goes is the claim about
    // when, and the caller is told.
    const line = tokenLine([100, 200, 300], [0, Number.NaN, 240_000], W, H)!;
    expect(line.axis).toBe("turns");
    expect(line.d).toBe(path([1 / 3, 2 / 3, 1], W, H));
  });

  it("refuses_an_axis_from_two_arrays_that_cannot_be_paired_up", () => {
    // Not a clock with gaps in it: the two are read by index, so a stamps array of another
    // length is two series nobody can say belong to each other.
    expect(tokenLine([100, 200, 300], [0, 1000], W, H)!.axis).toBe("turns");
    expect(tokenLine([100, 200, 300], undefined, W, H)!.axis).toBe("turns");
  });

  it("refuses_an_axis_from_a_batch_that_all_arrived_at_once", () => {
    // Real, and not an error: held events released together carry the stamps they were
    // recorded with, and a window with no elapsed time in it is not an elapsed-time axis.
    expect(tokenLine([100, 200], [500, 500], W, H)!.axis).toBe("turns");
    // And a clock that went backwards, which is the same absence with a different cause.
    expect(tokenLine([100, 200], [900, 500], W, H)!.axis).toBe("turns");
  });
});

describe("what is not a line at all", () => {
  it("draws_nothing_from_a_single_reading_however_many_tokens_it_carried", () => {
    // One point cannot be a line and the arithmetic divides by `n - 1`. The distinction
    // the caller then has to make is the honest one: *tokens were reported* is a different
    // sentence from *no tokens were reported*, and this returns the same null for neither.
    expect(tokenLine([900], [0], W, H)).toBeNull();
    expect(tokenLine([], [], W, H)).toBeNull();
    expect(tokenLine(undefined, undefined, W, H)).toBeNull();
  });

  it("draws_a_flat_floor_for_a_run_of_zeroes_rather_than_dividing_by_the_peak", () => {
    // A runtime that reported a snapshot whose totals never moved. Zero over zero is not a
    // shape, and the flat line at the floor is what "nothing was added" looks like — as
    // against no line at all, which is what "nothing was reported" looks like.
    const line = tokenLine([0, 0, 0], evenly(3, 1000), W, H)!;
    expect(line.d).toBe(path([0, 0, 0], W, H));
  });
});
