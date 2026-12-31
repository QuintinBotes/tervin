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
 * where. A Role is named, given its glyph, and filled in its own colour, the one its author
 * chose (spec 005 T029); the theme still has no role hues, and the name is always drawn.
 */

import type * as api from "../../lib/api";
import { deadlineKind } from "../../lib/deadline";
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
  runs: api.SealedRun[];
  view: GraphView;
  /** Each Thread's tokens per turn, the store's `costPoints`: an absent key is none reported. */
  costs: Record<string, CostPoint[]>;
  /** The present, in ms since the epoch: how long a Thread in flight has run is measured to it. */
  now: number;
  /** The playhead, in ms since the epoch, or null while it is on the present. */
  cut: number | null;
  /** The stored Roles (`role_list`): the Roles view is one circle per each (T039). */
  roles: api.Role[];
  /** The requests held for a person (`rules_pending`): open gates, and their deadlines (T035). */
  approvals: api.ApprovalRequest[];
}

/**
 * How long a working Thread may report nothing before it is flagged stalled (spec 010 FR-007).
 *
 * Two minutes. A working runtime emits `agent.message`, `tool.*` or `command.output` as it goes,
 * and Claude Code's subagents report progress every few seconds
 * (`crates/agent-runtime/src/claude/normalize.rs`, at its `task_started` arm), so two minutes of
 * nothing is not a gap between reports. A tool call longer than this is its own node's
 * `bottleneck`: a shorter bound would flag the agent for its tool's work, and a longer one names
 * a stall late. The interval is to the last event of any kind, so a runtime that never reports
 * tokens can still stall, and one streaming messages cannot.
 */
export const STALL_AFTER_MS = 120_000;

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
 *
 * A call named by a request this window holds has not run: it is drawn waiting, as its gate is
 * (#851). A held request that names no call leaves every open one plain, because Tervin cannot
 * tell which of them is held, and while anything is held no call is the bottleneck: you are.
 */
function toolCalls(
  thread: ThreadView,
  cluster: string | undefined,
  cut: number | null,
  now: number,
  approvals: api.ApprovalRequest[],
): { nodes: GraphNodeInput[]; edges: GraphEdgeInput[] } {
  const seen = (ts: string) => cut === null || Date.parse(ts) <= cut;
  const ended = new Map<string, { failed: boolean; ms: number | null }>();
  for (const event of thread.events) {
    if (event.payload.type !== "tool.completed" || !seen(event.ts)) continue;
    const id = text(event.payload, "tool_use_id");
    const ms = event.payload.duration_ms;
    if (id) ended.set(id, { failed: event.payload.is_error === true, ms: typeof ms === "number" ? ms : null });
  }
  const held = heldFor(thread, approvals, cut);
  const heldCalls = new Set(held.map((request) => request.call_id));
  const nodes: GraphNodeInput[] = [];
  const edges: GraphEdgeInput[] = [];
  // The longest call that finished, which an open one has to outlast to be the bottleneck (T034).
  const longest = Math.max(0, ...[...ended.values()].map((end) => end.ms ?? 0));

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
      edges.push({ from: `${thread.id}:tool:${callId}`, to: `${thread.id}:subagent:${callId}`, label: t("fleet.started"), kind: "spawn" });
    }
  }

  // Calls another hook answered on, which are not drawn as the command that was asked for (#824).
  const rewritten = new Set(
    thread.events
      .filter((event) => event.payload.type === "tool.rewritten" && seen(event.ts))
      .map((event) => text(event.payload, "tool_use_id")),
  );
  for (const event of thread.events) {
    if (event.payload.type !== "tool.requested" || !seen(event.ts)) continue;
    const callId = text(event.payload, "tool_use_id");
    if (!callId) continue;
    const id = `${thread.id}:tool:${callId}`;
    const parent = text(event.payload, "parent_tool_use_id");
    const summary = rewritten.has(callId) ? "" : (text(event.payload, "input_summary")?.trim() ?? "");
    const end = ended.get(callId);
    const waits = !end && heldCalls.has(callId);
    const caption = waits
      ? t("graph.tool.held")
      : !end
      ? t("fleet.stillOpen")
      : `${t(end.failed ? "blockStatus.failed" : "blockStatus.succeeded")}${end.ms === null ? "" : `, ${formatDuration(end.ms)}`}`;
    const tag = summary.split(/\s+/)[0] || (text(event.payload, "tool_name") ?? "tool");
    // Open on a working Thread, on the present, longer than the bound and than every call that
    // finished (T034). The ratio is named only where a finished span exists to divide by.
    const open = !end && cut === null && inFlight(thread.state) && held.length === 0 ? now - Date.parse(event.ts) : 0;
    const bottleneck =
      open > STALL_AFTER_MS && open > longest
        ? {
            flag: "bottleneck" as const,
            alert:
              longest > 0
                ? t("graph.flag.bottleneck", { tag, for: formatElapsed(open), n: Math.round(open / longest) })
                : t("graph.flag.bottleneck.only", { tag, for: formatElapsed(open) }),
          }
        : {};
    nodes.push({
      id,
      thread: thread.id,
      kind: "tool",
      // The first word of what it ran, as the design tags it: `cargo` for `cargo test`.
      tag,
      caption,
      ...bottleneck,
      // Open on a Thread still working is running; on one that stopped, or under a scrubbed
      // playhead, it is only open.
      state: end ? (end.failed ? "failed" : "done")
        : waits ? "waiting"
        : inFlight(thread.state) && cut === null && !heldCalls.has(undefined) ? "running" : "idle",
      cluster,
      at: Date.parse(event.ts),
    });
    // A call a subagent made hangs off that subagent, where one is on the graph.
    const from = parent !== undefined && subagents.has(parent) ? `${thread.id}:subagent:${parent}` : thread.id;
    edges.push({ from, to: id, label: t("fleet.ran"), kind: "calls" });
  }
  return { nodes, edges };
}

