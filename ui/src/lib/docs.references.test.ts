/**
 * A section reference in the documentation names a section that exists.
 *
 * Spec 05's verification line sent the reader to `docs/MANUAL-TEST.md` §4.7 for the
 * appearance pass. That file runs §1 to §11 and its §4 is Git: the three items named
 * beside the reference — all themes legible, a theme switch while a TUI runs, the tab
 * strip on four sides — are `docs/TESTING.md` §4.7, a different document. Nothing
 * caught it, because a wrong cross-reference reads exactly like a right one until
 * somebody follows it, and the person following it is usually the person who most
 * needs it to work.
 *
 * So this reads every `FILE.md §N` in the repository's Markdown and resolves it. What
 * it can check is a reference written *adjacent* to the file it names, which is the
 * form every real one takes; a bare `§5` is skipped, because whether it means this
 * document or the one two sentences earlier is a judgement rather than a parse, and a
 * scan that guessed would have to be loosened until it caught nothing.
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI —
 * the same reason `ci.coverage.test.ts` beside it reads `.github/`.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { PALETTES } from "../design/themes";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");

/**
 * Directories the walk must not descend into: build output, dependencies, and
 * `.claude`, which holds whole worktree copies of this repository — a document found
 * inside one is a second copy of a file already read rather than a new one to check.
 */
const SKIP = new Set(["node_modules", "target", "ui-dist", "dist", "artifacts", ".git", ".claude"]);

/** Every Markdown file in the repository, as repository-relative paths. */
function markdown(dir: string = REPO, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") && entry.name !== ".github") continue;
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) markdown(path, found);
    else if (entry.name.endsWith(".md")) found.push(relative(REPO, path));
  }
  return found;
}

const FILES = markdown();

/** A file's contents, read once. */
const TEXT = new Map(FILES.map((file) => [file, readFileSync(join(REPO, file), "utf8")]));

/**
 * The section numbers a document defines, taken from its headings.
 *
 * Four heading shapes are in use and all four are read the same way: `## 4. Git`,
 * `### 4.7 The smaller things`, `## 9c. Following the system light/dark setting`,
 * `### 23.7 — Lane 3b`. What matters is the number the heading opens with; the
 * separator after it is the document's own style and is not a claim about anything.
 */
