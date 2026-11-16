/**
 * What Overview decides, read off the pure derivations rather than off the markup.
 *
 * Every claim here is about a figure and where it came from: a count is the count of
 * something named, an absence is a sentence rather than a zero, and nothing has a
 * denominator that nobody stored.
 */

import { describe, expect, it } from "vitest";
import type * as api from "../../lib/api";
import { COLUMNS } from "../../lib/board";
import { deadlineFor } from "../../lib/deadline";
import { waitingOnYou, type ThreadView } from "../../lib/store";
import {
  ABSENCES, gateRows, knowledgeRows, repositoryRow, runRows, taskCounts, threadRows,
} from "./useOverview";

const NOW = Date.parse("2026-11-14T12:00:00Z");

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_one", profileId: "p1", runtimeId: "claude-code", title: "fix the flaky auth test",
    state: "executing", events: [], capabilities: null, permissions: null, paneId: null,
    info: null, ...over,
  };
}

function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req", action: "rm -rf ./build", kind: "command", cwd: "/repo", host: "local",
    thread_id: "thr_one", actor: "claude-code",
    risk: { level: "high", categories: [], reasons: [], side_effects: [], matched_rule: null, enforceable: true },
    reason: "Deletes files.", interceptable: true, created_at: "2026-11-14T11:59:00Z",
    available_scopes: [{ scope: "once" }], ...over,
  } as api.ApprovalRequest;
}

function card(id: string, status: api.Task["status"], criteria: boolean[] = []): api.TaskCard {
  return {
    task: {
      id, project_root: "/repo", spec_id: null, key: `TERV-${id}`, title: `Task ${id}`, body: "",
      status, role_id: null, execution_mode: "single_agent", isolation: "worktree", branch: null,
      worktree: null, port: null, thread_id: null, created_at: "2026-11-01T09:00:00Z",
      updated_at: "2026-11-01T09:00:00Z", archived_at: null,
    },
    criteria: criteria.map((met, i) => ({
      id: `c_${id}_${i}`, task_id: id, text: "It works", test_name: null,
      met_at: met ? "2026-11-02T09:00:00Z" : null,
    })),
  };
}

function gate(over: Partial<NonNullable<api.GateReview["gate"]>> = {}): api.GateReview {
  return {
    gate: {
      id: "gate_1", kind: "pr", task_id: "1", spec_id: null, thread_id: null,
      summary: "Ready for review", deadline_kind: "nothing_waiting",
      requested_at: "2026-11-14T11:55:00Z", answered_at: null, answer: null, ...over,
    },
    task: card("1", "in_review").task, thread_live: false, merge_target: null,
  };
}

function run(over: Partial<api.SealedRun> = {}): api.SealedRun {
  return {
    id: "run_1", seq: 1, parent_id: null, actor: { kind: "agent", runtime_id: "codex" },
    intent: "cargo test", cwd: "/repo", repo_root: "/repo", worktree: null, branch: "main",
    started_at: "2026-11-14T09:00:00Z", ended_at: "2026-11-14T09:01:00Z", exit_code: 0,
    outcome: "ok", gate: "observed", thread_id: null, block_id: null, cost_json: null,
    task_id: null, spec_hash: null, hash: "a".repeat(64), prev_hash: "0".repeat(64), ...over,
  } as api.SealedRun;
}

const INDEX: api.IndexStatus = { root: "/repo", files: 1204, directories: 88, truncated: false, duration_ms: 412 };

function walk(over: Partial<api.BackgroundTask> = {}): api.BackgroundTask {
  return {
    id: "bt_1", kind: "project_index", title: "Indexing /repo", state: "running",
    started_at: "2026-11-14T11:59:50Z", progress: { done: 340, unit: "files" }, ...over,
  };
}