/** The requests this window holds for a Thread, which only the present has. */
function heldFor(thread: ThreadView, approvals: api.ApprovalRequest[], cut: number | null): api.ApprovalRequest[] {
  return cut === null
    ? approvals.filter((request) => request.thread_id === thread.id && request.interceptable !== false)
    : [];
}

/**
 * The requests for permission one Thread made, as Trace draws them (spec 010 T025): a node per
 * `permission.requested`, joined to the agent that was asked and to nothing else, because the
 * request names no tool call (T007). Its verdict is the `permission.granted` or `.denied` that
 * carries its `request_id`; an answer that names none closes nothing, since nothing says which
 * request it answered. A request Tervin could only watch is "observed", whatever followed
 * (FR-015). Open, on a Thread waiting on you, it is drawn waiting: a dashed ring and the word,
 * never the attention colour (T066). On the present, a request this window holds for the
 * Thread is an open gate too, and its deadline is read off the request (T035).
 */
function gates(
  thread: ThreadView,
  cluster: string | undefined,
  cut: number | null,
  now: number,
  approvals: api.ApprovalRequest[],
): { nodes: GraphNodeInput[]; edges: GraphEdgeInput[] } {
  const seen = (ts: string) => cut === null || Date.parse(ts) <= cut;
  const answered = new Map<string, string>();
  for (const event of thread.events) {
    if ((event.payload.type !== "permission.granted" && event.payload.type !== "permission.denied") || !seen(event.ts)) {
      continue;
    }
    const id = text(event.payload, "request_id");
    if (id) answered.set(id, event.payload.type);
  }
  const held = new Map(
    (cut === null ? approvals : []).filter((request) => request.thread_id === thread.id).map((request) => [request.id, request]),
  );
  const waiting = cut === null && deckGroup(thread.state) === "waiting";
  const nodes: GraphNodeInput[] = [];
  const edges: GraphEdgeInput[] = [];
  const draw = (requestId: string, at: number, verdict: string | undefined, interceptable: boolean) => {
    const id = `${thread.id}:gate:${requestId}`;
    const request = held.get(requestId);
    // A request the window holds is waiting on you, whatever the Thread's own state says.
    const open = interceptable && verdict === undefined && (waiting || request !== undefined);
    const deadline = open && request ? deadlineKind(request, now) : null;
    nodes.push({
      id,
      thread: thread.id,
      kind: open ? "you" : "gate",
      tag: open ? "Q" : "gate",
      caption: !interceptable
        ? t("graph.gate.observed")
        : verdict === "permission.granted"
          ? t("graph.gate.allowed")
          : verdict === "permission.denied"
            ? t("graph.gate.refused")
            : open
              ? t("graph.gate.open")
              : t("graph.gate.unanswered"),
      state: open ? "waiting" : verdict ? "done" : "idle",
      cluster,
      at,
      ...(deadline && !deadline.open && { flag: "deadline" as const, alert: deadline.why }),
    });
    edges.push(
      open
        ? { from: thread.id, to: id, label: t("fleet.noVerdictYet"), kind: "blocked" }
        : { from: thread.id, to: id, label: t("fleet.deferred"), kind: "gate" },
    );
  };
  const drawn = new Set<string>();
  for (const event of thread.events) {
    if (event.payload.type !== "permission.requested" || !seen(event.ts)) continue;
    const requestId = text(event.payload, "request_id");
    if (!requestId || drawn.has(requestId)) continue;
    drawn.add(requestId);
    draw(requestId, Date.parse(event.ts), answered.get(requestId), event.payload.interceptable !== false);
  }
  for (const request of held.values()) {
    if (!drawn.has(request.id)) draw(request.id, Date.parse(request.created_at), undefined, request.interceptable !== false);
  }
  return { nodes, edges };
}

