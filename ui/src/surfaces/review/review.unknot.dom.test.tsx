/** @vitest-environment jsdom */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { reach, status } from "@/design/unknot.testkit";
import { ReviewSurface } from "./ReviewSurface";

function file(path: string): api.FileDiff {
  return { path, old_path: null, kind: "modified", binary: false, hunks: [],
    added_lines: 1, removed_lines: 0, raw_header: [] };
}

const slice = { id: "UK-0001", state: "REVIEW_READY", campaign_id: "CMP-1", risk: "low" };
const time = "2026-12-10T09:41:00Z";

beforeEach(() => {
  useWorkspace.setState({ environment: { project_root: "/repo" } as api.ShellEnvironment,
    projectSwitches: 0, reviewFile: null, notices: [], dismissedNotices: [] });
  vi.spyOn(api, "gitDiff").mockResolvedValue([file("b.ts"), file("c.ts")]);
  vi.spyOn(api, "taskChange").mockResolvedValue({ shown: { kind: "nothing" }, files: [], outside: false });
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
  vi.spyOn(api, "overlapReport").mockResolvedValue({ observed_at: time, rows: [], unread: [] });
  vi.spyOn(api, "gitConflicts").mockResolvedValue({ checkouts: [], unread: [] });
  vi.spyOn(api, "mergeQueueList").mockResolvedValue({ rows: [], checks: 0, sets: [] });
  vi.spyOn(api, "gateList").mockResolvedValue([]);
  vi.spyOn(api, "unknotStatus").mockResolvedValue(status({ slices: [slice] }));
  vi.spyOn(api, "unknotReach").mockImplementation(async (path) =>
    reach(path, { importers: [`module:uses-${path}`] }));
});

afterEach(cleanup);

it("each_changed_file_draws_its_importers_as_sub_rows_with_the_map_commit", async () => {
  render(<ReviewSurface />);
  for (const [testId, path] of [["review-file", "b.ts"], ["review-others", "c.ts"]] as const) {
    const row = await screen.findByTestId(testId);
    const id = await within(row).findByText(`module:uses-${path}`);
    expect(id.classList.contains("font-mono")).toBe(true);
    expect(id.closest("button")?.parentElement?.textContent).toContain("per unknot 0.4.0 at abc1234");
  }
  fireEvent.click(screen.getByText("c.ts"));
  within(screen.getByTestId("review-file")).getByText("module:uses-c.ts");
  expect(vi.mocked(api.unknotReach).mock.calls).toEqual([["b.ts"], ["c.ts"]]);
});

it("the_overlap_line_carries_the_shared_paths_reach", async () => {
  const checkout = { root: null, task_key: null, task_id: null, role_name: null, thread_id: null,
    runtime_name: null, live: false };
  vi.mocked(api.overlapReport).mockResolvedValue({ observed_at: time, unread: [], rows: [
    { path: "b.ts", changed_in: [checkout, { ...checkout, root: "/other", task_key: "T-1" }] },
  ] });
  render(<ReviewSurface />);
  const row = await screen.findByTestId("review-overlap-row");
  await within(row).findByText("module:uses-b.ts");
  expect(row.textContent).toContain("per unknot 0.4.0 at abc1234");
  await screen.findByText("module:uses-c.ts");
  expect(vi.mocked(api.unknotReach).mock.calls.filter(([path]) => path === "b.ts")).toHaveLength(1);
});

it("a_project_with_no_map_draws_one_sentence_naming_unknot_map", async () => {
  const message = "no Unknot map for this project; `unknot map` builds one";
  const error = { code: "unknot_not_initialized", message };
  vi.mocked(api.unknotReach).mockRejectedValue(error);
  render(<ReviewSurface />);
  await screen.findByTestId("review-others");
  await screen.findByText(message);
  expect(screen.getAllByText(message)).toHaveLength(1);
  cleanup();
  vi.mocked(api.unknotStatus).mockRejectedValue(error);
  render(<ReviewSurface />);
  await screen.findByTestId("review-others");
  await screen.findByText(message);
  expect(screen.getAllByText(message)).toHaveLength(1);
});

