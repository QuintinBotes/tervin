#!/usr/bin/env node
/**
 * The published test counts, generated from a real run instead of typed into a document.
 *
 * `docs/v1/specs/12-docs-truth.md` §12.1 asks for one source of truth for the numbers,
 * because three documents published three different totals and `docs/TESTING.md` tells a
 * verifier to treat a *lower* count as a failure signal. A stale published number turns a
 * working suite into a false alarm, and a false alarm people meet often enough is a check
 * they stop reading.
 *
 * The precedent is `ui/src/lib/readership-matrix.json`: one generated file, committed, with
 * both sides asserting against it so neither can drift alone. Same shape here —
 * `docs/test-counts.json` is written by `--record` and read by `--check`, and any document
 * that wants a number cites that file.
 *
 * Three decisions worth the words:
 *
 * **Two halves, recorded separately.** `.github/workflows/ci.yml` runs the Rust suite on
 * `macos-14` and the UI suite on `ubuntu-latest`. No job has both, so no job can record
 * both, and a single "total tests" field would be a number nothing ever observes in one
 * sitting. Each half therefore carries its own machine and date.
 *
 * **A floor, not an equality.** Exact equality reddens every branch that adds a test, which
 * is a check people learn to route around — they would regenerate the file to make CI shut
 * up, which is the opposite of the point. A lower total is the alarm, exactly as
 * `docs/TESTING.md` already argues in prose: it means a suite was skipped, a file failed to
 * load, or a binary never ran. Raising the floor is `--record`, a deliberate act with a
 * diff.
 *
 * **This never runs a suite.** CI already runs both, and running them again would double
 * the slowest lane in the repository. It reads what a run left behind: a `cargo test` log,
 * or the file `vitest run --reporter=json` wrote.
 *
 * The Rust log has to come from `--no-fail-fast`. Without it `cargo test` stops at the
 * first binary that fails and never runs the rest, so the total reads as a smaller suite
 * rather than as an interrupted one — `docs/TESTING.md` records the case that caught this
 * out, where one red binary left four unexecuted and reported 729 tests where the truth was
 * 746. A count read off a fail-fast run is a wrong number by construction, which is why
 * `--check` refuses a log containing failures at all rather than comparing its total.
 *
 * Exit codes: 0 the run is at or above the floor, 1 it is below it, 2 the input cannot be
 * read as a count or the arguments are wrong.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The generated file. `--counts` overrides it, which is the seam the tests drive. */
const DEFAULT_COUNTS = path.join(repoRoot, "docs", "test-counts.json");

/**
 * The column this command's prose wraps at, matching `scripts/e2e-baseline.mjs`.
 *
 * 88 because the widest thing printed unwrapped is a recorded line — `  recorded   1601
 * tests, across 66 binaries, on Darwin 25.6.0 arm64, 2026-08-17` at 77 columns — and a wrap
 * under that would fold the pair of numbers this command exists to show.
 */
const WRAP = 88;

/**
 * Shells the workspace's tests reach for, recorded beside the count.
 *
 * Not because their absence lowers it. `shell-integration` returns early from *inside* the
 * test when the shell it needs is missing, so libtest counts it as passed and the total is
 * unchanged — `docs/TESTING.md` §2 records the observation, on a machine with no `pwsh`.
 * What their absence changes is what the run proved: a floor recorded where `nu` was not
 * installed is a floor whose nushell tests never executed, and that is worth reading beside
 * the number rather than inferring later.
 *
 * Recorded as provenance, never as a gate: nothing here decides anything on the strength of
 * a binary being on PATH.
 */
const SHELLS_THE_TESTS_NEED = ["bash", "fish", "nu", "pwsh", "zsh"];

const usage = [
  "usage: node scripts/test-counts.mjs --record <half> <file>",
  "       node scripts/test-counts.mjs --check  <half> <file>",
  "",
  "  <half>       rust or vitest",
  "  <file>       rust:   a log of `cargo test --workspace --no-fail-fast`",
  "               vitest: the file `vitest run --reporter=json --outputFile.json=…` wrote",
  "  --counts F   read and write F instead of docs/test-counts.json",
  "",
  "Produce the two inputs the way CI does:",
  "",
  "  mkdir -p artifacts/test-counts",
  "  cargo test --workspace --no-fail-fast 2>&1 | tee artifacts/test-counts/cargo.log",
  "  pnpm exec vitest run --reporter=default --reporter=json \\",
  "    --outputFile.json=../artifacts/test-counts/vitest.json",
  "",
  "The vitest path is relative to ui/, which is the vitest root.",
].join("\n");