describe("Overview's Thread rows", () => {
  it("a_thread_with_two_open_requests_is_one_row_that_says_two_decisions_waiting", () => {
    const rows = threadRows(
      [thread({ state: "waiting_for_permission" })],
      [request({ id: "a" }), request({ id: "b" })],
      NOW,
    );
    expect(rows.waiting).toHaveLength(1);
    expect(rows.waiting[0]!.sub).toBe("2 decisions waiting");
  });

  it("the_waiting_count_is_threads_and_is_the_same_number_the_bell_reads", () => {
    const threads = [
      thread({ id: "a", state: "waiting_for_permission" }),
      thread({ id: "b", state: "awaiting_input" }),
      thread({ id: "c", state: "executing" }),
    ];
    const pending = [request({ id: "1", thread_id: "a" }), request({ id: "2", thread_id: "a" })];
    expect(threadRows(threads, pending, NOW).waiting).toHaveLength(waitingOnYou(threads).length);
  });

  it("a_gate_tervin_can_only_observe_says_observed_in_the_rows_words", () => {
    const rows = threadRows(
      [thread({ state: "waiting_for_permission" })],
      [request({ interceptable: false })],
      NOW,
    );
    expect(rows.waiting[0]!.pill.label).toBe("waiting for permission · observed");
    const gated = threadRows([thread({ state: "waiting_for_permission" })], [request()], NOW);
    expect(gated.waiting[0]!.pill.label).toBe("waiting for permission");
  });

  it("a_thread_with_no_role_draws_no_role_rather_than_a_placeholder", () => {
    const rows = threadRows(
      [thread({ id: "a" }), thread({ id: "b", role: { id: "r1", name: "Reviewer" } })],
      [],
      NOW,
    );
    expect(rows.running.map((row) => row.role)).toEqual([null, "Reviewer"]);
  });

  it("a_working_thread_is_under_running_now_and_a_finished_one_is_under_neither", () => {
    const rows = threadRows(
      [thread({ id: "a", state: "editing" }), thread({ id: "b", state: "completed" }), thread({ id: "c", state: "failed" })],
      [],
      NOW,
    );
    expect(rows.running.map((row) => row.id)).toEqual(["a"]);
    expect(rows.waiting).toEqual([]);
  });

  it("the_row_carries_the_weakest_deadline_among_its_requests", () => {
    const mine = [
      request({ id: "open" }),
      request({ id: "passed", created_at: "2026-11-14T11:00:00Z", holds_until: "2026-11-14T11:00:05Z" }),
    ];
    const rows = threadRows([thread({ state: "waiting_for_permission" })], mine, NOW);
    expect(rows.waiting[0]!.deadline).toEqual(deadlineFor(mine, NOW));
    expect(rows.waiting[0]!.deadline!.word).toBe(deadlineFor([mine[1]!], NOW)!.word);
    expect(threadRows([thread()], [], NOW).running[0]!.deadline).toBeNull();
  });
});

