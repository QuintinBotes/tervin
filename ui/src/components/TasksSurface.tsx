/**
 * Tasks: the things that can be run again, and the background work this session did.
 *
 * Two columns inside zone 2, which is what spec 21.4 asks for — a list on the left and
 * step detail on the right. What took working out is what belongs in the list.
 *
 * ## The Deck is right about what a `Task` is, so this is built on two models
 *
 * `api.TaskKind` is `project_index | history_retention`: background work the host starts
 * on its own, exactly as spec 16.5 defined it, and `AgentDeck` already renders every one
 * of them in its Background group. A Tasks surface showing only those would be the Deck
 * a second time.
 *
 * The saved plan spec 21.4 describes — *"a named sequence of steps that has been run
 * before and can be run again"* — already exists too, and it is a `.tervin/` workflow:
 * a file the project committed, rendered into command lines by the host and run one step
 * at a time by `lib/steprunner.ts`. Until now the only way to reach one was the Workflows
 * overlay. Spec 21.4's own rule settles which of the two wins — *if the Deck and the
 * Tasks surface disagree about what a task is, the Deck is right* — so neither model is
 * forked: the background tasks are `api.Task` read straight, and the sequences are
 * `api.workflows()` read straight.
 *
 * That reinterpretation is why **nothing saves a plan from the Plan surface**, which the
 * slice's exit sentence asked for. `.tervin/` arrives with `git clone` and is the one
 * directory `no_route_here_writes_or_runs_anything` fails the build over, so putting an
 * agent's plan into a project's committed sequences is a write with its own consent
 * question rather than a control added here. The spec's 21.4 section carries the
 * correction; this is the same statement at the code, so the two cannot drift.
 *
 * ## The right column is the host's strings, never this file's
 *
 * `lib/steprunner.ts` is the one place in the product that presses Return, and its header
 * says what buys that: consent given to a sequence shown in full beforehand. The step
 * detail here is that showing, so the lines it draws are exactly what `workflow_plan`
 * returned — nothing is assembled out of a name and an argument on this side, for the
 * reason `Workflows` gives about a second renderer eventually disagreeing with
 * `saved::render` about `${HOME}`.
 *
 * ## Per-step state is derived, never kept
 *
 * A step's state comes from the store's single `stepRun` on every read, through
 * `stepStateWord`. That is spec 15.6's rule and it is what makes the spec's own example
 * work: a permission answered at the well moves `phase`, and this surface's step 4
 * changes in the same store update rather than from a copy it would have to be told to
 * refresh.
 *
 * What it is **not** checked against is the Deck and the inspector, which the exit
 * sentence named: neither draws a sequence run — `AgentDeck` draws `api.Task` background
 * work and `ContextInspector` has no `stepRun` subject — so there is no second rendering
 * to agree with, and adding one would be the model fork the paragraph above refuses. The
 * drift that clause was aimed at is a second copy of run state going stale, and deriving
 * on every read is what makes that unrepresentable rather than merely tested for.
 *
 * ## Nothing here is enabled by a file existing
 *
 * `workflow_plan` refuses until this project's `.tervin/` has been read and enabled, and
 * again after any of it changes. So a repository that arrives with a clone lists its
 * sequences and can start none of them, and this surface draws the route to that question
 * instead of a Run control that fails when it is pressed. That is the same answer
 * `Workflows` gives and deliberately not a second refusal path.
 *
 * ## The triggers group watches; Settings edits
 *
 * **Settings → Triggers is the editor; the Tasks surface is where a trigger is watched.**
 * The same division spec 21.8 draws between the connections overlay and the Hosts tab,
 * in the same words, and written into `components/Triggers.tsx` as well — two ways to
 * reach one list is how one of them goes stale. So there is no field and no tick box
 * down here: a trigger is drawn as the sentence `triggerSentence` composes, with the
 * state word `triggerStanding` derives and the time the store recorded it last matching,
 * and the route to changing any of it is the chord this group prints.
 *
 * Both halves of the sentence are `lib/triggers.ts`'s, which is what keeps the editor
 * and this from describing one trigger two ways. What is *not* claimed here is the rest
 * of spec 21.5's example sentence — *on every push to main · at 09:00*. There is no push
 * trigger and no schedule in this build; a trigger is a regular expression over one line
 * of a pane's output, and drawing a column for the two conditions Tervin cannot evaluate
 * would be the interface implying it can.
 *
 * ## The four state words, and the ones that are deliberately not here
 *
 * `waiting` is the only one about something in flight, and it is the pending set read
 * back: a request raised under this trigger's actor, unanswered. It is drawn because it
 * *persists* — it is on screen until a person decides, which is the whole of what spec
 * 21.5 asks for.
 *
 * The other things that stand between a match and a command are not words here.
 * `runTriggerCommands` holds a match back for six named reasons — its own run has not
 * finished, it is waiting for the command it matched in to reach a prompt, it is inside
 * its cooldown, the pane is busy, the pane is gone, the pane reports no command
 * boundary — and each of those is already said in the notice rail, once per reason, by
 * the module that decided it. Repeating them here would be a second rendering of one
 * outcome, which is how two accounts of the same event come to disagree; and they are
 * held in module state at the rate output arrives, so drawing them would mean putting
 * that rate into the store. A trigger waiting for the prompt of the command it matched
 * in therefore reads `in force`, because it is: nothing has been put to Tervin Rules and
 * nothing has been written.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { TwoColumn } from "../App";
import * as api from "../lib/api";
import { describeLastRun, originKey, type LastRun } from "../lib/runrecord";
import {
  describeStepRun,
  livePorts,
  startStepRun,
  stepStateWord,
  type StepRun,
  type StepRunHandle,
} from "../lib/steprunner";
import { describeError, useWorkspace } from "../lib/store";
import {
  triggerSentence,
  triggerStanding,
  type TriggerStanding,
} from "../lib/triggers";
import { Shortcut } from "./Shortcut";
import { paneObservability, stepPaneAccess } from "./TerminalPane";

/**
 * A task's state to the colour it is drawn in.
 *
 * The Deck's own table, and the same argument for it: `running` is teal rather than
 * amber because a task asks the user for nothing, ever, and amber is the colour that
 * means "answer me". Duplicated rather than imported because the Deck's copy is private
 * to a component whose rows are a different shape; if a third reader appears, that is
 * the point at which it becomes a shared constant rather than before.
 */
