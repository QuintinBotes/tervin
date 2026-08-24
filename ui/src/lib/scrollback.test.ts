/**
 * The motions, asserted as motions.
 *
 * Every test says where the cursor ends up — `w from the last word on a line lands on
 * the first word of the next one` — rather than which branch ran. That is the only
 * thing worth checking about a vi emulation: someone with the muscle memory notices a
 * wrong `w` on the first press, and a mode that is *almost* vi costs more than one that
 * plainly is not.
 *
 * A buffer here is a list of strings, which is exactly what `BufferView` was cut down
 * to. The claims about a real terminal — that a decoration is drawn on the cursor's
 * row, that `y` reaches the clipboard, that a bare `j` gets back to the shell once the
 * mode is off — are in `components/terminal-scrollback-vi.dom.test.tsx`, which drives
 * a real `Terminal` with bytes fed through the callback a PTY writes into.
 */

import { describe, expect, it } from "vitest";
import {
  apply,
  describeScrollback,
  enterAt,
  placeAt,
  reanchor,
  selectionSpan,
  withQuery,
  type BufferView,
  type ScrollbackState,
} from "./scrollback";
import type { Keystroke } from "./editing";

/** The grid these tests measure against, wide enough that nothing wraps by accident. */
const COLS = 20;

/** A buffer written as lines, with row 0 the oldest line still in scrollback. */
function view(lines: string[], cols = COLS): BufferView {
  return {
    top: 0,
    bottom: lines.length - 1,
    cols,
    line: (row) => lines[row] ?? "",
  };
}

const key = (k: string, mods: Partial<Keystroke> = {}): Keystroke => ({
  key: k,
  ctrl: false,
  alt: false,
  meta: false,
  shift: false,
  ...mods,
});

/** Press keys in order, carrying the state along, and hand back the last state. */
function press(start: ScrollbackState, keys: string[], buffer: BufferView): ScrollbackState {
  let state = start;
  for (const k of keys) {
    const step = apply(state, key(k), buffer);
    if ("state" in step) state = step.state;
  }
  return state;
}

/** Cursor as `row:col`, which reads far better in a failure than two expectations. */
const at = (state: ScrollbackState) => `${state.row}:${state.col}`;

const LOG = [
  "make: entering build",
  "  cc main.c",
  "error: undefined ref",
  "",
  "make: leaving build",
];

