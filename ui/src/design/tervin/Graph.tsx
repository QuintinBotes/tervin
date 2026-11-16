/**
 * The orchestration graph: Threads or roles as nodes, and edges that were observed.
 *
 * **An edge is drawn only where the runtime reported one.** A handoff between two Threads,
 * or a Task dispatched from its Spec. Nothing here infers an edge from a shape: two Threads
 * under one Spec are not joined because they share a parent, a role is not joined to the
 * role it usually hands to, and a template's suggested sequence draws nothing at all. That
 * is the honesty rule as a picture, and it is the one thing about this component that is
 * worth breaking a build over: an inferred edge is Tervin claiming a handoff happened, in
 * the one view a person uses to find out what happened.
 *
 * The corollary is a graph that often looks sparse, and that is the correct look. Five
 * Threads with no handoffs between them are five circles, because that is what the fleet
 * did.
 *
 * **SVG to 200 nodes; the canvas path is phase 5's.** Section 13's table sets the
 * threshold and phase 5 is where it is measured against a real fleet rather than guessed
 * at. Nothing here switches renderer, and a graph above the threshold is drawn as SVG and
 * slowly rather than being silently thinned: dropping nodes to stay fast would be the same
 * defect as inventing edges, one direction over.
 *
 * **The layout is `dagre`'s and is deterministic.** `graph-layout.ts` sorts before it
 * inserts so that the same fleet is the same picture twice, which is what makes a node's
 * position something a reader can navigate by.
 */

import type { KeyboardEvent } from "react";

import { cn } from "@/lib/utils";
import {
  layoutGraph,
  type GraphClusterInput,
  type GraphEdgeInput,
  type GraphNodeInput,
  type GraphView,
} from "./graph-layout";

export interface GraphProps {
  view: GraphView;
  nodes: GraphNodeInput[];
  edges: GraphEdgeInput[];
  clusters: GraphClusterInput[];
  /** Absent on the preview, whose nodes are a picture rather than controls. */
  onNodeClick?: (id: string) => void;
  /**
   * The Terminal's preview (spec 010 T070): the canvas is one image rather than a group of
   * buttons, because its one control is the way to the Graph surface.
   *
   * The head, its Live pill and the ruled band of controls were drawn here until spec 010
   * T018 moved the head to the Agents view (`surfaces/graph/AgentGraph.tsx`): the picture
   * draws nodes and edges, and what a person does to it is the view's.
   */
  preview?: boolean;
}

/**
 * The count above which the SVG path stops being the right one.
 *
 * 200 is section 13's figure and it is a threshold rather than a measurement: nobody has
 * run this at 200 nodes yet, which is why nothing here switches on it. It is written down
 * so phase 5 has the number the design chose to measure against.
 */
export const SVG_NODE_CEILING = 200;

/**
 * Room under the layout for the state word of a running or waiting node.
 *
 * The layout leaves 24 below a circle and the caption already sits 34 below its centre, so
 * a third line would be cut by the viewBox without this. 16 is one 12px line and its gap.
 */
const STATE_ROOM = 16;

const STATE_WORD = { running: "Running", waiting: "Waiting" } as const;