const TASK_TONE: Record<api.TaskState, string> = {
  running: "teal",
  succeeded: "green",
  failed: "red",
  cancelled: "muted",
};

/**
 * How often a running task's elapsed time is redrawn, in milliseconds.
 *
 * One second, because that is the resolution it is shown at — the same constant and the
 * same reasoning as the Deck's rows and `BlocksPanel`'s. The interval exists only while
 * something is actually running, so a surface with nothing in flight has no timer: this
 * is a clock, not an animation, and the rule against looping animation is what rules out
 * the alternative — a spinner over work whose end nobody can predict.
 */
const TASK_TICK_MS = 1000;

/**
 * A trigger's state word to the colour it is drawn in.
 *
 * `waiting` is amber because amber is the colour that means "answer me", which is
 * exactly what it is: a permission request raised in a trigger's name and nobody has
 * decided it. That is the opposite of a running task, whose teal says the same thing the
 * Deck's does — this asks the user for nothing.
 *
 * `not running` is amber rather than red: the trigger is stored and the host has said
 * why it is not compiled, which is a thing to fix rather than a failure that happened.
 * `in force` and `off` are `muted`, because a trigger doing exactly what it was set up
 * to do is not news — colour is not decoration here, it marks the two rows worth
 * looking at.
 */
const TRIGGER_TONE: Record<TriggerStanding["word"], string> = {
  waiting: "amber",
  "not running": "amber",
  "in force": "muted",
  off: "muted",
};

/**
 * How long a running task has been going.
 *
 * Whole seconds, for the reason the tick is one second. Clamped at zero rather than
 * allowed to go negative: the timestamp is the host's and the clock is the browser's,
 * and the two can disagree by a few milliseconds at the moment a task starts.
 */
function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

