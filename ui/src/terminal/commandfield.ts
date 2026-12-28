/**
 * The text field a person can write a command in, at the foot of a pane (#1032): when it is there,
 * and when it may take the keyboard. `design/tervin/CommandField` draws it.
 *
 * Two rules carry the rest, and each fails towards the terminal as it is without the setting:
 *
 * - **Any doubt means no field.** It is there only at a prompt this pane's shell signed, with
 *   nothing on the line and nothing typed there, once the host has asked the kernel that the shell
 *   itself is reading. It leaves at the first sign of anything else.
 * - **The keyboard never jumps.** A key typed to a program goes on to the terminal: the field
 *   waits for a pause, and after a password for a click or its key. Where it leaves while somebody
 *   writes and it was not their Return that did it, the keyboard goes nowhere, because the next
 *   letters are not meant for a program.
 *
 * The text is held here, in memory, and nowhere else: not in the store, whose rows are saved, and
 * not on the host until it is sent.
 */

import * as api from "@/lib/api";
import type { StringKey } from "@/lib/strings";

/**
 * How long the terminal has to be without a key before the field takes the keyboard from somebody
 * who was typing. Longer than the gap between two keys at 60 words a minute, about 200 ms.
 */
export const PAUSE_MS = 500;

/** A row that a redraw of the prompt left half drawn is looked at again before the field goes. */
const REDRAW_MS = 50;

/** A line break and a tab are text here. Every other control character is a key to a shell. */
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/;

/** What the pane it stands in answers. */
export interface FieldPane {
  /** The host's id of the pane, where it is at a prompt with nothing on it, or null. */
  empty: () => string | null;
  /** Whether the keyboard is in this pane's terminal. */
  hasKeyboard: () => boolean;
  focusTerminal: () => void;
  /** The prompt has been given a line. The answer takes that back, for one that did not arrive. */
  spend: () => () => void;
}

export interface FieldView {
  there: boolean;
  text: string;
  /** Sent, and the shell has not answered. */
  busy: boolean;
  /** What to say under the text, and what to put in it. */
  note: { key: StringKey; vars?: Record<string, string> } | null;
}

export type PackedField = Pick<FieldView, "text" | "note">;

const NOWHERE: FieldView = { there: false, text: "", busy: false, note: null };

const WHY: Record<api.CommandLineRefused, StringKey> = {
  control: "commandField.refused.control",
  lines: "commandField.refused.lines",
  line_breaks: "commandField.refused.lineBreaks",
  too_long: "commandField.refused.tooLong",
  not_now: "commandField.refused.notNow",
  not_emptied: "commandField.refused.notEmptied",
  changed: "commandField.refused.changed",
};

const NEVER: Record<api.CommandLineNever, StringKey> = {
  tmux: "commandField.never.tmux",
  other_shell: "commandField.never.otherShell",
  key_taken: "commandField.never.keyTaken",
};

export class CommandField {
  private view: FieldView = NOWHERE;
  private listeners = new Set<() => void>();
  private box: HTMLTextAreaElement | null = null;
  private caret = { start: 0, end: 0 };

  /** The field's to have when the pane has the keyboard. False once the terminal was given it. */
  private keys = false;
  /** It had the keyboard when it went, and nothing else has been given it since. */
  private left = false;
  /** A prompt has been drawn and nothing has settled whether the field stands at it. */
  private wanted = false;
  /** Counts what makes an answer that is still on its way an old one. */
  private turn = 0;
  /** The line at this prompt is the one that was sent from here. */
  private mine = false;

  /** Whether the setting is on and nothing the window knows of stands against it. */
  private allowed = false;
  private toldNever = false;

  /** When a key was last pressed in the terminal. */
  private pressed = -Infinity;
  /** One was read here, or can have been, and the person has not gone to the field since. */
  private password = false;
  /** The pause is over, so the next frame that shows an empty line may bring the field. */
  private due = false;
  /** A line is on its way to the shell. Not `busy`: this one holds while the field is away too. */
  private giving = false;
  /** Text is being put in, which gives the box the focus and is not the person going there. */
  private filling = false;
  /** The box is to have the keyboard once it is drawn. */
  private take = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private look: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly pane: FieldPane,
    /** Told why this pane never has one. */
    private readonly never: (why: StringKey) => void,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  read = () => this.view;

  private show(change: Partial<FieldView>): void {
    this.view = { ...this.view, ...change };
    for (const listener of this.listeners) listener();
  }

  // ------------------------------------------------------------ what the pane sees