export function Graph({
  view,
  nodes,
  edges,
  clusters,
  onNodeClick,
  preview = false,
}: GraphProps) {
  const laid = layoutGraph({ view, nodes, edges, clusters });

  return (
    <div data-slot="graph-panel" className="tv flex h-full min-h-0 flex-col">
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {laid.nodes.length === 0 ? (
          // The design's own words. Not an empty-state component: this is a panel inside a
          // dock rather than a surface, and there is no route out of it to offer.
          <div
            data-slot="graph-empty"
            className="absolute inset-0 grid place-items-center text-sm text-muted-foreground"
          >
            No agents running
          </div>
        ) : (
          <svg
            data-slot="graph-canvas"
            className="block h-full w-full"
            viewBox={`0 0 ${laid.width} ${laid.height + STATE_ROOM}`}
            // `group` and not `img`. An image has presentational children, so every node
            // inside would have had its role and its name stripped and the whole picture
            // would have announced as one sentence with nothing to walk into. A group keeps
            // its own name and lets the nodes be the buttons they are.
            role={preview ? "img" : "group"}
            aria-label={`${laid.nodes.length} ${
              view === "roles" ? "roles" : "Threads"
            }, ${laid.edges.length} recorded handoffs`}
          >
            <defs>
              {/* Two markers rather than one, because a `<marker>` does not inherit paint
                  from the element that points at it: `currentColor` inside one resolves
                  against the `<defs>` and every edge would come out the same colour. */}
              <marker
                id="graph-arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path className="fill-muted-foreground" d="M0 0 L10 5 L0 10 z" />
              </marker>
              <marker
                id="graph-arrow-live"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path className="fill-primary" d="M0 0 L10 5 L0 10 z" />
              </marker>
            </defs>
            {laid.clusters.map((cluster) => (
              <g key={cluster.id}>
                {/* Dashed rather than solid: a solid box is a container somebody can act on
                    and a cluster is only a grouping the layout found. */}
                <rect
                  data-slot="graph-cluster"
                  className="fill-muted/40 stroke-border [stroke-dasharray:3_4]"
                  x={cluster.x}
                  y={cluster.y}
                  width={cluster.width}
                  height={cluster.height}
                  rx={12}
                />
                <text
                  data-slot="graph-cluster-label"
                  className="fill-muted-foreground text-xs"
                  x={cluster.x + 8}
                  y={cluster.y - 6}
                >
                  {cluster.label}
                </text>
              </g>
            ))}
            {laid.edges.map((edge) => (
              <g key={`${edge.from}->${edge.to}`}>
                <path
                  data-slot="graph-edge"
                  // `data-live` and not a class: the flow loop and the running stroke are
                  // both keyed on it, and it is the one selector a loop may be read from.
                  data-live={edge.live ? "" : undefined}
                  className={cn(
                    "fill-none stroke-muted-foreground stroke-2 opacity-60 [stroke-dasharray:4_5] [stroke-linecap:round]",
                    "data-[live]:stroke-primary data-[live]:opacity-100 data-[live]:[stroke-dasharray:8_6] data-[live]:animate-[edge-flow_1.2s_linear_infinite]",
                  )}
                  d={edge.d}
                  markerEnd={`url(#${edge.live ? "graph-arrow-live" : "graph-arrow"})`}
                />
                <text
                  data-slot="graph-edge-label"
                  className="fill-muted-foreground text-xs"
                  x={edge.labelX}
                  y={edge.labelY}
                  textAnchor="middle"
                >
                  {edge.label}
                </text>
              </g>
            ))}
            {laid.nodes.map((node) => (
              <g
                key={node.id}
                data-slot="graph-node"
                data-state={node.state}
                className={cn("group outline-none", !preview && "cursor-pointer")}
                {...(!preview && {
                  role: "button",
                  tabIndex: 0,
                  "aria-label": node.role ? `${node.role}: ${node.caption}` : node.caption,
                  onClick: () => onNodeClick?.(node.id),
                  onKeyDown: (event: KeyboardEvent<SVGGElement>) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    onNodeClick?.(node.id);
                  },
                })}
              >
                {/* A running node rings in the primary colour and glows, because it is
                    running; a waiting one is ringed in the ink and dashed, and says so in
                    the word under it. The word is the statement in both. */}
                <circle
                  data-slot="graph-node-body"
                  data-live={node.state === "running" ? "" : undefined}
                  className={cn(
                    "fill-primary/15 stroke-border group-focus-visible:stroke-ring group-focus-visible:[stroke-width:3]",
                    node.state === "running" &&
                      "stroke-primary [stroke-width:2] data-[live]:[filter:var(--live-filter)]",
                    node.state === "waiting" && "stroke-foreground [stroke-width:2] [stroke-dasharray:4_3]",
                  )}
                  cx={node.x}
                  cy={node.y}
                  r={node.r}
                />
                <text
                  data-slot="graph-node-tag"
                  className="fill-foreground font-mono text-xs font-medium"
                  x={node.x}
                  y={node.y + 4}
                  textAnchor="middle"
                >
                  {node.tag}
                </text>
                {node.role && (
                  <text
                    data-slot="graph-node-label"
                    className={cn(
                      "fill-foreground text-xs",
                      (node.state === "running" || node.state === "waiting") && "font-semibold",
                    )}
                    x={node.x}
                    y={node.y + node.r + 18}
                    textAnchor="middle"
                  >
                    {node.role}
                  </text>
                )}
                <text
                  data-slot="graph-caption"
                  className="fill-muted-foreground text-xs"
                  x={node.x}
                  y={node.y + node.r + 34}
                  textAnchor="middle"
                >
                  {node.caption}
                </text>
                {(node.state === "running" || node.state === "waiting") && (
                  <text
                    data-slot="graph-node-state"
                    className="fill-foreground text-xs font-medium"
                    x={node.x}
                    y={node.y + node.r + 50}
                    textAnchor="middle"
                  >
                    {STATE_WORD[node.state]}
                  </text>
                )}
              </g>
            ))}
          </svg>
        )}
      </div>
    </div>
  );
}
