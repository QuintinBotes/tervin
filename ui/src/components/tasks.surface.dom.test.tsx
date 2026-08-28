/**
 * @vitest-environment jsdom
 *
 * What the Tasks surface says about the things that can be run again, and about the
 * background work this session has done.
 *
 * Two models meet on this surface and neither is forked here. The background rows come
 * from the store's mirror of `tasks_list` and from `task://changed`; the sequences come
 * from `workflows` and `workflow_plan`, which is where a `.tervin/` workflow lives. So
 * the claims below are about honesty rather than layout: a task the host counted shows
 * the host's number, a sequence Tervin has never run says exactly that, and a project
 * whose `.tervin/` nobody has enabled gets the route to that question and no Run control.
 *
 * **Every sequence is open, so the claims are scoped to a row rather than to the page.**
 * The surface used to be a list beside a step-detail column, and half of what was worth
 * asserting about it was "the column names one file and holds another file's commands".
 * With the steps in the rows that failure is unrepresentable and the questions move: what
 * this file asks now is that one run's words appear against one sequence, that the lines
 * a row shows are the lines that row would submit, and that a row with no answer for
 * either says so rather than drawing a blank. {@link within} is what makes those about a
 * row — `document.querySelector` would answer with whichever sequence is first and pass
 * for the wrong reason.
 *
 * **The run is the product's own run.** `startStepRun` is reached through the surface's
 * own button, wired with `livePorts(stepPaneAccess)` against a mounted pane, and what
 * stands in is the Tauri boundary — `rules_evaluate`, `pty_write` and `block://finished`,
 * stubbed the way `steprunner.pane.dom.test.tsx` stubs them. Nothing about the sequencing
 * is reimplemented, which is what lets the per-step words be asserted against the same
 * `stepRun` the notice rail and the Workflows overlay read.
 *
 * Two things nothing here can claim, stated rather than implied. That `rules_evaluate`
 * denies what it ought to deny is `crates/rules-engine`'s own suite. That a shell then
 * runs what was submitted is `crates/shell-integration/tests/real_shells.rs`, against
 * real shells on a real PTY.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { describeStepRun } from "../lib/steprunner";
import { originKey } from "../lib/runrecord";
import { useWorkspace } from "../lib/store";
import { paneObservability } from "./TerminalPane";

/** The id `pty_spawn` answers with. Every backend event names this one. */
const BACKEND_PANE = "backend-1";
const ROOT = "/Users/dev/Projects/tervin";

/** Every handler the app registered, by the event it registered for. */
let handlers: Map<string, ((payload: unknown) => void)[]>;
/** Every `pty_write`, decoded, so "nothing was submitted" is assertable. */
let written: string[];

async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of handlers.get(event) ?? []) handler(payload);
  });
}

function task(over: Partial<api.Task> = {}): api.Task {
  return {
    id: "tsk_1",
    kind: "project_index",
    title: "Index /Users/dev/Projects/tervin",
    state: "succeeded",
    started_at: "2026-08-17T09:41:02Z",
    ended_at: "2026-08-17T09:41:04Z",
    ...over,
  };
}

/**
 * What Tervin Rules makes of a line, as `command_inspect` answers it.
 *
 * Mocked rather than left to the real classifier, for the reason the harness mocks every
 * other `invoke`: this is the Tauri boundary, and what the rules make of `cargo fmt` is
 * `crates/rules-engine`'s own suite to prove. What is asserted here is that the surface
 * draws the level the host returned and never one of its own.
 */
function inspection(level: api.RiskLevel, reasons: string[] = []): api.CommandInspection {
  return {
    commands: [],
    line: {
      level,
      categories: [],
      reasons,
      side_effects: [],
      matched_rule: null,
      // False on every assessment this command returns, which is the point of it: it
      // observes a line rather than standing between a shell and it. The gate a step
      // actually passes through is `rules_evaluate`, from `startStepRun`.
      enforceable: false,
    },
    cross_command_reasons: [],
    explanation: null,
    expansion: null,
    caveats: [],
  };
}

/** One `steps:` workflow, as `workflows` serves it. */
function workflow(over: Partial<api.WorkflowView> = {}): api.WorkflowView {
  return {
    path: "workflows/release.yaml",
    name: "Cut a release",
    description: "Format, test, tag.",
    tags: [],
    format: "steps",
    steps: [
      { name: "format", command: "cargo fmt --check" },
      { name: "test", command: "cargo test --workspace" },
    ],
    parameters: [],
    unused_arguments: [],
    unrecognised: [],
    source_url: null,
    shells: [],
    bytes: 210,
    ...over,
  };
}

function listing(over: Partial<api.WorkflowList> = {}): api.WorkflowList {
  return {
    project_root: ROOT,
    present: true,
    workflows: [workflow()],
    problems: [],
    truncated: false,
    consent: { state: "given", at: "2026-08-17T09:00:00Z" },
    digest: "d1",
    ...over,
  };
}

