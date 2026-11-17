/**
 * Spike 049: a Block's stored bytes drawn as logical lines of styled runs, by xterm's own
 * parser in a `Terminal` that is never opened. Never opened means no element, no renderer and
 * no GL context, so the renderer fallback's marker has nothing to do with it.
 *
 * **Spike code, imported by tests and the spike's harness page only.**
 */

import { Terminal } from "@xterm/xterm";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { logicalLines, type CardRow } from "./wellc";

// shortcut: one parse holds a whole Block in scrollback; paging by PAGE_LINES replaces this
// when the page command exists (T013), because a 64 MiB spill would not fit.
const SCROLLBACK = 100_000;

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
 * Parse one Block's bytes at `cols`, the width the grid drew them at: output that returns the
 * cursor over a wrapped line draws differently at another width, and the store does not
 * record the width. Calls run one at a time, because they share one terminal.
 */
export function parseOutput(bytes: Uint8Array, cols: number): Promise<CardRow[]> {
  const run = queue.then(
    () =>
      new Promise<CardRow[]>((resolve) => {
        const term = terminal(cols);
        term.reset();
        term.write(bytes, () => {
          const buffer = term.buffer.active;
          const end = buffer.baseY + buffer.cursorY + (buffer.cursorX > 0 ? 1 : 0);
          resolve(logicalLines(term, 0, end));
        });
      }),
  );
  queue = run.catch(() => undefined);
  return run;
}
