/**
 * What a trigger reads as, in the one place both screens that draw one read it from.
 *
 * Settings → Triggers is the editor and the Tasks surface is where a trigger is watched,
 * and both of them turn an `api.Trigger` into words. Until this slice each had its own
 * copy of that — well, one did, and the second was about to be written. Two copies of a
 * sentence about what a trigger *does* is not a duplication problem: two of the five
 * actions can be asked for and not carried out, so a copy that forgot to mark one would
 * be the interface claiming a capability on one screen and denying it on the other, with
 * nothing able to say which was right.
 *
 * So every variant of `api.TriggerAction` is asserted here by name, including the two
 * that are marked, and the standing words are asserted against the facts they are
 * derived from rather than against a state machine — because there is no state machine:
 * `waiting` is a row in the rules engine's pending set, `not running` is the host's own
 * problem list, `off` is the stored flag.
 *
 * The one claim that reaches outside this file is `triggerActor`, which mirrors a string
 * composed in Rust. It is read out of `policy.rs` rather than copied into a fixture, the
 * way `api.PATTERN_UNDER_TEST` is: if the two part company, a trigger with a permission
 * request waiting for an answer would quietly stop being drawn as `waiting`, and nothing
 * else in the product would notice.
 *
 * The last section is the other half of what the watching surface draws — when a trigger
 * last matched — and what it is really asserting is a *cost*: a match arrives at the rate
 * output does, so a store write per match is a workspace re-render per line of a build.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as api from "./api";
import {
  describeTriggerAction,
  describeTriggerActions,
  forgetTriggerRuns,
  projectHold,
  recordTriggerFire,
  TRIGGER_ACTION_LABEL,
  TRIGGER_FIRE_RECORD_MS,
  triggerActor,
  triggerSentence,
  triggerStanding,
} from "./triggers";

const POLICY_RS = join(
  new URL("./", import.meta.url).pathname,
  "..",
  "..",
  "..",
  "crates",
  "rules-engine",
  "src",
  "policy.rs",
);

function trigger(over: Partial<api.Trigger> = {}): api.Trigger {
  return {
    id: "trg_1",
    name: "Rust error",
    pattern: "^error(\\[E\\d+\\])?:",
    enabled: true,
    actions: [{ action: "notify" }],
    source: "global",
    ...over,
  };
}

/** A pending request, in the shape `rules_pending` serves and with the host's actor. */
function request(actor: string): api.ApprovalRequest {
  return {
    id: "req_1",
    action: "cargo check",
    kind: "command",
    cwd: "/proj",
    host: "local",
    thread_id: null,
    actor,
    risk: {
      tier: "elevated",
      reasons: [],
      enforceable: true,
      caveats: [],
    } as unknown as api.RiskAssessment,
    reason: "No rule matched.",
    interceptable: true,
    created_at: "2026-08-17T09:00:00Z",
    available_scopes: [{ scope: "once" }],
  };
}

const UNASKED: api.WorkspaceConsent = { state: "unasked" };
const GIVEN: api.WorkspaceConsent = { state: "given", at: "2026-08-17T09:00:00Z" };