function main(argv) {
  const args = parseArgs(argv);
  if (args.error !== undefined) {
    console.error(`test-counts: ${args.error}\n\n${usage}`);
    return 2;
  }

  const half = HALVES[args.half];
  let observed;
  let counts;
  try {
    observed = half.read(args.file);
    // Read before recording as well as before checking. A counts file that has been hand
    // edited into invalid JSON must not be silently replaced by a fresh one — that would
    // drop the other half's floor, which is the one thing the writer below is careful not
    // to do.
    counts = readCounts(args.counts);
  } catch (e) {
    console.error(paragraph(`test-counts: ${e.message}`));
    return 2;
  }

  return args.mode === "record"
    ? record(args, half, observed, counts)
    : check(args, half, observed, counts);
}

/**
 * Raise (or knowingly lower) this half's floor to what the run reported.
 *
 * The other half is read and written back untouched. The Rust job cannot see the UI suite
 * and the UI job cannot see the Rust one, so a recorder that wrote the whole file would
 * have each CI lane delete the other lane's floor.
 */
function record(args, half, observed, counts) {
  if (observed.failed > 0) {
    console.error(
      paragraph(
        `test-counts: this run reported ${observed.failed} failure${plural(observed.failed)}, ` +
          `so its total is not a count of a passing suite and recording it would publish a ` +
          `floor no green run has ever reached. Fix the failures and record again.`,
      ),
    );
    return 1;
  }

  const existing = counts ?? {};
  const previous = existing[args.half];
  const entry = {
    command: half.command,
    ...observed.counted,
    machine: machine(),
    // Date rather than timestamp: this file changes when somebody records it, and a time of
    // day in the diff would imply a precision the number does not have.
    recorded: new Date().toISOString().slice(0, 10),
  };

  // `how` first, then the halves in a fixed order, so re-recording one half never reorders
  // the file and a diff shows only the numbers that moved.
  const next = { how: HOW };
  for (const name of Object.keys(HALVES)) {
    const value = name === args.half ? entry : existing[name];
    if (value !== undefined) next[name] = value;
  }

  fs.mkdirSync(path.dirname(args.counts), { recursive: true });
  fs.writeFileSync(args.counts, `${JSON.stringify(next, null, 2)}\n`);

  console.log(`Recorded the ${half.name} half in ${short(args.counts)}.\n`);
  console.log(`  ${describe(entry, half)}`);
  if (previous !== undefined) {
    console.log(`  was        ${describe(previous, half)}`);
    const moved = entry.tests - previous.tests;
    console.log(
      `\n${
        moved > 0
          ? paragraph(`The floor rises by ${moved}. Commit ${short(args.counts)}.`)
          : moved === 0
            ? paragraph(`The floor is unchanged.`)
            : paragraph(
                `The floor drops by ${-moved}. That is only right if tests were deliberately ` +
                  `removed — if they were not, this run saw a smaller suite than the last one ` +
                  `and recording it publishes the fault as the new normal. Say which tests went ` +
                  `and why in the commit message.`,
              )
      }`,
    );
  }
  if (previous === undefined) {
    console.log(
      `\n${paragraph(`No ${half.name} half was recorded before this. Commit ${short(args.counts)}.`)}`,
    );
  }
  return 0;
}

