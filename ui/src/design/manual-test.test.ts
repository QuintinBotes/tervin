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
