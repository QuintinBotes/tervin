/**
 * @vitest-environment jsdom
 *
 * What the Tasks surface says about triggers, and what a trigger firing actually does.
 *
 * **A trigger is an execution path from a non-user event, and that is the whole security
 * question.** Spec 21.5 asks for it to be designed in rather than audited on, so the
 * claims here are the ones that have to hold: a command a trigger asked for goes through
 * `rules_evaluate` exactly as a typed one does and under the trigger's own name, a
 * high-risk one is not auto-approved, and the Thread a match starts is findable in the
 * Deck with the trigger named as its cause.
 *
 * **The route is the product's own.** `App` is mounted, a real `TerminalPane` spawns and
 * registers the backend pane id, and the match arrives on `trigger://fired` through the
 * subscription `App` registers — so what is exercised is `runTriggerCommands` wired the
 * way the product wires it, into `livePorts(stepPaneAccess)` and the real step runner.
 * What stands in is the Tauri boundary: `rules_evaluate`, `rules_pending`, `pty_write`,
 * `block_output` and `thread_start`.
 *
 * Three things nothing here can claim, stated rather than implied. That `rm -rf /` is
 * classified as dangerous is `crates/rules-engine`'s, against the real command strings —
 * so the verdict is set by the test, and it is `require_approval` because that is what
 * the real engine answers for a critical command and it is the answer with a person in
 * it. That the actor the host composes says `trigger “…”` is `crates/tervin-app`'s
 * `trigger_audit`, which reads the audit rows back out of a real database. And that a
 * shell then runs what was submitted is `crates/shell-integration/tests/real_shells.rs`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { forgetTriggerRuns } from "../lib/triggers";
import { paneObservability } from "./TerminalPane";

/** The id `pty_spawn` answers with. Every backend event names this one. */
const BACKEND_PANE = "backend-1";
const ROOT = "/Users/dev/Projects/tervin";
/** The Block the match happens in: the pane's foreground process when the trigger fires. */
const MATCHED_BLOCK = "block_cargo_build";

/** Every handler the app registered, by the event it registered for. */
let handlers: Map<string, ((payload: unknown) => void)[]>;
/** Every `pty_write`, decoded, so "nothing was submitted" is assertable. */
let written: string[];
/** Every `rules_evaluate`, so the name the gate was asked under is assertable. */
let asked: { command: string; cwd: string | null; trigger: string | null }[];
/** The rules engine's pending set, as `rules_pending` would serve it. */
let pending: api.ApprovalRequest[];
/** Every `thread_start` request, so what was sent — and what was not — is assertable. */
let started: api.ThreadStartRequest[];

async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of handlers.get(event) ?? []) handler(payload);
  });
}

function trigger(over: Partial<api.Trigger> = {}): api.Trigger {
  return {
    id: "t_rust_error",
    name: "Rust error",
    pattern: "^error(\\[E\\d+\\])?:",
    enabled: true,
    actions: [{ action: "notify" }],
    source: "global",
    ...over,
  };
}

function triggerSet(over: Partial<api.TriggerSet> = {}): api.TriggerSet {
  return {
    triggers: [trigger()],
    project: [],
    project_consent: { state: "given", at: "2026-08-17T09:00:00Z" },
    problems: [],
    in_force: 1,
    max_enabled: 32,
    max_stored: 200,
    unreadable: null,
    ...over,
  };
}

/** A match, in the shape and on the event the host actually sends. */
function fired(over: Partial<api.TriggerFired> = {}): api.TriggerFired {
  return {
    paneId: BACKEND_PANE,
    blockId: MATCHED_BLOCK,
    triggerId: "t_rust_error",
    triggerName: "Rust error",
    line: 12,
    text: "error[E0308]: mismatched types",
    notify: false,
    run: [],
    startThread: [],
    withheld: null,
    ...over,
  };
}

/** A finished Block, delivered on the event and in the shape the host sends. */
function block(id: string, command: string, exitCode: number): api.BlockSummary {
  return {
    id,
    pane_id: BACKEND_PANE,
    thread_id: null,
    command,
    cwd: ROOT,
    host: "local",
    project: null,
    started_at: "2026-08-17T09:30:00.000Z",
    duration_ms: 4200,
    exit_code: exitCode,
    status: exitCode === 0 ? "succeeded" : "failed",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 0,
    output_truncated: false,
    git_branch: null,
    error_count: exitCode === 0 ? 0 : 1,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "",
  };
}

