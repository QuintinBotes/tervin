/**
 * @vitest-environment jsdom
 *
 * An approval's action drawn as it will run (#297): a run of spaces and a line break kept,
 * and a character that draws as nothing named, on every surface that answers one.
 */

import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type * as api from "@/lib/api";
import { useWorkspace } from "@/lib/store";
import { ContextInspector } from "@/components/ContextInspector";
import { AgentsSurface } from "@/surfaces/agents/AgentsSurface";
import { ApprovalCard } from "./ApprovalCard";

const ACTION = "sudo cat 'report  final.txt'\necho​done";

function request(): api.ApprovalRequest {
  return {
    id: "req-drawn",
    action: ACTION,
    kind: "command",
    cwd: "/Users/dev/proj",
    host: "local",
    thread_id: "thr1",
    actor: "claude-code",
    risk: { level: "high", categories: [], reasons: [], side_effects: [], matched_rule: null, enforceable: true },
    reason: "Only a person may answer this.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }],
  } as api.ApprovalRequest;
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});
afterEach(cleanup);

/** Whether the element, or the text box inside it, keeps every space and line break. jsdom
 * computes an inline style but not a utility class, so the class is read as written. */
function keepsSpaces(el: Element): boolean {
  const inner = el.querySelector("bdi");
  if (inner && getComputedStyle(inner).whiteSpace === "break-spaces") return true;
  return el.classList.contains("whitespace-pre-wrap");
}

describe.each([
  ["the pane card", "approval-card-command", () => <ApprovalCard request={request()} total={1} />],
  ["the queue row", "approval-inbox-action", () => <AgentsSurface />],
  ["the inspector", "inspector-command", () => <ContextInspector />],
])("%s", (_name, testId, draw) => {
  it("draws_the_action_with_its_spaces_kept_and_its_invisible_character_named", () => {
    useWorkspace.setState({
      pendingApprovals: [request()],
      notices: [],
      // The inspector draws the active Thread's question; the queue draws it with none.
      threads: testId !== "inspector-command" ? {} : {
        thr1: {
          id: "thr1",
          profileId: "profile_1",
          runtimeId: "claude-code",
          title: "Read the report",
          state: "waiting_for_permission",
          events: [],
          capabilities: { tier: "enhanced_cli" } as unknown as api.Capabilities,
          permissions: null,
          info: null,
          paneId: null,
        },
      },
      activeThreadId: testId !== "inspector-command" ? null : "thr1",
      inspectorOpen: true,
      inspectorForceClosed: false,
      inspectorPin: null,
    });
    const { getByTestId } = render(draw());
    const drawn = getByTestId(testId);
    expect(keepsSpaces(drawn)).toBe(true);
    expect(drawn.textContent).toContain("report  final.txt'\necho");
    expect(drawn.querySelector('[aria-label="code point U+200B"]')).not.toBeNull();
  });
});
