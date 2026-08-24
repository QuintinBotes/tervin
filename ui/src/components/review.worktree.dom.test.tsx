/**
 * @vitest-environment jsdom
 *
 * Review, when the agent's edits are in a checkout of its own.
 *
 * A Thread gets a worktree by default, so in the arrangement Tervin ships the files an
 * agent changes are not in the project tree at all. Review read only the project tree,
 * which produced the worst version of this: an empty changed-file list under a sentence
 * promising that agent edits would appear there, on the one surface whose job is showing
 * what the agent changed, with nothing on screen saying the edits were somewhere else.
 *
 * Four claims. The tree can be chosen and every call follows it — including the hunk
 * that gets staged, because two checkouts of one repository hold the same relative paths
 * and a hunk applied to the wrong one is a change git will happily accept. What Review
 * cannot read it names rather than offers. And the empty state says which tree is empty.
 *
 * The backend is exercised against real repositories in
 * `crates/tervin-app/tests/review_attribution.rs` and `tests/thread_worktrees.rs`; what
 * is stubbed here is the IPC boundary, which has no host in this lane.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { ReviewPanel } from "./ReviewPanel";

const WORKTREE = "/Users/x/Library/Application Support/tervin/worktrees/thr_c0ffee";

/** A worktree this process still holds for a running Thread, so Rust will read it. */
function readable(over: Partial<api.KeptWorktree> = {}): api.KeptWorktree {
  return {
    path: WORKTREE,
    branch: "tervin/c0ffee11",
    in_use: true,
    uncommitted: 2,
    ...over,
  };
}

function fileDiff(path: string): api.FileDiff {
  return {
    path,
    old_path: null,
    kind: "modified",
    binary: false,
    added_lines: 1,
    removed_lines: 1,
    raw_header: [`diff --git a/${path} b/${path}`],
    hunks: [
      {
        old_start: 1,
        old_lines: 1,
        new_start: 1,
        new_lines: 1,
        section: null,
        lines: [
          { kind: "removed", content: "let a = 1;", old_lineno: 1, new_lineno: null },
          { kind: "added", content: "let a = 2;", old_lineno: null, new_lineno: 1 },
        ],
      },
    ],
  };
}

beforeEach(() => {
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  useWorkspace.setState({
    diffSideBySide: false,
    reviewFile: null,
    notices: [],
    dismissedNotices: [],
  });
});

afterEach(cleanup);

/** Mount Review and wait for the first load to settle. */
async function mounted(): Promise<RenderResult> {
  const view = render(<ReviewPanel />);
  await waitFor(() => expect(api.threadWorktrees).toHaveBeenCalled());
  return view;
}

/** Choose a tree in the picker and let the reload settle. */
async function chooseTree(view: RenderResult, value: string) {
  await act(async () => {
    fireEvent.change(view.getByLabelText("Working tree"), { target: { value } });
  });
}

