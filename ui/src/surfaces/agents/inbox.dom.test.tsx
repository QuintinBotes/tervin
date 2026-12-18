/**
 * @vitest-environment jsdom
 *
 * The queue of decisions, and the three things a row must not hide.
 *
 * The sheet answers one request. This lists all of them, and every claim below is about
 * something a list makes easy to get wrong:
 *
 *  1. **Order is what they reach, never the risk and never arrival.** The band says so
 *     out loud, which is what makes a re-ordering queue readable rather than one that
 *     moves a row out from under a pointer about to press *Don't run it*. The sort is
 *     stable, so a request arriving with the same reach as one on screen goes under it —
 *     and a request whose reach nothing could determine goes *above* the ones that are
 *     known rather than below them, because the bottom of this list means "narrowest" and
 *     nothing looked.
 *  2. **A row says where the command is pointed.** The risk level is identical wherever
 *     `rm -rf` is aimed, so a queue showing only the level ranks a command inside the copy
 *     of the repo the agent was handed alongside the same command two directories up.
 *  3. **A row says when the answer will not reach the agent** — and keeps its buttons,
 *     because the decision is still recorded and still meets the retry.
 *  4. **Both buttons move with the gate.** *Don't run it* is a promise about something
 *     that has not happened yet, and over an action Tervin only watched go past it is a
 *     promise about the past. The pair changes together, and the gate word beside them
 *     says which of the two worlds the row is in.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { AgentsSurface } from "./AgentsSurface";
import { ToastHost } from "../../shell/ToastHost";

function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req-1",
    action: "rm -rf ./build",
    kind: "command",
    cwd: "/Users/dev/proj/wt/thr1",
    host: "local",
    thread_id: "thr1",
    actor: "claude-code",
    risk: {
      level: "high",
      categories: ["filesystem_write"],
      reasons: ["Removes a directory tree"],
      side_effects: [],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Deletes files.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }],
    ...over,
  };
}

function show(pending: api.ApprovalRequest[]): HTMLElement {
  useWorkspace.setState({ pendingApprovals: pending, notices: [] });
  return render(<AgentsSurface />).container;
}

const decisionPath = useWorkspace.getState().resolveApproval;

beforeAll(() => {
  // The surface draws the composer under the table, and jsdom implements neither call.
  // They exist in every real browser and in the WebView Tervin ships.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  vi.restoreAllMocks();
  // `deferredApprovalId` is reset with the rest: it is what decides whether the sheet is
  // over this queue, so one test leaving it set is one that changes what the next test is
  // looking at.
  //
  // The whole surface is mounted rather than a queue component, so the zones under the
  // inbox are named here too. Left to whatever ran last, a Thread from another file would
  // put a table under the queue and a row of it into the text these claims read.
  useWorkspace.setState({
    pendingApprovals: [],
    notices: [],
    resolveApproval: decisionPath,
    deferredApprovalId: null,
    threads: {},
    threadsLoaded: "loaded",
    activeThreadId: null,
    tasks: [],
    agents: null,
    keybindings: {},
  });
});
afterEach(cleanup);

describe("The queue of decisions waiting on you", () => {
  it("says_nothing_is_waiting_rather_than_leaving_the_zone_out", () => {
    // The claim moved with the redesign and is still about the same hazard. This used to
    // render nothing at all, on the argument that a section which is usually empty is one
    // people stop looking at. On the surface a reader opens *to answer things* the
    // opposite holds: a zone that is sometimes absent makes the surface change shape under
    // them, and "nothing is waiting on you" is the answer they came for. What the empty
    // state may not do is dead-end — the way back to what you already decided is named.
    const container = show([]);
    expect(container.querySelector('[data-testid="approval-inbox"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="approval-inbox-row"]')).toBeNull();
    // No count over an empty queue: "0 decisions waiting on you" is a heading that says
    // nothing, and the sentence under it already says it in words.
    expect(container.querySelector('[data-testid="approval-inbox-count"]')).toBeNull();
    expect(container.textContent).toContain("Nothing is waiting on you.");
    // "History" since spec 048: the Ledger is its Decisions view and no longer a surface.
    expect(container.textContent).toContain("Your answers are recorded in History.");
    expect(container.textContent).toContain("holds them under Decisions.");
    // And the route out of it is a sentence rather than a control: nothing anybody presses
    // puts a request here, so the way out names where the answers already given are kept.
    expect(
      container.querySelector('[data-testid="agents-inbox-empty"] button'),
      "the empty queue offered a control that would fill it",
    ).toBeNull();
  });

  it("counts_decisions_rather_than_agents", () => {
    // The hole this exists for. Three requests from one Thread is one agent and three
    // questions, and the top bar's agent count says "1 waiting" over all three.
    const container = show([
      request({ id: "a" }),
      request({ id: "b" }),
      request({ id: "c" }),
    ]);
    const said = container.querySelector('[data-testid="approval-inbox-count"]')?.textContent;
    expect(said).toBe("3 decisions waiting on you");
    expect(container.querySelectorAll('[data-testid="approval-inbox-row"]')).toHaveLength(3);
  });

  it("keeps_them_in_the_order_they_were_asked_and_does_not_rank_by_risk", () => {
    // Risk is never the key, and this is the case that shows it: neither request names a
    // path, so the reach key cannot separate them and what is left is the order they
    // arrived in. A stable sort is what makes that true — the low-risk request was asked
    // first and stays first, above a `critical` one. The reach key's own claim is
    // `ranks_by_what_a_request_reaches_and_still_never_by_risk` below.
    const low = request({
      id: "first",
      action: "ls -la",
      risk: { ...request().risk, level: "low" },
    });
    const critical = request({
      id: "second",
      action: "rm -rf /",
      risk: { ...request().risk, level: "critical" },
    });
    const container = show([low, critical]);
    const rows = [...container.querySelectorAll('[data-testid="approval-inbox-row"]')];
    expect(rows[0]?.textContent).toContain("ls -la");
    expect(rows[1]?.textContent).toContain("rm -rf /");
  });

  it("says_where_a_command_is_pointed_because_the_level_cannot", () => {
    // Both of these are `high`. Only one of them is aimed outside the worktree the agent
    // was handed, and that is the whole of the difference between them.
    const container = show([
      request({
        id: "out",
        blast: {
          named: [
            {
              text: "../other",
              resolved: "/Users/dev/proj/wt/other",
              reach: "inside_project",
              recursive: true,
            },
          ],
          widenings: [],
        },
      }),
    ]);
    const row = container.querySelector('[data-testid="approval-inbox-row"]');
    expect(row?.textContent ?? "").toContain(api.REACH_LABEL.inside_project);
    // And it is marked, not merely printed: a glyph and a weight, never a colour alone.
    //
    // Asked of the reach span rather than of the row, and its twin below is the reason:
    // the risk chip is drawn in the level's own tone, which is amber for `high` — so an
    // unscoped query is answered by the chip and neither claim would be about the reach
    // any more.
    expect(row?.querySelector('[data-testid="approval-inbox-reach"][data-leaves] svg')).not.toBeNull();
  });

  it("a_command_that_stayed_inside_the_worktree_is_not_marked", () => {
    const container = show([
      request({
        blast: {
          named: [
            {
              text: "./build",
              resolved: "/Users/dev/proj/wt/thr1/build",
              reach: "inside_worktree",
              recursive: true,
            },
          ],
          widenings: [],
        },
      }),
    ]);
    const row = container.querySelector('[data-testid="approval-inbox-row"]');
    expect(row?.textContent ?? "").toContain(api.REACH_LABEL.inside_worktree);
    // The span is there and carries no tone, which is the claim. Asserting its absence
    // from the row would pass for the wrong reason the moment a row draws anything else
    // in amber — and since the risk chip does, it would now fail for one too.
    expect(row?.querySelector('[data-testid="approval-inbox-reach"]')).not.toBeNull();
    expect(row?.querySelector('[data-testid="approval-inbox-reach"][data-leaves]')).toBeNull();
  });

  it("says_when_an_answer_will_no_longer_reach_the_agent_and_keeps_the_buttons", () => {
    // Claude Code's hook is a few seconds wide and a queue is read at human speed, so
    // this is the ordinary state of a hook row rather than an edge case. Removing the
    // buttons would throw away a decision that is still recorded and still meets the
    // agent's retry.
    const container = show([
      request({ holds_until: new Date(Date.now() - 60_000).toISOString() }),
    ]);
    expect(container.querySelector('[data-testid="approval-inbox-too-late"]')).not.toBeNull();
    const approve = container.querySelector<HTMLButtonElement>(
      '[data-testid="approval-inbox-approve"]',
    );
    expect(approve).not.toBeNull();
    expect(approve?.disabled).toBe(false);
  });

  it("a_request_the_agent_still_waits_on_says_nothing_about_being_late", () => {
    const container = show([request({ holds_until: null })]);
    expect(container.querySelector('[data-testid="approval-inbox-too-late"]')).toBeNull();
  });

  it("an_action_tervin_could_not_have_stopped_says_so_and_offers_an_acknowledgement", () => {
    // The honesty rule surviving into the queue. The sheet has said this for a long time;
    // a list that dropped it would keep it in one surface and lose it in the other — and
    // the word on the button is chosen off the same field rather than as a second opinion.
    const container = show([request({ interceptable: false })]);
    expect(container.querySelector('[data-testid="approval-inbox-observed"]')).not.toBeNull();
    const approve = container.querySelector('[data-testid="approval-inbox-approve"]');
    expect(approve?.textContent).toBe("Acknowledge");
  });

  it("a_command_from_outside_is_granted_only_on_the_sheet_and_its_line_is_written_out", () => {
    // #555: the line runs exactly as shown, so the row writes out its invisible characters
    // and leaves the grant to the sheet; refusing it here stays one press.
    const container = show([
      request({
        thread_id: null,
        actor: "external tool \u201cagent-x\u201d",
        action: "rm -rf ./build\u200B",
        once_only: true,
      }),
    ]);
    const approve = container.querySelector(
      '[data-testid="approval-inbox-approve"]',
    ) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    expect(container.textContent).toContain("allowed only on the approval sheet");
    expect(
      (container.querySelector('[data-testid="approval-inbox-deny"]') as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(
      container.querySelector('[data-testid="approval-inbox-action"]')?.textContent,
    ).toBe("rm -rf ./buildU+200B");
  });

  it("an_action_tervin_can_stop_offers_an_approval_rather_than_an_acknowledgement", () => {
    const container = show([request({ interceptable: true })]);
    expect(container.querySelector('[data-testid="approval-inbox-observed"]')).toBeNull();
    expect(
      container.querySelector('[data-testid="approval-inbox-approve"]')?.textContent,
    ).toBe("Allow once");
    // Both buttons move together. "Don't run it" is a promise about something that has
    // not happened yet, and it may only be offered where that is true.
    expect(container.querySelector('[data-testid="approval-inbox-deny"]')?.textContent).toBe(
      "Don't run it",
    );
    expect(
      container.querySelector('[data-testid="approval-inbox-gate"]')?.textContent,
    ).toBe("can be stopped");
  });

  it("neither_button_promises_to_stop_an_action_tervin_only_watched", () => {
    // The other half of the pair above, and the one the sweep before the redesign found
    // half-done: the queue branched its approve button on `interceptable` and left the
    // refusal reading like a gate. "Don't run it" over an action already on its way is a
    // promise about the past, so both words change together and the gate word beside them
    // says which of the two worlds this row is in.
    const container = show([request({ interceptable: false })]);
    expect(
      container.querySelector('[data-testid="approval-inbox-deny"]')?.textContent,
    ).toBe("Record a refusal");
    expect(
      container.querySelector('[data-testid="approval-inbox-gate"]')?.textContent,
    ).toBe("cannot be stopped");
  });

  it("ranks_by_what_a_request_reaches_and_still_never_by_risk", () => {
    // The band says "ordered by what they reach", so the order has to be that and not
    // arrival. `low` is aimed at a system directory and `critical` stays inside the copy
    // of the repo the agent was handed — which is exactly the pair a queue ranked by
    // level would put the wrong way round.
    const contained = request({
      id: "contained",
      action: "rm -rf ./build",
      risk: { ...request().risk, level: "critical" },
      blast: {
        named: [
          {
            text: "./build",
            resolved: "/Users/dev/proj/wt/thr1/build",
            reach: "inside_worktree",
            recursive: true,
          },
        ],
        widenings: [],
      },
    });
    const wide = request({
      id: "wide",
      action: "rm -rf /usr/local/lib",
      risk: { ...request().risk, level: "low" },
      blast: {
        named: [
          {
            text: "/usr/local/lib",
            resolved: "/usr/local/lib",
            reach: "system_root",
            recursive: true,
          },
        ],
        widenings: [],
      },
    });
    const rows = [
      ...show([contained, wide]).querySelectorAll('[data-testid="approval-inbox-row"]'),
    ];
    expect(rows[0]?.textContent).toContain("/usr/local/lib");
    expect(rows[1]?.textContent).toContain("./build");
  });

  it("puts_a_request_whose_reach_is_unknown_above_the_ones_that_are_known", () => {
    // Not below them. The bottom of a queue ordered by reach is where the narrowest
    // requests sit, and a request nothing could classify is not narrow — nothing looked.
    // Placing it at the top is the honest direction: it gets read, and the row underneath
    // says in words that where it points is not known.
    const unknown = request({ id: "unknown", action: "chmod -R 777 vendor", blast: undefined });
    const known = request({
      id: "known",
      action: "rm -rf ./build",
      blast: {
        named: [
          {
            text: "./build",
            resolved: "/Users/dev/proj/wt/thr1/build",
            reach: "inside_worktree",
            recursive: true,
          },
        ],
        widenings: [],
      },
    });
    const rows = [
      ...show([known, unknown]).querySelectorAll('[data-testid="approval-inbox-row"]'),
    ];
    expect(rows[0]?.textContent).toContain("chmod -R 777 vendor");
    expect(rows[0]?.querySelector('[data-testid="approval-inbox-reach-unknown"]')).not.toBeNull();
    expect(rows[1]?.textContent).toContain("./build");
  });

  it("names_who_asked_rather_than_the_identifier_the_audit_row_is_keyed_on", () => {
    // "Plain nouns for people" is a copy rule with a real failure behind it: `user` and
    // `claude-code` are what `ActionContext` writes, and a person answering a question
    // under a clock is being asked to recognise somebody rather than resolve an id.
    const mine = show([request({ actor: "user" })]);
    expect(mine.querySelector('[data-testid="approval-inbox-row"]')?.textContent).toContain(
      "You",
    );
    cleanup();
    const theirs = show([request({ actor: "claude-code" })]);
    const row = theirs.querySelector('[data-testid="approval-inbox-row"]')?.textContent ?? "";
    expect(row).toContain("Claude Code");
    expect(row).not.toContain("claude-code");
  });

  it("offers_the_sheet_only_for_the_request_the_sheet_can_show_and_says_why_not", () => {
    // `approvalSheetOpen` derives its visibility from `pendingApprovals[0]` and from
    // nothing else, so Detail is a route for that one request and a dead end for every
    // other. Since the fidelity pass the dead end is not drawn, because the design draws no
    // Detail at all; the reason is still in the row for a screen reader, so the route is
    // not taught as missing, and the row it does work on still offers it.
    // A reach of its own, so the pair is ranked rather than tied: an unclassified request
    // sorts above every classified one, which would otherwise put `first` on top for a
    // reason this claim is not about.
    const first = request({
      id: "first",
      action: "ls -la",
      blast: {
        named: [
          {
            text: ".",
            resolved: "/Users/dev/proj/wt/thr1",
            reach: "inside_worktree",
            recursive: false,
          },
        ],
        widenings: [],
      },
    });
    const second = request({
      id: "second",
      action: "rm -rf /usr/local/lib",
      blast: {
        named: [
          {
            text: "/usr/local/lib",
            resolved: "/usr/local/lib",
            reach: "system_root",
            recursive: true,
          },
        ],
        widenings: [],
      },
    });
    // `second` reaches further, so it is drawn first — which is exactly the case where a
    // row's position must not decide whether its Detail works.
    const rows = [
      ...show([first, second]).querySelectorAll('[data-testid="approval-inbox-row"]'),
    ];
    const detail = (row: Element) =>
      row.querySelector<HTMLButtonElement>('[data-testid="approval-inbox-detail"]')!;
    expect(rows[0]?.textContent).toContain("/usr/local/lib");
    const row0 = rows[0]!;
    expect(row0.querySelector('[data-testid="approval-inbox-detail"]')).toBeNull();
    expect(row0.querySelector('[data-testid="approval-inbox-detail-elsewhere"]')?.textContent).toContain("asked first");
    expect(detail(rows[1]!).disabled).toBe(false);
  });

  it("reopens_the_sheet_on_the_request_it_answers_rather_than_navigating_nowhere", () => {
    // The sheet stepped aside because this request was moved here; Detail is the way
    // back. `deferApproval(null)` is what `approvalSheetOpen` reads, so pressing it puts
    // the sheet back over the queue.
    useWorkspace.setState({ deferredApprovalId: "req-1" });
    const container = show([request()]);
    act(() => {
      fireEvent.click(container.querySelector('[data-testid="approval-inbox-detail"]')!);
    });
    expect(useWorkspace.getState().deferredApprovalId).toBeNull();
  });

  it("answers_through_the_one_decision_path_and_not_a_second_one", () => {
    // Three closures would mean three audit entries for one decision, differing by
    // however far each copy drifted — and the audit record is what somebody goes back to
    // when they want to know what they agreed to.
    const resolveApproval = vi.fn().mockResolvedValue(true);
    useWorkspace.setState({ pendingApprovals: [request({ id: "req-9" })], resolveApproval });
    const { container } = render(<AgentsSurface />);

    act(() => {
      fireEvent.click(container.querySelector('[data-testid="approval-inbox-approve"]')!);
    });
    expect(resolveApproval).toHaveBeenCalledTimes(1);
    expect(resolveApproval).toHaveBeenCalledWith("req-9", {
      outcome: "approve",
      scope: { scope: "once" },
    });

    act(() => {
      fireEvent.click(container.querySelector('[data-testid="approval-inbox-deny"]')!);
    });
    expect(resolveApproval).toHaveBeenCalledTimes(2);
    expect(resolveApproval).toHaveBeenLastCalledWith("req-9", {
      outcome: "deny",
      reason: "Denied by the user.",
    });
  });

  it("a_tool_call_with_no_paths_says_nothing_about_where_it_is_pointed", () => {
    // `blast_radius` reads a command line; a tool call's JSON rendering is not one. An
    // invented location under an Approve button costs the reader their belief in the
    // real ones.
    const container = show([request({ kind: "tool_call", blast: undefined })]);
    const row = container.querySelector('[data-testid="approval-inbox-row"]');
    for (const label of Object.values(api.REACH_LABEL)) {
      expect(row?.textContent ?? "").not.toContain(label);
    }
  });
});

describe("a refusal's toast (spec 016 A7)", () => {
  for (const recorded of [true, false]) {
    it(recorded ? "a_refusal_raises_the_audit_toast" : "a_refusal_the_audit_did_not_take_raises_no_toast", async () => {
      vi.spyOn(api, "rulesResolve").mockResolvedValue({ result: "denied", command: null, recorded });
      vi.spyOn(api, "rulesPending").mockResolvedValue([]);
      useWorkspace.setState({ toasts: [], surface: "agents" });
      const container = show([request()]);
      const host = render(<ToastHost />).getByTestId("toast-host");
      await act(async () => {
        fireEvent.click(container.querySelector('[data-testid="approval-inbox-deny"]')!);
      });
      const said = host.textContent ?? "";
      if (!recorded) {
        expect(said).not.toContain("Refused");
        return;
      }
      expect(said).toContain("Refused. Recorded in the audit.");
      expect(said).not.toMatch(/ledger/i);
      fireEvent.click(host.querySelector("button")!);
      expect(useWorkspace.getState().surface).toBe("settings");
    });
  }
});

it("a_refusal_answered_while_another_is_resolved_still_raises_its_toast", async () => {
  // A's refresh is held while B is answered, so the store's last answer is B's by then.
  let refreshed!: () => void;
  vi.spyOn(api, "rulesPending").mockImplementationOnce(() => new Promise((resolve) => { refreshed = () => resolve([]); }))
    .mockResolvedValue([]);
  vi.spyOn(api, "rulesResolve")
    .mockResolvedValueOnce({ result: "denied", command: null, recorded: true })
    .mockResolvedValueOnce({ result: "approved", command: "ls" });
  useWorkspace.setState({ toasts: [] });
  const container = show([request()]);
  const host = render(<ToastHost />).getByTestId("toast-host");
  await act(async () => {
    fireEvent.click(container.querySelector('[data-testid="approval-inbox-deny"]')!);
  });
  await act(async () => { await useWorkspace.getState().resolveApproval("req-2", { outcome: "approve", scope: { scope: "once" } }); });
  await act(async () => refreshed());
  expect(host.textContent).toContain("Refused. Recorded in the audit.");
});
