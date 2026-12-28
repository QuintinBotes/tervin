/**
 * How many cells the grid gives each character (#338, #1013).
 *
 * The process that holds a pane keeps its screen in Ghostty's library, and this window draws it
 * in xterm.js. They have to measure alike, or a screen handed back has its cursor in the wrong
 * column. Both have two ways, and DEC mode 2027 switches between them: each character on its
 * own, or a whole cluster (a flag, a ZWJ family, a letter with its marks) as one.
 *
 * xterm's own addons for either are older than the library and disagree with it about some six
 * thousand characters, so what each character is comes from the library: `terminal-widths.json`
 * is written by `the_window_measures_every_character_as_the_library_does` in
 * `crates/terminal-core/src/daemon/screen/tests.rs`, which fails when it is not.
 *
 * The mode is read from the pane's output, never set beside it: a session starts with it when
 * the setting is on, and a screen handed back says which one it was drawn with, so an open pane
 * keeps its widths whatever the setting does. Off by default: zsh and bash add up the characters
 * of a cluster, so they lose their place in a line that holds one (docs/ARCHITECTURE.md).
 */

import type { IUnicodeVersionProvider, Terminal } from "@xterm/xterm";
import RUNS from "./terminal-widths.json";

const MODE = 2027;
const SINGLE = "tervin";
const CLUSTERS = "tervin-graphemes";

/** What a character is, in the numbers `read` in the Rust test writes: width, two flags, kind. */
const EMOJI_FORM = 1 << 2;
const TAKES_SKIN_TONE = 1 << 3;
enum Kind {
  Zwj = 1,
  Mark,
  /** A mark that joins the consonant after it to the one before. */
  Linker,
  Prefix,
  Regional,
  HangulL,
  HangulV,
  HangulLV,
  HangulLVT,
  HangulT,
  Picture,
  Consonant,
}
// What a cluster still waits for, past the character itself.
const AFTER_PICTURE = 1 << 8;
const AFTER_CONSONANT = 1 << 9;
const LINKED = 1 << 10;

/** Every code point's own number, spread out because this is asked per character drawn. */
let read: Uint8Array | null = null;
function readOf(cp: number): number {
  if (!read) {
    read = new Uint8Array(0x110000);
    for (let i = 0; i < RUNS.length; i += 2) read.fill(RUNS[i + 1]!, RUNS[i]!, RUNS[i + 2]);
  }
  return read[cp]!;
}
const widthOf = (cp: number) => (readOf(cp) & 3) as 0 | 1 | 2;

// xterm's packing of what it carries from one character to the next: whether this one joined,
// the width so far, then a state only the provider reads.
const pack = (state: number, width: number, joined: boolean) =>
  (state << 3) | (width << 1) | (joined ? 1 : 0);

const isRegional = (cp: number) => cp >= 0x1f1e6 && cp <= 0x1f1ff;
const isSkinTone = (cp: number) => cp >= 0x1f3fb && cp <= 0x1f3ff;

const single: IUnicodeVersionProvider = {
  version: SINGLE,
  // Two halves of a flag take two cells here and four in the library. Programs count two, so the
  // window keeps to them, and it is the one way the two differ with the mode off.
  wcwidth: (cp) => (isRegional(cp) ? 1 : widthOf(cp)),
  charProperties(cp, before) {
    const width = this.wcwidth(cp);
    return width === 0 ? pack(0, (before >> 1) & 3, true) : pack(0, width, false);
  },
};

/** Whether `kind` goes on with the cluster `before` ends, by the rules of UAX #29. */
function joins(before: number, cp: number, kind: Kind): boolean {
  const last: Kind = (before & 0xff) >> 4;
  if (kind === Kind.Mark || kind === Kind.Linker || kind === Kind.Zwj || last === Kind.Prefix) return true;
  if (isSkinTone(cp)) return (before & TAKES_SKIN_TONE) !== 0;
  switch (kind) {
    case Kind.Regional:
      return last === Kind.Regional;
    case Kind.HangulL:
    case Kind.HangulLV:
    case Kind.HangulLVT:
      return last === Kind.HangulL;
    case Kind.HangulV:
      return last === Kind.HangulL || last === Kind.HangulV || last === Kind.HangulLV;
    case Kind.HangulT:
      return last >= Kind.HangulV && last <= Kind.HangulT;
    case Kind.Picture:
      return last === Kind.Zwj && (before & AFTER_PICTURE) !== 0;
    case Kind.Consonant:
      return (before & LINKED) !== 0;
    default:
      return false;
  }
}

