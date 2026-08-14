/**
 * The distance from the live end of a pane, and how it is said.
 *
 * The arithmetic is one subtraction, so what is worth pinning is the edges: the two
 * readings that mean "nothing to jump to", and the singular, which is the case a
 * template string gets wrong and nobody notices until they are one line from the bottom.
 */

import { describe, expect, it } from "vitest";
import { describeBehind, linesBehind } from "./viewport";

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
