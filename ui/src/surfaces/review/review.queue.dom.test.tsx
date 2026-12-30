/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { ReviewSurface } from "./ReviewSurface";

vi.mock("../../lib/api", async (load) => ({
  ...await load<typeof import("../../lib/api")>(),
  gateList: vi.fn(), taskVerdict: vi.fn(), prStatus: vi.fn(), mergeQueueList: vi.fn(), mergeQueueNext: vi.fn(), on: vi.fn(),
  mergeSetLook: vi.fn(), mergeSetMake: vi.fn(), mergeSetBreak: vi.fn(),
}));

const heard = new Map<string, Set<(payload: never) => void>>();
const say = (said: string | null) => act(async () => {
  heard.get(api.MERGE_EVENT)?.forEach((handler) => handler({ said } as never));
});

function task(id: string): api.Task {
  return {
    id, project_root: "/repo", spec_id: null, key: id, title: `Review ${id}`, body: "", status: "in_review",
    role_id: null, execution_mode: "single_agent", isolation: "worktree", branch: id, worktree: `/repo/${id}`,
    port: null, thread_id: null, created_at: "2026-12-22T00:00:00Z", updated_at: "2026-12-22T00:00:00Z", archived_at: null,
  };
}
const review = (id: string, seen: Partial<api.GateReview> = {}): api.GateReview => ({
  gate: null, task: task(id), thread_live: false, merge_target: "main", role_name: null, role_colour: null,
  runtime_name: null, runtime_source: null, tests: null, tests_command: null, ...seen,
});
const row = (id: string, over: Partial<api.MergeQueueRow> = {}): api.MergeQueueRow => ({
  task_id: id, key: id, title: `Review ${id}`, state: "queued", reason: null, target: "main", checks: [], breaker: null, voice: null, lane: null, candidate: false,
  set: null, waits: false, ...over,
});
const check = (over: Partial<api.TaskGate>): api.TaskGate => ({
  position: 0, name: "tests", command: "pnpm test", result: "pass", said: "exit 0", output: "", at: "2026-12-22T00:00:00Z", ...over,
});

async function section(rows: api.MergeQueueRow[], checks = 0, sets: api.MergeSet[] = []) {
  vi.mocked(api.mergeQueueList).mockResolvedValue({ rows, checks, sets });
  const view = render(<ReviewSurface />);
  const queue = within(await view.findByRole("region", { name: "Merge queue" }));
  await waitFor(() => expect(queue.queryByText("Reading the merge queue.")).toBeNull());
  return { view, queue, next: () => queue.queryByRole("button", { name: "Merge next" }) as HTMLButtonElement | null };
}

