/**
 * A live Thread's events stay bounded while it runs (#164, spec 037 US9.4).
 *
 * What grew was the heartbeats: `reasoning.progress` restates a running token count several
 * times a second and `subagent.progress` does the same for one `Task` call. Every reader folds
 * a heartbeat key to its first or its newest event, so those two are what is kept and the rest
 * are dropped as they are superseded. Of the rest, the newest 5,000 are held whole, and past them
 * only kinds that nothing but the timeline draws are left out, counted, and can be asked for.
 */

import { beforeEach, describe, expect, it } from "vitest";
import type * as api from "./api";
import { STORED_THREAD_EVENTS, threadsNeedingUser, useWorkspace } from "./store";

const THREAD = "thr_long";

let seq = 0;

function event(payload: Record<string, unknown> & { type: string }): api.TervinEvent {
  seq += 1;
  return {
    id: `ev_${seq}`,
    thread_id: THREAD,
    ts: new Date(Date.UTC(2026, 11, 9, 9, 0, 0, seq)).toISOString(),
    agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "structured" },
    project: "/repo",
    cwd: "/repo",
    summary: payload.type,
    raw: null,
    links: [],
    payload,
  };
}

/** One turn shaped like the session the Thread panel's reasoning meter was modelled from. */
function turn(n: number): api.TervinEvent[] {
  const out = [event({ type: "user.prompted", text: `turn ${n}` })];
  for (let i = 0; i < 381; i++) {
    out.push(event({ type: "reasoning.progress", estimated_tokens: i * 10, delta: 10 }));
  }
  out.push(event({ type: "agent.message", text: "on it", is_reasoning: false }));
  for (const call of ["a", "b"]) {
    const id = `task_${n}_${call}`;
    out.push(event({ type: "tool.requested", tool_use_id: id, tool_name: "Task", input_summary: call }));
  }
  // Two subagents reporting interleaved, so the fold cannot lean on adjacency.
  for (let i = 0; i < 40; i++) {
    for (const call of ["a", "b"]) {
      out.push(
        event({
          type: "subagent.progress",
          tool_use_id: `task_${n}_${call}`,
          subagent_type: "general",
          description: call,
          tool_uses: i,
          total_tokens: i * 100,
          elapsed_ms: i * 1000,
        }),
      );
    }
  }
  for (const call of ["a", "b"]) {
    const id = `task_${n}_${call}`;
    out.push(event({ type: "subagent.finished", tool_use_id: id, subagent_type: "general", tool_uses: 40, total_tokens: 4000, elapsed_ms: 40000 }));
    out.push(event({ type: "tool.completed", tool_use_id: id, tool_name: "Task", is_error: false, output_summary: "done" }));
  }
  out.push(event({ type: "cost.updated", input_tokens: n * 1000 }));
  out.push(event({ type: "thread.completed" }));
  return out;
}

function heartbeat(e: api.TervinEvent): string | null {
  if (e.payload.type === "reasoning.progress") return "reasoning";
  if (e.payload.type === "subagent.progress") return `subagent:${String(e.payload.tool_use_id)}`;
  return null;
}

/** What the old append kept (everything) reduced to what this one keeps, by the rule. */
function expected(fed: api.TervinEvent[]): api.TervinEvent[] {
  const first = new Map<string, string>();
  const newest = new Map<string, string>();
  for (const e of fed) {
    const key = heartbeat(e);
    if (key === null) continue;
    if (!first.has(key)) first.set(key, e.id);
    newest.set(key, e.id);
  }
  return fed.filter((e) => {
    const key = heartbeat(e);
    return key === null || first.get(key) === e.id || newest.get(key) === e.id;
  });
}

beforeEach(() => {
  seq = 0;
  useWorkspace.setState({ threads: {}, heldThreadEvents: {}, notices: [], costPoints: {} });
  useWorkspace.getState().upsertThread({
    id: THREAD,
    profileId: "claude",
    runtimeId: "claude-code",
    title: "a long session",
    state: "starting",
    events: [],
    capabilities: null,
    permissions: null,
    info: null,
  });
});

