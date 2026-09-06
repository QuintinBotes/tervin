/**
 * Tervin Deck: every agent and what it is doing.
 *
 * One row per Thread, under a heading per state group. The point of the Deck is that all
 * of it stays visible without taking over the workspace, so rows are dense and carry no
 * decoration.
 *
 * The groups used to be a sort key: rows were ordered by a private `rank` and the
 * boundaries between waiting, working and finished work were left for the reader to
 * find. That is a worse version of the same information — the eye has to count the
 * rows to answer "how many are waiting on me", which is the question the Deck exists
 * for. Headings say it, and say it from the same derivation the top bar's waiting
 * chip counts with, so the two cannot disagree.
 *
 * ## Three components, since the Agents surface became one column
 *
 * `AgentsHeader` is the surface's own header — the kicker, the count, the one sentence
 * and New Thread. It was the Deck's opening rows and is not any more, because it belongs
 * above **both** zones: drawn inside the Deck it landed under the accent-edged queue of
 * held decisions, so the surface opened with a band saying `needs your answer` and no
 * title over it. It also has to survive the list being replaced by a Thread's timeline.
 *
 * `BackgroundWork` is what Tervin is doing itself — `spec_file.md:57` asks this surface
 * for "active agents **and background work**", and a task is the background work: not a
 * Thread, not a Block, no conversation and no pane. It was this Deck's sixth group and is
 * now its own section below the list, for the reason written on it: the heading over
 * these rows says *agent*, and an index walk is not one.
 *
 * `AgentDeck` is the agents, and only the agents.
 */

import { Fragment, useEffect, useRef, useState } from "react";
import type * as api from "../lib/api";
import { pendingDecisions, useKeymap, useWorkspace, type ThreadView } from "../lib/store";
import { deckGroup, threadStatus, type DeckGroup, type Tone } from "../lib/threadstate";
import { placementNote } from "../lib/placement";
import { t } from "../lib/strings";
import { Shortcut } from "./Shortcut";
import { SurfaceHeader } from "./Surface";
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
  { id: "waiting", heading: t("deck.group.waiting") },
  { id: "working", heading: t("deck.group.working") },
  { id: "failed", heading: t("deck.group.failed") },
  { id: "done", heading: t("deck.group.done") },
  { id: "idle", heading: t("deck.group.idle") },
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
 * The widths were written inline at the call sites and had never been measured against a
 * typeface at all: for the whole life of the product `--font-ui` named a face the
 * repository did not bundle, so they were chosen against whatever `system-ui` resolved
 * to. Spec 20.6 measured the Thread timeline's two columns for the first time under the
 * IBM Plex Sans that is now actually bundled and found one of them five pixels short;
 * `design/columns.test.ts` measures these the same way, from the advances in the shipped
 * `woff2`.
 *
 * **`TITLE_COLUMN` and `RUNTIME_COLUMN` are no longer two columns on a Thread row**, and
 * the redesign is why: a Thread's title is a sentence and its runtime is four syllables,
 * so the identity of a row is now one fluid column with the runtime on a second line
 * under it, and the fixed widths are spent on the three answers a reader runs their eye
 * *down* — state, stoppable, cost. What these two still size is real and is the reason
 * they are still here:
 *
 * - `TASK_TITLE_WIDTH` below, which is their sum. A background task has no runtime, so
 *   its title takes the width both of them used to have.
 * - The rename field, which opens over a row and is held to `TITLE_COLUMN` so a flex row
 *   cannot shrink it.
 *
 * Both are strings Tervin does not choose — a profile is named by the user and an ACP
 * runtime id is whatever the agent was registered as — so neither can be made wide enough
 * by measurement, and both truncate. The measurement is what says the built-in vocabulary
 * fits *without* truncating, so the ellipsis is the exception rather than the normal
 * reading.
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
 * extra from the columns beside it, where left fixed it would overrun the next one — and
 * it is the half of the row a reader cannot infer from anything else on it.
 *
 * 126 is the redesign's pin, six narrower than the 132 this was. The floor is what makes
 * that safe: nothing clips, and the two Threads states long enough to want the extra
 * — `waiting for permission` and `waiting for external tool` — were already over 132 and
 * already took it from their neighbour.
 */
const STATE_COLUMN = 126;

/**
 * The stoppable column, in pixels.
 *
 * 126, the redesign's pin, and a fixed width rather than a floor because — unlike the
 * state beside it — this column has exactly two strings in it. `cannot be stopped` is the
 * longer and is comfortably inside 126 in the bundled Geist at `--text-meta`; there is no
 * third value it could have to grow for, because the fact is a boolean.
 *
 * It is a column of its own rather than a word appended to the state for the reason the
 * honesty rule gives: whether Tervin *could have stopped* an action is not the same fact
 * as what the agent is doing, and the two answer different questions. A reader scanning
 * for "which of these can I actually stop" needs an edge to run their eye down.
 */
const GATE_COLUMN = 126;

