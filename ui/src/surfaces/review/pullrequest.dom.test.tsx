/** @vitest-environment jsdom */
// Spec 043 US3: the pull request group in Review, over a mocked IPC. What `gh` is asked and
// what the host refuses is `crates/tervin-app/tests/pr_loop.rs`.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { ReviewSurface } from "./ReviewSurface";

vi.mock("../../lib/api", async (load) => ({
  ...await load<typeof import("../../lib/api")>(),
  gateList: vi.fn(), gateAnswer: vi.fn(), prCompose: vi.fn(), prStatus: vi.fn(), prCreate: vi.fn(),
  prCheckLog: vi.fn(), prMerge: vi.fn(), threadSend: vi.fn(),
}));

const HEAD = "a".repeat(40);
const SHOWN: api.Shown = { kind: "checkout", path: "/copy", branch: "task/change", base: "b".repeat(40), head: HEAD,
  into: null, pull_request: "main", work: "clean" };
type Pr = NonNullable<api.PullRequestView["pull_request"]>;

const check = (over: Partial<api.PullRequestCheck> = {}): api.PullRequestCheck => ({
  name: "unit", workflow: "CI", state: "FAILURE", bucket: "fail",
  link: "https://github.com/owner/repo/actions/runs/1/job/2",
  started_at: "2026-12-10T09:00:00Z", completed_at: "2026-12-10T09:03:07Z", ...over,
});
const reviewThread = (over: Partial<api.PullRequestThread> = {}): api.PullRequestThread => ({
  id: "T1", path: "src/a.rs", line: 12, resolved: false, outdated: false, hunk: "@@ -1 +1 @@\n-a\n+b",
  comments: [{ author: "alice", body: "This drops the last row.", url: "" }], comments_unread: 0, ...over,
});
const pull = (over: Partial<Pr> = {}): Pr => ({
  number: 7, url: "https://github.com/owner/repo/pull/7", title: "Open the change", state: "open",
  draft: false, head: HEAD, base: "main", checks: [], checks_problem: null, threads: [],
  threads_unread: 0, threads_problem: null, merge: { kind: "absent", reason: "The newest verdict is not an Approve of aaaaaaaa." }, ...over,
});
const status = (pr: Pr | null, over: Partial<api.PullRequestView> = {}): api.PullRequestView => ({
  read_at: new Date(2026, 11, 10, 9, 41).toISOString(), repo: "owner/repo", branch: "task/change",
  local_head: HEAD, pushed_head: HEAD,
  recorded: pr && { number: pr.number, url: pr.url, state: pr.state },
  absent: null, problem: null, create: null, pull_request: pr, finished: false, ...over,
});
const task = (over: Partial<api.Task> = {}): api.Task => ({
  id: "task_a", project_root: "/repo", spec_id: null, key: "TERV-1", title: "Open the change", body: "", status: "in_review",
  role_id: null, execution_mode: "single_agent", isolation: "worktree", branch: "task/change", worktree: "/copy", port: null,
  thread_id: "thr", created_at: "2026-12-10T00:00:00Z", updated_at: "2026-12-10T00:00:00Z", archived_at: null, ...over,
});

async function choose() {
  const view = render(<ReviewSurface />);
  fireEvent.click(await view.findByRole("button", { name: "Task awaiting verdict" }));
  fireEvent.click(await view.findByRole("option", { name: "TERV-1: Open the change" }));
  const group = await view.findByRole("group", { name: "Pull request" });
  await waitFor(() => expect(within(group).queryByText("Reading the pull request")).toBeNull());
  return { view, group };
}
const button = (group: HTMLElement, name: string) => within(group).getByRole("button", { name }) as HTMLButtonElement;

