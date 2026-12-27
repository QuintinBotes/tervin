/**
 * The command at the prompt, coloured as it is typed, and a missing program underlined (#971).
 *
 * Decorations over the cells the shell drew: pixels only, so nothing here can reach the PTY, and
 * the shell keeps its own line editor (`docs/UNIVERSAL-INPUT.md`). The line is read off the
 * screen each frame from the shell's own signed `133;B`, as `currentLine` reads it, and only the
 * spans that changed are drawn again.
 */

import type { IBufferCell, IDecoration, IMarker, Terminal } from "@xterm/xterm";
import { programMissing, type ShellAliases } from "../lib/api";
import { commandSpans, mayChangeNames, type SpanKind } from "../lib/commandcolour";
import { paletteColor } from "./wellc";

/** The palette's own numbers: green, blue, yellow, cyan and magenta. */
const INK: Record<SpanKind, number> = { program: 2, option: 4, string: 3, path: 6, operator: 5 };
const RED = 1;

/** Names looked up for one prompt. A pasted script can hold hundreds, each a request and a redraw;
 *  a line somebody types and corrects does not reach this. */
const MAX_NAMES = 32;

/** How long a word under the cursor rests before it counts as finished: longer than the gap
 *  between two typed letters, short enough to be seen before a Return that was thought about. */
export const REST_MS = 500;

/** A function that means the shell already colours its line. */
const HIGHLIGHTER = /^(?:_zsh_highlight|-?fast-highlight|_?fast_highlight|ble\/)/;

export interface PromptContext {
  /** The switch is on, no command is open and the pane echoes what is typed. */
  open: boolean;
  prompt: { marker: IMarker; col: number } | null;
  cwd: string | null;
  aliases: ShellAliases | null;
}

interface Drawn {
  marker: IMarker;
  decoration: IDecoration;
}

/** The typed text, the cell each of its characters is in, and where the cursor is in it. */
interface TypedLine {
  text: string;
  at: { row: number; x: number }[];
  cursor: number;
}

/**
 * Whether a row carries on the line of the row above it. xterm's own flag is not enough: zsh
 * erases the new row as it wraps onto it (`ESC[K` at column 0), and that takes the flag off. A
 * row above that is written to its last cell is the other sign.
 */
function continues(term: Terminal, row: number): boolean {
  const buffer = term.buffer.active;
  if (buffer.getLine(row)?.isWrapped) return true;
  return (buffer.getLine(row - 1)?.getCell(term.cols - 1)?.getChars() ?? "") !== "";
}

/**
 * The typed line, or null where it is not Tervin's to colour: the cursor is not on it, or the
 * shell or its prompt already gave a typed cell a colour or an attribute.
 *
 * It ends at the first cell after the cursor that nothing was written to or that is styled,
 * which leaves out a right-hand prompt and the shell's own grey suggestion.
 */
export function typedLine(term: Terminal, prompt: { marker: IMarker; col: number }): TypedLine | null {
  const buffer = term.buffer.active;
  if (buffer.type !== "normal" || prompt.marker.isDisposed) return null;
  const cursorRow = buffer.baseY + buffer.cursorY;
  const first = prompt.marker.line;
  // A line is never longer than the screen: past that its start is not on it.
  if (first < 0 || cursorRow < first || cursorRow - first >= term.rows) return null;

  const out: TypedLine = { text: "", at: [], cursor: -1 };
  const cell: IBufferCell = buffer.getNullCell();
  reading: for (let row = first; ; row++) {
    const line = buffer.getLine(row);
    if (!line || (row > first && !continues(term, row))) break;
    for (let x = row === first ? prompt.col : 0; x < term.cols; x++) {
      if (row === cursorRow && x === buffer.cursorX) out.cursor = out.text.length;
      if (!line.getCell(x, cell) || cell.getWidth() === 0) continue;
      const chars = cell.getChars();
      const past = out.cursor >= 0;
      if (past && (chars === "" || !cell.isAttributeDefault())) break reading;
      if (!cell.isAttributeDefault()) return null;
      for (let i = 0; i < (chars.length || 1); i++) out.at.push({ row, x });
      out.text += chars || " ";
    }
    // A full row leaves the cursor past its last cell.
    if (row === cursorRow && out.cursor < 0) out.cursor = out.text.length;
  }
  return out.cursor < 0 ? null : out;
}

