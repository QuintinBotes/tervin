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
 * Four claims. Each copy with changes is a change set and every call follows the one
 * chosen, including the file that gets accepted, because two checkouts of one repository
 * hold the same relative paths and a patch applied to the wrong one is a change git will
 * happily accept. What Review cannot read it names rather than offers. And the empty state
 * says which one is empty.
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
import { act, cleanup, fireEvent, render, waitFor, within, type RenderResult } from "@testing-library/react";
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
        digest: "d58",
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
  vi.spyOn(api, "gateList").mockResolvedValue([]);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  useWorkspace.setState({
    reviewFile: null,
    notices: [],
    dismissedNotices: [],
    threads: {},
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Mount Review and wait for the first load to settle. */
async function mounted(): Promise<RenderResult> {
  const view = render(<ReviewSurface />);
  await waitFor(() => expect(api.threadWorktrees).toHaveBeenCalled());
  return view;
}

/** The project's diff is empty; the agent's copy holds `src/lib.rs`. */
function agentHasChanges() {
  return vi.spyOn(api, "gitDiff").mockImplementation(async (_mode, _path, root) =>
    root === WORKTREE ? [fileDiff("src/lib.rs")] : []);
}

/** The change-set rows, by their text. */
function sets(view: RenderResult): HTMLElement[] {
  return within(view.getByTestId("review-sets")).queryAllByRole("button");
}

describe("choosing which tree Review is showing", () => {
  it("reads the diff and the attribution from the agent's own copy of the repo", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([readable()]);
    const diff = agentHasChanges();
    const attribution = vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);

    const view = await mounted();
    await waitFor(() => expect(view.queryByText(/@@/)).toBeTruthy());

    // Both calls, and the same root for both. Answering the attribution question about a
    // different tree from the one the diff came from would name a Thread as the author of
    // an edit it never made to the file on screen.
    expect(diff).toHaveBeenCalledWith("working_tree", undefined, WORKTREE);
    await waitFor(() => expect(attribution).toHaveBeenLastCalledWith(WORKTREE));
    expect(sets(view).map((row) => row.textContent)).toEqual(["tervin/c0ffee111 file · +1 −1"]);
  });

  it("accepts a file in the checkout its diff came from", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([readable()]);
    agentHasChanges();
    const apply = vi.spyOn(api, "gitApplyHunks").mockResolvedValue(undefined);

    const view = await mounted();
    await waitFor(() => expect(view.queryByText(/@@/)).toBeTruthy());

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Accept file" }));
    });

    // The last argument is the whole claim. Without it this stages the project
    // directory's copy of `src/lib.rs`, a file the agent never touched, and git
    // accepts it.
    expect(apply).toHaveBeenCalledWith("src/lib.rs", "unstaged", ["d58"], false, true, WORKTREE);
  });

  it("steps back to the project directory when the agent it was showing ends", async () => {
    // An agent that ends clean takes its checkout with it, and the registry stops holding
    // it, so every call about that directory would now be refused.
    const worktrees = vi.spyOn(api, "threadWorktrees").mockResolvedValue([readable()]);
    vi.spyOn(api, "gitDiff").mockImplementation(async (_mode, _path, root) =>
      [fileDiff(root === WORKTREE ? "src/lib.rs" : "README.md")]);

    const view = await mounted();
    await waitFor(() => expect(sets(view)).toHaveLength(2));
    fireEvent.click(sets(view)[1]!);
    await waitFor(() => expect(view.getByTestId("review-file").textContent).toContain("src/lib.rs"));

    worktrees.mockResolvedValue([]);
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Refresh" }));
    });

    await waitFor(() =>
      expect(useWorkspace.getState().notices.join(" ")).toContain(
        "That agent's own copy of the repo is no longer open. Review is showing the project directory.",
      ),
    );
    expect(sets(view)).toHaveLength(1);
    await waitFor(() => expect(view.getByTestId("review-file").textContent).toContain("README.md"));
  });

  it("names a copy of the repo it cannot read instead of offering it", async () => {
    // A checkout kept from an earlier session: on disk, listed by git, and in no
    // registry, so the git commands refuse it. Offering it as a change set would be a
    // row that errors on click.
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([
      readable({ path: "/tmp/wt/thr_old", branch: "tervin/00ffee22", in_use: false }),
    ]);
    const diff = vi.spyOn(api, "gitDiff").mockResolvedValue([]);

    const view = await mounted();
    await waitFor(() => expect(view.queryByTestId("review-leftovers")).toBeTruthy());

    const said = view.getByTestId("review-leftovers").textContent ?? "";
    expect(said).toContain("tervin/00ffee22");
    expect(said).toContain("/tmp/wt/thr_old");
    // The way out is git's, because removing it is the user's decision on their
    // repository and Tervin never forces one.
    expect(said).toContain("git worktree remove");
    expect(sets(view)).toHaveLength(0);
    expect(diff).not.toHaveBeenCalledWith("working_tree", undefined, "/tmp/wt/thr_old");
  });
});

describe("what an empty Review says", () => {
  it("lists the copy holding the changes instead of saying the project has none", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([readable({ uncommitted: 3 })]);
    agentHasChanges();

    const view = await mounted();
    await waitFor(() => expect(sets(view)).toHaveLength(1));

    // The empty project is not a change set, and the agent's copy is open in its place.
    expect(view.queryByTestId("review-empty")).toBeNull();
    expect(view.getByTestId("review-line").textContent).toBe("All inside the agent's own copy of the repo.");
  });

  it("says where an agent's edits go when no copy of the repo has changes yet", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
    vi.spyOn(api, "gitDiff").mockResolvedValue([]);

    const view = await mounted();
    await waitFor(() => expect(view.queryByTestId("review-empty")).toBeTruthy());

    const said = view.getByTestId("review-empty").textContent ?? "";
    expect(said).toContain("No uncommitted changes in your project directory.");
    expect(said).toContain("No copy of the repo listed here has any either.");
    // A Task's branch is not a Thread's, so its copy is never in the list this reads.
    expect(said).toContain("A Task's copy is not in this list");
    expect(said).toContain("Tervin never commits on your behalf.");
    // The word the reader never sees. It is git's name for the mechanism and it is in the
    // code, in `api.KeptWorktree` and in the one command the leftovers line tells you to
    // type, and not in a sentence about what an agent did.
    expect(said).not.toContain("worktree");
  });

  it("names the branch when the empty checkout is an agent's own", async () => {
    // Reached through a Task's verdict, which opens that Task's copy whether or not it
    // has anything uncommitted.
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([readable({ uncommitted: 0 })]);
    vi.spyOn(api, "gitDiff").mockImplementation(async (_mode, _path, root) =>
      root === WORKTREE ? [] : [fileDiff("README.md")]);
    vi.spyOn(api, "gateList").mockResolvedValue([{
      task: { id: "task_a", key: "task_a", title: "Review task_a", worktree: WORKTREE, branch: "tervin/c0ffee11", thread_id: "thr_c0ffee" },
      thread_live: false, merge_target: "main", gate: null,
    } as never]);

    const view = await mounted();
    fireEvent.click(await view.findByRole("button", { name: "Task awaiting verdict" }));
    fireEvent.click(await view.findByRole("option", { name: "task_a: Review task_a" }));

    await waitFor(() =>
      expect(view.getByTestId("review-detail").textContent).toContain(
        "No uncommitted changes in tervin/c0ffee11.",
      ),
    );
  });
});
