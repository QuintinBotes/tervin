/**
 * The drift survey's findings are each traceable back to the tree they were taken from.
 *
 * `docs/v1/research/docs-drift.md` is spec 33.1's output: a list of documentation
 * sentences that stopped being true, written so that 33.2, 33.3 and 33.4 can fix them
 * without re-deriving the survey. That only works if every entry carries its evidence,
 * and the failure mode is quiet — a finding written from memory, with a plausible
 * `file:line` that points at nothing and a commit that is not in this history, reads
 * exactly like one taken from the tree. The person who discovers the difference is the
 * person trying to fix it, three slices later, with no way to tell which of the
 * twenty-six are real.
 *
 * So this resolves the survey's own citations. Three claims, and the second and third
 * are checked **against the commit the survey names as its anchor**, not against the
 * working tree: the document is a dated artefact, and 33.2 will move most of the lines
 * it cites by correcting them. A check against `HEAD` would start failing the moment
 * the survey did its job, which is how a guard gets deleted.
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI —
 * the same reason `docs.references.test.ts` beside it reads every Markdown file in the
 * repository.
 *
 * **What this cannot check, and it is the important half:** whether a finding is *true*.
 * Nothing here reads the sentence at the line it names and decides whether it is stale.
 * That was a person reading the tree, it is recorded in the survey's own Method section
 * along with what was not read, and this file proves only that a reader following a
 * citation lands somewhere real.
 */

import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");
const SURVEY = "docs/v1/research/docs-drift.md";

const TEXT = readFileSync(join(REPO, SURVEY), "utf8");

/**
 * The commit the survey states it was written against, read out of its own first line.
 *
 * Parsed rather than hardcoded so that a re-run of this survey — spec 33 will not be the
 * last documentation sweep — re-anchors the checks by editing one sentence. A hardcoded
 * anchor here and a different one in the document is two lists that can disagree.
 */
function anchor(): string {
  const found = /Written \d{4}-\d{2}-\d{2} against the tree at `([0-9a-f]{7,40})`/.exec(TEXT);
  if (!found) throw new Error(`${SURVEY} no longer states the tree it was written against`);
  return found[1]!;
}

const ANCHOR = anchor();

/**
 * Whether git can reach a commit from here.
 *
 * `actions/checkout` clones one commit deep by default, and this repository's CI does
 * not ask for more except in the tagging workflow. A shallow clone genuinely cannot
 * answer the two questions below, so they return early with the reason stated rather
 * than failing — the same rule the testing standard gives for a contributor without
 * `vim` installed. The shape check does not need git and always runs, so a shallow
 * clone still catches a finding that lost its evidence.
 */
function reachable(sha: string): boolean {
  try {
    execFileSync("git", ["rev-parse", "--verify", "--quiet", `${sha}^{commit}`], {
      cwd: REPO,
      stdio: ["ignore", "ignore", "ignore"],
    });
    return true;
  } catch {
    return false;
  }
}