export class PromptColours {
  private readonly drawn = new Map<string, Drawn>();
  /** This prompt's answers by name; undefined is not asked, null is asked and not answered. */
  private readonly missing = new Map<string, boolean | null>();
  private prompt: PromptContext["prompt"] = null;
  /** The folder this prompt's answers are about: the same name can be a folder in another. */
  private cwd: string | null = null;
  /** The prompt a line was accepted at. Its row belongs to the output until the next one. */
  private spent: PromptContext["prompt"] = null;
  private text = "";
  /** The text the cursor has rested on for `REST_MS`. */
  private rested: string | null = null;
  private rest: ReturnType<typeof setTimeout> | null = null;
  /** Null is a shell Tervin does not know, undefined one nothing has named yet. */
  private shell: string | null | undefined = undefined;
  /** The shell can know no name Tervin has not read: this window started it and saw every line. */
  private namesKnown = false;
  private read: ShellAliases | null = null;
  private highlighted = false;
  private functions: ReadonlySet<string> = new Set();
  private disposed = false;

  constructor(
    private readonly term: Terminal,
    private readonly context: () => PromptContext,
  ) {}

  /** A session is running here. `plain` is a shell this window started with nothing added. */
  started(shell: string | null | undefined, plain: boolean): void {
    this.shell = shell;
    this.namesKnown = plain;
  }

  /** `133;C`: the line at the prompt is about to run. Read now, before any of its output. */
  ran(): void {
    const { prompt, aliases } = this.context();
    this.spent = prompt;
    if (this.namesKnown) {
      const text = prompt && acceptedLine(this.term, prompt);
      if (
        text === null ||
        !aliases?.enumerated ||
        this.changesNames(text, aliases)
      ) {
        this.namesKnown = false;
      }
    }
    this.clear();
  }

