/**
 * The half of the viewer that is not a document.
 *
 * `MarkdownView` renders a `.md` file as prose. Every other readable file in the open
 * project — a Rust source file, a `Cargo.toml`, a lock file, a log, a `.gitignore` — is
 * drawn here as the characters it holds: one monospaced line per line in the file, with
 * the file's own numbering beside it. A viewer, like the panel it sits in, and never an
 * editor: nothing on this path writes.
 *
 * ## Why the fork lives in this file
 *
 * `isMarkdownPath` is the question "which of the two is this", and it belongs with the
 * arm that catches everything the other one does not. It sat in `MarkdownView` while
 * there was only one arm, and leaving it there once there are two costs a cycle: the
 * file explorer would import the markdown renderer to ask whether a file is *not*
 * markdown, and the panel that draws the plain-text case would import it back. One
 * direction is enough, and this is the end of it that has no dependencies at all.
 *
 * ## Why nothing here is coloured
 *
 * No syntax highlighting, and this is not "not yet". Colouring a file means first
 * deciding which language it is in, and that decision is a guess from its name: a `.h`
 * that is C++, a `.ts` that is mostly a template literal holding SQL, a `.txt` that is a
 * diff. Guessing wrong paints a string as a comment, which is the interface stating
 * something about the file that Tervin never checked — the honesty rule, applied to
 * colour rather than to a capability row. `DESIGN.md` arrives at the same place from the
 * other end and rejects colour as decoration outright.
 *
 * **`CodeEditor` does colour, and the difference is worth stating rather than leaving as
 * an apparent contradiction.** It colours only what a real grammar parsed, chosen from a
 * fixed table with no fallback, and it says on screen which entry it landed on or that it
 * landed on none. The reader can therefore check the claim. This panel draws the files
 * that reach it *without* a grammar in front of them — a file the host will not let
 * Tervin write, so there is no editor over it — and for those the paragraph above is
 * still the whole answer. Neither half guesses; one of them has something to go on and
 * the other does not.
 */

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { t } from "../lib/strings";

/** Files the viewer renders as markdown rather than drawing as their own text. */
const MARKDOWN_SUFFIXES = [".md", ".markdown", ".mdown", ".mkd"];

/**
 * Whether a path is a document the viewer renders rather than prints.
 *
 * A suffix and not a sniff of the content. It decides which of two renderings a reader
 * gets and nothing about whether the file can be read at all — that answer is the host's,
 * arrives after the read, and is a sentence rather than a guess.
 */