function sections(text: string): Set<string> {
  const found = new Set<string>();
  for (const [, heading] of text.matchAll(/^#{1,6}\s+(.*)$/gm)) {
    const number = /^(\d+[a-z]?(?:\.\d+[a-z]?)*)(?:[.\s—:]|$)/.exec(heading!.trim());
    if (number) found.add(number[1]!);
  }
  return found;
}

/**
 * Where a named document actually is, or null.
 *
 * References name documents the way a person would — `MANUAL-TEST.md` from inside
 * `docs/`, `docs/MANUAL-TEST.md` from a spec — so the name is tried against the
 * referring file's own directory first and then against the three places this
 * repository keeps documentation. Resolution order is deliberate: a name that exists
 * in two of them means the closer one.
 */
function locate(name: string, from: string): string | null {
  const candidates = [
    join(REPO, dirname(from), name),
    join(REPO, name),
    join(REPO, "docs", name),
    join(REPO, "docs", "v1", "specs", name),
  ];
  const hit = candidates.find((path) => existsSync(path));
  return hit ? relative(REPO, hit) : null;
}

interface Reference {
  /** The file the reference is written in. */
  from: string;
  /** The document it names, as written. */
  target: string;
  /** The section number, without its `§`. */
  section: string;
}

/**
 * Every section reference bound to a file name, in one document.
 *
 * Two forms are read. The first is adjacency — `` `docs/TESTING.md` §4 ``, or the same
 * inside a Markdown link — where the file name is the last thing before the `§`. The
 * second is continuation: `§4.1 and §4.7` names one document twice, and only the first
 * of the two is adjacent to it.
 *
 * Everything else is left alone on purpose. `` `README.md` and §5 both record why ``
 * puts a file name close to a `§` that belongs to a different document entirely, and a
 * scan that bound those together would report a defect that is not there — which costs
 * more than the reference it would catch.
 */
function referencesIn(from: string, text: string): Reference[] {
  const found: Reference[] = [];
  for (const match of text.matchAll(/§\s*(\d+[a-z]?(?:\.\d+[a-z]?)*)/g)) {
    const before = text.slice(0, match.index);
    const adjacent = /([A-Za-z0-9_./-]+\.md)`?\)?[\s]*$/.exec(before);
    if (adjacent) {
      found.push({ from, target: adjacent[1]!, section: match[1]! });
      continue;
    }
    // `§4.1 and §4.7`: the same target, named once. Bounded to what fits between two
    // references in one clause, so a `§` a paragraph later cannot inherit a binding.
    const previous = found.at(-1);
    if (previous && /§\s*[\d.a-z]+\s*(?:and|,|or)\s*$/.test(before.slice(-40))) {
      found.push({ from, target: previous.target, section: match[1]! });
    }
  }
  return found;
}

const REFERENCES = FILES.flatMap((file) => referencesIn(file, TEXT.get(file)!));

/** A reference as one line, for the ledger below and for a failure message. */
function describeRef(ref: Reference): string {
  return `${ref.from} → ${ref.target} §${ref.section}`;
}

/** Why a reference did not resolve, or null if it did. */
function unresolved(ref: Reference): string | null {
  const path = locate(ref.target, ref.from);
  if (!path) return `${describeRef(ref)} — no such file`;
  const text = TEXT.get(path) ?? readFileSync(join(REPO, path), "utf8");
  if (sections(text).has(ref.section)) return null;
  return `${describeRef(ref)} — ${path} has no §${ref.section}`;
}

/**
 * References that name a section their target does not have.
 *
 * Seven of these are the mistake spec 05 made and this file was written for: `§4.1`,
 * `§4.3`, `§4.5`, `§4.6` and `§4.7` are sections of `docs/TESTING.md`, whose §4 is the
 * manual checklist, and they are written as sections of `docs/MANUAL-TEST.md`, whose §4
 * is Git. The other three name a number their target never had: `SECURITY.md` numbers no
 * sections at all, and `COMPETITIVE-SPEC.md` runs §3.1 to §3.10 with no §3.12.
 *
 * They are recorded rather than fixed because each belongs to a spec this slice does
 * not own, and a sweep of them is the documentation truth pass, spec 12. The list is
 * asserted to be *exactly* the broken set, so it fails both ways: a new bad reference
 * fails immediately, and so does a fixed one whose line is still here. A ledger that
 * only ever grows is how a known defect becomes a permanent one.
 *
 * **What this cannot catch**, and one case is live: a reference that resolves and is
 * still wrong. `23-e2e-verification.md` cites `docs/MANUAL-TEST.md` §4 meaning the
 * manual checklist, which is `TESTING.md` §4; the manual pass does have a §4, and it is
 * Git. Nothing here can tell a reader landing in the wrong section from one landing in
 * the right one, so this file proves the reference *lands*, never that it lands where
 * the sentence around it says.
 */
const KNOWN_WRONG = [
  "docs/v1/ROADMAP.md → SECURITY.md §5",
  "docs/v1/specs/00-hardening-audit.md → SECURITY.md §5",
  "docs/v1/specs/01-terminal-hygiene.md → docs/MANUAL-TEST.md §4.1",
  "docs/v1/specs/01-terminal-hygiene.md → docs/MANUAL-TEST.md §4.7",
  "docs/v1/specs/08-input-parity.md → docs/MANUAL-TEST.md §4.5",
  "docs/v1/specs/09-daemon.md → docs/MANUAL-TEST.md §4.3",
  "docs/v1/specs/14-terminal-baseline.md → docs/MANUAL-TEST.md §4.1",
  "docs/v1/specs/14-terminal-baseline.md → docs/MANUAL-TEST.md §4.6",
  "docs/v1/specs/16-tasks-and-deck.md → COMPETITIVE-SPEC.md §3.12",
  "docs/v1/specs/17-universal-search.md → docs/MANUAL-TEST.md §4.5",
];

describe("section references in the documentation", () => {
  it("names_a_section_that_exists_except_the_ones_recorded_as_wrong", () => {
    const broken = REFERENCES.map(unresolved)
      .filter((problem): problem is string => problem !== null)
      // The reason is for the reader of a failure; the ledger holds the reference.
      .map((problem) => problem.slice(0, problem.indexOf(" — ")));

    expect(
      [...new Set(broken)].sort(),
      `A cross-reference names a section its target does not have. The reference is ` +
        `the thing to fix, not this list: a reader following it lands in the wrong ` +
        `document and reads a checklist that is not the one the spec meant. If you ` +
        `fixed one of the recorded ones, delete its line here.`,
    ).toEqual([...KNOWN_WRONG].sort());
  });

  it("reads_enough_references_that_a_broken_scan_cannot_pass_as_a_clean_one", () => {
    // Without this, a path mistake or a regex that matches nothing makes the assertion
    // above compare two empty lists — and reports a clean bill of health for a scan
    // that read no documents at all.
    expect(FILES.length).toBeGreaterThan(20);
    expect(REFERENCES.length).toBeGreaterThan(25);

    // Three that must resolve, one per heading shape the parser has to handle:
    // `## 9c. …` with a letter, `### 3.6 …` with a dotted number, `## 2. …` plain.
    const resolved = REFERENCES.filter((ref) => unresolved(ref) === null).map(describeRef);
    expect(resolved).toContain("docs/TESTING.md → MANUAL-TEST.md §9c");
    expect(resolved).toContain("docs/DESIGN.md → COMPETITIVE-SPEC.md §3.6");
    expect(resolved).toContain("docs/TESTING.md → MANUAL-TEST.md §2");
  });

  it("resolves_the_manual_pass_this_spec_sends_a_reader_to", () => {
    // The reference this file exists because of. It is asserted by name rather than
    // left to the sweep above, because the spec is verified by a person following it.
    const spec = TEXT.get(join("docs", "v1", "specs", "05-profiles-appearance.md"));
    expect(spec, "spec 05 has moved").toBeDefined();

    const refs = referencesIn("docs/v1/specs/05-profiles-appearance.md", spec!);
    const manual = refs.filter((ref) => ref.target.endsWith("MANUAL-TEST.md"));
    expect(manual.length, "spec 05 no longer points at a manual pass at all")
      .toBeGreaterThan(0);
    expect(manual.map((ref) => ref.section)).toContain("9a");
    expect(manual.map(unresolved).filter((problem) => problem !== null)).toEqual([]);
  });
});