describe("every action a trigger can ask for, named the way it is carried out", () => {
  it("names_the_three_actions_that_happen_exactly_as_the_editor_labels_them", () => {
    // The three with nothing to qualify: each is performed, so the phrase is the label
    // and nothing else. These are the tick boxes' own words, which is what keeps the
    // summary on a closed row readable as the thing that was ticked.
    expect(describeTriggerAction({ action: "notify" })).toBe("say so in the notice rail");
    expect(describeTriggerAction({ action: "capture" })).toBe("note the match on the Block");
    expect(describeTriggerAction({ action: "run", command: "cargo check" })).toBe(
      "run a command",
    );
  });

  it("marks_highlight_as_not_performed_because_nothing_in_this_build_performs_it", () => {
    // The claim spec 07.2 recorded and this build still cannot make: the mark a match
    // leaves is the hairline over the note `capture` writes, and nothing marks a line
    // inside a pane. A row reading "mark the matched line" would say otherwise on every
    // trigger that carries the action — which a committed `.tervin/triggers.toml` can.
    expect(describeTriggerAction({ action: "highlight" })).toBe(
      "mark the matched line (not performed)",
    );
  });

  it("says_a_thread_without_the_opt_in_starts_nothing_rather_than_starting_less", () => {
    // `startTriggerThreads` refuses that action outright — a Thread with no failure in
    // it is a different and much smaller claim under the same name — so a phrase reading
    // "start a Thread" beside one would name something that never happens.
    expect(
      describeTriggerAction({ action: "start_thread", prompt: "Why?", attach_output: false }),
    ).toBe("start a Thread (not started: no output attached)");
    // And with it, the attachment is in the phrase: it is the whole of what the action
    // is for, and the only thing in the product that sends output on a trigger's say-so.
    expect(
      describeTriggerAction({ action: "start_thread", prompt: "Why?", attach_output: true }),
    ).toBe("start a Thread with the output attached");
  });

  it("covers_every_variant_the_type_declares_and_not_a_subset", () => {
    // The guard on this file rather than a claim about the interface. A sixth action
    // added to `TriggerAction` with no phrase here would fall through to the label table
    // and read as performed; this fails first, in the file that would have to say what
    // the new one amounts to.
    const declared: api.TriggerAction["action"][] = [
      "highlight",
      "notify",
      "capture",
      "run",
      "start_thread",
    ];
    expect(Object.keys(TRIGGER_ACTION_LABEL).sort()).toEqual([...declared].sort());
  });

  it("joins_what_a_trigger_asks_for_and_says_so_when_it_asks_for_nothing", () => {
    expect(
      describeTriggerActions(
        trigger({
          actions: [
            { action: "highlight" },
            { action: "capture" },
            { action: "start_thread", prompt: "Find the cause.", attach_output: true },
          ],
        }),
      ),
    ).toBe(
      "mark the matched line (not performed) · note the match on the Block · " +
        "start a Thread with the output attached",
    );
    // A stored trigger with no actions matches and does nothing about it. Said, because
    // a blank column beside a pattern reads as a rendering fault rather than as the
    // trigger's own shape.
    expect(describeTriggerActions(trigger({ actions: [] }))).toBe(
      "nothing: this trigger matches in silence",
    );
  });
});

describe("a trigger as one sentence", () => {
  it("is_the_condition_this_build_has_and_not_the_two_it_does_not", () => {
    // Spec 21.5 sketches *when the build fails · on every push to main · at 09:00*. The
    // last two are not in this build — a trigger is a regular expression over one line
    // of a pane's output and nothing else starts one — so the sentence has two parts.
    // A dash standing in for a schedule would be the interface implying a condition
    // Tervin cannot evaluate, which is a capability claimed by layout.
    expect(triggerSentence(trigger())).toBe(
      "when output matches /^error(\\[E\\d+\\])?:/ · say so in the notice rail",
    );
    expect(triggerSentence(trigger())).not.toContain("push");
    expect(triggerSentence(trigger())).not.toContain("schedule");
  });

  it("draws_the_pattern_exactly_as_stored_because_that_is_what_the_engine_compiles", () => {
    // No escaping and no prettifying. The slashes are the sentence's delimiters; what is
    // between them has to be comparable, character for character, against the field in
    // Settings and against what `triggers_test` was handed.
    const raw = "https?://[^/]+/(build|test)$";
    expect(triggerSentence(trigger({ pattern: raw }))).toContain(`/${raw}/`);
  });
});

