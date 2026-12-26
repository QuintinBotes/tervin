/**
 * Running the command a matched trigger asked for.
 *
 * The real store, the real `livePorts` wiring, the real step runner and the real
 * dispatcher. What stands in for the outside world is the Tauri boundary, stubbed the
 * way `steprunner.test.ts` stubs it: `rules_evaluate`, `rules_resolve`, `rules_pending`
 * and `pty_write`. A permission request is answered by calling the store's own
 * `resolveApproval` — the same function the approval sheet's buttons call, with the same
 * payload — so what is exercised is the whole path from a trigger firing to bytes
 * reaching a pane, or not reaching it.
 *
 * ## What this file can and cannot claim
 *
 * It can claim that nothing is submitted before Rules answer, that a denial writes
 * nothing and leaves no question behind, and that a trigger cannot fire again on the
 * output of its own run.
 *
 * It cannot claim that `rm -rf /` is dangerous. That is the classifier's, in
 * `crates/rules-engine`, against the real command strings — so the verdicts here are
 * set by the test rather than computed, and the interesting one is deliberately
 * `require_approval` rather than `deny`, because that is the answer the real engine
 * gives a critical command and it is the one with a person in it.
 *
 * Nor can it claim that the request the host builds is attributed to the trigger: the
 * actor is composed in Rust, from the name this side passes. What is asserted here is
 * that the name is passed at all; `crates/rules-engine`'s
 * `a_trigger_is_named_as_the_actor_and_its_request_is_still_interceptable` and
 * `crates/tervin-app`'s `trigger_audit` tests are the other half.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { useWorkspace } from "./store";
import { livePorts, type PaneReadiness, type StepRunHandle } from "./steprunner";
import {
  forgetTriggerRuns,
  runTriggerCommands,
  TRIGGER_BLOCK_WAIT_MS,
  TRIGGER_RUN_COOLDOWN_MS,
  watchFinishedBlocks,
  type TriggerRunPorts,
} from "./triggers";

const PANE = "pane_triggered";
const BACKEND_PANE = "backend_triggered";

/**
 * The Block the match happened in — the pane's foreground process at the moment the
 * trigger fired, and the thing the trigger's own command has to wait for.
 */
const MATCHED_BLOCK = "block_1";

/** What that Block's command was, so the pane's prompt is somebody else's until it ends. */
const MATCHED_COMMAND = "cargo build";

/** What the fixture pane can currently say about itself. Tests move it. */
let readiness: PaneReadiness;
/** Set to make the pane fail to answer at all, which is the case nothing plans for. */
let observeThrows: Error | null;
/** Every text a run put on the pane's prompt, decoded back from the bytes. */
let writes: string[];
/** What Tervin Rules answers, by command. Anything absent is allowed. */
let verdicts: Map<string, api.Decision>;
/** Every `rules_evaluate` call, so the actor the UI names is checkable. */
let asked: { command: string; cwd: string | null; trigger: string | null }[];
/** The rules engine's pending set, as `rules_pending` would serve it. */
let pending: api.ApprovalRequest[];
/** Backend event subscriptions, so a Block can be delivered the way the host does. */
let subscriptions: { event: string; handler: (payload: unknown) => void }[];
/** The cooldown's clock, which the tests move rather than waiting on. */
let clock: number;

const ports = (): TriggerRunPorts => ({
  onBlockFinished: (handler) => api.on<api.BlockSummary>("block://finished", handler),
  paneFor: (backendPaneId) =>
    backendPaneId === BACKEND_PANE ? { paneId: PANE, cwd: "/proj" } : null,
  // Copied from `App.tsx` rather than reduced to a boolean, so the shape of the store
  // this reads is the shape the product reads.
  busy: (paneId) => {
    const run = useWorkspace.getState().stepRun;
    return run !== null && run.paneId === paneId && run.phase !== "finished";
  },
  steps: () =>
    livePorts({
      observe: () => {
        if (observeThrows) throw observeThrows;
        return readiness;
      },
      // `writeToPane` in the product, which is this call with the pane's session id
      // looked up in a mounted terminal's registry. The boundary is the same one, which
      // is what makes "nothing was written" assertable here.
      submit: (_paneId, text, origin, match) =>
        api.ptyWrite(BACKEND_PANE, new TextEncoder().encode(text), origin, match),
      backendId: () => BACKEND_PANE,
    }),
  say: (text) => useWorkspace.getState().pushNotice(text),
  now: () => clock,
});