export function TasksSurface({
  narrow = false,
}: {
  /**
   * Whether the window is too narrow to hold two columns.
   *
   * Told rather than measured, which is `TopBar`'s rule and for its reason: a second
   * `window.innerWidth` listener is a second answer to the question `App` already
   * answers, and the two disagree for a frame on every drag of the window's edge.
   *
   * The default is the wide layout, for a caller that renders this outside the surface
   * switch. `App` passes it, so this collapses at the same threshold Plan, Agents, Review
   * and History do — one surface holding two columns where the rest have folded would be
   * a window that reflowed everywhere except here.
   */
  narrow?: boolean;
}) {
  const s = useWorkspace();
  const tasks = s.tasks;
  const running = tasks.filter((t) => t.state === "running").length;
  const [now, setNow] = useState(() => Date.now());

  const [list, setList] = useState<api.WorkflowList | null>(null);
  /** Why the listing could not be read, said in the column rather than on the rail. */
  const [listProblem, setListProblem] = useState<string | null>(null);
  /** The stored trigger set as the host last served it, or null before it answered. */
  const [triggers, setTriggers] = useState<api.TriggerSet | null>(null);
  /** Why the trigger set could not be read at all, which is not "you have none". */
  const [triggerProblem, setTriggerProblem] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [plan, setPlan] = useState<api.WorkflowPlan | null>(null);
  const [planProblem, setPlanProblem] = useState<string | null>(null);
  /**
   * The path the newest {@link openPlan} asked about, so a slower earlier answer is dropped.
   *
   * A ref rather than state: it is written and read inside one async call and nothing
   * renders from it, so a re-render for it would be a re-render for nothing.
   */
  const planWanted = useRef<string | null>(null);
  /** The run this surface started, so a run somebody else started is not drawn as ours. */
  const [runId, setRunId] = useState<string | null>(null);
  const handle = useRef<StepRunHandle | null>(null);

  useEffect(() => {
    if (running === 0) return;
    const handle = setInterval(() => setNow(Date.now()), TASK_TICK_MS);
    return () => clearInterval(handle);
  }, [running]);

  // Read when the surface opens rather than from a store field, for the reason the
  // Workflows panel reads it on open: the listing is of files on disk, and a `git pull`
  // since it was last read is exactly the case where a stale one would offer a sequence
  // that is no longer in the repository.
  useEffect(() => {
    api
      .workflows()
      .then(setList)
      .catch((e) => setListProblem(describeError(e)));
  }, []);

  // The same read `Triggers` makes and for the same reason it makes it on open: what is
  // in force is the host's answer, and a set edited in Settings since this surface was
  // last looked at would otherwise be drawn as it was. Not a store field, because the
  // one thing about a trigger that changes while this is on screen — when it last
  // matched — is a store field already and arrives on its own event.
  useEffect(() => {
    api
      .triggersList()
      .then(setTriggers)
      .catch((e) => setTriggerProblem(describeError(e)));
  }, []);

  /**
   * Ask the host for the lines the selected sequence would submit.
   *
   * With no values, which is not the same as with none filled in: `workflow::fill`
   * substitutes every declared default, so a sequence whose holes all have defaults comes
   * back complete. What is left standing is a hole with no default, and those are named
   * on screen with the route to the one screen that can fill them.
   */
  const openPlan = useCallback(async (path: string) => {
    planWanted.current = path;
    setSelected(path);
    setPlan(null);
    setPlanProblem(null);
    try {
      const opened = await api.workflowPlan(path, []);
      // Two clicks are two independent round trips with no ordering between them, so an
      // earlier one landing second has to be dropped rather than drawn. Nothing else in
      // this column can catch it: `selected` moved the moment the row was pressed, so the
      // right-hand pane would carry one sequence's name, description and last-run record
      // above another's command lines, and `ofChosen` would be false — pressing Run would
      // then start a sequence this column says nothing about at all.
      if (planWanted.current !== path) return;
      setPlan(opened);
    } catch (e) {
      if (planWanted.current !== path) return;
      // Said in this column rather than pushed to the notice rail, whichever kind it is.
      // The two the host raises by name — `workspace_not_enabled` and `no_such_workflow`
      // — are both about the sequence the reader has just chosen, and a sentence about it
      // belongs where they are looking. Anything else is a failure, and a failure that
      // left this column blank would look like the row did nothing.
      setPlanProblem(describeError(e));
    }
  }, []);

  const enabled = list?.consent.state === "given";
  const tab = s.tabs.find((t) => t.id === s.activeTabId);
  const paneId = tab?.activePaneId ?? null;
  const chosen = list?.workflows.find((w) => w.path === selected) ?? null;
  /**
   * The run this surface started, if it is a run of the sequence now on screen.
   *
   * Both halves matter. `runId` keeps a run somebody else started from being drawn as
   * ours; the origin check keeps the run we did start from being drawn against a
   * *different* sequence — select another row after a run and the step words would
   * otherwise be the previous sequence's, one per step, against these commands.
   */
  const own = runId && s.stepRun?.id === runId ? s.stepRun : null;
  const ofChosen =
    own !== null &&
    chosen !== null &&
    list !== null &&
    own.origin?.root === list.project_root &&
    own.origin.path === chosen.path;
  const run = ofChosen ? own : null;
  /**
   * A sequence somewhere in the workspace that has not finished.
   *
   * One at a time, and the reason is the store rather than the runner: `stepRun` is a
   * single slot, so a second run would overwrite the first one's progress and every
   * sentence about either would be about whichever reported last. It is not `run` above:
   * this surface draws its own run as a run, and what this catches is one started
   * somewhere else.
   */
  const inFlight = s.stepRun && s.stepRun.outcome === null ? s.stepRun : null;

  function start(ready: api.WorkflowPlan, root: string) {
    if (!paneId) {
      s.pushNotice("There is no pane to run a sequence in.");
      return;
    }
    const started = startStepRun(
      {
        name: ready.name,
        paneId,
        cwd: s.panes[paneId]?.cwd ?? null,
        steps: ready.steps.map((step) => ({ name: step.name, command: step.command })),
        // What makes the run recordable. The path is relative to `.tervin/`, so the root
        // travels with it — see `runrecord.ts` on why one without the other would show
        // one repository's last run against another's file.
        origin: { root, path: ready.path },
      },
      livePorts(stepPaneAccess),
    );
    handle.current = started;
    setRunId(started.id);
    void started.outcome.then(() => {
      // Said once on the rail as well as here, because a sequence outlives the surface:
      // it is normal to start one and go and look at the pane it is running in. The
      // sentence comes from `describeStepRun` so the two cannot differ.
      const finished = useWorkspace.getState().stepRun;
      if (finished && finished.id === started.id) {
        useWorkspace.getState().pushNotice(describeStepRun(finished));
      }
    });
  }

  return (
    <TwoColumn
      narrow={narrow}
      listLabel="Tasks"
      leftWidth={s.listColumnWidth}
      onResize={s.setListColumnWidth}
      left={
        <div className="col" style={{ minHeight: 0, width: "100%" }}>
          <div className="panel-header">
            <span className="label">Tasks</span>
            {/* Tabular because the running count moves while this header is on screen.
                Both numbers are named rather than folded into one: a total that included
                the finished ones would answer neither "what is happening now" nor "what
                has this session done". */}
            <span className="meta tabular truncate grow" data-testid="tasks-counts">
              {[
                tasks.length > 0 ? `${tasks.length} this session` : null,
                running > 0 ? `${running} running` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>

          <div className="grow" style={{ overflow: "auto", minHeight: 0 }}>
            {/* Provenance before the list, because the list on its own reads as
                Tervin's.

                Reported as *"Where the hell does the tasks feed from? It seems to be
                prepopulated with some random shit."* It is not random and nothing here
                could run: every sequence is a file in `.tervin/workflows/` that arrived
                with the repository, each row is marked *Never run from Tervin*, and
                consent is per sequence. All of that was already true and all of it was
                below the fold — the surface led with the rows and buried the trust
                boundary, so it read as "Tervin found these for you" rather than "this
                repository brought these, and none of them can run".

                It also says what the word covers, because the surface holds three
                different things and the Deck holds a fourth view of one of them. One
                line at the top is what spec 39.4 asks for and is cheaper than three
                headings each explaining themselves. */}
            <div
              className="meta"
              data-testid="tasks-provenance"
              style={{
                padding: "var(--sp-3) var(--sp-6)",
                borderBottom: "1px solid var(--tervin-line)",
                textWrap: "pretty",
              }}
            >
              Sequences and triggers are files committed in{" "}
              <code className="mono">.tervin/</code> by whoever wrote{" "}
              {list?.project_root ? (
                <span className="mono">{basename(list.project_root)}</span>
              ) : (
                "the open project"
              )}
              . Tervin reads them and runs none of them: a sequence lists every line
              before it sends any, and you consent to the whole of it. Background work
              below is this session&rsquo;s own, and is the only thing here Tervin
              started.{" "}
              {/* Said because the word means two things in this product and a reader
                  arriving from the Plan surface has just used the other one. Their six
                  steps went to an agent, so what they are looking for is one Thread on
                  Agents — and a surface called Tasks that lists neither is a surface
                  that looks broken rather than one that is about something else. */}
              <strong>A plan&rsquo;s steps are not listed here.</strong> Those run inside
              a Thread, which is on Agents.
            </div>
            <Sequences
              list={list}
              problem={listProblem}
              enabled={enabled}
              records={s.workflowRuns}
              selected={selected}
              onChoose={(path) => void openPlan(path)}
              onOpenDirectory={() => s.setWorkspaceDirOpen(true)}
            />
            <TriggerList
              set={triggers}
              problem={triggerProblem}
              fires={s.triggerFires}
              pending={s.pendingApprovals}
            />
            <BackgroundWork tasks={tasks} now={now} />
          </div>
        </div>
      }
      right={
        <StepDetail
          workflow={chosen}
          plan={plan}
          problem={planProblem}
          enabled={enabled}
          root={list?.project_root ?? null}
          run={run}
          inFlight={inFlight}
          paneId={paneId}
          record={chosen && list ? recordFor(s.workflowRuns, list.project_root, chosen.path) : null}
          onRun={(ready, root) => start(ready, root)}
          onCancel={() => handle.current?.cancel()}
          onFill={(path) => s.setWorkflowsOpen(true, path)}
        />
      }
    />
  );
}

/**
 * How one sequence in this project last went, or null if it has not.
 *
 * Both halves of the key in one place, so the row and the detail pane cannot look a
 * record up two slightly different ways and disagree about whether there is one.
 */
function recordFor(
  records: Record<string, LastRun>,
  root: string,
  path: string,
): LastRun | null {
  return records[originKey({ root, path })] ?? null;
}

/** A section heading inside the list column, in the one geometry both groups use. */
function GroupHeader({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="row"
      style={{
        gap: "var(--sp-2)",
        alignItems: "center",
        padding: "var(--sp-2) var(--sp-4)",
        borderBottom: "1px solid var(--tervin-line)",
      }}
    >
      {children}
    </div>
  );
}

/** The project's runnable sequences, and whatever stands between them and running. */
function Sequences({
  list,
  problem,
  enabled,
  records,
  selected,
  onChoose,
  onOpenDirectory,
}: {
  list: api.WorkflowList | null;
  problem: string | null;
  enabled: boolean;
  records: Record<string, LastRun>;
  selected: string | null;
  onChoose: (path: string) => void;
  onOpenDirectory: () => void;
}) {
  return (
    <>
      <GroupHeader>
        <span className="label">Runnable sequences</span>
        <span className="meta truncate grow" title={list?.project_root ?? undefined}>
          {list ? ".tervin/workflows/" : "Reading .tervin/…"}
        </span>
      </GroupHeader>

      {problem && (
        <div
          className="meta selectable"
          data-testid="tasks-sequences-problem"
          style={{ padding: "var(--sp-2) var(--sp-4)", textWrap: "pretty" }}
        >
          {problem}
        </div>
      )}

      {list && !enabled && list.workflows.length > 0 && (
        // The route to the question rather than a row that fails when pressed. One
        // refusal for one cause: the rows below carry no Run control either, and neither
        // says it again.
        <div
          className="col"
          data-testid="tasks-not-enabled"
          style={{
            gap: "var(--sp-2)",
            padding: "var(--sp-3) var(--sp-4)",
            borderBottom: "1px solid var(--tervin-line)",
          }}
        >
          <span className="meta" style={{ textWrap: "pretty" }}>
            {list.consent.state === "stale"
              ? "This project's .tervin/ has changed since it was enabled, so nothing in it can be started until it has been read again."
              : "This project's .tervin/ is not enabled. These files arrived with the repository, and none of them can be started until the command lines in them have been read."}
          </span>
          <div className="row" style={{ gap: "var(--sp-2)" }}>
            <button
              className="btn btn-xs"
              data-testid="tasks-open-directory"
              onClick={onOpenDirectory}
            >
              Open Project directory
            </button>
          </div>
        </div>
      )}

      {list && list.workflows.length === 0 && !problem && (
        // No control and no chord, and that is the honest answer rather than a missing
        // one: Tervin reads `.tervin/` and never writes it, so there is no button here
        // that would create a sequence.
        <div className="empty" data-testid="tasks-sequences-empty">
          This project has no runnable sequences. One is a YAML file you commit to{" "}
          <code>.tervin/workflows/</code>; Tervin reads that directory and never writes
          it, and a <code>steps:</code> list is a sequence that stops at the first step
          which does not succeed.
        </div>
      )}

      {list?.workflows.map((workflow) => (
        <SequenceRow
          key={workflow.path}
          workflow={workflow}
          record={recordFor(records, list.project_root, workflow.path)}
          selected={workflow.path === selected}
          onChoose={onChoose}
        />
      ))}

      {/* A file in the directory that could not be read. Listed rather than dropped: it
          is a sequence somebody committed and this surface is where they will look for
          it, and a listing that quietly held back the broken one would leave them
          wondering whether the file is even being seen. */}
      {list?.problems.map((problem) => (
        <div
          key={problem.path}
          data-testid="tasks-sequence-problem"
          className="col"
          style={{ gap: "var(--sp-0)", padding: "var(--sp-2) var(--sp-4)" }}
        >
          <span className="truncate">{problem.path}</span>
          {/* The parser's own message, line and column included. Whoever committed the
              file is the reader of this, and "invalid workflow" tells them nothing. */}
          <span className="meta selectable" style={{ textWrap: "pretty" }}>
            {problem.sentence}
          </span>
        </div>
      ))}

      {list?.truncated && (
        <div className="meta" style={{ padding: "var(--sp-2) var(--sp-4)" }}>
          Discovery stopped at its cap, so this is part of what is in there rather than
          all of it.
        </div>
      )}
    </>
  );
}

/**
 * One sequence: what it is, and how it last went.
 *
 * A button whether or not `.tervin/` is enabled, and that is not the same as offering to
 * run it — what it opens is the step detail, which is reading. The Run control lives in
 * that column and is what consent gates.
 */
function SequenceRow({
  workflow,
  record,
  selected,
  onChoose,
}: {
  workflow: api.WorkflowView;
  record: LastRun | null;
  selected: boolean;
  onChoose: (path: string) => void;
}) {
  const steps = workflow.steps.length;
  return (
    <div
      data-testid="tasks-sequence-row"
      // `.list-row`, so the selection is the 2px teal left border every other list
      // column in the product uses rather than a fill invented here.
      className="list-row col"
      role="button"
      tabIndex={0}
      aria-selected={selected}
      onClick={() => onChoose(workflow.path)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onChoose(workflow.path);
        }
      }}
      style={{
        gap: "var(--sp-0)",
        alignItems: "stretch",
        padding: "var(--sp-2) var(--sp-4)",
        cursor: "pointer",
      }}
    >
      <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
        <span className="truncate grow" title={workflow.name} data-testid="tasks-sequence-name">
          {workflow.name}
        </span>
        {/* What the file actually is. A Warp file is one command however many lines it
            spans; only a `steps:` file has a step that a later one waits on. */}
        <span className="chip" style={{ flex: "none" }}>
          {workflow.format === "warp"
            ? "Warp format · one command"
            : `${steps} step${steps === 1 ? "" : "s"}`}
        </span>
      </div>
      <span className="meta truncate" title={workflow.path}>
        {workflow.path}
      </span>
      {/* The row's whole reason for existing, per spec 21.4: what happened last time, as
          a state word and a concrete duration — or the sentence that says Tervin has no
          record, which is a narrower claim than "this has never run". */}
      <span className="meta tabular" data-testid="tasks-sequence-lastrun">
        {describeLastRun(record)}
      </span>
    </div>
  );
}

