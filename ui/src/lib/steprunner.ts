/**
 * Running a sequence of commands in a pane: gate each one, submit it, wait for its
 * Block, stop on the first that does not succeed.
 *
 * This is the mechanism spec 06 runs on. A workflow is a named list of command lines;
 * the spec's exit condition is "a three-step workflow runs, produces three Blocks, and
 * halts on the failing one", and every word of that is about *this* file rather than
 * about the YAML. `Workflows` (06.4), `Notebook` (06.6) and the palette rows that open
 * either (06.8) all end here.
 *
 * So does `lib/triggers.ts`, and that one is worth naming separately because it is the
 * caller with nobody at the keyboard: a trigger's `run` action is one command dispatched
 * as a one-step run, for the reason this file's header gives about pressing Return —
 * a second submitter written in Rust would make the sentence below false. Everything
 * that makes a run refusable is what a trigger needs most, and it is the same code:
 * the pane has to be able to report, the step has to arrive as one command, and Tervin
 * Rules has to allow it. What that caller adds is {@link StepRunRequest.trigger}.
 *
 * ## This is the one place in the window that presses Return
 *
 * `SavedCommands`, `DirectoryJump`, `CommandPalette`, `FileExplorer` and a launch
 * configuration's stored command all put text on a prompt and leave the newline to the
 * user, and `layouts.ts` says why in its own header: the command was written at one time
 * and read at another, so the person at the keyboard gets the last word.
 *
 * This module is the one thing that submits, and the argument for it has to stand on its
 * own. Consent is given to a thing that was shown in full beforehand, because the thing
 * cannot be read at a prompt: a sequence whose second step is meaningless until the first
 * one has run. Typing step one and waiting for a Return, then typing step two, is not a
 * smaller claim; it is the same sequence with the user made into its scheduler. So the
 * consent is given to the sequence, in a surface that lists every line it will submit,
 * and this module appends the carriage return. Nothing else in `ui/src` does. The host sends one
 * line of Tervin's own with a Return, to set up a shell inside a pane's (#994), on the same argument:
 * `crates/tervin-app/src/far_shell.rs`.
 *
 * ## One step is one line
 *
 * A Warp `command:` is frequently several lines — `block-engine`'s `workflow.rs` keeps
 * them as one step on purpose, because splitting them would cut a heredoc in half — and a
 * newline written straight to a prompt is accept-line to both zsh's ZLE and readline, so
 * the obvious write submits *several* commands. Measured, in
 * `crates/shell-integration/tests/real_shells.rs`.
 *
 * A bracketed-paste frame used to make such a step one command, on the strength of
 * xterm's reading of `CSI ? 2004 h`. That reading is the last program's request, not the
 * current editor's: a nested zsh killed with SIGKILL leaves it on for a bash 3.2 that has
 * no bracketed paste, whose vi-mode Readline then read the frame's ESC as leaving insert
 * mode and ran text nobody listed (#223; the transition is driven in
 * `crates/terminal-core/tests/pty_roundtrip.rs`). No terminal-side signal says which
 * editor will read the bytes, so a step is submitted as exactly the one line it lists
 * plus one carriage return, and a step that is not one visible line is refused with
 * nothing submitted. A heredoc step no longer runs from here; it can be run by hand.
 *
 * ## The pane has to be reporting, and that is a refusal rather than a fallback
 *
 * "A failed step stops the sequence" is only implementable where a step has an outcome.
 * A pane whose prompt has gone somewhere Tervin's hook does not reach — an SSH hop to an
 * unhooked host, `docker exec`, a nested shell — forms no Blocks and produces no exit
 * codes, so a sequence submitted there would be a list of lines typed at a prompt with
 * nothing watching. That is a different and much worse product than the one being asked
 * for, so it is refused by name, with the pane's own sentence saying why. It is never
 * degraded into "run them all and hope".
 *
 * ## Why `rules_evaluate` and not `command_inspect`
 *
 * The two are the same engine with opposite honesty. `command_inspect` marks every
 * assessment unenforceable because nothing stands between a shell and the keys pressed
 * at its prompt — it observes. Here Tervin genuinely decides whether the bytes are
 * written, so `ActionContext::user` gives `enforceable: true` and a denial denies. This
 * module is that route's first caller. `ActionContext::trigger` says the same thing
 * about enforceability and a different thing about who is asking, which is the whole of
 * what {@link StepRunRequest.trigger} changes.
 *
 * Because Tervin genuinely decides, every call from here says so: {@link livePorts}
 * passes `rules_evaluate`'s `sequence` flag, and the host records the decision it takes.
 * That is not about who is asking — a step is still the user — it is about the row at the
 * end. A step's command becomes a Block and a Block becomes a ledger Run, and until the
 * decision was written down that Run said no rule had asked about a command Tervin had
 * held and allowed.
 *
 * A request raised is a request owed an answer: `RulesEngine::evaluate` inserts into the
 * pending set, and a run that walks away from one leaves a row in the approvals list
 * with nobody to answer it. Every path out of {@link startStepRun} resolves what it
 * raised.
 *
 * ## Plain functions over plain values
 *
 * Everything the outside world provides arrives through {@link StepPorts}, for the
 * reason `layouts.ts` and `session.ts` give about themselves: the cases that matter —
 * a denial, a pane that closes mid-run, a Block that never arrives — are awkward to
 * produce in a renderer and trivial to produce here. {@link livePorts} is the product's
 * wiring, and it is the only place in this file that names a Tauri command or the store.
 *
 * Run state is reported into the store once per transition. Nothing here is per-frame:
 * what a step *prints* belongs to the pane and afterwards to its Block.
 */

import * as api from "./api";
// A type, so nothing here depends on `runrecord` at runtime: this module is what
// *produces* a finished run and that module is what files one, and the arrow only ever
// points that way.
import type { StepOrigin } from "./runrecord";
import { describeError, useWorkspace } from "./store";
import { t, type StringKey } from "./strings";

/**
 * How long a step waits for its Block before the run stops claiming to know.
 *
 * Nothing here kills anything. A step that has not finished by this point is still
 * running in the pane, and the pane is where it will report. The bound exists because a
 * Block can also never arrive at all — a hook that stopped reporting mid-run, a command
 * sitting at a prompt of its own waiting for an answer nobody is going to type — and a
 * wait with no bound would go on saying a sequence was in flight for the rest of the
 * session.
 *
 * Ten minutes rather than a number tuned to any particular command, because the cost of
 * being wrong is asymmetric: too short halts a sequence whose build was about to finish,
 * while too long only delays a sentence the pane has already made obvious. A caller with
 * a better number — a workflow file that carries one — passes `timeoutMs`.
 */
