/**
 * @vitest-environment jsdom
 *
 * The git views inside Review: Commit graph, Blame, Stashes and Rebase (spec 013), and
 * Checkpoints (spec 017).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { mountApp } from "../../app.harness";
import { RunsSurface } from "../runs/RunsSurface";
import { ReviewSurface } from "./ReviewSurface";

const HERE: api.Checkout = {
  root: null, thread_id: null, task_id: null, task_key: null, role_name: null, runtime_name: null, live: false,
};
const THERE: api.Checkout = {
  root: "/wt/2", thread_id: "thr_2", task_id: "task_2", task_key: "TERV-2", role_name: "Builder", runtime_name: "Codex", live: true,
};

function commit(sha: string, parents: string[], subject: string): api.GraphCommit {
  return { sha, parents, subject, author: "Sam", date: "2026-12-10T10:00:00Z", runtime_id: null };
}

const RECORD: api.CommitRecord = { task_key: "TERV-1", role_name: "Builder", runtime_id: "codex", run_id: "run_7" };

beforeEach(() => {
  // The first-run page, as closed on an earlier launch: this file mounts App without the harness setup that sets it.
  localStorage.setItem("tervin.welcomed", "1");
  vi.spyOn(api, "gitCheckouts").mockResolvedValue([HERE, THERE]);
  vi.spyOn(api, "gitGraph").mockResolvedValue({
    capped: false,
    tips: [{ sha: "bbbbbbbbbb", checkout: HERE }, { sha: "cccccccccc", checkout: THERE }],
    rows: [
      { ...commit("cccccccccc", ["aaaaaaaaaa"], "agent work"), record: null },
      { ...commit("bbbbbbbbbb", ["aaaaaaaaaa"], "TERV-1: squashed"), record: RECORD },
      { ...commit("aaaaaaaaaa", [], "base"), record: null },
    ],
  });
  vi.spyOn(api, "gitBlame").mockResolvedValue({
    binary: false,
    capped: false,
    rows: [
      { commit: commit("bbbbbbbbbb", [], "TERV-1: squashed"), record: RECORD, start: 1, lines: ["one", "two"] },
      { commit: commit("aaaaaaaaaa", [], "base"), record: null, start: 3, lines: ["three"] },
    ],
  });
  useWorkspace.setState({ surface: "review", reviewView: "changes", reviewAt: { root: null, path: null }, reviewFile: null, wantedRun: null });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Commit graph", () => {
  it("the_graph_view_opens_from_the_palette_and_labels_each_lane", async () => {
    const view = await mountApp();
    act(() => useWorkspace.getState().setPalette(true));
    fireEvent.change(view.getByTestId("palette-input"), { target: { value: "commit graph" } });
    fireEvent.click(view.getAllByTestId("palette-result").find((row) => row.textContent?.includes("Commit graph"))!);
    expect(useWorkspace.getState().surface).toBe("review");

    const rows = await view.findAllByTestId("graph-row");
    expect(rows).toHaveLength(3);
    expect(rows[0]!.textContent).toContain("TERV-2 Builder on Codex");
    expect(rows[1]!.textContent).toContain("Your project directory");
    expect(rows[1]!.textContent).toContain("TERV-1, whose Role is now Builder, by codex, per the commit message");
    expect(rows[2]!.textContent).toContain("no Tervin record for this commit");

    // And any other way into Review is a way to the changes.
    fireEvent.click(view.getByRole("button", { name: "Back to changes" }));
    expect(useWorkspace.getState().reviewView).toBe("changes");
  });

  it("a_branch_older_than_the_commits_drawn_is_named_rather_than_lost", async () => {
    vi.spyOn(api, "gitGraph").mockResolvedValue({
      capped: true, tips: [{ sha: "dddddddddd", checkout: THERE }], rows: [{ ...commit("a", [], "x"), record: null }],
    });
    act(() => useWorkspace.getState().showReview("graph"));
    const view = render(<ReviewSurface />);
    await view.findByText("TERV-2 Builder on Codex is at dddddddd, older than these.");
    view.getByText("The newest 1 commits. git log has the rest.");
  });
});

describe("Blame", () => {
  it("a_blame_row_routes_to_its_run_trace", async () => {
    act(() => useWorkspace.getState().showReview("blame", { root: "/wt/2", path: "src/a.rs" }));
    const view = render(<ReviewSurface />);
    const rows = await view.findAllByTestId("blame-row");
    expect(api.gitBlame).toHaveBeenCalledWith("/wt/2", "src/a.rs");
    expect(rows[1]!.textContent).toContain("no Tervin record for this commit");
    expect(within(rows[1]!).queryByRole("button")).toBeNull();
    fireEvent.click(within(rows[0]!).getByRole("button", { name: "Latest Run of TERV-1" }));
    expect(useWorkspace.getState()).toMatchObject({ surface: "history", historyView: "runs", wantedRun: "run_7" });

    // The Runs view opens that Run, though its first page does not hold it.
    cleanup();
    vi.spyOn(api, "runList").mockResolvedValue([]);
    const trace = vi.spyOn(api, "runTrace").mockRejectedValue({ code: "x", message: "stub" });
    render(<RunsSurface />);
    await waitFor(() => expect(trace).toHaveBeenCalledWith("run_7"));
    expect(useWorkspace.getState().wantedRun).toBeNull();
  });

  it("a_file_is_named_by_hand_where_the_palette_opened_it_on_none", async () => {
    act(() => useWorkspace.getState().showReview("blame"));
    const view = render(<ReviewSurface />);
    view.getByText("Name a file by its path in the repository.");
    expect(api.gitBlame).not.toHaveBeenCalled();
    fireEvent.change(view.getByLabelText("File"), { target: { value: " src/a.rs " } });
    fireEvent.click(view.getByRole("button", { name: "Read" }));
    await view.findAllByTestId("blame-row");
    expect(api.gitBlame).toHaveBeenCalledWith(null, "src/a.rs");
  });
});

describe("Stashes", () => {
  beforeEach(() => {
    vi.spyOn(api, "gitStashList").mockResolvedValue([{ sha: "5a5a", date: "2026-12-10T10:00:00Z", subject: "On main: one change" }]);
    vi.spyOn(api, "gitStashShow").mockResolvedValue([{
      path: "src/a.rs", old_path: null, kind: "modified", binary: false, hunks: [], added_lines: 1, removed_lines: 0, raw_header: [],
    }]);
    act(() => useWorkspace.getState().showReview("stashes"));
  });

  it("a_stash_shows_what_it_holds_and_pops_into_the_checkout_chosen", async () => {
    const pop = vi.spyOn(api, "gitStashPop").mockResolvedValue();
    const view = render(<ReviewSurface />);
    fireEvent.click(await view.findByRole("button", { name: "On main: one change" }));
    await view.findByText("src/a.rs");
    fireEvent.click(view.getByRole("button", { name: /^Apply to/ }));
    fireEvent.click(await view.findByText("TERV-2 Builder on Codex"));
    fireEvent.click(view.getByRole("button", { name: "Pop" }));
    await waitFor(() => expect(pop).toHaveBeenCalledWith("/wt/2", "5a5a"));
    await view.findByText(/taken off the list\. git stash store 5a5a puts it back\./);
  });

  it("drop_is_confirmed_in_place_like_revert_hunk", async () => {
    const drop = vi.spyOn(api, "gitStashDrop").mockResolvedValue();
    const view = render(<ReviewSurface />);
    fireEvent.click(await view.findByRole("button", { name: "Drop" }));
    const confirm = view.getByRole("group", { name: "Confirm" });
    expect(confirm.textContent).toContain("This takes “On main: one change” off the list without applying it.");
    expect(drop).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    fireEvent.click(view.getByRole("button", { name: "Drop" }));
    fireEvent.click(within(view.getByRole("group", { name: "Confirm" })).getByRole("button", { name: "Drop" }));
    await waitFor(() => expect(drop).toHaveBeenCalledWith("5a5a", true));
    await view.findByText("Dropped. Until git cleans up, git stash store 5a5a puts it back.");
  });

  it("a_refusal_is_drawn_in_the_hosts_words", async () => {
    vi.spyOn(api, "gitStashApply").mockRejectedValue({ code: "error", message: "5a5a is not a stash here any more." });
    const view = render(<ReviewSurface />);
    fireEvent.click(await view.findByRole("button", { name: "Apply" }));
    expect((await view.findByRole("alert")).textContent).toContain("5a5a is not a stash here any more.");
  });
});

describe("Rebase", () => {
  /** The plan as the host answers it: its line says what the steps came to. */
  function plan(steps: api.RebaseStep[] | null): api.RebasePlan {
    const all = steps?.every((s) => s.verb === "drop") ?? false;
    return {
      branch: "refs/heads/tervin/terv-2", head_sha: "f".repeat(40), target_sha: "e".repeat(40),
      rows: [{ sha: "a1", subject: "first", message: "first\n\nbody" }, { sha: "b2", subject: "second", message: "second" }],
      command_line: all ? null : `git rebase ${(steps ?? []).map((s) => `${s.verb} ${s.sha} ${s.verb === "reword" ? s.message : ""}`).join("; ")}`,
      problem: all ? "Dropping every commit would leave nothing to rebase." : null,
    };
  }

  beforeEach(() => {
    vi.spyOn(api, "gitRebasePlan").mockImplementation(async (_, steps) => plan(steps));
    act(() => useWorkspace.getState().showReview("rebase", { root: "/wt/2", path: null }));
  });

  it("each_rebase_row_offers_pick_squash_reword_and_drop_and_the_command_line_updates", async () => {
    const run = vi.spyOn(api, "gitRebaseRun").mockResolvedValue({ before: "f".repeat(40), stopped: null });
    const view = render(<ReviewSurface />);
    const rows = await view.findAllByTestId("rebase-row");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(within(row).getAllByRole("button").map((b) => b.textContent)).toEqual(["Pick", "Squash", "Reword", "Drop"]);
      expect(within(row).getByRole("button", { name: "Pick" }).getAttribute("aria-pressed")).toBe("true");
    }
    const line = () => view.queryByTestId("rebase-command")?.textContent;
    fireEvent.click(within(rows[1]!).getByRole("button", { name: "Drop" }));
    await waitFor(() => expect(line()).toBe("git rebase pick a1 ; drop b2 "));
    fireEvent.click(within(rows[0]!).getByRole("button", { name: "Reword" }));
    const box = await view.findByRole("textbox");
    expect((box as HTMLTextAreaElement).value).toBe("first\n\nbody");
    fireEvent.change(box, { target: { value: "better" } });
    fireEvent.blur(box);
    await waitFor(() => expect(line()).toBe("git rebase reword a1 better; drop b2 "));

    fireEvent.click(view.getByRole("button", { name: "Run the rebase" }));
    const confirm = view.getByRole("group", { name: "Confirm" });
    expect(confirm.textContent).toContain("This rewrites tervin/terv-2 and leaves out “second”.");
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole("button", { name: "Run the rebase" }));
    await waitFor(() => expect(run).toHaveBeenCalledWith("/wt/2",
      [{ sha: "a1", verb: "reword", message: "better" }, { sha: "b2", verb: "drop", message: "second" }],
      "git rebase reword a1 better; drop b2 "));
    await view.findByText(`Rebased. git branch <name> ${"f".repeat(40)} brings back what it replaced.`);
  });

  it("steps_that_are_no_rebase_say_why_and_cannot_be_run", async () => {
    const view = render(<ReviewSurface />);
    for (const row of await view.findAllByTestId("rebase-row")) {
      fireEvent.click(within(row).getByRole("button", { name: "Drop" }));
    }
    await view.findByText("Dropping every commit would leave nothing to rebase.");
    expect(view.queryByRole("button", { name: "Run the rebase" })).toBeNull();
  });

  it("a_choice_answered_for_another_branch_cannot_be_run", async () => {
    vi.spyOn(api, "gitRebasePlan").mockImplementation(async (_, steps) =>
      (steps ? { ...plan(steps), branch: "refs/heads/scratch" } : plan(steps)));
    const view = render(<ReviewSurface />);
    const rows = await view.findAllByTestId("rebase-row");
    fireEvent.click(within(rows[1]!).getByRole("button", { name: "Drop" }));
    await view.findByText(/has moved since these commits were read/);
    expect(view.queryByRole("button", { name: "Run the rebase" })).toBeNull();
    expect(view.queryByTestId("rebase-command")).toBeNull();
  });

  it("run_on_a_conflict_opens_conflicts", async () => {
    vi.spyOn(api, "gitRebaseRun").mockResolvedValue({ before: "f".repeat(40), stopped: "CONFLICT (content): a.txt" });
    vi.spyOn(api, "gitDiff").mockResolvedValue([]);
    vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
    vi.spyOn(api, "gateList").mockResolvedValue([]);
    vi.spyOn(api, "overlapReport").mockResolvedValue({ observed_at: "2026-12-10T10:42:00Z", rows: [], unread: [] });
    vi.spyOn(api, "gitConflicts").mockResolvedValue({
      unread: [],
      checkouts: [{ checkout: THERE, conflicts: { operation: { label: "Rebase in progress", token: "t", runs: [] }, files: [], changed: [] } }],
    });
    const view = render(<ReviewSurface />);
    fireEvent.click(await view.findByRole("button", { name: "Run the rebase" }));
    fireEvent.click(within(view.getByRole("group", { name: "Confirm" })).getByRole("button", { name: "Run the rebase" }));
    await view.findByText("Rebase in progress in the copy of the repo Builder on TERV-2 works in");
    expect(useWorkspace.getState().notices.at(-1)).toContain("CONFLICT (content): a.txt");
  });

  it("no_checkout_chosen_reads_no_plan", async () => {
    act(() => useWorkspace.getState().showReview("rebase"));
    const view = render(<ReviewSurface />);
    await view.findByText("Choose whose copy of the repo to rebase onto your project directory.");
    expect(api.gitRebasePlan).not.toHaveBeenCalled();
  });
});

