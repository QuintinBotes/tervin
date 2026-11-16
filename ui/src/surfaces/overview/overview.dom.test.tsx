/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import type * as api from "../../lib/api";
import { keymapFor } from "../../lib/keymap";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../../lib/store";
import { OverviewSurface } from "./OverviewSurface";

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_one", profileId: "p1", runtimeId: "claude-code", title: "fix the flaky auth test",
    state: "executing", events: [], capabilities: null, permissions: null, paneId: null,
    info: null, ...over,
  };
}

function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req", action: "rm -rf ./build", kind: "command", cwd: "/repo", host: "local",
    thread_id: "thr_wait", actor: "claude-code",
    risk: { level: "high", categories: [], reasons: [], side_effects: [], matched_rule: null, enforceable: true },
    reason: "Deletes files.", interceptable: true, created_at: "2026-11-14T11:59:00Z",
    available_scopes: [{ scope: "once" }], ...over,
  } as api.ApprovalRequest;
}

const TASK: api.Task = {
  id: "1", project_root: "/repo", spec_id: null, key: "TERV-1", title: "Seal the ledger", body: "",
  status: "in_review", role_id: null, execution_mode: "single_agent", isolation: "worktree",
  branch: null, worktree: null, port: null, thread_id: null, created_at: "2026-11-01T09:00:00Z",
  updated_at: "2026-11-01T09:00:00Z", archived_at: null,
};

const GATE: api.GateReview = {
  gate: {
    id: "gate_1", kind: "pr", task_id: "1", spec_id: null, thread_id: null,
    summary: "Ready for review", deadline_kind: "nothing_waiting",
    requested_at: "2026-11-14T11:55:00Z", answered_at: null, answer: null,
  },
  task: TASK, thread_live: false, merge_target: null,
};

const RUN = {
  id: "run_1", seq: 1, parent_id: null, actor: { kind: "agent", runtime_id: "codex" },
  intent: "cargo test --workspace", cwd: "/repo", repo_root: "/repo", worktree: null, branch: "main",
  started_at: "2026-11-14T09:00:00Z", ended_at: "2026-11-14T09:01:00Z", exit_code: 0,
  outcome: "ok", gate: "observed", thread_id: null, block_id: null, cost_json: null,
  task_id: null, spec_hash: null, hash: "a".repeat(64), prev_hash: "0".repeat(64),
} as api.SealedRun;

const INDEX: api.IndexStatus = { root: "/repo", files: 1204, directories: 88, truncated: false, duration_ms: 412 };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}

/** What each of the four commands answers; a function so one test can fail or hold one. */
let answers: Record<string, () => unknown>;
let calls: string[];

function seed(threads: ThreadView[] = [], over: Record<string, unknown> = {}): void {
  useWorkspace.setState({
    surface: "overview",
    threads: Object.fromEntries(threads.map((t) => [t.id, t])),
    activeThreadId: null, pendingApprovals: [], tasks: [], gitStatus: null, keybindings: {},
    appearance: DEFAULT_APPEARANCE,
    ...over,
  });
}

