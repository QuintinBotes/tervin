/**
 * Spec 049, US7: the join that nests an agent's commands, as a pure function over Blocks.
 * The Blocks are shaped as `block://` events carry them: a pane's with its backend pane id, an
 * agent's with `thread:<id>` (`crates/tervin-app/src/agent_blocks.rs`).
 */

import { describe, expect, it } from "vitest";
import type { BlockSummary } from "../lib/api";
import { nestedIn, outsideAny, runningAgentCommands } from "./nesting";

const T = "thr_claude_1";
const at = (s: number) => new Date(Date.UTC(2026, 10, 15, 10, 0, s)).toISOString();

function block(id: string, command: string, start: number, ms: number | null, pane = "pane_1", thread: string | null = null): BlockSummary {
  return {
    id,
    pane_id: pane,
    thread_id: thread,
    command,
    cwd: "/",
    host: "local",
    project: null,
    started_at: at(start),
    duration_ms: ms,
    exit_code: ms === null ? null : 0,
    status: ms === null ? "running" : "succeeded",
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
  };
}

const agent = (id: string, command: string, start: number, ms: number | null = 1000, thread = T) =>
  block(id, command, start, ms, `thread:${thread}`, thread);

const claude = block("p1", 'claude "fix the flaky checkout test"', 0, 180_000);
const bound = new Set([T]);

describe("spec 049: nesting an agent's commands", () => {
  it("an_agent_block_nests_in_the_pane_block_it_started_inside", () => {
    const tests = agent("a1", "npm test -- checkout", 60);
    const after = agent("a2", "git status", 200);
    expect(nestedIn(claude, [tests, after], bound).map((b) => b.id)).toEqual(["a1"]);
  });

  it("nesting_never_matches_by_command_text", () => {
    // The same text, run by the user in the pane before the agent existed, and by the agent.
    const typed = block("p0", "npm test -- checkout", -100, 5000);
    const byAgent = agent("a1", "npm test -- checkout", 60);
    expect(nestedIn(typed, [byAgent], bound)).toEqual([]);
    expect(nestedIn(claude, [byAgent], bound).map((b) => b.id)).toEqual(["a1"]);
  });

  it("an_agent_block_on_a_thread_bound_to_no_pane_nests_nowhere", () => {
    const elsewhere = agent("a1", "npm test", 60, 1000, "thr_other");
    expect(nestedIn(claude, [elsewhere], bound)).toEqual([]);
    expect(nestedIn(claude, [agent("a2", "npm test", 60)], new Set())).toEqual([]);
    expect(outsideAny([claude], [elsewhere], bound)).toEqual([]);
  });

  it("a_bound_thread_with_no_enclosing_block_draws_one_group_card", () => {
    const before = agent("a0", "ls", -50);
    const inside = agent("a1", "npm test", 60);
    expect(outsideAny([claude], [before, inside], bound).map((b) => b.id)).toEqual(["a0"]);
    // Inside a pane Block that has not finished is not outside: it may nest there yet.
    const running = block("p2", "claude", 300, null);
    expect(outsideAny([claude, running], [agent("a3", "ls", 400)], bound)).toEqual([]);
  });

  it("nested_cards_are_ordered_by_start", () => {
    const late = agent("a2", "npm test", 90);
    const early = agent("a1", "cat retry.ts", 30);
    expect(nestedIn(claude, [late, early], bound).map((b) => b.id)).toEqual(["a1", "a2"]);
  });

  it("a_running_pane_block_nests_nothing_and_its_agents_commands_are_counted", () => {
    const live = block("p3", "claude", 0, null);
    const runningTests = agent("a1", "npm test -- checkout", 60, null);
    expect(nestedIn(live, [runningTests], bound)).toEqual([]);
    // Nor inside a finished pane Block whose interval its start falls in: a running agent
    // command is counted, and no card says it ended.
    expect(nestedIn(claude, [runningTests], bound)).toEqual([]);
    expect(runningAgentCommands([runningTests, agent("a2", "ls", 10)], bound)).toBe(1);
  });
});
