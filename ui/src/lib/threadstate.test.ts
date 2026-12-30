/**
 * What a Thread's derived state claims, and what it refuses to claim.
 *
 * The tone table is old and was covered only through the components that drew it. The
 * part that is new — and the part these exist for — is `enforceable`: whether the state
 * a surface is about to draw is a gate Tervin holds or an action it is only watching.
 * Getting that wrong is not a cosmetic bug. "waiting for permission" on a request Tervin
 * cannot intercept reads as "nothing happens until you answer", and something does.
 *
 * `pendingApprovals` is real data in shape and in origin: `ApprovalRequest` is the
 * `serde` mirror of what `rules-engine` puts in `Decision::RequireApproval`, and
 * `interceptable` is set there from the same `enforceable` that lands on the risk
 * assessment. Nothing here is stubbed, because there is nothing external to stub — the
 * derivation is pure, which is why it was worth moving out of a component.
 */

import { describe, expect, it } from "vitest";
import type * as api from "./api";
import { deckGroup, inFlight, threadStatus, type ThreadLike } from "./threadstate";

/** A Thread as the derivation reads one. */
function thread(over: Partial<ThreadLike> = {}): ThreadLike {
  return {
    id: "thr_1",
    state: "waiting_for_permission",
    permissions: null,
    ...over,
  };
}

/** A pending request, shaped as `rules_pending` returns one. */
function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req_1",
    action: "rm -rf build",
    kind: "command",
    cwd: "/Users/dev/proj",
    host: "local",
    thread_id: "thr_1",
    actor: "claude-code",
    risk: {
      level: "high",
      categories: ["destructive"],
      reasons: ["Deletes a directory tree"],
      side_effects: [],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Deletes a directory tree",
    interceptable: true,
    created_at: new Date().toISOString(),
    available_scopes: [{ scope: "once" }],
    ...over,
  };
}

/** The runtime's own report about whether Tervin sits in front of its tool calls. */
function permissions(over: Partial<api.PermissionState> = {}): api.PermissionState {
  return {
    mode: "default",
    tervin_can_intercept: true,
    explanation: "Tervin answers this session's permission requests.",
    denials: [],
    ...over,
  };
}

describe("a followed SCF run (spec 042)", () => {
  it("is_never_drawn_as_a_thread_tervin_holds_even_with_no_permission_report", () => {
    // A followed run registers with `permissions: null`, which elsewhere means enforceable.
    // SCF's gates decide this run, so Tervin's word is never put on it.
    const status = threadStatus(thread({ runtimeId: "scf", state: "waiting_for_external_tool" }), []);
    expect(status.enforceable).toBe(false);
    expect(status.note).toContain("SCF's gates decide this run");
  });
});

describe("a Thread waiting for permission", () => {
  it("is_marked_observed_when_the_request_waiting_on_it_cannot_be_intercepted", () => {
    const status = threadStatus(thread(), [request({ interceptable: false })]);

    expect(status.enforceable).toBe(false);
    // Not just the flag: the surfaces render `note` as the marker's tooltip, and a
    // marker nobody can explain is the "silent control" failure in two words.
    expect(status.note).not.toBeNull();
  });

  it("is_not_marked_observed_when_tervin_holds_the_request_and_can_answer_it", () => {
    const status = threadStatus(thread(), [request({ interceptable: true })]);

    expect(status.enforceable).toBe(true);
    expect(status.note).toBeNull();
  });

  it("a_request_nothing_confirms_a_refusal_of_is_not_a_gate", () => {
    const status = threadStatus(thread(), [request({ interceptable: true, unconfirmed: true })]);
    expect(status.enforceable).toBe(false);
  });

  it("reads_the_request_for_its_own_thread_and_ignores_another_thread_s", () => {
    // Two agents running at once is the ordinary case, not the exotic one. A Deck that
    // let one Thread's unenforceable request mark the row beside it would be lying
    // about the Thread the user is actually looking at.
    const status = threadStatus(thread({ id: "thr_mine" }), [
      request({ thread_id: "thr_other", interceptable: false }),
    ]);

    expect(status.enforceable).toBe(true);
  });

  it("takes_the_weakest_answer_when_several_requests_are_waiting_on_it", () => {
    const status = threadStatus(thread(), [
      request({ id: "req_a", interceptable: true }),
      request({ id: "req_b", interceptable: false }),
    ]);

    expect(status.enforceable).toBe(false);
  });
});

describe("enforceability with no request to read", () => {
  it("falls_back_to_what_the_running_session_reported_about_itself", () => {
    const status = threadStatus(
      thread({
        state: "executing",
        permissions: permissions({ tervin_can_intercept: false }),
      }),
      [],
    );

    expect(status.enforceable).toBe(false);
  });

  it("uses_the_session_s_own_words_as_the_note_rather_than_a_written_sentence", () => {
    const explanation = "Claude Code answers its own prompts in this mode.";
    const status = threadStatus(
      thread({ permissions: permissions({ tervin_can_intercept: false, explanation }) }),
      [],
    );

    expect(status.note).toBe(explanation);
  });

  it("treats_an_absent_request_as_enforceable_rather_than_as_unenforceable", () => {
    // The distinction the whole marker rests on. Marking every Thread with nothing
    // pending "observed" would put the word on the entire interface, where it would
    // stop separating an action Tervin could have stopped from one it only saw.
    expect(threadStatus(thread({ state: "idle" }), []).enforceable).toBe(true);
  });

  it("prefers_a_held_request_over_the_session_s_configuration", () => {
    // Evidence over configuration, which is the honesty rule stated for one field: a
    // request Tervin is holding is something it observed about this action, and
    // `tervin_can_intercept` is what the session was set up to do.
    const status = threadStatus(
      thread({ permissions: permissions({ tervin_can_intercept: false }) }),
      [request({ interceptable: true })],
    );

    expect(status.enforceable).toBe(true);
  });
});

