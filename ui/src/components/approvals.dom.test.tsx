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
import { approvalSheetOpen, useWorkspace } from "../lib/store";
import { deadlineKind } from "../lib/deadline";
import { ApprovalCard } from "@/design/tervin/ApprovalCard";
import { ApprovalSheet } from "./ApprovalSheet";

/** Agent teams as splits, as a fresh profile answers it (#1027). */
const agent_teams: api.CtlStatus["agent_teams"] = {
  enabled: false,
  level: { level: "partial", note: "No real team has been seen here." },
};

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
  vi.spyOn(api, "rulesList").mockResolvedValue([]);
  vi.spyOn(api, "rulesResolve").mockResolvedValue({
    result: "approved",
    command: "rm -rf build",
  });

  useWorkspace.setState({
    pendingApprovals: [pendingRequest()],
    notices: [],
    resolveApproval: decisionPath,
    // Named rather than left to whatever ran last. The store is module state that
    // outlives `cleanup()`, and the surface decides whether the sheet has anywhere to
    // hand a request to — so a test below that walks to Agents would otherwise be
    // choosing the starting point for every test after it.
    surface: "terminal",
    inspectorOpen: false,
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
      fireEvent.click(button(container, "Allow once"));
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

  it("an_approval_the_agent_did_not_hear_is_said_once_the_sheet_has_gone", async () => {
    // #500/#501: the request is no longer pending, so the sheet closes on the refresh and
    // its own sentence goes with it; the notice rail keeps it.
    vi.mocked(api.rulesResolve).mockResolvedValue({ result: "undelivered", command: null });
    const { container } = render(<ApprovalSheet />);

    await act(async () => {
      fireEvent.click(button(container, "Allow once"));
    });

    await waitFor(() => expect(useWorkspace.getState().pendingApprovals).toHaveLength(0));
    expect(JSON.stringify(useWorkspace.getState().notices)).toContain(
      "The agent had stopped waiting for this answer",
    );
  });

  it("denying_from_the_sheet_sends_a_deny_outcome_and_never_an_approval", async () => {
    // The button reads "Don't run it" and the outcome on the wire is still `deny`, which
    // is the split the redesign's copy rule asks for: a control is named for what the
    // press writes, and the rules engine's vocabulary is not the user's. The test name
    // stays with the outcome, because that is what this claim is about.
    const { container } = render(<ApprovalSheet />);

    await act(async () => {
      fireEvent.click(button(container, "Don't run it"));
    });

    expect(api.rulesResolve).toHaveBeenCalledTimes(1);
    expect(api.rulesResolve).toHaveBeenCalledWith("req-1", {
      outcome: "deny",
      reason: "Denied by the user.",
    });
    await waitFor(() => expect(useWorkspace.getState().pendingApprovals).toHaveLength(0));
  });

  it("always_deny_adds_a_rule_for_exactly_this_line_and_then_refuses_it", async () => {
    const add = vi.spyOn(api, "rulesAdd").mockResolvedValue({} as api.PolicyRule);
    const { container } = render(<ApprovalSheet />);
    await act(async () => {
      fireEvent.click(button(container, "Always deny this"));
    });

    expect(add).toHaveBeenCalledWith({
      name: "Always denied from an approval",
      pattern: { match: "exact", command: pendingRequest().action },
      effect: "deny",
      reason: "The user always denies this.",
    });
    expect(api.rulesResolve).toHaveBeenCalledTimes(1);
    expect(api.rulesResolve).toHaveBeenCalledWith("req-1", {
      outcome: "deny",
      reason: "The user always denies this.",
    });
    expect(add.mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(api.rulesResolve).mock.invocationCallOrder[0]!,
    );
  });

  it("a_rule_that_could_not_be_added_leaves_the_request_waiting_and_says_why", async () => {
    vi.spyOn(api, "rulesAdd").mockRejectedValue({ code: "store", message: "database is locked" });
    const { container } = render(<ApprovalSheet />);
    await act(async () => {
      fireEvent.click(button(container, "Always deny this"));
    });
    expect(api.rulesResolve).not.toHaveBeenCalled();
    expect(useWorkspace.getState().pendingApprovals).toHaveLength(1);
    expect(JSON.stringify(useWorkspace.getState().notices)).toContain("database is locked");
  });

  it("a_second_press_after_the_answer_failed_adds_no_second_rule", async () => {
    const rule = {
      source: "user",
      effect: "deny",
      pattern: { match: "exact", command: pendingRequest().action },
    } as unknown as api.PolicyRule;
    const add = vi.spyOn(api, "rulesAdd").mockImplementation(async () => {
      vi.mocked(api.rulesList).mockResolvedValue([rule]);
      return rule;
    });
    vi.mocked(api.rulesResolve).mockRejectedValueOnce({ code: "ipc", message: "lost" });
    const { container } = render(<ApprovalSheet />);
    for (let press = 0; press < 2; press++) {
      await act(async () => {
        fireEvent.click(button(container, "Always deny this"));
      });
    }
    expect(add).toHaveBeenCalledTimes(1);
    expect(api.rulesResolve).toHaveBeenCalledTimes(2);
  });

  it("always_deny_is_not_offered_over_an_edited_line", () => {
    useWorkspace.setState({ pendingApprovals: [{ ...pendingRequest(), thread_id: null }] });
    const { container } = render(<ApprovalSheet />);
    const offered = () => container.querySelector('[data-testid="approval-always-deny"]');
    expect(offered()).not.toBeNull();
    fireEvent.change(container.querySelector("#approval-action")!, { target: { value: "sudo whoami" } });
    expect(offered()).toBeNull();
  });

  it("always_deny_is_not_offered_over_an_action_tervin_only_watched", () => {
    useWorkspace.setState({ pendingApprovals: [{ ...pendingRequest(), interceptable: false }] });
    const { container } = render(<ApprovalSheet />);
    expect(container.querySelector('[data-testid="approval-always-deny"]')).toBeNull();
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
      fireEvent.click(button(container, "Allow for this workspace"));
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
      fireEvent.click(button(container, "Run edited line if Tervin Rules allow it"));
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
    expect(button(container, "Don't run it").disabled).toBe(false);
  });

  // Spec 037 US4.2. A step's request: the only kind an edit is taken for (#153).
  const step = (id: string) => ({ ...pendingRequest(), id, thread_id: null });
  const edit = async (container: HTMLElement) => {
    fireEvent.change(container.querySelector("#approval-action")!, { target: { value: "ls build" } });
    await act(async () => {
      fireEvent.click(button(container, "Run edited line if Tervin Rules allow it"));
    });
  };

  it("an_edited_request_leaves_the_window_though_the_list_cannot_be_read_again", async () => {
    // Round 2, finding 1: the answered request stayed drawn, with a live hold and controls.
    vi.mocked(api.rulesResolve).mockResolvedValue({ result: "re_evaluate", command: "ls build" });
    vi.mocked(api.rulesPending).mockRejectedValue({ message: "database is locked" });
    useWorkspace.setState({ pendingApprovals: [step("req-1")] });
    const { container } = render(<ApprovalSheet />);
    await edit(container);

    expect(container.querySelector('[data-testid="approval-sheet"]')).toBeNull();
    const notices = JSON.stringify(useWorkspace.getState().notices);
    expect(notices).toContain("The original request was denied.");
    expect(notices).toContain("it must pass Tervin Rules first");
    expect(notices).toContain("database is locked");
    expect(notices).not.toContain("Nothing was decided");
    expect(notices).not.toContain("no action was let through");
  });

  it("a_request_answered_elsewhere_can_be_passed_while_the_list_cannot_be_read", async () => {
    // Round 3, finding 2: B was answered in another window, so every press said `unknown`.
    vi.mocked(api.rulesPending).mockRejectedValue({ message: "database is locked" });
    vi.mocked(api.rulesResolve)
      .mockResolvedValueOnce({ result: "re_evaluate", command: "ls build" })
      .mockResolvedValueOnce({ result: "unknown", command: null });
    useWorkspace.setState({ pendingApprovals: [step("req-a"), step("req-b")] });
    const { container } = render(<ApprovalSheet />);
    await edit(container);
    expect(useWorkspace.getState().pendingApprovals.map((r) => r.id)).toEqual(["req-b"]);
    await act(async () => {
      fireEvent.click(button(container, "Don't run it"));
    });
    expect(container.querySelector('[data-testid="approval-sheet"]')).toBeNull();
    expect(JSON.stringify(useWorkspace.getState().notices)).toContain("something else answered it");
  });

  it("finishing_one_request_leaves_the_edit_typed_into_the_next_one", async () => {
    let listed!: (list: api.ApprovalRequest[]) => void;
    vi.mocked(api.rulesPending).mockReturnValue(new Promise((done) => (listed = done)));
    vi.mocked(api.rulesResolve).mockResolvedValue({ result: "denied", command: null });
    useWorkspace.setState({ pendingApprovals: [step("req-a"), step("req-b")] });
    const { container } = render(<ApprovalSheet />);
    await act(async () => {
      fireEvent.click(button(container, "Don't run it"));
    });
    // B is on screen while A's list read is still out, and nobody has answered B.
    const box = container.querySelector<HTMLTextAreaElement>("#approval-action")!;
    expect(button(container, "Don't run it").disabled).toBe(false);
    fireEvent.change(box, { target: { value: "ls b" } });
    await act(async () => listed([step("req-b")]));
    expect(box.value).toBe("ls b");
  });

  it("a_list_asked_for_before_an_answer_does_not_bring_the_answered_request_back", async () => {
    let old!: (list: api.ApprovalRequest[]) => void;
    vi.mocked(api.rulesPending)
      .mockReturnValueOnce(new Promise((done) => (old = done)))
      .mockRejectedValueOnce({ message: "database is locked" });
    vi.mocked(api.rulesResolve).mockResolvedValue({ result: "re_evaluate", command: "ls build" });
    useWorkspace.setState({ pendingApprovals: [step("req-1")] });
    const { container } = render(<ApprovalSheet />);
    const early = useWorkspace.getState().refreshApprovals();
    await edit(container);
    await act(async () => {
      old([step("req-1"), step("req-2")]);
      await early;
    });
    expect(useWorkspace.getState().pendingApprovals.map((r) => r.id)).toEqual(["req-2"]);
  });

  it("an_older_list_does_not_replace_a_newer_one", async () => {
    let old!: (list: api.ApprovalRequest[]) => void;
    vi.mocked(api.rulesPending)
      .mockReturnValueOnce(new Promise((done) => (old = done)))
      .mockResolvedValueOnce([step("req-2")]);
    const early = useWorkspace.getState().refreshApprovals();
    await useWorkspace.getState().refreshApprovals();
    old([]);
    await early;
    expect(useWorkspace.getState().pendingApprovals.map((r) => r.id)).toEqual(["req-2"]);
  });

  it("what_the_host_said_of_one_request_is_never_drawn_on_the_next", async () => {
    // Round 2, finding 2: the sheet moved on to B while A's answer was still coming back.
    let answer!: (said: Awaited<ReturnType<typeof api.rulesResolve>>) => void;
    vi.mocked(api.rulesResolve).mockReturnValue(new Promise((done) => (answer = done)));
    vi.mocked(api.rulesPending).mockResolvedValue([step("req-b")]);
    useWorkspace.setState({ pendingApprovals: [step("req-a"), step("req-b")] });
    const { container, queryByTestId } = render(<ApprovalSheet />);
    fireEvent.click(button(container, "Allow once"));
    await act(async () => useWorkspace.setState({ pendingApprovals: [step("req-b")] }));
    await act(async () => answer({ result: "unconfirmed", command: null }));
    expect(queryByTestId("approval-sheet")).not.toBeNull();
    expect(queryByTestId("approval-not-confirmed")).toBeNull();
  });

  it("an_agents_request_shows_an_invisible_character_in_the_path_it_names", () => {
    // #530: `/p/a<U+200B>b.txt` must not read as `/p/ab.txt`.
    useWorkspace.setState({
      pendingApprovals: [
        {
          ...pendingRequest(),
          kind: "file_write",
          action: 'Write {"file_path":"/p/a\u200bb.txt"}',
          thread_id: "thr-agent",
        },
      ],
    });
    const { getByTestId } = render(<ApprovalSheet />);
    expect(getByTestId("approval-unseen").textContent).toContain("U+200B");
  });

  it("says_nothing_of_the_kind_for_a_line_that_only_spells_an_escape", () => {
    // Typed as six characters, it draws as itself and is what it looks like.
    useWorkspace.setState({
      pendingApprovals: [
        { ...pendingRequest(), action: "cat 'a\\u200bb.txt'", thread_id: "thr-agent" },
      ],
    });
    const { queryByTestId } = render(<ApprovalSheet />);
    expect(queryByTestId("approval-unseen")).toBeNull();
  });

  it("an_agents_request_offers_no_edit_and_keeps_its_answers", () => {
    // #153. An agent runs its own command, so an edit was never delivered to one: the
    // host took the request out of the pending set and the agent waited on nothing. The
    // host refuses that edit now, and the sheet does not offer it.
    useWorkspace.setState({
      pendingApprovals: [{ ...pendingRequest(), thread_id: "thr-agent" }],
    });
    const { container, queryByText } = render(<ApprovalSheet />);

    const box = container.querySelector<HTMLTextAreaElement>(
      '[data-testid="approval-action"]',
    )!;
    expect(box.readOnly).toBe(true);
    fireEvent.change(box, { target: { value: "ls build" } });
    expect(queryByText("Run edited line if Tervin Rules allow it")).toBeNull();
    expect(button(container, "Allow once").disabled).toBe(false);
    expect(button(container, "Don't run it").disabled).toBe(false);
  });
});

