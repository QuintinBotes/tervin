/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { ReviewSurface } from "./ReviewSurface";
import { useChanges } from "./useChanges";
import { arena, lane } from "../board/lanes.testkit";

vi.mock("../../lib/api", async (load) => ({
  ...await load<typeof import("../../lib/api")>(),
  arenaPick: vi.fn(), gateList: vi.fn(), gateAnswer: vi.fn(), taskVerdict: vi.fn(), prCompose: vi.fn(), prStatus: vi.fn(),
}));

function task(id = "task_a", over: Partial<api.Task> = {}): api.Task {
  return {
    id, project_root: "/repo", spec_id: null, key: id, title: `Review ${id}`,
    body: "The requested work", status: "in_review", role_id: null,
    execution_mode: "single_agent", isolation: "worktree", branch: null,
    worktree: null, port: null, thread_id: null, created_at: "2026-09-18T00:00:00Z",
    updated_at: "2026-09-18T00:00:00Z", archived_at: null, ...over,
  };
}
function reviewTask(row = task(), gated = true, live = false, seen: Partial<api.GateReview> = {}): api.GateReview {
  return { task: row, thread_live: live, merge_target: "main", role_name: null, role_colour: null,
    runtime_name: null, runtime_source: null, tests: null, tests_command: null, ...seen, gate: gated ? {
    id: `gate_${row.id}`, kind: "pr" as const, task_id: row.id, spec_id: null,
    thread_id: row.thread_id, summary: row.title, deadline_kind: "nothing_waiting" as const,
    requested_at: row.created_at, answered_at: null, answer: null,
  } : null };
}
/** A Task with nowhere to open a pull request, so nothing about a verdict changes. */
const noPullRequest = (): api.PullRequestView => ({
  read_at: "2026-12-10T09:41:00Z", repo: null, branch: null, local_head: null, pushed_head: null,
  recorded: null, absent: "This repository has no `origin` remote, so there is nowhere to open a pull request.",
  problem: null, create: null, pull_request: null, finished: false,
});
const NOTHING: api.Shown = { kind: "nothing" };
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
async function choose(view: ReturnType<typeof render>, id = "task_a") {
  const picker = await view.findByRole("button", { name: "Task awaiting verdict" });
  fireEvent.click(picker);
  fireEvent.click(await view.findByRole("option", { name: `${id}: Review ${id}` }));
}
const committedTo = (head: string, path: string, branch: string): api.TaskChange => ({
  outside: false,
  shown: { kind: "checkout", path, branch, base: "c".repeat(40), head: head.repeat(40), into: "main", pull_request: null, work: `work-${head}` },
  files: [{ path: `src/${head}.rs`, old_path: null, kind: "modified", binary: false, hunks: [], added_lines: 1, removed_lines: 0, raw_header: [] }],
});

/** Approve waits for Review to have read what it is of. */
async function approvable(view: ReturnType<typeof render>) {
  const button = view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(false));
  return button;
}
beforeEach(() => {
  useWorkspace.setState({ environment: { project_root: "/repo" } as api.ShellEnvironment,
    projectSwitches: 0, reviewFile: null, notices: [], dismissedNotices: [] });
  vi.spyOn(api, "gitDiff").mockResolvedValue([]);
  vi.spyOn(api, "taskChange").mockResolvedValue({ shown: { kind: "nothing" }, files: [], outside: false });
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
  vi.spyOn(api, "circuitBreakerSession").mockResolvedValue({ kind: "none" });
  vi.spyOn(api, "circuitBreakerPhases").mockResolvedValue([]);
  vi.spyOn(api, "overlapReport").mockResolvedValue({ observed_at: "2026-12-10T10:42:00Z", rows: [], unread: [] });
  vi.spyOn(api, "gitConflicts").mockResolvedValue({ checkouts: [], unread: [] });
  vi.spyOn(api, "mergeQueueList").mockResolvedValue({ rows: [], checks: 0, sets: [] });
  vi.mocked(api.prStatus).mockResolvedValue(noPullRequest());
  vi.mocked(api.gateList).mockResolvedValue([reviewTask()]);
  vi.mocked(api.gateAnswer).mockResolvedValue(task());
  vi.mocked(api.taskVerdict).mockResolvedValue(task());
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

it("keeps_the_verdict_above_the_regions_with_no_file_or_readable_diff", async () => {
  vi.mocked(api.gitDiff).mockRejectedValue(new Error("No Git repository"));
  const view = render(<ReviewSurface />);
  await choose(view);
  const bar = view.getByRole("region", { name: "Task verdict" });
  const detail = view.getByTestId("review-detail");
  expect(bar.compareDocumentPosition(detail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(detail.contains(bar)).toBe(false);
  expect(view.getByRole("button", { name: "Approve and merge" })).toBeTruthy();
  expect(bar.textContent).toContain("No worktree to delete");
  expect(bar.textContent).toContain("No Thread to prompt");
  expect(bar.textContent).toContain("Per-project squash, merge or rebase settings are not built yet");
});

it("requires_a_written_note_before_send_back_or_reject_and_uses_pr_answer_words", async () => {
  const view = render(<ReviewSurface />);
  await choose(view);
  const send = view.getByRole("button", { name: "Send back" }) as HTMLButtonElement;
  const reject = view.getByRole("button", { name: "Reject" }) as HTMLButtonElement;
  expect(send.disabled).toBe(true); expect(reject.disabled).toBe(true);
  fireEvent.change(view.getByLabelText("Verdict note"), { target: { value: "   " } });
  expect(send.disabled).toBe(true); expect(reject.disabled).toBe(true);
  expect(view.getByRole("region", {name:"Task verdict"}).textContent).toContain("Write a note");
  fireEvent.change(view.getByLabelText("Verdict note"), { target: { value: "  Add the missing test  " } });
  fireEvent.click(send);
  await waitFor(() => expect(api.gateAnswer).toHaveBeenCalledWith("gate_task_a", "send_back", "Add the missing test"));
  expect(api.taskVerdict).not.toHaveBeenCalled();
});

it("says_when_a_verdict_left_a_run_on_a_host_going", async () => {
  const left = "The run on box was not stopped.";
  vi.mocked(api.gateAnswer).mockResolvedValue({ ...task(), host_run: left });
  const view = render(<ReviewSurface />);
  await choose(view);
  fireEvent.change(view.getByLabelText("Verdict note"), { target: { value: "No" } });
  fireEvent.click(view.getByRole("button", { name: "Reject" }));
  await waitFor(() => expect(useWorkspace.getState().notices.at(-1)).toContain(left));
});

it("uses_task_identity_for_legacy_verdicts_and_never_infers_it_from_a_branch", async () => {
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task("task_legacy"), false)]);
  const view = render(<ReviewSurface />);
  await choose(view, "task_legacy");
  fireEvent.click(await approvable(view));
  await waitFor(() => expect(api.taskVerdict).toHaveBeenCalledWith("task_legacy", "approve", undefined,
    undefined, undefined, undefined, undefined, NOTHING));
  expect(api.gateAnswer).not.toHaveBeenCalled();
});

it("chooses_the_tasks_exact_worktree_even_when_no_live_thread_owns_it", async () => {
  const owned = "/repo/.worktrees/exact";
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task("task_a", {worktree: owned, branch: "unrelated-name"}))]);
  vi.mocked(api.threadWorktrees).mockResolvedValue([{ path: owned, branch: "unrelated-name", in_use: false, uncommitted: 0 }]);
  const view = render(<ReviewSurface />);
  await choose(view);
  await waitFor(() => expect(api.gitDiff).toHaveBeenCalledWith("working_tree", undefined, owned));
  expect(view.getByRole("region", {name:"Task verdict"}).textContent).toContain(owned);
});

