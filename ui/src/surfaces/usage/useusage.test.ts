import { describe, expect, it } from "vitest";
import type { LedgerGate, SealedRun, TervinEvent } from "../../lib/api";
import { COST_SERIES_POINTS, type CostPoint, type ThreadView } from "../../lib/store";
import { agentRows, costSentence, gateResults, NOT_DRAWN, LEDGER_PAGE } from "./useUsage";

function costEvent(snapshot: Record<string, unknown>, ts = "2026-11-16T10:00:00Z"): TervinEvent {
  return {
    id: `e-${Math.random()}`,
    thread_id: "t1",
    ts,
    agent: { runtime_id: "claude", display_name: "Claude Code", tier: "native" },
    project: null,
    cwd: null,
    summary: "",
    raw: null,
    links: [],
    payload: { type: "cost.updated", snapshot },
  };
}

function thread(id: string, events: TervinEvent[], extra: Partial<ThreadView> = {}): ThreadView {
  return {
    id,
    profileId: "p",
    runtimeId: "claude",
    title: `Thread ${id}`,
    state: "idle" as ThreadView["state"],
    events,
    capabilities: null,
    permissions: null,
    info: null,
    ...extra,
  };
}

function run(gate: LedgerGate): SealedRun {
  return { gate } as SealedRun;
}

describe("this window's agents", () => {
  it("an_agent_that_reported_tokens_is_one_row_with_its_newest_report_as_reported", () => {
    const at = Date.parse("2026-11-16T10:02:11Z");
    const rows = agentRows(
      [thread("t1", [costEvent({ input_tokens: 10_000, output_tokens: 2_345 })])],
      { t1: [{ delta: 8_443, at: at - 60_000 }, { delta: 3_902, at }] },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      title: "Thread t1",
      runtime: "Claude Code",
      tokens: "12,345",
      turns: "2 reports seen in this window",
      lastTurn: `at ${new Date(at).toLocaleTimeString()}`,
    });
    // The composition goes where a reader can ask for it, so the total is not taken on trust.
    expect(rows[0]!.breakdown).toBe("10,000 input\n2,345 output");
  });

  it("no_turn_figure_is_derived_from_two_reports", () => {
    // Review round 3 of 011: a runtime reporting one turn at a time (Codex exec) sends 100
    // then 80; a difference of the two would show 0 where the runtime reported 80. Nothing
    // derived from two reports may appear in a row.
    const rows = agentRows(
      [thread("t1", [costEvent({ input_tokens: 80 })])],
      { t1: [{ delta: 100, at: 1 }, { delta: 0, at: 2 }] },
    );
    expect(rows[0]!.tokens).toBe("80");
    expect(JSON.stringify(rows[0])).not.toMatch(/"(lastTurn|turns)":"[^"]*\b(0|100) tokens?/);
  });

  it("an_agent_that_reported_nothing_is_not_a_row_and_not_a_zero", () => {
    // A Claude Code hook reports no usage at all. A row of zeroes would be a measurement
    // nobody took.
    expect(agentRows([thread("t1", [])], {})).toEqual([]);
  });

  it("a_runtime_that_priced_nothing_says_no_cost_reported_and_never_zero_dollars", () => {
    const rows = agentRows([thread("t1", [costEvent({ input_tokens: 5 })])], { t1: [{ delta: 5, at: NaN }] });
    expect(rows[0]!.cost).toBe("no cost reported");
    expect(rows[0]!.usd).toBeNull();
    expect(JSON.stringify(rows)).not.toContain("$0");
  });

  it("money_without_tokens_says_no_tokens_reported", () => {
    const rows = agentRows([thread("t1", [costEvent({ total_cost_usd: 0.4 })])], {});
    expect(rows[0]).toMatchObject({ tokens: "no tokens reported", cost: "$0.40", usd: 0.4 });
  });

  it("a_turn_count_at_the_kept_bound_says_it_is_the_last_sixty_and_not_every_turn", () => {
    const points: CostPoint[] = Array.from({ length: COST_SERIES_POINTS }, (_, i) => ({ delta: i, at: i }));
    const rows = agentRows([thread("t1", [costEvent({ output_tokens: 1 })])], { t1: points });
    expect(rows[0]!.turns).toBe(`the last ${COST_SERIES_POINTS} reports this window saw; older ones are not kept`);
  });

  it("a_thread_read_back_from_disk_has_no_turn_seen_in_this_window", () => {
    // Its events arrive when its timeline is opened, and `costPoints` is filled only by
    // turns arriving live, so the window holds a total and no turn.
    const rows = agentRows([thread("t1", [costEvent({ output_tokens: 7 })], { storedOnly: true })], {});
    expect(rows[0]).toMatchObject({ tokens: "7", turns: "no report seen in this window", lastTurn: null });
  });

  it("the_newest_report_is_its_time_alone_and_never_a_rate", () => {
    const rows = agentRows([thread("t1", [costEvent({ output_tokens: 1 })])], { t1: [{ delta: 1, at: NaN }] });
    expect(rows[0]!.lastTurn).toBe("at a time that did not parse");
    expect(JSON.stringify(rows)).not.toMatch(/\/s|per second|per minute|per hour|tok\/s/);
  });
});