beforeEach(() => {
  // Every wait in the runner is on a timer or an event, so the clock is the test's.
  vi.useFakeTimers();

  readiness = { kind: "observed" };
  observeThrows = null;
  writes = [];
  verdicts = new Map();
  asked = [];
  pending = [];
  subscriptions = [];
  clock = 1_000_000;
  // What each trigger has done recently outlives any component — that is what stops a
  // trigger firing on its own output — so it has to be cleared between tests.
  forgetTriggerRuns();

  vi.spyOn(api, "ptyWrite").mockImplementation(async (_paneId, data) => {
    writes.push(new TextDecoder().decode(data));
  });

  vi.spyOn(api, "rulesEvaluate").mockImplementation(async (command, cwd, trigger = null) => {
    asked.push({ command, cwd, trigger });
    const decision = verdicts.get(command) ?? {
      decision: "allow" as const,
      reason: "No rule matched.",
    };
    // The engine inserts into its pending set as it decides, not when a sheet draws the
    // question — `policy.rs` does it in `evaluate`.
    if (decision.decision === "require_approval") pending = [...pending, decision.request];
    return { decision, expansion: null, origin: 1 };
  });

  vi.spyOn(api, "rulesPending").mockImplementation(async () => [...pending]);

  vi.spyOn(api, "rulesResolve").mockImplementation(async (requestId, outcome) => {
    pending = pending.filter((request) => request.id !== requestId);
    if (outcome.outcome === "approve") return { result: "approved", command: null, origin: 1 };
    if (outcome.outcome === "edit_and_run") {
      return { result: "re_evaluate", command: String(outcome.command) };
    }
    return { result: "denied", command: null };
  });

  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const entry = { event, handler: handler as (payload: unknown) => void };
    // Registered late, on purpose: `listen` goes out over the same IPC bridge as
    // everything else, so a subscription is not live in the turn it was asked for.
    return new Promise<() => void>((resolve) => {
      setTimeout(() => {
        subscriptions.push(entry);
        resolve(() => {
          subscriptions = subscriptions.filter((s) => s !== entry);
        });
      }, 0);
    });
  });

  useWorkspace.setState({
    pendingApprovals: [],
    lastApprovalAnswer: null,
    stepRun: null,
    notices: [],
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Let everything already queued run. See `steprunner.test.ts` for why eight turns. */
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await vi.advanceTimersByTimeAsync(0);
}

/** A match, in the shape and on the event the host actually sends. */
function fired(over: Partial<api.TriggerFired> = {}): api.TriggerFired {
  return {
    paneId: BACKEND_PANE,
    blockId: MATCHED_BLOCK,
    triggerId: "t_rust_error",
    triggerName: "Rust error",
    line: 12,
    text: "error[E0308]: mismatched types",
    // False throughout this file: the rail's own behaviour is `triggers.notice.test.ts`,
    // and every sentence asserted here is one this module wrote about a command.
    notify: false,
    run: [],
    // Empty throughout this file: what a `start_thread` action does is
    // `triggers.thread.test.ts`, and nothing here should reach that path at all.
    startThread: [],
    // Nothing withheld: the trigger is the user's own. What a project trigger's
    // held-back match produces is asserted where the gate is.
    withheld: null,
    match: null,
    project: null,
    ...over,
  };
}

/** A request the rules engine would raise for this command. */
function askAbout(command: string, id: string): api.Decision {
  const request: api.ApprovalRequest = {
    id,
    action: command,
    kind: "command",
    cwd: "/proj",
    host: "local",
    thread_id: null,
    // What the host composes from the name this side passes. Written out rather than
    // read from a constant so a change to the wording fails a test that says why.
    actor: "trigger “Rust error”",
    risk: {
      level: "critical",
      categories: ["destructive"],
      reasons: ["Removes files recursively from the filesystem root."],
      side_effects: ["Deletes files."],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Removes files recursively from the filesystem root.",
    // True, and that is the point of this route: a denial means the bytes are never
    // written. `command_inspect` is the one that has to say false.
    interceptable: true,
    created_at: "2026-08-12T09:30:00.000Z",
    available_scopes: [{ scope: "once" }, { scope: "workspace" }],
  };
  return { decision: "require_approval", request };
}

/** A Block finishing, in the shape and on the event the host actually sends. */
function finishBlock(command: string, over: Partial<api.BlockSummary> = {}): void {
  const block: api.BlockSummary = {
    id: `block_${command}`,
    pane_id: BACKEND_PANE,
    thread_id: null,
    command,
    cwd: "/proj",
    host: "local",
    project: "proj",
    // Now, after the step was written: a Block that started before it is not the step (#534).
    started_at: new Date().toISOString(),
    duration_ms: 40,
    exit_code: 0,
    status: "succeeded",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 0,
    output_truncated: false,
    git_branch: null,
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "",
    ...over,
  };
  for (const sub of [...subscriptions]) {
    if (sub.event === "block://finished") sub.handler(block);
  }
}

/** Answer a question the way the approval sheet's buttons answer it. */
async function answer(requestId: string, outcome: Record<string, unknown>): Promise<void> {
  await useWorkspace.getState().resolveApproval(requestId, outcome);
  await settle();
}

/**
 * A `paneFor` that answers once and then stops.
 *
 * A pane closed while the command that matched was still running: open when the match
 * was handled, gone by the time there was a prompt to submit at.
 */
function closingPane(): TriggerRunPorts["paneFor"] {
  let asked = 0;
  return (backendPaneId) =>
    backendPaneId === BACKEND_PANE && asked++ === 0 ? { paneId: PANE, cwd: "/proj" } : null;
}

/** The command the match happened in reaching its prompt. */
function finishMatchedBlock(): void {
  finishBlock(MATCHED_COMMAND, { id: MATCHED_BLOCK });
}

/**
 * Fire a trigger and let the command it matched in reach its prompt.
 *
 * Two steps here because they are two steps in the product: a match lands in the middle
 * of a command by construction, and the command a trigger runs is typed at the prompt
 * that command ends at and nowhere else. Every test below that gets as far as the gate
 * goes through here, so a change that submitted earlier would have to delete this
 * function to keep passing.
 */
async function dispatch(over: Partial<api.TriggerFired> = {}): Promise<StepRunHandle> {
  const outcome = runTriggerCommands(fired(over), ports());
  if (outcome.kind !== "waiting") throw new Error(`expected a wait, got ${outcome.kind}`);
  await settle();
  finishMatchedBlock();
  await settle();
  const started = await outcome.done;
  if (!started) throw new Error("expected the command to be proposed once the pane was free");
  return started;
}

const notices = () => useWorkspace.getState().notices;

describe("a trigger whose command must wait for the pane's own prompt", () => {
  it("nothing_is_typed_while_the_command_that_matched_is_still_the_foreground_process", async () => {
    // The whole reason this route waits. A match arrives *during* a command — matching
    // build output is the point — so at this instant the pane's tty belongs to
    // `cargo build`, and a write would either be read as keystrokes by whatever is on
    // the other end of it or sit as type-ahead for the shell to run unattributed.
    const outcome = runTriggerCommands(fired({ run: ["cargo check"] }), ports());
    expect(outcome).toMatchObject({ kind: "waiting", blockId: MATCHED_BLOCK });
    await settle();

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
    // Not even proposed: the gate is asked at the point the command would be submitted,
    // so an approval sheet cannot be sitting on screen for a command with nowhere to go.
    expect(api.rulesEvaluate).not.toHaveBeenCalled();

    finishMatchedBlock();
    await settle();
    expect(writes).toEqual(["cargo check\r"]);
  });

  it("a_block_that_closes_in_the_same_turn_as_the_match_is_still_seen", async () => {
    // `finish_command` flushes the trigger scanner and *then* closes the Block, so a
    // pattern matching a command's last line — `^FAILED \(` against `python3 -m
    // unittest` — is a match whose Block ends a thread spawn and one SQLite write later.
    // Subscribing at the moment the wait began meant a full IPC round trip against that,
    // and the event went past before anything was listening: the trigger then waited ten
    // minutes and reported that the command had not finished, which never happened.
    // What `App.tsx` does at startup, and the fix: one subscription for the session,
    // live long before any command has been typed. Started and then let to settle,
    // because `api.on` is stubbed to resolve a turn late exactly as `listen` does.
    const watching = watchFinishedBlocks(ports());
    await settle();
    await watching;

    const outcome = runTriggerCommands(fired({ run: ["cargo check"] }), ports());
    if (outcome.kind !== "waiting") throw new Error(`expected a wait, got ${outcome.kind}`);
    // In the same turn, with no chance for a subscription to be made in between.
    finishMatchedBlock();
    await settle();

    expect(await outcome.done).not.toBeNull();
    expect(writes).toEqual(["cargo check\r"]);
  });

  it("a_match_with_no_command_boundary_is_refused_rather_than_typed_into_the_pane", async () => {
    // A pane inside `ssh`, or one whose shell has no Tervin integration. There is no
    // Block, so there is no prompt to wait for and nothing that says the pane is at one.
    // Refused by name: the alternative is writing a command line into a tty whose state
    // Tervin cannot observe, which is the guess this whole route exists to refuse.
    const outcome = runTriggerCommands(
      fired({ blockId: null, line: null, run: ["cargo check"] }),
      ports(),
    );

    expect(outcome).toEqual({ kind: "held", reason: "no_prompt" });
    await settle();
    expect(api.rulesEvaluate).not.toHaveBeenCalled();
    expect(api.ptyWrite).not.toHaveBeenCalled();
    const said = notices().join("\n");
    expect(said).toContain("no command boundary");
    expect(said).toContain("cargo check");
  });

  it("a_command_whose_block_never_closes_is_not_submitted_and_the_trigger_lets_go", async () => {
    // The dev server that printed one error line and stayed up. Nothing is stopped and
    // nothing is claimed about the command — only about what Tervin waited for.
    const outcome = runTriggerCommands(fired({ run: ["cargo check"] }), ports());
    if (outcome.kind !== "waiting") throw new Error(`expected a wait, got ${outcome.kind}`);

    await vi.advanceTimersByTimeAsync(TRIGGER_BLOCK_WAIT_MS);
    await settle();

    expect(await outcome.done).toBeNull();
    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(notices().join("\n")).toContain("did not see the command it matched in reach a prompt");

    // And the trigger is free again rather than held for the rest of the session.
    clock += TRIGGER_RUN_COOLDOWN_MS;
    expect(runTriggerCommands(fired({ run: ["cargo check"] }), ports()).kind).toBe("waiting");
  });

  it("every_line_of_the_matched_command_is_one_run_and_not_one_each", async () => {
    // A trigger on `^error` against a build with two hundred errors matches two hundred
    // times before that build reaches a prompt. One command is run for the command that
    // matched — the guard is held for the whole wait, not just for the submit — and the
    // reason is said once rather than once per matched line.
    const first = runTriggerCommands(fired({ run: ["cargo check"] }), ports());
    if (first.kind !== "waiting") throw new Error(`expected a wait, got ${first.kind}`);

    for (let i = 0; i < 200; i++) {
      expect(runTriggerCommands(fired({ line: i, run: ["cargo check"] }), ports())).toEqual({
        kind: "held",
        reason: "waiting_for_prompt",
      });
    }
    expect(notices().filter((n) => n.includes("still waiting"))).toHaveLength(1);
    // Told apart from a command Tervin ran: `cargo build` is not something this trigger
    // started, and saying it was would send somebody looking for a Block that does not
    // exist.
    expect(notices().join("\n")).not.toContain("the command it ran last time");

    await settle();
    finishMatchedBlock();
    await settle();
    expect(await first.done).not.toBeNull();
    expect(writes).toEqual(["cargo check\r"]);
  });

  it("a_pane_closed_while_the_command_was_running_is_named_rather_than_written_to", async () => {
    const outcome = runTriggerCommands(
      fired({ run: ["cargo check"] }),
      // The pane answers until the wait is over and then does not, which is a pane
      // closed while its build was still going.
      { ...ports(), paneFor: closingPane() },
    );
    if (outcome.kind !== "waiting") throw new Error(`expected a wait, got ${outcome.kind}`);
    await settle();
    finishMatchedBlock();
    await settle();

    expect(await outcome.done).toBeNull();
    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(notices().join("\n")).toContain("closed before the command it matched in finished");
  });
});

describe("a trigger whose action is to run a command", () => {
  it("a_command_the_rules_ask_about_is_not_submitted_until_someone_answers", async () => {
    verdicts.set("rm -rf /", askAbout("rm -rf /", "req_rm"));

    const outcome = runTriggerCommands(fired({ run: ["rm -rf /"] }), ports());
    expect(outcome.kind).toBe("waiting");
    await settle();
    finishMatchedBlock();
    await settle();

    // The window a dispatcher that submitted first and asked afterwards would be
    // indistinguishable in. Nothing has been written, and the question is on the screen
    // the user is looking at rather than only in the engine's set.
    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
    expect(useWorkspace.getState().pendingApprovals.map((r) => r.id)).toEqual(["req_rm"]);
  });

  it("a_denied_command_is_never_written_and_leaves_no_question_behind", async () => {
    verdicts.set("rm -rf /", askAbout("rm -rf /", "req_rm"));

    const run = await dispatch({ run: ["rm -rf /"] });

    await answer("req_rm", { outcome: "deny", reason: "Not from a trigger." });
    const ended = await run.outcome;

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(ended).toEqual({
      kind: "denied",
      at: 0,
      reason: "The permission request was denied.",
    });
    // A request raised and abandoned outlives the run in the approvals list, where it
    // would be a question about a trigger that fired minutes ago.
    expect(useWorkspace.getState().pendingApprovals).toEqual([]);
    expect(await api.rulesPending()).toEqual([]);
    // And the rail says so, in the sentence a halted workflow uses. A command that was
    // refused with nobody watching is exactly the case that must not be silent.
    expect(notices().join("\n")).toContain("Trigger “Rust error” stopped before step 1 of 1");
  });

  it("a_rule_that_refuses_outright_writes_nothing_and_asks_nobody", async () => {
    verdicts.set("deploy.sh prod", {
      decision: "deny",
      reason: "Deploys are not run unattended.",
    });

    const run = await dispatch({ run: ["deploy.sh prod"] });
    const ended = await run.outcome;

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(ended).toEqual({
      kind: "denied",
      at: 0,
      reason: "Deploys are not run unattended.",
    });
    expect(useWorkspace.getState().pendingApprovals).toEqual([]);
    expect(notices().join("\n")).toContain("Deploys are not run unattended.");
  });

  it("the_gate_is_asked_in_the_trigger_s_name_and_not_the_user_s", async () => {
    // The one thing this side decides about attribution. The host composes
    // `trigger “Rust error”` from it and the approval sheet draws that under "Who
    // requested this"; passing null here would put a person's name on a command they
    // never typed, on the one screen where somebody decides whether to run it.
    verdicts.set("rm -rf /", askAbout("rm -rf /", "req_rm"));
    await dispatch({ run: ["rm -rf /"] });

    expect(asked).toEqual([{ command: "rm -rf /", cwd: "/proj", trigger: "Rust error" }]);
    // The pane's directory rather than the project root: `rm -rf build` is a different
    // act depending on where it runs, and the classifier is told which by this.
    expect(asked[0]!.cwd).toBe("/proj");
  });

  it("an_approved_command_is_submitted_once_at_the_pane_s_prompt", async () => {
    verdicts.set("cargo fmt", askAbout("cargo fmt", "req_fmt"));

    const run = await dispatch({ run: ["cargo fmt"] });
    expect(writes).toEqual([]);

    await answer("req_fmt", { outcome: "approve", scope: "once" });
    await settle();

    // Once, with the carriage return this module's route appends and nothing else.
    expect(writes).toEqual(["cargo fmt\r"]);
    finishBlock("cargo fmt");
    expect(await run.outcome).toEqual({ kind: "completed" });
    expect(notices().join("\n")).toContain("Trigger “Rust error”: 1 step ran");
  });

  it("a_command_a_rule_allows_needs_no_question_and_still_only_goes_once", async () => {
    // `Effect::Allow` on a matching rule, which is the answer the stub gives by
    // default. Nothing is put to a person, and the pane still gets exactly one write.
    const run = await dispatch({ run: ["cargo check"] });

    expect(useWorkspace.getState().pendingApprovals).toEqual([]);
    expect(writes).toEqual(["cargo check\r"]);
    finishBlock("cargo check");
    expect(await run.outcome).toEqual({ kind: "completed" });
  });

  it("a_command_of_several_lines_is_refused_rather_than_framed_or_typed_into", async () => {
    // #223: a paste frame decided from xterm's mode bit reached a bash 3.2 vi-mode Readline
    // as keys after a nested zsh was killed with the mode still on. Nothing at the terminal
    // says which editor reads the bytes, so a step of several lines is not sent at all.
    const run = await dispatch({ run: ["cargo fmt\ncargo check"] });
    const ended = await run.outcome;

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(ended.kind).toBe("refused");
    expect(notices().join("\n")).toContain("2 command lines");
  });

  it("a_pane_that_cannot_report_what_a_command_did_is_refused_with_its_own_reason", async () => {
    readiness = {
      kind: "unobserved",
      reason:
        "This pane is running `ssh build-server`, and no command boundary has been " +
        "reported from inside it.",
    };

    const run = await dispatch({ run: ["cargo fmt"] });
    const ended = await run.outcome;

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(ended.kind).toBe("refused");
    // The pane's own sentence, carried through rather than replaced by a shorter one.
    expect(notices().join("\n")).toContain("ssh build-server");
  });

  it("a_trigger_that_asks_for_nothing_to_be_run_reaches_no_gate_at_all", async () => {
    // Nearly every trigger. It must cost a length check and nothing else: this runs
    // once per matched line, and a matched line can be every line of a build log.
    expect(runTriggerCommands(fired(), ports())).toEqual({ kind: "nothing_to_run" });
    await settle();

    expect(api.rulesEvaluate).not.toHaveBeenCalled();
    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(notices()).toEqual([]);
  });
});

describe("a trigger firing on what its own command printed", () => {
  it("does_not_run_the_command_a_second_time_while_the_first_is_still_running", async () => {
    const first = await dispatch({ run: ["cargo check"] });
    expect(writes).toEqual(["cargo check\r"]);

    // The line `cargo check` just printed, matched by the trigger that ran it. This is
    // the loop: without the guard it is a new run per matched line, for ever.
    const again = runTriggerCommands(fired({ run: ["cargo check"] }), ports());
    expect(again).toEqual({ kind: "held", reason: "running" });
    expect(writes).toEqual(["cargo check\r"]);

    // Said once, not once per matched line — the flood is what is being prevented.
    runTriggerCommands(fired({ run: ["cargo check"] }), ports());
    runTriggerCommands(fired({ run: ["cargo check"] }), ports());
    expect(notices().filter((n) => n.includes("still running"))).toHaveLength(1);

    finishBlock("cargo check");
    await settle();
    expect(await first.outcome).toEqual({ kind: "completed" });
  });

  it("does_not_run_it_again_in_the_moments_after_its_block_closes_either", async () => {
    const first = await dispatch({ run: ["cargo check"] });
    finishBlock("cargo check");
    await settle();
    expect(await first.outcome).toEqual({ kind: "completed" });

    // A line the command caused, arriving after its Block closed: a prompt redraw, a
    // background job, a shell hook printing late.
    clock += 1000;
    expect(runTriggerCommands(fired({ run: ["cargo check"] }), ports())).toEqual({
      kind: "held",
      reason: "cooling",
    });
    expect(writes).toEqual(["cargo check\r"]);

    // And it is a cooldown rather than a one-shot: the same trigger fires again on the
    // next build, which is the whole point of having written it. The next match is in a
    // new Block, because it is a new command.
    clock += TRIGGER_RUN_COOLDOWN_MS;
    const later = runTriggerCommands(fired({ blockId: "block_2", run: ["cargo check"] }), ports());
    expect(later.kind).toBe("waiting");
    await settle();
    finishBlock(MATCHED_COMMAND, { id: "block_2" });
    await settle();
    expect(writes).toEqual(["cargo check\r", "cargo check\r"]);
  });

  it("another_projects_trigger_at_the_same_place_is_not_held_back_by_this_one", async () => {
    // #491.
    const here = { run: ["cargo check"], triggerId: "project:triggers.toml#0", project: "a" };
    const run = await dispatch(here);
    await settle();
    finishBlock("cargo check");
    await run.outcome;
    await settle();

    expect(runTriggerCommands(fired(here), ports())).toMatchObject({ reason: "cooling" });
    expect(runTriggerCommands(fired({ ...here, project: "b" }), ports()).kind).toBe("waiting");
  });

  it("a_match_the_host_will_not_run_any_more_says_so_and_ends", async () => {
    // #470, #471: what the match asked for was taken back while it waited.
    vi.mocked(api.ptyWrite).mockRejectedValueOnce({
      code: "trigger_withheld",
      message: "The trigger was changed, switched off or removed after it matched.",
    });

    const run = await dispatch({ run: ["cargo check"], match: 3 });
    expect(await run.outcome).toMatchObject({ kind: "not_decided", at: 0 });
    await settle();

    expect(vi.mocked(api.ptyWrite).mock.calls.map((call) => call[3])).toEqual([3]);
    expect(notices().join("\n")).toContain(
      "`cargo check`: The trigger was changed, switched off or removed after it matched. " +
        "Nothing was submitted for it.",
    );
  });

  it("a_block_that_arrives_before_the_refusal_does_not_hide_it", async () => {
    // The person ran the same line while the host was still answering.
    let refuse!: (reason: unknown) => void;
    vi.mocked(api.ptyWrite).mockReturnValueOnce(
      new Promise((_, reject) => {
        refuse = reject;
      }),
    );
    const run = await dispatch({ run: ["cargo check"], match: 3 });
    finishBlock("cargo check");
    await settle();
    refuse({ code: "trigger_withheld", message: "It was switched off." });

    expect(await run.outcome).toMatchObject({ kind: "not_decided", at: 0 });
  });

  it("lets_go_of_the_guard_when_the_run_fails_in_a_way_nothing_planned_for", async () => {
    // A guard that never lets go is a trigger that appears to have been switched off,
    // with nothing on screen saying so — which is worse than the loop it was there to
    // stop. The driver settles every case it knows about, so this is one it does not.
    observeThrows = new Error("the pane registry is gone");

    const run = await dispatch({ run: ["cargo check"] });
    await expect(run.outcome).rejects.toThrow("the pane registry is gone");
    await settle();

    expect(api.ptyWrite).not.toHaveBeenCalled();
    // Said rather than swallowed, and it does not claim the command did not run: what
    // failed was the machinery around it, and Tervin does not know how far it got.
    expect(notices().join("\n")).toContain("could not be run");

    // And the trigger is free again once the cooldown has passed.
    observeThrows = null;
    clock += TRIGGER_RUN_COOLDOWN_MS;
    const later = runTriggerCommands(fired({ blockId: "block_2", run: ["cargo check"] }), ports());
    expect(later.kind).toBe("waiting");
    await settle();
    finishBlock(MATCHED_COMMAND, { id: "block_2" });
    await settle();
    expect(writes).toEqual(["cargo check\r"]);
  });

  it("holds_a_second_trigger_out_of_a_pane_that_already_has_a_command_in_it", async () => {
    const first = await dispatch({ run: ["cargo check"] });

    // A different trigger, so the per-trigger guard above says nothing about it. Two
    // commands submitted into one prompt would interleave, and each run would then see
    // the other's Block as evidence that somebody else is using the pane.
    const other = runTriggerCommands(
      fired({ triggerId: "t_warning", triggerName: "Warning", run: ["cargo fmt"] }),
      ports(),
    );
    expect(other).toEqual({ kind: "held", reason: "pane_busy" });
    expect(writes).toEqual(["cargo check\r"]);

    finishBlock("cargo check");
    await settle();
    expect(await first.outcome).toEqual({ kind: "completed" });
  });

  it("does_not_submit_into_a_pane_a_workflow_is_half_way_through", async () => {
    // The store's own slot, filled the way `steprunner.ts` fills it. A trigger firing
    // into the middle of a sequence a person started would make that sequence halt on a
    // Block it did not submit — correctly, and for a reason nobody could act on.
    useWorkspace.setState({
      stepRun: {
        id: "run_1",
        name: "Release",
        paneId: PANE,
        steps: [{ name: null, command: "cargo test" }],
        at: 0,
        phase: "running",
        done: [],
        outcome: null,
        // No file behind it and no end yet, which is what a run in flight looks like.
        origin: null,
        startedAt: Date.now(),
        endedAt: null,
      },
    });

    expect(runTriggerCommands(fired({ run: ["cargo fmt"] }), ports())).toEqual({
      kind: "held",
      reason: "pane_busy",
    });
    expect(api.rulesEvaluate).not.toHaveBeenCalled();
    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(notices().join("\n")).toContain("already running something");
  });
});

describe("a match with nowhere to run", () => {
  it("names_the_pane_that_closed_rather_than_running_the_command_somewhere_else", async () => {
    const outcome = runTriggerCommands(
      fired({ paneId: "backend_closed", run: ["cargo fmt"] }),
      ports(),
    );

    expect(outcome).toEqual({ kind: "no_pane" });
    expect(api.rulesEvaluate).not.toHaveBeenCalled();
    expect(api.ptyWrite).not.toHaveBeenCalled();
    const said = notices().join("\n");
    expect(said).toContain("no longer open");
    expect(said).toContain("cargo fmt");
  });
});

/**
 * A trigger nobody at this keyboard wrote.
 *
 * `.tervin/triggers.toml` arrives with `git clone`, and the host withholds the two
 * actions that leave the pane until the directory is enabled — so a held-back match
 * reaches this file with `run` and `startThread` empty and `withheld` set. What is
 * asserted here is the end of that chain: the gate is not "the command was denied", it
 * is that nothing was ever proposed, and the user is told which trigger and why.
 */
describe("a match the host withheld because the project is not enabled", () => {
  it("nothing_is_put_to_the_rules_and_the_trigger_is_named_with_the_reason", () => {
    const outcome = runTriggerCommands(
      fired({
        triggerId: "project:triggers.toml#0",
        triggerName: "Rust error",
        run: [],
        withheld: { reason: "unasked", run: 1, startThread: 0, keepsPane: false },
      }),
      ports(),
    );

    expect(outcome).toEqual({ kind: "held", reason: "project_not_enabled" });
    // The claim: a committed trigger's command never becomes a question for Tervin
    // Rules, because it never becomes a proposal at all.
    expect(api.rulesEvaluate).not.toHaveBeenCalled();
    expect(api.ptyWrite).not.toHaveBeenCalled();

    const said = notices().join("\n");
    expect(said).toContain("Rust error");
    expect(said).toContain(".tervin/");
    expect(said).toContain("not enabled");
    // Pointed at the surface that can change the answer, rather than left as a fact.
    expect(said).toContain("Project directory");
  });

  it("an_answer_that_no_longer_covers_the_files_says_so_rather_than_looking_unasked", () => {
    runTriggerCommands(
      fired({
        triggerId: "project:triggers.toml#0",
        run: [],
        withheld: { reason: "stale", run: 0, startThread: 1, keepsPane: false },
      }),
      ports(),
    );

    const said = notices().join("\n");
    expect(said).toContain("changed since");
    // Counted, and no more than counted: whether that action asked to attach the
    // matched output is not on this event, and a sentence that assumed it would be
    // claiming something the renderer was not told.
    expect(said).toContain("start a Thread");
    expect(said).not.toContain("output");
    expect(api.rulesEvaluate).not.toHaveBeenCalled();
  });

  const withheldRun = (reason: api.TriggerWithheld["reason"], over = {}) =>
    runTriggerCommands(
      fired({
        triggerId: "project:triggers.toml#0",
        run: [],
        withheld: { reason, run: 1, startThread: 0, keepsPane: reason !== "unasked" },
        ...over,
      }),
      ports(),
    );

  it("each_reason_a_match_is_withheld_for_is_said_once_as_itself", () => {
    // #444. The file changed, that was said, and the new file was enabled in another
    // window: what holds the old trigger back now is something else, and is said too.
    for (const reason of ["unasked", "stale", "stale", "other_files", "other_files"] as const) {
      withheldRun(reason);
    }
    expect(notices()).toHaveLength(3);
    expect(notices()[2]).toContain("for other files than the ones this trigger was read from");
    expect(notices()[2]).toContain("by itself");
  });

  it("no_other_trigger_runs_in_the_place_of_one_that_is_not_the_one_consented_to", async () => {
    // #444. Two triggers match one line, and the first is withheld.
    for (const reason of ["stale", "other_files"] as const) {
      forgetTriggerRuns();
      useWorkspace.setState({ notices: [] });
      withheldRun(reason);
      expect(notices()[0]).toContain("No other trigger runs a command in that pane");

      const second = fired({ triggerId: "t_second", run: ["echo second"] });
      expect(runTriggerCommands(second, ports())).toEqual({ kind: "held", reason: "pane_kept" });
      expect(notices()[1]).toContain("`echo second` was not submitted in its place");
      await settle();
      finishMatchedBlock();
      await settle();
      expect(writes).toEqual([]);
    }

    // The pane is let go once that command finished, and another match there runs.
    await dispatch({ triggerId: "t_second", run: ["echo second"], blockId: MATCHED_BLOCK });
    expect(writes).toEqual(["echo second\r"]);
  });

  it("the_pane_of_a_withheld_match_is_kept_for_as_long_as_its_command_runs", async () => {
    withheldRun("stale");
    await settle();
    await vi.advanceTimersByTimeAsync(TRIGGER_BLOCK_WAIT_MS * 2 + 1);
    expect(runTriggerCommands(fired({ run: ["echo second"] }), ports())).toEqual({
      kind: "held",
      reason: "pane_kept",
    });
    finishMatchedBlock();
    await settle();
    await dispatch({ run: ["echo second"] });
    expect(writes).toEqual(["echo second\r"]);
  });

  it("a_project_nobody_enabled_stops_no_other_trigger", async () => {
    withheldRun("unasked");
    expect(notices()[0]).not.toContain("No other trigger");
    await dispatch({ triggerId: "t_mine", run: ["echo mine"] });
    expect(writes).toEqual(["echo mine\r"]);
  });

  it("a_changed_file_nobody_approved_stops_no_other_trigger", async () => {
    withheldRun("stale", { withheld: { reason: "stale", run: 1, startThread: 0, keepsPane: false } });
    expect(notices()[0]).not.toContain("No other trigger");
    await dispatch({ triggerId: "t_mine", run: ["echo mine"] });
    expect(writes).toEqual(["echo mine\r"]);
  });

  it("a_kept_pane_is_said_for_each_block_and_holds_no_match_of_another", () => {
    // What is said, not what the rail draws: it does not repeat a line still on it.
    const said: string[] = [];
    const mine = (blockId: string) =>
      runTriggerCommands(fired({ triggerId: "t_mine", run: ["echo mine"], blockId }), {
        ...ports(),
        say: (sentence) => void said.push(sentence),
      });
    for (const blockId of ["b_1", "b_2"]) {
      withheldRun("stale", { blockId });
      expect(mine(blockId)).toEqual({ kind: "held", reason: "pane_kept" });
      mine(blockId);
    }
    expect(said.filter((n) => n.includes("that pane is kept"))).toHaveLength(2);
    // Kept for b_2 still: a match in the next Block is not refused for the last one.
    expect(mine("b_3")).not.toEqual({ kind: "held", reason: "pane_kept" });
  });

  it("a_withheld_thread_keeps_no_pane_because_it_would_have_used_none", async () => {
    withheldRun("stale", { withheld: { reason: "stale", run: 0, startThread: 1, keepsPane: false } });
    await dispatch({ triggerId: "t_mine", run: ["echo mine"] });
    expect(writes).toEqual(["echo mine\r"]);
  });

  it("a_thousand_held_back_matches_are_one_sentence_and_not_a_thousand", () => {
    // The flood this exists to avoid: a committed trigger on `warning:` against a build
    // that prints two hundred thousand of them. The reason is worth saying once.
    for (let i = 0; i < 50; i++) {
      runTriggerCommands(
        fired({
          triggerId: "project:triggers.toml#0",
          run: [],
          withheld: { reason: "unasked", run: 1, startThread: 0, keepsPane: false },
        }),
        ports(),
      );
    }
    expect(notices()).toHaveLength(1);
  });
});
