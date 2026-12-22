/**
 * @vitest-environment jsdom
 *
 * A comment on a diff line, sent to the Thread that wrote the change (spec 043 US1).
 *
 * The claims are about what leaves the window on Send: one `thread_send` whose text is the
 * comments, each beside the line it names, and whose attachments are the hunks those comments
 * sit on, each once, and nothing else of the change set. A comment whose hunk has changed since
 * is not sent as if it still applied, and with no Thread to send to the tray says so instead of
 * promising a later delivery.
 *
 * What is stubbed is the IPC boundary. The host half, that a diff attachment reaches a real
 * agent over a real pipe as its patch and nothing more, is
 * `a_diff_attachment_reaches_the_agent_as_its_patch_and_nothing_else` in
 * `crates/agent-runtime/tests/acp_session.rs`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor, within, type RenderResult } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { ReviewSurface } from "./ReviewSurface";

const WORKTREE = "/Users/x/Library/Application Support/tervin/worktrees/thr_c0ffee";
const THREAD = "thr_c0ffee";

const line = (kind: api.DiffLine["kind"], content: string, old: number | null, now: number | null): api.DiffLine =>
  ({ kind, content, old_lineno: old, new_lineno: now });

/** Two hunks in one file: the first is commented on, the second never is. */
function twoHunks(first = "let a = 2;"): api.FileDiff {
  return {
    path: "src/lib.rs",
    old_path: null,
    kind: "modified",
    binary: false,
    added_lines: 2,
    removed_lines: 2,
    raw_header: ["diff --git a/src/lib.rs b/src/lib.rs"],
    hunks: [
      {
        digest: "d41", old_start: 1, old_lines: 2, new_start: 1, new_lines: 2, section: null,
        lines: [
          line("removed", "let a = 1;", 1, null),
          line("added", first, null, 1),
          line("context", "let b = 0;", 2, 2),
        ],
      },
      {
        digest: "d49", old_start: 40, old_lines: 1, new_start: 40, new_lines: 1, section: "fn far_away()",
        lines: [
          line("removed", "SECRET_OLD", 40, null),
          line("added", "SECRET_NEW", null, 40),
        ],
      },
    ],
  };
}

function runningThread(): ThreadView {
  return {
    id: THREAD,
    profileId: "claude",
    runtimeId: "claude-code",
    title: "Fix the parser",
    state: "working",
    events: [],
    capabilities: null,
    permissions: null,
    info: null,
    placement: {
      kind: "isolated",
      worktree: { path: WORKTREE, cwd: WORKTREE, repo: "/Users/x/proj", branch: "tervin/c0ffee11" },
      tier: "worktree",
    },
  } as unknown as ThreadView;
}

let diff: api.FileDiff;

const FIRST_HUNK = "@@ -1,2 +1,2 @@\n-let a = 1;\n+let a = 2;\n let b = 0;";
let saved = 0;
const kept = (comments: api.LineComment[], task_id = "task_a") => ({ task_id, comments });
function stored(line: number, text: string, side: "new" | "old" = "new"): api.LineComment {
  return { id: `cmt_${++saved}`, task_id: "task_a", path: "src/lib.rs", side, line, patch: FIRST_HUNK, text,
    created_at: "2026-12-18T09:41:00Z" };
}

