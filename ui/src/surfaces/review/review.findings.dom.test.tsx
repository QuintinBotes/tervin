/**
 * @vitest-environment jsdom
 *
 * Outside reviewers on a change set (spec 043 US2). The claims are about the sheet, which says
 * what goes to which program, the text Run hands over, and how a finding is drawn: as the
 * reviewer's claim, a candidate until the person verifies it, and only then offered to the
 * comment tray. The host half, a real `/bin/sh` reviewer over real pipes, is
 * `crates/tervin-app/tests/review_findings.rs`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, within, type RenderResult } from "@testing-library/react";
import * as api from "../../lib/api";
import * as pane from "../../components/TerminalPane";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { ReviewSurface } from "./ReviewSurface";
import { markOf, payloadOf } from "./useFindings";

const WORKTREE = "/Users/x/Library/Application Support/tervin/worktrees/thr_c0ffee";
const THREAD = "thr_c0ffee";
const PARTNER: api.Reviewer = { name: "partner", command: ["/opt/bin/partner", "--json", "two words"] };

const line = (kind: api.DiffLine["kind"], content: string, old: number | null, now: number | null): api.DiffLine =>
  ({ kind, content, old_lineno: old, new_lineno: now });

function fileDiff(first = "let a = 2;"): api.FileDiff {
  return {
    path: "src/lib.rs", old_path: "src/lib.rs", kind: "modified", binary: false, added_lines: 1, removed_lines: 1,
    raw_header: ["diff --git a/src/lib.rs b/src/lib.rs", "--- a/src/lib.rs", "+++ b/src/lib.rs"],
    hunks: [{
      digest: "d41", old_start: 1, old_lines: 2, new_start: 1, new_lines: 2, section: null,
      lines: [line("removed", "let a = 1;", 1, null), line("added", first, null, 1), line("context", "let b = 0;", 2, 2)],
    }],
  };
}

function answer(over: Partial<api.ReviewerRun> = {}): api.ReviewerRun {
  return {
    run_id: "x", reviewer: "partner", command: PARTNER.command, input_written: { complete: true, bytes: 10 },
    exit: { code: 0, signal: null }, outcome: "completed", stderr_tail: "",
    read: { kind: "findings", reviewer: { name: "stack-partner", version: null, run_id: null }, head: "0123456789abcdef",
      not_drawn: 0, findings: [{ id: null, path: "src/lib.rs", line: 1, end_line: null, side: "new", severity: "high",
        text: "Off by one.", failing_case: "cargo test parse", evidence: null, cut: [] }] },
    kept: [], not_kept: "No one unfinished Task on this project's board holds this change set, so these findings are held for this visit only.",
    ...over,
  };
}

/** The hunk `fileDiff()` draws, as the host keeps it. */
const HUNK = "@@ -1,2 +1,2 @@\n-let a = 1;\n+let a = 2;\n let b = 0;";

function held(id: string, over: Partial<api.KeptFinding> = {}): api.KeptFinding {
  return {
    id, task_id: "tsk_1", run_id: "rv-old-1", reviewer: "partner", head: "0123456789abcdef", patch: HUNK, not_drawn: 0,
    diff_mark: markOf(payloadOf([fileDiff()])),
    finding: { id: null, path: "src/lib.rs", line: 1, end_line: null, side: "new", severity: null, text: `Text of ${id}.`,
      failing_case: null, evidence: null, cut: [] },
    state: "candidate", judged_by: null, judged_at: null, created_at: "2026-12-20T09:41:00Z", ...over,
  };
}

let diff: api.FileDiff;

