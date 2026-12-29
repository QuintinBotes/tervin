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

/** The registry's answer for a session it holds. */
const HELD = { running: true, accepts_input: true, turn_active: true } as unknown as api.ThreadInfo;

/** A request as the host sends one: with a deadline, or with none. */
function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  const made: api.ApprovalRequest = {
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
  // A hook request is made the length of its hold before it expires; an older runtime's
  // hold is three and a half seconds, which is what these rows read back.
  const until = Date.parse(made.holds_until ?? "");
  if (Number.isFinite(until) && over.created_at === undefined) {
    made.created_at = new Date(until - 3_500).toISOString();
  }
  return made;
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
    costPoints: {},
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
    // A difference over an interval, both ends observed. Unchanged as a claim; what moved
    // under it is where the interval comes from. It used to be recovered by walking the
    // Thread's events backwards for two `cost.updated` stamps while the delta came off
    // the series — two sources for one reading. Ruling R8 put the stamp beside the delta it
    // belongs to and handover H-C made the two one reading, so the fixture now builds the
    // pair the store builds.
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          events: [
            costEvent("2026-01-01T00:00:00Z", { input_tokens: 100 }),
            costEvent("2026-01-01T00:00:10Z", { input_tokens: 900 }),
          ],
        }),
      },
      costPoints: {
        thr_one: [
          { delta: 100, at: Date.parse("2026-01-01T00:00:00Z") },
          { delta: 800, at: Date.parse("2026-01-01T00:00:10Z") },
        ],
      },
    });
    expect(only().card.rate).toBe("80 tok/s");

    cleanup();
    useWorkspace.setState({
      threads: {
        thr_one: thread({ events: [costEvent("2026-01-01T00:00:00Z", { input_tokens: 100 })] }),
      },
      costPoints: { thr_one: [{ delta: 100, at: Date.parse("2026-01-01T00:00:00Z") }] },
    });
    expect(only().card.rate).toBeNull();
  });

  it("plots_the_series_against_its_own_tallest_point_and_refuses_a_single_reading", () => {
    // This was `normalises_a_series_against_its_own_tallest_point_and_refuses_a_single_one`
    // and it is the same claim about the same data: the card exposed the normalised points
    // and now exposes the line built from them, because the horizontal axis became a
    // reading of the stamps rather than a count of the readings. The normalisation itself
    // is `tokenline.ts`'s and `tokenline.test.ts` holds it against the design's own path
    // function; what is asserted here is that the card still refuses to draw one point.
    useWorkspace.setState({
      threads: { thr_one: thread() },
      costPoints: {
        thr_one: [
          { delta: 200, at: 0 },
          { delta: 400, at: 1000 },
          { delta: 100, at: 2000 },
        ],
      },
    });
    const line = only().card.line!;
    expect(line.axis).toBe("time");
    // 0.5, 1 and 0.25 of the box's height, which is the same normalisation as before.
    expect(line.d).toBe("M0.0 8.0 L22.0 1.0 L44.0 11.5");

    cleanup();
    useWorkspace.setState({ costPoints: { thr_one: [{ delta: 400, at: 0 }] } });
    expect(only().card.line).toBeNull();
  });

  it("tells_a_runtime_that_reported_nothing_apart_from_one_that_reported_once", () => {
    // The two absences the column draws differently, and the distinction R8 asks for: a
    // Thread whose runtime sent no token count at all gets the design's *no tokens
    // reported*, and one that sent a single reading gets nothing — because one point is
    // not a line and the sentence would be false about a runtime that did report.
    useWorkspace.setState({ threads: { thr_one: thread() }, costPoints: {} });
    expect(only().card.tokensReported).toBe(false);

    cleanup();
    useWorkspace.setState({ costPoints: { thr_one: [{ delta: 400, at: 0 }] } });
    const single = only().card;
    expect(single.tokensReported).toBe(true);
    expect(single.line).toBeNull();
  });

  it("says_the_line_is_per_turn_rather_than_a_rate_and_names_the_axis_it_got", () => {
    // R8's second clause. The line is one point per turn whatever else is true of it, and
    // a card that could not read its own clock says the spacing is the readings rather
    // than letting a picture with an even axis be read as elapsed time.
    useWorkspace.setState({
      threads: { thr_one: thread() },
      costPoints: { thr_one: [{ delta: 200, at: 0 }, { delta: 400, at: 4000 }] },
    });
    expect(only().card.lineWhy).toContain("against the time each report arrived");
    expect(only().card.lineWhy).toContain("per turn");

    cleanup();
    useWorkspace.setState({
      costPoints: { thr_one: [{ delta: 200, at: 0 }, { delta: 400, at: Number.NaN }] },
    });
    expect(only().card.line!.axis).toBe("turns");
    expect(only().card.lineWhy).toContain("spacing is the readings rather than the clock");
  });

  it("draws_one_figure_beside_the_line_and_prefers_the_rate_to_the_price", () => {
    // The design's slot at `:186` holds one figure, not two: `t.rate ? tok/s : $cost`. Ours
    // adds the third case its prototype leaves empty — a runtime that reported neither.
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          events: [
            costEvent("2026-01-01T00:00:00Z", { input_tokens: 100, total_cost_usd: 0.4 }),
            costEvent("2026-01-01T00:00:10Z", { input_tokens: 900, total_cost_usd: 0.9 }),
          ],
        }),
      },
      costPoints: { thr_one: [{ delta: 100, at: 0 }, { delta: 800, at: 10_000 }] },
    });
    expect(only().card.figure).toEqual({
      kind: "rate",
      text: "80 tok/s",
      why: "Measured between the last two usage snapshots this runtime sent. Not an average of the run.",
    });

    cleanup();
    useWorkspace.setState({
      threads: {
        thr_one: thread({ events: [costEvent("2026-01-01T00:00:00Z", { total_cost_usd: 0.4 })] }),
      },
      costPoints: {},
    });
    expect(only().card.figure.kind).toBe("cost");
    expect(only().card.figure.text).toBe("$0.40");

    cleanup();
    useWorkspace.setState({ threads: { thr_one: thread() } });
    expect(only().card.figure.text).toBe("not reported");
  });
});

