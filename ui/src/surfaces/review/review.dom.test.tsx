/**
 * @vitest-environment jsdom
 *
 * Review as change sets: what one is, what Accept and Reject send, and what they say back.
 *
 * A change set is one tree with uncommitted work, the project directory or a copy of the
 * repo Tervin cut for an agent. Accept stages and Reject discards one hunk, a whole file's
 * unstaged changes, or every file's, each through `git_apply_hunks` with the hunks named by
 * their digests, because an index names a hunk only in the diff it was read from (#156).
 *
 * `git_diff` and `git_apply_hunks` are stubbed at the IPC boundary; the parse and the apply
 * are tested against real repositories in `git-service` and `tervin-app`.
 */

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, within, type RenderResult } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { ToastHost } from "../../shell/ToastHost";
import { ReviewSurface } from "./ReviewSurface";

const WT = "/Users/x/Library/Application Support/tervin/worktrees/thr_c0ffee";

function hunk(start: number, from: string, to: string): api.Hunk {
  return {
    digest: `d${start}`, old_start: start, old_lines: 1, new_start: start, new_lines: 1, section: null,
    lines: [
      { kind: "removed", content: from, old_lineno: start, new_lineno: null },
      { kind: "added", content: to, old_lineno: null, new_lineno: start },
    ],
  };
}

function file(path: string, over: Partial<api.FileDiff> = {}): api.FileDiff {
  return {
    path, old_path: null, kind: "modified", binary: false,
    hunks: [hunk(14, "const intent = 1;", "const session = 1;"), hunk(20, "return intent;", "return session;")],
    added_lines: 2, removed_lines: 2, raw_header: [`diff --git a/${path} b/${path}`], ...over,
  };
}

interface Tree { whole: api.FileDiff[]; pending: api.FileDiff[] }

/** What git answers, per tree: `""` is the project, a path is a worktree. */
let repo: Record<string, Tree>;

function stubGit() {
  return vi.spyOn(api, "gitDiff").mockImplementation(async (mode, path, root) => {
    const tree = repo[root ?? ""] ?? { whole: [], pending: [] };
    const list = mode === "unstaged" ? tree.pending : tree.whole;
    return path ? list.filter((d) => d.path === path) : list;
  });
}

function kept(over: Partial<api.KeptWorktree> = {}): api.KeptWorktree {
  return { path: WT, branch: "tervin/c0ffee11", in_use: true, uncommitted: 2, ...over };
}

let apply: MockInstance<typeof api.gitApplyHunks>;

