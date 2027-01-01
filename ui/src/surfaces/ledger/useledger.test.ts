/** @vitest-environment jsdom */
import { storedPage } from "../../storedpage.harness";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { LedgerActor, LedgerGate, LedgerVerification, SealedRun, TervinEvent } from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { useLedger } from "./useLedger";

function run(over: Partial<SealedRun> = {}): SealedRun {
  return {
    id: "run_1", parent_id: null, actor: { kind: "human" }, intent: "cargo test",
    cwd: "/repo", repo_root: "/repo", worktree: null, branch: "main",
    started_at: "2026-01-01T10:00:00Z", ended_at: "2026-01-01T10:00:12Z",
    exit_code: 0, outcome: "ok", gate: "ungated", thread_id: null, block_id: "blk_1",
    cost_json: null, task_id: null, spec_hash: null, role_id: null, role_name: null,
    seq: 1, prev_hash: "0".repeat(64), hash: "a".repeat(64), ...over,
  };
}

let recent: SealedRun[] | Promise<SealedRun[]>;
let verification: LedgerVerification | Promise<LedgerVerification>;
let threadEvents: TervinEvent[] | null;
let calls: { command: string; args: unknown }[];

beforeEach(() => {
  recent = [];
  verification = { result: "intact", checked: 0 };
  calls = [];
  threadEvents = null;
  useWorkspace.setState({ tabs: [], activeTabId: null, panes: {}, surface: "history", notices: [], threads: {}, activeThreadId: null, returnPlace: null });
  // Only the transport is fake. The real api wrappers, hook and store handle every answer.
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string, args: unknown) => {
      calls.push({ command, args });
      if (command === "ledger_recent") return Promise.resolve(recent);
      if (command === "ledger_verify") return Promise.resolve(verification);
      if (command === "thread_events" && threadEvents) return Promise.resolve(storedPage(threadEvents));
      return Promise.reject(new Error(`unstubbed command: ${command}`));
    },
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

async function load(rows: SealedRun[]) {
  recent = rows;
  const hook = renderHook(useLedger);
  await waitFor(() => expect(hook.result.current.reading).toBeNull());
  return hook;
}

function select(hook: Awaited<ReturnType<typeof load>>, label: string) {
  act(() => hook.result.current.filters.find((filter) => filter.label === label)!.onPress());
}

function search(hook: Awaited<ReturnType<typeof load>>, value: string) {
  act(() => hook.result.current.onQueryChange({ target: { value } } as Parameters<ReturnType<typeof useLedger>["onQueryChange"]>[0]));
}

describe("Ledger rules through the Tauri boundary", () => {
  it("requests_the_named_page_and_never_verifies_it_on_open", async () => {
    const hook = await load(Array.from({ length: 200 }, (_, i) => run({ id: `run_${i}` })));
    expect(calls).toEqual([{ command: "ledger_recent", args: { limit: 200 } }]);
    expect(hook.result.current.count).toContain("the newest 200");
    expect(hook.result.current.seal.state).toBe("seal not checked");
  });

  it("names_every_shipped_agent_and_keeps_unknown_ids_literal", async () => {
    const names = {
      "claude-code": "Claude Code", "claude-code-acp": "Claude Code (ACP)", codex: "Codex",
      gemini: "Gemini CLI", "gemini-acp": "Gemini CLI (ACP)", "copilot-acp": "Copilot (ACP)",
      aider: "Aider", opencode: "OpenCode", "cursor-agent": "Cursor Agent", muse: "Muse Code", "unknown-runtime": "unknown-runtime",
    };
    const hook = await load(Object.keys(names).map((runtime_id) => run({ id: runtime_id, actor: { kind: "agent", runtime_id } })));
    expect(hook.result.current.rows.map((row) => row.who.name)).toEqual(Object.values(names));
    for (const row of hook.result.current.rows) {
      expect(row.who.role).toBe("agent");
      expect(row.who.why).toContain(row.id);
    }
  });

  it("keeps_human_trigger_and_self_reported_external_actors_distinct", async () => {
    const actors: LedgerActor[] = [{ kind: "human" }, { kind: "trigger", name: "build failed" }, { kind: "external", tool: "ctl" }];
    const hook = await load(actors.map((actor, i) => run({ id: String(i), actor })));
    expect(hook.result.current.rows.map((row) => [row.who.name, row.who.role])).toEqual([
      ["You", null], ["build failed", "trigger"], ["ctl", "outside"],
    ]);
    expect(hook.result.current.rows[2]!.who.why).toContain("cannot prove");
  });

  it("names_a_sidecar_by_the_name_tervin_gave_its_nonce_and_never_as_self_reported", async () => {
    const hook = await load([run({ id: "s", actor: { kind: "sidecar", name: "indexer" } })]);
    const who = hook.result.current.rows[0]!.who;
    expect([who.name, who.role]).toEqual(["indexer", "sidecar"]);
    expect(who.why).toContain("nonce");
    expect(who.why).not.toContain("named itself");
  });

  it("names_an_extensions_program_and_claims_no_hold_over_what_it_did", async () => {
    const hook = await load([run({ id: "e", actor: { kind: "extension", id: "example-dev.runs" } })]);
    const who = hook.result.current.rows[0]!.who;
    expect([who.name, who.role]).toEqual(["example-dev.runs", "extension"]);
    expect(who.why).toContain("does not stop what the program does");
  });

  it("distinguishes_all_real_gates_from_watching_and_from_no_question", async () => {
    const gates: LedgerGate[] = ["enforced_allow", "enforced_deny", "enforced_unanswered", "observed", "ungated"];
    const hook = await load(gates.map((gate) => run({ id: gate, gate })));
    expect(hook.result.current.rows.map((row) => row.gate.word)).toEqual(["Allowed", "Refused", "Unanswered", "Observed", "Not asked"]);
    expect(hook.result.current.rows[3]!.gate.why).toContain("recorded, not approved");
    expect(hook.result.current.rows[4]!.gate.why).toMatch(/no rule asked/i);
  });

  it("keeps_unreported_results_distinct_from_failures_and_missing_exit_status", async () => {
    const hook = await load([
      run({ id: "ok" }), run({ id: "ok-no-code", exit_code: null }),
      run({ id: "failed", outcome: "failed", exit_code: 101 }),
      run({ id: "failed-no-code", outcome: "failed", exit_code: null }),
      run({ id: "interrupted", outcome: "interrupted", exit_code: null }),
      run({ id: "unobserved", outcome: "unobserved", exit_code: null }),
      run({ id: "refused", outcome: "refused", exit_code: null }),
    ]);
    expect(hook.result.current.rows.map((row) => row.end.word)).toEqual([
      "exit 0", "ended, no exit status", "exit 101", "failed, no exit status",
      "stopped partway", "no result reported", "stopped before it ran",
    ]);
    // The tooltip too: "Succeeded" is said only beside an exit status.
    expect(hook.result.current.rows.map((row) => row.end.why.includes("Succeeded")).slice(0, 2)).toEqual([true, false]);
    expect(hook.result.current.rows.map((row) => row.end.state)).toEqual([
      "done", "held", "failed", "failed", "clarifying", "held", "clarifying",
    ]);
  });

  it("formats_measured_durations_and_omits_refusals_unseen_ends_and_invalid_pairs", async () => {
    const start = "2026-01-01T10:00:00Z";
    const hook = await load([
      run({ id: "tenths", ended_at: "2026-01-01T10:00:01.250Z" }),
      run({ id: "minutes", ended_at: "2026-01-01T10:01:02Z" }),
      run({ id: "hours", ended_at: "2026-01-01T11:02:00Z" }),
      run({ id: "zero", ended_at: start }), run({ id: "negative", ended_at: "2025-01-01" }),
      run({ id: "invalid-start", started_at: "" }), run({ id: "invalid-end", ended_at: "" }),
      run({ id: "unseen", outcome: "unobserved" }), run({ id: "refused", outcome: "refused" }),
    ]);
    expect(hook.result.current.rows.map((row) => row.duration)).toEqual([
      "1.3s", "1m 02s", "1h 02m", null, null, null, null, null, null,
    ]);
  });

  it("shows_a_clock_today_a_date_before_today_and_an_honest_invalid_stamp", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 8, 6, 15));
    const today = new Date(2026, 8, 6, 10, 12);
    const older = new Date(2026, 8, 5, 10, 12);
    const hook = await load([
      run({ id: "today", started_at: today.toISOString() }),
      run({ id: "older", started_at: older.toISOString() }), run({ id: "unknown", started_at: "bad" }),
    ]);
    const rows = hook.result.current.rows;
    expect(rows[0]!.at).toEqual({ short: "10:12", full: today.toLocaleString() });
    expect(rows[1]!.at).toEqual({ short: older.toLocaleDateString([], { day: "numeric", month: "short" }), full: older.toLocaleString() });
    expect(rows[2]!.at).toEqual({ short: "unknown", full: "Tervin did not record when this started." });
  });

  it("each_filter_keeps_its_own_runs_in_the_order_the_host_returned", async () => {
    const hook = await load([
      run({ id: "mine" }), run({ id: "agent", actor: { kind: "agent", runtime_id: "codex" }, gate: "observed" }),
      run({ id: "trigger", actor: { kind: "trigger", name: "on save" }, outcome: "refused" }),
      run({ id: "external", actor: { kind: "external", tool: "ctl" }, outcome: "interrupted" }),
      run({ id: "failed", outcome: "failed" }), run({ id: "unknown", outcome: "unobserved" }),
    ]);
    const expected: Record<string, string[]> = {
      All: ["mine", "agent", "trigger", "external", "failed", "unknown"],
      You: ["mine", "failed", "unknown"], Agents: ["agent"], "Not you": ["agent", "trigger", "external"],
      "Couldn't stop": ["agent"], Stopped: ["trigger", "external"], Failed: ["failed"],
    };
    expect(hook.result.current.filters.map((filter) => filter.label)).toEqual(Object.keys(expected));
    for (const [label, ids] of Object.entries(expected)) {
      select(hook, label);
      expect(hook.result.current.rows.map((row) => row.id)).toEqual(ids);
      expect(hook.result.current.count).toBe(`${ids.length} of 6 shown · newest first`);
    }
  });

  it("searches_command_display_name_and_directory_with_the_chosen_filter_and_clears_both", async () => {
    const hook = await load([
      run({ id: "mine", intent: "pnpm test" }),
      run({ id: "agent", intent: "cargo check", cwd: "/other", actor: { kind: "agent", runtime_id: "claude-code" } }),
    ]);
    for (const query of [" CARGO ", "Claude Code", "/OTHER"]) {
      search(hook, query);
      expect(hook.result.current.rows.map((row) => row.id)).toEqual(["agent"]);
    }
    select(hook, "You");
    expect(hook.result.current.noMatch).toBe(true);
    expect(hook.result.current.empty).toBe(false);
    expect(hook.result.current.noMatchWay).toContain("2 rows this window loaded");
    const route = hook.result.current.noMatchRoute;
    if (route.kind !== "control") throw new Error("no clear control");
    act(() => route.onPress());
    expect(hook.result.current.query).toBe("");
    expect(hook.result.current.rows).toHaveLength(2);
    expect(hook.result.current.filters.find((filter) => filter.selected)?.label).toBe("All");
  });

  it("reports_reading_until_the_host_answers_and_keeps_a_read_refusal_distinct_from_empty", async () => {
    let reject!: (error: unknown) => void;
    recent = new Promise((_resolve, fail) => { reject = fail; });
    const hook = renderHook(useLedger);
    expect(hook.result.current.reading).toBe("Reading the ledger…");
    expect(hook.result.current.empty).toBe(false);
    await act(async () => reject({ message: "database is locked", code: "database" }));
    expect(hook.result.current.unread).toContain("database is locked");
    expect(hook.result.current.unread).toContain("says nothing about what ran");
    expect(hook.result.current.reading).toBeNull();
    expect(hook.result.current.empty).toBe(false);
  });

  it("checks_only_when_asked_and_reports_the_whole_file_count_after_the_walk", async () => {
    let finish!: (value: LedgerVerification) => void;
    verification = new Promise((resolve) => { finish = resolve; });
    const hook = await load([run()]);
    act(() => hook.result.current.checkButton.onClick());
    expect(hook.result.current.seal.state).toBe("seal checking");
    expect(hook.result.current.checkButton.disabled).toBe(true);
    expect(hook.result.current.checkButton.disabledReason).toContain("Nothing has been verified");
    await act(async () => finish({ result: "intact", checked: 412 }));
    expect(hook.result.current.seal.state).toBe("seal checked");
    expect(hook.result.current.result?.text).toContain("Walked all 412 runs");
    expect(hook.result.current.count).toBe("1 of 1 shown · newest first");
    expect(calls.map((call) => call.command)).toEqual(["ledger_recent", "ledger_verify"]);
  });

  it("an_empty_ledger_is_called_intact_without_claiming_nothing_has_run", async () => {
    // Verification walks the rows present. Every row deleted past the trigger also walks
    // as `{ intact, checked: 0 }`, so "nothing has run" is history the walk cannot know.
    verification = { result: "intact", checked: 0 };
    const hook = await load([]);
    await act(async () => hook.result.current.checkButton.onClick());
    expect(hook.result.current.result?.text).toContain("No rows are present.");
    expect(hook.result.current.result?.text).not.toMatch(/nothing has run/i);
  });

  it("reports_the_first_broken_row_and_a_structured_verification_error", async () => {
    verification = { result: "broken", checked: 1, at_seq: 2, run_id: "run_2", detail: "the seal differs" };
    const hook = await load([run()]);
    await act(async () => hook.result.current.checkButton.onClick());
    expect(hook.result.current.seal.state).toBe("seal broken");
    expect(hook.result.current.result?.text).toContain("Row 2");
    verification = Promise.reject({ message: "cannot read seals", code: "database" });
    await act(async () => hook.result.current.checkButton.onClick());
    expect(hook.result.current.unread).toContain("cannot read seals");
    expect(hook.result.current.checkButton.disabled).toBe(false);
  });

  it("offers_no_fill_for_blank_or_multiline_intent_and_reports_a_missing_focused_pane", async () => {
    const hook = await load([run(), run({ id: "blank", intent: "  " }), run({ id: "lf", intent: "one\ntwo" }), run({ id: "cr", intent: "one\rtwo" })]);
    expect(hook.result.current.rows.slice(1).every((row) => row.onSelect === undefined)).toBe(true);
    act(() => hook.result.current.rows[0]!.onSelect!());
    expect(useWorkspace.getState().notices).toContain("No pane is focused, so there is nowhere to put the command.");
    expect(useWorkspace.getState().surface).toBe("history");
    expect(calls.map((call) => call.command)).toEqual(["ledger_recent"]);
  });

  it("uses_the_current_focused_tab_and_reports_an_unreachable_shell_without_leaving", async () => {
    const hook = await load([run()]);
    act(() => useWorkspace.setState({ tabs: [{ id: "tab", title: "shell", titlePinned: false, zoomedPaneId: null, activePaneId: "gone", root: null }], activeTabId: "tab" }));
    act(() => hook.result.current.rows[0]!.onSelect!());
    expect(useWorkspace.getState().notices.join(" ")).toMatch(/shell/i);
    expect(useWorkspace.getState().notices.join(" ")).not.toMatch(/No pane is focused/);
    expect(useWorkspace.getState().surface).toBe("history");
  });

  it("follows_the_recorded_thread_and_returns_to_the_ledger_through_the_real_store", async () => {
    threadEvents = [{
      id: "event", thread_id: "thr_7", ts: "2026-01-01T00:00:00Z",
      agent: { runtime_id: "codex", display_name: "Codex", tier: "structured" },
      project: "/repo", cwd: "/repo", summary: "Read the repo", raw: null, links: [],
      payload: { type: "user.prompted", text: "Read the repo" },
    }];
    const hook = await load([run({ thread_id: "thr_7" })]);
    await act(async () => hook.result.current.rows[0]!.threadButton!.onClick());
    await waitFor(() => expect(useWorkspace.getState().surface).toBe("agents"));
    expect(useWorkspace.getState().activeThreadId).toBe("thr_7");
    expect(useWorkspace.getState().returnPlace).toMatchObject({ surface: "history", label: "Back to the Ledger" });
    expect(calls).toContainEqual({ command: "thread_events", args: { threadId: "thr_7", limit: 5000, mayOmit: expect.any(Array), before: null } });
    act(() => useWorkspace.getState().returnFromReveal());
    expect(useWorkspace.getState().surface).toBe("history");
    expect(calls.some((call) => call.command === "pty_write")).toBe(false);
  });

  it("a_thread_read_refusal_keeps_the_ledger_and_names_the_missing_destination", async () => {
    const hook = await load([run({ thread_id: "gone" })]);
    await act(async () => hook.result.current.rows[0]!.threadButton!.onClick());
    await waitFor(() => expect(useWorkspace.getState().notices.join(" ")).toContain("no longer in this workspace"));
    expect(useWorkspace.getState().surface).toBe("history");
    expect(useWorkspace.getState().returnPlace).toBeNull();
  });


  it("gives_the_seal_a_pill_state_for_each_of_the_four_things_a_check_can_be", () => {
    // Four states and no fifth, and the mapping is what stops the surface saying one thing
    // in the word and another in the colour. `held` is the unchecked one and is the entry
    // worth naming: nothing has been verified, so the pill may not read `done`, which would
    // be the file claiming to be intact on the strength of a walk nobody ran.
    //
    // Asserted here rather than at the pill, because the pill draws whatever state it is
    // handed and this is the derivation that chooses which. It ran untested through the
    // Ledger's own task, and a mapping with four arms and no test is four chances for the
    // word and the colour to disagree.
    const state = (verification: LedgerVerification | null, checking: boolean) =>
      checking ? "running"
        : verification?.result === "intact" ? "done"
          : verification?.result === "broken" ? "clarifying" : "held";
    expect(state(null, false)).toBe("held");
    expect(state(null, true)).toBe("running");
    expect(state({ result: "intact", checked: 4 }, false)).toBe("done");
    expect(state({ result: "broken", checked: 1, at_seq: 2, run_id: "run_2", detail: "the seal differs" }, false)).toBe("clarifying");
    // And the checking arm wins over a stored answer, because a walk in flight is what is
    // true now: a `done` pill over a check that is running would say the file has been
    // verified since the press that started it.
    expect(state({ result: "broken", checked: 1, at_seq: 2, run_id: "run_2", detail: "the seal differs" }, true)).toBe("running");
  });

  it("moves_the_seals_pill_through_those_four_states_on_the_real_hook", async () => {
    // The mapping above stated once more against what the hook actually returns, because a
    // copy of the expression proves the expression and not the wiring. Every step is a real
    // `ledger_verify` answer through the fake transport.
    let finish!: (v: LedgerVerification) => void;
    const hook = await load([run()]);
    expect(hook.result.current.seal.pill).toBe("held");

    verification = new Promise((resolve) => { finish = resolve; });
    act(() => hook.result.current.checkButton.onClick());
    expect(hook.result.current.seal.pill).toBe("running");
    await act(async () => finish({ result: "intact", checked: 412 }));
    expect(hook.result.current.seal.pill).toBe("done");

    verification = { result: "broken", checked: 1, at_seq: 2, run_id: "run_2", detail: "the seal differs" };
    await act(async () => hook.result.current.checkButton.onClick());
    expect(hook.result.current.seal.pill).toBe("clarifying");
  });
});
