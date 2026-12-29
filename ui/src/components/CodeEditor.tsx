/**
 * The editor the file panel types into: CodeMirror 6, wearing Tervin's own tokens.
 *
 * This replaced a `<textarea>`. A textarea is an honest box of characters and it is not
 * an editor: no line numbers to talk about a file by, no undo that survives a click
 * elsewhere, no find, no way to see that a brace closed. The panel opens source files
 * out of the project the user is working in, so what it owes them is the thing they
 * would otherwise leave the window for.
 *
 * ## Why colour is allowed here and refused two files over
 *
 * `FileView` prints an unparsed file and says, at length, that it will not colour one —
 * because colouring means deciding which language a file is in, that decision is a guess
 * from its name, and a wrong guess paints a string as a comment, which is the interface
 * stating something about the file that Tervin never checked.
 *
 * That argument is intact and this is not a hole in it. Two things are different here.
 *
 * **The mode is a table, not a sniff.** {@link modeFor} maps a suffix — or, for four
 * files that have no useful suffix, a whole name — to exactly one grammar. There is no
 * heuristic, no content sniffing and no "probably". A name that is not in the table gets
 * **no mode at all**, and the panel says so in words rather than drawing an
 * uncoloured file that looks like a coloured one that happened to be plain.
 *
 * **What draws the colour is a parser, not a pattern.** Every mode below is a real
 * grammar for that language — Lezer for six of them, a CodeMirror stream mode for the
 * other two — so what is coloured is what the grammar parsed. A `//` inside a Rust
 * string stays a string, which is the case a regex highlighter gets wrong and the case
 * `FileView`'s paragraph is about.
 *
 * So the honest statement, and the one the footer makes, is narrower than "syntax
 * highlighting": *this file is being parsed as Rust because it is named `.rs`, and the
 * colour is that parse*. Where Tervin cannot say that sentence it does not colour.
 *
 * ## Six colours, and they are the chrome's own
 *
 * No syntax theme ships here. The palette is six of Paper Chrome's existing tokens —
 * comment, keyword, string, literal, punctuation, invalid — and nothing else, so the
 * editor is legible under every chrome without this component ever asking which one is
 * on, and a reader who has learnt that amber is a value and red is wrong elsewhere in
 * Tervin has already learnt it here. A seventh role would be a colour that means one
 * thing inside this box and nothing outside it, which is the "colour as decoration"
 * `DESIGN.md` rejects. Everything the six do not name is drawn in the body ink.
 *
 * ## The keyboard is shared, and this end of it is the smaller end
 *
 * `App.tsx` listens on `window` in the **capture** phase, which is before anything in
 * this subtree sees a key. So an editor here cannot swallow ⌘K however it is
 * configured — that direction of the problem is closed by construction — and the real
 * risk runs the other way: the app claims a chord this editor needs and the editor's
 * binding never fires, silently.
 *
 * The rule is therefore **the editor takes only chords the app does not claim while the
 * panel is open**, which is `global` plus `overlay`, because `keyContextFor` answers
 * `overlay` for every keystroke aimed at this panel and `resolveBinding` falls back from
 * any context to `global`. {@link editorChords} reports what this file actually installs,
 * read back off the extension rather than written out by hand, and
 * `editor.dom.test.tsx` fails if any of it collides. Three consequences are worth
 * stating rather than discovering:
 *
 * - **⌘F is the terminal's find and stays the terminal's.** Find and replace here is
 *   ⌥⌘F and a control in the panel's own row, because a chord with no way to it but a
 *   chord is a feature nobody finds. ⌘G and ⇧⌘G are the terminal's too, so the search
 *   panel's own Enter and ⇧Enter step through matches instead.
 * - **⌘D, ⌘[, ⌘] and ⌘/ are the app's** — split, focus, and the key sheet. So this
 *   installs no select-next-occurrence and no bracket-hop; Tab and ⇧Tab indent instead.
 * - **Escape closes the panel rather than the search box**, because `overlay.close` is
 *   the one binding scoped to `overlay` and it is the way out of every overlay in the
 *   product. That is a rough edge and it is a safe one: the edit is in `DRAFTS` and
 *   comes back with the file, so the worst Escape costs is a reopen.
 *
 * Everything with no modifier — typing, Enter, Tab, the arrows, Home and End — is free
 * here by design rather than by luck: `reservedByTerminal` refuses a bare printable
 * chord in the `overlay` scope precisely so that a box with a list under it can be typed
 * into, and Escape is the single exception.
 *
 * ## What it costs, measured, and why it is not split out
 *
 * The editor and its eight grammars are in the main chunk. Measured across the commit
 * that added them: the entry went from 1,526.42 kB (409.34 kB gzipped) to 2,140.32 kB
 * (625.37 kB gzipped) — **+613.90 kB, or +216.03 kB over a wire it is never sent over**.
 * Most of it is the Lezer parsers, which are tables. Those two figures are that commit's
 * and not a running total; the entry has grown since for reasons that have nothing to do
 * with this file.
 *
 * `React.lazy` would move all of it behind the first press of Open, and it is six lines.
 * It is deliberately not done here, and the reason is that the number above is the wrong
 * number to decide on. What a lazy boundary would buy is *launch time*, and nobody has
 * measured launch time before or after. This is a Tauri app: the entry is read off the
 * local filesystem through wry's scheme handler rather than fetched, so the bytes are not
 * a download, and what they cost is V8 parse and compile on a file that is already in the
 * page cache. Splitting on a byte count while the thing being traded is milliseconds
 * would be the same mistake as sizing a cap by how a number looks.
 *
 * It also has a cost of its own: a `Suspense` boundary needs something to draw while the
 * chunk arrives, and the honest sentence for it is a new one about a state the panel
 * does not otherwise have. So the split is worth making when somebody has a launch
 * measurement to make it against, and this paragraph is here so that whoever has one
 * knows what it was before.
 *
 * ## What this component does not do
 *
 * Vim keys are `vimkeys.ts`'s: off by default, and loaded only when they are on.
 *
 * No autocompletion, no formatting, no multiple cursors, and no checking of its own. What is
 * wrong with a line, what a name is and where it is defined come from a language server the
 * person turned on, through `LanguageServer.tsx`, and are drawn as that server's words.
 */

