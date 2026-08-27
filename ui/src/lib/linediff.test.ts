/**
 * Lining up two versions of a file, against real files and against the shapes that break
 * a naive diff.
 *
 * The claims worth making about a diff are not "it produced rows". They are: that a file
 * compared with itself reports no change; that an edit in the middle of a large file
 * costs nothing, because the shared head and tail are trimmed before any table is built;
 * that a line moved is not silently reported as unchanged; that the counts and the rows
 * agree, because a summary that disagreed with the thing it summarises is the specific
 * way a diff misleads; and that when the alignment is refused it is refused in words
 * rather than reported as an empty diff.
 *
 * Two of the cases use this repository's own files, at two revisions of the same content
 * built by editing the real text — a fixture with three lines in it can pass a diff that
 * falls over on a file with a thousand.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CELLS, diffLines, type DiffRow } from "./linediff";

function repoRoot(): string {
  let dir = process.cwd();
  for (let up = 0; up < 6; up += 1) {
    if (existsSync(join(dir, "README.md")) && existsSync(join(dir, "Cargo.toml"))) return dir;
    dir = join(dir, "..");
  }
  throw new Error(`the repository root is not above ${process.cwd()}`);
}

const README = readFileSync(join(repoRoot(), "README.md"), "utf8");

/** Every line the rows put on one side, which must be that whole version back again. */
function side(rows: DiffRow[], which: "mine" | "theirs"): string[] {
  return rows.map((r) => r[which]).filter((line): line is string => line !== null);
}

describe("a file against itself", () => {
  it("reports nothing changed, over a real file", () => {
    const diff = diffLines(README, README);
    expect(diff.refused).toBeNull();
    expect(diff.added).toBe(0);
    expect(diff.removed).toBe(0);
    // Every row is a pair. A diff of a file with itself that produced an unpaired row
    // would be claiming a change that is not there.
    expect(diff.rows.every((r) => r.mine !== null && r.theirs !== null)).toBe(true);
  });

  it("does not count a trailing newline as a line", () => {
    // `wc -l` counts newlines and every editor numbers what comes before them. Without
    // this, a file that gained its final newline reads as a file that gained a line.
    const diff = diffLines("one\ntwo", "one\ntwo\n");
    expect({ added: diff.added, removed: diff.removed }).toEqual({ added: 0, removed: 0 });
  });
});

describe("an edit inside a real file", () => {
  const lines = README.split("\n");
  const at = Math.floor(lines.length / 2);

  it("finds the one changed line and nothing else", () => {
    const theirs = [...lines];
    theirs[at] = "an agent rewrote this line";
    const diff = diffLines(README, theirs.join("\n"));

    expect(diff.refused).toBeNull();
    expect({ added: diff.added, removed: diff.removed }).toEqual({ added: 1, removed: 1 });
    // And the rows are still both whole files, which is what makes them safe to draw
    // side by side: neither version loses a line to the alignment.
    expect(side(diff.rows, "mine")).toEqual(lines.slice(0, -1));
    expect(side(diff.rows, "theirs")).toEqual(theirs.slice(0, -1));
  });

  it("carries each side's own line numbers, so a row can be pointed at", () => {
    const theirs = [...lines];
    theirs.splice(at, 0, "an inserted line");
    const diff = diffLines(README, theirs.join("\n"));

    const inserted = diff.rows.find((r) => r.theirs === "an inserted line");
    expect(inserted).toBeDefined();
    // Only one side has this line, so only one side numbers it. A number on the other
    // side would point at a line that is not there.
    expect(inserted!.mine).toBeNull();
    expect(inserted!.mineAt).toBeNull();
    expect(inserted!.theirsAt).toBe(at + 1);
  });

  it("counts an appended block as added and nothing as removed", () => {
    const diff = diffLines(README, `${README}one\ntwo\nthree\n`);
    expect({ added: diff.added, removed: diff.removed }).toEqual({ added: 3, removed: 0 });
  });
});

describe("the shapes a naive alignment gets wrong", () => {
  it("does not pair a line that only looks like it stayed put", () => {
    // The same three lines in a different order. A diff that walked both sides in step
    // would report "b changed to c, c changed to b"; an alignment keeps the most lines
    // paired, so one of them moves and the other two stay.
    const diff = diffLines("a\nb\nc\n", "a\nc\nb\n");
    expect(diff.refused).toBeNull();
    expect(side(diff.rows, "mine")).toEqual(["a", "b", "c"]);
    expect(side(diff.rows, "theirs")).toEqual(["a", "c", "b"]);
    expect(diff.added + diff.removed).toBe(2);
  });

  it("handles one side being empty", () => {
    const emptied = diffLines("one\ntwo\n", "");
    expect({ added: emptied.added, removed: emptied.removed }).toEqual({ added: 0, removed: 2 });

    const filled = diffLines("", "one\ntwo\n");
    expect({ added: filled.added, removed: filled.removed }).toEqual({ added: 2, removed: 0 });
  });

  it("keeps the counts and the rows in agreement", () => {
    // The summary is what the reader acts on, so it may not disagree with the thing it
    // summarises. Checked over a file that differs in several places at once.
    const mine = README;
    const lines = README.split("\n");
    const theirs = lines
      .filter((_, i) => i % 7 !== 0)
      .map((line, i) => (i % 11 === 0 ? `${line} — changed` : line))
      .join("\n");
    const diff = diffLines(mine, theirs);

    expect(diff.refused).toBeNull();
    expect(diff.rows.filter((r) => r.theirs !== null && r.mine === null)).toHaveLength(diff.added);
    expect(diff.rows.filter((r) => r.mine !== null && r.theirs === null)).toHaveLength(
      diff.removed,
    );
  });
});

describe("what it will not line up", () => {
  it("refuses in a sentence rather than reporting no changes", () => {
    // Two files that share nothing, past the bound. The failure this guards against is
    // the silent one: an empty `rows` with `refused: null` is "these are identical",
    // which is the opposite of the truth here.
    const size = Math.ceil(Math.sqrt(CELLS)) + 10;
    const mine = Array.from({ length: size }, (_, i) => `mine ${i}`).join("\n");
    const theirs = Array.from({ length: size }, (_, i) => `theirs ${i}`).join("\n");
    const diff = diffLines(mine, theirs);

    expect(diff.refused).toContain("more than Tervin lines up");
    expect(diff.refused).toContain("Nothing has been written either way");
    expect(diff.rows).toEqual([]);
    // And no counts, because a count from an alignment that was not made is a number
    // with nothing behind it.
    expect({ added: diff.added, removed: diff.removed }).toEqual({ added: 0, removed: 0 });
  });

  it("still lines up two large files that share a head and a tail", () => {
    // The bound is on work, not on file size, and this is the difference: both sides are
    // far past the cap in lines and differ in one place, so the trim leaves almost
    // nothing for the table.
    const size = Math.ceil(Math.sqrt(CELLS)) + 10;
    const lines = Array.from({ length: size }, (_, i) => `line ${i}`);
    const theirs = [...lines];
    theirs[Math.floor(size / 2)] = "one line an agent rewrote";

    const diff = diffLines(lines.join("\n"), theirs.join("\n"));
    expect(diff.refused).toBeNull();
    expect({ added: diff.added, removed: diff.removed }).toEqual({ added: 1, removed: 1 });
  });
});
