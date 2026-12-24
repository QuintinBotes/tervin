/**
 * What a match does outside the scanner: say so in the rail, run a command gated by
 * Tervin Rules, and start a Thread with the matched command's output attached.
 *
 * A trigger is a regular expression over output and a list of things to do when it
 * matches. One of those is safe where the bytes already are — a note on the Block, which
 * `crates/tervin-app`'s `trigger_capture` writes. The other three are here, and two of
 * them are not safe. The rule for those: *"gate it behind Tervin Rules like anything
 * else that runs, and never let a trigger execute a command without either a rule or a
 * confirmation."*
 *
 * ## Why this is in the renderer and not beside the match
 *
 * The match happens in Rust, one function away from a pty handle. Writing the command
 * there would be shorter by every measure and would put a second thing in the product
 * that presses Return — and `steprunner.ts`'s header is an argument for there being
 * exactly one, made at length, about consent given to a sequence shown in full. A
 * trigger needs everything that route already refuses on: a pane that cannot report
 * what a command did, a step that would arrive at the prompt as several commands, a
 * command Tervin Rules will not allow. Reimplementing three refusals is how the second
 * copy comes to disagree with the first about which commands are safe.
 *
 * So a trigger's `run` is a one-step sequence through {@link startStepRun}, and what it
 * adds is the three facts that route did not have to carry before: who is asking, that
 * nobody is watching, and that the pane is in the middle of something.
 *
 * ## The pane is in the middle of something, which is why this waits
 *
 * Every other caller of that route submits at a prompt somebody is sitting at. A trigger
 * match arrives *during* a command by construction — matching build output is the whole
 * point — so the pane's foreground process at the moment of a match is the command that
 * matched, not the shell. Writing there would deliver the command line to whatever is
 * reading stdin (a dev server in raw mode, a `[y/N]`, an editor `git rebase -i` opened),
 * or leave it as type-ahead for the shell to run afterwards, unattributed and while
 * {@link beginBlockWait} was watching the wrong Block.
 *
 * `paneObservability` answers only whether a shell reports command boundaries at all;
 * there is no foreground-process knowledge anywhere in the product. What there is, is the
 * boundary itself: `block://finished` for the Block the match happened in *is* the shell
 * arriving back at its prompt, reported by the shell's own hook. So the command waits for
 * it — see {@link TRIGGER_BLOCK_WAIT_MS} — and a match with no Block to wait on is
 * refused by name rather than typed into a pane Tervin cannot see the state of.
 *
 * ## Who is asking
 *
 * `ActionContext::user` is what every other caller of `rules_evaluate` produces, and it
 * would be a lie here — the approval sheet would say a person requested a command they
 * never typed, and so would the audit row. {@link api.rulesEvaluate} therefore takes the
 * trigger's *name*, and the host composes `trigger “Rust error”` from it; the name
 * cannot be spelled into something else on this side, which is the point of passing a
 * name rather than an actor.
 *
 * ## Nobody is watching, which is what the cooldown is for
 *
 * A command run in a pane prints into that pane, and that output goes through the same
 * scanner the match came from. A trigger on `error:` whose action runs something that
 * prints `error:` would fire on its own output, for ever, at whatever rate the pane can
 * produce lines. The pane's own cap in `block-engine` bounds the *reporting* rate; it
 * does not stop a loop, because every one of those matches is real.
 *
 * Two guards, and both are per trigger rather than global: a trigger already running
 * something — or waiting for a prompt to run it at — does not start it again, which
 * covers the whole time its own output is arriving, and {@link TRIGGER_RUN_COOLDOWN_MS}
 * covers the tail that lands after the Block closes. A held-back match is said in the
 * rail once, not once per line — the flood is exactly what is being prevented, and a
 * notice per suppressed match would be the same flood one layer up. A trigger that asked
 * to say so still says so: this holds back the *command*, and never the fact that output
 * matched.
 *
 * A run started here deliberately does not reach the store's `stepRun`. That slot is
 * one run's progress and two surfaces draw it, and a trigger firing while a workflow is
 * half way through would replace what the person watching it is reading. What the user
 * gets instead is one sentence per run, in the rail, from `describeStepRun` — the same
 * sentence a workflow's halt produces, because two renderings of one outcome is how
 * they come to differ about what happened.
 *
 * ## The other one: start a Thread with the output attached
 *
 * {@link startTriggerThreads} is the differentiator section 3.5 names — *"a trigger whose
 * action is 'start a Thread with this output attached' turns a build failure into an
 * agent task without a human noticing it first."* It is the only path in Tervin that
 * sends text to a provider without a person pressing anything, so the whole of it is
 * built around one sentence from `CONTRIBUTING.md`: **never add a code path that sends
 * anything the user did not attach.**
 *
 * Writing the trigger *is* the attaching, and only for the trigger that says so.
 * `attachOutput` is per action and is read as written: a trigger that asks to start a
 * Thread without it starts nothing, and the rail says which trigger and why. That is a
 * refusal rather than a smaller version of the same action, because a Thread with no
 * failure in it is a different claim under the same name — and because a default that
 * silently degraded would make the opt-in decorative.
 *
 * ## Why it waits
 *
 * The output does not exist when the trigger fires. A match lands in the middle of a
 * command and a Block's output is assembled when that command ends, so this subscribes
 * to the Block the hit named, reads it back with `block_output` when it closes, and
 * starts the Thread then. A match with no Block — a pane inside `ssh`, or one with no
 * shell integration — has no output to attach and is refused by name. Attaching the
 * matched *line* instead would be a smaller claim wearing the same label: one line is
 * not the failure, it is the thing that pointed at it.
 *
 * What is attached is capped by {@link MAX_ATTACHED_OUTPUT_CHARS}, and a cut is stated
 * inside the prompt rather than trimmed silently: an agent reading a truncated log
 * cannot tell that it is truncated, and would answer confidently about a build it had
 * only seen the end of.
 *
 * ## How many
 *
 * One Thread per failing *command*, which is what the two bounds add up to. A trigger
 * already waiting on a Block does not start a second wait for it, so a pattern matching
 * every line of a build is still one task; and {@link TRIGGER_THREAD_COOLDOWN_MS} is
 * what a loop of failing commands runs into, because the first guard has no reason to
 * see those as related. Each is said in the rail once per reason — a bound nobody is
 * told about is indistinguishable from the feature not working.
 *
 * ## The third one: saying so, which is a row and not a stream
 *
 * {@link reportTriggerMatch} is the `notify` action, and it is here rather than in
 * `App.tsx` for the reason the two maps above are module state: a match arrives at the
 * rate output does, and the rail is React. `block-engine` caps *reporting* at a thousand
 * matches per pane per second, which bounds the event rate and not what the rail
 * accumulates — a `cc -Wall` over three thousand warnings is three thousand distinct
 * sentences, each one a store write, an `includes` scan of a list that only grows, and a
 * DOM row that can only be dismissed by hand.
 *
 * So one row per trigger, rewritten in place with what it has matched, at most once per
 * {@link TRIGGER_NOTICE_WINDOW_MS}. The first match of a burst is said immediately — a
 * single match is the ordinary case and must not be delayed — and everything behind it
 * lands on the same row as a count. That makes the cost of a matching build a fixed two
 * store writes a second per trigger instead of one per line, and leaves the rail
 * readable, which is what `MAX_FIRES_PER_WINDOW`'s own comment says the cap is for.
 *
 * It happens only for a trigger that asked. It used to happen for every match: `notify`
 * was a switch that changed nothing, which is a control this codebase does not allow, and
 * on the `.tervin/` path it was worse than that — a cloned repository's trigger put its
 * author's name and a line of the reader's own output on screen, on the strength of a
 * listing that never said it would.
 *
 * ## What a trigger reads as, and why the sentence is composed here
 *
 * **Settings → Triggers is the editor; the Tasks surface is where a trigger is watched.**
 * Two screens draw the same stored set, and the last section of this file is the one
 * place either of them turns a {@link api.Trigger} into words — {@link triggerSentence},
 * {@link describeTriggerActions} and {@link triggerStanding}. The reason is the reason
 * two ways to reach one list is a problem at all: an editor saying "start a Thread" for
 * an action that starts nothing, beside a surface saying so, is one of the two lying and
 * no test can tell which. There is one function, so there is one answer.
 *
 * {@link recordTriggerFire} is what the watching surface has that neither the host nor
 * the editor does: `fired_in_window` in `trigger.rs` is a rate-limiting counter and keeps
 * no timestamp, so nothing on disk knows when a trigger last matched. The renderer sees
 * every match, so this records it — for this window only, which is why the surface says
 * so in as many words rather than drawing a time that looks like it spans restarts.
 */