/**
 * Every capability unknown, which is what a runtime that has said nothing yet reports.
 *
 * A Thread that has just started has observed nothing about itself, and the honest value
 * for each of these is `unknown` rather than an assumption in either direction — the
 * strip in `ThreadPanel` draws exactly that, which is the point of it existing.
 */
function unknownCapabilities(): api.Capabilities {
  const unknown: api.CapabilityLevel = { level: "unknown" };
  return {
    tier: "structured",
    plan_mode: unknown,
    resume: unknown,
    tool_events: unknown,
    file_edits: unknown,
    native_permission_bridge: unknown,
    mcp: unknown,
    hooks: unknown,
    subagents: unknown,
    reasoning_text: unknown,
    image_input: unknown,
    cost_reporting: unknown,
    model_selection: unknown,
    remote_execution: unknown,
    multi_turn: unknown,
    concurrent_turns: unknown,
    interrupt: unknown,
  };
}

/** A request the rules engine would raise, with the actor the host composes. */
function askAbout(command: string, id: string): api.ApprovalRequest {
  return {
    id,
    action: command,
    kind: "command",
    cwd: ROOT,
    host: "local",
    thread_id: null,
    // `ActionContext::trigger` composes this from the name passed to `rules_evaluate`.
    // Written out rather than imported, so a change to the wording fails here as well as
    // in `triggers.sentence.test.ts`, which is the test that reads it out of the Rust.
    actor: "trigger “Rust error”",
    risk: {
      level: "critical",
      categories: ["destructive"],
      reasons: ["Removes files recursively from the filesystem root."],
      side_effects: ["Deletes files."],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Removes files recursively from the filesystem root.",
    interceptable: true,
    created_at: "2026-08-17T09:31:00.000Z",
    available_scopes: [{ scope: "once" }, { scope: "workspace" }],
  };
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  // jsdom lays nothing out, so the Thread timeline's scroll-to-bottom has nothing to
  // scroll. Stubbed rather than avoided: the Deck assertion below opens the Agents
  // surface, which mounts the panel beside it.
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  resetWorkspace();
  // What each trigger has done recently outlives any component — that is what stops a
  // trigger firing on its own output — so it has to be cleared between tests, and the
  // one subscription the module keeps for finished Blocks with it.
  forgetTriggerRuns();
  handlers = new Map();
  written = [];
  asked = [];
  pending = [];
  started = [];

  vi.spyOn(api, "on").mockImplementation(async (name: string, handler: unknown) => {
    const list = handlers.get(name) ?? [];
    list.push(handler as (payload: unknown) => void);
    handlers.set(name, list);
    return () => {};
  });
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: BACKEND_PANE,
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyWrite").mockImplementation(async (_paneId, data) => {
    written.push(new TextDecoder().decode(data));
  });
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "workflows").mockRejectedValue(new Error("no workflows in this fixture"));
  vi.spyOn(api, "triggersList").mockResolvedValue(triggerSet());

  vi.spyOn(api, "rulesEvaluate").mockImplementation(
    async (command, cwd, triggerName = null) => {
      asked.push({ command, cwd, trigger: triggerName });
      // Anything the test did not queue a question for is allowed, which is what the
      // engine answers when no rule matches.
      const request = pendingFor.get(command);
      if (!request) {
        return {
          decision: { decision: "allow" as const, reason: "No rule matched." },
          expansion: null,
        };
      }
      // The engine inserts into its pending set as it decides, not when a sheet draws
      // the question — `policy.rs` does it in `evaluate`.
      pending = [...pending, request];
      return { decision: { decision: "require_approval" as const, request }, expansion: null };
    },
  );
  vi.spyOn(api, "rulesPending").mockImplementation(async () => [...pending]);
  vi.spyOn(api, "rulesResolve").mockImplementation(async (requestId, outcome) => {
    pending = pending.filter((request) => request.id !== requestId);
    if (outcome.outcome === "approve") return { result: "approved", command: null };
    return { result: "denied", command: null };
  });

  vi.spyOn(api, "blockOutput").mockResolvedValue(
    "error[E0308]: mismatched types\nerror: could not compile `tervin-core`\n",
  );
  vi.spyOn(api, "threadStart").mockImplementation(async (request) => {
    started.push(request);
    return {
      thread_id: "thr_1",
      profile_id: "p_claude",
      runtime_id: "claude-code",
      capabilities: unknownCapabilities(),
      permissions: {
        mode: "default",
        tervin_can_intercept: true,
        explanation: "Tervin gates this session's tool calls.",
      } as api.PermissionState,
      placement: {
        kind: "isolated" as const,
        worktree: {
          path: `${ROOT}/.tervin/worktrees/thr_1`,
          cwd: `${ROOT}/.tervin/worktrees/thr_1`,
          repo: ROOT,
          branch: "tervin/thr_1",
        },
      },
      attachment_notices: [],
    };
  });
  vi.spyOn(api, "threadInfo").mockResolvedValue(null);

  pendingFor = new Map();
});