/**
 * Whether a Thread is stalled, and the sentence (spec 010 T033): working, on the present, and
 * silent for longer than `STALL_AFTER_MS` by its last event of any kind. The sentence blames a
 * tool only while one is open and no request is, because a request open is the Thread waiting
 * on a person, not on nothing. One this window holds a request for is not stalled at all: no
 * event may say so, since Claude Code's sends none while it waits (#851).
 */
function stall(
  thread: ThreadView,
  now: number,
  cut: number | null,
  approvals: api.ApprovalRequest[],
): Pick<GraphNodeInput, "flag" | "alert"> {
  if (cut !== null || deckGroup(thread.state) !== "working" || heldFor(thread, approvals, cut).length > 0) return {};
  const stamps = thread.events.map((event) => Date.parse(event.ts)).filter(Number.isFinite);
  if (stamps.length === 0) return {};
  const quiet = now - Math.max(...stamps);
  if (quiet <= STALL_AFTER_MS) return {};
  const openIds = (asked: string, closed: string[], field: string) => {
    const closedIds = new Set(
      thread.events.filter((event) => closed.includes(event.payload.type)).map((event) => text(event.payload, field)),
    );
    return thread.events.some(
      (event) => event.payload.type === asked && !closedIds.has(text(event.payload, field)),
    );
  };
  const toolOpen = openIds("tool.requested", ["tool.completed"], "tool_use_id");
  const requestOpen = openIds("permission.requested", ["permission.granted", "permission.denied"], "request_id");
  const words = { name: thread.title, for: formatElapsed(quiet) };
  return {
    flag: "stalled",
    alert: toolOpen && !requestOpen ? t("graph.flag.stalled.tool", words) : t("graph.flag.stalled", words),
  };
}

/**
 * The Roles view (spec 010 T039, T040, T058): one circle per stored Role, holding the Threads
 * launched as it. A Thread with no Role, or under one no longer stored, is in no node (R5: no
 * stand-in bucket). Two roles are joined only by the host's handoff receipts between their
 * Threads, counted, and the meter sums each Thread's last turn and says how many reported.
 */
