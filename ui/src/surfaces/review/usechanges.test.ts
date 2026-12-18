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
  hunks: [{ digest: "d19", old_start: 1, old_lines: 1, new_start: 1, new_lines: 1, section: null, lines: [
    { kind: "removed", content: "old", old_lineno: 1, new_lineno: null },
    { kind: "added", content: "new", old_lineno: null, new_lineno: 1 },
  ] }],
};
const CLAIM: PathAttribution = {
  path: FILE.path,
  author: { thread_id: "thr_c0ffee3f2a", runtime_id: "claude", runtime_name: "Claude Code", ts: "2026-09-01T10:00:00Z", task_key: null, role_name: null, role_colour: null },
  also: [],
};
const TREE: KeptWorktree = { path: "/tmp/review-agent", branch: "tervin/agent", in_use: true, uncommitted: 2 };

let files: FileDiff[];
let attribution: PathAttribution[];
let trees: KeptWorktree[];

beforeEach(() => {
  files = [FILE]; attribution = []; trees = [];
  useWorkspace.setState({ reviewFile: null, threads: {}, notices: [], dismissedNotices: [], environment: null, tabs: [], panes: {}, activeTabId: null });
  ipc.mockReset();
  ipc.mockImplementation(async (command: string) => {
    if (command === "git_diff") return files;
    if (command === "review_attribution") return attribution;
    if (command === "thread_worktrees") return trees;
    if (command === "gate_list") return [];
    if (command === "git_apply_hunks" || command === "settings_set") return;
    throw new Error(`Unexpected IPC: ${command}`);
  });
});
afterEach(cleanup);

async function loaded() {
  const hook = renderHook(useChanges);
  // Settled, not only started: the worktree list is drawn when the whole read lands.
  await waitFor(() => expect(hook.result.current.refreshLabel).toBe("Refresh"));
  return hook;
}

describe("what the hook can say about a change", () => {
  it("distinguishes_unread_attribution_from_a_file_nobody_claimed", async () => {
    let answer!: (claims: PathAttribution[]) => void;
    const pending = new Promise<PathAttribution[]>((resolve) => { answer = resolve; });
    const normal = ipc.getMockImplementation()!;
    ipc.mockImplementation((command, args) => command === "review_attribution" ? pending : normal(command, args));
    const { result } = renderHook(useChanges);
    await waitFor(() => expect(result.current.detail?.file).toBeTruthy());
    expect(result.current.detail!.file!.changedBy).toBeNull();
    expect(result.current.detail!.file!.attribution).toBeNull();
    await act(async () => { answer([]); });
    expect(result.current.detail!.file!.changedBy).toBe("no agent reported changing it");
    expect(result.current.detail!.file!.attribution!.author).toContain("Tervin does not guess an author.");
  });

  it("says_an_attribution_is_about_the_file_and_not_its_lines", async () => {
    attribution = [CLAIM];
    const { result } = await loaded();
    await waitFor(() => expect(result.current.detail!.file!.changedBy).toBe("changed by Claude Code"));
    expect(result.current.detail!.file!.attribution!.author).toBe("Uncommitted. Authored by Claude Code in thread 3f2a.");
    expect(result.current.detail!.file!.attribution!.limit).toContain("not the lines");
  });

  it("a_binary_file_says_so_and_draws_no_diff", async () => {
    files = [{ ...FILE, binary: true, hunks: [] }];
    const { result } = await loaded();
    await waitFor(() => expect(result.current.detail?.file).toBeTruthy());
    expect(result.current.detail!.file!.binary).toBe("src/lib.rs is a binary file. Tervin shows that it changed, not how.");
    expect(result.current.detail!.file!.onAccept).toBeNull();
    expect(result.current.detail!.file!.cannot).toContain("binary");
  });

  it("a_file_drawn_as_binary_offers_no_reject_of_text_hunks_it_never_drew", async () => {
    // #589 case 6: the whole change is binary and the unstaged part is text.
    const normal = ipc.getMockImplementation()!;
    ipc.mockImplementation((command, args) =>
      command === "git_diff" && (args as { mode: string }).mode === "working_tree"
        ? Promise.resolve([{ ...FILE, binary: true, hunks: [] }])
        : normal(command, args));
    const { result } = await loaded();
    await waitFor(() => expect(result.current.detail?.file).toBeTruthy());
    expect(result.current.detail!.file!.onReject).toBeNull();
    expect(result.current.detail!.file!.onAccept).toBeNull();
    expect(result.current.detail!.file!.hunk).toBeNull();
    expect(result.current.detail!.rejectAll).toBeNull();
    expect(result.current.detail!.file!.cannot).toContain("binary");
  });
});

