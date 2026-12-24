/**
 * The graph layout: that it is the same picture twice, and that it invents nothing.
 *
 * `dagre` is the one dependency this phase adds, so what is worth testing is not that
 * Sugiyama's algorithm works but the two things this wrapper is responsible for.
 *
 * **Determinism.** A graph that re-arranged itself between two renders of the same fleet
 * would be unreadable: a person tracks a Thread by where it is. dagre's ordering pass walks
 * adjacency lists built in insertion order, so a caller that returned its Threads in a
 * different order would otherwise get a different picture of the same fleet. Both tests
 * below are that property: the same input twice, and the same input shuffled.
 *
 * **Nothing invented.** An edge naming a node that is not here would make dagre conjure a
 * node with no size, no tag and no state, which the component would then draw as a Thread
 * that does not exist. That is the honesty rule inside a layout function, and it is the
 * shape of defect nobody would ever see in a screenshot: an extra circle in a picture of
 * five agents looks exactly like six agents.
 */

import { describe, expect, it } from "vitest";
import {
  fitTransform,
  layoutGraph,
  layoutTrace,
  TOOL_HEIGHT,
  type GraphClusterInput,
  type GraphEdgeInput,
  type GraphNodeInput,
} from "./graph-layout";

const NODES: GraphNodeInput[] = [
  { id: "t1", tag: "CC", role: "Coder", caption: "Implement auth", state: "running", cluster: "s1" },
  { id: "t2", tag: "ACP", role: "Reviewer", caption: "Review auth", state: "waiting", cluster: "s1" },
  { id: "t3", tag: "CDX", role: "Tester", caption: "Auth tests", state: "idle", cluster: "s1" },
  { id: "t4", tag: "LM", role: "Planner", caption: "Plan billing", state: "done", cluster: "s2" },
];

const EDGES: GraphEdgeInput[] = [
  { from: "t1", to: "t2", label: "handoff", live: true },
  { from: "t2", to: "t3", label: "handoff" },
];

const CLUSTERS: GraphClusterInput[] = [
  { id: "s1", label: "Authentication" },
  { id: "s2", label: "Billing" },
];

const THREADS = { view: "threads" as const, nodes: NODES, edges: EDGES, clusters: CLUSTERS };

/** The Roles view: one node per role, with the task count as the caption. */
const ROLES = {
  view: "roles" as const,
  nodes: [
    { id: "coder", tag: "CC", role: "Coder", caption: "2 tasks", state: "running" as const },
    { id: "reviewer", tag: "ACP", role: "Reviewer", caption: "1 task", state: "waiting" as const },
    { id: "tester", tag: "CDX", role: "Tester", caption: "3 tasks", state: "idle" as const },
  ],
  edges: [
    { from: "coder", to: "reviewer", label: "handoff", live: true },
    { from: "reviewer", to: "tester", label: "handoff" },
  ],
  clusters: [],
};

