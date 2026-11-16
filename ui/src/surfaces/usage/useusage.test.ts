import { describe, expect, it } from "vitest";
import type { LedgerGate, SealedRun, TervinEvent } from "../../lib/api";
import { STORED_THREAD_EVENTS, type ThreadView } from "../../lib/store";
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

/** A report's time as a row writes it, in the zone the test runs in. */
function at(ts: string): string {
  return `at ${new Date(Date.parse(ts)).toLocaleTimeString()}`;
}

describe("this window's agents", () => {
  it("an_agent_that_reported_tokens_is_one_row_with_its_newest_report_as_reported", () => {
    const rows = agentRows([
      thread("t1", [
        costEvent({ input_tokens: 8_000 }, "2026-11-16T10:01:11Z"),
        costEvent({ input_tokens: 10_000, output_tokens: 2_345 }, "2026-11-16T10:02:11Z"),
      ]),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      title: "Thread t1",
      runtime: "Claude Code",
      reports: "2 reports",
      newest: `the newest ${at("2026-11-16T10:02:11Z")}`,
      tokens: "12,345",
      tokensAt: at("2026-11-16T10:02:11Z"),
    });
    // The composition goes where a reader can ask for it, so the total is not taken on trust.
    expect(rows[0]!.breakdown).toBe("10,000 input\n2,345 output");
  });

  it("a_report_with_money_and_no_tokens_is_counted_and_says_no_tokens_reported", () => {
    // Review round 4 of 011: one report of `{total_cost_usd: 0.4}` drew "$0.40" beside "no
    // report seen in this window", because the count was the token series' and that series
    // skips a report with no token field.
    const rows = agentRows([thread("t1", [costEvent({ total_cost_usd: 0.4 })])]);
    expect(rows[0]).toMatchObject({
      reports: "1 report",
      tokens: "no tokens reported",
      tokensAt: null,
      cost: "$0.40",
      usd: 0.4,
    });
    expect(JSON.stringify(rows)).not.toMatch(/no report/);
  });

  it("tokens_are_the_newest_report_that_carried_them_at_that_reports_own_time", () => {
    // A money-only report after a token report is the newest report and carries no tokens,
    // so the token figure is the earlier report's and says when that was.
    const rows = agentRows([
      thread("t1", [
        costEvent({ input_tokens: 100 }, "2026-11-16T10:00:00Z"),
        costEvent({ total_cost_usd: 0.4 }, "2026-11-16T10:05:00Z"),
      ]),
    ]);
    expect(rows[0]).toMatchObject({
      reports: "2 reports",
      newest: `the newest ${at("2026-11-16T10:05:00Z")}`,
      tokens: "100",
      tokensAt: at("2026-11-16T10:00:00Z"),
      cost: "$0.40",
      costAt: at("2026-11-16T10:05:00Z"),
    });
  });

  it("cost_is_the_newest_report_that_carried_money_at_that_reports_own_time", () => {
    const rows = agentRows([
      thread("t1", [
        costEvent({ total_cost_usd: 0.4 }, "2026-11-16T10:00:00Z"),
        costEvent({ output_tokens: 50 }, "2026-11-16T10:05:00Z"),
      ]),
    ]);
    expect(rows[0]).toMatchObject({ cost: "$0.40", costAt: at("2026-11-16T10:00:00Z"), tokens: "50", usd: 0.4 });
  });

  it("no_figure_is_derived_from_two_reports", () => {
    // Review round 3 of 011: a runtime reporting one turn at a time (Codex exec) sends 100
    // then 80; a difference of the two would show 0 where the runtime reported 80, and a sum
    // would show 180 where it reported neither.
    const rows = agentRows([thread("t1", [costEvent({ input_tokens: 100 }), costEvent({ input_tokens: 80 })])]);
    expect(rows[0]!.tokens).toBe("80");
    expect(JSON.stringify(rows[0])).not.toMatch(/"(0|100|180)"/);
  });

  it("an_agent_that_reported_nothing_is_not_a_row_and_not_a_zero", () => {
    // A Claude Code hook reports no usage at all. A row of zeroes would be a measurement
    // nobody took.
    expect(agentRows([thread("t1", [])])).toEqual([]);
  });

  it("a_runtime_that_priced_nothing_says_no_cost_reported_and_never_zero_dollars", () => {
    const rows = agentRows([thread("t1", [costEvent({ input_tokens: 5 })])]);
    expect(rows[0]).toMatchObject({ cost: "no cost reported", costAt: null, usd: null });
    expect(JSON.stringify(rows)).not.toContain("$0");
  });

  it("a_thread_read_back_from_disk_is_counted_from_the_events_its_timeline_loaded", () => {
    const rows = agentRows([thread("t1", [costEvent({ output_tokens: 7 })], { storedOnly: true })]);
    expect(rows[0]).toMatchObject({ tokens: "7", reports: "1 report" });
  });

  it("a_thread_read_to_the_loaders_cap_says_later_events_were_not_read_and_calls_no_report_the_newest", () => {
    // Review round 4 of 011: the loader reads the oldest 5,000 events, so with 5,001 stored
    // the 5,001st report is the newest and was never read.
    const events = [costEvent({ input_tokens: 100 }, "2026-11-16T10:00:00Z")];
    const [capped] = agentRows([thread("t1", events, { readToCap: true })]);
    expect(capped!.partial).toBe(
      `These figures come from the first ${STORED_THREAD_EVENTS.toLocaleString()} events loaded; later events were not read, so a newer report may exist.`,
    );
    expect(capped!.newest).toBe(`the last loaded ${at("2026-11-16T10:00:00Z")}`);
    expect(Object.values(capped!).join("\n")).not.toMatch(/newest/);

    const [whole] = agentRows([thread("t1", events)]);
    expect(whole!.partial).toBeNull();
    expect(whole!.newest).toBe(`the newest ${at("2026-11-16T10:00:00Z")}`);
  });

  it("a_report_time_that_does_not_parse_says_so_and_nothing_is_a_rate", () => {
    const rows = agentRows([thread("t1", [costEvent({ output_tokens: 1 }, "yesterday")])]);
    expect(rows[0]).toMatchObject({
      newest: "the newest at a time that did not parse",
      tokensAt: "at a time that did not parse",
    });
    expect(JSON.stringify(rows)).not.toMatch(/\/s|per second|per minute|per hour|tok\/s/);
  });
});

describe("the cost sentence", () => {
  it("the_cost_sentence_counts_who_priced_their_work_and_who_did_not", () => {
    const priced = thread("a", [costEvent({ total_cost_usd: 1.2 })]);
    const tokens = thread("b", [costEvent({ output_tokens: 3 })]);
    const pricedToo = thread("c", [costEvent({ total_cost_usd: 0.3 })]);

    expect(costSentence(agentRows([tokens]))).toBe(
      "No agent in this window has reported a cost. Most runtimes report tokens and no price.",
    );
    expect(costSentence(agentRows([priced, tokens]))).toBe(
      "$1.20 reported by 1 of 2 agents in this window. The rest reported tokens and no price.",
    );
    expect(costSentence(agentRows([priced, pricedToo]))).toBe(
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
    // Review round 4 of 011: a full page is also what a ledger of exactly 200 returns, so it
    // may have nothing older and does not say that it has.
    const full = Array.from({ length: LEDGER_PAGE }, () => run("ungated"));
    expect(gateResults(full).which).toBe(
      `The newest ${LEDGER_PAGE} runs in this machine's ledger, by what stood between each and running. Any older runs are in History.`,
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
