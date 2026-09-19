/**
 * @vitest-environment jsdom
 *
 * The Threads column's head, and the route out of it that used to disappear.
 *
 * `Tervin.dc.html:167-171` opens the column with a 44px band holding the word, the total
 * and a `+`. The column had none of the three, and only one of those was a fidelity gap:
 *
 * - **The word** existed as this region's `aria-label` and nowhere a sighted reader could
 *   see it.
 * - **The total** existed only per group — `deck.group.heading` composes "WORKING 4" — so
 *   a column holding two waiting and four working stated six nowhere at all.
 * - **The `+` was a real defect.** `thread.new` is bound and dispatched, and the column
 *   drew it *only inside the empty state*, so the moment there was one Thread the way to
 *   start a second vanished from the column that exists to list them.
 *
 * The last is what the claims below are mostly about: the control is asserted by what
 * pressing it does to the store, not by its presence, because a `+` that is drawn and
 * dispatches nothing is the same dead end wearing a glyph.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { ThreadsColumn } from "./ThreadsColumn";

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_head",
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

/** A `cost.updated` event carrying whatever the runtime priced, or nothing at all. */
function costEvent(snapshot: Record<string, unknown>): api.TervinEvent {
  return {
    id: "ev_cost",
    ts: "2026-01-01T09:41:07.000Z",
    summary: "cost",
    payload: { type: "cost.updated", snapshot },
  } as unknown as api.TervinEvent;
}

beforeEach(() => {
  cleanup();
  useWorkspace.setState({
    surface: "terminal",
    threads: {},
    activeThreadId: null,
    costPoints: {},
    pendingApprovals: [],
    keybindings: {},
    threadsLoaded: "loaded",
  });
});

describe("the band at the head of the column", () => {
  it("names_the_column_where_a_reader_can_see_it_and_not_only_where_a_reader_hears_it", () => {
    useWorkspace.setState({ threads: { thr_head: thread() } });
    const view = render(<ThreadsColumn />);
    // Both, because the region label is what a screen reader gets and is not a heading a
    // sighted reader can find; the fix is a second rendering of one name rather than a
    // replacement for the first.
    expect(view.getByTestId("threads-heading").textContent).toBe("Threads");
    expect(view.getByRole("region", { name: "Threads" })).not.toBeNull();
  });

  it("states_the_whole_columns_count_which_the_group_headings_between_them_never_do", () => {
    // Two groups, four Threads. Every heading is right about its own group and none of
    // them is the number of Threads in this project.
    useWorkspace.setState({
      threads: {
        a: thread({ id: "a", state: "executing" }),
        b: thread({ id: "b", state: "executing" }),
        c: thread({ id: "c", state: "completed" }),
        d: thread({ id: "d", state: "failed" }),
      },
    });
    const view = render(<ThreadsColumn />);
    expect(view.getByText("4")).not.toBeNull();
  });

  it("counts_what_is_shown_rather_than_what_is_stored_while_a_filter_narrows_the_list", () => {
    // A chip saying 6 over a list of one is the column contradicting itself. The filter's
    // own count says "1 of 6" beside it, which is where the total that was narrowed lives.
    useWorkspace.setState({
      threads: Object.fromEntries(
        Array.from({ length: 6 }, (_, i) => [
          `thr_${i}`,
          thread({ id: `thr_${i}`, title: i === 0 ? "auth" : `other ${i}` }),
        ]),
      ),
    });
    const view = render(<ThreadsColumn />);
    fireEvent.change(view.getByTestId("threads-filter"), { target: { value: "auth" } });

    expect(view.getByTestId("threads-filter-count").textContent).toBe("1 of 6");
    expect(view.getByText("1")).not.toBeNull();
  });
});

