/**
 * The agent graph, derived: a pure function of what already crosses IPC (spec 010 T016).
 *
 * The Threads the window holds, the board's Tasks, the stored Roles and the sealed Runs, and
 * nothing else. `useFleet` reads them and hands them here; every test of what the graph may
 * conclude is a test of this function, with no store and no IPC behind it.
 *
 * **Nothing is joined unless a record names both ends.** A Thread is under a Task only where a
 * sealed Run carries both ids: `Task.thread_id` holds only the current Thread, a relaunch
 * overwrites it and a Send back clears it, so it is not a record of what was launched from
 * where. A Role is named and given its glyph and never its colour, because the theme has no
 * role hues (`design/tervin/roles.tsx`).
 */

import type * as api from "../../lib/api";
import type { CostPoint, ThreadView } from "../../lib/store";
import { t } from "../../lib/strings";
import { deckGroup, inFlight } from "../../lib/threadstate";
import { formatDuration, formatElapsed } from "../../lib/time";
import type {
  GraphClusterInput,
  GraphEdgeInput,
  GraphNodeInput,
  GraphNodeState,
  GraphView,
} from "../../design/tervin/graph-layout";

export interface FleetInput {
  threads: ThreadView[];
  tasks: api.Task[];
  specs: api.SpecSummary[];
  roles: api.Role[];
  runs: api.SealedRun[];
  view: GraphView;
  /** Each Thread's tokens per turn, the store's `costPoints`: an absent key is none reported. */
  costs: Record<string, CostPoint[]>;
  /** The present, in ms since the epoch: how long a Thread in flight has run is measured to it. */
  now: number;
  /** The playhead, in ms since the epoch, or null while it is on the present. */
  cut: number | null;
}

export interface Fleet {
  nodes: GraphNodeInput[];
  edges: GraphEdgeInput[];
  clusters: GraphClusterInput[];
}

/**
 * The runtime's short tag, drawn inside a node's circle.
 *
 * Three characters at most, because the circle is 22px and a longer tag is a tag that is
 * clipped. The initials of a hyphenated id where there is one, so `claude-code` reads `CC`
 * and `codex` reads `COD`: derived rather than tabled, because a runtime id can be
 * anything somebody registered and a table would answer for the four that ship.
 */
function tagFor(runtimeId: string): string {
  const parts = runtimeId.split(/[-_.]/).filter(Boolean);
  if (parts.length > 1) return parts.map((part) => part[0]!.toUpperCase()).join("").slice(0, 3);
  return runtimeId.slice(0, 3).toUpperCase();
}

/** The node's state, from the partition every surface groups by. */
function nodeState(thread: ThreadView): GraphNodeState {
  const group = deckGroup(thread.state);
  if (group === "working") return "running";
  if (group === "waiting") return "waiting";
  if (group === "done") return "done";
  // Failed, interrupted and disconnected: stopped without finishing, which idle is not.
  if (group === "failed") return "failed";
  return "idle";
}

/**
 * The node's state as of the playhead (spec 010 T047). Live, it is the Thread's own. Scrubbed,
 * it is finished or failed only where that end was recorded by the playhead, and otherwise
 * plain: a ring or a bloom says "running now", and a scrubbed graph is a moment in the past.
 */
function stateAt(thread: ThreadView, cut: number | null): GraphNodeState {
  if (cut === null) return nodeState(thread);
  const end = thread.events
    .filter((event) => Date.parse(event.ts) <= cut)
    .map((event) => event.payload.type)
    .reverse()
    .find((type) => type === "thread.completed" || type === "thread.failed");
  return end === "thread.completed" ? "done" : end === "thread.failed" ? "failed" : "idle";
}

/**
 * The state's word in a Threads caption. Scrubbed, a Thread that had started and not ended by
 * the playhead is "in progress": drawn plain, and not called idle, which it was not.
 */
function captionWord(thread: ThreadView, cut: number | null): string {
  const state = stateAt(thread, cut);
  return cut !== null && state === "idle" ? t("graph.caption.progress") : state;
}

/** The first recorded moment of a Thread, or undefined where none parses. */
function firstAt(thread: ThreadView): number | undefined {
  return thread.events.map((event) => Date.parse(event.ts)).find(Number.isFinite);
}

/** A string field of an event's payload, or undefined where it is absent or not a string. */
function text(payload: Record<string, unknown>, field: string): string | undefined {
  const value = payload[field];
  return typeof value === "string" ? value : undefined;
}