describe("choosing which tree Review is showing", () => {
  it("reads the diff and the attribution from the Thread's own checkout", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([readable()]);
    const diff = vi.spyOn(api, "gitDiff").mockResolvedValue([]);
    const attribution = vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);

    const view = await mounted();
    // The project tree first, and named as such: the default is not a worktree.
    await waitFor(() => expect(view.getByLabelText("Working tree")).toBeTruthy());
    expect(diff).toHaveBeenLastCalledWith("working_tree", undefined, undefined);

    diff.mockResolvedValue([fileDiff("src/lib.rs")]);
    await chooseTree(view, WORKTREE);

    // Both calls, and the same root for both. Answering the attribution question about a
    // different tree from the one the diff came from would name a Thread as the author of
    // an edit it never made to the file on screen.
    await waitFor(() =>
      expect(diff).toHaveBeenLastCalledWith("working_tree", undefined, WORKTREE),
    );
    expect(attribution).toHaveBeenLastCalledWith(WORKTREE);
    await waitFor(() => expect(view.queryByText(/@@/)).toBeTruthy());
  });

  it("stages a hunk in the tree its diff came from", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([readable()]);
    vi.spyOn(api, "gitDiff").mockResolvedValue([fileDiff("src/lib.rs")]);
    const apply = vi.spyOn(api, "gitApplyHunks").mockResolvedValue(undefined);

    const view = await mounted();
    await waitFor(() => expect(view.getByLabelText("Working tree")).toBeTruthy());
    await chooseTree(view, WORKTREE);
    await waitFor(() => expect(view.queryByText(/@@/)).toBeTruthy());

    fireEvent.click(view.getByTitle("Stage only this hunk"));

    // The last argument is the whole claim. Without it this stages the project tree's
    // copy of `src/lib.rs` — a file the agent never touched — and git accepts it.
    await waitFor(() =>
      expect(apply).toHaveBeenCalledWith("src/lib.rs", "working_tree", [0], false, true, WORKTREE),
    );
  });

  it("steps back to the project tree when the Thread it was showing ends", async () => {
    // A Thread that ends clean takes its checkout with it, and the registry stops holding
    // it — so every call about that directory would now be refused. Saying so beats
    // leaving the picker pointing at a tree that answers with an error.
    const worktrees = vi.spyOn(api, "threadWorktrees").mockResolvedValue([readable()]);
    vi.spyOn(api, "gitDiff").mockResolvedValue([]);

    const view = await mounted();
    await waitFor(() => expect(view.getByLabelText("Working tree")).toBeTruthy());
    await chooseTree(view, WORKTREE);

    worktrees.mockResolvedValue([]);
    await act(async () => {
      fireEvent.click(view.getByText("Refresh"));
    });

    await waitFor(() =>
      expect(useWorkspace.getState().notices.join(" ")).toContain(
        "That Thread's worktree is no longer open. Review is showing the project tree.",
      ),
    );
    expect(view.queryByLabelText("Working tree")).toBeNull();
  });

  it("names a worktree it cannot read instead of offering it", async () => {
    // A checkout kept from an earlier session: on disk, listed by git, and in no
    // registry — so the git commands refuse it. Offering it in the picker would be a
    // control that errors on click.
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([
      readable({ path: "/tmp/wt/thr_old", branch: "tervin/00ffee22", in_use: false }),
    ]);
    vi.spyOn(api, "gitDiff").mockResolvedValue([]);

    const view = await mounted();
    await waitFor(() => expect(view.queryByTestId("review-leftovers")).toBeTruthy());

    const said = view.getByTestId("review-leftovers").textContent ?? "";
    expect(said).toContain("tervin/00ffee22");
    expect(said).toContain("/tmp/wt/thr_old");
    // The way out is git's, because removing it is the user's decision on their
    // repository and Tervin never forces one.
    expect(said).toContain("git worktree remove");
    // And it is not a scope, because selecting it would be refused.
    expect(view.queryByLabelText("Working tree")).toBeNull();
  });
});

describe("what an empty Review says", () => {
  it("points at the worktrees holding the changes instead of promising they are here", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([readable({ uncommitted: 3 })]);
    vi.spyOn(api, "gitDiff").mockResolvedValue([]);

    const view = await mounted();
    await waitFor(() => expect(view.queryByTestId("review-empty")).toBeTruthy());

    const said = view.getByTestId("review-empty").textContent ?? "";
    expect(said).toContain("No uncommitted changes in the project tree.");
    expect(said).toContain("1 Thread worktree has changes of its own");
    // The sentence this replaced. It said agent edits appear here, which stopped being
    // true the day Threads were given worktrees of their own.
    expect(said).not.toContain("When an agent edits files");
  });

  it("says where an agent's edits go when no worktree has changes yet", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
    vi.spyOn(api, "gitDiff").mockResolvedValue([]);

    const view = await mounted();
    await waitFor(() => expect(view.queryByTestId("review-empty")).toBeTruthy());

    const said = view.getByTestId("review-empty").textContent ?? "";
    expect(said).toContain("A Thread edits a worktree of its own");
    expect(said).toContain("Tervin never commits on your behalf.");
  });

  it("names the branch when the empty tree is a Thread's", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([readable({ uncommitted: 0 })]);
    vi.spyOn(api, "gitDiff").mockResolvedValue([]);

    const view = await mounted();
    await waitFor(() => expect(view.getByLabelText("Working tree")).toBeTruthy());
    await chooseTree(view, WORKTREE);

    await waitFor(() =>
      expect(view.getByTestId("review-empty").textContent).toContain(
        "No uncommitted changes in tervin/c0ffee11.",
      ),
    );
  });
});
