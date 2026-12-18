/**
 * Builders for the agent graph's tests (spec 010 T009): the real shapes the window holds, so
 * every test of the graph starts from what crosses IPC rather than from a shape of its own.
 *
 * `ThreadView` is the store's; the rest are `api.ts`'s. Each builder fills the fields a test
 * does not care about with a value that is valid and says nothing, and takes the ones it does.
 */

import type * as api from "../../lib/api";
import type { ThreadView } from "../../lib/store";

/** The moment every fixture is stamped at unless a test says otherwise. */
const AT = "2026-01-01T00:00:00Z";

export function event(
  type: string,
  ts: string = AT,
  payload: Record<string, unknown> = {},
): api.TervinEvent {
  return {
    id: `${type}-${ts}`,
    thread_id: null,
    ts,
    agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "native" },
    project: null,
    cwd: null,
    summary: type,
    raw: null,
    links: [],
    payload: { type, ...payload },
  };
}

export function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_one",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "fix the flaky auth test",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

export function task(over: Partial<api.Task> = {}): api.Task {
  return {
    id: "task_one",
    project_root: "/proj",
    spec_id: null,
    key: "T-14",
    title: "fix the flaky auth test",
    body: "",
    status: "in_progress",
    role_id: null,
    execution_mode: "single_agent",
    isolation: "worktree",
    branch: null,
    worktree: null,
    port: null,
    thread_id: null,
    created_at: AT,
    updated_at: AT,
    archived_at: null,
    ...over,
  };
}

export function sealedRun(over: Partial<api.SealedRun> = {}): api.SealedRun {
  return {
    id: "run_one",
    parent_id: null,
    actor: { kind: "agent", runtime_id: "claude-code" },
    intent: "",
    cwd: "/proj",
    repo_root: "/proj",
    worktree: null,
    branch: null,
    started_at: AT,
    ended_at: AT,
    exit_code: null,
    outcome: "ok",
    gate: "ungated",
    thread_id: null,
    block_id: null,
    cost_json: null,
    task_id: null,
    spec_hash: null, role_id: null, role_name: null,
    seq: 1,
    prev_hash: "",
    hash: "",
    ...over,
  };
}

export function spec(over: Partial<api.SpecSummary> = {}): api.SpecSummary {
  return {
    id: "spec_one",
    project_root: "/proj",
    slug: "auth",
    declared_id: null,
    title: "Authentication",
    status: "draft",
    path: "/proj/.tervin/specs/auth.md",
    repos: [],
    execution_mode: "single_agent",
    skill_profile: null,
    open_questions: 0,
    criteria_total: 0,
    criteria_met: 0,
    unparsed_lines: 0,
    problem: null,
    listing_truncated: false,
    hash: null,
    approved_hash: null,
    updated_at: AT,
    approved_at: null,
    ...over,
  };
}

/**
 * `n` Threads, each with a start and one tool call, a minute apart: a fleet at a scale nobody
 * runs by hand, for the claims that nothing is thinned to stay fast (spec 010 T048).
 */
export function syntheticFleet(n: number): ThreadView[] {
  return Array.from({ length: n }, (_, i) => {
    const ts = new Date(Date.parse(AT) + i * 60_000).toISOString();
    return thread({
      id: `thr_${String(i).padStart(4, "0")}`,
      title: `synthetic ${i}`,
      events: [
        event("thread.started", ts),
        event("tool.requested", ts, { tool_use_id: `call_${i}`, tool_name: "Bash", input_summary: "cargo test" }),
      ],
    });
  });
}

/** A stored Role (`role_list`), as the Roles view folds Threads under it (spec 010 T039). */
export function role(over: Partial<api.Role> = {}): api.Role {
  return {
    id: "role_coder",
    project_root: "/proj",
    name: "Coder",
    colour: "",
    glyph: "coder",
    default_mode: "single_agent",
    instructions: "",
    handoff_rules: [],
    subagent_policy: "",
    ...over,
  } as api.Role;
}

/** A request held for a person (`rules_pending`), naming the Thread that asked. */
export function approval(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req_one",
    action: "git push",
    kind: "command",
    cwd: "/proj",
    host: "local",
    thread_id: "thr_one",
    actor: "claude-code",
    risk: { level: "high", reasons: [], enforceable: true },
    reason: "pushes to a remote",
    interceptable: true,
    holds_until: null,
    created_at: AT,
    available_scopes: [],
    ...over,
  } as unknown as api.ApprovalRequest;
}
