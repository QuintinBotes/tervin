/**
 * Which typed letters may be drawn before the other machine has answered (#1009).
 *
 * Nothing here draws or knows a terminal: it is told the keys, and the cursor's row each time
 * output has been read, and it answers with what may stand on that row now. `guesslayer.ts` draws.
 *
 * ## Why a password is not drawn
 *
 * The far side does not say whether it echoes, so it is learnt from the letters themselves. After
 * anything that can have changed it (Return, a key that is not a letter, output nobody typed, a
 * wrong guess, an answer that did not come, a pause) the next letter goes out and is not drawn.
 * Once a letter or a digit has come back as itself, the ones after it are. A program that reads
 * without an echo never brings one back, and a mask of `*` or `•` is neither. A letter that was sent
 * before its line was there proves nothing: the far terminal echoes the first few of a password typed
 * too early, and of one typed twice the second looks like a line that echoes.
 *
 * What that cannot see is a program that turns its echo off in the middle of a line, prints
 * nothing, and is typed at within {@link PAUSE_MS} of the last echo: the letters of one
 * {@link Guesses.patience} are drawn, and then taken back.
 */

/** The row the cursor is on, as far as output has been read. */
export interface CursorRow {
  /** The row in the whole buffer, and the cursor's column on it. */
  y: number;
  x: number;
  cols: number;
  /** The text of the cells `[from, to)`, blanks as spaces. */
  text(from: number, to: number): string;
  /** Whether a letter can be drawn on this cell without hiding one that is there. */
  free(x: number): boolean;
}

/** Cells to draw on the cursor's row. */
export interface Shown {
  x: number;
  /** One character for each cell. A space at the end stands where a letter was deleted. */
  text: string;
  /** The column the cursor will be in. */
  cursor: number;
}

export const DEL = "\x7f";

/** One key of one cell. What is wide, joined, pasted or a control key is not guessed at. */
const PLAIN = /^[ -~\u00c0-\u024f]$/;

/** What proves an echo. A mask is a sign, and a space moves the cursor without showing anything. */
const PROOF = /[A-Za-z0-9\u00c0-\u024f]/;

/**
 * Answers that take longer than this turn guesses on. An echo from this Mac or its own network is
 * on screen in 5 to 30ms, the window's own work included, and 60 is about where a letter that
 * follows a finger starts to look late.
 */
export const SLOW_MS = 60;

/** Guesses go off again below this. Lower than {@link SLOW_MS}, so a link near it does not flicker. */
export const FAST_MS = 40;

/** Answers remembered. The quickest of them is the link's speed: one slow answer is a busy host. */
const SAMPLES = 8;

/** Answers needed before a link is called slow: the first after a connection is often late. */
const ENOUGH = 3;

/** How much later than the slowest answer lately one may still come: a packet that was sent again. */
const GRACE_MS = 250;

/** The longest wait for an echo, and the wait while the link's speed is not known. */
export const PATIENCE_MS = 3_000;

/** After a pause in typing this long, the far side has to show again that it echoes. */
export const PAUSE_MS = 1_000;

interface Key {
  ch: string;
  at: number;
  /** Where the cursor was when it was typed. */
  y: number;
  x: number;
  /** Typed before the line it was found on was there. */
  ahead?: boolean;
}

export class Guesses {
  /** The cell the typed text starts in, or null while that is not known. */
  private base: { y: number; x: number } | null = null;
  /** What the far side has shown from there to its cursor. */
  private held = "";
  /** Keys sent and not seen on screen, oldest first. */
  private keys: Key[] = [];
  /** Whether the far side was seen to echo, and nothing since has cast doubt on it. */
  private echoes = false;
  /** An echo did not come. Nothing is guessed until the cursor moves. */
  private silent = false;
  private slow = false;
  private answers: number[] = [];
  private last = { y: -1, x: -1 };
  private lastKey = -Infinity;

  /** A key was sent. `row` is the screen as it stands, which can be behind the far side. */
  typed(data: string, row: CursorRow, now: number): void {
    const since = now - this.lastKey;
    this.lastKey = now;
    if (data !== DEL && !PLAIN.test(data)) return this.end();
    if (this.silent) return;
    if (since > PAUSE_MS) this.echoes = false;
    // Every earlier key has had its answer, so this one lands where the cursor is.
    if (!this.base && this.keys.length === 0 && since > this.patience()) {
      this.base = { y: row.y, x: row.x };
      this.held = "";
    }
    this.keys.push({ ch: data, at: now, y: row.y, x: row.x });
    const after = this.states().at(-1);
    // Past what was typed here, or into the last cell, where the next letter's place is not known.
    if (after === undefined || (this.base && this.base.x + after.length >= row.cols - 1)) this.end();
  }