import { useEffect, useRef } from "react";
import { Annotation, Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  type KeyBinding,
} from "@codemirror/view";
import {
  history,
  historyKeymap,
  indentLess,
  indentMore,
  standardKeymap,
} from "@codemirror/commands";
import {
  HighlightStyle,
  StreamLanguage,
  bracketMatching,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { tags } from "@lezer/highlight";
import { rust } from "@codemirror/lang-rust";
import { javascript } from "@codemirror/lang-javascript";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { saveWith, vimKeys } from "./vimkeys";

/** One language this editor can parse, and what it is called on screen. */
export interface EditorMode {
  /** Stable, lowercase, and used by tests and by the label. */
  id: string;
  /** The language's own name. Not translated: `Rust` is `Rust` in every locale. */
  name: string;
  extension: () => Extension;
}

/**
 * Every mode, by the suffix that selects it.
 *
 * **The order of this table is the order of the repository it was written for.** Rust,
 * TypeScript and TSX first because ten crates and one React app are what somebody opens
 * this panel over; then the four kinds of file that sit beside source and are edited as
 * often as source is — a stylesheet, a `package.json`, a `Cargo.toml`, a `README.md` —
 * then the shell, because `.tervin/` workflows and the hooks in `shell-integration` are
 * written in it.
 *
 * Nothing here is a family. `.ts` is TypeScript and `.tsx` is TypeScript with JSX,
 * written as two entries with two grammars, because one entry covering both would parse
 * a generic parameter in a `.ts` file as an unclosed tag.
 */
const BY_SUFFIX: [string[], EditorMode][] = [
  [[".rs"], { id: "rust", name: "Rust", extension: () => rust() }],
  [
    [".ts", ".mts", ".cts"],
    { id: "typescript", name: "TypeScript", extension: () => javascript({ typescript: true }) },
  ],
  [
    [".tsx"],
    {
      id: "tsx",
      name: "TSX",
      extension: () => javascript({ typescript: true, jsx: true }),
    },
  ],
  [
    [".js", ".mjs", ".cjs"],
    { id: "javascript", name: "JavaScript", extension: () => javascript() },
  ],
  [[".jsx"], { id: "jsx", name: "JSX", extension: () => javascript({ jsx: true }) }],
  [[".css"], { id: "css", name: "CSS", extension: () => css() }],
  [[".json"], { id: "json", name: "JSON", extension: () => json() }],
  [
    [".toml"],
    { id: "toml", name: "TOML", extension: () => StreamLanguage.define(toml) },
  ],
  [
    [".md", ".markdown", ".mdown", ".mkd"],
    { id: "markdown", name: "Markdown", extension: () => markdown() },
  ],
  [
    // Not `.fish`. The stream mode below is a POSIX/bash grammar, and fish is a
    // different language with a different quoting rule and no `$((…))` — colouring a
    // fish script with it would be the wrong-guess case this file's header refuses.
    // A fish file gets no mode and says so, which is the honest answer until somebody
    // adds a fish grammar.
    [".sh", ".bash", ".zsh"],
    { id: "shell", name: "Shell", extension: () => StreamLanguage.define(shell) },
  ],
];

/**
 * Files with no useful suffix, by their whole name.
 *
 * Four, and each is here because it is a file this repository actually holds and a
 * reader would otherwise be told it has no mode while looking at obvious TOML or an
 * obvious shell script. A dotfile's leading dot is part of the name, so these are
 * matched as names rather than as suffixes.
 */
const BY_NAME: [string[], string][] = [
  // Cargo's lock file is TOML, written by Cargo and read by people during a merge.
  [["Cargo.lock"], "toml"],
  [[".zshrc", ".bashrc", ".bash_profile", ".profile"], "shell"],
];

/**
 * Which grammar parses this file, or `null` when nothing here does.
 *
 * `null` is an answer and the panel prints it as one. Falling back to "some language" —
 * JavaScript, or a generic C-like mode — is the failure this returns `null` instead of:
 * a `.h` coloured as C++ and a `.txt` coloured as a diff both look like Tervin knows
 * what it is reading.
 *
 * Case-insensitive on the suffix, because `README.MD` and `Makefile.TOML` are the same
 * files as their lowercase spellings on the case-insensitive filesystem macOS ships
 * with. The whole-name table is case-sensitive: `Cargo.lock` is a name Cargo writes, not
 * a pattern.
 */
export function modeFor(path: string): EditorMode | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  for (const [names, id] of BY_NAME) {
    if (!names.includes(name)) continue;
    const mode = BY_SUFFIX.find(([, m]) => m.id === id)?.[1];
    if (mode) return mode;
  }
  const lower = name.toLowerCase();
  for (const [suffixes, mode] of BY_SUFFIX) {
    if (suffixes.some((suffix) => lower.endsWith(suffix))) return mode;
  }
  return null;
}

