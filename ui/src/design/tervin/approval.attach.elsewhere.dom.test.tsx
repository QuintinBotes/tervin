/**
 * @vitest-environment jsdom
 *
 * A read of a browser preview an agent asked for (spec 034 US3) is attached on the approval sheet,
 * which shows the address it was taken from; the queue and the inspector send it there.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type * as api from "@/lib/api";
import { useWorkspace } from "@/lib/store";
import { ContextInspector } from "@/components/ContextInspector";
import { AgentsSurface } from "@/surfaces/agents/AgentsSurface";

function request(): api.ApprovalRequest {
  return {
    id: "req-attach",
    action: "browser-read screenshot at http://localhost:3000",
    kind: "tool_call",
    cwd: "/proj",
    host: "local",
    thread_id: "thr1",
    actor: "a program holding the token of Thread thr1",
    risk: { level: "low", categories: [], reasons: [], side_effects: [], matched_rule: null, enforceable: true },
    reason: "Only a person may answer this.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }],
    once_only: true,
  } as api.ApprovalRequest;
}

afterEach(cleanup);

describe("a read of a preview, away from the sheet", () => {
  // The sheet shows the address the read was taken from; a surface that does not is not where it
  // is attached.
  it("the_queue_and_the_inspector_send_it_to_the_sheet", () => {
    useWorkspace.setState({ pendingApprovals: [request()], notices: [], threads: {}, activeThreadId: null } as never);
    const queue = render(<AgentsSurface />).container;
    const approve = queue.querySelector('[data-testid="approval-inbox-approve"]') as HTMLButtonElement;
    expect(approve.disabled || approve.getAttribute("aria-disabled") === "true").toBe(true);
    cleanup();
    useWorkspace.setState({
      pendingApprovals: [request()],
      notices: [],
      threads: {
        thr1: {
          id: "thr1",
          profileId: "profile_1",
          runtimeId: "claude-code",
          title: "Look at the page",
          state: "waiting_for_permission",
          events: [],
          capabilities: { tier: "enhanced_cli" } as unknown as api.Capabilities,
          permissions: null,
          info: null,
          paneId: null,
        },
      },
      activeThreadId: "thr1",
      inspectorOpen: true,
      inspectorForceClosed: false,
      inspectorPin: null,
    } as never);
    const inspector = render(<ContextInspector />).container;
    expect(inspector.querySelector('[data-testid="inspector-approve"]')).toBeNull();
  });

});