/**
 * The half of this section that mounts the queue moved with the queue.
 *
 * `hands_a_request_to_the_queue_on_agents_rather_than_to_an_inspector_that_is_not_drawn`
 * is `surfaces/agents/agents.approvals.dom.test.tsx`'s now, because it renders the surface
 * the request is handed to and that surface is `AgentsSurface`. What stays here is the
 * derivation, which is the sheet's own and mounts nothing.
 */
describe("Moving a request out of the sheet", () => {
  it("brings_the_sheet_back_when_the_surface_that_took_the_question_is_gone", async () => {
    // The derivation rather than a stored flag, and this is what it buys: leaving Agents
    // leaves the queue behind, so the request has nowhere to be answered again and the
    // sheet returns without anything having to remember to put it back.
    useWorkspace.setState({ surface: "agents", deferredApprovalId: "req-1" });
    expect(approvalSheetOpen(useWorkspace.getState())).toBe(false);

    useWorkspace.setState({ surface: "terminal" });
    expect(approvalSheetOpen(useWorkspace.getState())).toBe(true);
  });
});

describe("what the sheet says before a decision is taken", () => {
  /** The `dd` under the `dt` whose text is `key`, or a failure naming what was drawn. */
  function fact(container: HTMLElement, key: string): string {
    const term = [...container.querySelectorAll("dt")].find((t) => t.textContent === key);
    if (!term) {
      throw new Error(
        `no fact labelled “${key}”; the sheet drew ` +
          [...container.querySelectorAll("dt")].map((t) => t.textContent).join(" | "),
      );
    }
    return term.parentElement?.querySelector("dd")?.textContent ?? "";
  }

  it("says_whether_it_can_be_stopped_in_a_word_and_again_in_a_fact", async () => {
    // The one fact the whole sheet exists to make visible, and the one a colour must
    // never be the only copy of. It is said twice on purpose — as the gate word in the
    // kicker row, where the eye lands first, and as a fact in the list, where somebody
    // reading down finds it beside what the action reaches.
    const { container } = render(<ApprovalSheet />);
    expect(container.querySelector('[data-testid="approval-gate"]')?.textContent).toBe(
      "can be stopped",
    );
    expect(fact(container, "Stoppable")).toBe("yes");
    expect(fact(container, "Who asked")).toBe("claude");

    // "Enforceable" is the word the engine uses and it is not a word this product says
    // to anybody. A sheet that leaked it would be asking a reader to know the type.
    expect(container.textContent).not.toContain("enforceable");
  });

  it("says_it_cannot_be_stopped_in_the_same_two_places_when_it_cannot", async () => {
    // The half that matters more: an observation drawn like a gate teaches somebody to
    // trust a check that is not there. Both copies have to move together, which is why
    // this is the same two assertions rather than a check that the disclosure box exists.
    useWorkspace.setState({
      pendingApprovals: [{ ...pendingRequest(), interceptable: false }],
    });
    const { container } = render(<ApprovalSheet />);

    expect(container.querySelector('[data-testid="approval-gate"]')?.textContent).toBe(
      "cannot be stopped",
    );
    expect(fact(container, "Stoppable")).toBe("no");
    // And every decision word moves with it: nothing on the sheet may promise to stop
    // an action Tervin has already said it cannot stop.
    expect(button(container, "Record a refusal")).toBeTruthy();
    expect(button(container, "Acknowledge")).toBeTruthy();
    expect([...container.querySelectorAll("button")].map((b) => b.textContent)).not.toContain(
      "Don't run it",
    );
  });

  it("reports_a_reach_it_did_not_measure_as_unmeasured_rather_than_as_nothing", async () => {
    // `blast_radius` reads a command line, so a tool call arrives with no radius at all.
    // Zero paths and no radius are two different facts, and the row that drew them the
    // same way would be reporting an absence in something nothing looked at — which is
    // the defect the count in the Ledger and the readout in the find bar were both fixed
    // for.
    const { container } = render(<ApprovalSheet />);
    const reaches = fact(container, "It reaches");
    expect(reaches).toContain("did not work this out");
    expect(reaches).not.toContain("Nothing");
  });

  it("keeps_the_grant_from_reading_as_a_grant_over_the_program", async () => {
    // The sentence people get wrong about a standing allow, and the reason it is the
    // last line rather than a tooltip on the button: it is read by somebody deciding,
    // not by somebody hovering.
    const { container } = render(<ApprovalSheet />);
    expect(container.textContent).toContain(
      "goes to the audit log as your decision, and Settings lists any it could not write",
    );
    expect(container.textContent).not.toContain("this path");
    // Not a Ledger row: a refusal of a held request writes none (037, review round 3 finding 3).
    expect(container.textContent).not.toContain("Ledger");
    expect(container.textContent).toContain("Allowing this allows this exact action and no other");
  });

  it("gives_the_box_the_height_of_the_whole_command", () => {
    // jsdom lays nothing out: this holds the copy the height comes from, not the height.
    const command = `curl ${"https://example.test/a/long/path ".repeat(20)}`.trim();
    useWorkspace.setState({ pendingApprovals: [{ ...pendingRequest(), action: command }] });
    const { getByTestId } = render(<ApprovalSheet />);
    const box = getByTestId("approval-action") as HTMLTextAreaElement;
    expect(box.value).toBe(command);
    expect(box.parentElement!.getAttribute("data-line")).toBe(command);
  });

  it("quotes_the_line_on_the_wells_material_under_a_label_that_says_it_is_verbatim", async () => {
    // The command is terminal text quoted inside a card, so it is drawn on the material
    // terminal text is drawn on: the terminal well's fill, `bg-terminal`, which the theme
    // holds to the well's fill under every chrome. The label above it is the claim:
    // this is the line as it will run, which means a variable is shown as the variable.
    const { container } = render(<ApprovalSheet />);
    const box = container.querySelector<HTMLTextAreaElement>('[data-testid="approval-action"]')!;
    expect(box.className).toContain("bg-terminal");
    expect(box.value).toBe("rm -rf build");

    const label = [...container.querySelectorAll("label")].find(
      (l) => l.getAttribute("for") === "approval-action",
    );
    expect(label?.textContent).toBe("the line that will run");
    expect(container.textContent).toContain("as it will run");
  });

  it("the_sheet_names_every_route_that_can_answer_it", async () => {
    // Read from the switch and the bound socket, `CtlStatus`, and said only once read: a
    // route claimed before the host answered would be a guess about who can refuse this.
    const status = vi
      .spyOn(api, "ctlStatus")
      .mockResolvedValue({ enabled: false, listening: false, socket: null, mode: "spawned", agent_teams });
    const off = render(<ApprovalSheet />);
    await waitFor(() => expect(status).toHaveBeenCalled());
    await act(async () => {});
    expect(fact(off.container, "Answerable from")).toBe("this window");
    cleanup();

    status.mockResolvedValue({ enabled: true, listening: true, socket: "/tmp/ctl.sock", mode: "spawned", agent_teams });
    const on = render(<ApprovalSheet />);
    await waitFor(() =>
      expect(fact(on.container, "Answerable from")).toBe(
        "this window, and tervin ctl answer, which can only refuse it (external control is on)",
      ),
    );
  });

  it("a_switch_that_is_on_with_no_socket_bound_names_only_this_window", async () => {
    // A bind that failed at launch leaves the switch on and nothing listening: `tervin ctl
    // answer` cannot connect, so naming it would claim a route that cannot reach this request.
    const status = vi
      .spyOn(api, "ctlStatus")
      .mockResolvedValue({ enabled: true, listening: false, socket: null, mode: "spawned", agent_teams });
    const { container } = render(<ApprovalSheet />);
    await waitFor(() => expect(status).toHaveBeenCalled());
    await act(async () => {});
    expect(fact(container, "Answerable from")).toBe("this window");
  });

  // #932: a pane Tervin cannot place is said to be that, never drawn blank or as this machine.
  it("says it cannot name the machine when the request has no host", async () => {
    useWorkspace.setState({ pendingApprovals: [{ ...pendingRequest(), host: "" }] });
    const view = render(<ApprovalSheet />);
    expect(view.baseElement.textContent).toContain("a machine Tervin cannot name");
  });
});