/**
 * The six roles, each a theme token.
 *
 * Read the tags rather than the colours to see the shape: a comment is quieter than the
 * code, a keyword carries the primary the rest of the product uses for *this is the
 * structure*, a string is the one thing in a line drawn in `success`, a number and a
 * literal take the plain ink, and `invalid` is the one place a parser says something is
 * wrong, which is destructive here for the same reason it is in a Block.
 *
 * `tags.invalid` is the only entry that is a claim rather than a rendering, and it is
 * the grammar's claim: a Lezer parser marks a node it could not fit, and colouring it
 * is reporting that, not diagnosing the file. Nothing here runs a compiler.
 */
const HIGHLIGHT = HighlightStyle.define([
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment],
    color: "var(--muted-foreground)",
  },
  {
    tag: [
      tags.keyword,
      tags.controlKeyword,
      tags.definitionKeyword,
      tags.moduleKeyword,
      tags.operatorKeyword,
      tags.modifier,
      tags.self,
    ],
    color: "var(--primary)",
  },
  {
    tag: [tags.string, tags.special(tags.string), tags.character, tags.regexp, tags.escape],
    color: "var(--success)",
  },
  {
    tag: [tags.number, tags.integer, tags.float, tags.bool, tags.null, tags.unit, tags.atom],
    color: "var(--foreground)",
  },
  {
    tag: [tags.punctuation, tags.separator, tags.bracket, tags.operator, tags.derefOperator],
    color: "var(--muted-foreground)",
  },
  { tag: tags.invalid, color: "var(--destructive)" },
]);