beforeEach(() => {
  useWorkspace.setState({ environment: { project_root: "/repo" } as api.ShellEnvironment, projectSwitches: 0, reviewFile: null,
    notices: [], dismissedNotices: [],
    threads: { thr: { id: "thr", profileId: "p", runtimeId: "codex", title: "t", state: "awaiting_input", events: [],
      capabilities: null, permissions: null, paneId: null, info: null } } });
  vi.spyOn(api, "gitDiff").mockResolvedValue([]);
  vi.spyOn(api, "taskChange").mockResolvedValue({ shown: SHOWN, files: [], outside: false });
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "threadInfo").mockResolvedValue(null);
  vi.mocked(api.gateList).mockResolvedValue([{ task: task(), thread_live: false, merge_target: "main", role_name: null,
    role_colour: null, runtime_name: null, runtime_source: null, tests: null, tests_command: null,
    gate: { id: "gate_a", kind: "pr", task_id: "task_a", spec_id: null, thread_id: null, summary: "", deadline_kind: "nothing_waiting",
      requested_at: "2026-12-10T00:00:00Z", answered_at: null, answer: null } }]);
  vi.mocked(api.gateAnswer).mockResolvedValue(task());
  vi.mocked(api.threadSend).mockResolvedValue([]);
  vi.mocked(api.prStatus).mockResolvedValue(status(pull()));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

it("checks_are_listed_with_ghs_state_elapsed_time_and_no_bar", async () => {
  vi.mocked(api.prStatus).mockResolvedValue(status(pull({ checks: [
    check(), check({ name: "lint", state: "IN_PROGRESS", bucket: "pending", started_at: "2026-12-10T09:00:00Z", completed_at: null }),
  ] }), { read_at: "2026-12-10T09:01:30Z" }));
  const { group } = await choose();
  const rows = within(within(group).getByRole("list", { name: "Checks" })).getAllByRole("listitem");
  expect(rows[0]!.textContent).toContain("CI, unit");
  expect(rows[0]!.textContent).toContain("FAILURE, took 3m 07s");
  expect(rows[0]!.textContent).toContain("https://github.com/owner/repo/actions/runs/1/job/2");
  expect(rows[1]!.textContent).toContain("IN_PROGRESS, started 1m 30s before this read");
  expect(within(rows[1]!).queryByRole("checkbox")).toBeNull();
  expect(within(group).queryByRole("progressbar")).toBeNull();
  expect(group.textContent).not.toMatch(/\d+ (of|\/) \d+/);
});

it("threads_name_author_path_line_and_resolution_as_github_reports_them", async () => {
  vi.mocked(api.prStatus).mockResolvedValue(status(pull({ threads_unread: 3, threads: [
    reviewThread(), reviewThread({ id: "T2", path: "src/b.rs", line: null, resolved: true, outdated: true, hunk: "", comments: [{ author: null, body: "Done", url: "" }] }),
  ] })));
  const { group } = await choose();
  const rows = within(within(group).getByRole("list", { name: "Review threads" })).getAllByRole("listitem");
  expect(rows[0]!.textContent).toContain("alice on src/a.rs:12, unresolved");
  expect(rows[0]!.textContent).toContain("This drops the last row.");
  expect(rows[1]!.textContent).toContain("a deleted account on src/b.rs, resolved, outdated");
  expect(within(rows[1]!).queryByRole("checkbox")).toBeNull();
  expect(group.textContent).toContain("3 more review threads were not read.");
});

it("the_read_line_says_read_through_gh_at_a_time", async () => {
  const { group } = await choose();
  expect(group.textContent).toContain("Read through gh at 09:41.");
});

it("reads_on_open_on_focus_and_on_refresh_and_never_on_a_timer", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const { group } = await choose();
    expect(api.prStatus).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(api.prStatus).toHaveBeenCalledTimes(1);
    fireEvent.focus(window);
    await waitFor(() => expect(api.prStatus).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(button(group, "Refresh pull request").disabled).toBe(false));
    fireEvent.click(button(group, "Refresh pull request"));
    await waitFor(() => expect(api.prStatus).toHaveBeenCalledTimes(3));
  } finally {
    vi.useRealTimers();
  }
});

