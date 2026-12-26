/**
 * @vitest-environment jsdom
 *
 * Review's git sections: overlap between live checkouts, and conflicts (spec 013).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { ReviewSurface } from "./ReviewSurface";

beforeEach(() => {
  vi.spyOn(api, "gitDiff").mockResolvedValue([]);
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
  vi.spyOn(api, "circuitBreakerSession").mockResolvedValue({ kind: "none" });
  vi.spyOn(api, "circuitBreakerPhases").mockResolvedValue([]);
  vi.spyOn(api, "gateList").mockResolvedValue([]);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "overlapReport").mockResolvedValue({ observed_at: "2026-12-10T10:42:00Z", rows: [], unread: [] });
  vi.spyOn(api, "gitConflicts").mockResolvedValue({ checkouts: [], unread: [] });
  vi.spyOn(api, "mergeQueueList").mockResolvedValue({ rows: [], checks: 0, sets: [] });
  useWorkspace.setState({ reviewFile: null, notices: [], dismissedNotices: [], threads: {} });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function checkout(key: string | null, over: Partial<api.Checkout> = {}): api.Checkout {
  return key === null
    ? { root: null, thread_id: null, task_id: null, task_key: null, role_name: null, runtime_name: null, live: false }
    : {
        root: `/wt/${key}`, thread_id: `thr_${key}`, task_id: key, task_key: key,
        role_name: null, runtime_name: null, live: false, ...over,
      };
}

describe("Overlap", () => {
  it("overlap_is_one_row_per_path_naming_both_tasks_and_its_observer", async () => {
    vi.spyOn(api, "overlapReport").mockResolvedValue({
      observed_at: "2026-12-10T10:42:00Z",
      unread: [],
      rows: [{
        path: "src/chain.rs",
        changed_in: [
          checkout("TERV-1", { role_name: "Builder", live: true }),
          checkout("TERV-2", { runtime_name: "Codex" }),
        ],
      }],
    });
    const view = render(<ReviewSurface />);
    const rows = await view.findAllByTestId("review-overlap-row");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain("src/chain.rs");
    expect(rows[0]!.textContent).toContain(
      "Changed by Builder on TERV-1, whose session can continue; and by Codex on TERV-2, not observed running in this window.");
    expect(view.getByTestId("review-overlap").textContent).toContain("per git at");
  });

  it("with_no_overlap_the_section_says_no_file_is_changed_in_more_than_one_live_checkout", async () => {
    const view = render(<ReviewSurface />);
    await waitFor(() => expect(view.getByTestId("review-overlap").textContent)
      .toContain("No file is changed in more than one live checkout."));
  });

  it("a_checkout_git_could_not_read_is_named_and_the_empty_sentence_is_not_drawn", async () => {
    vi.spyOn(api, "overlapReport").mockResolvedValue({
      observed_at: "2026-12-10T10:42:00Z", rows: [],
      unread: [{ checkout: checkout("TERV-2", { runtime_name: "Codex" }), why: "path is not valid UTF-8: a\\xff" }],
    });
    const view = render(<ReviewSurface />);
    const section = await view.findByTestId("review-overlap");
    await waitFor(() => expect(section.textContent).toContain("Not read: the copy of the repo Codex on TERV-2 works in."));
    expect(section.textContent).not.toContain("No file is changed in more than one live checkout.");
  });

  it("a_read_that_failed_says_so_and_refresh_reads_again", async () => {
    const read = vi.spyOn(api, "overlapReport").mockRejectedValueOnce({ code: "x", message: "git is gone" });
    const view = render(<ReviewSurface />);
    const section = await view.findByTestId("review-overlap");
    await waitFor(() => expect(section.textContent).toContain("git is gone"));
    view.getByRole("button", { name: /^Refresh/ }).click();
    await waitFor(() => expect(section.textContent).toContain("No file is changed"));
    expect(read).toHaveBeenCalledTimes(2);
  });
});

const merge = (over: Partial<api.Conflicts> = {}): api.ConflictReport => ({
  unread: [],
  checkouts: [{
    checkout: checkout("TERV-2", { runtime_name: "Codex" }),
    conflicts: {
      operation: { label: "Merge in progress", token: "tok", runs: [] },
      changed: ["notes.txt"],
      files: [{
        path: "src/chain.rs", snapshot: "snap", binary: false, problem: null, whole: true,
        ours_exists: true, theirs_exists: true, settled: false,
        blocks: [{ index: 0, ours: "mine\r\n", base: null, theirs: "yours\r\n" }],
      }],
      ...over,
    },
  }],
});

describe("Conflicts", () => {
  it("a_conflict_block_offers_ours_theirs_both_and_edit", async () => {
    vi.spyOn(api, "gitConflicts").mockResolvedValue(merge());
    const resolve = vi.spyOn(api, "gitResolveConflict").mockResolvedValue(true);
    const view = render(<ReviewSurface />);
    const block = await view.findByRole("group", { name: "Block 1 of 1" });
    expect(view.getByTestId("review-conflicts").textContent)
      .toContain("Merge in progress in the copy of the repo Codex on TERV-2 works in");
    expect(block.textContent).toContain("mine");
    expect(block.textContent).toContain("yours");
    for (const [label, kind] of [["Take ours", "ours"], ["Take theirs", "theirs"], ["Take both", "both"]] as const) {
      fireEvent.click(within(block).getByRole("button", { name: label }));
      await waitFor(() => expect(resolve).toHaveBeenLastCalledWith(
        "/wt/TERV-2", "src/chain.rs", "snap", { kind: "block", index: 0, choice: { kind } }));
      await view.findByText("src/chain.rs is marked resolved.");
    }
    fireEvent.click(within(block).getByRole("button", { name: "Edit" }));
    fireEvent.change(within(block).getByRole("textbox"), { target: { value: "both, by hand" } });
    fireEvent.click(within(block).getByRole("button", { name: "Use this" }));
    // Ended as the block's own lines end, or it would join the line after the block.
    await waitFor(() => expect(resolve).toHaveBeenLastCalledWith(
      "/wt/TERV-2", "src/chain.rs", "snap",
      { kind: "block", index: 0, choice: { kind: "edited", text: "both, by hand\r\n" } }));
  });

  it("a_whole_side_says_what_it_drops_before_it_is_taken", async () => {
    vi.spyOn(api, "gitConflicts").mockResolvedValue(merge());
    const resolve = vi.spyOn(api, "gitResolveConflict").mockResolvedValue(true);
    const view = render(<ReviewSurface />);
    fireEvent.click(await view.findByRole("button", { name: "Take all of theirs" }));
    const confirm = view.getByRole("group", { name: "Confirm" });
    expect(confirm.textContent).toContain("The other side's changes to it, and anything resolved in it so far, are lost.");
    expect(resolve).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole("button", { name: "Take all of theirs" }));
    await waitFor(() => expect(resolve).toHaveBeenCalledWith("/wt/TERV-2", "src/chain.rs", "snap", { kind: "theirs" }));
  });

  it("a_file_that_cannot_be_settled_by_block_says_why_and_offers_no_block_press", async () => {
    const report = merge();
    report.checkouts[0]!.conflicts.files[0]!.problem = "It has markers Tervin does not read.";
    vi.spyOn(api, "gitConflicts").mockResolvedValue(report);
    const view = render(<ReviewSurface />);
    const file = await view.findByTestId("review-conflict-file");
    expect(file.textContent).toContain("It has markers Tervin does not read.");
    expect(within(file).queryByRole("button", { name: "Take ours" })).toBeNull();
  });

  it("continue_and_abort_confirm_in_place_and_show_gits_words_on_refusal", async () => {
    vi.spyOn(api, "gitConflicts").mockResolvedValue(merge());
    const go = vi.spyOn(api, "gitOperationContinue").mockRejectedValue({ code: "error", message: "error: Committing is not possible because you have unmerged files." });
    const abort = vi.spyOn(api, "gitOperationAbort").mockResolvedValue();
    const view = render(<ReviewSurface />);
    fireEvent.click(await view.findByRole("button", { name: "Continue the merge" }));
    expect(go).not.toHaveBeenCalled();
    fireEvent.click(within(view.getByRole("group", { name: "Confirm" })).getByRole("button", { name: "Continue the merge" }));
    expect((await view.findByRole("alert")).textContent).toContain("Committing is not possible because you have unmerged files.");
    expect(go).toHaveBeenCalledWith("/wt/TERV-2", "tok");

    fireEvent.click(view.getByRole("button", { name: "Abort the merge" }));
    const confirm = view.getByRole("group", { name: "Confirm" });
    expect(confirm.textContent).toContain("anything uncommitted in src/chain.rs, notes.txt");
    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(abort).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Abort the merge" }));
    fireEvent.click(within(view.getByRole("group", { name: "Confirm" })).getByRole("button", { name: "Abort the merge" }));
    await waitFor(() => expect(abort).toHaveBeenCalledWith("/wt/TERV-2", "tok"));
  });

  it("what_was_typed_is_kept_when_the_file_changes_under_it_and_when_another_press_is_done", async () => {
    const report = vi.spyOn(api, "gitConflicts").mockResolvedValue(merge());
    vi.spyOn(api, "gitResolveConflict").mockRejectedValue({ code: "error", message: "src/chain.rs changed since its conflicts were shown." });
    const view = render(<ReviewSurface />);
    fireEvent.click(await view.findByRole("button", { name: "Edit" }));
    fireEvent.change(view.getByRole("textbox", { name: /holds in place of/ }), { target: { value: "an hour of work" } });
    const later = merge();
    later.checkouts[0]!.conflicts.files[0]!.snapshot = "another";
    report.mockResolvedValue(later);
    fireEvent.click(view.getByRole("button", { name: "Use this" }));
    await view.findByText(/which has changed since/);
    expect((view.getByRole("textbox", { name: /What you typed for/ }) as HTMLTextAreaElement).value).toBe("an hour of work");
    vi.spyOn(api, "gitResolveConflict").mockResolvedValue(true);
    fireEvent.click(view.getByRole("button", { name: "Take ours" }));
    await view.findByText("src/chain.rs is marked resolved.");
    expect((view.getByRole("textbox", { name: /What you typed for/ }) as HTMLTextAreaElement).value).toBe("an hour of work");
    fireEvent.click(view.getByRole("button", { name: "Discard it" }));
    expect(view.queryByRole("textbox", { name: /What you typed for/ })).toBeNull();
  });

  it("a_question_about_what_abort_discards_is_asked_again_when_that_changed", async () => {
    const report = vi.spyOn(api, "gitConflicts").mockResolvedValue(merge());
    const view = render(<ReviewSurface />);
    fireEvent.click(await view.findByRole("button", { name: "Abort the merge" }));
    report.mockResolvedValue(merge({ operation: { label: "Merge in progress", token: "later", runs: [] }, changed: ["notes.txt", "late.txt"] }));
    fireEvent.click(view.getByRole("button", { name: /^Refresh/ }));
    await waitFor(() => expect(view.queryByRole("group", { name: "Confirm" })).toBeNull());
  });

  it("continue_names_the_commands_a_rebase_would_go_on_to_run", async () => {
    vi.spyOn(api, "gitConflicts").mockResolvedValue(merge({ operation: { label: "Rebase in progress", token: "t", runs: ["make fmt"] } }));
    const view = render(<ReviewSurface />);
    fireEvent.click(await view.findByRole("button", { name: "Continue the rebase" }));
    expect(view.getByRole("group", { name: "Confirm" }).textContent).toContain("It then runs: make fmt");
  });

  it("a_conflict_no_operation_left_offers_nothing_to_continue", async () => {
    vi.spyOn(api, "gitConflicts").mockResolvedValue(merge({ operation: null }));
    const view = render(<ReviewSurface />);
    const row = await view.findByTestId("review-conflict");
    expect(row.textContent).toContain("commit as usual");
    expect(within(row).queryByRole("button", { name: /Continue|Abort/ })).toBeNull();
  });

  it("with_no_conflict_conflicts_says_so_and_offers_nothing", async () => {
    const view = render(<ReviewSurface />);
    const section = await view.findByTestId("review-conflicts");
    await waitFor(() => expect(section.textContent).toContain("No conflict in any checkout, and no merge or rebase in progress."));
    expect(within(section).queryByRole("button")).toBeNull();
  });
});