  /** The shell has drawn a prompt, or something that kept the field away is over. */
  prompt(): void {
    if (!this.allowed || this.view.there) return;
    this.wanted = true;
    this.due = false;
    // An answer still on its way is about the prompt before this one.
    this.turn += 1;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.due = true;
      void this.arrive();
      // A key pressed in the pause is at this prompt, whose line is then not the field's.
    }, Math.max(0, this.pressed + PAUSE_MS - performance.now()));
  }

  /** A command has begun. */
  started(): void {
    this.giving = false;
    this.go(this.mine);
  }

  /** The person pressed a key in the terminal. */
  key(): void {
    this.pressed = performance.now();
    this.left = false;
    this.turn += 1;
    if (this.view.there) this.go(false);
  }

  /** Whether a key for the terminal is to be dropped: a line is on its way to this shell. */
  get sending(): boolean {
    return this.giving;
  }

  /** A password is being read, or one can have been where this window did not see it. */
  passwordRead(): void {
    this.password = true;
    this.go(false);
  }

  /** A frame was drawn. */
  drawn(): void {
    if (this.wanted && this.due) return void this.arrive();
    if (!this.view.there || this.view.busy || this.look !== undefined || this.pane.empty()) return;
    this.look = setTimeout(() => {
      this.look = undefined;
      if (this.view.there && !this.view.busy && !this.pane.empty()) this.go(false);
    }, REDRAW_MS);
  }

  allow(on: boolean): void {
    if (on === this.allowed) return;
    this.allowed = on;
    if (on) this.prompt();
    else this.go(false);
  }

  /** This pane has no field at any prompt. Said once. */
  isNever(why: StringKey): void {
    if (!this.toldNever) this.never(why);
    this.toldNever = true;
  }

  /** What another window is to be given of it: only what is written, and that it may have run. */
  pack(): PackedField {
    const { text, busy, note } = this.view;
    return { text, note: busy ? { key: "commandField.unknown" } : note };
  }

  unpack({ text, note }: PackedField): void {
    this.caret = { start: text.length, end: text.length };
    this.password = true;
    this.show({ text, note });
  }

  dispose(): void {
    this.allowed = false;
    clearTimeout(this.timer);
    clearTimeout(this.look);
    this.turn += 1;
    this.view = NOWHERE;
  }

  // ---------------------------------------------------------------- there, or not

  private async arrive(): Promise<void> {
    if (!this.wanted || this.view.busy) return;
    const target = this.pane.empty();
    if (!target) return;
    this.due = false;
    const turn = ++this.turn;
    const answer = await api.commandLine(target, null).catch(() => null);
    if (turn !== this.turn || !this.wanted) return;
    this.wanted = false;
    if (answer?.said === "never") this.isNever(NEVER[answer.why]);
    if (answer?.said !== "ready" || !this.pane.empty()) return;
    this.mine = false;
    this.keys = !this.password;
    this.take = this.keys && (this.pane.hasKeyboard() || (this.left && document.activeElement === document.body));
    this.left = false;
    this.show({ there: true });
  }

  /** `own`: because of what was sent from here, so the next keys are for what it started. */
  private go(own: boolean): void {
    this.turn += 1;
    this.wanted = false;
    clearTimeout(this.timer);
    if (!this.view.there) return;
    const had = document.activeElement === this.box && this.box !== null;
    if (had && own) this.pane.focusTerminal();
    else if (had) this.left = true;
    this.show({ there: false });
  }

  // -------------------------------------------------------------------- the keyboard

  /** The box itself, when it is drawn and when it goes. */
  attach = (box: HTMLTextAreaElement | null) => {
    if (this.box) this.caret = { start: this.box.selectionStart, end: this.box.selectionEnd };
    this.box = box;
    if (!box) return;
    box.value = this.view.text;
    box.setSelectionRange(this.caret.start, this.caret.end);
    if (this.take) box.focus();
    this.take = false;
  };

  /** Give the field the keyboard where it is the field's in this pane. */
  focus(): boolean {
    if (!this.view.there || !this.keys || !this.box) return false;
    this.box.focus();
    return true;
  }

  /** Give the keyboard up, for something over the workspace or another pane. */
  release(): void {
    this.box?.blur();
  }

  /** The person goes to it. */
  enter(): void {
    this.box?.focus();
  }

  /** Which of the two has it now, by the focus event of each. */
  keyboardIsIn(where: "field" | "terminal"): void {
    if (this.filling) return;
    this.keys = where === "field";
    if (this.keys) this.password = false;
    this.left = false;
  }

  /** The key for it: from the terminal to the field, and from the field to the shell's own line. */
  toggle(toShell: (text: string) => Promise<StringKey | null>): boolean {
    if (!this.view.there || this.view.busy || !this.box) return false;
    if (document.activeElement !== this.box) this.box.focus();
    else void this.inShell(toShell);
    return true;
  }

  // ------------------------------------------------------------------------ the text

  /** What is in the box now. */
  wrote(): void {
    if (!this.box) return;
    if (this.box.value !== this.view.text) this.show({ text: this.box.value, note: null });
  }

  say(key: StringKey, vars?: Record<string, string>): void {
    this.show({ note: vars ? { key, vars } : { key } });
  }

  /** Not while it is on its way: what is kept then is what may have run. */
  clear(): void {
    if (this.view.busy) return;
    this.caret = { start: 0, end: 0 };
    if (this.box) this.box.value = "";
    this.show({ text: "", note: null });
  }

  /** The line the caret is on, as far as the caret. */
  get line(): string {
    const before = this.view.text.slice(0, this.box?.selectionStart ?? 0);
    return before.slice(before.lastIndexOf("\n") + 1);
  }

  /** Whether a picker's text goes here and not to the terminal. */
  get takes(): boolean {
    return this.view.there && !this.view.busy && this.box !== null;
  }

  /** Put `text` where the caret is, as typing would. False for one that holds a control character. */
  insert(text: string): boolean {
    const box = this.box;
    if (!box || this.view.busy) return false;
    const held = controlIn(text);
    if (held) {
      this.say("commandField.refused.held", { held });
      return false;
    }
    const before = document.activeElement;
    this.filling = true;
    box.focus();
    // The one way that leaves ⌘Z what it is for typing. Deprecated, and WebKit has no other.
    if (!document.execCommand?.("insertText", false, text)) {
      box.setRangeText(text, box.selectionStart, box.selectionEnd, "end");
    }
    this.wrote();
    if (before !== box && before instanceof HTMLElement && before !== document.body) before.focus();
    this.filling = false;
    return true;
  }

  // ------------------------------------------------------------------------- sending

  /** Have the shell run exactly this. Nothing else is sent until it has answered, or two seconds. */
  async send(): Promise<void> {
    if (!this.takes) return;
    const text = this.view.text;
    const target = this.pane.empty();
    if (!target) return this.go(false);
    const giveBack = this.pane.spend();
    this.mine = true;
    this.giving = true;
    this.show({ busy: true, note: null });
    // An answer that did not come says no more than one the shell did not give.
    const answer = await api.commandLine(target, text).catch(() => ({ said: "unknown" }) as const);
    this.giving = false;
    this.show({ busy: false });
    if (answer.said === "ran") this.clear();
    else if (answer.said === "never") this.say(NEVER[answer.why]);
    else if (answer.said === "refused") this.say(WHY[answer.why]);
    else this.say("commandField.unknown");
    // Where the shell was given nothing, its prompt is as it was.
    const untouched = answer.said === "never" || (answer.said === "refused" && answer.why !== "changed");
    if (untouched) {
      this.mine = false;
      giveBack();
    }
    if (!this.pane.empty()) this.go(this.mine);
    // Its next prompt can have been drawn before the answer came.
    else if (!this.view.there) this.prompt();
  }

  /** Put the text on the shell's own line, with no Return, and give the terminal the keyboard. */
  private async inShell(toShell: (text: string) => Promise<StringKey | null>): Promise<void> {
    const text = this.view.text;
    if (text === "") return this.pane.focusTerminal();
    if (!this.pane.empty()) return this.go(false);
    this.show({ busy: true, note: null });
    const refused = await toShell(text);
    this.show({ busy: false });
    if (refused) return this.say(refused);
    this.clear();
    this.go(true);
  }

  /** The person asks for the button's act. */
  editInShell(toShell: (text: string) => Promise<StringKey | null>): void {
    if (this.takes) void this.inShell(toShell);
  }
}

/** The first control character of `text` that a field does not take, by its number, or null. */
export function controlIn(text: string): string | null {
  // A line break of another system is one here too, as the box itself reads it.
  const found = CONTROL.exec(text.replace(/\r\n?/g, "\n"))?.[0];
  return found === undefined ? null : `U+${found.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`;
}

/** Whether the shell would have read `!!` or `!$` as history at its own prompt. */
export const NOT_HISTORY = /!!|!\$/;
