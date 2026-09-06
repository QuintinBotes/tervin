/**
 * The dock's one hook: the fleet as a picture, and the honest absence of its edges.
 *
 * **Phase 2 reports no edges at all, and that is the answer rather than a gap.** An edge
 * on this graph is a handoff or a dispatch that a runtime actually reported, and nothing
 * in the event vocabulary carries one yet: `thread_handoff` builds a briefing that lands
 * in a composer, and whether the person sent it is not something Tervin observed. Two
 * Threads under one project are not joined because they share a directory, and a Thread
 * started from another's briefing is not joined because its first prompt looks like one.
 * So `edges` is empty, the dock draws "No handoffs recorded" where the design draws them,
 * and phase 3 is where a reported handoff first has somewhere to come from.
 *
 * The Timeline beside it is the opposite case: those events are real, they are on the
 * Threads already, and the playhead re-renders the graph as of the moment under it.
 */

import { useCallback, useMemo, useState } from "react";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { deckGroup } from "../../lib/threadstate";
import { formatElapsed } from "../../lib/time";
import type { GraphNodeInput, GraphNodeState, GraphView } from "../../design/glow/graph-layout";
import type { TimelineEvent, TimelineEventKind, TimelineSpeed } from "../../design/glow/Timeline";

/**
 * How many tick labels the track carries.
 *
 * Six, which is the Timeline's own contract: it draws whatever it is handed and the design
 * draws six. Fewer leaves the track unreadable at its right end and more crowds the mono.
 */
const TICKS = 6;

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

/** The four node states the layout draws, from the partition every surface groups by. */
function nodeState(thread: ThreadView): GraphNodeState {
  const group = deckGroup(thread.state);
  if (group === "working") return "running";
  if (group === "waiting") return "waiting";
  if (group === "done") return "done";
  // A failed Thread is drawn as idle rather than given a state of its own: the graph has
  // four and none of them is failure, and borrowing `running` to get a colour would be a
  // picture claiming a stopped agent is still going.
  return "idle";
}

/**
 * Which of the Timeline's five kinds an event is, or null where it is none of them.
 *
 * Nothing is mapped by resemblance. `plan.proposed` is not an approval, because nothing
 * is held on it; `tool.requested` is, because that is the event a permission request is
 * raised from. Everything else in the vocabulary is a message, a heartbeat or a state
 * change, and putting it on a five-kind track would be inventing a milestone.
 */
function kindOf(type: string): TimelineEventKind | null {
  if (type === "thread.started" || type === "user.prompted") return "start";
  if (type === "tool.requested") return "approval";
  if (type === "thread.completed") return "completion";
  if (type === "thread.failed") return "failure";
  return null;
}

export function useFleet() {
  const threads = useWorkspace((s) => s.threads);
  const setActiveThread = useWorkspace((s) => s.setActiveThread);
  const setSurface = useWorkspace((s) => s.setSurface);

  const [view, setView] = useState<GraphView>("threads");
  /**
   * Whether the playhead follows the present.
   *
   * Two controls and one fact: Auto-follow above the graph and Live on the track are the
   * same boolean, because a playhead parked in the past over a graph that kept moving is
   * two views of two different moments side by side.
   */
  const [live, setLive] = useState(true);
  const [position, setPosition] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<TimelineSpeed>(1);

  const rows = useMemo(() => Object.values(threads), [threads]);

  /**
   * Every event the stored Threads carry, in one ordered list with its own bounds.
   *
   * Bounds from the events rather than from a clock, because the track has to be readable
   * on a window opened over a session that ended an hour ago: a right edge pinned to
   * `Date.now()` would squeeze an entire run into the first pixel of it.
   */
  const trace = useMemo(() => {
    const stamped: { at: number; kind: TimelineEventKind }[] = [];
    for (const thread of rows) {
      for (const event of thread.events) {
        const kind = kindOf(event.payload.type);
        if (!kind) continue;
        const at = Date.parse(event.ts);
        // An unparseable stamp has no place on a track: there is nowhere honest to put it
        // and a zero would draw it at the beginning of the run.
        if (!Number.isFinite(at)) continue;
        stamped.push({ at, kind });
      }
    }
    stamped.sort((a, b) => a.at - b.at);
    const first = stamped[0]?.at ?? 0;
    const last = stamped[stamped.length - 1]?.at ?? 0;
    return { stamped, first, span: Math.max(0, last - first) };
  }, [rows]);

  const events: TimelineEvent[] = trace.stamped.map((event) => ({
    // A run with no measurable span is one moment, and every mark on it belongs at the
    // end rather than spread across a track that stands for no time at all.
    t: trace.span > 0 ? (event.at - trace.first) / trace.span : 1,
    kind: event.kind,
    at: formatElapsed(event.at - trace.first),
  }));

  // One label where the track stands for no elapsed time at all, because six copies of
  // the same moment is six labels saying one thing and, under a key of its own text, one
  // label drawn six times.
  const ticks =
    trace.span > 0
      ? Array.from({ length: TICKS }, (_, i) => formatElapsed((trace.span * i) / (TICKS - 1)))
      : [formatElapsed(0)];

  /**
   * The moment under the playhead, as a wall clock.
   *
   * Blank where nothing has been recorded, because a clock over an empty track would be
   * naming a moment nothing happened at.
   */
  const stamp =
    trace.stamped.length === 0
      ? ""
      : new Date(trace.first + trace.span * position).toLocaleTimeString();

  /**
   * The graph as of the playhead: a Thread that had not started yet is not on it.
   *
   * Replay by re-rendering rather than by animating between two pictures, which is what
   * makes a scrubbed graph the same object as a live one: the nodes are filtered by
   * whether their first event is behind the playhead, and nothing else changes.
   */
  const cut = trace.first + trace.span * position;
  const nodes: GraphNodeInput[] = rows
    .filter((thread) => {
      if (live || trace.stamped.length === 0) return true;
      const first = thread.events.map((event) => Date.parse(event.ts)).find(Number.isFinite);
      return first === undefined || first <= cut;
    })
    .map((thread) => ({
      id: thread.id,
      tag: tagFor(thread.runtimeId),
      // The role a node is drawn in, and `custom` for every one of them until phase 3
      // gives a Thread a role: picking one off a runtime id would be Tervin inventing the
      // fact the colour draws.
      role: "custom",
      caption: thread.title,
      state: nodeState(thread),
    }));

  const onNodeClick = useCallback(
    (id: string) => {
      setActiveThread(id);
      setSurface("agents");
    },
    [setActiveThread, setSurface],
  );

  return {
    view,
    onView: (id: string) => setView(id === "roles" ? "roles" : "threads"),
    viewOptions: [
      { id: "threads", label: "Threads" },
      { id: "roles", label: "Roles" },
    ],
    nodes,
    onNodeClick,
    /** Empty, always, in phase 2. The sentence beside the graph is why. */
    edges: [],
    clusters: [],
    /** The one sentence the design's edge layer is replaced by until a handoff is reported. */
    noEdges: "No handoffs recorded",
    live,
    onLive: () => setLive(true),
    autoFollow: live,
    onAutoFollow: setLive,
    autoFollowLabel: "Auto-follow",
    onResetView: () => {
      setView("threads");
      setPosition(1);
      setLive(true);
    },
    events,
    ticks,
    stamp,
    position,
    onScrub: (next: number) => {
      setPosition(next);
      // Scrubbing is the act that takes the playhead off the present. Leaving Live on
      // would put a graph of now under a playhead in the past.
      setLive(false);
    },
    playing,
    onPlayPause: () => setPlaying((was) => !was),
    speed,
    onSpeed: setSpeed,
  };
}