describe("the state as a reader sees it", () => {
  it("spells_the_state_without_the_underscores_the_wire_format_carries", () => {
    expect(threadStatus(thread(), []).label).toBe("waiting for permission");
    expect(threadStatus(thread({ state: "waiting_for_external_tool" }), []).label).toBe(
      "waiting for external tool",
    );
  });

  it("colours_anything_waiting_on_the_user_amber_and_a_failure_red", () => {
    // Amber means "this is waiting on you", which is why `review_required` shares it
    // with `waiting_for_permission` and why a failure does not.
    for (const state of ["awaiting_input", "waiting_for_permission", "review_required"] as const) {
      expect(threadStatus(thread({ state }), []).tone).toBe("amber");
    }
    for (const state of ["failed", "interrupted", "disconnected"] as const) {
      expect(threadStatus(thread({ state }), []).tone).toBe("red");
    }
    expect(threadStatus(thread({ state: "completed" }), []).tone).toBe("green");
    expect(threadStatus(thread({ state: "unknown" }), []).tone).toBe("muted");
    expect(threadStatus(thread({ state: "editing" }), []).tone).toBe("teal");
  });
});

describe("no surface can hold on to the result", () => {
  it("returns_a_fresh_object_each_call_so_a_stale_one_cannot_be_kept_by_identity", () => {
    // Not a claim about object identity for its own sake. Every consumer calls this
    // during render and drops it; the failure mode 15.6 names is a surface that keeps
    // one, and a memoised singleton would make keeping one look correct.
    const first = threadStatus(thread(), []);
    const second = threadStatus(thread(), []);

    expect(first).not.toBe(second);
    expect(first).toEqual(second);
  });

  it("answers_only_from_its_arguments_so_the_same_thread_can_read_two_ways", () => {
    // The same Thread, two different sets of pending requests, two different answers —
    // which is only possible if nothing is remembered between calls.
    const t = thread();

    expect(threadStatus(t, [request({ interceptable: false })]).enforceable).toBe(false);
    expect(threadStatus(t, []).enforceable).toBe(true);
  });
});

/**
 * Every state, and whether a Thread in it is still in flight.
 *
 * A `Record` keyed by the union rather than a list of examples, which is the idiom
 * `GROUP_FOR_STATE` uses one file over and for the same reason: a state added to
 * `api.ThreadState` fails to compile here rather than arriving with an answer nobody
 * chose. The two scenarios below then only have to read this table out.
 */
const IN_FLIGHT: Record<api.ThreadState, boolean> = {
  awaiting_input: true,
  waiting_for_permission: true,
  review_required: true,

  starting: true,
  understanding: true,
  planning: true,
  reading: true,
  editing: true,
  executing: true,
  testing: true,
  waiting_for_external_tool: true,

  failed: false,
  interrupted: false,
  disconnected: false,
  completed: false,

  idle: false,
  unknown: false,
};

describe("whether a Thread is still in flight", () => {
  it("counts_every_state_where_an_agent_is_working_or_a_person_is_being_waited_on", () => {
    // Both halves, because the predicate spans two of the Deck's five groups and the
    // waiting half is the one an "is it running" reading would drop. A Thread held on a
    // permission request is not running and something is still happening: somebody is
    // being waited on, which is one of the three states `Pill` draws as live.
    const counted = Object.entries(IN_FLIGHT)
      .filter(([, expected]) => expected)
      .map(([state]) => state as api.ThreadState);

    expect(counted.filter((state) => !inFlight(state))).toEqual([]);
  });

  it("counts_nothing_that_has_stopped_and_nothing_it_cannot_read", () => {
    // The half with consequences on screen. Two readers ask this question, the dock's
    // Live pill, which pulses on the answer, and the Threads column's ages clock, which
    // ticks on it, so a `completed` Thread reading as in flight is an infinite animation
    // beside a run that ended, which `docs/DESIGN.md` refuses outright.
    //
    // `unknown` is here deliberately. It is a first-class state for an agent Tervin
    // genuinely cannot read, and answering true for it would be the product claiming
    // something is happening on the strength of not knowing.
    const uncounted = Object.entries(IN_FLIGHT)
      .filter(([, expected]) => !expected)
      .map(([state]) => state as api.ThreadState);

    expect(uncounted.filter((state) => inFlight(state))).toEqual([]);
  });

  it("answers_the_same_partition_the_deck_groups_by_rather_than_a_second_one", () => {
    // What stops this table becoming a copy that drifts. `inFlight` is defined as two of
    // `deckGroup`'s five groups, and this is that definition asserted rather than
    // restated: a state moved between groups moves here with it, and a state moved here
    // alone fails the table above.
    for (const state of Object.keys(IN_FLIGHT) as api.ThreadState[]) {
      const group = deckGroup(state);
      expect(inFlight(state), `${state} is grouped as ${group}`).toBe(
        group === "working" || group === "waiting",
      );
    }
  });
});