import type * as api from "./api";
import {
  describeStepRun,
  startStepRun,
  type StepPorts,
  type StepRun,
  type StepRunHandle,
} from "./steprunner";
// The store's own sentence for something that went wrong, and the only thing taken from
// it here: what a run does is reported through {@link TriggerRunPorts.say} rather than
// written into the store, for the reason this file's header gives about `stepRun`.
import { describeError } from "./store";

/**
 * How long after a trigger's own run finishes before that trigger may run again.
 *
 * Not a rate limit and not a debounce: it is the gap between a command's Block closing
 * and the last of what that command caused arriving in the pane. Output written before
 * the process exited has already been scanned by then — the in-flight guard covered all
 * of it — so what this covers is the tail: a prompt redraw, a background job's line, a
 * shell hook printing after the fact.
 *
 * Five seconds, which is two orders of magnitude longer than either of those takes and
 * short enough that a person re-running the same failing build sees the trigger fire on
 * it. A trigger that wants to watch a pane continuously wants `notify`, which has no
 * cooldown at all because saying something costs nothing.
 */
export const TRIGGER_RUN_COOLDOWN_MS = 5000;

/** The pane a match happened in, as the store knows it. */
export interface TriggerPane {
  /** The id the store keys panes by, which is what a step run is given. */
  paneId: string;
  /**
   * The directory Tervin Rules reads the command against; null falls back to the
   * project root.
   *
   * The pane's, not the project's, and that is the honest one: `rm -rf build` is a
   * different act in `~/` than it is in a build directory, and the classifier is told
   * which by this.
   */
  cwd: string | null;
}

/**
 * Why a trigger's command was not submitted this time.
 *
 * Also the key the rail's say-once is on: a trigger matching a thousand lines a second
 * is held back a thousand times, and each *reason* is worth one sentence.
 */
export type TriggerHold =
  /** Its own previous run has not finished. */
  | "running"
  /**
   * It is still waiting for the command *this* trigger last matched in to reach a
   * prompt, so there is nowhere to submit yet.
   *
   * Told apart from `running` because they read differently and only one of them is
   * about something Tervin started: a build that has been compiling for two minutes is
   * not a command the trigger ran, and saying it was would send somebody looking for a
   * Block that does not exist.
   */
  | "waiting_for_prompt"
  /** Its own previous run finished less than {@link TRIGGER_RUN_COOLDOWN_MS} ago. */
  | "cooling"
  /** Something else Tervin started is using that pane's prompt. */
  | "pane_busy"
  /** That pane is kept for a match of another trigger, which was withheld (#444). */
  | "pane_kept"
  /** No open pane has the session the match came from. */
  | "no_pane"
  /**
   * The match named no Block, so there is no command boundary to wait for and no way
   * to tell whether that pane is at a prompt at all.
   *
   * A pane inside `ssh`, or one whose shell has no Tervin integration. See this file's
   * header: the only thing Tervin observes about a pane's foreground process is the
   * Block boundary its shell reports, and without one the honest answer is to refuse
   * rather than write into a tty something else may own.
   */
  | "no_prompt"
  /**
   * It came from the project's `.tervin/`, which nobody has enabled. The host withheld the
   * command; this is where the user is told, because a committed trigger that matches and
   * then does nothing is indistinguishable from one that does not work.
   */
  | "project_not_enabled"
  /** The same, for a directory enabled for files that have changed since. */
  | "project_changed"
  /** The same, for one enabled as it is now, whose trigger was read from other files (#444). */
  | "project_other_files";

/** What one match asking to run something came to. */
export type TriggerRunOutcome =
  /** The trigger names no `run` action. Nothing was decided and nothing was said. */
  | { kind: "nothing_to_run" }
  /** No open pane has that session any more, so there is nowhere to submit. */
  | { kind: "no_pane" }
  /** Held back by one of the guards; {@link TriggerHold} says which. */
  | { kind: "held"; reason: TriggerHold }
  /**
   * Waiting for the command the match happened in to reach its prompt.
   *
   * **Nothing has been put to Tervin Rules yet and nothing has been written to the
   * pane** — see this file's header for why it waits at all. `done` settles with the
   * run once the command was proposed, or with null when the wait ended without one:
   * the Block never closed, the pane went away, or Tervin started something in it
   * meanwhile. A run being there is still not "ran" — the gate may deny it, and the
   * handle's `outcome` is what says which way it went.
   */
  | { kind: "waiting"; blockId: string; done: Promise<StepRunHandle | null> };

/**
 * Everything outside this module that dispatching a trigger's command touches.
 *
 * Four functions, for the reason `steprunner.ts` gives about its own ports: the cases
 * worth testing — a denial, a pane that closed between the match and the event, a
 * trigger matching its own output — are awkward to produce in a renderer and trivial to
 * produce here. `App.tsx` holds the product's wiring, because `paneFor` and `steps` can
 * only be answered by the module that owns the terminals and `lib` does not import
 * `components`.
 */
export interface TriggerRunPorts extends BlockWatchPorts {
  /**
   * The pane the store keys, for the pane the host named.
   *
   * Every `trigger://*` event names a pane by the id `pty_spawn` generated. Null when
   * no open pane has that session.
   */
  paneFor(backendPaneId: string): TriggerPane | null;
  /** Whether something Tervin started is already using that pane's prompt. */
  busy(paneId: string): boolean;
  /** The step runner's ports, as `livePorts(stepPaneAccess)` builds them. */
  steps(): StepPorts;
  /** Where the one sentence a run produces goes. `pushNotice` in the product. */
  say(text: string): void;
  /** The cooldown's clock, in milliseconds. `Date.now` in the product. */
  now(): number;
}

/** What one trigger has done recently, and whether the rail has been told. */
interface RunState {
  /**
   * Where this trigger's command is, between a match and a Block, or null for nowhere.
   *
   * `waiting` is before anything has been proposed — the matched command still owns the
   * pane — and `running` is after: at the gate, or in the pane. Both hold the trigger and
   * the pane, and they are kept apart so the rail can say which.
   */
  busy: "waiting" | "running" | null;
  /** No further run from this trigger before this reading of {@link TriggerRunPorts.now}. */
  quietUntil: number;
  /**
   * The last hold this trigger was reported for, so one is said once rather than once
   * per matched line. Cleared when a run actually starts, which is what makes the next
   * hold a new thing to say rather than a repeat.
   */
  saidHold: TriggerHold | null;
  /** The Block a kept pane was last said about. */
  keptSaidFor: string | null;
}

/**
 * What each trigger has done recently, by trigger id.
 *
 * Module state rather than store state, for the reason the store's own comment gives
 * about per-frame data: nothing here is drawn, and a `set` per matched line would
 * re-render the workspace at the rate output arrives. Bounded by the number of triggers
 * a user can store, which `MAX_STORED_TRIGGERS` caps at 200 — and a trigger deleted
 * after firing leaves one small entry behind, which {@link forgetTriggerRuns} clears.
 */
const runs = new Map<string, RunState>();

/**
 * Whose busy state and cooldown a match is: a project trigger's id is its place in a file,
 * which every project's first trigger shares, so the project is part of it (#491).
 */
function triggerKey(fired: api.TriggerFired): string {
  return `${fired.project ?? ""}\u0000${fired.triggerId}`;
}

/**
 * Panes with a trigger's command in flight.
 *
 * `busy` answers the same question for the runs a *person* started, from the store's
 * single `stepRun` slot. A trigger's run is deliberately not in that slot — see this
 * file's header — so without this, two different triggers matching in one pane would
 * both submit into the same prompt and each would see the other's Block as evidence
 * that somebody else is using the pane.
 */
const busyPanes = new Set<string>();

/**
 * Panes kept for a match that was withheld because its trigger is not the one consented to.
 *
 * Its command would have held the pane until the command it matched in finished, and been
 * the only one submitted there. Letting go would run another trigger's in its place, which
 * nobody chose (#444). By pane, with the Block it is kept until.
 */
const keptPanes = new Map<string, string>();

/** Keep the pane a withheld match happened in until its Block finishes. */
function keepPane(fired: api.TriggerFired, ports: TriggerRunPorts): boolean {
  const pane = ports.paneFor(fired.paneId);
  // With no Block nothing is submitted there by any trigger, and there is no end to wait for.
  if (!pane || fired.blockId === null) return false;
  if (busyPanes.has(pane.paneId) || ports.busy(pane.paneId)) return false;
  const blockId = fired.blockId;
  if (keptPanes.get(pane.paneId) !== blockId) {
    keptPanes.set(pane.paneId, blockId);
    void (async () => {
      // Past the bound a run gives up at: the notice says until the command finishes, and a
      // server that stays up would otherwise let another trigger in after ten minutes.
      let waited: BlockWait;
      do waited = await awaitBlock(blockId, ports, TRIGGER_BLOCK_WAIT_MS);
      while (waited.kind === "timeout" && ports.paneFor(fired.paneId) !== null);
      if (keptPanes.get(pane.paneId) === blockId) keptPanes.delete(pane.paneId);
    })();
  }
  return true;
}