it("approve_is_not_offered_for_work_review_could_not_read_and_says_why", async () => {
  const owned = "/repo/.worktrees/exact";
  let refuse!: (why: unknown) => void;
  const first = new Promise<api.FileDiff[]>((_, reject) => { refuse = reject; });
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task("task_a", { worktree: owned, branch: "task/exact" }))]);
  vi.mocked(api.gitDiff).mockImplementation(async (_mode, _path, root) => (root === owned ? first : []));
  vi.mocked(api.taskChange).mockResolvedValue(committedTo("1", "/repo/.worktrees/exact", "task/exact"));
  const view = render(<ReviewSurface />);
  await choose(view);
  const approve = () => view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement;
  const bar = () => view.getByRole("region", { name: "Task verdict" }).textContent;
  await waitFor(() => expect(bar()).toContain("Reading this Task's change"));
  expect(approve().disabled).toBe(true);

  await act(async () => { refuse({ code: "outside_project", message: `${owned} is outside the open project.` }); });
  await waitFor(() => expect(bar()).toContain(
    `This Task's change could not be read here, so there is nothing to approve yet. ${owned} is outside the open project.`));
  expect(approve().disabled).toBe(true);
  fireEvent.click(approve());
  expect(api.gateAnswer).not.toHaveBeenCalled();
  // Sending it back needs no diff.
  fireEvent.change(view.getByLabelText("Verdict note"), { target: { value: "Again" } });
  expect((view.getByRole("button", { name: "Send back" }) as HTMLButtonElement).disabled).toBe(false);

  vi.mocked(api.gitDiff).mockResolvedValue([]);
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(approve().disabled).toBe(false));

  // What was read before a refresh is not what the refresh will find.
  let answer!: (diff: api.FileDiff[]) => void;
  const again = new Promise<api.FileDiff[]>((resolve) => { answer = resolve; });
  vi.mocked(api.gitDiff).mockReturnValue(again);
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(bar()).toContain("Reading this Task's change"));
  expect(approve().disabled).toBe(true);
  await act(async () => { answer([]); });
  await waitFor(() => expect(approve().disabled).toBe(false));
});

it("opening_the_chosen_tasks_own_change_keeps_the_task_and_opening_another_lets_go_of_it", async () => {
  const [owned, other] = ["/copies/thr_a", "/copies/thr_b"];
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task("task_a", { worktree: owned, branch: "task/a" }))]);
  // The other is of a Task still in progress, which has no verdict to give yet.
  vi.mocked(api.threadWorktrees).mockResolvedValue([
    { path: owned, branch: "task/a", in_use: true, uncommitted: 1 },
    { path: other, branch: "task/b", in_use: true, uncommitted: 1 },
  ]);
  const edited = (path: string): api.FileDiff => ({ path, old_path: null, kind: "modified", binary: false, hunks: [],
    added_lines: 1, removed_lines: 0, raw_header: [] });
  vi.mocked(api.gitDiff).mockImplementation(async (_mode, _path, root) =>
    root === owned ? [edited("src/a.rs")] : root === other ? [edited("src/b.rs")] : []);
  const view = render(<ReviewSurface />);
  await choose(view);
  const sets = () => within(view.getByTestId("review-sets")).getAllByRole("button");
  const note = () => view.queryByLabelText("Verdict note") as HTMLTextAreaElement | null;
  await waitFor(() => expect(sets()).toHaveLength(2));
  fireEvent.change(note()!, { target: { value: "Half written" } });

  fireEvent.click(sets()[0]!);
  await waitFor(() => expect(view.getByTestId("review-file").textContent).toContain("src/a.rs"));
  expect(note()?.value).toBe("Half written");
  expect(view.getByRole("region", { name: "Task verdict" }).textContent).toContain(owned);

  fireEvent.click(sets()[1]!);
  await waitFor(() => expect(view.getByTestId("review-file").textContent).toContain("src/b.rs"));
  expect(view.getByRole("region", { name: "Task verdict" }).textContent).not.toContain(owned);
});

it("a_checkout_tervin_did_not_cut_can_be_approved_and_offers_no_accept_or_reject", async () => {
  const theirs = "/state/worktrees/repo-tsk-1";
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task("task_a", { worktree: theirs, branch: "partner/codex/tsk-1" }))]);
  const left: api.FileDiff = { path: "src/left.rs", old_path: null, kind: "modified", binary: false, added_lines: 1, removed_lines: 0, raw_header: [],
    hunks: [{ old_start: 1, old_lines: 1, new_start: 1, new_lines: 2, digest: "d1", section: "", lines: [] }] };
  vi.mocked(api.gitDiff).mockImplementation(async (_mode, _path, root) => (root === theirs ? [left] : []));
  for (const outside of [false, true]) {
    vi.mocked(api.taskChange).mockResolvedValue({ ...committedTo("1", theirs, "partner/codex/tsk-1"), outside });
    const view = render(<ReviewSurface />);
    await choose(view);
    await approvable(view);
    await waitFor(() => expect(view.getByTestId("review-file").textContent).toContain("src/left.rs"));
    const acts = view.queryAllByRole("button", { name: /^(Accept|Reject)\b/ }).filter((b) => !(b as HTMLButtonElement).disabled);
    expect(acts.length === 0).toBe(outside);
    expect(view.container.textContent!.includes("Tervin did not make this copy of the repo")).toBe(outside);
    cleanup();
  }
});

it("a_task_s_change_that_was_read_is_drawn_when_the_project_s_own_could_not_be", async () => {
  const owned = "/repo/.worktrees/exact";
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task("task_a", { worktree: owned, branch: "task/exact" }))]);
  vi.mocked(api.gitDiff).mockImplementation(async (_mode, _path, root) => {
    if (root !== owned) throw new Error("No Git repository");
    return [];
  });
  vi.mocked(api.taskChange).mockResolvedValue(committedTo("1", "/repo/.worktrees/exact", "task/exact"));
  const view = render(<ReviewSurface />);
  await waitFor(() => expect(view.getByTestId("review-empty").textContent).toContain("could not be read"));
  await choose(view);
  const approve = view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement;
  await waitFor(() => expect(approve.disabled).toBe(false));
  expect(view.queryByTestId("review-empty")).toBeNull();
});

it("serializes_a_double_click_until_the_answer_completes", async () => {
  const held = deferred<api.Task>();
  vi.mocked(api.gateAnswer).mockReturnValue(held.promise);
  const view = render(<ReviewSurface />);
  await choose(view);
  const approve = await approvable(view);
  fireEvent.click(approve); fireEvent.click(approve);
  expect(api.gateAnswer).toHaveBeenCalledTimes(1);
  await act(async () => { held.resolve(task("task_a", { status: "done" })); await held.promise; });
  expect(api.gateAnswer).toHaveBeenCalledTimes(1);
});

it("discards_a_gate_read_when_a_project_switch_begins_before_the_root_changes", async () => {
  const old = deferred<ReturnType<typeof reviewTask>[]>();
  vi.mocked(api.gateList).mockReturnValueOnce(old.promise).mockResolvedValue([]);
  const view = render(<ReviewSurface />);
  act(() => useWorkspace.getState().beginProjectSwitch());
  await act(async () => { old.resolve([reviewTask()]); await old.promise; });
  expect(view.queryByRole("button", { name: "Task awaiting verdict" })).toBeNull();
  expect(view.queryByRole("button", { name: "Approve and merge" })).toBeNull();
});

it("a_late_verdict_does_not_refresh_or_clear_the_next_project_selection", async () => {
  const held = deferred<api.Task>();
  vi.mocked(api.gateAnswer).mockReturnValue(held.promise);
  const view = render(<ReviewSurface />); await choose(view);
  fireEvent.click(await approvable(view));
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task("task_b", {project_root:"/next"}))]);
  act(() => { useWorkspace.getState().beginProjectSwitch(); useWorkspace.setState({ environment:{project_root:"/next"} as api.ShellEnvironment }); });
  await choose(view,"task_b");
  const calls = vi.mocked(api.gateList).mock.calls.length;
  await act(async () => { held.resolve(task("task_a", {status:"done"})); await held.promise; });
  expect(api.gateList).toHaveBeenCalledTimes(calls);
  expect(view.getByRole("button",{name:"Task awaiting verdict"}).textContent).toContain("task_b");
});

