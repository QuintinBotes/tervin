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

import type { ReactNode } from "react";

import { Pill } from "./Pill";
import { Button } from "./Button";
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
  /** Whether the panel is subscribed to the event stream. */
  live: boolean;
  /**
   * Whether anything on the graph is actually running, which is a different question from
   * `live` and is the one the pill's pulse answers.
   *
   * A panel subscribed to a stream that nothing is on is still live, and the picture under
   * it can read "No agents running". A loop over that is ambient motion, which
   * `docs/DESIGN.md` refuses; the caller answers this because only the caller knows what
   * the fleet is doing.
   */
  activity: boolean;
  onNodeClick: (id: string) => void;
  onResetView: () => void;
  /**
   * What the panel that holds this graph puts in the band under its head.
   *
   * `Tervin.dc.html:314-318` draws a second ruled band between the head and the canvas,
   * 36 tall, holding the controls that are the *dock's* rather than the picture's — the
   * view switch and Auto-follow — with Reset view pushed right. The band is drawn here and
   * not by the caller because it sits inside this component's own box: a ruled row above a
   * panel whose head is already ruled is two rules where the design has one, and a caller
   * cannot put a row between this component's two children.
   *
   * Optional, and the band is drawn either way, because Reset view lives in it. A graph
   * with no dock around it gets the band with one control in it rather than a second
   * arrangement of the same panel.
   */
  controls?: ReactNode;
}

/**
 * The count above which the SVG path stops being the right one.
 *
 * 200 is section 13's figure and it is a threshold rather than a measurement: nobody has
 * run this at 200 nodes yet, which is why nothing here switches on it. It is written down
 * so phase 5 has the number the design chose to measure against.
 */
export const SVG_NODE_CEILING = 200;

export function Graph({
  view,
  nodes,
  edges,
  clusters,
  live,
  activity,
  onNodeClick,
  onResetView,
  controls,
}: GraphProps) {
  const laid = layoutGraph({ view, nodes, edges, clusters });

  return (
    <div className="glow-graph-panel">
      <div className="glow-graph-head">
        <span className="glow-graph-heading">Orchestration graph</span>
        {/* The Live pill is the status pill, not a second one drawn here: three states in
            this product mean "something is happening now" and they are all one component,
            so the dot pulses at the same 1.6s everywhere. The word says the panel is on the
            present; `activity` is what says the fleet is doing something, and without it
            the dot pulsed over "No agents running". */}
        {live ? (
          <Pill state="running" label="Live" live={activity} register="machine" />
        ) : null}
      </div>
      {/* The design's second band, `Tervin.dc.html:314-318`. Reset view moved down into it
          from the head, which is where that file puts it: the head is the panel's name and
          its state, and the band is what you can do to the picture. */}
      <div className="glow-graph-controls">
        {controls}
        <span className="glow-graph-reset">
          <Button variant="ghost" size="band" onClick={onResetView}>
            Reset view
          </Button>
        </span>
      </div>
      <div className="glow-graph">
        {laid.nodes.length === 0 ? (
          // The design's own words. Not an empty-state component: this is a panel inside a
          // dock rather than a surface, and there is no route out of it to offer.
          <div className="glow-graph-empty">No agents running</div>
        ) : (
          <svg
            className="glow-graph-canvas"
            viewBox={`0 0 ${laid.width} ${laid.height}`}
            // `group` and not `img`. An image has presentational children, so every node
            // inside would have had its role and its name stripped and the whole picture
            // would have announced as one sentence with nothing to walk into. A group keeps
            // its own name and lets the nodes be the buttons they are.
            role="group"
            aria-label={`${laid.nodes.length} ${
              view === "threads" ? "Threads" : "roles"
            }, ${laid.edges.length} recorded handoffs`}
          >
            <defs>
              {/* Two markers rather than one, because a `<marker>` does not inherit paint
                  from the element that points at it: `currentColor` inside one resolves
                  against the `<defs>` and every edge would come out the same colour. */}
              <marker
                id="glow-arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path className="glow-graph-arrow" d="M0 0 L10 5 L0 10 z" />
              </marker>
              <marker
                id="glow-arrow-live"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path className="glow-graph-arrow is-live" d="M0 0 L10 5 L0 10 z" />
              </marker>
            </defs>
            {laid.clusters.map((cluster) => (
              <g key={cluster.id}>
                <rect
                  className="glow-graph-cluster"
                  x={cluster.x}
                  y={cluster.y}
                  width={cluster.width}
                  height={cluster.height}
                  rx={12}
                />
                <text
                  className="glow-graph-cluster-label"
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
                  className="glow-graph-edge"
                  // `data-live` and not `.is-live`: the flow loop and the running stroke are
                  // both keyed on it, and `design/live.ts` closes the list of selectors a
                  // loop may be read from at eight, of which this is one.
                  data-live={edge.live ? "" : undefined}
                  d={edge.d}
                  markerEnd={`url(#${edge.live ? "glow-arrow-live" : "glow-arrow"})`}
                />
                <text
                  className="glow-graph-edge-label"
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
                // The role's colour arrives as `.glow-role-*`, which sets `color`, and the
                // circle's tint is a `color-mix` of `currentColor`. Not a custom property
                // written inline: `design/tokens.test.ts` resolves every interpolated
                // `var()` in the tree and refuses one it cannot expand, and a role token
                // whose suffix is the return of a function call is exactly that shape. Its
                // scan reads comments as well as code, so this paragraph deliberately
                // describes the form rather than spelling it out.
                className={`glow-graph-node${
                  node.role ? ` glow-role-${roleToken(node.role)}` : ""
                }${node.state === "idle" || node.state === "done" ? "" : ` is-${node.state}`}`}
                role="button"
                tabIndex={0}
                aria-label={node.role ? `${node.role}: ${node.caption}` : node.caption}
                onClick={() => onNodeClick(node.id)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  onNodeClick(node.id);
                }}
              >
                <circle
                  className="glow-graph-node-body"
                  cx={node.x}
                  cy={node.y}
                  r={node.r}
                />
                <text
                  className="glow-graph-node-tag"
                  x={node.x}
                  y={node.y + 4}
                  textAnchor="middle"
                >
                  {node.tag}
                </text>
                {node.role && (
                  <text
                    className="glow-graph-node-label"
                    x={node.x}
                    y={node.y + node.r + 18}
                    textAnchor="middle"
                  >
                    {node.role}
                  </text>
                )}
                <text
                  className="glow-graph-caption"
                  x={node.x}
                  y={node.y + node.r + 34}
                  textAnchor="middle"
                >
                  {node.caption}
                </text>
              </g>
            ))}
          </svg>
        )}
      </div>
    </div>
  );
}

/**
 * A role's display name mapped to the token suffix that carries its colour.
 *
 * Five names and a fallback, because a Custom role's label is whatever somebody typed and
 * `--tervin-role-<that>` would be a property nothing defines, which CSS drops silently.
 */
function roleToken(role: string): string {
  const known = ["planner", "coder", "tester", "reviewer"];
  const lower = role.toLowerCase();
  return known.includes(lower) ? lower : "custom";
}