export const STEP_BLOCK_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * How often a waiting step re-asks whether its pane is still there.
 *
 * A pane that closes emits nothing this module can subscribe to: its terminal is
 * disposed and every subscription keyed to that session goes with it, so the only way to
 * notice is to look. The look is a `Map` lookup, so the interval is not chosen for cost
 * — two seconds is the longest a run may go on saying "running" about a pane that no
 * longer exists before the lag is visible.
 */
export const PANE_CHECK_MS = 2000;

/**
 * How many times one step may be edited at the approval sheet before the run gives up.
 *
 * An edit resolves the request and hands back different text, which has to
 * be gated again — and the new text can raise a new question, so this is a loop with a
 * person in it. Eight is well past the point where anyone is still editing rather than
 * arguing with the classifier, and it is here so that a run cannot raise pending
 * requests without limit if something on the other side ever answers on its own.
 */
export const MAX_EDITS_PER_STEP = 8;

/** One command a sequence will submit, with the name its author gave it. */
export interface Step {
  /** The step's name in the file it came from, or null for a bare command line. */
  name: string | null;
  command: string;
}

/**
 * What the runner needs to know about a pane before it writes anything into it.
 *
 * Structurally `PaneObservability` from `components/TerminalPane`, and deliberately
 * declared here rather than imported: `lib` does not depend on `components`, and the
 * one place that owns both a pane's terminal and its session id is that component.
 * `paneObservability` satisfies this by shape, which is the whole of the wiring.
 */
export type PaneReadiness =
  | { kind: "observed" }
  | { kind: "unobserved"; reason: string; keptOn?: string }
  | { kind: "no-shell" };

/**
 * The host the pane's shell is kept on, where this many steps can be typed there, or null.
 *
 * One, because the step after it would have to wait for its end, and no end is seen there.
 */
export function takesOneLine(readiness: PaneReadiness, steps: number): string | null {
  return readiness.kind === "unobserved" && steps === 1 ? (readiness.keptOn ?? null) : null;
}

/**
 * How the host answered one permission request.
 *
 * `result` is the host's word — `approved`, `denied`, `re_evaluate`, `unknown` — and it
 * is typed as a string on purpose. A value this build does not recognise must be
 * reportable rather than guessed at: the run halts and names it, which is the same rule
 * `runtime.unclassified` follows on the event side.
 */
export interface ApprovalAnswer {
  requestId: string;
  result: string;
  /** The text to run instead, when the answer was an edit. */
  command: string | null;
  /** The dispatch an approval of a trigger's or step's request was filed as (#306). */
  origin?: number | null;
  /** On a denial: whether the host wrote its audit row. Absent from a host that does not say. */
  recorded?: boolean;
}

/** What a step did, once its Block arrived. */
export interface StepRecord {
  index: number;
  /** The command as submitted, which is not the requested one after an edit. */
  command: string;
  /** What the gate actually read, when an alias meant that was something else. */
  expanded: string | null;
  blockId: string;
  status: api.BlockStatus;
  exitCode: number | null;
  /**
   * When the command started, as the Block reports it.
   *
   * The Block's own timestamp rather than the moment this record was made. A caller that
   * writes a run down — a notebook records one in a committed file — would otherwise put
   * a time in it that is not when anything happened, and the two differ by however long
   * the command took.
   */
  startedAt: string;
}

/** Where a step is between being chosen and being over. */
export type StepPhase =
  /** Being put to Tervin Rules. Nothing has been written into the pane. */
  | "gating"
  /** A question is on screen and the run is waiting for the user to answer it. */
  | "waiting"
  /** Submitted at the pane's prompt, waiting for the Block that closes it. */
  | "running"
  /** Over, for the reason in `outcome`. */
  | "finished";

/**
 * Why a run stopped.
 *
 * `at` is the index of the step it stopped on. Every variant except `completed` and
 * `refused` names one, because "the sequence failed" is not a sentence anyone can act on
 * and "step 2 of 4, `cargo test`, exited 101" is.
 */
export type StepRunOutcome =
  /** Every step ran and every Block said it succeeded. */
  | { kind: "completed" }
  /** Its one line was typed at a shell on `host`, or with `heard` false may have been. Not that it ran. */
  | { kind: "typed"; at: number; host: string; heard: boolean }
  /** Nothing was submitted at all: the pane could not report what a step did. */
  | { kind: "refused"; reason: string }
  /** Tervin Rules said no, or the user did. Nothing was written for this step. */
  | { kind: "denied"; at: number; reason: string }
  /**
   * The step's Block did not come back as `succeeded`.
   *
   * `status` carries which of the four ways, because "failed" and "Tervin could not tell
   * how it ended" are different sentences and {@link describeStepRun} writes both.
   */
  | { kind: "failed"; at: number; status: api.BlockStatus; exitCode: number | null }
  /** No Block for this step arrived in time. It may still be running in the pane. */
  | { kind: "timed_out"; at: number; afterMs: number }
  /** A command the run did not submit finished in the pane while it was waiting. */
  | { kind: "interrupted"; at: number; command: string }
  /**
   * The step is several command lines and this pane cannot take them as one.
   *
   * Nothing was submitted for it. No run ends this way since #223, which refuses such a
   * step before or at the gate; kept so a record an earlier build filed still reads.
   */
  | { kind: "not_one_line"; at: number; lines: number }
  /** The pane stopped being able to report before the step could finish. */
  | { kind: "pane_lost"; at: number; reason: string }
  /** The run was called off. Nothing after this step was submitted. */
  | { kind: "cancelled"; at: number }
  /**
   * Tervin could not establish whether the step was allowed.
   *
   * The gate failed, or an answer came back in a word this build does not know, or the
   * host would not write a step for a trigger's match that may not run any more. Either
   * way nothing was submitted, which is the only safe reading of "no decision".
   */
  | { kind: "not_decided"; at: number; reason: string };