  /** Draw what the prompt holds now. Runs every frame, so a line that did not change costs its reading. */
  refresh(): void {
    if (this.disposed) return;
    const { open, prompt, cwd, aliases } = this.context();
    const shell = this.shell === undefined ? aliases?.shell : this.shell;
    const ours =
      open &&
      (shell === "zsh" || shell === "bash") &&
      !this.shellColours(aliases);
    const line = ours && prompt && prompt !== this.spent ? typedLine(this.term, prompt) : null;
    if (!prompt || !line) {
      this.clear();
      return;
    }
    if (prompt !== this.prompt) {
      this.clear();
      this.prompt = prompt;
    }
    if (cwd !== this.cwd) {
      this.cwd = cwd;
      this.missing.clear();
    }
    if (line.text !== this.text) {
      this.text = line.text;
      this.rested = null;
      this.stopRest();
    }

    const theme = (this.term.options.theme ?? null) as Record<string, string> | null;
    const wanted = new Set<string>();
    // A line can define what it then runs, so one that may is asked nothing about.
    const asks =
      this.namesKnown &&
      shell === "zsh" &&
      cwd !== null &&
      aliases !== null &&
      !this.changesNames(line.text, aliases);
    for (const span of commandSpans(line.text)) {
      this.draw(wanted, line, span.start, span.end, paletteColor(INK[span.kind], theme), false);
      if (span.name === undefined || !asks) continue;
      const typing = line.cursor >= span.start && line.cursor <= span.end;
      if (typing && this.rested !== line.text) {
        this.rest ??= setTimeout(() => {
          this.rest = null;
          this.rested = this.text;
          this.refresh();
        }, REST_MS);
        continue;
      }
      const answer = this.missing.get(span.name);
      if (answer === undefined && this.missing.size < MAX_NAMES) this.ask(span.name, shell, cwd);
      if (answer) this.draw(wanted, line, span.start, span.end, paletteColor(RED, theme), true);
    }
    for (const [key, held] of this.drawn) {
      if (wanted.has(key)) continue;
      release(held);
      this.drawn.delete(key);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clear();
  }

  private clear(): void {
    this.stopRest();
    for (const held of this.drawn.values()) release(held);
    this.drawn.clear();
    this.missing.clear();
    this.prompt = null;
    this.cwd = null;
    this.text = "";
    this.rested = null;
  }

  /** Read once for each list, which can hold a thousand names and does not change under a frame. */
  private shellColours(aliases: ShellAliases | null): boolean {
    this.readNames(aliases);
    return this.highlighted;
  }

  private changesNames(line: string, aliases: ShellAliases): boolean {
    this.readNames(aliases);
    return mayChangeNames(line, aliases.aliases, this.functions);
  }

  private readNames(aliases: ShellAliases | null): void {
    if (aliases === this.read) return;
    this.read = aliases;
    this.functions = new Set(aliases?.functions);
    this.highlighted = aliases?.functions.some((name) => HIGHLIGHTER.test(name)) ?? false;
  }

  private stopRest(): void {
    if (this.rest !== null) clearTimeout(this.rest);
    this.rest = null;
  }

  private ask(name: string, shell: string, cwd: string): void {
    const prompt = this.prompt;
    const asked = this.cwd;
    this.missing.set(name, null);
    programMissing(name, shell, cwd).then(
      (missing) => {
        // An answer for a prompt or a folder that has gone is not this one's.
        if (this.prompt !== prompt || this.cwd !== asked) return;
        this.missing.set(name, missing);
        this.refresh();
      },
      // Not answered is "cannot tell", which draws nothing.
      () => {},
    );
  }

  /** One decoration for each row the span is on, kept from the last frame where it is the same. */
  private draw(
    wanted: Set<string>,
    line: TypedLine,
    start: number,
    end: number,
    colour: string,
    underline: boolean,
  ): void {
    const buffer = this.term.buffer.active;
    for (let from = start; from < end; ) {
      const { row, x } = line.at[from]!;
      let to = from;
      while (to < end && line.at[to]!.row === row) to++;
      // Up to the next character's cell, so a wide last one is covered whole.
      const next = line.at[to];
      const width = (next && next.row === row ? next.x : line.at[to - 1]!.x + 1) - x;
      from = to;
      const key = `${row}:${x}:${width}:${colour}:${underline}`;
      wanted.add(key);
      const held = this.drawn.get(key);
      // Its marker moves with its row when a row is trimmed off the top, and then another
      // span's key can name the row it was on.
      if (held && !held.decoration.isDisposed && held.marker.line === row) continue;
      if (held) release(held);
      const marker = this.term.registerMarker(row - (buffer.baseY + buffer.cursorY));
      if (!marker) continue;
      const decoration = this.term.registerDecoration({
        marker,
        x,
        width,
        // Under the selection, as a coloured path is.
        layer: "bottom",
        ...(underline ? {} : { foregroundColor: colour }),
      });
      if (!decoration) {
        marker.dispose();
        continue;
      }
      if (underline) {
        decoration.onRender((element) => {
          element.dataset.missingProgram = "";
          element.style.boxSizing = "border-box";
          element.style.borderBottom = `2px dotted ${colour}`;
          element.style.pointerEvents = "none";
        });
      }
      this.drawn.set(key, { marker, decoration });
    }
  }
}

function release(held: Drawn): void {
  held.decoration.dispose();
  held.marker.dispose();
}

/** The line just accepted, or null where the cursor is not right under it: a continued line. */
function acceptedLine(term: Terminal, prompt: { marker: IMarker; col: number }): string | null {
  const buffer = term.buffer.active;
  const first = prompt.marker.line;
  if (buffer.type !== "normal" || prompt.marker.isDisposed || first < 0) return null;
  const cursorRow = buffer.baseY + buffer.cursorY;
  let text = "";
  let row = first;
  for (; row <= cursorRow; row++) {
    const line = buffer.getLine(row);
    if (!line || (row > first && !continues(term, row))) break;
    for (let x = row === first ? prompt.col : 0; x < term.cols; x++) {
      const cell = line.getCell(x);
      if (!cell || cell.getWidth() === 0) continue;
      // Nothing was ever written here, so what is right of it is a right-hand prompt.
      if (cell.getChars() === "") break;
      text += cell.getChars();
    }
  }
  return row >= cursorRow ? text : null;
}