/**
 * The editor's own surface, in theme tokens and in nothing else.
 *
 * Every colour here is a `var()` of the new theme, so one object is correct under the
 * light and the dark chrome without this file knowing either exists. CodeMirror's own
 * themes are the opposite arrangement: a fixed palette per theme, chosen at configuration
 * time, which would have needed a compartment and a subscription to the chrome and would
 * still have looked like somebody else's editor embedded in Tervin.
 *
 * The selection is deliberately **not** drawn here and `drawSelection` is not installed,
 * so the browser paints it exactly as it paints a selection anywhere else in the chrome.
 * A selection colour of this component's own would be a seventh role.
 */
const THEME = EditorView.theme({
  "&": {
    color: "var(--foreground)",
    backgroundColor: "var(--background)",
    border: "1px solid var(--border)",
    borderRadius: "var(--radius-md)",
    // The editor fills whatever the caller gave it and scrolls inside itself. Without a
    // height CodeMirror grows with the document, which would put a five-thousand-line
    // file's scrollbar on the panel and lose the header with it.
    height: "100%",
    // The user's own monospace size, which is `FileView`'s reasoning and `BlocksPanel`'s:
    // somebody who set the terminal to 16px because 13 is too small to read did not mean
    // it only for the shell, and this is the same content seen whole.
    fontSize: "var(--font-mono-size)",
  },
  // The focus ring is deliberately absent from this object. It is `.cm-editor.cm-focused`
  // in `legacy.css`, outside the layers, because CodeMirror injects an unlayered sheet of
  // its own that a layered rule would lose to, and a component may not answer the focus
  // question for itself: `no_component_answers_the_focus_question_for_itself` is what
  // enforces that, and it caught this file writing one.
  ".cm-scroller": {
    fontFamily: "var(--font-mono)",
    lineHeight: "var(--font-mono-line-height)",
  },
  ".cm-content": {
    caretColor: "var(--primary)",
    padding: "8px 0",
  },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--primary)" },
  ".cm-gutters": {
    backgroundColor: "var(--background)",
    color: "var(--muted-foreground)",
    border: "none",
    borderRight: "1px solid var(--border)",
  },
  // The gutter's own padding, and it is `FileView`'s `GUTTER_GAP` in pixels: the same 11px
  // it puts between a number and the line it numbers, so a reader moving between the two
  // renderings of one file does not find the text starting at a different distance from
  // the ruler.
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 11px 0 12px" },
  ".cm-activeLine": { backgroundColor: "var(--accent)" },
  ".cm-activeLineGutter": {
    backgroundColor: "var(--accent)",
    color: "var(--foreground)",
  },
  // A matched pair is marked by weight and by the primary rather than by a box: a filled
  // rectangle behind a brace is a second highlight competing with the selection.
  ".cm-matchingBracket": { color: "var(--primary)", fontWeight: "600" },
  ".cm-nonmatchingBracket": { color: "var(--destructive)", fontWeight: "600" },
  ".cm-specialChar": { color: "var(--destructive)" },
  // The find panel. CodeMirror ships it with its own inputs and buttons, and left alone
  // they are the browser's defaults sitting inside Tervin's chrome.
  ".cm-panels": {
    backgroundColor: "var(--card)",
    color: "var(--foreground)",
    borderBottom: "1px solid var(--border)",
  },
  ".cm-panel.cm-search": { padding: "6px 8px" },
  ".cm-panel.cm-search input, .cm-panel.cm-search button": {
    fontFamily: "var(--font-sans)",
    fontSize: "14px",
    color: "var(--foreground)",
    backgroundColor: "var(--background)",
    border: "1px solid var(--border)",
    borderRadius: "var(--radius-md)",
    padding: "2px 6px",
  },
  ".cm-panel.cm-search label": {
    fontFamily: "var(--font-sans)",
    fontSize: "12px",
    color: "var(--muted-foreground)",
  },
  // Every match is a fill; the one the cursor is on is the primary in the *ink* and not in
  // the fill, the same choice the matching bracket above makes: a run of found text is not
  // a control the accent may fill.
  ".cm-searchMatch": { backgroundColor: "var(--accent)" },
  ".cm-searchMatch.cm-searchMatch-selected": {
    color: "var(--primary)",
    fontWeight: "600",
  },
});