function foldRoles(
  shown: ThreadView[],
  roles: api.Role[],
  costs: Record<string, CostPoint[]>,
  cut: number | null,
): Fleet {
  const members = new Map(roles.map((role) => [role.id, [] as ThreadView[]]));
  const roleOf = new Map<string, string>();
  for (const thread of shown) {
    const id = thread.role?.id;
    if (id !== undefined && members.has(id)) {
      members.get(id)!.push(thread);
      roleOf.set(thread.id, id);
    }
  }
  const nodes: GraphNodeInput[] = roles.map((role) => {
    const mine = members.get(role.id)!;
    const states = mine.map((thread) => stateAt(thread, cut));
    const waiting = states.filter((state) => state === "waiting").length;
    const tags = [...new Set(mine.map((thread) => tagFor(thread.runtimeId)))];
    const turns = mine.flatMap((thread) => {
      const last = (costs[thread.id] ?? []).filter((point) => cut === null || !(point.at > cut)).at(-1);
      return last ? [last.delta] : [];
    });
    return {
      id: `role:${role.id}`,
      kind: "agent",
      tag: tags.length === 0 ? "none" : tags.length === 1 ? tags[0]! : `${tags[0]}+`,
      // Named by its role and its count, "Coder: 2 agents", which the caption already is.
      role: role.name,
      glyph: role.glyph ?? undefined,
      colour: role.colour || undefined,
      caption: [t("graph.role.agents", { n: mine.length }), waiting > 0 && t("graph.role.waiting", { n: waiting })]
        .filter(Boolean)
        .join(" · "),
      state: waiting > 0 ? "waiting" : states.includes("running") ? "running" : "idle",
      meter:
        turns.length === 0
          ? t("graph.meter.none")
          : t("graph.meter.roles", {
              tokens: turns.reduce((sum, n) => sum + n, 0).toLocaleString("en-US"),
              k: turns.length,
              m: mine.length,
            }),
      ...(waiting > 0 && { flag: "waiting" as const, alert: t("graph.flag.waiting", { role: role.name }) }),
    };
  });

  const onGraph = new Map(shown.map((thread) => [thread.id, thread]));
  const pairs = new Map<string, { from: string; to: string; n: number; live: boolean }>();
  for (const thread of shown) {
    for (const event of thread.events) {
      if (event.payload.type !== "handoff.received" || (cut !== null && Date.parse(event.ts) > cut)) continue;
      const source = onGraph.get(text(event.payload, "from_thread") ?? "");
      const from = source && roleOf.get(source.id);
      const to = roleOf.get(thread.id);
      if (!source || !from || !to || from === to) continue;
      const key = `${from}->${to}`;
      const pair = pairs.get(key) ?? { from, to, n: 0, live: false };
      pair.n += 1;
      pair.live ||= cut === null && inFlight(source.state) && inFlight(thread.state);
      pairs.set(key, pair);
    }
  }
  const edges: GraphEdgeInput[] = [...pairs.values()].map((pair) => ({
    from: `role:${pair.from}`,
    to: `role:${pair.to}`,
    label: t("graph.role.handoffs", { n: pair.n }),
    kind: "handoff",
    live: pair.live,
  }));
  return { nodes, edges, clusters: [] };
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

export function deriveFleet({ threads, tasks, specs, runs, view, costs, now, cut, roles, approvals }: FleetInput): Fleet {
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const specById = new Map(specs.map((s) => [s.id, s]));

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
  if (view === "roles") return foldRoles(shown, roles, costs, cut);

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
    // somebody picks, not the absence of a Role (R5). Name and glyph are the Thread's own
    // record (spec 005), so a Role re-drawn or deleted since leaves the node as launched.
    role: thread.role?.name,
    glyph: thread.role?.glyph ?? undefined,
    colour: thread.role?.colour || undefined,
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
    ...stall(thread, now, cut, approvals),
    cluster: clusterOf(thread),
    // The head of its lane in Trace.
    at: firstAt(thread),
  }));

  // Trace alone draws what a Thread did; Threads is one circle per Thread.
  const edges: GraphEdgeInput[] = [];
  if (view === "trace") {
    for (const thread of shown) {
      const calls = toolCalls(thread, clusterOf(thread), cut, now, approvals);
      const asked = gates(thread, clusterOf(thread), cut, now, approvals);
      nodes.push(...calls.nodes, ...asked.nodes);
      edges.push(...calls.edges, ...asked.edges);
    }
  }

  // Handoffs (spec 010 T057): the host's receipt on the Thread a packet was handed to names
  // the Thread it was built from, which is one record naming both ends. Drawn only where both
  // are on the graph and the receipt is by the playhead; the dash travels only while both are
  // in flight under a live playhead. Roles counts them instead (T058).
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
        label: t("fleet.handoff"),
        kind: "handoff",
        live: cut === null && inFlight(source.state) && inFlight(thread.state),
      });
    }
  }

  const used = new Set(nodes.flatMap((node) => (node.cluster ? [node.cluster] : [])));
  const clusters: GraphClusterInput[] = [...used]
    .sort()
    .map((id) => ({ id, label: view === "trace" ? taskById.get(id)!.key : t("fleet.spec", { specById: specById.get(id)!.slug }) }));

  return { nodes, edges, clusters };
}