it("send_to_agent_sends_only_ticked_rows", async () => {
  vi.mocked(api.prStatus).mockResolvedValue(status(pull({
    checks: [check(), check({ name: "e2e", link: "https://ci.example.com/9" })],
    threads: [reviewThread(), reviewThread({ id: "T3", path: "src/c.rs", comments: [{ author: "bob", body: "Not this one", url: "" }] })],
  })));
  vi.mocked(api.prCheckLog).mockResolvedValue("assertion failed: left == right");
  const { group } = await choose();
  expect(button(group, "Send ticked to the agent").disabled).toBe(true);
  expect(api.prCheckLog).not.toHaveBeenCalled();

  fireEvent.click(within(group).getByRole("checkbox", { name: "Send CI, unit" }));
  // Drawn before it can be sent.
  await within(group).findByText("assertion failed: left == right");
  expect(api.prCheckLog).toHaveBeenCalledExactlyOnceWith("task_a", "https://github.com/owner/repo/actions/runs/1/job/2");
  fireEvent.click(within(group).getByRole("checkbox", { name: "Send the thread on src/a.rs:12" }));
  fireEvent.click(button(group, "Send ticked to the agent"));
  await waitFor(() => expect(api.threadSend).toHaveBeenCalledTimes(1));
  const [thread, content, attachments] = vi.mocked(api.threadSend).mock.calls[0]!;
  expect(thread).toBe("thr");
  expect(content).toContain("assertion failed: left == right");
  expect(content).toContain("alice: This drops the last row.");
  expect(content).not.toContain("e2e");
  expect(content).not.toContain("Not this one");
  expect(attachments).toEqual([{ kind: "diff", path: "src/a.rs", patch: "@@ -1 +1 @@\n-a\n+b" }]);
  await within(group).findByText(/^Sent 2 items to the agent at/);
});

it("a_thread_resolved_since_it_was_ticked_is_not_sent", async () => {
  const threads = [reviewThread(), reviewThread({ id: "T3", path: "src/c.rs" })];
  vi.mocked(api.prStatus).mockResolvedValue(status(pull({ threads })));
  const { group } = await choose();
  fireEvent.click(within(group).getByRole("checkbox", { name: "Send the thread on src/a.rs:12" }));
  vi.mocked(api.prStatus).mockResolvedValue(status(pull({ threads: [{ ...threads[0]!, resolved: true }, threads[1]!] })));
  fireEvent.click(button(group, "Refresh pull request"));
  await waitFor(() => expect(group.textContent).toContain("alice on src/a.rs:12, resolved"));
  expect(button(group, "Send ticked to the agent").disabled).toBe(true);
});

it("a_merge_that_ends_after_another_task_is_chosen_leaves_that_one_alone", async () => {
  const [row] = await api.gateList();
  vi.mocked(api.gateList).mockResolvedValue([row!, { ...row!, task: task({ id: "task_b", key: "TERV-2", title: "The other" }) }]);
  vi.mocked(api.prStatus).mockResolvedValue(status(pull({ merge: { kind: "offered", command: "gh pr merge" } })));
  let merged!: (value: { merged: boolean; problem: string | null }) => void;
  vi.mocked(api.prMerge).mockReturnValue(new Promise((done) => { merged = done; }));
  const { view, group } = await choose();
  fireEvent.click(button(group, "Merge pull request"));
  fireEvent.click(view.getByRole("button", { name: "Task awaiting verdict" }));
  fireEvent.click(await view.findByRole("option", { name: "TERV-2: The other" }));
  fireEvent.change(view.getByLabelText("Verdict note"), { target: { value: "about the other" } });
  await waitFor(() => expect(api.prStatus).toHaveBeenLastCalledWith("task_b"));
  merged({ merged: true, problem: null });
  await waitFor(() => expect(useWorkspace.getState().notices.join(" ")).toContain("TERV-1: GitHub merged"));
  expect((view.getByLabelText("Verdict note") as HTMLInputElement).value).toBe("about the other");
  expect(api.prStatus).toHaveBeenLastCalledWith("task_b");
});

it("a_log_still_being_read_holds_send", async () => {
  vi.mocked(api.prStatus).mockResolvedValue(status(pull({ checks: [check()] })));
  vi.mocked(api.prCheckLog).mockReturnValue(new Promise(() => {}));
  const { group } = await choose();
  fireEvent.click(within(group).getByRole("checkbox"));
  expect(button(group, "Send ticked to the agent").disabled).toBe(true);
  expect(group.textContent).toContain("Reading the log");
});