/** A sequence to run, as a caller describes it. */
export interface StepRunRequest {
  /** What the sequence is called, for the sentence a halt produces. */
  name: string;
  /** The pane every step goes to, by the id the store keys panes by. */
  paneId: string;
  steps: Step[];
  /**
   * The committed file this sequence is, for the record of when it last ran.
   *
   * Absent means the run leaves no record, which is the honest end for a sequence there
   * is no way to ask for again — see {@link StepOrigin}.
   */
  origin?: StepOrigin | null;
  /** The directory the gate reads the commands against; null falls back to the project root. */
  cwd: string | null;
  /** Overrides {@link STEP_BLOCK_TIMEOUT_MS} for every step in this run. */
  timeoutMs?: number;
  /**
   * The trigger that asked for this sequence, when a person did not.
   *
   * It reaches Tervin Rules as the request's actor, so the approval sheet says who is
   * asking — the whole of what makes an unattended request answerable, since a trigger
   * fires from a line of output with nobody at the keyboard. Absent, or null, is the
   * user, which is both `.tervin/` callers. Only `lib/triggers.ts` sets it.
   *
   * **This field settles three things at once, so a new caller has to choose it rather
   * than leave it out.** Which rules a step is put to Tervin Rules under, what the
   * approval sheet says under "Who requested this", and what the ledger's *Who* column
   * says about every Block the run produces. Leaving it absent is the claim that a person
   * asked for this sequence, which is true of the two panels, because each is a Run
   * button under a listing of every line, and is why a `.tervin/` step is `human` in the
   * ledger by decision rather than by default. A caller with nobody at the keyboard that
   * does not set this puts a person's name on work they were not present for, which is the
   * one direction `crates/tervin-app/src/origin.rs` says no row may fail in.
   * `every_sequence_a_person_did_not_start_names_who_did` in this module's tests is set
   * equality against the callers on disk, so a fifth one lands there first.
   */
  trigger?: string | null;
  /** The match that asked, from `TriggerFired.match`. Set with {@link trigger}. */
  triggerMatch?: number | null;
  /**
   * Whether its one line may be typed at a shell kept on another machine. Set only where the person
   * read the line and chose that pane: a line written for this Mac must not run there instead.
   */
  onHost?: boolean;
}

/** A run, as the store holds it and a surface would draw it. */
export interface StepRun {
  id: string;
  name: string;
  paneId: string;
  steps: Step[];
  /** The step in flight, or `steps.length` once the run is over. */
  at: number;
  phase: StepPhase;
  /** What each finished step did, in order. */
  done: StepRecord[];
  /** Null while the run is still going. */
  outcome: StepRunOutcome | null;
  /** {@link StepRunRequest.origin}, carried so a finished run can be filed. */
  origin: StepOrigin | null;
  /**
   * When the run began, in epoch milliseconds.
   *
   * The moment the first step was put to the gate, which is before anything was
   * submitted — so the duration derived from it includes the time a question sat on
   * screen waiting to be answered. That is the honest number for "how long did running
   * this take me", and it is not the same as what the Blocks add up to.
   */
  startedAt: number;
  /** When {@link outcome} was decided, or null while the run is still going. */
  endedAt: number | null;
}

/**
 * Everything outside this module that a run touches.
 *
 * Eight functions, and the split is not arbitrary: the first three are a pane, the next two
 * are Tervin Rules, and the last two are the two feeds a run has to hear from. See
 * {@link livePorts} for what the product passes.
 */
export interface StepPorts {
  /** Whether Tervin would see a command start in this pane. */
  observe(paneId: string): PaneReadiness;
  /**
   * Put text at this pane's prompt. The carriage return is the caller's.
   *
   * `origin` is the one the gate's answer carried, so the host knows whose write it is and
   * refuses it where the pane no longer stands where it was decided (#920),
   * and `triggerMatch` is {@link StepRunRequest.triggerMatch}, which the host may refuse.
   */
  submit(
    paneId: string,
    text: string,
    origin: number | null,
    triggerMatch: number | null,
  ): Promise<void> | undefined;
  /** The write that carried dispatch `origin` ran as another command, so no Block takes its name. */
  notRun(origin: number): void;
  /**
   * What Tervin Rules makes of a command that has not run.
   *
   * `trigger` is {@link StepRunRequest.trigger}, passed through rather than stored:
   * the host builds the request's actor from it, and a run that named the trigger in
   * its own sentences while asking Rules as "user" would put the wrong name on the one
   * screen where somebody decides.
   */
  evaluate(
    command: string,
    cwd: string | null,
    trigger: string | null,
    paneId: string,
  ): Promise<api.EvaluationResult>;
  /** `remote_shell_line`: put one line to the person and type it at the shell kept on a host. */
  release(paneId: string, line: string, held: (requestId: string) => void): Promise<api.HostLineEnd>;
  /** Answer a request. Resolves to whether the host accepted the decision. */
  resolve(requestId: string, outcome: Record<string, unknown>): Promise<boolean>;
  /** Answers to permission requests as they are recorded; returns an unsubscribe. */
  watchApprovals(handler: (answer: ApprovalAnswer) => void): () => void;
  /**
   * Blocks starting (`finished` false) and finishing in this pane; resolves to an unsubscribe.
   *
   * Starts as well, because they reach the renderer in the shell's order and ends do not:
   * each Block's end is announced by a worker of its own (#689).
   *
   * A promise, and it is load-bearing: `listen` registers a subscription over the same
   * IPC bridge the command goes out on, so a caller that submitted without waiting for
   * this would have a window — however short — in which the event that ends its wait
   * has nowhere to arrive.
   */
  watchBlocks(
    paneId: string,
    handler: (block: api.BlockSummary, finished: boolean) => void,
  ): Promise<() => void>;
  /** Where the run's progress is recorded. Called once per transition. */
  report(run: StepRun): void;
}

/** The three things only the pane component can answer. */
export interface PaneAccess {
  /** `paneObservability` from `components/TerminalPane`. */
  observe(paneId: string): PaneReadiness;
  /** `submitStep` from `components/TerminalPane`, which keeps the carriage return. */
  submit: StepPorts["submit"];
  /** The id `pty_spawn` gave this pane's session, which is what events name it by. */
  backendId(paneId: string): string | null;
}

/** A run in flight. */
export interface StepRunHandle {
  /** The run's id, which is what the store's `stepRun` carries. */
  id: string;
  /**
   * Stop after the step in flight.
   *
   * Never mid-step: a command already submitted is running in a shell Tervin does not
   * control, and there is no honest way to un-submit it. What cancelling stops is the
   * *next* submission, and a run cancelled while waiting stops waiting.
   */
  cancel(): void;
  /** Settles when the run is over, whichever way it ended. */
  outcome: Promise<StepRunOutcome>;
}

/**
 * The product's wiring.
 *
 * `resolve` goes through the store rather than straight to `api.rulesResolve`, so that
 * every decision in the product still comes from one call site and leaves one audit
 * entry — the argument `WorkspaceActions.resolveApproval` makes about itself.
 *
 * `evaluate` goes through it as well, and for a reason that is not symmetry: a question
 * raised has to reach the screen. See below.
 */
