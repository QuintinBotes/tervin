/**
 * `docs/MANUAL-TEST.md` says how much of itself has been done, and this is what stops
 * that number being wishful.
 *
 * The page runs to several hundred checkboxes and nine of them are ticked. Nothing here
 * can make the pass happen — VoiceOver, a 2560px window and three colour judgements
 * deferred to a person's eye are the whole reason the page exists — so what is checkable
 * is narrower and is the part that decays: the summary at the top has to keep agreeing
 * with the boxes below it, and a tick has to keep meaning what the document says a tick
 * means.
 *
 * That second claim is the load-bearing one. The header states that a `[x]` is an item
 * the desktop suite covers, marked *(automated)*, and that everything else is a person's
 * job. An agent tidying this file could tick a box in a minute; the honesty rule makes
 * that the worst available outcome, because an unverified item is fine and an item
 * *claimed* verified is not. So a tick without the marker fails here, and the failure
 * message says so.
 *
 * The third claim arrived with the walkthrough at the top of the page: an ordered path
 * through the book that names every section once, so that a pass can be run without
 * re-deriving which order the stops go in. A path like that is only worth reading while
 * it is complete, and the way it stops being complete is the cheapest edit there is —
 * somebody adds a section and does not add a stop. So the rules below hold the block to
 * the headings rather than to itself: every `## ` heading is named in it, once, or is
 * answered for by name in `NOT_A_STOP` with the reason it is not a stop. An omission is
 * a failure; an exception is an answer, which is the shape `SPECS_IN_THE_CHANGELOG`
 * already uses in `docs.changelog.test.ts`.
 *
 * §11 gets four rules of its own. It is the release checklist, so it is the section where
 * an optimistic edit costs the most, and — unlike the rest of the page — most of what it
 * says can be held against a file rather than against another paragraph: what npm would
 * publish today is in `packaging/npm/package.json`, whether trusted publishing exists is
 * in `.github/workflows/release.yml`, and whether Linux is deferred is in the spec's own
 * heading. Each rule below is anchored on one of those, so that when the underlying fact
 * changes the checklist is *made* to change with it rather than quietly outliving it.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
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

const ROOT = repoRoot();
const DOC = readFileSync(join(ROOT, "docs", "MANUAL-TEST.md"), "utf8");
const LINES = DOC.split("\n");

/** Any file in the repository, by the path a document would write. */
function read(path: string): string {
  return readFileSync(join(ROOT, ...path.split("/")), "utf8");
}

/**
 * Every checkbox item, each as its whole text.
 *
 * Gathered rather than filtered, because an item on this page routinely runs to four
 * lines and the *(automated)* marker is usually on the last of them. A line-by-line read
 * would have reported eight of the nine ticked items as unmarked.
 */
function items(mark: "x" | " ", lines: string[] = LINES): string[] {
  const found: string[] = [];
  let current: string[] | null = null;
  for (const line of lines) {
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

/**
 * One `## N.` section's lines, heading excluded, up to the next section.
 *
 * A missing section throws rather than yielding nothing: every rule below is about what
 * §11 says, and a rule that reads an empty slice passes for the worst possible reason —
 * the section having been renamed out from under it.
 */
function section(number: string): string[] {
  const opens = LINES.findIndex((line) => line.startsWith(`## ${number}.`));
  if (opens < 0) throw new Error(`docs/MANUAL-TEST.md has no §${number} heading`);
  const rest = LINES.slice(opens + 1);
  const closes = rest.findIndex((line) => line.startsWith("## "));
  return closes < 0 ? rest : rest.slice(0, closes);
}

const BEFORE_DISTRIBUTING = section("11");
const RELEASE_ITEMS = [
  ...items("x", BEFORE_DISTRIBUTING),
  ...items(" ", BEFORE_DISTRIBUTING),
];

/**
 * One markdown table's rows, header included, as arrays of cell text.
 *
 * Split on pipes the table did not escape, because the first cell of both tables read
 * below is the `curl … \| sh` route and its name contains one. A plain `split("|")`
 * returns an extra cell for that row alone, which pairs one route with the wrong
 * columns and leaves every assertion here reading the right words in the wrong place.
 */
function tableRows(lines: string[]): string[][] {
  return lines
    .filter((line) => line.startsWith("|") && !/^\|[\s|:-]+\|$/.test(line))
    .map((line) =>
      line
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split(/(?<!\\)\|/)
        .map((cell) => cell.trim()),
    );
}

/**
 * The lines of the first markdown table in a section.
 *
 * §11 holds two: the route table, which every rule below is about, and the digest table that
 * records each checksum against the artefact it was taken over. `tableRows` reads pipes
 * wherever it finds them, so without this the digest rows arrive as routes with no "not
 * observed" cell and the rules fail naming something that is not a route.
 */
function firstTable(lines: string[]): string[] {
  const found: string[] = [];
  for (const line of lines) {
    if (line.startsWith("|")) found.push(line);
    else if (found.length > 0) break;
  }
  return found;
}

/** The route names in a table's first column, header row dropped. */
function routeNames(lines: string[]): string[] {
  return tableRows(lines)
    .slice(1)
    .map((cells) => cells[0] ?? "");
}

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
    for (const ref of ["§10b", "§10g", "§10o", "§10p", "§10q"]) {
      expect(DOC, `the unverified-exit table points at ${ref}`).toContain(ref);
    }
    for (const heading of ["## 10g.", "## 10o.", "## 10p.", "## 10q."]) {
      expect(DOC, `${heading} is named in the table above and is not in the document`).toContain(
        heading,
      );
    }
  });
});