describe("the orchestration graph's layout", () => {
  it("produces_the_same_layout_twice_for_the_same_graph", () => {
    // The only statement of determinism a change inside dagre cannot quietly break: run it
    // and compare, rather than asserting coordinates somebody wrote down once.
    expect(layoutGraph(THREADS)).toEqual(layoutGraph(THREADS));
  });

  it("produces_the_same_layout_when_the_caller_returns_its_threads_in_another_order", () => {
    // The half that matters in practice. Nothing guarantees the order a store hands back a
    // map's values, and a fleet that re-arranged on every poll would be a picture nobody
    // could navigate. The sort before insertion is what makes the output a property of the
    // graph rather than of how it arrived.
    const shuffled = {
      ...THREADS,
      nodes: [NODES[2]!, NODES[0]!, NODES[3]!, NODES[1]!],
      edges: [EDGES[1]!, EDGES[0]!],
      clusters: [CLUSTERS[1]!, CLUSTERS[0]!],
    };
    expect(layoutGraph(shuffled)).toEqual(layoutGraph(THREADS));
  });

  it("lays_out_the_threads_view_with_a_box_around_every_declared_cluster", () => {
    const laid = layoutGraph(THREADS);
    expect(laid.nodes.map((node) => node.id).sort()).toEqual(["t1", "t2", "t3", "t4"]);
    expect(laid.clusters.map((cluster) => cluster.label)).toEqual(["Authentication", "Billing"]);
    // A compound node's box is a *result* of the layout rather than a rectangle drawn round
    // it afterwards, which is the difference between a group an unrelated node cannot land
    // inside and one it can.
    for (const cluster of laid.clusters) {
      expect(cluster.width).toBeGreaterThan(0);
      expect(cluster.height).toBeGreaterThan(0);
    }
    const authentication = laid.clusters.find((c) => c.id === "s1")!;
    for (const id of ["t1", "t2", "t3"]) {
      const node = laid.nodes.find((n) => n.id === id)!;
      expect(node.x, id).toBeGreaterThanOrEqual(authentication.x);
      expect(node.x, id).toBeLessThanOrEqual(authentication.x + authentication.width);
    }
  });

  it("lays_out_the_roles_view_with_no_clusters_at_all", () => {
    const laid = layoutGraph(ROLES);
    expect(laid.clusters).toEqual([]);
    expect(laid.nodes.map((node) => node.caption)).toEqual(["2 tasks", "1 task", "3 tasks"]);
    expect(laid.edges).toHaveLength(2);
  });

  it("drops_the_clusters_in_the_roles_view_even_where_the_caller_still_passes_them", () => {
    // The assertion above passes over a caller that already cleared its clusters, which is
    // to say it would pass with `view` read by nothing at all. This is the difference the
    // flag actually makes: the same Threads-view input, switched, and a role is no longer
    // boxed under a Spec it does not belong to. A cluster is a Spec and a role is not under
    // one, which is section 8's own split.
    const asRoles = layoutGraph({ ...THREADS, view: "roles" });
    expect(layoutGraph(THREADS).clusters).toHaveLength(2);
    expect(asRoles.clusters).toEqual([]);
    // And the nodes are all still there, so "no clusters" is not being achieved by dropping
    // what was in them.
    expect(asRoles.nodes.map((node) => node.id).sort()).toEqual(["t1", "t2", "t3", "t4"]);
  });

  it("draws_an_active_node_larger_than_an_idle_one_and_a_done_one_at_rest", () => {
    // 56 idle and 60 while active, which is section 8's own pair, as radii here. `done` is
    // deliberately the idle size: a Thread that has finished is not doing anything, and a
    // graph where every completed node stayed large would grow louder as work finished.
    const laid = layoutGraph(THREADS);
    const r = (id: string) => laid.nodes.find((node) => node.id === id)!.r;
    expect(r("t1")).toBe(30);
    expect(r("t2")).toBe(30);
    expect(r("t3")).toBe(28);
    expect(r("t4")).toBe(28);
  });

  it("routes_every_edge_it_was_given_and_keeps_its_label", () => {
    const laid = layoutGraph(THREADS);
    expect(laid.edges.map((edge) => `${edge.from}->${edge.to}`)).toEqual(["t1->t2", "t2->t3"]);
    expect(laid.edges[0]!.live).toBe(true);
    expect(laid.edges[1]!.live).toBeUndefined();
    for (const edge of laid.edges) {
      expect(edge.d).toMatch(/^M[\d.]+ [\d.]+( L[\d.]+ [\d.]+)+$/);
    }
  });

  it("draws_no_edge_and_no_node_for_a_handoff_naming_something_that_is_not_here", () => {
    // The honesty rule inside a layout function. `setEdge` against an unknown id conjures a
    // node with no size, no tag and no state, and the component would draw it as a Thread
    // that does not exist: an extra circle in a picture of five agents looks exactly like
    // six agents, and nothing else in the product would contradict it.
    const laid = layoutGraph({
      ...THREADS,
      edges: [...EDGES, { from: "t1", to: "ghost", label: "handoff" }],
    });
    expect(laid.nodes.map((node) => node.id).sort()).toEqual(["t1", "t2", "t3", "t4"]);
    expect(laid.edges.map((edge) => edge.to)).toEqual(["t2", "t3"]);
  });

  it("draws_no_box_for_a_cluster_nothing_was_put_in", () => {
    // dagre gives an empty compound node no box, so a spec with no Threads under it would
    // otherwise be a rectangle at NaN laid over the whole picture.
    const laid = layoutGraph({
      view: "threads",
      nodes: [NODES[0]!],
      edges: [],
      clusters: [...CLUSTERS, { id: "s3", label: "Empty" }],
    });
    expect(laid.clusters.map((cluster) => cluster.id)).toEqual(["s1"]);
  });

  it("puts_a_node_in_a_cluster_only_where_the_caller_declared_that_cluster", () => {
    // `setParent` against an unknown id creates an empty compound node and puts the Thread
    // in a box with no label on it, which is a grouping the reader has no name for.
    const laid = layoutGraph({
      view: "threads",
      nodes: [{ ...NODES[0]!, cluster: "nowhere" }],
      edges: [],
      clusters: [],
    });
    expect(laid.clusters).toEqual([]);
    expect(laid.nodes).toHaveLength(1);
  });

  it("reports_a_box_big_enough_to_hold_what_it_laid_out", () => {
    // "Reset view" fits to this, so a width of zero would be a control that zooms the graph
    // out of existence.
    const laid = layoutGraph(THREADS);
    expect(laid.width).toBeGreaterThan(0);
    expect(laid.height).toBeGreaterThan(0);
    for (const node of laid.nodes) {
      expect(node.x).toBeGreaterThan(0);
      expect(node.x).toBeLessThan(laid.width);
    }
  });

  it("lays_out_an_empty_graph_without_throwing", () => {
    const laid = layoutGraph({ view: "threads", nodes: [], edges: [], clusters: [] });
    expect(laid.nodes).toEqual([]);
    expect(laid.edges).toEqual([]);
  });
});