it("with_no_thread_running_send_is_off_and_says_why", async () => {
  useWorkspace.setState({ threads: {} });
  vi.mocked(api.prStatus).mockResolvedValue(status(pull({ threads: [reviewThread()] })));
  const { group } = await choose();
  fireEvent.click(within(group).getByRole("checkbox"));
  expect(button(group, "Send ticked to the agent").disabled).toBe(true);
  expect(group.textContent).toContain("is not running in this window");
});

it("merge_is_absent_with_the_sentence_saying_which_verdict_is_missing", async () => {
  const { group } = await choose();
  expect(within(group).queryByRole("button", { name: "Merge pull request" })).toBeNull();
  expect(group.textContent).toContain("Merge is not offered. The newest verdict is not an Approve of aaaaaaaa.");
});

it("an_offered_merge_is_drawn_with_its_command_and_sends_what_was_drawn", async () => {
  const command = `gh pr merge 7 --repo github.com/owner/repo --squash --match-head-commit ${HEAD}`;
  vi.mocked(api.prStatus).mockResolvedValue(status(pull({ merge: { kind: "offered", command } })));
  vi.mocked(api.prMerge).mockResolvedValue({ merged: true, problem: null });
  const { view, group } = await choose();
  expect(group.textContent).toContain(command);
  expect(api.prMerge).not.toHaveBeenCalled();
  const merge = button(group, "Merge pull request");
  fireEvent.click(merge); fireEvent.click(merge);
  await waitFor(() => expect(api.prMerge).toHaveBeenCalledExactlyOnceWith("task_a", { repo: "owner/repo", number: 7, head: HEAD, base: "main" }));
  // The Task is Done, so it is let go of.
  await waitFor(() => expect(view.queryByRole("group", { name: "Pull request" })).toBeNull());
  expect(useWorkspace.getState().notices.join(" ")).toContain("GitHub merged pull request #7");
});

it("a_merge_github_has_only_queued_keeps_the_task_and_says_so", async () => {
  vi.mocked(api.prStatus).mockResolvedValue(status(pull({ merge: { kind: "offered", command: "gh pr merge" } })));
  vi.mocked(api.prMerge).mockResolvedValue({ merged: false, problem: null });
  const { group } = await choose();
  fireEvent.click(button(group, "Merge pull request"));
  await within(group).findByText(/does not report it merged yet/);
});

it("a_read_that_finds_the_approved_commit_merged_lets_go_of_the_finished_task", async () => {
  const { view, group } = await choose();
  vi.mocked(api.prStatus).mockResolvedValue(status(pull({ state: "merged" }), { finished: true }));
  fireEvent.click(button(group, "Refresh pull request"));
  await waitFor(() => expect(view.queryByRole("group", { name: "Pull request" })).toBeNull());
  expect(useWorkspace.getState().notices.join(" ")).toContain("TERV-1: GitHub merged pull request #7");
});

it("a_refused_merge_is_drawn_and_the_pull_request_read_again", async () => {
  vi.mocked(api.prStatus).mockResolvedValue(status(pull({ merge: { kind: "offered", command: "gh pr merge" } })));
  vi.mocked(api.prMerge).mockRejectedValue(new Error("gh said: Head branch was modified."));
  const { group } = await choose();
  fireEvent.click(button(group, "Merge pull request"));
  expect((await within(group).findByRole("alert")).textContent).toBe("gh said: Head branch was modified.");
  await waitFor(() => expect(api.prStatus).toHaveBeenCalledTimes(2));
  expect(api.prMerge).toHaveBeenCalledTimes(1);
});

it("approve_beside_an_open_pull_request_names_the_commit_and_keeps_the_task", async () => {
  const { view } = await choose();
  expect(view.queryByRole("button", { name: "Approve and merge" })).toBeNull();
  const approve = view.getByRole("button", { name: "Approve" }) as HTMLButtonElement;
  await waitFor(() => expect(approve.disabled).toBe(false));
  // Drawn from the branch GitHub merges into, whatever the project is on.
  expect(api.taskChange).toHaveBeenLastCalledWith("task_a", "main");
  fireEvent.click(approve);
  await waitFor(() => expect(api.gateAnswer).toHaveBeenCalledExactlyOnceWith("gate_a", "approve", undefined, HEAD,
    undefined, undefined, undefined, SHOWN));
  await waitFor(() => expect(api.prStatus).toHaveBeenCalledTimes(2));
  expect(view.getByRole("group", { name: "Pull request" })).toBeTruthy();
  expect(useWorkspace.getState().notices.join(" ")).toContain("Approved at aaaaaaaa. Nothing is merged.");
});

