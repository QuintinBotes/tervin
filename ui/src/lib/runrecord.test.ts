/**
 * What a sequence leaves behind after it has finished.
 *
 * The record is written by the real runner through the real store: `startStepRun` with
 * `livePorts`, whose `report` port is `noteStepRun` — the same call the Workflows overlay
 * and the Tasks surface both watch. Nothing here hands the store a hand-made run, because
 * the claim being made is *that a run which actually ran is filed*, and a literal would
 * prove only that a function can be called with an object.
 *
 * What stands in is the Tauri boundary, the way `steprunner.test.ts` stubs it:
 * `rules_evaluate`, `pty_write`, `settings_set` and the `block://finished` subscription.
 * The clock is the test's, so the recorded duration is a number this file chose rather
 * than however long a promise chain took.
 *
 * The reading half is the other risk and it has nothing to do with runs: this table is a
 * row in the settings database, which can be edited by hand or written by a build that
 * knew a different set of outcomes.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import {
  describeLastRun,
  formatRunDuration,
  originKey,
  runRecordsFromStored,
  withRunRecord,
  type LastRun,
} from "./runrecord";
import { livePorts, startStepRun, type PaneReadiness } from "./steprunner";
import { useWorkspace } from "./store";

const PANE = "pane_records";
const BACKEND_PANE = "backend_records";
const ROOT = "/Users/dev/Projects/tervin";
const PATH = "workflows/release.yaml";
const KEY = originKey({ root: ROOT, path: PATH });

let readiness: PaneReadiness;
/** Backend event subscriptions, so a Block can be delivered the way the host does. */
let subscriptions: { event: string; handler: (payload: unknown) => void }[];
/** Every `settings_set`, so "it reached the disk" is a claim about the call. */
let stored: { key: string; value: string }[];

const ports = () =>
  livePorts({
    observe: () => readiness,
    submit: (_paneId, text, origin) =>
      api.ptyWrite(BACKEND_PANE, new TextEncoder().encode(text), origin),
    backendId: () => BACKEND_PANE,
  });

