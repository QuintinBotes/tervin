/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { makeTaskFromBlock, makeTaskFromPane, taskFromBlock } from "../../lib/blocktask";
import { ToastHost } from "../../shell/ToastHost";
import { BoardSurface } from "./BoardSurface";

const FILED = { task: { key: "TERV-9" }, criteria: [] } as unknown as api.TaskCard;

beforeEach(() => {
  vi.spyOn(api, "taskList").mockResolvedValue([]);
  vi.spyOn(api, "specList").mockResolvedValue([
    { id: "spec_1", title: "Payments", status: "approved" } as api.SpecSummary,
    { id: "speckit:002-a", title: "A feature", status: "draft", speckit: {} } as api.SpecSummary,
  ]);
  vi.spyOn(api, "roleList").mockResolvedValue([
    { role: { id: "role_1", name: "Tester" } } as api.RoleView,
  ]);
  useWorkspace.setState({
    threads: {},
    boardView: "tasks",
    environment: { project_root: "/link", project_key: "/repo" } as api.ShellEnvironment,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openSheet() {
  render(<BoardSurface />);
  fireEvent.click(screen.getByRole("button", { name: "New task" }));
  return await screen.findByRole("dialog");
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const file = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "File task" }));
  });
};

async function pick(picker: string, option: string) {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${picker}`) }));
  fireEvent.click(await screen.findByRole("option", { name: new RegExp(`^${option}`) }));
}

describe("New task", () => {
  it("files_a_title_and_two_criteria_on_the_project_it_was_opened_on", async () => {
    const create = vi.spyOn(api, "taskCreate").mockResolvedValue(FILED);
    await openSheet();
    type("Title", "Retry the webhook");
    type("Acceptance criteria, one on each line", "It retries\n\n  It stops at three \n");
    await file();

    expect(create).toHaveBeenCalledWith(
      "/repo",
      {
        title: "Retry the webhook",
        specId: undefined,
        roleId: undefined,
      },
      [{ text: "It retries" }, { text: "It stops at three" }],
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Read once on open and once for the card just filed.
    expect(vi.mocked(api.taskList)).toHaveBeenCalledTimes(2);
  });

  it("files_under_the_spec_and_role_chosen_from_the_hosts_own_lists", async () => {
    const create = vi.spyOn(api, "taskCreate").mockResolvedValue(FILED);
    await openSheet();
    type("Title", "A");
    fireEvent.click(screen.getByRole("button", { name: /^Spec/ }));
    expect(
      (await screen.findAllByRole("option")).map((row) => row.querySelector("span")?.textContent),
    ).not.toContain("A feature");
    fireEvent.click(await screen.findByRole("option", { name: /^Payments/ }));
    await pick("Role", "Tester");
    await file();
    expect(create.mock.calls[0]![1]).toMatchObject({ specId: "spec_1", roleId: "role_1" });
  });

  it("the_role_select_draws_each_roles_tile_beside_its_name", async () => {
    vi.mocked(api.roleList).mockResolvedValue([
      { role: { id: "role_1", name: "Tester", glyph: "tester", colour: "#c03" } } as api.RoleView,
      { role: { id: "role_2", name: "Plain", glyph: null, colour: "#000" } } as api.RoleView,
    ]);
    await openSheet();
    fireEvent.click(screen.getByRole("button", { name: /^Role/ }));
    const tester = await screen.findByRole("option", { name: "Tester" });
    expect(tester.querySelector('[data-role="tester"]')).not.toBeNull();
    expect(tester.textContent).toContain("Tester");
    const plain = screen.getByRole("option", { name: "Plain" });
    expect(plain.querySelector("[data-role]")).toBeNull();
  });

  it("a_refused_filing_keeps_the_sheet_and_what_was_typed_and_says_why", async () => {
    vi.spyOn(api, "taskCreate").mockRejectedValue(new Error("A Task needs a title."));
    await openSheet();
    type("Acceptance criteria, one on each line", "Something");
    await file();
    expect(screen.getByRole("alert").textContent).toBe("A Task needs a title.");
    expect((screen.getByLabelText("Acceptance criteria, one on each line") as HTMLTextAreaElement).value).toBe(
      "Something",
    );
  });

  it("a_project_switch_closes_the_sheet", async () => {
    await openSheet();
    type("Title", "Half typed");
    // Asked about and refused, as a `cd` inside the project is.
    act(() => useWorkspace.getState().beginProjectSwitch());
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Half typed");
    act(() =>
      useWorkspace.setState({
        environment: { project_root: "/other", project_key: "/other" } as api.ShellEnvironment,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("is_not_offered_over_the_specs", () => {
    useWorkspace.setState({ boardView: "specs" });
    render(<BoardSurface />);
    expect(screen.queryByRole("button", { name: "New task" })).toBeNull();
  });
});

const FAILED = {
  id: "blk_7",
  command: "cargo test -p store",
  cwd: "/link/crates",
  status: "failed",
  exit_code: 101,
  parsed: {
    tests: { runner: "cargo test", passed: 21, failed: 2, skipped: 1 },
    diagnostics: [
      { severity: "error", message: "assertion failed", path: "src/a.rs", line: 4, column: null, source: null },
      { severity: "error", message: "no file named", path: null, line: null, column: null, source: null },
    ],
  },
} as unknown as api.Block;
const NOTES =
  "From Block blk_7\ncargo test: 21 passed, 2 failed, 1 skipped\nExit code 101\n" +
  "error: assertion failed (src/a.rs:4)\nerror: no file named";

describe("Make a Task from a Block (spec 012 US5)", () => {
  beforeEach(() => {
    useWorkspace.setState({ notices: [], noticeBlocks: {}, newTaskFrom: null });
    vi.spyOn(api, "blockGet").mockResolvedValue(FAILED);
  });

  it("a_failing_test_block_opens_the_sheet_filled_in_and_nothing_launches", async () => {
    const create = vi.spyOn(api, "taskCreate").mockResolvedValue(FILED);
    const launch = vi.spyOn(api, "taskLaunch");
    render(<BoardSurface />);
    await act(() => makeTaskFromBlock("blk_7"));

    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(
      "Fix: cargo test -p store",
    );
    const notes = screen.getByLabelText("Notes from the Block") as HTMLTextAreaElement;
    expect(notes.value).toBe(NOTES);
    expect(screen.getByRole("dialog").textContent).toContain("Ran in /link/crates.");
    expect(create).not.toHaveBeenCalled();
    await file();
    expect(create.mock.calls[0]![1]).toMatchObject({ title: "Fix: cargo test -p store", body: NOTES });
    expect(launch).not.toHaveBeenCalled();
  });

  it("a_sheet_opened_from_the_header_after_that_starts_empty", async () => {
    render(<BoardSurface />);
    await act(() => makeTaskFromBlock("blk_7"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(await screen.findByRole("button", { name: "New task" }));
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("");
    expect(screen.queryByLabelText("Notes from the Block")).toBeNull();
  });

  it("a_block_still_running_and_a_pane_with_none_each_say_so_and_open_nothing", async () => {
    vi.mocked(api.blockGet).mockResolvedValue({ ...FAILED, status: "running" });
    const query = vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
    useWorkspace.setState({
      panes: { p1: { id: "p1", backendId: "backend-1" } } as never,
    });
    await makeTaskFromBlock("blk_7");
    await makeTaskFromPane("p1");
    expect(query.mock.calls[0]![0]).toMatchObject({ pane_id: "backend-1", limit: 1 });
    expect(query.mock.calls[0]![0].statuses).not.toContain("running");
    expect(useWorkspace.getState().notices).toEqual([
      "That Block has not finished, so there is nothing recorded to make a Task from yet.",
      "This pane has no finished Block to make a Task from.",
    ]);
    expect(useWorkspace.getState().newTaskFrom).toBeNull();
  });

  it("a_triggers_notice_offers_it_only_where_the_match_has_a_block", async () => {
    const { replaceNotice } = useWorkspace.getState();
    replaceNotice(null, "matched with no Block", null);
    replaceNotice(null, "matched: error", "blk_7");
    render(<ToastHost />);
    expect(screen.getAllByRole("button", { name: "Dismiss" })).toHaveLength(2);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Make a Task" }));
    });
    expect(api.blockGet).toHaveBeenCalledWith("blk_7");
    expect(useWorkspace.getState().surface).toBe("board");
    // A later line from the same trigger, in no Block, takes the offer away with it.
    act(() => replaceNotice("matched: error", "matched 2 lines", null));
    expect(screen.queryByRole("button", { name: "Make a Task" })).toBeNull();
  });

  it("a_block_that_did_not_fail_is_not_called_a_fix_and_a_long_list_is_counted", () => {
    const found = { severity: "warning", message: "unused", path: null, line: null, column: null, source: null };
    const passed = {
      ...FAILED,
      exit_code: 0,
      parsed: { ...FAILED.parsed, tests: null, diagnostics: Array(14).fill(found) },
    } as api.Block;
    const made = taskFromBlock(passed);
    expect(made.title).toBe("cargo test -p store");
    expect(made.body.split("\n")).toHaveLength(15);
    expect(made.body).toMatch(/2 more in the Block$/);
  });
});