/**
 * The tool calls one Thread made, as Trace draws them (spec 010 T024, FR-003): a node per
 * `tool.requested`, closed by the `tool.completed` on the same Thread that names the same
 * `tool_use_id`, and an edge from the agent, because that request is the event that named
 * both. Nothing at or after the playhead's `cut` is counted.
 *
 * The caption is the result and how long it took, and never an exit code: no event joins an
 * exit status to a tool call, and `is_error` is all either adapter reports.
 */
function toolCalls(
  thread: ThreadView,
  cluster: string | undefined,
  cut: number | null,
): { nodes: GraphNodeInput[]; edges: GraphEdgeInput[] } {
  const seen = (ts: string) => cut === null || Date.parse(ts) <= cut;
  const ended = new Map<string, { failed: boolean; ms: number | null }>();
  for (const event of thread.events) {
    if (event.payload.type !== "tool.completed" || !seen(event.ts)) continue;
    const id = text(event.payload, "tool_use_id");
    const ms = event.payload.duration_ms;
    if (id) ended.set(id, { failed: event.payload.is_error === true, ms: typeof ms === "number" ? ms : null });
  }
  const nodes: GraphNodeInput[] = [];
  const edges: GraphEdgeInput[] = [];

  // Subagents (T026): a node per `Task` call a `subagent.progress` names, drawn from that
  // event alone, so a runtime that reports none draws none and says nothing about one. Its
  // end is the `subagent.finished` naming the same call.
  const subagents = new Set<string>();
  const finished = new Set(
    thread.events
      .filter((event) => event.payload.type === "subagent.finished" && seen(event.ts))
      .map((event) => text(event.payload, "tool_use_id")),
  );
  for (const event of thread.events) {
    if (event.payload.type !== "subagent.progress" || !seen(event.ts)) continue;
    const callId = text(event.payload, "tool_use_id");
    if (!callId || subagents.has(callId)) continue;
    subagents.add(callId);
    const kind = text(event.payload, "subagent_type") ?? "subagent";
    nodes.push({
      id: `${thread.id}:subagent:${callId}`,
      thread: thread.id,
      kind: "agent",
      tag: kind.slice(0, 3).toUpperCase(),
      caption: kind,
      state: finished.has(callId) ? "done" : inFlight(thread.state) && cut === null ? "running" : "idle",
      cluster,
      at: Date.parse(event.ts),
    });
  }
  const requestedIds = new Set(
    thread.events
      .filter((event) => event.payload.type === "tool.requested" && seen(event.ts))
      .map((event) => text(event.payload, "tool_use_id")),
  );
  for (const callId of subagents) {
    if (requestedIds.has(callId)) {
      edges.push({ from: `${thread.id}:tool:${callId}`, to: `${thread.id}:subagent:${callId}`, label: "started", kind: "spawn" });
    }
  }

  for (const event of thread.events) {
    if (event.payload.type !== "tool.requested" || !seen(event.ts)) continue;
    const callId = text(event.payload, "tool_use_id");
    if (!callId) continue;
    const id = `${thread.id}:tool:${callId}`;
    const parent = text(event.payload, "parent_tool_use_id");
    const summary = text(event.payload, "input_summary")?.trim() ?? "";
    const end = ended.get(callId);
    const caption = !end
      ? "still open"
      : `${end.failed ? "failed" : "succeeded"}${end.ms === null ? "" : `, ${formatDuration(end.ms)}`}`;
    nodes.push({
      id,
      thread: thread.id,
      kind: "tool",
      // The first word of what it ran, as the design tags it: `cargo` for `cargo test`.
      tag: summary.split(/\s+/)[0] || (text(event.payload, "tool_name") ?? "tool"),
      caption,
      // Open on a Thread still working is running; on one that stopped, or under a scrubbed
      // playhead, it is only open.
      state: end ? (end.failed ? "failed" : "done") : inFlight(thread.state) && cut === null ? "running" : "idle",
      cluster,
      at: Date.parse(event.ts),
    });
    // A call a subagent made hangs off that subagent, where one is on the graph.
    const from = parent !== undefined && subagents.has(parent) ? `${thread.id}:subagent:${parent}` : thread.id;
    edges.push({ from, to: id, label: "ran", kind: "calls" });
  }
  return { nodes, edges };
}

/**
 * How long a Thread has run, from its first recorded event: to the present (or the playhead)
 * while it is in flight, and to its last event once it has stopped, because a finished run does
 * not go on getting longer. Undefined where no stamp parses.
 */