const clusters: IUnicodeVersionProvider = {
  version: CLUSTERS,
  wcwidth: widthOf,
  charProperties(cp, before) {
    const character = readOf(cp);
    const width = character & 3;
    // The library joins nothing below U+0100, whatever came before it.
    if (cp <= 0xff) return pack(character, width || 1, false);
    const kind: Kind = character >> 4;
    const was = before >> 3;
    const so = (before >> 1) & 3;
    // With no width so far there is no cluster: an escape sequence came between, or nothing did.
    const joined = so > 0 && joins(was, cp, kind);
    if (!joined && width > 0) {
      const waits = kind === Kind.Picture ? AFTER_PICTURE : kind === Kind.Consonant ? AFTER_CONSONANT : 0;
      return pack(character | waits, width, false);
    }
    let state = character;
    // A flag is two halves, so a third begins the next one.
    if (kind === Kind.Regional) state = 0;
    else if (kind === Kind.Picture) state |= AFTER_PICTURE;
    else if (kind === Kind.Consonant) state |= AFTER_CONSONANT;
    else {
      state |= was & (AFTER_PICTURE | AFTER_CONSONANT | LINKED);
      if (kind === Kind.Linker && was & AFTER_CONSONANT) state |= LINKED;
    }
    // Anything with a width of its own widens what it joins, and so does asking for the emoji
    // form. A mark on nothing takes no cells, so there is nothing there to widen.
    const widens = (width > 0 && kind !== Kind.Prefix) || (cp === 0xfe0f && (was & EMOJI_FORM) !== 0);
    return pack(state, widens && so > 0 ? 2 : so, true);
  },
};

/** How one terminal is measuring, and what a reset takes it back to. */
export interface Widths {
  on: boolean;
  reset: boolean;
}

export interface GraphemeMode {
  /**
   * A session is about to write here. `opens` says its first word on the mode is how it was
   * opened, which is what a reset goes back to, and not a program's request.
   */
  begin(opens: boolean): void;
  /** What comes next is the program's own, and no longer the screen it was handed back with. */
  live(): void;
  now(): Widths;
  set(widths: Widths): void;
}

/** Whether `term` is measuring by grapheme cluster now. */
export const byCluster = (term: Terminal): boolean => term.unicode.activeVersion === CLUSTERS;

/** Make `term` measure as the pane's holder does, and follow mode 2027 in its output. */
export function attachGraphemes(term: Terminal): GraphemeMode {
  term.unicode.register(single);
  term.unicode.register(clusters);
  let reset = false;
  let opening = false;
  let saved = false;
  const measure = (graphemes: boolean) => {
    term.unicode.activeVersion = graphemes ? CLUSTERS : SINGLE;
  };
  const follow = (graphemes: boolean) => (params: (number | number[])[]) => {
    if (params.includes(MODE)) {
      if (opening) reset = graphemes;
      opening = false;
      measure(graphemes);
    }
    // Others can be in the same sequence, and xterm has those.
    return false;
  };
  term.parser.registerCsiHandler({ prefix: "?", final: "h" }, follow(true));
  term.parser.registerCsiHandler({ prefix: "?", final: "l" }, follow(false));
  // XTSAVE and XTRESTORE, which `tervin attach` puts a terminal back with.
  term.parser.registerCsiHandler({ prefix: "?", final: "s" }, (params) => {
    if (params.includes(MODE)) saved = byCluster(term);
    return false;
  });
  term.parser.registerCsiHandler({ prefix: "?", final: "r" }, (params) => {
    if (params.includes(MODE)) measure(saved);
    return false;
  });
  term.parser.registerCsiHandler({ prefix: "?", intermediates: "$", final: "p" }, (params) => {
    if (params[0] !== MODE) return false;
    term.input(`\x1b[?${MODE};${byCluster(term) ? 1 : 2}$y`, false);
    return true;
  });
  // RIS. False, so xterm goes on to reset everything else.
  term.parser.registerEscHandler({ final: "c" }, () => {
    measure(reset);
    return false;
  });
  measure(false);
  return {
    begin(opens) {
      opening = opens;
      reset = false;
      measure(false);
    },
    live() {
      opening = false;
    },
    now: () => ({ on: byCluster(term), reset }),
    set(widths) {
      opening = false;
      reset = widths.reset;
      measure(widths.on);
    },
  };
}
