/**
 * The kitty keyboard protocol: https://sw.kovidgoyal.net/kitty/keyboard-protocol/
 *
 * Legacy encoding merges keys a program may want apart: Tab and ⌃I are both `\t`, Escape
 * and ⌃[ are both `ESC`, ⇧Enter and Enter are both `\r`. A program that wants them apart
 * pushes enhancement flags with `CSI > flags u`, and from then on this pane encodes keys
 * the way the flags ask until the program pops them. Neovim, Helix and the crossterm and
 * Ink TUIs (Claude Code and Codex among them) ask.
 *
 * xterm.js 6.0.0, which Tervin pins, has none of it (6.1 is in beta), so the protocol is
 * built here on xterm's public parser hooks and its custom key handler.
 *
 * **A program that never pushes flags sees exactly the bytes it saw before**: with the flags
 * at zero `encodeKey` claims nothing, and every key takes xterm's legacy path.
 */

import type { IDisposable, Terminal } from "@xterm/xterm";

/** Disambiguate escape codes. */
export const DISAMBIGUATE = 1;
/** Report repeat and release events. */
export const REPORT_EVENTS = 2;
/** Report the shifted key and the key on a US layout beside the key code. */
export const REPORT_ALTERNATES = 4;
/** Report every key, text keys included, as an escape code. */
export const REPORT_ALL = 8;
/** Report the text a key types, beside its code. Only meaningful with `REPORT_ALL`. */
export const REPORT_TEXT = 16;

/** Every flag this build encodes. A query is answered with the flags in force, masked to these. */
export const BUILT_FLAGS =
  DISAMBIGUATE | REPORT_EVENTS | REPORT_ALTERNATES | REPORT_ALL | REPORT_TEXT;

/** How deep a screen's stack grows before its oldest entry is dropped, as kitty and Ghostty do. */
const STACK_DEPTH = 8;

/** The fields of a `KeyboardEvent` the encoding reads. */
export type KeyInput = Pick<
  KeyboardEvent,
  | "type"
  | "key"
  | "code"
  | "location"
  | "repeat"
  | "shiftKey"
  | "ctrlKey"
  | "altKey"
  | "metaKey"
  | "isComposing"
>;

/** Keys with a legacy CSI form the protocol keeps: `CSI number ; mods final`. */
const LEGACY: Record<string, [number, string]> = {
  Insert: [2, "~"],
  Delete: [3, "~"],
  PageUp: [5, "~"],
  PageDown: [6, "~"],
  ArrowUp: [1, "A"],
  ArrowDown: [1, "B"],
  ArrowRight: [1, "C"],
  ArrowLeft: [1, "D"],
  Home: [1, "H"],
  End: [1, "F"],
  F1: [1, "P"],
  F2: [1, "Q"],
  F3: [13, "~"],
  F4: [1, "S"],
  F5: [15, "~"],
  F6: [17, "~"],
  F7: [18, "~"],
  F8: [19, "~"],
  F9: [20, "~"],
  F10: [21, "~"],
  F11: [23, "~"],
  F12: [24, "~"],
};

/** Keys that are always `CSI code u`, by `KeyboardEvent.key`. */
const FUNCTIONAL: Record<string, number> = {
  Escape: 27,
  Enter: 13,
  Tab: 9,
  Backspace: 127,
  PrintScreen: 57361,
  Pause: 57362,
  ContextMenu: 57363,
};
for (let n = 13; n <= 35; n++) FUNCTIONAL[`F${n}`] = 57376 + n - 13;

/** Modifier and lock keys, by `KeyboardEvent.code`; reported only under `REPORT_ALL`. */
const MODIFIER_KEYS: Record<string, number> = {
  CapsLock: 57358,
  ScrollLock: 57359,
  NumLock: 57360,
  ShiftLeft: 57441,
  ControlLeft: 57442,
  AltLeft: 57443,
  MetaLeft: 57444,
  ShiftRight: 57447,
  ControlRight: 57448,
  AltRight: 57449,
  MetaRight: 57450,
};

/** Keypad keys, by `KeyboardEvent.code`. */
const KEYPAD: Record<string, number> = {
  NumpadDecimal: 57409,
  NumpadDivide: 57410,
  NumpadMultiply: 57411,
  NumpadSubtract: 57412,
  NumpadAdd: 57413,
  NumpadEnter: 57414,
  NumpadEqual: 57415,
  NumpadComma: 57416,
};
for (let n = 0; n <= 9; n++) KEYPAD[`Numpad${n}`] = 57399 + n;

