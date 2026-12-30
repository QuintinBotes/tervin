/**
 * A cursor over a pane's scrollback, moved by vi's motions.
 *
 * From Alacritty, and the one thing worth taking from it: reading back through output
 * without a mouse. xterm.js has no vi mode, so the cursor, the motions and the selection
 * are Tervin's; the searching is not, and that split is the whole design. `SearchAddon`
 * already does regex, case and whole-word over the buffer, so `/` drives it rather than
 * reimplementing a scan.
 *
 * ## Why this is a pure module
 *
 * The same reason `editing.ts` gives above its own motions: every function here takes a
 * position and a view of the buffer and returns a new position. No DOM, no xterm, no
 * React. That makes `w` and `b` testable as behaviour — which word does the cursor land
 * on — instead of only through a terminal that has to be stood up and fed bytes first,
 * and it keeps `TerminalPane` free of a second pile of `if (key === …)`.
 *
 * Words are `editing.ts`'s words, imported rather than redefined. A user who has learned
 * what `w` skips in the composer has learned what it skips here; two copies of that
 * decision would drift, and the drift would be invisible until someone noticed the same
 * key doing two things in one product.
 *
 * ## Why the keys are not in `DEFAULT_BINDINGS`
 *
 * The spec asked for a new `scrollback` context in the keymap. That is the wrong shape
 * here, and the keymap says so itself in four places: `reservedByTerminal` refuses a
 * bare key in every scope by design, `ACTION_STATUS` demands a row per binding,
 * `app.keybindings.dom.test.tsx` presses every binding in its own context, and
 * `Keymap.resolve` falls back to the global bindings from any context — so fourteen
 * rebindable bare-key rows would fight all four, and `h` would resolve outside the mode.
 *
 * The precedent already in the tree is the composer's vim mode: `editing.ts` owns the
 * keys, `ThreadPanel` draws the NORMAL indicator, and only the mode *boundary* is a
 * binding. This module is that arrangement one pane over. One chord enters, and inside
 * the mode the keys are vi's rather than the keymap's.
 *
 * ## What this claims about the keyboard
 *
 * Every unmodified key is the mode's, including the ones it does nothing with. That is
 * deliberate and it is the safety property: a mode you have forgotten you are in must
 * not let a stray `r`, `m` and Return reach a prompt. Anything carrying Command,
 * Control or Option is *not* claimed and reaches the keymap unread, which is what keeps
 * the workspace's own chords — and its way out of the mode — working from inside it.
 */

import { wordStart, wordEnd, type Keystroke } from "./editing";
import { t } from "./strings";

/** Where the cursor is, in absolute buffer coordinates. */
export interface ScrollbackCursor {
  /**
   * The buffer row, counted from the top of scrollback rather than the top of the
   * screen — the coordinate `term.select` and `term.scrollToLine` both take.
   */
  row: number;
  col: number;
}

/** The start of a selection, and which unit it is being made in. */
export interface ScrollbackAnchor extends ScrollbackCursor {
  /**
   * `char` is `v` and `line` is `V`, exactly as in vim.
   *
   * Both are real here. xterm's `select(column, row, length)` measures its length in
   * cells and runs on past the end of a row into the next one — measured, not assumed,
   * in `terminal-scrollback-vi.dom.test.tsx` — so a character-wise selection spanning
   * rows is one call rather than something this has to fake or refuse.
   */
  kind: "char" | "line";
}

export interface ScrollbackState extends ScrollbackCursor {
  /** Where `v` or `V` was pressed, or null when nothing is being selected. */
  anchor: ScrollbackAnchor | null;
  /**
   * A motion waiting for its second key. Only `g` today, for `gg`.
   *
   * Held in the state rather than in the caller because it is part of what the mode is
   * doing — the strip shows it, so a `g` that is waiting for its partner is visible
   * rather than a silent half-second in which the next key means something unusual.
   */
  pending: "g" | null;
  /**
   * The last thing `/` was given, or null before the first search.
   *
   * Here rather than in the component because `n` and `N` are answered here, and an
   * `n` with nothing to repeat has to be distinguishable from an `n` that stepped.
   */
  query: string | null;
}

