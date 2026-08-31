/**
 * A document a comment cites is a document this repository has.
 *
 * The manual-test checklist was deleted and 78 citations of it survived, in 52 files,
 * most of them written as evidence: "§10g records that the tooltip opens", "§4j already
 * tells a tester to do this". A reader following one of those found nothing, and a
 * reviewer reading one without following it was told an observation had been made that
 * nobody had made. That is the honesty rule broken twice, and it was invisible for as
 * long as it was because a dead cross-reference reads exactly like a live one.
 *
 * `docs.references.test.ts` beside this file already resolves the *section* a reference
 * names, and it could not catch this: it reads Markdown only, so every one of the 78 was
 * out of its reach, and the two it could see resolved a name it never checked existed.
 * This file is the other half. It reads code as well as prose, and it asks the smaller
 * question: does the file exist at all.
 *
 * **What counts as a citation.** `docs/NAME.md`, or `` `NAME.md` `` in backticks, where
 * the name is SHOUTY-KEBAB. That is the shape of every document this repository keeps,
 * and it is what separates a citation from a path in a shell command or a fixture. A
 * name in running prose with no backticks around it is deliberately not read: "the
 * README" is not a link, and a scan that guessed at those would have to be loosened
 * until it caught nothing.
 *
 * **What is not scanned, and why.** `CHANGELOG.md` and `CHANGELOG-0.x.md` are records of
 * what happened on a date; an entry naming a document that has since been deleted is
 * accurate history, and rewriting it would be the defect rather than the fix.
 * `docs/specs/` is left out for the same reason at one remove: its documents record
 * findings, and one of them is the finding that a citation had gone dead. And this file
 * is left out of its own walk, because the ledger below has to name the documents it is
 * a ledger of.
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";

/** The repository root, three levels up from `ui/src/lib/`. */
const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");

/** Build output and dependencies, which hold copies of files already read. */
const SKIP = new Set(["node_modules", "target", "dist", "ui-dist", "artifacts", "baselines", ".git"]);

/** This file, and the two records of what happened rather than of what is true now. */
const NOT_SCANNED = new Set(["CHANGELOG.md", "CHANGELOG-0.x.md", "ui/src/lib/docs.citations.test.ts"]);

/** Every file under `dir` that `keep` accepts, as repository-relative paths. */
function walk(dir: string, keep: (path: string) => boolean, found: string[] = []): string[] {
  for (const entry of readdirSync(join(REPO, dir), { withFileTypes: true })) {
    const path = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!SKIP.has(entry.name)) walk(path, keep, found);
    } else if (keep(path)) {
      found.push(path);
    }
  }
  return found;
}

/**
 * Where citations live: the Rust, the UI, the one stylesheet that argues in prose, the
 * end-to-end lane, and the documentation set itself.
 *
 * `docs/` is read one level deep rather than recursively, which is what leaves
 * `docs/specs/` out.
 */
function scanned(): string[] {
  const markdown = (dir: string): string[] =>
    readdirSync(join(REPO, dir))
      .filter((name) => name.endsWith(".md"))
      .map((name) => (dir ? `${dir}/${name}` : name));

  return [
    ...walk("crates", (path) => path.endsWith(".rs")),
    ...walk("ui/src", (path) => /\.(ts|tsx)$/.test(path) || path === "ui/src/design/base.css"),
    ...walk("tests/e2e", (path) => path.endsWith(".ts")),
    ...markdown(""),
    ...markdown("docs"),
  ]
    .filter((path) => !NOT_SCANNED.has(path))
    .sort();
}

/**
 * A citation, in the two forms this repository writes them.
 *
 * The backticked alternative comes second and carries its own optional `docs/`, so a
 * `` `docs/DESIGN.md` `` is one match rather than two: the backtick is the earlier
 * position, and `matchAll` consumes from there.
 */
const CITATION = /docs\/([A-Z][A-Z0-9-]*\.md)|`(?:docs\/)?([A-Z][A-Z0-9-]*\.md)`/g;

/** Every document name cited in one file, in order, with repeats kept. */
function citationsIn(text: string): string[] {
  return [...text.matchAll(CITATION)].map((match) => match[1] ?? match[2]!);
}

/**
 * Whether a cited name resolves, tried the way a reader would try it.
 *
 * The referring file's own directory first, because `` `DESIGN.md` `` inside `docs/`
 * means the neighbour; then the three places this repository keeps documentation. Same
 * order, and for the same reason, as `docs.references.test.ts`'s `locate`.
 */
function exists(name: string, from: string): boolean {
  return [
    join(REPO, dirname(from), name),
    join(REPO, name),
    join(REPO, "docs", name),
    join(REPO, "docs", "specs", name),
  ].some(existsSync);
}

/**
 * Names that are not this repository's documents, so an absent file is not a defect.
 *
 * By name and with a reason each, rather than by a rule about where the name appears: a
 * rule that skipped anything inside a string literal would have skipped the capability
 * notes in `crates/tervin-app/src/macos.rs`, which are citations a user reads.
 */