it.each([["approve", [undefined, undefined, undefined, undefined, NOTHING]], ["reject", []]] as const)("sends_the_pr_%s_word_to_the_gate_endpoint", async (outcome, approval) => {
  const view = render(<ReviewSurface />); await choose(view); await approvable(view);
  fireEvent.change(view.getByLabelText("Verdict note"), {target:{value:"The review note"}});
  fireEvent.click(view.getByRole("button", {name: outcome === "approve" ? "Approve and merge" : "Reject"}));
  await waitFor(() => expect(api.gateAnswer).toHaveBeenCalledWith("gate_task_a", outcome, "The review note", ...approval));
});

it("an_answer_failure_is_shown_without_a_retry_or_a_success_notice", async () => {
  vi.mocked(api.gateAnswer).mockRejectedValue(new Error("This gate already has an answer"));
  const view = render(<ReviewSurface />); await choose(view);
  fireEvent.click(await approvable(view));
  await waitFor(() => expect(view.getByRole("alert").textContent).toBe("This gate already has an answer"));
  expect(api.gateAnswer).toHaveBeenCalledTimes(1);
  expect(useWorkspace.getState().notices).toHaveLength(0);
  expect(api.gateList).toHaveBeenCalledTimes(2);
  expect(view.queryByRole("button", {name:"Approve and merge"})).toBeNull();
});

it("a_stale_verdict_callback_cannot_write_between_the_switch_and_the_next_render", async () => {
  const view = renderHook(() => useChanges());
  await waitFor(() => expect(view.result.current.verdict.loading).toBe(false));
  act(() => view.result.current.verdict.picker!.onChange("task_a"));
  await waitFor(() => expect(view.result.current.verdict.actions[0]!.disabled.disabled).toBe(false));
  const approve = view.result.current.verdict.actions[0]!.onClick;
  act(() => { useWorkspace.getState().beginProjectSwitch(); approve(); });
  expect(api.gateAnswer).not.toHaveBeenCalled();
  expect(api.taskVerdict).not.toHaveBeenCalled();
});

it("a_stale_verdict_callback_cannot_answer_the_task_left_by_a_new_selection", async () => {
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(), reviewTask(task("task_b"))]);
  const view = renderHook(() => useChanges());
  await waitFor(() => expect(view.result.current.verdict.loading).toBe(false));
  act(() => view.result.current.verdict.picker!.onChange("task_a"));
  await waitFor(() => expect(view.result.current.verdict.actions[0]!.disabled.disabled).toBe(false));
  const approve = view.result.current.verdict.actions[0]!.onClick;
  act(() => { view.result.current.verdict.picker!.onChange("task_b"); approve(); });
  expect(api.gateAnswer).not.toHaveBeenCalled();
  expect(view.result.current.verdict.chosen?.task.id).toBe("task_b");
});

it("a_note_callback_from_the_previous_task_cannot_fill_the_new_tasks_prompt", async () => {
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(), reviewTask(task("task_b"))]);
  const view = renderHook(() => useChanges());
  await waitFor(() => expect(view.result.current.verdict.loading).toBe(false));
  act(() => view.result.current.verdict.picker!.onChange("task_a"));
  const oldNote = view.result.current.verdict.onNote;
  act(() => { view.result.current.verdict.picker!.onChange("task_b"); oldNote("For task A only"); });
  expect(view.result.current.verdict.note).toBe("");
});

it.each([
  { thread_id: "thread_partial" },
  { branch: "task/partial" },
  { worktree: "/repo/partial" },
])("incomplete_launch_metadata_is_not_presented_as_an_unlaunched_approval: %j", async (partial) => {
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task("task_a", partial))]);
  const view = render(<ReviewSurface />); await choose(view);
  const approve = view.getByRole("button", {name:"Approve and merge"}) as HTMLButtonElement;
  expect(approve.disabled).toBe(true);
  const bar = view.getByRole("region", {name:"Task verdict"});
  expect(bar.textContent).toContain("Reconcile the incomplete launch");
  expect(bar.textContent).not.toContain("Approve records the verdict without performing a merge");
});

it("a_task_whose_work_is_still_on_its_host_says_to_fetch_it", async () => {
  vi.mocked(api.gateList).mockResolvedValue([
    { ...reviewTask(task("task_a", { thread_id: "thread_h", branch: "task/h", worktree: null })), on_host: "build-box" },
  ]);
  const view = render(<ReviewSurface />); await choose(view);
  expect((view.getByRole("button", {name:"Approve and merge"}) as HTMLButtonElement).disabled).toBe(true);
  const bar = view.getByRole("region", {name:"Task verdict"});
  expect(bar.textContent).toContain("still on build-box");
  expect(bar.textContent).toContain("Fetch branch");
  expect(bar.textContent).not.toContain("Reconcile the incomplete launch");
});

it("two_answers_in_one_render_send_only_one_host_mutation", async () => {
  const held = deferred<api.Task>();
  vi.mocked(api.gateAnswer).mockReturnValue(held.promise);
  const view = renderHook(() => useChanges());
  await waitFor(() => expect(view.result.current.verdict.loading).toBe(false));
  act(() => view.result.current.verdict.picker!.onChange("task_a"));
  await waitFor(() => expect(view.result.current.verdict.actions[0]!.disabled.disabled).toBe(false));
  const approve = view.result.current.verdict.actions[0]!.onClick;
  act(() => { approve(); approve(); });
  expect(api.gateAnswer).toHaveBeenCalledTimes(1);
  await act(async () => { held.resolve(task("task_a", {status:"done"})); await held.promise; });
});

it("a_task_checkout_missing_from_the_thread_list_is_never_labelled_the_project_directory", async () => {
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task("task_a", {worktree:"/repo/task-copy", branch:"task/branch"}))]);
  vi.mocked(api.threadWorktrees).mockResolvedValue([]);
  const view = render(<ReviewSurface />); await choose(view);
  await waitFor(() => expect(api.gitDiff).toHaveBeenCalledWith("working_tree",undefined,"/repo/task-copy"));
  await waitFor(() => expect(view.getByTestId("review-line").textContent).toBe("All inside the agent's own copy of the repo."));
});

it("draws_no_verdict_bar_while_nothing_waits_and_finds_one_through_the_header_refresh", async () => {
  // The design draws no verdict bar, so with nothing waiting it is screen-reader text with no
  // button of its own; the header's Refresh is then the route that finds a Task arriving.
  vi.mocked(api.gateList).mockResolvedValue([]);
  const view = render(<ReviewSurface />);
  await waitFor(() => expect(view.getByRole("region", { name: "Task verdict" }).textContent).toContain("No Task is awaiting a verdict"));
  expect(view.getByRole("region", { name: "Task verdict" }).className).toContain("sr-only");
  expect(view.queryByRole("button", { name: "Refresh verdicts" })).toBeNull();

  vi.mocked(api.gateList).mockResolvedValue([reviewTask()]);
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  expect(await view.findByRole("button", { name: "Refresh verdicts" })).toBeTruthy();
  expect(view.getByRole("region", { name: "Task verdict" }).className).not.toContain("sr-only");
});

// Spec 013 T010: the Verdict sub, every field read from the host and named as what it is.
it("the_verdict_sub_names_role_and_runtime_or_says_none_recorded", async () => {
  vi.mocked(api.gateList).mockResolvedValue([
    reviewTask(task("task_a"), true, false, { role_name: "Reviewer", role_colour: "#3CC9A7", runtime_name: "Codex", runtime_source: "run" }),
    reviewTask(task("task_b"), true, false),
  ]);
  const view = render(<ReviewSurface />);
  await choose(view, "task_a");
  expect(view.getByTestId("verdict-sub").textContent).toBe(
    "Reviewer (current Role) on Codex (runtime last recorded), no test run observed");
  await choose(view, "task_b");
  expect(view.getByTestId("verdict-sub").textContent).toBe("No Role on runtime not recorded, no test run observed");
});

