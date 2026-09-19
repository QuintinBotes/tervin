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
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Graph, SVG_NODE_CEILING } from "./Graph";
import type { GraphClusterInput, GraphEdgeInput, GraphNodeInput } from "./graph-layout";

afterEach(cleanup);

/**
 * The Glow stylesheet, as text.
 *
 * The same two candidate roots `design/chrome.test.ts` tries, and for the same reason:
 * jsdom rewrites `import.meta.url`, and vitest's root is `ui/` while the command is
 * normally run from the repository root. Written out here rather than imported from a
 * design test, because importing a vitest file registers its suites inside this one.
 */
function glowCss(): string {
  for (const candidate of ["ui/src/design/glow/glow.css", "src/design/glow/glow.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`glow.css was not found from ${process.cwd()}`);
}

/** One rule's declarations, by exact selector. */
function rule(selector: string): string {
  const found = new RegExp(
    `(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`,
  ).exec(glowCss());
  if (!found) throw new Error(`glow.css has no rule for \`${selector}\``);
  return found[1]!.replace(/\s+/g, " ").trim();
}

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

describe("the Glow graph", () => {
  it("draws_one_node_per_thread_with_its_tag_role_and_caption", () => {
    const { container } = graph();
    const nodes = [...container.querySelectorAll(".glow-graph-node")];
    expect(nodes).toHaveLength(3);
    expect([...container.querySelectorAll(".glow-graph-node-tag")].map((el) => el.textContent)).toEqual(
      ["CC", "ACP", "CDX"],
    );
    expect(
      [...container.querySelectorAll(".glow-graph-node-label")].map((el) => el.textContent),
    ).toEqual(["Coder", "Reviewer", "Tester"]);
    expect([...container.querySelectorAll(".glow-graph-caption")].map((el) => el.textContent)).toEqual(
      ["Implement auth", "Review auth", "Auth tests"],
    );
  });

  it("draws_an_edge_only_where_a_handoff_was_recorded", () => {
    // Three Threads under one Spec and nothing handed off between them. A graph that drew a
    // ring, a chain or a star here would be claiming three handoffs that did not happen, in
    // the one view a person uses to find out what did.
    const { container } = graph({ edges: [] });
    expect(container.querySelectorAll(".glow-graph-node")).toHaveLength(3);
    expect(container.querySelectorAll(".glow-graph-edge")).toHaveLength(0);
    // And the cluster is still there, so "no edges" is not being achieved by drawing nothing.
    expect(container.querySelectorAll(".glow-graph-cluster")).toHaveLength(1);
  });

  it("marks_a_handoff_still_in_flight_live_and_leaves_a_resolved_one_still", () => {
    // `data-live` and not a class of its own: the flow loop and the running stroke are both
    // keyed on it, and `design/live.ts` closes the list of selectors a loop may be read from
    // at eight, of which the attribute is one. A rule keyed on `.is-live` would be an
    // animation the motion scan cannot see is allowed.
    const { container } = graph();
    const edges = [...container.querySelectorAll(".glow-graph-edge")];
    expect(edges.map((edge) => edge.hasAttribute("data-live"))).toEqual([true, false]);
    expect(rule(".glow-graph-edge[data-live]")).toContain(
      "animation: edge-flow 1.2s linear infinite",
    );
  });

  it("points_a_live_edge_at_its_own_arrowhead_and_a_resolved_one_at_the_other", () => {
    // Two markers rather than one, because a `<marker>` does not inherit paint from the
    // element that references it: `currentColor` inside one resolves against the `<defs>`
    // and every edge would come out the same colour.
    const { container } = graph();
    const edges = [...container.querySelectorAll(".glow-graph-edge")];
    expect(edges[0]!.getAttribute("marker-end")).toBe("url(#glow-arrow-live)");
    expect(edges[1]!.getAttribute("marker-end")).toBe("url(#glow-arrow)");
    expect(container.querySelectorAll("marker")).toHaveLength(2);
  });

  it("labels_every_edge_with_the_word_the_runtime_reported", () => {
    const { container } = graph();
    expect(
      [...container.querySelectorAll(".glow-graph-edge-label")].map((el) => el.textContent),
    ).toEqual(["handoff", "handoff"]);
  });

  it("boxes_the_threads_of_one_spec_and_names_the_spec_above_it", () => {
    const { container } = graph();
    expect(container.querySelectorAll(".glow-graph-cluster")).toHaveLength(1);
    expect(container.querySelector(".glow-graph-cluster-label")!.textContent).toBe(
      "Authentication",
    );
    // Dashed rather than solid, which is the design's and is the right distinction: a solid
    // box is a container somebody can act on and a cluster is only a grouping the layout
    // found.
    expect(rule(".glow-graph-cluster")).toContain("stroke-dasharray: 3 4");
  });

  it("says_no_agents_running_and_draws_no_canvas_at_all_when_the_fleet_is_idle", () => {
    const { container } = graph({ nodes: [], edges: [], clusters: [] });
    expect(container.querySelector(".glow-graph-empty")!.textContent).toBe("No agents running");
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
    expect(container.querySelectorAll(".glow-graph-cluster")).toHaveLength(0);
    expect(container.querySelectorAll(".glow-graph-node")).toHaveLength(3);
    expect(container.querySelector("svg")!.getAttribute("aria-label")).toBe(
      "3 roles, 2 recorded handoffs",
    );
  });

  it("names_a_node_by_its_role_and_its_task_rather_than_by_the_shape_it_is", () => {
    const { container } = graph();
    expect(
      [...container.querySelectorAll(".glow-graph-node")].map((el) => el.getAttribute("aria-label")),
    ).toEqual(["Coder: Implement auth", "Reviewer: Review auth", "Tester: Auth tests"]);
  });

  it("opens_a_thread_from_the_pointer_and_from_the_keyboard", () => {
    // An SVG `<g>` answers a click and nothing else, so a keyboard user could reach the node
    // and not act on it. Both keys, because a browser gives a button both.
    const onNodeClick = vi.fn();
    const { container } = graph({ onNodeClick });
    const node = container.querySelector(".glow-graph-node")!;
    expect(node.getAttribute("tabindex")).toBe("0");
    fireEvent.click(node);
    fireEvent.keyDown(node, { key: "Enter" });
    fireEvent.keyDown(node, { key: " " });
    expect(onNodeClick).toHaveBeenCalledTimes(3);
    expect(onNodeClick).toHaveBeenCalledWith("t1");
  });

  it("draws_the_live_pill_only_while_the_panel_is_subscribed", () => {
    // The status pill and not a second one drawn here: three states in this product mean
    // "something is happening now" and they are all one component, so the dot pulses at the
    // same 1.6s everywhere.
    const still = graph({ live: false });
    expect(still.container.querySelector(".glow-pill")).toBeNull();
    cleanup();

    const live = graph({ live: true });
    const pill = live.container.querySelector(".glow-pill.is-running")!;
    expect(pill.textContent).toBe("Live");
    expect(pill.hasAttribute("data-live")).toBe(true);
  });

  it("pulses_the_live_pill_on_the_fleet_rather_than_on_the_subscription", () => {
    // A panel subscribed to a stream nothing is on is still live, and the graph under it
    // then reads "No agents running". The dot must not loop over that: an infinite
    // animation on an idle element is what `docs/DESIGN.md` refuses, and it is what the
    // first end-to-end run under the v3 shell reported from the real window.
    const { container } = graph({ live: true, activity: false });
    const pill = container.querySelector(".glow-pill.is-running")!;
    expect(pill.textContent).toBe("Live");
    expect(pill.hasAttribute("data-live")).toBe(false);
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
    // `Tervin.dc.html:309-318` gives this panel two ruled bands: a 44px head with the name
    // and the Live pill, and a 36px control band under it holding what you can do to the
    // picture, with Reset view pushed right. The dock drew its half of that as a free
    // row *above* the whole panel, with no height, no rule and no ground, standing on a
    // picture that had all three.
    //
    // The band is drawn here rather than by the caller because it sits between this
    // component's own two children: a ruled row above a head that is already ruled is two
    // rules where the design has one, and nothing outside can get between them.
    const { container } = graph({ controls: <span data-testid="passed">Threads / Roles</span> });

    const band = container.querySelector(".glow-graph-controls")!;
    expect(band, "no control band").toBeTruthy();
    expect(band.querySelector('[data-testid="passed"]'), "the caller's controls").toBeTruthy();

    // Reset view moved down out of the head into the band, which is where the design puts
    // it: the head is the panel's name and its state, the band is what you can do.
    expect(
      [...container.querySelectorAll<HTMLElement>(".glow-graph-head button")],
      "the head no longer carries a control",
    ).toHaveLength(0);
    expect(band.querySelector(".glow-graph-reset")!.textContent).toBe("Reset view");

    const rules = rule(".glow-graph-controls");
    expect(rules).toContain("height: var(--h-36)");
    expect(rules).toContain("border-bottom: 1px solid var(--tervin-line)");
  });

  it("keeps_the_band_and_its_reset_where_no_caller_passed_any_controls", () => {
    // One arrangement rather than two. The band holds Reset view whatever else is in it, so
    // a graph with no dock around it is the same panel with one control in it — and a
    // conditional band would move that control the moment a caller stopped passing a switch.
    const { container } = graph();
    expect(container.querySelector(".glow-graph-controls .glow-graph-reset")).toBeTruthy();
  });

  it("sets_the_live_pill_in_the_register_the_terminal_artboard_uses", () => {
    // `Tervin.dc.html:311` draws this pill in the chrome's mono, uppercase and tracked,
    // which is the register every status on that artboard is in. The component's default is
    // the component sheet's and the Board card's, so this panel asks.
    const { container } = graph({ live: true, activity: true });
    expect(container.querySelector(".glow-pill.is-running.is-machine")).toBeTruthy();
  });

  it("colours_a_node_by_its_role_through_a_class_rather_than_a_fill", () => {
    // A component under `design/glow/` may not write a colour, and a role token whose
    // suffix came from a function call would be an interpolated custom property that
    // `design/tokens.test.ts` cannot expand and therefore refuses. So the role arrives as
    // `.glow-role-*`, which sets `color`, and the circle's tint is a `color-mix` of
    // `currentColor`.
    const { container } = graph();
    expect(
      [...container.querySelectorAll(".glow-graph-node")].map((el) => el.getAttribute("class")),
    ).toEqual([
      "glow-graph-node glow-role-coder is-running",
      "glow-graph-node glow-role-reviewer is-waiting",
      "glow-graph-node glow-role-tester",
    ]);
    expect(rule(".glow-graph-node-body")).toContain(
      "fill: color-mix(in srgb, currentColor 15%, transparent)",
    );
  });

  it("falls_back_to_the_custom_role_colour_for_a_role_nobody_named", () => {
    // A Custom role's label is whatever somebody typed, and `--tervin-role-<that>` would be
    // a property nothing defines, which CSS drops silently: the node would draw with no
    // tint and nothing would say why.
    const { container } = graph({
      nodes: [{ ...NODES[0]!, role: "Release manager", cluster: undefined }],
      edges: [],
      clusters: [],
    });
    expect(container.querySelector(".glow-graph-node")!.getAttribute("class")).toContain(
      "glow-role-custom",
    );
  });

  it("rings_an_active_node_flat_and_blooms_it_with_a_filter_rather_than_a_shadow", () => {
    // Two departures from the two authorities, and both are here rather than only in a
    // report. The design *prompt* asks for a 2px gradient ring; `stroke` takes a paint, and
    // a CSS gradient is not one, so a gradient ring needs an SVG `<linearGradient>` def,
    // which has to be unique in the document and is therefore a page-level concern. The
    // design *file* strokes the active state in a single colour, and it is the pixel
    // authority, so the flat stroke is what ships.
    //
    // The bloom the design file draws is kept and is a `drop-shadow` rather than a
    // `box-shadow`: a shadow follows the element's box, so a `box-shadow` on a circle is a
    // glowing square. That rules the three glow tokens out on their own terms, since each is
    // a complete `box-shadow` value and `drop-shadow()` takes a length and a colour, so the
    // colour is a `color-mix` of a token instead. 10px at 67% is the design's own alpha byte.
    for (const [state, token] of [
      ["is-running", "var(--tervin-role-coder)"],
      ["is-waiting", "var(--tervin-amber)"],
    ] as const) {
      const body = rule(`.glow-graph-node.${state} .glow-graph-node-body`);
      expect(body, state).toContain(`stroke: ${token}`);
      expect(body, state).toContain("stroke-width: 2");
      expect(body, state).toContain(
        `filter: drop-shadow(0 0 10px color-mix(in srgb, ${token} 67%, transparent))`,
      );
      // Not the gradient, and not a glow token: neither can be read into either property.
      expect(body, state).not.toContain("--tervin-gradient");
      expect(body, state).not.toContain("--tervin-glow-");
    }
  });

  it("springs_a_node_in_over_the_node_rung_with_a_curve_that_overshoots_once", () => {
    // The design asks for a spring with damping 0.7 and CSS has no spring: a cubic-bezier is
    // a fixed curve and cannot express one. The control point above 1 makes the node
    // overshoot its size once and settle, which is the closest honest thing, and
    // `docs/COMPONENTS.md` says so beside the number.
    const node = rule(".glow-graph-node");
    expect(node).toContain("animation: glow-node-in var(--motion-node)");
    expect(node).toContain("cubic-bezier(0.34, 1.56, 0.64, 1)");
  });

  it("records_the_threshold_the_canvas_path_is_measured_against_in_phase_five", () => {
    // Written down rather than switched on. Nobody has run this at 200 nodes, so a renderer
    // that changed at the number would be a claim about performance nobody has measured;
    // what phase 5 needs is the figure the design chose to measure against.
    expect(SVG_NODE_CEILING).toBe(200);
  });
});