beforeEach(() => {
  repo = { "": { whole: [file("src/a.ts"), file("src/b.ts")], pending: [file("src/a.ts"), file("src/b.ts")] } };
  stubGit();
  apply = vi.spyOn(api, "gitApplyHunks").mockResolvedValue(undefined);
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
  vi.spyOn(api, "circuitBreakerSession").mockResolvedValue({ kind: "none" });
  vi.spyOn(api, "circuitBreakerPhases").mockResolvedValue([]);
  vi.spyOn(api, "gateList").mockResolvedValue([]);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  useWorkspace.setState({ reviewFile: null, notices: [], dismissedNotices: [], threads: {} });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function review(): Promise<RenderResult> {
  const view = render(<ReviewSurface />);
  await waitFor(() => expect(view.queryByTestId("review-file")).toBeTruthy());
  return view;
}

function sets(view: RenderResult): string[] {
  return within(view.getByTestId("review-sets")).getAllByRole("button").map((b) => b.textContent ?? "");
}

function applied() {
  return apply.mock.calls.map((call) => call.slice(0, 5));
}

describe("what a change set is", () => {
  it("each_tree_with_changes_is_one_change_set", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([
      kept(),
      kept({ path: "/tmp/wt/thr_clean", branch: "tervin/clean", uncommitted: 0 }),
    ]);
    repo[WT] = { whole: [file("src/c.ts")], pending: [file("src/c.ts")] };

    const view = await review();
    await waitFor(() => expect(sets(view)).toHaveLength(2));

    // The project and the one copy with work in it; the clean copy is not a change set.
    expect(sets(view)[0]).toBe("Your project directory2 files · +4 −4");
    expect(sets(view)[1]).toBe("tervin/c0ffee111 file · +2 −2");
    expect(view.getByText("2 change sets")).toBeTruthy();
    // Every tree was read twice: everything uncommitted, and what the index does not hold.
    expect(api.gitDiff).toHaveBeenCalledWith("working_tree", undefined, WT);
    expect(api.gitDiff).toHaveBeenCalledWith("unstaged", undefined, WT);
    expect(api.gitDiff).not.toHaveBeenCalledWith("working_tree", undefined, "/tmp/wt/thr_clean");
  });

  it("a_change_set_is_named_by_its_task_or_its_thread", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([kept(), kept({ path: "/tmp/wt/thr_task", branch: "task/rename" })]);
    repo[WT] = { whole: [file("src/c.ts")], pending: [file("src/c.ts")] };
    repo["/tmp/wt/thr_task"] = { whole: [file("src/d.ts")], pending: [file("src/d.ts")] };
    useWorkspace.setState({
      threads: {
        thr_c0ffee: {
          id: "thr_c0ffee", profileId: "p1", runtimeId: "claude-code", title: "Tidy README install steps",
          placement: { kind: "isolated", worktree: { path: WT, cwd: WT, repo: "/repo", branch: "tervin/c0ffee11" } },
        },
      } as never,
    });
    vi.spyOn(api, "gateList").mockResolvedValue([{
      task: { id: "task_a", worktree: "/tmp/wt/thr_task", title: "Rename PaymentIntent to PaymentSession", thread_id: null, key: "T-1", branch: "task/rename" },
      thread_live: false, merge_target: "main", gate: null,
    } as never]);

    const view = await review();
    await waitFor(() => expect(sets(view)).toHaveLength(3));

    expect(sets(view)[1]).toBe("Tidy README install stepsclaude-code · 1 file · +2 −2");
    expect(sets(view)[2]).toContain("Rename PaymentIntent to PaymentSession");
  });

  it("says_the_agents_own_copy_only_when_that_is_what_is_being_read", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([kept()]);
    repo[WT] = { whole: [file("src/c.ts")], pending: [file("src/c.ts")] };

    const view = await review();
    expect(view.getByTestId("review-line").textContent).toBe(
      "All in your project directory, not in a copy of the repo an agent is editing.",
    );
    await waitFor(() => expect(sets(view)).toHaveLength(2));
    fireEvent.click(within(view.getByTestId("review-sets")).getAllByRole("button")[1]!);

    await waitFor(() =>
      expect(view.getByTestId("review-line").textContent).toBe("All inside the agent's own copy of the repo."),
    );
    // And the attribution question goes to the tree the diff came from.
    await waitFor(() => expect(api.reviewAttribution).toHaveBeenLastCalledWith(WT));
  });
});

