/**
 * Tervin Deck: every agent and what it is doing, and every task Tervin is doing itself.
 *
 * One row per Thread, under a heading per state group, and one row per task under a
 * heading of their own at the bottom — `spec_file.md:57` asks this surface for "active
 * agents **and background work**", and a task is the background work: not a Thread,
 * not a Block, no conversation and no pane. The point of the Deck is that all of it
 * stays visible without taking over the workspace, so rows are dense and carry no
 * decoration.
 *
 * The groups used to be a sort key: rows were ordered by a private `rank` and the
 * boundaries between waiting, working and finished work were left for the reader to
 * find. That is a worse version of the same information — the eye has to count the
 * rows to answer "how many are waiting on me", which is the question the Deck exists
 * for. Headings say it, and say it from the same derivation the top bar's waiting
 * chip counts with, so the two cannot disagree.
 */

import { Fragment, useEffect, useState } from "react";
import type * as api from "../lib/api";
import { useKeymap, useWorkspace } from "../lib/store";
import { deckGroup, threadStatus, type DeckGroup, type Tone } from "../lib/threadstate";
import { placementNote } from "../lib/placement";
import { abbreviatePath } from "./ThreadPanel";

/**
 * The groups the Deck draws, in the order it draws them.
 *
 * Ordered by how soon a reader has to do something about it. Waiting first because it
 * is the only group asking a question. Working next because it is the only one still
 * changing. Failed sits below both — a failure has already happened and will not move
 * while you read it — which is a change from the old `rank`, where failures sorted
 * above running work and pushed live output down the list on every stopped Thread.
 *
 * "Idle or unknown" is two words for the honest reason: `unknown` is a first-class
 * state, not an absence of one, and a heading that called it idle would claim Tervin
 * knows a Tier 3 agent is doing nothing when what it knows is that it cannot tell.
 */
const GROUPS: { id: DeckGroup; heading: string }[] = [
  { id: "waiting", heading: "Waiting on you" },
  { id: "working", heading: "Working" },
  { id: "failed", heading: "Failed" },
  { id: "done", heading: "Done" },
  { id: "idle", heading: "Idle or unknown" },
];

/**
 * How deep the Deck's group headings sit.
 *
 * Two, because the Deck is a region inside the surface rather than the page: level one
 * belongs to whatever names the window, and a rotor list that opened at level one on
 * "Waiting on you" would say the Deck is the top of the document. The headings are drawn
 * as the same dense label rung they always were — this is a role and a level on the span
 * that is already there, not a new visual hierarchy, which is why they are not `<h2>`:
 * `h2` carries margins and a font size that would have to be reset to nothing.
 */
const GROUP_HEADING_LEVEL = 2;

/**
 * A task's state to the colour it is drawn in, in the vocabulary the Thread groups
 * already use — so a failure reads the same red whether it was an agent or a walk.
 *
 * `running` is teal rather than amber: a task asks the user for nothing, ever. There is
 * no group here that could be called "waiting on you", and colouring background work
 * the same as an agent that has stopped to ask a question would put the one colour that
 * means "answer me" on the one thing that cannot be answered.
 */
const TASK_TONE: Record<api.TaskState, Tone> = {
  running: "teal",
  succeeded: "green",
  failed: "red",
  cancelled: "muted",
};

/**
 * How often a running task's elapsed time is redrawn, in milliseconds.
 *
 * One second, because that is the resolution it is shown at — the same constant and the
 * same argument as `BlocksPanel`'s running rows. The interval exists only while a task
 * is actually running, so a Deck with nothing in flight has no timer at all: this is a
 * clock, not an animation, and the rule against looping animation is what stops the
 * alternative — a spinner or an indeterminate bar over work whose end nobody can
 * predict.
 */
const TASK_TICK_MS = 1000;