/**
 * The Trace view (spec 010 T013), and the fit every view shares.
 *
 * Trace is not a layered graph: it is one column per Thread with that Thread's events down
 * it in the order they happened, so its layout is arithmetic on the design's own grid
 * rather than `dagre`'s. Threads and Roles are still `dagre`'s.
 */
describe("the trace lanes", () => {
  /** An agent and two of its tool calls in one lane, and a second agent in another. */
  const TRACE = {
    view: "trace" as const,
    nodes: [
      { id: "t2", thread: "t2", kind: "agent" as const, tag: "CDX", caption: "second", state: "idle" as const, at: 0 },
      { id: "t1:b", thread: "t1", kind: "tool" as const, tag: "git", caption: "git", state: "done" as const, at: 2 },
      { id: "t1", thread: "t1", kind: "agent" as const, tag: "CC", caption: "first", state: "running" as const, at: 0 },
      { id: "t1:a", thread: "t1", kind: "tool" as const, tag: "cargo", caption: "cargo", state: "done" as const, at: 1 },
    ],
    edges: [
      { from: "t1", to: "t1:a", label: "ran", kind: "calls" as const },
      { from: "t1", to: "t1:b", label: "ran", kind: "calls" as const },
    ],
    clusters: [],
  };

  it("a_thread_is_a_column_and_its_events_are_rows_down_it", () => {
    const laid = layoutTrace(TRACE);
    const at = (id: string) => laid.nodes.find((node) => node.id === id)!;
    // One column per Thread: everything of t1's shares an x, and t2 stands in the next.
    expect(new Set(["t1", "t1:a", "t1:b"].map((id) => at(id).x)).size).toBe(1);
    expect(at("t2").x).toBeGreaterThan(at("t1").x);
    // Down the column in the order they happened, whatever order they were handed in.
    expect([at("t1").y, at("t1:a").y, at("t1:b").y]).toEqual(
      [at("t1").y, at("t1:a").y, at("t1:b").y].sort((a, b) => a - b),
    );
    expect(at("t1").y).toBeLessThan(at("t1:a").y);
    expect(at("t1:a").y).toBeLessThan(at("t1:b").y);
    // Both edges are the ones it was handed, and the picture's box holds every node.
    expect(laid.edges.map((edge) => edge.to).sort()).toEqual(["t1:a", "t1:b"]);
    for (const node of laid.nodes) {
      expect(node.x + node.r).toBeLessThanOrEqual(laid.width);
      expect(node.y + node.r).toBeLessThanOrEqual(laid.height);
    }
  });

  it("a_trace_line_runs_between_two_bodies_and_not_onto_the_word_inside_one", () => {
    const laid = layoutTrace(TRACE);
    const at = (id: string) => laid.nodes.find((node) => node.id === id)!;
    const ys = laid.edges.find((edge) => edge.to === "t1:a")!.d.match(/[\d.]+/g)!.map(Number);
    expect(ys[1]).toBeCloseTo(at("t1").y + at("t1").r, 1);
    expect(ys[3]).toBeCloseTo(at("t1:a").y - TOOL_HEIGHT / 2, 1);
  });

  it("a_role_and_a_state_word_under_a_node_are_clear_of_the_next_node", () => {
    // Graph.tsx draws the caption 18 under the body, and the Role and the state word 16 apart.
    const gap = (over: Partial<GraphNodeInput>, below: Partial<GraphNodeInput> = {}) => {
      const nodes = TRACE.nodes.map((node) => (node.id === "t1" ? { ...node, role: undefined, state: "idle" as const, ...over } : node.id === "t1:a" ? { ...node, ...below } : node));
      const laid = layoutTrace({ ...TRACE, nodes });
      const [agent, next] = ["t1", "t1:a"].map((id) => laid.nodes.find((node) => node.id === id)!);
      const half = next!.kind === "tool" ? TOOL_HEIGHT / 2 : next!.r;
      return next!.y - half - (agent!.y + agent!.r + 18);
    };
    expect(gap({})).toBeGreaterThan(0);
    expect(gap({ role: "Tester" })).toBeGreaterThan(16);
    expect(gap({ role: "Tester", state: "running" })).toBeGreaterThan(32);
    expect(gap({ role: "Tester", state: "running", flag: "stalled", meter: "12" })).toBeGreaterThan(48);
    // What a request waiting on you is drawn as: a circle, which reaches further up than a call.
    expect(gap({ state: "waiting" }, { kind: "you" })).toBeGreaterThan(16);
  });

  it("what_is_written_under_a_thread_is_clear_of_the_thread_below_it", () => {
    const at = (over: Partial<GraphNodeInput>) => {
      const nodes = ["a", "b"].map((id): GraphNodeInput => ({ id, thread: id, tag: "CC", caption: id, state: "idle", at: 0, ...over }));
      const [a, b] = layoutGraph({ view: "threads", nodes, edges: [], clusters: [] }).nodes;
      return b!.y - b!.r - (a!.y + a!.r + 18);
    };
    expect(at({ state: "waiting" })).toBeGreaterThan(16);
    expect(at({ state: "running", role: "Tester", flag: "stalled", meter: "12" })).toBeGreaterThan(48);
  });

  it("directories_with_no_line_between_them_stand_in_rows_and_not_in_one_column", () => {
    const nodes = Array.from({ length: 14 }, (_, i): GraphNodeInput => ({ id: `d${i}`, tag: "dir", caption: `d${i}`, state: "idle" }));
    const laid = layoutGraph({ view: "code", nodes, edges: [], clusters: [] });
    expect(new Set(laid.nodes.map((node) => `${node.x},${node.y}`)).size).toBe(14);
    expect(laid.width).toBeGreaterThan(laid.height * 2);

    // One line between two of them: those two keep dagre's places, above rows of the rest.
    const edges: GraphEdgeInput[] = [{ from: "d0", to: "d1", label: "imports" }];
    const mixed = layoutGraph({ view: "code", nodes, edges, clusters: [] });
    const tied = mixed.nodes.filter((node) => node.id === "d0" || node.id === "d1");
    const rest = mixed.nodes.filter((node) => !tied.includes(node));
    expect(rest).toHaveLength(12);
    expect(mixed.edges).toHaveLength(1);
    expect(Math.min(...rest.map((node) => node.y))).toBeGreaterThan(Math.max(...tied.map((node) => node.y)) + 56);
    expect(mixed.width).toBeGreaterThan(mixed.height);
  });

  it("the_trace_lanes_are_the_same_twice_and_sorted_by_thread_id", () => {
    const first = layoutTrace(TRACE);
    expect(layoutTrace(TRACE)).toEqual(first);
    // Handed in any order, the columns are the Threads' ids in order: a reader tracks a
    // Thread by where it is.
    const shuffled = layoutTrace({ ...TRACE, nodes: [...TRACE.nodes].reverse() });
    expect(shuffled).toEqual(first);
    const columns = [...first.nodes].filter((node) => node.kind === "agent").sort((a, b) => a.x - b.x);
    expect(columns.map((node) => node.thread)).toEqual(["t1", "t2"]);
  });

  it("the_threads_and_roles_views_are_still_laid_out_by_dagre", () => {
    // Three Threads with nothing between them: `dagre` puts unconnected nodes in one rank,
    // one above another, where the lanes would stand them side by side in three columns.
    const loose = ["a", "b", "c"].map(
      (id): GraphNodeInput => ({ id, thread: id, tag: "CC", caption: id, state: "idle", at: 0 }),
    );
    for (const view of ["threads", "roles"] as const) {
      const laid = layoutGraph({ view, nodes: loose, edges: [], clusters: [] });
      expect(new Set(laid.nodes.map((node) => node.x)).size, view).toBe(1);
      expect(new Set(laid.nodes.map((node) => node.y)).size, view).toBe(3);
    }
    const lanes = layoutGraph({ view: "trace", nodes: loose, edges: [], clusters: [] });
    expect(new Set(lanes.nodes.map((node) => node.x)).size).toBe(3);
    expect(new Set(lanes.nodes.map((node) => node.y)).size).toBe(1);
  });

  it("a_cluster_box_is_the_box_of_its_members_and_never_holds_a_stranger", () => {
    // Two Threads under T-14 and a third under nothing, handed in an order that would put
    // the stranger between them if the lanes were sorted by id alone.
    const nodes: GraphNodeInput[] = [
      { id: "a", thread: "a", cluster: "k", tag: "CC", caption: "a", state: "idle", at: 0 },
      { id: "b", thread: "b", tag: "CC", caption: "b", state: "idle", at: 0 },
      { id: "c", thread: "c", cluster: "k", tag: "CC", caption: "c", state: "idle", at: 0 },
    ];
    for (const view of ["trace", "threads"] as const) {
      const laid = layoutGraph({ view, nodes, edges: [], clusters: [{ id: "k", label: "T-14" }] });
      const box = laid.clusters[0]!;
      const inside = (node: { x: number; y: number; r: number }) =>
        node.x - node.r >= box.x &&
        node.x + node.r <= box.x + box.width &&
        node.y - node.r >= box.y &&
        node.y + node.r <= box.y + box.height;
      const overlaps = (node: { x: number; y: number; r: number }) =>
        node.x + node.r > box.x &&
        node.x - node.r < box.x + box.width &&
        node.y + node.r > box.y &&
        node.y - node.r < box.y + box.height;
      const at = (id: string) => laid.nodes.find((node) => node.id === id)!;
      expect(inside(at("a")) && inside(at("c")), view).toBe(true);
      expect(overlaps(at("b")), `${view}: the stranger is inside T-14's box`).toBe(false);
    }
  });
});