describe("the role a card may name (spec 005)", () => {
  it("a_cards_role_glyph_is_the_threads_glyph_never_its_id", () => {
    // A Role id is minted (`role_<uuid>`), and the shape is the record's own `glyph`. An id
    // that happens to spell one of the five must not choose the tile.
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          role: { id: "reviewer", name: "Reviewer", glyph: "tester", colour: "#4ADE80" },
        }),
      },
    });
    expect(only().card.role).toEqual({ icon: "tester", colour: "#4ADE80", name: "Reviewer" });
  });

  it("a_thread_held_stricter_than_the_rules_says_so_beside_its_role", () => {
    const role = { id: "r", name: "Reviewer", glyph: null, colour: "#4ADE80" };
    const named = (permission: "as_rules" | "ask" | "plan") => {
      useWorkspace.setState({ threads: { thr_one: thread({ role: { ...role, permission } }) } });
      return only().card.role.name;
    };
    expect(named("as_rules")).toBe("Reviewer");
    expect(named("ask")).toBe("Reviewer · asks before changes");
    expect(named("plan")).toBe("Reviewer · plan only");
  });

  it("a_thread_with_no_role_draws_no_tile_and_no_word", () => {
    // Ruling R5: a Thread started in the composer has none, and `custom` is a shape somebody
    // picks, never the absence of a Role.
    useWorkspace.setState({ threads: { thr_one: thread() } });
    expect(only().card.role).toEqual({ icon: null, colour: "", name: null });
  });

  it("a_role_written_before_glyphs_were_kept_draws_its_name_and_no_tile", () => {
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          role: { id: "role_old", name: "Archaeologist", glyph: null, colour: "#888888" },
        }),
      },
    });
    expect(only().card.role).toEqual({ icon: null, colour: "#888888", name: "Archaeologist" });
  });
});