/**
 * The triggers this window is watching: what fires each one, and when it last did.
 *
 * The user's own set and the project's committed one, in that order and told apart by a
 * chip — not merged, because they are not the same kind of thing: one was typed here and
 * the other arrived with a `git clone`, and `.tervin/` gates the two actions that leave
 * the pane for exactly that reason.
 */
function TriggerList({
  set,
  problem,
  fires,
  pending,
}: {
  set: api.TriggerSet | null;
  problem: string | null;
  fires: Record<string, number>;
  pending: api.ApprovalRequest[];
}) {
  const all = set ? [...set.triggers, ...set.project] : [];
  return (
    <>
      <GroupHeader>
        <span className="label">Triggers</span>
        {/* The host's count of what is compiled and matching, which is not the same as
            how many rows are below: a stored trigger that is switched off or does not
            compile is drawn and matches nothing, and `in_force` is what says so. */}
        <span className="meta truncate grow" data-testid="tasks-triggers-count">
          {set ? `${set.in_force} in force` : "Reading your triggers…"}
        </span>
      </GroupHeader>

      {/* The division, said here as well as in `components/Triggers.tsx` and in the same
          words. Drawn rather than left to a comment, because a reader of this column is
          exactly the person about to look for the control that changes a trigger. */}
      <div
        className="meta"
        data-testid="tasks-triggers-division"
        style={{ padding: "var(--sp-2) var(--sp-4)", textWrap: "pretty" }}
      >
        Settings → Triggers is the editor; this is where a trigger is watched. Open it
        with <Shortcut action="settings.open" otherwise="Settings in the top bar" />.
        Times below are this window&apos;s: nothing on disk records when a trigger fired,
        so nothing here survives a restart.
      </div>

      {problem && (
        <div
          className="meta tone-amber selectable"
          data-testid="tasks-triggers-problem"
          style={{ padding: "var(--sp-2) var(--sp-4)", textWrap: "pretty" }}
        >
          Your triggers could not be read: {problem}
        </div>
      )}

      {/* The host's own sentence for a stored set it could not parse. Kept apart from an
          empty set, which is what it would otherwise look like — the difference between
          "you have written none" and "the ones you wrote are not running" is the whole
          reason `unreadable` crosses the boundary. */}
      {set?.unreadable && (
        <div
          className="meta tone-amber selectable"
          data-testid="tasks-triggers-unreadable"
          style={{ padding: "var(--sp-2) var(--sp-4)", textWrap: "pretty" }}
        >
          {set.unreadable}
        </div>
      )}

      {set && all.length === 0 && !set.unreadable && (
        <div className="empty" data-testid="tasks-triggers-empty">
          No triggers. One is a regular expression matched against each line a pane
          prints, and a list of what a match does — note it on the Block, say so in the
          notice rail, run a command through Tervin Rules, or start a Thread with that
          command&apos;s output attached. They are written in{" "}
          <strong>Settings → Triggers</strong>, and a project can commit its own to{" "}
          <code>.tervin/triggers.toml</code>.
        </div>
      )}

      {all.map((trigger) => (
        <TriggerRow
          key={`${trigger.source}:${trigger.id}`}
          trigger={trigger}
          firedAt={fires[trigger.id] ?? null}
          standing={triggerStanding(trigger, {
            problem: set?.problems.find((p) => p.id === trigger.id)?.sentence ?? null,
            // The answer as of the host's last read, which is what `triggers_list`
            // returns and what actually gated the last match — not `workspace_dir`'s,
            // which is a second read of the same question and can be a moment apart.
            consent: set?.project_consent ?? { state: "unasked" },
            pending,
          })}
        />
      ))}
    </>
  );
}

