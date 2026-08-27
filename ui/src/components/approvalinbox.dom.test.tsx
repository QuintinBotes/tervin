/**
 * @vitest-environment jsdom
 *
 * The queue of decisions, and the three things a row must not hide.
 *
 * The sheet answers one request. This lists all of them, and every claim below is about
 * something a list makes easy to get wrong:
 *
 *  1. **Order is the order they were asked, never the risk.** A queue that re-sorted
 *     itself as requests arrived would move a row out from under a pointer that was about
 *     to press Approve.
 *  2. **A row says where the command is pointed.** The risk level is identical wherever
 *     `rm -rf` is aimed, so a queue showing only the level ranks a command inside the
 *     agent's own worktree alongside the same command two directories up.
 *  3. **A row says when the answer will not reach the agent** — and keeps its buttons,
 *     because the decision is still recorded and still meets the retry.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { ApprovalInbox } from "./ApprovalInbox";

function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req-1",
    action: "rm -rf ./build",
    kind: "command",
    cwd: "/Users/dev/proj/wt/thr1",
    host: "local",
    thread_id: "thr1",
    actor: "claude-code",
    risk: {
      level: "high",
      categories: ["filesystem_write"],
      reasons: ["Removes a directory tree"],
      side_effects: [],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Deletes files.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }],
    ...over,
  };
}

function show(pending: api.ApprovalRequest[]): HTMLElement {
  useWorkspace.setState({ pendingApprovals: pending, notices: [] });
  return render(<ApprovalInbox />).container;
}

const decisionPath = useWorkspace.getState().resolveApproval;

beforeEach(() => {
  vi.restoreAllMocks();
  useWorkspace.setState({ pendingApprovals: [], notices: [], resolveApproval: decisionPath });
});
afterEach(cleanup);

describe("The queue of decisions waiting on you", () => {
  it("draws_nothing_at_all_when_nothing_is_waiting", () => {
    // A section that is usually empty is one people stop looking at, and this has to be
    // read the one time it is not.
    const container = show([]);
    expect(container.querySelector('[data-testid="approval-inbox"]')).toBeNull();
    expect(container.textContent).toBe("");
  });

  it("counts_decisions_rather_than_agents", () => {
    // The hole this exists for. Three requests from one Thread is one agent and three
    // questions, and the top bar's agent count says "1 waiting" over all three.
    const container = show([
      request({ id: "a" }),
      request({ id: "b" }),
      request({ id: "c" }),
    ]);
    const said = container.querySelector('[data-testid="approval-inbox-count"]')?.textContent;
    expect(said).toBe("3 decisions waiting on you");
    expect(container.querySelectorAll('[data-testid="approval-inbox-row"]')).toHaveLength(3);
  });

  it("keeps_them_in_the_order_they_were_asked_and_does_not_rank_by_risk", () => {
    // A queue that re-sorted itself would move the row under a pointer that was about to
    // press Approve. The low-risk request was asked first and stays first.
    const low = request({
      id: "first",
      action: "ls -la",
      risk: { ...request().risk, level: "low" },
    });
    const critical = request({
      id: "second",
      action: "rm -rf /",
      risk: { ...request().risk, level: "critical" },
    });
    const container = show([low, critical]);
    const rows = [...container.querySelectorAll('[data-testid="approval-inbox-row"]')];
    expect(rows[0]?.textContent).toContain("ls -la");
    expect(rows[1]?.textContent).toContain("rm -rf /");
  });

  it("says_where_a_command_is_pointed_because_the_level_cannot", () => {
    // Both of these are `high`. Only one of them is aimed outside the worktree the agent
    // was handed, and that is the whole of the difference between them.
    const container = show([
      request({
        id: "out",
        blast: {
          named: [
            {
              text: "../other",
              resolved: "/Users/dev/proj/wt/other",
              reach: "inside_project",
              recursive: true,
            },
          ],
          widenings: [],
        },
      }),
    ]);
    const row = container.querySelector('[data-testid="approval-inbox-row"]');
    expect(row?.textContent ?? "").toContain(api.REACH_LABEL.inside_project);
    // And it is marked, not merely printed: a reader scanning a queue sees the tone.
    expect(row?.querySelector(".tone-amber")).not.toBeNull();
  });

  it("a_command_that_stayed_inside_the_worktree_is_not_marked", () => {
    const container = show([
      request({
        blast: {
          named: [
            {
              text: "./build",
              resolved: "/Users/dev/proj/wt/thr1/build",
              reach: "inside_worktree",
              recursive: true,
            },
          ],
          widenings: [],
        },
      }),
    ]);
    const row = container.querySelector('[data-testid="approval-inbox-row"]');
    expect(row?.textContent ?? "").toContain(api.REACH_LABEL.inside_worktree);
    expect(row?.querySelector(".tone-amber")).toBeNull();
  });

  it("says_when_an_answer_will_no_longer_reach_the_agent_and_keeps_the_buttons", () => {
    // Claude Code's hook is a few seconds wide and a queue is read at human speed, so
    // this is the ordinary state of a hook row rather than an edge case. Removing the
    // buttons would throw away a decision that is still recorded and still meets the
    // agent's retry.
    const container = show([
      request({ holds_until: new Date(Date.now() - 60_000).toISOString() }),
    ]);
    expect(container.querySelector('[data-testid="approval-inbox-too-late"]')).not.toBeNull();
    const approve = container.querySelector<HTMLButtonElement>(
      '[data-testid="approval-inbox-approve"]',
    );
    expect(approve).not.toBeNull();
    expect(approve?.disabled).toBe(false);
  });

  it("a_request_the_agent_still_waits_on_says_nothing_about_being_late", () => {
    const container = show([request({ holds_until: null })]);
    expect(container.querySelector('[data-testid="approval-inbox-too-late"]')).toBeNull();
  });

  it("an_action_tervin_could_not_have_stopped_says_so_and_offers_an_acknowledgement", () => {
    // The honesty rule surviving into the queue. The sheet has said this for a long time;
    // a list that dropped it would keep it in one surface and lose it in the other — and
    // the word on the button is chosen off the same field rather than as a second opinion.
    const container = show([request({ interceptable: false })]);
    expect(container.querySelector('[data-testid="approval-inbox-observed"]')).not.toBeNull();
    const approve = container.querySelector('[data-testid="approval-inbox-approve"]');
    expect(approve?.textContent).toBe("Acknowledge");
  });

  it("an_action_tervin_can_stop_offers_an_approval_rather_than_an_acknowledgement", () => {
    const container = show([request({ interceptable: true })]);
    expect(container.querySelector('[data-testid="approval-inbox-observed"]')).toBeNull();
    expect(
      container.querySelector('[data-testid="approval-inbox-approve"]')?.textContent,
    ).toBe("Approve once");
  });

  it("answers_through_the_one_decision_path_and_not_a_second_one", () => {
    // Three closures would mean three audit entries for one decision, differing by
    // however far each copy drifted — and the audit record is what somebody goes back to
    // when they want to know what they agreed to.
    const resolveApproval = vi.fn().mockResolvedValue(true);
    useWorkspace.setState({ pendingApprovals: [request({ id: "req-9" })], resolveApproval });
    const { container } = render(<ApprovalInbox />);

    act(() => {
      fireEvent.click(container.querySelector('[data-testid="approval-inbox-approve"]')!);
    });
    expect(resolveApproval).toHaveBeenCalledTimes(1);
    expect(resolveApproval).toHaveBeenCalledWith("req-9", {
      outcome: "approve",
      scope: { scope: "once" },
    });

    act(() => {
      fireEvent.click(container.querySelector('[data-testid="approval-inbox-deny"]')!);
    });
    expect(resolveApproval).toHaveBeenCalledTimes(2);
    expect(resolveApproval).toHaveBeenLastCalledWith("req-9", {
      outcome: "deny",
      reason: "Denied by the user.",
    });
  });

  it("a_tool_call_with_no_paths_says_nothing_about_where_it_is_pointed", () => {
    // `blast_radius` reads a command line; a tool call's JSON rendering is not one. An
    // invented location under an Approve button costs the reader their belief in the
    // real ones.
    const container = show([request({ kind: "tool_call", blast: undefined })]);
    const row = container.querySelector('[data-testid="approval-inbox-row"]');
    for (const label of Object.values(api.REACH_LABEL)) {
      expect(row?.textContent ?? "").not.toContain(label);
    }
  });
});
