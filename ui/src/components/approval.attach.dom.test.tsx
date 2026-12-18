/**
 * @vitest-environment jsdom
 *
 * A read of a browser preview an agent asked for (spec 034 US3): the person attaches it once, or
 * refuses it. Nothing runs, so the sheet does not offer to run or not run anything.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { ApprovalCard } from "../design/tervin/ApprovalCard";
import { ApprovalSheet } from "./ApprovalSheet";

function request(action: string): api.ApprovalRequest {
  return {
    id: "req-attach",
    action,
    kind: "tool_call",
    cwd: "/proj",
    host: "local",
    thread_id: null,
    actor: "a program holding the token of Thread thr1",
    risk: {
      level: "low",
      categories: [],
      reasons: ["Thread thr1 asks for a screenshot of http://localhost:3000/."],
      side_effects: [],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Only a person may answer this.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }],
    once_only: true,
  } as api.ApprovalRequest;
}

afterEach(cleanup);
beforeEach(() => {
  useWorkspace.setState({ pendingApprovals: [], notices: [] });
});

describe("a read of a preview an agent asked for", () => {
  it("the_sheet_offers_attach_once_and_refuse", () => {
    useWorkspace.setState({
      pendingApprovals: [request("browser-read screenshot at http://localhost:3000")],
      notices: [],
    });
    const c = render(<ApprovalSheet />).container;
    expect(c.querySelector('[data-testid="approval-allow-once"]')?.textContent).toBe("Attach once");
    expect(c.querySelector('[data-testid="approval-deny"]')?.textContent).toBe("Refuse");
  });

  it("the_pane_card_offers_attach_once_and_refuse", () => {
    const c = render(
      <ApprovalCard request={request("browser-read console at http://localhost:3000")} total={1} />,
    ).container;
    expect(c.querySelector('[data-testid="approval-card-allow"]')?.textContent).toBe("Attach once");
    expect(c.querySelector('[data-testid="approval-card-deny"]')?.textContent).toBe("Refuse");
  });

  it("any_other_request_keeps_its_own_words", () => {
    const c = render(
      <ApprovalCard request={request("browser-act click at http://localhost:3000")} total={1} />,
    ).container;
    expect(c.querySelector('[data-testid="approval-card-allow"]')?.textContent).toBe("Allow once");
  });
});
