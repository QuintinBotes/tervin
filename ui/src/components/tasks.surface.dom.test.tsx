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
  // The listing is read on mount; every claim about the sequences column waits on it.
  await act(async () => {
    await Promise.resolve();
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
  it("lists_the_projects_committed_sequences_beside_the_background_work", async () => {
    await openTasks();

    const sequences = all("tasks-sequence-row");
    expect(sequences).toHaveLength(1);
    expect(sequences[0]!.textContent).toContain("Cut a release");
    // The path, because two sequences in one repository can share a name and the file is
    // what a reader goes and opens.
    expect(sequences[0]!.textContent).toContain("workflows/release.yaml");
    expect(sequences[0]!.textContent).toContain("2 steps");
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

  it("shows_the_exact_lines_the_host_rendered_when_a_sequence_is_chosen", async () => {
    await openTasks();
    await click(all("tasks-sequence-row")[0]!);
    await settle();

    // The strings `workflow_plan` returned, in order. Nothing on this side assembles a
    // command out of a name and an argument — that is `saved::render`'s job, in Rust,
    // and a second renderer here would eventually disagree with it.
    expect(all("tasks-step-command").map((s) => s.textContent)).toEqual([
      "cargo fmt --check",
      "cargo test --workspace",
    ]);
    expect(api.workflowPlan).toHaveBeenCalledWith("workflows/release.yaml", []);
  });

  it("runs_a_sequence_from_this_surface_and_stops_at_the_step_that_fails", async () => {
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
    await click(all("tasks-sequence-row")[0]!);
    await settle();

    await click(document.querySelector('[data-testid="tasks-run"]'));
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
    expect(all("tasks-step-state").map((s) => s.textContent)).toEqual([
      "succeeded · exit 0",
      "failed · exit 101",
      "not submitted",
    ]);
    // And the row on the left has the record now, written from the run rather than from
    // anything this surface decided.
    await waitFor(() =>
      expect(text("tasks-sequence-lastrun")).toContain("Failed at step 2 of 3, exit 101"),
    );
  });

  it("draws_each_steps_state_from_the_one_run_the_rest_of_the_app_reads", async () => {
    await openTasks();
    await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));
    await click(all("tasks-sequence-row")[0]!);
    await settle();
    await click(document.querySelector('[data-testid="tasks-run"]'));
    await settle();

    // Step one is in the pane; step two has not been decided against, it simply has not
    // been reached. "Not submitted" would be the wrong word and so would "skipped".
    expect(all("tasks-step-state").map((s) => s.textContent)).toEqual([
      "running",
      "waiting its turn",
    ]);

    await emit("block://finished", block("cargo fmt --check", 0));
    await settle();
    expect(all("tasks-step-state").map((s) => s.textContent)).toEqual([
      "succeeded · exit 0",
      "running",
    ]);

    // The claim that ties this column to the rest of the app: the words come from the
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
    await click(all("tasks-sequence-row")[0]!);
    await settle();
    await click(document.querySelector('[data-testid="tasks-run"]'));
    await settle();

    expect(all("tasks-step-state").map((s) => s.textContent)).toEqual([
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
    // The host refuses the plan for the same reason, and the surface must not have a
    // second answer to it.
    vi.spyOn(api, "workflowPlan").mockRejectedValue({
      code: "workspace_not_enabled",
      message:
        "This project's .tervin/ is not enabled. Open “Project directory” in the command " +
        "palette to read the command lines it holds, and enable them there.",
    });

    await openTasks();
    await click(all("tasks-sequence-row")[0]!);
    await settle();

    // The route to the question, and no Run at all — not a Run that is greyed out, which
    // would be a control offering something consent has not been given for.
    expect(document.querySelector('[data-testid="tasks-not-enabled"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="tasks-open-directory"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="tasks-run"]')).toBeNull();
    expect(text("tasks-detail-problem")).toContain("is not enabled");

    await click(document.querySelector('[data-testid="tasks-open-directory"]'));
    expect(useWorkspace.getState().workspaceDirOpen).toBe(true);
  });

  it("will_not_start_a_sequence_whose_holes_have_no_default", async () => {
    vi.spyOn(api, "workflows").mockResolvedValue(
      listing({
        workflows: [
          workflow({ parameters: [{ name: "crate", default: null, description: null }] }),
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
    await click(all("tasks-sequence-row")[0]!);
    await settle();

    // The hole is still in the command on screen — removing it would turn
    // `cargo publish -p {{crate}}` into a line that runs with an argument missing.
    expect(text("tasks-step-command")).toBe("cargo publish -p {{crate}}");
    expect(text("tasks-detail-unfilled")).toContain("crate");
    expect(document.querySelector('[data-testid="tasks-run"]')).toHaveProperty("disabled", true);

    // And there is one route to filling it rather than a second set of fields here:
    // the button opens the Workflows panel on *this* workflow's fill screen, which is
    // the one place in the product a value is typed into a committed command line.
    await click(document.querySelector('[data-testid="tasks-fill"]'));
    expect(useWorkspace.getState().workflowsOpen).toBe(true);
    await settle();
    expect(document.querySelector('[data-testid="workflow-value-crate"]')).not.toBeNull();
  });

  it("does_not_show_one_sequences_run_against_another_sequences_steps", async () => {
    vi.spyOn(api, "workflows").mockResolvedValue(
      listing({
        workflows: [workflow(), workflow({ path: "workflows/deploy.yaml", name: "Deploy" })],
      }),
    );
    await openTasks();
    await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));
    await click(all("tasks-sequence-row")[0]!);
    await settle();
    await click(document.querySelector('[data-testid="tasks-run"]'));
    await settle();
    expect(all("tasks-step-state")).toHaveLength(2);

    // The other sequence, while the first one is still going. Its steps have no state:
    // nothing is running them, and drawing the first sequence's words here would say
    // otherwise about commands nothing has submitted.
    vi.spyOn(api, "workflowPlan").mockResolvedValue(
      plan({
        path: "workflows/deploy.yaml",
        name: "Deploy",
        steps: [{ name: null, command: "./deploy.sh", unfilled: [] }],
      }),
    );
    await click(all("tasks-sequence-row")[1]!);
    await settle();

    expect(text("tasks-step-command")).toBe("./deploy.sh");
    expect(all("tasks-step-state")).toEqual([]);
    expect(document.querySelector('[data-testid="tasks-run-status"]')).toBeNull();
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

  it("collapses_to_one_column_in_a_narrow_window_like_every_other_two_column_surface", async () => {
    // `TasksSurface` is a `TwoColumn`, and `TwoColumn` collapses at 860 — the width at
    // which Plan, Agents, Review and History all fold. A surface that kept both columns
    // there would be a window that reflowed everywhere except on this one screen.
    setWindowWidth(700);
    try {
      await openTasks();

      // The supporting column is gone and the way back to it is the labelled control
      // `TwoColumn` draws, not a second squeezed column. Step detail is what is left, so
      // the right column is the one still standing.
      expect(all("tasks-sequence-row")).toHaveLength(0);
      const back = document.querySelector('[data-testid="twocolumn-toggle"]');
      expect(back, "no control offering the list this surface collapsed").not.toBeNull();
      expect(back!.textContent).toBe("Tasks");

      await click(back);
      expect(all("tasks-sequence-row")).toHaveLength(1);
    } finally {
      // The harness sets this once in `beforeAll`, so a width left behind here would be
      // every later test's window.
      setWindowWidth(1400);
    }
  });

  it("a_slower_answer_for_the_row_left_behind_never_reaches_the_step_column", async () => {
    // Selecting a row is synchronous and its lines are a round trip away, so two clicks
    // are two requests with no ordering between them. The claim is about what the reader
    // is shown: the column names one sequence in its header, so the commands under it
    // have to be that sequence's — a header and a body from different files is the
    // interface stating something untrue about what pressing Run would submit.
    const DEPLOY = workflow({
      path: "workflows/deploy.yaml",
      name: "Deploy",
      description: "Push the built image.",
      steps: [{ name: "push", command: "./deploy.sh production" }],
    });
    vi.spyOn(api, "workflows").mockResolvedValue(listing({ workflows: [workflow(), DEPLOY] }));

    // Held rather than delayed by a timer: the resolutions are released by hand below, so
    // "release answered second" is the test's decision and not a race it hopes to win.
    const held = new Map<string, (plan: api.WorkflowPlan) => void>();
    vi.spyOn(api, "workflowPlan").mockImplementation(
      (path) => new Promise<api.WorkflowPlan>((resolve) => held.set(path, resolve)),
    );

    await openTasks();
    const sequences = all("tasks-sequence-row");
    await click(sequences[0]!); // release.yaml
    await click(sequences[1]!); // deploy.yaml

    // Release's answer lands after deploy was chosen, which is the whole failure.
    await act(async () => {
      held.get("workflows/release.yaml")!(plan());
      await Promise.resolve();
    });

    // Scoped to the step column rather than to `document.body`. The claim is that
    // release's commands never reach the column deploy's header names, and the body
    // holds a notice rail: a run that failed earlier in this file leaves "Cut a release
    // stopped at step 1 of 2, `cargo fmt --check`" on screen, which is a true sentence
    // about a different thing and made this fail whenever it was still there. Under a
    // saturated run it still was.
    expect(all("tasks-step-command").map((el) => el.textContent)).not.toContain(
      "cargo fmt --check",
    );
    expect(text("tasks-detail-reading")).toBe(
      "Reading the commands this sequence would submit…",
    );

    // And the answer that was asked for still arrives.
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
    expect(all("tasks-step-command").map((el) => el.textContent)).toEqual([
      "./deploy.sh production",
    ]);
  });
});