/** Compare a run against the floor, and fail when it is under it. */
function check(args, half, observed, counts) {
  if (counts === null) {
    console.error(
      paragraph(
        `test-counts: there is no counts file at ${short(args.counts)}, so there is nothing ` +
          `to check against. This fails rather than passing: a missing floor is not a floor ` +
          `of zero. Record one with \`node scripts/test-counts.mjs --record ${args.half} ` +
          `${short(args.file)}\`.`,
      ),
    );
    return 2;
  }
  const recorded = counts[args.half];
  if (recorded === undefined || typeof recorded.tests !== "number") {
    console.error(
      paragraph(
        `test-counts: ${short(args.counts)} records no ${half.name} half, so this run has ` +
          `nothing to be measured against. Record it with \`node scripts/test-counts.mjs ` +
          `--record ${args.half} ${short(args.file)}\`.`,
      ),
    );
    return 2;
  }

  if (observed.failed > 0) {
    // Before the comparison, because a run with failures has no meaningful total: with
    // `--no-fail-fast` the failures are real, and without it the run stopped early and the
    // total is short for a reason that has nothing to do with the floor.
    console.error(
      paragraph(
        `test-counts: this run reported ${observed.failed} failure${plural(observed.failed)}, ` +
          `so its total is not a count of a passing suite. The suite is what to fix; this ` +
          `check has nothing to say until it is green.`,
      ),
    );
    return 1;
  }

  const shortfall = recorded.tests - observed.counted.tests;
  const unitShortfall = (recorded[half.unitKey] ?? 0) - observed.counted[half.unitKey];

  if (shortfall <= 0 && unitShortfall <= 0) {
    const above = shortfall === 0 ? "exactly at the floor" : `${-shortfall} above the floor`;
    console.log(
      `The ${half.name} suite is ${above}.\n\n` +
        `  recorded   ${describe(recorded, half)}\n` +
        `  observed   ${describe(observed.counted, half)}, in ${short(args.file)}\n`,
    );
    if (shortfall < 0) {
      console.log(
        paragraph(
          `Nothing is wrong with a run above the floor — the floor only moves when somebody ` +
            `moves it. Raise it with \`node scripts/test-counts.mjs --record ${args.half} ` +
            `${short(args.file)}\` and commit the file.`,
        ),
      );
    }
    return 0;
  }

  console.error(
    `The ${half.name} suite is below the floor ${short(args.counts)} records.\n\n` +
      `  recorded   ${describe(recorded, half)}\n` +
      `  observed   ${describe(observed.counted, half)}, in ${short(args.file)}\n\n` +
      `  ${shortfallLine(shortfall, unitShortfall, half)}\n\n` +
      paragraph(
        `A lower total is the alarm rather than the number itself: it means something did ` +
          `not run. Nothing here can tell which, so these are the three that produce it:`,
      ) +
      `\n\n${half.causes.map((cause) => `  - ${wrapUnder(cause, 4)}`).join("\n")}\n\n` +
      shellDiagnosis(args.half, recorded) +
      paragraph(
        `If tests really were removed on purpose, lower the floor deliberately: ` +
          `\`node scripts/test-counts.mjs --record ${args.half} ${short(args.file)}\`, and say ` +
          `in the commit message which tests went.`,
      ),
  );
  return 1;
}

/** `33 fewer tests and 1 fewer binary`, with either half omitted when it did not move. */
function shortfallLine(tests, units, half) {
  const parts = [];
  if (tests > 0) parts.push(`${tests} fewer test${plural(tests)}`);
  if (units > 0) {
    parts.push(`${units} fewer ${units === 1 ? half.unit : half.units}`);
  }
  return `${parts.join(" and ")}.`;
}

/**
 * The shells the recording machine had that this one does not.
 *
 * Printed under a failure to take an explanation away rather than to offer one. A reader
 * staring at a shortfall on a machine with no `fish` reaches for that first, and it is the
 * wrong answer: those tests return early from inside the test body and libtest counts them
 * as passed, so an absent shell moves the total by nothing. Saying so here is what keeps the
 * shortfall pointing at whatever actually caused it.
 */
function shellDiagnosis(name, recorded) {
  if (name !== "rust" || !Array.isArray(recorded.shells)) return "";
  const here = shellsPresent();
  const absent = recorded.shells.filter((shell) => !here.includes(shell));
  if (absent.length === 0) return "";
  return `${paragraph(
    `This machine has no ${absent.join(", ")}, and the floor was recorded on one that did. ` +
      `That is not where the shortfall came from: a test whose shell is missing returns ` +
      `early from inside the test and is still counted as passed. What is lost on this ` +
      `machine is the evidence those tests carry, not the number — the missing tests are ` +
      `somewhere else.`,
  )}\n\n`;
}

/** `1601 tests, across 66 binaries, on Darwin 25.6.0 arm64, 2026-08-17` */
function describe(entry, half) {
  const units = entry[half.unitKey];
  const where = [];
  if (typeof units === "number") {
    where.push(`across ${units} ${units === 1 ? half.unit : half.units}`);
  }
  if (typeof entry.machine === "string") where.push(`on ${entry.machine}`);
  if (typeof entry.recorded === "string") where.push(entry.recorded);
  return `${entry.tests} tests${where.length > 0 ? `, ${where.join(", ")}` : ""}`;
}

// ---------------------------------------------------------------------------------------
// The two halves.
// ---------------------------------------------------------------------------------------

/**
 * Sum every `test result:` line in a `cargo test` log.
 *
 * One line per test binary, and libtest prints it whether the binary passed or failed, so
 * summing them is the whole count — the same arithmetic as `grep '^test result:' | awk
 * '{p+=$4}'`, which is how the numbers in `docs/TESTING.md` were produced by hand.
 *
 * ANSI is stripped first because the workflow sets `CARGO_TERM_COLOR: always`, which colours
 * the `ok` in the middle of the line.
 */