describe("what a card says about stopping it", () => {
  it("says_nothing_about_stopping_a_thread_that_has_finished", () => {
    // "can be stopped" under a completed Thread read as a claim about finished work.
    useWorkspace.setState({ threads: { thr_one: thread({ state: "completed" }) } });
    expect(only().card.gate.word).toBeNull();
    useWorkspace.setState({ threads: { thr_one: thread({ state: "editing" }) } });
    expect(only().card.gate.word).not.toBeNull();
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
      open: true,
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
    expect(card.deadline!.why).toContain("then the tool call is denied");
  });

  it("says_the_answer_no_longer_reaches_where_the_deadline_has_passed", () => {
    useWorkspace.setState({
      threads: { thr_one: thread({ state: "waiting_for_permission" }) },
      pendingApprovals: [request({ holds_until: "2020-01-01T00:00:00Z" })],
    });
    const { card } = only();
    expect(card.deadline!.word).toBe("not answered in time");
    expect(card.deadline!.why).toContain("still recorded");
  });

  it("draws_no_deadline_on_a_card_with_nothing_waiting_on_it", () => {
    useWorkspace.setState({ threads: { thr_one: thread() }, pendingApprovals: [] });
    expect(only().card.deadline).toBeNull();
  });
});

describe("the actions a card offers, and the one it refuses", () => {
  it("offers_pause_only_where_the_runtime_said_a_turn_can_be_interrupted", () => {
    useWorkspace.setState({ threads: { thr_one: thread({ info: HELD }) } });
    const quiet = only().card.kebab.find((item) => item.label === "Pause")!;
    // No capability report at all is not a report that it can be stopped.
    expect(quiet.disabled).toBe(true);

    cleanup();
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          info: HELD,
          capabilities: { interrupt: { level: "supported" } } as unknown as api.Capabilities,
        }),
      },
    });
    expect(only().card.kebab.find((item) => item.label === "Pause")!.disabled).toBe(false);
    expect(only().card.kebabNote).toBeNull();
  });

  it("offers_no_pause_between_turns_even_where_the_runtime_can_interrupt_one", () => {
    // #314. A Codex CLI Thread between turns holds no process, and its interrupt finds no
    // turn and answers success: a Pause offered there did nothing and reported nothing.
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          state: "awaiting_input",
          info: { ...HELD, running: false, turn_active: false },
          capabilities: { interrupt: { level: "partial", note: "kills the turn" } } as unknown as api.Capabilities,
        }),
      },
    });
    const { card } = only();
    expect(card.kebab.find((item) => item.label === "Pause")!.disabled).toBe(true);
    expect(card.kebab.find((item) => item.label === "Kill")!.disabled).toBe(false);
    expect(card.kebabReason).toContain("No turn is in flight");
    expect(card.kebabNote).toBeNull();
  });

  it("offers_pause_while_a_turn_waits_on_a_permission_answer", () => {
    // #314. The wait belongs to the turn that asked, and the adapter can interrupt it.
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          state: "waiting_for_permission",
          info: HELD,
          capabilities: { interrupt: { level: "supported" } } as unknown as api.Capabilities,
        }),
      },
    });
    expect(only().card.kebab.find((item) => item.label === "Pause")!.disabled).toBe(false);
  });

  it("offers_pause_where_the_runtime_says_its_turn_is_still_open_while_it_waits_for_input", () => {
    // A Muse question waits for input inside its turn, and its interrupt ends that turn.
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          state: "awaiting_input",
          info: HELD,
          capabilities: { interrupt: { level: "partial", note: "n" } } as unknown as api.Capabilities,
        }),
      },
    });
    expect(only().card.kebab.find((item) => item.label === "Pause")!.disabled).toBe(false);
  });

  it("a_pause_pressed_after_the_turn_ended_says_so_and_interrupts_nothing", async () => {
    // #314. The menu can be drawn from a reading taken just before the turn ended; the
    // press asks again rather than sending an interrupt that answers success for nothing.
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          state: "awaiting_input",
          info: HELD,
          capabilities: { interrupt: { level: "partial", note: "n" } } as unknown as api.Capabilities,
        }),
      },
    });
    ipc.mockImplementation(async (command: string) => {
      if (command === "thread_info") return { ...HELD, turn_active: false };
      throw new Error(`Unexpected IPC: ${command}`);
    });
    const { card } = only();
    act(() => card.kebab.find((item) => item.label === "Pause")!.onSelect());
    await waitFor(() => expect(useWorkspace.getState().notices.join(" ")).toContain("nothing was paused"));
    expect(ipc).not.toHaveBeenCalledWith("thread_interrupt", expect.anything());
  });

  it("a_partial_interrupt_offers_pause_and_says_its_note", () => {
    // Partial is "works, with a caveat the interface must show": Pause is offered and the
    // caveat is the menu's own line, not a reason for a row that is on.
    const note = "Tervin sends Claude Code's interrupt control request; no real turn has been seen ending on it.";
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          info: HELD,
          capabilities: { interrupt: { level: "partial", note } } as unknown as api.Capabilities,
        }),
      },
    });
    const { card } = only();
    expect(card.kebab.find((item) => item.label === "Pause")!.disabled).toBe(false);
    expect(card.kebabNote).toBe(note);
  });

  it("states_a_reason_that_covers_every_row_the_menu_has_turned_off", () => {
    // The sheet says one reason at its foot, so the reason has to describe every disabled
    // row under it. A Thread with no session has both Pause and Kill off, and a reason
    // that only mentioned interruption would leave the reader looking at a dead Kill with
    // nothing said about it.
    useWorkspace.setState({ threads: { thr_one: thread({ storedOnly: true }) } });
    const { card } = only();
    const off = card.kebab.filter((item) => item.disabled).map((item) => item.label);
    expect(off).toEqual(["Pause", "Kill", "Fork into a new worktree", "Shorten the conversation", "Open in new window"]);
    expect(card.kebabReason).toContain("Shorten is off:");
    expect(card.kebabReason).toContain("Fork is off:");
    expect(card.kebabReason).toContain("holds no session for this Thread");
    expect(card.kebabReason).toContain("second window");
  });

  it("offers_kill_on_the_registrys_answer_rather_than_on_where_the_row_came_from", () => {
    // #300. A stored row the host still holds after a webview reload has a session to end;
    // a live row whose session has ended, or one only observed in a pane, has none.
    useWorkspace.setState({ threads: { thr_one: thread({ storedOnly: true, info: HELD }) } });
    expect(only().card.kebab.find((item) => item.label === "Kill")!.disabled).toBe(false);

    cleanup();
    useWorkspace.setState({ threads: { thr_one: thread({ info: null }) } });
    expect(only().card.kebab.find((item) => item.label === "Kill")!.disabled).toBe(true);
  });

  it("a_worktree_kept_at_kill_can_be_cleaned_up_once_the_session_has_ended", async () => {
    // #360. Kill is offered only while the host holds a session, and it was also the only
    // way to retry the cleanup of a worktree a stop kept for its uncommitted work.
    const kept = { kind: "kept", path: "/wt/thr_one", branch: "tervin/one", uncommitted: 2, reason: "dirty" };
    const stops: string[] = [];
    ipc.mockImplementation(async (command: string) => {
      if (command === "thread_stop") {
        stops.push(command);
        return stops.length === 1 ? kept : { kind: "removed", path: "/wt/thr_one", branch: "tervin/one" };
      }
      if (command === "thread_info") return null;
      throw new Error(`Unexpected IPC: ${command}`);
    });
    useWorkspace.setState({ threads: { thr_one: thread({ info: HELD }) } });
    const { card } = only();
    act(() => card.onKillConfirm());
    await waitFor(() => expect(useWorkspace.getState().threads.thr_one!.info).toBeNull());
    await waitFor(() => expect(useWorkspace.getState().threads.thr_one!.keptWorktree).toBe("/wt/thr_one"));

    cleanup();
    const cleanUp = only().card.kebab.find((item) => item.label === "Clean up worktree");
    expect(cleanUp, "a kept worktree has no control once its session has ended").toBeDefined();
    act(() => cleanUp!.onSelect());
    await waitFor(() => expect(useWorkspace.getState().threads.thr_one!.keptWorktree).toBeUndefined());
    expect(stops).toHaveLength(2);
    cleanup();
    expect(only().card.kebab.find((item) => item.label === "Clean up worktree")).toBeUndefined();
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