beforeEach(() => {
  diff = fileDiff();
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  vi.spyOn(api, "gateList").mockResolvedValue([]);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([{ path: WORKTREE, branch: "tervin/c0ffee11", in_use: true, uncommitted: 1 }]);
  vi.spyOn(api, "gitDiff").mockImplementation(async (_mode, _path, root) => (root === WORKTREE ? [diff] : []));
  vi.spyOn(api, "threadSend").mockResolvedValue([]);
  vi.spyOn(api, "commentList").mockResolvedValue(null);
  vi.spyOn(api, "reviewerList").mockResolvedValue({ file: "/Users/x/.config/tervin/reviewers.toml", reviewers: [PARTNER], tools: [], problem: null });
  vi.spyOn(api, "reviewerRun").mockResolvedValue(answer());
  vi.spyOn(api, "reviewerStop").mockResolvedValue(true);
  vi.spyOn(api, "findingList").mockResolvedValue(null);
  vi.spyOn(api, "findingJudge").mockRejectedValue(new Error("not expected"));
  useWorkspace.setState({
    reviewFile: null, notices: [], dismissedNotices: [],
    threads: { [THREAD]: { id: THREAD, profileId: "claude", runtimeId: "claude-code", title: "Fix", state: "working",
      events: [], placement: { kind: "isolated", worktree: { path: WORKTREE, cwd: WORKTREE, repo: "/Users/x/proj",
        branch: "tervin/c0ffee11" }, tier: "worktree" } } as unknown as ThreadView },
    agents: { profiles: [{ id: "claude", name: "Claude Code" }] } as unknown as api.AgentsOverview,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function mounted(): Promise<RenderResult> {
  const view = render(<ReviewSurface />);
  await waitFor(() => expect(view.getByRole("button", { name: "Review with partner" })).toBeTruthy());
  return view;
}

async function ran(view: RenderResult) {
  fireEvent.click(view.getByRole("button", { name: "Review with partner" }));
  fireEvent.click(within(view.getByTestId("reviewer-sheet")).getByRole("button", { name: "Run" }));
  await waitFor(() => expect(api.reviewerRun).toHaveBeenCalledTimes(1));
}

describe("outside reviewers", () => {
  it("the_sheet_says_sends_this_diff_to_the_command_and_that_it_may_send_it_elsewhere", async () => {
    const view = await mounted();
    fireEvent.click(view.getByRole("button", { name: "Review with partner" }));
    const sheet = within(view.getByTestId("reviewer-sheet"));
    expect(sheet.getByText("Sends this diff (1 file) to /opt/bin/partner. That program may send it elsewhere.")).toBeTruthy();
    // Each argument drawn on its own, so "two words" is visibly one.
    expect(within(sheet.getByLabelText("Arguments")).getAllByText(/.+/).map((e) => e.textContent))
      .toEqual(["/opt/bin/partner", "--json", "two words"]);
    expect(within(sheet.getByLabelText("Files sent")).getByText("src/lib.rs")).toBeTruthy();
    expect(sheet.getByText(`In ${WORKTREE}`)).toBeTruthy();
    // The whole of what Run sends is on the sheet, staged hunks Review does not draw included.
    const shown = sheet.getByTestId("reviewer-payload").textContent;
    expect(api.reviewerRun).not.toHaveBeenCalled();

    fireEvent.click(sheet.getByRole("button", { name: "Run" }));
    await waitFor(() => expect(api.reviewerRun).toHaveBeenCalledTimes(1));
    const [runId, name, command, root, input] = vi.mocked(api.reviewerRun).mock.calls[0]!;
    expect(runId).toMatch(/^[A-Za-z0-9-]{1,64}$/);
    expect([name, command, root]).toEqual(["partner", PARTNER.command, WORKTREE]);
    expect(input).toBe([
      "diff --git a/src/lib.rs b/src/lib.rs", "--- a/src/lib.rs", "+++ b/src/lib.rs",
      "@@ -1,2 +1,2 @@", "-let a = 1;", "+let a = 2;", " let b = 0;", "",
    ].join("\n"));
    expect(shown).toBe(input);
  });

  it("a_running_reviewer_shows_elapsed_time_and_stop_and_no_bar", async () => {
    vi.mocked(api.reviewerRun).mockReturnValue(new Promise(() => {}));
    const view = await mounted();
    await ran(view);
    const run = within(view.getByTestId("reviewer-run"));
    expect(run.getByRole("status").textContent).toMatch(/^Running for 0:0\d$/);
    expect(view.queryByRole("progressbar")).toBeNull();
    fireEvent.click(run.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(api.reviewerStop).toHaveBeenCalledWith(vi.mocked(api.reviewerRun).mock.calls[0]![0]));
  });

  it("a_finding_row_names_its_reviewer_in_tervins_words", async () => {
    const view = await mounted();
    await ran(view);
    const run = within(await view.findByTestId("reviewer-run"));
    await waitFor(() => expect(run.getByText("Off by one.")).toBeTruthy());
    const id = vi.mocked(api.reviewerRun).mock.calls[0]![0];
    // Filed under the configured name, not the name the reviewer gives itself.
    expect(run.getByText(`per partner, run ${id}`)).toBeTruthy();
    expect(run.queryByText(/stack-partner/)).toBeNull();
    expect(run.getByText("high")).toBeTruthy();
    expect(run.getByText("src/lib.rs:1 (new)")).toBeTruthy();
    expect(run.getByText("Per partner, it read 01234567.")).toBeTruthy();
    expect(run.getByText("Candidate: the reviewer's claim, not verified")).toBeTruthy();
  });

  it("a_candidate_finding_is_never_offered_to_send_back", async () => {
    const view = await mounted();
    await ran(view);
    const finding = within(await view.findByTestId("reviewer-finding"));
    expect(finding.queryByRole("button", { name: "Comment with it" })).toBeNull();

    fireEvent.click(finding.getByRole("button", { name: "Verify" }));
    expect(finding.getByText(/^Verified by you at \d\d:\d\d$/)).toBeTruthy();
    fireEvent.click(finding.getByRole("button", { name: "Comment with it" }));
    // Into the tray as a draft on its line, for the person to Add and Send; nothing is sent.
    const tray = within(view.getByTestId("review-comments"));
    expect(tray.getByLabelText("Comment on src/lib.rs:1 (new)")).toBeTruthy();
    expect((tray.getByRole("textbox") as HTMLInputElement).value).toBe("Per partner: Off by one.");
    expect(api.threadSend).not.toHaveBeenCalled();
  });

  it("a_non_zero_exit_says_exit_n_with_its_stderr_and_draws_no_finding", async () => {
    vi.mocked(api.reviewerRun).mockResolvedValue(answer({ exit: { code: 3, signal: null }, stderr_tail: "model unavailable\n", read: null }));
    const view = await mounted();
    await ran(view);
    const run = within(await view.findByTestId("reviewer-run"));
    await waitFor(() => expect(run.getByText("exit 3. No finding is drawn from partial output.")).toBeTruthy());
    expect(run.getByText("Its last error output: model unavailable")).toBeTruthy();
    expect(view.queryByTestId("reviewer-finding")).toBeNull();
  });

  it("findings_say_the_diff_has_changed_once_it_moves", async () => {
    const view = await mounted();
    await ran(view);
    await waitFor(() => expect(view.getByText("Off by one.")).toBeTruthy());
    expect(view.queryByText("The diff has changed since this review.")).toBeNull();
    diff = fileDiff("let a = 3;");
    fireEvent.click(view.getByRole("button", { name: /^Refresh/ }));
    await waitFor(() => expect(view.getByText("The diff has changed since this review.")).toBeTruthy());
  });

  it("a_reviewers_file_that_was_not_read_says_why_and_offers_no_reviewer", async () => {
    vi.mocked(api.reviewerList).mockResolvedValue({ file: "/Users/x/.config/tervin/reviewers.toml", reviewers: [], tools: [],
      problem: "Reviewer \"a\" names \"sh\", which is not an absolute path; Tervin looks nothing up on a PATH." });
    const view = render(<ReviewSurface />);
    await waitFor(() => expect(view.getByText(/reviewers\.toml was not read: .*not an absolute path/)).toBeTruthy());
    expect(view.queryByRole("button", { name: /^Review with/ })).toBeNull();
  });

  it("leaving_the_project_stops_a_running_reviewer", async () => {
    vi.mocked(api.reviewerRun).mockReturnValue(new Promise(() => {}));
    const view = await mounted();
    await ran(view);
    const id = vi.mocked(api.reviewerRun).mock.calls[0]![0];
    useWorkspace.setState((s) => ({ projectSwitches: (s.projectSwitches ?? 0) + 1 }));
    await waitFor(() => expect(api.reviewerStop).toHaveBeenCalledWith(id));
  });

  it("a_stop_that_did_not_reach_the_run_is_offered_again", async () => {
    vi.mocked(api.reviewerRun).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.reviewerStop).mockResolvedValue(false);
    const view = await mounted();
    await ran(view);
    const run = within(view.getByTestId("reviewer-run"));
    fireEvent.click(run.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(api.reviewerStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(run.getByRole("button", { name: "Stop" })).toBeTruthy());
  });

  it("a_stopped_run_says_what_became_of_the_process", async () => {
    vi.mocked(api.reviewerRun).mockResolvedValue(answer({ outcome: "stopped", read: null, exit: { code: 0, signal: null } }));
    const view = await mounted();
    await ran(view);
    await waitFor(() => expect(view.getByText(
      "Stopped. Nothing it printed was read. The process had already exited with 0; something it started may still be running.",
    )).toBeTruthy());
  });

  it("a_verified_finding_whose_hunk_has_changed_is_not_offered_to_the_tray", async () => {
    const view = await mounted();
    await ran(view);
    const finding = within(await view.findByTestId("reviewer-finding"));
    fireEvent.click(finding.getByRole("button", { name: "Verify" }));
    diff = fileDiff("let a = 3;");
    fireEvent.click(view.getByRole("button", { name: /^Refresh/ }));
    await waitFor(() => expect(view.getByText("The hunk it is on has changed since the review.")).toBeTruthy());
    expect(view.queryByRole("button", { name: "Comment with it" })).toBeNull();
  });

  it("findings_no_task_holds_say_they_are_held_for_this_visit", async () => {
    const view = await mounted();
    await ran(view);
    await waitFor(() => expect(view.getByText(/these findings are held for this visit only\.$/)).toBeTruthy());
    fireEvent.click(within(view.getByTestId("reviewer-finding")).getByRole("button", { name: "Drop" }));
    expect(view.queryByTestId("reviewer-finding")).toBeNull();
    expect(api.findingJudge).not.toHaveBeenCalled();
  });

  it("findings_kept_on_the_task_are_drawn_again_and_say_who_verified_them", async () => {
    vi.mocked(api.findingList).mockResolvedValue({ task_id: "tsk_1", findings: [
      held("fnd_a", { not_drawn: 3 }),
      held("fnd_b", { state: "verified", judged_by: "person", judged_at: "2026-12-20T09:41:00Z" }),
      held("fnd_c", { patch: null }),
      held("fnd_d", { patch: HUNK.replace("= 2", "= 9"), state: "verified", judged_by: "block blk_1, exit 1", judged_at: "2026-12-20T09:41:00Z" }),
    ] });
    const view = await mounted();
    await waitFor(() => expect(view.getAllByTestId("reviewer-finding")).toHaveLength(4));
    expect(api.findingList).toHaveBeenCalledWith(WORKTREE);
    const run = within(view.getByTestId("reviewer-run"));
    expect(run.getByText("per partner, run rv-old-1")).toBeTruthy();
    expect(run.getByText("3 more findings were not drawn.")).toBeTruthy();
    const [a, b, c, d] = view.getAllByTestId("reviewer-finding").map((row) => within(row));
    expect(a!.getByText("Candidate: the reviewer's claim, not verified")).toBeTruthy();
    expect(a!.queryByRole("button", { name: "Comment with it" })).toBeNull();
    // Kept past the day it was verified on, so the day is said.
    expect(b!.getByText(/^Verified by you at \d\d:\d\d on .*20/)).toBeTruthy();
    expect(b!.getByRole("button", { name: "Comment with it" })).toBeTruthy();
    expect(c!.getByText(/not in the diff it reviewed, or its hunk is over 64 KiB\.$/)).toBeTruthy();
    expect(d!.getByText("The hunk it is on has changed since the review.")).toBeTruthy();
    expect(d!.getByText(/^Verified: observed in Block blk_1, exit 1, at \d\d:\d\d/)).toBeTruthy();
    expect(d!.queryByRole("button", { name: "Comment with it" })).toBeNull();
    expect(run.queryByText("The diff has changed since this review.")).toBeNull();
  });

  it("a_partner_reviews_findings_arrive_when_its_run_ends_and_are_not_said_to_be_off_the_diff", async () => {
    let ended = () => {};
    vi.spyOn(api, "onPartnerChanged").mockImplementation(async (f) => { ended = f; return () => {}; });
    const view = await mounted();
    expect(view.queryByTestId("reviewer-finding")).toBeNull();
    vi.mocked(api.findingList).mockResolvedValue({ task_id: "tsk_1", findings: [held("fnd_p", {
      reviewer: "stack-partner:codex", run_id: "tsk-1-20261222-101500", patch: null, diff_mark: "",
      finding: { ...held("x").finding, failing_case: "an empty list returns 1" },
    })] });
    await act(async () => ended());
    const row = within(await view.findByTestId("reviewer-finding"));
    expect(view.getByText("per stack-partner:codex, run tsk-1-20261222-101500")).toBeTruthy();
    expect(row.getByText("Candidate: the reviewer's claim, not verified")).toBeTruthy();
    expect(row.getByText("stack-partner:codex read its own diff, so this is not placed on the one drawn here.")).toBeTruthy();
    expect(view.queryByText("The diff has changed since this review.")).toBeNull();
    // Prose by its own schema: only a person's Verify applies.
    expect(row.queryByRole("button", { name: "Fill a pane with the failing case" })).toBeNull();
  });

  it("a_sidecars_finding_is_drawn_under_tervins_name_for_it_and_placed_by_its_own_hunk", async () => {
    const off = held("fnd_o", { reviewer: "sidecar “lint”", run_id: "lint-1", patch: null, diff_mark: "" });
    vi.mocked(api.findingList).mockResolvedValue({ task_id: "tsk_1",
      findings: [held("fnd_s", { reviewer: "sidecar “lint”", run_id: "lint-1", diff_mark: "" }), off] });
    const view = await mounted();
    await waitFor(() => expect(view.getAllByTestId("reviewer-finding")).toHaveLength(2));
    expect(view.getByText("per sidecar “lint”, run lint-1")).toBeTruthy();
    expect(view.queryByText(/read its own diff/)).toBeNull();
    expect(view.queryByText("The diff has changed since this review.")).toBeNull();
    expect(view.getAllByText(/Tervin could not place it on this Task's changes when the sidecar named it/)).toHaveLength(1);
  });

  it("a_finding_is_drawn_on_its_own_hunk_as_a_candidate_and_leaves_it_when_the_hunk_changes_or_it_is_dropped", async () => {
    const sidecar = { reviewer: "sidecar “lint”", run_id: "run_1", diff_mark: "" };
    const elsewhere = { ...held("x").finding, path: "src/other.rs" };
    vi.mocked(api.findingList).mockResolvedValue({ task_id: "tsk_1", findings: [
      held("fnd_s", { ...sidecar, finding: { ...held("x").finding, severity: "blocking", text: "Two where one was meant.", cut: ["text"] } }),
      held("fnd_o", { ...sidecar, patch: null }), held("fnd_e", { ...sidecar, finding: elsewhere })] });
    const view = await mounted();
    const note = await view.findByTestId("hunk-findings");
    expect(view.getByTestId("diff").contains(note)).toBe(true);
    // One of the three: the others are on no hunk of this file. It is judged in the panel only.
    expect(note.textContent).toBe("Per sidecar “lint”, src/lib.rs:1 (new), blocking: Two where one was meant. "
      + "Shortened by Tervin: text. "
      + "Candidate: the reviewer's claim, not verified.");
    expect(within(note).queryByRole("button")).toBeNull();
    expect(view.getAllByTestId("reviewer-finding")).toHaveLength(3);

    diff = fileDiff("let a = 3;");
    fireEvent.click(view.getByRole("button", { name: /^Refresh/ }));
    await waitFor(() => expect(view.queryByTestId("hunk-findings")).toBeNull());
    diff = fileDiff();
    fireEvent.click(view.getByRole("button", { name: /^Refresh/ }));
    await view.findByTestId("hunk-findings");
    vi.mocked(api.findingJudge).mockResolvedValue(held("fnd_s", { ...sidecar, state: "dropped" }));
    fireEvent.click(within(view.getAllByTestId("reviewer-finding")[0]!).getByRole("button", { name: "Drop" }));
    await waitFor(() => expect(view.queryByTestId("hunk-findings")).toBeNull());
  });

  it("a_finding_is_drawn_on_a_hunk_that_ends_without_a_newline", async () => {
    // As the host sends it: the marker's own space is in the content.
    diff.hunks[0]!.lines.push(line("no_newline", " No newline at end of file", null, null));
    vi.mocked(api.findingList).mockResolvedValue({ task_id: "tsk_1", findings: [
      held("fnd_s", { reviewer: "sidecar “lint”", diff_mark: "", patch: `${HUNK}\n\\ No newline at end of file` })] });
    const view = await mounted();
    await view.findByTestId("hunk-findings");
    expect(view.queryByText("The hunk it is on has changed since the review.")).toBeNull();
  });

  it("a_failing_case_that_is_one_line_is_typed_into_the_pane_and_never_run", async () => {
    vi.mocked(api.findingList).mockResolvedValue({ task_id: "tsk_1", findings: [
      held("fnd_a", { finding: { ...held("x").finding, failing_case: "cargo test -p a" } }),
      held("fnd_b", { finding: { ...held("x").finding, failing_case: "one\ntwo" } }),
    ] });
    useWorkspace.setState({ tabs: [{ id: "t1", activePaneId: "p1" }] as never, activeTabId: "t1" });
    const write = vi.spyOn(pane, "writeToPane").mockReturnValue("written");
    const view = await mounted();
    await waitFor(() => expect(view.getAllByTestId("reviewer-finding")).toHaveLength(2));
    fireEvent.click(view.getByRole("button", { name: "Fill a pane with the failing case" }));
    expect(write).toHaveBeenCalledExactlyOnceWith("p1", "cargo test -p a");
    // Typing it proves nothing.
    expect(view.getAllByText("Candidate: the reviewer's claim, not verified")).toHaveLength(2);
  });

  it("a_later_visit_says_the_diff_changed_where_the_findings_own_hunk_did_not", async () => {
    const other = { ...fileDiff(), path: "src/b.rs", old_path: "src/b.rs" };
    vi.mocked(api.findingList).mockResolvedValue({ task_id: "tsk_1", findings: [
      held("fnd_a", { diff_mark: markOf(payloadOf([fileDiff(), other])) }),
    ] });
    const view = await mounted();
    await waitFor(() => expect(view.getByText("The diff has changed since this review.")).toBeTruthy());
    expect(view.queryByText("The hunk it is on has changed since the review.")).toBeNull();
  });

  it("a_late_verify_reply_does_not_bring_a_dropped_finding_back", async () => {
    vi.mocked(api.findingList).mockResolvedValue({ task_id: "tsk_1", findings: [held("fnd_a")] });
    const replies: Record<string, (f: api.KeptFinding) => void> = {};
    vi.mocked(api.findingJudge).mockImplementation((_tree, _id, judgement) => new Promise((resolve) => { replies[judgement] = resolve; }));
    const view = await mounted();
    const finding = within(await view.findByTestId("reviewer-finding"));
    fireEvent.click(finding.getByRole("button", { name: "Verify" }));
    // Nothing is said to be verified while the board has not answered.
    expect(finding.getByText("Candidate: the reviewer's claim, not verified")).toBeTruthy();
    fireEvent.click(finding.getByRole("button", { name: "Drop" }));
    await act(async () => replies.dropped!(held("fnd_a", { state: "dropped", judged_by: "person", judged_at: "2026-12-20T09:41:00Z" })));
    expect(view.queryByTestId("reviewer-finding")).toBeNull();
    await act(async () => replies.verified!(held("fnd_a", { state: "verified", judged_by: "person", judged_at: "2026-12-20T09:41:00Z" })));
    expect(view.queryByTestId("reviewer-finding")).toBeNull();
  });

  /** A run whose answer waits for `finish`, its findings kept under the id the window gave it. */
  async function late(view: RenderResult) {
    let finish!: (over: Partial<api.ReviewerRun>) => void;
    vi.mocked(api.reviewerRun).mockImplementation(() => new Promise((resolve) => { finish = (over) => resolve(answer(over)); }));
    // The board's answer about the Task, which Run sends.
    await act(async () => {});
    await ran(view);
    const id = vi.mocked(api.reviewerRun).mock.calls[0]![0];
    return { id, finish: (kept: api.KeptFinding[]) => act(async () => finish({ kept, not_kept: null })) };
  }

  it("a_reviewer_that_answers_after_another_task_took_the_checkout_draws_nothing_under_it", async () => {
    vi.mocked(api.findingList).mockResolvedValue({ task_id: "tsk_1", findings: [] });
    const view = await mounted();
    const run = await late(view);
    expect(vi.mocked(api.reviewerRun).mock.calls[0]![5]).toEqual({ task_id: "tsk_1", diff_mark: markOf(payloadOf([fileDiff()])) });
    vi.mocked(api.findingList).mockResolvedValue({ task_id: "tsk_2", findings: [held("fnd_b", { task_id: "tsk_2" })] });
    await run.finish([held("fnd_a", { run_id: run.id })]);
    await waitFor(() => expect(view.getByText("Text of fnd_b.")).toBeTruthy());
    expect(view.queryByText("Text of fnd_a.")).toBeNull();
    expect(view.getByText("Its findings are kept on the Task that held this change set when it ran, which no longer does.")).toBeTruthy();
  });

  it("a_finding_the_list_and_the_answer_both_hold_is_drawn_once", async () => {
    // The board kept it and was read before the reviewer's answer arrived, and is not read again.
    vi.mocked(api.findingList).mockResolvedValueOnce({ task_id: "tsk_1", findings: [held("fnd_a")] })
      .mockRejectedValue(new Error("locked"));
    const view = await mounted();
    const run = await late(view);
    await run.finish([held("fnd_a")]);
    await waitFor(() => expect(view.getByText("The findings kept on this Task could not be read: locked")).toBeTruthy());
    expect(view.getAllByTestId("reviewer-finding")).toHaveLength(1);
  });

  it("a_kept_finding_is_drawn_under_the_run_of_this_window_that_found_it", async () => {
    vi.mocked(api.findingList).mockResolvedValue({ task_id: "tsk_1", findings: [] });
    const view = await mounted();
    const run = await late(view);
    const kept = held("fnd_a", { run_id: run.id });
    vi.mocked(api.findingList).mockResolvedValue({ task_id: "tsk_1", findings: [kept] });
    await run.finish([kept]);
    const drawn = within(view.getByTestId("reviewer-run"));
    await waitFor(() => expect(drawn.getByText("Text of fnd_a.")).toBeTruthy());
    expect(drawn.getByText(`per partner, run ${run.id}`)).toBeTruthy();
  });

  it("a_kept_finding_is_verified_once_the_board_has_recorded_it_and_not_before", async () => {
    vi.mocked(api.findingList).mockResolvedValue({ task_id: "tsk_1", findings: [held("fnd_a", { run_id: "x" })] });
    const view = await mounted();
    const finding = within(await view.findByTestId("reviewer-finding"));
    fireEvent.click(finding.getByRole("button", { name: "Verify" }));
    await waitFor(() => expect(view.getByText("That was not recorded: not expected")).toBeTruthy());
    expect(finding.getByText("Candidate: the reviewer's claim, not verified")).toBeTruthy();

    vi.mocked(api.findingJudge).mockResolvedValue(held("fnd_a", { run_id: "x", state: "verified", judged_by: "person", judged_at: new Date().toISOString() }));
    fireEvent.click(finding.getByRole("button", { name: "Verify" }));
    await waitFor(() => expect(finding.getByText(/^Verified by you at \d\d:\d\d$/)).toBeTruthy());
    expect(api.findingJudge).toHaveBeenLastCalledWith(WORKTREE, "fnd_a", "verified");
    expect(view.queryByText(/That was not recorded/)).toBeNull();

    vi.mocked(api.findingJudge).mockResolvedValue(held("fnd_a", { run_id: "x", state: "dropped" }));
    fireEvent.click(finding.getByRole("button", { name: "Drop" }));
    await waitFor(() => expect(view.queryByTestId("reviewer-finding")).toBeNull());
  });
});
