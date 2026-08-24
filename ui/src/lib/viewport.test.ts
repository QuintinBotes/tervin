/**
 * The distance from the live end of a pane, and how it is said.
 *
 * The arithmetic is one subtraction, so what is worth pinning is the edges: the two
 * readings that mean "nothing to jump to", and the singular, which is the case a
 * template string gets wrong and nobody notices until they are one line from the bottom.
 */

import { describe, expect, it } from "vitest";
import { atLiveEnd, describeBehind, linesBehind } from "./viewport";

describe("linesBehind", () => {
  it("is zero when the viewport is already at the live end", () => {
    // The state every pane is in while it is being typed into, and the one the strip
    // must not appear for.
    expect(linesBehind(0, 0)).toBe(0);
    expect(linesBehind(4200, 4200)).toBe(0);
  });

  it("counts the rows between the viewport and the end of the buffer", () => {
    expect(linesBehind(150, 200)).toBe(50);
    expect(linesBehind(0, 10_000)).toBe(10_000);
  });

  it("reads a negative distance as none rather than as a count", () => {
    // `viewportY` and `baseY` are two reads of a buffer that keeps moving, and a reflow
    // landing between them can put the pair briefly out of order. "-3 lines below" is a
    // sentence about nothing; the next frame has the real answer.
    expect(linesBehind(200, 150)).toBe(0);
    expect(linesBehind(Number.NaN, 100)).toBe(0);
  });
});

describe("atLiveEnd", () => {
  it("holds_the_viewport_where_it_was_put_when_the_reader_has_scrolled_up", () => {
    // The whole of spec 21.2's no-autoscroll rule. One line of 12px mono at 1.55 is
    // 18.6px, so a container 40px short of its end is two lines short of it: a reader is
    // holding position there and the arriving line must not move them.
    expect(atLiveEnd(0, 4000, 400)).toBe(false);
    expect(atLiveEnd(3560, 4000, 400)).toBe(false);
  });

  it("follows_new_output_when_the_reader_is_already_at_the_bottom", () => {
    expect(atLiveEnd(3600, 4000, 400)).toBe(true);
    // A container with less content than height has nowhere to scroll and is at its end
    // by definition — the state a fresh log opens in, where following is what it should
    // do rather than what it must not.
    expect(atLiveEnd(0, 0, 400)).toBe(true);
  });

  it("reads_a_fractional_pixel_off_the_bottom_as_the_bottom", () => {
    // `scrollHeight` is an integer while the other two are fractional on a 2x display,
    // so a container scrolled fully down reports a remainder of well under a pixel. Read
    // strictly, that would stop the log ever following its own output.
    expect(atLiveEnd(3599.5, 4000, 400)).toBe(true);
    // And the slack does not swallow a line: 2px is a ninth of one.
    expect(atLiveEnd(3597, 4000, 400)).toBe(false);
  });
});

describe("describeBehind", () => {
  it("says one line in the singular", () => {
    expect(describeBehind(1)).toBe("1 line below");
  });

  it("says how many lines, in plain digits", () => {
    expect(describeBehind(2)).toBe("2 lines below");
    // No thousands separator: the string is a live counter and also what a screen
    // reader announces, and grouping is the one thing in it that varies by locale.
    expect(describeBehind(12_000)).toBe("12000 lines below");
  });
});
