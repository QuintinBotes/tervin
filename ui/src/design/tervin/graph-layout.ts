/**
 * Where the orchestration graph's nodes go, which is `dagre`'s answer and not one of ours.
 *
 * `dagre` is the one dependency the v3 plan adds (decision 35), and it is added for exactly
 * this: a layered layout for a directed graph is a genuinely hard problem, the published
 * algorithm is Sugiyama's, and a hand-rolled version of it is the shape of code that looks
 * right on four nodes and crosses every edge on twelve. Everything else in this library that
 * could have taken a package (the charts, the drag, the timeline) is hand-rolled, because
 * none of those is hard in the same way.
 *
 * **The layout is deterministic and that is asserted rather than assumed.** A graph that
 * re-arranged itself between two renders of the same fleet would be unreadable: a reader
 * tracks a Thread by where it is, and dagre's own iteration order depends on the order nodes
 * and edges were inserted. So both are sorted by id before insertion and the result is a
 * pure function of the input. `graph-layout.test.ts` runs the same input twice and compares
 * the output, which is the only way to state this that a change to dagre's internals cannot
 * quietly break.
 *
 * **Clusters are compound nodes, not a box drawn afterwards.** Threads under one Spec sit in
 * a labelled group in the design, and the difference between telling the layout about that
 * and drawing a rectangle around the result is whether an unrelated node can land inside the
 * box. `dagre`'s `compound: true` and `setParent` keep the group's members together and
 * return the box that contains them, so the rectangle is a *result* of the layout rather
 * than a guess laid over it.
 *
 * **Edges are observed and this module invents none.** It adds no edge dagre needs for
 * layout and drops none it was given; an edge between two ranks that dagre routes through a
 * dummy node is still the one edge it was handed, with more points on it.
 */

import dagre from "dagre";

/** Which picture is being laid out. Both views use the same layout with different nodes. */
export type GraphView = "threads" | "roles";

/** What a node is doing, which decides its ring rather than its position. */
export type GraphNodeState = "idle" | "running" | "waiting" | "done";

export interface GraphNodeInput {
  id: string;
  /** The runtime's short tag, drawn inside the circle: `CC`, `ACP`, `CDX`. */
  tag: string;
  /**
   * The role, drawn under it: `Coder` — and absent where the Thread carries none.
   *
   * Optional because R5 refuses a stand-in: a node with no Role draws no label and takes
   * the panel's own ink rather than the custom hue, which is a colour somebody chose.
   */
  role?: string;
  /** The task title in Threads view, the task count in Roles view. */
  caption: string;
  state: GraphNodeState;
  /** The cluster this node belongs to, by id. Absent means it stands on its own. */
  cluster?: string;
}

export interface GraphEdgeInput {
  from: string;
  to: string;
  /** `handoff`, `dispatched`: the word drawn along the edge. */
  label: string;
  /** True while the handoff is still in flight, which is what makes the dashes travel. */
  live?: boolean;
}

export interface GraphClusterInput {
  id: string;
  /** The Spec's name, drawn above the dashed box. */
  label: string;
}

export interface GraphInput {
  /**
   * Which picture this is, and it changes the layout rather than only the caption.
   *
   * **A cluster is a Spec, and a Spec has Threads under it rather than roles.** Section 8
   * of the design prompt puts Threads under one Spec in a labelled box and gives the Roles
   * view no boxes at all, because a node there is a role with a task count on it and a role
   * belongs to no Spec. So in `roles` the clusters are dropped and no node is parented, and
   * a caller that switched the view without also clearing the Threads-view clusters gets
   * the right picture rather than roles boxed under Specs they are not in.
   *
   * That is the whole of what the flag does today, and it is written here rather than left
   * as an input nothing reads: a prop the layout ignores is a promise the caller cannot
   * check.
   */
  view: GraphView;
  nodes: GraphNodeInput[];
  edges: GraphEdgeInput[];
  clusters: GraphClusterInput[];
}

export interface LaidNode extends GraphNodeInput {
  /** The circle's centre, in layout units. */
  x: number;
  y: number;
  /** The circle's radius: 28 idle, 30 while running or waiting. */
  r: number;
}

export interface LaidEdge extends GraphEdgeInput {
  /** The polyline dagre routed, as an SVG `d`. */
  d: string;
  /** Where the label sits: the middle point of the route. */
  labelX: number;
  labelY: number;
}

