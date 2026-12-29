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

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";

import { cn } from "@/lib/utils";
import {
  fitTransform,
  layoutGraph,
  TOOL_HEIGHT,
  TOOL_WIDTH,
  type FitTransform,
  type GraphClusterInput,
  type GraphEdgeInput,
  type GraphEdgeKind,
  type GraphNodeInput,
  type GraphView,
  type LaidNode,
} from "./graph-layout";
import { ROLE_ICONS } from "./roles";
import { t } from "@/lib/strings";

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
  /**
   * A new value returns the picture to the fit (spec 010 T021). Reset is the view's control,
   * and the view, the playhead and Live are the view's too, so a key is all it hands down:
   * nothing else here can move when it is pressed.
   */
  resetKey?: number;
  /** Told the scale drawn, as a whole percent, whenever it changes: Reset says what it leaves. */
  onZoom?: (percent: number) => void;
}

/**
 * The count the SVG path is known to keep up at.
 *
 * Section 13's figure, measured on 2026-12-24 (`docs/PERFORMANCE.md`, "The orchestration graph"):
 * at 200 nodes a drag and playback hold 60 frames a second, and at 500 a drag lost frames in two
 * runs of three. Nothing switches on it: more nodes are drawn, not dropped.
 */
export const SVG_NODE_CEILING = 200;

/**
 * Room under the layout for the state word of a running or waiting node.
 *
 * The layout leaves 24 below a circle and the caption already sits 34 below its centre, so
 * a third line would be cut by the viewBox without this. 16 is one 12px line and its gap.
 */
const STATE_ROOM = 16;

const STATE_WORD = { get running() { return t("graph.running"); }, get waiting() { return t("graph.waiting"); } } as const;

/**
 * Each observed kind of edge by its dash (spec 010 T027). The theme has no cyan, amber or violet
 * (T067), so the pattern and the word in the line's title are what tell a call from a gate.
 * `handoff` keeps the 8 and 6 the flow loop's 28-unit offset was cut for, the only kind that is
 * ever live; the rest only need to differ from it and from each other.
 */
const EDGE_DASH: Record<GraphEdgeKind, string> = {
  handoff: "[stroke-dasharray:8_6]",
  calls: "[stroke-dasharray:12_4]",
  gate: "[stroke-dasharray:4_5]",
  blocked: "[stroke-dasharray:2_4]",
  spawn: "[stroke-dasharray:10_3_2_3]",
  join: "[stroke-dasharray:1_5]",
};

/**
 * One wheel step out and in, and how far from the fit the zoom may go (spec 010 FR-009, the
 * design's own figures). 0.92 and 1.08 are near-reciprocal, so a step back undoes a step
 * within a few hundredths; 35% is still a picture of the whole of a large fleet and 300% is a
 * caption read across the room, and past either the wheel does nothing rather than more.
 */
const WHEEL_OUT = 0.92;
const WHEEL_IN = 1.08;
const ZOOM_MIN = 0.35;
const ZOOM_MAX = 3;

/** What the hand has done to the fit: a zoom on it and a pan in pixels, since `key`'s reset. */
interface Hand {
  key: number;
  dk: number;
  dx: number;
  dy: number;
}

/** The corner of a tool call's rectangle, the design's 8. */
const TOOL_CORNER = 8;

/**
 * What fits, in characters of a 12px face: a tool's rectangle holds 10 of the mono tag, and a
 * Trace column (118) holds 17 of the caption. Uncut, ten Threads wrote over one another. The
 * whole text is the node's name and in the inspector.
 */
const TOOL_CHARS = 10;
const LANE_CHARS = 17;

function fitted(text: string, chars: number): string {
  return text.length > chars ? `${text.slice(0, chars - 1)}…` : text;
}

/** A tool's tag is a command or a file, and a file is told by its name rather than its folder. */
function tagOf(node: LaidNode): string {
  return node.kind === "tool" ? fitted(node.tag.split("/").at(-1) || node.tag, TOOL_CHARS) : node.tag;
}

/**
 * A line runs down a Trace column under the words of the nodes it passes, so the words carry
 * an outline of the ground they stand on.
 */
const HALO = "stroke-background [stroke-width:4] [paint-order:stroke]";

/** The role glyph's side, inside the circle above the tag: one 12px line, as the tag is. */
const GLYPH_SIZE = 12;

/** How far down from a node's centre its body reaches, which is where its words start. */
function extent(node: LaidNode): number {
  return node.kind === "tool" ? TOOL_HEIGHT / 2 : node.r;
}

/** The role's line, only where a role is drawn: the words move up over a gap Trace has no room for. */
function roleLine(node: LaidNode): number {
  return node.role ? 16 : 0;
}