/**
 * CodeMirror key names this editor refuses, because `keymap.ts` claims them.
 *
 * Written as CodeMirror spells them so the filter below is a set lookup rather than a
 * translation, and checked against the app's real bindings by `editor.dom.test.tsx` —
 * which reads `DEFAULT_BINDINGS` rather than this list, so a chord added to the app
 * later turns that test red here instead of quietly losing an editor binding.
 *
 * Each name is one the standard, history or search keymaps below would otherwise
 * install: ⌘F ⌘G ⇧⌘G are the terminal's find, ⌘D splits a pane, ⌘[ and ⌘] move focus
 * between panes, ⇧⌘L opens Describe a command, and Escape closes the panel.
 *
 * ⇧⌘U was on this list until the character picker went. Nothing in `keymap.ts` claims
 * that chord now, so the editor keeps CodeMirror's own binding for it, `redoSelection`.
 */
const CLAIMED_BY_THE_APP = new Set([
  "Mod-f",
  "Mod-g",
  "Mod-Shift-g",
  "Mod-Shift-l",
  "Mod-d",
  "Mod-[",
  "Mod-]",
  "Mod-/",
  "Escape",
]);

/**
 * The keymap, assembled by subtraction.
 *
 * Three of CodeMirror's own keymaps, minus everything the app claims. Subtraction rather
 * than an authored list because the authored list is the thing that goes stale: it would
 * have to be re-derived every time CodeMirror adds a binding, and the failure would be a
 * key that does nothing rather than an error.
 *
 * The four additions after the filter are the ones the subtraction leaves missing:
 *
 * - **Tab and ⇧Tab indent.** CodeMirror deliberately ships no Tab binding, because
 *   trapping Tab takes away the way a keyboard user leaves a text box. It is bound here
 *   anyway, because an editor that cannot indent a block is not one — and the way out
 *   is still there and is documented in the panel: Escape closes it, and the edit is
 *   kept.
 * - **⌥⌘F opens find and replace**, because ⌘F belongs to the terminal. The panel
 *   also carries a control that runs the same command, so this is not the only route.
 */
const EDITOR_KEYMAP: KeyBinding[] = [
  ...[...standardKeymap, ...historyKeymap, ...searchKeymap].filter(
    (binding) =>
      !CLAIMED_BY_THE_APP.has(binding.key ?? "") && !CLAIMED_BY_THE_APP.has(binding.mac ?? ""),
  ),
  { key: "Tab", run: indentMore, shift: indentLess },
  { key: "Mod-Alt-f", run: openSearchPanel },
];

/**
 * Every chord this editor installs, in the app's own notation.
 *
 * Read off {@link EDITOR_KEYMAP} rather than written out, so it is a report on the
 * running configuration and not a second list that can disagree with it. `mac` wins over
 * `key` where a binding names both, because macOS is the platform this is exercised on
 * and `matchesChord` maps `mod` to Command there.
 *
 * A binding CodeMirror expresses in a form this cannot translate — there is none today —
 * would come back as `null` and be dropped rather than guessed at, so the test reads
 * fewer chords than exist rather than the wrong ones.
 */
export function editorChords(): string[] {
  const out = new Set<string>();
  for (const binding of EDITOR_KEYMAP) {
    const spelled = binding.mac ?? binding.key;
    const chord = spelled ? tervinChord(spelled) : null;
    if (chord) out.add(chord);
    // `shift:` on a binding is a second chord — `{ key: "Tab", shift: indentLess }` is
    // Tab and ⇧Tab — and leaving it out would report a keymap smaller than the one that
    // is installed, which is the direction a keyboard test must not be wrong in.
    if (chord && binding.shift) out.add(`shift+${chord}`);
  }
  return [...out].sort();
}

/**
 * One CodeMirror key name as `keymap.ts` writes chords.
 *
 * `Mod-Shift-z` → `mod+shift+z`, `Alt-ArrowUp` → `alt+up`, `Enter` → `enter`. Returns
 * null for anything with no chord spelling, which `parseChord` would refuse anyway.
 */
