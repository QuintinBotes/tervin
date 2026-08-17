/**
 * `docs/MANUAL-TEST.md` says how much of itself has been done, and this is what stops
 * that number being wishful.
 *
 * The page is 700 checkboxes and nine of them are ticked. Nothing here can make the pass
 * happen — VoiceOver, a 2560px window and three colour judgements deferred to a person's
 * eye are the whole reason the page exists — so what is checkable is narrower and is the
 * part that decays: the summary at the top has to keep agreeing with the boxes below it,
 * and a tick has to keep meaning what the document says a tick means.
 *
 * That second claim is the load-bearing one. The header states that a `[x]` is an item
 * the desktop suite covers, marked *(automated)*, and that everything else is a person's
 * job. An agent tidying this file could tick a box in a minute; the honesty rule makes
 * that the worst available outcome, because an unverified item is fine and an item
 * *claimed* verified is not. So a tick without the marker fails here, and the failure
 * message says so.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The repository root, walked up from wherever the suite was started. */
function repoRoot(): string {
  let dir = process.cwd();
  // Six is well past the deepest directory the suite is ever run from and shallow
  // enough that a wrong answer is a thrown error rather than a scan of the filesystem.
  for (let up = 0; up < 6; up += 1) {
    if (existsSync(join(dir, "docs", "MANUAL-TEST.md"))) return dir;
    dir = dirname(dir);
  }
  throw new Error(`no repository root above ${process.cwd()}`);
}

const DOC = readFileSync(join(repoRoot(), "docs", "MANUAL-TEST.md"), "utf8");
const LINES = DOC.split("\n");

/**
 * Every checkbox item, each as its whole text.
 *
 * Gathered rather than filtered, because an item on this page routinely runs to four
 * lines and the *(automated)* marker is usually on the last of them. A line-by-line read
 * would have reported eight of the nine ticked items as unmarked.
 */
function items(mark: "x" | " "): string[] {
  const found: string[] = [];
  let current: string[] | null = null;
  for (const line of LINES) {
    if (line.startsWith("- [")) {
      if (current) found.push(current.join(" "));
      current = line.startsWith(`- [${mark}]`) ? [line] : null;
    } else if (current && /^\s+\S/.test(line)) {
      current.push(line.trim());
    } else if (current) {
      found.push(current.join(" "));
      current = null;
    }
  }
  if (current) found.push(current.join(" "));
  return found;
}

const ticked = items("x");
const unticked = items(" ");

describe("the manual pass reports its own state", () => {
  it("counts_the_same_boxes_in_the_summary_as_it_holds_in_the_body", () => {
    // Both numbers, from the heading and from the code block that tells a reader to run
    // the greps themselves. A summary that has quietly stopped matching is the failure
    // `docs/INDICATION.md` §5 had, and it is worse on this page: this one is the record
    // of what has *not* been checked, and it going stale reads as progress.
    const heading = /^## Status of this pass: (\d+) of (\d+) done$/m.exec(DOC);
    expect(heading, "the status heading is gone or was reworded").not.toBeNull();

    const [, done, total] = heading!;
    expect(Number(done), "the heading disagrees with the ticked boxes").toBe(ticked.length);
    expect(Number(total), "the heading disagrees with the number of boxes").toBe(
      ticked.length + unticked.length,
    );

    const stated = [...DOC.matchAll(/# (\d+)$/gm)].map((m) => Number(m[1]));
    expect(
      stated,
      "the two grep comments under the heading no longer print both counts",
    ).toEqual([ticked.length, unticked.length]);

    const untickedClaim = /\*\*(\d+) boxes are unticked\.\*\*/.exec(DOC);
    expect(untickedClaim, "the sentence naming the unticked count is gone").not.toBeNull();
    expect(Number(untickedClaim![1])).toBe(unticked.length);
  });

  it("ticks_only_the_boxes_an_automated_lane_actually_covers", () => {
    // The rule the document states about itself, enforced. A tick means the desktop
    // suite does it; anything else is a person's judgement and cannot be claimed from
    // here. Ticking a box is a one-character edit and the cheapest possible way to turn
    // an honest "not verified" into a false "verified", which is the direction this
    // project treats as unrecoverable.
    const unmarked = ticked.filter((item) => !item.includes("(automated"));
    expect(
      unmarked,
      `A box is ticked without "(automated)" beside it. On this page a tick means the ` +
        `desktop suite covers the item — every other box is a person at a screen, and ` +
        `an unverified item carried honestly is always acceptable while one claimed as ` +
        `verified is not.`,
    ).toEqual([]);
  });

  it("still_names_the_exit_criteria_it_is_carrying_as_unverified", () => {
    // The block exists so a reader deciding whether a slice is finished does not have to
    // count checkboxes to find out. Each row names a section, and a section that has
    // been renamed away takes the pointer with it.
    for (const section of ["§10b", "§10g", "§10o", "§10p", "§10q"]) {
      expect(DOC, `the unverified-exit table points at ${section}`).toContain(section);
    }
    for (const heading of ["## 10g.", "## 10o.", "## 10p.", "## 10q."]) {
      expect(DOC, `${heading} is named in the table above and is not in the document`).toContain(
        heading,
      );
    }
  });
});