/**
 * A node's body in the shape of what it is (spec 010 T030): a tool call is a rectangle, a
 * gate a diamond, a join a hexagon, and an agent or an open request to you a circle. `grow`
 * draws the same shape that much further out, which is the selection ring.
 */
function NodeShape({
  node,
  grow = 0,
  ...paint
}: {
  node: LaidNode;
  grow?: number;
  "data-slot": string;
  "data-live"?: string;
  className: string;
  style?: CSSProperties;
}) {
  const { x, y } = node;
  const r = node.r + grow;
  if (node.kind === "tool") {
    return (
      <rect
        {...paint}
        x={x - TOOL_WIDTH / 2 - grow}
        y={y - TOOL_HEIGHT / 2 - grow}
        width={TOOL_WIDTH + 2 * grow}
        height={TOOL_HEIGHT + 2 * grow}
        rx={TOOL_CORNER + grow}
      />
    );
  }
  if (node.kind === "gate" || node.kind === "join") {
    const corners = node.kind === "gate" ? 4 : 6;
    const points = Array.from({ length: corners }, (_, i) => {
      const angle = (i * 2 * Math.PI) / corners - (node.kind === "gate" ? Math.PI / 2 : 0);
      return `${(x + r * Math.cos(angle)).toFixed(1)},${(y + r * Math.sin(angle)).toFixed(1)}`;
    });
    return <polygon {...paint} points={points.join(" ")} />;
  }
  return <circle {...paint} cx={x} cy={y} r={r} />;
}

function placed(fit: FitTransform, hand: Hand): FitTransform {
  return { k: fit.k * hand.dk, x: fit.x + hand.dx, y: fit.y + hand.dy };
}

function written({ x, y, k }: FitTransform): string {
  return `translate(${x} ${y}) scale(${k})`;
}