describe("the release checklist tracks the files it is a checklist about", () => {
  it("ticks_nothing_in_a_section_no_suite_can_reach", () => {
    // The anchor is the desktop suite itself. Every spec under `tests/e2e/` drives the
    // app this tree builds; not one of them downloads a `.dmg`, runs `install.sh` or
    // calls `npx tervin`, so there is nothing in §11 a tick could honestly mean. If a
    // spec ever does install from a release artefact this rule is the wrong rule and
    // should be rewritten — which is why it fails loudly on that too rather than
    // quietly starting to allow ticks.
    const dir = join(ROOT, "tests", "e2e");
    const suite = readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
      .map((entry) => ({ name: entry.name, text: read(`tests/e2e/${entry.name}`) }));
    const installs = suite.filter(({ text }) => /install\.sh|npx tervin|\.dmg\b/.test(text));
    expect(
      installs.map(({ name }) => name),
      `A spec under tests/e2e/ names an install route. The rule below says §11 can tick ` +
        `nothing because nothing automated reaches a shipped artefact, and that reason ` +
        `has just stopped being true — decide what the suite now proves before it ticks.`,
    ).toEqual([]);

    expect(
      items("x", BEFORE_DISTRIBUTING),
      `A box in §11 is ticked. Every item there needs an artefact that was downloaded, ` +
        `a machine that has never run Tervin, or a decision a person makes — and the ` +
        `desktop suite runs this tree's own build. A tick here would claim an install ` +
        `route works on the strength of a test that never installed anything.`,
    ).toEqual([]);
  });

  it("carries_an_evidence_row_for_every_route_the_readme_offers", () => {
    // Two lists that must not disagree, and the second is the one that decays. README's
    // table is what a reader picks a route from; §11's is what somebody actually ran.
    // A route added to README and not here reads as tested when nobody touched it, and a
    // row here for a route README no longer offers is evidence about nothing. The cells
    // are compared as written, so the route names stay copyable from one to the other.
    const readme = read("README.md");
    const offers = readme.slice(readme.indexOf("### Every route, and what each costs you"));
    const offered = routeNames(offers.split("\n"));
    expect(
      offered.length,
      "README's route table is gone or was reworded, so there is nothing to hold §11 to",
    ).toBeGreaterThan(0);

    expect(
      routeNames(firstTable(BEFORE_DISTRIBUTING)),
      `§11's evidence table and README's route table name different routes. Every route ` +
        `the README offers needs a row saying what version it delivered and what was not ` +
        `observed — a route with no row has not been checked, whatever the README implies ` +
        `by listing it.`,
    ).toEqual(offered);
  });

  it("says_per_route_what_was_not_observed_rather_than_leaving_a_cell_empty", () => {
    // The column that makes the table honest rather than a scorecard. Every route here
    // ends somewhere short of a window opening on a machine that has never run Tervin,
    // and the table is only worth reading if each row says where it stopped. An empty
    // cell reads as "nothing left", which is the one thing no row can claim.
    const rows = tableRows(firstTable(BEFORE_DISTRIBUTING)).slice(1);
    const silent = rows.filter((cells) => (cells[3] ?? "").length === 0);
    expect(
      silent.map((cells) => cells[0]),
      `A route row leaves the "not observed" column empty. Every one of these routes was ` +
        `driven from a temporary prefix and none of them was launched, so there is always ` +
        `something left — name it, or the row claims the route is finished.`,
    ).toEqual([]);

    const unversioned = rows.filter((cells) => (cells[1] ?? "").length === 0);
    expect(
      unversioned.map((cells) => cells[0]),
      `A route row does not say what version arrived. That column is the point of the ` +
        `table: a route that works mechanically and delivers something months old is a ` +
        `route described misleadingly.`,
    ).toEqual([]);
  });

  it("quotes_the_digests_the_packaging_files_pin_so_a_release_forces_a_re_run", () => {
    // Anchored on the two files a release rewrites. §11 records the digests it verified
    // by hand — the cask's DMG and the formula's source tarball — and the moment either
    // is bumped the recorded evidence is about an artefact nobody downloaded. Holding the
    // literals against the files makes that a failure rather than a stale paragraph.
    const evidence = BEFORE_DISTRIBUTING.join("\n");
    for (const [file, path] of [
      ["Casks/tervin.rb", "Casks/tervin.rb"],
      ["Formula/tervin.rb", "Formula/tervin.rb"],
    ] as const) {
      const pinned = /^\s*sha256 "([0-9a-f]{64})"/m.exec(read(path));
      expect(pinned, `${file} no longer pins a sha256 this rule can read`).not.toBeNull();
      expect(
        evidence,
        `§11 records install-route evidence gathered against a different artefact than ` +
          `${file} now pins. Re-run the route against the new release and record what ` +
          `arrived; do not edit the digest to match, because the digest is the record of ` +
          `what was downloaded.`,
      ).toContain(pinned![1]);
    }
  });

  it("names_the_version_npm_would_publish_today_rather_than_the_2fa_block_that_is_gone", () => {
    // Two anchors, because the box makes two claims. The first is that credentials are no
    // longer what blocks the route: the `npm` job publishes over OIDC, so a checklist
    // still telling somebody to log in and turn off 2FA would be sending them at a
    // problem that was solved in 96c388a. The second is that *order* is what blocks it,
    // and the evidence for that is a version — the package is pinned to a release older
    // than the work, so publishing it early ships that version. Asserting the pinned
    // version appears means bumping the package forces the box to be re-read.
    const workflow = read(".github/workflows/release.yml");
    const npmJob = workflow.slice(workflow.indexOf("\n  npm:"));
    const scoped = npmJob.slice(0, npmJob.indexOf("\n  homebrew:"));
    // A whole line and not a substring. Two comments inside this job explain the OIDC
    // fallback and quote `id-token: write` while doing it, so a `toContain` went on
    // passing after the grant itself was deleted — an anchor that read the explanation
    // rather than the permission.
    expect(
      /^\s+id-token:\s+write\s*$/m.test(scoped),
      `the npm job in release.yml no longer grants id-token: write, so trusted ` +
        `publishing is gone and the credentials story this rule assumes has changed`,
    ).toBe(true);

    const superseded = [/\b2fa\b/i, /npm\s+login\b/i, /\b403\b/];
    const stale = RELEASE_ITEMS.filter((item) => superseded.some((shape) => shape.test(item)));
    expect(
      stale,
      `§11 describes npm as blocked on a login or on 2FA. It is not: the owner is ` +
        `logged in, the name is free, and release.yml publishes over OIDC. What is left ` +
        `is the ordering — cut the release, point the package at it, then publish.`,
    ).toEqual([]);

    const pinned = JSON.parse(read("packaging/npm/package.json")).version as string;
    const names = RELEASE_ITEMS.filter((item) => item.includes(pinned));
    expect(
      names.length,
      `packaging/npm/package.json is pinned to ${pinned} and §11 does not say so. That ` +
        `version is the whole reason the box exists: publishing before a release is cut ` +
        `hands the caller ${pinned}. If the pin has moved, rewrite the box for what the ` +
        `package would deliver now rather than deleting the number.`,
    ).toBeGreaterThan(0);
  });

  it("records_linux_as_deferred_rather_than_as_an_artifact_that_will_never_arrive", () => {
    // Anchored on the spec's own heading. While `10-linux.md` is DEFERRED, a box asking
    // for a Linux artifact is one that can never go green, and a checklist carrying a box
    // like that is one people learn to read past. So the rule is not "mention Linux": it
    // is that every mention of Linux in §11 is a mention of the deferral.
    const spec = read("docs/v1/specs/10-linux.md");
    expect(
      spec.split("\n")[0],
      `docs/v1/specs/10-linux.md is no longer headed DEFERRED. If Linux is back on the ` +
        `road to 1.0 then §11 needs a box for its artifact, and this rule is obsolete.`,
    ).toContain("DEFERRED");

    const mentions = RELEASE_ITEMS.filter((item) => /\bLinux\b/.test(item));
    expect(
      mentions.length,
      `§11 says nothing about Linux. Silence reads as an oversight rather than as a ` +
        `decision, and a reader is left to work out for themselves whether the missing ` +
        `artifact was forgotten. Record the position: deferred on 2026-08-16, not pending.`,
    ).toBeGreaterThan(0);
    expect(
      mentions.filter((item) => !/\bdeferred\b/i.test(item)),
      `A §11 box names Linux without naming the deferral, so it reads as work that is ` +
        `owed. Nothing on the Linux side is half-built and nothing is scheduled; the ` +
        `only true thing to check is that the documents still say so.`,
    ).toEqual([]);
  });

  it("keeps_the_schema_question_open_here_while_the_readme_keeps_it_open_there", () => {
    // The one rule where the anchor is another document, and deliberately so: the box
    // exists to stop README's pre-1.0 warning being *inherited* into 1.0 by nobody
    // deciding. The moment README stops warning, the position has been taken and this
    // rule has no work left — so it reads README first and only then holds §11 to it.
    const warns = /pre-1\.0 schema is a moving target/i.test(read("README.md"));
    expect(
      warns,
      `README.md no longer warns that the schema is a moving target. If that is because ` +
        `the position was decided, say which way in §11's box and delete this rule; if ` +
        `the sentence was simply reworded, point this rule at the new wording.`,
    ).toBe(true);

    const decisions = RELEASE_ITEMS.filter((item) => /\bschema\b/i.test(item));
    expect(
      decisions.length,
      `README.md warns that the SQLite schema moves, and §11 does not make anybody ` +
        `decide whether that is still true at 1.0. A warning that survives a major ` +
        `version because nobody looked at it is the drift this whole spec is about.`,
    ).toBe(1);
    expect(
      items(" ", BEFORE_DISTRIBUTING).filter((item) => /\bschema\b/i.test(item)),
      `the schema box is ticked, and no automated lane can take a decision about what a ` +
        `1.0 promises about stored data`,
    ).toHaveLength(1);
  });
});