/** Questions the rules engine will raise, by the command that raises one. */
let pendingFor = new Map<string, api.ApprovalRequest>();

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function text(testid: string): string | null {
  return document.querySelector(`[data-testid="${testid}"]`)?.textContent ?? null;
}

function all(testid: string): Element[] {
  return [...document.querySelectorAll(`[data-testid="${testid}"]`)];
}

/** The pane every trigger command would go to, once it can report what one did. */
function activePaneId(): string {
  const s = useWorkspace.getState();
  return s.tabs.find((t) => t.id === s.activeTabId)!.activePaneId!;
}

/** Let everything already queued run, the way `lib/steprunner.test.ts` does. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 24; i++) await Promise.resolve();
  });
}

async function openTasks(): Promise<void> {
  await mountApp();
  await act(async () => {
    useWorkspace.getState().setSurface("tasks");
  });
  // Both lists are read on mount; every claim about the column waits on the answer.
  await settle();
}

/**
 * Fire a trigger and let the command it matched in reach its prompt.
 *
 * Two steps because they are two steps in the product: a match lands in the middle of a
 * command by construction — matching build output is the whole point — and a trigger's
 * command is typed at the prompt that command ends at and nowhere else.
 */
async function fire(over: Partial<api.TriggerFired> = {}): Promise<void> {
  await emit(api.TRIGGER_FIRED_EVENT, fired(over));
  await settle();
  await emit("block://finished", block(MATCHED_BLOCK, "cargo build", 101));
  await settle();
}

