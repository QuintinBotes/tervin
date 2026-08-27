/**
 * Tasks: what this repository committed, and the background work this session did.
 *
 * One column, and every sequence open. The surface used to be a list on the left and a
 * step detail pane on the right, and the redesign collapses that for a reason worth
 * writing down rather than treating as taste: **a sequence is only a sequence once you
 * can see all of its lines.** Behind a selection, the surface answered "what is in this
 * repository" and made "what would it run" a second question per row — which is the wrong
 * shape for a screen whose whole claim is that nothing here ran and every line is on
 * display. So the rows carry their steps, and the surface's one sentence is the promise:
 * every line here is a command, opening the project listed them and ran none.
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
 * at a time by `lib/steprunner.ts`. Spec 21.4's own rule settles which of the two wins —
 * *if the Deck and the Tasks surface disagree about what a task is, the Deck is right* —
 * so neither model is forked: the background tasks are `api.Task` read straight, and the
 * sequences are `api.workflows()` read straight.
 *
 * That reinterpretation is why **nothing saves a plan from the Plan surface**, which the
 * slice's exit sentence asked for. `.tervin/` arrives with `git clone` and is the one
 * directory `no_route_here_writes_or_runs_anything` fails the build over, so putting an
 * agent's plan into a project's committed sequences is a write with its own consent
 * question rather than a control added here.
 *
 * ## Two sets of lines, and both are on screen for a reason
 *
 * The redesign asks for the steps **unrendered** — `{{version}}` holes and all — because
 * consent to a committed sequence is consent to the bytes in the file. That is the
 * `WorkflowView.steps` the listing already carries, so it costs nothing and it is what
 * every row draws first.
 *
 * It is not sufficient on its own. `lib/steprunner.ts`'s header says what buys this
 * product's one Return: *consent given to a thing that was shown in full beforehand*, and
 * what gets submitted is `workflow_plan`'s output — the same lines with every declared
 * default substituted. Showing `gh release create v{{version}}` and submitting
 * `gh release create v1.0.2` would make that sentence false while looking like it kept it.
 * So a step whose submitted line differs from its written one draws **both**, and Run is
 * offered only for a sequence whose submitted lines are on screen. Where a hole has no
 * default the two are identical, because `saved::render` leaves it standing — which is
 * why the holes in the screenshot are still holes.
 *
 * ## Per-step state is derived, never kept
 *
 * A step's state comes from the store's single `stepRun` on every read, through
 * `stepStateWord`. That is spec 15.6's rule and it is what makes the spec's own example
 * work: a permission answered at the well moves `phase`, and this surface's step 4
 * changes in the same store update rather than from a copy it would have to be told to
 * refresh. Only the sequence the run's `origin` names draws those words — one run cannot
 * be shown against another file's commands, and with every sequence open at once that is
 * a check rather than a consequence of the layout.
 *
 * ## Nothing here is enabled by a file existing
 *
 * `workflow_plan` refuses until this project's `.tervin/` has been read and enabled, and
 * again after any of it changes. So a repository that arrives with a clone lists its
 * sequences and can start none of them, and this surface draws the route to that question
 * instead of a Run control that fails when it is pressed. The listing's own `consent` is
 * what it reads, which is the same answer the host would refuse with — not a second one.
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

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { SurfaceHeader } from "./Surface";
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
 * How many sequences this surface reads in detail when it opens.
 *
 * Reading one in detail is two questions to the host: what lines would it submit
 * (`workflow_plan`), and what does Tervin Rules make of each of them
 * (`command_inspect`). Both are cheap on their own and neither is free at the scale
 * `.tervin/` discovery actually allows — `workspace_dir::MAX_MEMBERS` is 512, so a
 * directory somebody generated could turn one press of ⌘6 into several hundred round
 * trips before a single row was useful.
 *
 * Twelve, because `.tervin/workflows/` is a directory a person writes and a reviewer
 * reads, and a repository with more than a dozen committed sequences is not the case the
 * eager read is for. Past it nothing is hidden and nothing is guessed: the sequence is
 * still listed with the file's own lines, it carries no Run, and its consent line says
 * why and names the screen that reads one file.
 *
 * What it bounds is the *asking*. The classifier's answers are keyed by the line rather
 * than by the sequence, so a thirteenth sequence whose command a listed one already
 * carries draws the risk word that was already paid for — which is the dedupe working
 * and not the cap leaking. What it never does is draw a word nobody answered.
 */
const SEQUENCES_READ_ON_OPEN = 12;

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

/**
 * What Tervin Rules makes of one command line, or why it could not say.
 *
 * Three states rather than two, and the third is the one the sweep before this redesign
 * spent a batch removing: a read that fails leaves the value null for ever, so a row
 * keyed on "have I got an answer" goes on drawing nothing at all and the absence reads
 * as "no risk". An entry is written on both arms of the promise, so an unclassified line
 * says it is unclassified.
 *
 * A line with no entry has not been asked about yet, which is neither of these and is
 * drawn as nothing — a word standing in for an answer nobody has is the same defect one
 * step earlier.
 */
type Classified =
  | { kind: "level"; level: api.RiskLevel; why: string }
  | { kind: "unclassified"; why: string };

