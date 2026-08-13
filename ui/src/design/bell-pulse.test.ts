/**
 * The visual bell is described in two files, and this is what stops them drifting.
 *
 * `TerminalPane.tsx` owns how long `data-bell` stays on the pane; `base.css` owns what
 * the pane looks like while it is on. Neither can read the other, and the failure when
 * they disagree is silent rather than loud: an animation longer than the attribute is
 * cut off mid-fade, and one shorter than it leaves the border at full strength for the
 * remainder — both of which look like a rendering glitch rather than like a bug with a
 * cause.
 *
 * The behaviour these two describe together is asserted in `app.bell.dom.test.tsx`,
 * which rings a real terminal. This is the pair of static facts that test cannot reach:
 * jsdom applies no stylesheet, so nothing there can tell whether the border would
 * actually be drawn, or drawn under a motion preference.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DESIGN = new URL("./", import.meta.url).pathname;

const CSS = readFileSync(join(DESIGN, "base.css"), "utf8");
const PANE = readFileSync(join(DESIGN, "../components/TerminalPane.tsx"), "utf8");

/** The body of a `@media` block, found by counting braces rather than by regex. */
function mediaBlock(query: string): string {
  const at = CSS.indexOf(`@media ${query}`);
  expect(at, `no @media ${query} block in base.css`).toBeGreaterThanOrEqual(0);
  const open = CSS.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < CSS.length; i++) {
    if (CSS[i] === "{") depth += 1;
    else if (CSS[i] === "}") {
      depth -= 1;
      if (depth === 0) return CSS.slice(open + 1, i);
    }
  }
  throw new Error(`unterminated @media ${query} block`);
}

describe("the pulse described in CSS is the pulse the pane times", () => {
  it("uses_the_same_duration_on_both_sides", () => {
    const timed = /BELL_PULSE_MS = (\d+)/.exec(PANE);
    const animated = /animation: bell-pulse (\d+)ms/.exec(CSS);
    expect(timed, "TerminalPane.tsx no longer declares BELL_PULSE_MS").not.toBeNull();
    expect(animated, "base.css no longer animates bell-pulse").not.toBeNull();
    expect(animated![1]).toBe(timed![1]);
  });

  it("still_marks_the_border_when_motion_is_reduced", () => {
    // The blanket reduced-motion override collapses every animation to 0.01ms. A fade
    // that ends on a transparent border would therefore end instantly and be seen by
    // nobody — so the fade is guarded, and the mark itself is declared outside both
    // blocks where the override cannot reach it.
    const noPreference = mediaBlock("(prefers-reduced-motion: no-preference)");
    expect(noPreference).toContain("animation: bell-pulse");

    const reduce = mediaBlock("(prefers-reduced-motion: reduce)");
    expect(reduce).not.toContain("data-bell");

    const outside = CSS.replace(noPreference, "").replace(reduce, "");
    expect(outside).toMatch(
      /\.terminal-surface\[data-bell\]\s*\{[^}]*box-shadow:\s*inset[^}]*\}/,
    );
  });
});