function readCargoLog(file) {
  const text = read(file);
  let tests = 0;
  let failed = 0;
  let ignored = 0;
  let binaries = 0;
  for (const raw of text.split("\n")) {
    const line = raw.replace(ANSI, "");
    const m = /^test result: \S+ (\d+) passed; (\d+) failed; (\d+) ignored;/.exec(line);
    if (m === null) continue;
    binaries++;
    tests += Number(m[1]);
    failed += Number(m[2]);
    ignored += Number(m[3]);
  }
  if (binaries === 0) {
    throw new Error(
      `${short(file)} contains no \`test result:\` line, so it is not the log of a cargo ` +
        `test run — or the run never reached a test binary, which is a compile failure to ` +
        `read rather than a count to publish.`,
    );
  }
  return { failed, counted: { tests, binaries, ignored } };
}

/** Escape sequences `CARGO_TERM_COLOR: always` puts inside the line. */
const ANSI = /\u001b\[[0-9;]*m/g;

/**
 * Read what the vitest JSON reporter wrote.
 *
 * `numPassedTests` rather than `numTotalTests`, so a run with failures cannot be a larger
 * number than the green run it is compared against. `testResults` is one entry per file,
 * which is the other floor: a file that fails to load contributes neither tests nor an
 * entry, and the test count alone would make that look like a suite that merely shrank.
 */
function readVitestJson(file) {
  let report;
  try {
    report = JSON.parse(read(file));
  } catch (e) {
    throw new Error(
      `${short(file)} is not JSON: ${e.message}. It should be the file written by ` +
        `\`vitest run --reporter=json --outputFile.json=…\`, not the terminal output.`,
    );
  }
  if (typeof report.numPassedTests !== "number" || !Array.isArray(report.testResults)) {
    throw new Error(
      `${short(file)} is JSON but not a vitest report: it has no numPassedTests or no ` +
        `testResults array.`,
    );
  }
  return {
    failed: Number(report.numFailedTests ?? 0),
    counted: { tests: report.numPassedTests, files: report.testResults.length },
  };
}

const HALVES = {
  rust: {
    name: "Rust",
    command: "cargo test --workspace --no-fail-fast",
    unitKey: "binaries",
    unit: "binary",
    units: "binaries",
    read: (file) => {
      const observed = readCargoLog(file);
      // Provenance the check reads back: which shells were installed changes the total on
      // purpose, and recording it is what turns a confusing red into an explained one.
      observed.counted.shells = shellsPresent();
      return observed;
    },
    causes: [
      "the run was not `--no-fail-fast`, so it stopped at the first red binary and the " +
        "rest never ran. `docs/TESTING.md` has the case: one failure left four binaries " +
        "unexecuted and reported 729 where the truth was 746.",
      "this run is on a different platform from the floor. `crates/tervin-app` has tests " +
        "behind `#[cfg(target_os = \"macos\")]` that do not compile elsewhere, so a Linux " +
        "run counts lower than a macOS floor by construction. Each half records its " +
        "machine for this reason.",
      "a module or a `#[test]` was dropped by a merge and every remaining test still " +
        "passed, which is the failure this floor exists to catch.",
    ],
  },
  vitest: {
    name: "UI",
    command: "vitest run",
    unitKey: "files",
    unit: "file",
    units: "files",
    read: readVitestJson,
    causes: [
      "a test file failed to load — an import that throws contributes no tests and no " +
        "file entry, and the rest of the suite is still green.",
      "a `describe` block was dropped by a merge and every remaining test still passed, " +
        "which is the failure this floor exists to catch.",
      "the run was filtered to a subset of files. A filtered run is not a count of the " +
        "suite, and this check has no way to tell one from a suite that shrank.",
    ],
  },
};

/** The prose the generated file carries, so a reader who opens it is not left guessing. */
const HOW = {
  generator: "scripts/test-counts.mjs",
  rule:
    "A floor, not a total. CI fails when a run reports fewer tests than this file records, " +
    "because a lower number means a suite was skipped, a file failed to load, or a binary " +
    "never ran. Raising it is deliberate: run the suite and record it.",
  halves:
    "Recorded separately because .github/workflows/ci.yml runs the Rust suite on macos-14 " +
    "and the UI suite on ubuntu-latest, and no job has both.",
  record: [
    "mkdir -p artifacts/test-counts",
    "cargo test --workspace --no-fail-fast 2>&1 | tee artifacts/test-counts/cargo.log",
    "node scripts/test-counts.mjs --record rust artifacts/test-counts/cargo.log",
    "pnpm exec vitest run --reporter=default --reporter=json --outputFile.json=../artifacts/test-counts/vitest.json",
    "node scripts/test-counts.mjs --record vitest artifacts/test-counts/vitest.json",
  ],
};

// ---------------------------------------------------------------------------------------
// Plumbing.
// ---------------------------------------------------------------------------------------

function parseArgs(argv) {
  let mode = null;
  let half = null;
  let file = null;
  let counts = DEFAULT_COUNTS;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    // pnpm forwards the separator along with the arguments; `scripts/e2e-baseline.mjs`
    // hit this first and its header explains it.
    if (arg === "--") continue;
    if (arg === "--record" || arg === "--check") {
      if (mode !== null) return { error: `--record and --check are alternatives` };
      mode = arg.slice(2);
      continue;
    }
    if (arg === "--counts") {
      const value = argv[++i];
      if (value === undefined) return { error: `--counts needs a file` };
      counts = path.resolve(value);
      continue;
    }
    if (arg.startsWith("-")) return { error: `unknown option ${arg}` };
    if (half === null) half = arg;
    else if (file === null) file = arg;
    else return { error: `unexpected argument ${arg}` };
  }
  if (mode === null) return { error: `one of --record or --check is required` };
  if (half === null || file === null) return { error: `${mode} needs a half and a file` };
  if (!Object.hasOwn(HALVES, half)) {
    return { error: `there is no ${half} half; it is one of ${Object.keys(HALVES).join(", ")}` };
  }
  return { mode, half, file: path.resolve(file), counts };
}

