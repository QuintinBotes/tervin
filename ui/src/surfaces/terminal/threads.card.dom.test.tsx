/**
 * @vitest-environment jsdom
 *
 * What a Threads card says, and the two answers on it Tervin has to be able to back.
 *
 * Moved from `components/agentdeck.surface.dom.test.tsx` with the Thread list, which is the
 * Terminal surface's leading column now. The claims are the Deck's own: that *stoppable* is
 * a word rather than a colour and carries the runtime's own reason, that a **cost is
 * evidence and never an inference**, and that pressing a card opens the Thread. The
 * header half of that file went to `surfaces/agents/agents.header.dom.test.tsx` with the
 * surface it heads.
 *
 * The card is drawn by `ThreadsColumn` over `useThreads()`, so these mount the column
 * directly the way the old file mounted the Deck.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace, type CostPoint, type ThreadView } from "../../lib/store";
import { ThreadsColumn } from "./ThreadsColumn";

/**
 * Readings whose deltas were observed and whose moments were not.
 *
 * `NaN` is what the store records for a stamp `Date.parse` would not take, and it is the
 * right fixture for every claim below: none of them is about the horizontal axis, and each
 * would otherwise have to name a clock it does not care about. `tokenline.test.ts` is where
 * the axis itself is held.
 */
function unclocked(...deltas: number[]): CostPoint[] {
  return deltas.map((delta) => ({ delta, at: Number.NaN }));
}

/** A Thread as the column receives one: a card it can group, name and press. */
function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_deck",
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

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  cleanup();
  // The terminal surface, so a press that moves the workspace is measured moving it
  // rather than finding it already where it wanted to be.
  useWorkspace.setState({
    surface: "terminal",
    threads: {},
    activeThreadId: null,
    costPoints: {},
    pendingApprovals: [],
    keybindings: {},
  });
});

describe("a card in the Threads column", () => {
  it("selects_that_thread_and_shows_the_surface_it_is_read_on", () => {
    // The point of the column is that background work stays visible from the terminal, so
    // the card has to carry you to the Thread rather than only mark it as current.
    useWorkspace.setState({
      threads: {
        thr_deck: thread(),
        thr_other: thread({ id: "thr_other", title: "update the changelog" }),
      },
    });
    const { getByText } = render(<ThreadsColumn />);

    getByText("update the changelog").click();

    expect(useWorkspace.getState().activeThreadId).toBe("thr_other");
    expect(useWorkspace.getState().surface).toBe("agents");
  });
});

/** A `cost.updated` event carrying whatever the runtime priced, or nothing at all. */
function costEvent(snapshot: Record<string, unknown>): api.TervinEvent {
  return {
    id: "ev_cost",
    ts: "2026-01-01T09:41:07.000Z",
    summary: "cost",
    payload: { type: "cost.updated", snapshot },
  } as unknown as api.TervinEvent;
}

describe("the role a card names", () => {
  it("a_long_state_takes_its_own_line_and_not_the_threads_name", () => {
    // jsdom measures nothing, so this holds the arrangement: a head that wraps, and a name
    // that asks for room before the state is placed beside it.
    useWorkspace.setState({ threads: { thr_deck: thread({ state: "understanding" }) } });
    const { getByTestId } = render(<ThreadsColumn />);
    const name = getByTestId("threads-title").parentElement!;
    expect(name.className).toContain("basis-16");
    expect(name.parentElement!.className).toContain("flex-wrap");
    expect(name.parentElement!.contains(getByTestId("threads-state"))).toBe(true);
  });

  it("draws_no_tile_and_no_role_word_for_a_thread_that_has_no_role_behind_it", () => {
    // Ruling R5, as the element rather than as the decision. A Thread started by typing in
    // the composer has no role, and a grey "Custom" beside it would be Tervin answering a
    // question nobody asked it.
    useWorkspace.setState({ threads: { thr_deck: thread() } });
    const view = render(<ThreadsColumn />);
    expect(view.queryByTestId("threads-role")).toBeNull();
    expect(view.container.querySelector("[data-role]")).toBeNull();
    expect(view.getByTestId("threads-who").textContent).toBe("claude-code");
  });

  it("a_window_that_did_not_launch_the_thread_draws_its_role", async () => {
    // Spec 005, US1: the host writes the Role onto the Thread row, so a window that only read
    // the row back (a relaunch, or a second window) draws the tile and the word.
    vi.spyOn(api, "threadsRecent").mockResolvedValue([
      {
        id: "thr_deck",
        agent: { runtime_id: "claude-code", display_name: "Claude Code" },
        state: "completed",
        task_title: "fix the parser",
        cwd: "/repo",
        created_at: "2026-01-01T09:00:00Z",
        updated_at: "2026-01-01T09:41:00Z",
        has_plan: false,
        role: { id: "role_7f", name: "Tester", glyph: "tester", colour: "#4ADE80" },
      },
    ]);
    useWorkspace.setState({ threads: {} });
    await act(async () => {
      await useWorkspace.getState().loadRecentThreads();
    });
    const view = render(<ThreadsColumn />);
    expect(view.getByTestId("threads-role").textContent).toBe("Tester");
    expect(view.container.querySelector<HTMLElement>('[data-role="tester"]')!.style.color).toBe("rgb(74, 222, 128)");
  });
});

