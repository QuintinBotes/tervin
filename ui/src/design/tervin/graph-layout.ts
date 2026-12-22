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
 *
 * **Trace is not a layered graph, so it is not `dagre`'s** (spec 010 T014). It is one column
 * per Thread with that Thread's agent, tool calls and gates down it in the order they
 * happened: the position *is* the reading, a column for who and a row for when, and a
 * layered layout would move a tool call to whichever rank shortened its edges. So
 * `layoutTrace` is arithmetic on the design's grid, beside `dagre` rather than instead of it;
 * Threads, Roles and spec 053's code view are still `dagre`'s.
 */

import dagre from "dagre";
import type { Role as RoleGlyph } from "./roles";

/**
 * Which picture is being laid out. Threads, Roles and spec 053's Code are `dagre`'s; Trace is
 * lanes. In Code a node is a package, crate or directory, never an agent.
 */
export type GraphView = "trace" | "threads" | "roles" | "code";

/** What a node is doing, which decides its ring rather than its position. */
export type GraphNodeState = "idle" | "running" | "waiting" | "done" | "failed" | "stalled";

/** What a node stands for: an agent, a tool call, a gate, an open request to you, a join. */
export type GraphNodeKind = "agent" | "tool" | "gate" | "you" | "join";

/**
 * What a node is flagged for, which is a glyph and a sentence rather than a colour. `waiting`
 * is the Roles view's: a role with a decision open on one of its Threads (spec 010 US4.2).
 */
export type GraphNodeFlag = "stalled" | "bottleneck" | "deadline" | "waiting";

/** Which observed relation an edge is: each has its own dash and its word in a title. */
export type GraphEdgeKind = "calls" | "gate" | "blocked" | "spawn" | "handoff" | "join";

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
  /** The stored Role's glyph, its shape. */
  glyph?: RoleGlyph;
  /**
   * The Role's own colour, the one its author chose (spec 005 T024, T029): the body's fill and
   * the glyph's stroke. Absent with no Role, or a Role stored with none; never a theme token,
   * and never the only statement of the Role, whose name is drawn under the node.
   */
  colour?: string;
  /** The task title in Trace, elapsed and state in Threads view, the task count in Roles view. */
  caption: string;
  /**
   * What a reader calls it, where the caption is not that: the Thread's title in the Threads
   * view, whose caption is how long it has run. The node's accessible name; the caption is
   * used where this is absent.
   */
  name?: string;
  state: GraphNodeState;
  /** The cluster this node belongs to, by id. Absent means it stands on its own. */
  cluster?: string;
  /** What it stands for. Absent is an agent, which is every node before Trace. */
  kind?: GraphNodeKind;
  /** The Thread it belongs to, which is its column in Trace. */
  thread?: string;
  flag?: GraphNodeFlag;
  /** The flag's sentence: what the alert row and the inspector say about it. */
  alert?: string;
  selected?: boolean;
  /** Drawn faint, because the view's filter is on and this node is not what it keeps. */
  dim?: boolean;
  /** Tokens last turn and how long ago, or the sentence for none: drawn while selected or flagged. */
  meter?: string;
  /** When it happened, in ms: its row down its Thread's column in Trace. */
  at?: number;
  /**
   * Which Threads touched it, in the Code view (spec 053 FR-012): a count and its word, drawn
   * beside the node and in its name. Its own field rather than a state, because a package is
   * never "Running" for a running Thread having read it.
   */
  overlay?: { count: number; word: string };
  /**
   * A picture rather than a control, on a canvas whose other nodes are controls: a file in
   * the Code view, which has no way into it (spec 053 T011). A button that does nothing is a
   * silent disabled control, so it is not drawn as one.
   */
  inert?: boolean;
}

