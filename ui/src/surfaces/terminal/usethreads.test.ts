/**
 * @vitest-environment jsdom
 *
 * The Threads column's rules, against the real store and the fake Tauri boundary.
 *
 * The hook is where every word on a card is decided, so these are the claims the column's
 * DOM tests cannot make cheaply: what an absent reading answers, which pill a state wears,
 * which deadline a waiting card is under, and what each kebab row actually calls.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { useThreads } from "./useThreads";

const ipc = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: ipc, Channel: class {} }));

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_one",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "fix the flaky auth test",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

/** A request as the host sends one: with a deadline, or with none. */
function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req",
    action: "rm -rf ./build",
    kind: "command",
    cwd: "/repo",
    host: "local",
    thread_id: "thr_one",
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
  } as api.ApprovalRequest;
}

function costEvent(ts: string, snapshot: Record<string, unknown>): api.TervinEvent {
  return {
    id: `ev_${ts}`,
    ts,
    summary: "cost",
    payload: { type: "cost.updated", snapshot },
  } as unknown as api.TervinEvent;
}

beforeEach(() => {
  useWorkspace.setState({
    surface: "terminal",
    threads: {},
    activeThreadId: null,
    pendingApprovals: [],
    costSeries: {},
    notices: [],
    dismissedNotices: [],
    agents: null,
    threadsLoaded: "loaded",
  });
  ipc.mockReset();
  ipc.mockImplementation(async (command: string) => {
    if (command === "thread_interrupt" || command === "thread_stop") return { kind: "none" };
    if (command === "thread_info") return null;
    throw new Error(`Unexpected IPC: ${command}`);
  });
});
afterEach(cleanup);

/** The first card of the first group, which is where every single-Thread case lands. */
function only() {
  const { result } = renderHook(useThreads);
  const card = result.current.groups[0]?.cards[0];
  if (!card) throw new Error("the column drew no card");
  return { card, result };
}

describe("what a card can say about a Thread, and what it refuses to", () => {
  it("wears_the_pill_for_the_group_its_state_falls_in_and_never_a_colour_alone", () => {
    useWorkspace.setState({ threads: { thr_one: thread({ state: "waiting_for_permission" }) } });
    const { card } = only();
    expect(card.pill).toEqual({ state: "waiting", label: "waiting for permission" });
  });

  it("writes_the_observed_marker_into_the_label_and_leaves_it_off_where_it_would_be_false", () => {
    // Both directions, because the marker is only informative if its absence is. It is
    // composed here rather than in `ThreadsColumn`, which is where it used to be built out
    // of a boolean on the card: a component that assembles the honesty rule's own marker
    // is a component that can leave it off, and the four other surfaces drawing the same
    // string would not have noticed.
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          permissions: {
            mode: "acceptEdits",
            tervin_can_intercept: false,
            explanation: "The runtime gates its own calls.",
            denials: [],
          } as unknown as api.PermissionState,
        }),
      },
    });
    expect(only().card.pill.label).toBe("executing · observed");

    cleanup();
    // Nothing has reported that Tervin cannot intercept, and an absent report is not an
    // unenforceable one, so the same state carries no suffix at all.
    useWorkspace.setState({ threads: { thr_one: thread() } });
    expect(only().card.pill.label).toBe("executing");
  });

  it("draws_a_state_this_build_has_never_seen_still_rather_than_guessing_at_it", () => {
    // `deckGroup` files an unrecognised state under idle, which is the honest answer to
    // "Tervin cannot tell": the pill is drawn without the loop the two live ones carry.
    useWorkspace.setState({
      threads: { thr_one: thread({ state: "teleporting" as api.ThreadState }) },
    });
    expect(only().card.pill.state).toBe("paused");
  });

  it("reports_no_cost_where_the_snapshot_carried_no_price_and_never_a_zero", () => {
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          events: [costEvent("2026-01-01T00:00:00Z", { input_tokens: 900, output_tokens: 40 })],
        }),
      },
    });
    const { card } = only();
    expect(card.cost).toBeNull();
    expect(card.costWhy).toContain("No cost snapshot has arrived");
  });

  it("measures_a_rate_between_two_snapshots_and_reports_none_from_one", () => {
    // A difference over an interval, both ends observed. The deltas are the store's, the
    // stamps are the events', and neither alone is a rate.
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          events: [
            costEvent("2026-01-01T00:00:00Z", { input_tokens: 100 }),
            costEvent("2026-01-01T00:00:10Z", { input_tokens: 900 }),
          ],
        }),
      },
      costSeries: { thr_one: [100, 800] },
    });
    expect(only().card.rate).toBe("80 tok/s");

    cleanup();
    useWorkspace.setState({
      threads: {
        thr_one: thread({ events: [costEvent("2026-01-01T00:00:00Z", { input_tokens: 100 })] }),
      },
      costSeries: { thr_one: [100] },
    });
    expect(only().card.rate).toBeNull();
  });

  it("normalises_a_series_against_its_own_tallest_point_and_refuses_a_single_one", () => {
    useWorkspace.setState({
      threads: { thr_one: thread() },
      costSeries: { thr_one: [200, 400, 100] },
    });
    expect(only().card.sparkline).toEqual([0.5, 1, 0.25]);

    cleanup();
    useWorkspace.setState({ costSeries: { thr_one: [400] } });
    expect(only().card.sparkline).toBeNull();
  });
});