export function TasksSurface({
  narrow = false,
}: {
  /**
   * Whether the window is too narrow to hold a row's name and its path side by side.
   *
   * Told rather than measured, which is `TopBar`'s rule and for its reason: a second
   * `window.innerWidth` listener is a second answer to the question `App` already
   * answers, and the two disagree for a frame on every drag of the window's edge.
   *
   * This surface is one column at every width, so nothing here collapses — what the
   * flag decides is where a sequence's source path sits. Beside the name it is the
   * second thing on a line that already has to hold a title and a state word; under it
   * the name keeps the full measure. A path is what a reader goes and opens, so it may
   * not be the part that ellipsises.
   */
  narrow?: boolean;
}) {
  const s = useWorkspace();
  const tasks = s.tasks;
  const running = tasks.filter((t) => t.state === "running").length;
  const [now, setNow] = useState(() => Date.now());

  const [list, setList] = useState<api.WorkflowList | null>(null);
  /** Why the listing could not be read, said in the group rather than on the rail. */
  const [listProblem, setListProblem] = useState<string | null>(null);
  /** The stored trigger set as the host last served it, or null before it answered. */
  const [triggers, setTriggers] = useState<api.TriggerSet | null>(null);
  /** Why the trigger set could not be read at all, which is not "you have none". */
  const [triggerProblem, setTriggerProblem] = useState<string | null>(null);
  /**
   * The lines each sequence would submit, by the path they were asked about.
   *
   * Keyed rather than held one at a time, which is what makes the old race
   * unrepresentable rather than merely caught: two reads in flight resolve into two keys,
   * and a slow answer for one sequence has nowhere to land except its own row. The
   * previous shape was a single `plan` with a `planWanted` ref beside it, because a
   * selection column has one subject and an answer for the row you left has to be
   * dropped by hand.
   */
  const [plans, setPlans] = useState<Record<string, api.WorkflowPlan>>({});
  /** Why one sequence's lines could not be read. Keyed for `plans`' reason. */
  const [planProblems, setPlanProblems] = useState<Record<string, string>>({});
  /** What Tervin Rules made of each distinct command line, by the line itself. */
  const [risks, setRisks] = useState<Record<string, Classified>>({});
  /** The run this surface started, so a run somebody else started is not drawn as ours. */
  const [runId, setRunId] = useState<string | null>(null);
  const handle = useRef<StepRunHandle | null>(null);
  /**
   * What has already been asked about, so a re-render does not ask again.
   *
   * Refs rather than state: they are written and read inside the effects below and
   * nothing renders from them, so a re-render for either would be a re-render for
   * nothing. They are also the record of *asked*, not of *answered* — a read that failed
   * is not retried on every render, which is what an `if (!plans[path])` guard would do.
   */
  const planAsked = useRef(new Set<string>());
  const riskAsked = useRef(new Set<string>());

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

  const enabled = list?.consent.state === "given";
  /**
   * The sequences read in detail: the first {@link SEQUENCES_READ_ON_OPEN} of them.
   *
   * Taken off the front of the host's own order rather than picked, so the twelve are the
   * twelve a reader is looking at rather than a set this file chose.
   */
  const detailed = useMemo(
    () => (list ? list.workflows.slice(0, SEQUENCES_READ_ON_OPEN) : []),
    [list],
  );

  /**
   * Ask the host for the lines each detailed sequence would submit.
   *
   * With no values, which is not the same as with none filled in: `workflow::fill`
   * substitutes every declared default, so a sequence whose holes all have defaults comes
   * back complete. What is left standing is a hole with no default, and those are named
   * on screen with the route to the one screen that can fill them.
   *
   * Only where `.tervin/` is enabled, because the host refuses this call until it is —
   * and a refusal that the listing's own `consent` already predicted is a round trip
   * spent to be told what is on screen.
   */
  useEffect(() => {
    if (!enabled) return;
    for (const workflow of detailed) {
      if (planAsked.current.has(workflow.path)) continue;
      planAsked.current.add(workflow.path);
      api
        .workflowPlan(workflow.path, [])
        .then((opened) => setPlans((all) => ({ ...all, [workflow.path]: opened })))
        .catch((e) => {
          // Said on the sequence rather than pushed to the notice rail, whichever kind it
          // is. The two the host raises by name — `workspace_not_enabled` and
          // `no_such_workflow` — are both about the file the sentence sits under, and a
          // failure that left the row silent would look like the surface had simply
          // decided this one could not be run.
          setPlanProblems((all) => ({ ...all, [workflow.path]: describeError(e) }));
        });
    }
  }, [detailed, enabled]);

  /**
   * Every distinct command line on a detailed sequence, written and submitted alike.
   *
   * Both, because both are drawn: a step whose submitted line differs from the file's own
   * shows the pair, and a risk word beside only one of them would be the surface saying
   * nothing about the line that actually runs.
   *
   * `includes` over an array rather than a `Set`, because the order is the output —
   * `.tervin/` sequences repeat `cargo test --workspace` and this is what dedupes them —
   * and the array is bounded by twelve sequences of at most `workflow::MAX_STEPS` lines.
   */
  const lines = useMemo(() => {
    const out: string[] = [];
    for (const workflow of detailed) {
      for (const step of workflow.steps) if (!out.includes(step.command)) out.push(step.command);
      for (const step of plans[workflow.path]?.steps ?? []) {
        if (!out.includes(step.command)) out.push(step.command);
      }
    }
    return out;
  }, [detailed, plans]);

  const root = list?.project_root ?? null;

  /**
   * Put each of those lines to Tervin Rules' own classifier.
   *
   * `command_inspect` and not a parser here, for the reason `api.ts` gives about it: a
   * second reading of a command line written to draw a word would eventually disagree
   * with the one that classifies an agent's, and the disagreement would be invisible on
   * the screen where somebody is deciding whether to press Run.
   *
   * Against the project root, which is where the file is committed and is a fact that
   * does not move while the surface is open. It is deliberately not the focused pane's
   * directory: that changes with every `cd` in a pane nobody is looking at, and a risk
   * word that flickered as a shell wandered would be a claim about the file changing
   * when nothing about the file had. The line is classified again, against the pane's own
   * directory and with `enforceable: true`, when Run puts it to `rules_evaluate` — that
   * is the decision, and this is the reading of it.
   */
  useEffect(() => {
    for (const line of lines) {
      if (riskAsked.current.has(line)) continue;
      riskAsked.current.add(line);
      api
        .commandInspect(line, root)
        .then((inspection) => {
          setRisks((all) => ({
            ...all,
            [line]: {
              kind: "level",
              level: inspection.line.level,
              // The classifier's own reasons, which is what makes the word actionable.
              // Empty for an ordinary line, and an empty `title` is no tooltip at all.
              why: inspection.line.reasons.join(" "),
            },
          }));
        })
        .catch((e) => {
          setRisks((all) => ({
            ...all,
            [line]: { kind: "unclassified", why: describeError(e) },
          }));
        });
    }
  }, [lines, root]);

  const tab = s.tabs.find((t) => t.id === s.activeTabId);
  const paneId = tab?.activePaneId ?? null;
  /**
   * The run this surface started, if the store still holds it.
   *
   * `runId` is what keeps a run somebody else started — the Workflows overlay, a trigger
   * — from being drawn as one of ours. Which sequence it belongs to is asked per row
   * below, against the run's own `origin`, so a run cannot appear under a file it was not
   * started from.
   */
  const own = runId && s.stepRun?.id === runId ? s.stepRun : null;
  /**
   * A sequence somewhere in the workspace that has not finished.
   *
   * One at a time, and the reason is the store rather than the runner: `stepRun` is a
   * single slot, so a second run would overwrite the first one's progress and every
   * sentence about either would be about whichever reported last. It is not `own` above:
   * this surface draws its own run as a run, and what this catches is one started
   * somewhere else.
   */
  const inFlight = s.stepRun && s.stepRun.outcome === null ? s.stepRun : null;

  const start = useCallback(
    (ready: api.WorkflowPlan, projectRoot: string) => {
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
          // What makes the run recordable. The path is relative to `.tervin/`, so the
          // root travels with it — see `runrecord.ts` on why one without the other would
          // show one repository's last run against another's file.
          origin: { root: projectRoot, path: ready.path },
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
    },
    [paneId, s],
  );

  return (
    <div className="col grow" style={{ minWidth: 0, minHeight: 0 }}>
      {/* The one header, and the one sentence. Its inset is the surface's own rather
          than a group's: everything under it is a group with a hairline of its own, and
          a title flush against the first of them reads as that group's heading. */}
      <div style={{ flex: "none", padding: "var(--sp-6) var(--sp-6) var(--sp-5)" }}>
        <SurfaceHeader
          kicker="tasks"
          title="Committed to this repo"
          line="Every line here is a command. Opening the project listed them and ran none."
        />
      </div>

      <div className="grow" style={{ overflow: "auto", minHeight: 0 }}>
        <Sequences
          list={list}
          problem={listProblem}
          enabled={enabled}
          narrow={narrow}
          records={s.workflowRuns}
          plans={plans}
          planProblems={planProblems}
          risks={risks}
          run={own}
          inFlight={inFlight}
          paneId={paneId}
          onRun={start}
          onCancel={() => handle.current?.cancel()}
          onOpenDirectory={() => s.setWorkspaceDirOpen(true)}
          onOpenInWorkflows={(path) => s.setWorkflowsOpen(true, path)}
        />
        <TriggerList
          set={triggers}
          problem={triggerProblem}
          fires={s.triggerFires}
          pending={s.pendingApprovals}
        />
        <BackgroundWork tasks={tasks} running={running} now={now} />
      </div>
    </div>
  );
}

