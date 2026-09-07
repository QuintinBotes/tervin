/**
 * File paths in the well, drawn cyan, by the same matcher the link provider uses.
 *
 * The design colours a path everywhere it appears in output, and `CLAUDE.md`'s list of
 * instant rejects ends on the exception that licenses it: *the one accent-as-text
 * exception is cyan on file paths*. xterm's link provider cannot do it. `ILinkDecorations`
 * is `{ pointerCursor, underline }` and nothing else, `Linkifier` passes `undefined` for
 * the colour, and a provider is asked for a line only while the pointer is over it. So a
 * coloured path is a `foregroundColor` decoration, and this module is the whole of it.
 *
 * **Only what is on screen.** A span is registered when its row is in the viewport and
 * disposed when it leaves, which is the one thing that keeps this bounded: a session with
 * ten thousand lines of `cargo` output has a path on most of them, and one decoration each
 * is the count xterm's own tracker filed its performance bugs at. The cost of the choice
 * is a registration and a disposal per scrolled row, which is what Task 3's measurement
 * (5) is for.
 *
 * **A reflow invalidates every span and they are dropped rather than moved.** `x` and
 * `width` are cell counts and are not re-derived when a line rewraps, so a path that moved
 * onto a second row would be coloured at the columns it used to be at. `onResize` empties
 * the map and the next refresh reads the new line text.
 *
 * **A line whose cells and characters do not correspond is skipped.** `findLinks` works in
 * string offsets and a decoration takes cell offsets, and the two are the same number only
 * while every cell holds exactly one code point. A double-width character or a combining
 * mark breaks that, and the honest answer is no colour on that line rather than colour on
 * the wrong columns: the path is still a link, still clickable, still in the context menu.
 */

import type { IDecoration, IMarker, Terminal } from "@xterm/xterm";
import { findLinks } from "../lib/links";

/**
 * The most path spans held at once, across every pane.
 *
 * A viewport's worth and then some: at 60 rows a pane and twelve panes, a path on every
 * visible line is 720. The ceiling is here for the case that is not that, a `find /`
 * with several paths on every row, and it is deliberately far below the two thousand the
 * card tints are bounded at, because a span is per *match* rather than per row and the
 * two share one renderer.
 */
export const MAX_PATH_SPANS = 500;

/** One coloured span, as much of it as a reader outside this module can check. */
export interface PathSpanView {
  line: number;
  x: number;
  width: number;
  foregroundColor: string;
  layer: "bottom";
  text: string;
}

interface Span {
  marker: IMarker;
  decoration: IDecoration;
  x: number;
  width: number;
  text: string;
  colour: string;
}

/** Spans held per terminal, keyed by the absolute buffer line they sit on. */
const held = new Map<Terminal, Map<number, Span[]>>();

/** The two kinds `findLinks` reports that name a file on this machine. */
const PATH_KINDS = new Set(["file", "stack-frame"]);

function colour(): string | null {
  const root = document.documentElement;
  const inline = root.style.getPropertyValue("--tervin-well-path").trim();
  const value = inline || getComputedStyle(root).getPropertyValue("--tervin-well-path").trim();
  return /^#[0-9A-Fa-f]{6}$/.test(value) ? value : null;
}

/**
 * Spans held right now, across every terminal.
 *
 * A counter rather than a walk of every terminal's every held line. The bound is checked
 * once per unscanned line and once per match inside `refreshPaths`, which runs from a
 * frame callback, so a walk there is quadratic in the thing it is bounding.
 */
let spans = 0;

function disposeLine(line: Span[]): void {
  for (const span of line) {
    span.decoration.dispose();
    span.marker.dispose();
  }
  spans -= line.length;
}

/**
 * Colour the paths on the rows that are on screen, and let go of the rows that are not.
 *
 * Idempotent: a line already held is left alone, so the common case of a frame in which
 * the viewport did not move registers nothing and disposes nothing.
 */
export function refreshPaths(term: Terminal): void {
  const buffer = term.buffer.active;
  // Nothing while a program owns the grid. Its output is not Tervin's to annotate, the
  // elements are hidden anyway, and a marker registered against the alternate buffer dies
  // when the program exits.
  if (buffer.type === "alternate") {
    disposePathsOn(term);
    return;
  }

  const lines = held.get(term) ?? new Map<number, Span[]>();
  held.set(term, lines);

  const first = buffer.viewportY;
  const last = Math.min(first + term.rows - 1, buffer.length - 1);

  for (const [line, held_] of [...lines]) {
    if (line >= first && line <= last) continue;
    disposeLine(held_);
    lines.delete(line);
  }

  const ink = colour();
  if (!ink) return;

  for (let line = first; line <= last; line++) {
    if (lines.has(line)) continue;
    if (spans >= MAX_PATH_SPANS) break;
    const found = spansOn(term, line, ink);
    // An empty array is stored as well as a full one: it is the record that this line has
    // been read, and without it every frame re-scans every line that has no path on it.
    lines.set(line, found);
  }
}

/** The coloured spans for one line, registered. */
function spansOn(term: Terminal, line: number, ink: string): Span[] {
  const buffer = term.buffer.active;
  const row = buffer.getLine(line);
  if (!row) return [];
  // Untrimmed, so the string is the row's cells and its length can be compared with the
  // column count. See the module comment: a mismatch means a string offset is not a cell
  // offset on this line, and the answer is to leave it alone.
  const text = row.translateToString(false);
  if (text.length !== term.cols) return [];

  const out: Span[] = [];
  for (const match of findLinks(text)) {
    if (!PATH_KINDS.has(match.kind)) continue;
    if (spans >= MAX_PATH_SPANS) break;
    const marker = term.registerMarker(line - (buffer.baseY + buffer.cursorY));
    if (!marker) break;
    const decoration = term.registerDecoration({
      marker,
      x: match.start,
      width: match.end - match.start,
      height: 1,
      // Under the selection, so a selected path is drawn in the selection's own colours
      // rather than staying cyan inside it. `CellColorResolver` applies the bottom layer
      // before the selection and the top layer after it.
      layer: "bottom",
      foregroundColor: ink,
    });
    if (!decoration) {
      marker.dispose();
      break;
    }
    out.push({
      marker,
      decoration,
      x: match.start,
      width: match.end - match.start,
      text: match.text,
      colour: ink,
    });
    spans += 1;
  }
  return out;
}

/** Every span this terminal is holding, for a caller that has to check them. */
export function pathSpansOn(term: Terminal): PathSpanView[] {
  const lines = held.get(term);
  if (!lines) return [];
  const out: PathSpanView[] = [];
  for (const [line, held_] of lines) {
    for (const span of held_) {
      out.push({
        line,
        x: span.x,
        width: span.width,
        foregroundColor: span.colour,
        layer: "bottom",
        text: span.text,
      });
    }
  }
  return out.sort((a, b) => a.line - b.line || a.x - b.x);
}

/** Let go of every span on one terminal: a resize, an alternate screen, a teardown. */
export function disposePathsOn(term: Terminal): void {
  const lines = held.get(term);
  if (!lines) return;
  for (const held_ of lines.values()) disposeLine(held_);
  held.delete(term);
}

/** Let go of everything. The tests' reset, and a window closing. */
export function disposeAllPaths(): void {
  for (const term of [...held.keys()]) disposePathsOn(term);
}
