/**
 * Form C of the Block well, the part that has no React in it: a finished Block's rows read
 * out of xterm's buffer and turned into runs of styled text.
 *
 * **This is a prototype built to be measured, and nothing imports it in a shipped path.**
 * Form A is what draws a Block today, `ui/src/terminal/blockcards.ts` is the whole of it,
 * and nothing here replaces any of it. What this exists for is the section "The glass
 * well, form C" in `docs/PERFORMANCE.md`: form B was a read-only xterm instance per
 * finished Block and its cost was a WebGL context per card, so the question left open was
 * what the same card costs as plain DOM. A question about cost is answered by building the
 * thing and reading a clock on it, and this is the smallest thing that can be read.
 *
 * The extraction is deliberately the cheap shape rather than the faithful one, and the
 * difference is the measurement's own caveat: a run is a maximal span of cells that agree
 * on every attribute, so a line of unstyled output is one span and a line of `ls` colour is
 * a handful. A per-cell span would be twenty times the elements and would price something
 * nobody would build.
 *
 * Every attribute here is read through `IBufferCell`'s public surface. Nothing reaches into
 * xterm's internals, because a prototype that measures a private field measures a version
 * rather than a design.
 */

import type { IBufferCell, IBufferLine, Terminal } from "@xterm/xterm";

/** A maximal span of cells that agree on every attribute a span can carry. */
export interface CellRun {
  text: string;
  /** CSS colour, or null for the terminal's own default foreground. */
  fg: string | null;
  /** CSS colour, or null for no background at all, which is the well showing through. */
  bg: string | null;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
}

/** One row of a Block, as runs. An empty row is an empty array and draws a blank line. */
export type CardRow = CellRun[];

/** A finished Block, read off the buffer once and never read again. */
export interface CardC {
  blockId: string;
  command: string;
  status: string;
  durationMs: number | null;
  /** The buffer line the Block's own prompt row was on when this was read. */
  startLine: number;
  /** The Block's output rows, its prompt row excluded: the header draws that. */
  rows: CardRow[];
  /** Cells read, before runs were formed. The denominator the run count is read against. */
  cells: number;
}

/**
 * xterm's default 256-colour palette, which is what a cell's palette index means.
 *
 * The first sixteen are overridden by the pane's own theme and are read from it where it
 * has them; 16 through 231 are the 6×6×6 cube and 232 through 255 the greyscale ramp, both
 * computed the way xterm computes them. Written out rather than imported because xterm
 * exports no palette: `ColorManager` builds it internally and nothing public returns it.
 */
const ANSI_16 = [
  "#2e3436",
  "#cc0000",
  "#4e9a06",
  "#c4a000",
  "#3465a4",
  "#75507b",
  "#06989a",
  "#d3d7cf",
  "#555753",
  "#ef2929",
  "#8ae234",
  "#fce94f",
  "#729fcf",
  "#ad7fa8",
  "#34e2e2",
  "#eeeeec",
];

/** The 6 levels of each channel in the cube, as xterm writes them. */
const CUBE = [0, 95, 135, 175, 215, 255];

function hex2(value: number): string {
  return value.toString(16).padStart(2, "0");
}

/** The CSS colour for a palette index, with the pane's own first sixteen where it has them. */
export function paletteColor(index: number, theme: Record<string, string> | null): string {
  if (index < 16) {
    const named = [
      "black",
      "red",
      "green",
      "yellow",
      "blue",
      "magenta",
      "cyan",
      "white",
      "brightBlack",
      "brightRed",
      "brightGreen",
      "brightYellow",
      "brightBlue",
      "brightMagenta",
      "brightCyan",
      "brightWhite",
    ][index];
    return (named ? theme?.[named] : undefined) ?? ANSI_16[index] ?? "#E5E8E5";
  }
  if (index < 232) {
    const n = index - 16;
    const r = CUBE[Math.floor(n / 36) % 6] ?? 0;
    const g = CUBE[Math.floor(n / 6) % 6] ?? 0;
    const b = CUBE[n % 6] ?? 0;
    return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
  }
  const level = 8 + (index - 232) * 10;
  return `#${hex2(level)}${hex2(level)}${hex2(level)}`;
}

/** The CSS colour for a cell's foreground, or null where it is the terminal's own. */
function fgOf(cell: IBufferCell, theme: Record<string, string> | null): string | null {
  if (cell.isFgDefault()) return null;
  if (cell.isFgRGB()) {
    const rgb = cell.getFgColor();
    return `#${hex2((rgb >> 16) & 0xff)}${hex2((rgb >> 8) & 0xff)}${hex2(rgb & 0xff)}`;
  }
  return paletteColor(cell.getFgColor(), theme);
}

/** The CSS colour for a cell's background, or null where it is the well showing through. */
function bgOf(cell: IBufferCell, theme: Record<string, string> | null): string | null {
  if (cell.isBgDefault()) return null;
  if (cell.isBgRGB()) {
    const rgb = cell.getBgColor();
    return `#${hex2((rgb >> 16) & 0xff)}${hex2((rgb >> 8) & 0xff)}${hex2(rgb & 0xff)}`;
  }
  return paletteColor(cell.getBgColor(), theme);
}

/**
 * Whether two cells would be drawn by the same span.
 *
 * The colour *modes* and numbers are compared rather than the resolved CSS, because that is
 * two integer comparisons against two string builds per cell, and this loop runs over every
 * cell of every row of every card.
 */
function sameStyle(a: IBufferCell, b: IBufferCell): boolean {
  return (
    a.getFgColorMode() === b.getFgColorMode() &&
    a.getBgColorMode() === b.getBgColorMode() &&
    a.getFgColor() === b.getFgColor() &&
    a.getBgColor() === b.getBgColor() &&
    a.isBold() === b.isBold() &&
    a.isDim() === b.isDim() &&
    a.isItalic() === b.isItalic() &&
    a.isUnderline() === b.isUnderline() &&
    a.isStrikethrough() === b.isStrikethrough() &&
    a.isInverse() === b.isInverse()
  );
}

