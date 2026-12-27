/**
 * The covers over keys and passwords in a pane's grid, and out of what a screen reader is given
 * there (#981).
 *
 * Elements in `.xterm-screen`, placed in xterm's own `onRender`: that runs in the frame the rows
 * were painted in and before the browser shows it, so no frame has a value and not its cover.
 * No byte and no cell changes. Not xterm's decorations, which it does not draw on the alternate
 * screen, where `less .env` and an editor show the same file: the covers are drawn there too.
 *
 * shortcut: a value a program itself broke inside a margin or a box is two texts to this, and the
 * second half is shown; join by `lib/rejoin`'s reading when that turns out to be common.
 */

import type { IBuffer, IMarker, Terminal } from "@xterm/xterm";
import { coveredIn, covering, onCoverChange, SHOWN_MS } from "../lib/cover";
import { beginsKey, blanked, filled, insideKey, type SecretSpan } from "../lib/secrets";
import { t } from "../lib/strings";

/** Characters read either side of the rows asked about, where a line goes on: past any token. */
const REACH = 4_096;

/** Rows read above for the first line of a private key: one of 8,192 bits is a hundred. */
const KEY_ROWS = 200;

/** Rows `from` to `to`, and the covered parts of each, by offsets into its text. */
interface Read {
  from: number;
  texts: string[];
  spans: SecretSpan[][];
  /** Whether a line of them waits for a person's pattern. */
  waits: boolean;
}

interface Part {
  row: number;
  x: number;
  width: number;
}

interface Value {
  text: string;
  parts: Part[];
}

const rowText = (buffer: IBuffer, y: number): string => buffer.getLine(y)?.translateToString(false) ?? "";

/** Rows `[from, to)`, with as much round them as says what is covered in them. */
function readRows(term: Terminal, from: number, to: number): Read {
  const buffer = term.buffer.active;
  const reach = Math.ceil(REACH / term.cols);
  const texts: string[] = [];
  for (let y = from; y < to; y++) texts.push(rowText(buffer, y));
  // A row the shell or a program wrote to its last cell goes on in the next, whether or not xterm
  // calls that one wrapped: zsh takes the flag off (`promptcolours.ts`).
  const carries = (above: string, y: number) =>
    buffer.getLine(y)?.isWrapped === true || !(above.endsWith(" ") || above === "");
  let first = from;
  while (first > 0 && from - first < reach) {
    const above = rowText(buffer, first - 1);
    if (!carries(above, first)) break;
    texts.unshift(above);
    first--;
  }
  let last = to;
  while (last < buffer.length && last - to < reach && carries(texts[texts.length - 1] ?? "", last)) {
    texts.push(rowText(buffer, last++));
  }
  if (texts[0]?.trim() && insideKey(texts[0])) {
    const above: string[] = [];
    for (let y = first - 1; y >= 0 && first - y <= KEY_ROWS; y--) {
      const text = rowText(buffer, y);
      above.unshift(text);
      if (beginsKey(text)) {
        texts.unshift(...above);
        first = y;
        break;
      }
      if (!insideKey(text)) break;
    }
  }
  const { spans, unread } = coveredIn(texts, (i) => carries(texts[i - 1]!, first + i));
  return { from: first, texts, spans, waits: unread.length > 0 };
}

/** The cells of a row's characters `[start, end)`. A wide one takes two and a joined one is several. */
function cells(term: Terminal, row: number, start: number, end: number): { x: number; width: number } {
  const line = term.buffer.active.getLine(row);
  let at = 0;
  let from = -1;
  for (let x = 0; x < term.cols; x++) {
    const cell = line?.getCell(x);
    if (!cell || cell.getWidth() === 0) continue;
    if (at >= end) return { x: from, width: x - from };
    if (from < 0 && at + (cell.getChars().length || 1) > start) from = x;
    at += cell.getChars().length || 1;
  }
  return { x: Math.max(from, 0), width: term.cols - Math.max(from, 0) };
}

/** The parts of xterm's reader that have no public name. `terminal-cover.dom.test.tsx` fails if they move. */
interface Reader {
  _liveRegionDebouncer: { _renderCallback: (start: number, end: number) => void };
  _liveRegion: HTMLElement;
  _charsToAnnounce: string;
  _rowElements: HTMLElement[];
}

/** What is read out in a covered value's place, in the same number of characters. */
const saidAs = (n: number) => t("cover.spoken").padEnd(n).slice(0, n);