describe("accepting and rejecting", () => {
  it("accept_file_applies_every_hunk_of_that_file_and_no_other", async () => {
    const view = await review();

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Accept file" }));
    });

    // Forward and into the index, every hunk, the open file only, in the tree it came from.
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith("src/a.ts", "unstaged", ["d14", "d20"], false, true, undefined);
  });

  it("reject_file_reverts_them_after_asking_and_says_nothing_brings_them_back", async () => {
    const view = await review();

    fireEvent.click(view.getByRole("button", { name: "Reject file" }));
    // The first press arms; nothing is discarded until the second.
    expect(apply).not.toHaveBeenCalled();
    expect(view.getByText(/Discard the changes to src\/a.ts/).textContent).toContain("Tervin cannot bring them back.");

    fireEvent.click(view.getByRole("button", { name: "Cancel" }));
    expect(view.queryByText(/Discard the changes/)).toBeNull();
    expect(apply).not.toHaveBeenCalled();

    fireEvent.click(view.getByRole("button", { name: "Reject file" }));
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Discard" }));
    });
    // Reversed, in the working tree and not the index.
    expect(apply).toHaveBeenCalledWith("src/a.ts", "unstaged", ["d14", "d20"], true, false, undefined);
  });

  it("accept_all_names_the_count_it_will_act_on", async () => {
    repo[""]!.whole.push(file("src/new.ts", { kind: "untracked" }));
    repo[""]!.pending.push(file("src/new.ts", { kind: "untracked" }));
    const view = await review();

    // Three files are listed and two can be staged: the label counts the two.
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Accept all 2 files" }));
    });
    expect(applied()).toEqual([
      ["src/a.ts", "unstaged", ["d14", "d20"], false, true],
      ["src/b.ts", "unstaged", ["d14", "d20"], false, true],
    ]);
    await waitFor(() => expect(view.getByTestId("review-report").textContent).toBe("2 of 2 files applied."));
  });

  it("reject_all_asks_first", async () => {
    const view = await review();

    fireEvent.click(view.getByRole("button", { name: "Reject all" }));
    expect(apply).not.toHaveBeenCalled();
    expect(view.getByText(/Discard the changes that are not accepted in 2 files/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Discard" }));
    });
    expect(applied().map((call) => [call[0], call[3], call[4]])).toEqual([
      ["src/a.ts", true, false],
      ["src/b.ts", true, false],
    ]);
  });

  it("a_file_that_failed_to_apply_is_named_and_the_rest_are_counted", async () => {
    apply.mockImplementation(async (path) => {
      if (path === "src/a.ts") throw new Error("patch does not apply");
    });
    const view = await review();

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Accept all 2 files" }));
    });

    // Every file was tried; the one that failed did not stop the next.
    expect(apply).toHaveBeenCalledTimes(2);
    const report = view.getByTestId("review-report").textContent ?? "";
    expect(report).toContain("1 of 2 files applied.");
    expect(report).toContain("src/a.ts was not applied: patch does not apply");
  });

  it("a_refused_revert_says_the_diff_changed_and_redraws_it", async () => {
    // The host compares each digest with a fresh read; this stands in for it.
    apply.mockImplementation(async (path, _mode, digests) => {
      const now = repo[""]!.pending.find((d) => d.path === path)!.hunks.map((h) => h.digest);
      if (digests.some((d) => !now.includes(d))) throw { code: "diff_changed", message: "changed" };
    });
    const view = await review();
    fireEvent.click(view.getByRole("button", { name: "Reject hunk @@ -14 +14 @@" }));
    // An agent writes to the file while the person reads the question.
    repo[""]!.pending[0] = file("src/a.ts", { hunks: [{ ...hunk(14, "const intent = 1;", "const other = 2;"), digest: "d14-later" }] });
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Discard" }));
    });

    expect(applied()).toEqual([["src/a.ts", "unstaged", ["d14"], true, false]]);
    expect(view.getByTestId("review-report").textContent).toContain("src/a.ts was not applied: it changed after Review read it.");
    // Read again, so what is drawn is what the agent left.
    await waitFor(() => expect(view.getByTestId("diff").textContent).toContain("const other = 2;"));
  });

  it("a_file_git_does_not_track_offers_no_accept_or_reject_and_says_why", async () => {
    repo = { "": { whole: [file("src/new.ts", { kind: "untracked" })], pending: [file("src/new.ts", { kind: "untracked" })] } };
    const view = await review();

    expect(view.queryByRole("button", { name: "Accept file" })).toBeNull();
    expect(view.queryByRole("button", { name: "Reject file" })).toBeNull();
    expect(view.queryByRole("button", { name: /Accept all/ })).toBeNull();
    expect(view.getByTestId("review-file").textContent).toContain("git does not track this file yet");
  });

  it("accept_hunk_stages_that_hunk_alone_and_the_diff_redraws", async () => {
    apply.mockImplementation(async () => {
      // Staged: the hunk leaves what the index does not hold yet.
      repo[""]!.pending[0] = file("src/a.ts", { hunks: [hunk(14, "const intent = 1;", "const session = 1;")] });
    });
    const view = await review();

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Accept hunk @@ -20 +20 @@" }));
    });

    expect(applied()).toEqual([["src/a.ts", "unstaged", ["d20"], false, true]]);
    await waitFor(() => expect(view.queryByRole("button", { name: "Accept hunk @@ -20 +20 @@" })).toBeNull());
    expect(view.getByRole("button", { name: "Accept hunk @@ -14 +14 @@" })).toBeTruthy();
  });

  it("reject_hunk_asks_then_reverts_that_hunk_alone", async () => {
    const view = await review();

    fireEvent.click(view.getByRole("button", { name: "Reject hunk @@ -14 +14 @@" }));
    expect(apply).not.toHaveBeenCalled();
    expect(view.getByText(/Discard this hunk of src\/a.ts\?/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Discard" }));
    });
    expect(applied()).toEqual([["src/a.ts", "unstaged", ["d14"], true, false]]);
  });

  it("a_hunks_answers_are_buttons_the_keyboard_reaches", async () => {
    const view = await review();
    for (const name of ["Accept hunk @@ -14 +14 @@", "Reject hunk @@ -14 +14 @@"]) {
      const button = view.getByRole("button", { name });
      // A native button: Tab stops on it, and Enter or Space presses it.
      expect(button.tagName).toBe("BUTTON");
      expect(button.tabIndex).toBe(0);
      button.focus();
      expect(document.activeElement).toBe(button);
    }
  });

  it("a_renamed_file_offers_its_answers_for_the_whole_file_only", async () => {
    repo[""]!.pending[0] = file("src/a.ts", { kind: "renamed", old_path: "src/old.ts" });
    const view = await review();
    expect(view.getByRole("button", { name: "Accept file" })).toBeTruthy();
    expect(view.queryByRole("button", { name: /hunk/ })).toBeNull();
  });

  it("an_accepted_file_offers_no_hunk_answers", async () => {
    repo[""]!.pending = [file("src/b.ts")];
    const view = await review();
    expect(view.getByTestId("review-file").textContent).toContain("Every change to this file is staged.");
    expect(view.queryByRole("button", { name: /hunk/ })).toBeNull();
  });
});

