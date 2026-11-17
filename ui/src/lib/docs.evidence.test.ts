/**
 * A claim in the documentation names evidence that exists.
 *
 * `docs.references.test.ts` beside this one proves a cross-reference *lands*. This is
 * the same failure one level down: the daemon work is a set of claims about processes
 * surviving a window, and each of them is only worth reading because it names the test
 * or the manual step that observed it. A named test is a promise that somebody can go
 * and run it — and a promise that stops being true the moment the test is renamed,
 * silently, in a diff about something else entirely.
 *
 * What it reads is every backticked `snake_case_name_of_four_words_or_more` in the
 * repository's Markdown, and what it asserts is that the source defines it: a Rust
 * `fn`, a vitest or WebdriverIO `it`, or the stem of a test file. Four words is the
 * threshold because in this repository that shape is a test name — the testing standard
 * asks for names that read as claims about behaviour, which is why they are long. Three
 * words catches struct fields and protocol methods (`native_permission_bridge`,
 * `can_use_tool`) whose home is a type rather than a test, and a check that had to
 * allowlist those would be looser than one that leaves them alone and says so.
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI.
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { basename, extname, join, relative } from "node:path";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");

/** Build output, dependencies, and `.claude`'s whole worktree copies of this tree. */
const SKIP = new Set(["node_modules", "target", "ui-dist", "dist", "artifacts", ".git", ".claude"]);

/** Every file under `REPO` with one of these extensions, as absolute paths. */
function walk(extensions: string[], dir: string = REPO, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") && entry.name !== ".github") continue;
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(extensions, path, found);
    else if (extensions.includes(extname(entry.name))) found.push(path);
  }
  return found;
}

/**
 * Documents about what is not built yet, which this scan must not read as claims.
 *
 * `docs/superpowers/` holds specifications, and a specification names the tests it asks
 * for before they exist; a citation there is a requirement, not evidence, and the commit
 * that writes the test is the one that would turn this green, which is backwards.
 * `docs/research/` holds notes that quote other projects' identifiers, and a `snake_case`
 * name from libghostty's C header is not a test of Tervin's that went missing. `specs/`
 * holds spec-kit's feature specifications, which are the first kind of document again. The
 * scan over the shipped documents is unchanged.
 */
const NOT_SHIPPED_DOCUMENTS = ["docs/superpowers/", "docs/research/", "specs/"];

const MARKDOWN = walk([".md"]).filter(
  (path) => !NOT_SHIPPED_DOCUMENTS.some((dir) => relative(REPO, path).startsWith(dir)),
);
const SOURCE = walk([".rs", ".ts", ".tsx"]);

/**
 * Every name the source defines that a document could be citing as evidence.
 *
 * Three shapes, because a citation takes three forms in practice. `fn a_thing_happens`
 * is a Rust test; `it("a_thing_happens", …)` is a vitest or WebdriverIO one; and a bare
 * `blocks_end_to_end` names a whole test binary, which is a file rather than a
 * function. Non-test functions land in here too and that is deliberate — the claim is
 * that a cited name exists in the source, not that it is a test, and narrowing it would
 * mean deciding what counts as one from the outside.
 */
