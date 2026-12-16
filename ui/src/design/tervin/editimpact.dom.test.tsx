/**
 * @vitest-environment jsdom
 *
 * What an edit reaches, on both renderings of an approval (#342): that the answers are there
 * without it, that it is drawn as Proofmesh's with its commit, and that its absence is silent.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "@/lib/api";
import { useWorkspace } from "@/lib/store";
import { ApprovalSheet } from "@/components/ApprovalSheet";
import { ApprovalCard } from "./ApprovalCard";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req-edit",
    action: "edit src/lib.rs",
    kind: "tool_call",
    cwd: "/Users/dev/wt",
    host: "local",
    thread_id: "thr1",
    actor: "gemini-acp",
    risk: { level: "low", categories: [], reasons: [], side_effects: [], matched_rule: null },
    reason: "Only a person may answer this.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }],
    ...over,
  } as api.ApprovalRequest;
}

const REACH: api.EditImpact = {
  state: "reach",
  commit: COMMIT,
  difference: "none_seen",
  subjects: ["parse"],
  file: "src/lib.rs",
  dependents: {
    total: 12,
    at_least: false,
    inferred: false,
    shown: [{ name: "<b>run</b>", path: "src/main.rs", line: 4, inferred: false }],
  },
  tests: {
    total: 1,
    at_least: false,
    inferred: false,
    shown: [{ name: "it", path: "t.rs", line: null, inferred: false }],
  },
  limitations: ["Not a safety proof."],
};

const drawn = () => screen.getByTestId("approval-impact");

let answer: (impact: api.EditImpact) => Promise<void>;
let asked: { mock: { calls: unknown[][] } };

beforeEach(() => {
  let settle: (impact: api.EditImpact) => void = () => {};
  asked = vi.spyOn(api, "approvalImpact").mockImplementation(
    () => new Promise((resolve) => (settle = resolve)),
  );
  answer = (impact) => act(async () => settle(impact));
  useWorkspace.setState({ pendingApprovals: [request()], notices: [] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each([
  ["sheet", () => <ApprovalSheet />, "approval-allow-once", "approval-deny"],
  ["card", () => <ApprovalCard request={request()} total={1} />, "approval-card-allow", "approval-card-deny"],
] as const)("an edit's reach, on the %s", (_, Rendering, allow, deny) => {
  it("leaves_both_answers_there_and_working_while_proofmesh_has_not_answered", async () => {
    const resolve = vi.fn().mockResolvedValue(true);
    useWorkspace.setState({ resolveApproval: resolve });
    render(<Rendering />);
    expect(drawn().textContent).toBe("");
    for (const id of [allow, deny]) {
      expect((screen.getByTestId(id) as HTMLButtonElement).disabled).toBe(false);
    }
    await act(async () => fireEvent.click(screen.getByTestId(allow)));
    expect(resolve).toHaveBeenCalledWith("req-edit", {
      outcome: "approve",
      scope: { scope: "once" },
    });
  });

  it("says_what_the_edit_reaches_as_proofmeshs_word_with_its_commit", async () => {
    render(<Rendering />);
    await answer(REACH);
    expect(drawn().querySelector("summary")?.textContent).toBe(
      "Proofmesh, reading commit 01234567: 12 places depend on parse, within three steps. 1 test runs it.",
    );
    expect(drawn().querySelector("details")?.open).toBe(false);
    expect(drawn().textContent).toContain("<b>run</b> src/main.rs:4");
    expect(drawn().textContent).toContain("and 11 more");
    expect(drawn().textContent).toContain("Not a safety proof.");
  });

  it("says_plainly_when_it_is_not_the_code_being_edited", async () => {
    render(<Rendering />);
    await answer({ ...REACH, difference: "other_file", subjects: [] });
    expect(drawn().textContent).toContain("depend on this file");
    expect(drawn().querySelector("summary")?.textContent).toMatch(
      /^Proofmesh, reading commit 01234567, read another version of this file than the one being edited: /,
    );
  });

  it("says_a_test_found_by_a_name_match_may_run_it", async () => {
    render(<Rendering />);
    const tests = {
      total: 1,
      at_least: false,
      inferred: true,
      shown: [{ name: "it", path: "t.rs", line: null, inferred: true }],
    };
    await answer({ ...REACH, tests });
    expect(drawn().querySelector("summary")?.textContent).toContain(
      "1 test may run it, some found by a name match.",
    );
    expect(drawn().textContent).toContain("it t.rs (by a name match)");
  });

  it("cuts_a_long_answer_to_the_two_lines_kept_for_it_and_has_it_whole_behind_it", async () => {
    render(<Rendering />);
    const name = "x".repeat(400);
    await answer({ ...REACH, subjects: [name] });
    const shown = drawn().querySelector("summary > span")!;
    expect(shown.className).toContain("line-clamp-2");
    expect(shown.getAttribute("title")).toContain(`${COMMIT}: 12 places depend on ${name}`);
    expect(drawn().querySelector("details > div")?.textContent).toContain(name);
  });

  it("draws_one_sentence_for_no_answer_and_nothing_at_all_for_no_proofmesh", async () => {
    render(<Rendering />);
    const room = drawn().className;
    await answer({ state: "unanswered", why: "Proofmesh did not answer in time." });
    expect(drawn().textContent).toBe("Proofmesh did not answer in time.");
    await answer({ state: "nothing" });
    cleanup();
    render(<Rendering />);
    await answer({ state: "nothing" });
    expect(drawn().textContent).toBe("");
    // The room it keeps is the same either way, so no button moves.
    expect(drawn().className).toBe(room);
    expect(room).toContain("min-h-8");
  });
});

it("a_command_keeps_no_room_and_asks_nothing", () => {
  useWorkspace.setState({ pendingApprovals: [request({ kind: "command" })] });
  render(<ApprovalSheet />);
  expect(screen.queryByTestId("approval-impact")).toBeNull();
  expect(asked.mock.calls).toEqual([]);
});

it("an_answer_is_never_drawn_under_the_next_request", async () => {
  render(<ApprovalSheet />);
  const late = answer;
  const first = vi.mocked(api.approvalImpact).mock.results[0]!.value as Promise<api.EditImpact>;
  vi.mocked(api.approvalImpact).mockImplementation(() => new Promise(() => {}));
  act(() => useWorkspace.setState({ pendingApprovals: [request({ id: "req-next" })] }));
  await late(REACH);
  await first;
  expect(drawn().textContent).toBe("");
});

it("an_opened_answer_says_how_stale_proofmeshs_snapshot_is_and_a_closed_one_asks_nothing", async () => {
  const fresh = vi.spyOn(api, "proofmeshFreshness").mockResolvedValue({
    project: "/code/app",
    state: "behind", line: "Proofmesh: 2 commits behind (snapshot at 1794201).",
    watch: { command: null, running: false, note: "Off.", last: null, budget: "" },
  });
  render(<ApprovalSheet />);
  await answer(REACH);
  expect(fresh).not.toHaveBeenCalled();
  const details = drawn().querySelector("details")!;
  await act(async () => {
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
  });
  expect(await screen.findByText("Proofmesh: 2 commits behind (snapshot at 1794201).")).toBeTruthy();
});