describe("Overview's board, ledger and index rows", () => {
  it("counts_tasks_per_board_column_and_says_how_many_are_in_no_column", () => {
    const counts = taskCounts([
      card("1", "backlog"), card("2", "ready"), card("3", "in_progress"),
      card("4", "in_review"), card("5", "done"), card("6", "cancelled"),
    ]);
    expect(counts.columns).toEqual(COLUMNS.map((column) => ({ title: column.title, count: column.id === "backlog" ? 2 : 1 })));
    expect(counts.outside).toBe("2 in no column: done or cancelled");
    expect(counts.total).toBe(6);
  });

  it("criteria_met_is_out_of_the_criteria_somebody_wrote_and_says_none_written_at_zero", () => {
    expect(taskCounts([card("1", "backlog", [true, false]), card("2", "ready", [true])]).criteria)
      .toBe("2 of 3 acceptance criteria marked met by a person");
    expect(taskCounts([card("1", "backlog")]).criteria).toBe("no acceptance criteria written");
  });

  it("an_open_gate_row_names_its_kind_its_task_and_how_long_it_has_been_open", () => {
    const [row] = gateRows([gate()], NOW);
    expect(row).toMatchObject({ kind: "Pull request gate", task: "TERV-1 Task 1", age: "5m 00s", deadline: "nothing waits" });
    // A Task with no open gate is in `gate_list`'s answer and is not a gate.
    expect(gateRows([{ ...gate(), gate: null }], NOW)).toEqual([]);
  });

  it("a_gate_a_hook_holds_says_it_is_denied_when_the_hold_runs_out_not_that_it_fails_open", () => {
    // Since Claude Code 2.1.295 the hook fails closed, and on every release Tervin denies a
    // call whose hold runs out. The stored word `fails_open` is kept for old rows; the word
    // drawn is what happens.
    const [row] = gateRows([gate({ deadline_kind: "fails_open" })], NOW);
    expect(row!.deadline).toBe("held, then denied");
    expect(row!.deadline).not.toMatch(/fails open/);
  });

  it("a_run_tervin_only_observed_is_labelled_observed_and_never_approved", () => {
    const [row] = runRows([run({ gate: "observed" })]);
    expect(row!.gate).toBe("Observed, not gated");
    expect(`${row!.gate} ${row!.gateWhy}`).not.toMatch(/approved|allowed/i);
    expect(row).toMatchObject({ intent: "cargo test", actor: "codex", outcome: "Succeeded" });
  });

  it("a_capped_walk_says_walk_capped_beside_the_file_count", () => {
    const [files] = knowledgeRows({ value: { ...INDEX, truncated: true } }, []);
    expect(files).toMatchObject({ name: "Files indexed", value: "1204" });
    expect(files!.detail).toContain("walk capped");
    expect(knowledgeRows({ value: INDEX }, [])[0]!.detail).not.toContain("capped");
  });

  it("a_running_walk_is_a_count_and_a_unit_with_no_total", () => {
    const row = knowledgeRows({ value: INDEX }, [walk()])[1]!;
    expect(row).toMatchObject({ name: "Indexing", value: "340 files", detail: "Counting up, no total known yet" });
    for (const key of ["total", "percent", "fraction"]) expect(row).not.toHaveProperty(key);
  });

  it("with_no_walk_running_the_row_says_how_long_the_last_one_took", () => {
    const row = knowledgeRows({ value: INDEX }, [walk({ state: "succeeded", ended_at: "2026-11-14T11:59:51Z" })])[1]!;
    expect(row).toMatchObject({ value: "not running", detail: "last walk took 412 ms" });
    // An index that could not be read has no duration to report, and says so.
    const [files, indexing] = knowledgeRows({ problem: "the index is locked" }, []);
    expect(files).toMatchObject({ value: "not read", detail: "The index could not be read: the index is locked" });
    expect(indexing!.detail).not.toContain("ms");
  });

  it("embeddings_says_none_and_that_tervin_indexes_paths_not_content", () => {
    expect(knowledgeRows({ value: INDEX }, []).at(-1)).toEqual({
      name: "Embeddings", value: "none", detail: "Tervin indexes paths, not content.",
    });
  });

  it("recent_verdicts_is_named_as_not_drawn_and_says_which_command_it_waits_on", () => {
    const verdicts = ABSENCES.find((absence) => absence.what === "Recent verdicts");
    expect(verdicts, "Overview draws no Recent verdicts and does not say so").toBeDefined();
    expect(verdicts!.because).toContain("verdict_recent");
  });

  it("a_project_with_no_git_status_says_so_instead_of_a_branch", () => {
    expect(repositoryRow(null).value).toBe("no Git status");
    const status = { root: "/repo", branch: "main", head_sha: "abc1234", detached: false, upstream: null,
      ahead: 0, behind: 0, files: [{}, {}], dirty: true, operation_in_progress: null } as unknown as api.RepoStatus;
    expect(repositoryRow(status)).toMatchObject({ value: "main", detail: "2 changed files" });
  });
});
