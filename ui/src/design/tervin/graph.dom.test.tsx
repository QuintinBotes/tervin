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
import { Profiler } from "react";
import { Graph, SVG_NODE_CEILING } from "./Graph";
import { ROLE_ICONS } from "./roles";
import type { GraphClusterInput, GraphEdgeInput, GraphNodeInput } from "./graph-layout";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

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
      onNodeClick={() => {}}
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
    // keyed on it, and `data-[live]:` is the one variant `design/motion.test.ts` lets a loop
    // be read from. A class keyed on `.is-live` would be a loop that scan refuses.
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

  it("each_edge_kind_has_its_own_dash_and_its_word_is_the_paths_title", () => {
    // Spec 010 T027, T067: the theme has no cyan, amber or violet, so a kind is told apart by
    // its dash, and its word is the line's title rather than a pill on it (D:1233).
    const kinds = ["calls", "gate", "blocked", "spawn", "handoff", "join"] as const;
    const nodes: GraphNodeInput[] = ["a", ...kinds].map((id) => ({ id, tag: id, caption: id, state: "idle" }));
    const edges: GraphEdgeInput[] = kinds.map((kind) => ({ from: "a", to: kind, label: `the ${kind} word`, kind }));
    const { container } = graph({ nodes, edges, clusters: [] });
    expect(container.querySelectorAll('[data-slot="graph-edge-label"]')).toHaveLength(0);
    const paths = [...container.querySelectorAll('[data-slot="graph-edge"]')];
    const dashes = paths.map((path) => {
      expect(path.getAttribute("class")).toContain("stroke-muted-foreground");
      expect(path.getAttribute("data-kind")).toBe(path.querySelector("title")!.textContent!.split(" ")[1]);
      // The dash at rest: the one class that is not under the live selector.
      return path.getAttribute("class")!.split(" ").find((name) => name.startsWith("[stroke-dasharray:"));
    });
    expect(paths.map((path) => path.querySelector("title")!.textContent).sort()).toEqual(
      kinds.map((kind) => `the ${kind} word`).sort(),
    );
    expect(dashes.every(Boolean)).toBe(true);
    expect(new Set(dashes).size).toBe(kinds.length);
  });

  it("the_dash_travels_only_on_a_live_edge_under_a_live_playhead", () => {
    // `live` is false under a scrubbed playhead (`fleet.ts`), so the attribute is the whole
    // condition here, and the loop is keyed on it alone.
    const { container } = graph();
    const [live, still] = [...container.querySelectorAll('[data-slot="graph-edge"]')];
    expect(live!.hasAttribute("data-live")).toBe(true);
    expect(still!.hasAttribute("data-live")).toBe(false);
    for (const path of [live!, still!]) {
      const loops = path.getAttribute("class")!.split(" ").filter((name) => name.includes("animate-"));
      expect(loops.every((name) => name.startsWith("data-[live]:"))).toBe(true);
    }
  });

  it("a_flagged_node_is_ringed_by_its_flag_and_only_a_deadline_is_destructive", () => {
    const nodes: GraphNodeInput[] = [
      { id: "a", tag: "CC", caption: "a", state: "running", flag: "stalled", alert: "a stalled" },
      { id: "b", tag: "Q", caption: "b", state: "waiting", kind: "you", flag: "deadline", alert: "b expires" },
      { id: "c", tag: "CC", caption: "c", state: "idle" },
    ];
    const { container } = graph({ nodes, edges: [], clusters: [] });
    const ring = (id: number) =>
      container.querySelectorAll('[data-slot="graph-node"]')[id]!.querySelector('[data-slot="graph-node-flag"]');
    expect(ring(0)!.getAttribute("class")).toContain("stroke-foreground");
    expect(ring(1)!.getAttribute("class")).toContain("stroke-destructive");
    expect(ring(2)).toBeNull();
    // A flagged node does not glow: the flag says something is wrong, and a bloom would say not.
    expect(container.querySelector('[data-slot="graph-node"] [data-live]')).toBeNull();
  });

  it("a_dimmed_node_is_faint_by_an_opacity_on_its_group", () => {
    const nodes: GraphNodeInput[] = [
      { id: "a", tag: "CC", caption: "a", state: "idle", dim: true },
      { id: "b", tag: "CC", caption: "b", state: "idle" },
    ];
    const edges = [{ from: "b", to: "a", label: "calls" }];
    const { container } = graph({ nodes, edges, clusters: [] });
    // A dimmed body no longer hides the line behind it, so the line is as faint.
    expect(container.querySelector('[data-slot="graph-edge"]')!.getAttribute("class")).toContain("opacity-15");
    const [dim, kept] = [...container.querySelectorAll('[data-slot="graph-node"]')];
    expect(dim!.getAttribute("class")).toContain("opacity-25");
    expect(kept!.getAttribute("class")).not.toContain("opacity-25");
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

  it("a_trace_columns_words_are_cut_to_the_column_and_the_node_keeps_the_whole_name", () => {
    const caption = "Migrate orders.status to enum";
    const { container } = render(
      <Graph
        view="trace"
        nodes={[
          { id: "t1", tag: "CC", caption, state: "done", thread: "t1", kind: "agent" },
          { id: "t1:a", tag: "src/checkout/retry.ts", caption: "succeeded, 0.0s", state: "done", thread: "t1", kind: "tool", at: 1 },
        ]}
        edges={[]}
        clusters={[]}
        onNodeClick={() => {}}
      />,
    );
    const drawn = (slot: string) =>
      [...container.querySelectorAll(`[data-slot="${slot}"]`)].map((el) => el.textContent);
    expect(drawn("graph-caption")).toEqual(["Migrate orders.s…", "succeeded, 0.0s"]);
    expect(drawn("graph-node-tag")).toEqual(["CC", "retry.ts"]);
    expect(container.querySelector('[data-slot="graph-node"]')!.getAttribute("aria-label")).toBe(caption);
  });

  it("the_canvas_counts_threads_and_handoffs_and_not_tool_calls", () => {
    // Trace draws a node per tool call and a `calls` edge to it (spec 010 T024). Neither is a
    // Thread or a handoff, and the canvas's name says how many of those there are.
    const { container } = render(
      <Graph
        view="trace"
        nodes={[
          { id: "t1", tag: "CC", caption: "Implement auth", state: "running", thread: "t1", kind: "agent" },
          { id: "t1:tool:a", tag: "cargo", caption: "still open", state: "running", thread: "t1", kind: "tool", at: 1 },
          // A subagent is an agent and not a Thread (spec 010 T026).
          { id: "t1:subagent:a", tag: "EXP", caption: "Explore", state: "running", thread: "t1", kind: "agent", at: 2 },
        ]}
        edges={[
          { from: "t1", to: "t1:tool:a", label: "ran", kind: "calls" },
          { from: "t1:tool:a", to: "t1:subagent:a", label: "started", kind: "spawn" },
        ]}
        clusters={[]}
        onNodeClick={() => {}}
      />,
    );
    expect(container.querySelector('[data-slot="graph-canvas"]')!.getAttribute("aria-label")).toBe(
      "1 Threads, 0 recorded handoffs",
    );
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

  // The Live pill, Reset view and the band of controls left this component for the Agents
  // view's head in spec 010 T018, and their claims with them: the pill's two
  // (`draws_the_live_pill_only_while_the_panel_is_subscribed`,
  // `pulses_the_live_pill_on_the_fleet_rather_than_on_the_subscription`) are
  // `the_live_dot_is_drawn_only_while_a_thread_is_in_flight_and_the_playhead_is_live`, and
  // Reset's and the band's three are `the_agents_view_has_no_orchestration_heading_no_auto_`
  // `follow_no_control_band_and_no_close`, both in `surfaces/graph/agentgraph.dom.test.tsx`.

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

  it("a_tool_is_a_rectangle_a_gate_a_diamond_and_an_agent_a_circle", () => {
    // Spec 010 T030. The shape says what a node is before its tag is read, so a reader scanning
    // a column tells a tool call from the agent that made it without reading either.
    const { container } = render(
      <Graph
        view="trace"
        nodes={[
          { id: "a", tag: "CC", caption: "agent", state: "idle", thread: "a", kind: "agent" },
          { id: "a:tool", tag: "cargo", caption: "tool", state: "done", thread: "a", kind: "tool", at: 1 },
          { id: "a:gate", tag: "gate", caption: "gate", state: "done", thread: "a", kind: "gate", at: 2 },
          { id: "a:you", tag: "Q", caption: "you", state: "waiting", thread: "a", kind: "you", at: 3 },
          { id: "a:join", tag: "J", caption: "join", state: "idle", thread: "a", kind: "join", at: 4 },
        ]}
        edges={[]}
        clusters={[]}
        onNodeClick={() => {}}
      />,
    );
    const body = (id: string) =>
      [...container.querySelectorAll('[data-slot="graph-node"]')]
        .find((el) => el.getAttribute("aria-label") === id)!
        .querySelector('[data-slot="graph-node-body"]')!;
    const corners = (el: Element) => (el.getAttribute("points") ?? "").trim().split(/\s+/).length;
    expect(body("agent").tagName).toBe("circle");
    expect(body("you").tagName).toBe("circle");
    expect(body("tool").tagName).toBe("rect");
    expect([body("gate").tagName, corners(body("gate"))]).toEqual(["polygon", 4]);
    expect([body("join").tagName, corners(body("join"))]).toEqual(["polygon", 6]);
  });

  it("a_node_with_a_role_carries_its_glyph_and_its_name", () => {
    // The theme has no role hues, so the glyph and the word are the whole of how a role is
    // told apart: both are drawn, and a role whose stored glyph is gone keeps its word.
    const { container } = graph({
      nodes: [
        { ...NODES[0]!, glyph: "coder" },
        { ...NODES[1]!, glyph: undefined },
      ],
      edges: [],
    });
    const [coder, reviewer] = [...container.querySelectorAll('[data-slot="graph-node"]')];
    const glyph = coder!.querySelector('[data-slot="graph-node-glyph"]')!;
    expect(glyph.getAttribute("data-role")).toBe("coder");
    expect(glyph.querySelector("path")!.getAttribute("d")).toBe(ROLE_ICONS.coder);
    // A picture of the word beside it, so it is hidden from a reader who already has the word.
    expect(glyph.getAttribute("aria-hidden")).toBe("true");
    expect(coder!.querySelector('[data-slot="graph-node-label"]')!.textContent).toBe("Coder");
    expect(reviewer!.querySelector('[data-slot="graph-node-glyph"]')).toBeNull();
    expect(reviewer!.querySelector('[data-slot="graph-node-label"]')!.textContent).toBe("Reviewer");
  });

  it("a_live_unflagged_node_blooms_under_data_live_and_an_idle_one_carries_nothing", () => {
    // A bloom says "running and nothing is wrong". A running node Tervin has flagged is told by
    // its flag, and a glow on it would say the opposite of the flag beside it.
    const { container } = graph({
      nodes: [
        { id: "live", tag: "CC", caption: "live", state: "running" },
        { id: "flagged", tag: "CC", caption: "flagged", state: "running", flag: "stalled" },
        { id: "idle", tag: "CC", caption: "idle", state: "idle" },
        { id: "tool", tag: "cargo", caption: "tool", state: "running", kind: "tool" },
      ],
      edges: [],
      clusters: [],
    });
    const live = (caption: string) =>
      [...container.querySelectorAll('[data-slot="graph-node"]')]
        .find((el) => el.getAttribute("aria-label") === caption)!
        .querySelector('[data-slot="graph-node-body"]')!;
    expect(["live", "flagged", "idle", "tool"].map((c) => live(c).hasAttribute("data-live"))).toEqual([
      true,
      false,
      false,
      true,
    ]);
    // Idle carries no live ink at all, not merely no attribute.
    expect(live("idle").getAttribute("class")).not.toMatch(/stroke-primary|live-filter/);
  });

  it("in_the_light_theme_a_live_node_is_told_by_its_ring_and_word_alone", () => {
    // The light theme's `--live-filter` is `none`, so the bloom is not there to read: the ring
    // and the word under the node are what say it is running, in every shape.
    // jsdom's `import.meta.url` is not a file URL, so the sheet is found from where vitest ran.
    const theme = ["ui/src/design/theme.css", "src/design/theme.css"]
      .map((candidate) => resolve(process.cwd(), candidate))
      .filter((path) => existsSync(path))
      .map((path) => readFileSync(path, "utf8"))[0]!;
    const light = /:root\s*\{([^}]*)\}/.exec(theme)![1]!;
    expect(light).toMatch(/--live-filter:\s*none;/);
    const { container } = graph({
      nodes: [
        { id: "agent", tag: "CC", caption: "agent", state: "running" },
        { id: "tool", tag: "cargo", caption: "tool", state: "running", kind: "tool" },
      ],
      edges: [],
      clusters: [],
    });
    for (const node of container.querySelectorAll('[data-slot="graph-node"]')) {
      const body = node.querySelector('[data-slot="graph-node-body"]')!;
      expect(body.getAttribute("class")).toContain("stroke-primary [stroke-width:2]");
      expect(node.querySelector('[data-slot="graph-node-state"]')!.textContent).toBe("Running");
    }
  });

  it("a_thread_with_no_task_stands_in_its_own_column_with_no_box", () => {
    // Spec 010 T032. One Thread under a Task and one started from the composer: one box, and
    // nothing of the second Thread's column inside it.
    const { container } = render(
      <Graph
        view="trace"
        nodes={[
          { id: "a", tag: "CC", caption: "under T-14", state: "idle", thread: "a", cluster: "task" },
          { id: "a:tool", tag: "cargo", caption: "under T-14", state: "done", thread: "a", kind: "tool", cluster: "task", at: 1 },
          { id: "b", tag: "CC", caption: "composer", state: "idle", thread: "b" },
          { id: "b:tool", tag: "pnpm", caption: "composer", state: "done", thread: "b", kind: "tool", at: 1 },
        ]}
        edges={[]}
        clusters={[{ id: "task", label: "T-14" }]}
        onNodeClick={() => {}}
      />,
    );
    const boxes = [...container.querySelectorAll('[data-slot="graph-cluster"]')];
    expect(boxes).toHaveLength(1);
    const left = Number(boxes[0]!.getAttribute("x"));
    const right = left + Number(boxes[0]!.getAttribute("width"));
    const x = (caption: string) =>
      [...container.querySelectorAll('[data-slot="graph-node"]')]
        .filter((el) => el.querySelector('[data-slot="graph-caption"]')!.textContent === caption)
        .map((el) => el.querySelector('[data-slot="graph-node-tag"]')!)
        .map((tag) => Number(tag.getAttribute("x")));
    // The tool rectangle is the widest body drawn, so the box is measured against its edges.
    for (const at of x("under T-14")) expect(at - 39 >= left && at + 39 <= right).toBe(true);
    expect(x("under T-14")).toHaveLength(2);
    for (const at of x("composer")) expect(at - 39 > right).toBe(true);
    expect(container.querySelector('[data-slot="graph-cluster-label"]')!.textContent).toBe("T-14");
  });

  it("the_meter_is_drawn_only_under_a_selected_or_flagged_node", () => {
    // Spec 010 T040 (D:1231): the tokens line is detail, drawn for the node being read.
    const meter = "3,902 tok last turn, 12s ago";
    const { container } = graph({
      nodes: [
        { id: "a", tag: "CC", caption: "selected", state: "running", meter, selected: true },
        { id: "b", tag: "CC", caption: "flagged", state: "running", meter, flag: "stalled" },
        { id: "c", tag: "CC", caption: "neither", state: "running", meter },
      ],
      edges: [],
      clusters: [],
    });
    expect(
      [...container.querySelectorAll('[data-slot="graph-node"]')].map(
        (el) => el.querySelector('[data-slot="graph-node-meter"]')?.textContent ?? null,
      ),
    ).toEqual([meter, meter, null]);
  });

  it("records_the_threshold_the_canvas_path_is_measured_against_in_phase_five", () => {
    // Written down rather than switched on. Nobody has run this at 200 nodes, so a renderer
    // that changed at the number would be a claim about performance nobody has measured;
    // what phase 5 needs is the figure the design chose to measure against.
    expect(SVG_NODE_CEILING).toBe(200);
  });
});

/**
 * Pan, wheel zoom and the fit (spec 010 T021). jsdom lays nothing out, so the panel's size is
 * handed to it here and every claim is on the arithmetic and the `transform` written.
 */
describe("pan and zoom", () => {
  function room(width: number, height: number) {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(height);
  }
  function placed(container: HTMLElement): { x: number; y: number; k: number } {
    const written = container.querySelector('[data-slot="graph-world"]')!.getAttribute("transform")!;
    const [, x, y, k] = /translate\(([-\d.]+) ([-\d.]+)\) scale\(([-\d.]+)\)/.exec(written)!;
    return { x: Number(x), y: Number(y), k: Number(k) };
  }
  const canvas = (container: HTMLElement) => container.querySelector<SVGSVGElement>('[data-slot="graph-canvas"]')!;

  it("a_drag_writes_a_transform_on_the_canvas_and_renders_nothing", () => {
    room(1200, 800);
    let renders = 0;
    const { container } = render(
      <Profiler id="graph" onRender={() => void renders++}>
        <Graph view="threads" nodes={NODES} edges={EDGES} clusters={CLUSTERS} onNodeClick={() => {}} />
      </Profiler>,
    );
    const start = placed(container);
    const settled = renders;

    fireEvent.pointerDown(canvas(container), { clientX: 100, clientY: 100, pointerId: 1, button: 0 });
    for (let step = 1; step <= 20; step++) {
      fireEvent.pointerMove(window, { clientX: 100 + step * 5, clientY: 100 + step * 2, pointerId: 1 });
    }
    // Twenty moves, the picture followed every one, and React drew none of them.
    expect(renders).toBe(settled);
    expect(placed(container)).toEqual({ x: start.x + 100, y: start.y + 40, k: start.k });

    // The gesture's end is written once, so the next render keeps what the hand left.
    fireEvent.pointerUp(window, { clientX: 200, clientY: 140, pointerId: 1 });
    expect(renders).toBe(settled + 1);
    expect(placed(container)).toEqual({ x: start.x + 100, y: start.y + 40, k: start.k });
  });

  it("the_wheel_zooms_between_35_and_300_percent_and_stops_there", () => {
    room(1200, 800);
    const { container } = graph();
    const fit = placed(container).k;
    for (let i = 0; i < 60; i++) fireEvent.wheel(canvas(container), { deltaY: -100 });
    expect(placed(container).k).toBeCloseTo(fit * 3);
    for (let i = 0; i < 120; i++) fireEvent.wheel(canvas(container), { deltaY: 100 });
    expect(placed(container).k).toBeCloseTo(fit * 0.35);
  });

  it("reset_returns_to_the_fit_and_leaves_the_view_the_playhead_and_live_alone", () => {
    room(1200, 800);
    const props = { view: "threads" as const, nodes: NODES, edges: EDGES, clusters: CLUSTERS, onNodeClick: () => {} };
    const { container, rerender } = render(<Graph {...props} resetKey={0} />);
    const fit = placed(container);
    fireEvent.wheel(canvas(container), { deltaY: -100 });
    fireEvent.pointerDown(canvas(container), { clientX: 10, clientY: 10, pointerId: 1, button: 0 });
    fireEvent.pointerMove(window, { clientX: 60, clientY: 30, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 60, clientY: 30, pointerId: 1 });
    expect(placed(container)).not.toEqual(fit);

    // Reset is a new key from the view, which owns the view, the playhead and Live; the
    // graph is handed nothing else, so nothing else can move.
    rerender(<Graph {...props} resetKey={1} />);
    expect(placed(container)).toEqual(fit);
  });

  it("the_cursor_says_grab_and_grabbing", () => {
    room(1200, 800);
    const { container } = graph();
    expect(canvas(container).getAttribute("class")).toContain("cursor-grab");
    expect(canvas(container).hasAttribute("data-dragging")).toBe(false);
    fireEvent.pointerDown(canvas(container), { clientX: 10, clientY: 10, pointerId: 1, button: 0 });
    expect(canvas(container).hasAttribute("data-dragging")).toBe(true);
    expect(canvas(container).getAttribute("class")).toContain("data-[dragging]:cursor-grabbing");
    fireEvent.pointerUp(window, { clientX: 10, clientY: 10, pointerId: 1 });
    expect(canvas(container).hasAttribute("data-dragging")).toBe(false);
  });
});

describe("the code view (spec 053 T006)", () => {
  const CRATES: GraphNodeInput[] = [
    { id: "core", tag: "crate", role: "tervin-core", name: "tervin-core", caption: "", state: "idle" },
    {
      id: "rules",
      tag: "crate",
      role: "rules-engine",
      name: "rules-engine",
      caption: "",
      state: "idle",
      overlay: { count: 3, word: "Threads" },
    },
  ];
  const DEPS: GraphEdgeInput[] = [{ from: "rules", to: "core", label: "path dependency" }];
  const code = (props: Partial<Parameters<typeof Graph>[0]> = {}) =>
    graph({ view: "code", nodes: CRATES, edges: DEPS, clusters: [], ...props });
  const canvas = (container: HTMLElement) => container.querySelector('[data-slot="graph-canvas"]')!;
  const node = (container: HTMLElement, name: string) =>
    [...container.querySelectorAll('[data-slot="graph-node"]')].find((el) =>
      el.getAttribute("aria-label")?.startsWith(name),
    )!;

  it("an_overlay_is_a_count_and_a_word_beside_the_node_and_in_its_name", () => {
    const { container } = code();
    const rules = node(container, "rules-engine");
    // Words beside the node, and the same words in what a screen reader hears for it.
    expect(rules.querySelector('[data-slot="graph-node-overlay"]')!.textContent).toBe("3 Threads");
    expect(rules.getAttribute("aria-label")).toBe("rules-engine, 3 Threads");
    // A node nobody touched carries neither.
    const core = node(container, "tervin-core");
    expect(core.querySelector('[data-slot="graph-node-overlay"]')).toBeNull();
    expect(core.getAttribute("aria-label")).toBe("tervin-core");
  });

  it("a_package_is_never_drawn_running_or_waiting", () => {
    // Even handed a state, a package is in none: a running Thread touching it does not make it run.
    const { container } = code({
      nodes: [
        { ...CRATES[0]!, state: "running" },
        { ...CRATES[1]!, state: "waiting" },
      ],
    });
    expect(container.querySelectorAll('[data-slot="graph-node-state"]')).toHaveLength(0);
    expect(container.querySelectorAll("[data-live]")).toHaveLength(0);
    for (const el of container.querySelectorAll('[data-slot="graph-node"]')) {
      expect(el.getAttribute("data-state")).toBe("idle");
    }
  });

  it("in_the_code_view_an_edges_word_is_its_paths_title", () => {
    const { container } = code();
    // A title on the line, not text on it: a map with dozens of edges would be a wall of words.
    expect(container.querySelectorAll('[data-slot="graph-edge-label"]')).toHaveLength(0);
    const edge = container.querySelector('[data-slot="graph-edge"]')!;
    expect(edge.querySelector("title")!.textContent).toBe("path dependency");
    // The agents' views do the same since spec 010 T027: no word sits on a line anywhere.
    cleanup();
    expect(graph().container.querySelectorAll('[data-slot="graph-edge-label"]')).toHaveLength(0);
  });

  it("the_canvas_names_packages_and_dependencies_in_the_code_view", () => {
    const { container } = code();
    expect(canvas(container).getAttribute("aria-label")).toBe("2 packages, 1 dependency");
    cleanup();
    // An empty map says so in its own words, not the agents'.
    const empty = code({ nodes: [], edges: [] });
    expect(empty.container.textContent).toBe("No packages on this map");
  });
});
