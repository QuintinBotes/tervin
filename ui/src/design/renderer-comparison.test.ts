/**
 * The published renderer comparison keeps the things that make it honest.
 *
 * `docs/COMPETITIVE-SPEC.md` §3.7 asks for "a measured comparison in `PERFORMANCE.md`
 * including the cases where Tervin loses". A comparison is easy to write and easy to
 * degrade: drop the caveat and the throughput row starts reading as latency; drop the
 * loss and it becomes marketing; drop the machine and it becomes undatable; replace the
 * missing latency row with something adjacent and it becomes a lie with a number in it.
 * Each of those is a separate rule below.
 *
 * **What is asserted is the shape of the claim, never the figures.** A test that pinned
 * 79.5 MiB/s would go red on the next laptop and be edited to match, which is how a guard
 * becomes a formality. `scripts/renderer-comparison.sh` and
 * `tests/e2e/renderer-comparison.e2e.ts` are what produce the numbers, and
 * `tests/e2e/renderer-comparison.test.ts` drives the script itself.
 *
 * The pattern of `test-counts.test.ts` and `docs-consistency.test.ts` beside this file:
 * read the Markdown, assert a property of it, write the failure message as the
 * instruction.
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
    if (existsSync(join(dir, "docs", "PERFORMANCE.md"))) return dir;
    dir = dirname(dir);
  }
  throw new Error(`no repository root above ${process.cwd()}`);
}

const ROOT = repoRoot();
const PERFORMANCE = readFileSync(join(ROOT, "docs", "PERFORMANCE.md"), "utf8");

/** The comparison section, from its heading to the next one at the same level. */
function comparisonSection(): string {
  const start = PERFORMANCE.indexOf("\n## Against a terminal on the same machine");
  expect(
    start,
    "docs/PERFORMANCE.md no longer carries the renderer comparison COMPETITIVE-SPEC.md §3.7 asks for. " +
      "It is produced by scripts/renderer-comparison.sh and tests/e2e/renderer-comparison.e2e.ts; " +
      "re-run those rather than deleting the section.",
  ).toBeGreaterThan(-1);
  const rest = PERFORMANCE.slice(start + 1);
  const end = rest.indexOf("\n## ", 1);
  return end === -1 ? rest : rest.slice(0, end);
}

const SECTION = comparisonSection();

/**
 * The same section with its line breaks flattened.
 *
 * Every prose rule below is matched against this rather than the raw text. The document
 * is hard-wrapped at 90 columns, so which phrases straddle a newline is decided by
 * paragraph length — and a guard that a reflow can turn green is not a guard.
 */
const FLAT = SECTION.replace(/\s+/g, " ");

