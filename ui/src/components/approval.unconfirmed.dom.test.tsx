/**
 * @vitest-environment jsdom
 *
 * A request from an ACP 2 agent, which waits for the answer and then acts itself (spec 033).
 *
 * The answer reaches it, so the request is held. Nothing confirms what it did with a refusal, so
 * no surface may say that it can be stopped, or that refusing refuses.
 */

import { afterEach, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { ApprovalCard } from "../design/tervin/ApprovalCard";
import { ApprovalSheet } from "./ApprovalSheet";

const request: api.ApprovalRequest = {
  id: "req-two",
  action: "cargo publish",
  kind: "command",
  cwd: "/project",
  host: "local",
  thread_id: "thr1",
  actor: "Agent",
  risk: {
    level: "high",
    categories: [],
    reasons: ["Publishes to a registry."],
    side_effects: [],
    matched_rule: null,
    enforceable: false,
  },
  reason: "Publishes to a registry.",
  interceptable: true,
  unconfirmed: true,
  created_at: "2026-01-01T00:00:00Z",
  available_scopes: [{ scope: "once" }],
  once_only: true,
};

afterEach(() => {
  cleanup();
  useWorkspace.setState({ pendingApprovals: [] });
});

it("the_sheet_says_a_refusal_is_not_confirmed_and_still_takes_one", () => {
  useWorkspace.setState({ pendingApprovals: [request], notices: [] });
  const { container, getByTestId } = render(<ApprovalSheet />);
  expect(getByTestId("approval-gate").textContent).toBe(t("gate.unconfirmed"));
  expect(getByTestId("approval-gate").className).not.toContain("text-success");
  expect(container.textContent).toContain(t("gate.unconfirmed.why"));
  expect(container.textContent).not.toContain(t("approval.held"));
  // The person can refuse, and the agent hears it: this is no observation either.
  expect(getByTestId("approval-deny").textContent).toBe(t("approval.dontRun"));
  expect(container.textContent).not.toContain(t("approval.cannotStop.lead"));
});

it("neither_surface_offers_an_answer_that_would_stand_for_the_next_request", () => {
  useWorkspace.setState({ pendingApprovals: [request], notices: [] });
  const sheet = render(<ApprovalSheet />);
  expect(sheet.queryByTestId("approval-always-deny")).toBeNull();
  cleanup();
  const card = render(<ApprovalCard request={request} total={1} />);
  expect(card.queryByTestId("approval-card-always-deny")).toBeNull();
  expect(card.queryByTestId("approval-card-more")).toBeNull();
});

it("the_card_in_the_pane_says_the_same", () => {
  const { container } = render(<ApprovalCard request={request} total={1} />);
  expect(container.textContent).toContain(t("gate.unconfirmed.why"));
  cleanup();
  const confirmed = render(<ApprovalCard request={{ ...request, unconfirmed: undefined }} total={1} />);
  expect(confirmed.container.textContent).not.toContain(t("gate.unconfirmed.why"));
});