describe("a live Thread's events while it runs", () => {
  it("a_long_session_keeps_the_first_and_newest_heartbeat_of_each_key_and_every_other_event", () => {
    const fed: api.TervinEvent[] = [];
    for (let n = 0; n < 20; n++) fed.push(...turn(n));
    for (const e of fed) useWorkspace.getState().appendThreadEvent(e);

    const held = useWorkspace.getState().threads[THREAD]!.events;

    // Before: every event fed was held. After: the heartbeats fold away.
    expect(fed.length).toBe(20 * (1 + 381 + 1 + 2 + 80 + 4 + 2));
    // Ten events a turn that are not heartbeats, two subagent keys a turn at two each, and one
    // reasoning key across the session at two.
    expect(held.length).toBe(20 * 10 + 20 * 2 * 2 + 2);
    expect(held.map((e) => e.id)).toEqual(expected(fed).map((e) => e.id));
    // Nothing that is not a heartbeat was dropped, and the order is the order of arrival.
    expect(held.filter((e) => heartbeat(e) === null)).toEqual(fed.filter((e) => heartbeat(e) === null));
  });

  it("a_heartbeat_key_keeps_its_first_event_so_a_subagent_keeps_its_start", () => {
    const fed = turn(0);
    for (const e of fed) useWorkspace.getState().appendThreadEvent(e);

    const progress = useWorkspace
      .getState()
      .threads[THREAD]!.events.filter((e) => e.payload.tool_use_id === "task_0_a" && e.payload.type === "subagent.progress");
    expect(progress.map((e) => e.payload.tool_uses)).toEqual([0, 39]);
  });

  it("a_thread_keeps_only_the_newest_events_in_memory_and_counts_what_it_dropped", () => {
    const fed = Array.from({ length: STORED_THREAD_EVENTS + 40 }, (_, i) =>
      event({ type: "command.output", chunk: String(i) }),
    );
    for (const e of fed) useWorkspace.getState().appendThreadEvent(e);

    const thread = useWorkspace.getState().threads[THREAD]!;
    // With the first, which is when the Thread began.
    expect(thread.events).toEqual([fed[0], ...fed.slice(40)]);
    expect(thread.eventsOmitted).toBe(39);
    // What to ask the store for: whatever came before the oldest one held.
    expect(thread.eventsBefore).toBe(fed[40]!.id);
    expect(thread.eventsCut).toBeUndefined();
  });

  it("the_cap_never_drops_an_event_a_waiting_state_depends_on", () => {
    const asked = event({ type: "permission.requested", request_id: "req_1", interceptable: true });
    const plan = event({ type: "plan.proposed", steps: [] });
    const spent = event({ type: "cost.updated", snapshot: { input_tokens: 5 } });
    const said = event({ type: "agent.message", text: "reading" });
    const read = event({ type: "file.read", path: "/repo/a.ts" });
    // A kind this window has never heard of is held too: it is not on the list of what may go.
    const unknown = event({ type: "something.new" });
    const early = [asked, plan, spent, said, read, unknown];
    for (const e of early) useWorkspace.getState().appendThreadEvent(e);
    useWorkspace.getState().setThreadState(THREAD, "waiting_for_permission");
    for (let i = 0; i < STORED_THREAD_EVENTS; i++) {
      useWorkspace.getState().appendThreadEvent(event({ type: "command.output", chunk: String(i) }));
    }

    const state = useWorkspace.getState();
    // The message before the read stays with it: the code map reads the two together.
    expect(state.threads[THREAD]!.events.slice(0, early.length)).toEqual(early);
    expect(threadsNeedingUser(state).map((t) => t.id)).toEqual([THREAD]);
  });

  it("the_cursor_is_never_a_heartbeat_the_next_one_folds_away", () => {
    useWorkspace.getState().appendThreadEvent(event({ type: "user.prompted", text: "go" }));
    const first = event({ type: "command.output", chunk: "first" });
    const beat = () => event({ type: "reasoning.progress", estimated_tokens: 1, delta: 1 });
    for (const e of [first, beat(), beat()]) useWorkspace.getState().appendThreadEvent(e);
    for (let i = 0; i < STORED_THREAD_EVENTS; i++) {
      useWorkspace.getState().appendThreadEvent(event({ type: "tool.requested", tool_use_id: String(i) }));
    }
    useWorkspace.getState().appendThreadEvent(beat());
    const thread = useWorkspace.getState().threads[THREAD]!;
    expect(thread.eventsOmitted).toBe(1);
    expect(thread.events.map((e) => e.id)).toContain(thread.eventsBefore);
  });

  it("heartbeats_do_not_count_towards_the_cap", () => {
    // The host counts the newest 5,000 without them, and two counts of one cap would disagree.
    for (let i = 0; i < STORED_THREAD_EVENTS; i++) {
      useWorkspace.getState().appendThreadEvent(event({ type: "command.output", chunk: String(i) }));
    }
    for (let i = 0; i < 2; i++) {
      useWorkspace.getState().appendThreadEvent(event({ type: "reasoning.progress", estimated_tokens: i, delta: 1 }));
    }
    const thread = useWorkspace.getState().threads[THREAD]!;
    expect(thread.events).toHaveLength(STORED_THREAD_EVENTS + 2);
    expect(thread.eventsOmitted).toBeUndefined();
  });

  it("when_it_began_what_was_last_said_and_what_could_not_be_stored_stay_whatever_their_age", () => {
    const said = (text: string, is_reasoning = false) => event({ type: "agent.message", text, is_reasoning });
    const lost = event({ type: "diagnostic.detected", message: "the disk is full" });
    const [first, second, last, thought] = [said("first"), said("second"), said("last"), said("hm", true)];
    for (const e of [first, lost, second, last, thought]) useWorkspace.getState().appendThreadEvent(e);
    useWorkspace.getState().noteEventUnstored(THREAD, lost.id);
    for (let i = 0; i < STORED_THREAD_EVENTS; i++) {
      useWorkspace.getState().appendThreadEvent(event({ type: "command.output", chunk: String(i) }));
    }
    const held = useWorkspace.getState().threads[THREAD]!;
    expect(held.events.slice(0, 3).map((e) => e.id)).toEqual([first.id, lost.id, last.id]);
    expect(held.eventsOmitted).toBe(2);

    // A newer message lets the older one go, and the cursor does not move back to before the
    // events that had gone already.
    useWorkspace.getState().appendThreadEvent(said("newest"));
    const now = useWorkspace.getState().threads[THREAD]!;
    expect(now.events.map((e) => e.id)).not.toContain(last.id);
    expect(now.eventsOmitted).toBe(4);
    expect(now.eventsBefore).toBe(now.events[2]!.id);
  });
});