describe("what the column says about stopping an agent", () => {
  it("says_it_in_a_word_on_every_row_rather_than_only_where_the_answer_is_no", () => {
    // Both halves, because a marker that appears only in the bad case is one a reader has
    // to know the absence of. "I can stop this one" is exactly as load-bearing an answer.
    useWorkspace.setState({ threads: { thr_deck: thread() } });
    const { getByTestId } = render(<ThreadsColumn />);
    expect(getByTestId("threads-gate").textContent).toBe("can be stopped");
  });

  it("carries_the_runtimes_own_reason_rather_than_a_sentence_of_its_own", () => {
    // The word is two words and the reason is the rest of what it means. Where the runtime
    // explained itself that explanation is what is shown: a second sentence written here
    // would be Tervin's opinion of somebody else's gate.
    const explanation = "This runtime answers its own permission prompts.";
    useWorkspace.setState({
      threads: {
        thr_deck: thread({
          permissions: {
            mode: "acceptEdits",
            tervin_can_intercept: false,
            explanation,
            denials: [],
          } as unknown as api.PermissionState,
        }),
      },
    });
    const { getByTestId } = render(<ThreadsColumn />);
    const gate = getByTestId("threads-gate");
    expect(gate.textContent).toBe("cannot be stopped");
    expect(gate.getAttribute("title")).toBe(explanation);
    // And the colour is reinforcement rather than the whole message: the flag is there,
    // and so is the word, and the assertion above is the one that matters.
    expect(gate.getAttribute("data-enforceable")).toBe("false");
  });

  it("keeps_the_observed_suffix_on_the_state_beside_it", () => {
    // The suffix five surfaces draw character for character. It stays on the state rather
    // than moving into the stoppable column, because the two answer different questions:
    // what the agent is doing, and whether Tervin could have held it.
    useWorkspace.setState({
      threads: {
        thr_deck: thread({
          permissions: {
            mode: "acceptEdits",
            tervin_can_intercept: false,
            explanation: "The runtime gates its own calls.",
            denials: [],
          } as unknown as api.PermissionState,
        }),
      },
    });
    expect(render(<ThreadsColumn />).getByTestId("threads-state").textContent).toBe(
      "executing · observed",
    );
  });
});

describe("the card's cost and its token shape", () => {
  it("draws_what_a_runtime_reported_and_nothing_where_none_has", () => {
    // Evidence rather than configuration. Nothing here consults
    // `capabilities.cost_reporting`: a runtime that declares cost reporting and has
    // reported none has nothing to draw.
    useWorkspace.setState({
      threads: {
        thr_priced: thread({ id: "thr_priced", events: [costEvent({ total_cost_usd: 0.8412 })] }),
      },
    });
    expect(render(<ThreadsColumn />).getByTestId("threads-cost").textContent).toBe("$0.84");
  });

  it("says_not_reported_rather_than_drawing_a_zero_nobody_measured", () => {
    // The case this cell is written for, and the one it is easiest to get wrong. A
    // provider that does not price its turns omits the field; a Thread read back from
    // disk has no events loaded at all. `$0.00` in either place is Tervin saying the work
    // was free, which is a measurement nobody took.
    useWorkspace.setState({
      threads: {
        thr_tokens: thread({
          id: "thr_tokens",
          // A real snapshot with real token counts and no price on them, which is what
          // every adapter that cannot price a turn sends.
          events: [costEvent({ input_tokens: 12_400, output_tokens: 812 })],
        }),
      },
    });
    const cell = render(<ThreadsColumn />).getByTestId("threads-cost");
    expect(cell.textContent).toBe("not reported");
    expect(cell.textContent).not.toContain("$");
  });

  it("draws_no_sparkline_for_a_thread_whose_runtime_reported_no_tokens", () => {
    // The absence is the claim. A flat line would say the runtime reported zero, and a
    // runtime that prices in dollars without counting tokens has reported neither.
    useWorkspace.setState({
      threads: { thr_priced: thread({ events: [costEvent({ total_cost_usd: 0.5 })] }) },
      costPoints: {},
    });
    expect(render(<ThreadsColumn />).queryByTestId("threads-sparkline")).toBeNull();
  });

  it("draws_one_where_the_runtime_reported_more_than_a_single_reading", () => {
    // Two points, because one reading cannot be a line: the arithmetic that draws one
    // divides by `length - 1`, and a single-point series is the same absence as none.
    useWorkspace.setState({
      threads: { thr_deck: thread() },
      costPoints: { thr_deck: unclocked(400, 1200) },
    });
    expect(render(<ThreadsColumn />).queryByTestId("threads-sparkline")).not.toBeNull();

    cleanup();
    useWorkspace.setState({ costPoints: { thr_deck: unclocked(400) } });
    expect(render(<ThreadsColumn />).queryByTestId("threads-sparkline")).toBeNull();
  });

  it("reports_no_rate_from_a_single_snapshot_however_many_tokens_it_carried", () => {
    // A rate is a difference over an interval and both ends have to have been observed.
    // One snapshot is a total, and dividing it by the time since the Thread started would
    // be an average of a run nobody measured.
    useWorkspace.setState({
      threads: { thr_deck: thread({ events: [costEvent({ input_tokens: 900 })] }) },
      costPoints: { thr_deck: unclocked(900, 300) },
    });
    expect(render(<ThreadsColumn />).queryByTestId("threads-rate")).toBeNull();
  });
});
