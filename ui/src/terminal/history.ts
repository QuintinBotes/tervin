/**
 * Spike 049: the release. At each `133;A` on the normal buffer, every row above the cursor
 * line is read into cards and only then is the grid cleared, inside the parser's own OSC 133
 * handler, so the bytes after the mark land on the cleared grid exactly where the shell put
 * them.
 *
 * **Spike code, imported by tests and the spike's harness page only.** It is not wired into
 * `TerminalPane.tsx`; the shipped release is T015, after the review in T010. The real pane
 * pairs Blocks with `block://` events; this attaches cards to the n-th `133;C` it saw, which
 * is the same order the pane's pairing queues keep.
 */

import type { IDisposable, IMarker, Terminal } from "@xterm/xterm";
import { logicalLines, type CardRow } from "./wellc";

export interface ReleasedCard {
  /** The n-th `133;C` this attachment saw, from 0, or null for rows no Block owns. */
  block: number | null;
  /** The Block's prompt, its command line and its output, as logical lines. */
  lines: CardRow[];
}

interface Open {
  block: number;
  /** The row its prompt began on, which is where the `133;A` before its `133;C` stood. */
  prompt: IMarker | null;
  /** The row the next prompt began on: the first row the Block does not own. */
  end: IMarker | null;
}

const lineOf = (m: IMarker | null) => (m && !m.isDisposed && m.line >= 0 ? m.line : null);

export function attachRelease(
  term: Terminal,
  onRelease: (cards: ReleasedCard[]) => void,
  clear: () => void = () => term.clear(),
): IDisposable {
  let started = 0;
  let prompt: IMarker | null = null;
  let blocks: Open[] = [];

  const release = (to: number) => {
    const cards: ReleasedCard[] = [];
    let y = 0;
    const take = (block: number | null, end: number) => {
      if (end > y) cards.push({ block, lines: logicalLines(term, y, end) });
      y = Math.max(y, end);
    };
    for (const b of blocks) {
      // A prompt row the scrollback trimmed starts the Block at the first row still held.
      const from = Math.min(lineOf(b.prompt) ?? y, to);
      take(null, from);
      take(b.block, Math.min(lineOf(b.end) ?? to, to));
    }
    take(null, to);
    blocks = [];
    if (cards.length > 0) onRelease(cards);
    clear();
  };

  return term.parser.registerOscHandler(133, (data) => {
    if (term.buffer.active.type !== "normal") return false;
    const kind = data[0];
    if (kind === "A") {
      const line = term.buffer.active.baseY + term.buffer.active.cursorY;
      // A Block ends where the next prompt starts, not at `133;D`: a real zsh writes PROMPT_SP
      // before `D`, so `D` and `A` stand on the same row, and a Block still open here is
      // closed here, as the builder closes it.
      for (const b of blocks) b.end ??= term.registerMarker(0) ?? null;
      if (line > 0) release(line);
      prompt = term.registerMarker(0) ?? null;
    } else if (kind === "C") {
      blocks.push({ block: started++, prompt, end: null });
      prompt = null;
    }
    return false;
  });
}
