/**
 * @vitest-environment jsdom
 *
 * One state change, five surfaces, no copies.
 *
 * Paper Chrome's rule is that a Thread's approval state is one value and any surface
 * showing it derives it. That rule is only worth writing down because of the failure it
 * describes: the v3 build's approval dialog paints an amber dot into its own markup, so
 * the dot stays amber after the request it was asking about has been answered. Nothing
 * about that markup looks wrong on review — it looks wrong on screen, once, minutes
 * later, to a user who now believes an agent is still waiting.
 *
 * So this mounts the five renderings that draw a Thread's state side by side against one
 * real store, drives one update, and asserts all five moved. Five components in one tree
 * is not how the workspace lays them out — the Plan and Agents surfaces are alternatives
 * — and that is the point: whatever any one of them cached would survive this update, and
 * none of them does.
 *
 * **The inspector's thread card is one of the five, and it was the one missing.** Spec
 * 15.6 names it explicitly and this file mounted the other four; the inspector's own
 * derivation was asserted once, in `inspector.dom.test.tsx`, against a static store that
 * is never updated. A `useState` seeded from `threadStatus` in `ThreadCard` would have
 * passed every test in both files while showing an amber dot and "waiting for permission"
 * after the request resolved — which is the v3 bug this spec exists to prevent, arrived
 * at through the one rendering nobody was watching.
 *
 * The store is the real one, and the last test goes through `resolveApproval` rather than
 * writing the resolved state by hand: `rules_resolve` and `rules_pending` are stubbed at
 * the IPC boundary because the Tauri bridge does not exist here, and nothing else is.
 * That is the difference between proving the surfaces follow a store write and proving
 * they follow an approval.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import * as api from "./lib/api";
import { useWorkspace, type ThreadView } from "./lib/store";
import { StatusBar } from "./surfaces/terminal/StatusBar";
import { ThreadsColumn } from "./surfaces/terminal/ThreadsColumn";
import { ContextInspector } from "./components/ContextInspector";
import { SpecsSurface } from "./surfaces/specs/SpecsSurface";
import { ThreadPanel } from "./components/ThreadPanel";

const THREAD_ID = "thr_migration";

/** The plan event the Plan surface reconstructs its column from. */
function planProposed(): api.TervinEvent {
  return {
    id: "evt_plan",
    thread_id: THREAD_ID,
    ts: new Date().toISOString(),
    agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "1" },
    project: "proj",
    cwd: "/Users/dev/proj",
    summary: "Proposed a plan",
    raw: null,
    links: [],
    payload: {
      type: "plan.proposed",
      steps: [{ description: "Run the migration", touches: ["migrations/003.sql"] }],
    },
  };
}

/** A Thread as the store holds one, running and waiting on the user. */
function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: THREAD_ID,
    profileId: "p1",
    runtimeId: "claude-code",
    title: "apply the pending migration",
    state: "waiting_for_permission",
    events: [planProposed()],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

/** A pending request, shaped as `rules_pending` returns one. */
function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req_migration",
    action: "psql -f migrations/003.sql",
    kind: "command",
    cwd: "/Users/dev/proj",
    host: "local",
    thread_id: THREAD_ID,
    actor: "claude-code",
    risk: {
      level: "high",
      categories: ["destructive"],
      reasons: ["Writes to a database"],
      side_effects: [],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Writes to a database",
    interceptable: true,
    created_at: new Date().toISOString(),
    available_scopes: [{ scope: "once" }],
    ...over,
  };
}

/**
 * The five renderings that draw a Thread's state, in one tree over one store.
 *
 * The list's rendering is `ThreadsColumn` now rather than `AgentDeck`: the Thread list is
 * the Terminal surface's leading column, and the Deck stays on disk unread until phase 2c
 * retires it. One of the five moved; the agreement between them is the claim, and it is
 * the same claim.
 */
function AllFive() {
  return (
    <>
      <ThreadsColumn />
      <SpecsSurface />
      <ThreadPanel />
      <ContextInspector />
      <StatusBar />
    </>
  );
}

/** What each surface has written, keyed the way the assertions read. */
function drawn(container: HTMLElement): Record<string, string> {
  const at = (testid: string) => {
    const node = container.querySelector(`[data-testid="${testid}"]`);
    if (!node) throw new Error(`${testid} is not on screen`);
    return node.textContent ?? "";
  };
  return {
    deck: at("threads-state"),
    plan: at("plan-thread-state"),
    header: at("thread-header-state"),
    inspector: at("inspector-thread-state"),
    bar: at("bar-thread-state"),
  };
}

// jsdom implements neither, and both are called to keep a timeline pinned to its newest
// row. Stubbed rather than guarded in the components: they exist in every real browser
// and in the WebView Tervin ships, so a guard would be defensive code for a condition
// that cannot occur in production.
beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  useWorkspace.setState({
    threads: { [THREAD_ID]: thread() },
    activeThreadId: THREAD_ID,
    pendingApprovals: [],
    agents: null,
    notices: [],
    stagedAttachments: [],
    gitStatus: null,
    blocks: [],
    tabs: [],
    panes: {},
    activeTabId: null,
    // The status bar draws under the Terminal well and nowhere else, so the surface is
    // part of the fixture rather than a default: on any other surface it renders nothing
    // and the fifth rendering would be absent rather than wrong.
    surface: "terminal",
  });
});