  /** Output has been read. */
  seen(row: CursorRow, now: number): void {
    const { last } = this;
    const moved = row.y !== last.y || row.x !== last.x;
    this.last = { y: row.y, x: row.x };
    if (moved) this.silent = false;
    if (this.base) {
      const { y, x } = this.base;
      const text = row.y === y && row.x >= x ? row.text(x, row.x) : null;
      if (text === this.held) return;
      const at = text === null ? -1 : this.states().indexOf(text);
      if (at >= 0) {
        this.time(now - this.keys[at]!.at);
        return this.confirm(at);
      }
      this.base = null;
      this.echoes = false;
    }
    if (moved) this.find(row, row.y === last.y && row.x === last.x + 1);
  }

  /** Give up on an echo that is overdue. */
  expire(now: number): void {
    const due = this.due();
    if (due === null || now < due) return;
    // Letters typed and deleted again before either was seen leave the row as it was.
    const same = this.base !== null && this.states().at(-1) === this.held;
    this.keys = [];
    if (same) return;
    this.end();
    this.silent = true;
  }

  /** When {@link expire} has something to do, or null. */
  due(): number | null {
    return this.keys.length === 0 ? null : this.keys[0]!.at + this.patience();
  }

  /** The line is not what it was: no guess stands, and the echo has to be seen again. */
  end(): void {
    this.base = null;
    this.held = "";
    this.keys = [];
    this.echoes = false;
  }

  /** Another connection, or none: what was measured is about the old one. */
  forget(): void {
    this.end();
    this.silent = false;
    this.slow = false;
    this.answers = [];
  }

  /** What to draw on the cursor's row now, or null. */
  shown(row: CursorRow): Shown | null {
    if (!this.slow || !this.echoes || !this.base || this.keys.length === 0) return null;
    const { y, x } = this.base;
    if (row.y !== y || row.x !== x + this.held.length) return null;
    const text = this.states().at(-1)!;
    // In the middle of a line the letters after the cursor move, and only the far side knows how.
    for (let at = row.x; at <= Math.max(row.x, x + text.length); at++) if (!row.free(at)) return null;
    let same = 0;
    while (same < text.length && text[same] === this.held[same]) same++;
    if (same === text.length && same === this.held.length) return null;
    return { x: x + same, text: text.slice(same).padEnd(this.held.length - same), cursor: x + text.length };
  }

  /** How long an echo may take before it counts as one that is not coming. */
  private patience(): number {
    if (this.answers.length === 0) return PATIENCE_MS;
    return Math.min(PATIENCE_MS, Math.max(...this.answers) + GRACE_MS);
  }

  /** The text after each key, or fewer where a Backspace went past the first letter. */
  private states(): string[] {
    const states: string[] = [];
    let text = this.held;
    for (const { ch } of this.keys) {
      if (ch === DEL && text === "") return [];
      text = ch === DEL ? text.slice(0, -1) : text + ch;
      states.push(text);
    }
    return states;
  }

  /** The newest key that has an answer is the one timed: those before it can have waited for company. */
  private time(took: number): void {
    this.answers = [...this.answers, took].slice(-SAMPLES);
    const link = Math.min(...this.answers);
    this.slow = this.slow ? link >= FAST_MS : this.answers.length >= ENOUGH && link > SLOW_MS;
  }

  private confirm(at: number): void {
    this.held = this.states()[at]!;
    const proof = this.keys.splice(0, at + 1).some(({ ch, ahead }) => !ahead && PROOF.test(ch));
    // Not at the left edge: typed there is typed before a prompt, and the prompt may be sudo's.
    if (proof && this.base!.x > 0) this.echoes = true;
  }

  /**
   * Find the typed text on the row again, after a prompt or a redraw that came while keys were on
   * their way. One character can be the end of a prompt, so it counts only where the cursor moved
   * by that `one` cell. Not timed: the command before them may have been what took so long.
   */
  private find(row: CursorRow, one: boolean): void {
    this.held = "";
    const before = row.text(0, row.x);
    const states = this.states();
    for (let at = states.length - 1; at >= 0; at--) {
      const text = states[at]!;
      if (text.length < (one ? 1 : 2) || text.length >= before.length || !before.endsWith(text)) continue;
      this.base = { y: row.y, x: row.x - text.length };
      const first = this.keys[0]!;
      if (first.y !== this.base.y || first.x !== this.base.x) for (const key of this.keys) key.ahead = true;
      return this.confirm(at);
    }
  }
}
