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

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { t } from "../../lib/strings";
import { GraphSurface } from "./GraphSurface";

// Every host call refuses, as it does in jsdom without a host; recorded so a test can say
// which commands the surface asked for.
const ipc = vi.hoisted(() => vi.fn((_command: string, _args?: unknown) => Promise.reject(new Error("no host in jsdom"))));
vi.mock("@tauri-apps/api/core", () => ({ invoke: ipc, Channel: class {} }));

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
  useWorkspace.setState({
    surface: "graph",
    threads: {},
    activeThreadId: null,
    fleetView: "trace",
    fleetSelection: null,
    pendingApprovals: [],
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("what the dock draws where the design draws edges", () => {
  it("handoffs_reads_none_recorded_where_no_receipt_exists", () => {
    // Spec 010 T031. "No handoffs recorded" stood under the canvas, about every Thread at once;
    // it is now the Handoffs row of the one the inspector is open on, in the muted ink, which
    // is the slot the design draws for it.
    useWorkspace.setState({
      threads: { thr_one: thread(), thr_two: thread({ id: "thr_two", title: "second" }) },
    });
    const view = render(<GraphSurface />);
    expect(view.queryByTestId("dock-no-edges")).toBeNull();
    expect(view.container.querySelectorAll('[data-slot="graph-edge"]')).toHaveLength(0);

    fireEvent.click(view.getByRole("button", { name: "fix the flaky auth test" }));
    const cells = [...view.container.querySelectorAll('[data-slot="graph-inspector"] dt')];
    const row = cells.find((cell) => cell.textContent === t("graph.inspector.handoffs"))!;
    expect(row.nextElementSibling!.textContent).toBe(t("graph.inspector.handoffs.none"));
    expect(row.nextElementSibling!.className).toContain("text-muted-foreground");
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

/**
 * The Agents view's head (spec 010 T018): the view switch, the live dot and Reset, built from
 * the stock components, where the dock had a heading, a Live pill and a ruled band holding
 * the switch, Auto-follow and Reset view. The surface's `PageHeader` names it, and a surface
 * is left from the sidebar, so neither the heading nor the dock's Close comes with it.
 *
 * Deleted with the band, because what they held is gone rather than moved:
 * `moves_auto_follow_and_the_tracks_live_together_because_they_are_one_boolean` (no
 * Auto-follow; the track's Live is the one control),
 * `draws_the_head_the_control_band_and_the_canvas_in_that_order_above_the_track`,
 * `hands_the_docks_own_controls_into_the_band_rather_than_drawing_a_row_of_its_own`,
 * `puts_reset_view_in_the_band_beside_them_rather_than_beside_the_panels_name` and
 * `orders_the_band_as_the_switch_then_the_word_then_the_switch_the_word_names`.
 */
describe("the Agents view's head", () => {
  it("the_head_offers_trace_threads_and_roles_with_a_tip_each_and_trace_is_where_it_opens", () => {
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const view = render(<GraphSurface />);
    const options = [...view.getByTestId("dock-view").querySelectorAll<HTMLElement>("button")];
    expect(options.map((option) => option.textContent)).toEqual(["Trace", "Threads", "Roles"]);
    expect(options.map((option) => option.getAttribute("title"))).toEqual([
      t("graph.view.trace.tip"),
      t("graph.view.threads.tip"),
      t("graph.view.roles.tip"),
    ]);
    expect(options[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(view.container.querySelector('[data-slot="graph-canvas"]')!.getAttribute("aria-label")).toBe(
      "1 Threads, 0 recorded handoffs",
    );
  });

  it("offers_threads_and_roles_as_one_choice_with_the_names_a_reader_sees", () => {
    const view = render(<GraphSurface />);
    const options = [...view.getByTestId("dock-view").querySelectorAll<HTMLElement>("button")];
    fireEvent.click(options[2]!);
    expect(options.map((option) => option.getAttribute("aria-pressed"))).toEqual(["false", "false", "true"]);
    fireEvent.click(options[1]!);
    expect(options.map((option) => option.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
  });

  it("the_agents_view_has_no_orchestration_heading_no_auto_follow_no_control_band_and_no_close", () => {
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const view = render(<GraphSurface />);
    expect(view.container.textContent).not.toContain("Orchestration graph");
    expect(view.queryByRole("switch")).toBeNull();
    expect(view.container.querySelector('[data-slot="graph-controls"]')).toBeNull();
    expect(view.queryByRole("button", { name: /close|hide/i })).toBeNull();
    // The head holds the switch, the live dot while there is one, and Reset.
    const head = view.container.querySelector('[data-slot="graph-head"]')!;
    expect(head.contains(view.getByTestId("dock-view"))).toBe(true);
    expect(head.contains(view.getByRole("button", { name: "Reset view" }))).toBe(true);
  });

  it("the_live_dot_is_drawn_only_while_a_thread_is_in_flight_and_the_playhead_is_live", () => {
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          state: "executing",
          events: [event("thread.started", "2026-01-01T00:00:00Z"), event("user.prompted", "2026-01-01T00:05:00Z")],
        }),
      },
    });
    const view = render(<GraphSurface />);
    const head = () => view.container.querySelector('[data-slot="graph-head"]')!;
    expect(head().querySelector('[data-slot="live-pill"] [data-live]')).not.toBeNull();
    expect(head().textContent).toContain("Live");

    // Off the present: the fleet is still running and the picture is of a moment past.
    fireEvent.keyDown(view.getByRole("slider", { name: "Playhead" }), { key: "ArrowLeft" });
    expect(head().querySelector('[data-slot="live-pill"]')).toBeNull();
    cleanup();

    // On the present with nothing in flight: nothing to say is happening.
    useWorkspace.setState({ threads: { thr_one: thread({ state: "completed" }) } });
    const done = render(<GraphSurface />);
    expect(done.container.querySelector('[data-slot="graph-head"] [data-slot="live-pill"]')).toBeNull();
  });
});

/**
 * The inspector, in place (spec 010 T022). A node used to make its Thread active and send the
 * window to Agents, which took the reader off the picture they were reading to answer a
 * question about one circle on it.
 */
describe("the inspector", () => {
  const inspector = (view: ReturnType<typeof render>) =>
    view.container.querySelector<HTMLElement>('[data-slot="graph-inspector"]');
  const node = (view: ReturnType<typeof render>, name: string) => view.getByRole("button", { name });

  it("a_node_click_opens_the_inspector_in_place_and_the_surface_does_not_change", () => {
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const view = render(<GraphSurface />);
    expect(inspector(view)).toBeNull();

    fireEvent.click(node(view, "fix the flaky auth test"));
    expect(inspector(view)?.textContent).toContain("fix the flaky auth test");
    expect(inspector(view)?.textContent).toContain("claude-code");
    expect(useWorkspace.getState().surface).toBe("graph");
    expect(useWorkspace.getState().activeThreadId).toBeNull();
  });

  it("a_second_click_or_the_close_control_shuts_it", () => {
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const view = render(<GraphSurface />);
    fireEvent.click(node(view, "fix the flaky auth test"));
    fireEvent.click(node(view, "fix the flaky auth test"));
    expect(inspector(view)).toBeNull();

    fireEvent.click(node(view, "fix the flaky auth test"));
    fireEvent.click(view.getByRole("button", { name: t("graph.inspector.close") }));
    expect(inspector(view)).toBeNull();
  });

  it("the_selected_node_is_ringed_and_says_so_to_a_screen_reader", () => {
    useWorkspace.setState({
      threads: { thr_one: thread(), thr_two: thread({ id: "thr_two", title: "second" }) },
    });
    const view = render(<GraphSurface />);
    expect(node(view, "second").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(node(view, "second"));
    expect(node(view, "second").getAttribute("aria-pressed")).toBe("true");
    expect(node(view, "fix the flaky auth test").getAttribute("aria-pressed")).toBe("false");
    // A ring of its own, a shape and not only a colour, and on the one node chosen.
    const rings = view.container.querySelectorAll('[data-slot="graph-node-selected"]');
    expect(rings).toHaveLength(1);
    expect(node(view, "second").contains(rings[0]!)).toBe(true);
  });

  it("switching_the_view_clears_the_selection", () => {
    // Moved here from T018, which had no selection to clear.
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const view = render(<GraphSurface />);
    fireEvent.click(node(view, "fix the flaky auth test"));
    const options = [...view.getByTestId("dock-view").querySelectorAll<HTMLElement>("button")];
    fireEvent.click(options[1]!);
    expect(inspector(view)).toBeNull();
    expect(node(view, "fix the flaky auth test").getAttribute("aria-pressed")).toBe("false");
  });

  it("escape_closes_it_only_while_focus_is_inside_it", () => {
    // An unhandled key still goes where it went before: Escape anywhere else is not this
    // sheet's to take.
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const view = render(<GraphSurface />);
    fireEvent.click(node(view, "fix the flaky auth test"));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(inspector(view)).not.toBeNull();

    fireEvent.keyDown(view.getByRole("button", { name: t("graph.inspector.close") }), { key: "Escape" });
    expect(inspector(view)).toBeNull();
  });

  it("open_makes_the_thread_active_and_the_toast_offers_the_way_back_to_the_graph", () => {
    // Spec 010 T023. Open is the one way off the picture, and it says how to get back.
    useWorkspace.setState({ threads: { thr_one: thread() }, toasts: [] });
    const view = render(<GraphSurface />);
    fireEvent.click(node(view, "fix the flaky auth test"));
    fireEvent.click(view.getByRole("button", { name: t("graph.inspector.open") }));

    const state = useWorkspace.getState();
    expect(state.activeThreadId).toBe("thr_one");
    expect(state.surface).toBe("agents");
    const toast = state.toasts.at(-1)!;
    expect(toast.text).toBe("Following fix the flaky auth test across every pane");
    expect(toast.action?.label).toBe("Graph");
    cleanup();

    toast.action!.onSelect();
    expect(useWorkspace.getState().surface).toBe("graph");
    expect(useWorkspace.getState().graphView).toBe("agents");
    const back = render(<GraphSurface />);
    // The Threads view, with that node chosen and its inspector open.
    const options = [...back.getByTestId("dock-view").querySelectorAll<HTMLElement>("button")];
    expect(options[1]!.getAttribute("aria-pressed")).toBe("true");
    expect(node(back, "fix the flaky auth test").getAttribute("aria-pressed")).toBe("true");
    expect(inspector(back)?.textContent).toContain("fix the flaky auth test");
  });

  it("a_click_in_the_threads_view_also_makes_that_thread_active", () => {
    // Spec 010 T038 (D:1092). In Trace a click only opens the inspector; in Threads, where a
    // node is a Thread, it also makes it the window's active one. Shutting the inspector
    // does not undo that.
    useWorkspace.setState({
      fleetView: "threads",
      threads: { thr_one: thread(), thr_two: thread({ id: "thr_two", title: "second" }) },
    });
    const view = render(<GraphSurface />);
    fireEvent.click(node(view, "second"));
    expect(useWorkspace.getState().activeThreadId).toBe("thr_two");
    expect(useWorkspace.getState().surface).toBe("graph");
    expect(inspector(view)).toBeTruthy();
    fireEvent.click(node(view, "second"));
    expect(inspector(view)).toBeNull();
    expect(useWorkspace.getState().activeThreadId).toBe("thr_two");

    // The Threads inspector's two ways off the picture.
    fireEvent.click(node(view, "second"));
    expect(view.getByRole("button", { name: t("graph.inspector.trail") })).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: t("graph.inspector.terminal") }));
    expect(useWorkspace.getState().surface).toBe("terminal");
    cleanup();

    useWorkspace.setState({ fleetView: "trace", activeThreadId: null, surface: "graph" });
    const trace = render(<GraphSurface />);
    fireEvent.click(node(trace, "fix the flaky auth test"));
    expect(useWorkspace.getState().activeThreadId).toBeNull();
  });

  it("a_thread_launched_under_a_role_is_filled_and_inspected_in_that_roles_colour", () => {
    // Spec 005 T029: the Role's own colour, mixed toward transparent rather than a hex with an
    // alpha pasted on, and never the attention colour. The name stays in the ink beside it.
    useWorkspace.setState({
      threads: {
        thr_one: thread({ role: { id: "r1", name: "Coder", glyph: "coder", colour: "#4ade80" } }),
        thr_two: thread({ id: "thr_two", title: "second" }),
      },
    });
    const view = render(<GraphSurface />);
    const coder = node(view, "Coder: fix the flaky auth test");
    const body = (el: Element) => el.querySelector<SVGElement>('[data-slot="graph-node-body"]')!;
    expect(body(coder).style.fill).toBe("color-mix(in srgb, rgb(74, 222, 128) 15%, transparent)");
    expect(coder.querySelector<SVGElement>('[data-slot="graph-node-glyph"]')!.style.stroke).toBe("rgb(74, 222, 128)");
    expect(body(node(view, "second")).style.fill).toBe("");
    fireEvent.click(coder);
    const role = [...inspector(view)!.querySelectorAll("dd")].find((cell) => cell.textContent === "Coder")!;
    const swatch = role.querySelector<HTMLElement>('[data-slot="graph-inspector-swatch"]')!;
    expect(swatch.style.backgroundColor).toBe("rgb(74, 222, 128)");
    expect(swatch.getAttribute("aria-hidden")).toBe("true");
    expect(role.className).not.toContain("text-muted-foreground");
  });

  it("an_absence_in_the_inspector_is_said_in_the_muted_ink", () => {
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const view = render(<GraphSurface />);
    fireEvent.click(node(view, "fix the flaky auth test"));
    const none = [...inspector(view)!.querySelectorAll("dd")].find(
      (cell) => cell.textContent === t("graph.inspector.role.none"),
    );
    expect(none?.className).toContain("text-muted-foreground");
  });
});

describe("Reset", () => {
  it("reset_says_the_zoom_it_will_leave", () => {
    // Moved here from T018, which had no zoom to say.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
    useWorkspace.setState({ threads: { thr_one: thread(), thr_two: thread({ id: "thr_two", title: "second" }) } });
    const view = render(<GraphSurface />);
    const reset = () => view.getByRole("button", { name: "Reset view" });
    const zoom = () => {
      const written = view.container.querySelector('[data-slot="graph-world"]')!.getAttribute("transform")!;
      return Math.round(Number(/scale\(([-\d.]+)\)/.exec(written)![1]) * 100);
    };
    expect(reset().getAttribute("title")).toBe(`Reset view, from ${zoom()}%`);

    fireEvent.wheel(view.container.querySelector('[data-slot="graph-canvas"]')!, { deltaY: -100 });
    expect(reset().getAttribute("title")).toBe(`Reset view, from ${zoom()}%`);
    fireEvent.click(reset());
    expect(reset().getAttribute("title")).toBe(`Reset view, from ${zoom()}%`);
  });
});

describe("the boxes down the view", () => {
  // `insets_the_edges_sentence_itself_because_the_bands_above_it_run_edge_to_edge` stood here
  // and left with the sentence it measured (spec 010 T031): "none recorded" is the
  // inspector's Handoffs row now, inside the inspector's own inset.

  it("rules_the_track_off_the_canvas_above_it_and_insets_it_inside_that_rule", () => {
    // The last of the four boxes. The rule is what makes the track a section rather than
    // the bottom of the canvas.
    const view = render(<GraphSurface />);
    const track = view.getByTestId("graph-body").lastElementChild!;
    expect(track.className).toContain("border-t");
    expect(track.className).toContain("px-3");
  });
});

/**
 * Replay (spec 017 US4): one Thread's recorded events, played from the start of its own run.
 *
 * The design's Replay leaves the reader where they are and offers "Trace" in its toast. Here
 * the track is the Graph surface's and is not mounted anywhere else, so a toast saying a
 * replay is running while no playhead moves would be a claim nothing performs: Replay opens
 * the Trace view, playing, and the toast says what is played and what is not.
 */
describe("Replay", () => {
  const two = () =>
    useWorkspace.setState({
      surface: "history",
      threads: {
        thr_one: thread(),
        thr_two: thread({
          id: "thr_two",
          title: "second",
          state: "completed",
          events: [
            event("thread.started", "2026-01-01T01:00:00Z"),
            event("permission.requested", "2026-01-01T01:00:30Z"),
            event("thread.completed", "2026-01-01T01:01:00Z"),
          ],
        }),
      },
    });

  it("replay_scopes_the_track_to_one_thread_starts_from_zero_and_calls_no_host", () => {
    two();
    ipc.mockClear();
    useWorkspace.getState().replayThread("thr_two");
    const state = useWorkspace.getState();
    expect(state.surface).toBe("graph");
    expect(state.graphView).toBe("agents");
    expect(state.fleetView).toBe("trace");
    expect(state.activeThreadId).toBe("thr_two");
    expect(state.toasts.map((toast) => toast.text)).toContain(
      "Replaying from the recorded trace. No model is called and no file is written.",
    );

    const view = render(<GraphSurface />);
    // Thread two's three marks and none of thread one's two, over its own minute.
    const dots = [...view.container.querySelectorAll('[data-slot="timeline-dot"]')];
    expect(dots.map((dot) => dot.getAttribute("aria-label"))).toEqual([
      expect.stringMatching(/ at 0s$/),
      expect.stringMatching(/ at 30s$/),
      expect.stringMatching(/ at 1m/),
    ]);
    expect(view.getByRole("slider", { name: "Playhead" }).getAttribute("aria-valuenow")).toBe("0");
    expect(view.getByRole("button", { name: "Pause" })).toBeTruthy();
    expect(view.container.querySelector('[data-slot="timeline-live"]')!.textContent).toBe("Scrubbed");
    // Reads only: what the graph reads to draw its boxes, and nothing that writes or runs.
    const asked = ipc.mock.calls.map(([command]) => command);
    expect(asked.every((command) => /_list$|_events$/.test(command))).toBe(true);
  });

  it("live_ends_the_replay_and_draws_every_thread_again", () => {
    two();
    useWorkspace.getState().replayThread("thr_two");
    const view = render(<GraphSurface />);
    fireEvent.click(view.container.querySelector('[data-slot="timeline-live"]')!);
    expect(view.container.querySelectorAll('[data-slot="timeline-dot"]')).toHaveLength(5);
    expect(view.container.querySelector('[data-slot="timeline-live"]')!.textContent).toBe("Live");
  });
});

describe("the alert row (spec 010 T036)", () => {
  // A Thread working with nothing recorded since New Year's Day: stalled by any clock today.
  const stalled = (id: string, title = id) =>
    thread({ id, title, state: "executing", events: [event("thread.started", "2026-01-01T00:00:00Z")] });
  const alerts = (view: ReturnType<typeof render>) => view.container.querySelector('[data-slot="graph-alerts"]');
  const summary = (view: ReturnType<typeof render>) =>
    view.container.querySelector<HTMLButtonElement>('[data-slot="graph-alerts"] > button')!;

  it("the_alert_row_is_absent_with_no_flags_and_the_canvas_does_not_move", () => {
    useWorkspace.setState({ threads: { thr_one: thread({ state: "completed" }) } });
    const view = render(<GraphSurface />);
    expect(alerts(view)).toBeNull();
    // Nothing holds its place: the head is followed by the legend row and then the canvas.
    const order = [...view.getByTestId("graph-body").children].map((el) => el.getAttribute("data-slot"));
    expect(order.slice(0, 3)).toEqual(["graph-head", "graph-legend", "graph-panel"]);
  });

  it("three_flags_read_three_nodes_need_a_look_and_open_on_a_press", () => {
    useWorkspace.setState({ threads: { a: stalled("a"), b: stalled("b"), c: stalled("c") } });
    const view = render(<GraphSurface />);
    expect(summary(view).textContent).toBe("3 nodes need a look");
    // Collapsed until pressed, and says so.
    expect(summary(view).getAttribute("aria-expanded")).toBe("false");
    expect(view.container.querySelectorAll('[data-slot="graph-alert"]')).toHaveLength(0);
    fireEvent.click(summary(view));
    expect(summary(view).getAttribute("aria-expanded")).toBe("true");
    expect(view.container.querySelectorAll('[data-slot="graph-alert"]')).toHaveLength(3);
    // Each view counts what it draws.
    fireEvent.click(view.getByTestId("dock-view").querySelectorAll<HTMLElement>("button")[1]!);
    expect(summary(view).textContent).toBe("3 Threads need a look");
  });

  it("pressing_an_alert_selects_its_node", () => {
    useWorkspace.setState({ threads: { a: stalled("a", "the stalled one") } });
    const view = render(<GraphSurface />);
    fireEvent.click(summary(view));
    fireEvent.click(view.container.querySelector('[data-slot="graph-alert"]')!);
    expect(useWorkspace.getState().fleetSelection).toBe("a");
    const inspector = view.container.querySelector('[data-slot="graph-inspector"]')!;
    expect(inspector.textContent).toContain("the stalled one has produced no output");
  });

  it("a_flag_is_a_glyph_and_a_sentence_and_only_a_deadline_is_destructive", () => {
    const now = Date.now();
    useWorkspace.setState({
      threads: {
        a: stalled("a", "the stalled one"),
        b: thread({ id: "b", state: "waiting_for_permission", events: [event("thread.started", new Date(now).toISOString())] }),
      },
      pendingApprovals: [
        {
          id: "req_b",
          action: "git push",
          kind: "command",
          cwd: "/proj",
          host: "local",
          thread_id: "b",
          actor: "claude-code",
          risk: { level: "high", reasons: [], enforceable: true },
          reason: "pushes",
          interceptable: true,
          holds_until: new Date(now + 60_000).toISOString(),
          created_at: new Date(now).toISOString(),
          available_scopes: [],
        } as unknown as api.ApprovalRequest,
      ],
    });
    const view = render(<GraphSurface />);
    fireEvent.click(summary(view));
    const items = [...view.container.querySelectorAll<HTMLElement>('[data-slot="graph-alert"]')];
    expect(items).toHaveLength(2);
    for (const item of items) {
      // A glyph that is a picture of the flag, and the sentence that says it.
      expect(item.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
      expect(item.textContent!.length).toBeGreaterThan(20);
    }
    const ink = (flag: string) => items.find((item) => item.getAttribute("data-flag") === flag)!.className;
    expect(ink("deadline")).toContain("text-destructive");
    expect(ink("stalled")).not.toContain("text-destructive");
  });
});

describe("the legend, the view note and the filter (spec 010 T037)", () => {
  it("flagged_only_is_a_toggle_that_says_on_or_off_in_its_label_and_dims_every_unflagged_node", () => {
    useWorkspace.setState({
      threads: {
        a: thread({ id: "a", title: "stuck", state: "executing", events: [event("thread.started", "2026-01-01T00:00:00Z")] }),
        b: thread({ id: "b", title: "finished", state: "completed" }),
      },
    });
    const view = render(<GraphSurface />);
    const toggle = () => view.container.querySelector<HTMLButtonElement>('[data-slot="graph-filter"]')!;
    expect(toggle().textContent).toBe("Flagged only");
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    expect(toggle().getAttribute("title")).toBe("Dim every node Tervin has not flagged");
    fireEvent.click(toggle());
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    expect(toggle().textContent).toBe("Showing 1 flagged");
    const group = (name: string) => view.getByRole("button", { name }).getAttribute("class")!;
    expect(group("finished")).toContain("opacity-25");
    expect(group("stuck")).not.toContain("opacity-25");
    // The dim is the node's and not the inspector's, which stays readable on a dimmed node.
    fireEvent.click(view.getByRole("button", { name: "finished" }));
    expect(view.container.querySelector('[data-slot="graph-inspector"]')!.getAttribute("class")).not.toContain("opacity");
    // Threads and Roles keep what waits on you.
    fireEvent.click(view.getByTestId("dock-view").querySelectorAll<HTMLElement>("button")[1]!);
    expect(toggle().getAttribute("title")).toBe("Dim every Thread that is not waiting on you");
    expect(toggle().textContent).toBe("Showing waiting");
  });

  it("the_legend_draws_one_glyph_per_stored_role_with_its_name", async () => {
    const stored = (id: string, name: string, glyph: string) => ({
      role: { id, name, glyph, colour: "", project_root: "/proj", default_mode: "single_agent" },
      usage: {},
    });
    ipc.mockImplementation(((command: string) =>
      command === "role_list"
        ? Promise.resolve([stored("r1", "Coder", "coder"), stored("r2", "Tester", "tester")])
        : Promise.reject(new Error("no host in jsdom"))) as never);
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const view = render(<GraphSurface />);
    await view.findByText("Tester");
    const items = [...view.container.querySelectorAll('[data-slot="graph-legend-role"]')];
    expect(items.map((item) => item.textContent)).toEqual(["Coder", "Tester"]);
    expect(items.map((item) => item.querySelector("svg")!.getAttribute("data-role"))).toEqual(["coder", "tester"]);
    expect(view.container.querySelector('[data-slot="graph-note"]')!.textContent).toBe(t("graph.note.trace"));
    ipc.mockImplementation(() => Promise.reject(new Error("no host in jsdom")));
  });

  it("the_roles_inspector_filters_agents_by_that_role", async () => {
    // Spec 010 T041: the Roles view's one way off the picture is the Agents surface, narrowed.
    ipc.mockImplementation(((command: string) =>
      command === "role_list"
        ? Promise.resolve([
            { role: { id: "r1", name: "Coder", glyph: "coder", colour: "", project_root: "/proj", default_mode: "single_agent" }, usage: {} },
          ])
        : Promise.reject(new Error("no host in jsdom"))) as never);
    useWorkspace.setState({
      fleetView: "roles",
      agentsRoleFilter: null,
      threads: { thr_one: thread({ role: { id: "r1", name: "Coder", glyph: "coder", colour: "" } }) },
    });
    const view = render(<GraphSurface />);
    fireEvent.click(await view.findByRole("button", { name: "Coder: 1 agent" }));
    const inspector = view.container.querySelector('[data-slot="graph-inspector"]')!;
    expect(inspector.textContent).toContain("Coder · 1 agent");
    fireEvent.click(view.getByRole("button", { name: t("graph.inspector.filter") }));
    expect(useWorkspace.getState().surface).toBe("agents");
    expect(useWorkspace.getState().agentsRoleFilter).toEqual({ id: "r1", name: "Coder" });
    ipc.mockImplementation(() => Promise.reject(new Error("no host in jsdom")));
  });
});
