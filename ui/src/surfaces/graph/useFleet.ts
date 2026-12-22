/**
 * The agent graph's one hook: the fleet as a picture, and the honest absence of its edges.
 *
 * Read by the Graph surface, once, for its Agents view and its timeline, and by the
 * Terminal's preview while that is open and on screen (spec 010 T069 and T070).
 *
 * **An edge is drawn only from an event that named both of its ends** (`fleet.ts`): a tool
 * call and its agent, a subagent and the call that started it. Two Threads under one project
 * or one Task are not joined because they share it, and a Thread started from another's
 * packet is not joined because its first prompt looks like one: the host's receipt is the
 * record, and the inspector's Handoffs row says what it holds (spec 010 T031).
 *
 * The Timeline beside it is the opposite case: those events are real, they are on the
 * Threads already, and the playhead re-renders the graph as of the moment under it.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "../../lib/api";
import { historyRead, useWorkspace, type FleetView } from "../../lib/store";
import { t } from "../../lib/strings";
import { inFlight } from "../../lib/threadstate";
import { formatElapsed } from "../../lib/time";
import type { TimelineEvent, TimelineEventKind, TimelineSpeed } from "../../design/tervin/Timeline";
import { deriveFleet, inspectorRows, roleRows } from "./fleet";

/**
 * How many tick labels the track carries at most.
 *
 * Six, which is the design's: fewer leaves a long track unreadable at its right end and more
 * crowds the mono. A run shorter than five seconds has one tick per whole second instead,
 * because six evenly spaced labels over 700ms are six copies of "0s" (spec 010 T042).
 */
const TICKS = 6;

/**
 * How much of the trace one second of playback covers at 1x, as a fraction.
 *
 * Six thousandths, the design's own rate (D:593, spec 010 T043): a whole replay takes about
 * 167 seconds at 1x, 83 at 2x and 42 at 4x. Long enough that a run with many Threads can be
 * followed node by node at 1x, which is what the slow speed is for, and the faster two are
 * there for the rest. It must not be the trace's own wall-clock length: a session that ran
 * for forty minutes would take forty minutes to watch.
 */
const TRACE_PER_SECOND = 0.006;

/**
 * How often the playhead is advanced while it is playing, in milliseconds.
 *
 * Fifty, which is twenty steps a second: below the rate at which a moving playhead reads
 * as stepping, and far above the rate at which the graph under it changes. This is a
 * transport rather than an animation, and it exists only while `playing` is true, so a
 * dock nobody is replaying has no timer at all.
 */
const PLAY_TICK_MS = 50;

/** Past this, a scrub is the present: the right edge's last half-percent, the design's 0.995. */
const LIVE_EDGE = 0.995;

/**
 * How many sealed Runs are read to find which Task launched which Thread.
 *
 * 200, the most `run_list` answers in one read (`list_runs` in `crates/tervin-app/src/work.rs`
 * refuses a limit outside 1..=200), newest first. A Thread whose launch is older than that
 * page draws no Task box, which is an absence and not a wrong join.
 */
const RUN_LIST_LIMIT = 200;

/**
 * How often the Threads view's elapsed captions are redrawn, in milliseconds (spec 010 T038).
 *
 * One second, the resolution they are shown at, as the Agents surface's own clock. It runs only
 * while some Thread is in flight and this hook is mounted, so a graph of finished Threads, or no
 * graph on screen, has no timer at all. A clock and not an animation.
 */
const TICK_MS = 1000;

/**
 * Which of the Timeline's five kinds an event is, or null where it is none of them.
 *
 * Nothing is mapped by resemblance. A permission request is the approval, because that is
 * the event something is held on; a tool call is not one (spec 010 T042), and drawing every
 * call as a request put gates on the track that never happened. A handoff is the host's
 * receipt for a packet it handed over (T045), and never a prompt that reads like one.
 * Everything else in the vocabulary is a message, a heartbeat or a state change, and putting
 * it on a five-kind track would be inventing a milestone.
 */
function kindOf(type: string): TimelineEventKind | null {
  if (type === "thread.started" || type === "user.prompted") return "start";
  if (type === "handoff.received") return "handoff";
  if (type === "permission.requested") return "approval";
  if (type === "thread.completed") return "completion";
  if (type === "thread.failed") return "failure";
  return null;
}

/**
 * `fixedView` is the preview's: it is one circle per Thread whichever view the Graph surface
 * was left on, and the surface's own view is the store's.
 */