describe("moving the cursor", () => {
  it("hjkl_moves_one_cell_and_stops_at_the_edges_of_the_buffer", () => {
    const buffer = view(LOG);
    expect(at(press(enterAt(2, 3), ["j"], buffer))).toBe("3:3");
    expect(at(press(enterAt(2, 3), ["k"], buffer))).toBe("1:3");
    expect(at(press(enterAt(2, 3), ["h"], buffer))).toBe("2:2");
    expect(at(press(enterAt(2, 3), ["l"], buffer))).toBe("2:4");

    // The edges are stops rather than wraps. A `k` at the oldest line in scrollback has
    // nowhere older to go, and a cursor that reappeared at the bottom would read as the
    // buffer having scrolled.
    expect(at(press(enterAt(0, 0), ["k", "k", "h"], buffer))).toBe("0:0");
    expect(at(press(enterAt(4, COLS - 1), ["j", "l"], buffer))).toBe("4:19");
  });

  it("the_arrow_keys_move_the_cursor_the_same_way_hjkl_does", () => {
    // Not decoration: the mode claims every unmodified key, so an arrow that was not
    // mapped would be swallowed and do nothing — which is worse than either
    // implementing it or letting it through.
    const buffer = view(LOG);
    expect(at(press(enterAt(2, 3), ["ArrowDown"], buffer))).toBe("3:3");
    expect(at(press(enterAt(2, 3), ["ArrowUp"], buffer))).toBe("1:3");
    expect(at(press(enterAt(2, 3), ["ArrowLeft"], buffer))).toBe("2:2");
    expect(at(press(enterAt(2, 3), ["ArrowRight"], buffer))).toBe("2:4");
  });

  it("zero_and_dollar_and_caret_land_on_the_columns_the_row_actually_has", () => {
    const buffer = view(LOG);
    // `$` is the last *character*, not the last cell of the grid: the row is 22 columns
    // of a 20-column-wide claim only if you count the blanks, and nobody wants the
    // cursor parked in the padding.
    expect(at(press(enterAt(1, 0), ["$"], buffer))).toBe("1:10");
    expect(at(press(enterAt(1, 10), ["0"], buffer))).toBe("1:0");
    // Two leading spaces on `  cc main.c`, so `^` and `0` are different keys here.
    expect(at(press(enterAt(1, 10), ["^"], buffer))).toBe("1:2");
    // A blank row has no character to land on, and column 0 is where vi leaves it.
    expect(at(press(enterAt(3, 5), ["^"], buffer))).toBe("3:0");
    expect(at(press(enterAt(3, 5), ["$"], buffer))).toBe("3:0");
  });

  it("gg_goes_to_the_oldest_line_and_G_to_the_last_row_of_the_screen", () => {
    const buffer = view(LOG);
    expect(at(press(enterAt(2, 7), ["g", "g"], buffer))).toBe("0:0");
    expect(at(press(enterAt(2, 7), ["G"], buffer))).toBe("4:0");
  });

  it("a_g_waiting_for_its_partner_is_shown_and_is_abandoned_rather_than_guessed_at", () => {
    const buffer = view(LOG);
    const pending = press(enterAt(2, 7), ["g"], buffer);
    expect(pending.pending).toBe("g");
    // Visible while it waits. A mode that changes what the next key means without
    // saying so is the invisible modal state `editing.ts` refuses in the composer.
    expect(describeScrollback(pending, buffer)).toContain("g pending");

    // `gj` is a motion in vim and is not one here. The `g` is dropped and the `j` with
    // it, rather than being read as a plain `j` — which would move the cursor for a
    // keystroke the user typed to mean something else.
    const after = press(enterAt(2, 7), ["g", "j"], buffer);
    expect(at(after)).toBe("2:7");
    expect(after.pending).toBeNull();
  });
});

describe("word motions", () => {
  it("w_steps_over_words_and_b_steps_back_over_them", () => {
    const buffer = view(["make: entering build"]);
    expect(at(press(enterAt(0, 0), ["w"], buffer))).toBe("0:6");
    expect(at(press(enterAt(0, 0), ["w", "w"], buffer))).toBe("0:15");
    expect(at(press(enterAt(0, 15), ["b"], buffer))).toBe("0:6");
    expect(at(press(enterAt(0, 15), ["b", "b"], buffer))).toBe("0:0");
  });

  it("w_from_the_last_word_of_a_row_lands_on_the_first_word_of_the_next", () => {
    // The difference between a composer and a buffer: a terminal's scrollback is one
    // document, and a `w` that stopped at every line end would need pressing at the end
    // of every line of a build log.
    const buffer = view(LOG);
    expect(at(press(enterAt(0, 15), ["w"], buffer))).toBe("1:2");
    // And back the same way, onto the *start* of the last word above.
    expect(at(press(enterAt(1, 2), ["b"], buffer))).toBe("0:15");
  });

  it("w_skips_a_blank_row_rather_than_stopping_on_it", () => {
    // Row 3 of the fixture is empty, and the rows below the last line of output in a
    // real pane are too. Vim stops on an empty line; here that would be a key that
    // needs pressing twenty times to cross the blank half of a screen.
    const buffer = view(LOG);
    expect(at(press(enterAt(2, 18), ["w"], buffer))).toBe("4:0");
  });

  it("w_at_the_end_of_the_buffer_stays_on_the_last_word_rather_than_falling_off", () => {
    const buffer = view(LOG);
    expect(at(press(enterAt(4, 14), ["w"], buffer))).toBe("4:18");
  });
});