describe("the fit", () => {
  it("one_node_is_never_fitted_above_135_percent", () => {
    // The one-node defect: a single circle in a wide panel was scaled until it filled it.
    const one = layoutGraph({
      view: "threads",
      nodes: [{ id: "t1", tag: "CC", caption: "alone", state: "idle" }],
      edges: [],
      clusters: [],
    });
    const fit = fitTransform(one, { width: 1200, height: 800 }, 0);
    expect(fit.k).toBe(1.35);
    // Centred in what is left, with 16 of padding at least on every side.
    expect(fit.x).toBeCloseTo((1200 - one.width * fit.k) / 2);
    expect(fit.y).toBeCloseTo((800 - one.height * fit.k) / 2);

    // And never below a fifth, however much there is: a picture too small to read is no fit.
    const huge = fitTransform({ width: 100_000, height: 100_000 }, { width: 400, height: 300 }, 0);
    expect(huge.k).toBe(0.2);
    // A fit between the two bounds leaves 16 on the tighter side, and the inspector's
    // height is taken off the room, down to a floor of 140.
    const middling = fitTransform({ width: 568, height: 100 }, { width: 600, height: 400 }, 0);
    expect(middling.k).toBeCloseTo((600 - 32) / 568);
    const under = fitTransform({ width: 100, height: 400 }, { width: 600, height: 400 }, 300);
    expect(under.k).toBeCloseTo((140 - 32) / 400);
  });

  it("the_fit_and_reset_return_the_same_transform", () => {
    // Reset is the fit asked again, so the first paint and a Reset after any amount of
    // panning cannot drift apart: the answer depends on the picture and the room alone.
    const laid = layoutGraph(THREADS);
    const room = { width: 900, height: 500 };
    expect(fitTransform(laid, room, 120)).toEqual(fitTransform(laid, room, 120));
    expect(fitTransform(laid, room, 120)).toEqual(fitTransform({ width: laid.width, height: laid.height }, room, 120));
  });
});