export function livePorts(access: PaneAccess): StepPorts {
  return {
    observe: access.observe,

    submit(paneId, text, origin, triggerMatch) {
      // Every allow and approval names its dispatch, and without one the host would take this for
      // a keystroke and not check where the pane stands (#920).
      if (origin === null) {
        return Promise.reject(
          new Error(t("steprunner.tervinDidNotSayWhich")),
        );
      }
      return access.submit(paneId, text, origin, triggerMatch);
    },

    async evaluate(command, cwd, trigger, paneId) {
      // `sequence` is true and is not a variant of `trigger`: it says this module will
      // submit the line if the answer is yes, which is what makes the host record the
      // decision. Without it the Run written when the step's command ends says
      // `Gate::Ungated` — *no rule asked about this* — beside a command Tervin held and
      // enforceably allowed, which is an under-claim and still a false sentence. It moves
      // no actor: a step is the user either way, and `Asker` in `commands.rs` is where
      // the two are kept apart. Constant here rather than a port argument because every
      // call this module makes is a step it is about to write.
      const evaluation = await api.rulesEvaluate(
        command,
        cwd,
        trigger,
        true,
        access.backendId(paneId),
      );
      if (evaluation.decision.decision === "require_approval") {
        // `PolicyEngine::evaluate` inserts the request into its pending set as it
        // decides, and that is the whole of what the host does with it: the workspace
        // learns about a new request from `permission.requested`, which is a *Thread*
        // event, and this route has no Thread — a command a person is about to run in
        // their own pane belongs to nobody's conversation.
        //
        // So without this read nothing repopulates `pendingApprovals`, the sheet is
        // never mounted, and `waitForAnswer` — deliberately untimed, because there is a
        // person on the other end — waits on an answer to a question that was never put
        // to anyone. Asked of the engine rather than taken from the decision in hand, for
        // `resolveApproval`'s reason: what is pending is the engine's set, and one read
        // of it cannot disagree with the list the sheet is drawn from.
        //
        // Not waited for: the caller subscribes once this returns, and an answer given in
        // another window while the read was out would be over before anyone listened.
        void useWorkspace.getState().refreshApprovals();
      }
      return evaluation;
    },

    release(paneId, line, held) {
      const pane = access.backendId(paneId);
      if (pane === null) return Promise.reject(new Error(t("steprunner.tervinHasNoWayTo")));
      return api.remoteShellLine(pane, line, (requestId) => {
        held(requestId);
        // As in `evaluate`: nothing else tells the window that a question waits.
        void useWorkspace.getState().refreshApprovals();
      });
    },

    resolve: (requestId, outcome) =>
      useWorkspace.getState().resolveApproval(requestId, outcome).then(Boolean),

    notRun(origin) {
      // Failing leaves the dispatch claimable for its window, which is how it was before #666.
      api.ptyWriteNotRun(origin).catch(() => {});
    },

    watchApprovals(handler) {
      // The current answer is delivered once, before anything else, and the caller
      // filters by request id. A run subscribes in the same turn its question was
      // raised, so what this closes is not a real race but the possibility of one:
      // ids are unique, so an answer already recorded can only belong to some earlier
      // request, and the filter drops it.
      const seed = useWorkspace.getState().lastApprovalAnswer;
      if (seed) handler(seed);
      return useWorkspace.subscribe((state, previous) => {
        const answer = state.lastApprovalAnswer;
        if (answer && answer !== previous.lastApprovalAnswer) handler(answer);
      });
    },

    async watchBlocks(paneId, handler) {
      // Read once, at subscribe time. The pane has a session — nothing subscribes
      // before `observe` said so — and if it loses that session the subscription is
      // dead anyway, which is what the pane check during the wait is for.
      //
      // The id is the *backend's*. `block://finished` names the pane `pty_spawn`
      // created, and the store keys panes by the id the UI made before there was a
      // shell; filtering on the wrong one matches nothing at all, for ever.
      const backend = access.backendId(paneId);
      const watch = (finished: boolean) =>
        api.on<api.BlockSummary>(finished ? "block://finished" : "block://started", (block) => {
          if (backend !== null && block.pane_id === backend) handler(block, finished);
        });
      const unwatch = await Promise.all([watch(false), watch(true)]);
      return () => unwatch.forEach((stop) => stop());
    },

    report: (run) => useWorkspace.getState().noteStepRun(run),
  };
}

/** Cancellation, shared between the driver and whatever it is currently waiting on. */
export interface RunControl {
  cancelled: boolean;
  /** Register a wake-up for a wait in progress. Returns an unregister. */
  onCancel(fn: () => void): () => void;
}

/**
 * Start a sequence.
 *
 * Returns as soon as the first step is put to the gate; the work is in the promise.
 * A caller that wants to stop the run keeps the handle — there is deliberately no
 * "cancel the current run" in the store, because a run is owned by whatever started it
 * and a global stop button would be a second owner.
 */
export function startStepRun(request: StepRunRequest, ports: StepPorts): StepRunHandle {
  const id = crypto.randomUUID();
  const wakers = new Set<() => void>();
  const control: RunControl = {
    cancelled: false,
    onCancel(fn) {
      wakers.add(fn);
      return () => wakers.delete(fn);
    },
  };

  const cancel = () => {
    control.cancelled = true;
    // A copy, because a waker that unregisters itself while this iterates would
    // otherwise be mutating the set being walked.
    for (const wake of [...wakers]) wake();
  };

  return { id, cancel, outcome: drive(id, request, ports, control) };
}

/** The sentence of a run that is still going, per phase. */
const UNDER_WAY = {
  gating: "steprunner.underWay.checking",
  waiting: "steprunner.underWay.waiting",
  running: "steprunner.underWay.running",
  // Only reachable for a finished run with no outcome, which `drive` never produces.
  finished: "steprunner.underWay.finished",
} as const satisfies Record<StepPhase, StringKey>;

/**
 * A sentence saying where a run got to, in the words the interface uses.
 *
 * Here rather than in a component because both the notice rail and the surface that
 * started the run need it, and two renderings of one outcome is how they come to differ
 * about what happened.
 */
export function describeStepRun(run: StepRun): string {
  const total = run.steps.length;
  const outcome = run.outcome;
  if (!outcome) return t(UNDER_WAY[run.phase], { name: run.name, where: place(run, run.at) });

  const at = "at" in outcome ? outcome.at : -1;
  const where = place(run, at);
  // Said at the end of every halt. The whole point of a sequence is that the steps after
  // a failure do not run, and the user has to be able to see that they did not.
  const skipped = at >= 0 ? total - at - 1 : 0;
  const rest =
    skipped > 0
      ? t("steprunner.theStepsAfterItWere", { n: skipped })
      : "";

  switch (outcome.kind) {
    case "completed":
      return t("steprunner.stepsRanAndEachOne", { name: run.name, n: total });
    case "typed":
      return t(outcome.heard ? "steprunner.typedOnHost" : "steprunner.maybeTypedOnHost", {
        name: run.name,
        host: outcome.host,
      });
    case "refused":
      return t("steprunner.wasNotStarted", { name: run.name, reason: outcome.reason });
    case "denied":
      return (
        t("steprunner.stoppedBeforeNothingWasSubmitted", { name: run.name, where, reason: outcome.reason, rest })
      );
    case "failed":
      return (
        t("steprunner.stoppedAt", { name: run.name, where, describeFailure: describeFailure(outcome.status, outcome.exitCode), rest })
      );
    case "timed_out":
      return (
        t("steprunner.stoppedWaitingAtNoBlock", { name: run.name, where, n: Math.round(outcome.afterMs / 60000), rest })
      );
    case "interrupted":
      return (
        t("steprunner.stoppedAtFinishedInThis", { name: run.name, where, command: outcome.command, rest })
      );
    case "not_one_line":
      return (
        t("steprunner.stoppedBeforeItIsCommand", { name: run.name, where, n: outcome.lines, rest })
      );
    case "pane_lost":
      return t("steprunner.stoppedAt2", { name: run.name, where, reason: outcome.reason, rest });
    case "cancelled":
      // Deliberately not "stopped". A step already submitted is running in a shell
      // Tervin does not control, and saying a run was stopped would claim otherwise.
      return (
        t("steprunner.wasCancelledAtNothingAfter", { name: run.name, where, rest })
      );
    case "not_decided":
      return (
        t("steprunner.stoppedBeforeNothingWasSubmitted", { name: run.name, where, reason: outcome.reason, rest })
      );
  }
}