describe("the renderer comparison in docs/PERFORMANCE.md", () => {
  it("says the timings end when the writer finished rather than when the terminal painted", () => {
    // The single load-bearing sentence. Every row is `cat` returning, which for Tervin
    // happens with xterm.js still parsing, so without this the throughput row claims
    // something nobody measured.
    expect(
      /\bwriter\b.{0,60}not when the terminal.{0,20}painted/is.test(FLAT),
      "the comparison must lead with the caveat that its timings end when the writer finished, " +
        "not when the terminal painted. Without it the throughput row reads as a latency claim.",
    ).toBe(true);
  });

  it("says the method flatters Tervin, and why", () => {
    expect(
      /flatters Tervin/i.test(FLAT),
      "the comparison must say that this method flatters Tervin — its pump drains into an " +
        "unbounded channel and the renderer parses afterwards, which the native emulators do " +
        "on the draining thread. Stating the ratio without stating that is a favourable error.",
    ).toBe(true);
    expect(FLAT).toMatch(/unbounded/);
  });

  it("names the machine, the operating system and the corpus a re-run has to match", () => {
    expect(FLAT).toMatch(/Apple M\d/);
    expect(FLAT).toMatch(/macOS \d+\.\d+/);
    expect(FLAT).toMatch(/\b16,000,000 bytes\b/);
    expect(
      /Measured \d{4}-\d{2}-\d{2}/.test(FLAT),
      "the comparison must carry the date it was measured. Numbers about two applications and " +
        "a window server age faster than anything else in this document.",
    ).toBe(true);
  });

  it("gives every competitor a row, whether it was measured or could not be", () => {
    for (const terminal of ["Ghostty", "kitty", "Alacritty"]) {
      // A table row, not a mention. Prose about a competitor is easy to leave behind
      // while the row it refers to quietly disappears, which reads as a comparison that
      // covered it. Both tables in this section are looked at, so a terminal that starts
      // working moves from the second to the first without touching this test.
      expect(
        new RegExp(`^\\| ${terminal} \\|`, "m").test(SECTION),
        `${terminal} is named by COMPETITIVE-SPEC.md §3.7 and must have a row in the ` +
          "comparison — a measured one if it could be driven, and the reason it could not " +
          "if it was not. A table that silently drops a competitor is the defect this " +
          "document exists to avoid.",
      ).toBe(true);
    }
    // A version per named build, so "could not be measured" is a claim about a thing that
    // exists rather than an unfalsifiable one.
    expect(FLAT).toMatch(/\b1\.3\.\d+\b/);
    expect(FLAT).toMatch(/\b0\.48\.\d+\b/);
  });

  it("carries at least one row Tervin loses, and does not soften it", () => {
    expect(
      /Tervin loses/i.test(FLAT),
      "§3.7's instruction is to publish the cases where Tervin loses. The memory row is one; " +
        "if a re-measurement makes Tervin win it, say which row it lost instead — do not " +
        "remove the heading.",
    ).toBe(true);
    // The specific loss, and the reason it cannot be optimised away: a WKWebView is more
    // than one process and §3.7 declines the native renderer rewrite that would change it.
    expect(FLAT).toMatch(/twice the memory/i);
    expect(FLAT).toMatch(/four processes/i);
  });

  it("sums every process the window is made of rather than quoting the app alone", () => {
    expect(
      /flattering half/i.test(FLAT),
      "the memory row must say that it sums the app and its WebKit helpers, and that quoting " +
        "the app process alone would be the flattering half of a four-process footprint.",
    ).toBe(true);
  });

  it("presents input-to-paint as unmeasured, with what measuring it would take", () => {
    expect(FLAT).toMatch(/[Ii]nput-to-paint/);
    expect(
      /high-speed camera|typometer/i.test(FLAT),
      "the latency row must say what measuring it would need — a high-speed camera or a " +
        "screen-capture instrument, and the permission grants that come with one — rather " +
        "than simply being absent.",
    ).toBe(true);
    expect(
      /Screen Recording/i.test(FLAT),
      "say that the instrument needs a Screen Recording grant, which is why this repository " +
        "does not take the measurement on somebody's machine.",
    ).toBe(true);
  });

  it("refuses a substitute number under a latency label, in the words the README uses", () => {
    // README.md declines an SSH latency figure with "a measurement of something else
    // wearing a latency label". The same refusal, said the same way, so a reader meeting
    // it twice recognises it as a rule rather than as a one-off excuse.
    expect(
      /something else wearing a latency label/i.test(FLAT),
      "the comparison must refuse a stand-in for input-to-paint in the same words README.md " +
        "uses to refuse an SSH latency number. A different sentence for the same refusal reads " +
        "as an exception rather than as a rule.",
    ).toBe(true);
  });

  it("repeats why a benchmark like this is not a CI gate", () => {
    expect(
      /not in CI/i.test(FLAT),
      "docs/PERFORMANCE.md explains why benchmarks are not in CI; this comparison is the one " +
        "least suited to being a gate and must say so rather than leaving it to be assumed.",
    ).toBe(true);
  });

  it("tells a reader the two commands that reproduce it", () => {
    expect(SECTION).toContain("./scripts/renderer-comparison.sh");
    expect(SECTION).toContain("tests/e2e/renderer-comparison.e2e.ts");
  });

  it("is reachable from the document's own opening rather than only from the table of contents", () => {
    const opening = PERFORMANCE.slice(0, PERFORMANCE.indexOf("\n## The four paths"));
    expect(
      opening.includes("#against-a-terminal-on-the-same-machine"),
      "the opening lists the sections that do not come from `cargo bench`. This is one of " +
        "them, and a reader who takes the opening at its word would otherwise read these " +
        "numbers as criterion output.",
    ).toBe(true);
  });
});
