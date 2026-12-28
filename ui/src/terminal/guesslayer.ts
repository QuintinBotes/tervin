/**
 * Typed letters drawn over the grid before the other machine has answered (#1009).
 *
 * Elements, like the covers in `gridcover.ts`, and never a byte written to the terminal: the
 * buffer holds what arrived and nothing else, so search, copy, Blocks, the saved scrollback and an
 * agent that reads the screen never meet a guess. A screen reader is not given one either.
 * `guesses.ts` decides what may be drawn; this reads the cursor's row for it and draws the answer.
 */

import type { Terminal } from "@xterm/xterm";
import { holdsCopy } from "../lib/cover";
import { Guesses, type CursorRow, type Shown } from "./guesses";

/** The palette's bright black, which zsh's and fish's own grey suggestions are drawn in. */
const BRIGHT_BLACK = 8;

export class GuessLayer {
  private readonly guesses = new Guesses();
  private readonly layer = document.createElement("div");
  private drawn = "";
  private timer: ReturnType<typeof setTimeout> | undefined;
  private listening = false;

  constructor(
    private readonly term: Terminal,
    /** Whether this pane's shell is on another machine, and guesses are wanted there. */
    private readonly wanted: () => boolean,
  ) {
    this.layer.dataset.typingGuesses = "";
    this.layer.setAttribute("aria-hidden", "true");
    // The parser's own event and not a frame's: the letter that arrived is painted in the next
    // frame, and the guess for it is gone by then.
    term.onWriteParsed(() => {
      if (!wanted()) return this.forget();
      const row = this.row();
      if (row) this.guesses.seen(row, performance.now());
      else this.guesses.end();
      this.draw();
    });
    term.onResize(() => this.drop());
    // The row a guess is on moves when the person scrolls, which is only a frame.
    term.onRender(() => this.draw());
  }

  /** What the person typed, as it is sent. */
  typed(data: string): void {
    if (!this.wanted()) return this.forget();
    if (!this.listening && this.term.textarea) {
      // An input method draws its own text at the cursor, where a guess would be over it.
      this.term.textarea.addEventListener("compositionstart", () => this.drop());
      this.listening = true;
    }
    const row = this.row();
    if (row) this.guesses.typed(data, row, performance.now());
    else this.guesses.end();
    this.draw();
    this.wait();
  }

  /** Take every guess off the screen. */
  drop(): void {
    this.guesses.end();
    this.draw();
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.layer.remove();
  }

  private forget(): void {
    this.guesses.forget();
    this.draw();
  }

  /** Take back what is not answered in time. One timer, because only the oldest key can be due. */
  private wait(): void {
    clearTimeout(this.timer);
    const due = this.guesses.due();
    if (due === null) return;
    this.timer = setTimeout(() => {
      this.guesses.expire(performance.now());
      this.draw();
      this.wait();
    }, Math.max(1, due - performance.now()));
  }

  /** The cursor's row, or null where a program has the screen or has hidden the cursor. */
  private row(): CursorRow | null {
    const buffer = this.term.buffer.active;
    // Not in the public API. An xterm that moved it reads as a cursor that is shown.
    const core = (this.term as unknown as { _core?: { coreService?: { isCursorHidden?: boolean } } })._core;
    if (buffer.type !== "normal" || core?.coreService?.isCursorHidden) return null;
    const y = buffer.baseY + buffer.cursorY;
    const line = buffer.getLine(y);
    if (!line) return null;
    return {
      y,
      x: buffer.cursorX,
      cols: this.term.cols,
      text: (from, to) => line.translateToString(false, from, to),
      free: (x) => {
        const cell = line.getCell(x);
        if (!cell) return false;
        const grey = cell.isFgPalette() && cell.getFgColor() === BRIGHT_BLACK;
        return cell.getChars().trim() === "" || grey || cell.isDim() !== 0;
      },
    };
  }

  private draw(): void {
    // Every frame of every pane comes past here, and nearly none has a guess.
    if (this.drawn === "" && this.guesses.due() === null) return;
    const screen = this.term.element?.querySelector(".xterm-screen");
    const row = this.wanted() ? this.row() : null;
    const shown = row && this.guesses.shown(row);
    const top = row ? row.y - this.term.buffer.active.viewportY : -1;
    // A key or a password that would be covered once it is here is not drawn on its way (#981).
    const covered = shown && holdsCopy(row.text(0, shown.x) + shown.text);
    if (!screen || !shown || covered || top < 0 || top >= this.term.rows) {
      if (this.drawn !== "") this.layer.remove();
      this.drawn = "";
      return;
    }
    const now = JSON.stringify([shown, row.x, top, this.term.cols, this.term.rows]);
    if (now === this.drawn) return;
    this.drawn = now;
    this.layer.replaceChildren(...this.cells(shown, row.x, top));
    const { fontFamily, fontSize, fontWeight } = this.term.options;
    this.layer.style.fontFamily = fontFamily ?? "";
    this.layer.style.fontSize = `${fontSize}px`;
    this.layer.style.fontWeight = String(fontWeight ?? "");
    if (this.layer.parentElement !== screen) screen.appendChild(this.layer);
  }

  /** One element for each cell, so a rounded cell width does not add up along the line. */
  private cells({ x, text, cursor }: Shown, real: number, top: number): HTMLElement[] {
    const { cols, rows } = this.term;
    const at = (column: number, className: string) => {
      const el = document.createElement("span");
      el.className = className;
      el.style.left = `${(column / cols) * 100}%`;
      el.style.top = `${(top / rows) * 100}%`;
      el.style.width = `${100 / cols}%`;
      el.style.height = `${100 / rows}%`;
      return el;
    };
    const letters = [...text].map((ch, i) => {
      const el = at(x + i, "typing-guess");
      el.textContent = ch;
      return el;
    });
    // The terminal's own cursor is still where the far side left it. One of the two is enough.
    if (x + text.length <= real) letters.push(at(real, "typing-guess-ground"));
    return [...letters, at(cursor, "typing-guess-cursor")];
  }
}