/**
 * Counts of the shipped theme set, stated in prose.
 *
 * Only the forms "all N themes" and "the N themes" are read, and that is the whole
 * check: those are how a document names the set that ships, while a bare "two themes"
 * is as likely to be Paper Chrome's two chrome themes or a light/dark pair. Prose that
 * counts them any other way — `ROADMAP.md`'s "fifteen shipped ones" — is not reachable
 * from here and goes stale unwatched. Saying so is cheaper than a regex that guesses.
 */
const WORDS = new Map([
  ["ten", 10],
  ["eleven", 11],
  ["twelve", 12],
  ["thirteen", 13],
  ["fourteen", 14],
  ["fifteen", 15],
  ["sixteen", 16],
  ["seventeen", 17],
  ["eighteen", 18],
  ["nineteen", 19],
  ["twenty", 20],
]);

describe("what the documentation says ships", () => {
  it("counts_the_themes_the_picker_actually_offers", () => {
    const stated: string[] = [];
    for (const [file, text] of TEXT) {
      // Emphasis and code spans are removed first: a count is as likely to be written
      // `**all fifteen themes**` as plainly, and the markup is not part of the claim.
      const plain = text.replace(/[*`]/g, "");
      for (const [, count] of plain.matchAll(/\b(?:all|the)\s+([\w]+)\s+themes\b/gi)) {
        const value = WORDS.get(count!.toLowerCase()) ?? Number(count);
        if (Number.isNaN(value)) continue;
        if (value !== PALETTES.length) stated.push(`${file}: "${count} themes"`);
      }
    }

    expect(
      stated,
      `A document states a theme count that design/themes.ts does not ship. The ` +
        `count in the code is the authority — a sixteenth theme is a real change and ` +
        `every sentence that counts them has to move with it.`,
    ).toEqual([]);
  });

  it("finds_the_counts_it_is_meant_to_be_checking", () => {
    // The same trap as the scan above: a rewording that puts every count out of reach
    // of the pattern would leave the assertion true and empty.
    const counted = [...TEXT.values()]
      .map((text) => [...text.replace(/[*`]/g, "").matchAll(/\b(?:all|the)\s+([\w]+)\s+themes\b/gi)])
      .flat();
    expect(counted.length).toBeGreaterThanOrEqual(4);
  });
});