/**
 * How wide a task's title is drawn, in pixels.
 *
 * 276 = the Thread rows' title column (150) plus the gap (`--sp-2`, 8) plus their
 * runtime column (118). A task has no runtime, so it takes both and the state column
 * below still lines up with the state column above it — one edge down the Deck rather
 * than two that nearly agree.
 *
 * The width is spent on the title rather than saved because a title is a sentence with
 * an absolute path in it, and the half that identifies it — the project's own name — is
 * at the end, which is the half an ellipsis eats first.
 */
const TASK_TITLE_WIDTH = 276;

/**
 * How long a running task has been going.
 *
 * Whole seconds, for the reason the tick is one second: a tenth redrawn once a second
 * is stale for nine tenths of its life. Clamped at zero rather than allowed to go
 * negative — the timestamp is the host's and the clock is the browser's, and the two
 * can disagree by a few milliseconds at the moment a task starts.
 */
function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/**
 * Background work, under one heading below the Threads.
 *
 * One group rather than five, because a task's state is not the question a reader has
 * about it: nothing here can be waiting on them, so there is no partition worth a
 * heading and the four states fit in the column each row already has.
 *
 * Every task the session has done is listed, finished ones included, in the same order
 * the host holds them: newest first. A failed index walk is exactly the row worth
 * finding when `@path` completion has gone quiet, and it is the only place that failure
 * is ever written down.
 *
 * **There is no progress element on a row that reported no count**, and that is the
 * whole point of the group. No bar, no spinner, no animated ellipsis: neither producer
 * Tervin has can be asked how far through it is, and every one of those would claim it
 * knows. What a running task shows instead is what is true — that it is running, and
 * for how long.
 */
function BackgroundGroup({ tasks }: { tasks: api.Task[] }) {
  const anyRunning = tasks.some((t) => t.state === "running");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!anyRunning) return;
    const handle = setInterval(() => setNow(Date.now()), TASK_TICK_MS);
    return () => clearInterval(handle);
  }, [anyRunning]);

  return (
    <>
      {/* The same rung, hairline and phrasing as the Thread headings above it. */}
      <div
        className="row"
        style={{
          padding: "var(--sp-2) var(--sp-3)",
          borderBottom: "1px solid var(--tervin-line)",
          flex: "none",
        }}
      >
        {/* A heading for the same reason the Thread groups are: the rotor is how a
            VoiceOver user finds where they are in a long list, and it lists headings. */}
        <span
          className="label tabular"
          data-testid="deck-group-background"
          role="heading"
          aria-level={GROUP_HEADING_LEVEL}
        >
          Background · {tasks.length}
        </span>
      </div>
      {tasks.map((task) => {
        // A state from a host newer than this build is drawn muted rather than given a
        // colour that would claim to know what it means — the same answer `deckGroup`
        // gives for a Thread state it cannot read.
        const tone = TASK_TONE[task.state] ?? "muted";
        // The host's timestamp, read once. A string this build cannot parse draws no
        // clock at all: `NaNs` in the row would be worse than the absence, and the
        // absence is already what a finished task looks like.
        const startedAt = Date.parse(task.started_at);
        return (
          // A row and not a button: there is nowhere to go. A task has no timeline, no
          // composer and no pane, so a row that looked pressable would be a control that
          // does nothing.
          <div
            key={task.id}
            className="row"
            data-testid="deck-task"
            style={{
              padding: "var(--sp-2) var(--sp-3)",
              borderBottom: "1px solid var(--tervin-line)",
              gap: "var(--sp-2)",
            }}
          >
            <span className={`dot dot-${tone}`} />
            <span
              className="truncate"
              style={{ width: TASK_TITLE_WIDTH, flex: "none" }}
              title={task.title}
              data-testid="deck-task-title"
            >
              {task.title}
            </span>
            <span
              className={`meta tone-${tone}`}
              style={{ minWidth: 132, flex: "none" }}
              data-testid="deck-task-state"
            >
              {task.state}
            </span>
            {/* Only where the source reported a count, and then it is the source's own
                number and the source's own word for what it counted. Absent entirely
                otherwise — not a dash, not a zero, and nothing that occupies the space
                — because a task that has counted nothing has said nothing. */}
            {task.progress && (
              <span className="meta tabular" data-testid="deck-task-progress">
                {task.progress.done.toLocaleString()} {task.progress.unit}
              </span>
            )}
            {/* The one number a running task always has. Not shown once it is over: what
                a finished walk took is a fact about the past, and the row's remaining
                width belongs to the sentence saying how it ended. */}
            {task.state === "running" && Number.isFinite(startedAt) && (
              <span className="meta tabular" data-testid="deck-task-elapsed">
                {formatElapsed(now - startedAt)}
              </span>
            )}
            {/* Why a failure failed, or the caveat on a success that was not complete —
                a walk that hit its size cap indexed the project and is still missing
                part of it. Truncated with the whole sentence in the tooltip, in the
                column the Thread rows put their last event summary in. */}
            <span className="meta truncate grow" title={task.detail ?? undefined}>
              {task.detail ?? ""}
            </span>
          </div>
        );
      })}
    </>
  );
}

