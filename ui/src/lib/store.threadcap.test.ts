/**
 * A live Thread's events stay bounded while it runs (#164, spec 037 US9.4).
 *
 * What grew was the heartbeats: `reasoning.progress` restates a running token count several
 * times a second and `subagent.progress` does the same for one `Task` call. Every reader folds
 * a heartbeat key to its first or its newest event, so those two are what is kept and the rest
 * are dropped as they are superseded. Everything else is kept, in order, because Fleet, Usage
 * and Specs derive from the whole list.
 */

import { beforeEach, describe, expect, it } from "vitest";
import type * as api from "./api";
import { useWorkspace } from "./store";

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
});
