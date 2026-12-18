/**
 * Starting a Thread from a match, with the matched command's output attached.
 *
 * The real dispatcher, the real store and the real `block://finished` payload; what
 * stands in for the outside world is the Tauri boundary, stubbed where `triggers.test.ts`
 * stubs it — `api.on`, `api.blockOutput`, `api.threadStart`, `api.threadInfo`. The ports
 * are built here the way `App.tsx` builds them, so the subscription under test is the
 * subscription the product makes and the notices land on the real notice rail.
 *
 * ## What this file can and cannot claim
 *
 * It can claim the thing the honesty rule turns on: **that nothing reaches
 * `threadStart` unless a trigger asked for it in the form that attaches output**, that
 * what is attached is what the host returned for that Block and nothing else, and that
 * every case where nothing is started says which trigger and why.
 *
 * It cannot claim that the object it sends is a valid `Attachment::Block`, which is
 * `crates/tervin-app`'s `attachment_contract` — the same literal, put through the
 * `Deserialize` the command uses — nor that the timeline names it, which is
 * `threadpanel.attached.dom.test.tsx`. What an adapter does with an attachment on the
 * wire is `crates/agent-runtime`'s.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { useWorkspace } from "./store";
import {
  forgetTriggerRuns,
  MAX_ATTACHED_OUTPUT_CHARS,
  startTriggerThreads,
  TRIGGER_BLOCK_WAIT_MS,
  TRIGGER_THREAD_COOLDOWN_MS,
  watchFinishedBlocks,
  type TriggerThreadPorts,
} from "./triggers";

const BLOCK = "block_cargo_test";

/** Backend event subscriptions, so a Block can be delivered the way the host does. */
let subscriptions: { event: string; handler: (payload: unknown) => void }[];
/** What `block_output` answers for the Block under test. */
let output: string;
/** Set to make reading a Block's output fail, which is a case that must send nothing. */
let outputThrows: Error | null;
/** Set to make the host refuse to start a Thread. */
let startThrows: Error | null;
/** Every `thread_start` request, so what was sent — and what was not — is assertable. */
let requests: api.ThreadStartRequest[];

/**
 * The product's wiring, copied from `App.tsx` rather than reduced.
 *
 * The point of the copy is that the event name, the payload shape and the store write
 * are the real ones: a test whose ports resolved a Block from a local variable would
 * pass with the subscription filtering on the wrong field.
 */
const ports = (): TriggerThreadPorts => ({
  onBlockFinished: (handler) => api.on<api.BlockSummary>("block://finished", handler),
  blockOutput: (blockId) => api.blockOutput(blockId),
  startThread: (request) => api.threadStart(request),
  registerThread: (started, title) => {
    useWorkspace.getState().upsertThread({
      id: started.thread_id,
      profileId: started.profile_id,
      runtimeId: started.runtime_id,
      title,
      state: "starting",
      events: [],
      capabilities: started.capabilities,
      permissions: started.permissions,
      info: null,
      placement: started.placement,
    });
    void useWorkspace.getState().refreshThreadInfo(started.thread_id);
  },
  say: (text) => useWorkspace.getState().pushNotice(text),
  // The product's own clock. Vitest's fake timers move `Date` as well, so advancing a
  // wait advances the cooldown with it — which is what happens in the product too.
  now: () => Date.now(),
});

