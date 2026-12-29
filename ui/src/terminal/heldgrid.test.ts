/**
 * The grid a held tmux pane is drawn in (#1005).
 *
 * jsdom lays nothing out, so the pane here is 800 by 600 pixels of arithmetic: a cell is as large as
 * the text size makes it, in whole pixels. What a real cell measures is not tested.
 */

import type { FitAddon } from "@xterm/addon-fit";
import type { Terminal } from "@xterm/xterm";
import { expect, it } from "vitest";
import { drawHeld } from "./heldgrid";

function pane(width = 800, height = 600) {
  const term = {
    cols: 80,
    rows: 24,
    options: { fontSize: 13 },
    resize(cols: number, rows: number) {
      Object.assign(this, { cols, rows });
    },
  };
  const fit = {
    proposeDimensions: () => ({
      cols: Math.floor(width / Math.ceil(term.options.fontSize * 0.6)),
      rows: Math.floor(height / Math.ceil(term.options.fontSize * 1.2)),
    }),
  };
  const draw = (cols: number, rows: number) =>
    drawHeld(term as unknown as Terminal, fit as unknown as FitAddon, { cols, rows }, 13);
  return { term, fit, draw };
}

it("a_smaller_grid_keeps_the_text_and_answers_what_the_pane_has_room_for", () => {
  const { term, draw } = pane();
  expect(draw(70, 15)).toEqual({ cols: 100, rows: 37 });
  expect([term.cols, term.rows, term.options.fontSize]).toEqual([70, 15, 13]);
});

it("a_larger_grid_is_drawn_whole_in_smaller_text_and_the_answer_is_still_for_the_persons_size", () => {
  const { term, fit, draw } = pane();
  for (const [cols, rows] of [[101, 20], [150, 49], [80, 60]] as const) {
    expect(draw(cols, rows)).toEqual({ cols: 100, rows: 37 });
    expect([term.cols, term.rows]).toEqual([cols, rows]);
    expect(term.options.fontSize).toBeLessThan(13);
    const fits = fit.proposeDimensions();
    expect(fits.cols >= cols && fits.rows >= rows).toBe(true);
  }
});

it("text_stops_getting_smaller_and_a_pane_with_no_size_yet_is_left_alone", () => {
  const small = pane(100, 60);
  small.draw(300, 100);
  expect(small.term.options.fontSize).toBe(4);
  // The largest window tmux makes, which is 100 million cells.
  small.draw(10_000, 10_000);
  expect([small.term.cols, small.term.rows]).toEqual([1000, 500]);
  const none = pane(0, 0);
  expect(none.draw(70, 15)).toBeNull();
  expect(none.term.cols).toBe(80);
});
