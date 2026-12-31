/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import type { BreakerLogEntry, KeptFinding, LedgerVerification, RunFilter, SealedRun, ThreadCheckpoints, Trace, TraceBlock, TervinEvent } from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import * as pasteboard from "../../lib/pasteboard";
import { RunsSurface } from "./RunsSurface";

function run(id: string, seq: number): SealedRun {
  return {
    id, seq, parent_id: null, actor: { kind: "agent", runtime_id: "codex" },
    intent: `intent ${id}`, cwd: "/repo", repo_root: "/repo", worktree: null, branch: "main",
    started_at: "2026-09-18T09:00:00Z", ended_at: "2026-09-18T09:01:00Z",
    exit_code: 0, outcome: "ok", gate: "observed", thread_id: `thread-${id}`,
    block_id: `block-${id}`, cost_json: null, task_id: null, spec_hash: null,
    role_id: null, role_name: null,
    hash: "a".repeat(64), prev_hash: "0".repeat(64),
  };
}

function block(id: string): TraceBlock {
  return {
    id: `block-${id}`, pane_id: "pane", session_id: "session", thread_id: `thread-${id}`,
    command: `command ${id}`, cwd: "/repo", host: "local", shell: "zsh", project: "/repo",
    started_at: "2026-09-18T09:00:00Z", ended_at: "2026-09-18T09:01:00Z", duration_ms: 60000,
    exit_code: 0, status: "succeeded", output: { inline: btoa(`output ${id}`), spill_path: null, total_bytes: new TextEncoder().encode(`output ${id}`).length, truncated: false },
    git: { repo_root: "/repo", branch: "main", dirty: false, head_sha: "abc" },
    parsed: { paths: [], urls: [], ports: [], diagnostics: [], tests: null, error_count: 0, warning_count: 0 },
    tags: [], note: null, bookmarked: false, artifacts: [],
  };
}

function event(id: string): TervinEvent {
  return {
    id: `event-${id}`, thread_id: `thread-${id}`, ts: "2026-09-18T08:00:00Z",
    agent: { runtime_id: "codex", display_name: "Codex", tier: "cli" },
    project: "/repo", cwd: "/repo", summary: `event summary ${id}`, raw: null, links: [],
    payload: { type: "runtime.unclassified", raw_payload: { untouched: `payload ${id}` } },
  };
}

