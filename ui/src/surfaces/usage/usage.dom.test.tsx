/**
 * @vitest-environment jsdom
 *
 * Usage, mounted (spec 011 after spec 048): this window's agents from the store, the ledger's
 * gate column from one read, and the list of what is not drawn yet. The IPC boundary is
 * stubbed at Tauri's own `invoke`, so every command the surface sends is recorded.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type * as api from "../../lib/api";
import { STORED_THREAD_EVENTS, useWorkspace, type ThreadView } from "../../lib/store";
import { UsageSurface } from "./UsageSurface";

let sent: string[];
let ledger: () => Promise<unknown>;
let stored: (limit: number) => unknown[];

beforeEach(() => {
  sent = [];
  ledger = () => Promise.resolve([run("observed"), run("observed"), run("enforced_deny")]);
  stored = () => [];
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string, args: { limit?: number }) => {
      sent.push(command);
      if (command === "thread_events") return Promise.resolve(stored(args.limit!));
      return command === "ledger_recent" ? ledger() : Promise.reject(new Error(`unstubbed command: ${command}`));
    },
  };
  useWorkspace.setState({ threads: {} });
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

function run(gate: api.LedgerGate): api.SealedRun {
  return { gate } as api.SealedRun;
}

function reporting(id: string, snapshot: Record<string, unknown>): ThreadView {
  return {
    id, profileId: "p", runtimeId: "claude", title: `Fix ${id}`, state: "idle" as ThreadView["state"],
    capabilities: null, permissions: null, info: null,
    events: [{
      id: `e-${id}`, thread_id: id, ts: "2026-11-16T10:00:00Z",
      agent: { runtime_id: "claude", display_name: "Claude Code", tier: "native" },
      project: null, cwd: null, summary: "", raw: null, links: [],
      payload: { type: "cost.updated", snapshot },
    }],
  };
}

describe("Usage", () => {
  it("draws_this_windows_agents_and_the_ledgers_gate_results_from_one_read", async () => {
    useWorkspace.setState({ threads: { a: reporting("a", { input_tokens: 1200, total_cost_usd: 0.25 }) } });
    render(<UsageSurface />);
    const agents = within(screen.getByTestId("usage-agents"));
    expect(agents.getByText("Fix a")).toBeTruthy();
    expect(agents.getByText("1,200")).toBeTruthy();
    expect(agents.getByText("$0.25")).toBeTruthy();
    expect(screen.getByTestId("usage-agents").textContent).toContain(
      "$0.25 reported by the one agent in this window.",
    );

    await waitFor(() => expect(screen.getByTestId("usage-gates").textContent).toContain("2 of 3"));
    const gates = screen.getByTestId("usage-gates").textContent ?? "";
    expect(gates).toContain("All 3 runs in this machine's ledger");
    expect(gates).toContain("Observed, not gated");
    expect(gates).toContain("Refused by a gate");
    // One read and nothing else: the agents are the window's own, and nothing is sent anywhere.
    expect(sent).toEqual(["ledger_recent"]);
  });

  it("a_stored_thread_whose_timeline_reached_the_loaders_cap_says_later_events_were_not_read", async () => {
    // Through the store's own loader: it asks for as many events as the host gives, the
    // oldest first, and a full answer is the only sign that more may be stored.
    const report = reporting("s", { input_tokens: 100 }).events[0]!;
    stored = (limit) => Array.from({ length: limit }, (_, i) => ({ ...report, id: `e-${i}` }));
    useWorkspace.setState({ threads: { s: { ...reporting("s", {}), events: [], storedOnly: true } } });
    await act(() => useWorkspace.getState().openStoredThread("s"));
    render(<UsageSurface />);
    const row = screen.getByTestId("usage-agent").textContent ?? "";
    expect(row).toContain(`the first ${STORED_THREAD_EVENTS.toLocaleString()} events loaded; later events were not read`);
    expect(row).toContain("the last loaded at");
    expect(row).not.toContain("the newest");

    // One fewer is a timeline read whole.
    stored = (limit) => Array.from({ length: limit - 1 }, (_, i) => ({ ...report, id: `e-${i}` }));
    cleanup();
    useWorkspace.setState({ threads: { s: { ...reporting("s", {}), events: [], storedOnly: true } } });
    await act(() => useWorkspace.getState().openStoredThread("s"));
    render(<UsageSurface />);
    expect(screen.getByTestId("usage-agent").textContent).not.toContain("not read");
  });

  it("with_no_agent_reporting_it_says_so_and_offers_to_start_one", async () => {
    render(<UsageSurface />);
    const empty = screen.getByTestId("usage-agents-empty");
    expect(empty.textContent).toContain("No agent in this window has reported tokens or a cost");
    expect(empty.textContent).toContain("starts a Thread");
    await waitFor(() => expect(screen.getByTestId("usage-gates").textContent).toContain("of 3"));
  });

  it("a_failed_ledger_read_gives_the_hosts_reason_and_reads_again_and_leaves_the_agents_drawn", async () => {
    ledger = () => Promise.reject(new Error("database is locked"));
    useWorkspace.setState({ threads: { a: reporting("a", { output_tokens: 5 }) } });
    render(<UsageSurface />);
    const failed = await screen.findByTestId("usage-gates-unreadable");
    expect(failed.textContent).toContain("The ledger could not be read");
    expect(failed.textContent).toContain("database is locked");
    expect(screen.getByTestId("usage-agents").textContent).toContain("Fix a");

    ledger = () => Promise.resolve([run("ungated")]);
    fireEvent.click(within(failed).getByRole("button", { name: "Read the ledger again" }));
    await waitFor(() => expect(screen.getByTestId("usage-gates").textContent).toContain("1 of 1"));
    expect(sent).toEqual(["ledger_recent", "ledger_recent"]);
  });

  it("says_a_gate_word_this_build_does_not_know_is_counted_as_observed", async () => {
    // Review round 4 of 011: the ledger's decoder reads a stored gate word it does not know as
    // Observed (issue #195), so "Observed, not gated, 1 of 1" can be a word nobody observed.
    render(<UsageSurface />);
    await waitFor(() => expect(screen.getByTestId("usage-gates").textContent).toContain("of 3"));
    expect(screen.getByTestId("usage-gates").textContent).toContain(
      "A gate word this build does not know is read as Observed (issue #195)",
    );
  });

  it("an_empty_ledger_says_no_runs_are_recorded_in_it", async () => {
    ledger = () => Promise.resolve([]);
    render(<UsageSurface />);
    const empty = await screen.findByTestId("usage-gates-empty");
    expect(empty.textContent).toContain("No runs are recorded in this machine's ledger");
    expect(empty.textContent).toContain("opens a shell");
  });

  it("draws_no_progress_bar_no_meter_no_percentage_and_no_rate", async () => {
    useWorkspace.setState({ threads: { a: reporting("a", { input_tokens: 9, total_cost_usd: 1 }) } });
    const { container } = render(<UsageSurface />);
    await waitFor(() => expect(screen.getByTestId("usage-gates").textContent).toContain("of 3"));
    expect(container.querySelector('[role="progressbar"], progress, meter, [aria-valuenow]')).toBeNull();
    const text = container.textContent ?? "";
    expect(text).not.toContain("%");
    expect(text).not.toMatch(/\/s\b|per second|per minute|per hour|projected|estimated cost|forecast/i);
  });

  it("says_what_it_cannot_show_on_its_face", () => {
    render(<UsageSurface />);
    const absent = screen.getByTestId("usage-not-drawn").textContent ?? "";
    expect(absent).toContain("Cost and tokens per day");
    expect(absent).toContain("Verdict outcomes");
    expect(absent).toContain("How long approvals waited");
    expect(absent).toContain("specs/011-overview-insights/plan.md");
  });

  it("an_answer_that_arrives_after_unmount_is_dropped", async () => {
    let answer: (rows: unknown) => void = () => {};
    ledger = () => new Promise((resolve) => { answer = resolve; });
    const view = render(<UsageSurface />);
    view.unmount();
    // React 19 says nothing about a state write after unmount, so what can be held is that
    // the late answer neither throws nor draws.
    await act(async () => answer([run("ungated")]));
    expect(document.body.textContent).toBe("");
  });
});