beforeEach(() => {
  diff = twoHunks();
  saved = 0;
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  vi.spyOn(api, "gateList").mockResolvedValue([]);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([
    { path: WORKTREE, branch: "tervin/c0ffee11", in_use: true, uncommitted: 1 },
  ]);
  vi.spyOn(api, "gitDiff").mockImplementation(async (_mode, _path, root) => (root === WORKTREE ? [diff] : []));
  vi.spyOn(api, "threadSend").mockResolvedValue([]);
  // No Task holds the checkout unless a test says one does: the comments are the window's.
  vi.spyOn(api, "commentList").mockResolvedValue(null);
  vi.spyOn(api, "commentSave").mockImplementation(async (_tree, d) => stored(d.line, d.text, d.side));
  vi.spyOn(api, "commentDelete").mockResolvedValue(true);
  useWorkspace.setState({
    reviewFile: null,
    notices: [],
    dismissedNotices: [],
    threads: { [THREAD]: runningThread() },
    agents: { profiles: [{ id: "claude", name: "Claude Code" }] } as unknown as api.AgentsOverview,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Mount Review and wait for the agent's change set to be on screen. */
async function mounted(): Promise<RenderResult> {
  const view = render(<ReviewSurface />);
  await waitFor(() => expect(view.queryByRole("button", { name: "Comment on new line 1" })).toBeTruthy());
  return view;
}

/** Add stays disabled until the kept comments were read, and the diff can be drawn before that. */
async function addComment(view: RenderResult) {
  const add = within(view.getByTestId("review-comments")).getByRole("button", { name: "Add comment" }) as HTMLButtonElement;
  await waitFor(() => expect(add.disabled).toBe(false));
  fireEvent.click(add);
}

async function comment(view: RenderResult, button: string, text: string) {
  fireEvent.click(view.getByRole("button", { name: button }));
  const tray = within(view.getByTestId("review-comments"));
  fireEvent.change(tray.getByRole("textbox"), { target: { value: text } });
  await addComment(view);
}

/** The agent's change set is a Task's, waiting in Review for a verdict. */
function inReview() {
  const task: api.Task = {
    id: "task_a", project_root: "/Users/x/proj", spec_id: null, key: "T-1", title: "Fix the parser",
    body: "", status: "in_review", role_id: null, execution_mode: "single_agent", isolation: "worktree",
    branch: "tervin/c0ffee11", worktree: WORKTREE, port: null, thread_id: THREAD,
    created_at: "2026-12-18T00:00:00Z", updated_at: "2026-12-18T00:00:00Z", archived_at: null,
  };
  vi.mocked(api.gateList).mockResolvedValue([{ task, thread_live: true, merge_target: "main", role_name: null,
    role_colour: null, runtime_name: null, runtime_source: null, tests: null, tests_command: null, gate: null }]);
  vi.spyOn(api, "prStatus").mockResolvedValue({ read_at: "2026-12-18T09:41:00Z", repo: null, branch: null,
    local_head: null, pushed_head: null, recorded: null, absent: "No origin.", problem: null, create: null,
    pull_request: null, finished: false });
  vi.spyOn(api, "orbitRuns").mockResolvedValue([]);
  vi.spyOn(api, "taskVerdict").mockResolvedValue({ ...task, status: "in_progress" });
}

async function chooseTask(view: RenderResult) {
  fireEvent.click(await view.findByRole("button", { name: "Task awaiting verdict" }));
  fireEvent.click(await view.findByRole("option", { name: "T-1: Fix the parser" }));
}

describe("a comment on a diff line", () => {
  it("a_comment_is_addressed_to_the_line_it_was_written_on", async () => {
    const view = await mounted();
    fireEvent.click(view.getByRole("button", { name: "Comment on old line 1" }));
    const tray = within(view.getByTestId("review-comments"));
    expect(tray.getByLabelText("Comment on src/lib.rs:1 (old)")).toBeTruthy();
    fireEvent.change(tray.getByRole("textbox"), { target: { value: "Why was this removed?" } });
    await addComment(view);

    const row = within(view.getByTestId("review-comment"));
    expect(row.getByText("src/lib.rs:1 (old)")).toBeTruthy();
    expect(row.getByText("Why was this removed?")).toBeTruthy();
  });

  it("send_delivers_exactly_the_comments_in_the_tray_and_only_their_hunks", async () => {
    const view = await mounted();
    await comment(view, "Comment on new line 1", "Use a constant.");
    await comment(view, "Comment on new line 2", "And here.");
    fireEvent.click(within(view.getByTestId("review-comments")).getByRole("button", { name: "Send 2 comments to Claude Code" }));
    await waitFor(() => expect(api.threadSend).toHaveBeenCalledTimes(1));

    const [thread, content, attachments] = vi.mocked(api.threadSend).mock.calls[0]!;
    expect(thread).toBe(THREAD);
    expect(content).toBe([
      "Review comments on your change, each on the line it names. The hunk each was written on is attached.",
      "",
      "src/lib.rs:1 (new): Use a constant.",
      "src/lib.rs:2 (new): And here.",
    ].join("\n"));
    // Two comments on one hunk attach it once; the hunk nobody commented on is not sent.
    expect(attachments).toEqual([{
      kind: "diff",
      path: "src/lib.rs",
      patch: "@@ -1,2 +1,2 @@\n-let a = 1;\n+let a = 2;\n let b = 0;",
    }]);
    expect(JSON.stringify(vi.mocked(api.threadSend).mock.calls)).not.toContain("SECRET");
  });

  it("the_tray_says_sent_to_runtime_at_a_time", async () => {
    const view = await mounted();
    await comment(view, "Comment on new line 1", "Use a constant.");
    fireEvent.click(within(view.getByTestId("review-comments")).getByRole("button", { name: "Send 1 comment to Claude Code" }));

    await waitFor(() => expect(view.getByRole("status").textContent).toMatch(/^Sent 1 comment to Claude Code at \d\d:\d\d\.$/));
    // Sent comments leave the tray; the line that says so stays.
    expect(view.queryByTestId("review-comment")).toBeNull();
  });

  it("a_comment_whose_line_moved_is_marked_written_against_an_earlier_diff_and_asked_about", async () => {
    const view = await mounted();
    await comment(view, "Comment on new line 1", "Use a constant.");
    // The agent edits the line; Review reads the change set again.
    diff = twoHunks("let a = 3;");
    fireEvent.click(view.getByRole("button", { name: /^Refresh/ }));
    await waitFor(() => expect(view.getByText(/Written against an earlier diff/)).toBeTruthy());

    const tray = within(view.getByTestId("review-comments"));
    const send = tray.getByRole("button", { name: "Send 0 comments to Claude Code" });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    expect(tray.getByText("Every comment here was written against an earlier diff. Include one to send it.")).toBeTruthy();

    fireEvent.click(tray.getByRole("checkbox", { name: "Include it when sending" }));
    fireEvent.click(tray.getByRole("button", { name: "Send 1 comment to Claude Code" }));
    await waitFor(() => expect(api.threadSend).toHaveBeenCalledTimes(1));
    const [, content, attachments] = vi.mocked(api.threadSend).mock.calls[0]!;
    expect(content).toContain("src/lib.rs:1 (new), written against an earlier diff: Use a constant.");
    // The hunk it was written on, not the one on screen now.
    expect(JSON.stringify(attachments)).toContain("+let a = 2;");
  });

  it("a_comment_stays_current_when_only_another_hunk_of_its_file_changed", async () => {
    const view = await mounted();
    await comment(view, "Comment on new line 1", "Use a constant.");
    // Another hunk was accepted: every digest of the file moves, and these lines did not.
    diff = { ...twoHunks(), hunks: twoHunks().hunks.map((h) => ({ ...h, digest: `${h.digest}-after` })) };
    fireEvent.click(view.getByRole("button", { name: /^Refresh/ }));
    await waitFor(() => expect(api.gitDiff).toHaveBeenCalledTimes(4));

    expect(view.queryByText(/Written against an earlier diff/)).toBeNull();
    expect(within(view.getByTestId("review-comments")).getByRole("button", { name: "Send 1 comment to Claude Code" })).toBeTruthy();
  });

  it("a_comment_on_a_file_renamed_since_is_matched_by_its_old_path", async () => {
    const view = await mounted();
    await comment(view, "Comment on new line 1", "Use a constant.");
    // The agent renames the file and leaves the hunk as it was: the comment still applies.
    diff = { ...twoHunks(), path: "src/core.rs", old_path: "src/lib.rs", kind: "renamed" };
    fireEvent.click(view.getByRole("button", { name: /^Refresh/ }));
    await waitFor(() => expect(view.getAllByText("src/core.rs").length).toBeGreaterThan(0));

    expect(view.queryByText(/Written against an earlier diff/)).toBeNull();
    fireEvent.click(within(view.getByTestId("review-comments")).getByRole("button", { name: "Send 1 comment to Claude Code" }));
    await waitFor(() => expect(api.threadSend).toHaveBeenCalledTimes(1));
  });

  it("with_no_thread_to_send_to_send_says_why_and_the_comments_are_held_for_the_visit", async () => {
    useWorkspace.setState({ threads: {} });
    vi.mocked(api.threadWorktrees).mockResolvedValue([]);
    vi.mocked(api.gitDiff).mockImplementation(async (_mode, _path, root) => (root === undefined ? [diff] : []));
    const view = await mounted();
    await comment(view, "Comment on new line 1", "Use a constant.");

    const tray = within(view.getByTestId("review-comments"));
    expect((tray.getByRole("button", { name: "Send comments" }) as HTMLButtonElement).disabled).toBe(true);
    expect(tray.getByText(/no Thread wrote it to send to/)).toBeTruthy();
    expect(tray.getByText("Comments are held in this window until you leave Review or switch projects. They are not saved on the Task.")).toBeTruthy();
    expect(api.threadSend).not.toHaveBeenCalled();
  });

  it("a_comment_on_a_tasks_checkout_is_kept_on_the_task_and_drawn_again_on_the_next_visit", async () => {
    vi.mocked(api.commentList).mockResolvedValue(kept([stored(1, "Written yesterday.")]));
    const view = await mounted();
    await waitFor(() => expect(view.getByText("Written yesterday.")).toBeTruthy());
    expect(api.commentList).toHaveBeenCalledWith(WORKTREE);

    await comment(view, "Comment on old line 1", "Why was this removed?");
    await waitFor(() => expect(api.commentSave).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.commentSave).mock.calls[0]).toEqual([WORKTREE,
      { path: "src/lib.rs", side: "old", line: 1, patch: FIRST_HUNK, text: "Why was this removed?" }]);
    await waitFor(() => expect(view.getAllByTestId("review-comment")).toHaveLength(2));
    const tray = within(view.getByTestId("review-comments"));
    expect(tray.getByText("Comments are kept on the Task until they are sent.")).toBeTruthy();

    fireEvent.click(within(view.getAllByTestId("review-comment")[0]!).getByRole("button", { name: /Remove/ }));
    await waitFor(() => expect(api.commentDelete).toHaveBeenCalledWith(WORKTREE, "cmt_1"));
    await waitFor(() => expect(view.getAllByTestId("review-comment")).toHaveLength(1));
  });

  it("with_no_thread_to_prompt_the_comments_are_kept_on_the_task_and_said_to_be_waiting", async () => {
    useWorkspace.setState({ threads: {} });
    vi.mocked(api.commentList).mockResolvedValue(kept([stored(1, "Use a constant.")]));
    const view = await mounted();
    await waitFor(() => expect(view.getByText("Use a constant.")).toBeTruthy());

    const tray = within(view.getByTestId("review-comments"));
    expect((tray.getByRole("button", { name: "Send comments" }) as HTMLButtonElement).disabled).toBe(true);
    expect(tray.getByText("Comments are kept on the Task until they are sent. Send back carries them with its note.")).toBeTruthy();
    expect(api.threadSend).not.toHaveBeenCalled();
  });

  it("a_sent_comment_leaves_the_task_once_the_thread_has_it", async () => {
    vi.mocked(api.commentList).mockResolvedValue(kept([stored(1, "Use a constant.")]));
    const view = await mounted();
    await waitFor(() => expect(view.getByText("Use a constant.")).toBeTruthy());
    fireEvent.click(within(view.getByTestId("review-comments")).getByRole("button", { name: "Send 1 comment to Claude Code" }));

    await waitFor(() => expect(api.commentDelete).toHaveBeenCalledWith(WORKTREE, "cmt_1"));
    expect(vi.mocked(api.threadSend).mock.invocationCallOrder[0]!)
      .toBeLessThan(vi.mocked(api.commentDelete).mock.invocationCallOrder[0]!);
    expect(vi.mocked(api.threadSend).mock.calls[0]![2]).toEqual([{ kind: "diff", path: "src/lib.rs", patch: FIRST_HUNK }]);
  });

  it("a_comment_that_could_not_be_kept_says_so_and_stays_in_the_draft", async () => {
    vi.mocked(api.commentList).mockResolvedValue(kept([]));
    vi.mocked(api.commentSave).mockRejectedValue({ code: "board_unreadable", message: "The board is locked." });
    const view = await mounted();
    await waitFor(() => expect(api.commentList).toHaveBeenCalled());
    await comment(view, "Comment on new line 1", "Use a constant.");

    await waitFor(() => expect(view.getByText(/The comment was not kept: .*The board is locked/)).toBeTruthy());
    expect(view.queryByTestId("review-comment")).toBeNull();
    expect((within(view.getByTestId("review-comments")).getByRole("textbox") as HTMLInputElement).value).toBe("Use a constant.");
  });

  it("send_back_with_a_note_and_comments_sends_both_in_one_prompt", async () => {
    inReview();
    vi.mocked(api.commentList).mockResolvedValue(kept([stored(1, "Use a constant.")]));
    const view = await mounted();
    await chooseTask(view);
    await waitFor(() => expect(view.getByText("Use a constant.")).toBeTruthy());

    fireEvent.change(view.getByLabelText("Verdict note"), { target: { value: "Two things before this lands." } });
    fireEvent.click(view.getByRole("button", { name: "Send back" }));
    await waitFor(() => expect(api.taskVerdict).toHaveBeenCalledTimes(1));

    const [id, verdict, note] = vi.mocked(api.taskVerdict).mock.calls[0]!;
    expect([id, verdict]).toEqual(["task_a", "send_back"]);
    expect(note).toBe([
      "Two things before this lands.",
      "",
      "Review comments on your change, each on the line it names, with the hunk it was written on:",
      "",
      "src/lib.rs:1 (new): Use a constant.",
      "```diff",
      FIRST_HUNK,
      "```",
    ].join("\n"));
    expect(note).not.toContain("SECRET");
    expect(api.threadSend).not.toHaveBeenCalled();
    await waitFor(() => expect(api.commentDelete).toHaveBeenCalledWith(WORKTREE, "cmt_1"));
  });

  it("the_note_sentence_no_longer_says_only_this_note_is_sent", async () => {
    inReview();
    const view = await mounted();
    await chooseTask(view);
    expect(view.queryByText(/Only this note is sent/)).toBeNull();
    expect(view.getByText("Required for Send back and Reject. Send back sends this note, with the comments on its change set, as the next prompt.")).toBeTruthy();
  });

  it("send_back_carries_only_comments_kept_on_the_task_it_answers_and_says_how_many", async () => {
    inReview();
    vi.mocked(api.commentList).mockResolvedValue(kept([stored(1, "Use a constant.")]));
    const view = await mounted();
    await chooseTask(view);
    await waitFor(() => expect(view.getByText("Send back carries 1 comment from the tray below with the note, each with its hunk.")).toBeTruthy());
  });

  it("send_back_carries_nothing_when_the_comments_are_another_tasks", async () => {
    inReview();
    vi.mocked(api.commentList).mockResolvedValue(kept([stored(1, "Use a constant.")], "task_other"));
    const view = await mounted();
    await chooseTask(view);
    await waitFor(() => expect(view.getByText("Use a constant.")).toBeTruthy());
    expect(view.queryByText(/^Send back carries/)).toBeNull();
    fireEvent.change(view.getByLabelText("Verdict note"), { target: { value: "Fix it." } });
    fireEvent.click(view.getByRole("button", { name: "Send back" }));
    await waitFor(() => expect(api.taskVerdict).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.taskVerdict).mock.calls[0]![2]).toBe("Fix it.");
    expect(api.commentDelete).not.toHaveBeenCalled();
  });

  it("a_comment_waits_for_the_tasks_comments_to_be_read_before_it_can_be_added", async () => {
    let answer!: (found: { task_id: string; comments: api.LineComment[] }) => void;
    vi.mocked(api.commentList).mockReturnValue(new Promise((done) => { answer = done; }));
    const view = await mounted();
    fireEvent.click(view.getByRole("button", { name: "Comment on new line 1" }));
    const tray = within(view.getByTestId("review-comments"));
    fireEvent.change(tray.getByRole("textbox"), { target: { value: "Use a constant." } });
    expect((tray.getByRole("button", { name: "Add comment" }) as HTMLButtonElement).disabled).toBe(true);
    expect(tray.getByText("Reading the comments kept on this Task.")).toBeTruthy();

    answer(kept([]));
    await waitFor(() => expect((tray.getByRole("button", { name: "Add comment" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(tray.getByRole("button", { name: "Add comment" }));
    await waitFor(() => expect(api.commentSave).toHaveBeenCalledTimes(1));
  });

  it("a_comment_being_removed_is_not_carried_by_send_back", async () => {
    inReview();
    vi.mocked(api.commentList).mockResolvedValue(kept([stored(1, "Use a constant."), stored(2, "Keep this.")]));
    vi.mocked(api.commentDelete).mockReturnValue(new Promise(() => {}));
    const view = await mounted();
    await chooseTask(view);
    await waitFor(() => expect(view.getAllByTestId("review-comment")).toHaveLength(2));
    fireEvent.click(within(view.getAllByTestId("review-comment")[0]!).getByRole("button", { name: /Remove/ }));
    await waitFor(() => expect(view.getAllByTestId("review-comment")).toHaveLength(1));

    fireEvent.change(view.getByLabelText("Verdict note"), { target: { value: "Fix it." } });
    fireEvent.click(view.getByRole("button", { name: "Send back" }));
    await waitFor(() => expect(api.taskVerdict).toHaveBeenCalledTimes(1));
    const note = vi.mocked(api.taskVerdict).mock.calls[0]![2]!;
    expect(note).toContain("Keep this.");
    expect(note).not.toContain("Use a constant.");
  });

  it("send_back_carries_nothing_while_the_tray_is_not_on_screen", async () => {
    inReview();
    vi.mocked(api.commentList).mockResolvedValue(kept([stored(1, "Use a constant.")]));
    vi.mocked(api.gitDiff).mockImplementation(async (_mode, _path, root) => {
      if (root === WORKTREE) return [diff];
      throw new Error("not a git repository");
    });
    const view = render(<ReviewSurface />);
    await chooseTask(view);
    await waitFor(() => expect(view.getByText("The diff could not be read.")).toBeTruthy());
    fireEvent.change(view.getByLabelText("Verdict note"), { target: { value: "Fix it." } });
    fireEvent.click(view.getByRole("button", { name: "Send back" }));
    await waitFor(() => expect(api.taskVerdict).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.taskVerdict).mock.calls[0]![2]).toBe("Fix it.");
  });
});