describe("which deadline a waiting card is under", () => {
  it("names_an_open_wait_where_the_request_carries_no_deadline_at_all", () => {
    useWorkspace.setState({
      threads: { thr_one: thread({ state: "waiting_for_permission" }) },
      pendingApprovals: [request()],
    });
    const { card } = only();
    expect(card.deadline).toEqual({
      word: "waits for your answer",
      why: "The agent waits for as long as you take.",
    });
  });

  it("names_the_hook_where_one_is_set_and_never_counts_down_to_it", () => {
    useWorkspace.setState({
      threads: { thr_one: thread({ state: "waiting_for_permission" }) },
      pendingApprovals: [
        request({ holds_until: new Date(Date.now() + 60_000).toISOString() }),
      ],
    });
    const { card } = only();
    expect(card.deadline!.word).toBe("held about 3.5 seconds");
    expect(card.deadline!.why).toContain("then the tool call proceeds");
  });

  it("says_the_answer_no_longer_reaches_where_the_deadline_has_passed", () => {
    useWorkspace.setState({
      threads: { thr_one: thread({ state: "waiting_for_permission" }) },
      pendingApprovals: [request({ holds_until: "2020-01-01T00:00:00Z" })],
    });
    const { card } = only();
    expect(card.deadline!.word).toBe("too late to stop it");
    expect(card.deadline!.why).toContain("still recorded");
  });

  it("draws_no_deadline_on_a_card_with_nothing_waiting_on_it", () => {
    useWorkspace.setState({ threads: { thr_one: thread() }, pendingApprovals: [] });
    expect(only().card.deadline).toBeNull();
  });
});

describe("the actions a card offers, and the one it refuses", () => {
  it("offers_pause_only_where_the_runtime_said_a_turn_can_be_interrupted", () => {
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const quiet = only().card.kebab.find((item) => item.label === "Pause")!;
    // No capability report at all is not a report that it can be stopped.
    expect(quiet.disabled).toBe(true);

    cleanup();
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          capabilities: { interrupt: { level: "supported" } } as unknown as api.Capabilities,
        }),
      },
    });
    expect(only().card.kebab.find((item) => item.label === "Pause")!.disabled).toBe(false);
  });

  it("states_a_reason_that_covers_every_row_the_menu_has_turned_off", () => {
    // The sheet says one reason at its foot, so the reason has to describe every disabled
    // row under it. A stored Thread has no session, which is why both Pause and Kill are
    // off, and a reason that only mentioned interruption would leave the reader looking at
    // a dead Kill with nothing said about it.
    useWorkspace.setState({ threads: { thr_one: thread({ storedOnly: true }) } });
    const { card } = only();
    const off = card.kebab.filter((item) => item.disabled).map((item) => item.label);
    expect(off).toEqual(["Pause", "Kill", "Open in new window"]);
    expect(card.kebabReason).toContain("record rather than a running session");
    expect(card.kebabReason).toContain("second window");
  });

  it("refuses_open_in_new_window_with_a_reason_rather_than_leaving_it_off_the_menu", () => {
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const { card } = only();
    const window = card.kebab.find((item) => item.label === "Open in new window")!;
    expect(window.disabled).toBe(true);
    expect(card.kebabReason).toContain("no command that opens a second window");
  });

  it("asks_before_it_kills_and_stops_the_session_only_on_the_answer", async () => {
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const { result } = renderHook(useThreads);
    expect(result.current.groups[0]!.cards[0]!.killing).toBeNull();

    act(() => result.current.groups[0]!.cards[0]!.kebab.find((i) => i.label === "Kill")!.onSelect());
    expect(result.current.groups[0]!.cards[0]!.killing).not.toBeNull();
    expect(ipc).not.toHaveBeenCalledWith("thread_stop", expect.anything());

    act(() => result.current.groups[0]!.cards[0]!.onKillConfirm());
    await waitFor(() =>
      expect(ipc).toHaveBeenCalledWith("thread_stop", { threadId: "thr_one" }),
    );
  });

  it("puts_a_briefing_on_the_clipboard_and_sends_it_nowhere", async () => {
    const written: string[] = [];
    Object.assign(navigator, {
      clipboard: { writeText: async (text: string) => void written.push(text) },
    });
    ipc.mockImplementation(async (command: string) => {
      if (command === "thread_handoff") {
        return { prompt: "the briefing", summary: "s", bundle: { refusals: [] } };
      }
      throw new Error(`Unexpected IPC: ${command}`);
    });
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const { result } = renderHook(useThreads);

    await act(async () => {
      result.current.groups[0]!.cards[0]!.kebab.find(
        (i) => i.label === "Copy context bundle",
      )!.onSelect();
    });

    await waitFor(() => expect(written).toEqual(["the briefing"]));
    // Nothing was sent to any agent, and the notice says so rather than only that it
    // worked: a bundle is the one thing on this menu that leaves the window at all.
    await waitFor(() =>
      expect(useWorkspace.getState().notices.join(" ")).toContain("Nothing was sent"),
    );
  });
});

describe("what the column says when it has nothing to list", () => {
  it("tells_a_read_that_failed_apart_from_a_project_that_has_run_nothing", () => {
    useWorkspace.setState({ threads: {}, threadsLoaded: "failed" });
    expect(renderHook(useThreads).result.current.emptyKind).toBe("failed");

    cleanup();
    useWorkspace.setState({ threadsLoaded: "pending" });
    expect(renderHook(useThreads).result.current.emptyKind).toBe("pending");

    cleanup();
    useWorkspace.setState({ threadsLoaded: "loaded" });
    expect(renderHook(useThreads).result.current.emptyKind).toBe("loaded");

    cleanup();
    useWorkspace.setState({ threads: { thr_one: thread() } });
    expect(renderHook(useThreads).result.current.emptyKind).toBeNull();
  });
});