function elapsed(thread: ThreadView, now: number, cut: number | null): string | undefined {
  const stamps = thread.events
    .map((event) => Date.parse(event.ts))
    .filter((at) => Number.isFinite(at) && (cut === null || at <= cut));
  if (stamps.length === 0) return undefined;
  const first = Math.min(...stamps);
  if (inFlight(thread.state)) return formatElapsed((cut ?? now) - first);
  return formatDuration(Math.max(...stamps) - first);
}

/**
 * The tokens a Thread's last turn added and how long ago, as of the playhead (spec 010 T040,
 * R8): a count per turn with its gap named, never a rate, because no interval was measured to
 * divide by. A turn whose stamp would not parse keeps its count and names no gap.
 */
function meter(points: CostPoint[] | undefined, now: number, cut: number | null): string {
  const last = (points ?? []).filter((point) => cut === null || !(point.at > cut)).at(-1);
  if (!last) return t("graph.meter.none");
  const tokens = last.delta.toLocaleString("en-US");
  return Number.isFinite(last.at)
    ? t("graph.meter", { tokens, ago: formatElapsed((cut ?? now) - last.at) })
    : t("graph.meter.undated", { tokens });
}

export function deriveFleet({ threads, tasks, specs, roles, runs, view, costs, now, cut }: FleetInput): Fleet {
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const specById = new Map(specs.map((s) => [s.id, s]));
  const roleById = new Map(roles.map((r) => [r.id, r]));

  // Thread to Task, from the sealed Runs that name both and whose Task is on the board.
  const taskOf = new Map<string, api.Task>();
  for (const run of runs) {
    if (run.thread_id === null || run.task_id === null) continue;
    const owner = taskById.get(run.task_id);
    if (owner) taskOf.set(run.thread_id, owner);
  }

  const shown = threads.filter((thread) => {
    // A Thread that had not started by the playhead is not on the graph as of it.
    if (cut === null) return true;
    const first = firstAt(thread);
    return first === undefined || first <= cut;
  });

  // A box is a Task in Trace and a Spec in Threads (FR-006), each read through the sealed Run
  // that names the Thread; Roles draws none, since a role is under no Spec.
  const clusterOf = (thread: ThreadView): string | undefined => {
    if (view === "trace") return taskOf.get(thread.id)?.id;
    if (view !== "threads") return undefined;
    const specId = taskOf.get(thread.id)?.spec_id;
    return specId != null && specById.has(specId) ? specId : undefined;
  };

  const nodes: GraphNodeInput[] = shown.map((thread) => ({
    id: thread.id,
    thread: thread.id,
    kind: "agent",
    tag: tagFor(thread.runtimeId),
    // The Role the launch recorded, and nothing where none was: `custom` is one of the five
    // somebody picks, not the absence of a Role (R5). The glyph is the stored Role's, and a
    // Role the board no longer holds keeps its name and borrows no glyph.
    role: thread.role?.name,
    glyph: thread.role ? (roleById.get(thread.role.id)?.glyph ?? undefined) : undefined,
    // The Threads view captions a Thread with how long it has run and in what state (D:1090),
    // and names it by its title; Trace's column head is its title.
    ...(view === "threads"
      ? {
          name: thread.title,
          caption: [elapsed(thread, now, cut), captionWord(thread, cut)].filter(Boolean).join(" · "),
        }
      : { caption: thread.title }),
    state: stateAt(thread, cut),
    meter: meter(costs[thread.id], now, cut),
    cluster: clusterOf(thread),
    // The head of its lane in Trace.
    at: firstAt(thread),
  }));

  // Trace alone draws what a Thread did; Threads and Roles are one circle per Thread.
  const edges: GraphEdgeInput[] = [];
  if (view === "trace") {
    for (const thread of shown) {
      const calls = toolCalls(thread, clusterOf(thread), cut);
      nodes.push(...calls.nodes);
      edges.push(...calls.edges);
    }
  }

  // Handoffs (spec 010 T057): the host's receipt on the Thread a packet was handed to names
  // the Thread it was built from, which is one record naming both ends. Drawn only where both
  // are on the graph and the receipt is by the playhead; the dash travels only while both are
  // in flight under a live playhead. Roles counts them instead (T058).
  if (view === "trace" || view === "threads") {
    const onGraph = new Map(shown.map((thread) => [thread.id, thread]));
    const drawn = new Set<string>();
    for (const thread of shown) {
      for (const event of thread.events) {
        if (event.payload.type !== "handoff.received" || (cut !== null && Date.parse(event.ts) > cut)) continue;
        const from = text(event.payload, "from_thread");
        const source = from === undefined ? undefined : onGraph.get(from);
        if (!source || source.id === thread.id || drawn.has(`${source.id}->${thread.id}`)) continue;
        drawn.add(`${source.id}->${thread.id}`);
        edges.push({
          from: source.id,
          to: thread.id,
          label: "handoff",
          kind: "handoff",
          live: cut === null && inFlight(source.state) && inFlight(thread.state),
        });
      }
    }
  }

  const used = new Set(nodes.flatMap((node) => (node.cluster ? [node.cluster] : [])));
  const clusters: GraphClusterInput[] = [...used]
    .sort()
    .map((id) => ({ id, label: view === "trace" ? taskById.get(id)!.key : `SPEC ${specById.get(id)!.slug}` }));

  return { nodes, edges, clusters };
}

