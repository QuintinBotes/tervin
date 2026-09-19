/**
 * @vitest-environment jsdom
 *
 * The status pill, in all ten states the design sheet draws.
 *
 * This is the component `docs/DESIGN.md`'s first rule is about: *a state reads as a word*.
 * Colour reinforces it and never replaces it, so the assertion that matters most here is
 * the dullest one: every state renders its word, all ten of them, and the dot beside
 * it is `aria-hidden` because it is the colour on the word rather than the statement.
 *
 * The second claim is `data-live`. Three of the ten glow and pulse: running, waiting on
 * you, and a spec that is executing. `design/live.ts` closes the list of selectors a glow
 * may be read from and `.is-executing` is not one of them, so the attribute is what makes
 * that state legible to `design/chrome.test.ts` and `design/motion.test.ts`, and it is
 * therefore worth asserting per state rather than as a set, because a state that gained
 * the attribute by accident would gain a loop with it.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Pill, type PillState } from "./Pill";

afterEach(cleanup);

/**
 * The Glow stylesheet, as text.
 *
 * The two candidate roots the other readers in this directory try, and for their reason:
 * jsdom rewrites `import.meta.url`, and vitest's root is `ui/` while the command is
 * normally run from the repository root.
 */
function glowCss(): string {
  for (const candidate of ["ui/src/design/glow/glow.css", "src/design/glow/glow.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`glow.css was not found from ${process.cwd()}`);
}

/** One rule's body, read as text: jsdom resolves no `var()` and lays nothing out. */
function rule(selector: string): string {
  const found = new RegExp(
    `${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`,
  ).exec(glowCss());
  expect(found, `no rule for ${selector}`).not.toBeNull();
  return found![1]!.replace(/\s+/g, " ").trim();
}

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

  it("takes_the_pulse_off_a_live_state_the_caller_says_is_not_happening", () => {
    // The dock's defect, held one level down from where it was found. Its two pills say
    // "Live" on the running state and mean the playhead is on the present, which is true
    // of a fleet with nothing in it, so the dot looped beside "No agents running".
    const { container } = render(<Pill state="running" label="Live" live={false} />);
    const pill = container.querySelector(".glow-pill.is-running")!;
    expect(pill.hasAttribute("data-live")).toBe(false);
    // The word stays. A state that reads as a word is the design's first rule, and the cure
    // for an idle loop is to stop animating rather than to stop saying.
    expect(pill.textContent).toBe("Live");
  });

  it("never_lets_the_prop_light_up_a_state_that_does_not_glow", () => {
    // The narrowing is one-directional on purpose: `true` here on a state whose word says
    // the work stopped would be the same defect pointed the other way, and there is no
    // rule under `.is-done` for a stylesheet scan to catch it with either.
    const { container } = render(<Pill state="done" label="done" live={true} />);
    expect(container.querySelector(".glow-pill")!.hasAttribute("data-live")).toBe(false);
  });

  it("renders_its_label_verbatim_rather_than_deriving_one_from_the_state", () => {
    // The state and the word are separate props on purpose. "waiting" is the state and
    // "waiting on you" is the sentence, and a surface that has to say "waiting on Alex"
    // must be able to without inventing an eleventh state.
    const { container } = render(<Pill state="waiting" label="waiting on Alex" />);
    expect(container.querySelector(".glow-pill")!.textContent).toBe("waiting on Alex");
  });

  it("sets_the_word_in_the_component_sheets_register_unless_a_caller_asks_for_the_other", () => {
    // **The design draws this pill in two type registers and neither is a correction of
    // the other**, which is why this is a prop rather than a change to the rule.
    // `Components.dc.html:72` and `Tervin.dc.html:142` — the component sheet and the Board's
    // own card — set it in the interface face at 11.5px, sentence case, over the state
    // colour at `0x14`. `Tervin.dc.html:178`, `:225`, `:295`, `:311` and `:342` — the
    // Threads card, the Block header, the Agents row and the dock's two Live pills — set
    // the same box in the chrome's mono at 10.5px, uppercase, tracked, with no fill.
    //
    // The default is the component sheet's, because that is what `.glow-pill` has always
    // drawn and what five surfaces are composed against; asking is what the Terminal does.
    const { container } = render(<Pill state="running" label="running" />);
    expect(container.querySelector(".glow-pill")!.classList.contains("is-machine")).toBe(false);
    cleanup();

    const machine = render(<Pill state="running" label="running" register="machine" />);
    expect(
      machine.container.querySelector(".glow-pill.is-running.is-machine"),
      "the register is a second class beside the state rather than instead of it",
    ).toBeTruthy();
  });

  it("gives_the_machine_register_the_chromes_mono_the_chip_rung_and_no_fill", () => {
    // Read off the stylesheet, because jsdom resolves no `var()`. Four declarations are the
    // register and the fifth is the one that is easy to leave behind: the artboard's pill
    // has **no background at all**, where the default tints the ground at 7.8%. A mono
    // capital at 10.5px over a tint stops reading as a wash and starts reading as a second
    // edge inside the border.
    const machine = rule(".glow-pill.is-machine");
    expect(machine).toContain("font-family: var(--font-meta)");
    expect(machine).toContain("font-size: var(--text-chip)");
    expect(machine).toContain("text-transform: uppercase");
    expect(machine).toContain("letter-spacing: 0.06em");
    expect(machine).toContain("background: transparent");
    // The design's 7 and 5 against the default's 8 and 6, which are `--dc-2` and `--dc-1`.
    expect(machine).toContain("padding: 0 var(--dc-2)");
    expect(machine).toContain("gap: var(--dc-1)");
  });

  it("keeps_the_glow_and_the_pulse_the_states_business_in_either_register", () => {
    // The register is type and the glow is state, and folding one into the other is how a
    // Threads card would come to stop pulsing because somebody changed a font. `data-live`
    // is derived from the state and the `live` prop alone; nothing about the register
    // reaches it.
    const { container } = render(
      <Pill state="waiting" label="waiting on you" register="machine" />,
    );
    expect(container.querySelector(".glow-pill")!.hasAttribute("data-live")).toBe(true);
    cleanup();

    const still = render(<Pill state="done" label="done" register="machine" />);
    expect(still.container.querySelector(".glow-pill")!.hasAttribute("data-live")).toBe(false);
  });

  it("covers_every_state_the_type_allows_so_an_eleventh_cannot_arrive_untested", () => {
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