describe("the route out of an empty Review", () => {
  it("names_the_project_route_when_nothing_anywhere_has_changed", async () => {
    files = [];
    const { result } = await loaded();
    await waitFor(() => expect(result.current.empty?.absent).toBe("No uncommitted changes in your project directory."));
    expect(result.current.empty!.route).toMatchObject({ kind: "path", path: "Your project directory" });
    expect(result.current.empty!.children).toContain("Tervin never commits on your behalf.");
  });
});

describe("accept and reject on the IPC wire", () => {
  it.each([
    ["accept", false, true],
    ["reject", true, false],
  ] as const)("%s_sends_reverse_%s_and_cached_%s_with_every_hunk_to_the_chosen_checkout", async (verb, reverse, cached) => {
    trees = [TREE];
    const { result } = await loaded();
    await waitFor(() => expect(result.current.sets).toHaveLength(2));
    act(() => result.current.sets[1]!.onSelect());
    if (verb === "reject") {
      act(() => result.current.detail!.file!.onReject!());
      expect(ipc.mock.calls.filter(([command]) => command === "git_apply_hunks")).toEqual([]);
      await act(async () => result.current.detail!.file!.confirm!.onConfirm());
    } else {
      await act(async () => result.current.detail!.file!.onAccept!());
    }
    // Each hunk by its digest: the host reads the file again and refuses one that changed.
    expect(ipc).toHaveBeenCalledWith("git_apply_hunks", { path: FILE.path, mode: "unstaged", hunks: ["d19"], reverse, cached, root: TREE.path });
  });

  it("a_hunk_the_host_finds_changed_is_reported_as_changed_since_review_read_it", async () => {
    const { result } = await loaded();
    await waitFor(() => expect(result.current.detail?.file?.hunk).toBeTruthy());
    const normal = ipc.getMockImplementation()!;
    ipc.mockImplementation((command, args) => command === "git_apply_hunks"
      ? Promise.reject({ code: "diff_changed", message: "The file changed after Review read it, so nothing was applied." })
      : normal(command, args));
    await act(async () => result.current.detail!.file!.hunk!(FILE.hunks[0]!).onAccept());
    expect(result.current.report!.failures).toEqual([
      "src/lib.rs was not applied: it changed after Review read it. Look at it again before accepting or rejecting it.",
    ]);
  });

  it("canceling_a_reject_writes_nothing", async () => {
    const { result } = await loaded();
    await waitFor(() => expect(result.current.detail?.file).toBeTruthy());
    act(() => result.current.detail!.file!.onReject!());
    expect(result.current.detail!.file!.confirm).not.toBeNull();
    act(() => result.current.detail!.file!.confirm!.onCancel());
    expect(result.current.detail!.file!.confirm).toBeNull();
    expect(ipc.mock.calls.some(([command]) => command === "git_apply_hunks")).toBe(false);
  });

  it("a_failed_apply_reports_the_refusal_and_leaves_the_diff_readable", async () => {
    const { result } = await loaded();
    await waitFor(() => expect(result.current.detail?.file).toBeTruthy());
    const normal = ipc.getMockImplementation()!;
    ipc.mockImplementation((command, args) => command === "git_apply_hunks"
      ? Promise.reject(new Error("patch does not apply")) : normal(command, args));
    await act(async () => result.current.detail!.file!.onAccept!());
    expect(result.current.report!.failures).toEqual(["src/lib.rs was not applied: patch does not apply"]);
    expect(result.current.busy).toBe(false);
    expect(result.current.detail!.file!.path).toBe(FILE.path);
  });
});

