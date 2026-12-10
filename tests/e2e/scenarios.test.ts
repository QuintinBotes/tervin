/**
 * The guard that stops a desktop run reporting a pass it did not earn.
 *
 * Every claim here is about a real file on disk, because the ledger's whole job is to
 * carry a count from a worker process to the launcher that forked it — an in-memory
 * double would test the arithmetic and not the mechanism.
 *
 * What these cannot claim: that WebdriverIO turns a rejected `onComplete` into a
 * non-zero exit. That is the other half of the guard and only a real run shows it; it
 * was verified by running the suite with its one skippable suite forced to skip, and
 * nothing records that run now.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  beginScenarioLedger,
  recordScenario,
  scenariosRun,
  whyThisRunProvesNothing,
} from "./scenarios";

const scratch: string[] = [];

afterEach(() => {
  while (scratch.length > 0) fs.rmSync(scratch.pop()!, { recursive: true, force: true });
});

/** A ledger path in a directory removed after the case that asked for it (#400). */
function ledgerPath(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `tervin-ledger-${name}-`));
  scratch.push(dir);
  return path.join(dir, "scenarios.log");
}

describe("The scenario ledger", () => {
  it("a_run_that_executed_nothing_is_refused", () => {
    const file = ledgerPath("empty");
    beginScenarioLedger(file);

    expect(scenariosRun(file)).toEqual([]);
    expect(whyThisRunProvesNothing(file)).toContain("No scenario ran");
  });

  it("a_run_whose_ledger_was_never_created_is_refused_too", () => {
    // No worker ever started, so nothing wrote the file. That is the shape of the
    // failure where the app did not launch at all, and it must not read as "fine".
    expect(whyThisRunProvesNothing(ledgerPath("absent"))).toContain("No scenario ran");
  });

  it("a_run_that_executed_a_scenario_is_accepted", () => {
    const file = ledgerPath("one");
    beginScenarioLedger(file);
    recordScenario(file, "passed", "The permission gate > refuses a command");

    expect(whyThisRunProvesNothing(file)).toBeNull();
    expect(scenariosRun(file)).toEqual([
      { outcome: "passed", name: "The permission gate > refuses a command" },
    ]);
  });

  it("a_scenario_that_failed_still_counts_as_having_run", () => {
    // The guard asks whether anything happened, not whether it went well. A failing
    // run is already red for a reason someone can read; adding "and nothing ran" to it
    // would be a second, false, explanation of the same failure.
    const file = ledgerPath("failed");
    beginScenarioLedger(file);
    recordScenario(file, "failed", "Session restore > keeps its Blocks");

    expect(whyThisRunProvesNothing(file)).toBeNull();
    expect(scenariosRun(file)[0]?.outcome).toBe("failed");
  });

  it("a_new_run_does_not_inherit_the_previous_run_s_scenarios", () => {
    // The failure this prevents is the guard defeating itself: a run that executed
    // nothing, reading a ledger left by the run before it, and passing.
    const file = ledgerPath("stale");
    beginScenarioLedger(file);
    recordScenario(file, "passed", "yesterday's scenario");

    beginScenarioLedger(file);

    expect(scenariosRun(file)).toEqual([]);
    expect(whyThisRunProvesNothing(file)).toContain("No scenario ran");
  });

  it("a_scenario_whose_name_spans_lines_is_still_one_scenario", () => {
    // A mocha title is whatever the author typed, and a wrapped template literal
    // carries its newlines. Two lines in this file is two scenarios to the count.
    const file = ledgerPath("multiline");
    beginScenarioLedger(file);
    recordScenario(file, "passed", "refuses a command\nand says why");

    expect(scenariosRun(file)).toEqual([
      { outcome: "passed", name: "refuses a command and says why" },
    ]);
  });
});