/** The lines `workflow_plan` renders for the workflow above. */
function plan(over: Partial<api.WorkflowPlan> = {}): api.WorkflowPlan {
  return {
    path: "workflows/release.yaml",
    name: "Cut a release",
    format: "steps",
    steps: [
      { name: "format", command: "cargo fmt --check", unfilled: [] },
      { name: "test", command: "cargo test --workspace", unfilled: [] },
    ],
    unfilled: [],
    digest: "d1",
    ...over,
  };
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  // Not reset by the harness, and a record left behind by one test would be another
  // test's "last run" for a sequence it never ran.
  useWorkspace.setState({ workflowRuns: {}, stepRun: null });
  handlers = new Map();
  written = [];
  vi.spyOn(api, "on").mockImplementation(async (name: string, handler: unknown) => {
    const list = handlers.get(name) ?? [];
    list.push(handler as (payload: unknown) => void);
    handlers.set(name, list);
    return () => {};
  });
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: BACKEND_PANE,
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyWrite").mockImplementation(async (_paneId, data) => {
    written.push(new TextDecoder().decode(data));
  });
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "rulesEvaluate").mockResolvedValue({
    decision: { decision: "allow", reason: "No rule matched." },
    expansion: null,
  });
  vi.spyOn(api, "workflows").mockResolvedValue(listing());
  vi.spyOn(api, "workflowPlan").mockResolvedValue(plan());
  vi.spyOn(api, "commandInspect").mockResolvedValue(inspection("low"));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Every background task row on screen, as the text of its cells. */
function rows(): Record<string, string | null>[] {
  return [...document.querySelectorAll('[data-testid="tasks-row"]')].map((row) => ({
    title: row.querySelector('[data-testid="tasks-title"]')?.textContent ?? null,
    state: row.querySelector('[data-testid="tasks-state"]')?.textContent ?? null,
    progress: row.querySelector('[data-testid="tasks-progress"]')?.textContent ?? null,
    detail: row.querySelector('[data-testid="tasks-detail"]')?.textContent ?? null,
    elapsed: row.querySelector('[data-testid="tasks-elapsed"]')?.textContent ?? null,
  }));
}

function text(testid: string): string | null {
  return document.querySelector(`[data-testid="${testid}"]`)?.textContent ?? null;
}

function all(testid: string): Element[] {
  return [...document.querySelectorAll(`[data-testid="${testid}"]`)];
}

/**
 * The same two readers, scoped to one sequence.
 *
 * Every sequence is open at once, so an unscoped `text("tasks-step-command")` answers
 * with the first row's first line whichever row the claim is about. That is not a
 * stricter assertion written loosely — it is an assertion that passes for the wrong
 * reason, and it is the shape of the defect this surface is meant to have made
 * impossible.
 */
function within(row: Element) {
  return {
    text: (testid: string) => row.querySelector(`[data-testid="${testid}"]`)?.textContent ?? null,
    all: (testid: string) => [...row.querySelectorAll(`[data-testid="${testid}"]`)],
    one: (testid: string) => row.querySelector(`[data-testid="${testid}"]`),
  };
}

/** The sequence rows on screen, in the order the listing gave them. */
function sequences(): Element[] {
  return all("tasks-sequence-row");
}