export function isMarkdownPath(path: string): boolean {
  const lower = path.toLowerCase();
  return MARKDOWN_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

/**
 * The air between a line number and the line it numbers, in pixels.
 *
 * Eleven, which is the Review surface's `GUTTER_PADDING`, and taken from it deliberately
 * rather than measured again: both panels put a mono number beside mono text, and a
 * reader moving between a diff and the whole file it came out of should not find the
 * text starting at a different distance from the ruler. Review's own comment carries the
 * measurement behind the number — at six the number and the text read as one column of
 * noise before the content begins.
 */
const GUTTER_GAP = 11;

/**
 * How wide a tab is drawn, in characters.
 *
 * Eight, because that is what the terminal an inch to the left does with the same byte:
 * `cat` on this file in a pane renders a tab to the next multiple of eight, and a viewer
 * that chose four would show the same file at a different shape than the shell does.
 * This is a rendering of a character rather than an opinion about indentation style —
 * the byte in the file is unchanged and copies out as a tab.
 */
const TAB_STOP = 8;

/**
 * One file, drawn as its lines.
 *
 * `text` is the whole file: this component is mounted by `MarkdownView` only after
 * `fs_read_text` has answered, so there is no partial state to draw and no refusal to
 * render — both of those are the panel's, one level up, and belong there because they
 * are facts about the read rather than about the file.
 */
export function FileView({ text, at = null }: { text: string; at?: { line: number } | null }) {
  const target = useRef<HTMLDivElement | null>(null);
  // jsdom has no `scrollIntoView`.
  useEffect(() => target.current?.scrollIntoView?.({ block: "center" }), [at]);

  // A file ending in a newline splits with an empty string after its last line. That
  // string is the terminator of the line above rather than a line of its own — `wc -l`
  // counts newlines and every editor numbers what comes before them — so it goes, and
  // its *absence* is reported instead, at the bottom, the way `git diff` reports it.
  const complete = text.endsWith("\n");
  // The breaks the editor counts, so that a line number means the same line in both.
  const lines = text.split(/\r\n?|\n/);
  if (complete) lines.pop();

  // The gutter is as wide as the widest number it will hold, in `ch`: one advance of the
  // digit zero in the face drawing it, which in a monospaced face is every character and,
  // under `.tabular`, every digit for certain. So it can neither clip a number nor leave
  // a gap in front of one — `design/columns.test.ts` exists because the fixed pixel
  // columns elsewhere in this product can do both, and a column that measures itself in
  // the units it is drawn in is outside that class of defect entirely.
  const gutter = `${String(lines.length).length}ch`;

  return (
    <div
      className="tv font-mono select-text"
      data-testid="file-view"
      style={{
        // The user's own monospace size and leading, both of them, which is what
        // Review gives a diff and `BlocksPanel` gives terminal output. Somebody
        // who set the terminal to 16px because 13 is too small to read did not mean it
        // only for the shell — and this is the same kind of content, seen whole.
        //
        // Not `--text-body`, which is what a fenced block inside `MarkdownView`'s prose
        // takes. A fence is sized by the paragraph around it; a file is not inside
        // anything.
        fontSize: "var(--font-mono-size)",
        lineHeight: "var(--font-mono-line-height)",
      }}
    >
      {lines.map((line, i) => (
        <div
          key={i}
          ref={at?.line === i + 1 ? target : undefined}
          aria-current={at?.line === i + 1 ? "location" : undefined}
          // The number sits on the first row of a wrapped line rather than floating in
          // the middle of it, which centring would do.
          className={cn("flex min-w-0 items-baseline", at?.line === i + 1 && "bg-accent")}
        >
          <span
            className="flex-none text-right text-xs text-muted-foreground tabular-nums"
            style={{
              width: gutter,
              paddingRight: GUTTER_GAP,
              // The ruler does not come with the text. Selecting a file in a viewer means
              // wanting the file, and a copy that interleaved line numbers with the code
              // would have to be cleaned up by hand before it could be pasted anywhere.
              // Review deliberately differs: a diff's two numberings are part of
              // what somebody quoting a hunk is quoting.
              userSelect: "none",
            }}
          >
            {i + 1}
          </span>
          <span
            style={{
              flex: "1 1 0",
              minWidth: 0,
              // Wrapped, not scrolled sideways, and the reasoning is Review's
              // `Unified` verbatim: a horizontal scroller inside every long line is
              // invisible on a machine set to overlay scrollbars and ruinous on one set
              // to *Show scroll bars: Always*, where macOS draws a persistent grey bar
              // inside each of them. That shipped once and was reported with a
              // screenshot. One axis, and a long line costs two rows.
              whiteSpace: "pre-wrap",
              // A minified bundle and a base64 blob have no space to break at, and
              // `pre-wrap` alone leaves those overflowing a panel that no longer scrolls
              // sideways. Breaking mid-token is the lesser of the two: every character is
              // on screen either way round.
              overflowWrap: "anywhere",
              tabSize: TAB_STOP,
            }}
          >
            {line}
          </span>
        </div>
      ))}
      {!complete && (
        // The same fact `git diff` prints as `\ No newline at end of file`, and worth the
        // row for the same reason: it is the difference between two files that look
        // identical here, and it is the one thing about the end of a file that a
        // rendering of the file cannot show by drawing it.
        //
        // In git's own words rather than a sentence about them, which is four words
        // shorter and — the reason that decided it — the phrasing a reader has already
        // met on the diff two panels over.
        <div
          className="text-xs text-muted-foreground"
          data-testid="file-view-no-newline"
          style={{ paddingLeft: `calc(${gutter} + ${GUTTER_GAP}px)`, fontStyle: "italic" }}
        >
          {t("viewer.noNewline")}
        </div>
      )}
    </div>
  );
}
