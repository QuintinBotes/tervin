/**
 * @vitest-environment jsdom
 *
 * The approval drawn in the pane where the command would run (spec 048, phase 3).
 *
 * Driven through the mounted workspace with a real `Terminal` in the pane, because the claims
 * are about where a keystroke goes: the card takes no focus and is not an overlay, so what
 * keeps plain Return from answering the agent's own prompt, or running a line in the shell,
 * is the pane refusing the keystroke while its approval is drawn.
 *
 * The chords the design draws on the card's buttons (Cmd+Return, Cmd+.) wait for a review
 * that has not run; `no_chord_answers_a_pending_permission_request` in
 * `app.keybindings.dom.test.tsx` holds that no chord answers.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import * as api from "./lib/api";
import { overlayOpen, useWorkspace } from "./lib/store";

const THREAD = "thr_inline";

function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req_inline",
    action: "git push --force-with-lease origin fix/checkout-retry",
    kind: "command",
    cwd: "/Users/dev/proj",
    host: "local",
    thread_id: THREAD,
    actor: "claude-1",
    risk: {
      level: "high",
      categories: [],
      reasons: ["Force push can overwrite commits on the remote branch."],
      side_effects: [],
      matched_rule: "git push --force*",
    },
    reason: "Force push can overwrite commits on the remote branch.",
    interceptable: true,
    created_at: new Date(Date.now() - 2 * 60_000).toISOString(),
    available_scopes: [
      { scope: "once" },
      { scope: "task", thread_id: THREAD },
      { scope: "workspace" },
    ],
    ...over,
  } as api.ApprovalRequest;
}

/** Where a keystroke in a pane lands: xterm's own hidden textarea. */
function paneInput(): HTMLElement {
  const input = document.querySelector<HTMLElement>(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered");
  return input;
}

function card(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-testid="approval-card"]');
}

/** Bytes written to the pane's PTY, decoded. */
function written(): string[] {
  return vi
    .mocked(api.ptyWrite)
    .mock.calls.map(([, bytes]) => new TextDecoder().decode(bytes as Uint8Array));
}

/** Mount, wait for the pane's session, and put an agent in it the way the host reports one. */
async function paneWithAgent(): Promise<string> {
  await mountApp();
  const paneId = useWorkspace.getState().tabs[0]!.activePaneId!;
  await waitFor(() => expect(useWorkspace.getState().panes[paneId]?.backendId).toBeTruthy());
  act(() => {
    useWorkspace.getState().observeThread(
      {
        id: THREAD,
        pane_id: "backend_inline",
        task_title: "fix the flaky checkout test",
        state: "waiting_for_permission",
        agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "1" },
      } as unknown as api.ObservedThread,
      paneId,
    );
  });
  return paneId;
}

