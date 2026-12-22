/**
 * @vitest-environment jsdom
 *
 * A state is a glyph and a word, never a colour on its own.
 *
 * `StateGlyph` is the one way the redrawn interface says what something is doing, which
 * is what lets one test hold "never show state by colour alone" for every surface that
 * uses it. `dots.test.ts` held that for the old status dots and stays until they go.
 *
 * Not checked here: that the spinner turns, or stops under reduced motion, in the window.
 * jsdom runs no animation and evaluates no media query. What is checked is that the
 * running glyph asks for the turn and that `theme.css` withdraws it.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { StateGlyph, type GlyphState } from "./StateGlyph";

afterEach(cleanup);

/** Every state the screens draw, with the word a person reads. */
const STATES: Array<[state: GlyphState, word: string]> = [
  ["running", "Running"],
  ["waitingApproval", "Waiting for approval"],
  ["waitingAnswer", "Waiting for an answer"],
  ["observed", "Observed"],
  ["queued", "Queued"],
  ["merging", "Merging"],
  ["finished", "Finished"],
  ["failed", "Failed"],
  ["stopped", "Stopped"],
  [{ exit: 0 }, "exit 0"],
  [{ exit: 130 }, "exit 130"],
  ["done", "Done"],
  ["cancelled", "Cancelled"],
  ["notReviewed", "Not reviewed"],
  ["accepted", "Accepted"],
  ["found", "Found"],
  ["notFound", "Not found"],
  ["couldNotCheck", "Could not check"],
  ["connected", "Connected"],
  ["ownedHere", "Owned by this window"],
  ["lost", "Lost"],
];

const draw = (state: GlyphState) => render(<StateGlyph state={state} />).container;

describe("StateGlyph", () => {
  it("every_state_draws_a_glyph_and_a_word", () => {
    for (const [state, word] of STATES) {
      const drawn = draw(state);
      expect(drawn.textContent, JSON.stringify(state)).toBe(word);
      // The glyph is decoration beside the word, so a screen reader hears the word once.
      const glyph = drawn.querySelector("svg");
      expect(glyph, JSON.stringify(state)).not.toBeNull();
      expect(glyph!.getAttribute("aria-hidden")).toBe("true");
      cleanup();
    }
  });

  it("a_failed_exit_and_a_clean_one_are_told_apart_by_the_glyph_as_well_as_the_number", () => {
    const shape = (state: GlyphState) => draw(state).querySelector("svg")!.innerHTML;
    expect(shape({ exit: 0 })).not.toBe(shape({ exit: 1 }));
    expect(shape({ exit: 0 })).toBe(shape("finished"));
    expect(shape({ exit: 1 })).toBe(shape("failed"));
  });

  it("only_what_is_running_is_live_and_only_that_turns", () => {
    for (const [state] of STATES) {
      const drawn = draw(state);
      const live = drawn.querySelectorAll("[data-live]").length;
      const turning = drawn.querySelectorAll('[class*="animate-"]').length;
      expect([live, turning], JSON.stringify(state)).toEqual(state === "running" || state === "merging" ? [1, 1] : [0, 0]);
      cleanup();
    }
  });

  it("reduced_motion_stops_the_turn_and_keeps_the_word", () => {
    // The stop is one unlayered rule in `theme.css` over every class that starts an
    // animation, so it holds whatever variant the class was written under.
    // By working directory and not `import.meta.url`, which is not a file URL under jsdom.
    const path = ["ui/src/design/theme.css", "src/design/theme.css"]
      .map((candidate) => resolve(process.cwd(), candidate))
      .find((candidate) => existsSync(candidate));
    if (!path) throw new Error(`theme.css was not found from ${process.cwd()}`);
    const theme = readFileSync(path, "utf8");
    const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(theme);
    expect(reduced, "theme.css has no reduced-motion block").not.toBeNull();
    expect(reduced![1]).toMatch(/\[class\*="animate-"\]\s*\{\s*animation:\s*none;/);

    const drawn = draw("running");
    expect(drawn.querySelector('[class*="animate-"]')).not.toBeNull();
    // The word is not part of the animation, so stopping the glyph leaves it.
    expect(drawn.textContent).toBe("Running");
  });

  it("observed_never_reads_approved", () => {
    expect(draw("observed").textContent).toBe("Observed");
    cleanup();
    for (const [state] of STATES) {
      expect(draw(state).textContent, JSON.stringify(state)).not.toMatch(/approv(ed|al given)|allowed/i);
      cleanup();
    }
  });
});
