/**
 * The record of which scenarios a run actually executed, and the guard built on it.
 *
 * WebdriverIO exits 0 when it executes nothing at all: no spec matched the filter it
 * was given, or every suite skipped itself because a binary it needs is absent. Locally
 * that is a line you read on the way past. In CI it is a green job that never opened a
 * window, standing in a status list next to jobs that did — and a check which is green
 * because it did nothing is worse than no check, because it is believed.
 *
 * The Rust job in `.github/workflows/ci.yml` already refuses that trade: it fails when
 * `vim`, `less` or `zsh` are missing, specifically so a skipped PTY test cannot hide a
 * regression in the tests that matter most. This is the same guard for the desktop lane,
 * and it is not CI-only — a run that executed no scenario proves nothing on any machine,
 * and reporting it as a pass would be the harness making a claim of its own.
 *
 * A file rather than a counter in memory, because the two halves live in different
 * processes: `afterTest` runs inside a worker and `onComplete` runs in the launcher that
 * forked it. It doubles as the run's own one-line-per-scenario record, which is the first
 * thing worth reading when a CI artefact arrives without the job log beside it.
 *
 * Every function takes the path rather than reading a module constant, so the tests can
 * assert against a file they wrote instead of against whatever a real run last left in
 * `artifacts/e2e/`.
 */
import fs from "node:fs";
import path from "node:path";

/** One executed scenario, as it is written down. */
export interface Scenario {
  outcome: "passed" | "failed";
  name: string;
}

/**
 * Start an empty ledger for this run.
 *
 * Truncated rather than appended to, and this is the whole reason the guard can be
 * trusted: yesterday's entries would make a run that executed nothing today look like a
 * run that executed fifteen scenarios, which is precisely the false green being guarded
 * against — arriving through the guard itself.
 */
export function beginScenarioLedger(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "");
}

/**
 * Write down that a scenario ran, and how it ended.
 *
 * Appended synchronously. A worker that is about to be killed by a failing run has no
 * later moment to flush, and the entry is only evidence if it survives the thing that
 * made it interesting.
 */
export function recordScenario(file: string, outcome: Scenario["outcome"], name: string): void {
  fs.appendFileSync(file, `${outcome}\t${name.replace(/\s+/g, " ")}\n`);
}

/** Every scenario this run executed, in the order they ran. */
export function scenariosRun(file: string): Scenario[] {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    // Absent rather than empty: no worker ever started, which is one of the outcomes
    // this exists to catch and not an error to report on its own.
    return [];
  }
  return raw
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => {
      const [outcome, ...rest] = line.split("\t");
      return { outcome: outcome === "failed" ? "failed" : "passed", name: rest.join("\t") };
    });
}

/**
 * Why this run must not be reported as a pass, or `null` when it may be.
 *
 * Separate from the throw so the decision can be asserted directly. The message is
 * written for whoever is reading a CI log rather than the harness: it says what did not
 * happen, and what the two causes are, because "0 scenarios" on its own reads as a
 * harness bug and one of the two causes is a missing binary the reader can install.
 */
export function whyThisRunProvesNothing(file: string): string | null {
  if (scenariosRun(file).length > 0) return null;
  return (
    "No scenario ran, so this run proves nothing and must not be reported as a pass. " +
    "WebdriverIO exits 0 when every suite skips itself or when no spec matches the " +
    "filter it was given. If a suite skipped, it printed its reason above — install " +
    "what it named, or run a spec that does not need it."
  );
}