/**
 * Forget every trigger's recent history — its runs and its waits.
 *
 * For tests, which is the only caller: module state that survives between them would
 * make one test's cooldown into the next one's silence.
 */
export function forgetTriggerRuns(): void {
  runs.clear();
  busyPanes.clear();
  keptPanes.clear();
  threadStarts.clear();
  lastRecorded.clear();
  forgetTriggerNotices();
  forgetBlockWatch();
}

/** What each reason the host withholds a match for is called, and how it is said. */
const WITHHELD: Record<
  api.TriggerWithheld["reason"],
  { hold: TriggerHold; because: string; then: string }
> = {
  unasked: {
    hold: "project_not_enabled",
    because: "not enabled",
    then: "Project directory shows what is in there and what enabling covers.",
  },
  stale: {
    hold: "project_changed",
    because: "enabled for files that have changed since",
    then: "Project directory shows what is in there and what enabling covers.",
  },
  other_files: {
    hold: "project_other_files",
    because: "enabled, but for other files than the ones this trigger was read from",
    then: "Tervin loads the enabled ones by itself within a few seconds.",
  },
};

/**
 * Run what a matched trigger asked to run, if anything, and if it is allowed.
 *
 * Returns as soon as it is known whether anything will be waited for. **Nothing has been
 * put to Tervin Rules and nothing has been written into the pane by the time it
 * returns** — see {@link TriggerRunOutcome}. Synchronous on purpose: the caller is an
 * event handler that must not fall behind the pane it is reading.
 */
export function runTriggerCommands(
  fired: api.TriggerFired,
  ports: TriggerRunPorts,
): TriggerRunOutcome {
  // The overwhelming majority of matches, and the cheapest possible answer to them: a
  // trigger that only notifies never touches the state below, so a pattern matching
  // every line of a build log costs one length check per line here.
  //
  // `withheld` is checked first because a held-back match has an empty `run` — the host
  // does not send the command line at all — and returning "nothing to run" for one would
  // be the silence this whole branch exists to avoid.
  if (fired.run.length === 0 && !fired.withheld) return { kind: "nothing_to_run" };

  const key = triggerKey(fired);
  const state = runs.get(key) ?? {
    busy: null,
    quietUntil: 0,
    saidHold: null,
    keptSaidFor: null,
  };
  runs.set(key, state);

  /** One sentence per reason, however many lines matched while it held. */
  const sayOnce = (reason: TriggerHold, sentence: string): void => {
    if (state.saidHold === reason) return;
    state.saidHold = reason;
    ports.say(sentence);
  };

  if (fired.withheld) {
    // Named by trigger and by count, and pointed at the one control that changes it.
    // The command line itself is deliberately not here: the host did not send it, and
    // the place to read it is the panel that lists the file it came from.
    const { reason, run, startThread, keepsPane } = fired.withheld;
    // Counted, and no more than counted. Whether a `start_thread` asked to attach the
    // matched command's output is not on this event and is not guessed at here: the
    // panel shows it per action, beside the pattern that fires it.
    const asked = [
      run > 0 ? (run === 1 ? "run a command" : `run ${run} commands`) : null,
      startThread > 0
        ? startThread === 1
          ? "start a Thread"
          : `start ${startThread} Threads`
        : null,
    ]
      .filter((part): part is string => part !== null)
      .join(" and ");
    const { hold, because, then } = WITHHELD[reason];
    // Only where the host says this trigger was consented to once: a clone, or a pull nobody
    // has read, must not be able to stop the user's own.
    const kept = keepsPane && keepPane(fired, ports);
    sayOnce(
      hold,
      `Trigger “${fired.triggerName}” matched, and it comes from this project's ` +
        `.tervin/ directory, which is ${because}. It asked to ${asked}. Tervin did not.` +
        (kept
          ? ` No other trigger runs a command in that pane in its place until the ` +
            `command it matched in finishes.`
          : "") +
        ` ${then}`,
    );
    return { kind: "held", reason: hold };
  }

  const first = fired.run[0]!;

  if (state.busy === "waiting") {
    sayOnce(
      "waiting_for_prompt",
      `Trigger “${fired.triggerName}” matched again while it was still waiting for the ` +
        `command it matched in to finish, so \`${first}\` was not submitted twice. One ` +
        `command is run for the command that matched, not one for each line of it.`,
    );
    return { kind: "held", reason: "waiting_for_prompt" };
  }
  if (state.busy === "running") {
    sayOnce(
      "running",
      `Trigger “${fired.triggerName}” matched again while the command it ran last ` +
        `time was still running, so \`${first}\` was not run a second time.`,
    );
    return { kind: "held", reason: "running" };
  }
  if (ports.now() < state.quietUntil) {
    sayOnce(
      "cooling",
      `Trigger “${fired.triggerName}” matched again within ` +
        `${Math.round(TRIGGER_RUN_COOLDOWN_MS / 1000)} seconds of its own run, so ` +
        `\`${first}\` was not run again. This is what stops a trigger firing on the ` +
        `output of the command it ran.`,
    );
    return { kind: "held", reason: "cooling" };
  }

  const pane = ports.paneFor(fired.paneId);
  if (!pane) {
    // Not silence, and not a retry somewhere else: a command belongs to the pane whose
    // output matched, and there is no second pane that would be the same act.
    sayOnce(
      "no_pane",
      `Trigger “${fired.triggerName}” matched in a pane that is no longer open, so ` +
        `\`${first}\` was not run.`,
    );
    return { kind: "no_pane" };
  }

  // For this Block only: one that finished can still be held while its record is written.
  if (fired.blockId !== null && keptPanes.get(pane.paneId) === fired.blockId) {
    // Once a Block, because this hold can last for days and each one is a command not run.
    if (state.keptSaidFor !== fired.blockId) {
      state.keptSaidFor = fired.blockId;
      state.saidHold = null;
    }
    sayOnce(
      "pane_kept",
      `Trigger “${fired.triggerName}” matched, and that pane is kept for a trigger of ` +
        `this project's .tervin/ whose command was withheld, until the command it ` +
        `matched in finishes, so \`${first}\` was not submitted in its place.`,
    );
    return { kind: "held", reason: "pane_kept" };
  }
  if (busyPanes.has(pane.paneId) || ports.busy(pane.paneId)) {
    sayOnce(
      "pane_busy",
      `Trigger “${fired.triggerName}” matched, and Tervin is already running something ` +
        `at that pane's prompt, so \`${first}\` was not submitted.`,
    );
    return { kind: "held", reason: "pane_busy" };
  }

  const blockId = fired.blockId;
  if (blockId === null) {
    // The one case where nothing can be observed about the pane's state. Refused rather
    // than written blind: with no command boundary there is no prompt to submit at, and
    // the text would go to whatever is reading that tty. See this file's header.
    sayOnce(
      "no_prompt",
      `Trigger “${fired.triggerName}” matched, and the pane it matched in reported no ` +
        `command boundary: a pane inside \`ssh\`, or one whose shell has no Tervin ` +
        `integration. Tervin cannot tell whether that pane is at a prompt, so ` +
        `\`${first}\` was not typed into it.`,
    );
    return { kind: "held", reason: "no_prompt" };
  }

  // Held from here rather than from the moment the command is submitted, and that is
  // what the wait costs: for as long as this trigger is waiting for the matched
  // command's prompt, it does not start again and no other trigger submits into that
  // pane. Two triggers both waiting on one Block would both write into the prompt it
  // ends at, which is the interleaving this guard exists to stop.
  state.busy = "waiting";
  state.saidHold = null;
  busyPanes.add(pane.paneId);

  return {
    kind: "waiting",
    blockId,
    done: waitForPrompt(
      fired,
      blockId,
      pane,
      ports,
      () => {
        state.busy = "running";
        // Cleared again at the point the command is actually proposed, so a match
        // arriving after that is told the run is running rather than still waiting.
        state.saidHold = null;
      },
      () => {
        state.busy = null;
        state.quietUntil = ports.now() + TRIGGER_RUN_COOLDOWN_MS;
        busyPanes.delete(pane.paneId);
      },
    ),
  };
}

/**
 * Wait for the matched command to reach its prompt, then put the trigger's commands to
 * Tervin Rules.
 *
 * Every way out of here calls `release` and says one sentence; none of them throws,
 * because the caller is an event handler and a rejected promise nobody awaits is a
 * trigger that went quiet with its guard still set.
 */