describe("the Tasks surface: what a trigger is and when it last matched", () => {
  it("reads_a_trigger_as_the_condition_this_build_has_and_what_a_match_does", async () => {
    vi.spyOn(api, "triggersList").mockResolvedValue(
      triggerSet({
        triggers: [
          trigger({
            actions: [
              { action: "capture" },
              { action: "start_thread", prompt: "Find the cause.", attach_output: true },
            ],
          }),
        ],
      }),
    );
    await openTasks();

    expect(text("tasks-trigger-name")).toBe("Rust error");
    // The pattern exactly as stored, and the actions in the words the editor uses,
    // because both halves come from `lib/triggers.ts` and neither screen writes its own.
    expect(text("tasks-trigger-sentence")).toBe(
      "when output matches /^error(\\[E\\d+\\])?:/ · note the match on the Block · " +
        "start a Thread with the output attached",
    );
    // Nothing about a push and nothing about a schedule. Spec 21.5's example sentence
    // names three conditions and this build evaluates one; a column standing empty for
    // the other two would be the interface implying it can evaluate them.
    expect(text("tasks-trigger-sentence")).not.toMatch(/push|schedule|09:00/);
    expect(text("tasks-trigger-state")).toBe("in force");
    expect(text("tasks-triggers-count")).toBe("1 in force");
  });

  it("says_it_has_not_matched_since_this_window_opened_rather_than_never", async () => {
    await openTasks();

    // The narrow claim, and it is narrow because nothing on disk carries a timestamp:
    // `trigger.rs` counts matches to rate-limit them and keeps no clock. "Never fired"
    // would be a claim about history this build does not hold.
    expect(text("tasks-trigger-lastfired")).toBe("Has not matched since this window opened");
    // And the column says so once, at the top, rather than qualifying every row.
    expect(text("tasks-triggers-division")).toContain("Times below are this window's");
  });

  it("draws_the_time_of_a_match_this_window_actually_saw", async () => {
    await openTasks();
    await emit(api.TRIGGER_FIRED_EVENT, fired());
    await settle();

    // Recorded from the event the product handles, not from a call this surface makes:
    // nothing here polls for a trigger's history, because there is nothing to poll.
    const at = useWorkspace.getState().triggerFires["t_rust_error"];
    expect(at, "the match was not recorded").toBeTypeOf("number");
    expect(text("tasks-trigger-lastfired")).toBe(
      `Last matched ${new Date(at!).toLocaleTimeString([], { hour12: false })}`,
    );
  });

  it("states_that_settings_is_the_editor_and_offers_no_second_one", async () => {
    await openTasks();

    // The division spec 21.8 draws for Hosts, in the same words and in both files. Two
    // ways to reach one list is how one of them goes stale, so this column watches and
    // does not edit.
    expect(text("tasks-triggers-division")).toContain(
      "Settings → Triggers is the editor; this is where a trigger is watched",
    );
    // No field, no tick box and no Remove: every control that changes a trigger is in
    // Settings, and a second set of them here would be a second thing to keep in step.
    const group = document.querySelector('[data-testid="tasks-trigger-row"]')!;
    expect(group.querySelectorAll("input, textarea, button")).toHaveLength(0);
  });

  it("tells_a_set_that_could_not_be_read_apart_from_a_set_that_is_empty", async () => {
    vi.spyOn(api, "triggersList").mockResolvedValue(
      triggerSet({
        triggers: [],
        in_force: 0,
        unreadable:
          "Your saved triggers could not be read, so none are running: expected value at line 1. " +
          "Saving in Settings replaces the stored set.",
      }),
    );
    await openTasks();

    // The host's own sentence, and no empty state under it: "you have written none" and
    // "the ones you wrote are not running" are different claims, and the second one is
    // the reason `unreadable` crosses the boundary at all.
    expect(text("tasks-triggers-unreadable")).toContain("could not be read");
    expect(all("tasks-triggers-empty")).toHaveLength(0);
  });

  it("says_which_of_a_committed_triggers_actions_the_project_answer_is_holding", async () => {
    vi.spyOn(api, "triggersList").mockResolvedValue(
      triggerSet({
        triggers: [],
        project: [
          trigger({
            id: "t_committed",
            name: "Build failed",
            source: "project",
            actions: [{ action: "run", command: "make clean" }],
          }),
        ],
        project_consent: { state: "unasked" },
        in_force: 1,
      }),
    );
    await openTasks();

    // In force, because it is: matching runs nothing, and the pattern is being matched
    // against every line arriving in every pane. What is held is the action that leaves
    // the pane, named and counted.
    expect(text("tasks-trigger-state")).toBe("in force");
    expect(text("tasks-trigger-note")).toContain("1 command it runs");
    expect(text("tasks-trigger-note")).toContain("The pattern is matching now");
  });
});

