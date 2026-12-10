/**
 * @vitest-environment jsdom
 *
 * The git views inside Review: Commit graph and Blame (spec 013).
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