async function waitForPrompt(
  fired: api.TriggerFired,
  blockId: string,
  pane: TriggerPane,
  ports: TriggerRunPorts,
  submitting: () => void,
  release: () => void,
): Promise<StepRunHandle | null> {
  const first = fired.run[0]!;

  const waited = await awaitBlock(blockId, ports, TRIGGER_BLOCK_WAIT_MS);
  if (waited.kind !== "finished") {
    release();
    // What Tervin observed rather than a claim about the command: a dev server that
    // printed one error line and stayed up is the ordinary case here, not the exotic
    // one, and "it never finished" would be stating something this module cannot know.
    ports.say(
      waited.kind === "timeout"
        ? `Trigger “${fired.triggerName}” waited ` +
            `${Math.round(TRIGGER_BLOCK_WAIT_MS / 60000)} minutes and did not see the ` +
            `command it matched in reach a prompt, so \`${first}\` was not submitted. ` +
            `Tervin types a trigger's command at a prompt and nowhere else.`
        : `Trigger “${fired.triggerName}” could not watch for the command it matched ` +
            `in to finish, so \`${first}\` was not submitted: ${describeError(waited.error)}`,
    );
    return null;
  }

  // Asked again rather than assumed: this is minutes later, and both answers can have
  // moved. `busyPanes` is not re-read — this trigger is the entry in it.
  if (ports.paneFor(fired.paneId) === null) {
    release();
    ports.say(
      `Trigger “${fired.triggerName}” matched in a pane that was closed before the ` +
        `command it matched in finished, so \`${first}\` was not run.`,
    );
    return null;
  }
  if (ports.busy(pane.paneId)) {
    release();
    ports.say(
      `Trigger “${fired.triggerName}” waited for the command it matched in to finish, ` +
        `and by then Tervin was running something else at that pane's prompt, so ` +
        `\`${first}\` was not submitted.`,
    );
    return null;
  }

  submitting();

  // The run's own progress, kept here rather than reported into the store. Read once,
  // when the run is over, so the sentence in the rail is `describeStepRun`'s rather than
  // a second account of the same outcome written in this file.
  let latest: StepRun | null = null;
  const run = startStepRun(
    {
      // What every sentence about this run begins with. A trigger's name is written to
      // be read — `Trigger “Rust error” stopped before step 1 of 1, …` — which is why
      // `triggers_save` refuses a set with an unnamed trigger in it.
      name: `Trigger “${fired.triggerName}”`,
      paneId: pane.paneId,
      cwd: pane.cwd,
      // In the order they were written, and as one sequence rather than several runs:
      // the second is submitted only if the first produced a Block that succeeded. A
      // trigger naming `run` once, which is the ordinary case, is a one-step sequence.
      steps: fired.run.map((command) => ({ name: null, command })),
      trigger: fired.triggerName,
      // Handed back with each write, so the host refuses one this match may no longer
      // ask for: consent withdrawn, or the trigger changed, while it waited (#470, #471).
      triggerMatch: fired.match,
    },
    {
      ...ports.steps(),
      report: (progress) => {
        latest = progress;
      },
    },
  );

  void run.outcome.then(
    () => {
      release();
      // Said whichever way it went, including when it succeeded. A command ran in a
      // pane that nobody asked at the keyboard, and the rail is the only place that
      // says so. `describeStepRun` rather than a sentence written here, because two
      // renderings of one outcome is how they come to differ about what happened.
      if (latest) ports.say(describeStepRun(latest));
    },
    (e: unknown) => {
      // The driver settles every case it knows about, so this is the one it did not.
      // Released rather than left set: a guard that stays on for the rest of the
      // session would make the trigger appear to have been switched off, and the whole
      // point of the guard is that it lets go.
      release();
      ports.say(
        `Trigger “${fired.triggerName}” could not be run: ${describeError(e)} ` +
          `Whether \`${first}\` reached the pane is not known.`,
      );
    },
  );

  return run;
}

// ------------------------------------- start a Thread with the output attached

/**
 * How much of a Block's output may be attached to a trigger's prompt, in characters.
 *
 * `block_output` returns everything a command printed, spill file included, and a build
 * log is tens of megabytes. Every runtime here puts a prompt and its attachments in one
 * request, so an uncapped attachment is a request no endpoint will take and a bill
 * nobody agreed to.
 *
 * 64 Ki characters is roughly sixteen thousand tokens at four characters a token — a
 * fraction of what the hosted runtimes hold and inside what a local model with a small
 * window can take — and far more than the failing part of a build, which is what a
 * trigger fires on. A command whose whole output is shorter than this, which is nearly
 * all of them, is attached entire and nothing is said.
 */
export const MAX_ATTACHED_OUTPUT_CHARS = 64 * 1024;

/**
 * How long a matched trigger waits for the command it matched in to finish.
 *
 * Both actions wait on it and for the same event, though for different halves of it: the
 * Thread needs the *output*, which does not exist until the command ends, and the command
 * needs the *prompt*, which does not exist until then either.
 *
 * Nothing here stops anything: a command still running when this expires is still
 * running, and the pane is where it will report. The bound exists because the Block may
 * never close at all — a dev server that printed one error line and stayed up is the
 * ordinary case, not the exotic one — and a wait with no bound would hold this trigger's
 * guard for the rest of the session, which is a trigger that looks switched off.
 *
 * Ten minutes, the same number `STEP_BLOCK_TIMEOUT_MS` uses and for the same asymmetry:
 * too short abandons a build that was about to finish, too long only delays a sentence.
 * A separate constant rather than that one because the commands are different in kind —
 * a step's was submitted by Tervin and is expected to end, and this one is whatever the
 * person at the keyboard happened to be running.
 */
export const TRIGGER_BLOCK_WAIT_MS = 10 * 60 * 1000;

/**
 * How long after a trigger's Thread starts before that trigger may start another.
 *
 * The in-flight guard below is per *command*: every line of one failing build is one
 * Thread, which is the claim. It does not bound a sequence of failing commands, and one
 * of those is easy to write by accident — `for i in {1..100}; do make; done`, or a script
 * whose every step fails. Without this, that is a hundred agent processes, a hundred
 * worktrees and a hundred invoices, started while nobody was looking.
 *
 * A minute, which is the shortest gap that is unambiguous. Nobody fixes a build and
 * re-runs it inside sixty seconds, so a person's second real failure still gets its
 * Thread; a loop produces its next failure in well under a second, so a runaway one
 * costs at most one Thread a minute per trigger instead of one per iteration. Held back
 * is said in the rail, once per reason: a bound nobody is told about is the same as the
 * feature quietly not working.
 *
 * The run action's cooldown exists to stop a trigger firing on its own output, which
 * cannot happen here — a Thread prints into no pane. This one is about cost alone, which
 * is why it is a separate number and a longer one.
 */
export const TRIGGER_THREAD_COOLDOWN_MS = 60 * 1000;

/**
 * Longest title Tervin composes for a Thread a trigger started, in characters.
 *
 * Eighty, which is what the composer cuts a typed prompt to, so a Thread that started
 * itself is not the one row in the Deck drawn by a different rule.
 */
const MAX_THREAD_TITLE_CHARS = 80;

/** Why a trigger's `start_thread` did not start one. */
export type TriggerThreadRefusal =
  /** The action does not ask for the output, which is the whole of what it does. */
  | "not_attached"
  /** The match has no Block, so there is no stored output to attach. */
  | "no_block"
  /** This trigger is already waiting for *this* Block to finish. */
  | "already_waiting"
  /** This trigger started a Thread less than {@link TRIGGER_THREAD_COOLDOWN_MS} ago. */
  | "cooling";

/** What became of one opted-in `start_thread` action. */
export type TriggerThreadResult =
  /** A Thread exists and has the Block attached to its first prompt. */
  | { kind: "started"; threadId: string }
  /** Nothing was started, for the reason already said in the rail. */
  | { kind: "gave_up"; reason: string };

/** What one match asking to start a Thread came to. */
export type TriggerThreadOutcome =
  /** The trigger names no `start_thread` action. Nothing was decided and nothing said. */
  | { kind: "nothing_to_start" }
  /** Nothing was started and nothing was sent; {@link TriggerThreadRefusal} says why. */
  | { kind: "refused"; reason: TriggerThreadRefusal }
  /**
   * Waiting for the Block this match happened in to close. **Nothing has been sent** —
   * the output does not exist yet — and `done` settles when it has been, or when this
   * gave up.
   */
  | { kind: "waiting"; blockId: string; done: Promise<TriggerThreadResult[]> };

/**
 * Everything outside this module that starting a Thread from a match touches.
 *
 * Ports rather than direct calls, for {@link TriggerRunPorts}' reason: the cases worth
 * asserting — a Block that never closes, output that cannot be read, a trigger that did
 * not ask to attach anything — are the ones that must not send anything, and "nothing
 * was sent" is only assertable where the boundary is a function.
 */