/** One row of the inspector: a label and its value, or the sentence for its absence. */
export interface InspectorRow {
  label: string;
  value: string;
  /** Drawn in the muted ink: nothing reported it, which is not the same as a value. */
  absent?: boolean;
}

/** A row whose value nothing reported: the sentence, in the muted ink. */
function unreported(label: string): InspectorRow {
  return { label, value: t("graph.inspector.unreported"), absent: true };
}

/**
 * What the inspector says about a node (spec 010 T022, T029), from its Thread, the node
 * `deriveFleet` drew for it, the board's Tasks and the sealed Runs, and nothing else. Every absence is a
 * sentence in the muted ink, never a blank. A gate's rows come with T025.
 */
export function inspectorRows(
  thread: ThreadView,
  node: GraphNodeInput,
  tasks: api.Task[],
  runs: api.SealedRun[],
): InspectorRow[] {
  if (node.kind === "tool") {
    const request = thread.events.find(
      (event) =>
        event.payload.type === "tool.requested" &&
        `${thread.id}:tool:${String(event.payload.tool_use_id)}` === node.id,
    );
    const command = request && text(request.payload, "input_summary");
    return [
      command ? { label: t("graph.inspector.command"), value: command } : unreported(t("graph.inspector.command")),
      { label: t("graph.inspector.result"), value: node.caption },
      // No event joins an exit status to a tool call; `is_error` is all either adapter says.
      unreported(t("graph.inspector.exit")),
    ];
  }
  if (node.id !== thread.id) {
    // A subagent: what its runtime called it is all its own events say of it.
    return [{ label: t("graph.inspector.subagent"), value: node.caption }];
  }
  // The Task a sealed Run names, read as `deriveFleet` reads it rather than from the node's box,
  // which is a Spec in the Threads view.
  const task = [...runs]
    .reverse()
    .map((run) => (run.thread_id === thread.id ? tasks.find((one) => one.id === run.task_id) : undefined))
    .find(Boolean)?.key;
  const failure = [...thread.events].reverse().find((event) => event.payload.type === "thread.failed");
  const reason = failure && text(failure.payload, "reason");
  const sealed = runs.find((run) => run.thread_id === thread.id && run.hash !== "");
  return [
    { label: t("graph.inspector.runtime"), value: thread.runtimeId },
    { label: t("graph.inspector.state"), value: thread.state.replace(/_/g, " ") },
    thread.role
      ? { label: t("graph.inspector.role"), value: thread.role.name }
      : { label: t("graph.inspector.role"), value: t("graph.inspector.role.none"), absent: true },
    task
      ? { label: t("graph.inspector.task"), value: task }
      : { label: t("graph.inspector.task"), value: t("graph.inspector.task.none"), absent: true },
    // Still running while in flight, the failure's own words when it failed, and otherwise
    // nothing: no event carries a finish reason for a Thread that ended any other way.
    inFlight(thread.state)
      ? { label: t("graph.inspector.finish"), value: t("graph.inspector.finish.running") }
      : reason
        ? { label: t("graph.inspector.finish"), value: reason }
        : unreported(t("graph.inspector.finish")),
    // The host's receipt is the only record of a packet: a prompt that reads like one, or a
    // title that names another Thread, is something anyone could have typed (spec 010 T031).
    thread.events.some((event) => event.payload.type === "handoff.received")
      ? { label: t("graph.inspector.handoffs"), value: t("graph.inspector.handoffs.packet") }
      : { label: t("graph.inspector.handoffs"), value: t("graph.inspector.handoffs.none"), absent: true },
    node.meter === undefined || node.meter === t("graph.meter.none")
      ? { label: t("graph.inspector.tokens"), value: t("graph.meter.none"), absent: true }
      : { label: t("graph.inspector.tokens"), value: node.meter },
    sealed
      ? { label: t("graph.inspector.ledger"), value: sealed.hash }
      : { label: t("graph.inspector.ledger"), value: t("graph.inspector.ledger.pending"), absent: true },
  ];
}