beforeEach(() => {
  // The wait for a Block is on a timer, so the clock is the test's.
  vi.useFakeTimers();

  subscriptions = [];
  output = "error[E0308]: mismatched types\ntest result: FAILED. 23 passed; 1 failed\n";
  outputThrows = null;
  startThrows = null;
  requests = [];
  // What each trigger is in the middle of outlives any component, so it has to be
  // cleared or one test's wait becomes the next one's silence.
  forgetTriggerRuns();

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

  vi.spyOn(api, "blockOutput").mockImplementation(async () => {
    if (outputThrows) throw outputThrows;
    return output;
  });

  vi.spyOn(api, "threadStart").mockImplementation(async (request) => {
    requests.push(request);
    if (startThrows) throw startThrows;
    return {
      thread_id: `thr_${requests.length}`,
      profile_id: "p_claude",
      runtime_id: "claude-code",
      capabilities: {} as api.Capabilities,
      permissions: {} as api.PermissionState,
      placement: {
        kind: "isolated",
        tier: "worktree" as const,
        worktree: {
          path: "/proj/.tervin/worktrees/thr",
          cwd: "/proj/.tervin/worktrees/thr",
          repo: "/proj",
          branch: "tervin/thr",
        },
      },
      attachment_notices: [],
    };
  });

  // Null is the registry answering that it holds no such session, which is the honest
  // answer with no host behind this file.
  vi.spyOn(api, "threadInfo").mockResolvedValue(null);

  useWorkspace.setState({ notices: [], threads: {}, activeThreadId: null });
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
    paneId: "backend_pane",
    blockId: BLOCK,
    triggerId: "t_rust_error",
    triggerName: "Rust error",
    line: 12,
    text: "error[E0308]: mismatched types",
    // False throughout this file: what the rail says about a match is
    // `triggers.notice.test.ts`, and every sentence asserted here is one this path wrote
    // about a Thread.
    notify: false,
    run: [],
    startThread: [{ prompt: "This build failed. Find the cause.", attachOutput: true }],
    withheld: null,
    match: null,
    project: null,
    ...over,
  };
}