export interface TriggerThreadPorts extends BlockWatchPorts {
  /** A finished Block's output, escape sequences already off. `api.blockOutput`. */
  blockOutput(blockId: string): Promise<string>;
  /** `api.threadStart`. The only call here that sends anything anywhere. */
  startThread(request: api.ThreadStartRequest): Promise<api.ThreadStartResponse>;
  /**
   * Put the started Thread where the Deck draws it.
   *
   * Registered, and never selected over something else: a Thread that started itself
   * has to be findable, and moving what somebody is reading because a build failed in
   * another tab would be the interface deciding what they should be looking at. The
   * store's own rule fills an *empty* selection, which is a workspace with nothing to
   * displace.
   */
  registerThread(started: api.ThreadStartResponse, title: string): void;
  /** Where every sentence this produces goes. `pushNotice` in the product. */
  say(text: string): void;
  /** The cooldown's clock, in milliseconds. `Date.now` in the product. */
  now(): number;
}

/** What one trigger's Thread action is in the middle of, and whether the rail knows. */
interface ThreadState {
  /**
   * The Blocks this trigger is waiting on, by id.
   *
   * Per Block rather than per trigger, because two panes failing at once are two tasks
   * and not a repeat. Every entry is removed when its wait ends, and no wait outlives
   * {@link TRIGGER_BLOCK_WAIT_MS}, so this holds at most one id per open Block.
   */
  waiting: Set<string>;
  /** No further Thread from this trigger before this reading of {@link TriggerThreadPorts.now}. */
  quietUntil: number;
  /**
   * Refusals already said for this trigger, so each reason is said once.
   *
   * A set rather than the last one, because two of them can hold on the same match — a
   * trigger with one opted-in action and one without, matching a line of a build it is
   * already waiting on, has two things wrong with it — and alternating between them
   * would say both on every matched line. Cleared when a wait starts, which is what
   * makes the next refusal a new thing to say rather than a repeat.
   */
  said: Set<TriggerThreadRefusal>;
}

/**
 * What each trigger's Thread action is doing, by trigger id.
 *
 * Module state for the reason {@link runs} is: a match arrives at the rate output does,
 * and a `set` per matched line would re-render the workspace as fast as a build prints.
 */
const threadStarts = new Map<string, ThreadState>();

/**
 * Start the Thread a matched trigger asked for, if it asked, and if it may.
 *
 * Returns as soon as it is known whether anything will be waited for. Nothing has been
 * read and nothing has been sent by the time it returns — see {@link
 * TriggerThreadOutcome}. Synchronous on purpose: the caller is an event handler that
 * must not fall behind the pane it is reading.
 */
export function startTriggerThreads(
  fired: api.TriggerFired,
  ports: TriggerThreadPorts,
): TriggerThreadOutcome {
  // The overwhelming majority of matches. A trigger that only notifies costs one length
  // check per matched line here, and a matched line can be every line of a build log.
  //
  // A match the host withheld also arrives with this empty, and is deliberately not
  // reported a second time here: {@link runTriggerCommands} says one sentence covering
  // both actions, because they were held back by one answer about one directory and two
  // sentences would be that answer said twice.
  if (fired.startThread.length === 0) return { kind: "nothing_to_start" };

  const key = triggerKey(fired);
  const state = threadStarts.get(key) ?? {
    waiting: new Set<string>(),
    quietUntil: 0,
    said: new Set<TriggerThreadRefusal>(),
  };
  threadStarts.set(key, state);

  /** One sentence per reason, however many lines matched while it held. */
  const sayOnce = (reason: TriggerThreadRefusal, sentence: string): void => {
    if (state.said.has(reason)) return;
    state.said.add(reason);
    ports.say(sentence);
  };

  // Read as written, never defaulted. This is the only consent there is for output
  // leaving the machine on a trigger's say-so.
  const attaching = fired.startThread.filter((start) => start.attachOutput);
  if (attaching.length < fired.startThread.length) {
    sayOnce(
      "not_attached",
      `Trigger “${fired.triggerName}” asks to start a Thread and does not ask to ` +
        `attach the output it matched, so nothing was started and nothing left this ` +
        `machine. That action attaches the output of the command it matched in, and ` +
        `it does that only for a trigger that says so.`,
    );
  }
  if (attaching.length === 0) return { kind: "refused", reason: "not_attached" };

  const blockId = fired.blockId;
  if (blockId === null) {
    // Not the matched line instead: one line is what pointed at the failure, not the
    // failure. Sending it under the same label would be a smaller claim in the same
    // words, and the Thread's context list would name a Block that does not exist.
    sayOnce(
      "no_block",
      `Trigger “${fired.triggerName}” asks to start a Thread with the matched ` +
        `command's output attached, and the pane it matched in reported no command ` +
        `boundary: a pane inside \`ssh\`, or one whose shell has no Tervin ` +
        `integration. There is no stored output to attach, so no Thread was started.`,
    );
    return { kind: "refused", reason: "no_block" };
  }

  if (state.waiting.has(blockId)) {
    // Every line of a failing build matches, and every one of them arrives here. One
    // Thread per command is the claim; one per line would be a hundred agents on one
    // failure, each with the same log attached. Keyed on the Block, so a second pane
    // failing at the same time is a second task rather than a repeat of this one.
    sayOnce(
      "already_waiting",
      `Trigger “${fired.triggerName}” matched again while it was already waiting for ` +
        `the command it matched in to finish. One Thread is started for that command, ` +
        `not one for each line that matched.`,
    );
    return { kind: "refused", reason: "already_waiting" };
  }

  if (ports.now() < state.quietUntil) {
    sayOnce(
      "cooling",
      `Trigger “${fired.triggerName}” started a Thread less than ` +
        `${Math.round(TRIGGER_THREAD_COOLDOWN_MS / 1000)} seconds ago, so it did not ` +
        `start another for this command. This is what stops a loop of failing commands ` +
        `becoming an agent for each one.`,
    );
    return { kind: "refused", reason: "cooling" };
  }

  state.waiting.add(blockId);
  state.said.clear();

  // From the moment a launch is asked for as well: a launch takes seconds, and a match in
  // another pane meanwhile started a second Thread (#535).
  const launching = () => {
    state.quietUntil = ports.now() + TRIGGER_THREAD_COOLDOWN_MS;
  };
  const done = waitAndStart(fired, blockId, attaching, ports, launching).finally(() => {
    // Released whichever way it went. A guard that stays set is a trigger that appears
    // to have been switched off, with nothing on screen saying so.
    state.waiting.delete(blockId);
    // Counted from the end rather than the start, because the wait is as long as the
    // command was and a cooldown measured from the match would already have expired.
    // Set even when nothing was started: whatever went wrong will go wrong again on the
    // next line of the same build, and hammering it is not a diagnosis.
    state.quietUntil = ports.now() + TRIGGER_THREAD_COOLDOWN_MS;
  });

  return { kind: "waiting", blockId, done };
}

/**
 * Wait for the Block, read it, and start one Thread per opted-in action.
 *
 * Every failure here says one sentence and returns; none of them throws, because the
 * caller is an event handler and a rejected promise nobody awaits is a trigger that
 * went quiet.
 */
async function waitAndStart(
  fired: api.TriggerFired,
  blockId: string,
  actions: api.TriggerThreadStart[],
  ports: TriggerThreadPorts,
  launching: () => void,
): Promise<TriggerThreadResult[]> {
  const waited = await awaitBlock(blockId, ports, TRIGGER_BLOCK_WAIT_MS);
  if (waited.kind !== "finished") {
    // What Tervin observed, rather than a claim about the command: a subscription that
    // landed a moment late would look exactly like a timeout, and saying "it never
    // finished" would be stating something this module cannot know.
    const reason =
      waited.kind === "timeout"
        ? `Trigger “${fired.triggerName}” waited ` +
          `${Math.round(TRIGGER_BLOCK_WAIT_MS / 60000)} minutes and did not see the ` +
          `command it matched in finish, so no Thread was started and nothing was sent.`
        : `Trigger “${fired.triggerName}” could not watch for the command it matched ` +
          `in to finish, so no Thread was started: ${describeError(waited.error)}`;
    ports.say(reason);
    return [{ kind: "gave_up", reason }];
  }
  const block = waited.block;

  let output: string;
  try {
    output = await ports.blockOutput(blockId);
  } catch (e) {
    const reason =
      `Trigger “${fired.triggerName}” could not read the output of ` +
      `\`${block.command}\`, so no Thread was started: ${describeError(e)}`;
    ports.say(reason);
    return [{ kind: "gave_up", reason }];
  }

  const attachment = capOutput(output);
  launching();
  const results: TriggerThreadResult[] = [];
  for (const action of actions) {
    results.push(await startOne(fired, action, block, attachment, ports));
  }
  return results;
}

/** A Block's output, cut to what may be attached, and what that cost. */
interface CappedOutput {
  text: string;
  /** Characters dropped off the front. Zero means the whole of it is attached. */
  removed: number;
  /** The length before cutting, which is the number the prompt has to state. */
  total: number;
}

/**
 * Cut a Block's output to {@link MAX_ATTACHED_OUTPUT_CHARS}, keeping the end.
 *
 * The end rather than the beginning, because a command's output finishes with what it
 * concluded: the failure summary, the count of what failed, the last error. A trigger
 * that matched early in a log longer than the cap will not find its own line in what is
 * kept, which is why the prompt states the cut rather than leaving it to be noticed.
 */
