/**
 * Running a sequence of commands in a pane.
 *
 * The real store, the real `livePorts` wiring and the real runner. What stands in for
 * the outside world is the Tauri boundary, stubbed the way `store.themesync.test.ts`
 * stubs the two calls it cares about: `rules_evaluate`, `rules_resolve`, `rules_pending`
 * and `pty_write`. A permission request is answered by calling the store's own
 * `resolveApproval` — the same function the approval sheet's buttons call, with the same
 * outcome payload — so what is exercised is the whole path from a decision to the run
 * hearing about it, not a shortcut around it.
 *
 * The pane is a fixture rather than a mounted `TerminalPane`, and deliberately: what is
 * under test is the sequencing, and the cases that matter are the ones a real terminal
 * is hardest to hold still in — a denial, a pane that closes between two steps, a Block
 * that never arrives at all. That the two pane ids are used the right way round, and
 * that the bytes reach a real xterm, is `components/steprunner.pane.dom.test.tsx`.
 *
 * Two things nothing here can claim, stated rather than implied. That `rules_evaluate`
 * denies what it ought to deny is `crates/rules-engine`'s own suite against the real
 * classifier. That a shell then runs what was submitted is a PTY, in Rust.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// For the last case in this file, which reads the tree rather than driving the runner —
// see `who a sequence asks Tervin Rules as` on why the premise it holds up cannot be
// observed from inside a run.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as api from "./api";
import { approvalSheetOpen, useWorkspace } from "./store";
import {
  describeStepRun,
  livePorts,
  MAX_EDITS_PER_STEP,
  PANE_CHECK_MS,
  startStepRun,
  STEP_BLOCK_TIMEOUT_MS,
  type PaneReadiness,
  type StepPorts,
  type StepRunOutcome,
} from "./steprunner";

const PANE = "pane_steps";
const BACKEND_PANE = "backend_steps";

/** What the fixture pane can currently say about itself. Tests move it. */
let readiness: PaneReadiness;
/** Every text the run put on the pane's prompt, decoded back from the bytes. */
let writes: string[];
/** What Tervin Rules answers, by command. Anything absent is allowed. */
let verdicts: Map<string, api.Decision>;
/** The rules engine's pending set, as `rules_pending` would serve it. */
let pending: api.ApprovalRequest[];
/** Every `rules_resolve` call, in order, so an abandoned request is checkable. */
let resolved: { requestId: string; outcome: Record<string, unknown> }[];
/** Backend event subscriptions, so a Block can be delivered the way the host does. */
let subscriptions: { event: string; handler: (payload: unknown) => void }[];

const ports = (): StepPorts =>
  livePorts({
    observe: () => readiness,
    // `writeToPane` in the product, which is this call with the pane's session id
    // looked up in a mounted terminal's registry. The boundary is the same one, which
    // is what makes "nothing was written" assertable here.
    submit: (_paneId, text, origin, match) =>
        api.ptyWrite(BACKEND_PANE, new TextEncoder().encode(text), origin, match),
    backendId: () => BACKEND_PANE,
  });

