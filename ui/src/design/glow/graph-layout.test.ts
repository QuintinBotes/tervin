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
  layoutGraph,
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