export function AgentDeck() {
  const s = useWorkspace();
  const threads = Object.values(s.threads);
  // Empty groups are dropped rather than drawn empty, for the reason the waiting chip
  // is absent rather than zeroed: a heading that is always present and sometimes says
  // nothing teaches the eye to stop reading it.
  const groups = GROUPS.map((group) => ({
    ...group,
    rows: threads.filter((t) => deckGroup(t.state) === group.id),
  })).filter((group) => group.rows.length > 0);
  // Read from the binding rather than written here, where it was written in an order
  // `formatChord` does not emit and would have gone stale the first time anyone moved
  // the chord. Null when it has been unbound, and the tooltip then drops the chord.
  const newThreadChord = useKeymap().keysFor("thread.new");

  /**
   * Starting a Thread was previously implicit: type into the composer while
   * nothing is running, and the Send button quietly reads "Start Thread" instead.
   * That is undiscoverable, and worse, unreachable — with a Thread selected and
   * running there was no way back to "none", so a second Thread could not be
   * started at all while the first was working.
   */
  const newThread = (
    <div className="row" style={{ padding: "var(--sp-2) var(--sp-3)", gap: "var(--sp-2)" }}>
      <button
        className="btn btn-xs"
        onClick={() => {
          s.startNewThread();
          s.setSurface("agents");
        }}
        title={
          newThreadChord
            ? `Start a Thread, leaving any running one to carry on (${newThreadChord})`
            : "Start a Thread, leaving any running one to carry on"
        }
      >
        New Thread
      </button>
      <div className="grow" />
      {s.activeThreadId === null && <span className="meta">composer is ready</span>}
    </div>
  );

  // The empty line is about Threads and stays true whatever Tervin is doing in the
  // background, so it is drawn beside the task group rather than instead of it: a
  // workspace with no agents in it can still be indexing a project, and a surface that
  // said "no Threads yet" and nothing else would be hiding the one thing happening.
  const emptyThreads = threads.length === 0 && (
    <div className="empty">
      No agent Threads yet. When several are running, this shows each one's purpose,
      state, current action, and whether it needs you.
    </div>
  );

  return (
    // A named region, which is what puts the Deck in VoiceOver's rotor as a place to
    // jump to rather than as an unnamed run of rows between the composer and the
    // timeline. The name is the surface's own word for it.
    <div className="col" role="region" aria-label="Deck" style={{ minHeight: 0 }}>
      {newThread}
      {emptyThreads}
      {groups.map((group) => (
        <Fragment key={group.id}>
          {/* A dense row in the section-label rung, not a band and not a card: the
              rows below it already carry a hairline, so the heading needs no fill to
              be read as one. The count is written into the same string as the name
              because it is one phrase — "Working · 2" is what a reader says out loud,
              and a number in a column of its own would line up with nothing. */}
          <div
            className="row"
            style={{
              padding: "var(--sp-2) var(--sp-3)",
              borderBottom: "1px solid var(--tervin-line)",
              flex: "none",
            }}
          >
            <span
              className="label tabular"
              data-testid={`deck-group-${group.id}`}
              role="heading"
              aria-level={GROUP_HEADING_LEVEL}
            >
              {group.heading} · {group.rows.length}
            </span>
          </div>
          {group.rows.map((t) => {
            const last = [...t.events].reverse().find((e) => e.payload.type !== "thread.state");
            const profile = s.agents?.profiles.find((p) => p.id === t.profileId);
            // Derived per row, per render. The Deck is the surface most likely to be
            // looking at a Thread nobody has selected, which is exactly where a state
            // written down at insert time would go quietly stale.
            const status = threadStatus(t, s.pendingApprovals);
            // What Tervin did with this Thread, against what the runtime says it is
            // doing. Null for a Thread this Tervin did not start, and the row then
            // says nothing about a checkout rather than assuming the default held.
            const placement = placementNote(t.placement, t.info?.metadata?.cwd);
            return (
              <button
                key={t.id}
                className="row"
                onClick={() => {
                  s.setActiveThread(t.id);
                  s.setSurface("agents");
                }}
                style={{
                  width: "100%",
                  padding: "var(--sp-2) var(--sp-3)",
                  borderBottom: "1px solid var(--tervin-line)",
                  gap: "var(--sp-2)",
                  textAlign: "left",
                  background:
                    t.id === s.activeThreadId ? "var(--tervin-raised)" : "transparent",
                }}
              >
                <span className={`dot dot-${status.tone}`} />
                <span className="col truncate" style={{ width: 150, flex: "none", gap: 0 }}>
                  <span className="truncate" title={t.title}>
                    {t.title}
                  </span>
                  {/* The Deck is where Threads are compared, and two Threads with
                      similar titles in different directories are otherwise identical
                      rows. Which one is pointed at your repo matters more than either
                      title.

                      The branch — or "shared tree" — joins that same line rather than
                      taking a fourth column, which would take its width from the
                      summary. It goes first because it is what the line is scanned
                      for, and because it is the half that must not be the half the
                      ellipsis eats. */}
                  {(placement || t.info?.metadata?.cwd) && (
                    <span
                      className="meta truncate"
                      title={[t.info?.metadata?.cwd, placement?.claim]
                        .filter(Boolean)
                        .join("\n")}
                    >
                      {placement && placement.marker}
                      {placement && t.info?.metadata?.cwd && " · "}
                      {t.info?.metadata?.cwd && (
                        <span className="mono">{abbreviatePath(t.info.metadata.cwd)}</span>
                      )}
                    </span>
                  )}
                </span>
                <span className="meta" style={{ width: 118, flex: "none" }}>
                  {profile?.name ?? t.runtimeId}
                </span>
                {/* `minWidth` rather than the fixed 132 this column used to have: the
                    rows still line up on it, and a Thread that also has to say
                    `· observed` takes the extra width from the summary beside it. Left
                    fixed, the marker would overrun the next column — and it is the half
                    of this a reader cannot infer from anything else on the row. */}
                <span
                  className={`meta tone-${status.tone}`}
                  style={{ minWidth: 132, flex: "none" }}
                  data-testid="deck-thread-state"
                  title={status.note ?? undefined}
                >
                  {status.label}
                  {!status.enforceable && " · observed"}
                </span>
                <span className="meta truncate grow">{last?.summary ?? "—"}</span>
                {/* Not the same claim as `· observed` beside the state, and not a
                    duplicate of it: this is about the session — the runtime gates its
                    own tool calls and Tervin sees the outcome — while the marker is
                    about the state on this row. They differ whenever Tervin is holding
                    a request it can answer for a session it does not otherwise gate. */}
                {t.info?.permissions && !t.info.permissions.tervin_can_intercept && (
                  <span className="chip meta" title={t.info.permissions.explanation}>
                    provider-gated
                  </span>
                )}
              </button>
            );
          })}
        </Fragment>
      ))}
      {/* Last, and below every Thread group: background work is the thing that may be
          read after the agents rather than before them. Absent entirely in a session
          that has done none, like every other group here. */}
      {s.tasks.length > 0 && <BackgroundGroup tasks={s.tasks} />}
    </div>
  );
}