/** One row of the inspector: a label and its value, or the sentence for its absence. */
export interface InspectorRow {
  label: string;
  value: string;
  /** Drawn in the muted ink: nothing reported it, which is not the same as a value. */
  absent?: boolean;
  /** A swatch beside the value in this colour: the Role row's, in the Role's own (T029). */
  colour?: string;
}

/** A row whose value nothing reported: the sentence, in the muted ink. */
function unreported(label: string): InspectorRow {
  return { label, value: t("graph.inspector.unreported"), absent: true };
}

/**
 * What the inspector says about a node (spec 010 T022, T029), from its Thread, the node
 * `deriveFleet` drew for it, the board's Tasks, the sealed Runs and the held requests, and nothing
 * else. Every absence is a sentence in the muted ink, never a blank.
 */
export function inspectorRows(
  thread: ThreadView,
  node: GraphNodeInput,
  tasks: api.Task[],
  runs: api.SealedRun[],
  approvals: api.ApprovalRequest[] = [],
  now: number = Date.now(),
  cut: number | null = null,
): InspectorRow[] {
  // The flag box: what Tervin noticed, above what was recorded.
  const flagged = node.alert ? [{ label: t("graph.inspector.flag"), value: node.alert }] : [];
  return [...flagged, ...recordRows(thread, node, tasks, runs, approvals, now, cut)];
}

/**
 * The Thread's newest `cost.updated` by the playhead (spec 010 T040): its snapshot's input and
 * output totals and money, and when it said so. Absent fields stay absent, never zero.
 */
function lastReport(thread: ThreadView, cut: number | null) {
  const report = [...thread.events]
    .reverse()
    .find((event) => event.payload.type === "cost.updated" && (cut === null || !(Date.parse(event.ts) > cut)));
  const snapshot = (report?.payload as { snapshot?: Record<string, unknown> } | undefined)?.snapshot;
  if (!report || !snapshot || typeof snapshot !== "object") return undefined;
  const number = (key: string) => {
    const field = snapshot[key];
    return typeof field === "number" && Number.isFinite(field) ? field : undefined;
  };
  return { at: Date.parse(report.ts), input: number("input_tokens"), output: number("output_tokens"), usd: number("total_cost_usd") };
}

/** The Tokens row: "8,410 in  3,902 out, last turn 12s ago" where the report split them, else the meter. */
function tokensRow(thread: ThreadView, node: GraphNodeInput, now: number, cut: number | null): InspectorRow {
  const report = lastReport(thread, cut);
  const parts = [
    report?.input === undefined ? [] : [t("graph.inspector.tokens.in", { n: report.input.toLocaleString("en-US") })],
    report?.output === undefined ? [] : [t("graph.inspector.tokens.out", { n: report.output.toLocaleString("en-US") })],
  ].flat();
  if (report && parts.length > 0) {
    const totals = parts.join("  ");
    return {
      label: t("graph.inspector.tokens"),
      value: Number.isFinite(report.at)
        ? t("graph.inspector.tokens.totals", { totals, ago: formatElapsed((cut ?? now) - report.at) })
        : totals,
    };
  }
  return node.meter === undefined || node.meter === t("graph.meter.none")
    ? { label: t("graph.inspector.tokens"), value: t("graph.meter.none"), absent: true }
    : { label: t("graph.inspector.tokens"), value: node.meter };
}