describe("what a file says about itself", () => {
  it("a_file_says_accepted_or_not_reviewed_in_words", async () => {
    // b.ts is wholly staged: in the uncommitted diff and absent from the unstaged one.
    repo[""]!.pending = [file("src/a.ts")];
    const view = await review();
    const row = within(view.getByTestId("review-others")).getByRole("button");

    expect(row.textContent).toContain("src/b.ts");
    expect(row.textContent).toContain("Accepted");

    fireEvent.click(row);
    await waitFor(() => expect(view.getByTestId("review-file").textContent).toContain("src/b.ts"));
    expect(view.getByTestId("review-file").textContent).toContain("Every change to this file is staged.");
    // An accepted file offers neither answer again.
    expect(view.queryByRole("button", { name: "Accept file" })).toBeNull();
    const other = within(view.getByTestId("review-others")).getByRole("button");
    expect(other.textContent).toContain("Not reviewed");
  });

  it("a_conflicted_file_is_not_called_accepted_and_still_shows_what_it_holds", async () => {
    repo[""]!.pending = [file("src/a.ts", { kind: "unmerged", hunks: [] })];
    const view = await review();
    const open = view.getByTestId("review-file");
    expect(open.textContent).toContain("Settle it under Conflicts");
    expect(open.textContent).toContain("const session = 1;");
    expect(open.textContent).not.toContain("Accepted");
    expect(view.queryByRole("button", { name: "Accept file" })).toBeNull();
  });

  it("the_open_file_says_its_place_and_its_counts", async () => {
    const view = await review();
    const head = view.getByTestId("review-file").textContent ?? "";

    expect(head).toContain("src/a.ts");
    expect(head).toContain("+2 −2");
    expect(head).toContain("File 1 of 2");
  });
});

describe("test results", () => {
  function agentTree() {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([kept()]);
    repo = { "": { whole: [], pending: [] }, [WT]: { whole: [file("src/c.ts")], pending: [file("src/c.ts")] } };
    useWorkspace.setState({
      threads: {
        thr_c0ffee: {
          id: "thr_c0ffee", profileId: "p1", runtimeId: "claude-code", title: "Rename", events: [],
          placement: { kind: "isolated", worktree: { path: WT, cwd: WT, repo: "/repo", branch: "tervin/c0ffee11" } },
        },
      } as never,
    });
  }

  it("a_change_set_shows_the_last_test_result_its_agent_recorded", async () => {
    agentTree();
    vi.spyOn(api, "blocksQuery").mockResolvedValue([
      { id: "b2", command: "ls", tests: null } as never,
      { id: "b1", command: "pnpm test", tests: { runner: "vitest", passed: 23, failed: 1, skipped: 0 } } as never,
    ]);

    const view = await review();
    await waitFor(() => expect(view.queryByTestId("review-tests")).toBeTruthy());

    expect(api.blocksQuery).toHaveBeenCalledWith(expect.objectContaining({ thread_id: "thr_c0ffee" }));
    expect(view.getByTestId("review-tests").textContent).toContain("Tests: 23 passed, 1 failed");
    expect(view.getByTestId("review-tests").textContent).toContain("pnpm test");
  });

  it("show_failed_test_opens_that_block_in_history", async () => {
    agentTree();
    vi.spyOn(api, "blocksQuery").mockResolvedValue([
      { id: "b1", command: "pnpm test", tests: { runner: "vitest", passed: 23, failed: 1, skipped: 0 } } as never,
    ]);
    const view = await review();
    await waitFor(() => expect(view.queryByTestId("review-tests")).toBeTruthy());

    fireEvent.click(within(view.getByTestId("review-tests")).getByRole("button", { name: "Show failed test" }));
    const s = useWorkspace.getState();
    expect(s.surface).toBe("history");
    expect(s.historyView).toBe("commands");
    expect(s.historyBlockId).toBe("b1");
    // History searches for the command, so the Block is in the list it selects it in.
    expect(s.historyQuery).toBe("pnpm test");
  });

  it("a_passing_run_offers_no_failed_test", async () => {
    agentTree();
    vi.spyOn(api, "blocksQuery").mockResolvedValue([
      { id: "b1", command: "pnpm test", tests: { runner: "vitest", passed: 24, failed: 0, skipped: 0 } } as never,
    ]);
    const view = await review();
    await waitFor(() => expect(view.queryByTestId("review-tests")).toBeTruthy());
    expect(within(view.getByTestId("review-tests")).queryByRole("button")).toBeNull();
  });

  it("no_recorded_result_draws_no_line_and_no_number", async () => {
    agentTree();
    const view = await review();
    await waitFor(() => expect(api.blocksQuery).toHaveBeenCalled());

    expect(view.queryByTestId("review-tests")).toBeNull();
    expect(view.container.textContent).not.toMatch(/\d+ passed/);
    expect(view.container.querySelector("[role='progressbar'], progress")).toBeNull();
  });
});