/**
 * How one sequence in this project last went, or null if it has not.
 *
 * Both halves of the key in one place, so two readers cannot look a record up two
 * slightly different ways and disagree about whether there is one.
 */
function recordFor(
  records: Record<string, LastRun>,
  root: string,
  path: string,
): LastRun | null {
  return records[originKey({ root, path })] ?? null;
}

/** A section heading inside the surface, in the one geometry all three groups use. */
function GroupHeader({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="row"
      style={{
        gap: "var(--sp-2)",
        alignItems: "center",
        padding: "var(--sp-2) var(--sp-6)",
        borderBottom: "1px solid var(--tervin-line)",
      }}
    >
      {children}
    </div>
  );
}

/**
 * The state of one committed sequence, as a word.
 *
 * Four rather than the redesign's three, because this build has a fourth and drawing it
 * as one of the others would be a claim about an answer nobody gave. The words map onto
 * facts the host reported and onto nothing derived here:
 *
 * - **listed, runs nothing** — the file parsed and carries no command line at all. The
 *   redesign's *"listed, adopted by nothing"*, at the granularity this build actually
 *   has: it is read, it is listed, and there is nothing in it for anything to adopt.
 * - **stale — bytes changed** — `.tervin/` changed after it was consented to. Amber and
 *   not the redesign's indigo: amber is already this product's "answer me", the accent
 *   tone utility is enumerated to a single file by `design/components.test.ts` under
 *   "teal as text", and what this row wants is a decision from the reader.
 * - **listed, not enabled** — nobody has read this project's `.tervin/` yet.
 * - **consented** — the directory's command lines were read and enabled.
 *
 * The consent answer is the directory's rather than the file's, and the copy says so.
 * `WorkspaceConsent` is one answer over the whole of `.tervin/` and its digest covers
 * every member, so *this file changed* is a narrower claim than the host made.
 */
