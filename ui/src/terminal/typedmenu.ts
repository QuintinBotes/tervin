/**
 * The completions drawn under the line while it is typed (#993).
 *
 * Elements over the grid, like the grey suggestion: the shell keeps its own line editor, and
 * nothing here reaches the PTY until a row is chosen. The question, its pause and its answer are
 * `lib/shellsuggest`'s, and the pane says whether there is a line to ask about at all.
 *
 * ## The keys it takes, and why these
 *
 * Only while it is drawn for the line that is on the screen:
 *
 * - ↓ goes into the list. On the line being typed it is the newest history entry already.
 * - ↑ only once a row is marked. Before that it is the shell's history, which people reach for in
 *   the middle of typing.
 * - Return and Tab only once a row is marked, and then they type that row's missing characters
 *   with no Return. With none marked Return runs the line as typed and Tab is the shell's.
 * - Escape closes it, until the next prompt. A person who sees a list presses Escape to be rid of
 *   it, and passed on it would make the shell read the key after it as a Meta chord: Escape then
 *   Return adds a line instead of running one. In vi mode that costs one more Escape, once.
 *
 * What an alias at the start of the line stands for is the last row, and in the list with none
 * (#1008). It is under the same setting: who has completions drawn while typing asked for help
 * under the line, and nobody else sees it here. ⌘E's menu has it for everyone.
 *
 * Every other key is the shell's.
 */

import type { Terminal } from "@xterm/xterm";
import type { ShellCompletion } from "../lib/api";
import { masked } from "../lib/cover";
import { shellCandidates, typeable } from "../lib/shellsuggest";
import { t } from "../lib/strings";
import { MODIFIER_KEYS } from "./heldtab";

/** Rows drawn at once. More would cover the output the line is about. */
const ROWS = 8;

/** Its width in pixels: a long branch name in the terminal's own font. */
const WIDTH = 420;

/** The line at a prompt the shell may be asked about, and the prompt itself, by identity. */
export interface PromptLine {
  line: string;
  cwd: string | null;
  prompt: object;
  /** The alias the line starts with, and what it stands for. */
  alias: { name: string; expansion: string } | null;
}

interface Drawn extends PromptLine {
  /** What the alias stands for, as it is drawn: covered where a secret is, and then not. */
  stands: string | null;
  candidates: readonly ShellCompletion[];
  rows: ShellCompletion[];
  needQuoting: number;
}

export class TypedMenu {
  private readonly id = `typed-completions-${crypto.randomUUID()}`;
  private element: HTMLElement | null = null;
  private drawn: Drawn | null = null;
  /** The marked row, or -1 for none, which is how every list starts. */
  private marked = -1;
  /** The prompt Escape was pressed at. */
  private closedAt: object | null = null;
  /**
   * The line on the screen when a key last went to the shell. Until the echo changes it, the
   * screen is behind the shell, and a row chosen now would be typed after another line.
   */
  private behind: string | null = null;
  /** The line a row has just completed, which is not asked about again. */
  private filled: string | null = null;

  constructor(
    private readonly term: Terminal,
    private readonly read: () => PromptLine | null,
    private readonly type: (text: string) => void,
    private readonly expand: (line: string, alias: { name: string; expansion: string }) => void,
  ) {
    // Drawn again at the new cell size by the render a resize brings.
    term.onResize(() => this.hide());
  }

  /** Draw what the shell answered for the line as it stands. Runs on every render. */
  refresh(): void {
    const now = this.read();
    if (now === null) {
      this.behind = this.filled = null;
      return this.hide();
    }
    if (now.line !== this.behind) this.behind = null;
    if (this.behind !== null || now.prompt === this.closedAt || now.line === this.filled) {
      return this.hide();
    }
    const candidates = shellCandidates({
      ...now,
      wanted: () => {
        const still = this.read();
        return still?.line === now.line && still.prompt === now.prompt;
      },
      // Drawn by the render this asks for, as the grey suggestion is.
      ready: () => this.term.refresh(0, this.term.rows - 1),
    });
    if (candidates === null) return this.hide();
    const stands = now.alias && masked(now.alias.expansion);
    const { line, stands: drawn, candidates: had } = this.drawn ?? {};
    if (this.element && line === now.line && had === candidates && drawn === stands) return;
    const { rows, needQuoting } = typeable(now.line, candidates);
    if (rows.length === 0 && now.alias === null) return this.hide();
    this.marked = -1;
    this.drawn = { ...now, stands, candidates, rows, needQuoting };
    this.draw();
  }

  /** Every key event of the pane, before anything is sent for it. True where the menu took it. */
  takes(event: KeyboardEvent): boolean {
    if (event.type !== "keydown" || MODIFIER_KEYS.has(event.key) || event.metaKey) return false;
    const line = this.read()?.line ?? null;
    const bare = !event.altKey && !event.shiftKey && !event.ctrlKey && !event.isComposing;
    if (bare && this.drawn && line === this.drawn.line && line !== this.behind && this.act(event.key)) {
      event.preventDefault();
      return true;
    }
    this.behind = line;
    // A letter keeps the list until its echo; any other key may do anything to the line.
    if (event.key.length !== 1) this.hide();
    else if (this.marked >= 0) this.mark(-1);
    return false;
  }

