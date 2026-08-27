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
import { pendingDecisions, useKeymap, useWorkspace } from "../lib/store";
import { deckGroup, threadStatus, type DeckGroup, type Tone } from "../lib/threadstate";
import { placementNote } from "../lib/placement";
import { Shortcut } from "./Shortcut";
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
 * The Deck's columns, in pixels, and the gap between them.
 *
 * Every row here is the same four columns — marker, identity, runtime, state — so that
 * the states line up in one edge a reader can run their eye down, which is the question
 * the Deck exists to answer. The widths were written inline at the call sites and had
 * never been measured against a typeface at all: for the whole life of the product
 * `--font-ui` named a face the repository did not bundle, so they were chosen against
 * whatever `system-ui` resolved to. Spec 20.6 measured the Thread timeline's two
 * columns for the first time under the IBM Plex Sans that is now actually bundled and
 * found one of them five pixels short; `design/columns.test.ts` measures these the same
 * way, from the advances in the shipped `woff2`.
 *
 * `TITLE_COLUMN` and `RUNTIME_COLUMN` both hold strings Tervin does not choose — a
 * profile is named by the user and an ACP runtime id is whatever the agent was
 * registered as — so neither can be made wide enough by measurement, and both truncate.
 * The measurement is what says the built-in vocabulary fits *without* truncating, so
 * the ellipsis is the exception rather than the normal reading.
 *
 * `ROW_GAP` is `--sp-2` copied into TypeScript, for the reason `ThreadPanel`'s copy of
 * the same number exists: the row sets its gap in CSS and the width below is
 * arithmetic. Both copies are checked against `base.css` rather than trusted.
 */
const TITLE_COLUMN = 150;
const RUNTIME_COLUMN = 124;
const ROW_GAP = 6;

/**
 * The state column's floor, in pixels.
 *
 * A `min-width` and not a width: a Thread that also has to say `· observed` takes the
 * extra from the summary beside it, where left fixed it would overrun the next column
 * — and it is the half of the row a reader cannot infer from anything else on it.
 */
const STATE_COLUMN = 132;

/**
 * How wide a task's title is drawn, in pixels.
 *
 * The Thread rows' title column plus the gap plus their runtime column. A task has no
 * runtime, so it takes both and the state column below still lines up with the state
 * column above it — one edge down the Deck rather than two that nearly agree.
 *
 * A sum, and it was a literal 276 with a comment giving that derivation. The comment
 * said the gap was 8, which it was when the number was written; spec 20.7 moved the
 * spacing scale and `--sp-2` became 6, so the task rows' state edge has sat two pixels
 * right of the Thread rows' ever since — the same defect as the timeline's copied
 * indent, invisible in a diff for the same reason. A derived value follows the thing it
 * is derived from.
 *
 * The width is spent on the title rather than saved because a title is a sentence with
 * an absolute path in it, and the half that identifies it — the project's own name — is
 * at the end, which is the half an ellipsis eats first.
 */