function tervinChord(spelled: string): string | null {
  const parts = spelled.split("-");
  const key = parts.pop();
  if (!key) return null;
  const modifiers = parts.map((p) => (p === "Cmd" || p === "Meta" ? "mod" : p.toLowerCase()));
  // CodeMirror names the arrows `ArrowUp`; `parseChord` normalises `up` to `arrowup` and
  // accepts either, and the short form is what `DEFAULT_BINDINGS` is written in.
  const named = key.toLowerCase().replace(/^arrow/, "");
  if (named.length === 0) return null;
  return [...modifiers, named].join("+");
}

/**
 * The number of spaces Tab adds, taken from the file rather than from a preference.
 *
 * A fixed indent unit is a guess with a 50% hit rate in this repository alone: Rust is
 * four and TypeScript is two, and a Tab that inserted the wrong one would leave a line
 * that does not match the ones above it in a file the user is about to commit. So the
 * unit is read out of the file itself.
 *
 * **The narrowest indented line, not the first one.** The first is whatever the file
 * happens to open with, which is as likely to be a line three levels deep inside a
 * `match` as it is to be one level; the narrowest is one level by construction, in any
 * file that has a line at one level at all. It costs a pass over a file this module
 * already caps, once, when the file is opened.
 *
 * **A line whose first character is `*` is skipped**, because it is the continuation of
 * a block comment and its single leading space aligns the asterisks rather than
 * indenting anything. That is not a heuristic about comments in general — it is the one
 * shape in which a line's leading whitespace is a fact about the line above it. Without
 * it every file in this repository with a `/** … *\/` header reports an indent of one
 * space, which is what it reported before this paragraph existed.
 *
 * **Tabs win over spaces where both appear.** A file with any tab-indented line is a
 * tab-indented file with some lines that got it wrong, and adding spaces to it makes the
 * mixture worse.
 *
 * Two spaces when the file has no indented line at all, and that fallback is the only
 * guess left. It is the CodeMirror default and it applies to an empty file, a flat
 * config, and a one-line script — the files where the first indent is about to be made
 * by the person typing and is theirs to set.
 */
export function indentFromText(text: string): string {
  let narrowest: string | null = null;
  for (const line of text.split("\n")) {
    const match = /^([ \t]+)([^\s*])/.exec(line);
    if (!match) continue;
    const lead = match[1]!;
    if (lead.includes("\t")) return "\t";
    if (narrowest === null || lead.length < narrowest.length) narrowest = lead;
  }
  return narrowest ?? "  ";
}

/**
 * How wide a tab is drawn.
 *
 * Eight, which is `FileView`'s `TAB_STOP` and what the terminal an inch to the left does
 * with the same byte. The same file must not change shape depending on which of the
 * three things showing it is showing it.
 */
const TAB_STOP = 8;

/**
 * Marks a change this component made rather than one the reader typed.
 *
 * The update listener cannot tell them apart otherwise, and the difference matters twice:
 * `onChange` writes a draft, so a programmatic replace would file the disk's version as
 * the reader's unsaved edit; and the panel treats any keystroke as the reader acting on
 * what is in front of them, so it would take its own "this file was reloaded" line down
 * in the same frame it put it up. That second one is not hypothetical — it is what
 * `filewatch.dom.test.tsx` caught.
 */
const APPLIED_BY_THE_PANEL = Annotation.define<boolean>();

/** Where Vim's keys go: ahead of every other keymap, and empty while the switch is off. */
const VIM = new Compartment();

export interface CodeEditorProps {
  /** Decides the mode, and identifies the buffer: a new path is a new editor. */
  path: string;
  /**
   * What the editor holds. Owned by the panel, which keeps it in `DRAFTS`, so a
   * remount — closing the panel, following a link and coming back — restores the edit
   * rather than the file.
   */
  text: string;
  /** The accessible name of the box, which is the file's name and its state. */
  label: string;
  /** The line to go to, counted from one. A new object goes there again. */
  at?: { line: number } | null;
  onChange: (next: string) => void;
  /** Vim keys, from Settings. */
  vim: boolean;
  /** The panel's Save, for Vim's `:w`. */
  onSave: () => void;
  /** Vim keys are on in Settings and could not be loaded, so this editor has none. */
  onVimMissing: () => void;
  /** What a language server draws here, read once when the editor is made. */
  extension?: Extension;
  /** The editor while it exists, and null once it does not. */
  onView?: (view: EditorView | null) => void;
}