/**
 * What this module needs to know about a buffer, and nothing more.
 *
 * A view rather than the terminal itself: the motions are then testable against a list
 * of strings, and `TerminalPane` supplies the same four values off the live buffer.
 * `line` returns the row as the screen shows it, trailing blanks removed — which is
 * what makes `$` land on the last character rather than in the padding at column 79.
 */
export interface BufferView {
  /** The lowest addressable row: the oldest line still in scrollback. */
  top: number;
  /** The highest addressable row: the last line of the live screen. */
  bottom: number;
  /** The grid's width, which is how many cells a row is worth to a selection. */
  cols: number;
  line: (row: number) => string;
}

/**
 * What the caller must do about a keystroke.
 *
 * `unhandled` is the important one, and it is the same case `editing.ts` puts first:
 * the key was not the mode's, so the caller must let it through. Everything else was
 * claimed, and `inert` says so for the keys the mode owns and does nothing with.
 */
export type ScrollbackStep =
  /** Not ours. The caller must not consume it. */
  | { kind: "unhandled" }
  /** Ours, and nothing came of it. Consume the key and leave the screen alone. */
  | { kind: "inert" }
  /** The cursor, the selection or the pending motion moved. */
  | { kind: "move"; state: ScrollbackState }
  /** `/`: ask for a pattern. */
  | { kind: "search"; state: ScrollbackState }
  /** `n` or `N`: step to another match of `state.query`, which may be null. */
  | { kind: "find"; state: ScrollbackState; forward: boolean }
  /**
   * `y`: put something on the clipboard.
   *
   * `selection` means the terminal's own selection text, which is the authority on
   * where a wrapped line breaks and how a wide character is spelled. `line` is `y`
   * pressed with nothing selected, and is vim's `Y`: the row under the cursor.
   */
  | { kind: "copy"; state: ScrollbackState; source: "selection" | "line" }
  /** Escape: leave, and give the keyboard back to the terminal. */
  | { kind: "exit" };

/** A selection to hand to xterm, in the two shapes its API takes. */
export type ScrollbackSpan =
  /** `term.select(col, row, length)`, whose length runs on into the following rows. */
  | { kind: "chars"; row: number; col: number; length: number }
  /** `term.selectLines(from, to)`, inclusive at both ends. */
  | { kind: "lines"; from: number; to: number };

/**
 * Keys that are a modifier being pressed on its own.
 *
 * Held down before a chord, so they arrive as keystrokes in their own right. Claiming
 * them would consume the first half of every ⌘-something the user is in the middle of
 * typing, and stop the terminal seeing a Shift it needs for its own reasons.
 */
const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"]);

/** The mode, starting where the caller says the cursor is. */
export function enterAt(row: number, col: number): ScrollbackState {
  return { row, col, anchor: null, pending: null, query: null };
}

/** The cursor moved for a reason outside the motions — a search match landed. */
export function placeAt(
  state: ScrollbackState,
  row: number,
  col: number,
  view: BufferView,
): ScrollbackState {
  return {
    ...state,
    row: clamp(row, view.top, view.bottom),
    // The grid's last column, not the row's last character: a cursor is allowed to sit
    // in the blank part of a short row, exactly as the terminal's own does.
    col: clamp(col, 0, Math.max(0, view.cols - 1)),
  };
}

/** The pattern `/` was given, kept so `n` and `N` have something to repeat. */
export function withQuery(state: ScrollbackState, query: string): ScrollbackState {
  return { ...state, query };
}

/**
 * The rows the buffer has trimmed under the cursor, applied.
 *
 * xterm's markers do this for the cursor and the anchor — they follow their row and
 * dispose themselves when it is trimmed — so the caller reads them and hands the
 * answers back here rather than this module trying to track a moving buffer. A null
 * anchor row means its marker is gone: the line it was on has left scrollback, so
 * there is no selection to keep, and dropping it is more honest than re-anchoring to
 * whatever is at that number now.
 */
export function reanchor(
  state: ScrollbackState,
  row: number,
  anchorRow: number | null,
): ScrollbackState {
  const anchor =
    state.anchor === null || anchorRow === null ? null : { ...state.anchor, row: anchorRow };
  return { ...state, row, anchor };
}