export class GridCover {
  private readonly layer = document.createElement("div");
  private drawn = "";
  private values: Value[] = [];
  /** The one value a press shows, by where it stands and what it says. */
  private shown: { marker: IMarker | null; type: IBuffer["type"]; row: number; x: number; text: string } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly readers = new WeakSet<Reader>();
  private readonly stop: () => void;

  constructor(private readonly term: Terminal) {
    this.layer.dataset.secretCovers = "";
    this.stop = onCoverChange(() => {
      this.refresh();
      this.readAgain();
    });
  }

  dispose(): void {
    this.stop();
    clearTimeout(this.timer);
    this.shown?.marker?.dispose();
    this.layer.remove();
  }

  /** Draw what the rows on screen need. Runs every frame; one that moved nothing writes nothing. */
  refresh(): void {
    this.coverReader();
    const screen = this.term.element?.querySelector(".xterm-screen");
    if (!covering() || !screen) {
      this.values = [];
      this.drawn = "";
      this.layer.remove();
      return;
    }
    const top = this.term.buffer.active.viewportY;
    this.values = this.valuesIn(readRows(this.term, top, top + this.term.rows), top, top + this.term.rows);
    const { cols, rows } = this.term;
    const parts = this.values.flatMap((value) =>
      this.isShown(value) ? [] : value.parts.map((part) => ({ ...part, row: part.row - top, value })),
    );
    const now = `${cols}:${rows};` + parts.map((p) => `${p.row}:${p.x}:${p.width}`).join(";");
    if (now !== this.drawn || this.layer.parentElement !== screen) {
      this.drawn = now;
      const { fontFamily, fontSize } = this.term.options;
      this.layer.style.fontFamily = fontFamily ?? "";
      this.layer.style.fontSize = `${fontSize}px`;
      this.layer.replaceChildren(
        ...parts.map((part) => {
          const el = document.createElement("button");
          el.type = "button";
          // The shell has Tab. `terminal.showCovered` is the way in without a pointer.
          el.tabIndex = -1;
          el.className = "secret-cover";
          el.setAttribute("aria-label", t("cover.press"));
          el.title = t("cover.press");
          el.textContent = "•".repeat(part.width);
          el.style.left = `${(part.x / cols) * 100}%`;
          el.style.top = `${(part.row / rows) * 100}%`;
          el.style.width = `${(part.width / cols) * 100}%`;
          el.style.height = `${100 / rows}%`;
          el.addEventListener("click", (event) => this.pressed(event));
          for (const kind of ["mousedown", "mouseup"] as const) {
            // A drag can start on a cover, so the press goes on to xterm, unless a program has
            // the mouse: that program would be clicked by a press that was not for it.
            el.addEventListener(kind, (event) => {
              if (this.term.modes.mouseTrackingMode === "none") return;
              event.stopPropagation();
              // What xterm does with a press, so the keyboard stays in the grid.
              event.preventDefault();
            });
          }
          return el;
        }),
      );
      if (this.layer.parentElement !== screen) screen.appendChild(this.layer);
    }
    // The same places can hold other values than when the elements were made.
    this.pressable = parts.map((part) => part.value);
  }

  private pressable: Value[] = [];

  private pressed(event: Event): void {
    if (this.term.hasSelection()) return;
    const value = this.pressable[[...this.layer.children].indexOf(event.currentTarget as Element)];
    if (value) this.show(value);
  }

  /** Show the covered value above the one shown, or the lowest on screen. False where there is none. */
  showNext(): boolean {
    const now = this.values.findIndex((value) => this.isShown(value));
    const next = this.values[now > 0 ? now - 1 : this.values.length - 1];
    if (!next) return false;
    this.show(next);
    return true;
  }