function capOutput(output: string): CappedOutput {
  const total = output.length;
  if (total <= MAX_ATTACHED_OUTPUT_CHARS) return { text: output, removed: 0, total };

  let start = total - MAX_ATTACHED_OUTPUT_CHARS;
  // Never begin on the low half of a surrogate pair. An emoji in a test name or a CJK
  // extension character in a path is two code units, and a cut between them leaves a
  // lone surrogate: not valid UTF-8, so it crosses the IPC boundary as a replacement
  // character at best and refuses to encode at worst. One character less is the whole
  // cost of not doing that.
  const first = output.charCodeAt(start);
  if (first >= 0xdc00 && first <= 0xdfff) start += 1;

  return { text: output.slice(start), removed: start, total };
}

/** Start one Thread, and say what happened either way. */
async function startOne(
  fired: api.TriggerFired,
  action: api.TriggerThreadStart,
  block: api.BlockSummary,
  attachment: CappedOutput,
  ports: TriggerThreadPorts,
): Promise<TriggerThreadResult> {
  // The trigger author's own words, and nothing Tervin wrote — except a statement about
  // the attachment when there is one to make. An agent reading a truncated log cannot
  // tell that it is truncated, and would answer confidently about a build it had seen
  // the end of. That sentence is a fact about what is attached, never an instruction.
  const prompt =
    attachment.removed === 0
      ? action.prompt
      : `${action.prompt}\n\nTervin cut the attached output: it is the last ` +
        `${attachment.text.length} characters of ${attachment.total}, and the first ` +
        `${attachment.removed} are not included.`;

  const title = threadTitle(fired.triggerName, action.prompt);

  try {
    const started = await ports.startThread({
      // The default profile: a trigger names no agent, and inventing one here would be
      // Tervin choosing which provider a failure is sent to.
      profile_id: null,
      prompt,
      // The Block's own directory, which is where the command that failed ran. The
      // pane's would be today's answer to yesterday's question — a `cd` between the
      // command and this call would move the agent somewhere the failure never was.
      cwd: block.cwd,
      // The one attachment, and the only thing sent that the user did not type: the
      // command and its output, named by the Block they came from. `Attachment::Block`
      // renders in the Thread's context list as `block: <command>`, which is how the
      // interface says what was attached without being told twice.
      attachments: [
        {
          kind: "block",
          block_id: block.id,
          command: block.command,
          output: attachment.text,
        },
      ],
      task_title: title,
      // So the host refuses a Thread this match may no longer ask for (#470).
      trigger_match: fired.match,
      // Absent — a checkout of this Thread's own. An agent nobody asked for must not be
      // editing the files the person at the keyboard is looking at, and this is the one
      // Thread in the product that starts without anyone watching.
    });
    ports.registerThread(started, title);
    // Said whichever way it went. A Thread that started itself is the one Thread nobody
    // is expecting, so the rail is where it becomes something that happened rather than
    // something discovered later in the Deck.
    ports.say(
      `Trigger “${fired.triggerName}” started a Thread with the output of ` +
        `\`${block.command}\` attached.`,
    );
    // The host's own notices about attachments it could not place, forwarded rather than
    // dropped: nothing else on screen would say so for a Thread nobody was watching.
    for (const notice of started.attachment_notices) ports.say(notice);
    return { kind: "started", threadId: started.thread_id };
  } catch (e) {
    const reason =
      `Trigger “${fired.triggerName}” could not start a Thread for ` +
      `\`${block.command}\`: ${describeError(e)}`;
    ports.say(reason);
    return { kind: "gave_up", reason };
  }
}

/**
 * What the Deck and the handoff bundle call a Thread a trigger started.
 *
 * The trigger's name in front of the author's own prompt, because a Thread that appeared
 * without anyone starting it has to be identifiable as one at a glance — a row titled
 * with a prompt written into a trigger months ago is a task nobody can account for.
 * Composed from two things the user wrote and nothing else.
 */
function threadTitle(triggerName: string, prompt: string): string {
  const first = prompt.split("\n", 1)[0] ?? "";
  const room = MAX_THREAD_TITLE_CHARS - triggerName.length;
  return `Trigger “${triggerName}”: ${first.slice(0, Math.max(room, 0))}`.trimEnd();
}

// -------------------------------------------------- waiting for a Block to close

/**
 * The one thing both actions above need from outside: every Block that finishes.
 *
 * Not filtered by pane. A wait is for one Block by id, and the pane it was in may have
 * been closed by then — which closes the Block, and is exactly when the wait should end
 * rather than the moment it should be abandoned.
 */
export interface BlockWatchPorts {
  /** `api.on("block://finished", …)` in the product. */
  onBlockFinished(handler: (block: api.BlockSummary) => void): Promise<() => void>;
}

/**
 * How a wait for one Block ended.
 *
 * `timeout` is what Tervin saw and not what the command did — the Block may have closed
 * while nothing was listening — so the three are kept apart rather than collapsed into
 * "no Block", which would have to be described in words that are true of only one.
 */
type BlockWait =
  | { kind: "finished"; block: api.BlockSummary }
  | { kind: "timeout" }
  /** The subscription itself failed, so nothing was ever being waited for. */
  | { kind: "unwatchable"; error: unknown };

/** Who is waiting for which Block. Empty except while a trigger is waiting. */
const blockWaiters = new Map<string, Set<(waited: BlockWait) => void>>();

/**
 * The one subscription, or null before anything has asked for it.
 *
 * Never rejects: a failure is kept in {@link watchFailed} and handed to every waiter
 * instead, because this promise is held by the caller that started the watch and a
 * rejection nobody is awaiting is an unhandled one.
 */
let watch: Promise<() => void> | null = null;

/** Why the subscription could not be made, once it could not. */
let watchFailed: unknown = null;

/**
 * Start listening for finished Blocks, once, for the whole session.
 *
 * **Called at startup, and that is the whole point of it existing.** It used to be one
 * `listen` per match, made at the moment the wait began — and `api.on` is an `invoke`, so
 * the listener is not registered on the Rust side until a full round trip completes,
 * while `handle_block_events` emits `trigger://fired` and then the Block's own
 * `block://finished` a thread spawn and one SQLite write later. Any command that ended
 * soon after the line that matched it — `python3 -m unittest`, whose last line is the
 * failure — closed its Block into a listener that did not exist yet, and the trigger then
 * waited ten minutes for an event that had already gone past.
 *
 * Registered here before any command has been typed, so a waiter added while an event is
 * being handled is added to a live subscription with no round trip in between.
 */
export function watchFinishedBlocks(ports: BlockWatchPorts): Promise<() => void> {
  if (watch) return watch;
  watch = ports
    .onBlockFinished((block) => {
      // A copy, because settling a wait removes it from this set.
      for (const settle of [...(blockWaiters.get(block.id) ?? [])]) {
        settle({ kind: "finished", block });
      }
    })
    .catch((error: unknown) => {
      watchFailed = error;
      // Everyone already waiting is told, rather than left to time out: a wait that
      // reports "the command did not finish" when what happened is that Tervin never
      // watched for it is the one sentence this module must not say.
      for (const waiting of [...blockWaiters.values()]) {
        for (const settle of [...waiting]) settle({ kind: "unwatchable", error });
      }
      return () => {};
    });
  return watch;
}

/** Drop the subscription and every wait on it. For tests; see {@link forgetTriggerRuns}. */
function forgetBlockWatch(): void {
  blockWaiters.clear();
  watch = null;
  watchFailed = null;
}

/**
 * Wait for one Block to close, or give up after `within`.
 *
 * Never rejects; see {@link BlockWait}. The waiter is registered synchronously, before
 * anything is awaited, so a Block that finishes in the same turn as the match that
 * started this wait is still seen.
 */
function awaitBlock(
  blockId: string,
  ports: BlockWatchPorts,
  within: number,
): Promise<BlockWait> {
  return new Promise((resolve) => {
    let settled = false;

    const finish = (waited: BlockWait) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const waiting = blockWaiters.get(blockId);
      waiting?.delete(finish);
      if (waiting?.size === 0) blockWaiters.delete(blockId);
      resolve(waited);
    };

    const timer = setTimeout(() => finish({ kind: "timeout" }), within);

    const waiting = blockWaiters.get(blockId) ?? new Set<(waited: BlockWait) => void>();
    waiting.add(finish);
    blockWaiters.set(blockId, waiting);

    if (watchFailed !== null) {
      finish({ kind: "unwatchable", error: watchFailed });
      return;
    }
    // Ordinarily already running from startup. Started here too, so a caller that never
    // wired it up waits on a real subscription rather than on nothing at all.
    void watchFinishedBlocks(ports);
  });
}