describe("a Thread's state, on every surface that draws it", () => {
  it("moves_on_all_five_renderings_from_one_store_update", () => {
    const { container } = render(<AllFive />);

    // Every surface agrees before the change, which is what makes the assertion after
    // it a claim about the update rather than about five different starting points.
    expect(drawn(container)).toEqual({
      deck: "waiting for permission",
      plan: "waiting for permission",
      header: "waiting for permission",
      inspector: "waiting for permission",
      bar: "waiting for permission",
    });

    // The one update. Approving the migration is what produces it in the product; the
    // state change is the whole of what the surfaces are told.
    act(() => useWorkspace.getState().setThreadState(THREAD_ID, "executing"));

    expect(drawn(container)).toEqual({
      deck: "executing",
      plan: "executing",
      header: "executing",
      inspector: "executing",
      bar: "executing",
    });
  });

  it("keeps_saying_observed_on_all_five_while_the_request_cannot_be_intercepted", () => {
    // The distinction "one value everywhere" must not flatten. A state that read the
    // same on a gated action and an ungated one would make five surfaces claim a gate
    // Tervin does not have.
    useWorkspace.setState({ pendingApprovals: [request({ interceptable: false })] });
    const { container } = render(<AllFive />);

    for (const text of Object.values(drawn(container))) {
      expect(text).toBe("waiting for permission · observed");
    }
  });

  it("says_nothing_about_observation_when_tervin_holds_the_request_it_can_answer", () => {
    useWorkspace.setState({ pendingApprovals: [request({ interceptable: true })] });
    const { container } = render(<AllFive />);

    for (const text of Object.values(drawn(container))) {
      expect(text).toBe("waiting for permission");
    }
  });

  it("drops_the_observed_marking_on_all_five_when_the_request_is_answered", () => {
    // The v3 build's actual bug, stated as behaviour: the marking is not a property of
    // the moment a surface first rendered. Answering the request removes it from
    // `pendingApprovals`, and every surface has to follow without being told again.
    useWorkspace.setState({ pendingApprovals: [request({ interceptable: false })] });
    const { container } = render(<AllFive />);
    expect(drawn(container).bar).toBe("waiting for permission · observed");

    act(() => {
      useWorkspace.setState({ pendingApprovals: [] });
      useWorkspace.getState().setThreadState(THREAD_ID, "executing");
    });

    expect(drawn(container)).toEqual({
      deck: "executing",
      plan: "executing",
      header: "executing",
      inspector: "executing",
      bar: "executing",
    });
  });

  it("follows_a_real_approval_on_all_five_rather_than_a_hand_written_state", async () => {
    // Spec 15.6's exit criterion in the words it uses: *a test approves one request and
    // asserts all five renderings changed*. The test above clears `pendingApprovals` by
    // hand, which proves the surfaces follow the store but says nothing about whether
    // answering a request reaches the store at all. This drives `resolveApproval`, the
    // one decision path both the sheet and the inspector's permission card call.
    const pending = request({ interceptable: false });
    // The shape `rules_resolve` actually answers with — `commands.rs` builds
    // `{ result, command }` from the rules engine's `ResolveResult`, and an approval
    // carries the command back so the caller runs the one that was decided rather than
    // the one it asked about. `undefined` here typechecked in vitest and not in `tsc`,
    // which is the sort of gap a test fixture is supposed to close rather than open.
    const resolve = vi
      .spyOn(api, "rulesResolve")
      .mockResolvedValue({ result: "approved", command: pending.action });
    // `rules_pending` is asked again after the decision rather than inferred from the
    // outcome, because a scope wider than `once` leaves a grant behind and only the
    // rules engine knows what is still open. Here it answers with an empty set.
    const pendingCall = vi.spyOn(api, "rulesPending").mockResolvedValue([]);
    useWorkspace.setState({ pendingApprovals: [pending] });

    const { container } = render(<AllFive />);
    expect(drawn(container).inspector).toBe("waiting for permission · observed");

    await act(async () => {
      await useWorkspace.getState().resolveApproval(pending.id, { outcome: "approve" });
    });

    expect(resolve).toHaveBeenCalledWith(pending.id, { outcome: "approve" });
    expect(pendingCall).toHaveBeenCalled();
    // The Thread's own state has not moved — the runtime reports that separately — so
    // what every rendering must drop is the marking, and only the marking. A surface
    // holding its own copy of the request would go on saying "observed" here.
    for (const text of Object.values(drawn(container))) {
      expect(text).toBe("waiting for permission");
    }

    resolve.mockRestore();
    pendingCall.mockRestore();
  });

  it("explains_the_marking_in_the_running_session_s_own_words_where_it_has_them", () => {
    // A two-word marking nobody can expand is the silent-control failure written small.
    const explanation = "This runtime answers its own permission prompts.";
    useWorkspace.setState({
      threads: {
        [THREAD_ID]: thread({
          state: "executing",
          permissions: {
            mode: "acceptEdits",
            tervin_can_intercept: false,
            explanation,
            denials: [],
          },
        }),
      },
    });
    const { container } = render(<AllFive />);

    for (const testid of [
      "threads-state",
      "plan-thread-state",
      "thread-header-state",
      "inspector-thread-state",
      "bar-thread-state",
    ]) {
      const node = container.querySelector(`[data-testid="${testid}"]`);
      expect(node?.textContent).toBe("executing · observed");
      expect(node?.getAttribute("title")).toBe(explanation);
    }
  });
});