function ask(...requests: api.ApprovalRequest[]): void {
  act(() => {
    useWorkspace.setState({ pendingApprovals: requests });
  });
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  resetWorkspace();
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "rulesPending").mockResolvedValue([]);
  vi.spyOn(api, "ptySpawn").mockImplementation(
    async () =>
      ({
        pane_id: "backend_inline",
        shell: "zsh",
        integration_installed: true,
        integration_note: null,
      }) as Awaited<ReturnType<typeof api.ptySpawn>>,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("an approval drawn in its pane", () => {
  it("draws_the_request_in_the_pane_whose_thread_asked_and_not_as_the_sheet", async () => {
    const paneId = await paneWithAgent();
    ask(request());

    const drawn = card();
    expect(drawn, "the request was not drawn in the pane").not.toBeNull();
    expect(document.querySelector(`[data-pane="${paneId}"]`)!.contains(drawn)).toBe(true);
    expect(drawn!.textContent).toContain("Agent is waiting for approval");
    expect(drawn!.textContent).toContain("claude-1 · waiting 2 min");
    expect(drawn!.textContent).toContain("git push --force-with-lease origin fix/checkout-retry");
    expect(drawn!.textContent).toContain("Why this was flagged");
    expect(drawn!.textContent).toContain("Matches your rule git push --force*.");
    expect(drawn!.textContent).toContain("Your answer is recorded in History.");
    expect(document.body.textContent).toContain("claude-1 is paused until you answer.");
    // The modal is for requests no pane is drawing.
    expect(document.querySelector('[data-testid="approval-sheet"]')).toBeNull();
  });

  it("an_agent_at_its_tasks_token_limit_is_let_on_by_a_higher_limit_or_stopped", async () => {
    await paneWithAgent();
    const raise = vi.spyOn(api, "taskTokenLimit").mockResolvedValue({} as api.TaskCard);
    ask(
      request({
        reason: "This Task's agents have used 120 tokens, and its limit is 100.",
        limit: { task_id: "task_1", used: 120, limit: 100 },
      }),
    );
    expect(card()!.textContent).toContain("have used 120 tokens, and its limit is 100");
    const button = (name: string) =>
      [...card()!.querySelectorAll("button")].find((b) => b.textContent === name)!;
    const field = card()!.querySelector("input")!;
    // What is already used would be held again at once.
    fireEvent.change(field, { target: { value: "120" } });
    expect(button("Raise the limit").disabled).toBe(true);
    fireEvent.change(field, { target: { value: "5,000" } });
    fireEvent.click(button("Raise the limit"));
    await waitFor(() => expect(raise).toHaveBeenCalledWith("task_1", 5000));

    ask(request({ id: "req_2", limit: { task_id: "task_1", used: 120, limit: 100 } }));
    const answer = vi.spyOn(api, "rulesResolve").mockResolvedValue({ result: "unknown", command: null });
    const stop = vi.spyOn(api, "threadInterrupt").mockResolvedValue(undefined);
    // Answered in another window first: what the agent is doing now is not what was asked.
    fireEvent.click(button("Stop the agent"));
    await waitFor(() => expect(answer).toHaveBeenCalled());
    await waitFor(() => expect(card()).toBeNull());
    expect(stop).not.toHaveBeenCalled();

    ask(request({ id: "req_2", limit: { task_id: "task_1", used: 120, limit: 100 } }));
    answer.mockResolvedValue({ result: "denied", command: null });
    fireEvent.click(button("Stop the agent"));
    await waitFor(() => expect(stop).toHaveBeenCalledWith(THREAD));
    expect(answer).toHaveBeenCalledWith("req_2", expect.objectContaining({ outcome: "deny" }));
  });

  it("any_other_request_offers_no_token_limit", async () => {
    await paneWithAgent();
    ask(request());
    expect(card()!.querySelector("input")).toBeNull();
  });

  it("the_card_draws_no_key_caps_and_no_edit_rule_link", async () => {
    // The chords wait for a review, and nothing in the host saves a rule: a key cap for a
    // chord that does nothing and a link to an editor that does not exist would each be a
    // control that cannot act.
    await paneWithAgent();
    ask(request());
    expect(card()!.querySelector("kbd, [data-slot='kbd']")).toBeNull();
    expect(card()!.textContent).not.toMatch(/⌘|Edit rule/);
    expect(card()!.querySelector("a")).toBeNull();
  });

  it("the_card_says_nothing_about_an_agents_stated_reason_because_no_field_carries_one", async () => {
    // `ApprovalRequest.reason` is Tervin's sentence (the rule's or the classifier's), never
    // the agent's; labelling it "Agent's stated reason" would put words in its mouth.
    await paneWithAgent();
    ask(request());
    expect(card()!.textContent).not.toContain("Agent's stated reason");
    expect(card()!.textContent).not.toContain("Not verified by Tervin");
  });

  it("plain_return_with_an_approval_pending_answers_nothing", async () => {
    await paneWithAgent();

    // Non-vacuity: with nothing pending, Return reaches the shell. xterm reads `keyCode`.
    act(() => {
      fireEvent.keyDown(paneInput(), { key: "Enter", keyCode: 13 });
    });
    await waitFor(() => expect(written()).toContain("\r"));
    vi.mocked(api.ptyWrite).mockClear();
    const resolve = vi.spyOn(api, "rulesResolve");

    ask(request());
    act(() => {
      fireEvent.keyDown(paneInput(), { key: "Enter", keyCode: 13 });
      fireEvent.keyDown(paneInput(), { key: "y", keyCode: 89 });
    });
    await act(async () => {});

    expect(written(), "a keystroke reached the pane while its approval was drawn").toEqual([]);
    expect(resolve).not.toHaveBeenCalled();
    expect(useWorkspace.getState().pendingApprovals).toHaveLength(1);
    expect(document.body.textContent).toContain("Typing in this pane is held until you answer.");
  });

  it("typing_in_the_pane_when_a_request_arrives_keeps_focus_where_it_was", async () => {
    await paneWithAgent();
    paneInput().focus();
    expect(document.activeElement).toBe(paneInput());

    ask(request());
    expect(card()).not.toBeNull();
    // Nothing moved the keyboard: the card is not a dialog and takes no focus.
    expect(document.activeElement).toBe(paneInput());
    expect(overlayOpen(useWorkspace.getState())).toBe(false);
  });

  it("answers_through_the_same_call_the_sheet_makes", async () => {
    await paneWithAgent();
    const resolve = vi.spyOn(api, "rulesResolve").mockResolvedValue({ result: "approved" } as never);
    ask(request());

    await act(async () => {
      fireEvent.click(card()!.querySelector('[data-testid="approval-card-allow"]')!);
    });
    expect(resolve).toHaveBeenCalledWith("req_inline", { outcome: "approve", scope: { scope: "once" } });

    resolve.mockClear();
    ask(request({ id: "req_two" }));
    await act(async () => {
      fireEvent.click(card()!.querySelector('[data-testid="approval-card-deny"]')!);
    });
    expect(resolve).toHaveBeenCalledWith("req_two", { outcome: "deny", reason: "Denied by the user." });
  });

  it("always_deny_on_the_card_adds_the_rule_and_refuses", async () => {
    vi.spyOn(api, "rulesList").mockResolvedValue([]);
    const add = vi.spyOn(api, "rulesAdd").mockResolvedValue({} as api.PolicyRule);
    const resolve = vi
      .spyOn(api, "rulesResolve")
      .mockResolvedValue({ result: "denied", command: null });
    await paneWithAgent();
    ask(request());
    await act(async () => {
      fireEvent.click(within(card()!).getByText("Always deny this"));
    });
    expect(add.mock.calls[0]?.[0].pattern).toEqual({ match: "exact", command: request().action });
    expect(resolve.mock.calls[0]?.[1]).toMatchObject({ outcome: "deny" });
  });

  it("a_request_tervin_cannot_stop_says_observed_and_offers_no_allow", async () => {
    await paneWithAgent();
    ask(request({ interceptable: false }));
    const text = card()!.textContent ?? "";
    expect(text).toContain("Agent action observed");
    expect(text).not.toContain("Allow once");
    expect(text).not.toContain("Agent is waiting for approval");
    expect(card()!.querySelector('[data-testid="approval-card-allow"]')!.textContent).toBe(
      "Acknowledge",
    );
    // Nothing is held, so nothing says the agent is paused.
    expect(document.body.textContent).not.toContain("is paused until you answer");
  });

  it("an_expired_hold_says_the_answer_no_longer_reaches_the_agent", async () => {
    await paneWithAgent();
    ask(request({ holds_until: new Date(Date.now() - 60_000).toISOString() }));
    expect(card()!.querySelector('[data-testid="approval-card-too-late"]')).not.toBeNull();
  });

  it("a_request_with_no_pane_is_still_answerable", async () => {
    // A command a rule held in a pane with no Thread carries `thread_id: null`, and
    // `ApprovalRequest` names no pane: it is never drawn in a guessed pane. The sheet,
    // the waiting slot and Agents answer it, as before.
    await paneWithAgent();
    ask(request({ id: "req_nopane", thread_id: null }));
    expect(card()).toBeNull();
    expect(document.querySelector('[data-testid="approval-sheet"]')).not.toBeNull();
  });

  it("two_requests_in_one_pane_are_answered_one_at_a_time", async () => {
    await paneWithAgent();
    ask(request({ id: "req_a" }), request({ id: "req_b", action: "rm -rf build" }));
    expect(document.querySelectorAll('[data-testid="approval-card"]')).toHaveLength(1);
    expect(card()!.textContent).toContain("Request 1 of 2 in this pane");
    expect(card()!.textContent).not.toContain("rm -rf build");
  });

  it("a_once_only_request_offers_one_yes_and_the_two_refusals", async () => {
    await paneWithAgent();
    ask(request({ once_only: true, available_scopes: [{ scope: "once" }] }));
    expect(card()!.querySelector('[data-testid="approval-card-more"]')).toBeNull();
    expect(card()!.querySelectorAll("button")).toHaveLength(3);
  });

  it("the_wider_scopes_a_request_offers_are_all_reachable", async () => {
    await paneWithAgent();
    const resolve = vi.spyOn(api, "rulesResolve").mockResolvedValue({ result: "approved" } as never);
    ask(request());
    const more = card()!.querySelector<HTMLElement>('[data-testid="approval-card-more"]');
    expect(more, "the task and workspace scopes have no route").not.toBeNull();
    await act(async () => {
      fireEvent.click(more!);
    });
    const task = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-testid="approval-card-scope-task"]');
      if (!found) throw new Error("the menu did not open");
      return found;
    });
    expect(document.querySelector('[data-testid="approval-card-scope-workspace"]')).not.toBeNull();
    await act(async () => {
      fireEvent.click(task);
    });
    expect(resolve).toHaveBeenCalledWith("req_inline", {
      outcome: "approve",
      scope: { scope: "task", thread_id: THREAD },
    });
  });
});
