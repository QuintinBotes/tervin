/**
 * @vitest-environment jsdom
 *
 * Usage, mounted (spec 011 after spec 048): this window's agents from the store, the ledger's
 * gate column from one read, the board's verdicts and gate waits from `insights_series`, and
 * the list of what is not drawn. The IPC boundary is stubbed at Tauri's own `invoke`, so every
 * command the surface sends is recorded.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { map } from "../../design/unknot.testkit";
import type * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { UsageSurface } from "./UsageSurface";

let sent: string[];
let ledger: () => Promise<unknown>;
let board: (since: string) => Promise<unknown>;
let work: () => Promise<unknown>;

const NONE: api.WorkGrouping = { linked: [], not_linked: null };
const NO_WORK: api.UsageByWork = { tasks: NONE, branches: NONE, pull_requests: NONE, unplaced: 0, shared: 0, forked: 0, unreadable: 0, unreadable_links: 0 };

const ANSWER: api.InsightsSeries = {
  verdicts: { ok: { approve: 16, send_back: 7, reject: 2, unreadable: 0, unscoped: 0 } },
  gate_waits: { ok: { requests: 5, answered: 4, open: 1, negative: 0, median_ms: 161_000, unreadable: 0, unscoped: 0 } },
  routine_outcomes: { ok: [] },
  cycle_times: { ok: { done: 2, median_ms: 7_200_000, unstarted: 0, unreadable: 0, unscoped: 0 } },
};

beforeEach(() => {
  sent = [];
  ledger = () => Promise.resolve([run("observed"), run("observed"), run("enforced_deny")]);
  board = () => Promise.resolve(ANSWER);
  work = () => Promise.resolve(NO_WORK);
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string, args: { limit?: number; since?: string }) => {
      sent.push(command);
      if (command === "unknot_architecture") return Promise.resolve({ map, hubs: [], cycles: [], edge_type: "IMPORTS" });
      if (command === "usage_by_work") return work();
      if (command === "insights_series") return board(args.since!);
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
  it("labels_each_estimate_beside_reported_money_and_sums_only_the_reported_money", async () => {
    const snapshot = {
      token_scope: "running_total", model: "gpt-5.4",
      input_tokens: 1_000_000, cache_read_tokens: 1_000_000, output_tokens: 1_000_000,
    };
    useWorkspace.setState({ threads: {
      a: reporting("a", { total_cost_usd: 0.25 }),
      b: { ...reporting("b", snapshot), runtimeId: "codex" },
      c: { ...reporting("c", snapshot), runtimeId: "codex" },
      d: { ...reporting("d", { ...snapshot, total_cost_usd: 0 }), runtimeId: "codex" },
    } });
    render(<UsageSurface />);
    const agents = within(screen.getByTestId("usage-agents"));
    expect(agents.getAllByText("$17.75 estimated at prices as of 2026-12-10")).toHaveLength(2);
    expect(agents.getByText("$0.25")).toBeTruthy();
    expect(agents.getByText("$0.00")).toBeTruthy();
    expect(agents.getByText("$0.25 reported by 2 of 4 agents in this window.")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("usage-gates").textContent).toContain("of 3"));
  });

  it("says_estimates_use_short_context_rates_only_when_a_cost_on_screen_is_an_estimate", async () => {
    const note = "Estimates use short-context rates. Longer requests may cost more.";
    useWorkspace.setState({ threads: { a: reporting("a", { total_cost_usd: 0.25 }) } });
    render(<UsageSurface />);
    expect(screen.getByTestId("usage-surface").textContent).not.toContain(note);
    await waitFor(() => expect(screen.getByTestId("usage-gates").textContent).toContain("of 3"));

    cleanup();
    useWorkspace.setState({ threads: {
      a: reporting("a", { total_cost_usd: 0.25 }),
      b: { ...reporting("b", {
        token_scope: "running_total", model: "gpt-5.4",
        input_tokens: 1_000, cache_read_tokens: 0, output_tokens: 1_000,
      }), runtimeId: "codex" },
    } });
    render(<UsageSurface />);
    expect(screen.getByTestId("usage-surface").textContent).toContain(note);
    await waitFor(() => expect(screen.getByTestId("usage-gates").textContent).toContain("of 3"));
  });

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
    // `warden_probe` looks for two files; `warden_coverage`, which runs Warden, waits for a press.
    // The agents are the window's own and a diagnosis would record a run.
    expect([...sent].sort()).toEqual(["insights_series", "ledger_recent", "unknot_architecture", "usage_by_work", "warden_probe"]);
  });

  it("draws_the_boards_verdict_outcomes_and_gate_waits_with_their_scope", async () => {
    let asked = "";
    board = (since) => {
      asked = since;
      return Promise.resolve(ANSWER);
    };
    render(<UsageSurface />);
    await waitFor(() => expect(screen.getByTestId("usage-board").textContent).toContain("16 of 25"));
    const drawn = screen.getByTestId("usage-board").textContent ?? "";
    expect(drawn).toContain("On this project's board");
    expect(drawn).toContain("The last 30 local days, today included so far.");
    expect(drawn).toContain("25 verdicts recorded in the window.");
    expect(drawn).toContain("7 of 25");
    expect(drawn).toContain("Median wait 2m 41s, over 4 answered of 5 gate requests made in the window.");
    expect(drawn).toContain("1 is still open.");
    expect(screen.getByTestId("usage-cycles").textContent).toContain(
      "Median 2h from first start to first finish, over 2 Tasks first done in the window.",
    );
    // The window asked from a local midnight, which is the start of a local day.
    const start = new Date(asked);
    expect([start.getHours(), start.getMinutes(), start.getSeconds(), start.getMilliseconds()]).toEqual([0, 0, 0, 0]);
  });

  it("a_total_says_who_reported_it_and_when_it_is_incomplete_and_a_missing_one_is_no_zero", async () => {
    const figure = (total: number | null, reported: number, partial = 0): api.WorkFigure => ({ total, reported, partial });
    const row = (over: Partial<api.WorkUsage>): api.WorkUsage => ({
      name: "", detail: null, conversations: 1, tokens: figure(null, 0), cost_usd: figure(null, 0), titles: [], ...over,
    });
    work = () => Promise.resolve({
      ...NO_WORK,
      tasks: {
        linked: [
          row({ name: "TERV-1", detail: "Fix the parser", conversations: 3, tokens: figure(1500, 2), cost_usd: figure(0.25, 3, 1) }),
          row({ name: "TERV-2", tokens: figure(10, 1) }),
        ],
        not_linked: row({ conversations: 7, titles: ["A loose Thread", "Another"], tokens: figure(5, 6, 2) }),
      },
      unplaced: 2,
      shared: 1,
      forked: 1,
      unreadable_links: 1,
    });
    render(<UsageSurface />);
    const table = within(await screen.findByRole("table", { name: "Task" }));
    const [, one, two, loose] = table.getAllByRole("row").map((r) => r.textContent ?? "");
    expect(one).toContain("Fix the parser");
    expect(one).toContain("1,500incomplete: 2 of 3 conversations reported");
    expect(one).toContain("$0.25incomplete: 1 conversation may have used more than reported");
    expect(two).toContain("10reported by the agent");
    expect(two).toContain("no cost reported");
    expect(two).not.toContain("$");
    expect(loose).toContain("Not linkedA loose Thread, Another and 5 more");
    expect(loose).toContain("incomplete: 6 of 7 conversations reported, and 2 of those may have used more");
    const section = screen.getByTestId("usage-work").textContent;
    expect(section).toContain("2 Threads are not counted here, because their project was not recorded.");
    expect(section).toContain("1 conversation also ran outside this project");
    expect(section).toContain("1 conversation counted here was forked");
    expect(section).toContain("Whether the later running total includes the earlier one is not known, so the two are not added");
    expect(section).toContain("1 Task or pull request record could not be read, so nothing is linked to it here.");
    expect(screen.queryByRole("table", { name: "Branch" })).toBeNull();
  });

  it("a_failed_read_of_what_agents_reported_says_why_and_leaves_the_board_drawn", async () => {
    work = () => Promise.reject(new Error("database is locked"));
    render(<UsageSurface />);
    await waitFor(() => expect(screen.getByTestId("usage-work").textContent).toContain(
      "What agents reported could not be read: database is locked",
    ));
    expect(screen.getByTestId("usage-board").textContent).toContain("16 of 25");
  });

  it("a_failed_member_draws_its_sentence_and_leaves_the_other_drawn", async () => {
    board = () => Promise.resolve({ ...ANSWER, gate_waits: { failed: "The board's gates could not be read." } });
    render(<UsageSurface />);
    await waitFor(() => expect(screen.getByTestId("usage-board").textContent).toContain("16 of 25"));
    expect(screen.getByTestId("usage-waits").textContent).toContain("The board's gates could not be read.");
    expect(screen.getByTestId("usage-waits").textContent).not.toContain("Median");
  });

  it("the_board_figures_clear_on_a_project_switch_and_a_reply_for_the_project_left_is_dropped", async () => {
    const replies: ((answer: unknown) => void)[] = [];
    board = () => new Promise((resolve) => replies.push(resolve));
    useWorkspace.setState({ projectSwitches: 0 });
    render(<UsageSurface />);
    await act(async () => replies[0]!(ANSWER));
    expect(screen.getByTestId("usage-board").textContent).toContain("16 of 25");

    // A switch begins: the figures go before any answer arrives, and a new read is asked.
    await act(async () => useWorkspace.setState({ projectSwitches: 1 }));
    expect(screen.getByTestId("usage-board").textContent).not.toContain("16 of 25");
    expect(screen.getByTestId("usage-board").textContent).toContain("Reading the board…");
    expect(replies).toHaveLength(2);

    // Another switch while that read is out: its reply, arriving late, is the project left's
    // and lands nowhere; the newest read's reply is drawn.
    await act(async () => useWorkspace.setState({ projectSwitches: 2 }));
    expect(replies).toHaveLength(3);
    const left = { ...ANSWER, verdicts: { ok: { approve: 99, send_back: 0, reject: 0, unreadable: 0, unscoped: 0 } } };
    await act(async () => replies[1]!(left));
    expect(screen.getByTestId("usage-board").textContent).not.toContain("99 of 99");
    expect(screen.getByTestId("usage-board").textContent).toContain("Reading the board…");
    await act(async () => replies[2]!(ANSWER));
    expect(screen.getByTestId("usage-board").textContent).toContain("16 of 25");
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
    expect(sent.filter((command) => command === "ledger_recent")).toHaveLength(2);
  });

  it("says_a_gate_word_this_build_does_not_know_is_counted_as_unreadable", async () => {
    // #195: the decoder reads an unknown gate word as unreadable, never as Observed.
    render(<UsageSurface />);
    await waitFor(() => expect(screen.getByTestId("usage-gates").textContent).toContain("of 3"));
    const said = screen.getByTestId("usage-gates").textContent ?? "";
    expect(said).toContain("A gate word this build does not know is counted as unreadable");
    expect(said).not.toContain("read as Observed");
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
    expect(absent).toContain("How long agents' requests for permission waited");
    expect(absent).toContain("Approval wait is not recorded: no answer is tied to the moment its request was asked.");
    // Verdict outcomes are drawn, so they are not listed as absent.
    expect(absent).not.toContain("Verdict outcomes");
    expect(absent).toContain("specs/011-overview-insights/review-gate.md");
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
