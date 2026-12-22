/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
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
beforeEach(() => {
  useWorkspace.setState({ environment: { project_root: "/repo" } as api.ShellEnvironment,
    projectSwitches: 0, reviewFile: null, notices: [], dismissedNotices: [] });
  vi.spyOn(api, "gitDiff").mockResolvedValue([]);
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
  vi.spyOn(api, "overlapReport").mockResolvedValue({ observed_at: "2026-12-10T10:42:00Z", rows: [], unread: [] });
  vi.spyOn(api, "gitConflicts").mockResolvedValue({ checkouts: [], unread: [] });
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

it("uses_task_identity_for_legacy_verdicts_and_never_infers_it_from_a_branch", async () => {
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task("task_legacy"), false)]);
  const view = render(<ReviewSurface />);
  await choose(view, "task_legacy");
  fireEvent.click(view.getByRole("button", { name: "Approve and merge" }));
  await waitFor(() => expect(api.taskVerdict).toHaveBeenCalledWith("task_legacy", "approve", undefined));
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

it("serializes_a_double_click_until_the_answer_completes", async () => {
  const held = deferred<api.Task>();
  vi.mocked(api.gateAnswer).mockReturnValue(held.promise);
  const view = render(<ReviewSurface />);
  await choose(view);
  const approve = view.getByRole("button", { name: "Approve and merge" });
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
  fireEvent.click(view.getByRole("button", { name: "Approve and merge" }));
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task("task_b", {project_root:"/next"}))]);
  act(() => { useWorkspace.getState().beginProjectSwitch(); useWorkspace.setState({ environment:{project_root:"/next"} as api.ShellEnvironment }); });
  await choose(view,"task_b");
  const calls = vi.mocked(api.gateList).mock.calls.length;
  await act(async () => { held.resolve(task("task_a", {status:"done"})); await held.promise; });
  expect(api.gateList).toHaveBeenCalledTimes(calls);
  expect(view.getByRole("button",{name:"Task awaiting verdict"}).textContent).toContain("task_b");
});

it.each(["approve", "reject"] as const)("sends_the_pr_%s_word_to_the_gate_endpoint", async (outcome) => {
  const view = render(<ReviewSurface />); await choose(view);
  fireEvent.change(view.getByLabelText("Verdict note"), {target:{value:"The review note"}});
  fireEvent.click(view.getByRole("button", {name: outcome === "approve" ? "Approve and merge" : "Reject"}));
  await waitFor(() => expect(api.gateAnswer).toHaveBeenCalledWith("gate_task_a", outcome, "The review note"));
});

it("an_answer_failure_is_shown_without_a_retry_or_a_success_notice", async () => {
  vi.mocked(api.gateAnswer).mockRejectedValue(new Error("This gate already has an answer"));
  const view = render(<ReviewSurface />); await choose(view);
  fireEvent.click(view.getByRole("button",{name:"Approve and merge"}));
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

it("two_answers_in_one_render_send_only_one_host_mutation", async () => {
  const held = deferred<api.Task>();
  vi.mocked(api.gateAnswer).mockReturnValue(held.promise);
  const view = renderHook(() => useChanges());
  await waitFor(() => expect(view.result.current.verdict.loading).toBe(false));
  act(() => view.result.current.verdict.picker!.onChange("task_a"));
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

it("launchpad_says_it_needs_the_connector_and_lists_nothing", async () => {
  const view = render(<ReviewSurface />);
  await choose(view);
  const group = view.getByRole("group", { name: "Pull request" });
  expect(group.textContent).toContain("Launchpad");
  expect(group.textContent).toContain("lists nothing in this build");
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
  resume_offered: false, verify: null, ...over,
});
const orbitReport = (): api.OrbitReportView => ({
  run_id: "orb-20261217-044000-a1b2c3",
  sub: "Orbit run orb-20261217-044000-a1b2c3: SUCCEEDED, 1 of 1 mandatory criteria PASS, review APPROVE by codex (as reported)",
  note: "Orbit's workers ran outside Tervin's hooks; Tervin held none of their actions.",
  matched: [{ criterion_id: "c1", text: "The reader keeps its cache across a restart", status: "PASS", artifacts: 2 }],
  own: 1, range: "1111111..2222222", problem: null,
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
  expect(row.textContent).toContain("orbit: PASS, 2 artifacts");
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
  await waitFor(() => expect(api.gateAnswer).toHaveBeenCalledWith("gate_task_a", "approve", undefined, undefined, "The check is flaky on CI only"));
});

const laneReview = (letter: string, over: Partial<api.ArenaReview["lanes"][number]> = {}): api.ArenaReview["lanes"][number] =>
  ({ letter, tip: letter.repeat(40), files: 1, outside: 0, uncommitted: 0, tests: null, tests_command: null, ...over });
const arenaReview = (over: Partial<api.Arena> = {}, converged = false): api.ArenaReview => ({
  arena: arena({ lanes: [lane("a"), lane("b")], ...over }), converged,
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
  await waitFor(() => expect(api.taskVerdict).toHaveBeenCalledExactlyOnceWith("task_a", "approve", "A note", "b".repeat(40)));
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
  expect(view.getByTestId("lane-a").textContent).toContain("2 files outside this project's directory, which the diff here does not show and an approval merges");
});

it("a_lanes_committed_change_is_read_from_the_base_to_its_own_tip_on_a_press", async () => {
  vi.mocked(api.gateList).mockResolvedValue([reviewTask(task(), false, false, { arena: arenaReview() })]);
  const view = render(<ReviewSurface />); await choose(view);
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