describe("the way to start a second Thread", () => {
  it("is_on_the_column_once_there_is_a_first_rather_than_only_while_there_are_none", () => {
    // The defect, stated as the two states it was different in. With no Threads the empty
    // state offered the chord; with one, the column offered nothing at all.
    useWorkspace.setState({ threads: {} });
    expect(render(<ThreadsColumn />).queryByTestId("threads-new")).not.toBeNull();

    cleanup();
    useWorkspace.setState({ threads: { thr_head: thread() } });
    expect(render(<ThreadsColumn />).queryByTestId("threads-new")).not.toBeNull();
  });

  it("clears_the_selection_and_goes_where_the_prompt_is_typed_rather_than_only_looking_like_a_control", () => {
    // Asserted by what the store does, because a `+` that draws and dispatches nothing is
    // the dead end it was added to remove. The pair is `runAction("thread.new")`'s own and
    // the command palette's: a Thread exists once a prompt starts one, so this deselects
    // and puts the composer where sending will.
    useWorkspace.setState({ threads: { thr_head: thread() }, activeThreadId: "thr_head" });
    const view = render(<ThreadsColumn />);

    (view.getByTestId("threads-new") as HTMLButtonElement).click();

    expect(useWorkspace.getState().activeThreadId).toBeNull();
    expect(useWorkspace.getState().surface).toBe("agents");
  });

  it("carries_a_name_for_a_reader_who_cannot_see_the_glyph", () => {
    // An icon-only button has no accessible name at all; `Button`'s `label` is what gives
    // it one, and a control the keyboard can reach and nothing announces is the silent
    // control the design system rejects.
    useWorkspace.setState({ threads: { thr_head: thread() } });
    expect(render(<ThreadsColumn />).getByRole("button", { name: "New Thread" })).not.toBeNull();
  });
});

describe("what the card says about tokens when there are none", () => {
  it("says_no_tokens_reported_where_a_runtime_sent_none_instead_of_leaving_the_slot_empty", () => {
    // `Tervin.dc.html:183` has the slot and ACP is what fills it: `cost_reporting` is
    // `unsupported` there and a Claude Code hook reports none either. Glow's `Sparkline`
    // was built to say this sentence and the card's guard meant it never spoke.
    useWorkspace.setState({
      threads: { thr_head: thread({ events: [costEvent({ total_cost_usd: 0.5 })] }) },
      costPoints: {},
    });
    const view = render(<ThreadsColumn />);
    expect(view.getByTestId("threads-no-tokens").textContent).toBe("no tokens reported");
    expect(view.queryByTestId("threads-sparkline")).toBeNull();
  });

  it("says_nothing_at_all_where_one_reading_arrived_because_that_is_not_the_same_absence", () => {
    // One reading is *tokens were reported* and too few to draw a line through. Saying "no
    // tokens reported" over it would be false about a runtime that did report.
    useWorkspace.setState({
      threads: { thr_head: thread() },
      costPoints: { thr_head: [{ delta: 400, at: 0 }] },
    });
    const view = render(<ThreadsColumn />);
    expect(view.queryByTestId("threads-no-tokens")).toBeNull();
    expect(view.queryByTestId("threads-sparkline")).toBeNull();
  });

  it("strokes_the_line_in_the_state_it_is_in_rather_than_in_the_accent_on_every_card", () => {
    // The defect `terminal-change-list` finding 1 names one level down: a running Thread's
    // own line was drawn in `--tervin-accent`, violet, on every card whatever it was doing.
    useWorkspace.setState({
      threads: {
        run: thread({ id: "run", state: "executing" }),
        bad: thread({ id: "bad", state: "failed" }),
      },
      costPoints: {
        run: [{ delta: 100, at: 0 }, { delta: 400, at: 1000 }],
        bad: [{ delta: 100, at: 0 }, { delta: 400, at: 1000 }],
      },
    });
    const view = render(<ThreadsColumn />);
    const strokes = [...view.getAllByTestId("threads-sparkline")].map((el) =>
      el.querySelector("path")?.getAttribute("stroke"),
    );
    expect(strokes).toContain("var(--tervin-role-coder)");
    expect(strokes).toContain("var(--tervin-red)");
    expect(strokes).not.toContain("var(--tervin-accent)");
  });
});
