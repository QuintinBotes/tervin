/**
 * `scripts/test-counts.mjs`, driven as the command it is, and the CI wiring that reads it.
 *
 * Every case here runs the script as a real node process against real tool output — a real
 * `cargo test --no-fail-fast` log and a real `vitest run --reporter=json` report, both
 * produced by running those commands and committed under `scripts/fixtures/` — and reads its
 * exit code and what it printed. Nothing is imported from it and nothing in it is stubbed:
 * it is a command whose whole contract is its exit code and its output, and a test that
 * called a function inside it would miss the two ways it can actually fail a person —
 * exiting zero on a suite that shrank, or reddening a branch that merely added tests.
 *
 * The fixtures and how they were made:
 *
 *   cargo-test.log       `cargo test -p tervin-core -p file-index -p rules-engine
 *                        --no-fail-fast`, complete and unedited: 6 binaries, 131 tests.
 *   cargo-test-red.log   a real `cargo test --no-fail-fast` on a three-test crate, one of
 *                        which panics, so the FAILED line is libtest's own rather than a
 *                        guess at its shape.
 *   vitest-run.json      `vitest run --reporter=json` over two of this repository's test
 *                        files, complete and unedited.
 *
 * A whole-workspace log is not committed because it is 130KB of a number that changes every
 * week, and the arithmetic it would prove is the arithmetic six binaries prove. What the
 * fixtures cannot show is the count of *this* tree, which is the one thing checked here
 * against the committed file rather than against a fixture.
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI —
 * `ci.coverage.test.ts` beside it reaches into `.github/` for the same reason, and
 * `ipc.registered.test.ts` reaches into `crates/`.
 */

import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");
const COMMAND = join(REPO, "scripts", "test-counts.mjs");
const FIXTURES = join(REPO, "scripts", "fixtures");
const COMMITTED = join(REPO, "docs", "test-counts.json");
const WORKFLOW = join(REPO, ".github", "workflows", "ci.yml");

const CARGO_LOG = join(FIXTURES, "cargo-test.log");
const CARGO_RED_LOG = join(FIXTURES, "cargo-test-red.log");
const VITEST_JSON = join(FIXTURES, "vitest-run.json");

const scratch: string[] = [];

/** A directory this test owns, so no case can write over the committed counts file. */
function temporary(): string {
  const dir = mkdtempSync(join(tmpdir(), "tervin-test-counts-"));
  scratch.push(dir);
  return dir;
}

afterEach(() => {
  while (scratch.length > 0) rmSync(scratch.pop()!, { recursive: true, force: true });
});

interface Run {
  status: number;
  output: string;
}

/** The script, run as a process. Both streams are read: a caller cares what it said. */
function run(...args: string[]): Run {
  const result = spawnSync(process.execPath, [COMMAND, ...args], {
    encoding: "utf8",
    cwd: REPO,
  });
  return { status: result.status ?? -1, output: `${result.stdout}${result.stderr}` };
}

interface Half {
  command: string;
  tests: number;
  binaries?: number;
  files?: number;
  shells?: string[];
  machine: string;
  recorded: string;
}

function counts(file: string): Record<string, Half> {
  return JSON.parse(readFileSync(file, "utf8")) as Record<string, Half>;
}

/**
 * The Rust total, summed here independently of the script.
 *
 * Deliberately the arithmetic `docs/TESTING.md`'s numbers were produced by — `grep '^test
 * result:' | awk '{p+=$4}'` — rather than a second call into the script, so the assertion
 * is a comparison of two answers instead of a restatement of one.
 */