beforeEach(() => {
  answers = {
    gate_list: () => [GATE],
    task_list: () => [{ task: TASK, criteria: [] }],
    ledger_recent: () => [RUN],
    path_index_status: () => INDEX,
  };
  calls = [];
  seed();
  // Only the IPC transport is substituted; the wrappers, the hook and the components run.
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke(command: string) {
      calls.push(command);
      const answer = answers[command];
      if (!answer) throw new Error(`unstubbed command ${command}`);
      try { return Promise.resolve(answer()); } catch (error) { return Promise.reject(error as Error); }
    },
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

async function show() {
  const view = render(<OverviewSurface />);
  await view.findByText(/Last read at/);
  return view;
}

function section(view: ReturnType<typeof render>, id: string): HTMLElement {
  return view.getByTestId(`overview-${id}`);
}

describe("Overview, mounted over the reads the window already had", () => {
  it("draws_every_section_from_four_reads_that_already_exist_and_invokes_nothing_else", async () => {
    const view = await show();
    expect([...new Set(calls)].sort()).toEqual(["gate_list", "ledger_recent", "path_index_status", "task_list"]);
    for (const id of ["waiting", "running", "gates", "tasks", "runs", "repository", "knowledge"]) {
      expect(section(view, id), `no ${id} section`).toBeTruthy();
    }
    expect(section(view, "gates").textContent).toContain("TERV-1 Seal the ledger");
    expect(section(view, "tasks").textContent).toContain("Review and approval");
    expect(section(view, "runs").textContent).toContain("cargo test --workspace");
    expect(section(view, "runs").textContent).toContain("Observed, not gated");
    expect(section(view, "knowledge").textContent).toContain("1204");
    // The one section the design draws that no existing read can fill, named rather than blank.
    expect(view.getByTestId("overview-absences").textContent).toContain("Recent verdicts");
    expect(view.getByTestId("overview-absences").textContent).toContain("verdict_recent");
  });

  it("says_nothing_is_waiting_on_you_in_the_same_words_as_the_agents_inbox", async () => {
    const view = await show();
    const waiting = section(view, "waiting");
    expect(waiting.querySelector(".glow-empty-absent")!.textContent).toBe("Nothing is waiting on you.");
    expect([...waiting.querySelectorAll("kbd")].map((k) => k.textContent)).toEqual([keymapFor({}).keysFor("surface.ledger")]);
  });

  it("says_nothing_running_and_routes_to_specs", async () => {
    const view = await show();
    const running = section(view, "running");
    expect(running.textContent).toContain("Nothing running.");
    expect(running.textContent).toContain("add a Task to the Board");
    expect([...running.querySelectorAll("kbd")].map((k) => k.textContent)).toEqual([keymapFor({}).keysFor("surface.specs")]);
  });

  it("the_thread_sections_say_they_are_this_windows_threads", async () => {
    const view = await show();
    for (const id of ["waiting", "running"]) expect(section(view, id).textContent).toContain("This window only");
    // The reads are the project's, so they do not carry the window's qualifier.
    expect(section(view, "runs").textContent).not.toContain("This window only");
  });

  it("a_failed_read_names_the_section_it_took_gives_the_hosts_reason_and_leaves_the_others_drawn", async () => {
    answers.gate_list = () => { throw new Error("the board file is locked"); };
    const view = await show();
    const gates = section(view, "gates");
    expect(gates.textContent).toContain("The open gates could not be read");
    expect(gates.textContent).toContain("the board file is locked");
    expect(gates.textContent).not.toContain("No gate is open");
    expect(within(gates).getByRole("button", { name: "Read again" })).toBeTruthy();
    expect(section(view, "runs").textContent).toContain("cargo test --workspace");
    expect(section(view, "tasks").textContent).toContain("Review and approval");
    expect(section(view, "knowledge").textContent).toContain("1204");
  });

  it("read_again_reads_again_and_the_surface_says_when_it_last_read", async () => {
    const view = await show();
    expect(calls).toHaveLength(4);
    answers.ledger_recent = () => [{ ...RUN, id: "run_2", intent: "pnpm lint" }];
    fireEvent.click(within(view.getByTestId("overview-read-again")).getByRole("button"));
    await view.findByText("pnpm lint");
    expect(calls).toHaveLength(8);
    expect(view.getByTestId("overview-read-at").textContent).toMatch(/^Last read at \d{2}:\d{2}\.$/);
  });

  it("opening_a_thread_row_selects_the_thread_and_shows_agents", async () => {
    seed([thread({ id: "thr_run", title: "port the parser" })]);
    const view = await show();
    fireEvent.click(within(section(view, "running")).getByText("port the parser"));
    expect(useWorkspace.getState().activeThreadId).toBe("thr_run");
    expect(useWorkspace.getState().surface).toBe("agents");
  });

  it("a_waiting_row_states_waiting_in_words_and_not_only_in_amber", async () => {
    seed(
      [thread({ id: "thr_wait", state: "waiting_for_permission", role: { id: "r", name: "Reviewer" } })],
      { pendingApprovals: [request({ id: "a", interceptable: false }), request({ id: "b" })] },
    );
    const view = await show();
    const row = within(section(view, "waiting")).getByText("fix the flaky auth test").closest("tr")!;
    expect(row.textContent).toContain("waiting for permission · observed");
    expect(row.textContent).toContain("2 decisions waiting");
    expect(row.textContent).toContain("Reviewer");
    // The count is Threads, which is what the bell counts, and not the two decisions.
    expect(section(view, "waiting").querySelector(".glow-chip")!.textContent).toBe("1");
  });

  it("draws_no_progress_bar_no_meter_and_no_percentage", async () => {
    seed([thread()], {
      tasks: [{ id: "bt", kind: "project_index", title: "Indexing /repo", state: "running",
        started_at: "2026-11-14T11:59:50Z", progress: { done: 340, unit: "files" } }],
    });
    answers.task_list = () => [{ task: TASK, criteria: [
      { id: "c1", task_id: "1", text: "It works", test_name: null, met_at: "2026-11-02T09:00:00Z" },
      { id: "c2", task_id: "1", text: "It is documented", test_name: null, met_at: null },
    ] }];
    const view = await show();
    expect(section(view, "knowledge").textContent).toContain("340 files");
    expect(section(view, "tasks").textContent).toContain("1 of 2 acceptance criteria marked met by a person");
    expect(view.container.querySelectorAll('[role="progressbar"], progress, meter, [aria-valuenow]')).toHaveLength(0);
    expect(view.container.textContent).not.toContain("%");
  });

  it("is_drawn_the_same_with_quiet_chrome_on_and_off", async () => {
    // The clock alone is faked, so "Last read at" cannot differ across a minute boundary.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-11-14T12:00:00Z") });
    const drawn: string[] = [];
    for (const quietChrome of [true, false]) {
      seed([thread()], { appearance: { ...DEFAULT_APPEARANCE, quietChrome } });
      const view = await show();
      drawn.push(view.container.innerHTML);
      cleanup();
    }
    expect(drawn[0]!.length).toBeGreaterThan(500);
    expect(drawn[1]).toBe(drawn[0]);
  });

  it("an_answer_that_arrives_after_unmount_is_dropped", async () => {
    const held = deferred<api.GateReview[]>();
    answers.gate_list = () => held.promise;
    const failures = vi.spyOn(console, "error").mockImplementation(() => {});
    const view = render(<OverviewSurface />);
    await view.findByText("cargo test --workspace");
    view.unmount();
    await act(async () => { held.resolve([GATE]); await held.promise; });
    expect(failures).not.toHaveBeenCalled();
  });

  it("an_older_answer_that_arrives_after_a_newer_read_is_dropped", async () => {
    const first = deferred<api.SealedRun[]>();
    answers.ledger_recent = () => first.promise;
    const view = render(<OverviewSurface />);
    await view.findByText("TERV-1 Seal the ledger");
    answers.ledger_recent = () => [{ ...RUN, intent: "the newer read" }];
    fireEvent.click(within(view.getByTestId("overview-read-again")).getByRole("button"));
    await view.findByText("the newer read");
    await act(async () => { first.resolve([{ ...RUN, intent: "the older read" }]); await first.promise; });
    expect(view.queryByText("the older read")).toBeNull();
    expect(view.getByText("the newer read")).toBeTruthy();
  });
});