/** The unshifted character of each key on a US layout, by `KeyboardEvent.code`. */
const US_BASE: Record<string, string> = {
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Space: " ",
  IntlBackslash: "\\",
};
for (let n = 0; n <= 9; n++) US_BASE[`Digit${n}`] = String(n);
for (let c = 97; c <= 122; c++) US_BASE[`Key${String.fromCharCode(c - 32)}`] = String.fromCharCode(c);

/** The one code point `key` names, or null for a named key (`Enter`) or an empty one. */
function single(key: string): number | null {
  const points = [...key];
  if (points.length !== 1) return null;
  const cp = points[0]!.codePointAt(0)!;
  return cp < 32 || cp === 127 ? null : cp;
}

function csi(body: string, mods: number, event: number, text: number[], final: string): string {
  let out = `\x1b[${body}`;
  // `CSI 97;;97u` for text with no modifiers, as kitty writes it: the empty field is 1.
  if (mods !== 0 || event !== 1 || text.length > 0) out += ";";
  if (mods !== 0 || event !== 1) out += `${mods + 1}${event !== 1 ? `:${event}` : ""}`;
  if (text.length > 0) out += `;${text.join(":")}`;
  return out + final;
}

/**
 * The bytes the kitty protocol sends for this key event, or null to leave it to xterm.
 *
 * Null is the legacy encoding, and it is the answer whenever the flags in force do not
 * change what a key sends: with `DISAMBIGUATE` alone, an `a` is still `a` and an arrow is
 * still xterm's own arrow, application cursor mode included.
 *
 * `optionIsMeta` is whether this event's Option is Meta (`lib/optionmeta`). When it is not,
 * Option is not a modifier: the key is whatever the layout typed, `å` for ⌥A.
 *
 * ⌘ is never encoded. Its chords are Tervin's and the system's (copy, paste, the keymap),
 * and xterm already lets them past; the Super modifier is therefore never reported.
 */
export function encodeKey(ev: KeyInput, flags: number, optionIsMeta: boolean): string | null {
  if (flags === 0) return null;
  if (ev.type !== "keydown" && ev.type !== "keyup") return null;
  // Composition and dead keys belong to the IME; what they finally type arrives as text.
  if (ev.isComposing || ev.key === "Dead" || ev.key === "Process" || ev.key === "Unidentified")
    return null;
  if (ev.metaKey) return null;

  const release = ev.type === "keyup";
  if (release && !(flags & REPORT_EVENTS)) return null;
  const event = release ? 3 : ev.repeat && flags & REPORT_EVENTS ? 2 : 1;
  const all = (flags & REPORT_ALL) !== 0;
  const disambiguate = all || (flags & DISAMBIGUATE) !== 0;
  const alt = ev.altKey && optionIsMeta;
  const mods = (ev.shiftKey ? 1 : 0) | (alt ? 2 : 0) | (ev.ctrlKey ? 4 : 0);

  const modifier = MODIFIER_KEYS[ev.code];
  if (modifier !== undefined) return all ? csi(String(modifier), mods, event, [], "u") : null;

  const legacy = LEGACY[ev.key];
  if (legacy) {
    // A press is xterm's own sequence until every key is an escape code; only an event
    // type has no legacy spelling.
    if (!all && event === 1) return null;
    const [number, final] = legacy;
    const body = number === 1 && mods === 0 && event === 1 ? "" : String(number);
    return csi(body, mods, event, [], final);
  }

  const keypad = ev.location === 3 ? KEYPAD[ev.code] : undefined;
  const typed = single(ev.key);
  if (keypad !== undefined && (all || typed === null)) {
    if (!disambiguate) return null;
    return csi(String(keypad), mods, event, textOf(ev, typed, alt, flags, release), "u");
  }

  const functional = FUNCTIONAL[ev.key];
  if (functional !== undefined) {
    const textual = functional === 13 || functional === 9 || functional === 127;
    if (all) return csi(String(functional), mods, event, [], "u");
    // Enter, Tab and Backspace stay legacy when bare, so `reset` can still be typed after
    // a program that set the flags dies without popping them. Their release is reported
    // only under `REPORT_ALL`.
    if (textual && (mods === 0 || release)) return null;
    if (!disambiguate) return event === 1 ? null : csi(String(functional), mods, event, [], "u");
    return csi(String(functional), mods, event, [], "u");
  }

  if (typed === null) return null;

  // A text key: one that types a character.
  const base = baseKey(ev, typed, alt);
  if (!all) {
    const ambiguous = disambiguate && (ev.ctrlKey || alt);
    if (event === 1 && !ambiguous) return null;
    if (event === 2 && !ambiguous) return null;
  }
  let body = String(base);
  if (flags & REPORT_ALTERNATES) {
    const shifted = ev.shiftKey && !alt && typed !== base ? typed : null;
    const us = US_BASE[ev.code]?.codePointAt(0);
    const layout = us !== undefined && us !== base ? us : null;
    if (shifted !== null || layout !== null) body += `:${shifted ?? ""}`;
    if (layout !== null) body += `:${layout}`;
  }
  return csi(body, mods, event, textOf(ev, typed, alt, flags, release), "u");
}