describe("the cost sentence", () => {
  it("the_cost_sentence_counts_who_priced_their_work_and_who_did_not", () => {
    const priced = thread("a", [costEvent({ total_cost_usd: 1.2 })]);
    const tokens = thread("b", [costEvent({ output_tokens: 3 })]);
    const pricedToo = thread("c", [costEvent({ total_cost_usd: 0.3 })]);

    expect(costSentence(agentRows([tokens], {}))).toBe(
      "No agent in this window has reported a cost. Most runtimes report tokens and no price.",
    );
    expect(costSentence(agentRows([priced, tokens], {}))).toBe(
      "$1.20 reported by 1 of 2 agents in this window. The rest reported tokens and no price.",
    );
    expect(costSentence(agentRows([priced, pricedToo], {}))).toBe(
      "$1.50 reported by all 2 agents in this window.",
    );
  });
});

describe("the ledger's gate results", () => {
  it("gate_results_are_counts_of_the_runs_read_and_each_names_that_denominator", () => {
    const runs = [run("observed"), run("observed"), run("enforced_deny"), run("ungated")];
    const results = gateResults(runs);
    expect(results.rows.find((r) => r.gate === "observed")).toMatchObject({
      label: "Observed, not gated",
      count: "2 of 4",
    });
    expect(results.rows.find((r) => r.gate === "enforced_deny")!.count).toBe("1 of 4");
  });

  it("every_gate_word_is_a_row_even_at_zero", () => {
    // The set is the vocabulary rather than the data, so an absent kind reads as none
    // rather than as a row that was never drawn.
    const results = gateResults([run("ungated")]);
    expect(results.rows.map((r) => r.gate)).toEqual([
      "enforced_allow", "enforced_deny", "enforced_unanswered", "observed", "ungated",
    ]);
    expect(results.rows.find((r) => r.gate === "enforced_allow")!.count).toBe("0 of 1");
  });

  it("a_short_page_is_the_whole_ledger_and_a_full_page_is_the_newest_runs_only", () => {
    expect(gateResults([run("ungated"), run("observed")]).which).toBe(
      "All 2 runs in this machine's ledger, by what stood between each and running.",
    );
    const full = Array.from({ length: LEDGER_PAGE }, () => run("ungated"));
    expect(gateResults(full).which).toBe(
      `The newest ${LEDGER_PAGE} runs in this machine's ledger, by what stood between each and running. Older runs are in History.`,
    );
  });
});

describe("what Usage cannot show", () => {
  it("makes_no_claim_that_nothing_from_an_earlier_launch_is_drawn", () => {
    // Review round 2 of 011: a stored Thread's newest report is drawn, and verdicts from an
    // earlier launch will be, so a blanket absence of earlier launches would be false.
    for (const row of NOT_DRAWN) expect(row.what).not.toMatch(/earlier launch/i);
  });

  it("it_names_what_it_cannot_show_and_why", () => {
    expect(NOT_DRAWN.map((row) => row.what)).toEqual([
      "Cost and tokens per day",
      "Verdict outcomes",
      "How long approvals waited",
    ]);
    // Each reason is the missing read, which is a fact about this build rather than a
    // promise about the next one.
    for (const row of NOT_DRAWN) expect(row.why, row.what).toMatch(/no command/);
  });
});
