/**
 * @vitest-environment jsdom
 *
 * The sheet for a request a person must answer, once.
 *
 * An agent whose runtime takes Tervin's answer as the decision itself asks under
 * `Answering::HumanOnce`, and the host refuses any answer but Allow once or Deny. A
 * control the host would refuse is a control that lies, so the sheet does not draw it:
 * no Task or Workspace grant, and no editable command, because the agent runs its own.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { ApprovalSheet } from "./ApprovalSheet";

function request(onceOnly: boolean): api.ApprovalRequest {
  return {
    id: "req-once",
    action: "cargo publish",
    kind: "command",
    cwd: "/Users/dev/proj",
    host: "local",
    thread_id: "thr1",
    actor: "codex",
    risk: {
      level: "high",
      categories: ["publishing"],
      reasons: ["Publishes to a registry."],
      side_effects: [],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Publishes to a registry.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: onceOnly
      ? [{ scope: "once" }]
      : [{ scope: "once" }, { scope: "task", thread_id: "thr1" }, { scope: "workspace" }],
    once_only: onceOnly,
  };
}

function show(onceOnly: boolean): HTMLElement {
  useWorkspace.setState({ pendingApprovals: [request(onceOnly)], notices: [] });
  return render(<ApprovalSheet />).container;
}

afterEach(cleanup);
beforeEach(() => {
  useWorkspace.setState({ pendingApprovals: [], notices: [] });
});

describe("a request a person must answer, once", () => {
  it("draws_only_the_answers_the_host_takes", () => {
    const c = show(true);
    expect(c.querySelector('[data-testid="approval-allow-once"]')).not.toBeNull();
    expect(c.querySelector('[data-testid="approval-deny"]')).not.toBeNull();
    expect(c.querySelector('[data-testid="approval-approve-workspace"]')).toBeNull();
    expect(c.textContent).not.toContain("this task");
    expect(c.querySelector('[data-testid="approval-once-only"]')?.textContent).toContain(
      "allowed once or denied",
    );
  });

  it("does_not_offer_an_edit_the_agent_could_not_receive", () => {
    const c = show(true);
    const action = c.querySelector('[data-testid="approval-action"]') as HTMLTextAreaElement;
    expect(action.readOnly).toBe(true);
  });

  it("a_line_for_another_machine_is_said_to_be_typed_and_not_to_run", () => {
    for (const actor of ["user", "external tool “a-tool”"]) {
      const there = { ...request(true), thread_id: null, host: "build", actor };
      useWorkspace.setState({ pendingApprovals: [there], notices: [] });
      const { container, unmount } = render(<ApprovalSheet />);
      expect(container.textContent).toContain("the line to type on build");
      expect(container.querySelector('[data-testid="approval-once-only"]')?.textContent).toContain(
        "typed only on your answer here",
      );
      expect(container.textContent).not.toMatch(/will run|This agent|runs only/);
      unmount();
    }
  });

  it("an_ordinary_request_keeps_every_scope_it_offers", () => {
    const c = show(false);
    expect(c.querySelector('[data-testid="approval-approve-workspace"]')).not.toBeNull();
    expect(c.querySelector('[data-testid="approval-once-only"]')).toBeNull();
    // Read-only all the same: this request is an agent's (it carries a Thread), and an
    // agent's runtime cannot be handed an edited command, so the host refuses one (#153).
    const action = c.querySelector('[data-testid="approval-action"]') as HTMLTextAreaElement;
    expect(action.readOnly).toBe(true);
  });
});

describe("an edit belongs to the request it was typed on", () => {
  it("an_edit_left_on_one_request_does_not_reach_the_once_only_one_behind_it", async () => {
    const { fireEvent } = await import("@testing-library/react");
    const first = { ...request(false), id: "req-first", action: "ls" };
    const second = request(true);
    useWorkspace.setState({ pendingApprovals: [first, second], notices: [] });
    const { container, rerender } = render(<ApprovalSheet />);
    const action = container.querySelector('[data-testid="approval-action"]') as HTMLTextAreaElement;
    fireEvent.change(action, { target: { value: "ls -la" } });
    // Answered somewhere else: the banner or the menu takes the first off the queue.
    useWorkspace.setState({ pendingApprovals: [second] });
    rerender(<ApprovalSheet />);
    const now = container.querySelector('[data-testid="approval-action"]') as HTMLTextAreaElement;
    expect(now.value).toBe("cargo publish");
    expect(container.querySelector('[data-testid="approval-allow-once"]')).not.toBeNull();
    expect(container.textContent).not.toContain("edited");
  });
});
