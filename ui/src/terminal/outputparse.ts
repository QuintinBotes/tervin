/**
 * A Block's stored bytes drawn as logical lines of styled runs, by xterm's own parser in a
 * `Terminal` that is never opened (spec 049). Never opened means no element, no renderer and
 * no GL context, so the renderer fallback's marker has nothing to do with it, and nothing
 * listens to its `onData`, so a query in the output is answered to nobody.
 */

import { Terminal, type ITheme } from "@xterm/xterm";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { logicalLines, type CardRow } from "./wellc";

/**
 * More rows than one page can take: the host's bound of 1 MiB is under 60,000 rows even at 20
 * columns with no line break in it (`PAGE_BYTES` in `commands.rs`).
 */
const SCROLLBACK = 100_000;

/** Rows read per turn: the release's own slice, for the same measured reason (`SLICE_ROWS`). */
const READ_ROWS = 500;

let parser: Terminal | null = null;
let queue: Promise<unknown> = Promise.resolve();

function terminal(cols: number): Terminal {
  if (!parser) {
    parser = new Terminal({ cols, rows: 24, scrollback: SCROLLBACK, allowProposedApi: true });
    // The widths the pane draws with, or a wide glyph would take one cell here and two there.
    parser.loadAddon(new Unicode11Addon());
    parser.unicode.activeVersion = "11";
  }
  if (parser.cols !== cols) parser.resize(cols, parser.rows);
  return parser;
}

/**
 * Parse one page of bytes at `cols`, the width the grid drew them at: output that returns the
 * cursor over a wrapped line draws differently at another width, and the store does not
 * record the width. `theme` is the pane's, for the sixteen colours it names. Calls run one at a
 * time, because they share one terminal.
 */
export function parseOutput(bytes: Uint8Array, cols: number, theme?: ITheme): Promise<CardRow[]> {
  const run = queue.then(async () => {
    const term = terminal(cols);
    term.reset();
    term.options.theme = theme ?? {};
    await new Promise<void>((resolve) => term.write(bytes, resolve));
    const buffer = term.buffer.active;
    const end = buffer.baseY + buffer.cursorY + (buffer.cursorX > 0 ? 1 : 0);
    const rows: CardRow[] = [];
    for (let y = 0; y < end; ) {
      let next = Math.min(end, y + READ_ROWS);
      // A slice ends where a logical line begins, so the slices concatenate exactly.
      while (next < end && buffer.getLine(next)?.isWrapped) next += 1;
      for (const row of logicalLines(term, y, next)) rows.push(row);
      y = next;
      if (y < end) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return rows;
  });
  queue = run.catch(() => undefined);
  return run;
}

/**
 * Cursor up, a jump to a row, a scroll or an erase of the screen, or the alternate screen: what
 * a program that redraws itself writes. Where those land depends on the height of the pane and
 * the row the command began on, and the store has neither.
 */
// eslint-disable-next-line no-control-regex
const REDRAWS = /\x1b(?:\[[0-9;]*[AFHJLMSTdfr]|\[\?(?:47|1047|1049)h|M)/;

/** Whether these bytes draw the same rows wherever they are parsed. */
export const drawsAnywhere = (bytes: Uint8Array): boolean => !REDRAWS.test(new TextDecoder("latin1").decode(bytes));