function trace(id: string, seq: number): Trace {
  return { run: run(id, seq), block: block(id), events: [event(id)], event_rows_read: 1,
    event_limit: 1000, event_limit_reached: false, thread_present: true, warden: null };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

let traces: Record<string, Trace | Promise<Trace>>;
let listing: (filter: RunFilter) => SealedRun[] | Promise<SealedRun[]>;
let markdown: string | Promise<string>;
let checkpoints: ThreadCheckpoints;
let breakerLogs: Record<string, BreakerLogEntry[] | null>;
const STATEMENT = '{"_type":"https://in-toto.io/Statement/v1"}';
let verification: LedgerVerification | Promise<LedgerVerification>;
let calls: { command: string; args: Record<string, unknown> }[];
let writeText: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>;

beforeEach(() => {
  traces = { alpha: trace("alpha", 2), beta: trace("beta", 1) };
  listing = () => [run("alpha", 2), run("beta", 1)];
  checkpoints = { root: null, rows: [] };
  breakerLogs = {};
  useWorkspace.setState({ blockCheckpoints: {} });
  markdown = "# alpha trace\ncommand alpha";
  verification = { result: "intact", checked: 2 };
  calls = [];
  writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue();
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  Object.defineProperty(document, "execCommand", { configurable: true, value: vi.fn(() => false) });
  pasteboard.clear();
  useWorkspace.setState({ appearance: { ...useWorkspace.getState().appearance, pasteHistory: true } });
  // Only the IPC transport is substituted; wrappers, hook, components and clipboard run.
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke(command: string, args: Record<string, unknown>) {
      calls.push({ command, args });
      if (command === "run_list") return Promise.resolve(listing(args.filter as RunFilter));
      if (command === "run_trace") return Promise.resolve(traces[String(args.id)]);
      if (command === "run_trace_markdown") return Promise.resolve(markdown);
      if (command === "run_trace_statement") return Promise.resolve(STATEMENT);
      if (command === "checkpoint_blocks") return Promise.resolve(checkpoints);
      if (command === "circuit_breaker_run_log") return Promise.resolve(breakerLogs[String(args.runId)] ?? null);
      if (command === "ledger_verify") return Promise.resolve(verification);
      throw new Error(`unstubbed command ${command}`);
    },
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  pasteboard.clear();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

async function show() {
  const view = render(<RunsSurface />);
  await view.findByText("intent alpha");
  return view;
}

async function select(view: ReturnType<typeof render>, id = "alpha") {
  fireEvent.click(view.getByText(`intent ${id}`));
  await view.findByTestId("run-trace");
}

describe("an Orbit run's trace (spec 018)", () => {
  it("an_orbit_trace_is_titled_as_reported_and_every_tag_is_an_orbit_category_word", async () => {
    const entry = (key: string, category: string, text: string) => ({
      kind: "entry" as const,
      value: { key, at: 1, time: "2026-12-17T04:40:01Z", event: "e", category, kind: "k", text, event_id: null, data: null },
    });
    traces.alpha = {
      ...trace("alpha", 2),
      run: { ...run("alpha", 2), id: "run_orbit1", actor: { kind: "external", tool: "orbit" }, gate: "ungated" },
      reported: [
        entry("1", "state", "QUEUED -> RUNNING"),
        entry("2", "question", "Which cache should the reader use?"),
        { kind: "raw", value: "not json" },
        entry("3", "cost", "usage recorded"),
      ],
    } as Trace;
    const view = await show();
    await select(view);
    const panel = await view.findByTestId("orbit-trace");
    expect(panel.querySelector("h3")!.textContent).toBe("Trace of run_orbit1, as reported by orbit");
    const tags = [...panel.querySelectorAll('[data-testid="orbit-trace-tag"]')].map((t) => t.textContent);
    expect(tags).toEqual(["state", "question", "cost"]);
    expect(panel.textContent).toContain("Which cache should the reader use?");
    expect(panel.textContent).toContain("not json");
    for (const claim of ["ran", "observed", "refused"]) expect(tags).not.toContain(claim);
  });
});

describe("Runs and the observed trace", () => {
  it("cb_log_rows_say_recorded_by_circuit_breaker_and_never_observed", async () => {
    // Spec 022 T025. The shapes are the ones `cb` 0.2.0 writes at 89ec3b1.
    breakerLogs.alpha = [
      { at: "2026-09-18T08:59:00Z", event: "transition", from: "OBSERVE", to: "EXPERIMENT" },
      { at: "2026-09-18T09:00:30Z", event: "observation", state: "EXPERIMENT", tool: "Bash", command: "npm test", exit: 1, tail: "1 failing" },
    ];
    const view = await show();
    await select(view);
    const section = await view.findByTestId("run-breaker");
    expect(section.getAttribute("aria-label")).toBe("circuit-breaker session");
    expect(section.textContent).toContain("open during this Run");
    expect(section.textContent).toContain("need not come from this Run");
    const rows = within(section).getAllByTestId("run-breaker-entry");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("transition");
    expect(rows[0]!.textContent).toContain("OBSERVE → EXPERIMENT");
    expect(rows[1]!.textContent).toContain("npm test; exit 1");
    for (const row of rows) {
      expect(row.textContent).toContain("recorded by circuit-breaker");
      expect(row.textContent).not.toMatch(/observed/i);
    }
  });

  it("a_run_no_session_is_known_for_draws_no_circuit_breaker_section", async () => {
    const view = await show();
    await select(view);
    await act(async () => { await Promise.resolve(); });
    expect(calls.some((call) => call.command === "circuit_breaker_run_log" && call.args.runId === "alpha")).toBe(true);
    expect(view.queryByTestId("run-breaker")).toBeNull();
  });

  it("a_sidecars_run_names_the_findings_it_left_and_what_became_of_each", async () => {
    const kept = (id: string, state: KeptFinding["state"]): KeptFinding => ({
      id, task_id: "tsk_1", run_id: "alpha", reviewer: "sidecar “lint”", head: null, patch: null, diff_mark: "", not_drawn: 0,
      finding: { id: null, path: "a.txt", line: 1, end_line: null, side: "new", severity: "minor", text: `Text of ${id}.`,
        failing_case: null, evidence: null, cut: [] },
      state, judged_by: null, judged_at: null, created_at: "2026-12-22T09:41:00Z",
    });
    traces.alpha = { ...trace("alpha", 2), findings: [kept("one", "candidate"), kept("two", "dropped")] };
    const view = await show();
    await select(view);
    const said = view.getByTestId("run-findings").textContent;
    expect(said).toContain("a.txt:1 (new), minor: Text of one. candidate, on Task tsk_1.");
    expect(said).toContain("Text of two. dropped, on Task tsk_1.");
    expect(said).toContain("The seal does not cover them.");
  });

  it("shows_the_recorded_task_on_the_run_list_that_can_be_filtered_by_it", async () => {
    listing = () => [{ ...run("alpha", 2), task_id: "task-alpha" }, run("beta", 1)];
    const view = await show();
    expect(view.getByText("intent alpha").closest("tr")!.textContent).toContain("Task task-alpha");
    expect(view.getByText("intent beta").closest("tr")!.textContent).not.toContain("task-alpha");
  });

  it("a_run_row_names_the_role_it_was_launched_under", async () => {
    // Spec 005 T028: the sealed `role_name`, beside the Run's id; nothing where none was recorded.
    listing = () => [{ ...run("alpha", 2), role_id: "role_t", role_name: "tester" }, run("beta", 1)];
    const view = await show();
    const launched = view.getByText("intent alpha").closest("tr")!;
    expect(launched.querySelector('[data-slot="run-role"]')!.textContent).toBe("tester");
    expect(launched.textContent).toContain("alphatester");
    expect(view.getByText("intent beta").closest("tr")!.querySelector('[data-slot="run-role"]')).toBeNull();
  });

  it("a_run_with_a_role_names_it_and_an_older_one_says_none_was_recorded", async () => {
    traces.alpha = { ...trace("alpha", 2), run: { ...run("alpha", 2), role_id: "role_t", role_name: "tester" } };
    const view = await show();
    await select(view);
    const named = view.getByTestId("run-trace").textContent!;
    expect(named).toContain("Roletester");
    expect(named).not.toContain("No Role was recorded on this Run.");
    await select(view, "beta");
    await view.findByText("command beta");
    expect(view.getByTestId("run-trace").textContent).toContain("No Role was recorded on this Run.");
  });

  it("calls_an_uninterceptable_permission_observed_even_when_its_risk_says_enforceable", async () => {
    (traces.alpha as Trace).events = [{ ...event("alpha"), payload: {
      type: "permission.requested", interceptable: false, risk: { enforceable: true },
    } }];
    const view = await show();
    await select(view);
    expect(view.getByTestId("run-trace").textContent).toContain("observed: Tervin could not stop this action");
  });

  it("an_unknot_row_is_drawn_self_reported", async () => {
    listing = () => [{ ...run("alpha", 1), actor: { kind: "external", tool: "unknot" } }];
    const view = await show();
    expect(view.getByText("intent alpha").closest("tr")!.textContent).toContain("unknot (self-reported)");
  });

  it("labels_external_actor_names_as_self_reported", async () => {
    const external = run("alpha", 2);
    external.actor = { kind: "external", tool: "claimed-tool" };
    listing = () => [external, run("beta", 1)];
    const view = await show();
    const row = view.getByText("intent alpha").closest("tr")!;
    expect(row.textContent).toContain("claimed-tool (self-reported)");
  });

  it("labels_a_sidecar_as_one_tervin_started_and_never_as_self_reported", async () => {
    const sidecar = run("alpha", 2);
    sidecar.actor = { kind: "sidecar", name: "indexer" };
    listing = () => [sidecar, run("beta", 1)];
    const view = await show();
    const row = view.getByText("intent alpha").closest("tr")!;
    expect(row.textContent).toContain("indexer (sidecar Tervin started)");
    expect(row.textContent).not.toContain("self-reported");
  });

  it("keeps_zero_duration_as_a_measurement", async () => {
    const zero = run("alpha", 2);
    zero.ended_at = zero.started_at;
    listing = () => [zero, run("beta", 1)];
    const view = await show();
    expect(view.getByText("intent alpha").closest("tr")!.textContent).toContain("0ms");
  });

  it("states_that_the_run_seal_does_not_seal_the_mutable_trace_attachments", async () => {
    const view = await show();
    await select(view);
    expect(view.getByTestId("run-trace").textContent).toContain("The seal covers the Run row, not its mutable Block or Thread events.");
  });

  it("labels_an_unenforceable_event_observed_and_renders_a_refusal_without_inventing_approval", async () => {
    const selected = traces.alpha as Trace;
    selected.events = [
      { ...event("alpha"), payload: { type: "permission.requested", risk: { enforceable: false } } },
      { ...event("alpha"), id: "refusal-alpha", summary: "refused action alpha", payload: { type: "permission.resolved", decision: "deny" } },
    ];
    selected.event_rows_read = 2;
    const view = await show();
    await select(view);
    expect(view.getByTestId("run-trace").textContent).toContain("observed: Tervin could not stop this action");
    expect(view.getByTestId("run-trace").textContent).toContain("refused action alpha");
    expect(view.getByTestId("run-trace").textContent).toContain('"decision": "deny"');
    expect(view.getByTestId("run-trace").textContent).not.toContain("Allowed by a gate");
  });

  /** The trace of a Run whose call another hook answered on, as the host assembles it (#824). */
  function answeredOn(intent: string, sentence: string, rewritten?: string) {
    const selected = { ...trace("alpha", 2), rewritten: sentence };
    selected.run = { ...selected.run, id: "rewritten-audit1", intent };
    selected.events = [
      { ...event("alpha"), id: "asked", summary: "$ git status", payload: { type: "command.proposed", command: "git status", risk: { enforceable: true } } },
      { ...event("alpha"), id: "answered", summary: sentence, payload: { type: "tool.rewritten", tool_use_id: "t1", tool_name: "Bash", hook: "PreToolUse:Bash", shown: "git status", rewritten } },
    ];
    traces[selected.run.id] = selected;
    listing = () => [selected.run, run("beta", 1)];
    return selected.run.id;
  }

  it("a_rewritten_call_draws_both_commands_and_never_the_rewrite_as_assessed", async () => {
    const sentence = "Tervin's hook was shown `git status`; your `PreToolUse:Bash` hook rewrote it to `rtk git status`, which Tervin's hook did not assess";
    const intent = "git status (as the agent asked for it; another hook rewrote it)";
    answeredOn(intent, sentence, "rtk git status");
    const view = render(<RunsSurface />);
    fireEvent.click(await view.findByText(intent));
    expect((await view.findByTestId("trace-rewritten")).textContent).toBe(sentence);
    const text = view.getByTestId("run-trace").textContent!;
    expect(text).toContain("Observed");
    expect(text).not.toContain("Allowed by a gate");
    // The one command with a risk beside it is the one that was assessed.
    const items = [...view.getByTestId("run-trace").querySelectorAll("li")];
    expect(items.filter((li) => li.textContent!.includes("risk")).map((li) => li.textContent!.includes("rtk"))).toEqual([false]);
  });

  it("a_call_another_hook_answered_carries_the_as_shown_sentence", async () => {
    const sentence = "`git status` is as shown to Tervin's hook; your `PreToolUse:Bash` hook answered on this call and may have rewritten it";
    const intent = "git status (as the agent asked for it; another hook may have rewritten it)";
    answeredOn(intent, sentence);
    const view = render(<RunsSurface />);
    fireEvent.click(await view.findByText(intent));
    expect((await view.findByTestId("trace-rewritten")).textContent).toBe(sentence);
    // A Run no other hook answered on says neither.
    fireEvent.click(view.getByText("intent beta"));
    await view.findByText("event summary beta");
    expect(view.queryByTestId("trace-rewritten")).toBeNull();
  });

  it("verifies_only_on_request_and_reports_the_measured_chain_result_with_its_limit", async () => {
    const view = await show();
    await select(view);
    expect(calls.some((call) => call.command === "ledger_verify")).toBe(false);
    expect(view.getByText(/Tamper-evident, not signed/)).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Verify chain" }));
    await view.findByText("2 rows checked; every seal agreed.");
    verification = { result: "broken", checked: 1, at_seq: 2, run_id: "alpha", detail: "row hash mismatch" };
    fireEvent.click(view.getByRole("button", { name: "Verify chain" }));
    await view.findByText(/First broken seal: row 2/);
    expect(view.getByTestId("runs-verification").textContent).toContain("row hash mismatch");
    verification = { result: "unsealable", checked: 1, at_seq: 2, run_id: "alpha", field: "intent", detail: "separator in field" };
    fireEvent.click(view.getByRole("button", { name: "Verify chain" }));
    await view.findByText(/Seal cannot decide at row 2/);
    expect(view.getByTestId("runs-verification").textContent).not.toContain("broken");
    verification = { result: "end_mismatch", checked: 40, recorded_seq: 50, last_seq: 40, detail: "the ledger recorded row 50 as its last, and row 40 is last now" };
    fireEvent.click(view.getByRole("button", { name: "Verify chain" }));
    await view.findByText(/The end does not match: the ledger recorded row 50/);
  });

  it("requests_a_bounded_page_and_copies_the_selected_trace_through_the_clipboard_contract", async () => {
    const view = await show();
    expect(calls[0]).toEqual({ command: "run_list", args: { filter: { task_id: null, spec_hash: null, limit: 50, cursor: null } } });
    await select(view);
    const detail = within(view.getByTestId("run-trace"));
    expect(detail.getByText("command alpha")).toBeTruthy();
    expect(detail.getByText("output alpha")).toBeTruthy();
    expect(detail.getByText("event summary alpha")).toBeTruthy();
    expect(detail.getByText(/payload alpha/)).toBeTruthy();
    // Both off-target records exist; a one-row fixture could not prove exclusion.
    expect(Object.keys(traces)).toEqual(["alpha", "beta"]);
    expect((traces.beta as Trace).block?.command).toBe("command beta");
    expect((traces.beta as Trace).events[0]?.thread_id).toBe("thread-beta");
    expect(view.getByTestId("run-trace").textContent).not.toContain("command beta");
    expect(view.getByTestId("run-trace").textContent).not.toContain("event summary beta");
    expect(detail.getByText("Observed, not gated")).toBeTruthy();
    expect(detail.getByText(/These are the Thread's events/)).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Copy as Markdown" }));
    await view.findByText("Trace copied as Markdown.");
    expect(calls).toContainEqual({ command: "run_trace_markdown", args: { id: "alpha" } });
    expect(writeText).toHaveBeenCalledWith(markdown);
    expect(pasteboard.entries()).toEqual([markdown]);
  });

  it("reports_clipboard_refusal_without_claiming_the_trace_was_copied", async () => {
    writeText.mockRejectedValue(new Error("not permitted"));
    const view = await show();
    await select(view);
    fireEvent.click(view.getByRole("button", { name: "Copy as Markdown" }));
    await view.findByText("The clipboard refused the trace.");
    expect(view.queryByText("Trace copied as Markdown.")).toBeNull();
    expect(pasteboard.entries()).toEqual([markdown]);
  });

  it("copy_as_in_toto_statement_copies_and_says_unsigned_and_not_a_signature", async () => {
    const view = await show();
    await select(view);
    fireEvent.click(view.getByRole("button", { name: "Copy as in-toto statement" }));
    await view.findByText(
      "Copied as an unsigned in-toto statement. This is not a signature: anyone who can rewrite the whole file can rewrite the chain with it.",
    );
    expect(calls).toContainEqual({ command: "run_trace_statement", args: { id: "alpha" } });
    expect(writeText).toHaveBeenCalledWith(STATEMENT);
  });

  it("a_refused_clipboard_says_the_clipboard_refused_the_statement_and_draws_no_copied", async () => {
    writeText.mockRejectedValue(new Error("not permitted"));
    const view = await show();
    await select(view);
    fireEvent.click(view.getByRole("button", { name: "Copy as in-toto statement" }));
    await view.findByText("The clipboard refused the statement.");
    expect(view.queryByText(/^Copied/)).toBeNull();
  });

  it("keeps_the_latest_selection_when_an_older_trace_succeeds_or_fails", async () => {
    const old = deferred<Trace>();
    traces.alpha = old.promise;
    const view = await show();
    fireEvent.click(view.getByText("intent alpha"));
    await select(view, "beta");
    await act(async () => old.resolve(trace("alpha", 2)));
    expect(view.getByTestId("run-trace").textContent).toContain("command beta");
    const failed = deferred<Trace>();
    traces.alpha = failed.promise;
    fireEvent.click(view.getByText("intent alpha"));
    await select(view, "beta");
    await act(async () => failed.reject(new Error("old failure")));
    expect(view.getByTestId("run-trace").textContent).toContain("command beta");
    expect(view.queryByText(/old failure/)).toBeNull();
  });

  it("treats_alpha_beta_alpha_as_three_requests_rather_than_matching_only_the_id", async () => {
    const old = deferred<Trace>();
    traces.alpha = old.promise;
    const view = await show();
    fireEvent.click(view.getByText("intent alpha"));
    await select(view, "beta");
    const current = trace("alpha", 2);
    current.block!.command = "new alpha command";
    traces.alpha = current;
    await select(view);
    await view.findByText("new alpha command");
    await act(async () => old.resolve(trace("alpha", 2)));
    expect(view.getByTestId("run-trace").textContent).toContain("new alpha command");
    expect(view.getByTestId("run-trace").textContent).not.toContain("command alpha");
  });

  it("applies_optional_filters_and_does_not_install_an_older_list_after_a_reset", async () => {
    const pending = deferred<SealedRun[]>();
    const view = await show();
    listing = (filter) => filter.task_id ? pending.promise : [run("beta", 1)];
    fireEvent.change(view.getByLabelText("Task id"), { target: { value: "task-a" } });
    fireEvent.change(view.getByLabelText("Spec hash"), { target: { value: "hash-a" } });
    fireEvent.click(view.getByRole("button", { name: "Apply filters" }));
    expect(calls.at(-1)?.args).toEqual({ filter: { task_id: "task-a", spec_hash: "hash-a", limit: 50, cursor: null } });
    fireEvent.click(view.getByRole("button", { name: "Reset filters" }));
    await view.findByText("intent beta");
    await act(async () => pending.resolve([run("alpha", 2)]));
    expect(view.queryByText("intent alpha")).toBeNull();
  });

  it("uses_the_last_sequence_as_the_next_page_cursor_and_reports_the_page_bound", async () => {
    listing = (filter) => filter.cursor ? [run("older", 50)] : Array.from({ length: 50 }, (_, i) => run(`page-${i}`, 100 - i));
    const view = render(<RunsSurface />);
    await view.findByText("intent page-0");
    expect(view.getByText(/50 rows read/).textContent).toContain("more may remain");
    fireEvent.click(view.getByRole("button", { name: "Older runs" }));
    await view.findByText("intent older");
    expect(calls.at(-1)?.args).toEqual({ filter: { task_id: null, spec_hash: null, limit: 50, cursor: "51" } });
    expect(view.queryByText("intent page-0")).toBeNull();
  });

  it("states_the_event_bound_unreadable_rows_and_every_missing_record_without_deriving_a_causal_chain", async () => {
    const selected = traces.alpha as Trace;
    selected.event_rows_read = 1000;
    selected.event_limit_reached = true;
    const view = await show();
    await select(view);
    const content = view.getByTestId("run-trace").textContent!;
    expect(content).toContain("1000 stored event rows read");
    expect(content).toContain("999 could not be decoded");
    expect(content).toContain("The read reached its limit; more Thread events may remain.");
    expect(content).toContain("No Role was recorded on this Run.");
    expect(content).toContain("No Task was recorded on this Run. A launch from the Board records one.");
    expect(content).toContain("No Spec was recorded on this Run.");
    expect(content).toContain("No cost was recorded on this Run.");
    expect(content).toContain("Tervin records no link from one Run to another, so none is drawn here.");
    // A build plan's words are not the reader's.
    expect(content).not.toMatch(/phase \d/i);
    expect(content).toContain("2026-09-18T08:00:00Z");
  });

  it("a_run_with_no_exit_status_is_never_called_a_success_in_the_list_or_the_trace", async () => {
    const view = await show();
    // `alpha` recorded an exit status of 0; the same row without one says only that it ended.
    expect(view.getByLabelText("Recorded runs").textContent).toContain("Succeeded");
    view.unmount();
    listing = () => [{ ...run("alpha", 2), outcome: "ok", exit_code: null }];
    traces.alpha = { ...(traces.alpha as Trace), run: { ...(traces.alpha as Trace).run, outcome: "ok", exit_code: null } };
    const again = await show();
    await select(again);
    for (const place of [again.getByLabelText("Recorded runs"), again.getByTestId("run-trace")]) {
      expect(place.textContent).toContain("Ended, no exit status");
      expect(place.textContent).not.toContain("Succeeded");
    }
  });

  it("an_open_trace_moves_the_times_under_the_command_so_the_gate_keeps_its_column", async () => {
    const view = await show();
    const heads = () => within(view.getByLabelText("Recorded runs")).getAllByRole("columnheader").map((th) => th.textContent);
    expect(heads()).toEqual(["Run", "Actor", "Outcome", "Gate", "Started", "Duration"]);
    await select(view);
    expect(heads()).toEqual(["Run", "Actor", "Outcome", "Gate"]);
    expect(view.getByRole("button", { name: /intent alpha/ }).textContent).toContain("2026-09-18T09:00:00Z");
  });

  it("does_not_call_zero_retained_events_nothing_happened_or_claim_retention_was_observed", async () => {
    traces.alpha = { ...trace("alpha", 2), events: [], event_rows_read: 0, thread_present: false };
    const view = await show();
    await select(view);
    const content = view.getByTestId("run-trace").textContent!;
    expect(content).toContain("command alpha");
    expect(content).toContain("No Thread events were retained in this read.");
    expect(content).toContain("Retention may have pruned them; this does not mean nothing happened.");
    expect(content).toContain("The Thread record is not present.");
  });

  it("distinguishes_no_block_reference_from_a_named_block_that_could_not_be_found", async () => {
    traces.alpha = { ...trace("alpha", 2), block: null };
    traces.beta = { ...trace("beta", 1), block: null, run: { ...run("beta", 1), block_id: null } };
    const view = await show();
    await select(view);
    expect(view.getByText(/The named Block is not available/).textContent).toContain("block-alpha");
    await select(view, "beta");
    expect(view.getByText("This Run names no Block.")).toBeTruthy();
  });

  it("does_not_copy_a_stale_markdown_response_after_the_reader_selects_another_trace", async () => {
    const pending = deferred<string>();
    markdown = pending.promise;
    const view = await show();
    await select(view);
    fireEvent.click(view.getByRole("button", { name: "Copy as Markdown" }));
    await select(view, "beta");
    await act(async () => pending.resolve("old alpha markdown"));
    expect(writeText).not.toHaveBeenCalled();
    expect(pasteboard.entries()).toEqual([]);
    expect(view.queryByText("Trace copied as Markdown.")).toBeNull();
  });

  it("does_not_write_the_clipboard_after_the_surface_unmounts", async () => {
    const pending = deferred<string>();
    markdown = pending.promise;
    const view = await show();
    await select(view);
    fireEvent.click(view.getByRole("button", { name: "Copy as Markdown" }));
    view.unmount();
    await act(async () => pending.resolve("unmounted trace"));
    expect(writeText).not.toHaveBeenCalled();
    expect(pasteboard.entries()).toEqual([]);
  });

  it("does_not_attach_an_old_markdown_error_to_the_new_selection", async () => {
    const pending = deferred<string>();
    markdown = pending.promise;
    const view = await show();
    await select(view);
    fireEvent.click(view.getByRole("button", { name: "Copy as Markdown" }));
    await select(view, "beta");
    await act(async () => pending.reject(new Error("old markdown failure")));
    expect(view.container.textContent).not.toContain("old markdown failure");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("keeps_the_latest_list_when_an_earlier_refresh_fails", async () => {
    const old = deferred<SealedRun[]>();
    const view = await show();
    listing = () => old.promise;
    fireEvent.click(view.getByRole("button", { name: "Refresh runs" }));
    listing = () => [run("beta", 1)];
    fireEvent.click(view.getByRole("button", { name: "Refresh runs" }));
    await view.findByText("intent beta");
    await act(async () => old.reject(new Error("old list failure")));
    expect(view.container.textContent).not.toContain("old list failure");
    expect(view.getByText("intent beta")).toBeTruthy();
  });

  it("keeps_the_surface_line_visible_while_loading_after_a_failed_read_and_when_empty", async () => {
    const pending = deferred<SealedRun[]>();
    listing = () => pending.promise;
    const view = render(<RunsSurface />);
    const line = "Runs record what happened; Thread events show what was observed.";
    expect(view.getByText(line)).toBeTruthy();
    await act(async () => pending.reject(new Error("database unavailable")));
    await view.findByText("The runs could not be read");
    expect(view.getByText(line)).toBeTruthy();
    listing = () => [];
    fireEvent.click(view.getByRole("button", { name: "Read runs again" }));
    await view.findByText("No runs match this page");
    expect(view.getByText(line)).toBeTruthy();
    expect(view.queryByText(/database unavailable/)).toBeNull();
  });
});

/** The Checkpoints panel (spec 017 US2) under a Run whose Thread is named. */
describe("Checkpoints", () => {
  const row = (id: string, extra: Partial<ThreadCheckpoints["rows"][number]>) => ({
    block_id: id, command: `make ${id}`, started_at: "2026-09-18T09:00:00Z", duration_ms: 1000,
    tests: null, sha: id.repeat(40).slice(0, 40), clean: false, unchanged: false, changed: null, ...extra,
  });

  it("draws_one_row_per_checkpoint_and_says_only_what_each_ones_facts_say", async () => {
    checkpoints = {
      root: "/wt/thr",
      rows: [
        row("a", { clean: true, unchanged: true, tests: { runner: "cargo", passed: 74, failed: 1, skipped: 0 } }),
        row("b", { changed: "2 files changed, 3 insertions(+), 1 deletion(-)" }),
        row("c", { unchanged: true }),
        row("d", { duration_ms: null }),
      ],
    };
    const view = await show();
    await select(view);
    const rows = await view.findAllByTestId("run-checkpoint");
    const at = new Date("2026-09-18T09:00:01Z").toLocaleTimeString();
    expect(rows.map((r) => r.textContent)).toEqual([
      `cp_aaaaaaaafter make a${at}74 passed, 1 failed. The same files as the commit checked out.`,
      `cp_bbbbbbbafter make b${at}2 files changed, 3 insertions, 1 deletion since the checkpoint before.`,
      `cp_cccccccafter make c${at}Unchanged since the checkpoint before.`,
      `cp_dddddddafter make d`,
    ]);
    fireEvent.click(within(view.getByTestId("run-checkpoints")).getByRole("button", { name: "Open in Review" }));
    expect(useWorkspace.getState()).toMatchObject({ surface: "review", reviewView: "checkpoints", reviewAt: { root: "/wt/thr", path: null } });
  });

  it("a_checkpoint_that_could_not_be_taken_is_a_row_with_no_tag_and_a_new_one_is_read", async () => {
    checkpoints = { root: "/wt/thr", rows: [] };
    const view = await show();
    await select(view);
    const panel = view.getByTestId("run-checkpoints");
    await within(panel).findByText("No checkpoints yet. One is taken after each command that finishes in this Thread's copy of the repo.");
    const heard = { command: "make b", thread_id: "thread-alpha", ran_by: "thread-alpha", root: "/wt/thr" };
    checkpoints = { root: "/wt/thr", rows: [row("a", {})] };
    act(() => {
      useWorkspace.getState().noteCheckpoint({ ...heard, block_id: "b", sha: null, refusal: "No checkpoint was taken after this command: no room." });
      useWorkspace.getState().noteCheckpoint({ ...heard, block_id: "x", ran_by: null, sha: null, refusal: "not this one" });
    });
    await within(panel).findByText("cp_aaaaaaa");
    const rows = within(panel).getAllByTestId("run-checkpoint");
    expect(rows).toHaveLength(2);
    expect(rows[1]!.textContent).toBe("after make bNo checkpoint was taken after this command: no room.");
    // As many as before, one of them new: what a full window's list looks like.
    checkpoints = { root: "/wt/thr", rows: [row("a", {}), row("c", {})] };
    act(() => useWorkspace.setState({
      blockCheckpoints: { c: { ...heard, block_id: "c", sha: "c".repeat(40), refusal: null } },
    }));
    await within(panel).findByText("cp_ccccccc");
  });

  it("a_thread_with_no_copy_of_its_own_says_so_and_offers_no_way_to_restore", async () => {
    const view = await show();
    await select(view);
    const panel = view.getByTestId("run-checkpoints");
    await within(panel).findByText(/They are taken only for an agent with a copy of the repo of its own/);
    expect(within(panel).queryByRole("button")).toBeNull();
  });
});

/**
 * Replay (spec 017 US4) from the Runs tab: the design's Replay panel under a Run whose Thread
 * is named, and nothing under one that names none.
 */
describe("Replay", () => {
  it("replay_plays_the_runs_thread_on_the_graph_and_says_what_a_replay_proves", async () => {
    traces.alpha = { ...trace("alpha", 2), run: { ...run("alpha", 2), thread_id: "thr_4f2c1a0e99" } };
    const view = await show();
    await select(view);
    const panel = view.getByTestId("run-replay");
    expect(panel.textContent).toContain("Replay is deterministic");
    expect(panel.textContent).toContain(
      "Tervin re-runs the recorded events in order. It calls no model and writes no file, so a replay proves what happened, not what would happen now.",
    );
    const sent = calls.length;
    fireEvent.click(within(panel).getByRole("button", { name: "Replay run_4f2c1a0e" }));
    expect(useWorkspace.getState().fleetReplay).toEqual({ thread: "thr_4f2c1a0e99" });
    expect(useWorkspace.getState().surface).toBe("graph");
    expect(calls.length).toBe(sent);
  });

  it("draws_no_replay_for_a_run_that_names_no_thread", async () => {
    traces.alpha = { ...trace("alpha", 2), run: { ...run("alpha", 2), thread_id: null } };
    const view = await show();
    await select(view);
    expect(view.queryByTestId("run-replay")).toBeNull();
  });
});

/**
 * Spec 028 US3 (T031, T037): a handoff Run's trace draws the receiving Thread's receipt as a
 * `handoff` row naming both sides, by Role when both have one, otherwise by runtime.
 */
describe("the handoff row", () => {
  function handoffTrace(roles: { from: string | null; to: string | null }): Trace {
    const intent = JSON.stringify({
      kind: "handoff", from_thread: "thr_a", to_thread: "thread-alpha", prompt_event_id: "evt_p",
      bundle_sha256: "b".repeat(64), edited: false,
      from_runtime: "Claude Code", to_runtime: "Codex", from_role: roles.from, to_role: roles.to,
    });
    const received: TervinEvent = {
      ...event("alpha"), ts: "2026-09-18T10:43:01Z", summary: "Tervin handed over a packet it built",
      payload: { type: "handoff.received", prompt_event_id: "evt_p", edited: false,
        snapshot_built_at: "2026-09-18T10:42:00Z", from_thread: "thr_a" },
    } as TervinEvent;
    return { ...trace("alpha", 2), run: { ...run("alpha", 2), intent, actor: { kind: "human" }, block_id: null },
      block: null, events: [event("alpha"), received] };
  }

  it("a_handoff_row_names_two_roles_or_two_runtimes_never_one", async () => {
    traces.alpha = handoffTrace({ from: "Coder", to: "Reviewer" });
    let view = await show();
    await select(view);
    let row = view.getByTestId("trace-handoff");
    expect(row.textContent).toContain("handoff");
    expect(row.textContent).toContain("Coder to Reviewer");
    expect(row.textContent).toContain("2026-09-18T10:43:01Z");
    cleanup();

    traces.alpha = handoffTrace({ from: "Coder", to: null });
    view = await show();
    await select(view);
    row = view.getByTestId("trace-handoff");
    expect(row.textContent).toContain("Claude Code to Codex");
    expect(row.textContent).not.toContain("Coder");
  });

  it("only_the_receipt_this_run_names_gets_the_row", async () => {
    // A second packet the same Thread was given later is another Run's, from other hands.
    const trace = handoffTrace({ from: "Coder", to: "Reviewer" });
    const later = { ...trace.events[1]!, id: "event-later",
      payload: { ...trace.events[1]!.payload, prompt_event_id: "evt_q" } } as TervinEvent;
    traces.alpha = { ...trace, events: [...trace.events, later] };
    const view = await show();
    await select(view);
    expect(view.getAllByTestId("trace-handoff")).toHaveLength(1);
  });

  it("a_command_run_whose_text_reads_as_a_handoff_draws_no_row", async () => {
    // A command's intent is its command line, which anyone can make look like JSON.
    const trace = handoffTrace({ from: "Planner", to: "Reviewer" });
    traces.alpha = { ...trace, run: { ...trace.run, actor: { kind: "agent", runtime_id: "codex" }, block_id: "block-alpha" } };
    const view = await show();
    await select(view);
    expect(view.queryByTestId("trace-handoff")).toBeNull();
  });

  it("no_row_is_drawn_for_a_briefing_that_was_not_sent", async () => {
    // A briefing typed or pasted as a prompt, in a Run that is not a handoff: no receipt, no row.
    const pasted: TervinEvent = {
      ...event("alpha"),
      payload: { type: "user.prompted", text: "You are picking up work in progress." },
    } as TervinEvent;
    traces.alpha = { ...trace("alpha", 2), events: [pasted] };
    const view = await show();
    await select(view);
    expect(view.queryByTestId("trace-handoff")).toBeNull();
  });
});

describe("a pipeline Run's steps, from run.json (spec 019 US3)", () => {
  const LOOKED = "/repo/artifacts/warden/run.json";
  const ENDPOINT = "The agent's model: OPENAI_API_KEY is set with no OPENAI_BASE_URL, so an openai run calls api.openai.com.";

  function pipeline(warden: Trace["warden"]): Trace {
    const t = trace("alpha", 2);
    return { ...t, block: { ...t.block!, command: "node scripts/warden.mjs --suite convert,agent", exit_code: 1 }, warden };
  }

  const steps: NonNullable<NonNullable<Trace["warden"]>["run"]>["steps"] = [
    { name: "convert", argv: null, exit: null, last_line: "", duration_ms: 0, refused_because: "nothing to convert: none of vitest.json is there." },
    { name: "build the window", argv: ["pnpm", "e2e:build"], exit: 1, last_line: "failed", duration_ms: 12400, refused_because: null },
  ];

  it("a_pipeline_runs_trace_draws_one_row_per_step_with_argv_exit_and_duration", async () => {
    traces.alpha = pipeline({ looked_at: LOOKED, run: { endpoint_sentence: null, steps } });
    const view = await show();
    await select(view);
    const rows = within(view.getByTestId("trace-warden")).getAllByTestId("trace-warden-step");
    expect(rows).toHaveLength(2);
    expect(rows[1]!.textContent).toContain("pnpm e2e:build");
    expect(rows[1]!.textContent).toContain("exit 1");
    expect(rows[1]!.textContent).toContain("12.4s");
  });

  it("a_step_never_spawned_is_refused_with_the_scripts_sentence", async () => {
    traces.alpha = pipeline({ looked_at: LOOKED, run: { endpoint_sentence: null, steps } });
    const view = await show();
    await select(view);
    const refused = within(view.getByTestId("trace-warden")).getAllByTestId("trace-warden-step")[0]!;
    expect(refused.textContent).toContain("refused");
    expect(refused.textContent).toContain("by scripts/warden.mjs: nothing to convert");
    expect(refused.textContent).not.toContain("exit");
  });

  it("the_endpoint_sentence_is_the_first_rows_note_only_when_the_agent_was_planned", async () => {
    traces.alpha = pipeline({ looked_at: LOOKED, run: { endpoint_sentence: ENDPOINT, steps } });
    traces.beta = { ...pipeline({ looked_at: LOOKED, run: { endpoint_sentence: null, steps } }), run: run("beta", 1) };
    const view = await show();
    await select(view);
    const rows = within(view.getByTestId("trace-warden")).getAllByTestId("trace-warden-step");
    expect(rows[0]!.textContent).toContain("api.openai.com");
    expect(rows[1]!.textContent).not.toContain("api.openai.com");
    await select(view, "beta");
    await view.findByText("Run beta");
    expect(view.getByTestId("trace-warden").textContent).not.toContain("api.openai.com");
  });

  it("the_rows_are_labelled_as_written_by_the_script", async () => {
    traces.alpha = pipeline({ looked_at: LOOKED, run: { endpoint_sentence: null, steps } });
    const view = await show();
    await select(view);
    expect(view.getByTestId("trace-warden").textContent).toContain("per run.json, written by the script");
  });

  it("without_run_json_the_trace_draws_the_absence_sentence_and_the_blocks_exit", async () => {
    traces.alpha = pipeline({ looked_at: LOOKED, run: null });
    const view = await show();
    await select(view);
    const section = view.getByTestId("trace-warden");
    expect(section.textContent).toContain("No step summary beside this Block");
    expect(section.textContent).toContain(LOOKED);
    expect(within(section).queryAllByTestId("trace-warden-step")).toHaveLength(0);
    expect(view.getByTestId("run-trace").textContent).toContain("exit 1");
  });

  it("a_run_that_is_not_the_pipeline_draws_no_step_section", async () => {
    const view = await show();
    await select(view);
    expect(view.queryByTestId("trace-warden")).toBeNull();
  });
});