describe("selecting", () => {
  it("v_selects_the_cell_under_the_cursor_and_grows_a_cell_at_a_time", () => {
    const buffer = view(LOG);
    // `v` alone is one character, not an empty selection: vi's visual mode includes the
    // cell the cursor is on, and a `v` that selected nothing would look broken.
    const started = press(enterAt(2, 0), ["v"], buffer);
    expect(selectionSpan(started, COLS)).toEqual({ kind: "chars", row: 2, col: 0, length: 1 });

    const wider = press(started, ["l", "l"], buffer);
    expect(selectionSpan(wider, COLS)).toEqual({ kind: "chars", row: 2, col: 0, length: 3 });
  });

  it("a_character_selection_that_crosses_a_row_is_measured_in_cells_across_the_grid", () => {
    // Not a limitation to work around: `term.select` counts its length in cells and
    // runs on into the row below, which the dom test measures against a real terminal.
    // So `v` here is real character-wise selection rather than a per-row fake of one.
    const buffer = view(LOG);
    const state = press(enterAt(1, 4), ["v", "j", "j"], buffer);
    expect(selectionSpan(state, COLS)).toEqual({
      kind: "chars",
      row: 1,
      col: 4,
      // Two rows of 20 cells, and the cursor's own cell at the end of them.
      length: 2 * COLS + 1,
    });
  });

  it("a_selection_made_backwards_starts_where_the_text_does", () => {
    // xterm reads a negative length as no selection at all, so the end that comes first
    // in the buffer has to be the one handed to it — otherwise selecting upwards would
    // silently select nothing.
    const buffer = view(LOG);
    const state = press(enterAt(3, 2), ["v", "k"], buffer);
    expect(selectionSpan(state, COLS)).toEqual({
      kind: "chars",
      row: 2,
      col: 2,
      length: COLS + 1,
    });
  });

  it("V_selects_whole_rows_and_says_so", () => {
    const buffer = view(LOG);
    const state = press(enterAt(1, 7), ["V", "j", "j"], buffer);
    expect(selectionSpan(state, COLS)).toEqual({ kind: "lines", from: 1, to: 3 });
    expect(describeScrollback(state, buffer)).toContain("selecting lines");
  });

  it("a_second_v_cancels_the_selection_and_V_switches_the_unit_instead", () => {
    const buffer = view(LOG);
    expect(selectionSpan(press(enterAt(2, 0), ["v", "l", "v"], buffer), COLS)).toBeNull();
    // Switching unit rather than cancelling, which is vim's behaviour — and the strip
    // changes with it, so the difference is on screen rather than in the fingers.
    const switched = press(enterAt(2, 0), ["v", "l", "V"], buffer);
    expect(selectionSpan(switched, COLS)).toEqual({ kind: "lines", from: 2, to: 2 });
  });

  it("y_asks_for_the_selection_when_there_is_one_and_for_the_row_when_there_is_not", () => {
    const buffer = view(LOG);
    const selecting = press(enterAt(2, 0), ["v", "l"], buffer);
    const yanked = apply(selecting, key("y"), buffer);
    expect(yanked).toMatchObject({ kind: "copy", source: "selection" });
    // And the selection ends with the yank, as it does in vim: a second `y` copying the
    // same text again would read as the first one having failed.
    expect(yanked.kind === "copy" && yanked.state.anchor).toBeNull();

    expect(apply(enterAt(2, 0), key("y"), buffer)).toMatchObject({
      kind: "copy",
      source: "line",
    });
  });
});

describe("searching", () => {
  it("slash_asks_for_a_pattern_and_n_repeats_the_one_it_was_given", () => {
    const buffer = view(LOG);
    expect(apply(enterAt(0, 0), key("/"), buffer)).toMatchObject({ kind: "search" });

    const searched = withQuery(enterAt(0, 0), "err");
    expect(apply(searched, key("n"), buffer)).toMatchObject({ kind: "find", forward: true });
    expect(apply(searched, key("N"), buffer)).toMatchObject({ kind: "find", forward: false });
  });

  it("n_before_any_search_carries_the_empty_query_so_the_caller_can_say_so", () => {
    // Rather than being answered as a move that does nothing. The pane says "no search
    // to repeat"; a silent `n` would be indistinguishable from a search that found
    // nothing, which is a different fact.
    const step = apply(enterAt(0, 0), key("n"), view(LOG));
    expect(step.kind).toBe("find");
    expect(step.kind === "find" && step.state.query).toBeNull();
  });
});

