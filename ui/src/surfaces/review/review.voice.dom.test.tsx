/**
 * @vitest-environment jsdom
 *
 * Review Voice in Review (spec 020 US1). The host half, on the real program, is
 * `crates/tervin-app/tests/review_voice_store.rs`.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { ReviewVoiceSection } from "../../design/tervin/ReviewVoice";
import { useReviewVoice } from "./useReviewVoice";

function Harness({ root }: { root: string | null }) {
  return <ReviewVoiceSection voice={useReviewVoice(root)} />;
}

const RUN = "ea881b44-60df-42aa-ba9d-b221a74fbb8e";
const SHEET: api.VoiceSheet = {
  id: "run_1", command: "/n/node /b/review-voice.mjs review --base 70cb099c", version: "1.30.0",
  claude: "/opt/bin/claude", claudeConfigDir: null, repository: "local/app", base: "main",
  mergeBase: "70cb099cf08c", head: "9fec23f59ead", diff: "+  return a - b;",
  reviewed: ["math.js"], leftOut: ["package-lock.json"],
  conventions: [{ path: "AGENTS.md", content: "# Top", truncated: false }],
  unread: ["docs/CODE_REVIEW.md: not a file"], store: "/d/review-voice.db",
};
const reviewed = (report: object | string, over: Partial<api.VoiceOutput> = {}): api.VoiceReviewed => ({
  output: { exit: 0, stdout: typeof report === "string" ? report : JSON.stringify(report), stderr: "", stoppedAfterSecs: null, problem: null, ...over },
  asShown: true, ledger: null, kept: null,
});
const REPORT = {
  exitCode: 0, runId: RUN, head: "9fec23f59ead", notes: [],
  findings: [{ findingId: "rv_01", severity: "minor", path: "math.js", line: 2, text: "add returns a - b." }],
  held: [{ path: "math.js", line: 9, verdict: "refuted", source: "verifier", reason: "the caller negates it" }],
};

let project = 0;
beforeEach(() => {
  // Each test in a project of its own: a review is held past the component that asked for it.
  useWorkspace.setState({ environment: { project_root: `/proj${++project}` } as api.ShellEnvironment });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const click = async (name: string) => { fireEvent.click(screen.getByRole("button", { name })); await act(async () => {}); };
const OPEN = "Review commits with Review Voice";

it("nothing_is_sent_until_run_is_pressed_on_the_sheet_that_shows_it", async () => {
  const prepare = vi.spyOn(api, "reviewVoicePrepare").mockResolvedValue(SHEET);
  const run = vi.spyOn(api, "reviewVoiceRun").mockResolvedValue(reviewed(REPORT));
  render(<Harness root="/wt/thr_1" />);
  expect(prepare).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Against"), { target: { value: "develop" } });
  await click(OPEN);
  expect(prepare).toHaveBeenCalledWith("/wt/thr_1", "develop");
  const sheet = screen.getByTestId("review-voice-sheet").textContent!;
  for (const shown of ["to Claude", "/opt/bin/claude", "+  return a - b;", "math.js", "package-lock.json", "AGENTS.md", "# Top",
    "may read any file of that commit", "/d/review-voice.db", "by other people or in other repositories", "its configuration at the base commit",
    "which Tervin has not checked", "docs/CODE_REVIEW.md: not a file", "Uncommitted changes are not reviewed", SHEET.command]) {
    expect(sheet).toContain(shown);
  }
  expect(run).not.toHaveBeenCalled();
  const discard = vi.spyOn(api, "reviewVoiceDiscard").mockResolvedValue(undefined);
  await click("Cancel");
  expect(discard).toHaveBeenCalledWith("run_1");
  expect(run).not.toHaveBeenCalled();
  await click(OPEN);
  await click("Run");
  expect(run.mock.calls).toEqual([["run_1"]]);
});

it("findings_and_held_ones_are_drawn_in_review_voices_words", async () => {
  vi.spyOn(api, "reviewVoicePrepare").mockResolvedValue(SHEET);
  vi.spyOn(api, "reviewVoiceRun").mockResolvedValue(reviewed(REPORT));
  render(<Harness root="" />);
  await click(OPEN);
  await click("Run");
  expect(screen.getByTestId("review-voice-finding").textContent).toContain("minormath.js:2add returns a - b.");
  expect(screen.getByTestId("review-voice-held").textContent).toBe("math.js:9Held back, refuted: the caller negates it");
  expect(screen.getByTestId("review-voice-done").textContent).toContain(`Run ${RUN} in review-voice's store.`);
});

it("a_stop_or_a_failure_is_never_drawn_as_a_clean_review", async () => {
  vi.spyOn(api, "reviewVoicePrepare").mockResolvedValue(SHEET);
  const run = vi.spyOn(api, "reviewVoiceRun");
  render(<Harness root="" />);
  const drawn = async (answer: api.VoiceReviewed) => {
    run.mockResolvedValue(answer);
    await click(OPEN);
    await click("Run");
    return screen.getByTestId("review-voice-done").textContent!;
  };
  const none = { ...REPORT, findings: [], held: [] };
  expect(await drawn(reviewed(none))).toContain("review-voice raised no finding.");
  expect(await drawn(reviewed("", { exit: null, stoppedAfterSecs: 2700 }))).toContain(
    "There is no report to draw. review-voice was stopped after 2700 s; whether it changed its store is not known.");
  const failed = await drawn(reviewed({ ...none, error: "verify failed" }, { exit: 7 }));
  expect(failed).toContain("review-voice exited 7, so this is not a completed review.");
  expect(failed).toContain("verify failed");
  expect(failed).not.toContain("raised no finding");
  expect(await drawn({ ...reviewed(none), asShown: false })).toContain("not the one the sheet showed");
  expect(await drawn({ ...reviewed(none), kept: "The finding is kept on the Task." })).toContain("The finding is kept on the Task.");
  expect(await drawn({ ...reviewed(none), asShown: null })).toContain("left no diff to compare");
  expect(await drawn(reviewed({ ...none, held: REPORT.held }))).toContain("review-voice raised no finding, 1 held back.");
});

it("a_running_review_is_still_there_after_leaving_review_and_can_be_stopped", async () => {
  vi.spyOn(api, "reviewVoicePrepare").mockResolvedValue(SHEET);
  let end: (answer: api.VoiceReviewed) => void = () => {};
  vi.spyOn(api, "reviewVoiceRun").mockReturnValue(new Promise((resolve) => { end = resolve; }));
  const stop = vi.spyOn(api, "reviewVoiceStop").mockResolvedValue(true);
  const view = render(<Harness root="/wt/thr_1" />);
  await click(OPEN);
  await click("Run");
  view.unmount();
  render(<Harness root="/wt/thr_1" />);
  expect(screen.getByRole("status").textContent).toContain("Reviewing 9fec23f5 against main, 0:0");
  expect(screen.queryByRole("button", { name: OPEN })).toBeNull();
  await click("Stop");
  expect(stop).toHaveBeenCalledWith("run_1");
  await act(async () => end(reviewed("", { exit: 143, stoppedAfterSecs: 4 })));
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.getByTestId("review-voice-done").textContent).toContain("stopped after 4 s");
});

it("a_refused_sheet_says_nothing_was_sent", async () => {
  vi.spyOn(api, "reviewVoicePrepare").mockRejectedValue({ code: "review_voice", message: "This is a partial clone." });
  render(<Harness root="" />);
  await click(OPEN);
  expect(screen.getByRole("alert").textContent).toBe("No sheet, and nothing was sent: This is a partial clone.");
});

it("only_the_hosts_own_refusal_says_a_review_did_not_run", async () => {
  vi.spyOn(api, "reviewVoicePrepare").mockResolvedValue(SHEET);
  const run = vi.spyOn(api, "reviewVoiceRun").mockRejectedValue({ code: "review_voice", message: "The sheet was used." });
  render(<Harness root="" />);
  await click(OPEN);
  await click("Run");
  expect(screen.getByRole("alert").textContent).toBe("It did not run: The sheet was used.");
  run.mockRejectedValue({ code: "internal", message: "the task ended" });
  await click(OPEN);
  await click("Run");
  expect(screen.getByRole("alert").textContent).toContain("it may have run: the task ended");
});

const recorded = (line: string): api.VoiceOutput => ({ exit: 0, stdout: line, stderr: "", stoppedAfterSecs: null, problem: null });

async function reviewedOnce() {
  vi.spyOn(api, "reviewVoicePrepare").mockResolvedValue(SHEET);
  vi.spyOn(api, "reviewVoiceRun").mockResolvedValue(reviewed(REPORT));
  render(<Harness root="" />);
  await click(OPEN);
  await click("Run");
}

it("a_press_on_a_finding_is_one_record_and_the_row_says_what_review_voice_printed", async () => {
  const say = vi.spyOn(api, "reviewVoiceFeedback").mockResolvedValue(recorded("Recorded keep for rv_01."));
  await reviewedOnce();
  await click("Keep");
  expect(say.mock.calls).toEqual([[{ runId: RUN, findingId: "rv_01", action: "keep", reason: null, replacement: null }]]);
  expect(screen.getByRole("status").textContent).toBe("Recorded keep for rv_01. In review-voice's store.");
  await click("Dismiss");
  fireEvent.change(screen.getByLabelText("Why it is not a finding, optional"), { target: { value: "callers negate it" } });
  say.mockResolvedValue({ ...recorded(""), exit: 1, stderr: "No finding" });
  await click("Dismiss");
  expect(say.mock.calls[1]![0]).toMatchObject({ action: "dismiss", reason: "callers negate it", replacement: null });
  expect(screen.getByRole("status").textContent).toBe("review-voice exited 1. No finding");
  expect(screen.getByTestId("review-voice-held").querySelector("button")).toBeNull();
});

it("a_press_counts_as_recorded_only_on_review_voices_own_receipt", async () => {
  vi.spyOn(api, "reviewVoiceFeedback").mockResolvedValue(recorded("Usage: review-voice <command>"));
  await reviewedOnce();
  await click("Keep");
  expect(screen.getByRole("status").textContent).toBe("Usage: review-voice <command>");
});

it("an_answer_about_an_earlier_run_is_not_drawn_on_a_later_one", async () => {
  let answer: (out: api.VoiceOutput) => void = () => {};
  vi.spyOn(api, "reviewVoiceFeedback").mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  await reviewedOnce();
  await click("Keep");
  vi.mocked(api.reviewVoiceRun).mockResolvedValue(reviewed({ ...REPORT, runId: "1b2c3d44-60df-42aa-ba9d-b221a74fbb8e" }));
  await click(OPEN);
  await click("Run");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Keep" }).disabled).toBe(false);
  await act(async () => answer(recorded("Recorded keep for rv_01.")));
  expect(screen.getByTestId("review-voice-finding").textContent).not.toContain("Recorded");
});

it("a_rewrite_with_no_words_sends_nothing_and_says_so", async () => {
  const say = vi.spyOn(api, "reviewVoiceFeedback").mockResolvedValue(recorded("Recorded rewrite for rv_01."));
  await reviewedOnce();
  await click("Rewrite");
  expect(screen.getByText("A rewrite needs its words.")).toBeTruthy();
  fireEvent.submit(screen.getByLabelText("The words to use instead").closest("form")!);
  expect(say).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("The words to use instead"), { target: { value: "Shorter." } });
  await click("Rewrite");
  expect(say.mock.calls[0]![0]).toMatchObject({ action: "rewrite", reason: null, replacement: "Shorter." });
});

it("why_draws_review_voices_own_account_of_the_run_on_its_press", async () => {
  const why = vi.spyOn(api, "reviewVoiceExplain").mockResolvedValue(recorded(`Review ${RUN}\nrv_01  [minor] math.js:2`));
  await reviewedOnce();
  expect(why).not.toHaveBeenCalled();
  await click("Why these findings");
  expect(why).toHaveBeenCalledWith(RUN);
  expect(screen.getByTestId("review-voice-why").textContent).toContain("rv_01  [minor] math.js:2");
  why.mockResolvedValue(recorded("No review has been recorded."));
  await click("Why these findings");
  expect(screen.getByTestId("review-voice-why").textContent).toContain(`review-voice gave no account of run ${RUN}. No review`);
});