// Spec 003 T021: a Muse request as the host hands it over. The shape is the
// host's own type and not a recording.
describe("a request Muse asked", () => {
  const muse = (): api.ApprovalRequest => ({
    ...pendingRequest(),
    actor: "Muse Code",
    action: "cargo test && git push 'my fork'",
    once_only: true,
    available_scopes: [{ scope: "once" }],
    stages: [
      { argv: ["cargo", "test"], complete: true, position: 1, resolution: "knownSafe" },
      { argv: ["git", "push", "my fork"], complete: false, position: 3, resolution: "needsReview", suggested_prefix: "git push" },
    ],
  });

  it("a_muse_request_shows_its_stages_and_suggested_prefix_as_text", () => {
    useWorkspace.setState({ pendingApprovals: [muse()] });
    for (const drawn of [<ApprovalSheet />, <ApprovalCard request={muse()} total={1} />]) {
      const { container } = render(drawn);
      const stages = container.querySelector('[data-testid="approval-stages"]')!;
      const [first, second] = [...stages.querySelectorAll("li")].map((li) => li.textContent);
      expect(first).toContain("cargo test");
      expect(first).toContain("Muse Code marks it: knownSafe");
      expect(second).toContain('git push "my fork"');
      expect(second).toContain("(not the whole of it)");
      // The set of these words is open: one Tervin does not know is repeated and never read.
      expect(second).toContain("Muse Code marks it: needsReview");
      expect(stages.textContent).not.toContain("needs no answer");
      expect([...stages.querySelectorAll("li")].map((li) => li.value)).toEqual([1, 3]);
      expect(second).toContain("Muse Code suggests always allowing: git push. Tervin writes no such rule.");
      expect(stages.querySelector("button, input, a"), "the suggestion was drawn as a control").toBeNull();
      cleanup();
    }
  });

  it("a_request_without_stages_draws_no_list_of_them", () => {
    const { container } = render(<ApprovalSheet />);
    expect(container.querySelector('[data-testid="approval-stages"]')).toBeNull();
  });

  it("a_pending_muse_request_says_waiting_since_its_arrival_and_never_counts_down", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime("2026-01-01T00:05:00Z");
      const { container } = render(<ApprovalCard request={muse()} total={1} />);
      const waited = () => container.querySelector('[data-testid="approval-card-waited"]')!.textContent;
      expect(waited()).toBe("Muse Code · waiting 5 min");
      act(() => void vi.advanceTimersByTime(120_000));
      expect(waited()).toBe("Muse Code · waiting 7 min");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a_muse_request_has_the_open_deadline_kind_and_no_deadline_flag", () => {
    // An hour on: nothing has expired, and neither rendering says an answer came too late.
    const now = Date.parse(muse().created_at) + 3_600_000;
    expect(deadlineKind(muse(), now).open).toBe(true);
    useWorkspace.setState({ pendingApprovals: [muse()] });
    const { container } = render(<><ApprovalSheet /><ApprovalCard request={muse()} total={1} /></>);
    expect(container.querySelector('[data-testid="approval-card-too-late"]')).toBeNull();
    expect(container.textContent).not.toContain("too late");
  });
});