describe("the keys the mode does and does not claim", () => {
  it("a_chord_with_a_modifier_is_left_for_the_workspace_to_resolve", () => {
    // The property that keeps this from being a trap: ⌘K, ⌘1 and ⌥⌘B still work from
    // inside the mode, and so does whatever the user has rebound them to.
    const buffer = view(LOG);
    for (const mods of [{ meta: true }, { ctrl: true }, { alt: true }]) {
      expect(apply(enterAt(2, 0), key("k", mods), buffer)).toEqual({ kind: "unhandled" });
    }
    // Shift is not a modifier for this purpose: ⇧V is `V`, which is a command here.
    expect(apply(enterAt(2, 0), key("V", { shift: true }), buffer).kind).toBe("move");
  });

  it("a_modifier_held_on_its_own_is_not_claimed", () => {
    const buffer = view(LOG);
    for (const k of ["Shift", "Control", "Alt", "Meta", "CapsLock"]) {
      expect(apply(enterAt(2, 0), key(k, { shift: true }), buffer)).toEqual({
        kind: "unhandled",
      });
    }
  });

  it("an_unmodified_key_the_mode_does_not_use_is_swallowed_rather_than_typed", () => {
    // The safety property, and the reason `inert` exists as a separate answer. A mode
    // you have forgotten you are in must not let `r`, `m`, `-`, `f` and Return reach a
    // prompt; every one of these keys is a character a shell would have acted on.
    const buffer = view(LOG);
    for (const k of ["r", "m", "-", "f", "Enter", "Tab", "F5"]) {
      expect(apply(enterAt(2, 0), key(k), buffer), k).toEqual({ kind: "inert" });
    }
  });

  it("escape_leaves_whatever_else_is_half_typed", () => {
    // One exit, always. A first Escape that cancelled a pending `g` or a selection and a
    // second that left would be a mode with a hidden stage, and the pane's strip
    // promises exactly one way out.
    const buffer = view(LOG);
    expect(apply(enterAt(2, 0), key("Escape"), buffer)).toEqual({ kind: "exit" });
    expect(apply(press(enterAt(2, 0), ["g"], buffer), key("Escape"), buffer)).toEqual({
      kind: "exit",
    });
    expect(apply(press(enterAt(2, 0), ["v", "l"], buffer), key("Escape"), buffer)).toEqual({
      kind: "exit",
    });
  });
});

describe("the buffer moving under the cursor", () => {
  it("a_trimmed_scrollback_moves_the_cursor_with_its_row", () => {
    // The rows are absolute, and a long session under load trims the oldest ones away —
    // which renumbers everything below them. The caller reads xterm's markers, which
    // follow their line, and hands the answers back here.
    const buffer = view(LOG);
    const selecting = press(enterAt(3, 2), ["v", "j"], buffer);
    const shifted = reanchor(selecting, 2, 1);
    expect(at(shifted)).toBe("2:2");
    expect(selectionSpan(shifted, COLS)).toEqual({
      kind: "chars",
      row: 1,
      col: 2,
      length: COLS + 1,
    });
  });

  it("a_selection_whose_anchor_has_been_trimmed_away_is_dropped_rather_than_moved", () => {
    // The line the selection started on has left the buffer. Re-anchoring to whatever
    // now carries that row number would put a selection on text nobody chose.
    const state = press(enterAt(3, 2), ["v", "j"], view(LOG));
    expect(selectionSpan(reanchor(state, 0, null), COLS)).toBeNull();
  });
});

describe("what the strip says", () => {
  it("counts_the_line_from_the_oldest_row_still_in_scrollback", () => {
    // Not from the start of the session: those lines are gone, and numbering from a row
    // that no longer exists would put a number on screen that means nothing.
    const buffer: BufferView = { top: 100, bottom: 349, cols: COLS, line: () => "" };
    const state = placeAt(enterAt(100, 0), 199, 0, buffer);
    expect(describeScrollback(state, buffer)).toBe("Scrollback vi-mode · line 100 of 250");
  });

  it("names_the_selection_that_is_being_made", () => {
    const buffer = view(LOG);
    expect(describeScrollback(enterAt(2, 0), buffer)).toBe("Scrollback vi-mode · line 3 of 5");
    expect(describeScrollback(press(enterAt(2, 0), ["v"], buffer), buffer)).toContain(
      "selecting",
    );
  });
});