function read(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (e) {
    throw new Error(`could not read ${short(file)}: ${e.code ?? e.message}`);
  }
}

/**
 * The counts file, or null when there is none.
 *
 * A malformed one is an error rather than an absence. Reading "cannot parse" as "not
 * recorded yet" would let `--record` write a fresh file over a broken one and take the
 * other half's floor with it, and would let `--check` announce that nothing has been
 * recorded when in fact something has been damaged.
 */
function readCounts(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(
      `${short(file)} exists but is not JSON: ${e.message}. It is generated, so the fix is ` +
        `usually \`git checkout\` on it rather than an edit.`,
    );
  }
}

/**
 * Which of the shells the tests need are on PATH.
 *
 * Looked up rather than executed. `.github/workflows/ci.yml` argues the opposite case for
 * python3 — macOS ships a stub that answers `command -v` and then only offers to install
 * the Command Line Tools — and that argument holds there because the check is a gate. This
 * one is a note written beside a number, so a name that turns out not to run costs a reader
 * a moment rather than costing the suite its meaning.
 */
function shellsPresent() {
  const dirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  return SHELLS_THE_TESTS_NEED.filter((shell) =>
    dirs.some((dir) => {
      try {
        fs.accessSync(path.join(dir, shell), fs.constants.X_OK);
        return true;
      } catch {
        return false;
      }
    }),
  );
}

/** `Darwin 25.6.0 arm64` — enough to tell two machines apart without naming either. */
function machine() {
  return `${os.type()} ${os.release()} ${os.arch()}`;
}

function plural(n) {
  return n === 1 ? "" : "s";
}

/** A path relative to where the command was run, when that is shorter and still true. */
function short(file) {
  const relative = path.relative(process.cwd(), file);
  return relative.startsWith("..") ? file : relative;
}

/**
 * Wrapping, kept local rather than shared with `scripts/e2e-baseline.mjs`.
 *
 * Lifting its copy into a module both could import is a change to a command this slice has
 * no other business touching, and a refactor riding along in a diff is the thing
 * CONTRIBUTING.md asks not to review.
 */
function paragraph(text) {
  return lay(text, 0).join("\n");
}

/** A paragraph whose continuation lines sit under the first, for a bulleted list. */
function wrapUnder(text, indent) {
  return lay(text, indent)
    .map((line, at) => (at === 0 ? line : " ".repeat(indent) + line))
    .join("\n");
}

/**
 * `text` as lines that fit in `WRAP` once `indent` columns are taken off the front.
 *
 * A word longer than the space left starts its own line and is never broken: the long words
 * here are commands to copy, and a command split across two lines cannot be.
 */
function lay(text, indent) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line !== "" && indent + line.length + 1 + word.length > WRAP) {
      lines.push(line);
      line = word;
    } else line = line === "" ? word : `${line} ${word}`;
  }
  if (line !== "") lines.push(line);
  return lines;
}

process.exit(main(process.argv.slice(2)));