describe("the code view (spec 053 T006)", () => {
  /** Three crates as the cargo arm draws them: `app` depends on `core` and `rules`, `rules` on `core`. */
  const CRATES: GraphNodeInput[] = [
    { id: "core", tag: "crate", role: "tervin-core", caption: "", state: "idle" },
    { id: "rules", tag: "crate", role: "rules-engine", caption: "", state: "idle" },
    { id: "app", tag: "crate", role: "tervin-app", caption: "", state: "idle" },
  ];
  const DEPS: GraphEdgeInput[] = [
    { from: "app", to: "core", label: "path dependency" },
    { from: "app", to: "rules", label: "path dependency" },
    { from: "rules", to: "core", label: "path dependency" },
  ];

  it("the_code_view_is_laid_out_by_dagre_left_to_right_and_the_same_twice", () => {
    const once = layoutGraph({ view: "code", nodes: CRATES, edges: DEPS, clusters: [] });
    const shuffled = layoutGraph({
      view: "code",
      nodes: [...CRATES].reverse(),
      edges: [...DEPS].reverse(),
      clusters: [],
    });
    expect(shuffled).toEqual(once);
    // Left to right: a dependent stands left of what it depends on, rank by rank.
    const x = (id: string) => once.nodes.find((node) => node.id === id)!.x;
    expect(x("app")).toBeLessThan(x("rules"));
    expect(x("rules")).toBeLessThan(x("core"));
  });

  it("an_edge_to_a_package_that_is_not_on_the_map_is_dropped_rather_than_creating_one", () => {
    // `serde` is a registry dependency: counted on its node by the host, never a node here.
    const laid = layoutGraph({
      view: "code",
      nodes: CRATES,
      edges: [...DEPS, { from: "core", to: "serde", label: "registry dependency" }],
      clusters: [],
    });
    expect(laid.nodes.map((node) => node.id).sort()).toEqual(["app", "core", "rules"]);
    expect(laid.edges).toHaveLength(3);
  });
});
