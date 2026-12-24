/**
 * What an arena lane says it cost, decided from what its Thread reported and nothing else.
 *
 * Spec 031 US2 and SC-003: no lane on any surface draws a dollar figure its adapter did not
 * report, and a lane whose Thread this window never saw says so rather than calling it
 * stopped. The three Threads below are the spec's fixture: a Claude Thread that prices its
 * turns, a Codex Thread that counts tokens only, and an ACP Thread that reports nothing.
 */

import { describe, expect, it } from "vitest";
import type * as api from "./api";
import type { ThreadView } from "./store";
import { laneCost } from "./arena";

function thread(events: api.TervinEvent[], over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_lane",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "T-7, lane A",
    state: "executing",
    events,
    capabilities: null,
    permissions: null,
    info: null,
    ...over,
  };
}

function costEvent(ts: string, snapshot: Record<string, unknown>): api.TervinEvent {
  return {
    id: `ev_${ts}`,
    ts,
    summary: "cost",
    payload: { type: "cost.updated", snapshot },
  } as unknown as api.TervinEvent;
}

describe("laneCost", () => {
  it("a_claude_snapshot_with_total_cost_reads_as_dollars", () => {
    const lane = thread([
      costEvent("2026-11-17T08:00:00Z", { input_tokens: 400, total_cost_usd: 0.12 }),
      costEvent("2026-11-17T08:01:00Z", {
        input_tokens: 1200,
        output_tokens: 300,
        cache_read_tokens: 9000,
        total_cost_usd: 0.4127,
      }),
    ]);
    // The newest snapshot is the current one; an earlier figure is history, not the cost.
    expect(laneCost(lane)).toBe("$0.41");
  });

  it("a_codex_snapshot_with_tokens_only_reads_tokens_only_with_the_count", () => {
    const lane = thread(
      [costEvent("2026-11-17T08:01:00Z", { input_tokens: 3402, output_tokens: 500 })],
      { runtimeId: "codex" },
    );
    expect(laneCost(lane)).toBe("tokens only, 3,902 tok");
  });

  it("a_thread_with_no_snapshot_reads_not_reported", () => {
    // A runtime that declares cost reporting and has reported nothing has nothing to draw:
    // the words come from evidence, never from the declaration.
    const declared = { cost_reporting: { level: "supported" } } as unknown as api.Capabilities;
    expect(laneCost(thread([], { runtimeId: "acp", capabilities: declared }))).toBe(
      "not reported",
    );
    // A snapshot that carries neither money nor a token count reported neither.
    expect(laneCost(thread([costEvent("2026-11-17T08:01:00Z", { model: "m" })]))).toBe(
      "not reported",
    );
  });

  it("a_lane_this_window_never_saw_reads_not_observed_running_and_never_stopped", () => {
    // A lane is a child of the window that launched it, so a relaunched window has no Thread
    // for it and cannot say whether it is still running.
    const said = laneCost(undefined);
    expect(said).toBe("not observed running in this window");
    expect(said).not.toMatch(/stopped|exited|ended|failed/);
  });
});
