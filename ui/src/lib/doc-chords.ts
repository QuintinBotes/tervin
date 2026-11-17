/**
 * How a chord is read out of a document, and how the product would print it.
 *
 * `README.md` has had a chord guard since spec 24 and it is the only document that has:
 * it scans its own text for the glyph shape, and fails when a chord names no binding.
 * Every other document went unread, and the drift survey's D-24 measured what that cost
 * — twenty-three chords across seven files written `⌘⇧E` where the product prints
 * `⇧⌘E`, one of them added on 2026-08-19 into `docs/DESIGN.md`'s authoritative keyboard
 * table.
 *
 * So the scan moves here and both guards read it. Not because the README's copy was
 * wrong, but because a second copy in the file that checks every *other* document is
 * exactly the arrangement this repository already has a rule about: two lists cannot
 * disagree if there is one.
 *
 * ## Why the answer comes from `formatChord` rather than from a table here
 *
 * `formatChord` pushes the modifiers in one order — ⌃, ⌥, ⇧, ⌘ — and that order is the
 * whole of what D-24 is about. A second table of glyphs written here would be free to
 * disagree with it, and the disagreement would show up as a document matching a spelling
 * the interface never draws. So the expected spelling of a printed chord is produced by
 * feeding it back through the product's own formatter, and even the key-glyph names are
 * recovered by asking `formatChord` what it prints for each of them.
 *
 * ## What the caller has to do first
 *
 * `formatChord` asks `navigator.platform` which glyphs to draw, and node is not macOS.
 * The documents are written in the Apple spelling because macOS is the only platform
 * this project claims, so a caller stubs the platform before using anything here:
 *
 * ```ts
 * vi.stubGlobal("navigator", { platform: "MacIntel" });
 * ```
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI —
 * the same reason `spec-evidence.ts` beside it holds a table about Rust files.
 */

import { ACTION_STATUS, DEFAULT_BINDINGS, formatChord } from "./keymap";

/**
 * The shape of a chord in prose, as `README.md`'s guard has always written it.
 *
 * The named keys are alternatives rather than an afterthought: `[A-Za-z0-9/]` alone
 * reads ⇧⌘Space as ⇧⌘S, which is a different and really-bound chord, so a wrong
 * spelling of the vi-mode chord would pass on the strength of Saved commands. The
 * arrows are here for the same reason — ⌥⌘← and ⌘⌥← are one glyph swap apart and only
 * one of them is what `formatChord` prints.
 *
 * The trailing lookahead is the one thing the README's copy did not need. A modifier
 * glyph is also how prose abbreviates a *class* of keys, and a document since deleted
 * wrote "⇧arrows" and "⇧Return" — which without it are read as the chords ⇧A and ⇧R,
 * neither of which anybody wrote. Requiring the character after the key to be neither a
 * letter nor a digit reads those as the words they are. It cannot hide a real chord:
 * the interface never prints one with a letter immediately after it.
 *
 * Not exported, alone among the values here. `chordsPrinted` below is the module's whole
 * answer to *what chords does this document print*, and a caller holding the pattern
 * itself would be free to read a chord out of a document differently from the way both
 * guards read one — which is the second copy this file exists to remove.
 */
const CHORD_IN_PROSE = /[⌃⌥⇧⌘]+(?:Space|Esc|↵|⇥|⌫|⌦|[A-Za-z0-9/←→↑↓])(?![A-Za-z0-9])/gu;

/** A chord a document prints, and where to go and look at it. */
export interface PrintedChord {
  /** The chord exactly as the document spells it, wrong order and all. */
  chord: string;
  /** 1-based, so a failure message is somewhere a reader can go. */
  line: number;
}

/** Every chord a document prints, in the order it prints them, repeats included. */
export function chordsPrinted(markdown: string): PrintedChord[] {
  return markdown.split("\n").flatMap((text, index) =>
    [...text.matchAll(CHORD_IN_PROSE)].map((match) => ({
      chord: match[0]!,
      line: index + 1,
    })),
  );
}

/**
 * Every chord the default keymap produces *and something answers*, as the product prints it.
 *
 * `formatChord` per binding rather than a set built by hand, so a rebound default moves
 * this and the documents are held to where the chord went. No default binding is a
 * two-chord sequence today; if one becomes one, `formatChord` returns its chords
 * space-separated and the sequence is what a document has to print, which is correct —
 * a document naming half a sequence is naming a chord that does not fire.
 *
 * ## Why `where: "none"` is not in here
 *
 * Being in `DEFAULT_BINDINGS` is not the same as doing something. Four defaults reach no
 * handler at all — `search.next`, `search.prev`, `agent.approve` and `agent.mode`, each
 * carrying its own sentence in `ACTION_STATUS` about why — and they are listed so they
 * stay rebindable in Settings and print their reason on the reference sheet rather than
 * vanishing from it. The first version of this function counted them as bound, which
 * made the rule built on it unable to catch the defect its own failure message
 * describes: a document could write "⌘G steps to the next match", the check would pass
 * because ⌘G is a default, and a reader pressing ⌘G would get exactly nothing — which is
 * that message's own words for what it is looking for.
 *
 * `design-doc.test.ts` had the filter from the start and applies it to `docs/DESIGN.md`'s
 * shortcut table. This is the same question asked of every other document, so it is the
 * same answer: a chord is bound when pressing it does something.
 */
export function boundChords(): Set<string> {
  return new Set(
    // An empty default is an action with no chord, so it names no chord to check.
    DEFAULT_BINDINGS.filter(
      (binding) => binding.keys !== "" && ACTION_STATUS[binding.id]?.where !== "none",
    ).map((binding) => formatChord(binding.keys)),
  );
}

/**
 * The key names `formatChord` draws as a glyph, keyed by the glyph.
 *
 * Derived by asking the formatter rather than by writing the inverse of its table out
 * again: `formatChord("enter")` is what says ↵ is Enter here. Rebuilt per call because
 * the answers depend on the stubbed platform, which the caller owns.
 */
function keyNames(): Map<string, string> {
  const named = [
    "escape",
    "enter",
    "arrowup",
    "arrowdown",
    "arrowleft",
    "arrowright",
    "space",
    "tab",
    "backspace",
    "delete",
  ];
  return new Map(named.map((name) => [formatChord(name), name]));
}

/**
 * The same chord, spelled the way the product prints it.
 *
 * The modifiers are recovered as names and handed back to `formatChord`, so what comes
 * out is the interface's answer and not a re-ordering performed here. That makes this
 * one function cover two defects with one comparison: a chord whose modifiers are in the
 * wrong order, and a chord whose key is spelled in a way the interface never draws — a
 * lowercase `⌘e`, say, which `formatChord` uppercases.
 */
export function asTheProductPrints(chord: string): string {
  const modifiers = [
    ["⌃", "ctrl"],
    ["⌥", "alt"],
    ["⇧", "shift"],
    ["⌘", "mod"],
  ] as const;

  let key = chord;
  const parts: string[] = [];
  for (const [glyph, name] of modifiers) {
    if (key.includes(glyph)) {
      parts.push(name);
      key = key.replace(glyph, "");
    }
  }

  return formatChord([...parts, keyNames().get(key) ?? key.toLowerCase()].join("+"));
}