it("tests_are_drawn_only_from_an_observed_summary_else_no_test_run_observed", async () => {
  vi.mocked(api.gateList).mockResolvedValue([
    reviewTask(task("task_a"), true, true, { runtime_name: "Claude Code", runtime_source: "thread",
      tests: { runner: "cargo", passed: 23, failed: 1, skipped: 0 }, tests_command: "cargo test" }),
    reviewTask(task("task_b"), true, false, { tests: null, tests_command: null }),
  ]);
  const view = render(<ReviewSurface />);
  await choose(view, "task_a");
  expect(view.getByTestId("verdict-sub").textContent).toBe(
    "No Role on Claude Code, tests reported in the output of cargo test: 23 passed, 1 failed");
  await choose(view, "task_b");
  const sub = view.getByTestId("verdict-sub").textContent ?? "";
  expect(sub).toContain("no test run observed");
  expect(sub).not.toMatch(/\d+ passed/);
});

// Spec 013 T031: the draft is composed offline and shown in full.
it("the_draft_is_shown_in_full_with_sends_to_the_destination", async () => {
  vi.mocked(api.prCompose).mockResolvedValue({
    title: "task_a: Review task_a", body: "The requested work\n\nSpec: Parser (`.tervin/specs/parser.md`)\n\n# Run trace\n",
    destination: { kind: "github", repo: "owner/repo" },
  });
  const view = render(<ReviewSurface />);
  await choose(view);
  fireEvent.click(view.getByRole("button", { name: "Draft pull request" }));
  await waitFor(() => expect(api.prCompose).toHaveBeenCalledWith("task_a"));
  const group = await view.findByRole("group", { name: "Pull request" });
  await waitFor(() => expect(group.textContent).toContain("Sends to github.com owner/repo."));
  expect(group.textContent).toContain("task_a: Review task_a");
  expect(group.querySelector("pre")?.textContent).toBe(
    "The requested work\n\nSpec: Parser (`.tervin/specs/parser.md`)\n\n# Run trace\n");
});

it("with_nowhere_to_open_a_pull_request_create_is_absent_and_the_panel_says_why", async () => {
  vi.mocked(api.prCompose).mockResolvedValue({ title: "t", body: "b", destination: { kind: "local", path: "/srv/repo.git" } });
  const view = render(<ReviewSurface />);
  await choose(view);
  fireEvent.click(view.getByRole("button", { name: "Draft pull request" }));
  const group = await view.findByRole("group", { name: "Pull request" });
  await waitFor(() => expect(group.textContent).toContain("a path on this machine, /srv/repo.git"));
  expect(view.queryByRole("button", { name: /create/i })).toBeNull();
  expect(group.textContent).toContain("no `origin` remote");
});

it("the_pull_request_group_says_where_launchpad_is", async () => {
  const view = render(<ReviewSurface />);
  await choose(view);
  const group = view.getByRole("group", { name: "Pull request" });
  expect(group.textContent).toContain("Launchpad");
  expect(group.textContent).toContain("makes an issue a Task");
  expect(api.prCompose).not.toHaveBeenCalled();
});

it.each([["recorded", null], ["refused", new Error("The Thread could not be confirmed stopped")]] as const)(
  "a_%s_verdict_rereads_the_tasks_session_so_the_window_stops_offering_to_end_it",
  async (_, failure) => {
    // #315. Reject and Approve stop the Task's session in the host, and an idle row runs no
    // poll that would notice: End Thread and Kill stayed on until something read again.
    useWorkspace.setState({ threads: { thr_v: { id: "thr_v", profileId: "p", runtimeId: "codex",
      title: "t", state: "awaiting_input", events: [], capabilities: null, permissions: null,
      paneId: null, info: { running: false, accepts_input: true } as api.ThreadInfo } } });
    vi.mocked(api.gateList).mockResolvedValue([reviewTask(task("task_a", { thread_id: "thr_v" }))]);
    if (failure) vi.mocked(api.gateAnswer).mockRejectedValue(failure);
    const info = vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    const view = render(<ReviewSurface />); await choose(view);
    fireEvent.change(view.getByLabelText("Verdict note"), { target: { value: "Not this way" } });
    fireEvent.click(view.getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(info).toHaveBeenCalledWith("thr_v"));
    await waitFor(() => expect(useWorkspace.getState().threads.thr_v!.info).toBeNull());
  },
);

const orbitRun = (over: Partial<api.OrbitRunView> = {}): api.OrbitRunView => ({
  task_id: "task_a", run_id: "orb-20261217-044000-a1b2c3", mode: "supervised", state: "SUCCEEDED",
  pill: "waiting_on_you", open_questions: [], cost_usd: 0.42, problem: null, live: false,
  resume_offered: false, verify: null, overridden_tree: null, ...over,
});
const orbitReport = (): api.OrbitReportView => ({
  run_id: "orb-20261217-044000-a1b2c3",
  sub: "Orbit run orb-20261217-044000-a1b2c3: SUCCEEDED, 1 of 1 mandatory criteria supported, review APPROVE by codex (as reported)",
  note: "Orbit's workers ran outside Tervin's hooks; Tervin held none of their actions.",
  matched: [{ criterion_id: "c1", text: "The reader keeps its cache across a restart", status: "supported", artifacts: 2 }],
  own: 1, range: "1111111..2222222", cut: null, cut_problem: null, problem: null,
});

it("the_verdict_sub_and_note_name_orbit_and_say_as_reported", async () => {
  vi.spyOn(api, "orbitRuns").mockResolvedValue([orbitRun()]);
  const report = vi.spyOn(api, "orbitReport").mockResolvedValue(orbitReport());
  const verify = vi.spyOn(api, "orbitVerify").mockResolvedValue({ verdict: "pass", sentence: "Orbit verify: PASS on abc123, as reported by orbit", tree_hash: "abc123", reasons: [] });
  const view = render(<ReviewSurface />);
  await choose(view);
  const bar = view.getByRole("region", { name: "Task verdict" });
  await waitFor(() => expect(bar.textContent).toContain(orbitReport().sub));
  expect(report).toHaveBeenCalledWith("task_a");
  expect(bar.textContent).toContain(orbitReport().note);
  expect(bar.textContent).toContain("Orbit added 1 criterion of its own");
  expect(bar.textContent).toContain("Changes by range 1111111..2222222");
  // Verify spawns orbit, so it runs on a press only.
  expect(verify).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", { name: "Verify with Orbit" }));
  await waitFor(() => expect(verify).toHaveBeenCalledWith("task_a"));
  await waitFor(() => expect(bar.textContent).toContain("Orbit verify: PASS on abc123, as reported by orbit"));
});

it("a_matched_criterion_shows_orbits_status_and_no_tick", async () => {
  vi.spyOn(api, "orbitRuns").mockResolvedValue([orbitRun()]);
  vi.spyOn(api, "orbitReport").mockResolvedValue(orbitReport());
  const view = render(<ReviewSurface />);
  await choose(view);
  const row = await view.findByTestId("orbit-criterion");
  expect(row.textContent).toContain("The reader keeps its cache across a restart");
  expect(row.textContent).toContain("orbit: supported, 2 artifacts");
  expect(row.textContent).not.toMatch(/[✓✔]/);
  expect(row.querySelector("svg")).toBeNull();
  expect(row.textContent).not.toMatch(/\bmet\b/i);
});

it("an_orbit_verify_fail_holds_approve_until_a_reason_is_written_and_sends_it", async () => {
  vi.spyOn(api, "orbitRuns").mockResolvedValue([orbitRun({
    verify: { verdict: "fail", sentence: "Orbit verify: FAIL on abc123, as reported by orbit", tree_hash: "abc123", reasons: ["AC-1: check unit failed"] },
  })]);
  vi.spyOn(api, "orbitReport").mockResolvedValue(orbitReport());
  const view = render(<ReviewSurface />);
  await choose(view);
  const bar = view.getByRole("region", { name: "Task verdict" });
  await waitFor(() => expect(bar.textContent).toContain("AC-1: check unit failed"));
  const approve = view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement;
  expect(approve.disabled).toBe(true);
  fireEvent.change(view.getByLabelText("Reason to approve over Orbit's verify"), { target: { value: "   " } });
  expect(approve.disabled).toBe(true);
  fireEvent.change(view.getByLabelText("Reason to approve over Orbit's verify"), { target: { value: " The check is flaky on CI only " } });
  expect(approve.disabled).toBe(false);
  fireEvent.click(approve);
  await waitFor(() => expect(api.gateAnswer).toHaveBeenCalledWith("gate_task_a", "approve", undefined, undefined,
    { reason: "The check is flaky on CI only", tree_hash: "abc123" }, undefined, undefined, NOTHING));
});

