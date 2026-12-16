/**
 * @vitest-environment jsdom
 *
 * What the window does when a permission was answered somewhere it could not see.
 *
 * The macOS notification banner offers Deny and Open, and an Approve pressed on one an
 * earlier build posted approves nothing (#260). Its Deny runs the same `rules_resolve`
 * path the approval sheet runs. Everything about the decision itself is
 * the host's and is asserted against a real rules engine and a real audit table in
 * `crates/tervin-app/tests/approval_decision_path.rs`. What is left for the window is
 * one thing, and it is the thing that would be easy to leave out: the workspace
 * repopulates `pendingApprovals` when a Thread *asks* for a permission and never learned
 * when one stopped being pending, because until that banner existed every answer came
 * from this window. Without the subscription tested here, denying from a banner leaves
 * the sheet on screen still asking a question that has already been answered.
 *
 * The other half is the interesting one. A banner that was swiped away decided nothing,
 * and re-reading the pending set there would be a round trip to learn that nothing
 * moved — so the non-decision says so on the notice rail and leaves the list alone.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace } from "./lib/store";

/** Every handler currently subscribed, by event name. */
let listeners: Map<string, Set<(payload: unknown) => void>>;
/** How many times the host was asked what is still pending. */
let pendingCalls: number;
/** What the next `rules_pending` answers with. */
let pending: api.ApprovalRequest[];

/** A held request, shaped as `rules_pending` serves one. */
const HELD = {
  id: "req-banner",
  action: "sudo launchctl unload /Library/LaunchDaemons/com.example.plist",
  kind: "command",
  cwd: "/tmp/project",
  host: "local",
  thread_id: null,
  actor: "claude-code",
  risk: {
    level: "critical",
    categories: ["privilege"],
    reasons: ["Runs with elevated privileges"],
    side_effects: ["A system daemon is unloaded"],
    matched_rule: null,
    enforceable: true,
  },
  reason: "Runs a command as root.",
  interceptable: true,
  created_at: "2026-01-01T00:00:00Z",
  available_scopes: [{ scope: "once" }],
} as unknown as api.ApprovalRequest;

function backend(): void {
  listeners = new Map();
  pendingCalls = 0;
  pending = [HELD];

  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const set = listeners.get(event) ?? new Set();
    set.add(handler as (payload: unknown) => void);
    listeners.set(event, set);
    return Promise.resolve(() => {
      set.delete(handler as (payload: unknown) => void);
    });
  });

  vi.spyOn(api, "rulesPending").mockImplementation(async () => {
    pendingCalls += 1;
    return pending;
  });
  vi.spyOn(api, "agentsOverview").mockResolvedValue({
    profiles: [],
    default_profile: null,
    launch_options: {},
    tiers: {}, model_selection: {},
    profiles_path: "/tmp/agents.toml",
    mcp_path: "/tmp/mcp.json",
  });
  vi.spyOn(api, "agentsDiscovery").mockResolvedValue({
    discovered: [],
    import_candidates: [],
  });
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend-1",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
}