/**
 * One file, editable.
 *
 * The view is created once per path and lives in a ref, outside React, for the reason
 * the scrollback does: it holds a document, a selection, an undo history and a parse
 * tree, and re-creating it on a render would throw all four away. What React drives is
 * the `text` prop, and only when it disagrees with the document — which happens on a
 * discard and on a reload, and must not happen on a keystroke, because dispatching the
 * text the editor just produced back into it would move the cursor to the end of the
 * file on every character typed.
 */
export function CodeEditor({
  path,
  text,
  label,
  at = null,
  onChange,
  vim,
  onSave,
  onVimMissing,
  extension = [],
  onView,
}: CodeEditorProps) {
  const host = useRef<HTMLDivElement | null>(null);
  const view = useRef<EditorView | null>(null);
  // The callback the update listener reaches, refreshed on every render. Without it the
  // listener would close over the first `onChange` this component was given and go on
  // calling it after the panel had moved to another file.
  const notify = useRef(onChange);
  notify.current = onChange;
  const save = useRef(onSave);
  save.current = onSave;
  const vimMissing = useRef(onVimMissing);
  vimMissing.current = onVimMissing;
  // What the panel last handed down, so the effect below can tell an edit that came out
  // of this editor from one that came from somewhere else.
  const mirrored = useRef(text);

  useEffect(() => {
    const parent = host.current;
    if (!parent) return;
    const mode = modeFor(path);
    const state = EditorState.create({
      doc: text,
      extensions: [
        VIM.of([]),
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        // A byte a font has no glyph for is drawn as a marker rather than as nothing.
        // The host guarantees the file is UTF-8, which is not the same as guaranteeing
        // it holds no control characters, and a zero-width or bidirectional character
        // that is invisible in the editor and present in the file is exactly the edit
        // somebody cannot see they made.
        highlightSpecialChars(),
        history(),
        bracketMatching(),
        search({ top: true }),
        syntaxHighlighting(HIGHLIGHT),
        EditorState.tabSize.of(TAB_STOP),
        indentUnit.of(indentFromText(text)),
        // Wrapped, not scrolled sideways, and the argument is `FileView`'s: the panel is
        // 860px at its widest, which is narrower than a code window, and a horizontal
        // scroller hides the ends of the lines this repository's comments are made of.
        // It also keeps the two renderings of one file the same shape — a line that
        // wraps in Edit wraps in the read-only view.
        EditorView.lineWrapping,
        THEME,
        keymap.of(EDITOR_KEYMAP),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          // A replacement this component dispatched is not the reader typing, and
          // reporting it as such is how a reload becomes an unsaved edit.
          if (update.transactions.some((tr) => tr.annotation(APPLIED_BY_THE_PANEL))) return;
          const next = update.state.doc.toString();
          mirrored.current = next;
          notify.current(next);
        }),
        EditorView.contentAttributes.of({
          // The panel is the thing that says which language this is; a `spellcheck` on a
          // box of source underlines every identifier in it.
          spellcheck: "false",
        }),
        ...(mode ? [mode.extension()] : []),
        extension,
      ],
    });
    const created = new EditorView({ state, parent });
    view.current = created;
    saveWith(created, () => save.current());
    mirrored.current = text;
    onView?.(created);
    return () => {
      onView?.(null);
      created.destroy();
      view.current = null;
    };
    // `text` and `label` are read at creation and then owned by the effects below, so
    // they are deliberately not dependencies: a new editor per keystroke would lose the
    // undo history and the cursor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  // Turned on and off in place, so the switch costs neither the cursor nor the undo history.
  useEffect(() => {
    const current = view.current;
    if (!current || !vim) return;
    let wanted = true;
    void vimKeys().then((keys) => {
      if (!wanted) return;
      if (keys === null) vimMissing.current();
      else current.dispatch({ effects: VIM.reconfigure(keys) });
    });
    return () => {
      wanted = false;
      // An editor on its way out is destroyed whole; this is for the switch.
      if (view.current === current) current.dispatch({ effects: VIM.reconfigure([]) });
    };
  }, [vim, path]);

  /**
   * An outside edit replaces the document, and the reader stays where they were.
   *
   * Two things do this: *Discard the edit*, and a reload after an agent rewrote the file
   * underneath. The second is the one that decides the behaviour — somebody reading line
   * 900 of a file an agent has just touched should be looking at line 900 afterwards, not
   * at the top and not at the end.
   *
   * **The line number is kept, not the character offset.** They are the same thing only
   * when nothing above the cursor changed, and the case this is for is exactly the case
   * where something did: ten lines inserted at the top move every offset by a few hundred
   * characters and leave the line numbering intact from the reader's point of view.
   * Clamped, because the file may have got shorter.
   *
   * The scroll position is put back by hand afterwards. A dispatch that replaces the whole
   * document re-measures the viewport, and CodeMirror has no reason to preserve a scroll
   * offset across a change that touched every line.
   *
   * Guarded on the mirror rather than on the document, so a keystroke that has already
   * been reported up and handed back down is not dispatched a second time — that would
   * move the cursor on every character typed.
   */
  useEffect(() => {
    const current = view.current;
    if (!current || text === mirrored.current) return;
    mirrored.current = text;

    const was = current.state.doc.lineAt(current.state.selection.main.head);
    const column = current.state.selection.main.head - was.from;
    const top = current.scrollDOM.scrollTop;

    const next = EditorState.create({ doc: text });
    const line = next.doc.line(Math.min(was.number, next.doc.lines));
    const at = Math.min(line.from + column, line.to);

    current.dispatch({
      changes: { from: 0, to: current.state.doc.length, insert: text },
      selection: { anchor: at },
      annotations: APPLIED_BY_THE_PANEL.of(true),
    });
    current.scrollDOM.scrollTop = top;
  }, [text]);

  // After the effect that makes the editor, so a file opened at a line has one to move. The
  // cursor goes there too, which is what marks the line; clamped, because the file may be
  // shorter than when it was searched.
  useEffect(() => {
    const current = view.current;
    if (!current || !at) return;
    const { from } = current.state.doc.line(Math.min(at.line, current.state.doc.lines));
    current.dispatch({ selection: { anchor: from }, effects: EditorView.scrollIntoView(from, { y: "center" }) });
  }, [at, path]);

  // The accessible name, set on the element rather than through the facet it was
  // configured with. A facet is fixed for the life of a configuration and would need a
  // compartment and a reconfiguring transaction to change — a whole mechanism for a
  // string that changes when the word "edited" joins the file's name. `contentDOM` is
  // CodeMirror's own handle on the editable element and is stable across transactions.
  useEffect(() => {
    view.current?.contentDOM.setAttribute("aria-label", label);
  }, [label, path]);

  return (
    <div
      ref={host}
      data-testid="file-editor"
      // Which file this editor is holding, and what it is parsing it as. Both are facts
      // on the element rather than only sentences beside it, so a test asks the editor
      // instead of reading the panel's prose — and `data-path` in particular is what lets
      // one distinguish this editor from the one that was here a moment ago, which is
      // otherwise indistinguishable and is the difference between a test that waits for
      // the right thing and one that passes on the previous file. `none` is an answer,
      // and it is the one the panel prints in words.
      data-path={path}
      data-mode={modeFor(path)?.id ?? "none"}
      style={{ height: "100%" }}
    />
  );
}

/**
 * Open find and replace in the editor mounted under `container`.
 *
 * Exported so the panel's own control runs the same command the chord does, rather than
 * a second implementation of finding. `EditorView.findFromDOM` is CodeMirror's own way
 * back from an element to its view, which is what keeps the panel from having to hold a
 * ref into this component's internals.
 *
 * Returns whether it found an editor to open it in. False is not an error — the panel
 * draws no editor over a file it cannot write — and the caller decides what to say.
 */
export function openFind(container: HTMLElement | null): boolean {
  if (!container) return false;
  const found = EditorView.findFromDOM(container);
  if (!found) return false;
  openSearchPanel(found);
  return true;
}