export interface LaidCluster extends GraphClusterInput {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LaidGraph {
  nodes: LaidNode[];
  edges: LaidEdge[];
  clusters: LaidCluster[];
  /** The whole picture's box, which is what "Reset view" fits to. */
  width: number;
  height: number;
}

/**
 * The two node sizes the design draws, as diameters.
 *
 * 56 idle and 60 while active, which is section 8's own pair. Four pixels is enough to read
 * as *this one is doing something* beside the 2px ring that says the same thing, and small
 * enough that the layout does not shift when a Thread starts.
 */
const IDLE_DIAMETER = 56;
const ACTIVE_DIAMETER = 60;

/**
 * The air between nodes and between ranks.
 *
 * 40 between siblings is enough for the role caption under a circle not to touch its
 * neighbour's; 80 between ranks is what leaves room for an edge label on the line between
 * them. Both are chosen from what the design draws rather than from dagre's defaults, which
 * are 50 and 50 and put the labels on top of the arrowheads.
 */
const NODE_SEPARATION = 40;
const RANK_SEPARATION = 80;

/**
 * The margin dagre leaves around the whole picture.
 *
 * 24 on each side, so a node's ring and its caption are inside the box "Reset view" fits to
 * rather than flush against the panel's edge.
 */
const MARGIN = 24;

/** The diameter a node in this state is drawn at. */
function diameter(state: GraphNodeState): number {
  return state === "running" || state === "waiting" ? ACTIVE_DIAMETER : IDLE_DIAMETER;
}

/**
 * Lay the graph out.
 *
 * Pure: the same input produces the same output, every time, which is what
 * `produces_the_same_layout_twice_for_the_same_graph` holds.
 */
export function layoutGraph(input: GraphInput): LaidGraph {
  const graph = new dagre.graphlib.Graph({ compound: true, directed: true });
  graph.setGraph({
    // Left to right, because a handoff is a sequence and the reader is following one. Top
    // to bottom would put the first Thread above the second, which reads as a hierarchy.
    rankdir: "LR",
    nodesep: NODE_SEPARATION,
    ranksep: RANK_SEPARATION,
    marginx: MARGIN,
    marginy: MARGIN,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  // Sorted before insertion, both here and for the edges below. dagre's ordering pass walks
  // its own adjacency lists, which are built in insertion order, so a caller that returned
  // its Threads in a different order would get a different picture of the same fleet. The
  // sort is what makes this function's output a property of the graph rather than of how it
  // arrived.
  // Dropped outright in the Roles view, per the note on `GraphInput.view`: a cluster is a
  // Spec, and a role is not under one. Dropping them here rather than at the call site is
  // what makes the flag mean something a caller can rely on.
  const clusters =
    input.view === "roles"
      ? []
      : [...input.clusters].sort((a, b) => a.id.localeCompare(b.id));
  const nodes = [...input.nodes].sort((a, b) => a.id.localeCompare(b.id));
  const edges = [...input.edges].sort((a, b) =>
    a.from === b.from ? a.to.localeCompare(b.to) : a.from.localeCompare(b.from),
  );

  for (const cluster of clusters) graph.setNode(cluster.id, {});

  const named = new Set(nodes.map((node) => node.id));
  const clustered = new Set(clusters.map((cluster) => cluster.id));

  for (const node of nodes) {
    const size = diameter(node.state);
    graph.setNode(node.id, { width: size, height: size });
    // A cluster nobody declared is not invented: `setParent` against an unknown id would
    // create an empty compound node and put the Thread in a box with no label on it.
    if (node.cluster !== undefined && clustered.has(node.cluster)) {
      graph.setParent(node.id, node.cluster);
    }
  }

  for (const edge of edges) {
    // An edge naming a node that is not here is dropped rather than creating one. The
    // component's whole claim is that an edge exists only where a handoff was recorded, and
    // dagre's `setEdge` would otherwise conjure a node with no size, no tag and no state,
    // which would then be drawn as a Thread that does not exist.
    if (!named.has(edge.from) || !named.has(edge.to)) continue;
    graph.setEdge(edge.from, edge.to, {});
  }

  dagre.layout(graph);

  const laidNodes: LaidNode[] = nodes.map((node) => {
    const laid = graph.node(node.id);
    return { ...node, x: laid.x, y: laid.y, r: diameter(node.state) / 2 };
  });

  const laidEdges: LaidEdge[] = edges.flatMap((edge) => {
    if (!named.has(edge.from) || !named.has(edge.to)) return [];
    const points = graph.edge(edge.from, edge.to).points;
    const middle = points[Math.floor(points.length / 2)]!;
    return [
      {
        ...edge,
        d: points
          .map((point, i) => `${i ? "L" : "M"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
          .join(" "),
        labelX: middle.x,
        // Above the line rather than on it: a label centred on a 2px stroke is a word with
        // a rule through it.
        labelY: middle.y - 8,
      },
    ];
  });

  const laidClusters: LaidCluster[] = clusters.flatMap((cluster) => {
    const laid = graph.node(cluster.id);
    // A cluster nothing was parented into gets no box from dagre. Drawing one at NaN is how
    // an empty Spec would put a rectangle nobody can see over the picture.
    if (!laid || laid.width === undefined || laid.height === undefined) return [];
    return [
      {
        ...cluster,
        x: laid.x - laid.width / 2,
        y: laid.y - laid.height / 2,
        width: laid.width,
        height: laid.height,
      },
    ];
  });

  const size = graph.graph();
  return {
    nodes: laidNodes,
    edges: laidEdges,
    clusters: laidClusters,
    width: size.width ?? 0,
    height: size.height ?? 0,
  };
}
