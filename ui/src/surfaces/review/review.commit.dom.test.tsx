/**
 * @vitest-environment jsdom
 *
 * Commit and push, Compare, and edited lines in a diff (#988, #1016).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { DRAFTS } from "../../components/drafts";
import { ReviewSurface } from "./ReviewSurface";
import { useTyped } from "./typed";

const BLOB = "b".repeat(40);
const HEAD = "a".repeat(40);

function file(path: string, blob = BLOB): api.FileDiff {
  return {
    path, old_path: null, kind: "modified", binary: false, added_lines: 1, removed_lines: 1,
    raw_header: [`diff --git a/${path} b/${path}`, `index ${"c".repeat(40)}..${blob} 100644`],
    hunks: [{
      old_start: 1, old_lines: 2, new_start: 1, new_lines: 2, section: null, digest: "d",
      lines: [
        { kind: "context", content: "first", old_lineno: 1, new_lineno: 1 },
        { kind: "removed", content: "old", old_lineno: 2, new_lineno: null },
        { kind: "added", content: "\tnew", old_lineno: null, new_lineno: 2 },
      ],
    }],
  };
}

const AT = "/repo";
const staged: api.CommitView = {
  at: AT,
  branch: "work", head: HEAD, tree: "e".repeat(40), files: [file("a.txt")],
  identity: { name: "Ada", email: "ada@localhost" },
};
const offer: api.PushOffer = {
  branch: "work", head: HEAD, remote: "origin", urls: ["https://example.com/r.git"], address: "1", apart: false, known: null,
  upstream: null, count: 1, commits: ["aaaaaaa mine"], refused: null,
};

beforeEach(() => {
  vi.spyOn(api, "gitDiff").mockResolvedValue([]);
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  vi.spyOn(api, "reviewDeletions").mockRejectedValue(new Error("not asked"));
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
  vi.spyOn(api, "circuitBreakerSession").mockResolvedValue({ kind: "none" });
  vi.spyOn(api, "circuitBreakerPhases").mockResolvedValue([]);
  vi.spyOn(api, "gateList").mockResolvedValue([]);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "overlapReport").mockResolvedValue({ observed_at: "2026-12-10T10:42:00Z", rows: [], unread: [] });
  vi.spyOn(api, "gitConflicts").mockResolvedValue({ checkouts: [], unread: [] });
  vi.spyOn(api, "mergeQueueList").mockResolvedValue({ rows: [], checks: 0, sets: [] });
  vi.spyOn(api, "gitCheckouts").mockResolvedValue([]);
  vi.spyOn(api, "gitBranches").mockResolvedValue([]);
  vi.spyOn(api, "gitCommitOffer").mockResolvedValue(staged);
  vi.spyOn(api, "gitPushOffer").mockResolvedValue({ at: AT, offer, command: "git push -- origin x:refs/heads/work" });
  useWorkspace.setState({ environment: { project_root: AT } as Awaited<ReturnType<typeof api.environment>>, reviewView: "changes", reviewAt: { root: null, path: null }, reviewFile: null, notices: [], dismissedNotices: [], threads: {} });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useTyped.setState({ lines: {}, pulls: {} });
});

const open = async () => {
  const view = render(<ReviewSurface />);
  // From the header, which a clean copy of the repo still has.
  fireEvent.click(await view.findByRole("button", { name: "Commit and push" }));
  await view.findByRole("button", { name: "Push to origin/work" });
  return view;
};

describe("Commit and push", () => {
  it("a_commit_sends_what_was_drawn_with_the_message_and_pushes_nothing", async () => {
    const commit = vi.spyOn(api, "gitCommit").mockResolvedValue({ commit: "f".repeat(40), output: "lint ok", note: null });
    const push = vi.spyOn(api, "gitPush");
    const view = await open();
    expect(view.getByTestId("candidate-file").textContent).toContain("a.txt");
    expect(view.container.textContent).toContain("as Ada");
    const press = view.getByRole("button", { name: "Commit" });
    expect(press).toHaveProperty("disabled", true);
    fireEvent.change(view.getByLabelText("Commit message"), { target: { value: "why" } });
    fireEvent.click(press);
    await waitFor(() => expect(view.container.textContent).toContain("Nothing was pushed."));
    expect(commit).toHaveBeenCalledWith(null, AT, { branch: "work", head: HEAD, tree: staged.tree }, "why");
    expect(view.getByLabelText("What git printed").textContent).toBe("lint ok");
    expect(push).not.toHaveBeenCalled();
  });

  it("a_refused_commit_keeps_the_message_and_shows_gits_words", async () => {
    vi.spyOn(api, "gitCommit").mockRejectedValue({ code: "error", message: "git ended with exit 1 and made no commit. It said:\nno tabs" });
    const view = await open();
    const box = view.getByLabelText("Commit message") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "why" } });
    fireEvent.click(view.getByRole("button", { name: "Commit" }));
    expect((await view.findByRole("alert")).textContent).toContain("no tabs");
    expect(box.value).toBe("why");
  });

  it("a_commit_nobody_could_read_back_is_not_said_to_be_made", async () => {
    vi.spyOn(api, "gitCommit").mockResolvedValue({ commit: null, output: "", note: "Tervin could not tell which commit it made." });
    const view = await open();
    fireEvent.change(view.getByLabelText("Commit message"), { target: { value: "why" } });
    fireEvent.click(view.getByRole("button", { name: "Commit" }));
    expect((await view.findByRole("alert")).textContent).toContain("could not tell");
    expect(view.queryByText(/^Committed/)).toBeNull();
  });

  it("a_remote_fetched_from_elsewhere_is_not_said_to_be_known", async () => {
    vi.spyOn(api, "gitPushOffer").mockResolvedValue({ at: AT, offer: { ...offer, apart: true, known: HEAD }, command: "git push" });
    const view = await open();
    expect(view.getByRole("region", { name: "Push" }).textContent).toContain("this clone cannot say what is there");
  });

  it("a_push_shows_the_remote_and_the_branch_it_creates_before_its_button_and_sends_them_back", async () => {
    const push = vi.spyOn(api, "gitPush").mockResolvedValue({ landed: true, output: "", note: null });
    const view = await open();
    const part = within(view.getByRole("region", { name: "Push" }));
    for (const said of ["has not seen work on origin, so the push creates it", "https://example.com/r.git", "none yet; the push sets it to origin/work", "aaaaaaa mine"]) {
      expect(view.getByRole("region", { name: "Push" }).textContent).toContain(said);
    }
    expect(part.getByTestId("push-command").textContent).toContain("git push -- origin");
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(part.getByRole("button", { name: "Push to origin/work" }));
    await part.findByText(/^Pushed work at aaaaaaaa/);
    expect(push).toHaveBeenCalledWith(null, AT, offer);
  });

  it("a_push_that_did_not_land_is_an_alert_and_offers_nothing_forceful", async () => {
    for (const landed of [false, null]) {
      vi.spyOn(api, "gitPush").mockResolvedValue({ landed, output: "!\t[rejected]", note: "origin rejected it." });
      const view = await open();
      fireEvent.click(view.getByRole("button", { name: "Push to origin/work" }));
      expect((await view.findByRole("alert")).textContent).toContain("origin rejected it.");
      expect(view.queryByText(/^Pushed/)).toBeNull();
      expect(view.queryByRole("button", { name: /force/i })).toBeNull();
      cleanup();
      useWorkspace.setState({ reviewView: "changes" });
    }
  });

  it("a_branch_that_cannot_be_pushed_says_why_and_has_no_button", async () => {
    vi.spyOn(api, "gitPushOffer").mockResolvedValue({ at: AT, offer: { ...offer, refused: "origin has 2 commits that work does not." }, command: "git push" });
    useWorkspace.setState({ reviewView: "commit" });
    const view = render(<ReviewSurface />);
    await view.findByText("origin has 2 commits that work does not.");
    expect(view.queryByRole("button", { name: /^Push/ })).toBeNull();
    expect(view.queryByTestId("push-command")).toBeNull();
  });
});

describe("Compare", () => {
  it("a_typed_name_is_asked_of_the_host_and_its_change_drawn", async () => {
    const compare = vi.spyOn(api, "gitCompare").mockResolvedValue({ with: HEAD, base: HEAD, head: BLOB, files: [file("c.txt")] });
    useWorkspace.setState({ reviewView: "compare" });
    const view = render(<ReviewSurface />);
    fireEvent.change(view.getByLabelText("Branch, tag or commit"), { target: { value: " v1 " } });
    expect(compare).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Compare" }));
    await waitFor(() => expect(view.getByTestId("candidate-file").textContent).toContain("c.txt"));
    expect(compare).toHaveBeenCalledWith(null, "v1");
    expect(view.container.textContent).toContain("since it left v1, at aaaaaaaa");
    // The same name again: it can be another commit by now.
    fireEvent.click(view.getByRole("button", { name: "Compare" }));
    await waitFor(() => expect(compare).toHaveBeenCalledTimes(2));
  });
});

describe("Editing a line", () => {
  const drawn = async () => {
    vi.spyOn(api, "gitDiff").mockImplementation(async () => [file("a.txt")]);
    const view = render(<ReviewSurface />);
    await view.findByRole("button", { name: "Edit line 2" });
    await waitFor(() => expect(view.getByRole("button", { name: "Edit line 2" })).toHaveProperty("disabled", false));
    return view;
  };

  it("a_saved_line_names_the_file_as_it_was_drawn_and_reads_it_again", async () => {
    const edit = vi.spyOn(api, "gitEditLines").mockResolvedValue(undefined);
    const view = await drawn();
    // The new side only: a removed line is in no file.
    expect(view.getAllByRole("button", { name: /^Edit line/ })).toHaveLength(2);
    fireEvent.click(view.getByRole("button", { name: "Edit line 2" }));
    const box = view.getByLabelText("Line 2") as HTMLTextAreaElement;
    expect(box.value).toBe("\tnew");
    const reads = vi.mocked(api.gitDiff).mock.calls.length;
    fireEvent.change(box, { target: { value: "\tnewer" } });
    // Return is a line break here, and ⌘Return the save.
    fireEvent.keyDown(box, { key: "Enter" });
    expect(edit).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    await waitFor(() => expect(view.queryByLabelText("Line 2")).toBeNull());
    expect(edit).toHaveBeenCalledWith("a.txt", BLOB, 2, 1, ["\tnewer"], "/repo", [], undefined);
    expect(vi.mocked(api.gitDiff).mock.calls.length).toBeGreaterThan(reads);
  });

  it("an_open_line_is_taken_up_to_another_and_keeps_what_was_typed_and_the_keyboard", async () => {
    const edit = vi.spyOn(api, "gitEditLines").mockResolvedValue(undefined);
    const view = await drawn();
    fireEvent.click(view.getByRole("button", { name: "Edit line 2" }));
    fireEvent.change(view.getByLabelText("Line 2"), { target: { value: "typed\nand more" } });
    fireEvent.click(view.getByRole("button", { name: "Edit lines 1 to 2" }));
    const box = view.getByLabelText("Lines 1 to 2") as HTMLTextAreaElement;
    expect(box.value).toBe("first\ntyped\nand more");
    expect(document.activeElement).toBe(box);
    // What the change took out is still drawn beside it.
    expect(view.getByTestId("diff").textContent).toContain("old");
    fireEvent.click(view.getByRole("button", { name: "Save lines" }));
    await waitFor(() => expect(edit).toHaveBeenCalledWith("a.txt", BLOB, 1, 2, ["first", "typed", "and more"], "/repo", [], undefined));
  });

  it("an_empty_box_is_an_empty_line_and_removing_is_a_button_of_its_own", async () => {
    const edit = vi.spyOn(api, "gitEditLines").mockResolvedValue(undefined);
    let view = await drawn();
    fireEvent.click(view.getByRole("button", { name: "Edit line 2" }));
    fireEvent.change(view.getByLabelText("Line 2"), { target: { value: "" } });
    fireEvent.click(view.getByRole("button", { name: "Save line" }));
    await waitFor(() => expect(edit).toHaveBeenLastCalledWith("a.txt", BLOB, 2, 1, [""], "/repo", [], undefined));
    cleanup();
    view = await drawn();
    fireEvent.click(view.getByRole("button", { name: "Edit line 2" }));
    fireEvent.click(view.getByRole("button", { name: "Remove line" }));
    await waitFor(() => expect(edit).toHaveBeenLastCalledWith("a.txt", BLOB, 2, 1, [], "/repo", [], undefined));
  });

  it("the_host_is_told_which_files_the_file_panel_holds_unsaved", async () => {
    const edit = vi.spyOn(api, "gitEditLines").mockResolvedValue(undefined);
    DRAFTS.set("/repo/b.txt", "half a thought");
    try {
      const view = await drawn();
      fireEvent.click(view.getByRole("button", { name: "Edit line 2" }));
      fireEvent.click(view.getByRole("button", { name: "Save line" }));
      await waitFor(() => expect(edit).toHaveBeenCalledWith("a.txt", BLOB, 2, 1, ["\tnew"], "/repo", ["/repo/b.txt"], undefined));
    } finally {
      DRAFTS.clear();
    }
  });

  it("nothing_can_be_typed_after_the_save_until_it_is_answered", async () => {
    let answer = () => {};
    vi.spyOn(api, "gitEditLines").mockImplementation(() => new Promise<void>((done) => { answer = done; }));
    const view = await drawn();
    fireEvent.click(view.getByRole("button", { name: "Edit line 2" }));
    fireEvent.click(view.getByRole("button", { name: "Save line" }));
    await waitFor(() => expect(view.getByLabelText("Line 2")).toHaveProperty("readOnly", true));
    answer();
    await waitFor(() => expect(view.queryByLabelText("Line 2")).toBeNull());
  });

  it("what_is_typed_stays_with_its_own_file_and_its_own_project", async () => {
    vi.spyOn(api, "gitDiff").mockImplementation(async () => [file("a.txt"), file("b.txt")]);
    const view = render(<ReviewSurface />);
    const type = async (text: string) => {
      const edit = await view.findByRole("button", { name: "Edit line 2" });
      await waitFor(() => expect(edit).toHaveProperty("disabled", false));
      fireEvent.click(edit);
      fireEvent.change(view.getByLabelText("Line 2"), { target: { value: text } });
    };
    await type("for a");
    useWorkspace.setState({ reviewFile: "b.txt" });
    await waitFor(() => expect(view.queryByLabelText("Line 2")).toBeNull());
    await type("for b");
    useWorkspace.setState({ reviewFile: "a.txt" });
    await waitFor(() => expect((view.getByLabelText("Line 2") as HTMLTextAreaElement).value).toBe("for a"));
    // A clone with the same file in the same state.
    useWorkspace.setState({ environment: { project_root: "/clone" } as Awaited<ReturnType<typeof api.environment>> });
    await view.findByRole("button", { name: "Edit line 2" });
    expect(view.queryByLabelText("Line 2")).toBeNull();
    expect(view.container.textContent).not.toContain("for a");
  });

  it("what_was_typed_for_lines_that_changed_since_is_kept_on_screen_until_it_is_let_go", async () => {
    const edit = vi.spyOn(api, "gitEditLines");
    const view = await drawn();
    fireEvent.click(view.getByRole("button", { name: "Edit line 2" }));
    fireEvent.change(view.getByLabelText("Line 2"), { target: { value: "mine" } });
    vi.mocked(api.gitDiff).mockImplementation(async () => [file("a.txt", "d".repeat(40))]);
    fireEvent.click(view.getByRole("button", { name: "Refresh" }));
    const kept = await view.findByRole("group", { name: "What you typed" });
    expect(kept.textContent).toContain("mine");
    expect(view.queryByLabelText("Line 2")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Discard it" }));
    await waitFor(() => expect(view.getByRole("button", { name: "Edit line 2" })).toBeTruthy());
    expect(edit).not.toHaveBeenCalled();
  });

  it("a_refused_edit_says_so_and_keeps_what_was_typed", async () => {
    vi.spyOn(api, "gitEditLines").mockRejectedValue({ code: "error", message: "The file changed after Review read it, so nothing was applied." });
    const view = await drawn();
    fireEvent.click(view.getByRole("button", { name: "Edit line 2" }));
    fireEvent.change(view.getByLabelText("Line 2"), { target: { value: "mine" } });
    fireEvent.click(view.getByRole("button", { name: "Save line" }));
    await waitFor(() => expect(view.container.textContent).toContain("Line 2 of a.txt was not saved."));
    expect((view.getByLabelText("Line 2") as HTMLTextAreaElement).value).toBe("mine");
    fireEvent.keyDown(view.getByLabelText("Line 2"), { key: "Escape" });
    expect(view.queryByLabelText("Line 2")).toBeNull();
  });
});