beforeEach(() => {
  heard.clear();
  useWorkspace.setState({ environment: { project_root: "/repo" } as api.ShellEnvironment, projectSwitches: 0,
    reviewFile: null, notices: [], dismissedNotices: [] });
  vi.mocked(api.on).mockImplementation(async (name, handler) => {
    const handlers = heard.get(name) ?? new Set();
    heard.set(name, handlers.add(handler as (payload: never) => void));
    return () => { handlers.delete(handler as (payload: never) => void); };
  });
  vi.spyOn(api, "gitDiff").mockResolvedValue([]);
  vi.spyOn(api, "taskChange").mockImplementation(async (id) => ({ files: [], outside: false, shown: { kind: "checkout",
    path: `/repo/${id}`, branch: id, base: "b", head: "h", into: "main", pull_request: null, work: "w" } }));
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
  vi.spyOn(api, "gitConflicts").mockResolvedValue({ checkouts: [], unread: [] });
  vi.spyOn(api, "overlapReport").mockResolvedValue({ observed_at: "2026-12-22T10:42:00Z", rows: [], unread: [] });
  vi.mocked(api.prStatus).mockRejectedValue(new Error("not read here"));
  vi.mocked(api.gateList).mockResolvedValue([review("T-1"), review("T-2")]);
  vi.mocked(api.mergeQueueNext).mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

it("with_nothing_queued_the_section_says_how_an_entry_arrives", async () => {
  const { queue, next } = await section([]);
  expect(queue.getByText(/^Nothing is queued\. Approve and merge merges a Task at once/)).toBeTruthy();
  expect(next()).toBeNull();
});

it("a_queued_task_says_what_it_is_behind_and_which_file_both_touch", async () => {
  const checkout = (key: string) => ({ root: `/repo/${key}`, task_key: key, thread_id: null, live: false }) as api.Checkout;
  vi.mocked(api.overlapReport).mockResolvedValue({ observed_at: "2026-12-22T10:42:00Z", unread: [],
    rows: [{ path: "src/pay.rs", changed_in: [checkout("T-1"), checkout("T-2")] }] });
  const { queue } = await section([row("T-1"), row("T-2"), row("T-3")], 2);
  const rows = queue.getAllByTestId("merge-queue-row").map((entry) => entry.textContent);
  expect(rows[0]).toContain("Next to merge into main.");
  await queue.findByText("Queued behind T-1. Both touch src/pay.rs.");
  expect(rows[2]).toContain("Queued behind T-2.");
  expect(queue.getByText(/Branches merge one at a time.*2 checks run on it/)).toBeTruthy();
});

it("merge_next_starts_the_first_and_is_off_while_one_merges", async () => {
  const { queue, next } = await section([row("T-1")]);
  vi.mocked(api.mergeQueueList).mockResolvedValue({ rows: [row("T-1", { state: "merging" })], checks: 0, sets: [] });
  fireEvent.click(next()!);
  await waitFor(() => expect(api.mergeQueueNext).toHaveBeenCalledTimes(1));
  await queue.findByText("Merging");
  expect(next()!.disabled).toBe(true);
});

it("a_stopped_row_draws_why_and_the_check_tervin_observed_and_can_be_tried_again", async () => {
  const { queue, next } = await section([row("T-1", {
    state: "stopped", reason: "This Task's check \"tests\" did not pass when Tervin last ran it (exit 1).",
    checks: [check({ result: "fail", said: "exit 1", output: "1 failed" })],
  })], 1);
  expect(queue.getByText("Stopped")).toBeTruthy();
  expect(queue.getByText(/check "tests" did not pass/)).toBeTruthy();
  expect(queue.getByText("tests: exit 1, as Tervin observed it.")).toBeTruthy();
  expect(queue.getByText("1 failed")).toBeTruthy();
  expect(queue.getByText(/without these checks/)).toBeTruthy();
  expect(next()!.disabled).toBe(false);
});

it("what_circuit_breaker_said_is_a_line_of_its_own_and_an_unknown_is_not_drawn_as_verified", async () => {
  const { queue } = await section([row("T-1", {
    state: "merging", breaker: "honestly unverified: reproduction, and the report says so",
  }), row("T-2")]);
  expect(queue.getByText(
    "circuit-breaker, asked before the merge: honestly unverified: reproduction, and the report says so.")).toBeTruthy();
  expect(queue.getAllByText(/circuit-breaker/)).toHaveLength(1);
});

it("what_is_on_record_of_a_review_voice_review_is_a_line_and_none_is_never_drawn_as_a_pass", async () => {
  const { queue } = await section([row("T-1", {
    state: "merging", voice: "no whole review of the approved commit 1234abcd is on record, and the queue starts none",
  }), row("T-2")]);
  expect(queue.getByText(
    "review-voice: no whole review of the approved commit 1234abcd is on record, and the queue starts none.")).toBeTruthy();
  expect(queue.getAllByText(/review-voice/)).toHaveLength(1);
});

it("the_picked_lane_is_named_before_where_its_row_is", async () => {
  const { queue } = await section([row("T-1", { lane: "B" }), row("T-2")]);
  const rows = queue.getAllByTestId("merge-queue-row").map((entry) => entry.textContent);
  expect(rows[0]).toContain("Arena lane B, picked by you. Next to merge into main.");
  expect(rows[1]).not.toContain("Arena");
});

it("a_stopped_row_whose_checks_were_run_again_since_still_says_approve_skips_them", async () => {
  const { queue } = await section([row("T-1", { state: "stopped", reason: "why", checks: [] })], 1);
  expect(queue.getByText(/without these checks/)).toBeTruthy();
});

it("a_finished_step_reads_the_queue_and_the_pending_verdicts_again", async () => {
  const { queue } = await section([row("T-1")]);
  vi.mocked(api.mergeQueueList).mockResolvedValue({ rows: [], checks: 0, sets: [] });
  const before = vi.mocked(api.gateList).mock.calls.length;
  await say("T-1 is merged into main.");
  await queue.findByText(/^Nothing is queued/);
  expect(vi.mocked(api.gateList).mock.calls.length).toBeGreaterThan(before);
});

async function choose(view: ReturnType<typeof render>, id: string) {
  fireEvent.click(await view.findByRole("button", { name: "Task awaiting verdict" }));
  fireEvent.click(await view.findByRole("option", { name: `${id}: Review ${id}` }));
  return view.getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement;
}

it("an_approve_that_was_queued_never_says_it_merged", async () => {
  vi.mocked(api.prStatus).mockResolvedValue({ read_at: "2026-12-22T09:41:00Z", repo: null, branch: null, local_head: null,
    pushed_head: null, recorded: null, absent: "No remote.", problem: null, create: null, pull_request: null, finished: false });
  vi.mocked(api.taskVerdict).mockResolvedValue(task("T-2"));
  const { view } = await section([]);
  const approve = await choose(view, "T-2");
  await waitFor(() => expect(approve.disabled).toBe(false));
  fireEvent.click(approve);
  await waitFor(() => expect(useWorkspace.getState().notices.length).toBe(1));
  const said = JSON.stringify(useWorkspace.getState().notices);
  expect(said).toContain("in the merge queue");
  expect(said).not.toContain("squash merged");
});

it("a_queued_task_cannot_be_approved_twice_and_a_stopped_one_can_be_approved_again", async () => {
  vi.mocked(api.prStatus).mockResolvedValue({ read_at: "2026-12-22T09:41:00Z", repo: null, branch: null, local_head: null,
    pushed_head: null, recorded: null, absent: "No remote.", problem: null, create: null, pull_request: null, finished: false });
  vi.mocked(api.gateList).mockResolvedValue([review("T-1", { queued: "queued" }), review("T-2", { queued: "stopped" })]);
  const { view } = await section([row("T-1"), row("T-2", { state: "stopped", reason: "why" })]);
  expect((await choose(view, "T-1")).disabled).toBe(true);
  await view.findByText("Approved already: it is in the merge queue below");
  const again = await choose(view, "T-2");
  await waitFor(() => expect(again.disabled).toBe(false));
});

it("an_observed_gate_carries_its_note_and_never_reads_approved", async () => {
  vi.mocked(api.gateList).mockResolvedValue([review("T-1", { gate_observed: true }), review("T-2")]);
  const { view } = await section([]);
  await choose(view, "T-1");
  const bar = () => view.getByRole("region", { name: "Task verdict" }).textContent;
  expect(bar()).toContain("Gate was observed, not approved.");
  await choose(view, "T-2");
  expect(bar()).not.toContain("Gate was observed");
});

it("a_merge_that_stopped_has_conflicts_read_again_and_not_left_saying_there_are_none", async () => {
  const { view } = await section([row("T-1")]);
  await view.findByText("No conflict in any checkout, and no merge or rebase in progress.");
  vi.mocked(api.gitConflicts).mockResolvedValue({ unread: [], checkouts: [{
    checkout: { root: "/repo/T-1", task_key: "T-1", role_name: "Tester" } as api.Checkout,
    conflicts: { operation: { label: "Rebase in progress", token: "t", runs: [] }, files: [], changed: [] },
  }] });
  await say("T-1 is not merged. Its rebase onto main stopped.");
  await view.findByText(/^Rebase in progress in /);
});

it("a_stopped_candidate_of_orbits_is_not_said_to_merge_without_its_checks", async () => {
  const { queue } = await section([row("T-1", { state: "stopped", reason: "A check failed.", candidate: true })], 1);
  expect(queue.getByText(/starts again from Orbit's candidate, and these checks run again/)).toBeTruthy();
  expect(queue.queryByText(/without these checks/)).toBeNull();
});

const seen = (over: Partial<api.MergeSetLook> = {}): api.MergeSetLook => ({
  target: "main", dependencies: [], shared: [], conflict: null, uncommitted: [], ...over,
});

it("a_set_is_made_only_of_the_tasks_looked_at_and_is_never_called_independent", async () => {
  vi.mocked(api.mergeSetLook).mockResolvedValue(seen());
  vi.mocked(api.mergeSetMake).mockResolvedValue(undefined);
  vi.mocked(api.gateList).mockResolvedValue([review("T-1"), review("T-2"), review("T-3")]);
  const { queue } = await section([]);
  const look = () => queue.getByRole("button", { name: "Look" }) as HTMLButtonElement;
  fireEvent.click(await queue.findByRole("checkbox", { name: "T-1: Review T-1" }));
  expect(look().disabled).toBe(true);
  fireEvent.click(queue.getByRole("checkbox", { name: "T-2: Review T-2" }));
  fireEvent.click(look());
  await queue.findByText(/^Not seen to overlap/);
  expect(queue.getByText(/^The Board records no direct dependency/)).toBeTruthy();
  const claims = queue.getByRole("status").textContent ?? "";
  expect(claims).not.toMatch(/independent/i);
  // Another choice was not looked at.
  fireEvent.click(queue.getByRole("checkbox", { name: "T-3: Review T-3" }));
  expect(queue.queryByRole("button", { name: "Make a set" })).toBeNull();
  fireEvent.click(queue.getByRole("checkbox", { name: "T-3: Review T-3" }));
  fireEvent.click(queue.getByRole("button", { name: "Make a set" }));
  await waitFor(() => expect(api.mergeSetMake).toHaveBeenCalledWith(["T-1", "T-2"]));
});

it("a_look_names_what_overlaps_what_waits_and_what_did_not_merge", async () => {
  vi.mocked(api.mergeSetLook).mockResolvedValue(seen({
    dependencies: [{ key: "T-2", waits_on: "T-1" }], shared: [{ path: "src/pay.rs", keys: ["T-1", "T-2"] }],
    conflict: { key: "T-2", after: ["T-1"], files: ["src/pay.rs"] }, uncommitted: ["T-1"],
  }));
  const { queue } = await section([]);
  for (const id of ["T-1", "T-2"]) fireEvent.click(await queue.findByRole("checkbox", { name: `${id}: Review ${id}` }));
  fireEvent.click(queue.getByRole("button", { name: "Look" }));
  await queue.findByText("The Board records that T-2 waits on T-1.");
  expect(queue.getByText("T-1, T-2 each changed src/pay.rs.")).toBeTruthy();
  expect(queue.getByText(/^Tried at .+, T-2 did not merge after main, T-1: conflict in src\/pay\.rs\.$/)).toBeTruthy();
  expect(queue.getByText("Not in that trial: changes no commit holds, on T-1.")).toBeTruthy();
  expect(queue.queryByText(/^Not seen to overlap/)).toBeNull();
});

it("an_approved_task_says_which_of_its_set_it_waits_for_and_the_set_can_be_taken_apart", async () => {
  vi.mocked(api.mergeSetBreak).mockResolvedValue(undefined);
  const { queue, next } = await section([row("T-1", { set: "s", waits: true })], 0, [{ id: "s", tasks: [
    { task_id: "T-1", key: "T-1", approved: true, status: "in_review" },
    { task_id: "T-2", key: "T-2", approved: false, status: "in_review" },
    { task_id: "T-3", key: "T-3", approved: false, status: null },
  ] }]);
  expect(queue.getByText("Approved. Waits for T-2, T-3 of its set.")).toBeTruthy();
  expect(queue.getByText("T-3: deleted from the Board")).toBeTruthy();
  expect(next()!.disabled).toBe(true);
  fireEvent.click(queue.getByRole("button", { name: "Take apart: T-1, T-2, T-3" }));
  await waitFor(() => expect(api.mergeSetBreak).toHaveBeenCalledWith("s"));
});

it("the_warden_row_is_wardens_words_and_says_e2e_agent_and_snapshot_were_not_run", async () => {
  const command = "node scripts/warden.mjs --suite vitest,cargo,convert,ingest --warden /w/warden.js --artifacts-dir /d/T-1";
  const warden = (over: Partial<api.TaskGate>) => check({ name: "warden", command, position: 1, ...over });
  const { queue } = await section([
    row("T-1", { state: "stopped", reason: "stopped", checks: [check({}), warden({ result: "fail", said: "BLOCK: 1 test(s) failed",
      output: "EXEC-af84b7fe. vitest: exit 1. cargo: exit 0\n\nthe end of the pipeline's output" })] }),
    row("T-2", { state: "merging", checks: [warden({ said: "WARN: 2 test(s) flaky", output: "EXEC-0. vitest: exit 0. cargo: exit 0" })] }),
    row("T-3", { state: "stopped", checks: [warden({ result: "unverified", said: "Not run. Warden CLI not found at /w/warden.js" })] }),
  ], 2);
  expect(queue.getByText("warden: BLOCK: 1 test(s) failed").className).toContain("text-destructive");
  expect(queue.getByText("EXEC-af84b7fe. vitest: exit 1. cargo: exit 0. The queue does not run the e2e, agent and snapshot steps.")).toBeTruthy();
  expect(queue.getByText("the end of the pipeline's output").tagName).toBe("PRE");
  // Warden's word is not softened into Tervin's, and a warning that let the merge go on is one.
  expect(queue.getByText("warden: WARN: 2 test(s) flaky")).toBeTruthy();
  expect(queue.getByText("warden: Not run. Warden CLI not found at /w/warden.js")).toBeTruthy();
});
