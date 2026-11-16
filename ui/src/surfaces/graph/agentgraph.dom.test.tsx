/**
 * @vitest-environment jsdom
 *
 * The Agents view of the Graph surface, drawn: the graph, the sentence where its edges would
 * be, and the track at the surface's foot.
 *
 * Moved from `surfaces/terminal/dock.dom.test.tsx` unchanged by spec 010 T069, when the dock's
 * head, canvas and timeline left the Terminal's column for this surface; what the column draws
 * now is the preview, and its claims are still in that file. T018 rewrites these here. Each
 * renders the surface rather than a view of it because the track is the surface's, and the
 * `graph-body` box is what the dock's own box was: the panel, the sentence and the track.
 *
 * `usefleet.test.ts` holds what is on the graph. This is the half only a rendered view can
 * say: that the absence of edges is a sentence on screen rather than blank space between
 * the circles, that the Live pill is drawn as a word beside its colour, and that
 * Auto-follow and the track's own Live control are one fact rather than two.
 *
 * **And what neither the stylesheet scans nor the component tests could say.**
 * `design/motion.test.ts` read the old Glow sheet, where the one loop was correctly written
 * under `[data-live]`, and the Glow pill's own test read a pill in isolation, where the
 * attribute was correctly derived from the state. Both stayed green while this panel put two pulsing dots
 * beside "No agents running", because the missing claim was about the condition a composed
 * surface applies the selector under. That is what the first group below is.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { GraphSurface } from "./GraphSurface";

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
  useWorkspace.setState({ surface: "graph", threads: {}, activeThreadId: null });
});
afterEach(cleanup);

describe("what the dock draws where the design draws edges", () => {
  it("says_no_handoffs_recorded_rather_than_leaving_the_space_between_nodes_blank", () => {
    useWorkspace.setState({
      threads: { thr_one: thread(), thr_two: thread({ id: "thr_two", title: "second" }) },
    });
    const view = render(<GraphSurface />);

    // Two nodes and nothing between them, said out loud: a graph with nothing between its
    // circles reads as one still loading, and what is true is that no runtime has reported
    // a handoff at all.
    expect(view.getByTestId("dock-no-edges").textContent).toBe("No handoffs recorded");
    expect(view.container.querySelectorAll('[data-slot="graph-edge"]')).toHaveLength(0);
  });

  it("draws_the_graphs_own_absence_where_no_agent_is_on_it", () => {
    const view = render(<GraphSurface />);
    expect(view.container.querySelector('[data-slot="graph-empty"]')?.textContent).toBe(
      "No agents running",
    );
  });
});

describe("what the dock animates, and what it only says", () => {
  it("draws_no_loop_anywhere_while_the_fleet_is_doing_nothing", () => {
    // The defect the first end-to-end run under the v3 shell found, as a claim a unit test
    // can hold. Both Live pills sat on the running state because the playhead was on the
    // present, which is true of an empty dock, so two dots pulsed beside "No agents
    // running" and "No handoffs recorded".
    //
    // `[data-live]` and not the pill, because that attribute is the whole of what a loop
    // and a glow are keyed on (`data-[live]:` in the class strings): anything in this panel wearing
    // it while nothing is in flight is the same defect wherever it was written.
    const view = render(<GraphSurface />);
    expect(view.container.querySelectorAll("[data-live]")).toHaveLength(0);
    // Said, though. The word is a fact about the playhead and stays true; it was the motion
    // beside it that had nothing behind it.
    expect(view.container.textContent).toContain("Live");
  });

  it("pulses_both_live_pills_while_a_thread_is_in_flight", () => {
    // The other direction, which is what stops the fix being "never pulse". `executing` is
    // the working group, so the fleet is doing something and the dot is the design's own
    // statement that it is.
    useWorkspace.setState({ threads: { thr_one: thread({ state: "executing" }) } });
    const view = render(<GraphSurface />);
    const pills = [...view.container.querySelectorAll('[data-slot="live-pill"]')];
    expect(pills.map((pill) => pill.textContent)).toEqual(["Live", "Live"]);
    expect(pills.every((pill) => pill.querySelector("[data-live]") !== null)).toBe(true);
  });

  it("stops_pulsing_when_the_only_thread_has_finished", () => {
    // The case a "does the dock hold any Thread at all" test would have passed while the
    // window went on looping: a completed Thread is not in flight, and a dock that has
    // watched a run end is the commonest thing on this screen.
    useWorkspace.setState({ threads: { thr_one: thread({ state: "completed" }) } });
    const view = render(<GraphSurface />);
    expect(view.container.querySelectorAll("[data-live]")).toHaveLength(0);
  });
});

describe("the two controls that are one fact", () => {
  it("moves_auto_follow_and_the_tracks_live_together_because_they_are_one_boolean", () => {
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const view = render(<GraphSurface />);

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
    const view = render(<GraphSurface />);
    const options = [
      ...view.getByTestId("dock-view").querySelectorAll<HTMLElement>("button"),
    ];
    expect(options.map((option) => option.textContent)).toEqual(["Threads", "Roles"]);
    expect(options[0]!.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(options[1]!);
    expect(options[1]!.getAttribute("aria-pressed")).toBe("true");
    expect(options[0]!.getAttribute("aria-pressed")).toBe("false");
  });
});

/**
 * The arrangement finding 18 rebuilt, which nothing held until now.
 *
 * `Tervin.dc.html:309-333` draws this aside as four boxes stacked down it: a 44px head with
 * the panel's name and its Live pill, a 36px ruled control band, the canvas, and the track
 * ruled off below. Three of the four are inside `design/tervin/Graph.tsx`, and
 * `design/tervin/graph.dom.test.tsx` holds the component's half. **This is the dock's half, and it is a different
 * claim**: that the real controls go *into* that band rather than into a row of the dock's
 * own above the picture, and that the two boxes below the canvas carry the inset and the
 * rule the design gives them. The glow agent that rebuilt `Dock.tsx` said plainly that
 * nothing below the band was held by a test; these are those claims.
 *
 * **Arrangement rather than geometry.** The 44 and the 36 are utilities in the components'
 * class strings; jsdom performs no layout and resolves no
 * `var()`, so what a rendered dock can honestly answer is which box is where, what is inside
 * it, and which declarations the dock itself wrote inline.
 */