/**
 * One keystroke.
 *
 * The motion set is the one whose absence is *felt*, which is the same test
 * `editing.ts` applies to its own: `h j k l 0 ^ $ w b gg G`, `v V y`, `/ n N`, Escape.
 * Counts (`3j`), registers, marks and `f`/`t` are left out — a half-working `d2w` in a
 * composer would lose text, and a half-working `3j` here would silently move the wrong
 * distance, which is the same failure with less at stake and no better excuse.
 */
export function apply(
  state: ScrollbackState,
  key: Keystroke,
  view: BufferView,
): ScrollbackStep {
  // The workspace's own chords, untouched: ⌘K, ⌘1, ⌥⌘B and the rest resolve through the
  // keymap while the mode is on, which is what stops this from being a trap.
  if (key.ctrl || key.alt || key.meta) return { kind: "unhandled" };
  if (MODIFIER_KEYS.has(key.key)) return { kind: "unhandled" };

  const k = key.key;

  // Before the pending block, and that ordering is the whole rule about Escape: it
  // leaves, always, whatever else is half-typed. A first Escape that quietly cancelled a
  // pending `g` and a second that left would be a mode with two exits, one of which is
  // invisible — and the pane strip promises exactly one.
  if (k === "Escape") return { kind: "exit" };

  if (state.pending === "g") {
    const cleared = { ...state, pending: null };
    if (k === "g") return { kind: "move", state: placeAt(cleared, view.top, 0, view) };
    // Not the other half of anything. The pending `g` is abandoned rather than guessed
    // at, which is what `editing.ts` does with an operator that gets no motion.
    return { kind: "move", state: cleared };
  }

  switch (k) {
    case "h":
    case "ArrowLeft":
      return { kind: "move", state: placeAt(state, state.row, state.col - 1, view) };
    case "l":
    case "ArrowRight":
      return { kind: "move", state: placeAt(state, state.row, state.col + 1, view) };
    case "j":
    case "ArrowDown":
      return { kind: "move", state: placeAt(state, state.row + 1, state.col, view) };
    case "k":
    case "ArrowUp":
      return { kind: "move", state: placeAt(state, state.row - 1, state.col, view) };

    case "0":
    case "Home":
      return { kind: "move", state: placeAt(state, state.row, 0, view) };
    case "$":
    case "End": {
      const text = view.line(state.row);
      return {
        kind: "move",
        state: placeAt(state, state.row, Math.max(0, text.length - 1), view),
      };
    }
    case "^":
      return {
        kind: "move",
        state: placeAt(state, state.row, firstNonBlank(view.line(state.row)), view),
      };

    case "w": {
      const at = nextWord(view, state.row, state.col);
      return { kind: "move", state: placeAt(state, at.row, at.col, view) };
    }
    case "b": {
      const at = previousWord(view, state.row, state.col);
      return { kind: "move", state: placeAt(state, at.row, at.col, view) };
    }

    case "g":
      return { kind: "move", state: { ...state, pending: "g" } };
    // The last row of the live screen rather than the last row with anything on it:
    // that is where the shell's next line will be written, and `G` in a pager means the
    // end of the document rather than the end of its text.
    case "G":
      return { kind: "move", state: placeAt(state, view.bottom, 0, view) };

    case "v":
      return { kind: "move", state: toggleAnchor(state, "char") };
    case "V":
      return { kind: "move", state: toggleAnchor(state, "line") };

    // Vim's own behaviour: yanking ends the visual selection. Leaving it lit would
    // invite a second `y` that copies the same text and reads as a failed first one.
    case "y":
      return {
        kind: "copy",
        state: { ...state, anchor: null },
        source: state.anchor ? "selection" : "line",
      };

    case "/":
      return { kind: "search", state };
    case "n":
      return { kind: "find", state, forward: true };
    case "N":
      return { kind: "find", state, forward: false };

    default:
      // Claimed and idle. See the module comment: a key the mode does not use must not
      // become input to whatever is sitting at the prompt.
      return { kind: "inert" };
  }
}

/**
 * The selection the current state describes, in xterm's terms, or null.
 *
 * Character-wise runs from whichever end comes first in the buffer, because a length is
 * a count forwards and xterm reads a negative one as an empty selection. Both ends are
 * inclusive of the cell they sit on, which is vim's rule and the reason for the `+ 1`:
 * `v` alone selects the character under the cursor rather than nothing at all.
 */