/** A gate's rows (spec 010 T025): what was asked, the answer that named it, and its deadline. */
function gateRows(thread: ThreadView, node: GraphNodeInput, approvals: api.ApprovalRequest[], now: number): InspectorRow[] {
  const requestId = node.id.slice(`${thread.id}:gate:`.length);
  const asked = thread.events.find(
    (event) => event.payload.type === "permission.requested" && text(event.payload, "request_id") === requestId,
  );
  const answer = thread.events.find(
    (event) =>
      (event.payload.type === "permission.granted" || event.payload.type === "permission.denied") &&
      text(event.payload, "request_id") === requestId,
  );
  const held = approvals.find((request) => request.id === requestId);
  const action = (asked && text(asked.payload, "action")) ?? held?.action;
  // Only an open request is pending: one a rule let through has none recorded and is not waiting.
  const verdict = {
    label: t("graph.inspector.verdict"),
    value: node.caption === t("graph.gate.open") ? t("graph.inspector.ledger.pending") : node.caption,
    ...((node.caption === t("graph.gate.open") || node.caption === t("graph.gate.unanswered")) && { absent: true }),
  };
  const took = asked && answer ? Date.parse(answer.ts) - Date.parse(asked.ts) : NaN;
  const authority = answer && text(answer.payload, "authority");
  return [
    action ? { label: t("graph.inspector.action"), value: action } : unreported(t("graph.inspector.action")),
    verdict,
    ...(authority ? [{ label: t("graph.inspector.authority"), value: authority }] : []),
    ...(Number.isFinite(took) ? [{ label: t("graph.inspector.answered"), value: formatDuration(took) }] : []),
    ...(held ? [{ label: t("graph.inspector.deadline"), value: deadlineKind(held, now).word }] : []),
  ];
}

function recordRows(
  thread: ThreadView,
  node: GraphNodeInput,
  tasks: api.Task[],
  runs: api.SealedRun[],
  approvals: api.ApprovalRequest[],
  now: number,
  cut: number | null,
): InspectorRow[] {
  if (node.kind === "gate" || node.kind === "you") return gateRows(thread, node, approvals, now);
  if (node.kind === "tool") {
    const request = thread.events.find(
      (event) =>
        event.payload.type === "tool.requested" &&
        `${thread.id}:tool:${String(event.payload.tool_use_id)}` === node.id,
    );
    const asked = request && text(request.payload, "input_summary");
    const rewritten = thread.events.some(
      (e) =>
        e.payload.type === "tool.rewritten" &&
        e.payload.tool_use_id === request?.payload.tool_use_id &&
        (cut === null || Date.parse(e.ts) <= cut),
    );
    const command = asked && rewritten ? t("graph.inspector.command.asked", { command: asked }) : asked;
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
  const ran = elapsed(thread, now, cut);
  const usd = lastReport(thread, cut)?.usd;
  return [
    { label: t("graph.inspector.runtime"), value: thread.runtimeId },
    { label: t("graph.inspector.state"), value: thread.state.replace(/_/g, " ") },
    thread.role
      ? { label: t("graph.inspector.role"), value: thread.role.name, colour: thread.role.colour || undefined }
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
    tokensRow(thread, node, now, cut),
    ran === undefined ? unreported(t("graph.inspector.elapsed")) : { label: t("graph.inspector.elapsed"), value: ran },
    // Money only where the runtime priced the work: tokens alone are never "$0.00".
    usd === undefined
      ? unreported(t("graph.inspector.cost"))
      : { label: t("graph.inspector.cost"), value: t("graph.inspector.cost.usd", { usd: usd.toFixed(2) }) },
    sealed
      ? { label: t("graph.inspector.ledger"), value: sealed.hash }
      : { label: t("graph.inspector.ledger"), value: t("graph.inspector.ledger.pending"), absent: true },
  ];
}

/**
 * What the inspector says about a role in the Roles view (spec 010 T039, D:1178-1184): how many
 * Threads were launched as it, its stored default mode, and its tokens last turn.
 */
export function roleRows(role: api.Role, node: GraphNodeInput): InspectorRow[] {
  return [
    ...(node.alert ? [{ label: t("graph.inspector.flag"), value: node.alert }] : []),
    { label: t("graph.inspector.agents"), value: node.caption },
    { label: t("graph.inspector.mode"), value: role.default_mode.replace(/_/g, " ") },
    node.meter === t("graph.meter.none")
      ? { label: t("graph.inspector.tokens"), value: t("graph.meter.none"), absent: true }
      : { label: t("graph.inspector.tokens"), value: node.meter ?? t("graph.meter.none") },
  ];
}