/** A Block finishing, in the shape and on the event the host actually sends. */
function finishBlock(over: Partial<api.BlockSummary> = {}): void {
  const block: api.BlockSummary = {
    id: BLOCK,
    pane_id: "backend_pane",
    thread_id: null,
    command: "cargo test",
    cwd: "/proj/crates/block-engine",
    host: "local",
    project: "proj",
    started_at: "2026-08-12T09:30:00.000Z",
    duration_ms: 4200,
    exit_code: 101,
    status: "failed",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 0,
    output_truncated: false,
    git_branch: "v1",
    error_count: 1,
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

const notices = () => useWorkspace.getState().notices;
const attachments = (request: api.ThreadStartRequest) =>
  (request.attachments ?? []) as Record<string, unknown>[];

describe("a trigger that asks to start a Thread with the output attached", () => {
  it("another_projects_trigger_at_the_same_place_is_not_held_back_by_this_one", async () => {
    // #491.
    const here = { triggerId: "project:triggers.toml#0", project: "a" };
    const outcome = startTriggerThreads(fired(here), ports());
    if (outcome.kind !== "waiting") throw new Error(`expected a wait, got ${outcome.kind}`);
    await settle();
    finishBlock();
    await outcome.done;

    expect(startTriggerThreads(fired(here), ports())).toMatchObject({ reason: "cooling" });
    const there = startTriggerThreads(fired({ ...here, project: "b" }), ports());
    expect(there.kind).toBe("waiting");
  });

  it("a_failing_command_becomes_a_thread_carrying_that_block_s_own_output", async () => {
    // Somebody is reading a Thread while this happens, which is the case the store's
    // selection rule has to survive.
    useWorkspace.setState({ activeThreadId: "thr_the_user_is_reading" });

    const outcome = startTriggerThreads(fired({ match: 3 }), ports());
    if (outcome.kind !== "waiting") throw new Error(`expected a wait, got ${outcome.kind}`);
    expect(outcome.blockId).toBe(BLOCK);
    await settle();

    finishBlock();
    const results = await outcome.done;

    expect(api.threadStart).toHaveBeenCalledTimes(1);
    expect(results).toEqual([{ kind: "started", threadId: "thr_1" }]);

    const request = requests[0]!;
    // The trigger author's own words, unedited: nothing here composes a prompt.
    expect(request.prompt).toBe("This build failed. Find the cause.");
    // Exactly one attachment, in the shape `Attachment::Block` deserialises from, and
    // its output is what the host returned for *this* Block rather than the matched
    // line, the pane's scrollback, or anything else that was lying around.
    expect(attachments(request)).toEqual([
      {
        kind: "block",
        block_id: BLOCK,
        command: "cargo test",
        output,
      },
    ]);
    expect(api.blockOutput).toHaveBeenCalledWith(BLOCK);
    // The Block's directory, which is where the command that failed ran — not the
    // pane's, which a `cd` between the command and this call would have moved.
    expect(request.cwd).toBe("/proj/crates/block-engine");
    // Absent, which means a checkout of the Thread's own: an agent nobody asked for
    // must not be editing the files the person at the keyboard is looking at.
    expect(request.share_worktree).toBeUndefined();
    // So the host can refuse it, if the trigger was taken back while this waited.
    expect(request.trigger_match).toBe(3);

    // Findable rather than only started, and named for the trigger that started it: a
    // Thread that appeared without anyone asking has to be accountable in the Deck.
    const thread = useWorkspace.getState().threads["thr_1"];
    expect(thread?.title).toBe("Trigger “Rust error”: This build failed. Find the cause.");
    // And it does not take the selection off the Thread somebody is reading: a build
    // failing in another tab is not a reason to move what is on screen. `upsertThread`
    // fills an *empty* selection, which is a workspace with nothing to displace.
    expect(useWorkspace.getState().activeThreadId).toBe("thr_the_user_is_reading");
    expect(notices().join("\n")).toContain(
      "Trigger “Rust error” started a Thread with the output of `cargo test` attached.",
    );
  });

  it("sends_nothing_at_all_until_the_command_it_matched_in_has_finished", async () => {
    // The window a dispatcher that attached the matched line and started immediately
    // would be indistinguishable in. A Block's output does not exist while the command
    // is still printing, so there is nothing here that could honestly be sent yet.
    const outcome = startTriggerThreads(fired(), ports());
    expect(outcome.kind).toBe("waiting");
    await settle();

    expect(api.threadStart).not.toHaveBeenCalled();
    expect(api.blockOutput).not.toHaveBeenCalled();
    expect(useWorkspace.getState().threads).toEqual({});
  });

  it("still_sees_a_block_that_closes_in_the_same_turn_as_the_line_that_matched", async () => {
    // The `^FAILED \(` case, and the reason it is the interesting one: the
    // line it matches is the *last* line `python3 -m unittest` prints, and
    // `finish_command` flushes the trigger scanner before closing the Block — so
    // `trigger://fired` and that Block's `block://finished` are one thread spawn and one
    // SQLite write apart. Subscribing when the wait began put a full IPC round trip
    // against that gap and lost every one of those Blocks; ten minutes later the trigger
    // said the command it matched in had not finished, which never happened.
    //
    // One subscription for the session, made at startup, is what makes this a wait
    // registered synchronously against a listener that is already live.
    const watching = watchFinishedBlocks(ports());
    await settle();
    await watching;

    const outcome = startTriggerThreads(fired(), ports());
    if (outcome.kind !== "waiting") throw new Error(`expected a wait, got ${outcome.kind}`);
    // In the same turn, with nothing in between that a subscription could be made in.
    finishBlock();

    expect(await outcome.done).toEqual([{ kind: "started", threadId: "thr_1" }]);
    expect(api.threadStart).toHaveBeenCalledTimes(1);
  });

  it("starts_one_thread_for_the_command_however_many_of_its_lines_matched", async () => {
    // Every line of a failing build matches a trigger on `error`, and every one of them
    // arrives here. One Thread per command is the claim; one per line would be a
    // hundred agents on one failure, each with the same log attached.
    const first = startTriggerThreads(fired(), ports());
    if (first.kind !== "waiting") throw new Error(`expected a wait, got ${first.kind}`);
    await settle();

    for (let i = 0; i < 50; i++) {
      expect(startTriggerThreads(fired({ line: 13 + i }), ports())).toEqual({
        kind: "refused",
        reason: "already_waiting",
      });
    }
    // Said once for the reason, not once per held-back line — the flood is the thing
    // being prevented, and a notice per match would be the same flood one layer up.
    expect(notices().filter((n) => n.includes("matched again while"))).toHaveLength(1);

    finishBlock();
    await first.done;
    expect(api.threadStart).toHaveBeenCalledTimes(1);
  });

  it("treats_a_second_pane_s_failure_as_a_second_task_rather_than_a_repeat", async () => {
    // Two builds failing at once is two things to look at. A guard keyed on the trigger
    // rather than on the Block would answer the second with "already waiting", which is
    // both wrong and unhelpfully worded: it is not the same command.
    const first = startTriggerThreads(fired(), ports());
    const second = startTriggerThreads(
      fired({ paneId: "backend_other", blockId: "block_cargo_build" }),
      ports(),
    );
    if (first.kind !== "waiting" || second.kind !== "waiting") {
      throw new Error("expected both to wait");
    }
    await settle();

    finishBlock();
    finishBlock({ id: "block_cargo_build", command: "cargo build", pane_id: "backend_other" });
    await Promise.all([first.done, second.done]);

    expect(requests).toHaveLength(2);
    expect(attachments(requests[0]!)[0]!.block_id).toBe(BLOCK);
    expect(attachments(requests[1]!)[0]!.block_id).toBe("block_cargo_build");
  });

  it("does_not_start_a_second_thread_while_the_first_one_is_launching", async () => {
    // #535: the cooldown starts as the launch is asked for, and not only once it ends.
    let launched!: () => void;
    vi.mocked(api.threadStart).mockImplementationOnce(async (request) => {
      requests.push(request);
      await new Promise<void>((resolve) => (launched = resolve));
      throw new Error("never mind");
    });
    const first = startTriggerThreads(fired(), ports());
    if (first.kind !== "waiting") throw new Error(`expected a wait, got ${first.kind}`);
    await settle();
    finishBlock();
    await settle();
    expect(requests).toHaveLength(1);

    expect(
      startTriggerThreads(fired({ paneId: "backend_other", blockId: "block_2" }), ports()),
    ).toEqual({ kind: "refused", reason: "cooling" });
    launched();
    await first.done;
    expect(requests).toHaveLength(1);
  });

  it("does_not_start_another_thread_within_a_minute_of_the_last_one", async () => {
    // `for i in {1..100}; do make; done` is one line to write and a hundred Blocks. The
    // per-command guard does not see them as related, so without this each one is an
    // agent process, a worktree and an invoice, started while nobody was looking.
    const first = startTriggerThreads(fired(), ports());
    if (first.kind !== "waiting") throw new Error(`expected a wait, got ${first.kind}`);
    await settle();
    finishBlock();
    await first.done;
    expect(api.threadStart).toHaveBeenCalledTimes(1);

    // The next iteration's Block, failing the same way a second later.
    await vi.advanceTimersByTimeAsync(1000);
    expect(startTriggerThreads(fired({ blockId: "block_2" }), ports())).toEqual({
      kind: "refused",
      reason: "cooling",
    });
    expect(api.threadStart).toHaveBeenCalledTimes(1);
    // Said, rather than a trigger that appears to have stopped working.
    expect(notices().join("\n")).toContain("did not start another for this command");

    // A cooldown and not a one-shot: the same trigger starts a Thread on the next
    // failure a person actually looks at, which is the whole point of having written it.
    await vi.advanceTimersByTimeAsync(TRIGGER_THREAD_COOLDOWN_MS);
    const later = startTriggerThreads(fired({ blockId: "block_3" }), ports());
    if (later.kind !== "waiting") throw new Error(`expected a wait, got ${later.kind}`);
    await settle();
    finishBlock({ id: "block_3" });
    await later.done;
    expect(api.threadStart).toHaveBeenCalledTimes(2);
  });
});

describe("a trigger that did not ask for the output", () => {
  it("starts_nothing_sends_nothing_and_names_the_trigger_that_asked", async () => {
    // The consent question, and the whole reason this action has an opt-in at all.
    // `attach_output: false` is a refusal rather than a quieter version of the same
    // thing: a Thread with no failure in it is a different claim under the same name.
    const outcome = startTriggerThreads(
      fired({
        startThread: [{ prompt: "Have a look at this.", attachOutput: false }],
      }),
      ports(),
    );

    expect(outcome).toEqual({ kind: "refused", reason: "not_attached" });
    await settle();
    finishBlock();
    await settle();

    expect(api.threadStart).not.toHaveBeenCalled();
    expect(api.blockOutput).not.toHaveBeenCalled();
    // Named, so it is a refusal somebody can act on rather than a trigger that appears
    // to do nothing.
    const said = notices().find((n) => n.includes("Rust error")) ?? "";
    expect(said).toContain("does not ask to attach the output");
    expect(said).toContain("nothing left this machine");
  });

  it("refuses_only_the_action_that_did_not_ask_when_a_trigger_asks_twice", async () => {
    // Nothing stops a trigger naming `start_thread` twice, and the two answers are
    // independent. Dropping the opted-out one on the floor would make the refusal
    // unattributable; dropping the opted-in one would refuse a trigger that consented.
    const both = {
      startThread: [
        { prompt: "Have a look at this.", attachOutput: false },
        { prompt: "This build failed. Find the cause.", attachOutput: true },
      ],
    };
    const outcome = startTriggerThreads(fired(both), ports());
    if (outcome.kind !== "waiting") throw new Error(`expected a wait, got ${outcome.kind}`);
    await settle();

    // Two more lines of the same build, each of which has two things wrong with it: an
    // action that did not ask, and a wait already running. Both are worth saying once
    // and neither is worth saying per line.
    startTriggerThreads(fired(both), ports());
    startTriggerThreads(fired(both), ports());

    finishBlock();
    await outcome.done;

    expect(requests).toHaveLength(1);
    expect(requests[0]!.prompt).toBe("This build failed. Find the cause.");
    expect(notices().filter((n) => n.includes("does not ask to attach"))).toHaveLength(1);
    expect(notices().filter((n) => n.includes("matched again while"))).toHaveLength(1);
  });
});

describe("a match with no Block", () => {
  it("has_no_output_to_attach_so_it_refuses_by_name_instead_of_sending_the_line", async () => {
    // The `ssh build-server` pane, and any pane whose shell has no Tervin integration.
    // Attaching the matched line instead would be a smaller claim wearing the same
    // label — one line is what pointed at the failure, not the failure.
    const outcome = startTriggerThreads(fired({ blockId: null, line: null }), ports());

    expect(outcome).toEqual({ kind: "refused", reason: "no_block" });
    await settle();

    expect(api.threadStart).not.toHaveBeenCalled();
    expect(api.blockOutput).not.toHaveBeenCalled();
    const said = notices().find((n) => n.includes("Rust error")) ?? "";
    expect(said).toContain("no command boundary");
    expect(said).toContain("no Thread was started");
  });
});

describe("output too long to attach whole", () => {
  it("cuts_it_and_says_so_in_the_prompt_rather_than_trimming_in_silence", async () => {
    // An agent reading a truncated log cannot tell that it is truncated, and would
    // answer confidently about a build it had only seen the end of.
    const dropped = 500;
    output = "x".repeat(MAX_ATTACHED_OUTPUT_CHARS + dropped - 20) + "test result: FAILED.";

    const outcome = startTriggerThreads(fired(), ports());
    if (outcome.kind !== "waiting") throw new Error(`expected a wait, got ${outcome.kind}`);
    await settle();
    finishBlock();
    await outcome.done;

    const request = requests[0]!;
    const attached = attachments(request)[0]!.output as string;
    expect(attached).toHaveLength(MAX_ATTACHED_OUTPUT_CHARS);
    // The end of the output, because a command finishes with what it concluded.
    expect(attached.endsWith("test result: FAILED.")).toBe(true);

    // The author's prompt first, then the statement about the attachment — a fact about
    // what was sent, never an instruction added to their words.
    expect(request.prompt.startsWith("This build failed. Find the cause.")).toBe(true);
    expect(request.prompt).toContain(`the last ${MAX_ATTACHED_OUTPUT_CHARS} characters`);
    expect(request.prompt).toContain(`the first ${dropped} are not included`);
  });

  it("does_not_cut_a_character_in_half_to_hit_the_cap_exactly", async () => {
    // The cap counts code units, and a character outside the basic plane is two of
    // them — an emoji in a test name, a CJK extension character in a path. Cutting
    // between the halves leaves a lone surrogate, which is not valid UTF-8 and does not
    // survive the crossing into Rust. Arranged so the cut lands exactly there.
    const tail = "b".repeat(MAX_ATTACHED_OUTPUT_CHARS - 1);
    output = `${"a".repeat(10)}🙂${tail}`;

    const outcome = startTriggerThreads(fired(), ports());
    if (outcome.kind !== "waiting") throw new Error(`expected a wait, got ${outcome.kind}`);
    await settle();
    finishBlock();
    await outcome.done;

    const attached = attachments(requests[0]!)[0]!.output as string;
    // One code unit under the cap, and that unit is the one that would have been half a
    // character. The whole emoji is dropped rather than half of it kept.
    expect(attached).toBe(tail);
    expect(attached.charCodeAt(0)).toBe("b".charCodeAt(0));
    // And the prompt states the numbers that are true of what was sent, not the ones
    // the cap would have produced.
    expect(requests[0]!.prompt).toContain(
      `the last ${MAX_ATTACHED_OUTPUT_CHARS - 1} characters`,
    );
    expect(requests[0]!.prompt).toContain("the first 12 are not included");
  });

  it("says_nothing_about_cutting_when_the_whole_of_it_was_attached", async () => {
    const outcome = startTriggerThreads(fired(), ports());
    if (outcome.kind !== "waiting") throw new Error(`expected a wait, got ${outcome.kind}`);
    await settle();
    finishBlock();
    await outcome.done;

    expect(requests[0]!.prompt).toBe("This build failed. Find the cause.");
  });
});

describe("a wait that does not end the way it should", () => {
  it("gives_up_on_a_command_that_never_finishes_and_says_what_it_saw", async () => {
    // A dev server that printed one error line and stayed up. The Block never closes,
    // and a wait with no bound would hold this trigger for the rest of the session —
    // which is a trigger that looks switched off with nothing on screen saying so.
    const outcome = startTriggerThreads(fired(), ports());
    if (outcome.kind !== "waiting") throw new Error(`expected a wait, got ${outcome.kind}`);
    await settle();

    await vi.advanceTimersByTimeAsync(TRIGGER_BLOCK_WAIT_MS);
    const results = await outcome.done;

    expect(api.threadStart).not.toHaveBeenCalled();
    expect(results[0]!.kind).toBe("gave_up");
    // What Tervin observed, rather than a claim about the command: it says it did not
    // see the command finish, not that the command never finished.
    const said = notices().find((n) => n.includes("did not see")) ?? "";
    expect(said).toContain("Rust error");
    expect(said).toContain("nothing was sent");

    // And the trigger is free again: the guard let go, so the next failing build starts
    // a Thread the way the first one should have.
    await vi.advanceTimersByTimeAsync(TRIGGER_THREAD_COOLDOWN_MS);
    const again = startTriggerThreads(fired(), ports());
    expect(again.kind).toBe("waiting");
  });

  it("says_so_and_sends_nothing_when_the_output_cannot_be_read_back", async () => {
    outputThrows = new Error("the block is not in this machine's history");

    const outcome = startTriggerThreads(fired(), ports());
    if (outcome.kind !== "waiting") throw new Error(`expected a wait, got ${outcome.kind}`);
    await settle();
    finishBlock();
    const results = await outcome.done;

    // A Thread started from the prompt alone would be the action the user did not ask
    // for, wearing the name of the one they did.
    expect(api.threadStart).not.toHaveBeenCalled();
    expect(results[0]!.kind).toBe("gave_up");
    expect(notices().join("\n")).toContain("could not read the output of `cargo test`");
  });

  it("lets_go_of_the_guard_when_the_host_refuses_to_start_the_thread", async () => {
    startThrows = new Error("no agent profile is configured");

    const outcome = startTriggerThreads(fired(), ports());
    if (outcome.kind !== "waiting") throw new Error(`expected a wait, got ${outcome.kind}`);
    await settle();
    finishBlock();
    const results = await outcome.done;

    expect(results[0]!.kind).toBe("gave_up");
    expect(useWorkspace.getState().threads).toEqual({});
    expect(notices().join("\n")).toContain("could not start a Thread for `cargo test`");

    // Released rather than left set, for the reason the run path's guard is: a guard
    // that never lets go is a trigger that has been switched off without saying so. The
    // cooldown still applies — whatever refused the first one will refuse the next, and
    // hammering it is not a diagnosis — so the wait is for that and not for the guard.
    startThrows = null;
    await vi.advanceTimersByTimeAsync(TRIGGER_THREAD_COOLDOWN_MS);
    const again = startTriggerThreads(fired(), ports());
    if (again.kind !== "waiting") throw new Error(`expected a wait, got ${again.kind}`);
    await settle();
    finishBlock();
    await again.done;
    expect(api.threadStart).toHaveBeenCalledTimes(2);
  });
});

describe("a trigger that asks for no Thread at all", () => {
  it("reaches_no_subscription_no_read_and_no_start", async () => {
    // Nearly every trigger, and this runs once per matched line — a matched line can be
    // every line of a build log, so it must cost a length check and nothing else.
    expect(startTriggerThreads(fired({ startThread: [] }), ports())).toEqual({
      kind: "nothing_to_start",
    });
    await settle();

    expect(api.on).not.toHaveBeenCalled();
    expect(api.blockOutput).not.toHaveBeenCalled();
    expect(api.threadStart).not.toHaveBeenCalled();
    expect(notices()).toEqual([]);
  });
});