/**
 * The two lines that fence the walkthrough, and the block between them flattened to one
 * line.
 *
 * Anchored on the markers rather than on the heading above them, and it throws when
 * either is missing for the same reason `section()` throws: a scan that comes back empty
 * passes every rule that reads it, and the way it comes back empty is somebody rewording
 * the prose around it.
 *
 * Flattened because the block wraps at the document's own column and a section's name is
 * routinely broken across two lines — `§3c Universal search, at speed and\nagainst real
 * history` is one reference, not two halves of nothing. Every name below is matched as a
 * literal, so the text it is matched against can hold no line breaks.
 */
const WALKTHROUGH_OPENS = "<!-- walkthrough:start -->";
const WALKTHROUGH_CLOSES = "<!-- walkthrough:end -->";

function walkthroughBlock(): string {
  const opens = DOC.indexOf(WALKTHROUGH_OPENS);
  const closes = DOC.indexOf(WALKTHROUGH_CLOSES, opens + 1);
  if (opens < 0 || closes < 0) {
    throw new Error(
      `docs/MANUAL-TEST.md has no ${WALKTHROUGH_OPENS} … ${WALKTHROUGH_CLOSES} pair, so ` +
        `there is no walkthrough to hold the page to`,
    );
  }
  return DOC.slice(opens + WALKTHROUGH_OPENS.length, closes);
}

