/**
 * @vitest-environment jsdom
 *
 * A claim the agent checked with Proofmesh's `verify_claim`, drawn as a chip on that call (#344).
 * The runtime reads the verdict from the answer's structured data
 * (`agent-runtime/src/claude/normalize.rs`); this is the row's half.
 */

import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";

/** One timeline event, with only the fields the row reads set. */
function event(payload: Record<string, unknown>, summary: string): api.TervinEvent {
  return {
    id: `ev_${summary}`,
    thread_id: "thr_1",
    ts: "2026-08-12T09:30:00.000Z",
    agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "structured" },
    project: "proj",
    cwd: "/proj",
    summary,
    raw: null,
    links: [],
    payload: payload as { type: string } & Record<string, unknown>,
  };
}

/** A Thread a trigger started, with the timeline the adapter produced for it. */
function startedByATrigger(events: api.TervinEvent[]): ThreadView {
  return {
    id: "thr_1",
    profileId: "p_claude",
    runtimeId: "claude-code",
    title: "Trigger “Rust error”: This build failed. Find the cause.",
    state: "executing",
    events,
    capabilities: null,
    permissions: null,
    info: null,
  } as unknown as ThreadView;
}

beforeAll(() => {
  // jsdom implements neither, and the timeline calls both to stay pinned to its
  // newest row.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    threads: {},
    activeThreadId: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    notices: [],
    pendingApprovals: [],
    stagedAttachments: [],
    activeModel: "",
    activeEffort: "",
    activeMode: "",
    activeCwd: null,
  });
});

it("a_claim_the_agent_checked_with_proofmesh_shows_its_verdict_on_that_call", () => {
  const tool = "mcp__plugin_proofmesh_proofmesh__verify_claim";
  const done = (id: string, output_summary: string, tool_name = tool, is_error = false) =>
    event({ type: "tool.completed", tool_use_id: id, tool_name, is_error, output_summary }, `${id} completed`);
  useWorkspace.setState({
    activeThreadId: "thr_1",
    threads: {
      thr_1: startedByATrigger([
        done("checked", "Proofmesh verdict: refuted"),
        // The same words from another tool, and a word Proofmesh does not answer with.
        done("other", "Proofmesh verdict: refuted", "mcp__other__lookup"),
        done("odd", "Proofmesh verdict: trust me"),
        // A call that failed answered nothing.
        done("failed", "Proofmesh verdict: refuted", tool, true),
        // Another server's tool of the same name.
        done("elsewhere", "Proofmesh verdict: refuted", "mcp__other__verify_claim"),
        // The names Codex and an ACP agent report a call to Tervin's offered server under.
        done("codex", "Proofmesh verdict: supported", "proofmesh/verify_claim"),
        done("acp", "Proofmesh verdict: inconclusive", "mcp__proofmesh__verify_claim"),
      ]),
    },
  });
  const { container } = render(<ThreadPanel />);
  const chips = [...container.querySelectorAll('[data-testid="thread-event-claim"]')];
  expect(chips.map((chip) => chip.textContent)).toEqual([
    "agent's Proofmesh check: refuted",
    "agent's Proofmesh check: supported",
    "agent's Proofmesh check: inconclusive",
  ]);
  expect(chips[0]!.closest('[data-testid="thread-event"]')!.textContent).toContain("checked completed");
});