async function chooseSlice() {
  const task: api.Task = {
    id: "task1", project_root: "/repo", spec_id: null, key: "T-1", title: "Simplify",
    body: "From Unknot slice UK-0001 of CMP-1", status: "in_review", role_id: null,
    execution_mode: "single_agent", isolation: "worktree", branch: null,
    worktree: null, port: null, thread_id: null, created_at: time, updated_at: time, archived_at: null,
  };
  vi.mocked(api.gateList).mockResolvedValue([{ task, gate: null, thread_live: false, merge_target: "main",
    role_name: null, role_colour: null, runtime_name: null, runtime_source: null, tests: null, tests_command: null }]);
  vi.spyOn(api, "prStatus").mockResolvedValue({ read_at: time, repo: null, branch: null, local_head: null,
    pushed_head: null, recorded: null, absent: "No origin", problem: null, create: null, pull_request: null, finished: false });
  render(<ReviewSurface />);
  fireEvent.click(await screen.findByRole("button", { name: "Task awaiting verdict" }));
  fireEvent.click(await screen.findByRole("option", { name: "T-1: Simplify" }));
}

it("bundle_rows_say_verified_by_unknots_broker_and_never_tests_passed", async () => {
  const read = vi.spyOn(api, "unknotBundle").mockResolvedValue({
    run_id: "r1", slice_id: slice.id, path: ".unknot/runs/r1", diff: "-old\n+new",
    obligations: [{ id: "O1", kind: "review", status: "PENDING", evidence: null, human: true, description: "Inspect" }],
    uncertainties: "Uncertain API", recovery: "Restore backup", recorded: true,
  });
  await chooseSlice();
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Read Unknot's proof bundle" }));
  const bundle = await screen.findByRole("region", { name: "Unknot's proof bundle" });
  expect(read.mock.calls).toEqual([["UK-0001"]]);
  expect(bundle.querySelector("pre")?.textContent).toBe("-old\n+new");
  for (const text of ["PENDING", "Uncertain API", "Restore backup"]) {
    const row = within(bundle).getByText(text).closest("li")!;
    expect(row.textContent).toContain("verified by Unknot's broker");
  }
  expect(bundle.querySelector("pre")?.closest("li")?.textContent).toContain("verified by Unknot's broker");
  within(bundle).getByText("human");
  expect(bundle.textContent).not.toMatch(/tests passed/i);
});

it("the_verdict_note_names_unknots_separate_approval_and_the_slice_state", async () => {
  await chooseSlice();
  const bar = screen.getByRole("region", { name: "Task verdict" });
  await within(bar).findByText("Unknot's change approval is separate: `unknot approve UK-0001 --role <role> --as <you>` in a pane you type in; this slice is REVIEW_READY per unknot");
  expect((within(bar).getByRole("button", { name: "Approve and merge" }) as HTMLButtonElement).disabled).toBe(false);
});

it("approve_over_unknot_takes_the_note_as_its_reason_and_sends_it_as_the_override", async () => {
  const sent = vi.spyOn(api, "taskVerdict").mockRejectedValue({ code: "test_stop", message: "stop" });
  await chooseSlice();
  const bar = screen.getByRole("region", { name: "Task verdict" });
  const over = await within(bar).findByRole("button", { name: "Approve over Unknot" });
  expect((over as HTMLButtonElement).disabled).toBe(true);
  within(bar).getByText("Write the reason for approving over Unknot in the note");
  fireEvent.change(within(bar).getByRole("textbox"), { target: { value: "owner signed it off" } });
  fireEvent.click(over);
  await vi.waitFor(() => expect(sent).toHaveBeenCalled());
  expect(sent.mock.calls).toEqual([["task1", "approve", undefined, undefined, undefined, "owner signed it off", undefined, { kind: "nothing" }]]);
});

it("an_accepted_slice_offers_no_approve_over_unknot", async () => {
  vi.mocked(api.unknotStatus).mockResolvedValue(status({ slices: [{ ...slice, state: "ACCEPTED" }] }));
  await chooseSlice();
  const bar = screen.getByRole("region", { name: "Task verdict" });
  await within(bar).findByText(/this slice is ACCEPTED per unknot/);
  expect(within(bar).queryByRole("button", { name: "Approve over Unknot" })).toBeNull();
});