const WALKTHROUGH = walkthroughBlock().replace(/\s+/g, " ").trim();

/** The walkthrough's stops, each as one flattened numbered item. */
function stops(): string[] {
  const found: string[] = [];
  let current: string[] | null = null;
  for (const line of walkthroughBlock().split("\n")) {
    if (/^\d+\. /.test(line)) {
      if (current) found.push(current.join(" "));
      current = [line];
    } else if (current) {
      current.push(line.trim());
    }
  }
  if (current) found.push(current.join(" "));
  return found.map((stop) => stop.replace(/\s+/g, " ").trim());
}

/** Every `## ` heading, as the text after the marker. */
const HEADINGS = LINES.filter((line) => line.startsWith("## ")).map((line) => line.slice(3).trim());

/** The headings that are sections of the book: `## 4d. Notebooks` → `4d` and `Notebooks`. */
const SECTIONS = HEADINGS.map((heading) => /^(\d[\da-z]*)\.\s+(.*)$/.exec(heading))
  .filter((match): match is RegExpExecArray => match !== null)
  .map((match) => ({ label: match[1]!, name: match[2]!, ref: `§${match[1]} ${match[2]}` }));

/**
 * Every numbered heading at any level, which is what a `§` in the walkthrough may name.
 *
 * Two levels rather than one, because §8's approval banner is a `###` inside §8 and the
 * walkthrough has to be able to say where it is answered. A `##` heading is a stop; a
 * `###` under one is a place inside a stop, and both are real destinations.
 */