describe("a command a trigger asked for goes through the gate a typed one goes through", () => {
  it("a_triggered_high_risk_command_is_not_auto_approved", async () => {
    pendingFor.set("rm -rf /", askAbout("rm -rf /", "req_rm"));
    await openTasks();
    await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));

    await fire({ run: ["rm -rf /"] });

    // The claim the whole slice turns on. Being triggered makes nothing pre-approved:
    // the command reached Tervin Rules, the answer was a question, and nothing was
    // written into the pane while that question is unanswered.
    // The pane's own directory rather than the project root: `rm -rf build` is a
    // different act depending on where it runs, and the classifier is told which by this.
    expect(asked).toEqual([
      { command: "rm -rf /", cwd: useWorkspace.getState().panes[activePaneId()]!.cwd, trigger: "Rust error" },
    ]);
    expect(asked[0]!.trigger).toBe("Rust error");
    expect(written).toEqual([]);
    // And the question is in the engine's pending set, which is where the approval sheet
    // draws it from — the same list a command somebody typed would land in.
    await waitFor(() =>
      expect(useWorkspace.getState().pendingApprovals.map((r) => r.id)).toEqual(["req_rm"]),
    );
    expect(useWorkspace.getState().pendingApprovals[0]!.actor).toBe("trigger “Rust error”");
    // Interceptable, not observed: a denial here means the bytes are never written, and
    // the sheet must not say "observed" over a gate that genuinely holds.
    expect(useWorkspace.getState().pendingApprovals[0]!.interceptable).toBe(true);
  });

  it("shows_the_trigger_as_waiting_while_its_question_is_unanswered_and_does_not_answer_it", async () => {
    pendingFor.set("rm -rf /", askAbout("rm -rf /", "req_rm"));
    await openTasks();
    await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));

    await fire({ run: ["rm -rf /"] });

    // Spec 21.5: *a trigger that would run something the current mode cannot approve
    // unattended is shown as waiting and stays waiting. It does not escalate itself.*
    await waitFor(() => expect(text("tasks-trigger-state")).toBe("waiting"));
    expect(text("tasks-trigger-note")).toContain("waiting for a decision");
    // Nothing on the row answers it. The one control in this product that decides a
    // permission is the approval sheet, and it is not in this column.
    const row = document.querySelector('[data-testid="tasks-trigger-row"]')!;
    expect(row.querySelectorAll("button")).toHaveLength(0);

    // It stays waiting for as long as the question does. Time passing is not consent.
    await settle();
    expect(text("tasks-trigger-state")).toBe("waiting");
  });

  it("a_denied_command_is_never_written_and_the_row_stops_waiting", async () => {
    pendingFor.set("rm -rf /", askAbout("rm -rf /", "req_rm"));
    await openTasks();
    await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));
    await fire({ run: ["rm -rf /"] });
    await waitFor(() => expect(text("tasks-trigger-state")).toBe("waiting"));

    // Answered the way the approval sheet's buttons answer it — the store's own action,
    // with the same payload — rather than by reaching into the runner.
    await act(async () => {
      await useWorkspace.getState().resolveApproval("req_rm", { outcome: "deny" });
    });
    await settle();

    expect(written).toEqual([]);
    await waitFor(() => expect(text("tasks-trigger-state")).toBe("in force"));
    // Said once, in the rail: a command ran, or did not, in a pane nobody was watching.
    expect(useWorkspace.getState().notices.join("\n")).toContain("Trigger “Rust error”");
  });

  it("an_approved_command_is_submitted_once_at_the_pane_s_prompt", async () => {
    pendingFor.set("cargo check", askAbout("cargo check", "req_check"));
    await openTasks();
    await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));
    await fire({ run: ["cargo check"] });
    await waitFor(() => expect(text("tasks-trigger-state")).toBe("waiting"));

    await act(async () => {
      await useWorkspace.getState().resolveApproval("req_check", {
        outcome: "approve",
        scope: "once",
      });
    });
    await settle();

    // Once, with the carriage return the step runner appends and nothing else.
    expect(written).toEqual(["cargo check\r"]);
  });
});

describe("a Thread a trigger started is findable in the Deck as the trigger's", () => {
  it("names_the_trigger_that_caused_it_and_attaches_the_block_it_matched_in", async () => {
    await openTasks();
    await fire({
      startThread: [{ prompt: "This build failed. Find the cause.", attachOutput: true }],
    });

    // The trigger author's own words, unedited, and exactly one attachment: the command
    // that failed and its output, named by the Block they came from.
    expect(started).toHaveLength(1);
    expect(started[0]!.prompt).toBe("This build failed. Find the cause.");
    expect(started[0]!.attachments).toEqual([
      {
        kind: "block",
        block_id: MATCHED_BLOCK,
        command: "cargo build",
        output: "error[E0308]: mismatched types\nerror: could not compile `tervin-core`\n",
      },
    ]);

    // The Deck, which is the surface a Thread nobody started has to be accountable on.
    await act(async () => {
      useWorkspace.getState().setSurface("agents");
    });
    await settle();
    expect(document.body.textContent).toContain(
      "Trigger “Rust error”: This build failed. Find the cause.",
    );
  });

  it("starts_nothing_and_sends_nothing_for_an_action_that_did_not_ask_to_attach", async () => {
    await openTasks();
    await fire({
      startThread: [{ prompt: "This build failed. Find the cause.", attachOutput: false }],
    });

    // A refusal rather than a smaller version of the same action: a Thread with no
    // failure in it is a different claim under the same name, and the opt-in is the only
    // consent there is for output leaving the machine on a trigger's say-so.
    expect(started).toEqual([]);
    expect(api.blockOutput).not.toHaveBeenCalled();
    expect(useWorkspace.getState().notices.join("\n")).toContain(
      "nothing was started and nothing left this machine",
    );
  });
});