export function useFleet(fixedView?: FleetView) {
  const threads = useWorkspace((s) => s.threads);
  const costs = useWorkspace((s) => s.costPoints);
  // Trace is where the view opens (spec 010 T018): the order things happened is the first
  // question a person brings to a picture of agents. The store's since T023, with the node
  // chosen on it, because Open's toast brings the reader back to both from another surface.
  const storedView = useWorkspace((s) => s.fleetView);
  const view = fixedView ?? storedView;
  const selected = useWorkspace((s) => s.fleetSelection);
  const setFleetView = useWorkspace((s) => s.setFleetView);
  const setFleetSelection = useWorkspace((s) => s.setFleetSelection);
  const setActiveThread = useWorkspace((s) => s.setActiveThread);
  const setSurface = useWorkspace((s) => s.setSurface);
  const showGraph = useWorkspace((s) => s.showGraph);
  const pushToast = useWorkspace((s) => s.pushToast);
  const approvals = useWorkspace((s) => s.pendingApprovals);
  const setAgentsRoleFilter = useWorkspace((s) => s.setAgentsRoleFilter);

  /**
   * Whether the playhead follows the present. One control: Live on the track. Auto-follow
   * above the graph was the same boolean twice and left with the dock's band (T018).
   */
  // A Replay (spec 017 US4) is the Graph surface's; the preview never plays one.
  const replay = useWorkspace((s) => (fixedView ? null : s.fleetReplay));
  const endReplay = useWorkspace((s) => s.endReplay);
  const [live, setLive] = useState(!replay);
  const [position, setPosition] = useState(replay ? 0 : 1);
  const [playing, setPlaying] = useState(replay !== null);
  // A second Replay while the surface is open starts from zero again.
  useEffect(() => {
    if (!replay) return;
    setPosition(0);
    setLive(false);
    setPlaying(true);
  }, [replay]);
  // The present ends a Replay, however the playhead got there: Live, a scrub to the right
  // edge, or the end of the track. Read from the store rather than the render, so the
  // effect cannot end a Replay pressed in the same commit.
  useEffect(() => {
    if (live && !fixedView && useWorkspace.getState().fleetReplay) endReplay();
  }, [live, fixedView, endReplay]);
  // Reset is a new key for the canvas and nothing else (spec 010 T021): it used to put the
  // view, the playhead and Live back too, which are three choices the reader made.
  const [resetKey, setResetKey] = useState(0);
  // The scale the canvas last drew, so Reset can say what it will leave.
  const [zoom, setZoom] = useState<number | null>(null);
  const [speed, setSpeed] = useState<TimelineSpeed>(1);

  /**
   * The playhead moving, which is the whole of what Play claims.
   *
   * Written because the control was there and the track was not moving: the glyph swapped
   * to Pause, the reader watched, and nothing happened. A button whose label says the
   * playhead is running while it stands still is an affirmative claim the product cannot
   * honour, which is the one kind of defect the honesty rule names outright.
   *
   * It stops at the end rather than wrapping, and it turns itself off there, so the
   * control goes back to Play and the reader is not left with a Pause over a playhead that
   * has nothing left to do; the end of the track is the present, so it is Live there.
   */
  useEffect(() => {
    if (!playing) return;
    const handle = setInterval(() => {
      setPosition((was) => Math.min(1, was + (TRACE_PER_SECOND * speed * PLAY_TICK_MS) / 1000));
      // The playhead is somewhere the reader put it rather than the present, for the same
      // reason a scrub is: a graph of now under a playhead in the past is two moments side
      // by side.
      setLive(false);
    }, PLAY_TICK_MS);
    return () => clearInterval(handle);
  }, [playing, speed]);
  // Reaching the end is the present again (D:593): playback stops there and is Live.
  useEffect(() => {
    if (!playing || position < 1) return;
    setPlaying(false);
    setLive(true);
  }, [playing, position]);

  const rows = useMemo(
    () => Object.values(threads).filter((thread) => !replay || thread.id === replay.thread),
    [threads, replay],
  );

  /**
   * The board's Tasks and Specs, the stored Roles and the sealed Runs: what a Task or Spec box
   * and a role's glyph are drawn from.
   *
   * Read when the graph mounts and again when any Thread's state changes, which is when a
   * launch or a run can have been recorded; no timer. Each read stands alone, so one that
   * fails leaves the last answer it gave, and the graph draws no box rather than an error.
   */
  const [work, setWork] = useState<{
    tasks: api.Task[];
    specs: api.SpecSummary[];
    runs: api.SealedRun[];
    roles: api.Role[];
  }>({ tasks: [], specs: [], runs: [], roles: [] });
  /**
   * A stored Thread's events, read through `thread_events` once per Thread (spec 010 T046), so
   * a window relaunched over finished work draws its track. Only on the Graph surface: the
   * preview draws no track and loads none. Never per render, and never making it active.
   */
  const loadThreadEvents = useWorkspace((s) => s.loadThreadEvents);
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (fixedView) return;
    for (const thread of rows) {
      if (historyRead(thread) || asked.current.has(thread.id)) continue;
      asked.current.add(thread.id);
      // A read that fails leaves the row as it was: a node with an empty track, as before.
      loadThreadEvents(thread.id).catch(() => {});
    }
  }, [fixedView, rows, loadThreadEvents]);

  const states = rows.map((thread) => `${thread.id}:${thread.state}`).sort().join(" ");
  useEffect(() => {
    let gone = false;
    const keep = (patch: Partial<typeof work>) => {
      if (!gone) setWork((was) => ({ ...was, ...patch }));
    };
    api.taskList().then((cards) => keep({ tasks: cards.map((card) => card.task) }), () => {});
    api.specList().then((specs) => keep({ specs }), () => {});
    api.runList({ limit: RUN_LIST_LIMIT }).then((runs) => keep({ runs }), () => {});
    api.roleList().then((views) => keep({ roles: views.map((view) => view.role) }), () => {});
    return () => {
      gone = true;
    };
  }, [states]);

  /**
   * The milestones the stored Threads carry, in one ordered list, and the bounds of every
   * event they carry.
   *
   * Bounds from the events rather than from a clock, because the track has to be readable
   * on a window opened over a session that ended an hour ago: a right edge pinned to
   * `Date.now()` would squeeze an entire run into the first pixel of it. From every event
   * and not only the milestones, because the playhead cuts reads and patches too (spec 053's
   * overlay) and one recorded after the last milestone has to be somewhere it can reach.
   */
  const trace = useMemo(() => {
    const stamped: { at: number; kind: TimelineEventKind }[] = [];
    let first = Infinity;
    let last = -Infinity;
    for (const thread of rows) {
      for (const event of thread.events) {
        const at = Date.parse(event.ts);
        // An unparseable stamp has no place on a track: there is nowhere honest to put it
        // and a zero would draw it at the beginning of the run.
        if (!Number.isFinite(at)) continue;
        first = Math.min(first, at);
        last = Math.max(last, at);
        const kind = kindOf(event.payload.type);
        if (kind) stamped.push({ at, kind });
      }
    }
    stamped.sort((a, b) => a.at - b.at);
    const recorded = first <= last;
    return {
      stamped,
      recorded,
      first: recorded ? first : 0,
      span: recorded ? last - first : 0,
    };
  }, [rows]);

  const events: TimelineEvent[] = trace.stamped.map((event) => ({
    // A run with no measurable span is one moment, and every mark on it belongs at the
    // end rather than spread across a track that stands for no time at all.
    t: trace.span > 0 ? (event.at - trace.first) / trace.span : 1,
    kind: event.kind,
    at: formatElapsed(event.at - trace.first),
  }));

  // One tick per whole second the track spans, up to six: evenly spaced, so on a short run
  // each falls on the second it names, and a run under a second is the one label "0s".
  const tickCount = Math.min(TICKS, Math.floor(trace.span / 1000) + 1);
  const ticks =
    tickCount > 1
      ? Array.from({ length: tickCount }, (_, i) => formatElapsed((trace.span * i) / (tickCount - 1)))
      : [formatElapsed(0)];

  /**
   * The moment under the playhead, as a wall clock, and how far into the run it is (spec 010
   * T044): the readout is what the slot shows, and the clock is its title.
   *
   * Both blank where nothing has been recorded, because a clock over an empty track would be
   * naming a moment nothing happened at. On the present the readout is the whole span so far,
   * wherever the last scrub left `position`.
   */
  const at = live ? 1 : position;
  const stamp = trace.recorded ? new Date(trace.first + trace.span * at).toLocaleTimeString() : "";
  const span = formatElapsed(trace.span);
  const readout = !trace.recorded
    ? ""
    : live
      ? t("graph.readout.live", { span })
      : t("graph.readout.at", { at: formatElapsed(trace.span * position), span });
  /**
   * Where a Thread's first event in this window is not its start, the track does not begin
   * where that run did, and its left edge says from when it was recorded instead.
   */
  const unstarted = rows
    .map((thread) => thread.events.find((event) => Number.isFinite(Date.parse(event.ts))))
    .filter((first) => first && first.payload.type !== "thread.started")
    .map((first) => Date.parse(first!.ts));
  const gap =
    unstarted.length > 0
      ? t("graph.track.gap", { time: new Date(Math.min(...unstarted)).toLocaleTimeString() })
      : null;

  /**
   * The graph as of the playhead: a Thread that had not started yet is not on it.
   *
   * Replay by re-rendering rather than by animating between two pictures, which is what
   * makes a scrubbed graph the same object as a live one. `deriveFleet` is the whole of what
   * is on it.
   */
  const cut = live || !trace.recorded ? null : trace.first + trace.span * position;
  const activity = rows.some((thread) => inFlight(thread.state));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!activity) return;
    // Read again as the clock starts, rather than left at whatever it was when the graph mounted.
    setNow(Date.now());
    const handle = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(handle);
  }, [activity]);
  const derived = deriveFleet({ threads: rows, ...work, view, costs, now, cut, approvals });

  /**
   * The view's filter (spec 010 T037): Trace keeps what Tervin flagged, and Threads and Roles
   * keep what waits on you. It dims the rest rather than removing it, so the picture keeps its
   * shape and a dimmed node is still there to be read.
   */
  const [filtered, setFiltered] = useState(false);
  const kept = (node: (typeof derived.nodes)[number]) => (view === "trace" ? Boolean(node.flag) : node.state === "waiting");
  // The flag row (T036): collapsed until pressed, and absent with nothing flagged.
  const [alertsOpen, setAlertsOpen] = useState(false);

  /**
   * The node the inspector is open on (spec 010 T022). A click opens it in place, where it used
   * to make the Thread active and leave for Agents; a second click, Close or a change of view
   * shuts it. A node the playhead has taken off the graph has no inspector either, so the
   * sheet never describes something the picture does not show.
   */
  const nodes = derived.nodes.map((node) => ({
    ...node,
    ...(node.id === selected && { selected: true }),
    ...(filtered && !kept(node) && { dim: true }),
  }));
  const picked = nodes.find((node) => node.selected);
  const pickedThread = picked && rows.find((thread) => thread.id === picked.thread);
  // A node of the Roles view is a stored Role and belongs to no one Thread.
  const pickedRole = picked && work.roles.find((role) => `role:${role.id}` === picked.id);
  const inspector = pickedRole
    ? { title: `${pickedRole.name} · ${picked.caption}`, rows: roleRows(pickedRole, picked) }
    : picked && pickedThread
      ? {
          // A tool by what it ran, a request by its verdict, a subagent by what its runtime
          // called it, an agent by its Thread.
          title:
            picked.kind === "tool"
              ? picked.tag
              : picked.kind === "gate" || picked.kind === "you"
                ? t("graph.inspector.request", { verdict: picked.caption })
                : picked.id === pickedThread.id
                  ? pickedThread.title
                  : picked.caption,
          rows: inspectorRows(pickedThread, picked, work.tasks, work.runs, approvals, now, cut),
        }
      : null;
  // In the Threads view a node is a Thread, and choosing it also makes it the window's active
  // one (D:1092); shutting the inspector does not undo that (T023).
  const onNodeClick = useCallback(
    (id: string) => {
      if (view === "threads" && selected !== id) setActiveThread(id);
      setFleetSelection(selected === id ? null : id);
    },
    [view, selected, setActiveThread, setFleetSelection],
  );

  /**
   * Open (spec 010 T023): the one way off the picture. The Thread becomes active and the
   * window goes to Agents, and the toast says where it went and offers the way back, to the
   * Threads view with this node chosen. Surface ids are `SURFACES`' own.
   */
  const follow = (surface: "agents" | "terminal") => {
    if (!pickedThread) return;
    const id = pickedThread.id;
    setActiveThread(id);
    setSurface(surface);
    pushToast({
      text: t("graph.follow", { name: pickedThread.title }),
      tone: "info",
      action: {
        label: t("graph.follow.back"),
        onSelect: () => {
          setFleetView("threads");
          setFleetSelection(id);
          showGraph("agents");
        },
      },
    });
  };
  const onOpen = () => follow("agents");
  // Trace offers Open; the Threads view offers the Thread in the Terminal, or its full trail on
  // Agents (D:1124-1127). Each makes it active and says so in the same toast.
  const actions = pickedRole
    ? [
        {
          // The Agents surface narrowed to the Threads launched as this Role (T041).
          label: t("graph.inspector.filter"),
          onSelect: () => {
            setAgentsRoleFilter({ id: pickedRole.id, name: pickedRole.name });
            setSurface("agents");
          },
        },
      ]
    : view === "threads"
      ? [
          { label: t("graph.inspector.terminal"), onSelect: () => follow("terminal") },
          { label: t("graph.inspector.trail"), onSelect: onOpen },
        ]
      : [{ label: t("graph.inspector.open"), onSelect: onOpen }];
  const flagged = nodes.filter((node) => node.flag && node.alert);

  return {
    view,
    onView: (id: string) => setFleetView(id === "roles" || id === "threads" ? id : "trace"),
    inspector,
    inspectorLabel: t("graph.inspector.label"),
    closeLabel: t("graph.inspector.close"),
    actions,
    onCloseInspector: () => setFleetSelection(null),
    viewLabel: t("graph.view.label"),
    viewOptions: (["trace", "threads", "roles"] as const).map((id) => ({
      id,
      label: t(`graph.view.${id}`),
      tip: t(`graph.view.${id}.tip`),
    })),
    nodes,
    onNodeClick,
    alerts: flagged.map((node) => ({ id: node.id, flag: node.flag!, text: node.alert! })),
    alertsLabel: t(`graph.alerts.${view}`, { n: flagged.length }),
    alertsOpen,
    onAlerts: () => setAlertsOpen((was) => !was),
    onAlert: (id: string) => setFleetSelection(id),
    legend: work.roles.map((role) => ({ id: role.id, name: role.name, glyph: role.glyph })),
    legendLabel: t("graph.legend.label"),
    note: t(`graph.note.${view}`),
    filtered,
    onFilter: () => setFiltered((was) => !was),
    filterLabel:
      view === "trace"
        ? filtered
          ? t("graph.filter.trace.on", { n: flagged.length })
          : t("graph.filter.trace")
        : filtered
          ? t("graph.filter.waiting.on")
          : t("graph.filter.waiting"),
    filterTip: t(`graph.filter.${view}.tip`),
    edges: derived.edges,
    clusters: derived.clusters,
    live,
    /**
     * Whether the fleet is doing anything, which is what the two Live pills pulse on.
     *
     * `live` beside it is the playhead's mode and is true of an empty dock, so the pill
     * used to loop over "No agents running" and the sentence that stood where edges would be. The first
     * end-to-end run under the v3 shell is what found it: the screenshot harness finishes
     * every animation before it captures a frame, and an infinite one refuses.
     *
     * `inFlight` rather than a predicate of this hook's own, because `useThreads` asks the
     * same question of the same Threads to decide whether its ages clock runs.
     */
    activity,
    onLive: () => setLive(true),
    resetLabel: t("graph.reset"),
    resetTitle: zoom === null ? t("graph.reset") : t("graph.reset.from", { zoom }),
    resetKey,
    onZoom: setZoom,
    onResetView: () => setResetKey((key) => key + 1),
    events,
    /** The moment under the playhead, or null on the present: the Code view's overlay cuts at it too. */
    cut,
    /** The right edge's marks: each Thread whose oldest tool calls were too many to load, by name. */
    ends: rows.filter((thread) => thread.eventsCut).map((thread) => t("graph.track.cut", { title: thread.title })),
    ticks,
    readout,
    stampTitle: stamp,
    gap,
    position,
    onScrub: (next: number) => {
      setPosition(next);
      // Scrubbing is the act that takes the playhead off the present. Leaving Live on
      // would put a graph of now under a playhead in the past; a scrub to the right edge is
      // the present asked for (D:610), within the five thousandths a hand cannot hit.
      setLive(next > LIVE_EDGE);
    },
    playing,
    onPlayPause: () => {
      setPlaying((was) => {
        // Pressing Play at the end starts again from the beginning rather than doing
        // nothing: a control that is live and, pressed, changes nothing is the silent
        // control this design system rejects, and there is nowhere forward to go.
        if (!was && position >= 1) setPosition(0);
        return !was;
      });
    },
    speed,
    onSpeed: setSpeed,
  };
}