const NOT_OURS: Record<string, string> = {
  "FAKE.md": "an invented path in supplychain.counts.test.ts's inline report fixture",
  "SILENT.md": "the second invented path in the same fixture",
  "RENDERING.md": "written by scripts/testbed.sh into the testbed repository, not this one",
  "GEMINI.md": "the instructions file Gemini's CLI reads, a convention Tervin parses",
  "TERVIN.md": "the strategy document ROADMAP.md was written against, and it says so",
  "NOTES.md": "a file tests/e2e/fixture.ts writes into the throwaway fixture repository",
};

/**
 * Documents that were deleted with their citations left behind, recorded rather than
 * fixed.
 *
 * Each is the defect this file exists for, and each belongs to a sweep this slice does
 * not own: F14 was the manual-test checklist alone, and its 78 citations needed a
 * judgement per sentence rather than a substitution. Recording them is what stops the
 * assertion below from being written as "some things are broken and that is fine".
 *
 * The set is asserted exactly, so it fails both ways: a fourth deleted document fails
 * immediately, and so does one of these three whose last citation is gone and whose line
 * is still here. A ledger that only ever grows is how a known defect becomes a permanent
 * one.
 */
const KNOWN_MISSING: Record<string, string> = {
  "COMPETITIVE-SPEC.md": "the competitor teardown, deleted 2026-08-24",
  "HANDOFF.md": "the agent handoff note, folded into docs/INDICATION.md",
  "TESTING.md": "the testing guide, deleted 2026-08-24",
};

/**
 * The most unresolved citations this tree is allowed to hold.
 *
 * A ceiling rather than an exact count, because the set above is keyed by document and a
 * count keyed by nothing would churn on every comment reflow. What it buys is the case
 * the set alone misses: a new sentence citing one of the three names already recorded.
 * 83 is what the tree held when this was written; lower it when a sweep clears some.
 */
const CEILING = 83;

interface Dead {
  readonly file: string;
  readonly name: string;
}

const FILES = scanned();
const CITATIONS = FILES.flatMap((file) =>
  citationsIn(readFileSync(join(REPO, file), "utf8")).map((name) => ({ file, name })),
);
const DEAD: Dead[] = CITATIONS.filter(({ file, name }) => !(name in NOT_OURS) && !exists(name, file));

describe("a document a citation names", () => {
  it("exists_on_disk_unless_it_is_one_of_the_ones_recorded_as_deleted", () => {
    expect(
      [...new Set(DEAD.map((dead) => dead.name))].sort(),
      `A comment or a document cites a file under docs/ that is not there. The citation ` +
        `is the thing to fix, not this list. Where the citation was carrying the evidence ` +
        `for a claim, the claim now has none: say plainly that nobody has checked it by ` +
        `hand. Where it was only a pointer to where a reader would look, delete the clause. ` +
        `If the document is genuinely not this repository's, add it to NOT_OURS with the ` +
        `reason. First offender: ` +
        (DEAD.map((dead) => `${dead.file} names ${dead.name}`)[0] ?? "none"),
    ).toEqual(Object.keys(KNOWN_MISSING).sort());
  });

  it("gains_no_new_citation_of_a_document_already_recorded_as_deleted", () => {
    expect(
      DEAD.length,
      `There are more citations of deleted documents than there were. The set above is ` +
        `keyed by document, so a new sentence pointing at one already recorded slips past ` +
        `it and lands here. Cite something that exists, or say plainly that nothing was ` +
        `observed. If you cleared some instead, lower CEILING to what is left.`,
    ).toBeLessThanOrEqual(CEILING);
  });

  it("reads_enough_files_and_citations_that_an_empty_walk_cannot_pass", () => {
    // Both assertions above are satisfied by a walk that read nothing: an empty tree has
    // no dead citations in it. The thresholds are set just under what the tree holds, so
    // they fail on a broken path or a regex that stopped matching rather than tracking
    // ordinary growth.
    expect(FILES.length, "the walk found almost no files").toBeGreaterThan(400);
    expect(CITATIONS.length, "the scan found almost no citations").toBeGreaterThan(300);
    expect(FILES, "the Rust is not being read").toContain("crates/tervin-app/src/macos.rs");
    expect(FILES, "the stylesheet that argues in prose is not being read").toContain(
      "ui/src/design/base.css",
    );
    expect(FILES, "the end-to-end lane is not being read").toContain("tests/e2e/visual.ts");
    expect(
      FILES.filter((file) => file.startsWith("CHANGELOG")),
      "a changelog entered the scan, and history is not a claim about today",
    ).toEqual([]);
  });

  it("finds_a_citation_when_one_is_put_back", () => {
    // The positive control. Without it, a path mistake or a regex that stopped matching
    // would make every assertion above pass while measuring nothing, which is the shape
    // of the failure this whole file is about.
    const probe = [
      "//! The pixels are docs/GONE.md and nothing else.",
      "/// See `ALSO-GONE.md` for the walk.",
      "// `docs/DESIGN.md` is real and must resolve.",
      "// docs/lowercase.md is not a document name.",
      "// A path like target/debug/GONE.md is not a citation.",
    ].join("\n");

    expect(citationsIn(probe)).toEqual(["GONE.md", "ALSO-GONE.md", "DESIGN.md"]);
    expect(exists("DESIGN.md", "ui/src/lib/x.ts"), "docs/DESIGN.md did not resolve").toBe(true);
    expect(exists("GONE.md", "ui/src/lib/x.ts"), "a deleted document resolved").toBe(false);
  });
});