const CUT = { candidate: "2".repeat(40), base: "1".repeat(40), branch: "task/TERV-1", into: "release", delivered: null };

it("approve_on_orbits_work_names_the_branch_it_cuts_and_sends_back_the_merge_shown", async () => {
  vi.spyOn(api, "orbitRuns").mockResolvedValue([orbitRun()]);
  vi.spyOn(api, "orbitReport").mockResolvedValue({ ...orbitReport(), cut: CUT });
  const view = render(<ReviewSurface />);
  await choose(view);
  const bar = view.getByRole("region", { name: "Task verdict" });
  await waitFor(() => expect(bar.textContent).toContain(
    `Approve and merge cuts branch task/TERV-1 at Orbit's candidate ${"2".repeat(7)}`));
  expect(bar.textContent).toContain("and deletes that branch");
  expect(bar.textContent).toContain("squashes it into release");
  // The Task's own worktree, where it has one, is an earlier attempt's: not what is merged.
  expect(bar.textContent).not.toContain("Approve and merge deletes it and its branch");
  expect(bar.textContent).not.toContain("without performing a merge");
  await waitFor(() => expect((view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(view.getByRole("button", { name: "Approve and merge" }));
  await waitFor(() => expect(api.gateAnswer).toHaveBeenCalledWith("gate_task_a", "approve", undefined,
    undefined, undefined, undefined, CUT));
});

it("a_branch_orbit_left_is_named_as_orbits_and_as_kept", async () => {
  vi.spyOn(api, "orbitRuns").mockResolvedValue([orbitRun()]);
  vi.spyOn(api, "orbitReport").mockResolvedValue({ ...orbitReport(), cut: { ...CUT, delivered: "orbit/cache" } });
  const view = render(<ReviewSurface />);
  await choose(view);
  await waitFor(() => expect(view.getByRole("region", { name: "Task verdict" }).textContent)
    .toContain("on branch orbit/cache. That branch is Orbit's and is kept."));
});

const changed = (path: string, line: string, over: Partial<api.FileDiff> = {}): api.FileDiff => ({
  path, old_path: null, kind: "modified", binary: false, added_lines: 1, removed_lines: 0,
  raw_header: [`diff --git a/${path} b/${path}`], hunks: [{ old_start: 1, old_lines: 0, new_start: 1, new_lines: 1,
    section: "", digest: line, lines: [{ kind: "added", content: line, old_lineno: null, new_lineno: 1 }] }] as unknown as api.Hunk[], ...over,
});
const rangeOf = (cut: api.OrbitCut) => ({ range: { base: cut.base, candidate: cut.candidate } });
/** The checkout has an edit of its own; `range` answers for the candidate's. */
function diffs(range: (mode: { range: { base: string; candidate: string } }) => Promise<api.FileDiff[]>) {
  return vi.mocked(api.gitDiff).mockImplementation((mode) =>
    typeof mode === "string" ? Promise.resolve([changed("mine.ts", "my own edit")]) : range(mode));
}
const approveOf = (view: ReturnType<typeof render>) =>
  view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement;

it("the_candidates_own_range_is_drawn_in_place_of_the_checkouts_edits_and_nothing_acts_on_it", async () => {
  vi.spyOn(api, "orbitRuns").mockResolvedValue([orbitRun()]);
  vi.spyOn(api, "orbitReport").mockResolvedValue({ ...orbitReport(), cut: CUT });
  const read = diffs(async () => [
    changed("src/reader.ts", "the candidate line"),
    changed("logo.png", "", { binary: true, hunks: [] }),
    changed("run.sh", "", { hunks: [], added_lines: 0, raw_header: ["diff --git a/run.sh b/run.sh", "old mode 100644", "new mode 100755"] }),
  ]);
  const view = render(<ReviewSurface />);
  await waitFor(() => expect(view.getByTestId("review-detail").textContent).toContain("my own edit"));
  await choose(view);
  const detail = view.getByTestId("review-detail");
  await waitFor(() => expect(detail.textContent).toContain("the candidate line"));
  expect(read).toHaveBeenCalledWith(rangeOf(CUT));
  expect(detail.textContent).toContain("1111111..2222222");
  expect(detail.textContent).not.toContain("mine.ts");
  expect(detail.textContent).not.toContain("my own edit");
  expect(view.queryByRole("button", { name: /^(Accept|Reject) (file|hunk|\d|all)/ })).toBeNull();
  expect(view.getByRole("region", { name: "Task verdict" }).textContent).not.toContain("This Task has no checkout");
  // Every file is listed, and one with no line to draw says what did change.
  fireEvent.click(view.getByRole("button", { name: /logo\.png/ }));
  expect(detail.textContent).toContain("logo.png is a binary file");
  fireEvent.click(view.getByRole("button", { name: /run\.sh/ }));
  expect(detail.textContent).toContain("old mode 100644");
  expect(detail.textContent).toContain("new mode 100755");
});

it("approve_waits_for_the_candidates_diff_and_says_so", async () => {
  vi.spyOn(api, "orbitRuns").mockResolvedValue([orbitRun()]);
  const report = deferred<api.OrbitReportView>();
  vi.spyOn(api, "orbitReport").mockReturnValue(report.promise);
  const range = deferred<api.FileDiff[]>();
  diffs(() => range.promise);
  const view = render(<ReviewSurface />);
  await choose(view);
  // Until the report is read, nothing says which commit Approve would merge.
  expect(approveOf(view).disabled).toBe(true);
  expect(view.container.textContent).toContain("Waiting for Orbit's report of this run");
  await act(async () => report.resolve({ ...orbitReport(), cut: CUT }));
  expect(approveOf(view).disabled).toBe(true);
  expect(view.container.textContent).toContain("Waiting for the diff of Orbit's candidate");
  expect(view.getByTestId("review-detail").textContent).not.toContain("my own edit");
  await act(async () => range.resolve([changed("src/reader.ts", "the candidate line")]));
  expect(approveOf(view).disabled).toBe(false);
  fireEvent.click(approveOf(view));
  await waitFor(() => expect(api.gateAnswer).toHaveBeenCalledWith("gate_task_a", "approve", undefined,
    undefined, undefined, undefined, CUT));
});

it("a_candidates_diff_that_failed_holds_approve_with_the_reason_until_it_is_read_again", async () => {
  vi.spyOn(api, "orbitRuns").mockResolvedValue([orbitRun()]);
  vi.spyOn(api, "orbitReport").mockResolvedValue({ ...orbitReport(), cut: CUT });
  let fails = true;
  diffs(async () => {
    if (fails) throw new Error("git stopped after 300 seconds");
    return [changed("src/reader.ts", "the candidate line")];
  });
  const view = render(<ReviewSurface />);
  await choose(view);
  const why = "The diff of Orbit's candidate could not be read: git stopped after 300 seconds";
  const bar = view.getByRole("region", { name: "Task verdict" });
  await waitFor(() => expect(bar.textContent).toContain(why));
  expect(approveOf(view).disabled).toBe(true);
  const detail = view.getByTestId("review-detail");
  expect(detail.textContent).toContain(why);
  expect(detail.textContent).not.toContain("my own edit");
  fails = false;
  fireEvent.click(view.getByRole("button", { name: "Read the candidate's diff again" }));
  await waitFor(() => expect(detail.textContent).toContain("the candidate line"));
  expect(approveOf(view).disabled).toBe(false);
});

it("the_diff_of_one_candidate_never_stands_for_another", async () => {
  const other = { ...CUT, candidate: "4".repeat(40), branch: "task/TERV-2" };
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(), reviewTask(task("task_b"))]);
  vi.spyOn(api, "orbitRuns").mockResolvedValue([orbitRun(), orbitRun({ task_id: "task_b", run_id: "orb-b" })]);
  vi.spyOn(api, "orbitReport").mockImplementation(async (id) => ({ ...orbitReport(), cut: id === "task_b" ? other : CUT }));
  const first = deferred<api.FileDiff[]>();
  const second = deferred<api.FileDiff[]>();
  diffs((mode) => mode.range.candidate === CUT.candidate ? first.promise : second.promise);
  const view = render(<ReviewSurface />);
  await choose(view);
  await waitFor(() => expect(api.gitDiff).toHaveBeenCalledWith(rangeOf(CUT)));
  await choose(view, "task_b");
  await waitFor(() => expect(api.gitDiff).toHaveBeenCalledWith(rangeOf(other)));
  // The first candidate's diff answers late, under the second's Approve.
  await act(async () => first.resolve([changed("first.ts", "the first candidate")]));
  expect(approveOf(view).disabled).toBe(true);
  expect(view.container.textContent).not.toContain("the first candidate");
  await act(async () => second.resolve([changed("second.ts", "the second candidate")]));
  expect(approveOf(view).disabled).toBe(false);
  expect(view.getByTestId("review-detail").textContent).toContain("the second candidate");
  // And one already drawn is not carried to the next choice of the first.
  await choose(view);
  await waitFor(() => expect(view.getByTestId("review-detail").textContent).toContain("the first candidate"));
  expect(view.container.textContent).not.toContain("the second candidate");
});

it("a_candidate_that_cannot_be_merged_holds_approve_and_says_why_and_leaves_send_back", async () => {
  vi.spyOn(api, "orbitRuns").mockResolvedValue([orbitRun()]);
  vi.spyOn(api, "orbitReport").mockResolvedValue({ ...orbitReport(), cut_problem: "Orbit's candidate is not in this repository." });
  const view = render(<ReviewSurface />);
  await choose(view);
  const bar = view.getByRole("region", { name: "Task verdict" });
  await waitFor(() => expect(bar.textContent).toContain("Orbit's candidate is not in this repository."));
  expect(bar.textContent).toContain("not Orbit's candidate");
  expect((view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(view.getByLabelText("Verdict note"), { target: { value: "Again" } });
  expect((view.getByRole("button", { name: "Send back" }) as HTMLButtonElement).disabled).toBe(false);
});

it("a_reason_typed_over_one_verify_is_gone_when_a_refresh_finds_another", async () => {
  const failed = (tree: string) => orbitRun({ verify: { verdict: "fail",
    sentence: `Orbit verify: FAIL on ${tree}, as reported by orbit`, tree_hash: tree, reasons: [] } });
  const runs = vi.spyOn(api, "orbitRuns").mockResolvedValue([failed("aaa")]);
  vi.spyOn(api, "orbitReport").mockResolvedValue({ ...orbitReport(), cut: CUT });
  const view = render(<ReviewSurface />);
  await choose(view);
  const box = async () => await view.findByLabelText("Reason to approve over Orbit's verify") as HTMLInputElement;
  fireEvent.change(await box(), { target: { value: "Flaky" } });
  // The same verify read again keeps what was typed.
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(runs).toHaveBeenCalledTimes(2));
  expect((await box()).value).toBe("Flaky");
  runs.mockResolvedValue([failed("bbb")]);
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(view.container.textContent).toContain("FAIL on bbb"));
  expect((await box()).value).toBe("");
});

it("circuit_breakers_word_on_the_checkout_is_not_drawn_over_a_candidate_it_never_saw", async () => {
  vi.mocked(api.circuitBreakerSession).mockResolvedValue({
    kind: "open", version: "0.2.0",
    status: { state: "VERIFY", treeNow: "aaaa", hypotheses: [], experiments: [], verification: null },
    words: "not read: `cb` was killed before it answered", experiments_seen: {}, gates_seen: {},
  });
  const plain = render(<ReviewSurface />);
  await choose(plain);
  await waitFor(() => expect(plain.getByTestId("verdict-breaker").textContent).toContain("circuit-breaker, VERIFY"));
  cleanup();
  vi.spyOn(api, "orbitRuns").mockResolvedValue([orbitRun()]);
  vi.spyOn(api, "orbitReport").mockResolvedValue({ ...orbitReport(), cut: CUT });
  diffs(async () => [changed("src/reader.ts", "the candidate line")]);
  const view = render(<ReviewSurface />);
  await choose(view);
  await waitFor(() => expect(view.getByTestId("review-detail").textContent).toContain("the candidate line"));
  await act(async () => {});
  expect(view.queryByTestId("verdict-breaker")).toBeNull();
});

const laneReview = (letter: string, over: Partial<api.ArenaReview["lanes"][number]> = {}): api.ArenaReview["lanes"][number] =>
  ({ letter, tip: letter.repeat(40), files: 1, outside: 0, uncommitted: 0, tests: null, tests_command: null, criteria: [], ...over });
const arenaReview = (over: Partial<api.Arena> = {}, converged = false): api.ArenaReview => ({
  arena: arena({ lanes: [lane("a"), lane("b")], ...over }), converged, opinions: [], judging: false,
  lanes: [laneReview("a", { uncommitted: 2 }), laneReview("b", { files: null, tests_command: "cargo test", tests: { passed: 4, failed: 1 } as api.TestSummary })],
});

it("an_unpicked_arena_takes_a_pick_before_an_approval_and_the_verdict_is_then_about_that_lane", async () => {
  const picked = task("task_a", { worktree: "/repo/.worktrees/a-b", branch: "tervin/a-b" });
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task(), false, false, { arena: arenaReview() })]);
  vi.mocked(api.arenaPick).mockResolvedValue(picked);
  const view = render(<ReviewSurface />); await choose(view);
  const press = (name: string) => view.getByRole("button", { name }) as HTMLButtonElement;
  fireEvent.change(view.getByLabelText("Verdict note"), { target: { value: "A note" } });
  expect(press("Approve and merge").disabled).toBe(true);
  expect(press("Send back").disabled).toBe(true);
  expect(press("Reject").disabled).toBe(false);
  const bar = view.getByRole("region", { name: "Task verdict" });
  expect(bar.textContent).toContain("Pick a lane first");
  expect(view.getByTestId("lane-a").textContent).toContain("2 files not committed, which an approval does not merge");
  expect(view.getByTestId("lane-b").textContent).toContain("Its change could not be read");
  expect(view.getByTestId("lane-b").textContent).toContain("Tests reported in the output of cargo test: 4 passed, 1 failed");
  expect(bar.textContent).not.toContain("The lanes converged");

  vi.mocked(api.gateList).mockResolvedValue([reviewTask(picked, false, false, { arena: arenaReview({ picked: "b" }, true) })]);
  const lane = committedTo("b", "/repo/.worktrees/a-b", "tervin/a-b");
  vi.mocked(api.taskChange).mockResolvedValue(lane);
  fireEvent.click(press("Pick Lane B"));
  await waitFor(() => expect(api.arenaPick).toHaveBeenCalledExactlyOnceWith("task_a", "b"));
  // Made once: the presses go, and an approval is about the lane picked.
  await waitFor(() => expect(view.queryByRole("button", { name: /^Pick Lane/ })).toBeNull());
  await waitFor(() => expect(press("Approve and merge").disabled).toBe(false));
  expect(view.getByTestId("lane-b").textContent).toContain("Picked");
  expect(bar.textContent).toContain("The lanes converged");
  await waitFor(() => expect(api.gitDiff).toHaveBeenCalledWith("working_tree", undefined, "/repo/.worktrees/a-b"));
  // Read again: the answer about a Task with no branch was not about this lane's.
  expect(api.prStatus).toHaveBeenCalledTimes(2);
  fireEvent.click(press("Approve and merge"));
  await waitFor(() => expect(api.taskVerdict).toHaveBeenCalledExactlyOnceWith("task_a", "approve", "A note", "b".repeat(40),
    undefined, undefined, undefined, lane.shown));
});