it("approve_of_what_github_merged_names_that_pull_request_and_no_checkout", async () => {
  vi.mocked(api.prStatus).mockResolvedValue(status(pull({ state: "merged" })));
  vi.mocked(api.taskChange).mockRejectedValue(new Error("the worktree is gone"));
  const { view } = await choose();
  const approve = await waitFor(() => {
    const button = view.getByRole("button", { name: /^Approve/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    return button;
  });
  fireEvent.click(approve);
  await waitFor(() => expect(api.gateAnswer).toHaveBeenCalledExactlyOnceWith("gate_a", "approve", undefined,
    undefined, undefined, undefined, undefined, { kind: "merged", number: 7 }));
});

it("what_github_merged_is_approved_while_the_work_is_still_on_its_host", async () => {
  const [row] = await api.gateList();
  vi.mocked(api.gateList).mockResolvedValue([{ ...row!, on_host: "build-box", task: { ...row!.task, worktree: null } }]);
  vi.mocked(api.prStatus).mockResolvedValue(status(pull({ state: "merged" })));
  const { view } = await choose();
  await waitFor(() =>
    expect((view.getByRole("button", { name: /^Approve/ }) as HTMLButtonElement).disabled).toBe(false));
  expect(view.getByRole("region", { name: "Task verdict" }).textContent).not.toContain("still on build-box");
});

it("approve_waits_for_the_first_read_because_it_decides_which_approve_it_is", async () => {
  vi.mocked(api.prStatus).mockReturnValue(new Promise(() => {}));
  const view = render(<ReviewSurface />);
  fireEvent.click(await view.findByRole("button", { name: "Task awaiting verdict" }));
  fireEvent.click(await view.findByRole("option", { name: "TERV-1: Open the change" }));
  expect((view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement).disabled).toBe(true);
});

it("an_unread_github_holds_approve_where_the_branch_was_pushed", async () => {
  vi.mocked(api.prStatus).mockResolvedValue(status(null, { problem: "gh is not signed in" }));
  const { view } = await choose();
  expect((view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement).disabled).toBe(true);
  expect(view.getByRole("region", { name: "Task verdict" }).textContent).toContain("whether it has an open pull request could not be read");
});

it("a_read_tervin_could_not_make_holds_approve", async () => {
  vi.mocked(api.prStatus).mockRejectedValue(new Error("the board could not be read"));
  const { view } = await choose();
  expect((view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement).disabled).toBe(true);
});

it("a_long_pull_request_scrolls_inside_the_bar", async () => {
  const { view } = await choose();
  expect(view.getByRole("region", { name: "Task verdict" }).className).toMatch(/max-h-.*overflow-y-auto/);
});

it("an_unread_github_leaves_approve_on_where_the_branch_was_never_pushed", async () => {
  vi.mocked(api.prStatus).mockResolvedValue(status(null, { pushed_head: null, problem: "`gh` is not installed: it is on neither PATH." }));
  const { view, group } = await choose();
  expect(group.textContent).toContain("is not installed");
  expect((view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement).disabled).toBe(false);
});

it("create_is_offered_only_once_the_draft_is_read_and_sends_what_was_drawn", async () => {
  vi.mocked(api.prStatus).mockResolvedValue(status(null, { pushed_head: null,
    create: { base: "main", command: "gh pr create --repo github.com/owner/repo --base main --head task/change --title 'the title above' --body-file -" } }));
  vi.mocked(api.prCompose).mockResolvedValue({ title: "TERV-1: Open the change", body: "Why\n", destination: { kind: "github", repo: "owner/repo" } });
  vi.mocked(api.prCreate).mockResolvedValue({ url: "https://github.com/owner/repo/pull/7", problem: null });
  const { group } = await choose();
  expect(group.textContent).toContain("git push -u origin task/change");
  expect(within(group).queryByRole("button", { name: "Create pull request" })).toBeNull();
  fireEvent.click(button(group, "Draft pull request"));
  fireEvent.click(await within(group).findByRole("button", { name: "Create pull request" }));
  await waitFor(() => expect(api.prCreate).toHaveBeenCalledExactlyOnceWith("task_a",
    { title: "TERV-1: Open the change", body: "Why\n", repo: "owner/repo", branch: "task/change", base: "main" }));
  await within(group).findByText("Opened https://github.com/owner/repo/pull/7.");
});

const failedRun = (tree: string, overridden: string | null): api.OrbitRunView => ({
  task_id: "task_a", run_id: "orb-20261217-044000-a1b2c3", mode: "supervised", state: "SUCCEEDED",
  pill: "waiting_on_you", open_questions: [], cost_usd: null, problem: null, live: false, resume_offered: false,
  verify: { verdict: "fail", sentence: `Orbit verify: FAIL on ${tree}, as reported by orbit`, tree_hash: tree, reasons: [] },
  overridden_tree: overridden,
});
function orbitReported() {
  vi.spyOn(api, "orbitReport").mockResolvedValue({
    run_id: "orb-20261217-044000-a1b2c3", sub: "Orbit run", note: "", matched: [], own: 0, range: null, cut: null, cut_problem: null, problem: null,
  });
  vi.mocked(api.prStatus).mockResolvedValue(status(pull({ merge: { kind: "offered", command: "gh pr merge" } })));
  vi.mocked(api.prMerge).mockResolvedValue({ merged: true, problem: null });
}

it("a_merge_over_a_later_orbit_fail_waits_for_a_reason_and_sends_it_with_the_tree_shown", async () => {
  vi.spyOn(api, "orbitRuns").mockResolvedValue([failedRun("abc123", "another")]);
  orbitReported();
  const { view, group } = await choose();
  const reason = await view.findByLabelText("Reason to approve over Orbit's verify");
  const merge = button(group, "Merge pull request");
  fireEvent.click(merge);
  expect(api.prMerge).not.toHaveBeenCalled();
  fireEvent.change(reason, { target: { value: " Flaky on CI only " } });
  fireEvent.click(merge);
  await waitFor(() => expect(api.prMerge).toHaveBeenCalledExactlyOnceWith("task_a",
    { repo: "owner/repo", number: 7, head: HEAD, base: "main",
      orbit_override: { reason: "Flaky on CI only", tree_hash: "abc123" } }));
});

it("a_merge_does_not_ask_again_for_the_reason_its_approve_gave_for_the_same_tree", async () => {
  vi.spyOn(api, "orbitRuns").mockResolvedValue([failedRun("abc123", "abc123")]);
  orbitReported();
  const { view, group } = await choose();
  await view.findByLabelText("Reason to approve over Orbit's verify");
  fireEvent.click(button(group, "Merge pull request"));
  await waitFor(() => expect(api.prMerge).toHaveBeenCalledExactlyOnceWith("task_a",
    { repo: "owner/repo", number: 7, head: HEAD, base: "main", orbit_override: undefined }));
});

it("an_approve_that_gave_a_reason_reads_the_runs_again_so_the_merge_does_not_ask", async () => {
  const runs = vi.spyOn(api, "orbitRuns").mockResolvedValue([failedRun("abc123", null)]);
  orbitReported();
  const { view, group } = await choose();
  fireEvent.change(await view.findByLabelText("Reason to approve over Orbit's verify"), { target: { value: "Flaky" } });
  await waitFor(() => expect((view.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(false));
  runs.mockResolvedValue([failedRun("abc123", "abc123")]);
  fireEvent.click(view.getByRole("button", { name: "Approve" }));
  await waitFor(() => expect(runs).toHaveBeenCalledTimes(2));
  fireEvent.change(view.getByLabelText("Reason to approve over Orbit's verify"), { target: { value: "" } });
  await waitFor(() => expect((button(group, "Merge pull request") as HTMLButtonElement).disabled).toBe(false));
});
