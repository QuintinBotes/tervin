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
 * Four claims. The checkout can be chosen and every call follows it, including the hunk
 * that gets staged, because two checkouts of one repository hold the same relative paths
 * and a hunk applied to the wrong one is a change git will happily accept. What Review
 * cannot read it names rather than offers. And the empty state says which one is empty.
 *
 * **"worktree" is git's word and it stays in the code.** The redesign's copy rules say
 * the reader is told *its own copy of the repo* and never "worktree", so every assertion
 * below that reads a string off the screen reads the new wording, and the ones that name
 * `api.KeptWorktree` or `git worktree remove` are unchanged, because the first is a type
 * and the second is a command somebody types. The claims themselves did not move.
 *
 * The backend is exercised against real repositories in
 * `crates/tervin-app/tests/review_attribution.rs` and `tests/thread_worktrees.rs`; what
 * is stubbed here is the IPC boundary, which has no host in this lane.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { ReviewSurface } from "./ReviewSurface";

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
  const view = render(<ReviewSurface />);
  await waitFor(() => expect(api.threadWorktrees).toHaveBeenCalled());
  return view;
}

/** Choose a checkout in the picker and let the reload settle. */
async function chooseTree(view: RenderResult, value: string) {
  fireEvent.click(view.getByLabelText("Which copy of the repo"));
  await act(async () => {
    const option = view.getAllByRole("option").find((row) => row.textContent?.includes(value));
    expect(option, `No checkout option for ${value}`).toBeTruthy();
    fireEvent.click(option!);
  });
}

/** The picker, or null where there is only one checkout and so nothing to choose. */
function picker(view: RenderResult): HTMLElement | null {
  return view.queryByLabelText("Which copy of the repo");
}

describe("choosing which tree Review is showing", () => {
  it("reads the diff and the attribution from the agent's own copy of the repo", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([readable()]);
    const diff = vi.spyOn(api, "gitDiff").mockResolvedValue([]);
    const attribution = vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);

    const view = await mounted();
    // The project directory first, and named as such: the default is not an agent's copy.
    await waitFor(() => expect(picker(view)).toBeTruthy());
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

  it("stages a hunk in the checkout its diff came from", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([readable()]);
    vi.spyOn(api, "gitDiff").mockResolvedValue([fileDiff("src/lib.rs")]);
    const apply = vi.spyOn(api, "gitApplyHunks").mockResolvedValue(undefined);

    const view = await mounted();
    await waitFor(() => expect(picker(view)).toBeTruthy());
    await chooseTree(view, WORKTREE);
    await waitFor(() => expect(view.queryByText(/@@/)).toBeTruthy());

    fireEvent.click(view.getByTitle("Stage only this hunk"));

    // The last argument is the whole claim. Without it this stages the project
    // directory's copy of `src/lib.rs`, a file the agent never touched, and git
    // accepts it.
    await waitFor(() =>
      expect(apply).toHaveBeenCalledWith("src/lib.rs", "working_tree", [0], false, true, WORKTREE),
    );
  });

  it("steps back to the project directory when the agent it was showing ends", async () => {
    // An agent that ends clean takes its checkout with it, and the registry stops holding
    // it, so every call about that directory would now be refused. Saying so beats
    // leaving the picker pointing at a copy that answers with an error.
    const worktrees = vi.spyOn(api, "threadWorktrees").mockResolvedValue([readable()]);
    vi.spyOn(api, "gitDiff").mockResolvedValue([]);

    const view = await mounted();
    await waitFor(() => expect(picker(view)).toBeTruthy());
    await chooseTree(view, WORKTREE);

    worktrees.mockResolvedValue([]);
    await act(async () => {
      fireEvent.click(view.getByText("Refresh"));
    });

    await waitFor(() =>
      expect(useWorkspace.getState().notices.join(" ")).toContain(
        "That agent's own copy of the repo is no longer open. Review is showing the project directory.",
      ),
    );
    expect(picker(view)).toBeNull();
  });

  it("names a copy of the repo it cannot read instead of offering it", async () => {
    // A checkout kept from an earlier session: on disk, listed by git, and in no
    // registry, so the git commands refuse it. Offering it in the picker would be a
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
    expect(picker(view)).toBeNull();
  });
});

describe("what an empty Review says", () => {
  it("points at the copies holding the changes instead of promising they are here", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([readable({ uncommitted: 3 })]);
    vi.spyOn(api, "gitDiff").mockResolvedValue([]);

    const view = await mounted();
    await waitFor(() => expect(view.queryByTestId("review-empty")).toBeTruthy());

    const said = view.getByTestId("review-empty").textContent ?? "";
    expect(said).toContain("No uncommitted changes in your project directory.");
    expect(said).toContain("1 agent has changes in its own copy of the repo");
    // The sentence this replaced. It said agent edits appear here, which stopped being
    // true the day agents were given checkouts of their own.
    expect(said).not.toContain("When an agent edits files");
    // And the word the reader never sees. It is git's name for the mechanism and it is
    // in the code, in `api.KeptWorktree` and in the one command the leftovers line tells
    // you to type, and not in a sentence about what an agent did.
    expect(said).not.toContain("worktree");
  });

  it("says where an agent's edits go when no copy of the repo has changes yet", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
    vi.spyOn(api, "gitDiff").mockResolvedValue([]);

    const view = await mounted();
    await waitFor(() => expect(view.queryByTestId("review-empty")).toBeTruthy());

    const said = view.getByTestId("review-empty").textContent ?? "";
    expect(said).toContain("An agent edits its own copy of the repo");
    expect(said).toContain("Tervin never commits on your behalf.");
    expect(said).not.toContain("worktree");
  });

  it("names the branch when the empty checkout is an agent's own", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([readable({ uncommitted: 0 })]);
    vi.spyOn(api, "gitDiff").mockResolvedValue([]);

    const view = await mounted();
    await waitFor(() => expect(picker(view)).toBeTruthy());
    await chooseTree(view, WORKTREE);

    await waitFor(() =>
      expect(view.getByTestId("review-empty").textContent).toContain(
        "No uncommitted changes in tervin/c0ffee11.",
      ),
    );
  });
});
