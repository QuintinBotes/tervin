/**
 * Where ⌘↑ and ⌘↓ decide to go.
 *
 * The claim under test is that each press moves by exactly one command and stops at the
 * ends. Both halves have a failure mode that looks like a working feature: a comparison
 * that is not strict leaves the viewport where it is and the key appears dead, and a
 * wrap turns "one more" into a jump to the other end of the session with nothing on
 * screen to say it happened.
 */

import { describe, expect, it } from "vitest";
import { nextMarkLine } from "./blocknav";

/** Command starts as xterm reports them: scrollback line numbers, unsorted. */
const marks = [10, 200, 500];

describe("nextMarkLine", () => {
  it("moves_back_to_the_command_whose_output_you_are_reading", () => {
    // Three screens into the third command's output, ⌘↑ means that command's start —
    // not ten lines up, and not the first command of the session.
    expect(nextMarkLine(marks, 640, false)).toBe(500);
    expect(nextMarkLine(marks, 260, false)).toBe(200);
  });

  it("moves_forward_to_the_next_command_rather_than_the_last_one", () => {
    expect(nextMarkLine(marks, 0, true)).toBe(10);
    expect(nextMarkLine(marks, 15, true)).toBe(200);
  });

  it("moves_off_a_command_it_is_already_sitting_on", () => {
    // The boundary that decides whether the key repeats or stalls: after one press the
    // viewport top *is* a mark, so a non-strict comparison would choose it again.
    expect(nextMarkLine(marks, 500, false)).toBe(200);
    expect(nextMarkLine(marks, 200, false)).toBe(10);
    expect(nextMarkLine(marks, 200, true)).toBe(500);
  });

  it("stops_at_the_oldest_and_newest_command_instead_of_wrapping", () => {
    expect(nextMarkLine(marks, 10, false)).toBeNull();
    expect(nextMarkLine(marks, 0, false)).toBeNull();
    expect(nextMarkLine(marks, 500, true)).toBeNull();
    expect(nextMarkLine(marks, 900, true)).toBeNull();
  });

  it("has_nowhere_to_go_in_a_pane_where_no_command_has_been_recorded", () => {
    // The pane a program was launched into, and the pane whose shell hook did not load:
    // both reach here, and the answer has to be "nothing", not "line 0".
    expect(nextMarkLine([], 400, false)).toBeNull();
    expect(nextMarkLine([], 400, true)).toBeNull();
  });

  it("ignores_commands_whose_lines_have_been_trimmed_from_scrollback", () => {
    // xterm reports -1 for a disposed marker. Read as a line number it is above every
    // real one, so ⌘↑ would scroll to the top of the buffer for a command that is no
    // longer in it.
    expect(nextMarkLine([-1, -1, 200], 400, false)).toBe(200);
    expect(nextMarkLine([-1, -1], 400, false)).toBeNull();
    expect(nextMarkLine([-1, -1], 400, true)).toBeNull();
  });

  it("navigates_a_pane_that_has_run_exactly_one_command", () => {
    // The first minute of a session, where an off-by-one is easiest to ship.
    expect(nextMarkLine([42], 300, false)).toBe(42);
    expect(nextMarkLine([42], 42, false)).toBeNull();
    expect(nextMarkLine([42], 42, true)).toBeNull();
    expect(nextMarkLine([42], 0, true)).toBe(42);
  });

  it("answers_from_the_lines_it_is_given_rather_than_their_order", () => {
    // Markers are pushed in the order commands ran, but reflow renumbers them and a
    // trimmed marker is spliced out, so nothing keeps the array sorted.
    const unsorted = [500, 10, 200];
    expect(nextMarkLine(unsorted, 300, false)).toBe(200);
    expect(nextMarkLine(unsorted, 300, true)).toBe(500);
  });
});
