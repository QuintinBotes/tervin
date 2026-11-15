/**
 * @vitest-environment jsdom
 *
 * The Graph, in the four node states and two edge states `Components.dc.html` draws.
 *
 * **The claim this component exists to keep is that an edge was observed.** Two Threads
 * under one Spec are not joined because they share a parent, a role is not joined to the
 * role it usually hands to, and a template's suggested sequence draws nothing. So the test
 * that matters most here is the one that hands it a cluster of three Threads and no edges
 * and asserts that no line is drawn: an inferred edge is Tervin claiming a handoff
 * happened, in the one view a person uses to find out what happened.
 *
 * The layout itself is `graph-layout.test.ts`'s. What is checked here is what the component
 * does with the answer.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { Graph, SVG_NODE_CEILING } from "./Graph";
import type { GraphClusterInput, GraphEdgeInput, GraphNodeInput } from "./graph-layout";

afterEach(cleanup);

const NODES: GraphNodeInput[] = [
  { id: "t1", tag: "CC", role: "Coder", caption: "Implement auth", state: "running", cluster: "s1" },
  { id: "t2", tag: "ACP", role: "Reviewer", caption: "Review auth", state: "waiting", cluster: "s1" },
  { id: "t3", tag: "CDX", role: "Tester", caption: "Auth tests", state: "idle", cluster: "s1" },
];

const EDGES: GraphEdgeInput[] = [
  { from: "t1", to: "t2", label: "handoff", live: true },
  { from: "t2", to: "t3", label: "handoff" },
];

const CLUSTERS: GraphClusterInput[] = [{ id: "s1", label: "Authentication" }];

function graph(props: Partial<Parameters<typeof Graph>[0]> = {}) {
  return render(
    <Graph
      view="threads"
      nodes={NODES}
      edges={EDGES}
      clusters={CLUSTERS}
      live={false}
      // The fixture's first node is running, so the default answer to "is the fleet doing
      // anything" is yes. The pill's own scenario below hands both answers in.
      activity={true}
      onNodeClick={() => {}}
      onResetView={() => {}}
      {...props}
    />,
  );
}

describe("the graph", () => {
  it("draws_one_node_per_thread_with_its_tag_role_and_caption", () => {
    const { container } = graph();
    const nodes = [...container.querySelectorAll('[data-slot="graph-node"]')];
    expect(nodes).toHaveLength(3);
    expect([...container.querySelectorAll('[data-slot="graph-node-tag"]')].map((el) => el.textContent)).toEqual(
      ["CC", "ACP", "CDX"],
    );
    expect(
      [...container.querySelectorAll('[data-slot="graph-node-label"]')].map((el) => el.textContent),
    ).toEqual(["Coder", "Reviewer", "Tester"]);
    expect([...container.querySelectorAll('[data-slot="graph-caption"]')].map((el) => el.textContent)).toEqual(
      ["Implement auth", "Review auth", "Auth tests"],
    );
  });

  it("draws_an_edge_only_where_a_handoff_was_recorded", () => {
    // Three Threads under one Spec and nothing handed off between them. A graph that drew a
    // ring, a chain or a star here would be claiming three handoffs that did not happen, in
    // the one view a person uses to find out what did.
    const { container } = graph({ edges: [] });
    expect(container.querySelectorAll('[data-slot="graph-node"]')).toHaveLength(3);
    expect(container.querySelectorAll('[data-slot="graph-edge"]')).toHaveLength(0);
    // And the cluster is still there, so "no edges" is not being achieved by drawing nothing.
    expect(container.querySelectorAll('[data-slot="graph-cluster"]')).toHaveLength(1);
  });

  it("marks_a_handoff_still_in_flight_live_and_leaves_a_resolved_one_still", () => {
    // `data-live` and not a class of its own: the flow loop and the running stroke are both
    // keyed on it, and `design/live.ts` closes the list of selectors a loop may be read from
    // at eight, of which the attribute is one. A rule keyed on `.is-live` would be an
    // animation the motion scan cannot see is allowed.
    const { container } = graph();
    const edges = [...container.querySelectorAll('[data-slot="graph-edge"]')];
    expect(edges.map((edge) => edge.hasAttribute("data-live"))).toEqual([true, false]);
    // The flow loop is a utility under the live selector, so a resolved edge cannot carry it.
    expect(edges[0]!.getAttribute("class")).toContain(
      "data-[live]:animate-[edge-flow_1.2s_linear_infinite]",
    );
  });

  it("points_a_live_edge_at_its_own_arrowhead_and_a_resolved_one_at_the_other", () => {
    // Two markers rather than one, because a `<marker>` does not inherit paint from the
    // element that references it: `currentColor` inside one resolves against the `<defs>`
    // and every edge would come out the same colour.
    const { container } = graph();
    const edges = [...container.querySelectorAll('[data-slot="graph-edge"]')];
    expect(edges[0]!.getAttribute("marker-end")).toBe("url(#graph-arrow-live)");
    expect(edges[1]!.getAttribute("marker-end")).toBe("url(#graph-arrow)");
    expect(container.querySelectorAll("marker")).toHaveLength(2);
  });

  it("labels_every_edge_with_the_word_the_runtime_reported", () => {
    const { container } = graph();
    expect(
      [...container.querySelectorAll('[data-slot="graph-edge-label"]')].map((el) => el.textContent),
    ).toEqual(["handoff", "handoff"]);
  });

  it("boxes_the_threads_of_one_spec_and_names_the_spec_above_it", () => {
    const { container } = graph();
    expect(container.querySelectorAll('[data-slot="graph-cluster"]')).toHaveLength(1);
    expect(container.querySelector('[data-slot="graph-cluster-label"]')!.textContent).toBe(
      "Authentication",
    );
    // Dashed rather than solid, which is the design's and is the right distinction: a solid
    // box is a container somebody can act on and a cluster is only a grouping the layout
    // found.
    expect(
      container.querySelector('[data-slot="graph-cluster"]')!.getAttribute("class"),
    ).toContain("[stroke-dasharray:3_4]");
  });

  it("says_no_agents_running_and_draws_no_canvas_at_all_when_the_fleet_is_idle", () => {
    const { container } = graph({ nodes: [], edges: [], clusters: [] });
    expect(container.querySelector('[data-slot="graph-empty"]')!.textContent).toBe("No agents running");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("groups_the_picture_rather_than_flattening_it_into_one_image", () => {
    // `role="img"` was the first spelling and it is wrong here: an image has presentational
    // children, so every node's own role and name would be stripped and the whole graph
    // would announce as one sentence with nothing to walk into. A group keeps the summary
    // and leaves the nodes reachable.
    const { container } = graph();
    const canvas = container.querySelector("svg")!;
    expect(canvas.getAttribute("role")).toBe("group");
    expect(canvas.getAttribute("aria-label")).toBe("3 Threads, 2 recorded handoffs");
    expect(canvas.querySelectorAll('[role="button"]')).toHaveLength(3);
  });

  it("draws_the_roles_view_without_the_boxes_the_threads_view_puts_specs_in", () => {
    // Handed the same clustered input, switched. A cluster is a Spec and a role is not
    // under one, which is section 8's own split, and the layout is what enforces it: a
    // caller that flipped the view without also clearing its clusters gets the right
    // picture rather than roles boxed under Specs they are not in.
    const { container } = graph({ view: "roles" });
    expect(container.querySelectorAll('[data-slot="graph-cluster"]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-slot="graph-node"]')).toHaveLength(3);
    expect(container.querySelector("svg")!.getAttribute("aria-label")).toBe(
      "3 roles, 2 recorded handoffs",
    );
  });

  it("names_a_node_by_its_role_and_its_task_rather_than_by_the_shape_it_is", () => {
    const { container } = graph();
    expect(
      [...container.querySelectorAll('[data-slot="graph-node"]')].map((el) => el.getAttribute("aria-label")),
    ).toEqual(["Coder: Implement auth", "Reviewer: Review auth", "Tester: Auth tests"]);
  });

  it("opens_a_thread_from_the_pointer_and_from_the_keyboard", () => {
    // An SVG `<g>` answers a click and nothing else, so a keyboard user could reach the node
    // and not act on it. Both keys, because a browser gives a button both.
    const onNodeClick = vi.fn();
    const { container } = graph({ onNodeClick });
    const node = container.querySelector('[data-slot="graph-node"]')!;
    expect(node.getAttribute("tabindex")).toBe("0");
    fireEvent.click(node);
    fireEvent.keyDown(node, { key: "Enter" });
    fireEvent.keyDown(node, { key: " " });
    expect(onNodeClick).toHaveBeenCalledTimes(3);
    expect(onNodeClick).toHaveBeenCalledWith("t1");
  });

  it("draws_the_live_pill_only_while_the_panel_is_subscribed", () => {
    // One pill, drawn as a word with a dot: "Live" is the statement and the dot only pulses
    // while the fleet is doing something.
    const still = graph({ live: false });
    expect(still.container.querySelector('[data-slot="live-pill"]')).toBeNull();
    cleanup();

    const live = graph({ live: true });
    const pill = live.container.querySelector('[data-slot="live-pill"]')!;
    expect(pill.textContent).toBe("Live");
    expect(pill.querySelector("[data-live]")).not.toBeNull();
  });

  it("pulses_the_live_pill_on_the_fleet_rather_than_on_the_subscription", () => {
    // A panel subscribed to a stream nothing is on is still live, and the graph under it
    // then reads "No agents running". The dot must not loop over that: an infinite
    // animation on an idle element is what `docs/DESIGN.md` refuses, and it is what the
    // first end-to-end run under the v3 shell reported from the real window.
    const { container } = graph({ live: true, activity: false });
    const pill = container.querySelector('[data-slot="live-pill"]')!;
    expect(pill.textContent).toBe("Live");
    expect(pill.querySelector("[data-live]")).toBeNull();
  });

  it("offers_reset_view_and_calls_back", () => {
    const onResetView = vi.fn();
    const { container } = graph({ onResetView });
    const reset = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (el) => el.textContent === "Reset view",
    )!;
    fireEvent.click(reset);
    expect(onResetView).toHaveBeenCalledTimes(1);
  });

  it("draws_the_panels_controls_in_a_band_of_their_own_under_the_head", () => {
    // The panel has two ruled bands: a head with the name and the Live pill, and a control
    // band under it holding what you can do to the picture, with Reset view pushed right.
    // The band is drawn here rather than by the caller because it sits between this
    // component's own two children: a ruled row above a head that is already ruled is two
    // rules, and nothing outside can get between them.
    const { container } = graph({ controls: <span data-testid="passed">Threads / Roles</span> });

    const band = container.querySelector('[data-slot="graph-controls"]')!;
    expect(band, "no control band").toBeTruthy();
    expect(band.querySelector('[data-testid="passed"]'), "the caller's controls").toBeTruthy();

    // Reset view lives in the band, not the head: the head is the panel's name and its
    // state, the band is what you can do.
    expect(
      [...container.querySelectorAll<HTMLElement>('[data-slot="graph-head"] button')],
      "the head no longer carries a control",
    ).toHaveLength(0);
    expect(band.querySelector('[data-slot="graph-reset"]')!.textContent).toBe("Reset view");
    expect(band.className).toContain("border-b");
  });

  it("keeps_the_band_and_its_reset_where_no_caller_passed_any_controls", () => {
    // One arrangement rather than two. The band holds Reset view whatever else is in it, so
    // a graph with no dock around it is the same panel with one control in it, and a
    // conditional band would move that control the moment a caller stopped passing a switch.
    const { container } = graph();
    expect(container.querySelector('[data-slot="graph-controls"] [data-slot="graph-reset"]')).toBeTruthy();
  });

  it("says_what_a_node_is_doing_in_a_word_and_not_in_its_ring_alone", () => {
    // The running node rings in the primary colour and the waiting one is dashed, and both
    // say so in a word under the caption: a state is never carried by colour alone. An idle
    // node says nothing and is drawn plain.
    const { container } = graph();
    const states = [...container.querySelectorAll('[data-slot="graph-node"]')].map(
      (el) => el.querySelector('[data-slot="graph-node-state"]')?.textContent ?? null,
    );
    expect(states).toEqual(["Running", "Waiting", null]);
  });

  it("falls_back_to_a_plain_node_for_a_role_nobody_named", () => {
    // A Custom role's label is whatever somebody typed, and it is drawn as typed.
    const { container } = graph({
      nodes: [{ ...NODES[0]!, role: "Release manager", cluster: undefined }],
      edges: [],
      clusters: [],
    });
    expect(container.querySelector('[data-slot="graph-node-label"]')!.textContent).toBe(
      "Release manager",
    );
  });

  it("rings_an_active_node_and_blooms_only_the_one_that_is_running", () => {
    // The bloom is a drop-shadow filter (a box-shadow follows the element's box, so on a
    // circle it would be a glowing square) and it is read through the live token under the
    // live selector: `data-live` is set on the running node's circle and on no other.
    const { container } = graph();
    const bodies = [...container.querySelectorAll('[data-slot="graph-node-body"]')];
    expect(bodies.map((el) => el.hasAttribute("data-live"))).toEqual([true, false, false]);
    expect(bodies[0]!.getAttribute("class")).toContain("data-[live]:[filter:var(--live-filter)]");
    expect(bodies[0]!.getAttribute("class")).toContain("stroke-primary");
  });

  it("records_the_threshold_the_canvas_path_is_measured_against_in_phase_five", () => {
    // Written down rather than switched on. Nobody has run this at 200 nodes, so a renderer
    // that changed at the number would be a claim about performance nobody has measured;
    // what phase 5 needs is the figure the design chose to measure against.
    expect(SVG_NODE_CEILING).toBe(200);
  });
});