describe("what publish-guard said of a publish (spec 026 T013)", () => {
  const said = "publish-guard is installed but has no config at /x/config.json; run publish-guard init to protect your repositories.";
  const surfaces = (request: api.ApprovalRequest) => {
    useWorkspace.setState({ pendingApprovals: [request], notices: [] });
    return [
      () => render(<ApprovalSheet />),
      () => render(<ApprovalCard request={request} total={1} />),
    ];
  };

  it("a_missing_config_is_one_partial_row_after_blast_paths_in_the_plugins_words", () => {
    const blast = {
      named: [{ text: "../x", resolved: "/tmp/x", reach: "outside_worktree", destructive: false }],
      widenings: [],
    } as unknown as api.BlastRadius;
    for (const show of surfaces({ ...pendingRequest(), action: "git push", blast, scan_notice: said })) {
      const view = show();
      const row = view.getByTestId("approval-publish-guard");
      expect(row.textContent).toBe(`publish-guardPartial${said}`);
      const paths = view.queryByTestId("approval-blast-paths");
      if (paths) {
        expect(paths.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      }
      cleanup();
    }
  });

  it("silence_is_neither_checked_nor_not_protected", () => {
    for (const show of surfaces({ ...pendingRequest(), action: "git push" })) {
      const view = show();
      expect(view.queryByTestId("approval-publish-guard")).toBeNull();
      expect(view.container.textContent).not.toMatch(/publish-guard|not protected|nothing is protected/i);
      cleanup();
    }
  });
});