describe("the four boxes down the aside", () => {
  it("draws_the_head_the_control_band_and_the_canvas_in_that_order_above_the_track", () => {
    // The order is the whole of finding 18. A control row above the panel, which is what
    // this drew before, is a row with no height, no rule and no ground standing on a
    // picture that has all three — and it puts a second rule where the design has one.
    const view = render(<GraphSurface />);
    const panel = view.container.querySelector('[data-slot="graph-panel"]')!;
    expect([...panel.children].map((box) => box.getAttribute("data-slot") ?? "canvas")).toEqual([
      "graph-head",
      "graph-controls",
      "canvas",
    ]);

    // And the dock's own three: the panel, the sentence where the design draws edges, and
    // the track's box. Nothing of the dock's stands above the panel.
    const dock = view.getByTestId("graph-body");
    expect([...dock.children].map((box) => box.getAttribute("data-testid"))).toEqual([
      null,
      "dock-no-edges",
      null,
    ]);
    expect(dock.children[0]).toBe(panel);
    expect(dock.children[2]!.querySelector('[data-slot="timeline"]')).toBeTruthy();
  });

  it("hands_the_docks_own_controls_into_the_band_rather_than_drawing_a_row_of_its_own", () => {
    // The switch and Auto-follow are the *dock's* controls and the design still puts them
    // inside the picture's band, because the band is where what-you-can-do-to-the-picture
    // lives. Asserted by containment rather than by presence: both were on screen before
    // this change too, in a row that had none of the band's properties.
    const view = render(<GraphSurface />);
    const band = view.container.querySelector('[data-slot="graph-controls"]')!;
    expect(band.contains(view.getByTestId("dock-view"))).toBe(true);
    expect(band.contains(view.getByRole("switch", { name: "Auto-follow" }))).toBe(true);

    // The head keeps the panel's name and its state and carries no control at all, which is
    // the other half of the same sentence: a control in the head is a control in a band
    // that is not about the picture.
    const head = view.container.querySelector('[data-slot="graph-head"]')!;
    expect(head.querySelectorAll("button, [role='tab'], [role='switch']")).toHaveLength(0);
    expect(head.textContent).toContain("Orchestration graph");
  });

  it("puts_reset_view_in_the_band_beside_them_rather_than_beside_the_panels_name", () => {
    const view = render(<GraphSurface />);
    const reset = view.getByRole("button", { name: "Reset view" });
    expect(view.container.querySelector('[data-slot="graph-controls"]')!.contains(reset)).toBe(true);
    expect(view.container.querySelector('[data-slot="graph-head"]')!.contains(reset)).toBe(false);
  });

  it("orders_the_band_as_the_switch_then_the_word_then_the_switch_the_word_names", () => {
    // `Tervin.dc.html:314-317`. The word came second here, which put a control before the
    // label that says what it does; a reader tabbing through met a switch with no name
    // ahead of it. Reset view is pushed right and is last whatever else is in the band.
    const view = render(<GraphSurface />);
    const band = view.container.querySelector('[data-slot="graph-controls"]')!;
    const order = [
      ...band.querySelectorAll(
        "[data-testid='dock-view'], span.text-xs, [role='switch'], [data-slot='graph-reset']",
      ),
    ];
    expect(
      order.map((el) => el.getAttribute("data-testid") ?? el.getAttribute("role") ?? el.getAttribute("data-slot") ?? el.textContent),
    ).toEqual(["dock-view", "Auto-follow", "switch", "graph-reset"]);
  });

  it("insets_the_edges_sentence_itself_because_the_bands_above_it_run_edge_to_edge", () => {
    // The head and the band are ruled edge to edge, so a container inset would have inset
    // them too. Everything that is not a band therefore carries its own, and this sentence
    // is the first of the two that has to.
    const view = render(<GraphSurface />);
    expect(view.getByTestId("graph-body").className).not.toMatch(/\bp[xy]?-/);
    expect(view.getByTestId("dock-no-edges").className).toContain("px-3");
  });

  it("rules_the_track_off_the_canvas_above_it_and_insets_it_inside_that_rule", () => {
    // The last of the four boxes. The rule is what makes the track a section rather than
    // the bottom of the canvas.
    const view = render(<GraphSurface />);
    const track = view.getByTestId("graph-body").children[2]!;
    expect(track.className).toContain("border-t");
    expect(track.className).toContain("px-3");
  });
});