  hide(): void {
    this.element?.remove();
    this.element = null;
    this.drawn = null;
    this.marked = -1;
    this.point();
  }

  /** What `key` does to the drawn list, and whether it does anything. */
  private act(key: string): boolean {
    const { rows, prompt, alias } = this.drawn!;
    const last = alias ? rows.length : rows.length - 1;
    if (key === "ArrowDown") this.mark(Math.min(this.marked + 1, last));
    else if (key === "ArrowUp" && this.marked >= 0) this.mark(this.marked - 1);
    else if ((key === "Enter" || key === "Tab") && this.marked >= 0) this.choose(this.marked);
    else if (key === "Escape") {
      this.closedAt = prompt;
      this.hide();
    } else return false;
    return true;
  }

  private choose(row: number): void {
    const { line, rows, alias } = this.drawn!;
    if (alias && row === rows.length) {
      this.behind = line;
      this.hide();
      this.expand(line, alias);
      return;
    }
    const rest = rows[row]!.value.slice(line.length - line.lastIndexOf(" ") - 1);
    this.filled = line + rest;
    this.behind = line;
    this.hide();
    this.type(rest);
  }

  private mark(row: number): void {
    this.marked = row;
    this.draw();
  }

  /** Tell the text field that holds the keyboard which row is marked, for a screen reader. */
  private point(): void {
    const field = this.term.textarea;
    if (this.marked < 0) {
      field?.removeAttribute("aria-controls");
      field?.removeAttribute("aria-activedescendant");
    } else {
      field?.setAttribute("aria-controls", this.id);
      field?.setAttribute("aria-activedescendant", `${this.id}-${this.marked}`);
    }
  }

  private draw(): void {
    const screen = this.term.element?.querySelector<HTMLElement>(".xterm-screen");
    if (!screen || !this.drawn) return;
    const { line, rows, needQuoting, alias, stands } = this.drawn;
    const rect = screen.getBoundingClientRect();
    const cellHeight = rect.height / this.term.rows;
    const cellWidth = rect.width / this.term.cols;
    const { cursorX, cursorY } = this.term.buffer.active;

    const menu = document.createElement("div");
    menu.dataset.testid = "typed-completions";
    menu.className =
      "absolute z-10 overflow-hidden rounded-md border border-terminal-border bg-terminal-card text-xs text-terminal-foreground";
    const list = document.createElement("div");
    list.id = this.id;
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", t("typedCompletions.name"));
    const add = (at: number, text: string, description: string) => {
      const row = document.createElement("div");
      row.id = `${this.id}-${at}`;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(at === this.marked));
      row.className =
        "flex cursor-default gap-2 px-2 whitespace-pre aria-selected:bg-accent aria-selected:text-accent-foreground";
      // The mark is a character as well as a fill, so it does not rest on colour.
      const value = document.createElement("span");
      value.className = "flex-none font-mono";
      value.textContent = `${at === this.marked ? "›" : " "} ${text}`;
      const about = document.createElement("span");
      about.className = "min-w-0 flex-1 truncate text-terminal-muted";
      about.textContent = description;
      row.append(value, about);
      row.addEventListener("mousedown", (event) => event.button === 0 && this.choose(at));
      list.append(row);
    };
    const first = Math.max(0, Math.min(this.marked, rows.length - 1) - ROWS + 1);
    rows.slice(first, first + ROWS).forEach((row, i) => add(first + i, row.value, row.description ?? ""));
    if (alias) add(rows.length, alias.name, t("aliasOffer.row", { expansion: stands ?? "" }));
    const foot = document.createElement("div");
    foot.className = "truncate border-t border-terminal-border px-2 text-terminal-muted";
    foot.textContent = [
      t(this.marked < 0 ? "typedCompletions.keys" : "typedCompletions.keysMarked"),
      ...(rows.length > ROWS ? [t("typedCompletions.count", { count: rows.length })] : []),
      ...(needQuoting > 0 ? [t("typedCompletions.quoting", { count: needQuoting })] : []),
    ].join(" · ");
    menu.append(list, foot);
    // A press on the list is not a press on the terminal: no selection, and the keyboard stays.
    menu.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });

    // A line of the list is a row of the grid, so whether it fits below is a count.
    const lines = Math.min(rows.length, ROWS) + (alias ? 2 : 1);
    const below = this.term.rows - cursorY - 1;
    const word = line.length - line.lastIndexOf(" ") - 1;
    const width = Math.min(WIDTH, rect.width);
    Object.assign(menu.style, {
      width: `${width}px`,
      lineHeight: `${cellHeight}px`,
      left: `${Math.max(0, Math.min((cursorX - word) * cellWidth, rect.width - width))}px`,
      ...(below > lines || below >= cursorY
        ? { top: `${(cursorY + 1) * cellHeight}px` }
        : { bottom: `${(this.term.rows - cursorY) * cellHeight}px` }),
    });
    this.element?.remove();
    this.element = menu;
    screen.append(menu);
    this.point();
  }
}