describe("selections and in-flight reads", () => {
  it("fetches_a_requested_file_by_name_before_substituting_another", async () => {
    useWorkspace.setState({ reviewFile: "missing.rs" });
    const normal = ipc.getMockImplementation()!;
    ipc.mockImplementation((command, args) => command === "git_diff" && args.path === "missing.rs"
      ? Promise.resolve([{ ...FILE, path: "missing.rs" }]) : normal(command, args));
    const { result } = await loaded();
    await waitFor(() => expect(result.current.detail?.file?.path).toBe("missing.rs"));
    expect(useWorkspace.getState().notices).toEqual([]);
  });

  it("a_late_read_cannot_replace_a_newer_one", async () => {
    let answer!: (diffs: FileDiff[]) => void;
    const pending = new Promise<FileDiff[]>((resolve) => { answer = resolve; });
    const normal = ipc.getMockImplementation()!;
    let first = true;
    ipc.mockImplementation((command, args) => {
      if (command === "git_diff" && first) { first = false; return pending; }
      return normal(command, args);
    });
    const { result } = renderHook(useChanges);
    // The first read is in flight, then a refresh starts a second one, which answers first.
    await waitFor(() => expect(first).toBe(false));
    await act(async () => result.current.onRefresh());
    await waitFor(() => expect(result.current.detail?.file?.path).toBe(FILE.path));
    await act(async () => answer([{ ...FILE, path: "stale.rs" }]));
    expect(result.current.detail!.others.map((file) => file.path)).toEqual([]);
    expect(result.current.detail!.file!.path).toBe(FILE.path);
  });

  it("lists_six_leftover_checkouts_and_says_how_many_more_there_are_rather_than_stopping", async () => {
    // The cap is what stops a project with thirty stale worktrees filling the surface with
    // a band, and the sentence after it is what stops the cap being a lie: a list that
    // silently showed six of thirty would say the repository is tidier than it is. Both
    // halves are asserted at the boundary, because a cap with no remainder line and a cap
    // that miscounts the remainder look identical from any single-value test.
    trees = Array.from({ length: 9 }, (_, i) => ({
      path: `/tmp/stale-${i}`,
      branch: `tervin/stale-${i}`,
      in_use: false,
      uncommitted: 0,
    }));
    const { result } = await loaded();
    expect(result.current.leftovers!.rows).toHaveLength(6);
    expect(result.current.leftovers!.rest).toBe(
      "3 more; git worktree list prints all of them.",
    );
    expect(result.current.leftovers!.text).toContain("9 copies of the repo");
  });

  it("draws_no_remainder_line_where_the_list_is_the_whole_of_it", async () => {
    // The other side of the same boundary. `rest` is a claim that something is missing, so
    // it has to be absent when nothing is: a "0 more" under a complete list is a sentence
    // that sends a reader to `git worktree list` for nothing.
    trees = Array.from({ length: 6 }, (_, i) => ({
      path: `/tmp/stale-${i}`,
      branch: `tervin/stale-${i}`,
      in_use: false,
      uncommitted: null,
    }));
    const { result } = await loaded();
    expect(result.current.leftovers!.rows).toHaveLength(6);
    expect(result.current.leftovers!.rest).toBeNull();
  });

  it("says_the_focused_pane_is_outside_the_project_only_when_it_actually_is", async () => {
    // The sentence exists because Review shows the *project* and the pane a reader is
    // looking at may be somewhere else entirely, which makes an empty diff read as "nothing
    // changed" when it means "nothing changed here". Three cases and they are the three
    // this expression gets wrong if any term is dropped: a pane inside the project is not
    // elsewhere, a pane whose path merely begins with the project's name is, and a pane in
    // a subdirectory is not.
    const withPane = (cwd: string | null) =>
      useWorkspace.setState({
        environment: { project_root: "/Users/dev/tervin" } as never,
        tabs: cwd === null ? [] : ([{ id: "t", activePaneId: "p" }] as never),
        activeTabId: cwd === null ? null : "t",
        panes: cwd === null ? {} : ({ p: { cwd } } as never),
      });

    withPane("/Users/dev/tervin");
    expect((await loaded()).result.current.paneElsewhere).toBeNull();
    cleanup();

    withPane("/Users/dev/tervin/crates/rules-engine");
    expect((await loaded()).result.current.paneElsewhere).toBeNull();
    cleanup();

    // Not a prefix match on the string: `/Users/dev/tervin-2c` starts with the project's
    // path and is a different directory, which is why the separator is in the test above
    // and in the expression.
    withPane("/Users/dev/tervin-2c");
    const away = (await loaded()).result.current.paneElsewhere;
    expect(away).toContain("/Users/dev/tervin-2c");
    expect(away).toContain("Showing /Users/dev/tervin, the open project");
    cleanup();

    // And nothing at all where there is no pane to be elsewhere from: a sentence about the
    // focused pane on a workspace with none would be a claim about something absent.
    withPane(null);
    expect((await loaded()).result.current.paneElsewhere).toBeNull();
  });
});