export interface GraphEdgeInput {
  from: string;
  to: string;
  /** `handoff`, `dispatched`: the word drawn along the edge. */
  label: string;
  /** True while the handoff is still in flight, which is what makes the dashes travel. */
  live?: boolean;
  kind?: GraphEdgeKind;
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

/** Between ranks in Code: with a 56 circle, room for `39 dependencies not drawn` beside another. */
const CODE_RANK_SEPARATION = 110;

/**
 * The margin dagre leaves around the whole picture.
 *
 * 24 on each side, so a node's ring and its caption are inside the box "Reset view" fits to
 * rather than flush against the panel's edge.
 */
const MARGIN = 24;

/**
 * The Trace grid, in layout units: the design's own arithmetic (spec 010 FR-005).
 *
 * The first column's centre at 74 and one every 118, which leaves a caption of a dozen
 * characters under a circle clear of the next column's; the first row at 96, under the
 * cluster's label, and one every 78, which is a 60px node, its caption and the gap the
 * `calls` edge needs to read as a line rather than a touch.
 */
const LANE_X = 74;
const LANE_STEP = 118;
const ROW_Y = 96;
const ROW_STEP = 78;

/** One more line under a node, as far apart as `Graph.tsx` sets them. */
const CAPTION_LINE = 16;

/** From a node's last line to the next body: what the 78 leaves between a circle's caption and a call. */
const WORDS_GAP = 11;

/** Room around a cluster's members in Trace, so the dashed box clears their captions. */
const CLUSTER_PAD = 16;

/**
 * The fit: padding inside the panel, the least height the canvas is fitted into while an
 * inspector covers its foot, and the scale's two bounds (spec 010 FR-009).
 *
 * The 1.35 ceiling is what closes the one-node defect: a single circle in a wide panel was
 * scaled until it filled it. The 0.2 floor keeps a large fleet a picture rather than a
 * texture; past it the reader pans. 140 is the shortest canvas that still holds a row of
 * nodes and their captions above an open inspector.
 */
const FIT_PAD = 16;
const FIT_MIN_HEIGHT = 140;
const FIT_MIN_SCALE = 0.2;
const FIT_MAX_SCALE = 1.35;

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
  if (input.view === "trace") return layoutTrace(input);
  const graph = new dagre.graphlib.Graph({ compound: true, directed: true });
  graph.setGraph({
    // Left to right, because a handoff is a sequence and the reader is following one. Top
    // to bottom would put the first Thread above the second, which reads as a hierarchy.
    rankdir: "LR",
    nodesep: NODE_SEPARATION,
    ranksep: input.view === "code" ? CODE_RANK_SEPARATION : RANK_SEPARATION,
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
    // The lines under a node, on both sides of it: dagre centres a box, and the circle is its centre.
    graph.setNode(node.id, { width: size, height: size + 2 * linesUnder(node) });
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

  if (input.view === "code") {
    const tied = new Set(graph.edges().flatMap((edge) => [edge.v, edge.w]));
    const loose = nodes.filter((node) => !tied.has(node.id));
    if (loose.length > 0) {
      const under = layoutLoose(loose);
      if (tied.size === 0) return under;
      const top = layoutGraph({ ...input, nodes: nodes.filter((node) => tied.has(node.id)) });
      return {
        ...top,
        // By id again, which is the order Tab walks them in.
        nodes: [...top.nodes, ...under.nodes.map((node) => ({ ...node, y: node.y + top.height }))].sort((a, b) =>
          a.id.localeCompare(b.id),
        ),
        width: Math.max(top.width, under.width),
        height: top.height + under.height,
      };
    }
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

/**
 * A tool call's rectangle (spec 010 T030), the design's 78 by 38: wide enough for a command's
 * first word in the 12px mono tag, and shorter than a circle so a column reads agent, then
 * the calls under it.
 */
export const TOOL_WIDTH = 78;
export const TOOL_HEIGHT = 38;

/** Where a line from `node` towards `to` leaves its body, so an arrowhead is on no word. */
function rim(node: LaidNode, to: LaidNode): string {
  const dx = to.x - node.x;
  const dy = to.y - node.y;
  const reach = node.kind === "tool"
    ? Math.min(TOOL_WIDTH / 2 / Math.abs(dx), TOOL_HEIGHT / 2 / Math.abs(dy))
    : node.r / Math.hypot(dx, dy);
  // Bodies that touch have no line between them, and past the middle it would run backwards.
  const at = Math.min(0.5, reach);
  return `${(node.x + dx * at).toFixed(1)} ${(node.y + dy * at).toFixed(1)}`;
}

/**
 * Directories no line touches, in rows. dagre gives unconnected nodes one rank,
 * and fourteen in a column were scaled until no name could be read. Seven to a row at the Trace
 * grid's steps is about as wide as the surface is at its default size.
 */
function layoutLoose(nodes: GraphNodeInput[]): LaidGraph {
  const laid = nodes.map((node, i) => ({
    ...node,
    x: LANE_X + (i % 7) * LANE_STEP,
    y: ROW_Y + Math.floor(i / 7) * (ROW_STEP + NODE_SEPARATION),
    r: diameter(node.state) / 2,
  }));
  return {
    nodes: laid,
    edges: [],
    clusters: [],
    width: Math.max(0, ...laid.map((node) => node.x + node.r)) + MARGIN,
    height: Math.max(0, ...laid.map((node) => node.y + node.r)) + MARGIN,
  };
}

/**
 * The room `Graph.tsx`'s lines under a caption take. A Role is a line, a state word is one, and
 * the tokens, drawn only on a chosen or flagged node, are always under the state's.
 */
function linesUnder(node: GraphNodeInput): number {
  const live = node.state === "running" || node.state === "waiting";
  const metered = node.meter && (node.selected || node.flag);
  return CAPTION_LINE * (Number(!!node.role) + (metered ? 2 : Number(live)));
}

/** How far down from its centre a node's body reaches, before it is placed. */
function half(node: GraphNodeInput): number {
  return node.kind === "tool" ? TOOL_HEIGHT / 2 : diameter(node.state) / 2;
}

/**
 * Lay the Trace view out: a column per Thread, its nodes down it in the order they happened.
 *
 * Pure and sorted, like `layoutGraph`: the columns are the Threads' ids in order, the rows
 * are `at` and then id, so a caller's order changes nothing.
 */
export function layoutTrace(input: GraphInput): LaidGraph {
  const nodes = [...input.nodes].sort((a, b) => a.id.localeCompare(b.id));
  // A Thread's cluster is its Task's, and the lanes of one Task stand side by side so that
  // its box holds them and no stranger; then by id, and the unclustered after the rest.
  const clusterOf = new Map<string, string>();
  for (const node of nodes) {
    if (node.cluster !== undefined) clusterOf.set(node.thread ?? node.id, node.cluster);
  }
  const lanes = [...new Set(nodes.map((node) => node.thread ?? node.id))].sort((a, b) => {
    const ca = clusterOf.get(a);
    const cb = clusterOf.get(b);
    if (ca !== cb) return ca === undefined ? 1 : cb === undefined ? -1 : ca.localeCompare(cb);
    return a.localeCompare(b);
  });

  const laidNodes: LaidNode[] = [];
  lanes.forEach((lane, column) => {
    let y = ROW_Y - ROW_STEP;
    let words = 0;
    nodes
      .filter((node) => (node.thread ?? node.id) === lane)
      .sort((a, b) => (a.at ?? 0) - (b.at ?? 0) || a.id.localeCompare(b.id))
      .forEach((node) => {
        y = Math.max(y + ROW_STEP, words + WORDS_GAP + half(node));
        laidNodes.push({
          ...node,
          x: LANE_X + column * LANE_STEP,
          y,
          r: diameter(node.state) / 2,
        });
        // The caption starts 18 under the body.
        words = y + half(node) + 18 + linesUnder(node);
      });
  });
  laidNodes.sort((a, b) => a.id.localeCompare(b.id));

  const at = new Map(laidNodes.map((node) => [node.id, node]));
  const laidEdges: LaidEdge[] = [...input.edges]
    .sort((a, b) => (a.from === b.from ? a.to.localeCompare(b.to) : a.from.localeCompare(b.from)))
    .flatMap((edge) => {
      // Dropped rather than drawn to nowhere, as in `layoutGraph`.
      const from = at.get(edge.from);
      const to = at.get(edge.to);
      if (!from || !to) return [];
      return [
        {
          ...edge,
          d: `M${rim(from, to)} L${rim(to, from)}`,
          labelX: (from.x + to.x) / 2,
          labelY: (from.y + to.y) / 2 - 8,
        },
      ];
    });

  const laidClusters: LaidCluster[] = [...input.clusters]
    .sort((a, b) => a.id.localeCompare(b.id))
    .flatMap((cluster) => {
      const members = laidNodes.filter((node) => node.cluster === cluster.id);
      if (members.length === 0) return [];
      const left = Math.min(...members.map((node) => node.x - node.r)) - CLUSTER_PAD;
      const top = Math.min(...members.map((node) => node.y - node.r)) - CLUSTER_PAD;
      const right = Math.max(...members.map((node) => node.x + node.r)) + CLUSTER_PAD;
      const bottom = Math.max(...members.map((node) => node.y + node.r)) + CLUSTER_PAD;
      return [{ ...cluster, x: left, y: top, width: right - left, height: bottom - top }];
    });

  const width = Math.max(0, ...laidNodes.map((node) => node.x + node.r)) + MARGIN;
  const height = Math.max(0, ...laidNodes.map((node) => node.y + node.r)) + MARGIN;
  return { nodes: laidNodes, edges: laidEdges, clusters: laidClusters, width, height };
}

/** Where the canvas group sits and how large: `translate(x y) scale(k)`. */
export interface FitTransform {
  k: number;
  x: number;
  y: number;
}

/**
 * The transform that fits a laid-out picture into the panel, centred.
 *
 * The first paint and Reset both ask this, so they cannot drift: the answer depends on the
 * picture's box, the panel's size and the inspector's height, and on nothing a gesture left
 * behind.
 */
export function fitTransform(
  box: { width: number; height: number },
  viewport: { width: number; height: number },
  inspectorHeight: number,
): FitTransform {
  const height = Math.max(FIT_MIN_HEIGHT, viewport.height - inspectorHeight);
  const scale = Math.min(
    (viewport.width - 2 * FIT_PAD) / Math.max(box.width, 1),
    (height - 2 * FIT_PAD) / Math.max(box.height, 1),
  );
  const k = Math.min(FIT_MAX_SCALE, Math.max(FIT_MIN_SCALE, scale));
  return { k, x: (viewport.width - box.width * k) / 2, y: (height - box.height * k) / 2 };
}
