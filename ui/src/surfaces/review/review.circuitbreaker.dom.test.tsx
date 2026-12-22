/**
 * @vitest-environment jsdom
 *
 * Review's Circuit breaker section and the Verdict line (spec 022 US3). Whether a Block backs a
 * record is the host's to say, tested against a real `cb` in `circuit_breaker_contract.rs`; here
 * a record the host named no Block for must read as the agent's word.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { BreakerSection } from "../../design/tervin/ReviewGit";
import { stopWords, useBreaker, useBreakerSession } from "./useBreaker";

function Section({ session }: { session: ReturnType<typeof useBreakerSession> }) {
  return <BreakerSection breaker={useBreaker(session)} />;
}
function Harness({ root, loadedAt = 1 }: { root: string; loadedAt?: number }) {
  const session = useBreakerSession(root, loadedAt);
  return <><p data-testid="note">{session.note}</p><Section key={session.here} session={session} /></>;
}

const OPEN: Extract<api.BreakerReading, { kind: "open" }> = {
  kind: "open", version: "0.2.0",
  status: {
    state: "VERIFY", since: new Date().toISOString(), treeNow: "aaaa",
    hypotheses: [
      { id: "H1", claim: "the cache is stale", blames: "self", cites: null, status: "open" },
      { id: "H2", claim: "sqlite is at fault", blames: "external", undocumented: "the docs", status: "open" },
    ],
    experiments: [{ id: "E1", hypothesis: "H1", command: "cargo bench", exit: 1, classification: "supports" }],
    verification: { diffHash: "aaaa", gates: {
      unit: { result: "pass", evidence: "cargo test -p rules-engine" },
      reproduction: { result: "unknown", evidence: "never reproduced" },
    } },
  },
  check_stop: { exit: 3, line: "the report must say the work is unverified", missing: ["say so"] },
  check_stop_problem: null, experiments_seen: {}, gates_seen: { unit: "b17" },
};

const show = async (reading: api.BreakerReading, root = "/wt/thr_1") => {
  const read = vi.spyOn(api, "circuitBreakerSession").mockResolvedValue(reading);
  const view = render(<Harness root={root} />);
  await act(async () => {});
  return { read, view };
};
const rows = () => screen.getAllByTestId("review-breaker-row").map((row) => row.textContent);

beforeEach(() => {
  useWorkspace.setState({ threads: {}, environment: { project_root: "/p" } as never });
  vi.spyOn(api, "circuitBreakerPhases").mockResolvedValue([]);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("a_cb_gate_is_reported_unless_a_block_with_its_command_and_exit_sits_inside_the_session", async () => {
  await show(OPEN);
  expect(rows()).toContain("unit: pass; cargo test -p rules-engineobserved in Block b17");
  expect(rows()).toContain("E1 for H1: cargo bench; exit 1; supportsreported by the agent");
  cleanup();
  await show({ ...OPEN, gates_seen: {} });
  expect(rows()).toContain("unit: pass; cargo test -p rules-enginereported by the agent");
});

it("an_unknown_gate_is_a_row_and_never_a_blank", async () => {
  await show(OPEN);
  expect(rows()).toContain("reproduction: unknown; never reproducedreported by the agent");
  // Eight gates, and one nobody recorded says so.
  expect(screen.getByRole("group", { name: "Gates" }).querySelectorAll("[data-testid]")).toHaveLength(8);
  expect(rows()).toContain("memory: not recorded");
});

it("a_verification_whose_diff_hash_is_not_tree_now_reads_stale", async () => {
  await show(OPEN);
  expect(screen.queryByText(/^Stale/)).toBeNull();
  cleanup();
  await show({ ...OPEN, status: { ...OPEN.status, treeNow: "bbbb" } });
  expect(screen.getByText("Stale: verification at aaaa, tree at bbbb.")).toBeTruthy();
  expect(rows()).toContain("unit: pass; cargo test -p rules-engineobserved in Block b17");
});

it("check_stop_draws_words_and_an_exit_zero_that_says_unverified_is_never_drawn_verified", () => {
  const words = (exit: number, line: string, missing: string[] = []) =>
    stopWords({ ...OPEN, reported: true, check_stop: { exit, line, missing } });
  expect(words(0, "verified against the current tree")).toBe("verified against the current tree");
  expect(words(0, "unverified, and the report says so")).toBe("honestly unverified: reproduction, and the report says so");
  expect(words(0, "no change was made in this session")).toBe("no change was made in this session");
  expect(words(3, "the report must say so", ["x"])).toBe("honestly unverified: reproduction; the report does not say so yet");
  expect(words(2, "verification is incomplete", ["unit (unit tests) is fail"])).toBe("unsupported: unit (unit tests) is fail");
  expect(stopWords({ ...OPEN, reported: true, check_stop: null, check_stop_problem: "it timed out" })).toBe("not read: it timed out");
});

it("the_verdict_line_names_the_phase_and_the_reading", async () => {
  await show(OPEN);
  expect(screen.getByTestId("note").textContent).toBe(
    "circuit-breaker, VERIFY: honestly unverified: reproduction; no report of the agent's was read.");
});

it("no_session_says_so_in_one_sentence", async () => {
  await show({ kind: "none" });
  expect(screen.getByRole("region").textContent).toBe("Circuit breakerNo circuit-breaker session in this worktree.");
  expect(screen.getByTestId("note").textContent).toBe("");
});

it("a_session_that_cannot_be_read_says_why_and_offers_no_verb", async () => {
  await show({ kind: "unread", reason: "`cb` is not installed" });
  expect(screen.getByRole("alert").textContent).toBe(
    "A circuit-breaker session is open here and could not be read: `cb` is not installed");
  expect(screen.queryByRole("button")).toBeNull();
});

it("end_asks_first_and_the_question_does_not_follow_to_another_checkout", async () => {
  const told = vi.spyOn(api, "circuitBreakerVerb").mockResolvedValue("session closed");
  const { read, view } = await show(OPEN);
  fireEvent.click(screen.getByRole("button", { name: "End" }));
  expect(told).not.toHaveBeenCalled();
  view.rerender(<Harness root="/wt/thr_2" />);
  await act(async () => {});
  expect(screen.queryByRole("group", { name: "Confirm" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "End" }));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "End" })); });
  expect(told.mock.calls).toEqual([["/p", "/wt/thr_2", "end", null]]);
  expect(screen.getByRole("status").textContent).toBe("session closed");
  expect(read).toHaveBeenCalledTimes(3);
});

it("acknowledge_is_offered_where_cb_waits_on_a_person_and_a_refusal_is_said", async () => {
  const told = vi.spyOn(api, "circuitBreakerVerb").mockRejectedValue({ code: "failed", message: "cb: no hypothesis H2" });
  await show(OPEN);
  expect(screen.queryByRole("button", { name: "Acknowledge H1" })).toBeNull();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Acknowledge H2" })); });
  expect(told).toHaveBeenCalledWith("/p", "/wt/thr_1", "acknowledge", "H2");
  expect(screen.getByRole("alert").textContent).toBe("cb: no hypothesis H2");
});

it("cb_is_given_the_last_message_of_the_one_thread_there_and_of_none_where_there_are_two", async () => {
  const at = (id: string) => ({
    id, info: { metadata: { cwd: "/wt/thr_1" } },
    events: [{ payload: { type: "agent.message", text: `${id}: not verified` } }],
  }) as unknown as ThreadView;
  useWorkspace.setState({ threads: { a: at("a") } });
  const { read } = await show(OPEN);
  expect(read).toHaveBeenCalledWith("/p", "/wt/thr_1", "a: not verified");
  cleanup();
  read.mockClear();
  useWorkspace.setState({ threads: { a: at("a"), b: at("b") } });
  await show(OPEN);
  expect(read).toHaveBeenCalledWith("/p", "/wt/thr_1", null);
});

it("a_tree_review_reads_again_is_asked_about_again", async () => {
  const { read, view } = await show(OPEN);
  expect(read).toHaveBeenCalledTimes(1);
  read.mockResolvedValue({ ...OPEN, status: { ...OPEN.status, treeNow: "bbbb" } });
  view.rerender(<Harness root="/wt/thr_1" loadedAt={2} />);
  await act(async () => {});
  expect(screen.getByText("Stale: verification at aaaa, tree at bbbb.")).toBeTruthy();
});

it("a_session_in_a_copy_with_no_change_set_can_be_shown_and_told", async () => {
  const at = (path: string, repo: string) => ({
    title: path, info: null, events: [], placement: { kind: "isolated", worktree: { path, repo } },
  }) as unknown as ThreadView;
  useWorkspace.setState({ threads: { a: at("/wt/clean", "/p"), b: at("/wt/other", "/q") } });
  const phase = { state: "OBSERVE", since: null, problem: null };
  vi.spyOn(api, "circuitBreakerPhases").mockResolvedValue([{ thread_id: "a", ...phase }, { thread_id: "b", ...phase }]);
  const told = vi.spyOn(api, "circuitBreakerVerb").mockResolvedValue("interrupted");
  const { read } = await show(OPEN, "");
  // Another project's copy is not this Review's to show.
  expect(screen.getAllByRole("button", { name: /^Show the session/ })).toHaveLength(1);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Show the session of /wt/clean" })); });
  expect(read).toHaveBeenLastCalledWith("/p", "/wt/clean", null);
  // The Verdict is about the checkout on screen, not this one.
  expect(screen.getByTestId("note").textContent).toBe("");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Interrupt" })); });
  expect(told).toHaveBeenCalledWith("/p", "/wt/clean", "interrupt", null);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Back to the checkout on screen" })); });
  expect(read).toHaveBeenLastCalledWith("/p", null, null);
});
