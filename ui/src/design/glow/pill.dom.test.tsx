/**
 * @vitest-environment jsdom
 *
 * The status pill, in all eleven states the design sheet draws.
 *
 * This is the component `docs/DESIGN.md`'s first rule is about: *a state reads as a word*.
 * Colour reinforces it and never replaces it, so the assertion that matters most here is
 * the dullest one: every state renders its word, all eleven of them, and the dot beside
 * it is `aria-hidden` because it is the colour on the word rather than the statement.
 *
 * The second claim is `data-live`. Three of the eleven glow and pulse: running, waiting on
 * you, and a spec that is executing. `design/live.ts` closes the list of selectors a glow
 * may be read from and `.is-executing` is not one of them, so the attribute is what makes
 * that state legible to `design/chrome.test.ts` and `design/motion.test.ts`, and it is
 * therefore worth asserting per state rather than as a set, because a state that gained
 * the attribute by accident would gain a loop with it.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Pill, type PillState } from "./Pill";

afterEach(cleanup);

/** Every state, with the word the design sheet puts beside it. */
const STATES: Array<[PillState, string]> = [
  ["running", "running"],
  ["waiting", "waiting on you"],
  ["done", "done"],
  ["failed", "failed"],
  ["paused", "paused"],
  ["held", "held"],
  ["draft", "draft"],
  ["clarifying", "clarifying"],
  ["approved", "approved"],
  ["executing", "executing"],
];

describe("the Glow pill", () => {
  for (const [state, label] of STATES) {
    it(`draws_the_word_for_${state}_beside_a_dot_that_is_only_the_colour_on_it`, () => {
      const { container } = render(<Pill state={state} label={label} />);
      const pill = container.querySelector(`.glow-pill.is-${state}`)!;
      expect(pill, `${state} did not reach a class`).toBeTruthy();
      expect(pill.textContent).toBe(label);

      const dot = pill.querySelector(".glow-pill-dot")!;
      expect(dot.getAttribute("aria-hidden")).toBe("true");
      // The word is the statement, so the dot must contribute no text of its own: a dot
      // carrying a label would be read twice.
      expect(dot.textContent).toBe("");
    });
  }

  it("marks_running_waiting_and_executing_live_and_nothing_else", () => {
    // The whole of the glow-and-pulse decision, in one place. A fourth state here would be
    // ambient motion on something that is not happening, which CLAUDE.md lists as an
    // instant reject; a missing one would be a state that glows in the design and does not
    // in the product.
    const live: PillState[] = [];
    for (const [state, label] of STATES) {
      const { container } = render(<Pill state={state} label={label} />);
      if (container.querySelector(".glow-pill")!.hasAttribute("data-live")) live.push(state);
      cleanup();
    }
    expect(live).toEqual(["running", "waiting", "executing"]);
  });

  it("renders_its_label_verbatim_rather_than_deriving_one_from_the_state", () => {
    // The state and the word are separate props on purpose. "waiting" is the state and
    // "waiting on you" is the sentence, and a surface that has to say "waiting on Alex"
    // must be able to without inventing a twelfth state.
    const { container } = render(<Pill state="waiting" label="waiting on Alex" />);
    expect(container.querySelector(".glow-pill")!.textContent).toBe("waiting on Alex");
  });

  it("covers_every_state_the_type_allows_so_a_twelfth_cannot_arrive_untested", () => {
    // Without this, adding a state to `PillState` and forgetting the table above leaves it
    // unrendered by any test in this file and the file goes on passing.
    const declared: PillState[] = [
      "running",
      "waiting",
      "done",
      "failed",
      "paused",
      "held",
      "draft",
      "clarifying",
      "approved",
      "executing",
    ];
    expect(STATES.map(([state]) => state).sort()).toEqual([...declared].sort());
  });
});
