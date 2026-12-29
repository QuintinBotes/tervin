/**
 * A pane drawn at a size tmux gives it, where another client decides that size (#1005).
 *
 * The programs in it write for tmux's grid, so any other grid here breaks their lines and puts a
 * full-screen program's rows in the wrong places. A grid larger than the pane is drawn in smaller text, so
 * that all of it is on screen and nobody's terminal has to shrink for it.
 */

import type { FitAddon } from "@xterm/addon-fit";
import type { Terminal } from "@xterm/xterm";

export interface Grid {
  cols: number;
  rows: number;
}

/**
 * The smallest text a larger grid is drawn in. Below four pixels a letter is a smudge, so past that
 * the right and the bottom of the grid are cut off instead.
 */
const LEAST_TEXT_PX = 4;

/**
 * The most of a grid that is drawn. tmux takes a window of 10,000 by 10,000, and xterm allocates every
 * cell of a screen. At four pixels a column is over two wide and a row over four high, so this is more
 * than a pane of 2,000 by 2,000 pixels shows; what is past it is cut off like the rest.
 */
const MOST: Grid = { cols: 1000, rows: 500 };

/**
 * Give `term` the grid `held`, in text of `own` pixels or as much smaller as it takes to fit. Answers
 * the grid the pane has room for at `own`, which is what tmux is told for when it lets go, or
 * null where nothing can be measured yet.
 */
export function drawHeld(term: Terminal, fit: FitAddon, held: Grid, own: number): Grid | null {
  term.options.fontSize = own;
  const room = fit.proposeDimensions();
  if (!room || !(room.cols > 0 && room.rows > 0)) return null;
  const share = Math.min(1, room.cols / held.cols, room.rows / held.rows);
  // Half pixels: cells are whole device pixels, so a finer step is mostly the same cell again.
  const first = Math.min(Math.ceil(own * share * 2) / 2, own - 0.5);
  for (let px = first; share < 1; px -= 0.5) {
    term.options.fontSize = Math.max(px, LEAST_TEXT_PX);
    const now = fit.proposeDimensions();
    if (px <= LEAST_TEXT_PX || (now && now.cols >= held.cols && now.rows >= held.rows)) break;
  }
  const [cols, rows] = [Math.min(held.cols, MOST.cols), Math.min(held.rows, MOST.rows)];
  if (term.cols !== cols || term.rows !== rows) term.resize(cols, rows);
  return { cols: room.cols, rows: room.rows };
}
