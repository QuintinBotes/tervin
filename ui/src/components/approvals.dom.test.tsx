/**
 * @vitest-environment jsdom
 *
 * Answering a permission request.
 *
 * The claim under test is not that the sheet has buttons — it is that a decision is one
 * path. Spec 15.4 puts a permission card in the inspector and 15.6 puts the same request
 * in the block row and the Deck; each of those renders the request, and each of them has
 * to reach `rules_resolve` through the same store call. Three closures would mean three
 * audit entries for one decision, differing by however far each copy drifted, and the
 * audit record is the thing a user goes back to when they want to know what they agreed
 * to.
 *
 * So these tests assert what leaves the process: the exact outcome, exactly once, with
 * the pending set re-read from the host afterwards rather than inferred here. The Rust
 * side is untouched by this slice; `crates/rules-engine` owns what an outcome means, and
 * these tests deliberately do not restate its vocabulary beyond passing it through.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { ApprovalSheet } from "./ApprovalSheet";

/**
 * A permission request waiting on an answer, in the shape `rules_pending` returns.
 *
 * Interceptable and high risk: the case where a decision here really does stop the
 * command, which is the one where getting the outcome wrong costs the most.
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
 * Zustand's store is module state and outlives `cleanup()`, so the substitution one test
 * makes below would otherwise be the path every later test measured.
 */
const decisionPath = useWorkspace.getState().resolveApproval;

beforeEach(() => {
  // What the host answers with once the request has been decided: the rules engine
  // removes it from its pending set, so the next read comes back empty.
  vi.spyOn(api, "rulesPending").mockResolvedValue([]);
  vi.spyOn(api, "rulesResolve").mockResolvedValue({
    result: "approved",
    command: "rm -rf build",
  });

  useWorkspace.setState({
    pendingApprovals: [pendingRequest()],
    notices: [],
    resolveApproval: decisionPath,
  });
});

afterEach(cleanup);

/** The decision button whose label reads exactly `label`. */
function button(container: HTMLElement, label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find(
    (b) => b.textContent === label,
  );
  if (!found) throw new Error(`the sheet offers no button labelled "${label}"`);
  return found as HTMLButtonElement;
}

describe("Answering a permission request", () => {
  it("approving_once_from_the_sheet_sends_one_resolve_and_then_re_reads_what_is_pending", async () => {
    const { container } = render(<ApprovalSheet />);

    await act(async () => {
      fireEvent.click(button(container, "Approve once"));
    });

    // The exact outcome, not merely "something was resolved". `scope` is the rules
    // engine's vocabulary and a wrong one here is a grant the user did not give.
    expect(api.rulesResolve).toHaveBeenCalledTimes(1);
    expect(api.rulesResolve).toHaveBeenCalledWith("req-1", {
      outcome: "approve",
      scope: { scope: "once" },
    });

    // And the refresh followed it, in that order. Read from the call order rather than
    // from the resulting list, because an empty list would also be the answer if the
    // store had simply dropped the request locally — which is the thing that must not
    // happen, since what is still pending is the host's set and not an inference.
    const resolved = vi.mocked(api.rulesResolve).mock.invocationCallOrder[0]!;
    const reread = vi.mocked(api.rulesPending).mock.invocationCallOrder[0]!;
    expect(reread).toBeGreaterThan(resolved);

    await waitFor(() => expect(useWorkspace.getState().pendingApprovals).toHaveLength(0));
    expect(container.querySelector('[data-testid="approval-sheet"]')).toBeNull();
  });

  it("denying_from_the_sheet_sends_a_deny_outcome_and_never_an_approval", async () => {
    const { container } = render(<ApprovalSheet />);

    await act(async () => {
      fireEvent.click(button(container, "Deny"));
    });

    expect(api.rulesResolve).toHaveBeenCalledTimes(1);
    expect(api.rulesResolve).toHaveBeenCalledWith("req-1", {
      outcome: "deny",
      reason: "Denied by the user.",
    });
    await waitFor(() => expect(useWorkspace.getState().pendingApprovals).toHaveLength(0));
  });

  it("a_decision_made_without_the_sheet_produces_the_identical_call", async () => {
    // The claim spec 15.4 rests on. The inspector's permission card is a second
    // rendering of this request, and what it will call is this — no component mounted,
    // no closure of its own. If this path ever stops matching what the sheet sends
    // above, the two renderings have started producing two different audit entries for
    // one decision.
    await act(async () => {
      await useWorkspace.getState().resolveApproval("req-1", {
        outcome: "approve",
        scope: { scope: "once" },
      });
    });

    expect(api.rulesResolve).toHaveBeenCalledTimes(1);
    expect(api.rulesResolve).toHaveBeenCalledWith("req-1", {
      outcome: "approve",
      scope: { scope: "once" },
    });
    expect(api.rulesPending).toHaveBeenCalledTimes(1);
    expect(useWorkspace.getState().pendingApprovals).toHaveLength(0);
  });

  it("the_sheet_routes_its_decision_through_the_store_and_not_past_it", async () => {
    // Substituting the store's decision path changes what the button does, which is what
    // "one path" means operationally: a second rendering cannot be given a decision path
    // the sheet does not also take.
    const decide = vi.fn().mockResolvedValue(true);
    useWorkspace.setState({ resolveApproval: decide });
    const { container } = render(<ApprovalSheet />);

    await act(async () => {
      fireEvent.click(button(container, "Approve for this workspace"));
    });

    expect(decide).toHaveBeenCalledWith("req-1", {
      outcome: "approve",
      scope: { scope: "workspace" },
    });
    expect(api.rulesResolve).not.toHaveBeenCalled();
  });

  it("an_edited_command_is_sent_as_an_edit_and_run_and_survives_a_refused_decision", async () => {
    // A refusal from the host is not a decision. The request stays up, the user's edit
    // stays in the box — retyping it would be the interface losing an answer it already
    // has — and the reason is said rather than swallowed.
    vi.mocked(api.rulesResolve).mockRejectedValue({ message: "rules engine unavailable" });
    const { container } = render(<ApprovalSheet />);

    const box = container.querySelector<HTMLTextAreaElement>(
      '[data-testid="approval-action"]',
    )!;
    fireEvent.change(box, { target: { value: "rm -rf build/artifacts" } });

    await act(async () => {
      fireEvent.click(button(container, "Run edited command"));
    });

    expect(api.rulesResolve).toHaveBeenCalledWith("req-1", {
      outcome: "edit_and_run",
      command: "rm -rf build/artifacts",
    });
    expect(box.value).toBe("rm -rf build/artifacts");
    expect(useWorkspace.getState().pendingApprovals).toHaveLength(1);
    expect(useWorkspace.getState().notices).toContain("rules engine unavailable");
    // And the sheet can be answered again: a failed decision that left every button
    // disabled would be a gate nobody can pass.
    expect(button(container, "Deny").disabled).toBe(false);
  });
});