/**
 * One past the last cell of a row anything was written to, which is where xterm's own
 * `translateToString(true)` stops: a written space counts, a cell never written does not.
 */
function visibleCells(line: IBufferLine, cell: IBufferCell): number {
  for (let x = line.length - 1; x >= 0; x--) {
    if (line.getCell(x, cell) && cell.getChars() !== "") return x + Math.max(1, cell.getWidth());
  }
  return 0;
}

/** Turn one buffer line into runs, with its trailing blank cells dropped. */
export function runsOfLine(
  line: IBufferLine,
  term: Terminal,
  theme: Record<string, string> | null,
  continues = false,
): { runs: CardRow; cells: number } {
  const runs: CardRow = [];
  // Two reusable cells rather than one per x: `getCell(x, cell)` writes into the cell it is
  // given, and allocating one per cell is what makes a naive read of a 10,000-line buffer
  // cost more in garbage than in work.
  const cell = term.buffer.active.getNullCell();
  const previous = term.buffer.active.getNullCell();
  let open: CellRun | null = null;
  let read = 0;
  // The row ends at its last visible cell, because a shell pads to the column count and a
  // card that draws that padding draws a rectangle of spaces with a selection in it. Counted
  // in cells: `translateToString(true).length` counts characters, and cut every row holding a
  // wide glyph short by one cell per glyph (found by spike 049). A row the next one continues
  // is read to its edge instead: its trailing spaces sit in the middle of a logical line.
  const width = continues ? line.length : visibleCells(line, cell);
  for (let x = 0; x < width; x++) {
    if (!line.getCell(x, cell)) break;
    // A wide character's second cell carries no glyph of its own; drawing it would double
    // every CJK character in the card.
    if (cell.getWidth() === 0) continue;
    read += 1;
    const chars = cell.getChars() || " ";
    if (open && sameStyle(previous, cell)) {
      open.text += chars;
    } else {
      const inverse = cell.isInverse() !== 0;
      const fg = fgOf(cell, theme);
      const bg = bgOf(cell, theme);
      open = {
        text: chars,
        // Inverse is resolved here rather than in CSS: the pair is what the renderer swaps
        // and a span cannot say "whatever the two are, the other way round".
        fg: inverse ? bg : fg,
        bg: inverse ? (fg ?? "var(--tervin-well-ink)") : bg,
        bold: cell.isBold() !== 0,
        dim: cell.isDim() !== 0,
        italic: cell.isItalic() !== 0,
        underline: cell.isUnderline() !== 0,
        strike: cell.isStrikethrough() !== 0,
      };
      runs.push(open);
    }
    line.getCell(x, previous);
  }
  return { runs, cells: read };
}

/**
 * Read one Block's rows out of the buffer.
 *
 * `startLine` is the buffer line the Block's own prompt row is on and `rows` is what the
 * registry counted for it, prompt row included, so the output is the `rows - 1` lines under
 * it. A line the buffer no longer holds ends the read: a Block whose first rows were
 * trimmed is a card that draws what is left, and inventing the rest is the one thing a card
 * may not do.
 */
export function readCard(
  term: Terminal,
  card: { blockId: string; command: string; status: string; durationMs: number | null },
  startLine: number,
  rows: number,
): CardC {
  const theme = (term.options.theme ?? null) as Record<string, string> | null;
  const out: CardRow[] = [];
  let cells = 0;
  for (let i = 1; i < rows; i++) {
    const line = term.buffer.active.getLine(startLine + i);
    if (!line) break;
    const read = runsOfLine(line, term, theme);
    cells += read.cells;
    out.push(read.runs);
  }
  return {
    blockId: card.blockId,
    command: card.command,
    status: card.status,
    durationMs: card.durationMs,
    startLine,
    rows: out,
    cells,
  };
}

/**
 * Buffer lines `[from, to)` of the active buffer as logical lines: a row xterm marks as
 * wrapped is joined to the one before it, so a line the terminal broke for width is one line
 * in a card, which CSS rewraps at whatever width the card has.
 */
export function logicalLines(term: Terminal, from: number, to: number): CardRow[] {
  const theme = (term.options.theme ?? null) as Record<string, string> | null;
  const buffer = term.buffer.active;
  const out: CardRow[] = [];
  for (let y = Math.max(0, from); y < to; y++) {
    const line = buffer.getLine(y);
    if (!line) break;
    const continues = y + 1 < to && buffer.getLine(y + 1)?.isWrapped === true;
    const { runs } = runsOfLine(line, term, theme, continues);
    const last = out[out.length - 1];
    if (line.isWrapped && last && y > from) {
      const tail = last[last.length - 1];
      const head = runs[0];
      if (tail && head && sameRun(tail, head)) {
        tail.text += head.text;
        runs.shift();
      }
      last.push(...runs);
    } else {
      out.push(runs);
    }
  }
  return out;
}

function sameRun(a: CellRun, b: CellRun): boolean {
  return (
    a.fg === b.fg &&
    a.bg === b.bg &&
    a.bold === b.bold &&
    a.dim === b.dim &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.strike === b.strike
  );
}

/** The plain text of a card, for a search that has no renderer to ask. */
export function textOf(card: CardC): string {
  return card.rows.map((row) => row.map((run) => run.text).join("")).join("\n");
}

/** How many spans a card would draw. The element count is what DOM costs. */
export function spansIn(card: CardC): number {
  let total = 0;
  for (const row of card.rows) total += row.length;
  return total;
}