/**
 * One trigger: what fires it, what that does, what it is doing, and when it last did.
 *
 * A row and not a button, for `TaskRow`'s reason turned around: there is somewhere to
 * go, and it is Settings, which the group header already routes to once. A row that
 * opened the editor would be one more route to one screen, per trigger.
 */
function TriggerRow({
  trigger,
  firedAt,
  standing,
}: {
  trigger: api.Trigger;
  firedAt: number | null;
  standing: TriggerStanding;
}) {
  // Exhaustive rather than defaulted, unlike `TaskRow`'s: this word is derived here,
  // from facts this build understands, so there is no such thing as one from a newer
  // host that would need a fallback.
  const tone = TRIGGER_TONE[standing.word];
  return (
    <div
      data-testid="tasks-trigger-row"
      className="col"
      style={{
        gap: "var(--sp-0)",
        padding: "var(--sp-2) var(--sp-4)",
        borderBottom: "1px solid var(--tervin-line)",
      }}
    >
      <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
        <span className="truncate grow" title={trigger.name} data-testid="tasks-trigger-name">
          {trigger.name}
        </span>
        {trigger.source === "project" && (
          <span
            className="chip"
            style={{ flex: "none" }}
            title="Committed to this project's .tervin/triggers.toml. Tervin reads that directory and never writes it, so this one is not editable here or in Settings."
          >
            from .tervin/
          </span>
        )}
        {/* The state as a word in its own colour, which is `docs/DESIGN.md`'s rule. Four
            words, and each is somebody else's fact — see `triggerStanding`. */}
        <span
          className={`meta tone-${tone}`}
          style={{ flex: "none" }}
          data-testid="tasks-trigger-state"
        >
          {standing.word}
        </span>
      </div>

      {/* The whole trigger in one sentence, composed by the same function the editor's
          rows use. `selectable` because the half of it inside the slashes is a regular
          expression somebody will want to copy. */}
      <span
        className="meta truncate selectable"
        title={triggerSentence(trigger)}
        data-testid="tasks-trigger-sentence"
      >
        {triggerSentence(trigger)}
      </span>

      {standing.note && (
        <span
          className={`meta tone-${tone}`}
          style={{ textWrap: "pretty" }}
          data-testid="tasks-trigger-note"
        >
          {standing.note}
        </span>
      )}

      {/* The narrow claim, and the reason it is narrow is in the store's own field: no
          timestamp is kept anywhere on disk, so "has not matched" would be a claim about
          history this build does not have. What it says instead is what this window
          saw. */}
      <span className="meta tabular" data-testid="tasks-trigger-lastfired">
        {firedAt === null
          ? "Has not matched since this window opened"
          : `Last matched ${new Date(firedAt).toLocaleTimeString([], { hour12: false })}`}
      </span>
    </div>
  );
}

