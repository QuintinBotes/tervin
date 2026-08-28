/**
 * Two versions of one file, lined up so a person can see what is different.
 *
 * This exists for exactly one situation and is shaped by it: a file is open with an
 * unsaved edit in it, something outside Tervin rewrote the same file, and the reader has
 * to decide which version survives. Nothing here merges, nothing here chooses, and
 * nothing here is offered as a resolution — the whole output is *what the two are*, so
 * that the choice is made by somebody who can see both.
 *
 * ## Why the comparison is not git's
 *
 * `git-service` produces every other diff in this product, and it is the right tool for
 * every other one: those compare committed objects, or the index against the working
 * tree, and git is the thing that knows what those are. Neither side here is in git. One
 * is a buffer that has never been written and the other is whatever is on disk this
 * second, so there is no object to name and no index entry to compare against — and
 * writing the buffer to a temporary file to hand git something to read would be putting
 * an unsaved edit on disk in order to describe it, which is the one thing the panel has
 * so far been careful not to do.
 *
 * ## Lines, and why not characters
 *
 * A line is the unit the reader is going to act in. A character-level diff finds smaller
 * differences and describes them worse: "the 4,102nd character changed" is not a place
 * anybody can look at, and a word-level highlight inside a line is a second layer of
 * colour on a surface that already carries syntax. Line granularity also makes the
 * output cheap enough to bound, which the next paragraph is about.
 *
 * ## What it refuses, and why refusing is the honest arm
 *
 * The alignment is a longest-common-subsequence table, which is `O(n × m)` in the number
 * of lines on each side. Two files that share nothing and are large would allocate a
 * table nobody asked for, so {@link CELLS} bounds it and {@link diffLines} comes back
 * with a refusal instead — the reader still gets both versions side by side, unaligned,
 * and a sentence saying the alignment was not computed. A diff that silently gave up and
 * reported "no changes" for a file that changed everywhere would be the quietly-wrong
 * answer this codebase spends its comments avoiding.
 *
 * The common prefix and suffix are removed before the table is built, which is not an
 * optimisation for its own sake: the case this module exists for is *somebody edited one
 * part of a file*, so the shared head and tail are usually almost the whole file and the
 * table is then tiny. It is exact rather than heuristic — an identical leading line is
 * an identical leading line in any alignment.
 */

/**
 * The largest LCS table this will build, in cells.
 *
 * Four million, which is two thousand differing lines against two thousand. The table is
 * an `Int32Array`, so that is 16 MB held for the moment it takes to walk it — allocated
 * only when somebody presses Compare, on a machine that is already holding the two files
 * this is about, and released immediately after.
 *
 * The number bounds work rather than file size, and the difference is the point: the
 * prefix and suffix trim above means a ten-thousand-line file with one paragraph rewritten
 * builds a table of a few dozen cells. What reaches this bound is two files that differ
 * over thousands of lines, which is not an edit anybody is going to resolve by reading a
 * diff — so the refusal costs the reader nothing they would have used.
 */
export const CELLS = 4_000_000;

/** One row of the comparison: a line from each side, or a line from one of them. */
export interface DiffRow {
  /** The reader's own version of this line, or null where they have none. */
  mine: string | null;
  /** The version on disk, or null where it has none. */
  theirs: string | null;
  /** Line numbers, 1-based, or null on the side that has no line here. */
  mineAt: number | null;
  theirsAt: number | null;
}

export interface LineDiff {
  /** Every line of both versions, aligned. Empty when `refused` is set. */
  rows: DiffRow[];
  /** Lines the version on disk has and the reader's does not. */
  added: number;
  /** Lines the reader's version has and the one on disk does not. */
  removed: number;
  /**
   * Why no alignment was computed, or null when one was.
   *
   * Never both: a refusal means `rows` is empty and the counts are zero, because a count
   * derived from an alignment that was not made would be a number with nothing behind it.
   */
  refused: string | null;
}

/** A row where both sides have the same line. */
function unchanged(line: string, mineAt: number, theirsAt: number): DiffRow {
  return { mine: line, theirs: line, mineAt, theirsAt };
}

/**
 * Line up two versions of a file.
 *
 * `mine` is the buffer the reader has been typing in and `theirs` is what is on disk.
 * The order matters only for the words: an *added* line is one the disk has, because
 * that is the version that arrived, and a *removed* line is one only the reader has.
 *
 * A trailing newline splits into an empty last element, which is the terminator of the
 * line above rather than a line of its own — `FileView` makes the same decision for the
 * same reason — so it is dropped from both sides before anything is compared. Without
 * that, a file that gained a final newline reads as a file that gained a line.
 */