export function Graph({
  view,
  nodes,
  edges,
  clusters,
  onNodeClick,
  preview = false,
  resetKey = 0,
  onZoom,
}: GraphProps) {
  // Spec 053: a package is in no agent's state, so the Code view draws every node idle,
  // whatever it was handed. Its overlay is a count and a word, never a ring.
  const code = view === "code";
  const laid = layoutGraph({
    view,
    nodes: code ? nodes.map((node) => ({ ...node, state: "idle" as const })) : nodes,
    edges,
    clusters,
  });

  const dimmed = new Set(laid.nodes.filter((node) => node.dim).map((node) => node.id));

  // The panel's size, measured, and measured again when it changes: a fit computed against
  // a stale size is a picture off-centre. jsdom has no ResizeObserver outside the harness.
  const panel = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const measure = () =>
      setRoom((was) =>
        was.width === el.clientWidth && was.height === el.clientHeight
          ? was
          : { width: el.clientWidth, height: el.clientHeight },
      );
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const fit = fitTransform({ width: laid.width, height: laid.height + STATE_ROOM }, room, 0);
  // A hand from before the last Reset is no hand at all: derived here rather than cleared in
  // an effect, so the frame after a Reset is already the fit.
  const [kept, setKept] = useState<Hand>({ key: resetKey, dk: 1, dx: 0, dy: 0 });
  const hand = kept.key === resetKey ? kept : { key: resetKey, dk: 1, dx: 0, dy: 0 };
  const at = placed(fit, hand);
  const percent = Math.round(at.k * 100);
  useEffect(() => onZoom?.(percent), [onZoom, percent]);

  // A drag writes the transform through the ref on every move and React state once, at its
  // end: state that changes per frame does not live in React.
  const world = useRef<SVGGElement>(null);
  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => stopDrag.current?.(), []);

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    const group = world.current;
    if (event.button !== 0 || !group) return;
    const svg = event.currentTarget;
    const from = { x: event.clientX, y: event.clientY };
    let now = hand;
    svg.setAttribute("data-dragging", "");
    const move = (next: PointerEvent) => {
      now = { ...hand, dx: hand.dx + next.clientX - from.x, dy: hand.dy + next.clientY - from.y };
      group.setAttribute("transform", written(placed(fit, now)));
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      svg.removeAttribute("data-dragging");
      stopDrag.current = null;
      setKept(now);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    stopDrag.current = end;
  };

  // One step per wheel event, about the middle of the panel so what was centred stays so.
  const onWheel = (event: ReactWheelEvent<SVGSVGElement>) => {
    const dk = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, hand.dk * (event.deltaY > 0 ? WHEEL_OUT : WHEEL_IN)));
    const cx = room.width / 2;
    const cy = room.height / 2;
    const ratio = (fit.k * dk) / at.k;
    setKept({
      key: resetKey,
      dk,
      dx: cx - (cx - at.x) * ratio - fit.x,
      dy: cy - (cy - at.y) * ratio - fit.y,
    });
  };

  return (
    <div data-slot="graph-panel" className="tv flex h-full min-h-0 flex-col">
      <div ref={panel} className="relative min-h-0 flex-1 overflow-hidden">
        {laid.nodes.length === 0 ? (
          // The design's own words. Not an empty-state component: this is a panel inside a
          // dock rather than a surface, and there is no route out of it to offer.
          <div
            data-slot="graph-empty"
            className="absolute inset-0 grid place-items-center text-sm text-muted-foreground"
          >
            {code ? t("graph.noPackagesOnThisMap") : t("graph.noAgentsRunning")}
          </div>
        ) : (
          <svg
            data-slot="graph-canvas"
            className={cn("block h-full w-full", !preview && "cursor-grab data-[dragging]:cursor-grabbing")}
            // No viewBox: the picture is placed by the transform below, so the fit can stop at
            // its ceiling rather than scaling one circle up to fill the panel. The preview is
            // fitted and never moved by a hand.
            {...(!preview && { onPointerDown, onWheel })}
            // `group` and not `img`. An image has presentational children, so every node
            // inside would have had its role and its name stripped and the whole picture
            // would have announced as one sentence with nothing to walk into. A group keeps
            // its own name and lets the nodes be the buttons they are.
            role={preview ? "img" : "group"}
            // Threads and handoffs only: Trace's tools, its subagents (an agent that is not its
            // Thread's own node) and their edges are neither, and counting them would name more
            // Threads and handoffs than there are.
            aria-label={
              code
                ? `${laid.nodes.length} ${laid.nodes.length === 1 ? "package" : "packages"}, ${laid.edges.length} ${
                    laid.edges.length === 1 ? "dependency" : "dependencies"
                  }`
                : t("graph.recordedHandoffs", { laid: laid.nodes.filter((node) => (node.kind ?? "agent") === "agent" && (node.thread ?? node.id) === node.id)
                      .length, view: view === "roles" ? "roles" : t("graph.threads"), laid2: laid.edges.filter((edge) => (edge.kind ?? "handoff") === "handoff").length })
            }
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
            <g ref={world} data-slot="graph-world" transform={written(at)}>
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
              <path
                key={`${edge.from}->${edge.to}`}
                data-slot="graph-edge"
                data-kind={edge.kind}
                // `data-live` and not a class: the flow loop and the running stroke are
                // both keyed on it, and it is the one selector a loop may be read from.
                data-live={edge.live ? "" : undefined}
                className={cn(
                  "fill-none stroke-muted-foreground stroke-2 opacity-60 [stroke-linecap:round]",
                  edge.kind ? EDGE_DASH[edge.kind] : "[stroke-dasharray:4_5] data-[live]:[stroke-dasharray:8_6]",
                  "data-[live]:stroke-primary data-[live]:opacity-100 data-[live]:animate-[edge-flow_1.2s_linear_infinite]",
                  // As faint as the node it goes to, whose ground no longer covers the line.
                  dimmed.has(edge.to) && "opacity-15 data-[live]:opacity-15",
                )}
                d={edge.d}
                markerEnd={`url(#${edge.live ? "graph-arrow-live" : "graph-arrow"})`}
              >
                {/* The word is the line's title and never text on it (D:1233): a word on a
                    line is a pill over the next node's caption once there are more than a few. */}
                <title>{edge.label}</title>
              </path>
            ))}
            {laid.nodes.map((node) => (
              <g
                key={node.id}
                data-slot="graph-node"
                data-state={node.state}
                data-flag={node.flag}
                className={cn(
                  "group outline-none",
                  !preview && !node.inert && "cursor-pointer",
                  // The view's filter: faint, and still a control, so a dimmed node can be read.
                  node.dim && "opacity-25",
                )}
                {...(!preview && !node.inert && {
                  role: "button",
                  tabIndex: 0,
                  "aria-label": `${
                    node.role && !code ? `${node.role}: ${node.name ?? node.caption}` : (node.name ?? node.caption)
                  }${node.overlay ? `, ${node.overlay.count} ${node.overlay.word}` : ""}`,
                  // A toggle: pressing it opens the inspector on it, pressing again shuts it.
                  "aria-pressed": node.selected === true,
                  onClick: () => onNodeClick?.(node.id),
                  onKeyDown: (event: KeyboardEvent<SVGGElement>) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    onNodeClick?.(node.id);
                  },
                })}
              >
                {/* The node the inspector is open on: a ring of its own outside the body, so
                    the choice is a shape as well as a colour, beside `aria-pressed`. */}
                {node.selected && !preview && !node.inert && (
                  <NodeShape
                    node={node}
                    grow={5}
                    data-slot="graph-node-selected"
                    className="fill-none stroke-foreground [stroke-width:1.5]"
                  />
                )}
                {/* A flag is a dotted ring and the alert row's sentence, never a hue of its own
                    (T067): in the ink, and destructive only for a deadline, whose request is
                    about to be answered without anyone (spec 010 T036). */}
                {node.flag && (
                  <NodeShape
                    node={node}
                    grow={9}
                    data-slot="graph-node-flag"
                    className={cn(
                      "fill-none [stroke-width:1.5] [stroke-dasharray:2_3]",
                      node.flag === "deadline" ? "stroke-destructive" : "stroke-foreground",
                    )}
                  />
                )}
                {/* The body's tint is see-through, and a call's line passes the calls before it. */}
                <NodeShape node={node} data-slot="graph-node-ground" className="fill-background" />
                {/* A running node rings in the primary colour and glows, because it is
                    running; a waiting one is ringed in the ink and dashed, and says so in
                    the word under it. The word is the statement in both. A flagged one does
                    not glow: the flag says something is wrong, and a bloom would say not. */}
                <NodeShape
                  node={node}
                  data-slot="graph-node-body"
                  data-live={node.state === "running" && !node.flag ? "" : undefined}
                  // The Role's own colour mixed toward transparent, as the primary's 15% is,
                  // and never a hex with an alpha pasted on: a three-digit accent would break.
                  style={node.colour ? { fill: `color-mix(in srgb, ${node.colour} 15%, transparent)` } : undefined}
                  className={cn(
                    "fill-primary/15 stroke-border group-focus-visible:stroke-ring group-focus-visible:[stroke-width:3]",
                    node.state === "running" &&
                      "stroke-primary [stroke-width:2] data-[live]:[filter:var(--live-filter)]",
                    node.state === "waiting" && "stroke-foreground [stroke-width:2] [stroke-dasharray:4_3]",
                  )}
                />
                {node.glyph && (
                  // The role's glyph, as its path, stroked in the Role's own colour where it has
                  // one. Hidden, because the node's name already says the role.
                  <svg
                    data-slot="graph-node-glyph"
                    data-role={node.glyph}
                    aria-hidden
                    x={node.x - GLYPH_SIZE / 2}
                    y={node.y - node.r + GLYPH_SIZE / 2}
                    width={GLYPH_SIZE}
                    height={GLYPH_SIZE}
                    viewBox="0 0 24 24"
                    className="fill-none stroke-foreground [stroke-width:2] [stroke-linecap:round] [stroke-linejoin:round]"
                    style={node.colour ? { stroke: node.colour } : undefined}
                  >
                    <path d={ROLE_ICONS[node.glyph]} />
                  </svg>
                )}
                <text
                  data-slot="graph-node-tag"
                  className="fill-foreground font-mono text-xs font-medium"
                  x={node.x}
                  y={node.y + 4}
                  textAnchor="middle"
                >
                  {tagOf(node)}
                </text>
                {node.overlay && (
                  // Beside the circle, as words: a count of Threads is not a state of the package.
                  <text
                    data-slot="graph-node-overlay"
                    className="fill-foreground text-xs font-medium"
                    x={node.x + node.r + 6}
                    y={node.y + 4}
                  >
                    {`${node.overlay.count} ${node.overlay.word}`}
                  </text>
                )}
                {node.role && (
                  <text
                    data-slot="graph-node-label"
                    className={cn(
                      "fill-foreground text-xs", HALO,
                      (node.state === "running" || node.state === "waiting") && "font-semibold",
                    )}
                    x={node.x}
                    y={node.y + extent(node) + 18}
                    textAnchor="middle"
                  >
                    {node.role}
                  </text>
                )}
                <text
                  data-slot="graph-caption"
                  className={cn("fill-muted-foreground text-xs", HALO)}
                  x={node.x}
                  y={node.y + extent(node) + 18 + roleLine(node)}
                  textAnchor="middle"
                >
                  {view === "trace" ? fitted(node.caption, LANE_CHARS) : node.caption}
                </text>
                {(node.state === "running" || node.state === "waiting") && (
                  <text
                    data-slot="graph-node-state"
                    className={cn("fill-foreground text-xs font-medium", HALO)}
                    x={node.x}
                    y={node.y + extent(node) + 34 + roleLine(node)}
                    textAnchor="middle"
                  >
                    {STATE_WORD[node.state]}
                  </text>
                )}
                {node.meter && (node.selected || node.flag) && (
                  // The tokens line (spec 010 T040, D:1231): detail, so only under the node
                  // being read or one Tervin flagged, and a count per turn rather than a rate.
                  <text
                    data-slot="graph-node-meter"
                    className={cn("fill-muted-foreground font-mono text-xs", HALO)}
                    x={node.x}
                    y={node.y + extent(node) + 50 + roleLine(node)}
                    textAnchor="middle"
                  >
                    {node.meter}
                  </text>
                )}
              </g>
            ))}
            </g>
          </svg>
        )}
      </div>
    </div>
  );
}