function sequenceStanding(
  workflow: api.WorkflowView,
  consent: api.WorkspaceConsent,
): { word: string; tone: string } {
  if (workflow.steps.length === 0) return { word: "listed, runs nothing", tone: "muted" };
  switch (consent.state) {
    case "given":
      return { word: "consented", tone: "ink2" };
    case "stale":
      return { word: "stale — bytes changed", tone: "amber" };
    case "unasked":
      return { word: "listed, not enabled", tone: "amber" };
  }
}

/** The project's runnable sequences, and whatever stands between them and running. */
function Sequences({
  list,
  problem,
  enabled,
  narrow,
  records,
  plans,
  planProblems,
  risks,
  run,
  inFlight,
  paneId,
  onRun,
  onCancel,
  onOpenDirectory,
  onOpenInWorkflows,
}: {
  list: api.WorkflowList | null;
  problem: string | null;
  enabled: boolean;
  narrow: boolean;
  records: Record<string, LastRun>;
  plans: Record<string, api.WorkflowPlan>;
  planProblems: Record<string, string>;
  risks: Record<string, Classified>;
  run: StepRun | null;
  inFlight: StepRun | null;
  paneId: string | null;
  onRun: (plan: api.WorkflowPlan, root: string) => void;
  onCancel: () => void;
  onOpenDirectory: () => void;
  onOpenInWorkflows: (path: string) => void;
}) {
  return (
    <>
      <GroupHeader>
        <span className="label">Runnable sequences</span>
        {/* Three states, not two. The read either produced a list, failed, or is still
            running — and the failure is already held one element down, so a header that
            only knows "list or not" goes on saying a read is in progress directly above
            the sentence saying it ended. */}
        <span className="meta truncate grow" title={list?.project_root ?? undefined}>
          {list ? ".tervin/workflows/" : problem ? "Could not be read" : "Reading .tervin/…"}
        </span>
      </GroupHeader>

      {/* Provenance before the rows, because the rows on their own read as Tervin's.

          Reported as *"Where the hell does the tasks feed from? It seems to be
          prepopulated with some random shit."* It is not random and nothing here could
          run: every sequence is a file in `.tervin/workflows/` that arrived with the
          repository, and consent is per project directory.

          The surface's own line and this one both say that nothing here ran, and the
          repetition is deliberate rather than left over. They are different statements:
          the title's is about what opening the project did, and this one is about what
          Tervin does with these files at all — which is the sentence
          `surfaces.saywhat.dom.test.tsx` reads back out of this element, because the
          trust boundary is the thing that was buried when the surface led with its rows.
          The rest is what a title cannot hold: who the files came from, what the word
          covers on a surface holding three different things, and the one thing a reader
          arriving from Plan is most likely to be looking for. */}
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
        . Tervin reads them and runs none of them — you consent to every line before any
        is sent. Background work below is this session&rsquo;s own and the only thing here
        Tervin started.{" "}
        {/* Said because the word means two things in this product and a reader arriving
            from the Plan surface has just used the other one. Their six steps went to an
            agent, so what they are looking for is one Thread on Agents — and a surface
            called Tasks that lists neither is a surface that looks broken rather than one
            that is about something else. */}
        <strong>A plan&rsquo;s steps are not listed here</strong> — those run inside a
        Thread, on Agents.
      </div>

      {problem && (
        <div
          className="meta selectable"
          data-testid="tasks-sequences-problem"
          style={{ padding: "var(--sp-2) var(--sp-6)", textWrap: "pretty" }}
        >
          {problem}
        </div>
      )}

      {list && !enabled && list.workflows.length > 0 && (
        // The route to the question rather than a row that fails when pressed. One
        // refusal for one cause: the rows below carry no Run control either, and each
        // says what its own state is rather than repeating this.
        <div
          className="col"
          data-testid="tasks-not-enabled"
          style={{
            gap: "var(--sp-2)",
            padding: "var(--sp-3) var(--sp-6)",
            borderBottom: "1px solid var(--tervin-line)",
          }}
        >
          {/* The refusal and the condition that lifts it. Where the files came from is
              the provenance line above this one, and saying it twice on one surface makes
              the second reading look like a second fact. */}
          <span className="meta" style={{ textWrap: "pretty" }}>
            {list.consent.state === "stale"
              ? "This project's .tervin/ has changed since it was enabled, so nothing in it can be started until it has been read again."
              : "This project's .tervin/ is not enabled, so nothing in it can be started until the command lines have been read."}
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
          <div className="empty-lead">This project has no runnable sequences.</div>
          {/* The route and the refusal behind it. What a sequence *does* when it runs —
              stops at the first step that does not succeed — is said beside Run, on a
              row where there is one to press. */}
          <div className="empty-way">
            One is a YAML file you commit to <code>.tervin/workflows/</code>; Tervin reads
            that directory and never writes it.
          </div>
        </div>
      )}

      {list?.workflows.map((workflow, index) => (
        <SequenceBlock
          key={workflow.path}
          workflow={workflow}
          consent={list.consent}
          narrow={narrow}
          record={recordFor(records, list.project_root, workflow.path)}
          plan={plans[workflow.path] ?? null}
          planProblem={planProblems[workflow.path] ?? null}
          // The window is a fact about this row, decided once here rather than recomputed
          // from an index inside the row: the row is what says why it has no Run.
          detailed={index < SEQUENCES_READ_ON_OPEN}
          risks={risks}
          root={list.project_root}
          // The run belongs to this sequence only if its origin names this file in this
          // repository. With every sequence open at once, a run drawn against the wrong
          // one is a state word beside a command nothing submitted.
          run={
            run &&
            run.origin?.root === list.project_root &&
            run.origin.path === workflow.path
              ? run
              : null
          }
          inFlight={inFlight}
          enabled={enabled}
          paneId={paneId}
          onRun={onRun}
          onCancel={onCancel}
          onOpenInWorkflows={onOpenInWorkflows}
        />
      ))}

      {/* A file in the directory that could not be read. Listed rather than dropped: it
          is a sequence somebody committed and this surface is where they will look for
          it, and a listing that quietly held back the broken one would leave them
          wondering whether the file is even being seen. */}
      {list?.problems.map((fileProblem) => (
        <div
          key={fileProblem.path}
          data-testid="tasks-sequence-problem"
          className="col"
          style={{
            gap: "var(--sp-0)",
            padding: "var(--sp-3) var(--sp-6)",
            borderBottom: "1px solid var(--tervin-line)",
          }}
        >
          <span className="truncate mono">{fileProblem.path}</span>
          {/* The parser's own message, line and column included. Whoever committed the
              file is the reader of this, and "invalid workflow" tells them nothing. */}
          <span className="meta selectable" style={{ textWrap: "pretty" }}>
            {fileProblem.sentence}
          </span>
        </div>
      ))}

      {list?.truncated && (
        <div className="meta" style={{ padding: "var(--sp-2) var(--sp-6)" }}>
          Discovery stopped at its cap, so this is part of what is in there rather than
          all of it.
        </div>
      )}
    </>
  );
}