describe("Checkpoints", () => {
  const ROWS: api.Checkpoint[] = [
    { sha: "c2".repeat(20), date: "2026-12-10T10:05:00Z", label: "Before “now the tests”" },
    { sha: "c1".repeat(20), date: "2026-12-10T10:00:00Z", label: "Before “fix the parser”" },
  ];

  it("a_checkpoint_is_listed_for_an_agents_copy_and_restored_only_once_confirmed", async () => {
    const list = vi.spyOn(api, "checkpointList").mockResolvedValue(ROWS);
    const restore = vi.spyOn(api, "checkpointRestore").mockResolvedValue("b0".repeat(20));
    act(() => useWorkspace.getState().showReview("checkpoints", { root: "/wt/2", path: null }));
    const view = render(<ReviewSurface />);
    const rows = await view.findAllByTestId("checkpoint-row");
    expect(list).toHaveBeenCalledWith("/wt/2");
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("Before “now the tests”"), expect.stringContaining("Before “fix the parser”"),
    ]);

    fireEvent.click(within(rows[1]!).getByRole("button", { name: "Restore" }));
    const confirm = view.getByRole("group", { name: "Confirm" });
    expect(confirm.textContent).toContain("Tervin first takes a checkpoint of the files as they are now, so nothing is lost.");
    expect(restore).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith("/wt/2", "c1".repeat(20)));
    await view.findByText("Restored. Checkpoint b0b0b0b0 holds the files as they were, and restoring it puts them back.");
  });

  it("without_a_copy_chosen_nothing_is_read_and_a_refusal_is_said_in_the_hosts_words", async () => {
    const list = vi.spyOn(api, "checkpointList").mockResolvedValue(ROWS);
    act(() => useWorkspace.getState().showReview("checkpoints"));
    const view = render(<ReviewSurface />);
    view.getByText("Choose whose copy of the repo to see the checkpoints of.");
    expect(list).not.toHaveBeenCalled();
    cleanup();

    vi.spyOn(api, "checkpointRestore").mockRejectedValue({ code: "thread_busy", message: "The agent in this copy of the repo is in the middle of a turn." });
    act(() => useWorkspace.getState().showReview("checkpoints", { root: "/wt/2", path: null }));
    const again = render(<ReviewSurface />);
    const rows = await again.findAllByTestId("checkpoint-row");
    fireEvent.click(within(rows[0]!).getByRole("button", { name: "Restore" }));
    fireEvent.click(within(again.getByRole("group", { name: "Confirm" })).getByRole("button", { name: "Restore" }));
    expect((await again.findByRole("alert")).textContent).toContain("in the middle of a turn");
  });

  it("a_restores_answer_is_not_drawn_once_another_copy_is_chosen", async () => {
    vi.spyOn(api, "checkpointList").mockResolvedValue(ROWS);
    vi.spyOn(api, "checkpointRestore").mockResolvedValue("b0".repeat(20));
    act(() => useWorkspace.getState().showReview("checkpoints", { root: "/wt/2", path: null }));
    const view = render(<ReviewSurface />);
    const rows = await view.findAllByTestId("checkpoint-row");
    fireEvent.click(within(rows[0]!).getByRole("button", { name: "Restore" }));
    fireEvent.click(within(view.getByRole("group", { name: "Confirm" })).getByRole("button", { name: "Restore" }));
    await view.findByText(/^Restored\./);
    act(() => useWorkspace.getState().showReview("checkpoints", { root: "/wt/3", path: null }));
    await view.findAllByTestId("checkpoint-row");
    expect(view.queryByText(/^Restored\./)).toBeNull();
  });
});