  private show(value: Value): void {
    const buffer = this.term.buffer.active;
    const { row, x } = value.parts[0]!;
    this.shown?.marker?.dispose();
    this.shown = {
      // The rows above it can go from the scrollback. Null where xterm gives none, and the row holds.
      marker: this.term.registerMarker(row - (buffer.baseY + buffer.cursorY)) ?? null,
      type: buffer.type,
      row,
      x,
      text: value.text,
    };
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.hide(), SHOWN_MS);
    this.refresh();
    this.readAgain();
  }

  private hide(): void {
    this.shown?.marker?.dispose();
    this.shown = null;
    this.refresh();
    this.readAgain();
  }

  private isShown(value: Value): boolean {
    const { shown } = this;
    if (!shown || shown.text !== value.text || shown.x !== value.parts[0]!.x) return false;
    if (shown.type !== this.term.buffer.active.type) return false;
    return value.parts[0]!.row === (shown.marker?.line ?? shown.row);
  }

  /** The values with a part in rows `[from, to)`, whole, top to bottom. */
  private valuesIn(read: Read, from: number, to: number): Value[] {
    const byId = new Map<number, Value>();
    read.spans.forEach((spans, i) => {
      const row = read.from + i;
      for (const { start, end, id } of spans) {
        const value = byId.get(id) ?? { text: "", parts: [] };
        value.text += read.texts[i]!.slice(start, end);
        value.parts.push({ row, ...cells(this.term, row, start, end) });
        byId.set(id, value);
      }
    });
    return [...byId.values()].filter((value) => value.parts.some((p) => p.row >= from && p.row < to));
  }

  /** A row's text with its covered parts blank, for whatever looks for links in it. */
  blankedRow(row: number): string {
    const text = this.term.buffer.active.getLine(row)?.translateToString(true) ?? "";
    if (!covering() || text === "") return text;
    const read = readRows(this.term, row, row + 1);
    return blanked(text, read.spans[row - read.from] ?? []).slice(0, text.length);
  }

  /**
   * Whether the grid's selection has a part of a covered value in it, shown or not. xterm does not
   * say that a selection is a rectangle, so one beside a value on its middle rows counts too.
   */
  isSelected(): boolean {
    const at = covering() ? this.term.getSelectionPosition() : undefined;
    if (!at) return false;
    const values = this.valuesIn(readRows(this.term, at.start.y, at.end.y + 1), at.start.y, at.end.y + 1);
    return values.some((value) =>
      value.parts.some(
        ({ row, x, width }) =>
          row >= at.start.y &&
          row <= at.end.y &&
          (row > at.start.y || x + width > at.start.x) &&
          (row < at.end.y || x < at.end.x),
      ),
    );
  }

  // ---------------------------------------------------------------- the screen reader's text

  private reader(): Reader | undefined {
    return (this.term as unknown as { _core?: { _accessibilityManager?: { value?: Reader } } })._core
      ?._accessibilityManager?.value;
  }

  /**
   * Put the cover in front of xterm's own text for a screen reader: the rows, and the region that
   * is read aloud as output arrives. Called when that text begins to exist, and every frame.
   */
  coverReader(): void {
    const reader = this.reader();
    if (!reader || this.readers.has(reader)) return;
    this.readers.add(reader);
    const draw = reader._liveRegionDebouncer._renderCallback;
    /** What was printed since the region was last cleared: a value can arrive in two halves. */
    let printed = "";
    /** How much of it the region says. xterm adds a sentence of its own, so it is counted here. */
    let told = 0;
    reader._liveRegionDebouncer._renderCallback = (start, end) => {
      if (told > 0 && reader._liveRegion.textContent === "") {
        printed = "";
        told = 0;
      }
      if (!covering()) {
        printed = "";
        told = 0;
        return draw(start, end);
      }
      printed += reader._charsToAnnounce;
      reader._charsToAnnounce = "";
      const lines = printed.split("\n");
      const said = coveredIn(lines);
      const top = this.term.buffer.active.viewportY;
      const read = readRows(this.term, top + start, top + end + 1);
      // Not known yet. The answer draws this again, and it is given then.
      if (said.unread.length > 0 || read.waits) return;
      reader._charsToAnnounce = lines.map((line, i) => filled(line, said.spans[i]!, saidAs)).join("\n").slice(told);
      told = printed.length;
      draw(start, end);
      const shown = this.values.find((value) => this.isShown(value));
      for (let i = start; i <= end; i++) {
        const row = top + i;
        const spans = (read.spans[row - read.from] ?? []).filter(
          ({ start: a, end: b }) => !shown?.parts.some((p) => p.row === row && p.x === cells(this.term, row, a, b).x),
        );
        const el = reader._rowElements[i];
        if (el && spans.length > 0) el.textContent = filled(el.textContent ?? "", spans, saidAs);
      }
    };
    this.readAgain();
  }

  private readAgain(): void {
    this.reader()?._liveRegionDebouncer._renderCallback(0, this.term.rows - 1);
  }
}