// ------------------------------------------------------------------ saying so

/**
 * How long matches from one trigger are gathered onto one line of the rail.
 *
 * The first match of a burst is reported the moment it arrives; this is the gap before
 * that line is rewritten with what has matched since. Not a debounce — nothing is
 * delayed by it — and not a rate limit on matching, which `block-engine` caps at a
 * thousand a second per pane.
 *
 * Half a second, which is two rewrites a second per matching trigger. Below about a
 * quarter of a second a changing number is unreadable and the re-render is charged to
 * the same main thread that draws the terminal; above about a second the rail lags
 * visibly behind a build that is scrolling past. Half of `ELAPSED_TICK_MS`, which is the
 * cadence the workspace already redraws a running Block's own counter at.
 */
export const TRIGGER_NOTICE_WINDOW_MS = 500;

/**
 * Longest matched line shown in a trigger's notice, in characters.
 *
 * A matched line is whatever the pane printed, and the scanner reads up to 8 KiB of one
 * — a minified bundle or a line of JSON is a normal thing to match. The rail is one line
 * per notice, so the whole of it could never be drawn anyway; 120 characters is around a
 * terminal's width, which is what makes the line recognisable as the one the user saw.
 * The full text is on the event for whatever comes to want it.
 */
const MATCH_PREVIEW_CHARS = 120;

/** Where a trigger's one line of the rail goes. */
export interface TriggerNoticePorts {
  /**
   * Put `next` on the rail, in the place `previous` currently occupies.
   *
   * One store write per trigger per window rather than one per match, and in place
   * rather than appended so a build that is matching does not walk its own row down the
   * rail. `previous` is null for a trigger's first line.
   */
  show(previous: string | null, next: string, blockId: string | null): void;
  /** The window's clock, in milliseconds. `Date.now` in the product. */
  now(): number;
}

/** What one trigger has matched, and what the rail currently says about it. */
interface NoticeState {
  /** The trigger's name as of its last match, so a rename does not split the row. */
  name: string;
  /** Matches since this trigger's line first appeared. */
  count: number;
  /** The most recent matched line, which is what the line shows. */
  text: string;
  /** The Block that line was printed in, where one was open: what Make a Task acts on. */
  blockId: string | null;
  /** The sentence currently on the rail for this trigger, or null before the first. */
  shown: string | null;
  /** When the rail was last written for this trigger. */
  saidAt: number;
  /** A rewrite is already due, so a match arriving now costs a counter and nothing. */
  timer: ReturnType<typeof setTimeout> | null;
}

/**
 * What each trigger has matched, by trigger id.
 *
 * Module state for {@link runs}' reason, and this is the one it matters most for: a
 * match arrives at the rate output does, and every one of these used to be a `set` on
 * the store and a DOM row.
 */
const noticeStates = new Map<string, NoticeState>();

/** Drop every trigger's tally. For tests; see {@link forgetTriggerRuns}. */
function forgetTriggerNotices(): void {
  for (const state of noticeStates.values()) {
    if (state.timer !== null) clearTimeout(state.timer);
  }
  noticeStates.clear();
}

/**
 * Say in the rail that a trigger matched, for a trigger that asked to.
 *
 * Returns whether anything will be said, which is what `notify` decides — not whether it
 * was said in this call, because a match arriving inside the window lands on a line that
 * is rewritten a moment later.
 */
export function reportTriggerMatch(
  fired: api.TriggerFired,
  ports: TriggerNoticePorts,
): boolean {
  // The cheapest possible answer for a trigger that did not ask, which after this change
  // is most of them: one boolean read per matched line and no state at all.
  if (!fired.notify) return false;

  const state = noticeStates.get(fired.triggerId) ?? {
    name: fired.triggerName,
    count: 0,
    text: fired.text,
    blockId: fired.blockId,
    shown: null,
    saidAt: 0,
    timer: null,
  };
  noticeStates.set(fired.triggerId, state);

  state.name = fired.triggerName;
  state.count += 1;
  state.text = fired.text;
  state.blockId = fired.blockId;

  if (state.timer !== null) return true;

  const since = ports.now() - state.saidAt;
  if (since >= TRIGGER_NOTICE_WINDOW_MS) {
    // The single match, which is the ordinary case: said in the turn it arrived, with
    // nothing between the line appearing in the pane and the line appearing in the rail.
    writeNotice(state, ports);
    return true;
  }
  state.timer = setTimeout(() => {
    state.timer = null;
    writeNotice(state, ports);
  }, TRIGGER_NOTICE_WINDOW_MS - since);
  return true;
}

/** Rewrite this trigger's one line of the rail. */
function writeNotice(state: NoticeState, ports: TriggerNoticePorts): void {
  const next = noticeSentence(state);
  ports.show(state.shown, next, state.blockId);
  state.shown = next;
  state.saidAt = ports.now();
}

/**
 * What a trigger's line of the rail says.
 *
 * The one-match wording is word for word what `capture_note` writes into the Block's
 * annotation for the same match, and deliberately: for a single match the two are one
 * event, and a note worded differently from the notice that went past on screen is a
 * second account of it for whoever finds it later. `api.capturedMatch` parses that
 * wording. Change one and change the other.
 *
 * A tally reads differently because it is a different claim — the note is about one line
 * of one Block, and this is about a trigger that is still matching.
 */
function noticeSentence(state: NoticeState): string {
  const line = matchPreview(state.text);
  return state.count === 1
    ? `Trigger “${state.name}” matched: ${line}`
    : `Trigger “${state.name}” has matched ${state.count} lines. The most recent: ${line}`;
}

/** The matched line, as one line of a notice. */
function matchPreview(text: string): string {
  // Control characters replaced rather than dropped, for the reason `clipboardPreview`
  // does it: a line that is mostly escape sequences must still look like something.
  const flat = text.replace(/\p{Cc}/gu, " ").trim();
  return flat.length > MATCH_PREVIEW_CHARS
    ? `${flat.slice(0, MATCH_PREVIEW_CHARS)}…`
    : flat;
}

// ------------------------------------------------- a trigger, read as a sentence

/**
 * What each action is called wherever it is chosen, listed or read out.
 *
 * The names the editor's own tick boxes carry, so the summary on a closed row and the
 * control that set it use one vocabulary. Not the same thing as what an action *does* —
 * see {@link describeTriggerAction}, which is where two of the five are marked.
 */
export const TRIGGER_ACTION_LABEL: Record<api.TriggerAction["action"], string> = {
  highlight: "mark the matched line",
  notify: "say so in the notice rail",
  capture: "note the match on the Block",
  run: "run a command",
  start_thread: "start a Thread",
};

/**
 * One action, named as asked for and marked where it is not carried out.
 *
 * Two of the five can be asked for and not performed, and both say so.
 *
 * `highlight` is performed nowhere in this build — the mark a match leaves is the
 * hairline `BlocksPanel` draws over the note `capture` writes — so a row reading "mark
 * the matched line" beside it would make, quietly and on every row, exactly the claim
 * the editor refuses to make with a tick box.
 *
 * A `start_thread` without `attach_output` is the same claim one action along:
 * {@link startTriggerThreads} refuses that action outright rather than starting a
 * smaller version of it, so "start a Thread" beside one would name something that never
 * happens. With the opt-in the clause is drawn too — the attachment is the whole of what
 * that action is for, and a phrase that left it off would read as the ordinary case.
 */
export function describeTriggerAction(action: api.TriggerAction): string {
  if (action.action === "highlight") {
    return `${TRIGGER_ACTION_LABEL.highlight} (not performed)`;
  }
  if (action.action === "start_thread") {
    return action.attach_output
      ? `${TRIGGER_ACTION_LABEL.start_thread} with the output attached`
      : `${TRIGGER_ACTION_LABEL.start_thread} (not started: no output attached)`;
  }
  return TRIGGER_ACTION_LABEL[action.action];
}

/** What a trigger asks for, in one phrase, for a row that has one line. */
export function describeTriggerActions(trigger: api.Trigger): string {
  if (trigger.actions.length === 0) return "nothing: this trigger matches in silence";
  return trigger.actions.map(describeTriggerAction).join(" · ");
}

/**
 * A trigger as one sentence: what fires it, and what that does.
 *
 * The three-part sentence spec 21.5 sketches — *when the build fails · on every push to
 * main · at 09:00* — is two parts here, and deliberately. There is no push trigger and
 * no schedule in this build: a {@link api.Trigger} is a regular expression over one line
 * of a pane's output, and nothing else starts one. Writing the other two clauses as
 * "—" or leaving room for them would be the interface implying a condition Tervin
 * cannot evaluate, which is the same failure as a capability upgraded by configuration.
 *
 * The slashes are this sentence's delimiters and not part of the pattern; what is
 * between them is the pattern exactly as stored, because that is the string the engine
 * compiles and the one a reader has to be able to compare against what Settings shows.
 */