describe("what a trigger's row says it is doing", () => {
  it("is_waiting_while_a_request_it_raised_is_unanswered_and_stays_waiting", () => {
    // Spec 21.5's own requirement, and it falls out of the pending set rather than out
    // of a state this module keeps: the request is there because Tervin Rules put it
    // there, and it leaves when a person answers it.
    const standing = triggerStanding(trigger(), {
      problem: null,
      consent: GIVEN,
      pending: [request("trigger “Rust error”")],
    });
    expect(standing.word).toBe("waiting");
    expect(standing.note).toContain("waiting for a decision");
    // The half that matters as much: the row does not offer to answer it. Nothing in
    // the note is a control, and nothing about being triggered escalates itself.
    expect(standing.note).toContain("not something a trigger can do for itself");
  });

  it("does_not_read_another_trigger_s_question_as_its_own", () => {
    // Two triggers can be waiting at once and one can be waiting while the other is
    // idle. Matched on the actor the host composed, so a row cannot borrow the state of
    // whatever request happens to be at the front of the list.
    expect(
      triggerStanding(trigger(), {
        problem: null,
        consent: GIVEN,
        pending: [request("trigger “Build finished”")],
      }).word,
    ).toBe("in force");
    // Nor as a user's own. A command somebody typed raises a request with a different
    // actor entirely, and a trigger drawn as `waiting` for it would be attributing a
    // question to something that never asked one.
    expect(
      triggerStanding(trigger(), {
        problem: null,
        consent: GIVEN,
        pending: [request("user")],
      }).word,
    ).toBe("in force");
  });

  it("says_off_for_a_stored_trigger_that_is_switched_off_and_who_switched_it", () => {
    expect(triggerStanding(trigger({ enabled: false }), {
      problem: null,
      consent: GIVEN,
      pending: [],
    })).toEqual({ word: "off", note: null });
    // A committed one is a different act under the same flag: the file says so, and
    // nothing on this machine can switch it back on, because Tervin does not write
    // `.tervin/`.
    expect(
      triggerStanding(trigger({ enabled: false, source: "project" }), {
        problem: null,
        consent: GIVEN,
        pending: [],
      }).note,
    ).toBe("The committed file switched this trigger off.");
  });

  it("carries_the_host_s_own_sentence_for_a_trigger_that_is_stored_and_not_running", () => {
    // The engine's words, not a paraphrase: whoever wrote the pattern is the reader of
    // this, and "invalid pattern" tells them nothing about which part of it.
    const sentence = "“Rust error” did not compile and matches nothing: unclosed group.";
    expect(
      triggerStanding(trigger(), { problem: sentence, consent: GIVEN, pending: [] }),
    ).toEqual({ word: "not running", note: sentence });
  });

  it("says_which_of_a_committed_trigger_s_actions_the_project_answer_is_holding", () => {
    const committed = trigger({
      source: "project",
      actions: [
        { action: "notify" },
        { action: "run", command: "cargo check" },
        { action: "start_thread", prompt: "Why?", attach_output: true },
      ],
    });
    const standing = triggerStanding(committed, {
      problem: null,
      consent: UNASKED,
      pending: [],
    });
    // In force, because it *is*: matching runs nothing, and the pattern is being matched
    // against every line arriving in every pane right now. What is held is the two
    // actions that leave the pane, counted and named.
    expect(standing.word).toBe("in force");
    expect(standing.note).toBe(
      "Off until this project's .tervin/ is approved: 1 command it runs and 1 Thread it " +
        "starts. The pattern is matching now, which runs nothing.",
    );
  });

  it("claims_nothing_was_held_back_from_a_committed_trigger_that_only_reports", () => {
    // Saying otherwise would be Tervin claiming to have stopped something it never had.
    expect(
      projectHold(trigger({ source: "project", actions: [{ action: "notify" }] }), UNASKED),
    ).toBeNull();
    // And nothing is held from the user's own set under any answer: `.tervin/` gates the
    // project's triggers and nothing else.
    expect(
      projectHold(
        trigger({ source: "global", actions: [{ action: "run", command: "make" }] }),
        UNASKED,
      ),
    ).toBeNull();
  });

  it("says_the_answer_no_longer_covers_the_files_rather_than_looking_unasked", () => {
    // A `git pull` after the directory was enabled. It reads differently to somebody
    // watching a trigger they enabled stop working, which is why the two are kept apart.
    expect(
      projectHold(
        trigger({ source: "project", actions: [{ action: "run", command: "make" }] }),
        { state: "stale", at: "2026-08-01T09:00:00Z" },
      ),
    ).toContain("approved again");
  });
});