export function selectionSpan(state: ScrollbackState, cols: number): ScrollbackSpan | null {
  const anchor = state.anchor;
  if (!anchor) return null;

  if (anchor.kind === "line") {
    return {
      kind: "lines",
      from: Math.min(anchor.row, state.row),
      to: Math.max(anchor.row, state.row),
    };
  }

  const anchorFirst =
    anchor.row < state.row || (anchor.row === state.row && anchor.col <= state.col);
  const from = anchorFirst ? anchor : state;
  const to = anchorFirst ? state : anchor;
  return {
    kind: "chars",
    row: from.row,
    col: from.col,
    length: (to.row - from.row) * cols + (to.col - from.col) + 1,
  };
}

/**
 * What the pane's strip says the mode is doing.
 *
 * The position is counted from the top of what is still in scrollback rather than from
 * the top of the session, because that is the only origin the buffer can honestly
 * supply: lines trimmed out of a long session are gone, and numbering from a line that
 * no longer exists would put a number on screen that means nothing.
 */
export function describeScrollback(state: ScrollbackState, view: BufferView): string {
  const line = state.row - view.top + 1;
  const total = view.bottom - view.top + 1;
  const parts = [t("scrollback.scrollbackViMode"), t("scrollback.lineOf", { line, total })];
  if (state.anchor) {
    parts.push(state.anchor.kind === "line" ? t("scrollback.selectingLines") : t("scrollback.selecting"));
  }
  // A half-typed `gg` is on screen rather than being a moment in which the next key
  // means something else for no visible reason.
  if (state.pending) parts.push(t("scrollback.pending", { pending: state.pending }));
  return parts.join(" · ");
}

// ------------------------------------------------------------------ primitives

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

/** Where `v` and `V` put the anchor, and where a second press takes it away. */
function toggleAnchor(state: ScrollbackState, kind: "char" | "line"): ScrollbackState {
  // A second `v` cancels, as it does in vim — and it is the only cancel, because Escape
  // leaves the mode entirely. Pressing `V` while `v` is active switches unit rather than
  // cancelling, which is also vim's behaviour and is what the strip's wording follows.
  if (state.anchor?.kind === kind) return { ...state, anchor: null };
  return { ...state, anchor: { kind, row: state.row, col: state.col } };
}

function firstNonBlank(text: string): number {
  const at = text.search(/\S/);
  return at === -1 ? 0 : at;
}

/**
 * The start of the next word, wrapping onto the rows below.
 *
 * A terminal buffer is a document, so `w` at the end of a line goes on to the next one
 * rather than stopping — the alternative is a key that silently does nothing at the end
 * of every line, which is most of the lines in a build log. Blank rows are skipped
 * rather than stopped on; vim stops on an empty line, and a screen full of blank
 * padding rows below the last output would make that a key that has to be pressed
 * twenty times.
 */
function nextWord(view: BufferView, row: number, col: number): ScrollbackCursor {
  const text = view.line(row);
  const at = wordEnd(text, col);
  if (at < text.length) return { row, col: at };

  for (let r = row + 1; r <= view.bottom; r++) {
    const next = view.line(r);
    const start = next.search(/\S/);
    if (start >= 0) return { row: r, col: start };
  }
  // Past the last word in the buffer. The end of the current row is where vim leaves
  // the cursor, and it is a position the user can see arriving.
  return { row, col: Math.max(0, text.length - 1) };
}

/** The start of the previous word, wrapping onto the rows above. */
function previousWord(view: BufferView, row: number, col: number): ScrollbackCursor {
  const text = view.line(row);
  const at = wordStart(text, col);
  // The second test is not redundant. `wordStart` walks back over non-word characters
  // and then over word characters, so a cursor in the *first* word of an indented row
  // walks past both and stops at column 0 — which is a space, not the start of a word.
  // Treating that as a move would leave the cursor parked in the indentation instead of
  // taking it to the last word of the row above.
  if (at < col && /\S/.test(text[at] ?? "")) return { row, col: at };

  for (let r = row - 1; r >= view.top; r--) {
    const previous = view.line(r);
    const end = previous.trimEnd();
    if (end.length > 0) return { row: r, col: wordStart(end, end.length) };
  }
  return { row, col: 0 };
}