it("a_task_s_committed_change_is_drawn_and_approve_sends_the_identity_it_was_read_at", async () => {
  const owned = "/repo/.worktrees/exact";
  const order: string[] = [];
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task("task_a", { worktree: owned, branch: "task/exact" }))]);
  vi.mocked(api.gitDiff).mockImplementation(async (_mode, _path, root) => { if (root === owned) order.push("uncommitted"); return []; });
  let answer!: (change: api.TaskChange) => void;
  vi.mocked(api.taskChange).mockImplementationOnce((id) => { order.push(id); return new Promise((done) => { answer = done; }); });
  const view = render(<ReviewSurface />); await choose(view);
  const bar = view.getByRole("region", { name: "Task verdict" });
  await waitFor(() => expect(order).toEqual(["task_a"]));
  expect(bar.textContent).toContain("Reading this Task's change");
  expect((view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement).disabled).toBe(true);

  await act(async () => { answer(committedTo("1", "/repo/.worktrees/exact", "task/exact")); });
  const approve = await approvable(view);
  // What changes between the two reads is then newer than what Approve names.
  expect(order.slice(0, 2)).toEqual(["task_a", "uncommitted"]);
  expect(view.getByRole("heading", { name: "Committed on this Task's branch" })).toBeTruthy();
  expect(view.container.textContent).toContain("src/1.rs");
  expect(view.container.textContent).toContain("ccccccc..1111111");
  fireEvent.click(approve);
  await waitFor(() => expect(api.gateAnswer).toHaveBeenCalledExactlyOnceWith("gate_task_a", "approve", undefined,
    undefined, undefined, undefined, undefined, committedTo("1", "/repo/.worktrees/exact", "task/exact").shown));
});