/** Every `api.Task` the session has, newest first, under the sequences. */
function BackgroundWork({ tasks, now }: { tasks: api.Task[]; now: number }) {
  return (
    <>
      <GroupHeader>
        <span className="label">Background work</span>
        <span className="grow" />
        {/* The one piece of background work the interface can ask for. Not disabled
            while a walk is running: a second walk is a legitimate thing to want after
            changing branches, and a control greyed out with no sentence beside it is the
            silent disabled control `docs/DESIGN.md` refuses by name. */}
        <button
          className="btn btn-xs"
          data-testid="tasks-reindex"
          title="Walk the project again and replace the file index, which is what @path completion and file search read."
          onClick={() => {
            void api.pathIndexRebuild().catch((error: unknown) => {
              // Said once, in the notice rail, because the walk it describes produced no
              // row: a rejected `invoke` never reached the task producer, so there is
              // nothing in the list below for a reader to find the failure on. A walk
              // that *starts* and fails reports itself, as a failed row with its reason.
              useWorkspace.getState().pushNotice(`The file index could not be rebuilt: ${error}`);
            });
          }}
        >
          Rebuild the file index
        </button>
      </GroupHeader>

      {tasks.length === 0 ? (
        <div className="empty">
          No background work this session. Tervin starts a task when it indexes a project
          and when it prunes old history; <strong>Rebuild the file index</strong> above
          starts one now, and each row says what it counted and how it ended — including a
          walk that failed, which is the only place that failure is written down.
        </div>
      ) : (
        tasks.map((task) => <TaskRow key={task.id} task={task} now={now} />)
      )}
    </>
  );
}