/**
 * The cost column, in pixels.
 *
 * The reference build draws 54, which holds `$0.84` and nothing else — and the value this
 * column has to draw most often is not a figure at all. A cost is evidence: it comes from
 * a `cost.updated` snapshot the runtime actually sent, so a runtime that prices nothing,
 * a turn that has not finished, and every row read back from disk (whose events are not
 * loaded until it is opened) all have **no snapshot**, which is not `$0.00`. So the
 * column is sized for the phrase and not for the figure, because an ellipsis through
 * `not reported` reads as a truncated number.
 *
 * **78 is derived rather than measured, and that is worth saying.** `columns.test.ts`
 * records `Terminal profiles` — seventeen characters — at 91.25px in Geist at 11.5px,
 * which puts `not reported` at twelve narrow characters somewhere under 70. 78 leaves
 * room for the difference between that average and the real advances. The cell truncates
 * regardless, so being wrong here costs an ellipsis rather than a column painted over.
 */
const COST_COLUMN = 78;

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
 * What this Thread has been observed costing, and null where nothing has said.
 *
 * **Evidence and never configuration**, which is why nothing here consults
 * `capabilities.cost_reporting`: a runtime that declares cost reporting and has reported
 * none has nothing to draw, and one that declares none but sends a snapshot has been
 * observed doing it. A declared capability is a promise; a snapshot is the thing itself.
 * The status rail reaches the same conclusion the same way, and the two agree because
 * they read the same event rather than because anybody kept them in step.
 *
 * Only `total_cost_usd`, and only where the runtime priced the work. The token counts in
 * the same snapshot are deliberately not summed into a figure here — the rail draws those
 * for the one Thread in focus, where there is room to break them down, and a column 78
 * pixels wide is a bad place to put a number nobody can decompose.
 *
 * Backwards through the events, because the newest snapshot is the current one and a
 * Thread that has run for an hour has one per turn behind it. A row read back from disk
 * has no events at all until it is opened, and so has no cost — which is the ordinary
 * case rather than an edge, and is why the caller draws a phrase rather than a dash.
 */
function observedCost(thread: ThreadView): string | null {
  for (let i = thread.events.length - 1; i >= 0; i--) {
    const event = thread.events[i];
    if (event?.payload.type !== "cost.updated") continue;
    const snapshot = (event.payload as { snapshot?: unknown }).snapshot;
    if (!snapshot || typeof snapshot !== "object") return null;
    const usd = (snapshot as Record<string, unknown>).total_cost_usd;
    // An absent field is absent rather than zero, and the difference is the whole of
    // "where available": a provider that does not price its turns omits this, and `$0.00`
    // would be Tervin saying the turn was free.
    if (typeof usd !== "number" || !Number.isFinite(usd)) return null;
    // Two decimals because that is the resolution money is read at, and because a raw
    // float from a provider is fourteen digits of noise beside a Thread title.
    return `$${usd.toFixed(2)}`;
  }
  return null;
}

/**
 * Background work: what Tervin is doing itself, in a container of its own.
 *
 * **It was the last group inside the Deck and it is not any more, and that is the point
 * of it being here.** The Deck's own heading says *agents*, and an index walk and a
 * history prune are not agents: they have no runtime, no conversation, no pane, and
 * nothing about them can be waiting on you. Drawn as a sixth group under "Waiting on
 * you" and "Working" they read as two more of the same kind of thing, which is a claim
 * about what Tervin is doing that nobody meant to make. The redesign's Agents surface
 * has no such section at all — so the honest answer is not to delete the rows, which are
 * the only written record of a failed walk in the product, but to take them out from
 * under a heading that misnames them and give them their own with their own words.
 *
 * One group rather than five, because a task's state is not the question a reader has
 * about it: there is no partition worth a heading and the four states fit in the column
 * each row already has.
 *
 * Every task the session has done is listed, finished ones included, in the same order
 * the host holds them: newest first. A failed index walk is exactly the row worth
 * finding when `@path` completion has gone quiet.
 *
 * **There is no progress element on a row that reported no count**, and that is the
 * whole point of the group. No bar, no spinner, no animated ellipsis: neither producer
 * Tervin has can be asked how far through it is, and every one of those would claim it
 * knows. What a running task shows instead is what is true — that it is running, and
 * for how long.
 *
 * The `deck-` testids survive the move deliberately. They are how four test files read
 * these rows, and renaming a query handle is churn that proves nothing; what changed is
 * where the rows are drawn and what the heading over them says.
 */
