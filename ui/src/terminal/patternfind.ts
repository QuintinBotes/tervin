/**
 * A person's own regular expression over a pane's finished commands and its grid, in threads that
 * can be ended (#970's `filterworker.ts`).
 *
 * `SearchAddon` gets no pattern from the find bar: it runs one on the window's thread, over every
 * row, and again each time a program prints. So the grid's matches are found, drawn and stepped
 * through here.
 *
 * shortcut: what a program prints after a find is searched at the next press and not as it
 * arrives, and the newest {@link HELD} matches on the grid are the ones held; upgrade when somebody
 * keeps a pattern open over a running log.
 */

import type { IDecoration, IMarker, Terminal } from "@xterm/xterm";
import { SEARCH_MATCH } from "../design/themes";
import { patternRunner } from "./filterlines";
import type { CardMatch, FoundLine } from "./historyfind";

/** `SearchAddon`'s own bound on the matches it draws: each is a marker xterm moves with its line. */
const HELD = 1_000;

/** One match on the grid. The alternate screen gives no marker, and does not scroll either. */
interface Hit {
  row: number;
  marker: IMarker | undefined;
  /** Cells from the start of `row`, and how many, over the rows the line wrapped onto. */
  from: number;
  cells: number;
  drawn: IDecoration[];
}

interface PatternFind {
  pattern: string;
  stop: () => void;
  matches: CardMatch[];
  hits: Hit[];
}

const finds = new Map<string, PatternFind>();

const NONE: CardMatch[] = [];

/** The pattern a pane's find bar is on, or null where it is on plain text or shut. */
export const patternOn = (paneId: string): string | null => finds.get(paneId)?.pattern ?? null;

/** The cards' lines a pane's last pattern matched, oldest first. */
export const patternMatches = (paneId: string): CardMatch[] => finds.get(paneId)?.matches ?? NONE;

function erase(hits: Hit[]): void {
  for (const hit of hits) {
    hit.drawn.forEach((d) => d.dispose());
    hit.marker?.dispose();
  }
}

/** End a pane's pattern, and take its marks away. */
export function endPattern(paneId: string): void {
  const find = finds.get(paneId);
  finds.delete(paneId);
  find?.stop();
  erase(find?.hits ?? []);
}

/** The line that begins on `row`, joined over the rows it wrapped onto, and how many those are. */
function lineFrom(term: Terminal, row: number): { text: string; rows: number } {
  const buffer = term.buffer.active;
  let text = "";
  let rows = 0;
  do {
    // Not xterm's trim: the spaces at the end of a row that wrapped are the program's.
    text += buffer.getLine(row + rows)?.translateToString(false) ?? "";
    rows++;
    // Bounded: a full buffer answers for the row past its end with its first one.
  } while (row + rows < buffer.length && buffer.getLine(row + rows)?.isWrapped);
  return { text: text.trimEnd(), rows };
}

/** How many cells from the start of `row` character `at` of its line is. */
function cellOf(term: Terminal, row: number, at: number): number {
  let cells = 0;
  for (;;) {
    const line = term.buffer.active.getLine(row++);
    if (!line) return cells;
    for (let x = 0; x < line.length; x++, cells++) {
      const cell = line.getCell(x)!;
      // The second cell of a wide character, which has no text of its own.
      if (cell.getWidth() === 0) continue;
      if (at <= 0) return cells;
      at -= cell.getChars().length || 1;
    }
    if (at <= 0) return cells;
  }
}

const rowOf = (term: Terminal, row: number) => row - term.buffer.active.baseY - term.buffer.active.cursorY;

/** The match's background on each row it covers, as `SearchAddon` draws one. */
function draw(term: Terminal, { row, from, cells }: { row: number; from: number; cells: number }): IDecoration[] {
  const drawn: IDecoration[] = [];
  for (let at = from; at < from + cells; ) {
    const x = at % term.cols;
    const width = Math.min(term.cols - x, from + cells - at);
    const marker = term.registerMarker(rowOf(term, row + Math.floor(at / term.cols)));
    const decoration = marker && term.registerDecoration({
      marker,
      x,
      width,
      backgroundColor: SEARCH_MATCH.match,
      overviewRulerOptions: { color: SEARCH_MATCH.match, position: "center" },
    });
    decoration?.onDispose(() => marker.dispose());
    if (decoration) drawn.push(decoration);
    at += width;
  }
  return drawn;
}