it("a_checkout_attached_while_review_was_reading_is_not_offered_until_the_listing_names_it", async () => {
  const at = "/repo/.worktrees/late";
  vi.mocked(api.taskChange).mockResolvedValue(committedTo("1", at, "task/late"));
  const view = render(<ReviewSurface />); await choose(view);
  const bar = view.getByRole("region", { name: "Task verdict" });
  await waitFor(() => expect(bar.textContent).toContain("checkout changed while Review was reading it"));
  expect((view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement).disabled).toBe(true);
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task("task_a", { worktree: at, branch: "task/late" }))]);
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  await approvable(view);
});

it("the_branch_named_beside_approve_is_the_one_it_sends_and_not_the_listings", async () => {
  const change = committedTo("1", "/repo/.worktrees/exact", "task/exact");
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task("task_a", { worktree: "/repo/.worktrees/exact", branch: "task/exact" }))]);
  vi.mocked(api.taskChange).mockResolvedValue({ ...change, shown: { ...change.shown, into: "release" } as api.Shown });
  const view = render(<ReviewSurface />); await choose(view);
  await approvable(view);
  const said = view.getByRole("region", { name: "Task verdict" }).textContent;
  expect(said).toContain("Squash into release");
  expect(said).not.toContain("Squash into main");
  // Its commits are on screen, so nothing may say they are not.
  expect(view.container.textContent).not.toContain("is not shown here");
});

it("a_task_s_change_that_could_not_be_compared_holds_approve_with_the_reason", async () => {
  vi.mocked(api.taskChange).mockRejectedValue({ code: "git", message: "The merge base could not be read." });
  const view = render(<ReviewSurface />); await choose(view);
  await waitFor(() => expect(view.getByRole("region", { name: "Task verdict" }).textContent)
    .toContain("there is nothing to approve yet. The merge base could not be read."));
  expect((view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement).disabled).toBe(true);
});

it("a_lane_picked_in_review_is_read_again_and_its_own_change_is_what_approve_sends", async () => {
  const owned = "/repo/.worktrees/a-b";
  const picked = task("task_a", { worktree: owned, branch: "tervin/a-b" });
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task(), false, false, { arena: arenaReview() })]);
  vi.mocked(api.gitDiff).mockImplementation(async (_mode, _path, root) => [{ ...committedTo("2", "", "").files[0]!, path: root ? "lane.rs" : "mine.rs" }]);
  vi.mocked(api.arenaPick).mockImplementation(async () => {
    // As slow as the host is: the listing does not name the lane's checkout until it answers.
    vi.mocked(api.gateList).mockImplementation(async () => {
      await new Promise((done) => setTimeout(done, 20));
      return [reviewTask(picked, false, false, { arena: arenaReview({ picked: "b" }) })];
    });
    vi.mocked(api.taskChange).mockResolvedValue(committedTo("b", "/repo/.worktrees/a-b", "tervin/a-b"));
    return picked;
  });
  const view = render(<ReviewSurface />); await choose(view);
  await waitFor(() => expect(view.getByTestId("review-file").textContent).toContain("mine.rs"));
  fireEvent.click(view.getByRole("button", { name: "Pick Lane B" }));
  const approve = await waitFor(() => approvable(view));
  expect(view.getByTestId("review-file").textContent).toContain("lane.rs");
  expect(view.container.textContent).toContain("src/b.rs");
  fireEvent.click(approve);
  await waitFor(() => expect(api.taskVerdict).toHaveBeenCalledExactlyOnceWith("task_a", "approve", undefined, "b".repeat(40),
    undefined, undefined, undefined, committedTo("b", "/repo/.worktrees/a-b", "tervin/a-b").shown));
});

it("a_picked_lane_whose_branch_could_not_be_read_is_not_approved", async () => {
  const picked = task("task_a", { worktree: "/w", branch: "tervin/a-b" });
  const review = arenaReview({ picked: "b" });
  review.lanes[1]!.tip = null;
  review.lanes[0]!.outside = 2;
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(picked, false, false, { arena: review })]);
  const view = render(<ReviewSurface />); await choose(view);
  await waitFor(() => expect(view.getByRole("region", { name: "Task verdict" }).textContent).toContain("The picked lane's branch could not be read"));
  expect((view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement).disabled).toBe(true);
  expect(view.getByTestId("lane-a").textContent).toContain("2 files outside this project's directory, which an approval merges too");
});

it("a_lanes_committed_change_is_read_from_the_base_to_its_own_tip_on_a_press", async () => {
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task(), false, false, { arena: arenaReview() })]);
  const view = render(<ReviewSurface />); await choose(view);
  await waitFor(() => expect(api.gitDiff).toHaveBeenCalledTimes(4));
  vi.mocked(api.gitDiff).mockResolvedValue([{ path: "src/lane-b.rs", hunks: [], binary: true } as unknown as api.FileDiff]);
  fireEvent.click(view.getByRole("button", { name: "Show what Lane B committed" }));
  await waitFor(() => expect(view.getByTestId("lane-b").textContent).toContain("src/lane-b.rs"));
  expect(api.gitDiff).toHaveBeenLastCalledWith({ range: { base: "a".repeat(40), candidate: "b".repeat(40) } });
  expect(view.getByTestId("lane-a").textContent).not.toContain("src/lane-b.rs");
});

it("a_refused_pick_is_said_and_leaves_the_lanes_to_pick_from", async () => {
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task(), false, false, { arena: arenaReview() })]);
  vi.mocked(api.arenaPick).mockRejectedValue(new Error("Lane A never started"));
  const view = render(<ReviewSurface />); await choose(view);
  fireEvent.click(view.getByRole("button", { name: "Pick Lane A" }));
  await waitFor(() => expect(view.getByRole("alert").textContent).toBe("Lane A never started"));
  expect(view.getByRole("button", { name: "Pick Lane B" })).toBeTruthy();
});