export function BackgroundWork() {
  const tasks = useWorkspace((st) => st.tasks);
  /**
   * This section's own clock, and the second one on the surface.
   *
   * The Deck has one for its rows' ages and this has one for the elapsed times here.
   * They were one clock while these rows were the Deck's last group, and the reason was
   * real: two intervals ticking a second apart inside one list draw two rows that
   * disagree about what "3m 04s" means. Two *sections* is a different question — nothing
   * here is read against a Thread's age, and there is no row where the two meet — so the
   * cost of the second interval is one `setInterval` and the benefit is that this
   * component owns everything it draws.
   *
   * Running only while something actually is: a section of finished rows has no timer at
   * all. This is a clock and not an animation.
   */
  const running = tasks.some((task) => task.state === "running");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const handle = setInterval(() => setNow(Date.now()), TASK_TICK_MS);
    return () => clearInterval(handle);
  }, [running]);

  // Absent entirely in a session that has done none, like every group in the Deck: a
  // heading that is always present and sometimes says nothing teaches the eye to stop
  // reading it.
  if (tasks.length === 0) return null;

  return (
    <section
      className="col"
      // Named, because this is now a region of the surface rather than the tail of the
      // Deck's list, and the rotor is how somebody finds it. The name is the sentence
      // the heading cannot be: "Background" alone would read as a Thread group.
      aria-label={t("deck.background.label")}
      style={{
        flex: "none",
        border: "1px solid var(--tervin-hairline)",
        borderRadius: "var(--radius-panel)",
        overflow: "hidden",
      }}
    >
      {/* The same rung and hairline as the Deck's group headings, because these are still
          rows in a list; what differs is the words and which box they are in. */}
      <div
        className="row"
        style={{
          padding: "var(--sp-2) var(--sp-3)",
          borderBottom: "1px solid var(--tervin-line)",
          flex: "none",
          gap: "var(--sp-4)",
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
          {t("deck.background.heading", { n: tasks.length })}
        </span>
        {/* The sentence that keeps this section out of the agent list in words as well as
            in layout. Nothing here is an agent and nothing here can be answered, and a
            reader arriving from the rows above has no other way to know that.
            It opened with "Tervin's own work." and that clause is gone: the heading says
            Background and the region is named "What Tervin is doing itself", so it was a
            third rendering of what two things above it already say. What is left is the
            half a reader cannot get anywhere else. */}
        <span className="meta truncate">{t("deck.background.line")}</span>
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
            <span className={`dot dot-${tone}`} aria-hidden="true" />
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
    </section>
  );
}

/**
 * How many agents there are and how many of them are stopped at a question.
 *
 * Agents, not decisions — one Thread holding three requests is one row in the list and
 * the queue above draws the other number. Both are on screen at once, and they say what
 * they count so the pair cannot be read as a disagreement.
 *
 * Three sentences at zero rather than one, for the reason the empty state has three:
 * "none", "not read yet" and "could not be read" are different claims, and a heading that
 * said "No agents yet" over a database holding ten of them is a false sentence in the
 * largest type on the surface.
 *
 * The reference build's title is `2 of 4 agents need you`, which is seeded data — four
 * agents and two of them waiting, written into the prototype. Nothing here is a literal:
 * both numbers come off the Threads this workspace has, through the same `deckGroup`
 * partition the top bar's bell counts a waiting agent with, so the title and the badge
 * cannot disagree about the one number in this product with a deadline attached.
 */
export function agentsHeading(
  threads: ThreadView[],
  threadsLoaded: "pending" | "loaded" | "failed",
): string {
  const waiting = threads.filter((th) => deckGroup(th.state) === "waiting").length;
  if (threads.length === 0) {
    if (threadsLoaded === "pending") return t("deck.heading.reading");
    if (threadsLoaded === "failed") return t("deck.heading.unread");
    return t("deck.heading.none");
  }
  // Two plurals in one sentence and neither counts the same thing: the noun agrees with
  // how many agents there are, the verb with how many of them are waiting. The ternaries
  // this replaces could not have been translated into a language where those two agree
  // differently, which is the whole argument for a catalogue holding the form.
  return waiting > 0
    ? t("deck.heading.waiting", { waiting, total: threads.length })
    : t("deck.heading.calm", { n: threads.length });
}

/**
 * The surface header, above everything else on Agents.
 *
 * Its own component and not the Deck's opening rows, because the redesign puts it above
 * **both** zones: the accent-edged queue of decisions and the list of agents are two
 * things under one heading, and the queue is drawn first. Inside the Deck it was drawn
 * second — under the queue — so the surface opened with a band saying `needs your answer`
 * and no title above it at all.
 *
 * It also has to survive the list being replaced. Opening a Thread swaps the list for that
 * Thread's timeline, and a header that went with the list would take the count of what is
 * waiting off screen at the moment somebody is reading one of them.
 */
export function AgentsHeader({ trailing }: { trailing?: React.ReactNode }) {
  const s = useWorkspace();
  const threads = Object.values(s.threads);
  // Read from the binding rather than written here, where it was written in an order
  // `formatChord` does not emit and would have gone stale the first time anyone moved
  // the chord. Null when it has been unbound, and the tooltip then drops the chord.
  const newThreadChord = useKeymap().keysFor("thread.new");

  return (
    <div
      className="row"
      style={{
        flex: "none",
        alignItems: "flex-end",
        gap: "var(--sp-7)",
      }}
    >
      <div className="grow" style={{ minWidth: 0 }}>
        {/* One clause, and it is about the column a reader will not otherwise know how to
            read: `stoppable` is the list's whole reason for existing beside a set of
            agents.

            It ended "— not whether it would like to", naming the misreading in order to
            forbid it. That is an explanation of the explanation, and the column itself
            has already answered it: the two strings under `stoppable` are *can be
            stopped* and *cannot be stopped*, which are about capability in the word
            itself. Nothing Tervin might prefer is on the row for the clause to be
            distinguishing it from. The claim — that this column is about Tervin's reach
            and not the agent's state — survives in the half that is left. */}
        <SurfaceHeader
          kicker="agents"
          title={agentsHeading(threads, s.threadsLoaded)}
          line="Each row says whether Tervin can stop that agent."
        />
      </div>
      {trailing}
      {/* The one accent-outlined control on the surface, which is where the design puts
          its emphasis: everything else here is a hairline. Not `.btn-primary` — a filled
          accent is what "Don't run it" wears in the queue below, and two filled accents on
          one surface would make starting an agent look like answering a held request.
          The label is the product's word rather than the reference build's "+ New agent":
          `keymap.ts` names this action "New Thread" for the palette, the Deck's empty
          state points at this button by that name, and renaming one of the three is how a
          vocabulary ends up half-migrated. */}
      <button
        className="btn"
        style={{
          flex: "none",
          borderColor: "var(--tervin-accent)",
          color: "var(--tervin-accent)",
        }}
        onClick={() => {
          s.startNewThread();
          s.setSurface("agents");
        }}
        title={
          newThreadChord
            ? t("deck.newThread.whyChord", { chord: newThreadChord })
            : t("deck.newThread.why")
        }
      >
        {t("deck.newThread")}
      </button>
    </div>
  );
}

/**
 * `onOpen` is what the surface hands down so a row press can show that Thread's
 * timeline in place of this list. Optional, and absent everywhere the Deck is mounted on
 * its own: a press then still selects the Thread, which is what it always did.
 */
export function AgentDeck({ onOpen }: { onOpen?: (threadId: string) => void }) {
  const s = useWorkspace();
  const threads = Object.values(s.threads);
  // Every decision waiting, including the ones that belong to no Thread. `pendingDecisions`
  // rather than a filter over `threads`: the count in the top bar, the Approval inbox and
  // this heading are one derivation, which is what stops the three disagreeing about the
  // one number in this product with a deadline attached.
  const decisions = pendingDecisions(s).length;
  // The Deck's clock, for the row ages below. Tasks have their own now that they are
  // their own section; the argument for that is on `BackgroundWork`.
  //
  // Running only while something is actually in flight — a Thread working, or a Thread
  // waiting on an answer — so a Deck of finished rows has no timer at all: this is a
  // clock and not an animation, and a finished row's age stops mattering the moment it
  // finishes.
  const anyLive = threads.some((th) => {
    const group = deckGroup(th.state);
    return group === "working" || group === "waiting";
  });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!anyLive) return;
    const handle = setInterval(() => setNow(Date.now()), TASK_TICK_MS);
    return () => clearInterval(handle);
  }, [anyLive]);
  // Empty groups are dropped rather than drawn empty, for the reason the bell's badge is
  // absent rather than zeroed: a heading that is always present and sometimes says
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
  const matches = (th: (typeof threads)[number]): boolean =>
    query === "" ||
    [th.title, th.runtimeId, th.info?.metadata?.cwd].some((field) =>
      (field ?? "").toLowerCase().includes(query),
    );

  const shown = threads.filter(matches);
  const groups = GROUPS.map((group) => ({
    ...group,
    rows: shown.filter((th) => deckGroup(th.state) === group.id),
  })).filter((group) => group.rows.length > 0);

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
  /**
   * The row to put the keyboard back on when a rename ends at the keyboard's own request.
   *
   * A field that takes focus has to give it back, and this one had nowhere to give it to:
   * the Rename button that opened it is unmounted while it is open, so Return and Escape
   * both left `document.activeElement` on `<body>`. From there the Deck answers no keys
   * and Tab restarts at the top of the document — which for somebody using the keyboard
   * alone is the rename having ended somewhere else.
   *
   * Set only by Return and Escape, never by `onBlur`. A blur is also what a click on
   * another control produces, and pulling focus back to the row after one would take the
   * keyboard away from what the user just pressed.
   */
  const returnToRow = useRef<string | null>(null);
  useEffect(() => {
    const id = returnToRow.current;
    if (renaming !== null || id === null) return;
    returnToRow.current = null;
    // After the render that closed the field, so the button being focused is the one that
    // has just come back rather than the node React removed with the field. The row's
    // first control is the row itself, which is where the rename was reached from.
    document.querySelector<HTMLElement>(`[data-deck-row="${CSS.escape(id)}"] button`)?.focus();
  }, [renaming]);
  const storedCount = threads.filter((th) => th.storedOnly).length;

  /**
   * The filter box, drawn only where it has something to do.
   *
   * Two rows do not need narrowing and a control that would change nothing is one this
   * design system calls furniture. The threshold is five, which is about where the list
   * stops fitting the eye in one pass.
   *
   * The second arm is not symmetry: the query keeps filtering whether or not the box is
   * on screen. Filter to one stored row, press Forget, and the list drops below five —
   * the box disappeared, `shown` was empty, and the empty sentence under it named a
   * **Clear** button that was no longer drawn. A way out that is not on screen is the
   * same defect as no way out. So while there is a query the box stays, however short
   * the list it is narrowing has become.
   */
  const filtering = threads.length >= 5 || query !== "";

  /**
   * The one bar above the list: what narrows it, and what clears it.
   *
   * **Two rows became one, and the two conditions that drew them are unchanged.** The
   * filter box had a row and Forget all had a row, each appearing on its own threshold —
   * five Threads for the first, one stored Thread for the second — so a workspace with
   * both, which is the ordinary one after a week, opened the Deck with two full-width
   * bands before the first agent. They are the same kind of thing: neither is about a
   * row, both are about the list as a whole, and the reader who is looking for an agent
   * has to pass both to reach one. One band, with the box taking the width and the
   * clearing control at the trailing edge.
   *
   * Nothing became conditional on anything new. Where only one of the two has something
   * to do the band holds only that one, and a spacer takes the place of the box so the
   * control stays on the edge it is always on rather than sliding to the left whenever
   * the list is short.
   *
   * "composer is ready" left this row with the redesign, and it is a deletion rather than
   * a move. It said, at the top of a list in a narrow column, that the box in the *other*
   * column would start a Thread rather than continue one. The surface is one column now
   * and the composer is directly under this list, where its own Send button already reads
   * "Start Thread" — a sentence in the list restating what the button says is furniture
   * between the reader and the rows.
   */
  const listBar = (filtering || storedCount > 0) && (
    <div className="row" style={{ padding: "var(--sp-2) var(--sp-3)", gap: "var(--sp-2)" }}>
      {filtering ? (
        <>
          <input
            className="input grow"
            data-testid="deck-filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t("deck.filter.placeholder")}
            aria-label={t("deck.filter.label")}
            spellCheck={false}
          />
          {query !== "" && (
            <>
              <span className="meta" data-testid="deck-filter-count">
                {t("deck.filter.count", { shown: shown.length, total: threads.length })}
              </span>
              {/* A real control rather than "delete what you typed", because the empty
                  sentence below has to be able to name a way out and a placeholder is not
                  one. Drawn only while there is a query to clear. */}
              <button
                className="btn btn-xs btn-ghost"
                data-testid="deck-filter-clear"
                onClick={() => setFilter("")}
                title={t("deck.filter.clear.why")}
              >
                {t("deck.filter.clear")}
              </button>
            </>
          )}
        </>
      ) : (
        <div className="grow" />
      )}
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
              {t("deck.forgetAll.confirm", { n: storedCount })}
            </span>
            <button
              className="btn btn-xs btn-danger"
              data-testid="deck-forget-all-confirm"
              onClick={() => {
                setClearing(false);
                void s.forgetAllThreads();
              }}
            >
              {t("deck.forgetAll.do")}
            </button>
            <button className="btn btn-xs btn-ghost" onClick={() => setClearing(false)}>
              {t("deck.forgetAll.cancel")}
            </button>
          </>
        ) : (
          <button
            className="btn btn-xs btn-ghost"
            data-testid="deck-forget-all"
            onClick={() => setClearing(true)}
            title={t("deck.forgetAll.why")}
          >
            {t("deck.forgetAll")}
          </button>
        ))}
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
          <Shortcut action="thread.new" otherwise="New Thread above" /> starts one without
          waiting.
        </>
      ) : s.threadsLoaded === "failed" ? (
        // Not "you have none": a read that failed is no evidence about what is stored,
        // and that is the whole claim — said in five words now rather than in a clause
        // ("for a reason that says nothing about how many there are") which spent its
        // length explaining what "could not be read" already means.
        <>
          The Threads this project has run could not be read, so this empty list is no
          count of them. <Shortcut action="thread.new" otherwise="New Thread above" />{" "}
          still starts one.
        </>
      ) : (
        // Both halves an empty state owes: what is absent, and the way out. The third
        // sentence — "When several are running, this shows each one's purpose, state,
        // current action, and whether it needs you" — was neither. It described the
        // columns of a list the reader is looking at the space where it would be, and it
        // is the definition of a line skipped on the fifth visit.
        <>
          No agent Threads yet.{" "}
          <Shortcut action="thread.new" otherwise="New Thread above" /> starts one.
        </>
      )}
    </div>
  );

  return (
    // A named region, which is what puts the Deck in VoiceOver's rotor as a place to
    // jump to rather than as an unnamed run of rows between the composer and the
    // timeline. The name is the surface's own word for it.
    //
    // The hairline box is the redesign's: the list is one container of full-width rows
    // under the accent-edged queue, and the corner is what separates the two zones from
    // each other now that neither has a column of its own. `--radius-panel` at 8 where the
    // reference build draws 12, for the argument `ApprovalInbox` records above its own
    // edge — 8 is what is part of the app and the larger corner is what floats over it.
    <div
      className="col"
      role="region"
      aria-label="Deck"
      style={{
        minHeight: 0,
        flex: "none",
        border: "1px solid var(--tervin-hairline)",
        borderRadius: "var(--radius-panel)",
        overflow: "hidden",
      }}
    >
      {listBar}
      {emptyThreads}
      {/* A query that matches nothing is said out loud rather than left as a blank
          column, which reads identically to a workspace that has no Threads — and this
          one has plenty, which is the whole reason the box is on screen. */}
      {threads.length > 0 && shown.length === 0 && (
        // What the query searched — "each row's title, its runtime and the directory it
        // ran in" — is gone from here because the box directly above still says it, in
        // its own placeholder and its own `aria-label`. Two renderings of one fact, and
        // the one under an empty result is the one a reader meets while looking for a
        // way out rather than for a definition.
        <div className="empty" data-testid="deck-filter-empty">
          No Thread matches “{filter.trim()}”. <strong>Clear</strong> shows every Thread
          again.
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
              {t("deck.group.heading", { heading: group.heading, n: group.rows.length })}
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
                // No special case for equal totals: `decisions` is `pendingDecisions(s)`,
                // every pending approval including ones with `thread_id: null`. One waiting
                // Thread holding no request plus one loose request from a trigger gives
                // equal totals and "One decision each" over a Thread that has none.
                title={t("deck.decisions.why", {
                  decisions,
                  threads: group.rows.length,
                })}
              >
                {t("deck.decisions", { n: decisions })}
              </span>
            )}
          </div>
          {group.rows.map((row) => {
            const last = [...row.events].reverse().find((e) => e.payload.type !== "thread.state");
            const profile = s.agents?.profiles.find((p) => p.id === row.profileId);
            // Derived per row, per render. The Deck is the surface most likely to be
            // looking at a Thread nobody has selected, which is exactly where a state
            // written down at insert time would go quietly stale.
            const status = threadStatus(row, s.pendingApprovals);
            // What Tervin did with this Thread, against what the runtime says it is
            // doing. Null for a Thread this Tervin did not start, and the row then
            // says nothing about a checkout rather than assuming the default held.
            const placement = placementNote(row.placement, row.info?.metadata?.cwd);
            /**
             * How long this row has been in the state beside it, on the Deck's one clock.
             *
             * Only while it is working or waiting: what a finished Thread took is a fact
             * about the past, and the row's remaining width belongs to the sentence
             * saying how it ended — the same rule the task rows follow.
             *
             * **Measured from the last event rather than from a start time**, and that is
             * a narrower claim than "age" because it is the one this data supports. A
             * `ThreadView` has no `started_at`; what it has is events with a `ts`. So this
             * says how long since the Thread last did anything, which for the waiting
             * group is how long the question has been unanswered and for the working group
             * is how long since the last sign of life — both of which are what a reader
             * scanning a Deck wants, and neither of which is "how long has this run".
             *
             * A number and no bar. `TaskProgress` has no denominator by design and a
             * Thread has less: nothing here knows when it ends. Null for a Thread with no
             * events, which is a real state — a Thread that has started and not yet spoken
             * — and reads as no claim rather than `0s`.
             *
             * Hoisted out of the markup, where it was an inline arrow returning an
             * element, because the line it belongs on now has three other things that each
             * have to be able to say "nothing" — and a line drawn when all four are
             * nothing is an empty row of leading under every fresh Thread.
             */
            const age = (() => {
              const group = deckGroup(row.state);
              if (group !== "working" && group !== "waiting") return null;
              const at = row.events[row.events.length - 1]?.ts;
              const ms = at ? Date.parse(at) : NaN;
              if (!Number.isFinite(ms)) return null;
              return formatElapsed(now - ms);
            })();
            // Not the same claim as `· observed` beside the state, and not a duplicate of
            // it: this is about the session — the runtime gates its own tool calls and
            // Tervin sees the outcome — while the marker is about the state on this row.
            // They differ whenever Tervin is holding a request it can answer for a session
            // it does not otherwise gate.
            const providerGated =
              row.info?.permissions != null && !row.info.permissions.tervin_can_intercept;
            const summary = row.interruptedByRestart ? null : (last?.summary ?? null);
            const thirdLine =
              age !== null || summary !== null || row.interruptedByRestart != null || providerGated;
            return (
              <div
                key={row.id}
                className="row deck-row"
                // How the keyboard is put back on this row after its rename field closes.
                // The field is the only control in the row while it is open — the Rename
                // button that opened it is unmounted to give up the width — so closing it
                // left focus on `<body>` and the next keystroke went nowhere. The row is
                // not a `<li>` and has no id of its own to find it by, so it gets one.
                data-deck-row={row.id}
                style={{
                  width: "100%",
                  minWidth: 0,
                  // The row's own inset, so the controls sit inside the same edge the
                  // button's content does rather than against the panel wall.
                  paddingRight: "var(--sp-3)",
                  gap: "var(--sp-2)",
                }}
              >
              {/* Committed on Enter or on losing focus, abandoned on Escape — the same
                  three answers the tab strip's rename gives, because a reader who has
                  learned one should not have to learn the other.

                  Hoisted out of the row's own button. A `<button>` may not contain an
                  interactive descendant, and assistive technology treats a button's
                  subtree as presentational — so this field's `aria-label` was discarded
                  and a reader who pressed the Rename button beside the row landed in
                  something it could not describe. The pointer path worked only because
                  `autoFocus` moves DOM focus directly.

                  Held to the width of the title column it used to sit inside, and pinned
                  so a flex row cannot shrink it: the button beside it is the flexible
                  one and gives up exactly this width while a name is being typed, so
                  nothing else on the row moves. The old title stays drawn beside it,
                  which is what a reader renaming a row wants to see — the name being
                  replaced, next to its replacement. */}
              {renaming?.id === row.id && (
                <input
                  className="input"
                  data-testid="deck-rename-input"
                  autoFocus
                  value={renaming.value}
                  onChange={(e) => setRenaming({ id: row.id, value: e.target.value })}
                  onBlur={() => {
                    if (renaming.value.trim()) void s.renameThread(row.id, renaming.value);
                    setRenaming(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      // Claimed before the blur, because the blur handler is what commits
                      // and closes: the effect above reads this after the render that
                      // takes the field away.
                      returnToRow.current = row.id;
                      e.currentTarget.blur();
                    }
                    if (e.key === "Escape") {
                      e.preventDefault();
                      returnToRow.current = row.id;
                      setRenaming(null);
                    }
                    // The Deck's own chords must not fire while a name is being typed:
                    // this is a text field inside a list that answers keys.
                    e.stopPropagation();
                  }}
                  aria-label={t("deck.rename.label", { title: row.title })}
                  spellCheck={false}
                  style={{ width: TITLE_COLUMN, flex: "none" }}
                />
              )}
              <button
                className="row grow"
                onClick={() => {
                  // A row read back from the database has no events until it is opened.
                  // `openStoredThread` fetches them and derives the state from the
                  // stream — which is the true one, where the stored column is only what
                  // was last written to it. Opening a Thread is therefore also how its
                  // status corrects itself.
                  if (row.storedOnly) void s.openStoredThread(row.id);
                  else s.setActiveThread(row.id);
                  s.setSurface("agents");
                  // And show it. The surface has one column now, so a Thread's timeline
                  // takes the place of this list rather than standing beside it —
                  // pressing a row is what asks for that, and it is the only thing that
                  // does. Selecting and showing are two acts here and not one: the
                  // composer under the list sends to whichever agent is selected, so
                  // closing the timeline must not deselect the agent you are replying to.
                  onOpen?.(row.id);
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
                    row.id === s.activeThreadId ? "var(--tervin-raised)" : "transparent",
                }}
              >
                <span className={`dot dot-${status.tone}`} aria-hidden="true" />
                {/* The identity of the row, and the only part of it that is fluid. A
                    title here is a sentence somebody or some agent wrote — "Preserve the
                    scroll region across the alternate-screen switch" — and it used to be
                    held in a 150px column beside a runtime name in another. Two fixed
                    columns for one answer is what left every title reading
                    "Preserve the scroll regi…" while a fifth of the row sat empty. */}
                <span className="col grow" style={{ gap: "var(--sp-0)" }}>
                  {/* Double-click to rename, which is where a person reaches first and
                      costs no width in a row that has none to give. The button beside
                      the row carries the same action for anyone not using a pointer.
                      A `<span>` and not a control, so this stays legal inside the row's
                      button; the field it opens is a sibling of that button, for the
                      reason written above the row. */}
                  <span
                    className="truncate"
                    title={t("deck.title.why", { title: row.title })}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setRenaming({ id: row.id, value: row.title });
                    }}
                  >
                    {row.title}
                  </span>
                  {/* Who is running it and where, on one line under the title.
                      `Claude Code · tervin/pty-reflow` is the whole of what a reader needs
                      to tell two rows apart, and the Deck is where Threads are compared:
                      two with similar titles in different directories are otherwise
                      identical rows, and which one is pointed at your repo matters more
                      than either title.

                      The runtime is not truncated to a column any more — it shares this
                      line with the path, and the path is the half that gives way. A
                      profile is named by whoever created it and a runtime id can be an ACP
                      agent somebody registered, so neither string is Tervin's to bound;
                      what stops either painting across the state beside it is that this
                      whole line clips and carries both in its `title`. */}
                  <span
                    className="meta dim truncate"
                    data-testid="deck-thread-runtime"
                    title={[
                      profile?.name ?? row.runtimeId,
                      row.info?.metadata?.cwd,
                      placement?.claim,
                    ]
                      .filter(Boolean)
                      .join("\n")}
                  >
                    {profile?.name ?? row.runtimeId}
                    {(placement || row.info?.metadata?.cwd) && " · "}
                    {placement && placement.marker}
                    {placement && row.info?.metadata?.cwd && " · "}
                    {row.info?.metadata?.cwd && (
                      <span className="mono">{abbreviatePath(row.info.metadata.cwd)}</span>
                    )}
                  </span>
                  {/* What it last did, and how long ago — the one line on the row that is
                      about the present rather than about the arrangement. Drawn only where
                      there is something on it: a Thread that has started and not yet spoken
                      has no age, no summary and no marker, and a third line of empty
                      leading under every fresh row is what the reference build's two-line
                      rows avoid by not having one at all. This surface has it because the
                      information is real and there is nowhere else on the Deck for it. */}
                  {thirdLine && (
                    <span className="row" style={{ gap: "var(--sp-2)" }}>
                      {age !== null && (
                        <span
                          className="meta dim tabular"
                          style={{ flex: "none" }}
                          data-testid="deck-thread-age"
                          title={t("deck.age.why")}
                        >
                          {age}
                        </span>
                      )}
                      {/* A Thread that did not survive a restart says so where its last
                          event would have been, because it has none — the row is the
                          memory of a Thread rather than a Thread, and the events went with
                          the process.

                          "did not survive the restart" and not "failed": it did not fail,
                          it was cut off, and the difference is what tells a reader whether
                          to look for a mistake or simply start again. The state it was in
                          when the window closed is the one thing a restarted window cannot
                          ask anybody about, so it is carried verbatim from the snapshot.
                          Same rule `pane://supervisor-lost` gets right for a pane: a window
                          that cannot reach something says so rather than drawing an empty
                          screen. */}
                      {row.interruptedByRestart && (
                        <span
                          className="meta truncate grow"
                          data-testid="deck-thread-interrupted"
                          title={t("deck.interrupted.why", {
                            doing: row.interruptedByRestart.wasDoing.replace(/_/g, " "),
                            where: row.interruptedByRestart.cwd
                              ? t("deck.interrupted.in", { cwd: row.interruptedByRestart.cwd })
                              : "",
                          })}
                        >
                          {t("deck.interrupted", {
                            doing: row.interruptedByRestart.wasDoing.replace(/_/g, " "),
                          })}
                        </span>
                      )}
                      {summary !== null && (
                        <span className="meta truncate grow" title={summary}>
                          {summary}
                        </span>
                      )}
                      {providerGated && row.info?.permissions && (
                        <span
                          className="chip meta"
                          style={{ flex: "none" }}
                          title={row.info.permissions.explanation}
                        >
                          {t("deck.providerGated")}
                        </span>
                      )}
                    </span>
                  )}
                </span>
                {/* The three right-aligned answers, in the order a reader asks them:
                    what is it doing, could I stop it, what has it cost. Right-aligned so
                    the eye runs down one edge per question rather than down a ragged one.

                    **`· observed` stays on the state and is not moved into the column
                    beside it**, and that is a scope decision rather than an oversight. The
                    marker is one string drawn identically by five surfaces — the Deck, the
                    Plan header, the Thread header, the inspector and the status rail — and
                    `app.threadstate.dom.test.tsx` asserts all five agree on it, character
                    for character. Renaming it to the redesign's "cannot be stopped" in one
                    of the five is how a vocabulary ends up half-migrated, so the rename is
                    a product-wide change and belongs in one commit with those five. Until
                    then a Thread Tervin cannot hold says so twice, in two vocabularies. */}
                <span
                  className={`meta tone-${status.tone} truncate`}
                  style={{ minWidth: STATE_COLUMN, flex: "none", textAlign: "right" }}
                  data-testid="deck-thread-state"
                  title={status.note ?? undefined}
                >
                  {status.label}
                  {!status.enforceable && " · observed"}
                </span>
                {/* Whether an answer here would actually stop anything, as a word and in
                    the two colours the redesign rations: green is a gate that holds and the
                    accent is a question you can answer but not enforce. The word carries the
                    state on its own — the colour reinforces it and never replaces it — and
                    the sentence saying *why* is the `title`, which is the runtime's own
                    explanation where it gave one.

                    Drawn on every row rather than only on the un-stoppable ones. A marker
                    that appears only in the bad case is a marker a reader has to know the
                    absence of, and "I can stop this one" is exactly as load-bearing an
                    answer as its opposite. */}
                <span
                  className={`meta truncate ${status.enforceable ? "tone-green" : "tone-teal"}`}
                  style={{ width: GATE_COLUMN, flex: "none", textAlign: "right" }}
                  data-testid="deck-thread-gate"
                  title={
                    status.note ?? t("deck.gate.why")
                  }
                >
                  {status.enforceable ? t("gate.stoppable") : t("gate.unstoppable")}
                </span>
                {/* What it has been observed costing. A figure only where a runtime sent
                    a `cost.updated` snapshot that priced the work; a phrase, and never
                    `$0.00`, where none has arrived. Absent is not free. */}
                <span
                  className="meta truncate tabular"
                  style={{ width: COST_COLUMN, flex: "none", textAlign: "right" }}
                  data-testid="deck-thread-cost"
                  title={
                    observedCost(row)
                      ? t("deck.cost.why")
                      : // Both reasons stay, because between them they are why the cell
                        // is not a number and neither is a fault: a runtime that prices
                        // nothing, and a row whose events are still on disk.
                        t("deck.cost.none.why")
                  }
                >
                  {observedCost(row) ?? t("deck.cost.none")}
                </span>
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
                  is the control this product spends its time removing.

                  `tree-row-action` like the two beside it, which it was not. The three
                  controls a Deck row can carry followed two different rules: Rename and
                  Forget waited for the row to be hovered or focused, and Plan was drawn
                  permanently — so a list of a dozen agents that had each proposed a plan
                  was a column of a dozen buttons standing in the lane the eye runs down
                  to compare states. The reveal is `visibility`, so the width is reserved
                  whether or not the button is on screen and nothing reflows under the
                  pointer; what changes is how much of the row is drawn while it is being
                  scanned rather than used. */}
              {(row.hasPlan || row.events.some((e) => e.payload.type === "plan.proposed")) && (
                <button
                  className="btn btn-xs btn-ghost tree-row-action"
                  style={{ flex: "none" }}
                  data-testid="deck-open-plan"
                  title={t("deck.plan.why")}
                  onClick={() => {
                    // The events have to be there for the plan review to find the
                    // proposal, and a stored row has none until it is opened.
                    if (row.storedOnly) void s.openStoredThread(row.id);
                    else s.setActiveThread(row.id);
                    // Specs, which is where the plan review is drawn from phase 2b on.
                    s.setSurface("specs");
                  }}
                >
                  {t("deck.plan")}
                </button>
              )}
              {/* The same action the title's double-click carries, reachable without a
                  pointer. `tree-row-action` keeps it out of the row until the row is
                  hovered, focused or selected, so it costs no width in a list that is
                  read by scanning. */}
              {renaming?.id !== row.id && (
                <button
                  className="btn btn-xs btn-ghost tree-row-action"
                  style={{ flex: "none" }}
                  data-testid="deck-rename-thread"
                  title={t("deck.rename.why", { title: row.title })}
                  onClick={(e) => {
                    e.stopPropagation();
                    setRenaming({ id: row.id, value: row.title });
                  }}
                >
                  {t("deck.rename")}
                </button>
              )}
              {row.storedOnly && (
                <button
                  className="btn btn-xs btn-ghost tree-row-action"
                  style={{ flex: "none" }}
                  data-testid="deck-forget-thread"
                  title={t("deck.forget.why", { title: row.title })}
                  onClick={() => void s.forgetThread(row.id)}
                >
                  {t("deck.forget")}
                </button>
              )}
              </div>
            );
          })}
        </Fragment>
      ))}
    </div>
  );
}
