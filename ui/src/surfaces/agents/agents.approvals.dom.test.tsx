/**
 * @vitest-environment jsdom
 *
 * Where a request goes when the sheet steps aside, and that it is answerable there.
 *
 * The claim moved out of `components/approvals.dom.test.tsx` with the surface it is about.
 * The rest of that file is the sheet's own derivation and mounts no queue; this one mounts
 * the destination, which is `AgentsSurface`, and reads the request off it.
 *
 * The queue is drawn on one surface and the sheet covers that surface with a full-window
 * scrim at z-index 100, so for as long as Agents was excluded from the hand-off the queue
 * was a component nobody could reach: it drew nothing when it was empty, and it was
 * underneath the scrim every time it was not.
 *
 * Nothing here crosses IPC. `rulesResolve` and `rulesPending` are stubbed so a decision
 * that is never taken can be asserted as never taken.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../../lib/api";
import { approvalSheetOpen, useWorkspace } from "../../lib/store";
import { ApprovalSheet } from "../../components/ApprovalSheet";
import { AgentsSurface } from "./AgentsSurface";

/**
 * A permission request waiting on an answer, in the shape `rules_pending` returns.
 *
 * It belongs to no Thread, which is the second half of the claim: a command a rule held has
 * no Thread for the inspector's card to show, so before the queue was a destination there
 * was no hand-off for it anywhere in the product.
 */
function pendingRequest(): api.ApprovalRequest {
  return {
    id: "req-1",
    action: "rm -rf build",
    kind: "command",
    cwd: "/tmp/project",
    host: "local",
    thread_id: null,
    actor: "claude",
    risk: {
      level: "high",
      categories: ["filesystem_write"],
      reasons: ["Removes a directory tree"],
      side_effects: ["build/ is deleted"],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Deletes files under the project root.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }, { scope: "workspace" }],
  };
}

/**
 * The store's own decision path, taken before any test can substitute it.
 *
 * Zustand's store is module state and outlives `cleanup()`, so a substitution made
 * elsewhere would otherwise be the path this file measured.
 */
const decisionPath = useWorkspace.getState().resolveApproval;

beforeAll(() => {
  // The surface draws the composer under the table, and jsdom implements neither call.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  vi.spyOn(api, "rulesPending").mockResolvedValue([]);
  vi.spyOn(api, "rulesResolve").mockResolvedValue({
    result: "approved",
    command: "rm -rf build",
  });
  useWorkspace.setState({
    pendingApprovals: [pendingRequest()],
    notices: [],
    resolveApproval: decisionPath,
    surface: "terminal",
    inspectorOpen: false,
    threads: {},
    threadsLoaded: "loaded",
    activeThreadId: null,
    tasks: [],
    agents: null,
    keybindings: {},
  });
});

afterEach(cleanup);

describe("Moving a request out of the sheet", () => {
  it("hands_a_request_to_the_queue_on_agents_rather_than_to_an_inspector_that_is_not_drawn", async () => {
    useWorkspace.setState({ surface: "agents" });
    const { container } = render(<ApprovalSheet />);

    const move = container.querySelector<HTMLButtonElement>(
      '[data-testid="approval-to-queue"]',
    );
    if (!move) throw new Error("the sheet offered no hand-off on the surface that has a queue");
    // The label names the surface the press actually reaches. It read "Answer in the
    // inspector" everywhere until the destination and the word came off one answer.
    expect(move.textContent).toBe("Answer in the queue");

    await act(async () => {
      fireEvent.click(move);
    });

    // Moving is not deciding: nothing left the process, and the request is still pending
    // with the action still blocked.
    expect(api.rulesResolve).not.toHaveBeenCalled();
    expect(useWorkspace.getState().pendingApprovals).toHaveLength(1);
    // The scrim has to go, or the queue is exactly as unreachable as it was.
    expect(approvalSheetOpen(useWorkspace.getState())).toBe(false);
    // And no preference was recorded on the way. `setInspectorOpen` persists, so opening
    // a column that this surface does not draw would arrive as a surprise on the next
    // surface the user walked to.
    expect(useWorkspace.getState().inspectorOpen).toBe(false);

    // Where it went, which is the whole claim: the question is on screen, in a row with
    // its own buttons, rather than merely no longer in a dialog.
    const queue = render(<AgentsSurface />).container;
    const row = queue.querySelector('[data-testid="approval-inbox-row"]');
    expect(row?.textContent ?? "").toContain("rm -rf build");
    expect(queue.querySelector('[data-testid="approval-inbox-approve"]')).not.toBeNull();
    // And the row says which deadline the answer is under, which is the one fact the sheet
    // carries that a row could quietly drop. This request holds nothing open, so it is the
    // kind that waits.
    expect(
      queue.querySelector('[data-testid="approval-inbox-deadline"]')?.textContent,
    ).toBe("waits for your answer");
  });
});