/** A file's line count at the anchor commit, or null if the anchor did not have it. */
function linesAtAnchor(path: string): number | null {
  try {
    const text = execFileSync("git", ["show", `${ANCHOR}:${path}`], {
      cwd: REPO,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
    return text.split("\n").length;
  } catch {
    return null;
  }
}

interface Finding {
  /** `D-07`. */
  id: string;
  /** The whole block, from its bolded heading to the next one. */
  body: string;
}

/**
 * Every finding in the survey.
 *
 * A finding opens with `**D-NN · … [MARKER]**` at the start of a line and runs to the
 * next such heading or the next `## `. The id is the anchor a later slice refers to, so
 * the parse is deliberately strict about its shape: a finding written without one is
 * not addressable and is caught by the contiguity assertion below rather than silently
 * skipped here.
 */
function findings(): Finding[] {
  const found: Finding[] = [];
  const heads = [...TEXT.matchAll(/^\*\*(D-\d\d) · .*\*\*$/gm)];
  for (const [index, head] of heads.entries()) {
    const start = head.index!;
    const nextHead = heads[index + 1]?.index ?? TEXT.length;
    const nextSection = TEXT.indexOf("\n## ", start);
    const end = nextSection === -1 ? nextHead : Math.min(nextHead, nextSection);
    found.push({ id: head[1]!, body: TEXT.slice(start, end) });
  }
  return found;
}

const FINDINGS = findings();

/**
 * Every `path:line` the survey cites, as written, inside a code span.
 *
 * Only the backticked form is read, and only with a path that carries an extension this
 * repository actually has. Two other forms in the document are left alone on purpose:
 * a bare `` `:1310` ``, which continues a path named earlier in the same sentence, and a
 * path with no line at all. Binding a bare `:N` to whatever file was last mentioned is
 * the guess `docs.references.test.ts` refuses to make about a bare `§`, for the same
 * reason — it would report defects that are not there, which costs more than the
 * citations it would reach.
 */
const CITATIONS = [
  ...TEXT.matchAll(/`([A-Za-z0-9_./-]+\.(?:md|ts|tsx|rs|json)):(\d+)`/g),
].map((match) => ({ path: match[1]!, line: Number(match[2]!) }));

/** Every commit the survey names, deduplicated. */
const COMMITS = [...new Set([...TEXT.matchAll(/`([0-9a-f]{7})`/g)].map((m) => m[1]!))];

describe("the documentation drift survey", () => {
  it("gives_every_finding_a_place_a_cause_and_the_slice_that_fixes_it", () => {
    const incomplete: string[] = [];
    for (const finding of FINDINGS) {
      if (!/^- Where: /m.test(finding.body)) incomplete.push(`${finding.id}: no "Where"`);

      // A cause is either a commit or an explicit "nothing". The second is a real
      // answer — D-21 is an absence that no commit created — and the honesty rule is
      // the reason it has to be *written* rather than left off: a stated absence is
      // correct, a silent one is indistinguishable from a finding nobody sourced.
      const cause = /^- Staled by: (.*)$/m.exec(finding.body);
      if (!cause) incomplete.push(`${finding.id}: no "Staled by"`);
      else if (!/`[0-9a-f]{7}`/.test(cause[1]!) && !cause[1]!.startsWith("nothing"))
        incomplete.push(`${finding.id}: "Staled by" names neither a commit nor "nothing"`);

      const owner = /^- Fixed by: \*\*(33\.\d)\*\*/m.exec(finding.body);
      if (!owner) incomplete.push(`${finding.id}: no slice of spec 33 owns it`);
      else if (!["33.2", "33.3", "33.4"].includes(owner[1]!))
        incomplete.push(`${finding.id}: claimed by ${owner[1]}, which is not a later slice`);
    }

    expect(
      incomplete,
      `A finding in ${SURVEY} is missing part of its evidence. Each has to say where ` +
        `it is, what made it false, and which slice fixes it — a finding nobody owns ` +
        `is one that survives the sweep it was written for.`,
    ).toEqual([]);

    // Ids are the addresses later slices use, so a gap or a repeat is a finding that
    // cannot be referred to. Asserted as the exact contiguous run rather than as a
    // count, which would pass with D-07 written twice and D-08 missing.
    expect(FINDINGS.map((finding) => finding.id)).toEqual(
      FINDINGS.map((_, index) => `D-${String(index + 1).padStart(2, "0")}`),
    );
  });

  it("cites_only_lines_that_exist_in_the_tree_it_was_written_against", () => {
    if (!reachable(ANCHOR)) {
      // A shallow clone cannot show a file at a commit it does not have. Stated here
      // rather than silently passing: what this run proved is the shape check above.
      expect(existsSync(join(REPO, SURVEY))).toBe(true);
      return;
    }

    const counts = new Map<string, number | null>();
    const dangling: string[] = [];
    for (const { path, line } of CITATIONS) {
      if (!counts.has(path)) counts.set(path, linesAtAnchor(path));
      const total = counts.get(path)!;
      if (total === null) dangling.push(`${path}:${line} — ${ANCHOR} has no such file`);
      else if (line > total) dangling.push(`${path}:${line} — that file ends at ${total}`);
    }

    expect(
      dangling,
      `A citation in ${SURVEY} points past the end of the file it names, at the very ` +
        `commit the survey says it was written against. Fix the citation, not this ` +
        `test: a reader following it to fix the finding lands nowhere.`,
    ).toEqual([]);
  });

  it("blames_only_commits_this_repository_has", () => {
    if (COMMITS.every((sha) => !reachable(sha)) && !reachable(ANCHOR)) return;

    const missing = COMMITS.filter((sha) => !reachable(sha));
    expect(
      missing,
      `${SURVEY} attributes drift to a commit that is not in this history. A commit ` +
        `nobody can look up is an assertion with no evidence behind it, which is the ` +
        `one thing a survey may not contain.`,
    ).toEqual([]);
  });

  it("reads_enough_of_the_survey_that_an_empty_parse_cannot_pass_as_a_clean_one", () => {
    // Without this, a renamed file or a heading style change would leave all three
    // assertions above comparing two empty lists — and reporting a clean bill of health
    // for a survey nothing read. The floors are well under what the document holds, so
    // they bound a broken parser rather than pinning the survey's size.
    expect(FINDINGS.length).toBeGreaterThanOrEqual(20);
    expect(CITATIONS.length).toBeGreaterThanOrEqual(60);
    expect(COMMITS.length).toBeGreaterThanOrEqual(10);

    // Three that must parse, one per shape the document uses: a repository-root file,
    // a source file under a crate, and a test under `ui/`.
    const paths = new Set(CITATIONS.map((citation) => citation.path));
    expect(paths).toContain("README.md");
    expect(paths).toContain("crates/tervin-core/src/events.rs");
    expect(paths).toContain("ui/src/lib/docs.readme.test.ts");
  });
});