beforeEach(() => {
  // Every wait in the runner is on a timer or an event, so the clock is the test's.
  // Nothing here sleeps: a ten-minute timeout is advanced through in one call.
  vi.useFakeTimers();

  readiness = { kind: "observed" };
  writes = [];
  verdicts = new Map();
  pending = [];
  resolved = [];
  subscriptions = [];

  vi.spyOn(api, "ptyWrite").mockImplementation(async (_paneId, data) => {
    writes.push(new TextDecoder().decode(data));
  });

  vi.spyOn(api, "rulesEvaluate").mockImplementation(async (command) => {
    const decision = verdicts.get(command) ?? {
      decision: "allow" as const,
      reason: "No rule matched.",
    };
    // The engine inserts into its pending set as it decides, not when a sheet draws the
    // question — `policy.rs` does it in `evaluate` — which is what makes an abandoned
    // run a leak rather than a no-op.
    if (decision.decision === "require_approval") pending = [...pending, decision.request];
    return { decision, expansion: null, origin: 1 };
  });

  vi.spyOn(api, "rulesPending").mockImplementation(async () => [...pending]);

  vi.spyOn(api, "rulesResolve").mockImplementation(async (requestId, outcome) => {
    resolved.push({ requestId, outcome });
    // The engine removes the request from its pending set on any answer, which is what
    // makes "no row is left behind" a fact about this list rather than about the call.
    pending = pending.filter((request) => request.id !== requestId);
    if (outcome.outcome === "approve") return { result: "approved", command: null, origin: 1 };
    if (outcome.outcome === "edit_and_run") {
      return { result: "re_evaluate", command: String(outcome.command) };
    }
    return { result: "denied", command: null };
  });

  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const entry = { event, handler: handler as (payload: unknown) => void };
    // Registered late, on purpose, and through the clock rather than through a
    // microtask. `listen` goes out over the same IPC bridge as everything else, so a
    // subscription is not live in the turn it was asked for — and a promise chained off
    // a resolved one would be indistinguishable from the awaits the runner already
    // does. `a_step_that_finishes_as_it_is_submitted_is_not_missed` is the test of that
    // window; without this delay it would pass against a runner that never waits.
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

/**
 * Let everything already queued run.
 *
 * The runner awaits the gate and then the subscription, so a submit is several turns
 * behind the call that caused it and a test asserting straight after `startStepRun`
 * would be asserting the state before the first step. Through the clock as well as
 * through microtasks, because the `api.on` stub above registers on a timer; no time
 * passes, so nothing waiting on a real interval moves.
 */
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await vi.advanceTimersByTimeAsync(0);
}

/** A Block starting, in the shape and on the event the host actually sends. */
function startBlock(command: string): api.BlockSummary {
  const block = summary(command, {});
  for (const sub of [...subscriptions]) {
    if (sub.event === "block://started") sub.handler(block);
  }
  return block;
}

/** A Block finishing, in the shape and on the event the host actually sends. */
function finishBlock(
  command: string,
  over: Partial<api.BlockSummary> = {},
): api.BlockSummary {
  const block = summary(command, over);
  for (const sub of [...subscriptions]) {
    if (sub.event === "block://finished") sub.handler(block);
  }
  return block;
}

function summary(command: string, over: Partial<api.BlockSummary>): api.BlockSummary {
  return {
    id: `block_${command}`,
    pane_id: BACKEND_PANE,
    thread_id: null,
    command,
    cwd: "/proj",
    host: "local",
    project: "proj",
    // Now, which is after the step was written: one that started before it is not the step.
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
    actor: "user",
    risk: {
      level: "high",
      categories: ["destructive"],
      reasons: ["Removes files recursively."],
      side_effects: ["Deletes files."],
      matched_rule: "rm-rf",
      // True, and that is the point of this route: a denial here means the bytes are
      // not written. `command_inspect` is the one that has to say false.
      enforceable: true,
    },
    reason: "Removes files recursively.",
    interceptable: true,
    created_at: "2026-08-12T09:30:00.000Z",
    available_scopes: [{ scope: "once" }, { scope: "workspace" }],
  };
  return { decision: "require_approval", request };
}

/** Answer a question the way the approval sheet's buttons answer it. */
async function answer(requestId: string, outcome: Record<string, unknown>): Promise<void> {
  await useWorkspace.getState().resolveApproval(requestId, outcome);
  await settle();
}

const step = (command: string) => ({ name: null, command });

describe("running a sequence of steps in a pane", () => {
  it("a_failing_step_halts_the_run_and_names_it", async () => {
    const handle = startStepRun(
      {
        name: "Release",
        paneId: PANE,
        cwd: "/proj",
        steps: [step("cargo fmt"), step("cargo test"), step("cargo publish")],
      },
      ports(),
    );

    await settle();
    finishBlock("cargo fmt");
    await settle();
    expect(writes).toEqual(["cargo fmt\r", "cargo test\r"]);

    finishBlock("cargo test", { status: "failed", exit_code: 101 });
    const outcome = await handle.outcome;

    expect(outcome).toEqual({ kind: "failed", at: 1, status: "failed", exitCode: 101 });
    // The claim that matters is not that the run reports a failure — it is that the
    // third step never reached the pane.
    expect(writes).toEqual(["cargo fmt\r", "cargo test\r"]);

    const sentence = describeStepRun(useWorkspace.getState().stepRun!);
    expect(sentence).toContain("step 2 of 3");
    expect(sentence).toContain("cargo test");
    expect(sentence).toContain("exited 101");
    expect(sentence).toContain("1 step after it was not submitted");
  });

  it("a_denied_step_is_never_written_to_the_pane", async () => {
    verdicts.set("rm -rf /", {
      decision: "deny",
      reason: "Tervin will not run a recursive delete of the filesystem root.",
    });

    const handle = startStepRun(
      { name: "Clean", paneId: PANE, cwd: "/proj", steps: [step("rm -rf /")] },
      ports(),
    );
    const outcome = await handle.outcome;

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
    expect(outcome).toEqual({
      kind: "denied",
      at: 0,
      reason: "Tervin will not run a recursive delete of the filesystem root.",
    });
  });

  it("a_step_the_rules_ask_about_puts_the_question_on_screen", async () => {
    // The half between raising a request and waiting for its answer, which nothing used
    // to do. `rules_evaluate` inserts into the engine's pending set and returns; the
    // workspace hears about new requests from `permission.requested`, a Thread event that
    // this route has none of. Left out, the run sits on "waiting for permission" for ever
    // with nothing on screen to answer, and Cancel is the only way out.
    verdicts.set("terraform apply", askAbout("terraform apply", "req_apply"));

    const handle = startStepRun(
      { name: "Deploy", paneId: PANE, cwd: "/proj", steps: [step("terraform apply")] },
      ports(),
    );
    await settle();

    // The store's own list, and the store's own answer to "is the sheet up" — the
    // expression `App` mounts `ApprovalSheet` on.
    expect(useWorkspace.getState().pendingApprovals.map((r) => r.id)).toEqual(["req_apply"]);
    expect(approvalSheetOpen(useWorkspace.getState())).toBe(true);
    expect(useWorkspace.getState().stepRun?.phase).toBe("waiting");

    await answer("req_apply", { outcome: "approve", scope: "once" });
    await settle();
    expect(writes).toEqual(["terraform apply\r"]);
    // And the question is gone from the screen as well as from the engine.
    expect(approvalSheetOpen(useWorkspace.getState())).toBe(false);

    finishBlock("terraform apply");
    expect(await handle.outcome).toEqual({ kind: "completed" });
  });

  it("a_step_denied_at_the_sheet_is_never_written_to_the_pane_either", async () => {
    verdicts.set("terraform apply", askAbout("terraform apply", "req_apply"));

    const handle = startStepRun(
      {
        name: "Deploy",
        paneId: PANE,
        cwd: "/proj",
        steps: [step("terraform apply"), step("echo done")],
      },
      ports(),
    );
    await settle();

    // The question is up and nothing has been written: this is the window in which a
    // runner that submitted first and asked afterwards would look identical.
    expect(writes).toEqual([]);
    expect(useWorkspace.getState().stepRun?.phase).toBe("waiting");

    await answer("req_apply", { outcome: "deny", reason: "Not today." });
    const outcome = await handle.outcome;

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      kind: "denied",
      at: 0,
      reason: "The permission request was denied.",
    });
  });

  it("a_pane_without_shell_integration_is_refused_with_the_reason", async () => {
    readiness = {
      kind: "unobserved",
      reason:
        "This pane is running `ssh build-server`, and no command boundary has been " +
        "reported from inside it.",
    };

    const handle = startStepRun(
      { name: "Release", paneId: PANE, cwd: "/proj", steps: [step("cargo fmt")] },
      ports(),
    );
    const outcome = await handle.outcome;

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(outcome.kind).toBe("refused");
    // The pane's own sentence, carried through rather than replaced by a shorter one:
    // "not supported" would leave the user with nothing to do about it.
    expect(outcome.kind === "refused" && outcome.reason).toContain("ssh build-server");
    expect(describeStepRun(useWorkspace.getState().stepRun!)).toContain("was not started");
  });

  it("a_pane_with_no_shell_at_all_is_refused_rather_than_written_to", async () => {
    readiness = { kind: "no-shell" };

    const handle = startStepRun(
      { name: "Release", paneId: PANE, cwd: "/proj", steps: [step("cargo fmt")] },
      ports(),
    );
    const outcome = await handle.outcome;

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      kind: "refused",
      reason: "This pane has no shell running, so there is nothing to submit a sequence to.",
    });
  });

  it("a_two_line_step_is_refused_whole_before_anything_is_written", async () => {
    // #223. A paste frame decided from xterm's mode bit reached a bash 3.2 vi-mode
    // Readline as keys once a nested zsh had been killed with the mode still on, and the
    // shell ran text nobody listed. No terminal-side signal says which editor will read
    // the bytes, so a step of several lines is not sent at all, whatever the mode says.
    const two = "git push -d origin spike\ngit branch -d spike";

    const handle = startStepRun(
      { name: "Delete branch", paneId: PANE, cwd: "/proj", steps: [step("git fetch"), step(two)] },
      ports(),
    );
    const outcome = await handle.outcome;

    // Including the step before it, which on its own would have been fine. Half a
    // sequence run is worse than none of it, and this is the last moment "nothing was
    // submitted" is still true.
    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(outcome.kind).toBe("refused");
    const sentence = describeStepRun(useWorkspace.getState().stepRun!);
    expect(sentence).toContain("Step 2 of 2");
    expect(sentence).toContain("2 command lines");
  });

  it("a_step_ending_in_one_newline_is_submitted_as_its_line_and_one_return", async () => {
    // How a YAML block scalar ends. The newline is not written: unframed it would be a
    // Return of its own, and the one after it would run whatever was typed next.
    const handle = startStepRun(
      { name: "Status", paneId: PANE, cwd: "/proj", steps: [step("git status\n")] },
      ports(),
    );
    await settle();
    expect(writes).toEqual(["git status\r"]);

    finishBlock("git status");
    expect(await handle.outcome).toEqual({ kind: "completed" });
  });

  it("a_step_edited_into_two_lines_is_refused_before_tervin_rules_is_asked_about_it", async () => {
    // Approving `git push` and running a two-line edit of it must not inherit either the
    // approval or the "one command" this sequence promised, and must not raise a second
    // question about text that will be refused whatever the answer.
    verdicts.set("git push", askAbout("git push", "req_push"));
    verdicts.set("git fetch\ngit push", askAbout("git fetch\ngit push", "req_edit"));

    const handle = startStepRun(
      { name: "Push", paneId: PANE, cwd: "/proj", steps: [step("git push")] },
      ports(),
    );
    await settle();

    await answer("req_push", { outcome: "edit_and_run", command: "git fetch\ngit push" });
    const outcome = await handle.outcome;

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(api.rulesEvaluate).toHaveBeenCalledTimes(1);
    expect(pending).toEqual([]);
    expect(outcome.kind).toBe("not_decided");
    expect(describeStepRun(useWorkspace.getState().stepRun!)).toContain(
      "The edited command is 2 command lines",
    );
  });

  it("an_answer_given_elsewhere_while_the_list_is_being_read_still_reaches_the_step", async () => {
    // Another window denies the request before this one's own read of the list is back, and
    // then a second request is answered: the first answer is no longer the store's last one.
    verdicts.set("git push", askAbout("git push", "req_push"));
    vi.mocked(api.rulesPending).mockReturnValueOnce(new Promise(() => {}));
    const handle = startStepRun(
      { name: "Push", paneId: PANE, cwd: "/proj", steps: [step("git push")] },
      ports(),
    );
    await settle();
    void useWorkspace.getState().noteApprovalAnswered("req_push", "denied", null);
    void useWorkspace.getState().noteApprovalAnswered("req_other", "approved", null);
    await settle();
    expect(useWorkspace.getState().stepRun!.phase).toBe("finished");
    expect(await handle.outcome).toMatchObject({ kind: "denied" });
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("an_answer_that_lost_to_another_window_does_not_end_the_run_before_the_one_that_won", async () => {
    verdicts.set("git push", askAbout("git push", "req_push"));
    startStepRun({ name: "Push", paneId: PANE, cwd: "/proj", steps: [step("git push")] }, ports());
    await settle();
    // This window's press found the request gone; the edit that took it is still being recorded.
    void useWorkspace.getState().noteApprovalAnswered("req_push", "unknown", null);
    await settle();
    void useWorkspace.getState().noteApprovalAnswered("req_push", "re_evaluate", "git fetch");
    await settle();
    // Judged as a command of its own, and run because Rules allow it.
    expect(vi.mocked(api.rulesEvaluate).mock.calls.map((call) => call[0])).toEqual(["git push", "git fetch"]);
    expect(writes).toEqual(["git fetch\r"]);
  });

  it("an_answer_nobody_can_explain_ends_the_run_with_nothing_run", async () => {
    verdicts.set("git push", askAbout("git push", "req_push"));
    const handle = startStepRun(
      { name: "Push", paneId: PANE, cwd: "/proj", steps: [step("git push")] },
      ports(),
    );
    await settle();
    void useWorkspace.getState().noteApprovalAnswered("req_push", "unknown", null);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await handle.outcome).toMatchObject({ kind: "not_decided" });
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("a_blank_step_is_refused_rather_than_running_what_is_typed_at_the_prompt", async () => {
    // A notebook cell of three spaces: spaces and a Return run the draft at a bash prompt.
    const handle = startStepRun(
      { name: "Cell", paneId: PANE, cwd: "/proj", steps: [step("   ")] },
      ports(),
    );
    const outcome = await handle.outcome;

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(outcome.kind).toBe("refused");
    expect(describeStepRun(useWorkspace.getState().stepRun!)).toContain("blank");
  });

  it("a_step_holding_a_character_it_does_not_draw_is_refused", async () => {
    // Listed as `'reportfinal.txt'`; the shell would receive E2 80 8B between the words.
    // A tab is a key (completion), and a no-break space is not the space a shell splits on.
    for (const [command, named] of [
      ["printf '%s\\n' 'report\u200bfinal.txt'", "U+200B"],
      ["ls\t-la", "U+0009"],
      ["rm -rf\u00a0build", "U+00A0"],
      ["echo a\u2028echo b", "U+2028"],
    ] as const) {
      const handle = startStepRun(
        { name: "Report", paneId: PANE, cwd: "/proj", steps: [step(command)] },
        ports(),
      );
      const outcome = await handle.outcome;
      expect(outcome.kind).toBe("refused");
      expect(describeStepRun(useWorkspace.getState().stepRun!)).toContain(named);
    }
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("a_step_hiding_a_carriage_return_is_refused_before_anything_is_written", async () => {
    // A cloned `.tervin/` workflow can carry a bare CR, which counts as no line break and
    // is a Return to every shell: listed as one command, it would run two.
    const handle = startStepRun(
      {
        name: "Tidy",
        paneId: PANE,
        cwd: "/proj",
        steps: [step("git fetch"), step("echo ok\rrm -rf build")],
      },
      ports(),
    );
    const outcome = await handle.outcome;

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(outcome.kind).toBe("refused");
    const sentence = describeStepRun(useWorkspace.getState().stepRun!);
    expect(sentence).toContain("Step 2 of 2");
    expect(sentence).toContain("U+000D");
  });

  it("a_step_carrying_an_escape_cannot_end_its_own_paste_framing", async () => {
    // ESC[201~ inside a framed step closes the paste early, and every newline after it
    // is a Return again.
    const smuggled = "cat <<EOF\n\x1b[201~\nrm -rf build\nEOF";
    const handle = startStepRun(
      { name: "Heredoc", paneId: PANE, cwd: "/proj", steps: [step(smuggled)] },
      ports(),
    );
    const outcome = await handle.outcome;

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(outcome.kind).toBe("refused");
    expect(describeStepRun(useWorkspace.getState().stepRun!)).toContain("U+001B");
  });

  it("a_step_edited_to_carry_a_carriage_return_is_not_submitted", async () => {
    verdicts.set("git push", askAbout("git push", "req_push"));

    const handle = startStepRun(
      { name: "Push", paneId: PANE, cwd: "/proj", steps: [step("git push")] },
      ports(),
    );
    await settle();

    await answer("req_push", { outcome: "edit_and_run", command: "git fetch\rgit push" });
    const outcome = await handle.outcome;

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(outcome.kind).toBe("not_decided");
    expect(describeStepRun(useWorkspace.getState().stepRun!)).toContain("U+000D");
  });

  it("a_write_that_never_answers_does_not_hold_up_a_cancel", async () => {
    // A pane whose supervisor stopped reading: the run is still called off when asked.
    vi.mocked(api.ptyWrite).mockReturnValueOnce(new Promise(() => {}));
    const handle = startStepRun(
      { name: "Check", paneId: PANE, cwd: "/proj", steps: [step("true")] },
      ports(),
    );
    await settle();
    expect(api.ptyWrite).toHaveBeenCalled();

    handle.cancel();
    expect(await handle.outcome).toEqual({ kind: "cancelled", at: 0 });
  });

  it("an_abandoned_run_resolves_every_approval_it_created", async () => {
    verdicts.set("terraform apply", askAbout("terraform apply", "req_apply"));

    const handle = startStepRun(
      { name: "Deploy", paneId: PANE, cwd: "/proj", steps: [step("terraform apply")] },
      ports(),
    );
    await settle();
    expect(pending.map((request) => request.id)).toEqual(["req_apply"]);

    handle.cancel();
    const outcome = await handle.outcome;
    await settle();

    expect(outcome).toEqual({ kind: "cancelled", at: 0 });
    // The row is gone from the engine's pending set, which is what the approvals list
    // and the sheet are drawn from. A run that walked away would leave a question on
    // screen about a sequence that is over.
    expect(pending).toEqual([]);
    expect(resolved).toHaveLength(1);
    expect(resolved[0]!.requestId).toBe("req_apply");
    expect(resolved[0]!.outcome.outcome).toBe("deny");
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("a_step_whose_block_never_arrives_times_out_rather_than_hanging", async () => {
    const handle = startStepRun(
      {
        name: "Release",
        paneId: PANE,
        cwd: "/proj",
        steps: [step("cargo test"), step("cargo publish")],
      },
      ports(),
    );
    await settle();
    expect(writes).toEqual(["cargo test\r"]);

    // Nothing ever reports. The pane stays healthy throughout, so the only thing that
    // can end this wait is the bound.
    await vi.advanceTimersByTimeAsync(STEP_BLOCK_TIMEOUT_MS + 1);
    const outcome = await handle.outcome;

    expect(outcome).toEqual({ kind: "timed_out", at: 0, afterMs: STEP_BLOCK_TIMEOUT_MS });
    expect(writes).toEqual(["cargo test\r"]);
    const sentence = describeStepRun(useWorkspace.getState().stepRun!);
    expect(sentence).toContain("may still be running in the pane");
    expect(sentence).toContain("Nothing was killed");
  });

  it("a_step_that_finishes_as_it_is_submitted_is_not_missed", async () => {
    // `true` finishes in the time it takes the shell to read the line. The Block comes
    // back in the same turn the write lands, which is the case that fails if the
    // subscription was asked for and not waited for.
    vi.mocked(api.ptyWrite).mockImplementation(async (_paneId, data) => {
      const text = new TextDecoder().decode(data);
      writes.push(text);
      finishBlock(text.replace("\r", ""));
    });

    const handle = startStepRun(
      { name: "Check", paneId: PANE, cwd: "/proj", steps: [step("true"), step("true 2")] },
      ports(),
    );
    // Well short of the timeout: if the first Block were missed, nothing here would
    // move the run at all and the second step would never be written.
    await vi.advanceTimersByTimeAsync(1000);

    expect(writes).toEqual(["true\r", "true 2\r"]);
    expect(await handle.outcome).toEqual({ kind: "completed" });
  });

  it("a_command_that_ended_before_the_step_was_written_does_not_end_its_wait", async () => {
    // #495: `pwd`'s Block arrives once the step's listener is live, and before its line is
    // written.
    const before = ports();
    const handle = startStepRun(
      { name: "Check", paneId: PANE, cwd: "/proj", steps: [step("true"), step("true 2")] },
      {
        ...before,
        watchBlocks: async (pane, handler) => {
          const unwatch = await before.watchBlocks(pane, handler);
          if (writes.length === 0) finishBlock("pwd");
          return unwatch;
        },
      },
    );
    await settle();
    expect(writes).toEqual(["true\r"]);
    finishBlock("true");
    await settle();
    finishBlock("true 2");

    expect(await handle.outcome).toEqual({ kind: "completed" });
  });

  it("a_command_still_running_when_the_step_was_written_is_not_the_step", async () => {
    // #534: `make test` typed by hand is running; the step writes the same line, and the
    // person's run ends with status 0.
    const typedAt = new Date(Date.now() - 5000).toISOString();
    const handle = startStepRun(
      { name: "Check", paneId: PANE, cwd: "/proj", steps: [step("make test"), step("deploy")] },
      ports(),
    );
    await settle();
    expect(writes).toEqual(["make test\r"]);
    finishBlock("make test", { started_at: typedAt });
    await settle();
    expect(writes).toEqual(["make test\r"]);

    // Nor a manual run of another command that ended before the step, reported late.
    finishBlock("ls", { started_at: typedAt });
    await settle();
    expect(writes).toEqual(["make test\r"]);

    // The step's own run, which the shell starts after the line it was written.
    finishBlock("make test");
    await settle();
    expect(writes).toEqual(["make test\r", "deploy\r"]);
    finishBlock("deploy");
    expect(await handle.outcome).toEqual({ kind: "completed" });
  });

  it("a_step_is_submitted_under_the_dispatch_the_gate_recorded_for_it", async () => {
    // #496: the host tells one trigger's write from another's by this, and not by the line.
    vi.mocked(api.rulesEvaluate).mockResolvedValue({
      decision: { decision: "allow", reason: "No rule matched." },
      expansion: null,
      origin: 0,
    });
    startStepRun({ name: "Check", paneId: PANE, cwd: "/proj", steps: [step("true")] }, ports());
    await settle();

    expect(api.ptyWrite).toHaveBeenCalledWith(BACKEND_PANE, expect.anything(), 0, null);
  });

  it("an_allowed_step_with_no_dispatch_is_not_written_and_the_run_says_so", async () => {
    // #920: without one the host takes the write for a keystroke and checks no directory.
    vi.mocked(api.rulesEvaluate).mockResolvedValue({
      decision: { decision: "allow", reason: "No rule matched." },
      expansion: null,
      origin: null,
    });
    const handle = startStepRun(
      { name: "Check", paneId: PANE, cwd: "/proj", steps: [step("true")] },
      ports(),
    );
    await settle();
    expect(await handle.outcome).toMatchObject({
      kind: "not_decided",
      reason: expect.stringContaining("which directory"),
    });
    expect(writes).toEqual([]);
  });

  it("a_step_is_not_submitted_until_the_one_before_it_has_finished", async () => {
    const handle = startStepRun(
      {
        name: "Release",
        paneId: PANE,
        cwd: "/proj",
        steps: [step("cargo fmt"), step("cargo test")],
      },
      ports(),
    );

    await settle();
    // A minute of a long first step: the second one is still not on the prompt.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(writes).toEqual(["cargo fmt\r"]);
    expect(useWorkspace.getState().stepRun?.at).toBe(0);

    finishBlock("cargo fmt");
    await settle();
    expect(writes).toEqual(["cargo fmt\r", "cargo test\r"]);

    finishBlock("cargo test");
    expect(await handle.outcome).toEqual({ kind: "completed" });

    const run = useWorkspace.getState().stepRun!;
    expect(run.done.map((record) => record.command)).toEqual(["cargo fmt", "cargo test"]);
    expect(describeStepRun(run)).toBe("Release: 2 steps ran, and each one succeeded.");
  });

  it("an_approved_step_is_submitted_and_the_sequence_carries_on", async () => {
    verdicts.set("terraform apply", askAbout("terraform apply", "req_apply"));

    const handle = startStepRun(
      {
        name: "Deploy",
        paneId: PANE,
        cwd: "/proj",
        steps: [step("terraform apply"), step("echo done")],
      },
      ports(),
    );
    await settle();
    expect(writes).toEqual([]);

    await answer("req_apply", { outcome: "approve", scope: { scope: "once" } });
    expect(writes).toEqual(["terraform apply\r"]);

    finishBlock("terraform apply");
    await settle();
    finishBlock("echo done");

    expect(await handle.outcome).toEqual({ kind: "completed" });
    expect(pending).toEqual([]);
  });

  it("an_approved_step_is_submitted_under_the_dispatch_its_approval_recorded", async () => {
    // #306: the host files the approval as this step's dispatch, and the write names it.
    verdicts.set("terraform apply", askAbout("terraform apply", "req_apply"));
    vi.mocked(api.rulesResolve).mockResolvedValueOnce({
      result: "approved",
      command: "terraform apply",
      origin: 7,
    });
    startStepRun(
      { name: "Deploy", paneId: PANE, cwd: "/proj", steps: [step("terraform apply")] },
      ports(),
    );
    await settle();
    await answer("req_apply", { outcome: "approve", scope: { scope: "once" } });

    expect(api.ptyWrite).toHaveBeenCalledWith(BACKEND_PANE, expect.anything(), 7, null);
  });

  it("a_cancelled_confirmation_leaves_the_step_waiting_for_its_answer", async () => {
    // #667: a sensor refusal is no decision, and the request is still pending.
    verdicts.set("terraform apply", askAbout("terraform apply", "req_apply"));
    const handle = startStepRun(
      { name: "Deploy", paneId: PANE, cwd: "/proj", steps: [step("terraform apply")] },
      ports(),
    );
    await settle();
    for (const result of ["unconfirmed", "unavailable", "once_only"]) {
      vi.mocked(api.rulesResolve).mockResolvedValueOnce({ result, command: null });
      await answer("req_apply", { outcome: "approve", scope: { scope: "once" } });
    }
    expect(writes).toEqual([]);

    await answer("req_apply", { outcome: "approve", scope: { scope: "once" } });
    expect(writes).toEqual(["terraform apply\r"]);
    finishBlock("terraform apply");
    expect(await handle.outcome).toEqual({ kind: "completed" });
  });

  it("an_edited_command_is_gated_again_before_it_is_submitted", async () => {
    verdicts.set("rm -rf build", askAbout("rm -rf build", "req_rm"));
    verdicts.set("rm -rf build/tmp", askAbout("rm -rf build/tmp", "req_rm_edited"));

    const handle = startStepRun(
      { name: "Clean", paneId: PANE, cwd: "/proj", steps: [step("rm -rf build")] },
      ports(),
    );
    await settle();

    // An edit is a refusal of one command and a request to run another,
    // so the edited text has to come back through the gate rather than inherit the
    // answer — which is what raises the second question below.
    await answer("req_rm", { outcome: "edit_and_run", command: "rm -rf build/tmp" });
    expect(writes).toEqual([]);
    expect(pending.map((request) => request.id)).toEqual(["req_rm_edited"]);

    await answer("req_rm_edited", { outcome: "approve", scope: { scope: "once" } });
    expect(writes).toEqual(["rm -rf build/tmp\r"]);

    finishBlock("rm -rf build/tmp");
    expect(await handle.outcome).toEqual({ kind: "completed" });
    expect(useWorkspace.getState().stepRun!.done[0]!.command).toBe("rm -rf build/tmp");
  });

  it("a_step_edited_without_end_stops_rather_than_raising_questions_for_ever", async () => {
    // Every evaluation raises a fresh question and every answer edits the command, which
    // is a loop with a person in it: without the cap the run would keep going, and each
    // turn of it puts another row in the pending set.
    let asked = 0;
    vi.mocked(api.rulesEvaluate).mockImplementation(async (command) => {
      asked += 1;
      const decision = askAbout(command, `req_${asked}`);
      if (decision.decision === "require_approval") pending = [...pending, decision.request];
      return { decision, expansion: null, origin: 1 };
    });

    const handle = startStepRun(
      { name: "Clean", paneId: PANE, cwd: "/proj", steps: [step("rm -rf build")] },
      ports(),
    );
    const ended: StepRunOutcome[] = [];
    void handle.outcome.then((outcome) => ended.push(outcome));
    await settle();

    for (let edit = 0; ended.length === 0 && edit < MAX_EDITS_PER_STEP + 4; edit++) {
      const question = pending[pending.length - 1]!;
      await answer(question.id, { outcome: "edit_and_run", command: `rm -rf build/${edit}` });
    }

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(ended[0]?.kind).toBe("not_decided");
    // The cap is where it stopped, rather than something else stopping it earlier.
    expect(asked).toBe(MAX_EDITS_PER_STEP);
    expect(describeStepRun(useWorkspace.getState().stepRun!)).toContain(
      `edited ${MAX_EDITS_PER_STEP} times`,
    );
    // And nothing was left behind in the engine's pending set on the way out.
    expect(pending).toEqual([]);
  });

  it("a_pane_closed_mid_run_stops_the_sequence_instead_of_typing_into_nothing", async () => {
    const handle = startStepRun(
      {
        name: "Release",
        paneId: PANE,
        cwd: "/proj",
        steps: [step("cargo fmt"), step("cargo test")],
      },
      ports(),
    );
    await settle();
    expect(writes).toEqual(["cargo fmt\r"]);

    // The tab was closed while the first step was running. No event says so — the
    // terminal that would have carried one is gone — so the run has to look.
    readiness = { kind: "no-shell" };
    await vi.advanceTimersByTimeAsync(PANE_CHECK_MS);
    const outcome = await handle.outcome;

    expect(outcome.kind).toBe("pane_lost");
    expect(outcome.kind === "pane_lost" && outcome.at).toBe(0);
    expect(writes).toEqual(["cargo fmt\r"]);
  });

  it("a_command_the_run_did_not_submit_stops_it_rather_than_being_counted", async () => {
    const handle = startStepRun(
      {
        name: "Release",
        paneId: PANE,
        cwd: "/proj",
        steps: [step("cargo fmt"), step("cargo test")],
      },
      ports(),
    );
    await settle();

    // Somebody typed in the pane while the sequence had it. Whatever finished, it was
    // not step one, so the pane is no longer doing what the run believes it is.
    finishBlock("git status");
    const outcome = await handle.outcome;

    expect(outcome).toEqual({ kind: "interrupted", at: 0, command: "git status" });
    expect(writes).toEqual(["cargo fmt\r"]);
    expect(describeStepRun(useWorkspace.getState().stepRun!)).toContain("git status");
  });

  it("a_step_its_pane_ran_as_another_command_gives_up_its_dispatch", async () => {
    // #666: `echo ` was left at the prompt, so `pwd` ran as `echo pwd`, and the person's own
    // `pwd` a moment later must not be filed under this step's dispatch.
    vi.mocked(api.rulesEvaluate).mockResolvedValue({
      decision: { decision: "allow", reason: "No rule matched." },
      expansion: null,
      origin: 5,
    });
    const notRun = vi.spyOn(api, "ptyWriteNotRun").mockResolvedValue(undefined);
    const handle = startStepRun(
      { name: "Where", paneId: PANE, cwd: "/proj", steps: [step("pwd")] },
      ports(),
    );
    await settle();
    expect(notRun).not.toHaveBeenCalled();

    finishBlock("echo pwd");
    expect(await handle.outcome).toEqual({ kind: "interrupted", at: 0, command: "echo pwd" });
    expect(notRun).toHaveBeenCalledWith(5);
  });

  it("a_step_is_judged_by_the_first_command_to_start_after_it_not_the_first_to_end", async () => {
    // #689: `echo ` was left at the prompt, so `pwd` ran as `echo pwd`; the person's own `pwd`
    // started after it, and its Block reached the renderer first.
    const handle = startStepRun(
      { name: "Where", paneId: PANE, cwd: "/proj", steps: [step("pwd"), step("echo next")] },
      ports(),
    );
    await settle();
    startBlock("echo pwd");
    startBlock("pwd");
    finishBlock("pwd");
    await settle();
    expect(writes).toEqual(["pwd\r"]);

    finishBlock("echo pwd");
    expect(await handle.outcome).toEqual({ kind: "interrupted", at: 0, command: "echo pwd" });
    expect(writes).toEqual(["pwd\r"]);
  });

  it("a_write_that_fails_stops_the_run_rather_than_taking_the_persons_block", async () => {
    // #696: the host could not write the step; the person then ran the same line.
    vi.mocked(api.ptyWrite).mockRejectedValueOnce({
      code: "pty_write",
      message: "The pane's input queue is full.",
    });
    const handle = startStepRun(
      { name: "Where", paneId: PANE, cwd: "/proj", steps: [step("pwd"), step("echo next")] },
      ports(),
    );
    await settle();
    finishBlock("pwd");

    expect(await handle.outcome).toMatchObject({ kind: "not_decided", at: 0 });
    expect(describeStepRun(useWorkspace.getState().stepRun!)).toContain(
      "The pane's input queue is full.",
    );
    expect(writes).toEqual([]);
  });

  it("a_block_that_arrives_before_a_failed_write_is_answered_does_not_advance", async () => {
    // #696: the person's `pwd` ended while the step's write was still being answered.
    let fail!: (reason: unknown) => void;
    vi.mocked(api.ptyWrite).mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    const handle = startStepRun(
      { name: "Where", paneId: PANE, cwd: "/proj", steps: [step("pwd"), step("echo next")] },
      ports(),
    );
    await settle();
    finishBlock("pwd");
    await settle();
    fail({ code: "pty_write", message: "The pane's input queue is full." });

    expect(await handle.outcome).toMatchObject({ kind: "not_decided", at: 0 });
    expect(writes).toEqual([]);
  });

  it("a_step_with_no_way_to_write_does_not_advance_on_the_persons_block", async () => {
    // Review of #696, P1.5: the pane had no writable target, so nothing was written.
    const handle = startStepRun(
      { name: "Where", paneId: PANE, cwd: "/proj", steps: [step("pwd"), step("echo next")] },
      livePorts({ observe: () => readiness, submit: () => undefined, backendId: () => BACKEND_PANE }),
    );
    await settle();
    finishBlock("pwd");

    expect(await handle.outcome).toMatchObject({ kind: "not_decided", at: 0 });
  });

  describe("a_shell_kept_on_a_host", () => {
    const run = (more: Partial<Parameters<typeof startStepRun>[0]> = {}) =>
      startStepRun(
        { name: "Where", paneId: PANE, cwd: "/proj", steps: [step("pwd\n")], onHost: true, ...more },
        ports(),
      );
    beforeEach(() => {
      readiness = { kind: "unobserved", reason: "tmux runs it.", keptOn: "build" };
    });

    it("takes_one_line_through_the_host_process_and_nothing_says_that_it_ran", async () => {
      const line = vi.spyOn(api, "remoteShellLine").mockImplementation(async (_pane, _line, held) => {
        held("req_1");
        expect(useWorkspace.getState().stepRun?.phase).toBe("waiting");
        return { kind: "typed", host: "build" };
      });
      expect(await run().outcome).toEqual({ kind: "typed", at: 0, host: "build", heard: true });
      expect(line).toHaveBeenCalledWith(BACKEND_PANE, "pwd", expect.any(Function));
      const said = describeStepRun(useWorkspace.getState().stepRun!);
      expect(said).toContain("does not see whether it ran");
      expect(said).not.toContain("succeeded");
      expect(writes).toEqual([]);
      expect(api.rulesEvaluate).not.toHaveBeenCalled();
    });

    it("takes_no_second_step_and_none_whose_caller_did_not_ask_for_a_host", async () => {
      const line = vi.spyOn(api, "remoteShellLine");
      const two = await run({ steps: [step("pwd"), step("ls")] }).outcome;
      expect(two).toMatchObject({ kind: "refused", reason: expect.stringContaining("one line at a time") });
      expect(await run({ onHost: undefined }).outcome).toMatchObject({ kind: "refused" });
      expect(await run({ steps: [step("a\nb")] }).outcome).toMatchObject({ kind: "refused" });
      expect(line).not.toHaveBeenCalled();
      expect(writes).toEqual([]);
    });

    it("called_off_while_it_waits_takes_its_question_back", async () => {
      let end!: (said: api.HostLineEnd) => void;
      vi.spyOn(api, "remoteShellLine").mockImplementation((_pane, _line, held) => {
        held("req_2");
        return new Promise((settle) => (end = settle));
      });
      const handle = run();
      await settle();
      handle.cancel();
      await settle();
      expect(resolved).toEqual([
        { requestId: "req_2", outcome: expect.objectContaining({ outcome: "deny" }) },
      ]);
      end({ kind: "denied", reason: "Taken back." });
      expect(await handle.outcome).toEqual({ kind: "cancelled", at: 0 });
    });
  });

  it("a_step_cancelled_before_its_write_is_answered_still_gives_up_its_dispatch", async () => {
    // Review of #696, P1.1: `echo pwd` came first, the person cancelled, then the write's
    // answer said it went through.
    vi.mocked(api.rulesEvaluate).mockResolvedValue({
      decision: { decision: "allow", reason: "No rule matched." },
      expansion: null,
      origin: 5,
    });
    const notRun = vi.spyOn(api, "ptyWriteNotRun").mockResolvedValue(undefined);
    let wrote!: () => void;
    vi.mocked(api.ptyWrite).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        wrote = resolve;
      }),
    );
    const handle = startStepRun(
      { name: "Where", paneId: PANE, cwd: "/proj", steps: [step("pwd")] },
      ports(),
    );
    await settle();
    finishBlock("echo pwd");
    handle.cancel();
    expect(await handle.outcome).toEqual({ kind: "cancelled", at: 0 });

    wrote();
    await settle();
    expect(notRun).toHaveBeenCalledWith(5);
  });

  it("a_trigger_whose_write_is_never_answered_times_out_after_its_block", async () => {
    // #696: the Block arrived, the host's answer to the write never did.
    vi.mocked(api.ptyWrite).mockReturnValueOnce(new Promise(() => {}));
    const handle = startStepRun(
      { name: "Check", paneId: PANE, cwd: "/proj", steps: [step("true")], triggerMatch: 3 },
      ports(),
    );
    await settle();
    finishBlock("true");
    await vi.advanceTimersByTimeAsync(STEP_BLOCK_TIMEOUT_MS + 1);

    expect(await handle.outcome).toEqual({
      kind: "timed_out",
      at: 0,
      afterMs: STEP_BLOCK_TIMEOUT_MS,
    });
  });

  it("a_block_that_cannot_say_whether_it_succeeded_stops_the_sequence", async () => {
    const handle = startStepRun(
      {
        name: "Release",
        paneId: PANE,
        cwd: "/proj",
        steps: [step("cargo fmt"), step("cargo test")],
      },
      ports(),
    );
    await settle();

    // A Block closed without an exit status — the shell was killed, or the pane's
    // session ended under it. Reading that as success would submit the next step on
    // the strength of not knowing.
    finishBlock("cargo fmt", { status: "unknown", exit_code: null });
    const outcome = await handle.outcome;

    expect(outcome).toEqual({ kind: "failed", at: 0, status: "unknown", exitCode: null });
    expect(describeStepRun(useWorkspace.getState().stepRun!)).toContain(
      "Tervin could not tell whether it succeeded",
    );
  });

  it("a_gate_that_cannot_answer_submits_nothing", async () => {
    vi.mocked(api.rulesEvaluate).mockRejectedValue(new Error("the host went away"));

    const handle = startStepRun(
      { name: "Release", paneId: PANE, cwd: "/proj", steps: [step("cargo fmt")] },
      ports(),
    );
    const outcome = await handle.outcome;

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(outcome.kind).toBe("not_decided");
    expect(outcome.kind === "not_decided" && outcome.reason).toContain("the host went away");
  });

  it("an_answer_this_build_does_not_recognise_is_named_rather_than_guessed_at", async () => {
    verdicts.set("terraform apply", askAbout("terraform apply", "req_apply"));
    vi.mocked(api.rulesResolve).mockResolvedValue({ result: "deferred", command: null });

    const handle = startStepRun(
      { name: "Deploy", paneId: PANE, cwd: "/proj", steps: [step("terraform apply")] },
      ports(),
    );
    await settle();
    await answer("req_apply", { outcome: "approve", scope: { scope: "once" } });
    const outcome = await handle.outcome;

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(outcome.kind).toBe("not_decided");
    expect(outcome.kind === "not_decided" && outcome.reason).toContain("deferred");
  });
});

/**
 * Who a step asks Tervin Rules as, held up by the one fact it rests on.
 *
 * A step identifies itself as {@link api.rulesEvaluate}'s null `trigger` — the user — and
 * docs/ARCHITECTURE.md carries the argument for why that is right rather than lazy: the
 * consent for a sequence is given over every line at once, in a surface that lists them,
 * which is the same argument that lets this module append a carriage return at all. The
 * person who read the list and pressed Run is who is asking for step three.
 *
 * That argument has exactly one load-bearing premise, and until this test it was a
 * sentence in a document: **a caller that does not set `trigger` is a caller a person
 * pressed.** Nothing enforced it. A fifth call site added by something running unattended
 * would ask the gate as the user, put "You" on the approval sheet, and file its commands
 * in the ledger under `human` — three wrong answers, none of them visible, and no test
 * red. That is the failure mode `origin.rs` exists to prevent for the other two
 * unattended routes, arriving through the route nobody looked at.
 *
 * So this is set equality against a table, in the shape `empty.dom.test.tsx` uses for
 * components: a new caller cannot be added without landing here, and whoever adds it has
 * to say which of the two kinds it is. Nothing about a call site can prove a person
 * pressed anything — that is a claim about a button in a surface, and it is made here in
 * prose beside each row rather than implied by a scan.
 */
describe("who a sequence asks Tervin Rules as", () => {
  /**
   * The three callers of `startStepRun`, and how each one's consent was given.
   *
   * `trigger` is what the caller passes to Tervin Rules: false is the user, true is a
   * name the host renders into an actor of its own. The prose is the claim — it is what
   * a reviewer checks by opening the file, and it is why a row cannot be added by
   * pasting one.
   */
  const CALLERS: { file: string; trigger: boolean; consent: string }[] = [
    {
      file: "components/Workflows.tsx",
      trigger: false,
      consent: "`start` runs from the Run button under a workflow's listed steps.",
    },
    {
      file: "components/Notebook.tsx",
      trigger: false,
      consent:
        "A cell's Run button, and the cell is re-read from the screen first — a file " +
        "that changed under the document refuses rather than submits.",
    },
    {
      file: "surfaces/settings/hostplugins.tsx",
      trigger: false,
      consent:
        "Install on a host: the Run button under every line of the sequence, which " +
        "`lib/hostinstall.ts` composed from another host's listing (spec 004, US4).",
    },
    {
      file: "components/CommandFileSheet.tsx",
      trigger: false,
      consent:
        "Run on a `.command` file opened from Finder, under the whole of its text and the " +
        "one line submitted (#985). The host reads the file again before the write.",
    },
    {
      file: "components/templatestart.ts",
      trigger: false,
      consent:
        "Open on a tab template (#982), under every command of every pane in every window with " +
        "the answers in it. One run for each pane, submitting the line that was drawn.",
    },
    // A fourth was here until phase 2b: the Tasks surface's workflow listing, with the
    // same Run button under the same lines. The surface is retired and the caller left
    // with it, which is a row leaving this table rather than a rule changing.
    {
      file: "lib/triggers.ts",
      trigger: true,
      consent:
        "The one caller with nobody at the keyboard: a matched line of output, so it " +
        "passes the trigger's name and the host builds `ActionContext::trigger` from it.",
    },
  ];

  /** Every shipping `.ts`/`.tsx` under `ui/src`, relative to it. Tests are not callers. */
  function shipping(dir: string, at = ""): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const here = at ? `${at}/${entry.name}` : entry.name;
      if (entry.isDirectory()) return shipping(join(dir, entry.name), here);
      if (!/\.tsx?$/.test(entry.name)) return [];
      // `.test.ts`, `.test.tsx`, and this file. A test may start a run; it is not a
      // route a user or a trigger can reach.
      if (/\.test\.tsx?$/.test(entry.name)) return [];
      return [here];
    });
  }

  /**
   * The text of one `startStepRun(...)` call, parenthesis-balanced.
   *
   * Balanced rather than "up to the next `)`", because every one of these calls holds a
   * nested call — `livePorts(...)`, `plan.steps.map(...)` — and a scan that stopped at
   * the first close would read the request object of one caller and the ports of none.
   */
  function callArguments(text: string, from: number): string {
    let depth = 0;
    for (let at = from; at < text.length; at += 1) {
      if (text[at] === "(") depth += 1;
      else if (text[at] === ")") {
        depth -= 1;
        if (depth === 0) return text.slice(from, at + 1);
      }
    }
    throw new Error("a `startStepRun(` call in this tree has no closing parenthesis");
  }

  const UI_SRC = join(new URL("./", import.meta.url).pathname, "..");
  /** Every file that calls `startStepRun`, and the arguments each call was given. */
  const CALLS = new Map(
    shipping(UI_SRC)
      // `lib/steprunner.ts` declares it. `export function startStepRun(` matches the same
      // search, and the declaration is not a route in.
      .filter((file) => file !== "lib/steprunner.ts")
      .map((file) => [file, readFileSync(join(UI_SRC, file), "utf8")] as const)
      .filter(([, text]) => text.includes("startStepRun("))
      .map(([file, text]) => [
        file,
        [...text.matchAll(/startStepRun\(/g)].map((match) =>
          callArguments(text, match.index + "startStepRun".length),
        ),
      ]),
  );

  it("every_sequence_a_person_did_not_start_names_who_did", () => {
    expect([...CALLS.keys()].sort(), "the callers of `startStepRun` in ui/src").toEqual(
      CALLERS.map((caller) => caller.file).sort(),
    );

    for (const caller of CALLERS) {
      for (const call of CALLS.get(caller.file) ?? []) {
        // `trigger:` inside the request object, which is the whole of what decides the
        // actor: `rules_evaluate` builds `ActionContext::trigger` from a name and
        // `ActionContext::user` from its absence. A caller that started passing one, or
        // stopped, has changed which actor its commands are gated and recorded under.
        expect(
          /\btrigger:/.test(call),
          `${caller.file} — ${caller.consent}`,
        ).toBe(caller.trigger);
      }
    }
  });

  it("a_step_a_person_asked_for_is_put_to_the_gate_as_that_person", async () => {
    // The claim itself, over the real `livePorts` wiring rather than read out of a file:
    // a run started without a trigger reaches `rules_evaluate` with a null name, which is
    // what makes the audit actor `user`, the approval sheet say "You", and the ledger row
    // `human`. A build that started passing a name here would change all three at once.
    //
    // The fourth argument is the other half of the same call and deliberately not the
    // same fact: `sequence` says this module will submit the line, so the host records
    // the decision and the ledger Run can name the gate it passed. A build that stopped
    // passing it would put `Gate::Ungated` back beside a command Tervin enforceably
    // allowed, with nothing on screen and no other test red.
    const handle = startStepRun(
      { name: "Release", paneId: PANE, cwd: "/proj", steps: [step("cargo fmt")] },
      ports(),
    );
    await settle();
    finishBlock("cargo fmt");
    await handle.outcome;

    expect(api.rulesEvaluate).toHaveBeenCalledWith("cargo fmt", "/proj", null, true, BACKEND_PANE);
  });
});
