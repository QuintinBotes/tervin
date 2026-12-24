/**
 * Ligatures in the terminal grid (#564).
 *
 * xterm draws a cell at a time, so a font's `=>` glyph never forms on its own. What xterm
 * does offer is a character joiner: a range it hands back is drawn as one string, and the
 * browser's text shaping makes the ligature, where the font has one. That is all
 * `@xterm/addon-ligatures` does as well; it finds its ranges by reading the font file off
 * disk through `font-finder`, which a WebView cannot do. So the ranges here come from a
 * fixed list of the sequences programming fonts ligate (Fira Code, JetBrains Mono, Cascadia
 * Code, Iosevka), and a font without one of them draws the same characters it always did.
 *
 * shortcut: a font's ligature for a sequence not in this list is not formed. Read the font's
 * `calt` table, as the addon does, if someone's font needs one that is missing.
 */

import type { Terminal } from "@xterm/xterm";

/** Longest first, so `===` is one unit rather than `==` and a stray `=`. */
const LIGATURE_SEQUENCES = [
  "<!--", "<==>", "<-->", "<<=", ">>=", "===", "!==", "=/=", "<=>", "<->", "-->", "<--", "==>",
  "<==", "...", "::=", "|||", "&&&", ">>>", "<<<", "->", "<-", "=>", "<=", ">=", "==", "!=",
  "::", ":=", "=:", "&&", "||", "|>", "<|", "++", "--", "**", "//", "/*", "*/", "..", "?.",
  "??", "<>", "</", "/>", ">>", "<<", "~>", "<~", "~~", "#{", "#[", "#(", "%%", "=<",
] as const;

const PATTERN = new RegExp(
  LIGATURE_SEQUENCES.map((s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|"),
  "g",
);

/** The ranges of `text` to draw as one unit each, sorted, as `registerCharacterJoiner` asks. */
export function ligatureRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  for (const match of text.matchAll(PATTERN)) {
    ranges.push([match.index, match.index + match[0].length]);
  }
  return ranges;
}

const joiners = new WeakMap<Terminal, number>();

/** Join or stop joining ligature sequences in `term`, so a change shows without a reopen. */
export function setGridLigatures(term: Terminal, on: boolean): void {
  // The fallback renderer draws a run of cells as text, so there the font joins them unasked.
  if (term.element) term.element.style.fontVariantLigatures = on ? "" : "none";
  const id = joiners.get(term);
  if (on && id === undefined) {
    joiners.set(term, term.registerCharacterJoiner(ligatureRanges));
  } else if (!on && id !== undefined) {
    term.deregisterCharacterJoiner(id);
    joiners.delete(term);
  }
}
