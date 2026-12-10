/**
 * Which rows of a Block are a unified diff's added and removed lines.
 *
 * The design draws a diff line on a tinted ground — its green at 14% for an addition and
 * its red at 14% for a removal (`Tervin.dc.html:485-491`) — and
 * `blockcards.ts` already registers one `backgroundColor` decoration per row, so a row
 * that *is* a diff line can carry that ground without any new mechanism. **A `+` at the
 * start of a line inside a hunk is observed, not invented**, which was the whole of why
 * this half was built while R6 still refused the other one, the per-line clock. R6 was
 * overturned on 2026-09-19 on the same test: the moment this window received a row is
 * observed too, it is simply a different fact from the one the stored Block carries.
 * `blockcards.ts`'s `formatReceived` is where that lands, and it shares this row's ground.
 *
 * **The scan is stateful because a lone `+` is not evidence of anything.** `ls -l` opens
 * every row with `-`, a Markdown list opens with `-`, and a shell script's here-doc can
 * open with either. What makes a row a diff line is the hunk it is inside, so nothing is
 * tinted until a unified hunk header has gone past — `@@ -12,7 +12,9 @@`, which is a
 * shape no ordinary output produces — and the hunk ends at the first row that does not
 * begin with one of the four characters a hunk body may begin with. That is `git diff`'s
 * own grammar rather than a heuristic about it: between two hunks `git` writes
 * `diff --git`, `index`, `---` and `+++`, all of which end the hunk here, and the next
 * `@@` opens the next one.
 *
 * **A wrapped row inherits the row above it and changes nothing.** The terminal breaks a
 * long line across rows and the continuation begins with whatever character happened to
 * land there, which read as the end of the hunk and took the ground off the rest of the
 * diff. `IBufferLine.isWrapped` is xterm's own answer to "is this row the same line", so
 * the continuation carries the kind the line was given and the hunk survives it.
 *
 * **Colour is not read.** `git diff` writes its own SGR and the ground would then be
 * derivable from the cell attributes, but `git diff --no-color`, `diff -u` and a patch
 * catted out of a file write none, and a scan that read colour would draw the ground on
 * some diffs and not others with nothing to say why. The character is what every one of
 * them has.
 */

/** What one row of a Block is, as far as a diff is concerned. */
export type DiffKind = "add" | "del" | null;

/** Where the scan is, carried from one row of a Block to the next. */
export interface DiffScan {
  /** A hunk header has gone past and no row has ended the hunk since. */
  inHunk: boolean;
  /** What the row this state came out of was, which a wrapped row inherits. */
  last: DiffKind;
}

/** The state a Block's first row is read in: outside every hunk, following nothing. */
export const DIFF_SCAN_START: DiffScan = { inHunk: false, last: null };

/**
 * The unified hunk header, and the whole of what arms the scan.
 *
 * Both ranges are required and the counts are optional, which is the format `diff -u`,
 * `git diff` and every patch in between emit. The trailing section heading `git` adds
 * after the second `@@` is not matched, because it is free text.
 */
const HUNK = /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/;

/**
 * Read one row and answer the scan's state after it.
 *
 * `text` is the row as the buffer holds it with its right-hand padding removed, which is
 * what `IBufferLine.translateToString(true)` returns. The leading characters are never
 * trimmed: the first one is the whole signal.
 */
export function scanDiffRow(state: DiffScan, text: string, wrapped: boolean): DiffScan {
  // A continuation of the row above is not a line of its own, so it neither opens nor
  // closes a hunk and it keeps whatever the line it belongs to was given.
  if (wrapped) return { inHunk: state.inHunk, last: state.last };
  if (HUNK.test(text)) return { inHunk: true, last: null };
  if (!state.inHunk) return { inHunk: false, last: null };

  switch (text.charAt(0)) {
    case "+":
      return { inHunk: true, last: "add" };
    case "-":
      return { inHunk: true, last: "del" };
    // A context line, and the blank one a terminal hands back as an empty string after
    // its padding is trimmed: `git` writes a single space and nothing follows it.
    case " ":
    case "":
      return { inHunk: true, last: null };
    // `\ No newline at end of file`, which is inside the hunk and is neither side of it.
    case "\\":
      return { inHunk: true, last: null };
    default:
      // Anything else is the first row after the hunk: `diff --git`, `index`, a commit
      // line under `git log -p`, or a prompt. The hunk is over and its ground stops here.
      return { inHunk: false, last: null };
  }
}