function sumTestResultLines(log: string): { tests: number; binaries: number } {
  const lines = readFileSync(log, "utf8")
    .split("\n")
    // The fixture was captured without a TTY so cargo left it uncoloured, but CI sets
    // CARGO_TERM_COLOR: always, which colours the `ok` in the middle of the line.
    .map((line) => line.replace(/\u001b\[[0-9;]*m/g, ""))
    .filter((line) => line.startsWith("test result:"));
  return {
    tests: lines.reduce((total, line) => total + Number(line.split(/\s+/)[3]), 0),
    binaries: lines.length,
  };
}

describe("the Rust half, read off a real cargo log", () => {
  it("the_recorded_total_is_the_sum_of_every_test_result_line", () => {
    const file = join(temporary(), "counts.json");
    const recording = run("--record", "rust", CARGO_LOG, "--counts", file);

    expect(recording.status, recording.output).toBe(0);

    const expected = sumTestResultLines(CARGO_LOG);
    // A fixture that had lost its result lines would make every assertion below pass while
    // proving nothing, so the arithmetic is anchored to a number read once by hand.
    expect(expected).toEqual({ tests: 131, binaries: 6 });
    expect(counts(file).rust).toMatchObject(expected);
  });

  it("a_test_binary_missing_from_the_log_fails_the_check_and_prints_both_numbers", () => {
    const dir = temporary();
    const file = join(dir, "counts.json");
    expect(run("--record", "rust", CARGO_LOG, "--counts", file).status).toBe(0);

    // One binary's result line removed and nothing else touched: exactly what a run that
    // never reached that binary leaves behind.
    const short = join(dir, "cargo-short.log");
    const lines = readFileSync(CARGO_LOG, "utf8").split("\n");
    const at = lines.findIndex((line) => line.startsWith("test result:"));
    expect(at, "the fixture has no test result line to remove").toBeGreaterThan(-1);
    const removed = Number(lines[at]!.split(/\s+/)[3]);
    lines.splice(at, 1);
    writeFileSync(short, lines.join("\n"));

    const checking = run("--check", "rust", short, "--counts", file);

    expect(checking.status, checking.output).not.toBe(0);
    // Both numbers, because a failure that says only "the count is wrong" sends the reader
    // to open two files before they can start thinking about why.
    expect(checking.output).toContain("131 tests");
    expect(checking.output).toContain(`${131 - removed} tests`);
    expect(checking.output).toContain("6 binaries");
    expect(checking.output).toContain("5 binaries");
  });

  it("a_run_that_added_tests_is_above_the_floor_rather_than_failing_it", () => {
    // The reason this is a floor: exact equality would redden every branch that adds a
    // test, and a check that is red by default is a check people route around.
    const dir = temporary();
    const file = join(dir, "counts.json");
    expect(run("--record", "rust", CARGO_LOG, "--counts", file).status).toBe(0);

    const grown = join(dir, "cargo-grown.log");
    const text = readFileSync(CARGO_LOG, "utf8");
    writeFileSync(grown, `${text}\n${text}`);

    const checking = run("--check", "rust", grown, "--counts", file);
    expect(checking.status, checking.output).toBe(0);
    expect(checking.output).toContain("above the floor");
    expect(checking.output).toContain("--record");
  });

  it("a_cargo_run_with_a_failing_test_is_refused_rather_than_counted", () => {
    // A red run's total means nothing: with `--no-fail-fast` the failures are real, and
    // without it the run stopped early and the total is short for a reason that has nothing
    // to do with this floor. Either way the suite is what to fix.
    const file = join(temporary(), "counts.json");
    expect(run("--record", "rust", CARGO_LOG, "--counts", file).status).toBe(0);

    const checking = run("--check", "rust", CARGO_RED_LOG, "--counts", file);
    expect(checking.status, checking.output).not.toBe(0);
    expect(checking.output).toContain("1 failure");

    const recording = run("--record", "rust", CARGO_RED_LOG, "--counts", file);
    expect(recording.status, recording.output).not.toBe(0);
    // And the red run did not become the floor on the way past.
    expect(counts(file).rust!.tests).toBe(131);
  });

  it("a_log_with_no_test_result_line_is_refused_rather_than_counted_as_zero", () => {
    // The compile-failure case. Counting it as zero would put every run above the floor and
    // report a broken build as a healthy suite.
    const dir = temporary();
    const empty = join(dir, "nothing.log");
    writeFileSync(empty, "error[E0433]: failed to resolve: use of undeclared crate\n");

    const checking = run("--check", "rust", empty, "--counts", join(dir, "counts.json"));
    expect(checking.status, checking.output).not.toBe(0);
    expect(checking.output).toContain("test result:");
  });
});

describe("the UI half, read off a real vitest report", () => {
  it("the_recorded_total_is_the_count_the_reporter_reports", () => {
    const file = join(temporary(), "counts.json");
    expect(run("--record", "vitest", VITEST_JSON, "--counts", file).status).toBe(0);

    const report = JSON.parse(readFileSync(VITEST_JSON, "utf8")) as {
      numPassedTests: number;
      testResults: unknown[];
    };
    expect(counts(file).vitest).toMatchObject({
      tests: report.numPassedTests,
      files: report.testResults.length,
    });
  });

  it("a_test_file_that_failed_to_load_puts_the_run_under_the_floor", () => {
    // An import that throws contributes neither tests nor a `testResults` entry, and the
    // rest of the suite stays green — which is why the file count is a floor of its own.
    const dir = temporary();
    const file = join(dir, "counts.json");
    expect(run("--record", "vitest", VITEST_JSON, "--counts", file).status).toBe(0);

    const report = JSON.parse(readFileSync(VITEST_JSON, "utf8")) as {
      numPassedTests: number;
      testResults: { assertionResults: unknown[] }[];
    };
    const dropped = report.testResults.pop()!;
    report.numPassedTests -= dropped.assertionResults.length;
    const partial = join(dir, "vitest-partial.json");
    writeFileSync(partial, JSON.stringify(report));

    const checking = run("--check", "vitest", partial, "--counts", file);
    expect(checking.status, checking.output).not.toBe(0);
    expect(checking.output).toContain("1 fewer file");
  });

  it("terminal_output_in_place_of_the_json_report_is_refused", () => {
    // The mistake `--outputFile.json` exists to prevent, and the one a person makes when
    // they redirect the run's stdout instead.
    const dir = temporary();
    const wrong = join(dir, "vitest.txt");
    writeFileSync(wrong, " Test Files  196 passed (196)\n      Tests  2786 passed (2786)\n");

    const checking = run("--check", "vitest", wrong, "--counts", join(dir, "counts.json"));
    expect(checking.status, checking.output).not.toBe(0);
    expect(checking.output).toContain("not JSON");
  });
});

describe("the counts file", () => {
  it("recording_one_half_leaves_the_other_halfs_floor_untouched", () => {
    // Load-bearing: CI records and checks the two halves in two jobs on two operating
    // systems, so a writer that rewrote the whole file would have each lane delete the
    // other lane's floor.
    const file = join(temporary(), "counts.json");
    expect(run("--record", "rust", CARGO_LOG, "--counts", file).status).toBe(0);
    expect(run("--record", "vitest", VITEST_JSON, "--counts", file).status).toBe(0);

    const both = counts(file);
    expect(both.rust!.tests).toBe(131);
    expect(both.vitest!.tests).toBeGreaterThan(0);

    expect(run("--record", "rust", CARGO_LOG, "--counts", file).status).toBe(0);
    expect(counts(file).vitest).toEqual(both.vitest);
  });

  it("a_recorded_half_carries_the_machine_and_the_date_it_was_seen_on", () => {
    // A bare integer with no provenance is the thing that rotted in the documents this
    // file replaces: three numbers, none of them saying where they came from.
    const file = join(temporary(), "counts.json");
    expect(run("--record", "rust", CARGO_LOG, "--counts", file).status).toBe(0);

    const half = counts(file).rust!;
    expect(half.machine).toMatch(/\S/);
    expect(half.recorded).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(half.command).toContain("--no-fail-fast");
    // Which shells were installed says what the run proved rather than what it counted —
    // a test whose shell is absent skips inside its body and is still counted — so it is
    // recorded beside the number rather than left for a reader to guess at.
    expect(Array.isArray(half.shells)).toBe(true);
  });

  it("a_check_with_no_counts_file_fails_rather_than_passing_against_nothing", () => {
    const checking = run(
      "--check",
      "rust",
      CARGO_LOG,
      "--counts",
      join(temporary(), "counts.json"),
    );
    expect(checking.status, checking.output).not.toBe(0);
    expect(checking.output).toContain("--record");
  });

  it("a_check_of_a_half_that_was_never_recorded_fails", () => {
    const file = join(temporary(), "counts.json");
    expect(run("--record", "rust", CARGO_LOG, "--counts", file).status).toBe(0);

    const checking = run("--check", "vitest", VITEST_JSON, "--counts", file);
    expect(checking.status, checking.output).not.toBe(0);
  });

  it("a_damaged_counts_file_is_an_error_rather_than_an_absent_floor", () => {
    // Reading "cannot parse" as "not recorded yet" would let `--record` write a fresh file
    // over a broken one and take the other half's floor with it.
    const dir = temporary();
    const file = join(dir, "counts.json");
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, "{ this is not json\n");

    for (const mode of ["--check", "--record"]) {
      const attempt = run(mode, "rust", CARGO_LOG, "--counts", file);
      expect(attempt.status, attempt.output).not.toBe(0);
      expect(attempt.output).toContain("not JSON");
    }
    expect(readFileSync(file, "utf8")).toBe("{ this is not json\n");
  });

  it("the_committed_file_records_both_halves_with_their_provenance", () => {
    // The floor this repository actually publishes, as opposed to the fixtures above. It is
    // the one number here that is about this tree, and a half missing its machine or its
    // date is a number nobody can re-derive.
    const published = counts(COMMITTED);
    for (const name of ["rust", "vitest"]) {
      const half = published[name];
      expect(half, `${name} is not recorded in docs/test-counts.json`).toBeDefined();
      expect(half!.tests).toBeGreaterThan(0);
      expect(half!.machine).toMatch(/\S/);
      expect(half!.recorded).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(published.rust!.binaries).toBeGreaterThan(0);
    expect(published.vitest!.files).toBeGreaterThan(0);
  });
});

/**
 * The workflow's command text with comments removed.
 *
 * The same treatment `ci.coverage.test.ts` gives it, and for the same reason: the comments
 * in `ci.yml` name the commands they are about, so a search over the raw file would find
 * `cargo test --workspace` inside the prose explaining why it is not written that way.
 */
function workflowCommands(): string[] {
  return readFileSync(WORKFLOW, "utf8")
    .split("\n")
    .filter((line) => !/^\s*#/.test(line));
}

/**
 * The lines of the one step containing `marker`, from its `- name:` to the next step's.
 *
 * Scoped rather than searched whole, because the claims below are about a step and not
 * about the file: `shell: bash` somewhere else in a 300-line workflow would satisfy a
 * document-wide match while leaving the pipeline it is needed for running without pipefail.
 */
function stepContaining(marker: RegExp): string[] {
  const lines = workflowCommands();
  const at = lines.findIndex((line) => marker.test(line));
  if (at < 0) return [];
  let start = at;
  while (start > 0 && !/^\s*-\s/.test(lines[start]!)) start--;
  let end = at + 1;
  while (end < lines.length && !/^\s*-\s/.test(lines[end]!)) end++;
  return lines.slice(start, end);
}

describe("what CI does with the count", () => {
  it("the_rust_suite_runs_with_no_fail_fast_so_its_total_is_of_a_whole_run", () => {
    // `docs/TESTING.md`: without it, one red binary left four unexecuted and reported 729
    // tests where the truth was 746. A count read off a fail-fast run is wrong by
    // construction, so the flag is part of the gate rather than a nicety beside it.
    const invocations = workflowCommands()
      .map((line) => line.trim())
      .filter((line) => /cargo test\b/.test(line));

    expect(invocations, "no CI step runs `cargo test` at all").not.toEqual([]);

    const failFast = invocations.filter((line) => !/--no-fail-fast\b/.test(line));
    expect(
      failFast,
      `${WORKFLOW} runs cargo test without \`--no-fail-fast\`:\n` +
        `${failFast.map((l) => `  ${l}`).join("\n")}\n` +
        `That stops at the first red binary, so the run reports a smaller suite rather than ` +
        `an interrupted one — which is indistinguishable from the failure the published ` +
        `count exists to catch.`,
    ).toEqual([]);
  });

  it("each_job_checks_the_half_it_can_actually_see", () => {
    // Two jobs on two operating systems, and neither can run the other's suite. A single
    // check would have to be wired into a job that cannot produce half of its input.
    const yaml = workflowCommands().join("\n");
    expect(
      yaml,
      "The rust job runs the suite but never compares its total against docs/test-counts.json, " +
        "so a suite that silently shrank would go green.",
    ).toMatch(/test-counts\.mjs --check rust\b/);
    expect(
      yaml,
      "The ui job runs vitest but never compares its total against docs/test-counts.json.",
    ).toMatch(/test-counts\.mjs --check vitest\b/);
    // The UI half needs a machine-readable report to count, and the default reporter alone
    // writes none. Both, so a red run is still readable in the log.
    expect(yaml).toMatch(/vitest run[^\n]*--reporter=json/);
    expect(yaml).toMatch(/--outputFile\.json=\.\.\/artifacts\/test-counts\/vitest\.json/);
  });

  it("the_rust_job_keeps_the_log_the_check_reads_and_a_red_suite_still_fails", () => {
    // The check reads a file, and the only thing that writes it is the test step. A `cargo
    // test` whose output went nowhere would leave the step after it reading no log at all —
    // and "no log" must not be able to reach the script as "nothing to worry about".
    const step = stepContaining(/cargo test\b/);
    expect(step, "no step in the workflow runs cargo test").not.toEqual([]);
    expect(step.join("\n")).toMatch(/cargo test[^\n]*\|\s*tee[^\n]*cargo\.log/);

    // Without pipefail the pipeline's status is tee's, so a red suite would report success
    // and the count would then be read off a run nobody was told had failed. GitHub sets
    // pipefail only for an explicitly declared bash shell, and only for this step — which
    // is why it is looked for inside the step rather than anywhere in the file.
    expect(
      step.filter((line) => /^\s*shell:\s*bash\s*$/.test(line)),
      "The step that pipes cargo test into tee does not declare `shell: bash`, so pipefail " +
        "is off and a failing suite exits 0 through the pipe.",
    ).toHaveLength(1);
  });
});
