/**
 * @vitest-environment jsdom
 *
 * A command a tool outside sent over the control socket, put to the person (#555).
 *
 * The sheet says it came from an external tool, writes the name the tool gave as the tool's own
 * claim, and writes out every invisible character in the line, because the line runs exactly as
 * shown on Allow once.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { ApprovalSheet } from "./ApprovalSheet";

function request(actor: string, action: string): api.ApprovalRequest {
  return {
    id: "req-ext",
    action,
    kind: "command",
    cwd: "/Users/dev/proj",
    host: "local",
    thread_id: null,
    actor,
    risk: {
      level: "moderate",
      categories: [],
      reasons: ["On approval Tervin types it into pane p1 on a cleared line and presses Return."],
      side_effects: [],
      matched_rule: null,
      enforceable: true,
    },
    reason: "The person asked to see this one first.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }],
    once_only: true,
  };
}

function show(actor: string, action = "cargo publish"): HTMLElement {
  useWorkspace.setState({ pendingApprovals: [request(actor, action)], notices: [] });
  return render(<ApprovalSheet />).container;
}

const testId = (c: HTMLElement, id: string) => c.querySelector(`[data-testid="${id}"]`);

afterEach(cleanup);
beforeEach(() => {
  useWorkspace.setState({ pendingApprovals: [], notices: [] });
});

describe("a command from outside", () => {
  it("reads_the_name_back_out_of_the_hosts_frame_and_nothing_else", () => {
    expect(api.externalName("external tool “agent-x”")).toBe("agent-x");
    expect(api.externalName("an unnamed external tool")).toBeNull();
    expect(api.externalName("user")).toBeUndefined();
    expect(api.externalName("claude-code")).toBeUndefined();
  });

  it("says_it_came_from_an_external_tool_and_marks_the_name_as_its_own_claim", () => {
    const c = show("external tool “agent-x”");
    expect(testId(c, "approval-who")?.textContent).toContain("external tool");
    expect(testId(c, "approval-external-name")?.textContent).toBe("agent-x");
    expect(testId(c, "approval-external-claim")?.textContent).toContain("cannot check");
    // Allow once and Deny, and the sentence for a command from outside, not an agent's.
    expect(testId(c, "approval-approve-workspace")).toBeNull();
    expect(testId(c, "approval-once-only")?.textContent).toContain("from outside");
    expect((testId(c, "approval-action") as HTMLTextAreaElement).readOnly).toBe(true);
  });

  it("writes_out_a_name_that_would_reorder_itself", () => {
    const c = show("external tool “agent\u202Ex”");
    expect(testId(c, "approval-external-name")?.textContent).toBe("agentU+202Ex");
  });

  it("writes_out_every_invisible_character_in_the_line_that_will_run", () => {
    const c = show("external tool “agent-x”", "rm -rf ./build\u200B /");
    expect(testId(c, "approval-action-written-out")?.textContent).toContain(
      "rm -rf ./buildU+200B /",
    );
  });

  it("adds_nothing_for_a_line_with_nothing_invisible_in_it", () => {
    const c = show("external tool “agent-x”");
    expect(testId(c, "approval-action-written-out")).toBeNull();
    expect(testId(c, "approval-external-claim")).not.toBeNull();
  });

  it("draws_an_agents_request_as_before", () => {
    const c = show("codex");
    expect(testId(c, "approval-who")?.textContent).toBe("codex");
    expect(testId(c, "approval-external-claim")).toBeNull();
  });
});