/**
 * The key's code point without Shift: what the protocol names a text key by.
 *
 * shortcut: for a shifted symbol (`!`) or a Meta chord (⌥A types `å`) the browser does
 * not say which key it was on the current layout, so the US layout is read from
 * `KeyboardEvent.code`; on a layout where those keys differ the code is the US one.
 * Upgrade when WebKit ships `navigator.keyboard.getLayoutMap`.
 */
function baseKey(ev: KeyInput, typed: number, alt: boolean): number {
  const key = String.fromCodePoint(typed);
  const cased = key.toLowerCase() !== key.toUpperCase();
  if (alt || (ev.shiftKey && !cased)) {
    const us = US_BASE[ev.code];
    if (us !== undefined) return us.codePointAt(0)!;
  }
  return key.toLowerCase().codePointAt(0)!;
}

/** The text field under `REPORT_TEXT`: what the key types, when it types anything. */
function textOf(
  ev: KeyInput,
  typed: number | null,
  alt: boolean,
  flags: number,
  release: boolean,
): number[] {
  if (!(flags & REPORT_TEXT) || !(flags & REPORT_ALL)) return [];
  if (release || typed === null || ev.ctrlKey || alt) return [];
  return [typed];
}

/** Each screen keeps its own stack, as the protocol requires; the bottom entry is the base. */
class KittyFlags {
  private stacks = { normal: [0], alternate: [0] };

  constructor(private screen: () => "normal" | "alternate") {}

  private get stack(): number[] {
    return this.stacks[this.screen()];
  }

  get current(): number {
    return this.stack.at(-1)!;
  }

  /** What puts this screen's stack back in a terminal that has read nothing yet (#980). */
  replay(screen: "normal" | "alternate"): string {
    return this.stacks[screen].map((flags, i) => (i === 0 ? `\x1b[=${flags};1u` : `\x1b[>${flags}u`)).join("");
  }

  push(flags: number): void {
    const stack = this.stack;
    stack.push(flags & BUILT_FLAGS);
    if (stack.length > STACK_DEPTH) stack.shift();
  }

  pop(count: number): void {
    const stack = this.stack;
    stack.splice(Math.max(0, stack.length - Math.max(1, count)));
    if (stack.length === 0) stack.push(0);
  }

  /** `CSI = flags ; mode u`: 1 sets the flags, 2 adds these bits, 3 removes them. */
  set(flags: number, mode: number): void {
    const stack = this.stack;
    const top = stack.length - 1;
    const bits = flags & BUILT_FLAGS;
    if (mode === 2) stack[top] = stack[top]! | bits;
    else if (mode === 3) stack[top] = stack[top]! & ~bits;
    else stack[top] = bits;
  }

  reset(): void {
    this.stacks = { normal: [0], alternate: [0] };
  }
}

function first(params: (number | number[])[], index: number, fallback: number): number {
  const p = params[index];
  const value = Array.isArray(p) ? p[0] : p;
  return value === undefined || value === 0 ? fallback : value;
}

/**
 * Teach `term` the protocol's four control sequences, and forget the flags on a full reset.
 *
 * The answer to a query goes through `term.input` marked as not typed, the same door
 * xterm's own replies take, so it is not fanned out to a broadcast group as keystrokes.
 */
export function attachKittyKeyboard(term: Terminal): { flags: KittyFlags } & IDisposable {
  const flags = new KittyFlags(() => term.buffer.active.type);
  const subs = [
    term.parser.registerCsiHandler({ prefix: ">", final: "u" }, (params) => {
      flags.push(first(params, 0, 0));
      return true;
    }),
    term.parser.registerCsiHandler({ prefix: "<", final: "u" }, (params) => {
      flags.pop(first(params, 0, 1));
      return true;
    }),
    term.parser.registerCsiHandler({ prefix: "=", final: "u" }, (params) => {
      flags.set(first(params, 0, 0), first(params, 1, 1));
      return true;
    }),
    term.parser.registerCsiHandler({ prefix: "?", final: "u" }, () => {
      term.input(`\x1b[?${flags.current}u`, false);
      return true;
    }),
    // RIS. False, so xterm goes on to reset everything else.
    term.parser.registerEscHandler({ final: "c" }, () => {
      flags.reset();
      return false;
    }),
  ];
  return { flags, dispose: () => subs.forEach((s) => s.dispose()) };
}