describe("recording when a trigger last matched", () => {
  /** Every `(triggerId, at)` the store would have been written with. */
  let recorded: { triggerId: string; at: number }[];
  /** The clock the tests move rather than waiting on. */
  let clock: number;

  const ports = () => ({
    record: (triggerId: string, at: number) => recorded.push({ triggerId, at }),
    now: () => clock,
  });

  const match = (triggerId: string): api.TriggerFired => ({
    paneId: "backend_pane",
    blockId: "block_1",
    triggerId,
    triggerName: "Rust error",
    line: 12,
    text: "error[E0308]: mismatched types",
    notify: false,
    run: [],
    startThread: [],
    withheld: null,
    match: null,
    project: null,
  });

  beforeEach(() => {
    recorded = [];
    clock = 1_000_000;
    // What each trigger has done recently is module state, so one test's record would
    // be the next one's cooldown.
    forgetTriggerRuns();
  });

  it("costs_one_store_write_a_second_however_fast_a_build_prints", () => {
    // The bound is the whole reason this function exists rather than the handler calling
    // the store directly. `block-engine` caps *reporting* at a thousand matches a second
    // per pane, and a `set` per match is a re-render of the workspace per line of output
    // — which is what `runs` and `noticeStates` are module state to avoid.
    expect(recordTriggerFire(match("t_1"), ports())).toBe(true);
    for (let i = 0; i < 500; i++) {
      clock += 1;
      recordTriggerFire(match("t_1"), ports());
    }
    expect(recorded).toEqual([{ triggerId: "t_1", at: 1_000_000 }]);

    // And the next second is written, so a trigger that keeps matching keeps a current
    // time rather than one frozen at the start of the build.
    clock = 1_000_000 + TRIGGER_FIRE_RECORD_MS;
    expect(recordTriggerFire(match("t_1"), ports())).toBe(true);
    expect(recorded).toHaveLength(2);
    expect(recorded[1]!.at).toBe(clock);
  });

  it("holds_no_trigger_back_because_a_different_one_matched", () => {
    // Per trigger, not global: two triggers matching in the same turn are two rows, and
    // a shared window would leave one of them showing a time it never had.
    expect(recordTriggerFire(match("t_1"), ports())).toBe(true);
    expect(recordTriggerFire(match("t_2"), ports())).toBe(true);
    expect(recorded.map((r) => r.triggerId)).toEqual(["t_1", "t_2"]);
  });

  it("records_an_id_and_a_time_and_nothing_the_pane_printed", () => {
    // The matched line is on the event and deliberately does not travel: what the
    // surface draws is a clock, and a payload it could read somebody's output out of is
    // a payload somebody will eventually read output out of.
    recordTriggerFire(match("t_1"), ports());
    expect(recorded).toEqual([{ triggerId: "t_1", at: 1_000_000 }]);
    expect(JSON.stringify(recorded)).not.toContain("mismatched types");
  });
});

describe("the name a trigger asks Tervin Rules under", () => {
  it("is_composed_the_way_the_rules_engine_composes_it", () => {
    // Read out of the Rust rather than copied into a fixture. This string is how a row
    // finds the request its own trigger raised; drift is not a broken message, it is a
    // trigger that silently stops being drawn as `waiting` while a command it asked for
    // sits on screen waiting for an answer.
    const source = readFileSync(POLICY_RS, "utf8");
    const composed = /format!\("trigger “\{(\w+)\}”"\)/.exec(source);
    expect(composed, "policy.rs no longer composes a trigger's actor as `trigger “{name}”`")
      .not.toBeNull();
    expect(triggerActor("Rust error")).toBe("trigger “Rust error”");

    // The empty case is the host's too, and it is reachable: the name crosses an IPC
    // boundary and `trigger “”` in an audit row would name nothing at all.
    const empty = /"an unnamed trigger"/.test(source);
    expect(empty, "policy.rs no longer names an unnamed trigger").toBe(true);
    expect(triggerActor("   ")).toBe("an unnamed trigger");
  });
});