/**
 * One sequence: its name, its file, its state, every line in it, and Run.
 *
 * The whole of it is on screen because that is what consent is given to. There is no
 * disclosure and no selection — a row that hid its own commands would be asking for a
 * decision about something it had not shown.
 */
function SequenceBlock({
  workflow,
  consent,
  narrow,
  record,
  plan,
  planProblem,
  detailed,
  risks,
  root,
  run,
  inFlight,
  enabled,
  paneId,
  onRun,
  onCancel,
  onOpenInWorkflows,
}: {
  workflow: api.WorkflowView;
  consent: api.WorkspaceConsent;
  narrow: boolean;
  record: LastRun | null;
  plan: api.WorkflowPlan | null;
  planProblem: string | null;
  detailed: boolean;
  risks: Record<string, Classified>;
  root: string;
  run: StepRun | null;
  inFlight: StepRun | null;
  enabled: boolean;
  paneId: string | null;
  onRun: (plan: api.WorkflowPlan, root: string) => void;
  onCancel: () => void;
  onOpenInWorkflows: (path: string) => void;
}) {
  const standing = sequenceStanding(workflow, consent);
  // Asked here rather than kept in state: a pane can be closed while this is on screen,
  // and the answer that matters is the one at the moment Run is offered. The runner asks
  // again before every step regardless, which is what makes this a courtesy rather than
  // the check.
  const readiness = paneId ? paneObservability(paneId) : { kind: "no-shell" as const };
  const unfilled = plan?.unfilled ?? [];
  const over = run !== null && run.outcome !== null;
  const runnable = enabled && workflow.steps.length > 0;

  /**
   * What Tervin would submit for each written line, where it has been read.
   *
   * Paired by index, which is the pairing `workflow::fill` itself makes: it maps over
   * `workflow.steps` and returns one `FilledStep` per step, in order. A plan whose length
   * disagrees is a plan for another file and the row draws no pair rather than guessing
   * which line goes with which.
   */
  const submits =
    plan && plan.steps.length === workflow.steps.length ? plan.steps : null;

  // `submits` and not `plan`, and the difference is the one that matters: the lines Run
  // submits are the plan's, and where they could not be paired with the file's own the
  // row drew none of them. A Run offered there would submit lines nobody was shown, which
  // is the sentence `lib/steprunner.ts` spends its header buying.
  const ready =
    runnable &&
    submits !== null &&
    unfilled.length === 0 &&
    inFlight === null &&
    readiness.kind === "observed";

  return (
    <div
      data-testid="tasks-sequence-row"
      className="run-row"
      style={{
        gap: "var(--sp-6)",
        padding: "var(--sp-7) var(--sp-6)",
        borderBottom: "1px solid var(--tervin-line)",
      }}
    >
      {/* The accent while this sequence is actually running, and the hairline otherwise —
          including while it is stale. The reference build draws the stale row's seam in
          the accent too; here the state word carries that, because `.run-seam-running` is
          the stylesheet's one accent seam and it is named for what it means. A second
          modifier belongs in `base.css`, which this file does not own. */}
      <span
        className={run && !over ? "run-seam run-seam-running" : "run-seam"}
        aria-hidden="true"
      />

      <div className="col grow" style={{ minWidth: 0, gap: "var(--sp-4)" }}>
        <div
          className="row"
          style={{ gap: "var(--sp-4)", alignItems: "baseline", flexWrap: "wrap" }}
        >
          <span
            className="truncate"
            data-testid="tasks-sequence-name"
            title={workflow.name}
            style={{ fontSize: "var(--text-title)" }}
          >
            {workflow.name}
          </span>
          {!narrow && (
            <span className="meta mono truncate" title={workflow.path}>
              {workflow.path}
            </span>
          )}
          <span className="grow" />
          {/* The state as a word in its own colour, which is `docs/DESIGN.md`'s rule and
              the redesign's: a dot or a tint may reinforce a state and may never carry
              it. */}
          <span
            className={`label tone-${standing.tone}`}
            data-testid="tasks-sequence-state"
            style={{ flex: "none" }}
          >
            {standing.word}
          </span>
        </div>

        {narrow && (
          <span className="meta mono truncate" title={workflow.path}>
            {workflow.path}
          </span>
        )}

        {workflow.description && (
          <span className="meta" style={{ textWrap: "pretty" }}>
            {workflow.description}
          </span>
        )}

        <div className="col" style={{ gap: "var(--sp-1)" }}>
          {workflow.steps.map((step, i) => (
            <StepLine
              key={`${i}-${step.command}`}
              number={i + 1}
              step={step}
              submitted={submits ? submits[i]! : null}
              risks={risks}
              // Absent with no run rather than a word standing in for one: a sequence
              // nothing has started today has no per-step state, and "waiting its turn"
              // about a step nothing is heading towards would be a claim about a run that
              // does not exist.
              state={run ? stepStateWord(run, i) : null}
            />
          ))}
        </div>

        {/* What the file declares and this build does not act on: the redesign's "adopted
            by nothing", at the one granularity where it is literally true. `unrecognised`
            is a top-level key `workflow.rs` parsed and ignores; `unused_arguments` is a
            declaration with no hole to fill. Both are read, both are listed, and nothing
            uses either — and neither is visible to whoever committed the file, which is
            the reason to say it where they will look for the mistake. */}
        {(workflow.unrecognised.length > 0 || workflow.unused_arguments.length > 0) && (
          <span
            className="meta"
            data-testid="tasks-sequence-unused"
            style={{ textWrap: "pretty" }}
          >
            {[
              workflow.unrecognised.length > 0
                ? `${workflow.unrecognised.join(", ")} ${workflow.unrecognised.length === 1 ? "is a key" : "are keys"} this build does not act on`
                : null,
              workflow.unused_arguments.length > 0
                ? `${workflow.unused_arguments.join(", ")} ${workflow.unused_arguments.length === 1 ? "is declared" : "are declared"} and used by no command`
                : null,
            ]
              .filter(Boolean)
              .join("; ")}
            . Read and listed, and adopted by nothing.
          </span>
        )}

        {/* How it last went, beside the steps it would run again — the row's own reason
            for existing per spec 21.4, as a state word and a concrete duration, or the
            sentence saying Tervin has no record, which is a narrower claim than "this has
            never run". */}
        <span className="meta tabular" data-testid="tasks-sequence-lastrun">
          {describeLastRun(record)}
        </span>

        {run && (
          // One sentence, written by `describeStepRun` so the notice rail and this cannot
          // disagree about what happened.
          <span data-testid="tasks-run-status" style={{ textWrap: "pretty" }}>
            {describeStepRun(run)}
          </span>
        )}

        {planProblem && (
          <span
            className="meta tone-amber selectable"
            data-testid="tasks-detail-problem"
            style={{ textWrap: "pretty" }}
          >
            {planProblem}
          </span>
        )}

        {/* The read is a round trip to the host, which renders the lines. Said rather
            than left as a gap: the lines above are the file's own and what would be
            submitted is a separate answer, so a row that showed neither state would look
            like it had decided this sequence could not run. */}
        {runnable && detailed && plan === null && planProblem === null && (
          <span className="meta" data-testid="tasks-detail-reading">
            Reading the commands this sequence would submit…
          </span>
        )}

        {unfilled.length > 0 && (
          // Not a form here. `Workflows` already has the fill screen and it is one
          // question with one answer; a second set of fields would be a second place for
          // a value to be typed and a second thing to keep in step with `saved::render`.
          <div className="col" style={{ gap: "var(--sp-2)" }}>
            {/* The refusal and what it is about. That the holes are still standing in the
                commands above is a thing a reader can see for themselves, and the control
                beside this says where to fill them. */}
            <span className="meta tone-amber" data-testid="tasks-detail-unfilled">
              {unfilled.join(", ")} {unfilled.length === 1 ? "has" : "have"} no value and
              no declared default, so this sequence cannot be started from here.
            </span>
            <div className="row" style={{ gap: "var(--sp-2)" }}>
              <button
                className="btn btn-xs"
                data-testid="tasks-fill"
                onClick={() => onOpenInWorkflows(workflow.path)}
              >
                Fill them in Workflows
              </button>
            </div>
          </div>
        )}

        <div
          className="row"
          style={{ gap: "var(--sp-4)", alignItems: "center", flexWrap: "wrap" }}
        >
          {/* Absent rather than disabled wherever consent has not been given for this
              directory, which is the redesign's rule for the stale row and this file's
              existing one for the unasked one: a greyed Run is a control offering
              something nobody has agreed to. Absent for the same reason past the eager
              read — the lines it would submit have not been asked for, so there is
              nothing for a control to be offering.

              Where consent *has* been given and the lines are on screen, something else
              standing in the way — a hole with no default, a pane that cannot report,
              another sequence still going — leaves the control drawn and disabled with
              the sentence beside it, because each of those is a condition the reader can
              clear and a control that vanished would take the route with it. */}
          {runnable &&
            detailed &&
            (run && !over ? (
              <button className="btn btn-xs" data-testid="tasks-cancel" onClick={onCancel}>
                Cancel
              </button>
            ) : (
              <button
                className="btn btn-xs"
                data-testid="tasks-run"
                disabled={!ready}
                // The reference draws Run as an accent outline rather than the filled
                // `.btn-primary`, and the reason is this surface: a project can list
                // several runnable sequences and `base.css` says of the filled variant
                // "One per view". There is no outlined-accent `.btn` in the stylesheet,
                // which this file does not own, so the pair is written here — the same
                // shape as the nine inline pressed controls `design/components.test.ts`
                // records. Dropped when the control is disabled: the accent is what this
                // product means by "you can do this".
                style={
                  ready
                    ? {
                        borderColor: "var(--tervin-accent)",
                        color: "var(--tervin-accent)",
                      }
                    : undefined
                }
                title={
                  ready
                    ? undefined
                    : inFlight
                      ? `“${inFlight.name}” has not finished.`
                      : unfilled.length > 0
                        ? "This sequence has values with no default."
                        : plan === null
                          ? "The commands this sequence would submit have not been read."
                          : "This pane cannot report what a step did."
                }
                onClick={() => {
                  if (plan) onRun(plan, root);
                }}
              >
                Run
              </button>
            ))}

          <span
            className="meta grow"
            style={{ textWrap: "pretty", minWidth: 0 }}
            data-testid="tasks-run-note"
          >
            {consentLine({
              workflow,
              consent,
              detailed,
              plan,
              planProblem,
              unfilled,
              inFlight,
              readiness,
            })}
          </span>

          {/* The route for a sequence past the eager read: one screen that reads one
              file, rather than a second control here that would do what the surface
              already does for the twelve above it. */}
          {!detailed && (
            <button
              className="btn btn-xs"
              data-testid="tasks-open-in-workflows"
              onClick={() => onOpenInWorkflows(workflow.path)}
            >
              Open it in Workflows
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The sentence beside Run: what pressing it would do, or what stands in the way.
 *
 * One function rather than a chain inside the JSX, because the branches are the state
 * machine this row is: every arm is a fact somebody else established — the host's consent
 * answer, the plan's holes, the pane's observability, the store's single run — and the
 * order they are tested in is what decides which of several true sentences is the useful
 * one. Consent first, because nothing downstream of it can be acted on.
 */
function consentLine({
  workflow,
  consent,
  detailed,
  plan,
  planProblem,
  unfilled,
  inFlight,
  readiness,
}: {
  workflow: api.WorkflowView;
  consent: api.WorkspaceConsent;
  detailed: boolean;
  plan: api.WorkflowPlan | null;
  planProblem: string | null;
  unfilled: string[];
  inFlight: StepRun | null;
  readiness: { kind: string };
}): string {
  if (workflow.steps.length === 0) {
    return "This file is read and listed, and it carries no command line — nothing to run and nothing to consent to.";
  }
  if (consent.state === "stale") {
    // "absent rather than greyed out" is a sentence about the interface rather than about
    // the file, and the control it describes is the one thing on this row a reader cannot
    // see. The reason it is absent is the first clause; the route is the second.
    return "Something in this project's .tervin/ changed after you consented. Read the new lines and consent again — Open Project directory, above.";
  }
  if (consent.state === "unasked") {
    return "This project's .tervin/ has not been enabled, so nothing here can be started. Open Project directory, above.";
  }
  if (!detailed) {
    return "The lines above are the file's own: this sequence was not one of the twelve read when the surface opened, so what it would submit has not been asked for and Run is not offered.";
  }
  if (inFlight) {
    return `Nothing will be submitted while “${inFlight.name}” is still going.`;
  }
  if (unfilled.length > 0) {
    return "A value with no default is left in the command as a hole, so this sequence cannot be started from here.";
  }
  // Before the "being read" arm, and that order is the whole of the sweep's ninth batch
  // one component down: the failure and the value are two pieces of state, so a read that
  // was rejected leaves `plan` null for ever and a sentence keyed on the value alone goes
  // on saying a read is in progress — here, directly under the host's own sentence saying
  // it ended.
  if (planProblem !== null) {
    return "The lines this sequence would submit could not be read, so nothing can be started from it. The lines above are the file's own.";
  }
  if (plan === null) {
    // The clause that went — because what is agreed to is the lines themselves — is the
    // rule `lib/steprunner.ts` is built on, and it is said on this surface where it can
    // be acted on: in the group's own line above, and beside a Run that can be pressed.
    return "The commands are being read. Nothing can be started before they are on screen.";
  }
  if (readiness.kind !== "observed") {
    return "A sequence stops on the first step that does not succeed, and the focused pane cannot report what a step did — so nothing will be submitted to it.";
  }
  return "These are the file's own lines, holes and all. Each is put to Tervin Rules, typed at the focused pane's prompt and sent, and the run stops at the first step that does not succeed.";
}

/**
 * One numbered step: the line as the file wrote it, what it would submit, and its risk.
 *
 * The written line is always drawn and is always first, because it is the thing the
 * project committed and the thing a digest of this file covers. The submitted line is
 * drawn only where it differs — which is where a default was substituted — because two
 * identical lines under each other is the interface implying a difference there is not.
 */
function StepLine({
  number,
  step,
  submitted,
  risks,
  state,
}: {
  number: number;
  step: api.WorkspaceCommand;
  submitted: api.FilledStep | null;
  risks: Record<string, Classified>;
  state: string | null;
}) {
  const differs = submitted !== null && submitted.command !== step.command;
  return (
    <div className="col" data-testid="tasks-step" style={{ gap: "var(--sp-0)" }}>
      <div className="row" style={{ gap: "var(--sp-4)", alignItems: "baseline" }}>
        <span
          className="mono tabular"
          aria-hidden="true"
          style={{
            flex: "none",
            color: "var(--tervin-dim)",
            fontSize: "var(--text-control)",
          }}
        >
          {number}
        </span>
        {/* Its own element, never assembled from parts: this is the string a reader will
            select and copy, and — where nothing was substituted — the string that goes to
            the prompt. `--text-control` at 12.5 where the reference draws 12: there is no
            12px rung on this type scale and there must not be a sixth size half a pixel
            from two others. */}
        <span
          className="mono selectable grow"
          data-testid="tasks-step-command"
          style={{
            minWidth: 0,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            fontSize: "var(--text-control)",
          }}
        >
          {step.command}
        </span>
        {state !== null && (
          <span className="meta" style={{ flex: "none" }} data-testid="tasks-step-state">
            {state}
          </span>
        )}
        <RiskWord line={differs ? submitted.command : step.command} risks={risks} />
      </div>

      {differs && (
        // The line that will actually be typed. Under the written one and marked, rather
        // than replacing it: `lib/steprunner.ts` submits this, and a surface that showed
        // only the file's own version would make its header's promise — every line listed
        // before it runs — false while looking like it kept it.
        <div
          className="row"
          style={{ gap: "var(--sp-4)", alignItems: "baseline", paddingLeft: "var(--sp-4)" }}
        >
          <span className="label" style={{ flex: "none" }}>
            submits
          </span>
          <span
            className="mono selectable grow"
            data-testid="tasks-step-submitted"
            style={{
              minWidth: 0,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              fontSize: "var(--text-control)",
              color: "var(--tervin-ink-2)",
            }}
          >
            {submitted.command}
          </span>
        </div>
      )}

      {step.name && (
        <span className="meta" style={{ paddingLeft: "var(--sp-4)" }}>
          {step.name}
        </span>
      )}
    </div>
  );
}

/**
 * What Tervin Rules makes of one line, right-aligned beside it.
 *
 * Three answers and one silence. A level is the classifier's own word — `low`,
 * `moderate`, `high`, `critical` — in `api.riskTone`'s colour, which is the table four
 * surfaces used to write out by hand. `not classified` is the read that failed, said
 * rather than left blank, because a missing word beside a command reads as "nothing to
 * worry about". A line nobody has asked about yet draws nothing at all, which is the
 * third state and the one a two-valued version of this collapses into the second.
 */
function RiskWord({ line, risks }: { line: string; risks: Record<string, Classified> }) {
  const answer = risks[line];
  if (!answer) return null;
  if (answer.kind === "unclassified") {
    return (
      <span
        className="label"
        data-testid="tasks-step-risk"
        style={{ flex: "none" }}
        title={answer.why}
      >
        not classified
      </span>
    );
  }
  return (
    <span
      className={`label tone-${api.riskTone(answer.level)}`}
      data-testid="tasks-step-risk"
      style={{ flex: "none" }}
      // The classifier's own reasons. Empty for an ordinary line, and an empty string
      // here is no tooltip rather than an empty one.
      title={answer.why || undefined}
    >
      {answer.level}
    </span>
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
        {/* And the failed read, which is the third state: `set` stays null when the read
            is rejected, so a count line that knows only "set or not" states a read still
            running eight lines above "Your triggers could not be read". Two statements
            about one fact, the false one where a reader looks first. */}
        <span className="meta truncate grow" data-testid="tasks-triggers-count">
          {set ? `${set.in_force} in force` : problem ? "Could not be read" : "Reading your triggers…"}
        </span>
      </GroupHeader>

      {/* The division, said here as well as in `components/Triggers.tsx` and in the same
          words. Drawn rather than left to a comment, because a reader of this group is
          exactly the person about to look for the control that changes a trigger. */}
      <div
        className="meta"
        data-testid="tasks-triggers-division"
        style={{ padding: "var(--sp-2) var(--sp-6)", textWrap: "pretty" }}
      >
        Settings → Triggers is the editor; this is where a trigger is watched. Open it
        with <Shortcut action="settings.open" otherwise="Settings in the top bar" />.
        Times below are this window&apos;s: nothing on disk records when a trigger fired.
      </div>

      {problem && (
        <div
          className="meta tone-amber selectable"
          data-testid="tasks-triggers-problem"
          style={{ padding: "var(--sp-2) var(--sp-6)", textWrap: "pretty" }}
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
          style={{ padding: "var(--sp-2) var(--sp-6)", textWrap: "pretty" }}
        >
          {set.unreadable}
        </div>
      )}

      {set && all.length === 0 && !set.unreadable && (
        <div className="empty" data-testid="tasks-triggers-empty">
          <div className="empty-lead">No triggers.</div>
          {/* What a trigger is, and the two places one comes from. The four things a
              match can do were an inventory of the editor's own list, which is one press
              away and draws every one of them beside the control that sets it. */}
          <div className="empty-way">
            One is a regular expression matched against each line a pane prints, and a
            list of what a match does. They are written in{" "}
            <strong>Settings → Triggers</strong>, and a project can commit its own to{" "}
            <code>.tervin/triggers.toml</code>.
          </div>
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
        padding: "var(--sp-3) var(--sp-6)",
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
function BackgroundWork({
  tasks,
  running,
  now,
}: {
  tasks: api.Task[];
  running: number;
  now: number;
}) {
  return (
    <>
      <GroupHeader>
        <span className="label">Background work</span>
        {/* Tabular because the running count moves while this header is on screen. Both
            numbers are named rather than folded into one: a total that included the
            finished ones would answer neither "what is happening now" nor "what has this
            session done". */}
        <span className="meta tabular truncate grow" data-testid="tasks-counts">
          {[
            tasks.length > 0 ? `${tasks.length} this session` : null,
            running > 0 ? `${running} running` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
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
          <div className="empty-lead">No background work this session.</div>
          {/* What writes a row, and the one control that writes one on demand. What a
              row then *says* — what it counted, how it ended, including a walk that
              failed — is on the row, and there is no row to read it on from here. */}
          <div className="empty-way">
            Tervin starts a task when it indexes a project and when it prunes old history;{" "}
            <strong>Rebuild the file index</strong> above starts one now.
          </div>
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
 * a control that does nothing.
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

/** The last segment of a path, which is what a project is called. */
function basename(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}
