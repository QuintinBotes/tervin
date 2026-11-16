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
import type { ThreadView } from "../../lib/store";
import { t } from "../../lib/strings";
import { deckGroup } from "../../lib/threadstate";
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
  roles: api.Role[];
  runs: api.SealedRun[];
  view: GraphView;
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

/** The first recorded moment of a Thread, or undefined where none parses. */
function firstAt(thread: ThreadView): number | undefined {
  return thread.events.map((event) => Date.parse(event.ts)).find(Number.isFinite);
}

export function deriveFleet({ threads, tasks, roles, runs, cut }: FleetInput): Fleet {
  const taskById = new Map(tasks.map((t) => [t.id, t]));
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
    caption: thread.title,
    state: nodeState(thread),
    cluster: taskOf.get(thread.id)?.id,
  }));

  const used = new Set(nodes.flatMap((node) => (node.cluster ? [node.cluster] : [])));
  const clusters: GraphClusterInput[] = [...used]
    .sort()
    .map((id) => ({ id, label: taskById.get(id)!.key }));

  return { nodes, edges: [], clusters };
}

/** One row of the inspector: a label and its value, or the sentence for its absence. */
export interface InspectorRow {
  label: string;
  value: string;
  /** Drawn in the muted ink: nothing reported it, which is not the same as a value. */
  absent?: boolean;
}

/**
 * What the inspector says about an agent node (spec 010 T022), from the Thread and the node
 * `deriveFleet` drew for it and nothing else. Every absence is a sentence, never a blank.
 * T029 adds the rows a tool and a gate carry.
 */
export function inspectorRows(thread: ThreadView, node: GraphNodeInput, clusters: GraphClusterInput[]): InspectorRow[] {
  const task = clusters.find((cluster) => cluster.id === node.cluster)?.label;
  return [
    { label: t("graph.inspector.runtime"), value: thread.runtimeId },
    { label: t("graph.inspector.state"), value: thread.state.replace(/_/g, " ") },
    thread.role
      ? { label: t("graph.inspector.role"), value: thread.role.name }
      : { label: t("graph.inspector.role"), value: t("graph.inspector.role.none"), absent: true },
    task
      ? { label: t("graph.inspector.task"), value: task }
      : { label: t("graph.inspector.task"), value: t("graph.inspector.task.none"), absent: true },
  ];
}