const DEFINED: ReadonlySet<string> = new Set(
  SOURCE.flatMap((path) => {
    const text = readFileSync(path, "utf8");
    return [
      basename(path).replace(/\.(e2e\.ts|tsx?|rs)$/, ""),
      ...[...text.matchAll(/\bfn\s+([a-z_][a-z0-9_]*)/g)].map((m) => m[1]!),
      ...[...text.matchAll(/\b(?:it|test)\(\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]!.trim()),
      // A test named by a table's key and run as `it(name, …)` over the table, which is how
      // `design/tailwind-usage.test.ts` writes its rules. Test files only: a key in a source
      // file is not a test anybody can run.
      ...(/\.test\.tsx?$/.test(path)
        ? [...text.matchAll(/^\s+([a-z][a-z0-9]*(?:_[a-z0-9]+){3,}): \{$/gm)].map((m) => m[1]!)
        : []),
    ];
  }),
);

/** A backticked lower-case name of four or more underscore-separated words. */
const CITATION = /`([a-z][a-z0-9]*(?:_[a-z0-9]+){3,})`/g;

interface Citation {
  /** The document it is written in, repository-relative. */
  from: string;
  /** The name, as written. */
  name: string;
}

function citationsIn(text: string, from: string): Citation[] {
  return [...text.matchAll(CITATION)].map((match) => ({ from, name: match[1]! }));
}

const CITATIONS: Citation[] = MARKDOWN.flatMap((path) =>
  citationsIn(readFileSync(path, "utf8"), relative(REPO, path)),
);

/**
 * Names that look like a citation and are not one.
 *
 * `blk_from_another_machine` is an example Block id in prose — the identifier of a row
 * a person is asked to look for, not a name anything in the source defines. It is
 * recorded rather than excluded by a cleverer regex, because a regex that could tell a
 * cited test from a worked example would have to understand the sentence around it, and
 * every attempt at that is a rule the next person has to reverse-engineer from a
 * failure. The list is asserted to be exactly this, so it fails both ways.
 *
 * The seven under `docs/v1/research/terminal-briefs.md` are the same shape one step
 * further out: settings keys read out of *other terminals'* schemas. `use_fancy_tab_bar`
 * and `tab_bar_at_bottom` are WezTerm's, `use_ssh_tmux_wrapper` and
 * `vim_unnamed_system_clipboard` are Warp's, and quoting them is the whole point of a
 * competitive brief — the claim beside each is that the other product ships that key,
 * and the evidence is the other product. Nothing in this repository could define them
 * and it would be a mistake if it did. They are listed one per line rather than
 * exempting the file, because a research document is as able to cite one of Tervin's
 * own tests as any other document, and an exemption would stop checking those too.
 */
const NOT_A_NAME_IN_THE_SOURCE : string[] = [
  // Empty, and it emptied itself: every entry named a document that is no longer in the
  // repository. What is left is the flat claim — a document naming a test names one that
  // exists — with nothing excused from it.
];

/**
 * The four places that say a pane can outlive the window, and where each section ends.
 *
 * These are the claims spec 09 is allowed to make and the ones it would be worst to
 * make emptily: a document that says a build survives a crash, with nothing named
 * beside it, is indistinguishable from one that says so because it sounded true. The
 * heading is matched literally so that renaming a section is a decision rather than an
 * accident that quietly drops its section from this check.
 */
const CLAIMS = [
  // One, where there were four. The other three sections were in documents that are no
  // longer in the repository; this is the one place the claim is still made, and it is
  // the one that matters most — a crate-level document is where an implementer reads
  // what the supervisor guarantees.
  { file: "docs/ARCHITECTURE.md", heading: "## The pane supervisor", until: /^## / },
];

/** One section's text, from its heading to the next heading at that level. */
function section(file: string, heading: string, until: RegExp): string {
  const text = readFileSync(join(REPO, file), "utf8");
  const start = text.indexOf(`\n${heading}`);
  expect(start, `${file} no longer has a section headed "${heading}"`).toBeGreaterThan(-1);
  const rest = text.slice(start + heading.length + 1);
  const lines = rest.split("\n");
  const end = lines.findIndex((line) => until.test(line));
  return (end === -1 ? lines : lines.slice(0, end)).join("\n");
}

describe("evidence named in the documentation", () => {
  it("every_test_a_document_names_exists_in_the_source", () => {
    const dangling = CITATIONS.filter((cite) => !DEFINED.has(cite.name)).map(
      (cite) => `${cite.from} → ${cite.name}`,
    );

    expect(
      [...new Set(dangling)].sort(),
      `A document names a test that no longer exists. The documentation is what to ` +
        `fix, not this list: a reader who cannot run the test named beside a claim ` +
        `has been given a claim with nothing behind it. If a test was renamed, rename ` +
        `it in the prose too; if it was deleted, the sentence it was evidence for has ` +
        `to go or to say plainly that nothing observes it now.`,
    ).toEqual([...NOT_A_NAME_IN_THE_SOURCE].sort());
  });

  it("reads_enough_names_that_a_broken_scan_cannot_pass_as_a_clean_one", () => {
    // Without this, a path mistake or a regex that matches nothing would compare two
    // empty lists and report a clean bill of health for a scan that read nothing.
    // The floors moved with the documentation set, not with an opinion: the two long
    // checklists and the research that cited most of these tests are no longer in the
    // tree. What a floor still has to do is fail on a scan that read nothing.
    expect(MARKDOWN.length).toBeGreaterThan(10);
    expect(SOURCE.length).toBeGreaterThan(200);
    expect(CITATIONS.length).toBeGreaterThan(20);

    // Three that must resolve, one per shape the scan has to handle: a Rust test, a
    // WebdriverIO scenario, and a test binary named without its extension.
    expect(DEFINED.has("no_pane_looks_live_after_its_supervisor_goes")).toBe(true);
    expect(DEFINED.has("keeps_the_child_running_when_the_window_is_killed_outright")).toBe(true);
    expect(DEFINED.has("blocks_end_to_end")).toBe(true);
  });

  it("each_section_claiming_a_pane_outlives_the_window_names_something_that_ran", () => {
    for (const claim of CLAIMS) {
      const text = section(claim.file, claim.heading, claim.until);
      const named = citationsIn(text, claim.file).filter((cite) => DEFINED.has(cite.name));
      const files = [...text.matchAll(/`([A-Za-z0-9_.-]+\.(?:rs|e2e\.ts))`/g)].map((m) => m[1]!);

      expect(
        named.length + files.length,
        `"${claim.heading}" in ${claim.file} claims something about a pane surviving ` +
          `its window and names no test or test file. A capability is upgraded by ` +
          `evidence: either cite what observed it, or say plainly that nothing has.`,
      ).toBeGreaterThan(0);
    }
  });
});