/**
 * Search `lines`, the cards', and the grid, and hold both answers. Those of the pane's last pattern
 * stand until then, so a step in between has them. `stopped` where the pattern ran past its time,
 * and `superseded` where another took its place.
 */
export async function findByPattern(
  paneId: string,
  term: Terminal,
  lines: readonly FoundLine[],
  pattern: RegExp,
): Promise<{ matches: CardMatch[]; onGrid: boolean } | "stopped" | "superseded"> {
  const last = finds.get(paneId);
  last?.stop();
  const buffer = term.buffer.active;
  const { type } = buffer;
  const grid: { row: number; text: string }[] = [];
  for (let row = 0; row < buffer.length; ) {
    const { text, rows } = lineFrom(term, row);
    grid.push({ row, text });
    row += rows;
  }
  // Output can arrive before the answer and move every row by as many.
  const stood = buffer.baseY + buffer.cursorY;
  const mark = type === "normal" ? term.registerMarker(0) : undefined;
  const runners = [patternRunner(lines.map((l) => l.text)), patternRunner(grid.map((l) => l.text))] as const;
  const mine: PatternFind = {
    pattern: String(pattern),
    stop: () => runners.forEach((r) => r.dispose()),
    matches: last?.matches ?? NONE,
    hits: last?.hits ?? [],
  };
  finds.set(paneId, mine);
  try {
    const [matched, spans] = await Promise.all([
      runners[0].run(pattern),
      // `g` asks for where each match is, and not only for its line.
      runners[1].run(new RegExp(pattern.source, `${pattern.flags}g`)),
    ]);
    if (finds.get(paneId) !== mine || matched === "superseded" || spans === "superseded") return "superseded";
    if (matched === "stopped" || spans === "stopped") return "stopped";
    const moved = mark ? mark.line - stood : 0;
    const same = term.buffer.active.type === type && !mark?.isDisposed;
    erase(mine.hits);
    mine.hits = [];
    mine.matches = matched.map((i) => ({ key: lines[i]!.key, line: lines[i]!.line }));
    for (let i = Math.max(0, spans.length - HELD * 3); same && i < spans.length; i += 3) {
      const line = grid[spans[i]!]!;
      const row = line.row + moved;
      // A line that was trimmed, or written over since, holds the match no more.
      if (row < 0 || lineFrom(term, row).text !== line.text) continue;
      const from = cellOf(term, row, spans[i + 1]!);
      const cells = cellOf(term, row, spans[i + 1]! + spans[i + 2]!) - from;
      const marker = mark && term.registerMarker(rowOf(term, row));
      mine.hits.push({ row, marker, from, cells, drawn: draw(term, { row, from, cells }) });
    }
    return { matches: mine.matches, onGrid: mine.hits.length > 0 };
  } finally {
    mark?.dispose();
    mine.stop();
  }
}

/**
 * Select the next of the grid's matches from the selection, which is where the last one was left,
 * round the end. `restart` may stay on the match the selection begins at. False where there is none.
 */
export function stepOnGrid(paneId: string, term: Terminal, forward: boolean, restart: boolean): boolean {
  const cols = term.cols;
  const hits = (finds.get(paneId)?.hits ?? [])
    .filter((hit) => !hit.marker?.isDisposed)
    .map((hit) => ({ at: (hit.marker?.line ?? hit.row) * cols + hit.from, cells: hit.cells }));
  if (hits.length === 0) return false;
  const held = term.getSelectionPosition();
  const stood = held ? held.start.y * cols + held.start.x : -1;
  const next = forward
    ? (hits.find((hit) => (restart ? hit.at >= stood : hit.at > stood)) ?? hits[0]!)
    : (hits.filter((hit) => hit.at < stood).at(-1) ?? hits[hits.length - 1]!);
  const row = Math.floor(next.at / cols);
  term.select(next.at % cols, row, next.cells);
  const top = term.buffer.active.viewportY;
  if (row < top || row >= top + term.rows) term.scrollLines(row - top - Math.floor(term.rows / 2));
  return true;
}