const HEADED = new Set(
  LINES.flatMap((line) => {
    const match = /^#{2,4}\s+(\d[\da-z]*)\./.exec(line);
    return match ? [match[1]!] : [];
  }),
);

/**
 * The `## ` headings the walkthrough does not name, and the answer for each.
 *
 * Keyed by the start of the heading, because one of them carries a count that moves every
 * time a box is added and a key that held the whole line would go stale on an edit that
 * has nothing to do with this rule. A key that matches no heading fails, so an answer
 * cannot outlive the thing it was answering; a numbered section can never be a key, since
 * a section of the book is a stop by definition and the walkthrough is the claim that it
 * is reachable.
 */
const NOT_A_STOP: Record<string, string> = {
  "Status of this pass":
    "a reading of the page rather than a step on it — it reports how much of the book " +
    "has been done, which is the one thing a person running the book cannot do by " +
    "running it",
  "Before you start":
    "the two commands that build the window every stop is run in. The walkthrough starts " +
    "where they leave off and does not repeat them",
  "The order to run this in":
    "the walkthrough itself. A path cannot be a stop on the path",
};

describe("the walkthrough is the whole page and not part of it", () => {
  it("names_every_section_of_the_page_in_the_walkthrough_exactly_once", () => {
    // The claim the block makes about itself, held against the headings rather than
    // against the block. A section added without a stop is the cheap edit this rule
    // exists for: the walkthrough goes on reading like a complete path while one section
    // of the book has quietly dropped out of it, and the reader who finds out is the one
    // running the pass. Names are matched in full, so renaming a section fails here too —
    // a stop pointing at a heading that has been reworded is a stop pointing at nothing.
    const missing = SECTIONS.filter(({ ref }) => !WALKTHROUGH.includes(ref)).map(({ ref }) => ref);
    expect(
      missing,
      `A section of this page is named in no stop of the walkthrough. Either give it a ` +
        `stop — the sections are listed in each stop as \`§<label> <heading text>\`, ` +
        `copied from the heading — or, if it is genuinely not a step in a pass, add it to ` +
        `NOT_A_STOP with the reason. Leaving it out silently is what the block was ` +
        `written to stop.`,
    ).toEqual([]);

    const twice = SECTIONS.filter(({ ref }) => WALKTHROUGH.split(ref).length > 2).map(
      ({ ref }) => ref,
    );
    expect(
      twice,
      `A section is named in two stops. The walkthrough's whole claim is that it touches ` +
        `every section once — a section in two places is an hour of somebody's evening ` +
        `spent twice, or two stops each assuming the other did it.`,
    ).toEqual([]);
  });

  it("points_at_no_section_this_page_does_not_have", () => {
    // The other direction, and the one that catches a renumbering. Rule above notices
    // that §4d is unreferenced; this one notices that the stop is still pointing at the
    // old label, which is the difference between "add a stop" and "fix the stop you have".
    const citations = [...WALKTHROUGH.matchAll(/§(\d[\da-z]*)/g)].map((match) => match[1]!);
    // The floor, derived rather than typed: every `§` in the block is one the scan below
    // read. A regex that stopped matching would leave `dangling` empty and this rule green
    // for the one reason it must never be green — having looked at nothing.
    expect(
      citations.length,
      `the scan no longer reads every § in the walkthrough, so the rule below is passing ` +
        `on the references it happened to see rather than on all of them`,
    ).toBe((WALKTHROUGH.match(/§/g) ?? []).length);

    const dangling = [...new Set(citations)].filter((label) => !HEADED.has(label));
    expect(
      dangling.map((label) => `§${label}`),
      `The walkthrough sends a reader to a section this page does not have. A renumbered ` +
        `or deleted section takes every pointer to it with it, and a pointer that resolves ` +
        `to nothing is worse here than in prose: this block is the only place that claims ` +
        `to be a complete route through the book.`,
    ).toEqual([]);
  });

  it("answers_by_name_for_every_heading_it_leaves_out_and_for_no_heading_that_is_gone", () => {
    // An exception is an answer and an omission is not. The shape is
    // `SPECS_IN_THE_CHANGELOG`'s: a reason per exception, checked to still be about
    // something, so that the list cannot become the place a heading goes to be forgotten.
    // Numbered sections are the rule above's job and cannot be excused at all, so what is
    // left here is the front matter: the headings that are on the page without being steps
    // through it. Every one of them needs an answer, or the block reads as a complete path
    // over a page that has grown something the path does not cross.
    const notSections = HEADINGS.filter((heading) => !/^\d[\da-z]*\.\s/.test(heading));
    const silent = notSections.filter(
      (heading) => !Object.keys(NOT_A_STOP).some((key) => heading.startsWith(key)),
    );
    expect(
      silent,
      `A \`## \` heading on this page is neither a numbered section nor answered for in ` +
        `NOT_A_STOP. If it is a step in a pass, number it and give it a stop; if it is not, ` +
        `say so there and say why. Being in neither reads as a complete walkthrough over a ` +
        `page the walkthrough does not cover.`,
    ).toEqual([]);

    const unreasoned = Object.entries(NOT_A_STOP)
      .filter(([, reason]) => reason.trim().length === 0)
      .map(([key]) => key);
    expect(
      unreasoned,
      `A heading is excused from the walkthrough with no reason written beside it, which ` +
        `is an omission wearing an exception's clothes.`,
    ).toEqual([]);

    const sections = Object.keys(NOT_A_STOP).filter((key) => /^\d[\da-z]*\./.test(key));
    expect(
      sections,
      `A numbered section of the book is excused from the walkthrough. Sections are what ` +
        `the walkthrough is a path through — including the two that do not thread, which ` +
        `are named in it with the reason rather than left out of it.`,
    ).toEqual([]);

    const stale = Object.keys(NOT_A_STOP).filter(
      (key) => !HEADINGS.some((heading) => heading.startsWith(key)),
    );
    expect(
      stale,
      `NOT_A_STOP answers for a heading this page no longer has. Delete the entry: an ` +
        `answer nobody asked for is the same silence as no answer, one indirection later.`,
    ).toEqual([]);
  });

  it("puts_first_the_section_that_says_it_must_come_first_and_last_the_one_that_is_not_a_stop", () => {
    // The two that do not thread, held to their own sections' reasons rather than to a
    // sentence typed here. §0 says in as many words that it comes before anything else on
    // the page, because a profile answers the first-run question once; §11 says it needs
    // an artefact and a machine, neither of which is the window the rest of the pass runs
    // in. If either section's reason changes, this fails and the walkthrough gets re-read
    // rather than going quietly out of date.
    const walked = stops();
    expect(walked.length, "the walkthrough has no numbered stops in it").toBeGreaterThan(1);

    expect(
      section("0").join(" "),
      `§0 no longer claims the front of the page, so the walkthrough's reason for opening ` +
        `on it is somebody's memory rather than the section's own words`,
    ).toContain("Do this before anything else on this page");
    const first = SECTIONS.find(({ label }) => label === "0")!;
    expect(
      walked[0],
      `The walkthrough's first stop is not §0. A profile writes the \`onboarding\` row the ` +
        `moment the flow is skipped or finished, so any stop placed before it spends the ` +
        `only first run that profile has.`,
    ).toContain(first.ref);

    const errand = section("11").join(" ").replace(/\s+/g, " ");
    const last = walked[walked.length - 1]!;
    expect(
      last,
      `The walkthrough's last stop is not §11, which is the one section that is not part ` +
        `of the sitting at all`,
    ).toContain("§11 Before distributing");
    for (const clause of ["built, signed or downloaded", "never run Tervin"]) {
      expect(
        errand,
        `§11 no longer gives "${clause}" as the reason its boxes cannot be run from the ` +
          `window this pass runs in. The walkthrough repeats that reason; re-read both.`,
      ).toContain(clause);
      expect(
        last,
        `The walkthrough files §11 away without §11's own reason — "${clause}". A stop ` +
          `that says a section is somebody else's errand and does not say why reads as an ` +
          `oversight, which is exactly what it is not.`,
      ).toContain(clause);
    }
  });
});