/**
 * What one step is doing, as a word, from the run the store is holding.
 *
 * Derived on every read rather than stored per step, which is spec 15.6's rule and the
 * reason approval state needs nothing of its own here: a request answered at the well
 * moves the run's `phase`, and this function is looking at the same field in the same
 * store update, so the step's word changes with it.
 *
 * The four settled words are the ones `Workflows`' run screen already uses, so a reader
 * who has seen a sequence run in the overlay is not learning a second vocabulary. Where
 * this says more is the step in flight: the overlay folds `gating`, `waiting` and
 * `running` into "in flight" because the sentence above it already names the phase, and
 * spec 21.4 puts approval state *on the step*, which needs the three told apart.
 */
export function stepStateWord(run: StepRun, index: number): string {
  const record = run.done.find((d) => d.index === index);
  if (run.outcome?.kind === "typed") return t(run.outcome.heard ? "steprunner.typed" : "steprunner.maybeTyped");
  if (record) {
    const status = api.blockStatusWord(record.status);
    return record.exitCode === null ? status : t("steprunner.exit", { status, exitCode: record.exitCode });
  }
  if (index === run.at && run.outcome === null) {
    switch (run.phase) {
      case "gating":
        return t("steprunner.beingChecked");
      case "waiting":
        return t("steprunner.waitingForPermission");
      case "running":
        return t("blockStatus.running");
      case "finished":
        // Only reachable for a finished run with no outcome, which `drive` never
        // produces — the two are written in the same statement.
        return t("steprunner.finished");
    }
  }
  // Not "skipped": nothing decided against these. The run stopped before reaching them,
  // and they are still in the file.
  return run.outcome === null ? t("steprunner.waitingItsTurn") : t("steprunner.notSubmitted");
}

/** Which step, and which command it is, in the form every sentence above uses. */
function place(run: StepRun, at: number): string {
  const step = at >= 0 ? run.steps[at] : undefined;
  if (!step) return t("steprunner.theSequence");
  return t("steprunner.stepOf", { what: at + 1, n: run.steps.length, command: step.command });
}

/** What a Block that did not succeed says about itself. */
function describeFailure(status: api.BlockStatus, exitCode: number | null): string {
  if (status === "failed") {
    return exitCode === null ? t("steprunner.itFailed") : t("steprunner.itExited", { exitCode });
  }
  if (status === "interrupted") return t("steprunner.itWasInterrupted");
  // `unknown`, and `running` for a Block reported closed without one — neither is a
  // failure and neither is a success, and saying "failed" about them would be Tervin
  // claiming to know something it does not.
  return t("steprunner.tervinCouldNotTellWhether");
}

/** Why a pane cannot be given a sequence. */
function refusal(readiness: PaneReadiness): string {
  if (readiness.kind === "no-shell") {
    return (
      t("steprunner.thisPaneHasNoShell")
    );
  }
  if (readiness.kind === "unobserved") {
    return (
      t("steprunner.aSequenceStopsOnThe", { reason: readiness.reason })
    );
  }
  return "";
}

/**
 * A control character, the first one found, as `U+000D`. Newline is counted by
 * {@link stepLine} rather than reported here.
 *
 * The terminal acts on these rather than typing them. A carriage return is a Return, so a
 * step listed as one command would run two; a tab is completion to every line editor; an
 * escape starts a key sequence. DEL and C1 because no command line needs them and the
 * line editor treats each as a key.
 */
const CONTROL = /[\x00-\x09\x0b-\x1f\x7f-\x9f]/;

/**
 * A character that draws nothing, or draws as an ordinary space while being another one.
 *
 * The review screen lists a step as text, and these are the characters that make the
 * line it shows differ from the bytes the shell receives: `'report\u200bfinal.txt'` reads
 * as `'reportfinal.txt'`. A no-break space looks like the space a shell splits on and is
 * not one.
 */
const UNSEEN = /[\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}]|[^\P{Zs} ]/u;

/**
 * Each character {@link UNSEEN} finds in `text`, once, as `U+200B`, so a line shown for
 * approval can say what it holds that draws nothing (#530). Said beside the line rather than
 * written into it, where an escape would read the same as those characters typed.
 */
