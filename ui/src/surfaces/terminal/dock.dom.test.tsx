/**
 * @vitest-environment jsdom
 *
 * The dock, drawn: the graph, the sentence where its edges would be, and the track.
 *
 * `usefleet.test.ts` holds what is on the graph. This is the half only a rendered dock can
 * say: that the absence of edges is a sentence on screen rather than blank space between
 * the circles, that the Live pill is drawn as a word beside its colour, and that
 * Auto-follow and the track's own Live control are one fact rather than two.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { Dock } from "./Dock";

function event(type: string, ts: string): api.TervinEvent {
  return { id: `${type}-${ts}`, ts, summary: type, payload: { type } } as unknown as api.TervinEvent;
}

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_one",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "fix the flaky auth test",
    state: "executing",
    events: [
      event("thread.started", "2026-01-01T00:00:00Z"),
      event("thread.completed", "2026-01-01T00:05:00Z"),
    ],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

beforeEach(() => {
  useWorkspace.setState({ surface: "terminal", threads: {}, activeThreadId: null });
});
afterEach(cleanup);

describe("what the dock draws where the design draws edges", () => {
  it("says_no_handoffs_recorded_rather_than_leaving_the_space_between_nodes_blank", () => {
    useWorkspace.setState({
      threads: { thr_one: thread(), thr_two: thread({ id: "thr_two", title: "second" }) },
    });
    const view = render(<Dock />);

    // Two nodes and nothing between them, said out loud: a graph with nothing between its
    // circles reads as one still loading, and what is true is that no runtime has reported
    // a handoff at all.
    expect(view.getByTestId("dock-no-edges").textContent).toBe("No handoffs recorded");
    expect(view.container.querySelectorAll(".glow-graph-edge")).toHaveLength(0);
  });

  it("draws_the_graphs_own_absence_where_no_agent_is_on_it", () => {
    const view = render(<Dock />);
    expect(view.container.querySelector(".glow-graph-empty")?.textContent).toBe(
      "No agents running",
    );
  });
});

describe("the two controls that are one fact", () => {
  it("moves_auto_follow_and_the_tracks_live_together_because_they_are_one_boolean", () => {
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const view = render(<Dock />);

    const follow = view.getByRole("switch", { name: "Auto-follow" });
    expect(follow.getAttribute("aria-checked")).toBe("true");
    // The Live pill is a word beside its colour, which is the design's first rule.
    expect(view.container.textContent).toContain("Live");

    fireEvent.click(follow);
    expect(follow.getAttribute("aria-checked")).toBe("false");
    // A playhead parked in the past over a graph that kept moving would be two views of
    // two different moments side by side, so the pill goes with the switch.
    expect(view.container.textContent).not.toContain("Live");
  });

  it("offers_threads_and_roles_as_one_choice_with_the_names_a_reader_sees", () => {
    const view = render(<Dock />);
    const options = [
      ...view.getByTestId("dock-view").querySelectorAll<HTMLElement>('[role="tab"]'),
    ];
    expect(options.map((option) => option.textContent)).toEqual(["Threads", "Roles"]);
    expect(options[0]!.getAttribute("aria-selected")).toBe("true");

    fireEvent.click(options[1]!);
    expect(options[1]!.getAttribute("aria-selected")).toBe("true");
  });
});