/** Deliver a backend event to everything listening for it. */
async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of listeners.get(event) ?? []) handler(payload);
  });
  await act(async () => {
    for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

function sheet(container: HTMLElement): Element | null {
  return container.querySelector('[data-testid="approval-sheet"]');
}

function notices(container: HTMLElement): string {
  return [...container.querySelectorAll('[data-testid="notice"]')]
    .map((n) => n.textContent ?? "")
    .join("\n");
}

beforeAll(installBrowserGaps);

beforeEach(() => {
  setWindowWidth(1400);
  resetWorkspace();
  backend();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a permission answered from the notification banner", () => {
  it("stops_being_asked_about_in_the_window_once_the_banner_denied_it", async () => {
    useWorkspace.setState({ pendingApprovals: [HELD] });
    const { container } = await mountApp();
    expect(sheet(container)).not.toBeNull();
    const atStartup = pendingCalls;

    // The host answered it from the banner and says so. The set is re-read rather than
    // trimmed here, because what is still pending is the rules engine's to know: an
    // outcome can do more to it than remove one row.
    pending = [];
    await emit(api.APPROVAL_RESOLVED_EVENT, {
      requestId: HELD.id,
      result: "denied",
      command: null,
      notice: null,
      via: null,
    } satisfies api.ApprovalResolved);

    expect(pendingCalls).toBe(atStartup + 1);
    expect(useWorkspace.getState().pendingApprovals).toEqual([]);
    expect(sheet(container)).toBeNull();
  });

  it("says_a_dismissed_banner_decided_nothing_and_leaves_the_request_on_screen", async () => {
    useWorkspace.setState({ pendingApprovals: [HELD] });
    const { container } = await mountApp();
    const atStartup = pendingCalls;

    const message =
      "The banner was dismissed. Dismissing is not deciding, so the request is still " +
      "waiting in Tervin.";
    await emit(api.APPROVAL_RESOLVED_EVENT, {
      requestId: HELD.id,
      result: null,
      command: null,
      notice: message,
      via: null,
    } satisfies api.ApprovalResolved);

    expect(notices(container)).toContain("Dismissing is not deciding");
    // Nothing was decided, so nothing is re-read and the question is still on screen —
    // which is the sentence's own claim, asserted rather than only printed.
    expect(pendingCalls).toBe(atStartup);
    expect(sheet(container)).not.toBeNull();
    // And nothing is published to a waiter either. Settling a wait on a banner somebody
    // swiped away would run the action the question is still asking about.
    expect(useWorkspace.getState().lastApprovalAnswer).toBeNull();
  });

  it("is_published_where_whatever_raised_the_request_can_hear_it", async () => {
    useWorkspace.setState({ pendingApprovals: [HELD] });
    await mountApp();

    // The other half of this route, and the half that was missing. Re-reading the
    // pending set takes the question off the screen; it tells nothing to whatever was
    // waiting for the answer. `lastApprovalAnswer` is where a waiter reads it, through
    // `steprunner`'s `watchApprovals` port, and
    // until this existed a workflow step denied from the banner sat waiting for a word
    // that was never going to arrive in this window.
    pending = [];
    await emit(api.APPROVAL_RESOLVED_EVENT, {
      requestId: HELD.id,
      result: "denied",
      command: null,
      notice: null,
      via: null,
    } satisfies api.ApprovalResolved);

    // The host's word and the host's command, which a denial has none of.
    expect(useWorkspace.getState().lastApprovalAnswer).toEqual({
      requestId: HELD.id,
      result: "denied",
      command: null,
      origin: null,
    });
  });

  it("a_refusal_taken_over_the_socket_is_announced_naming_the_tool", async () => {
    useWorkspace.setState({ pendingApprovals: [HELD] });
    const { container } = await mountApp();

    // A banner's own refusal names no tool and is announced as nothing: the person who
    // pressed it already knows.
    pending = [];
    await emit(api.APPROVAL_RESOLVED_EVENT, {
      requestId: HELD.id,
      result: "denied",
      command: null,
      notice: null,
      via: null,
    } satisfies api.ApprovalResolved);
    const said = () =>
      [...container.querySelectorAll('[data-slot="toast"]')].map((t) => t.textContent ?? "");
    expect(said().join("\n")).not.toContain("Refused via");

    // One taken over the socket was taken by nobody at this window, so it is said, with
    // the tool's own name, and its verb opens the audit where the row is.
    await emit(api.APPROVAL_RESOLVED_EVENT, {
      requestId: "req-socket",
      result: "denied",
      command: null,
      notice: null,
      via: "telegram-bridge",
    } satisfies api.ApprovalResolved);
    const toast = [...container.querySelectorAll('[data-slot="toast"]')].find((t) =>
      t.textContent?.includes("Refused via"),
    );
    expect(toast?.querySelector('[data-slot="toast-text"]')?.textContent).toBe(
      "Refused via telegram-bridge.",
    );
    expect(toast?.textContent).not.toContain("Recorded in the audit");
    const verb = [...(toast?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent === "Audit",
    );
    expect(verb, "the toast offers no Audit").toBeTruthy();
    await act(async () => {
      fireEvent.click(verb!);
    });
    expect(useWorkspace.getState().surface).toBe("settings");
  });
});