export function unseenIn(text: string): string[] {
  const found = text.match(new RegExp(UNSEEN.source, "gu")) ?? [];
  return [...new Set(found)].map(
    (c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`,
  );
}

/** The first character `pattern` finds in `text`, as `U+200B`, or null. */
function codePoint(pattern: RegExp, text: string): string | null {
  const found = pattern.exec(text)?.[0];
  return found === undefined
    ? null
    : `U+${found.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;
}

/**
 * The exact line a step submits, or why it cannot be submitted as the line it lists.
 *
 * One trailing newline is not a second command — it is how a `command:` written as a YAML
 * block scalar ends — so it is dropped rather than written. `which` names the step in the
 * refusal ("Step 2 of 3", "The edited command"); the command itself is never quoted in
 * one, because it holds the very character the refusal is about.
 */
function stepLine(command: string, which: string): { line: string } | { refusal: string } {
  const line = command.endsWith("\n") ? command.slice(0, -1) : command;
  const control = codePoint(CONTROL, line);
  if (control !== null) {
    return {
      refusal:
        t("steprunner.containsTheControlCharacterWhich", { which, control }),
    };
  }
  const unseen = codePoint(UNSEEN, line);
  if (unseen !== null) {
    return {
      refusal:
        t("steprunner.containsWhichIsNotDrawn", { which, unseen }),
    };
  }
  if (line.includes("\n")) {
    const lines = line.split("\n").length;
    return {
      refusal:
        t("steprunner.isCommandLinesAndTervin", { which, n: lines }),
    };
  }
  if (line.trim() === "") {
    // A Return at a prompt runs whatever is already typed there, which nobody listed.
    return { refusal: t("steprunner.isBlankSoItsReturn", { which }) };
  }
  return { line };
}

/** Everything one run's steps share, so the driver's helpers take one argument. */
interface RunContext {
  request: StepRunRequest;
  ports: StepPorts;
  control: RunControl;
  /** Requests this run raised and nobody has answered, by id. */
  owed: Set<string>;
  run: StepRun;
  report(): void;
}

/** The driver. One step at a time, and every exit resolves what it raised. */
async function drive(
  id: string,
  request: StepRunRequest,
  ports: StepPorts,
  control: RunControl,
): Promise<StepRunOutcome> {
  const timeoutMs = request.timeoutMs ?? STEP_BLOCK_TIMEOUT_MS;
  const run: StepRun = {
    id,
    name: request.name,
    paneId: request.paneId,
    steps: request.steps,
    at: 0,
    phase: "gating",
    done: [],
    outcome: null,
    origin: request.origin ?? null,
    // Read once, here, rather than at each transition: the run is one thing that began
    // at one moment, and a start time re-read later would shorten every duration by
    // however long the run had already been going.
    startedAt: Date.now(),
    endedAt: null,
  };

  const owed = new Set<string>();
  const report = () => ports.report({ ...run, done: [...run.done] });
  const ctx: RunContext = { request, ports, control, owed, run, report };

  const finish = (outcome: StepRunOutcome): StepRunOutcome => {
    run.outcome = outcome;
    run.phase = "finished";
    // Stamped in the same statement as the outcome, which is what makes "a run that has
    // an outcome has an end time" a fact about the type rather than a convention every
    // reader has to keep. It is also the transition the store files a record on.
    run.endedAt = Date.now();
    report();
    return outcome;
  };

  try {
    if (request.steps.length === 0) {
      // A surface offering to run a sequence with no steps is a bug in the surface, and
      // reporting it as a run that completed would hide it.
      return finish({ kind: "refused", reason: t("steprunner.thisSequenceHasNoSteps") });
    }

    const readiness = ports.observe(request.paneId);
    const host = request.onHost ? takesOneLine(readiness, request.steps.length) : null;
    if (host !== null) {
      const one = stepLine(request.steps[0]!.command, t("steprunner.stepOf2", { what: 1, n: 1 }));
      if ("refusal" in one) return finish({ kind: "refused", reason: one.refusal });
      return finish(await releaseThere(ctx, one.line));
    }
    if (request.onHost && readiness.kind === "unobserved" && readiness.keptOn) {
      return finish({
        kind: "refused",
        reason: t("steprunner.oneStepOnHost", { host: readiness.keptOn }),
      });
    }
    if (readiness.kind !== "observed") {
      return finish({ kind: "refused", reason: refusal(readiness) });
    }

    // Every step, before the first one is submitted. A sequence that ran two steps and
    // then discovered it could not submit the third would have left the pane half way
    // through something the user asked for as a whole; this is the same refusal one turn
    // earlier, while "nothing was submitted" is still true of all of it.
    const lines: string[] = [];
    for (let at = 0; at < request.steps.length; at++) {
      const one = stepLine(request.steps[at]!.command, t("steprunner.stepOf2", { what: at + 1, n: request.steps.length }));
      if ("refusal" in one) return finish({ kind: "refused", reason: one.refusal });
      lines.push(one.line);
    }
    report();

    for (let at = 0; at < request.steps.length; at++) {
      run.at = at;
      run.phase = "gating";
      report();

      if (control.cancelled) return finish({ kind: "cancelled", at });

      // Re-asked every step rather than trusted from the top: a pane can be closed, or
      // its prompt handed to an `ssh` that reports nothing, between one step and the
      // next — and the next step is the one that would be typed into it.
      const still = ports.observe(request.paneId);
      if (still.kind !== "observed") {
        return finish({ kind: "pane_lost", at, reason: refusal(still) });
      }

      // The line checked above, or an edit `passGate` checked the same way before it was
      // put to Tervin Rules.
      const gate = await passGate(ctx, lines[at]!, at);
      if (gate.kind !== "allowed") return finish(gate.outcome);

      run.phase = "running";
      report();

      // Awaited before the command is submitted, so the listener is live rather than
      // merely asked for. A step that finished between the write and the subscription
      // landing would produce the one Block that ends this wait and have nowhere to
      // deliver it, and the run would sit there until the timeout.
      const wait = await beginBlockWait(
        ports,
        request.paneId,
        gate.command,
        timeoutMs,
        control,
        // The first Block after the write is another command, so the write ran as part of it
        // (`echo ` left at the prompt) or runs later: either way it may not name a Block (#666).
        // Told once the write is known to have gone, even to a run cancelled meanwhile (#696).
        () => {
          if (gate.origin != null) ports.notRun(gate.origin);
        },
      );
      // Asked once more, because the subscription above was awaited and a run can be
      // called off in any turn: cancelling is a promise that nothing *further* is
      // submitted, and this is the last moment that promise can still be kept.
      if (control.cancelled) return finish({ kind: "cancelled", at });
      // The one carriage return in the product, after exactly the line that was listed.
      wait.submitting();
      const written = ports.submit(
        request.paneId,
        `${gate.command}\r`,
        gate.origin,
        request.triggerMatch ?? null,
      );
      // Not awaited: the Block that ends the wait can arrive before the write is answered, and
      // is not this step's if the write then failed, refused or not (#696). A failed write's
      // bytes never reached the pane, which is how the host reads it too (`withdraw`).
      if (written) {
        written.then(
          () => wait.written(),
          (e: unknown) => wait.refused(describeError(e)),
        );
      } else {
        wait.refused(t("steprunner.tervinHasNoWayTo"));
      }
      const arrived = await wait.done;

      switch (arrived.kind) {
        case "cancelled":
          return finish({ kind: "cancelled", at });
        case "refused":
          return finish({ kind: "not_decided", at, reason: arrived.reason });
        case "timeout":
          return finish({ kind: "timed_out", at, afterMs: timeoutMs });
        case "pane_lost":
          return finish({ kind: "pane_lost", at, reason: arrived.reason });
        case "other":
          return finish({ kind: "interrupted", at, command: arrived.command });
        case "block": {
          const block = arrived.block;
          run.done.push({
            index: at,
            command: gate.command,
            expanded: gate.expanded,
            blockId: block.id,
            status: block.status,
            exitCode: block.exit_code,
            startedAt: block.started_at,
          });
          // Anything other than a Block that says it succeeded stops the run. A
          // non-zero exit is the ordinary case; `unknown` is the one worth being strict
          // about, because carrying on would mean submitting step three on the strength
          // of not knowing what step two did.
          if (block.status !== "succeeded" || (block.exit_code ?? 0) !== 0) {
            return finish({
              kind: "failed",
              at,
              status: block.status,
              exitCode: block.exit_code,
            });
          }
          report();
        }
      }
    }

    run.at = request.steps.length;
    return finish({ kind: "completed" });
  } finally {
    // Every question this run put up and nobody answered. A request left in the pending
    // set outlives the run in the approvals list and in the sheet, where it would be a
    // question about a sequence that is over. Denied rather than approved: the run is
    // not going to submit it either way, and a standing approval recorded for a command
    // nobody ran is a grant nobody asked for.
    for (const requestId of owed) {
      try {
        await ports.resolve(requestId, {
          outcome: "deny",
          reason: t("steprunner.theSequenceEndedBeforeThis", { name: request.name }),
        });
      } catch {
        // The store has already said so in the notice rail, and there is nothing left
        // to do about it here: the run is over either way, and throwing out of a
        // `finally` would replace the outcome the caller is waiting for with an error
        // about tidying up.
      }
    }
  }
}

/**
 * One line for a shell kept on another machine. The host process asks and types, so a run called
 * off meanwhile takes its question back, and what the host then says is still what happened.
 */
async function releaseThere(ctx: RunContext, line: string): Promise<StepRunOutcome> {
  const { request, ports, control, run, report } = ctx;
  report();
  const takeBack = (requestId: string) => {
    const reason = t("steprunner.theSequenceEndedBeforeThis", { name: request.name });
    void ports.resolve(requestId, { outcome: "deny", reason }).catch(() => {});
  };
  let end: api.HostLineEnd;
  try {
    end = await ports.release(request.paneId, line, (requestId) => {
      if (control.cancelled) return takeBack(requestId);
      control.onCancel(() => takeBack(requestId));
      run.phase = "waiting";
      report();
    });
  } catch (e) {
    return { kind: "not_decided", at: 0, reason: describeError(e) };
  }
  switch (end.kind) {
    case "typed":
    case "unknown":
      return { kind: "typed", at: 0, host: end.host, heard: end.kind === "typed" };
    case "denied":
      return control.cancelled
        ? { kind: "cancelled", at: 0 }
        : { kind: "denied", at: 0, reason: end.reason };
    case "not_typed":
      return { kind: "not_decided", at: 0, reason: end.reason };
  }
}

/** What the gate concluded about one step. */
type GateResult =
  | { kind: "allowed"; command: string; expanded: string | null; origin: number | null }
  | { kind: "halt"; outcome: StepRunOutcome };

/**
 * Put one step to Tervin Rules, including any questions that raises.
 *
 * Loops because an edit is an answer that produces a different command,
 * and a different command has to be gated rather than inherited — `RulesEngine::resolve`
 * makes the same point about `EditAndRun` on its own side: approving `ls` and editing it
 * to `rm -rf /` must not carry the approval across.
 */
async function passGate(
  ctx: RunContext,
  requested: string,
  at: number,
): Promise<GateResult> {
  const { request, ports, control, owed, run, report } = ctx;
  let command = requested;

  for (let edits = 0; ; edits++) {
    let evaluation: api.EvaluationResult;
    try {
      evaluation = await ports.evaluate(
        command,
        request.cwd,
        request.trigger ?? null,
        request.paneId,
      );
    } catch (e) {
      return {
        kind: "halt",
        outcome: {
          kind: "not_decided",
          at,
          reason: t("steprunner.tervinRulesCouldNotBe", { reason: describeError(e) }),
        },
      };
    }

    const decision = evaluation.decision;
    // The gate reads the alias expansion and the pane runs the line as written, which
    // are the same command run twice through the same table — the shell at that prompt
    // expands `deploy` the way `alias_expand` just did. Recorded rather than
    // substituted: submitting the expansion would put text on screen nobody wrote.
    const expanded = evaluation.expansion?.expanded ?? null;

    if (decision.decision === "allow") {
      return { kind: "allowed", command, expanded, origin: evaluation.origin ?? null };
    }

    if (decision.decision === "deny") {
      return { kind: "halt", outcome: { kind: "denied", at, reason: decision.reason } };
    }

    const pending = decision.request;
    owed.add(pending.id);
    run.phase = "waiting";
    report();

    const answer = await waitForAnswer(ports, pending.id, control);
    if (answer === "cancelled") return { kind: "halt", outcome: { kind: "cancelled", at } };
    owed.delete(pending.id);

    if (answer.result === "approved") {
      // Checked again between the answer and the write, because the question was on
      // screen for as long as the user took over it and the pane could have been closed
      // in that time.
      const still = ports.observe(request.paneId);
      if (still.kind !== "observed") {
        return { kind: "halt", outcome: { kind: "pane_lost", at, reason: refusal(still) } };
      }
      return { kind: "allowed", command, expanded, origin: answer.origin ?? null };
    }

    if (answer.result === "denied") {
      return {
        kind: "halt",
        outcome: { kind: "denied", at, reason: t("steprunner.thePermissionRequestWasDenied") },
      };
    }

    if (answer.result === "re_evaluate" && answer.command !== null) {
      if (edits + 1 >= MAX_EDITS_PER_STEP) {
        return {
          kind: "halt",
          outcome: {
            kind: "not_decided",
            at,
            reason: t("steprunner.thisStepWasEditedTimes", { mAXEDITSPERSTEP: MAX_EDITS_PER_STEP }),
          },
        };
      }
      // Checked before Tervin Rules sees it: an edit that cannot be submitted as one line
      // would otherwise raise a second question only to be refused once it was answered.
      const edited = stepLine(answer.command, t("steprunner.theEditedCommand"));
      if ("refusal" in edited) {
        return { kind: "halt", outcome: { kind: "not_decided", at, reason: edited.refusal } };
      }
      command = edited.line;
      run.phase = "gating";
      report();
      continue;
    }

    // `unknown` — the engine had no such request pending, which happens when something
    // else answered it first or the engine's set was rebuilt. Named rather than read as
    // a denial or an approval, because it is neither.
    return {
      kind: "halt",
      outcome: {
        kind: "not_decided",
        at,
        reason:
          t("steprunner.thePermissionRequestCameBack", { result: answer.result }),
      },
    };
  }
}

/**
 * A wait that can be ended by any of several things, exactly once.
 *
 * The awkward case this exists for is a subscription that answers *while it is being
 * made*: `watchApprovals` hands over the answer it already has before it returns, so the
 * unsubscribe it is about to return does not exist yet at the moment the wait ends.
 * Registering teardown through `whenDone` rather than after the subscribe call means such
 * a subscription is torn down immediately, instead of being left attached to a promise
 * that has already settled.
 */
interface Wait<T> {
  /** End the wait. The first call wins and the rest are ignored. */
  done(result: T): void;
  /** Run this when the wait ends, or now if it already has. */
  whenDone(cleanup: () => void): void;
}

function beginWait<T>(settle: (result: T) => void): Wait<T> {
  const cleanups: (() => void)[] = [];
  let settled = false;
  return {
    done(result) {
      if (settled) return;
      settled = true;
      settle(result);
      for (const cleanup of cleanups.splice(0)) cleanup();
    },
    whenDone(cleanup) {
      if (settled) cleanup();
      else cleanups.push(cleanup);
    },
  };
}

/**
 * Answers that decided nothing: the request is still pending, and the person can answer it
 * again (#667). `commands.rs`'s `UNCONFIRMED`, `UNAVAILABLE`, `ONCE_ONLY` and `NOT_NOW`.
 */
const NOT_A_DECISION = new Set(["unconfirmed", "unavailable", "once_only", "not_now"]);

/**
 * How long `unknown` waits for the answer that beat it. That answer is told once its audit row
 * is written, which is milliseconds; a second allows for a busy disk, and a run that stops is
 * the cost of being wrong.
 */
const ANSWERED_ELSEWHERE_MS = 1_000;

/** Wait for one request to be answered, or for the run to be called off. */
export function waitForAnswer(
  ports: Pick<StepPorts, "watchApprovals">,
  requestId: string,
  control: RunControl,
): Promise<ApprovalAnswer | "cancelled"> {
  return new Promise<ApprovalAnswer | "cancelled">((settle) => {
    const wait = beginWait<ApprovalAnswer | "cancelled">(settle);
    if (control.cancelled) return wait.done("cancelled");

    // No timeout, deliberately. There is a person on the other end of this, and a
    // sequence that gave up on them after a minute would be answering its own question.
    // The pane is re-checked after the answer instead.
    wait.whenDone(
      ports.watchApprovals((answer) => {
        if (answer.requestId !== requestId || NOT_A_DECISION.has(answer.result)) return;
        if (answer.result !== "unknown") return wait.done(answer);
        // Another window's answer took the request first and is still being recorded. That one
        // is the decision, so this one stands only if no other arrives.
        const late = setTimeout(() => wait.done(answer), ANSWERED_ELSEWHERE_MS);
        wait.whenDone(() => clearTimeout(late));
      }),
    );
    wait.whenDone(control.onCancel(() => wait.done("cancelled")));
  });
}

/**
 * Whether the Block that just finished is the step this run submitted.
 *
 * Trimmed on both sides for the ordinary case: the shell reports the line it ran, and
 * this run submitted that line plus a carriage return.
 *
 * The second spelling is for a step of several lines, and it is a measurement rather than
 * a courtesy. Framed as a paste, the whole step is one accept-line and produces exactly
 * one Block in both shells — but they name it differently: zsh's `preexec` is handed the
 * entire buffer, while bash has no preexec and its DEBUG trap fires on the first simple
 * command in the buffer, with `__tervin_executing` suppressing the rest until the next
 * prompt. Both are in `crates/shell-integration/tests/real_shells.rs`. Refusing the
 * second would make the run call its own command somebody else's and halt on it, which is
 * the exact false sentence this rule exists to stop.
 */
function isThisStep(reported: string, submitted: string): boolean {
  const command = submitted.trim();
  const seen = reported.trim();
  if (seen === command) return true;
  const first = command.split("\n")[0]!.trim();
  return command.includes("\n") && seen === first;
}

/** How a wait for a step's Block ended. */
type BlockWait =
  | { kind: "block"; block: api.BlockSummary }
  | { kind: "other"; command: string }
  | { kind: "timeout" }
  | { kind: "pane_lost"; reason: string }
  | { kind: "refused"; reason: string }
  | { kind: "cancelled" };

/**
 * Watch for the Block a submitted command produces.
 *
 * Started before the command is submitted, so the caller holds the promise across the
 * write, which `submitting` marks. A Block after it for a command this run did not submit
 * ends the wait too: it is evidence that something else is using the pane, and submitting
 * the next step into a prompt that is busy with someone else's work is exactly what a
 * sequence must not do.
 */
async function beginBlockWait(
  ports: StepPorts,
  paneId: string,
  command: string,
  timeoutMs: number,
  control: RunControl,
  ranAsOther: () => void,
): Promise<{
  done: Promise<BlockWait>;
  submitting(): void;
  written(): void;
  refused(reason: string): void;
}> {
  let wait!: Wait<BlockWait>;
  // The executor runs before the constructor returns, so `wait` is assigned by the time
  // anything below can reach it. A `{ done }` wrapper rather than the promise itself,
  // because an `async` function returning a promise would flatten the two and the caller
  // could not hold the wait across the write.
  const done = new Promise<BlockWait>((settle) => {
    wait = beginWait<BlockWait>(settle);
  });
  let submitted = false;
  let submittedAt = Infinity;
  // The first Block to start after the write, which is the one the write ran as (#689).
  let first: string | null = null;
  // The first Block's verdict, held until the host says the write went through. The timeout
  // and a cancel stay live meanwhile, so a write whose answer never comes still ends (#696).
  let written = false;
  let held: BlockWait | null = null;
  const verdict = () => {
    if (!written || !held) return;
    if (held.kind === "other") ranAsOther();
    wait.done(held);
  };
  const handle = {
    done,
    submitting: () => {
      submitted = true;
      submittedAt = Date.now();
    },
    written: () => {
      written = true;
      verdict();
    },
    refused: (reason: string) => wait.done({ kind: "refused", reason }),
  };
  if (control.cancelled) {
    wait.done({ kind: "cancelled" });
    return handle;
  }

  wait.whenDone(
    await ports.watchBlocks(paneId, (block, finished) => {
      // Over before the step was written, so it is not the step, and not something using
      // the prompt the step is written at either (#495).
      if (!submitted) return;
      // Started before the step was written, so not the step whatever it ran, and its end,
      // reported late or still running then, is not the step's either (#534).
      if (Date.parse(block.started_at) < submittedAt) return;
      // A later command can end first; its start never comes before this one's.
      if ((first ??= block.id) !== block.id || !finished) return;
      held = isThisStep(block.command, command)
        ? { kind: "block", block }
        : { kind: "other", command: block.command };
      verdict();
    }),
  );

  const timer = setTimeout(() => wait.done({ kind: "timeout" }), timeoutMs);
  wait.whenDone(() => clearTimeout(timer));

  const check = setInterval(() => {
    const readiness = ports.observe(paneId);
    if (readiness.kind !== "observed") {
      wait.done({ kind: "pane_lost", reason: refusal(readiness) });
    }
  }, PANE_CHECK_MS);
  wait.whenDone(() => clearInterval(check));

  wait.whenDone(control.onCancel(() => wait.done({ kind: "cancelled" })));
  return handle;
}