const TASK_TITLE_WIDTH = TITLE_COLUMN + ROW_GAP + RUNTIME_COLUMN;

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
function BackgroundGroup({ tasks, now }: { tasks: api.Task[]; now: number }) {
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
              style={{ minWidth: STATE_COLUMN, flex: "none" }}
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
  // Every decision waiting, including the ones that belong to no Thread. `pendingDecisions`
  // rather than a filter over `threads`: the count in the top bar, the Approval inbox and
  // this heading are one derivation, which is what stops the three disagreeing about the
  // one number in this product with a deadline attached.
  const decisions = pendingDecisions(s).length;
  // The Deck's one clock, for the row ages below.
  //
  // Here rather than in `BackgroundGroup`, which had it, because two intervals ticking
  // a second apart would draw two rows that disagree about what "3m 04s" means. Running
  // only while something is actually in flight — a Thread working, a Thread waiting on
  // an answer, or a task — so a Deck of finished rows has no timer at all: this is a
  // clock and not an animation, and a finished row's age stops mattering the moment it
  // finishes.
  const anyLive =
    threads.some((t) => {
      const group = deckGroup(t.state);
      return group === "working" || group === "waiting";
    }) || s.tasks.some((t) => t.state === "running");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!anyLive) return;
    const handle = setInterval(() => setNow(Date.now()), TASK_TICK_MS);
    return () => clearInterval(handle);
  }, [anyLive]);
  // Empty groups are dropped rather than drawn empty, for the reason the waiting chip
  // is absent rather than zeroed: a heading that is always present and sometimes says
  // nothing teaches the eye to stop reading it.
  /**
   * What the reader has typed into the filter, and what it matches.
   *
   * A workspace accumulates Threads faster than anything else in this product — a dozen
   * inside an afternoon, most of them named by their first prompt, several of them
   * "Pew pew" — and the Deck had no way to narrow them. Asked for as "I think we need
   * search / filtering ... in the agent pane".
   *
   * Case-insensitive substring over the title, the runtime and the directory, which are
   * the three things a row is actually scanned for. Not fuzzy: the file picker's matcher
   * exists for finding one path in fifty thousand, and a list of a dozen rows wants the
   * opposite — a query that either matches or plainly does not, so an empty result is
   * information rather than a hint that the matcher is being clever.
   */
  const [filter, setFilter] = useState("");
  const query = filter.trim().toLowerCase();
  const matches = (t: (typeof threads)[number]): boolean =>
    query === "" ||
    [t.title, t.runtimeId, t.info?.metadata?.cwd].some((field) =>
      (field ?? "").toLowerCase().includes(query),
    );

  const shown = threads.filter(matches);
  const groups = GROUPS.map((group) => ({
    ...group,
    rows: shown.filter((t) => deckGroup(t.state) === group.id),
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
  // Clearing the whole history. Behind a confirmation because it cannot be undone and
  // covers every project, and offered only when there is something to clear — a control
  // that would delete nothing is one that says nothing.
  const [clearing, setClearing] = useState(false);
  /**
   * The Thread being renamed, and what has been typed so far.
   *
   * Null when nobody is renaming, which is nearly always. Held here rather than per row
   * so that starting a second rename ends the first — two open editors over one list is
   * two answers to "what is this called".
   */
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null);
  const storedCount = threads.filter((t) => t.storedOnly).length;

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
      {/* Clearing the history, which is a different thing from ending a Thread and is
          why it sits here rather than on a row: it covers every Thread this project has
          run, it cannot be undone, and what it does *not* touch is worth saying — a
          command an agent ran is the same kind of thing as one you ran, and it stays
          searchable with the rest of your Blocks. Offered only when there is something
          to clear. */}
      {storedCount > 0 &&
        (clearing ? (
          <>
            <span className="tone-amber meta">
              Forget {storedCount} recorded Thread{storedCount === 1 ? "" : "s"}? Their
              timelines go; the Blocks they produced stay.
            </span>
            <button
              className="btn btn-xs btn-danger"
              data-testid="deck-forget-all-confirm"
              onClick={() => {
                setClearing(false);
                void s.forgetAllThreads();
              }}
            >
              Forget them
            </button>
            <button className="btn btn-xs btn-ghost" onClick={() => setClearing(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button
            className="btn btn-xs btn-ghost"
            data-testid="deck-forget-all"
            onClick={() => setClearing(true)}
            title="Forget every recorded Thread. Blocks are not touched."
          >
            Clear history
          </button>
        ))}
      {s.activeThreadId === null && <span className="meta">composer is ready</span>}
    </div>
  );

  /**
   * The filter box, drawn only where it has something to do.
   *
   * Two rows do not need narrowing and a control that would change nothing is one this
   * design system calls furniture. The threshold is five, which is about where the list
   * stops fitting the eye in one pass.
   */
  const filterBox = threads.length >= 5 && (
    <div className="row" style={{ padding: "0 var(--sp-3) var(--sp-2)", gap: "var(--sp-2)" }}>
      <input
        className="input grow"
        data-testid="deck-filter"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Filter by title, runtime or directory"
        aria-label="Filter Threads"
        spellCheck={false}
      />
      {query !== "" && (
        <>
          <span className="meta" data-testid="deck-filter-count">
            {shown.length} of {threads.length}
          </span>
          {/* A real control rather than "delete what you typed", because the empty
              sentence below has to be able to name a way out and a placeholder is not
              one. Drawn only while there is a query to clear. */}
          <button
            className="btn btn-xs btn-ghost"
            data-testid="deck-filter-clear"
            onClick={() => setFilter("")}
            title="Show every Thread again"
          >
            Clear
          </button>
        </>
      )}
    </div>
  );

  // The empty line is about Threads and stays true whatever Tervin is doing in the
  // background, so it is drawn beside the task group rather than instead of it: a
  // workspace with no agents in it can still be indexing a project, and a surface that
  // said "no Threads yet" and nothing else would be hiding the one thing happening.
  // Three answers, because "none" and "not read yet" and "could not read" are different
  // things and only the first is news. It said "No agent Threads yet" whatever was true,
  // and a relaunched window drew that beside a database holding ten of them — a false
  // sentence about the one thing this surface exists to list.
  const emptyThreads = threads.length === 0 && (
    <div className="empty">
      {s.threadsLoaded === "pending" ? (
        <>
          Reading the Threads this project has run…{" "}
          <Shortcut action="thread.new" otherwise="New Thread above" /> starts a new one
          without waiting.
        </>
      ) : s.threadsLoaded === "failed" ? (
        // Not "you have none": a read that failed is no evidence about what is stored.
        <>
          The Threads this project has run could not be read, so this list is empty for a
          reason that says nothing about how many there are.{" "}
          <Shortcut action="thread.new" otherwise="New Thread above" /> still starts one.
        </>
      ) : (
        <>
          No agent Threads yet.{" "}
          <Shortcut action="thread.new" otherwise="New Thread above" /> starts one. When
          several are running, this shows each one's purpose, state, current action, and
          whether it needs you.
        </>
      )}
    </div>
  );

  return (
    // A named region, which is what puts the Deck in VoiceOver's rotor as a place to
    // jump to rather than as an unnamed run of rows between the composer and the
    // timeline. The name is the surface's own word for it.
    <div className="col" role="region" aria-label="Deck" style={{ minHeight: 0 }}>
      {newThread}
      {filterBox}
      {emptyThreads}
      {/* A query that matches nothing is said out loud rather than left as a blank
          column, which reads identically to a workspace that has no Threads — and this
          one has plenty, which is the whole reason the box is on screen. */}
      {threads.length > 0 && shown.length === 0 && (
        <div className="empty" data-testid="deck-filter-empty">
          No Thread matches “{filter.trim()}”. It searches each row's title, its runtime
          and the directory it ran in. <strong>Clear</strong> shows every Thread again.
        </div>
      )}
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
            {/* **Decisions, beside the Thread count and never replacing it**, and the
                two are different questions with different answers. This heading counts
                Threads: a Thread holding three requests is one row here, so "Waiting on
                you · 1" over three unanswered questions was the Deck understating the
                only number in this product with a clock on it. Replacing the count would
                have traded one wrong number for another — "3" over one row reads as three
                agents — so both are drawn, and the second one says what it counts.

                Only on the group that can have one, and only above zero: a decision
                belongs to a Thread that is waiting, and a badge that is always present
                and sometimes says nothing teaches the eye to stop reading it.

                Requests with `thread_id: null` are counted here too, which is the other
                half of the gap. A command you typed that a rule held, or a trigger's
                command, belongs to no Thread and so appeared in no count anywhere. */}
            {group.id === "waiting" && decisions > 0 && (
              <span
                className="chip tone-amber"
                // Not `deck-group-…`: that prefix is how `agentdeck.groups.dom.test.tsx`
                // reads the Deck as a sequence of headings, and a badge matching it would
                // arrive in the middle of that list as a sixth group.
                data-testid="deck-decisions"
                title={
                  decisions === group.rows.length
                    ? "One decision each"
                    : `${decisions} decisions across ${group.rows.length} Thread${
                        group.rows.length === 1 ? "" : "s"
                      }, including any that belong to no Thread`
                }
              >
                {decisions} {decisions === 1 ? "decision" : "decisions"}
              </span>
            )}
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
              <div
                key={t.id}
                className="row deck-row"
                style={{
                  width: "100%",
                  minWidth: 0,
                  // The row's own inset, so the controls sit inside the same edge the
                  // button's content does rather than against the panel wall.
                  paddingRight: "var(--sp-3)",
                  gap: "var(--sp-2)",
                }}
              >
              <button
                className="row grow"
                onClick={() => {
                  // A row read back from the database has no events until it is opened.
                  // `openStoredThread` fetches them and derives the state from the
                  // stream — which is the true one, where the stored column is only what
                  // was last written to it. Opening a Thread is therefore also how its
                  // status corrects itself.
                  if (t.storedOnly) void s.openStoredThread(t.id);
                  else s.setActiveThread(t.id);
                  s.setSurface("agents");
                }}
                style={{
                  // Not `width: 100%`. The row used to be the whole of a Deck entry, so
                  // taking all of it was right; it now shares one with the controls
                  // beside it, and a child insisting on the full width paints straight
                  // over them — "completedPlan", "Plaidle". `minWidth: 0` as well,
                  // because a flex child does not shrink below its content without it
                  // and the summary column is long.
                  flex: 1,
                  minWidth: 0,
                  // Clip rather than paint over the controls beside it. The columns
                  // inside are fixed widths that used to have the whole row; with Plan
                  // and Forget taking their share they no longer fit, and a flex child
                  // whose contents overflow draws them outside its box — "claude-codePlan",
                  // "Forgidle". The summary column already truncates; this is what stops
                  // the fixed ones escaping.
                  overflow: "hidden",
                  padding: "var(--sp-2) var(--sp-3)",
                  borderBottom: "1px solid var(--tervin-line)",
                  gap: "var(--sp-2)",
                  textAlign: "left",
                  background:
                    t.id === s.activeThreadId ? "var(--tervin-raised)" : "transparent",
                }}
              >
                <span className={`dot dot-${status.tone}`} />
                <span className="col truncate" style={{ width: TITLE_COLUMN, flex: "none" }}>
                  {renaming?.id === t.id ? (
                    // Committed on Enter or on losing focus, abandoned on Escape — the
                    // same three answers the tab strip's rename gives, because a reader
                    // who has learned one should not have to learn the other.
                    //
                    // `stopPropagation` on the pointer events: this input sits inside the
                    // row's own button, and a click meant for the caret would otherwise
                    // select the Thread underneath it.
                    <input
                      className="input"
                      data-testid="deck-rename-input"
                      autoFocus
                      value={renaming.value}
                      onChange={(e) => setRenaming({ id: t.id, value: e.target.value })}
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                      onBlur={() => {
                        if (renaming.value.trim()) void s.renameThread(t.id, renaming.value);
                        setRenaming(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.currentTarget.blur();
                        }
                        if (e.key === "Escape") {
                          e.preventDefault();
                          setRenaming(null);
                        }
                        // The Deck's own chords must not fire while a name is being
                        // typed: this is a text field inside a list that answers keys.
                        e.stopPropagation();
                      }}
                      aria-label={`Rename ${t.title}`}
                      spellCheck={false}
                      style={{ width: "100%" }}
                    />
                  ) : (
                    // Double-click to rename, which is where a person reaches first and
                    // costs no width in a row that has none to give. The button beside
                    // the row carries the same action for anyone not using a pointer.
                    <span
                      className="truncate"
                      title={`${t.title}\nDouble-click to rename`}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setRenaming({ id: t.id, value: t.title });
                      }}
                    >
                      {t.title}
                    </span>
                  )}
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
                {/* Truncated, and it was not. A profile is named by whoever created it
                    and a runtime id can be an ACP agent somebody registered, so neither
                    string is Tervin's to bound: this column held a name of any length
                    with no `overflow` rule, which does not clip — it paints the tail of
                    the name across the state beside it, and the state is the column the
                    Deck is read down. The whole name is in the `title` where the
                    ellipsis takes it, which is what the two columns either side of this
                    one already do. */}
                <span
                  className="meta truncate"
                  style={{ width: RUNTIME_COLUMN, flex: "none" }}
                  title={profile?.name ?? t.runtimeId}
                >
                  {profile?.name ?? t.runtimeId}
                </span>
                <span
                  className={`meta tone-${status.tone}`}
                  style={{ minWidth: STATE_COLUMN, flex: "none" }}
                  data-testid="deck-thread-state"
                  title={status.note ?? undefined}
                >
                  {status.label}
                  {!status.enforceable && " · observed"}
                </span>
                {/* How long this row has been in the state beside it, on the Deck's one
                    clock. Only while it is working or waiting: what a finished Thread
                    took is a fact about the past, and the row's remaining width belongs
                    to the sentence saying how it ended — the same rule the task rows
                    above follow.

                    **Measured from the last event rather than from a start time**, and
                    that is a narrower claim than "age" because it is the one this data
                    supports. A `ThreadView` has no `started_at`; what it has is events
                    with a `ts`. So this says how long since the Thread last did
                    anything, which for the waiting group is how long the question has
                    been unanswered and for the working group is how long since the last
                    sign of life — both of which are what a reader scanning a Deck wants,
                    and neither of which is "how long has this run".

                    A number and no bar. `TaskProgress` has no denominator by design and
                    a Thread has less: nothing here knows when it ends. Absent entirely
                    for a Thread with no events, which is a real state — a Thread that has
                    started and not yet spoken — and reads as no claim rather than `0s`. */}
                {(deckGroup(t.state) === "working" || deckGroup(t.state) === "waiting") &&
                  (() => {
                    const at = t.events[t.events.length - 1]?.ts;
                    const ms = at ? Date.parse(at) : NaN;
                    if (!Number.isFinite(ms)) return null;
                    return (
                      <span
                        className="meta tabular"
                        data-testid="deck-thread-age"
                        title="Since this Thread's last event"
                      >
                        {formatElapsed(now - ms)}
                      </span>
                    );
                  })()}
                {/* A Thread that did not survive a restart says so where its last event
                    would have been, because it has none — the row is the memory of a
                    Thread rather than a Thread, and the events went with the process.

                    "did not survive the restart" and not "failed": it did not fail, it
                    was cut off, and the difference is what tells a reader whether to
                    look for a mistake or simply start again. The state it was in when
                    the window closed is the one thing a restarted window cannot ask
                    anybody about, so it is carried verbatim from the snapshot. Same rule
                    `pane://supervisor-lost` gets right for a pane: a window that cannot
                    reach something says so rather than drawing an empty screen. */}
                {t.interruptedByRestart ? (
                  <span
                    className="meta truncate grow"
                    data-testid="deck-thread-interrupted"
                    title={
                      `This Thread did not survive the restart. The agent ran as a child ` +
                      `of the window that closed, so nothing was left to re-attach to. ` +
                      `It was ${t.interruptedByRestart.wasDoing.replace(/_/g, " ")}` +
                      (t.interruptedByRestart.cwd ? ` in ${t.interruptedByRestart.cwd}` : "") +
                      `.`
                    }
                  >
                    did not survive the restart · was{" "}
                    {t.interruptedByRestart.wasDoing.replace(/_/g, " ")}
                  </span>
                ) : (
                  <span className="meta truncate grow">{last?.summary ?? "—"}</span>
                )}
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
              {/* Forgetting one Thread, offered only on a row that is *only* a record.
                  A live Thread is ended from its own header, where the worktree question
                  is asked; deleting the record of something still running would leave a
                  process nothing on screen accounts for. Revealed on hover or focus, like
                  the file tree's own row control, so the Deck is not a column of delete
                  buttons. */}
              {/* A route to the plan, where there is one.
                  Offered on the strength of an answer rather than a guess: a live
                  Thread's events are right here, and a row read back from disk has
                  `hasPlan` from the event store because its events are not loaded. A
                  Thread with no plan gets no link, because a route to an empty surface
                  is the control this product spends its time removing. */}
              {(t.hasPlan || t.events.some((e) => e.payload.type === "plan.proposed")) && (
                <button
                  className="btn btn-xs btn-ghost"
                  style={{ flex: "none" }}
                  data-testid="deck-open-plan"
                  title="Open this Thread's plan"
                  onClick={() => {
                    // The events have to be there for the Plan surface to find the
                    // proposal, and a stored row has none until it is opened.
                    if (t.storedOnly) void s.openStoredThread(t.id);
                    else s.setActiveThread(t.id);
                    s.setSurface("plan");
                  }}
                >
                  Plan
                </button>
              )}
              {/* The same action the title's double-click carries, reachable without a
                  pointer. `tree-row-action` keeps it out of the row until the row is
                  hovered, focused or selected, so it costs no width in a list that is
                  read by scanning. */}
              {renaming?.id !== t.id && (
                <button
                  className="btn btn-xs btn-ghost tree-row-action"
                  style={{ flex: "none" }}
                  data-testid="deck-rename-thread"
                  title={`Give "${t.title}" a name of your own`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setRenaming({ id: t.id, value: t.title });
                  }}
                >
                  Rename
                </button>
              )}
              {t.storedOnly && (
                <button
                  className="btn btn-xs btn-ghost tree-row-action"
                  style={{ flex: "none" }}
                  data-testid="deck-forget-thread"
                  title={`Forget "${t.title}" — its timeline goes, the Blocks it produced stay`}
                  onClick={() => void s.forgetThread(t.id)}
                >
                  Forget
                </button>
              )}
              </div>
            );
          })}
        </Fragment>
      ))}
      {/* Last, and below every Thread group: background work is the thing that may be
          read after the agents rather than before them. Absent entirely in a session
          that has done none, like every other group here. */}
      {s.tasks.length > 0 && <BackgroundGroup tasks={s.tasks} now={now} />}
    </div>
  );
}
