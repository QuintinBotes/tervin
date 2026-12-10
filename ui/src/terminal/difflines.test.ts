/**
 * Which rows a diff's ground is drawn on, and — more to the point — which it is not.
 *
 * The ground is the one half of the design's diff Block that Tervin can observe, and what
 * makes it an observation rather than a guess is the hunk around it. So most of what is
 * below is about the rows that open with `+` or `-` and are **not** diff lines: `ls -l`,
 * a Markdown list, a `configure` script's output. A scan that tinted those would be
 * drawing a fact about a diff over output that is not one.
 *
 * The rows are written out as the bytes a real tool emits, and
 * `blockcards.test.ts`'s `grounds_a_diffs_added_and_removed_rows_and_leaves_ordinary_output_alone`
 * drives the same text through a real terminal and reads the ground off the decorations
 * the registry registered. This file is the grammar; that one is the wiring.
 */

import { describe, expect, it } from "vitest";
import { DIFF_SCAN_START, scanDiffRow } from "./difflines";
import type { DiffKind, DiffScan } from "./difflines";

/** Read a block of output line by line, and answer what each row was given. */
function kinds(lines: string[], wrapped: number[] = []): DiffKind[] {
  let state: DiffScan = DIFF_SCAN_START;
  const out: DiffKind[] = [];
  for (const [index, text] of lines.entries()) {
    state = scanDiffRow(state, text, wrapped.includes(index));
    out.push(state.last);
  }
  return out;
}

/** The output of `git diff --no-color` on one file with one hunk. */
const GIT_DIFF = [
  "diff --git a/ui/src/terminal/blockcards.ts b/ui/src/terminal/blockcards.ts",
  "index 3f0a1c2..9b7d4e1 100644",
  "--- a/ui/src/terminal/blockcards.ts",
  "+++ b/ui/src/terminal/blockcards.ts",
  "@@ -1134,7 +1134,9 @@ function refreshTints(card: Card): void {",
  "   const wanted = Math.min(card.rows, MAX_ROW_TINTS);",
  "-  if (card.tintsDropped || card.tints.length >= wanted) return;",
  "+  if (card.tintsDropped) return;",
  "+  const colour = chromeColour(\"--tervin-well-card\");",
  "   if (!colour) return;",
];

describe("what a diff's ground is drawn on", () => {
  it("grounds_the_added_and_removed_rows_of_a_hunk_and_nothing_around_it", () => {
    // The five rows before the hunk header are a diff's own furniture, and two of them
    // open with the very characters the ground keys off: `--- a/...` and `+++ b/...`.
    // Tinting those would put a green band on the file name.
    expect(kinds(GIT_DIFF)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
      "del",
      "add",
      "add",
      null,
    ]);
  });

  it("grounds_nothing_at_all_until_a_hunk_header_has_gone_past", () => {
    // `ls -l`, which opens every row with `-`. This is the case the whole state machine
    // exists for: a leading `-` is not evidence of a removal, it is evidence of a
    // character, and the honest answer for output nobody said was a diff is no ground.
    const listing = [
      "total 336",
      "-rw-r--r--@  1 quintinbotes  staff   9051 Sep 14 08:20 BlockHeader.tsx",
      "-rw-r--r--@  1 quintinbotes  staff  34305 Sep 14 08:20 blockcards.test.ts",
      "drwxr-xr-x@ 11 quintinbotes  staff    352 Sep 14 08:20 .",
    ];
    expect(kinds(listing)).toEqual([null, null, null, null]);
  });

  it("stops_grounding_at_the_first_row_that_is_not_part_of_the_hunk", () => {
    // Two files in one `git diff`. The rows between the hunks are `diff --git` and
    // `index`, and the `--- a/` and `+++ b/` pair sits between them: the hunk has to be
    // over by the time they arrive or the second file's name is drawn as a removal.
    const two = [
      "@@ -1,2 +1,2 @@",
      "-old",
      "+new",
      "diff --git a/b.txt b/b.txt",
      "--- a/b.txt",
      "+++ b/b.txt",
      "@@ -9,1 +9,1 @@",
      "-gone",
    ];
    expect(kinds(two)).toEqual([null, "del", "add", null, null, null, null, "del"]);
  });

  it("keeps_a_hunk_open_across_its_context_its_blank_rows_and_a_missing_newline", () => {
    // The three rows a hunk body holds that are neither side of the change. The blank one
    // reaches the scan as an empty string, because `git` writes a single space and the
    // terminal's own padding is trimmed off the right.
    const hunk = [
      "@@ -1,6 +1,6 @@",
      " context",
      "",
      "-gone",
      "\\ No newline at end of file",
      "+here",
    ];
    expect(kinds(hunk)).toEqual([null, null, null, "del", null, "add"]);
  });

  it("lets_a_long_diff_line_wrap_without_ending_the_hunk_under_it", () => {
    // A row the terminal broke rather than a line the tool wrote. Its first character is
    // whatever landed there, and reading it as a line of its own took the ground off
    // every row below it. The continuation carries the kind its own line was given.
    const wrapped = [
      "@@ -1,2 +1,2 @@",
      "+const message = `a line long enough that the terminal broke it across two",
      "rows, and this is the second of them`;",
      "-removed",
    ];
    expect(kinds(wrapped, [2])).toEqual([null, "add", "add", "del"]);
  });

  it("reads_a_hunk_header_with_no_line_counts_in_it", () => {
    // A one-line change writes `@@ -3 +3 @@`, with the counts left off. `diff -u` emits
    // it and so does `git`, and a pattern that required them armed on neither.
    expect(kinds(["@@ -3 +3 @@", "-one", "+two"])).toEqual([null, "del", "add"]);
  });

  it("refuses_a_row_that_only_looks_like_a_hunk_header", () => {
    // The shape is what makes `@@` evidence. A prompt, a decorator or an awk program
    // opening with `@` is not a hunk, and arming on the two characters alone would tint
    // whatever followed them.
    const near = ["@@ this is not a hunk header", "-still not a removal", "@@ -1 +1 @@", "-now it is"];
    expect(kinds(near)).toEqual([null, null, null, "del"]);
  });
});