beforeEach(() => {
  // Every wait in the runner is on a timer or an event, so the clock is the test's —
  // and so is `Date.now`, which is what makes an asserted duration exact.
  vi.useFakeTimers();
  readiness = { kind: "observed" };
  subscriptions = [];
  stored = [];

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "rulesEvaluate").mockResolvedValue({
    decision: { decision: "allow", reason: "No rule matched." },
    expansion: null,
    origin: 1,
  });
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    stored.push({ key, value });
  });
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const entry = { event, handler: handler as (payload: unknown) => void };
    return new Promise<() => void>((resolve) => {
      setTimeout(() => {
        subscriptions.push(entry);
        resolve(() => {
          subscriptions = subscriptions.filter((s) => s !== entry);
        });
      }, 0);
    });
  });

  useWorkspace.setState({ stepRun: null, workflowRuns: {}, notices: [] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Let everything already queued run, through the clock as well as through microtasks. */
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await vi.advanceTimersByTimeAsync(0);
}

/** A Block finishing, in the shape and on the event the host actually sends. */
function finishBlock(command: string, exitCode: number): void {
  const block: api.BlockSummary = {
    id: `block_${command}`,
    pane_id: BACKEND_PANE,
    thread_id: null,
    command,
    cwd: ROOT,
    host: "local",
    project: "tervin",
    // Now, after the step was written: a Block that started before it is not the step (#534).
    started_at: new Date().toISOString(),
    duration_ms: 40,
    exit_code: exitCode,
    status: exitCode === 0 ? "succeeded" : "failed",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 0,
    output_truncated: false,
    git_branch: null,
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "",
  };
  for (const entry of [...subscriptions]) {
    if (entry.event === "block://finished") entry.handler(block);
  }
}

describe("filing a run that has finished", () => {
  it("a_finished_sequence_is_recorded_against_the_file_it_came_from", async () => {
    const handle = startStepRun(
      {
        name: "Cut a release",
        paneId: PANE,
        cwd: ROOT,
        steps: [{ name: null, command: "cargo fmt --check" }],
        origin: { root: ROOT, path: PATH },
      },
      ports(),
    );
    await settle();
    // Time the run actually took, on the test's clock. Advanced between the submit and
    // the Block, which is where a real command's time goes.
    await vi.advanceTimersByTimeAsync(2_500);
    finishBlock("cargo fmt --check", 0);
    expect(await handle.outcome).toEqual({ kind: "completed" });
    await settle();

    const record = useWorkspace.getState().workflowRuns[KEY]!;
    expect(record.outcome).toEqual({ kind: "completed" });
    expect(record.steps).toBe(1);
    expect(record.durationMs).toBe(2_500);
    expect(describeLastRun(record)).toBe("Succeeded · 2.5s");

    // And it is on disk rather than only in memory, so the row survives the window.
    const write = stored.find((s) => s.key === "workflowRuns")!;
    expect(JSON.parse(write.value)).toHaveProperty([KEY, "durationMs"], 2_500);
  });

  it("a_halted_sequence_records_the_step_it_stopped_on", async () => {
    const handle = startStepRun(
      {
        name: "Cut a release",
        paneId: PANE,
        cwd: ROOT,
        steps: [
          { name: null, command: "cargo fmt --check" },
          { name: null, command: "cargo test --workspace" },
        ],
        origin: { root: ROOT, path: PATH },
      },
      ports(),
    );
    await settle();
    finishBlock("cargo fmt --check", 0);
    await settle();
    finishBlock("cargo test --workspace", 101);
    expect((await handle.outcome).kind).toBe("failed");
    await settle();

    // "The sequence failed" is not a sentence anyone can act on; this one names the step
    // and how much of the sequence never ran.
    expect(describeLastRun(useWorkspace.getState().workflowRuns[KEY]!)).toContain(
      "Failed at step 2 of 2, exit 101",
    );
  });

  it("a_sequence_with_no_file_behind_it_leaves_no_record", async () => {
    // A notebook cell and a trigger's one command both arrive here with no origin: there
    // is no file to go back to and ask for again, so a row for them would be a row
    // nothing could ever be looked up by.
    const handle = startStepRun(
      {
        name: "Cell 2",
        paneId: PANE,
        cwd: ROOT,
        steps: [{ name: null, command: "cargo fmt --check" }],
      },
      ports(),
    );
    await settle();
    finishBlock("cargo fmt --check", 0);
    expect(await handle.outcome).toEqual({ kind: "completed" });
    await settle();

    expect(useWorkspace.getState().workflowRuns).toEqual({});
    expect(stored.filter((s) => s.key === "workflowRuns")).toEqual([]);
  });

  it("a_run_still_going_is_not_filed_as_a_result", async () => {
    // The store is written once per transition, so this asserts the record is filed on
    // the outcome rather than on every report — a row appearing mid-run would say a
    // sequence had finished while its second step was still in the pane.
    startStepRun(
      {
        name: "Cut a release",
        paneId: PANE,
        cwd: ROOT,
        steps: [
          { name: null, command: "cargo fmt --check" },
          { name: null, command: "cargo test --workspace" },
        ],
        origin: { root: ROOT, path: PATH },
      },
      ports(),
    );
    await settle();
    finishBlock("cargo fmt --check", 0);
    await settle();

    expect(useWorkspace.getState().stepRun?.at).toBe(1);
    expect(useWorkspace.getState().workflowRuns).toEqual({});
  });
});

describe("what an absent or unreadable record says", () => {
  it("a_sequence_with_no_record_is_reported_as_never_run_from_tervin", () => {
    // The narrow claim rather than the wide one. A workflow's command lines are a
    // shell's to type as well, so "never run" would be an assertion about the user's
    // terminal that Tervin has no way of making.
    expect(describeLastRun(null)).toBe("Never run from Tervin");
  });

  it("a_stored_outcome_this_build_does_not_know_is_dropped_rather_than_drawn", () => {
    const other = originKey({ root: "/Users/dev/Projects/other", path: PATH });
    const table = runRecordsFromStored({
      [KEY]: { endedAt: 1, durationMs: 2, steps: 1, outcome: { kind: "completed" } },
      [other]: {
        endedAt: 1,
        durationMs: 2,
        steps: 1,
        // A kind from a later build, or from a hand edit. Rendering it would fall off
        // the end of `describeLastRun`'s switch and put `undefined` beside a name.
        outcome: { kind: "vaporised" },
      },
    });

    expect(Object.keys(table)).toEqual([KEY]);
    // And the dropped one is back to the only thing still true about it.
    expect(describeLastRun(table[other] ?? null)).toBe("Never run from Tervin");
  });

  it("a_stored_table_that_is_not_a_table_reads_as_no_records_at_all", () => {
    // An array is the shape a truncated or half-written value most often takes, and
    // `Object.entries` would read one as records for workflows called `0` and `1`.
    expect(runRecordsFromStored([{ endedAt: 1 }])).toEqual({});
    expect(runRecordsFromStored(null)).toEqual({});
    expect(runRecordsFromStored("{}")).toEqual({});
    expect(runRecordsFromStored({ [KEY]: { endedAt: "yesterday" } })).toEqual({});
  });

  it("two_projects_with_the_same_workflow_name_keep_separate_records", () => {
    // A workflow path is relative to `.tervin/`, so every repository has a
    // `workflows/release.yaml`. Keyed on the path alone, one project's failure would be
    // shown against another project's file.
    const a = originKey({ root: "/a", path: PATH });
    const b = originKey({ root: "/b", path: PATH });
    expect(a).not.toBe(b);
  });
});

describe("bounding the table", () => {
  const record = (endedAt: number): LastRun => ({
    endedAt,
    durationMs: 1_000,
    outcome: { kind: "completed" },
    steps: 1,
  });

  it("the_least_recently_finished_record_is_the_one_evicted", () => {
    const full: Record<string, LastRun> = {
      oldest: record(1_000),
      middle: record(2_000),
      newest: record(3_000),
    };

    const after = withRunRecord(full, "just_ran", record(4_000), 3);

    expect(Object.keys(after).sort()).toEqual(["just_ran", "middle", "newest"]);
  });

  it("a_record_written_into_a_full_table_is_never_the_one_dropped", () => {
    // It is the newest by construction, so this is a property rather than a case — but
    // it is the one that would make the feature useless if it were ever false.
    const full = Object.fromEntries(
      Array.from({ length: 64 }, (_, i) => [`w${i}`, record(10_000 + i)]),
    );

    const after = withRunRecord(full, "just_ran", record(1), 64);

    // Written with the oldest possible timestamp, and still kept: a clock that has been
    // moved back must not be able to make a run vanish the instant it is recorded.
    expect(after).toHaveProperty("just_ran");
    expect(Object.keys(after)).toHaveLength(64);
  });
});

describe("how a duration is written", () => {
  it("a_short_run_keeps_the_tenth_of_a_second_it_was_measured_to", () => {
    expect(formatRunDuration(2_500)).toBe("2.5s");
    expect(formatRunDuration(400)).toBe("0.4s");
  });

  it("a_long_run_drops_the_digit_nobody_reads", () => {
    expect(formatRunDuration(74_000)).toBe("1m 14s");
    expect(formatRunDuration(12_000)).toBe("12s");
    expect(formatRunDuration(3_600_000 + 180_000)).toBe("1h 03m");
  });
});