export function triggerSentence(trigger: api.Trigger): string {
  return `when output matches /${trigger.pattern}/ · ${describeTriggerActions(trigger)}`;
}

/**
 * How the host names a trigger asking to run something, in an audit row and on a
 * permission request.
 *
 * Mirrors `ActionContext::trigger` in `crates/rules-engine/src/policy.rs`, which owns
 * the actor vocabulary — the renderer passes a *name* to `rules_evaluate` and never an
 * actor string, so that this boundary cannot be used to attribute a command to an agent
 * or to a person. What this is for is reading the attribution back: a pending request
 * whose actor is this is one a trigger asked for, and that is the whole of how a row
 * knows it is `waiting`. `triggers.sentence.test.ts` reads the Rust and fails if the two
 * part company, the way `api.PATTERN_UNDER_TEST` is kept honest.
 *
 * The empty case is the host's too, and it is reachable: the name crosses an IPC
 * boundary, and `trigger “”` in an audit row would name nothing at all.
 */
export function triggerActor(name: string): string {
  const trimmed = name.trim();
  return trimmed === "" ? "an unnamed trigger" : `trigger “${trimmed}”`;
}

/** Everything outside a trigger that decides what its row says about it. */
export interface TriggerContext {
  /** The host's sentence about this trigger being stored and not running, or null. */
  problem: string | null;
  /** What stands for the project's `.tervin/`, which gates a committed trigger's actions. */
  consent: api.TriggerConsent;
  /** Permission requests nobody has answered, as `rules_pending` reports them. */
  pending: api.ApprovalRequest[];
}

/** What one trigger is doing, as a word and the sentence behind it. */
export interface TriggerStanding {
  /**
   * The state word the row draws.
   *
   * Four, and each of them is a fact somebody else established: `waiting` is a request
   * in the engine's pending set, `not running` is the host's own problem list, `off` is
   * the stored flag, and `in force` is what is left. Nothing here is a state this
   * module keeps.
   */
  word: "waiting" | "off" | "not running" | "in force";
  /** What the word is about, or null where the word says the whole of it. */
  note: string | null;
}

/**
 * What a trigger's row says it is doing.
 *
 * `waiting` first, because it is the only one of the four that is about something in
 * flight — and it is spec 21.5's own requirement: *a trigger that would run something
 * the current mode cannot approve unattended is shown as waiting and stays waiting. It
 * does not escalate itself.* Both halves fall out of the pending set rather than out of
 * a state machine: the request is there because Tervin Rules put it there, it leaves
 * when a person answers it, and nothing on this path can answer it.
 *
 * Derived on every read for `stepStateWord`'s reason — an approval answered at the well
 * changes the engine's pending set, and this word moves in the same store update rather
 * than from a copy something would have to be told to refresh.
 */
export function triggerStanding(
  trigger: api.Trigger,
  { problem, consent, pending }: TriggerContext,
): TriggerStanding {
  const actor = triggerActor(trigger.name);
  if (pending.some((request) => request.actor === actor)) {
    return {
      word: "waiting",
      note:
        `A command this trigger asked to run is waiting for a decision. Nothing is ` +
        `submitted until it is answered, and answering it is not something a trigger ` +
        `can do for itself.`,
    };
  }
  if (!trigger.enabled) {
    return {
      word: "off",
      // Two different acts under one flag, and the row has to say which: a global
      // trigger is off because the user switched it off in Settings, and a committed
      // one is off because the file says so — and Tervin does not write `.tervin/`,
      // so nothing on this machine can switch that one back on.
      note:
        trigger.source === "project"
          ? "The committed file switched this trigger off."
          : null,
    };
  }
  if (problem !== null) return { word: "not running", note: problem };
  return { word: "in force", note: projectHold(trigger, consent) };
}

/**
 * Which of a committed trigger's actions the answer about `.tervin/` is holding, or null
 * when it is holding none.
 *
 * Null for a trigger that only reports, under every answer: nothing was held back from
 * one of those, and saying otherwise would be Tervin claiming to have stopped something
 * it never had. Null for the user's own triggers too — `.tervin/` gates the project's
 * set and nothing else.
 */
export function projectHold(
  trigger: api.Trigger,
  consent: api.TriggerConsent,
): string | null {
  if (trigger.source !== "project") return null;
  if (consent.state === "given") return null;
  const runs = trigger.actions.filter((a) => a.action === "run").length;
  const threads = trigger.actions.filter((a) => a.action === "start_thread").length;
  if (runs + threads === 0) return null;

  const held: string[] = [];
  if (runs > 0) held.push(`${runs} command${runs === 1 ? "" : "s"} it runs`);
  if (threads > 0) held.push(`${threads} Thread${threads === 1 ? "" : "s"} it starts`);
  if (consent.state === "other_files") {
    return (
      `Withheld: ${held.join(" and ")}. This project's .tervin/ is approved, and this ` +
      `trigger was read from other files than the approved ones, which Tervin loads by ` +
      `itself within a few seconds. The pattern is matching now, which runs nothing.`
    );
  }
  const again = consent.state === "stale" ? " again" : "";
  return (
    `Off until this project's .tervin/ is approved${again}: ${held.join(" and ")}. ` +
    `The pattern is matching now, which runs nothing.`
  );
}

// --------------------------------------------------- when a trigger last matched

/**
 * How often one trigger's last match is written to the store, in milliseconds.
 *
 * A match arrives at the rate output does — `block-engine` caps *reporting* at a
 * thousand a second per pane — and a store write is a re-render of the workspace, which
 * is the whole reason {@link runs} and {@link noticeStates} are module state rather than
 * store state. So the same shape is used here: the clock is read per match, and the
 * store is written at most this often per trigger.
 *
 * One second, because that is the resolution the time is drawn at. A recorded match can
 * therefore be up to a second older than the newest one, which is below what the row can
 * show — so this loses nothing a reader could see, rather than being an approximation
 * they would have to be told about.
 */
export const TRIGGER_FIRE_RECORD_MS = 1000;

/** Where the record of a match goes. */
export interface TriggerFirePorts {
  /** `noteTriggerFired` in the product. Called at most once per second per trigger. */
  record(triggerId: string, at: number): void;
  /** The clock, in milliseconds. `Date.now` in the product. */
  now(): number;
}

/**
 * When each trigger was last written to the store, by trigger id.
 *
 * Module state for {@link runs}' reason. Bounded by the number of triggers a user can
 * store, which `MAX_STORED_TRIGGERS` caps at 200.
 */
const lastRecorded = new Map<string, number>();

/**
 * Record that a trigger matched, for the surface that draws when it last did.
 *
 * Returns whether the store was written, which is what the rate above decides — not
 * whether the match counted, because every match counts and this is a clock rather than
 * a tally. Nothing here reads the matched line: what is recorded is a trigger id and a
 * time, so a surface drawing this cannot put a line of somebody's output on screen.
 */
export function recordTriggerFire(fired: api.TriggerFired, ports: TriggerFirePorts): boolean {
  const at = ports.now();
  const written = lastRecorded.get(fired.triggerId);
  if (written !== undefined && at - written < TRIGGER_FIRE_RECORD_MS) return false;
  lastRecorded.set(fired.triggerId, at);
  ports.record(fired.triggerId, at);
  return true;
}

/**
 * This window's edits, from the list it read (`before`) to the one on screen (`draft`), laid
 * over the list another window stored since (`theirs`) (#494).
 *
 * By id, so a list naming one twice cannot come of it: a trigger removed here goes, one changed
 * here takes the fields changed here over theirs (back in whole, if the other deleted it), one
 * added here is appended, and every other is theirs, in their order. By field, so renaming a
 * trigger here does not switch back on one the other window switched off.
 */
export function layOver(
  before: api.Trigger[],
  draft: api.Trigger[],
  theirs: api.Trigger[],
): api.Trigger[] {
  const was = new Map(before.map((t) => [t.id, JSON.stringify(t)]));
  const kept = new Set(draft.map((t) => t.id));
  const mine = new Map(
    draft.filter((t) => was.get(t.id) !== JSON.stringify(t)).map((t) => [t.id, t]),
  );
  const read = new Map(before.map((t) => [t.id, t]));
  const changed = (t: api.Trigger): api.Trigger => {
    const edit = mine.get(t.id);
    const old = read.get(t.id);
    if (!edit || !old) return edit ?? t;
    const fields = (Object.keys(edit) as (keyof api.Trigger)[]).filter(
      (k) => JSON.stringify(edit[k]) !== JSON.stringify(old[k]),
    );
    return { ...t, ...Object.fromEntries(fields.map((k) => [k, edit[k]])) };
  };
  const out = theirs.filter((t) => kept.has(t.id) || !was.has(t.id)).map(changed);
  const placed = new Set(out.map((t) => t.id));
  return [...out, ...[...mine.values()].filter((t) => !placed.has(t.id))];
}
