/**
 * @vitest-environment jsdom
 *
 * The real hook and store, through api.ts to the fake Tauri invoke boundary.
 * Git parsing and writes against real repositories belong to the Rust suite.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { FileDiff, PathAttribution, KeptWorktree } from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { useChanges } from "./useChanges";

const ipc = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: ipc, Channel: class {} }));

const FILE: FileDiff = {
  path: "src/lib.rs", old_path: null, kind: "modified", binary: false,
  added_lines: 1, removed_lines: 1, raw_header: [],
  hunks: [{ old_start: 1, old_lines: 1, new_start: 1, new_lines: 1, section: null, lines: [
    { kind: "removed", content: "old", old_lineno: 1, new_lineno: null },
    { kind: "added", content: "new", old_lineno: null, new_lineno: 1 },
  ] }],
};
const CLAIM: PathAttribution = {
  path: FILE.path,
  author: { thread_id: "thr_c0ffee3f2a", runtime_id: "claude", runtime_name: "Claude Code", ts: "2026-09-01T10:00:00Z" },
  also: [],
};
const TREE: KeptWorktree = { path: "/tmp/review-agent", branch: "tervin/agent", in_use: true, uncommitted: 2 };

let files: FileDiff[];
let attribution: PathAttribution[];
let trees: KeptWorktree[];

beforeEach(() => {
  files = [FILE]; attribution = []; trees = [];
  useWorkspace.setState({ reviewFile: null, diffSideBySide: false, notices: [], dismissedNotices: [], environment: null, tabs: [], panes: {}, activeTabId: null });
  ipc.mockReset();
  ipc.mockImplementation(async (command: string) => {
    if (command === "git_diff") return files;
    if (command === "review_attribution") return attribution;
    if (command === "thread_worktrees") return trees;
    if (command === "git_apply_hunks" || command === "settings_set") return;
    throw new Error(`Unexpected IPC: ${command}`);
  });
});
afterEach(cleanup);

async function loaded() {
  const hook = renderHook(useChanges);
  await waitFor(() => expect(ipc).toHaveBeenCalledWith("thread_worktrees"));
  return hook;
}

describe("what the hook can say about a change", () => {
  it("distinguishes_unread_attribution_from_a_file_nobody_claimed", async () => {
    let answer!: (claims: PathAttribution[]) => void;
    const pending = new Promise<PathAttribution[]>((resolve) => { answer = resolve; });
    const normal = ipc.getMockImplementation()!;
    ipc.mockImplementation((command, args) => command === "review_attribution" ? pending : normal(command, args));
    const { result } = renderHook(useChanges);
    await waitFor(() => expect(result.current.active).not.toBeNull());
    expect(result.current.active!.changedBy).toBeNull();
    expect(result.current.attribution).toBeNull();
    await act(async () => { answer([]); });
    expect(result.current.active!.changedBy).toBe("no agent reported changing it");
    expect(result.current.attribution!.author).toContain("Tervin does not guess an author.");
  });

  it("keeps_a_file_claim_out_of_every_hunk_badge", async () => {
    attribution = [CLAIM];
    const { result } = await loaded();
    expect(result.current.active!.changedBy).toBe("changed by Claude Code");
    expect(result.current.attribution!.limit).toContain("not the lines");
    expect(result.current.hunks[0]!.diff.attribution()).toBeNull();
    act(() => result.current.onView());
    expect(result.current.hunks[0]!.diff.attribution()).toBeNull();
  });

  it.each([
    ["working_tree", "Uncommitted"], ["unstaged", "Unstaged"], ["staged", "Staged"],
  ] as const)("scopeWord_reports_%s_as_%s", async (mode, word) => {
    attribution = [CLAIM];
    const { result } = await loaded();
    await act(async () => result.current.scopes.find((scope) => scope.id === mode)!.onPress());
    expect(result.current.attribution!.author).toBe(`${word}. Authored by Claude Code in thread 3f2a.`);
  });

  it("pairs_unequal_runs_and_keeps_the_no_newline_marker", async () => {
    files = [{ ...FILE, hunks: [{ ...FILE.hunks[0]!, lines: [
      ...FILE.hunks[0]!.lines,
      { kind: "added", content: "second", old_lineno: null, new_lineno: 2 },
      { kind: "no_newline", content: "No newline at end of file", old_lineno: null, new_lineno: null },
    ] }] }];
    const { result } = await loaded();
    act(() => result.current.onView());
    const hunk = result.current.hunks[0]!.diff.hunks[0]!;
    expect(hunk.lines.map((line) => [line.n, line.sign, line.text])).toEqual([
      ["1", "−", "old"], ["", " ", ""], ["", "\\", "No newline at end of file"],
    ]);
    expect(hunk.after!.map((line) => [line.n, line.sign, line.text])).toEqual([
      ["1", "+", "new"], ["2", "+", "second"], ["", "\\", "No newline at end of file"],
    ]);
  });
});

describe("the routes out of an empty Review", () => {
  it("routes_an_empty_project_to_the_checkout_with_changes", async () => {
    files = []; trees = [TREE];
    const { result } = await loaded();
    expect(result.current.empty!.absent).toBe("No uncommitted changes in your project directory.");
    expect(result.current.empty!.children).toContain("1 agent has changes");
    expect(result.current.empty!.route).toMatchObject({ kind: "path", path: "The checkout chooser above" });
    await act(async () => result.current.checkout!.onChange(TREE.path));
    expect(result.current.empty!.absent).toBe("No uncommitted changes in tervin/agent.");
    expect(result.current.empty!.children).toContain("committed to the branch is not shown");
  });

  it("names_the_project_route_when_no_checkout_can_be_chosen", async () => {
    files = [];
    const { result } = await loaded();
    expect(result.current.empty!.route).toMatchObject({ kind: "path", path: "Your project directory" });
    expect(result.current.empty!.children).toContain("Tervin never commits on your behalf.");
  });

  it("routes_a_missing_selection_to_the_list_and_a_binary_to_its_unavailable_path", async () => {
    const { result } = await loaded();
    act(() => useWorkspace.getState().setReviewFile(null));
    expect(result.current.empty).toMatchObject({ absent: "Select a file to see its diff.", route: { kind: "path", path: "The changed-file list" } });
    files = [{ ...FILE, binary: true, hunks: [] }];
    await act(async () => result.current.onRefresh());
    expect(result.current.empty).toMatchObject({ absent: "src/lib.rs is a binary file.", route: { kind: "path", path: FILE.path } });
    expect(result.current.hunks).toEqual([]);
  });
});

describe("the hunk actions on the IPC wire", () => {
  it.each([
    ["working_tree", "stage", false, true],
    ["unstaged", "stage", false, true],
    ["staged", "unstage", true, true],
    ["working_tree", "revert", true, false],
  ] as const)("apply_%s_%s_sends_reverse_%s_and_cached_%s_to_the_chosen_checkout", async (mode, verb, reverse, cached) => {
    trees = [TREE];
    const { result } = await loaded();
    await act(async () => result.current.checkout!.onChange(TREE.path));
    await act(async () => result.current.scopes.find((scope) => scope.id === mode)!.onPress());
    if (verb === "revert") {
      act(() => result.current.hunks[0]!.onRevert());
      expect(ipc.mock.calls.filter(([command]) => command === "git_apply_hunks")).toEqual([]);
      await act(async () => result.current.hunks[0]!.onConfirm());
    } else {
      await act(async () => result.current.hunks[0]!.action.onClick());
    }
    expect(ipc).toHaveBeenCalledWith("git_apply_hunks", { path: FILE.path, mode, hunks: [0], reverse, cached, root: TREE.path });
    expect(ipc).toHaveBeenCalledWith("git_diff", { mode, path: null, root: TREE.path });
  });

  it("canceling_a_revert_writes_nothing", async () => {
    const { result } = await loaded();
    act(() => result.current.hunks[0]!.onRevert());
    expect(result.current.hunks[0]!.confirming).toBe(true);
    act(() => result.current.hunks[0]!.onCancel());
    expect(result.current.hunks[0]!.confirming).toBe(false);
    expect(ipc.mock.calls.some(([command]) => command === "git_apply_hunks")).toBe(false);
  });

  it("a_failed_apply_reports_the_refusal_and_leaves_the_diff_readable", async () => {
    const { result } = await loaded();
    ipc.mockRejectedValueOnce(new Error("patch does not apply"));
    await act(async () => result.current.hunks[0]!.action.onClick());
    expect(useWorkspace.getState().notices.join(" ")).toContain("patch does not apply");
    expect(result.current.hunks[0]!.disabled.disabled).toBe(false);
    expect(result.current.active!.path).toBe(FILE.path);
  });
});

describe("selections and in-flight reads", () => {
  it("fetches_a_requested_file_by_name_before_substituting_another", async () => {
    useWorkspace.setState({ reviewFile: "missing.rs" });
    const normal = ipc.getMockImplementation()!;
    ipc.mockImplementation((command, args) => command === "git_diff" && args.path === "missing.rs"
      ? Promise.resolve([{ ...FILE, path: "missing.rs" }]) : normal(command, args));
    const { result } = await loaded();
    expect(result.current.active!.path).toBe("missing.rs");
    expect(useWorkspace.getState().notices).toEqual([]);
  });

  it("a_late_diff_cannot_replace_the_scope_the_reader_has_chosen", async () => {
    let answer!: (diffs: FileDiff[]) => void;
    const pending = new Promise<FileDiff[]>((resolve) => { answer = resolve; });
    ipc.mockImplementationOnce(() => pending);
    const { result } = renderHook(useChanges);
    await act(async () => result.current.scopes.find((scope) => scope.id === "staged")!.onPress());
    expect(result.current.active!.path).toBe(FILE.path);
    await act(async () => answer([{ ...FILE, path: "stale.rs" }]));
    expect(result.current.files.map((file) => file.path)).toEqual([FILE.path]);
    expect(result.current.scopes.find((scope) => scope.selected)!.id).toBe("staged");
  });

  it("changing_checkout_clears_reviewed_marks_and_selecting_it_again_does_not_stall", async () => {
    trees = [TREE];
    const { result } = await loaded();
    act(() => result.current.active!.onReviewed());
    expect(result.current.files[0]!.reviewed).not.toBeNull();
    await act(async () => result.current.checkout!.onChange(TREE.path));
    expect(result.current.files[0]!.reviewed).toBeNull();
    await act(async () => result.current.checkout!.onChange(TREE.path));
    expect(result.current.refreshDisabled.disabled).toBe(false);
  });
});