async function click(element: Element | null): Promise<void> {
  await act(async () => {
    element!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

async function openTasks(): Promise<void> {
  await mountApp();
  await act(async () => {
    useWorkspace.getState().setSurface("tasks");
  });
  // Three reads deep rather than one. The listing arrives first; the lines each sequence
  // would submit are asked for once it has; and each of those lines is put to the
  // classifier once *it* has. Awaiting one microtask left the rows drawn from the listing
  // alone, which is a real state of this surface and not the one most claims are about.
  await act(async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
}

/** The pane every step goes to, once it can report what a step did. */
function activePaneId(): string {
  const s = useWorkspace.getState();
  return s.tabs.find((t) => t.id === s.activeTabId)!.activePaneId!;
}

/** Let everything already queued run, the way `lib/steprunner.test.ts` does. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 24; i++) await Promise.resolve();
  });
}

/** A finished Block, delivered on the event and in the shape the host sends. */
function block(command: string, exitCode: number): api.BlockSummary {
  return {
    id: `block_${command}`,
    pane_id: BACKEND_PANE,
    thread_id: null,
    command,
    cwd: ROOT,
    host: "local",
    project: null,
    started_at: "2026-08-17T09:30:00.000Z",
    duration_ms: 12,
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
}

describe("the Tasks surface: background work", () => {
  it("shows_every_task_the_session_has_with_the_count_its_source_reported", async () => {
    // The clock is pinned rather than read, because `elapsed` below is asserted exactly
    // and `TasksSurface` computes it as `Date.now() - started_at`. Seeding the task at
    // the real now and asserting "0s" gives the assertion a one-second budget for
    // mounting the whole App, which a saturated parallel run crosses — it read "1s" and
    // failed. Frozen, the claim is about what the row says rather than about how long
    // the mount took. `openTasks` waits on microtasks only, so nothing here needs the
    // clock to move. `restoreMocks` puts it back.
    const started = Date.parse("2026-08-17T09:30:00.000Z");
    vi.spyOn(Date, "now").mockReturnValue(started);
    useWorkspace.setState({
      tasks: [
        task({
          id: "tsk_running",
          title: "Index /Users/dev/Projects/other",
          state: "running",
          ended_at: null,
          started_at: new Date(started).toISOString(),
        }),
        task({ progress: { done: 12_408, unit: "files" } }),
      ],
    });
    await openTasks();

    expect(rows()).toEqual([
      {
        title: "Index /Users/dev/Projects/other",
        state: "running",
        // No count, because the host reported none — and no zero standing in for one,
        // because a zero would be a measurement and it would be wrong.
        progress: null,
        detail: null,
        // The one number a running task always has.
        elapsed: "0s",
      },
      {
        title: "Index /Users/dev/Projects/tervin",
        state: "succeeded",
        progress: "12,408 files",
        detail: null,
        // Gone once it is over: what a finished walk took is a fact about the past.
        elapsed: null,
      },
    ]);
    expect(text("tasks-counts")).toBe("2 this session · 1 running");
  });

  it("keeps_a_failed_walk_on_screen_with_the_reason_it_failed", async () => {
    // The row this group exists for. A failed index walk is why `@path` completion has
    // gone quiet, and the sentence saying so is written down in exactly one place.
    useWorkspace.setState({
      tasks: [
        task({
          state: "failed",
          detail:
            "/Users/dev/Projects/gone is not a directory. The file index is now empty, " +
            "so path completion and file search will find nothing.",
        }),
      ],
    });
    await openTasks();

    const [row] = rows();
    expect(row!.state).toBe("failed");
    expect(row!.detail).toContain("is not a directory");
  });

  it("asks_the_host_for_a_walk_and_shows_the_task_that_comes_back", async () => {
    const rebuild = vi.spyOn(api, "pathIndexRebuild").mockResolvedValue({
      root: ROOT,
      files: 12_408,
      directories: 1_204,
      truncated: false,
      duration_ms: 812,
    });
    await openTasks();

    const button = document.querySelector('[data-testid="tasks-reindex"]');
    expect(button, "the surface draws no control that asks for a walk").not.toBeNull();
    await click(button);
    expect(rebuild).toHaveBeenCalledTimes(1);

    // The row does not come from the call's return value. It arrives over
    // `task://changed`, which is the host's own record and the same one the Deck reads —
    // so the surface cannot show a walk the task registry does not have.
    await emit(api.TASK_EVENT, task({ id: "tsk_new", state: "running", ended_at: null }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]!.state).toBe("running");
  });

  it("says_what_would_appear_here_when_nothing_has_run_yet", async () => {
    await openTasks();

    expect(document.body.textContent).toContain("No background work this session.");
    // And the control the sentence names is on screen beside it, which is what makes it
    // a route rather than a description.
    expect(document.querySelector('[data-testid="tasks-reindex"]')).not.toBeNull();
  });
});

describe("the Tasks surface: sequences that can be run again", () => {
  it("lists_the_projects_committed_sequences_with_every_line_in_them", async () => {
    await openTasks();

    const rows = sequences();
    expect(rows).toHaveLength(1);
    const row = within(rows[0]!);
    expect(row.text("tasks-sequence-name")).toBe("Cut a release");
    // The path, because two sequences in one repository can share a name and the file is
    // what a reader goes and opens.
    expect(rows[0]!.textContent).toContain("workflows/release.yaml");

    // The count chip is gone because the count is no longer the claim: the lines are
    // there to be read, which is what the surface's own sentence promises and what
    // consent is given to. A row saying "2 steps" over a disclosure was the shape that
    // asked for a decision about something it had not shown.
    expect(row.all("tasks-step-command").map((s) => s.textContent)).toEqual([
      "cargo fmt --check",
      "cargo test --workspace",
    ]);
    expect(rows[0]!.textContent).not.toContain("2 steps");
  });

  it("shows_the_file_s_own_bytes_and_says_which_of_them_a_run_would_change", async () => {
    // The redesign's rule and this product's, which pull in opposite directions until
    // both lines are drawn. Consent to a committed sequence is consent to the bytes in
    // the file, so the file's own line is what a row leads with — holes and all. But
    // `lib/steprunner.ts` submits `workflow_plan`'s output, and its licence to press
    // Return is that every line was listed first. So a step whose default was substituted
    // shows the pair, and neither claim is quietly dropped.
    vi.spyOn(api, "workflows").mockResolvedValue(
      listing({
        workflows: [
          workflow({
            steps: [{ name: null, command: "gh release create v{{version=1.0.2}}" }],
            parameters: [{ name: "version", default: "1.0.2", description: null }],
          }),
        ],
      }),
    );
    vi.spyOn(api, "workflowPlan").mockResolvedValue(
      plan({
        steps: [{ name: null, command: "gh release create v1.0.2", unfilled: [] }],
        unfilled: [],
      }),
    );
    await openTasks();

    const row = within(sequences()[0]!);
    expect(row.text("tasks-step-command")).toBe("gh release create v{{version=1.0.2}}");
    expect(row.text("tasks-step-submitted")).toBe("gh release create v1.0.2");
  });

  it("draws_no_second_line_for_a_step_the_host_did_not_change", async () => {
    // The other half of the rule above. Two identical lines under one another is the
    // interface implying a substitution that did not happen, which is the same defect in
    // the opposite direction.
    await openTasks();

    const row = within(sequences()[0]!);
    expect(row.all("tasks-step-command").map((s) => s.textContent)).toEqual([
      "cargo fmt --check",
      "cargo test --workspace",
    ]);
    expect(row.all("tasks-step-submitted")).toEqual([]);
  });

  it("draws_the_classifiers_own_word_beside_a_line_and_never_one_of_its_own", async () => {
    // The risk word is `command_inspect`'s answer about the line that would be submitted,
    // drawn as the word the classifier used. There is no reading of a command line
    // anywhere in this file: a second one written to draw a chip would eventually
    // disagree with the one that classifies an agent's commands, on the screen where
    // somebody is deciding whether to press Run.
    vi.spyOn(api, "commandInspect").mockImplementation(async (line: string) =>
      line.includes("test") ? inspection("high", ["Runs the whole workspace."]) : inspection("low"),
    );
    await openTasks();

    const row = within(sequences()[0]!);
    await waitFor(() =>
      expect(row.all("tasks-step-risk").map((s) => s.textContent)).toEqual(["low", "high"]),
    );
    expect(api.commandInspect).toHaveBeenCalledWith("cargo fmt --check", ROOT);
  });

  it("says_a_line_is_unclassified_rather_than_leaving_the_column_blank", async () => {
    // The third state, and the one a two-valued version of this collapses into silence:
    // a classifier that could not answer leaves the value null for ever, and a missing
    // word beside a command reads as "nothing to worry about".
    vi.spyOn(api, "commandInspect").mockRejectedValue(new Error("the rules engine is not loaded"));
    await openTasks();

    const row = within(sequences()[0]!);
    await waitFor(() =>
      expect(row.all("tasks-step-risk").map((s) => s.textContent)).toEqual([
        "not classified",
        "not classified",
      ]),
    );
  });

  it("a_sequence_tervin_has_never_run_says_so_rather_than_showing_an_empty_outcome", async () => {
    await openTasks();

    // Not "—", not a blank cell, and deliberately not "never run": the command lines in
    // a workflow are a shell's to type as well, so the only claim Tervin can support is
    // about its own runs.
    expect(text("tasks-sequence-lastrun")).toBe("Never run from Tervin");
  });

  it("a_sequence_that_has_run_shows_how_it_ended_and_how_long_it_took", async () => {
    useWorkspace.setState({
      workflowRuns: {
        [originKey({ root: ROOT, path: "workflows/release.yaml" })]: {
          endedAt: Date.parse("2026-08-17T09:20:00Z"),
          durationMs: 74_000,
          outcome: { kind: "failed", at: 1, status: "failed", exitCode: 101 },
          steps: 2,
        },
      },
    });
    await openTasks();

    // The state word and a concrete duration, which is what spec 21.4 asks the row to
    // carry — and the step it stopped on, because "the sequence failed" is not something
    // anyone can act on.
    expect(text("tasks-sequence-lastrun")).toBe("Failed at step 2 of 2, exit 101 · 1m 14s");
  });

  it("asks_the_host_for_the_lines_each_sequence_would_submit_without_being_asked_to", async () => {
    await openTasks();

    // Read when the surface opens rather than when a row is pressed. That is not a
    // convenience: Run is offered on the row, and a Run offered over lines nobody has
    // read is the thing `lib/steprunner.ts`'s licence to press Return rules out.
    expect(api.workflowPlan).toHaveBeenCalledWith("workflows/release.yaml", []);
    // The strings `workflow_plan` returned, in order. Nothing on this side assembles a
    // command out of a name and an argument — that is `saved::render`'s job, in Rust,
    // and a second renderer here would eventually disagree with it.
    const row = within(sequences()[0]!);
    expect(row.all("tasks-step-command").map((s) => s.textContent)).toEqual([
      "cargo fmt --check",
      "cargo test --workspace",
    ]);
  });

  it("runs_a_sequence_from_this_surface_and_stops_at_the_step_that_fails", async () => {
    vi.spyOn(api, "workflows").mockResolvedValue(
      listing({
        workflows: [
          workflow({
            steps: [
              { name: "format", command: "cargo fmt --check" },
              { name: "test", command: "cargo test --workspace" },
              { name: "tag", command: "git tag -s v1.0.0" },
            ],
          }),
        ],
      }),
    );
    vi.spyOn(api, "workflowPlan").mockResolvedValue(
      plan({
        steps: [
          { name: "format", command: "cargo fmt --check", unfilled: [] },
          { name: "test", command: "cargo test --workspace", unfilled: [] },
          { name: "tag", command: "git tag -s v1.0.0", unfilled: [] },
        ],
      }),
    );
    await openTasks();
    await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));

    await click(within(sequences()[0]!).one("tasks-run"));
    await settle();

    // The first step, and only the first: the second is not typed until the first one's
    // Block says it succeeded.
    expect(written).toEqual(["cargo fmt --check\r"]);

    await emit("block://finished", block("cargo fmt --check", 0));
    await settle();
    expect(written).toEqual(["cargo fmt --check\r", "cargo test --workspace\r"]);

    await emit("block://finished", block("cargo test --workspace", 101));
    await settle();

    const run = useWorkspace.getState().stepRun!;
    expect(run.outcome).toEqual({ kind: "failed", at: 1, status: "failed", exitCode: 101 });
    // The third step was never typed. "Not submitted" rather than "skipped": nothing
    // decided against it, the run simply stopped before reaching it.
    expect(written).toHaveLength(2);
    expect(within(sequences()[0]!).all("tasks-step-state").map((s) => s.textContent)).toEqual([
      "succeeded · exit 0",
      "failed · exit 101",
      "not submitted",
    ]);
    // And the row has the record now, written from the run rather than from anything this
    // surface decided.
    await waitFor(() =>
      expect(text("tasks-sequence-lastrun")).toContain("Failed at step 2 of 3, exit 101"),
    );
  });

  it("draws_each_steps_state_from_the_one_run_the_rest_of_the_app_reads", async () => {
    await openTasks();
    await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));
    await click(within(sequences()[0]!).one("tasks-run"));
    await settle();

    // Step one is in the pane; step two has not been decided against, it simply has not
    // been reached. "Not submitted" would be the wrong word and so would "skipped".
    expect(within(sequences()[0]!).all("tasks-step-state").map((s) => s.textContent)).toEqual([
      "running",
      "waiting its turn",
    ]);

    await emit("block://finished", block("cargo fmt --check", 0));
    await settle();
    expect(within(sequences()[0]!).all("tasks-step-state").map((s) => s.textContent)).toEqual([
      "succeeded · exit 0",
      "running",
    ]);

    // The claim that ties this row to the rest of the app: the words come from the
    // store's single `stepRun`, which is the same object `describeStepRun` writes the
    // notice rail's sentence from — so the two cannot be about different steps.
    const run = useWorkspace.getState().stepRun!;
    expect(text("tasks-run-status")).toBe(describeStepRun(run));
    expect(text("tasks-run-status")).toContain("cargo test --workspace");
  });

  it("a_step_waiting_for_permission_says_so_on_the_step_itself", async () => {
    // Spec 21.4 puts approval state on the step. It is derived from `phase` on every
    // read, so the same store update that moves a run into `waiting` moves this word —
    // there is nothing here to refresh and nothing to go stale.
    vi.spyOn(api, "rulesEvaluate").mockResolvedValue({
      decision: {
        decision: "require_approval",
        request: {
          id: "req_1",
          command: "cargo fmt --check",
          cwd: ROOT,
          risk: {
            tier: "caution",
            reasons: ["Writes to the working tree."],
            enforceable: true,
            summary: "Writes to the working tree.",
          },
          actor: "user",
          requested_at: "2026-08-17T09:30:00Z",
        } as unknown as api.ApprovalRequest,
      } as unknown as api.Decision,
      expansion: null,
    });
    vi.spyOn(api, "rulesPending").mockResolvedValue([]);

    await openTasks();
    await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));
    await click(within(sequences()[0]!).one("tasks-run"));
    await settle();

    expect(within(sequences()[0]!).all("tasks-step-state").map((s) => s.textContent)).toEqual([
      "waiting for permission",
      "waiting its turn",
    ]);
    // And nothing has been typed at the prompt while the question is open.
    expect(written).toEqual([]);
  });

  it("offers_no_run_control_for_a_project_whose_tervin_directory_is_not_enabled", async () => {
    vi.spyOn(api, "workflows").mockResolvedValue(
      listing({ consent: { state: "unasked" } }),
    );

    await openTasks();

    // The route to the question, and no Run at all — not a Run that is greyed out, which
    // would be a control offering something consent has not been given for.
    expect(document.querySelector('[data-testid="tasks-not-enabled"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="tasks-open-directory"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="tasks-run"]')).toBeNull();

    // And the row says which of the four states it is in, in a word and then a sentence.
    const row = within(sequences()[0]!);
    expect(row.text("tasks-sequence-state")).toBe("listed, not enabled");
    expect(row.text("tasks-run-note")).toContain("has not been enabled");

    // The host would refuse `workflow_plan` for exactly this reason, and the surface does
    // not spend a round trip to be told what the listing it already has says. That is the
    // consent answer read once rather than a second refusal path invented here — the
    // failure this replaces is a surface that asks anyway and shows the rejection under a
    // row it had already explained.
    expect(api.workflowPlan).not.toHaveBeenCalled();

    await click(document.querySelector('[data-testid="tasks-open-directory"]'));
    expect(useWorkspace.getState().workspaceDirOpen).toBe(true);
  });

  it("says_a_directory_that_changed_after_consent_is_stale_and_offers_no_run", async () => {
    // The redesign's second state, and the one where "absent, not greyed" is the rule
    // rather than a preference: consent was given to bytes that are no longer the bytes
    // on disk, so there is nothing for a Run control to be offering.
    vi.spyOn(api, "workflows").mockResolvedValue(
      listing({ consent: { state: "stale", at: "2026-08-17T09:00:00Z" } }),
    );

    await openTasks();

    const row = within(sequences()[0]!);
    expect(row.text("tasks-sequence-state")).toBe("stale — bytes changed");
    expect(row.one("tasks-run")).toBeNull();
    expect(row.text("tasks-run-note")).toContain("Read the new lines and consent again");
    // The claim the copy is careful about: `WorkspaceConsent` is one answer over the
    // whole of `.tervin/`, so "this file changed" is narrower than anything the host
    // said and the sentence must not make it.
    expect(row.text("tasks-run-note")).toContain("Something in this project's .tervin/");
    expect(api.workflowPlan).not.toHaveBeenCalled();
  });

  it("says_a_file_that_holds_no_command_line_is_listed_and_adopted_by_nothing", async () => {
    // The redesign's third state. The file parsed, it is in the listing, and there is
    // nothing in it for anything to run — which is a fact worth drawing rather than a row
    // that looks like the other two and does nothing when pressed.
    vi.spyOn(api, "workflows").mockResolvedValue(
      listing({ workflows: [workflow({ name: "Nothing yet", steps: [] })] }),
    );

    await openTasks();

    const row = within(sequences()[0]!);
    expect(row.text("tasks-sequence-state")).toBe("listed, runs nothing");
    expect(row.all("tasks-step-command")).toEqual([]);
    expect(row.one("tasks-run")).toBeNull();
    expect(row.text("tasks-run-note")).toContain("nothing to consent to");
  });

  it("says_what_a_file_declares_that_this_build_does_not_act_on", async () => {
    // Read and listed, and adopted by nothing — at the granularity where that is literally
    // true. A key the parser saw and ignores is invisible to whoever committed it, and the
    // file is where they will look for the mistake.
    vi.spyOn(api, "workflows").mockResolvedValue(
      listing({
        workflows: [
          workflow({ unrecognised: ["on_failure"], unused_arguments: ["channel"] }),
        ],
      }),
    );

    await openTasks();

    const said = within(sequences()[0]!).text("tasks-sequence-unused");
    expect(said).toContain("on_failure");
    expect(said).toContain("channel");
    expect(said).toContain("adopted by nothing");
  });

  it("will_not_start_a_sequence_whose_holes_have_no_default", async () => {
    vi.spyOn(api, "workflows").mockResolvedValue(
      listing({
        workflows: [
          workflow({
            steps: [{ name: null, command: "cargo publish -p {{crate}}" }],
            parameters: [{ name: "crate", default: null, description: null }],
          }),
        ],
      }),
    );
    vi.spyOn(api, "workflowPlan").mockResolvedValue(
      plan({
        steps: [
          { name: null, command: "cargo publish -p {{crate}}", unfilled: ["crate"] },
        ],
        unfilled: ["crate"],
      }),
    );
    await openTasks();
    await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));

    const row = within(sequences()[0]!);
    // The hole is still in the command on screen — removing it would turn
    // `cargo publish -p {{crate}}` into a line that runs with an argument missing. And
    // there is no second line under it, because `saved::render` left the hole standing:
    // what the file says and what a run would submit are the same string here.
    expect(row.text("tasks-step-command")).toBe("cargo publish -p {{crate}}");
    expect(row.all("tasks-step-submitted")).toEqual([]);
    expect(row.text("tasks-detail-unfilled")).toContain("crate");
    // Disabled and not absent, unlike the two consent states above, and the difference is
    // the reader: consent is not theirs to give from this row, and a hole is a condition
    // they can clear. The reason is on screen beside the control rather than only in its
    // tooltip — `docs/INDICATION.md` §5 records that a tooltip may never open in the
    // shipped webview.
    expect(row.one("tasks-run")).toHaveProperty("disabled", true);
    expect(row.text("tasks-run-note")).toContain("cannot be started from here");

    // And there is one route to filling it rather than a second set of fields here:
    // the button opens the Workflows panel on *this* workflow's fill screen, which is
    // the one place in the product a value is typed into a committed command line.
    await click(row.one("tasks-fill"));
    expect(useWorkspace.getState().workflowsOpen).toBe(true);
    await settle();
    expect(document.querySelector('[data-testid="workflow-value-crate"]')).not.toBeNull();
  });

  it("does_not_show_one_sequences_run_against_another_sequences_steps", async () => {
    const DEPLOY = workflow({
      path: "workflows/deploy.yaml",
      name: "Deploy",
      steps: [{ name: null, command: "./deploy.sh" }],
    });
    vi.spyOn(api, "workflows").mockResolvedValue(listing({ workflows: [workflow(), DEPLOY] }));
    vi.spyOn(api, "workflowPlan").mockImplementation(async (path) =>
      path === "workflows/deploy.yaml"
        ? plan({
            path: "workflows/deploy.yaml",
            name: "Deploy",
            steps: [{ name: null, command: "./deploy.sh", unfilled: [] }],
          })
        : plan(),
    );
    await openTasks();
    await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));

    await click(within(sequences()[0]!).one("tasks-run"));
    await settle();

    // Both sequences are on screen throughout, which is what makes this a claim rather
    // than a consequence of one of them being hidden. The run's words are on the file its
    // `origin` names and on no other: the second row's commands have nothing running
    // them, and a state word there would say otherwise about a line nothing submitted.
    const [release, deploy] = sequences().map(within);
    expect(release!.all("tasks-step-state")).toHaveLength(2);
    expect(deploy!.text("tasks-step-command")).toBe("./deploy.sh");
    expect(deploy!.all("tasks-step-state")).toEqual([]);
    expect(deploy!.one("tasks-run-status")).toBeNull();
    expect(release!.one("tasks-run-status")).not.toBeNull();

    // And the second sequence offers no Run while the first is going, with the sentence
    // naming the run that is holding it rather than a control that would silently queue.
    expect(deploy!.one("tasks-run")).toHaveProperty("disabled", true);
    expect(deploy!.text("tasks-run-note")).toContain("Cut a release");
  });

  it("stops_saying_a_read_is_in_progress_once_that_read_has_failed", async () => {
    // The sweep's ninth batch, one component down and one state further in. The failure
    // and the value are two pieces of state, so a rejection leaves the plan null for ever
    // — and a sentence keyed on "have I got one" goes on saying the lines are being read,
    // directly under the host's own sentence saying they could not be.
    vi.spyOn(api, "workflowPlan").mockRejectedValue({
      code: "no_such_workflow",
      message: "workflows/release.yaml is not one of the workflows found.",
    });
    await openTasks();

    const row = within(sequences()[0]!);
    await waitFor(() =>
      expect(row.text("tasks-detail-problem")).toContain("is not one of the workflows found"),
    );
    expect(row.one("tasks-detail-reading")).toBeNull();
    expect(row.text("tasks-run-note")).toContain("could not be read");
    // The file's own lines are still on screen, because they came with the listing and
    // nothing about them failed.
    expect(row.all("tasks-step-command").map((s) => s.textContent)).toEqual([
      "cargo fmt --check",
      "cargo test --workspace",
    ]);
    expect(row.one("tasks-run")).toHaveProperty("disabled", true);
  });

  it("offers_no_run_for_a_plan_that_does_not_pair_with_the_lines_on_screen", async () => {
    // Reachable rather than defensive: the listing and the plan are two reads of the same
    // file, and a `git pull` between them is exactly the case `.tervin/`'s consent digest
    // exists for. The row cannot pair three submitted lines with two written ones, so it
    // draws none of them — and a Run offered over lines nobody was shown is the sentence
    // `lib/steprunner.ts` spends its header buying.
    vi.spyOn(api, "workflowPlan").mockResolvedValue(
      plan({
        steps: [
          { name: "format", command: "cargo fmt --check", unfilled: [] },
          { name: "test", command: "cargo test --workspace", unfilled: [] },
          { name: "tag", command: "git tag -s v1.0.0", unfilled: [] },
        ],
      }),
    );
    await openTasks();
    await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));

    const row = within(sequences()[0]!);
    expect(row.all("tasks-step-submitted")).toEqual([]);
    expect(row.one("tasks-run")).toHaveProperty("disabled", true);
    expect(written).toEqual([]);
  });

  it("says_a_project_has_no_sequences_rather_than_drawing_an_empty_group", async () => {
    vi.spyOn(api, "workflows").mockResolvedValue(listing({ present: false, workflows: [] }));
    await openTasks();

    expect(text("tasks-sequences-empty")).toContain("This project has no runnable sequences");
    // No control that would create one: Tervin reads `.tervin/` and never writes it.
    expect(document.querySelector('[data-testid="tasks-run"]')).toBeNull();
  });

  it("lists_a_file_it_could_not_read_with_the_parsers_own_sentence", async () => {
    // Dropping it would leave whoever committed the file looking at a list their
    // sequence is missing from, with nothing anywhere saying the file was even seen.
    vi.spyOn(api, "workflows").mockResolvedValue(
      listing({
        workflows: [],
        problems: [
          {
            path: "workflows/broken.yaml",
            member: "workflow",
            sentence: "workflows/broken.yaml:4:3 — mapping values are not allowed here",
          },
        ],
      }),
    );
    await openTasks();

    expect(text("tasks-sequence-problem")).toContain("mapping values are not allowed here");
    // And it is not offered as something to run: it is not a sequence, it is a file.
    expect(all("tasks-sequence-row")).toHaveLength(0);
  });

  it("keeps_every_sequence_and_its_lines_in_a_narrow_window_and_moves_the_path_off_the_title", async () => {
    // This surface used to be a `TwoColumn` and folded at 860 with the four beside it.
    // One column at every width is what the redesign asks for, and it is not the same
    // thing as "narrow does nothing": a sequence's name and its source path both have to
    // be readable, and side by side at 700 the path is the half that ellipsises. A path
    // is what a reader goes and opens, so it takes its own line and the name keeps the
    // measure.
    setWindowWidth(700);
    try {
      await openTasks();

      const row = sequences()[0]!;
      expect(sequences()).toHaveLength(1);
      // Nothing is collapsed and there is no control offering a column back, because none
      // was taken away.
      expect(document.querySelector('[data-testid="twocolumn-toggle"]')).toBeNull();
      expect(within(row).all("tasks-step-command").map((s) => s.textContent)).toEqual([
        "cargo fmt --check",
        "cargo test --workspace",
      ]);

      // The path is drawn once, and it is no longer a sibling of the title on its line.
      const paths = [...row.querySelectorAll("span")].filter(
        (el) => el.textContent === "workflows/release.yaml",
      );
      expect(paths).toHaveLength(1);
      expect(paths[0]!.parentElement).not.toBe(
        within(row).one("tasks-sequence-name")!.parentElement,
      );
    } finally {
      // The harness sets this once in `beforeAll`, so a width left behind here would be
      // every later test's window.
      setWindowWidth(1400);
    }
  });

  it("a_slower_answer_for_one_sequence_has_nowhere_to_land_but_its_own_row", async () => {
    // Two sequences are two reads with no ordering between them. This used to be a race a
    // ref had to catch — one detail column, one subject, and an answer for the row you
    // left had to be dropped by hand or the header would name one file over another
    // file's commands. The plans are keyed by path now, so the failure is unrepresentable
    // rather than defended against; what this asserts is that it stayed that way, and
    // that a row still waiting says so rather than drawing a blank.
    const DEPLOY = workflow({
      path: "workflows/deploy.yaml",
      name: "Deploy",
      description: "Push the built image.",
      steps: [{ name: "push", command: "./deploy.sh production" }],
    });
    vi.spyOn(api, "workflows").mockResolvedValue(listing({ workflows: [workflow(), DEPLOY] }));

    // Held rather than delayed by a timer: the resolutions are released by hand below, so
    // "deploy answered second" is the test's decision and not a race it hopes to win.
    const held = new Map<string, (plan: api.WorkflowPlan) => void>();
    vi.spyOn(api, "workflowPlan").mockImplementation(
      (path) => new Promise<api.WorkflowPlan>((resolve) => held.set(path, resolve)),
    );

    await openTasks();

    // Neither row has its submittable lines yet, and both say so — the file's own lines
    // are on screen, which is what consent covers, and the second answer is outstanding.
    for (const row of sequences().map(within)) {
      expect(row.text("tasks-detail-reading")).toBe(
        "Reading the commands this sequence would submit…",
      );
      expect(row.one("tasks-run")).toHaveProperty("disabled", true);
    }

    // Release answers first, and lands on release.
    await act(async () => {
      held.get("workflows/release.yaml")!(plan());
      await Promise.resolve();
    });

    const [release, deploy] = sequences().map(within);
    expect(release!.one("tasks-detail-reading")).toBeNull();
    expect(release!.all("tasks-step-command").map((el) => el.textContent)).toEqual([
      "cargo fmt --check",
      "cargo test --workspace",
    ]);
    // Deploy is untouched by it: still its own line, still waiting, still no Run.
    expect(deploy!.all("tasks-step-command").map((el) => el.textContent)).toEqual([
      "./deploy.sh production",
    ]);
    expect(deploy!.text("tasks-detail-reading")).toBe(
      "Reading the commands this sequence would submit…",
    );

    // And the answer it was waiting for still arrives, on it.
    await act(async () => {
      held.get("workflows/deploy.yaml")!(
        plan({
          path: "workflows/deploy.yaml",
          name: "Deploy",
          steps: [{ name: "push", command: "./deploy.sh production", unfilled: [] }],
        }),
      );
      await Promise.resolve();
    });
    expect(within(sequences()[1]!).one("tasks-detail-reading")).toBeNull();
  });

  it("says_why_a_sequence_past_the_eager_read_has_no_run_and_names_the_screen_that_reads_it", async () => {
    // The cap is a real bound on how many round trips opening this surface makes, and a
    // bound that hid rows or drew them as though they had been read would be the cost
    // paid in the one currency this product does not spend. So the thirteenth sequence is
    // listed with the file's own lines, carries no Run and no risk word, and its sentence
    // says which of those two facts is why.
    // A line of its own for each, because the classifier's answers are keyed by the line
    // rather than by the sequence: thirteen files that all say `cargo test --workspace`
    // would leave the last one showing a risk word it never asked for, which is the
    // dedupe working and not the claim under test.
    const many = Array.from({ length: 13 }, (_, i) =>
      workflow({
        path: `workflows/w${i}.yaml`,
        name: `Sequence ${i}`,
        steps: [{ name: null, command: `./script-${i}.sh` }],
      }),
    );
    vi.spyOn(api, "workflows").mockResolvedValue(listing({ workflows: many }));

    await openTasks();

    expect(sequences()).toHaveLength(13);
    expect(vi.mocked(api.workflowPlan).mock.calls.map((c) => c[0])).toHaveLength(12);
    expect(vi.mocked(api.commandInspect).mock.calls.map((c) => c[0])).not.toContain(
      "./script-12.sh",
    );

    const last = within(sequences()[12]!);
    expect(last.all("tasks-step-command").map((s) => s.textContent)).toEqual([
      "./script-12.sh",
    ]);
    expect(last.all("tasks-step-risk")).toEqual([]);
    expect(last.one("tasks-run")).toBeNull();
    // The claim, in the words the sentence uses now: what this sequence would submit has
    // not been read, and that is why there is no Run. It used to say "was not one of the
    // twelve read when the surface opened", and twelve is `SEQUENCES_READ_ON_OPEN` — a
    // bound the reader cannot see, cannot act on, and would have to count rows to check.
    expect(last.text("tasks-run-note")).toContain("has not been read, so Run is not offered");

    // And the route is one screen that reads one file rather than a second control here
    // doing what the surface already did for the twelve above it.
    await click(last.one("tasks-open-in-workflows"));
    expect(useWorkspace.getState().workflowsOpen).toBe(true);
  });
});