it("a_criterion_on_a_lane_says_what_was_seen_and_never_that_it_is_met", async () => {
  const review = arenaReview();
  const at = "2026-12-22T09:00:00Z";
  review.lanes[0]!.criteria = [
    { text: "Parses nested", test_name: "parses_nested", seen: { kind: "passed", command: "cargo test", at } },
    { text: "Refuses NUL", test_name: "refuses_nul", seen: { kind: "failed", command: "cargo test", at } },
    { text: "Is fast", test_name: "is_fast", seen: { kind: "not_seen" } },
    { text: "Reads well", test_name: null, seen: { kind: "no_test" } },
  ];
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task(), false, false, { arena: review })]);
  const view = render(<ReviewSurface />); await choose(view);
  const said = view.getByTestId("lane-a").textContent!;
  expect(said).toContain("Parses nested: test parses_nested was seen to pass here, in cargo test at ");
  expect(said).toContain("Refuses NUL: test refuses_nul was seen to fail here");
  expect(said).toContain("Is fast: no result of test is_fast was seen in the newest test output here");
  expect(said).toContain("Reads well: names no test, so nothing was looked for");
  expect(said).not.toMatch(/\bmet\b/i);
});

const judgeSheet = (over: Partial<api.JudgeSheet> = {}): api.JudgeSheet => ({
  id: "sheet_1", task_id: "task_a", profile_id: "claude", profile: "Claude", model: null,
  profiles: [{ id: "claude", name: "Claude", unmet: null }, { id: "strict", name: "Strict", unmet: null },
    { id: "codex", name: "Codex", unmet: "Codex cannot judge: choose a profile that runs Claude Code." }],
  lanes: [{ letter: "a", tip: "a".repeat(40), files: ["src/a.rs"], left_out: null, uncommitted: 2 }, { letter: "b", tip: "b".repeat(40), files: ["src/b.rs", "src/c.rs"], left_out: null, uncommitted: 0 }],
  prompt: "Compare.\nA| the whole diff", ...over,
});

it("a_judge_is_sent_nothing_until_the_whole_message_was_drawn_and_send_pressed", async () => {
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task(), false, false, { arena: arenaReview() })]);
  const read = vi.spyOn(api, "arenaJudgeSheet").mockImplementation(async (_task, profile) =>
    judgeSheet(profile ? { id: "sheet_2", profile_id: profile, profile: "Strict" } : {}));
  const run = vi.spyOn(api, "arenaJudgeRun").mockResolvedValue("thr_judge");
  const view = render(<ReviewSurface />); await choose(view);
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", { name: "Ask a judge" }));
  const sheet = await waitFor(() => view.getByTestId("judge-sheet"));
  expect(view.getByTestId("judge-prompt").textContent).toBe(judgeSheet().prompt);
  expect(sheet.textContent).toContain("Lane A at aaaaaaaa: 1 committed file, src/a.rs; 2 files not committed there are not sent");
  expect(sheet.textContent).toContain("Lane B at bbbbbbbb: 2 committed files, src/b.rs, src/c.rs");
  expect(sheet.textContent).toContain("your user-level CLAUDE.md");
  expect(sheet.textContent).toContain("It picks no lane and records no verdict");
  fireEvent.click(view.getByRole("button", { name: "Judge's profile" }));
  expect(view.getByRole("option", { name: "Codex" }).getAttribute("aria-disabled")).toBe("true");
  // Another profile is another message to read, and the last one can no longer be sent.
  fireEvent.click(view.getByRole("option", { name: "Strict" }));
  expect(view.queryByRole("button", { name: "Send and start the judge" })).toBeNull();
  await waitFor(() => expect(view.getByTestId("judge-sheet").textContent).toContain("under Strict"));
  expect(run).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", { name: "Send and start the judge" }));
  await waitFor(() => expect(run).toHaveBeenCalledExactlyOnceWith("sheet_2"));
  expect(api.arenaPick).not.toHaveBeenCalled();
});

it("a_sheet_read_for_one_task_is_gone_after_another_was_chosen_and_come_back_from", async () => {
  vi.mocked(api.gateList).mockResolvedValue([
    reviewTask(task(), false, false, { arena: arenaReview() }), reviewTask(task("task_b", { title: "Second" }))]);
  let answer!: (sheet: api.JudgeSheet) => void;
  vi.spyOn(api, "arenaJudgeSheet").mockImplementation(() => new Promise((done) => { answer = done; }));
  const view = render(<ReviewSurface />); await choose(view);
  const pick = (name: RegExp) => {
    fireEvent.click(view.getByRole("button", { name: "Task awaiting verdict" }));
    fireEvent.click(view.getByRole("option", { name }));
  };
  const rows = () => { fireEvent.click(view.getByRole("button", { name: "Task awaiting verdict" }));
    const names = view.getAllByRole("option").map((row) => row.textContent ?? "");
    fireEvent.click(view.getByRole("button", { name: "Task awaiting verdict" })); return names; };
  expect(rows()).toHaveLength(2);
  fireEvent.click(view.getByRole("button", { name: "Ask a judge" }));
  pick(/Second/);
  await act(async () => { answer(judgeSheet()); });
  pick(/^(?!.*Second)/);
  await waitFor(() => expect(view.getByRole("button", { name: "Ask a judge" })).toBeTruthy());
  expect(view.queryByTestId("judge-sheet")).toBeNull();
});

it("a_judge_that_is_refused_says_why_and_starts_nothing", async () => {
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task(), false, false, { arena: arenaReview() })]);
  vi.spyOn(api, "arenaJudgeSheet").mockRejectedValue(new Error("No profile runs Claude Code"));
  const run = vi.spyOn(api, "arenaJudgeRun");
  const view = render(<ReviewSurface />); await choose(view);
  fireEvent.click(view.getByRole("button", { name: "Ask a judge" }));
  await waitFor(() => expect(view.getByRole("alert").textContent).toBe("No profile runs Claude Code"));
  expect(run).not.toHaveBeenCalled();
});

it("an_opinion_is_drawn_with_its_author_and_what_it_was_sent_and_a_person_still_picks", async () => {
  const review = arenaReview();
  review.opinions = [{ thread_id: "thr_j", profile_name: "Claude", runtime_id: "claude-code", model: "opus", prompt_sha256: "x",
    shown: [{ letter: "a", tip: "a".repeat(40) }, { letter: "b", tip: "9".repeat(40) }], answer: "Pick lane B. Approved.", problem: null, at: "2026-12-22T09:00:00Z" }];
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task(), false, false, { arena: review })]);
  const view = render(<ReviewSurface />); await choose(view);
  const said = view.getByTestId("judge-opinion").textContent!;
  expect(said).toContain("Opinion of Claude, model opus");
  expect(said).toContain("Lane A at aaaaaaaa, Lane B at 99999999");
  expect(said).toContain("Lane B has other commits now than the ones it was sent.");
  expect(said).not.toContain("Lane A has other commits");
  expect(said).toContain("Pick lane B. Approved.");
  expect(view.getByTestId("lane-b").textContent).not.toContain("Picked");
  expect((view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement).disabled).toBe(true);
  expect(view.getByRole("button", { name: "Pick Lane A" })).toBeTruthy();
});

it("a_running_judge_is_said_and_no_second_one_is_offered_and_its_end_reads_the_arena_again", async () => {
  let ended!: (e: { task_id: string; problem: string | null }) => void;
  vi.spyOn(api, "onArenaJudged").mockImplementation(async (handler) => { ended = handler; return () => {}; });
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task(), false, false, { arena: { ...arenaReview(), judging: true } })]);
  const view = render(<ReviewSurface />); await choose(view);
  expect(view.container.textContent).toContain("A judge is running as a Thread.");
  expect(view.queryByRole("button", { name: "Ask a judge" })).toBeNull();
  await act(async () => { ended({ task_id: "task_other", problem: "not this one" }); });
  expect(view.queryByRole("button", { name: "Ask a judge" })).toBeNull();
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task(), false, false, { arena: arenaReview() })]);
  await act(async () => { ended({ task_id: "task_a", problem: "The judge's answer could not be kept: full." }); });
  await waitFor(() => expect(view.getByRole("button", { name: "Ask a judge" })).toBeTruthy());
  expect(view.getByRole("alert").textContent).toContain("could not be kept");
});