/**
 * One background task, in the order the host holds them: newest first.
 *
 * A row and not a button, for the Deck's reason: there is nowhere to go. A background
 * task has no timeline, no composer and no pane, so a row that looked pressable would be
 * a control that does nothing. The sequences above are buttons because they *do* have
 * somewhere to lead — their steps.
 */
function TaskRow({ task, now }: { task: api.Task; now: number }) {
  // A state from a host newer than this build is drawn muted rather than given a colour
  // that would claim to know what it means.
  const tone = TASK_TONE[task.state] ?? "muted";
  // Read once, and a string this build cannot parse draws no clock at all: `NaNs` in the
  // row would be worse than the absence, and the absence is already what a finished task
  // looks like.
  const startedAt = Date.parse(task.started_at);
  return (
    <div
      className="row"
      data-testid="tasks-row"
      style={{
        padding: "var(--sp-3) var(--sp-6)",
        borderBottom: "1px solid var(--tervin-line)",
        gap: "var(--sp-3)",
        alignItems: "baseline",
      }}
    >
      <span className={`dot dot-${tone}`} style={{ flex: "0 0 5px", alignSelf: "center" }} />
      <div className="col grow" style={{ minWidth: 0, gap: "var(--sp-0)" }}>
        <span className="truncate" title={task.title} data-testid="tasks-title">
          {task.title}
        </span>
        {/* Only where the host reported one. Absent entirely otherwise — not a dash and
            not an empty line — because a task with no detail has said nothing, and this
            is the row's second line rather than a column that has to hold its place. */}
        {task.detail && (
          <span className="meta" data-testid="tasks-detail">
            {task.detail}
          </span>
        )}
      </div>

      {/* The state as a word, in its own colour: `docs/DESIGN.md`'s rule, and the reason
          the dot on the left is reinforcement rather than the answer. */}
      <span className={`meta tone-${tone}`} style={{ flex: "none" }} data-testid="tasks-state">
        {task.state}
      </span>

      {/* The source's own number and the source's own word for what it counted. No
          fraction and no bar: `TaskProgress` carries no total, and a bar drawn from an
          invented denominator is a picture of a number Tervin does not have. */}
      {task.progress && (
        <span className="meta tabular" style={{ flex: "none" }} data-testid="tasks-progress">
          {task.progress.done.toLocaleString()} {task.progress.unit}
        </span>
      )}

      {/* The one number a running task always has. Not shown once it is over: what a
          finished walk took is a fact about the past, and the row's width belongs to the
          sentence saying how it ended. */}
      {task.state === "running" && Number.isFinite(startedAt) && (
        <span className="meta tabular" style={{ flex: "none" }} data-testid="tasks-elapsed">
          {formatElapsed(now - startedAt)}
        </span>
      )}
    </div>
  );
}