export function diffLines(mine: string, theirs: string): LineDiff {
  const a = splitLines(mine);
  const b = splitLines(theirs);

  // The shared head. Exact rather than a heuristic: an identical leading line is
  // identical under every alignment, so nothing is lost by fixing it here.
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;

  // The shared tail, stopping before the head so a file compared with itself does not
  // count its lines twice.
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  ) {
    tail += 1;
  }

  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);

  if (midA.length * midB.length > CELLS) {
    return {
      rows: [],
      added: 0,
      removed: 0,
      refused:
        `These two differ over ${midA.length} lines on one side and ${midB.length} on the ` +
        `other, which is more than Tervin lines up. Both versions are below, unaligned. ` +
        `Nothing has been written either way.`,
    };
  }

  const rows: DiffRow[] = [];
  for (let i = 0; i < head; i += 1) rows.push(unchanged(a[i]!, i + 1, i + 1));

  const middle = alignMiddle(midA, midB, head);
  rows.push(...middle.rows);

  for (let i = 0; i < tail; i += 1) {
    const at = a.length - tail + i;
    rows.push(unchanged(a[at]!, at + 1, b.length - tail + i + 1));
  }

  return { rows, added: middle.added, removed: middle.removed, refused: null };
}

/**
 * The lines of a file, without the empty string a trailing newline leaves behind.
 *
 * A file ending in `\n` splits with an empty last element that is the terminator of the
 * line above and not a line. `wc -l` counts newlines and every editor numbers what comes
 * before them, so this counts what they count.
 */
function splitLines(text: string): string[] {
  const lines = text.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * Align the part that differs, by longest common subsequence.
 *
 * The table holds, at `(i, j)`, the length of the longest subsequence shared by the
 * suffixes starting there. Walking forward from `(0, 0)` and taking the larger neighbour
 * produces the alignment that keeps the most lines paired, which is the one a reader
 * would draw by hand.
 *
 * `offset` is how many lines of shared head were trimmed, so the numbers in the rows are
 * the file's own line numbers rather than the middle's.
 */
function alignMiddle(
  a: string[],
  b: string[],
  offset: number,
): { rows: DiffRow[]; added: number; removed: number } {
  const n = a.length;
  const m = b.length;
  const rows: DiffRow[] = [];

  // One side empty is the whole answer: every line of the other is an insertion or a
  // deletion, and building a table with a zero dimension to discover that would be work
  // for nothing.
  if (n === 0 || m === 0) {
    for (let i = 0; i < n; i += 1) {
      rows.push({ mine: a[i]!, theirs: null, mineAt: offset + i + 1, theirsAt: null });
    }
    for (let j = 0; j < m; j += 1) {
      rows.push({ mine: null, theirs: b[j]!, mineAt: null, theirsAt: offset + j + 1 });
    }
    return { rows, added: m, removed: n };
  }

  const width = m + 1;
  const lcs = new Int32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      lcs[i * width + j] =
        a[i] === b[j]
          ? lcs[(i + 1) * width + j + 1]! + 1
          : Math.max(lcs[(i + 1) * width + j]!, lcs[i * width + j + 1]!);
    }
  }

  let added = 0;
  let removed = 0;
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push(unchanged(a[i]!, offset + i + 1, offset + j + 1));
      i += 1;
      j += 1;
    } else if (lcs[(i + 1) * width + j]! >= lcs[i * width + j + 1]!) {
      rows.push({ mine: a[i]!, theirs: null, mineAt: offset + i + 1, theirsAt: null });
      removed += 1;
      i += 1;
    } else {
      rows.push({ mine: null, theirs: b[j]!, mineAt: null, theirsAt: offset + j + 1 });
      added += 1;
      j += 1;
    }
  }
  while (i < n) {
    rows.push({ mine: a[i]!, theirs: null, mineAt: offset + i + 1, theirsAt: null });
    removed += 1;
    i += 1;
  }
  while (j < m) {
    rows.push({ mine: null, theirs: b[j]!, mineAt: null, theirsAt: offset + j + 1 });
    added += 1;
    j += 1;
  }

  return { rows, added, removed };
}