/**
 * Every shipped document is reachable from the two lists that lead a reader into `docs/`.
 *
 * The README's `## Documentation` list is where a stranger finds them and CLAUDE.md's
 * `## Further reading` is where an agent does, and neither has ever been held to the
 * directory. What that cost is measured rather than imagined: the drift survey's D-05
 * records the README's list naming seven of twelve, and says five of them "have been
 * missing since the list was written, which is the 'not new' half of the argument for a
 * guard"; D-25 records `EXTENSIBILITY.md` and `UNIVERSAL-INPUT.md` reachable from one
 * document only. Both were corrected in prose, and a prose correction is a fix for the
 * twelve that exist rather than for the thirteenth — which is how the five went missing
 * the first time.
 *
 * Only the top level of `docs/`. `docs/v1/` holds specifications and research: those are
 * a programme's working papers, they are reached from the specification that owns them,
 * and a list of eighty of them in the README would be the file listing a product tour
 * must not become.
 *
 * There is deliberately no exemption table yet. A document that genuinely belongs in one
 * list and not the other has not appeared, and an empty table is a hole with a lid on it;
 * the first real case can add one with its reason, which is the shape every other excuse
 * in this repository takes.
 */
describe("the two lists that lead a reader into docs/", () => {
  /** Every document at the top level of `docs/`, as the lists would link it. */
  const SHIPPED = readdirSync(join(REPO, "docs"), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => `docs/${entry.name}`)
    .sort();

  /**
   * The text under `heading`, to the next heading of the same level or the end.
   *
   * Scoped to the section rather than the whole file, because both documents mention
   * `docs/DESIGN.md` in passing several times, and a mention in a paragraph is not a
   * reader being told the document exists.
   */
  function listUnder(file: string, heading: string): string {
    const text = readFileSync(join(REPO, file), "utf8");
    const start = text.indexOf(`\n${heading}\n`);
    expect(start, `${file} no longer has a section headed "${heading}"`).toBeGreaterThan(-1);
    const rest = text.slice(start + heading.length + 1);
    const end = rest.indexOf(`\n${heading.split(" ")[0]} `);
    return end === -1 ? rest : rest.slice(0, end);
  }

  it("names_every_document_in_docs_and_none_that_is_not_there", () => {
    expect(SHIPPED.length, "docs/ holds no documents at all, which cannot be right").toBeGreaterThan(8);

    const lists = [
      ["README.md", "## Documentation"],
      ["CLAUDE.md", "## Further reading"],
    ] as const;

    const unreachable = lists.flatMap(([file, heading]) => {
      const list = listUnder(file, heading);
      return SHIPPED.filter((doc) => !list.includes(doc)).map((doc) => `${file} does not link ${doc}`);
    });

    expect(
      unreachable,
      `A document in docs/ is not linked from one of the two lists that lead a reader ` +
        `into that directory. A document nobody is told about is a document nobody ` +
        `reads, and the argument in it goes on being rediscovered — which is what these ` +
        `files are for. Add the line, with the sentence a reader needs to decide whether ` +
        `to open it.`,
    ).toEqual([]);
  });
});