/** The right column: every line the selected sequence would submit, and its state. */
function StepDetail({
  workflow,
  plan,
  problem,
  enabled,
  root,
  run,
  inFlight,
  paneId,
  record,
  onRun,
  onCancel,
  onFill,
}: {
  workflow: api.WorkflowView | null;
  plan: api.WorkflowPlan | null;
  problem: string | null;
  enabled: boolean;
  root: string | null;
  run: StepRun | null;
  inFlight: StepRun | null;
  paneId: string | null;
  record: LastRun | null;
  onRun: (plan: api.WorkflowPlan, root: string) => void;
  onCancel: () => void;
  onFill: (path: string) => void;
}) {
  if (!workflow) {
    return (
      <div className="col grow" style={{ minWidth: 0, minHeight: 0 }}>
        <div className="panel-header">
          <span className="label">Steps</span>
        </div>
        <div className="empty" data-testid="tasks-detail-empty">
          Choose a sequence to see the exact command lines it would submit. Nothing is
          submitted from this column until they have been read and Run is pressed.
        </div>
      </div>
    );
  }

  // Asked here rather than kept in state: a pane can be closed while a plan is on
  // screen, and the answer that matters is the one at the moment Run is offered. The
  // runner asks again before every step regardless, which is what makes this a courtesy
  // rather than the check.
  const readiness = paneId ? paneObservability(paneId) : { kind: "no-shell" as const };
  const unfilled = plan?.unfilled ?? [];
  const over = run !== null && run.outcome !== null;
  const ready =
    enabled &&
    plan !== null &&
    root !== null &&
    unfilled.length === 0 &&
    inFlight === null &&
    readiness.kind === "observed";

  return (
    <div className="col grow" style={{ minWidth: 0, minHeight: 0 }}>
      <div className="panel-header">
        <span className="label">Steps</span>
        <span className="meta truncate grow" title={workflow.path}>
          {workflow.name}
        </span>
      </div>

      <div
        className="col grow"
        style={{ padding: "var(--sp-3)", gap: "var(--sp-3)", overflow: "auto", minHeight: 0 }}
      >
        {workflow.description && <span className="meta">{workflow.description}</span>}

        {/* How it last went, in full, beside the steps it would run again. The row on the
            left says the same thing in the same words — one function writes both. */}
        <span className="meta tabular" data-testid="tasks-detail-lastrun">
          {describeLastRun(record)}
        </span>

        {run && (
          // One sentence, written by `describeStepRun` so the notice rail and this cannot
          // disagree about what happened.
          <span data-testid="tasks-run-status" style={{ textWrap: "pretty" }}>
            {describeStepRun(run)}
          </span>
        )}

        {problem && (
          <span className="meta tone-amber selectable" data-testid="tasks-detail-problem">
            {problem}
          </span>
        )}

        {/* The read is a round trip to the host, which renders the lines. Said rather
            than left as a blank column: the row was pressed and something has to
            acknowledge it, and the alternative is a pane that looks like it refused. */}
        {plan === null && problem === null && (
          <span className="meta" data-testid="tasks-detail-reading">
            Reading the commands this sequence would submit…
          </span>
        )}

        {plan?.steps.map((step, i) => (
          <div
            key={`${i}-${step.command}`}
            data-testid="tasks-step"
            className="col"
            style={{ gap: "var(--sp-0)" }}
          >
            <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
              <span className="meta">
                {i + 1}
                {step.name ? ` · ${step.name}` : ""}
              </span>
              {/* Derived from the store's one run on every read, never cached here:
                  a permission answered at the well moves `phase`, and this word moves
                  with it in the same update. Absent with no run, rather than a word
                  standing in for one — a sequence that has not been started today has no
                  per-step state, and "waiting its turn" about a step nothing is heading
                  towards would be a claim about a run that does not exist. */}
              {run ? (
                <span className="meta grow" data-testid="tasks-step-state">
                  {stepStateWord(run, i)}
                </span>
              ) : (
                <span className="grow" />
              )}
            </div>
            {/* Its own element, never assembled from parts: this is the string that goes
                to the prompt, and it is what a reader will select and copy. */}
            <pre
              className="mono selectable"
              data-testid="tasks-step-command"
              style={{
                margin: 0,
                padding: "var(--sp-2)",
                background: "var(--tervin-bg)",
                border: "1px solid var(--tervin-line)",
                borderRadius: "var(--radius-md)",
                whiteSpace: "pre-wrap",
                wordBreak: "break-all",
                fontSize: "var(--text-meta)",
              }}
            >
              {step.command}
            </pre>
          </div>
        ))}

        {unfilled.length > 0 && (
          // Not a form here. `Workflows` already has the fill screen and it is one
          // question with one answer; a second set of fields would be a second place for
          // a value to be typed and a second thing to keep in step with `saved::render`.
          <div className="col" style={{ gap: "var(--sp-2)" }}>
            <span className="meta tone-amber" data-testid="tasks-detail-unfilled">
              {unfilled.join(", ")} {unfilled.length === 1 ? "has" : "have"} no value and no
              declared default, so this sequence cannot be started from here. The holes are
              left in the commands above rather than removed, which is why they are still
              visible.
            </span>
            <div className="row" style={{ gap: "var(--sp-2)" }}>
              <button
                className="btn btn-xs"
                data-testid="tasks-fill"
                onClick={() => onFill(workflow.path)}
              >
                Fill them in Workflows
              </button>
            </div>
          </div>
        )}
      </div>

      <div
        className="row"
        style={{
          flex: "none",
          padding: "var(--sp-2) var(--sp-3)",
          borderTop: "1px solid var(--tervin-line)",
          gap: "var(--sp-2)",
          alignItems: "center",
        }}
      >
        <span className="meta grow" style={{ textWrap: "pretty" }} data-testid="tasks-run-note">
          {!enabled
            ? "This project's .tervin/ has not been enabled, so nothing here can be started. Open Project directory on the left to read what is in it."
            : inFlight
              ? `Nothing will be submitted while “${inFlight.name}” is still going.`
              : unfilled.length > 0
                ? "A value with no default is left in the command as a hole, so this sequence cannot be started from here."
                : plan === null
                  ? "The commands are being read. Nothing can be started before they are on screen, because what is agreed to is the lines themselves."
                  : readiness.kind !== "observed"
                    ? "A sequence stops on the first step that does not succeed, and the focused pane cannot report what a step did — so nothing will be submitted to it."
                    : "Each step is put to Tervin Rules, typed at the focused pane's prompt, and sent. The run stops at the first step that does not succeed."}
        </span>
        {/* Absent rather than disabled while `.tervin/` is unenabled: the sentence beside
            it says what to do instead, and a greyed-out Run would be a control offering
            something consent has not been given for. */}
        {enabled &&
          (run && !over ? (
            <button className="btn btn-xs" data-testid="tasks-cancel" onClick={onCancel}>
              Cancel
            </button>
          ) : (
            <button
              className="btn btn-xs btn-primary"
              data-testid="tasks-run"
              disabled={!ready}
              title={
                ready
                  ? undefined
                  : inFlight
                    ? `“${inFlight.name}” has not finished.`
                    : unfilled.length > 0
                      ? "This sequence has values with no default."
                      : plan === null
                        ? "The commands this sequence would submit have not been read yet."
                        : "This pane cannot report what a step did."
              }
              onClick={() => {
                if (plan && root) onRun(plan, root);
              }}
            >
              Run
            </button>
          ))}
      </div>
    </div>
  );
}

/** The last segment of a path, which is what a project is called. */
function basename(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}