describe("the verdict", () => {
  it("a_verdict_request_raises_the_review_toast", async () => {
    const task = {
      id: "task_toast", project_root: "/repo", spec_id: null, key: "TERV-1", title: "Check the change",
      body: "", status: "in_review", role_id: null, execution_mode: "single_agent", isolation: "worktree",
      branch: null, worktree: null, port: null, thread_id: null, archived_at: null,
      created_at: "2026-09-01T09:00:00Z", updated_at: "2026-09-01T10:00:00Z",
    } satisfies api.Task;
    const row: api.GateReview = {
      task, thread_live: false, merge_target: "main", role_name: null, role_colour: null,
      runtime_name: null, runtime_source: null, tests: null, tests_command: null,
      gate: {
        id: "gate_toast", kind: "pr", task_id: task.id, spec_id: null, thread_id: null,
        summary: "Review TERV-1: Check the change", deadline_kind: "nothing_waiting",
        requested_at: task.updated_at, answered_at: null, answer: null,
      },
    };
    vi.spyOn(api, "gateList").mockResolvedValue([{ ...row, gate: null }]);
    useWorkspace.setState({ surface: "board", toasts: [] });
    const host = render(<ToastHost />).getByTestId("toast-host");
    const view = await review();
    await view.findByRole("button", { name: "Task awaiting verdict" });
    expect(within(host).queryByRole("button", { name: "Review" })).toBeNull();

    vi.mocked(api.gateList).mockResolvedValue([row]);
    fireEvent.click(view.getByRole("button", { name: "Refresh" }));
    const message = await within(host).findByText("Verdict requested on Check the change");
    expect(message.closest('[data-slot="toast"]')?.getAttribute("data-tone")).toBe("warn");
    fireEvent.click(within(host).getByRole("button", { name: "Review" }));
    expect(useWorkspace.getState().surface).toBe("review");
  });

  it("a_verdict_already_waiting_when_review_first_reads_raises_no_toast", async () => {
    const task = {
      id: "task_old", project_root: "/repo", spec_id: null, key: "TERV-2", title: "Old request",
      body: "", status: "in_review", role_id: null, execution_mode: "single_agent", isolation: "worktree",
      branch: null, worktree: null, port: null, thread_id: null, archived_at: null,
      created_at: "2026-09-01T09:00:00Z", updated_at: "2026-09-01T10:00:00Z",
    } satisfies api.Task;
    const gateList = vi.spyOn(api, "gateList").mockResolvedValue([{
      task, thread_live: false, merge_target: "main", role_name: null, role_colour: null,
      runtime_name: null, runtime_source: null, tests: null, tests_command: null,
      gate: {
        id: "gate_old", kind: "pr", task_id: task.id, spec_id: null, thread_id: null,
        summary: "Review TERV-2: Old request", deadline_kind: "nothing_waiting",
        requested_at: task.updated_at, answered_at: null, answer: null,
      },
    }]);
    useWorkspace.setState({ toasts: [] });
    const host = render(<ToastHost />).getByTestId("toast-host");
    const view = await review();
    await view.findByRole("button", { name: "Task awaiting verdict" });
    fireEvent.click(view.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(gateList).toHaveBeenCalledTimes(2));
    expect(within(host).queryByText("Verdict requested on Old request")).toBeNull();
  });

  it("the_verdict_bar_still_has_three_endings", async () => {
    vi.spyOn(api, "gateList").mockResolvedValue([{
      task: { id: "task_a", key: "task_a", title: "Review task_a", worktree: null, branch: null, thread_id: null },
      thread_live: false, merge_target: "main", gate: null,
    } as never]);
    const view = await review();

    fireEvent.click(await view.findByRole("button", { name: "Task awaiting verdict" }));
    fireEvent.click(await view.findByRole("option", { name: "task_a: Review task_a" }));

    for (const name of ["Approve and merge", "Send back", "Reject"]) {
      expect(view.getByRole("button", { name })).toBeTruthy();
    }
  });
});
