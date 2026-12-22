import { afterEach, describe, expect, it } from "vitest";
import type { CycleTimes, GateWaits, LedgerGate, SealedRun, TervinEvent, VerdictCounts } from "../../lib/api";
import { STORED_THREAD_EVENTS, type ThreadView } from "../../lib/store";
import { agentRows, boardFigures, costSentence, gateResults, NOT_DRAWN, LEDGER_PAGE, windowStart } from "./useUsage";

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

  it("only_the_newest_complete_single_model_total_receives_an_estimate", () => {
    const total = {
      token_scope: "running_total", model: "gpt-5.4",
      input_tokens: 1_000_000, cache_read_tokens: 1_000_000, output_tokens: 1_000_000,
    };
    const seen = (snapshot: Record<string, unknown>, extra: Partial<ThreadView> = {}) =>
      agentRows([thread("t1", [costEvent(total), costEvent(snapshot, "2026-11-16T10:05:00Z")], {
        runtimeId: "codex", ...extra,
      })])[0]!;

    expect(seen(total)).toMatchObject({
      cost: "$17.75 estimated at prices as of 2026-12-10",
      costAt: at("2026-11-16T10:05:00Z"),
      usd: null,
    });
    for (const snapshot of [
      { ...total, token_scope: undefined },
      { ...total, model: undefined },
      { ...total, model: "GPT-5.4" },
      { ...total, cache_read_tokens: undefined },
      { ...total, cache_write_tokens: 1 },
      { ...total, input_tokens: -1 },
    ]) {
      expect(seen(snapshot)).toMatchObject({ cost: "no cost reported", costAt: null, usd: null });
    }
    expect(seen(total, { eventsCut: true }).cost).toBe("no cost reported");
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
    const [capped] = agentRows([thread("t1", events, { eventsCut: true })]);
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
      "No agent in this window has reported a cost.",
    );
    expect(costSentence(agentRows([priced, tokens]))).toBe(
      "$1.20 reported by 1 of 2 agents in this window.",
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

  it("a_gate_this_build_cannot_read_is_counted_as_unreadable_and_in_no_known_row", () => {
    const results = gateResults([run("unreadable")]);
    expect(results.rows.find((r) => r.gate === "unreadable")!.count).toBe("1 of 1");
    expect(results.rows.find((r) => r.gate === "observed")!.count).toBe("0 of 1");
  });

  it("every_gate_word_is_a_row_even_at_zero", () => {
    // The set is the vocabulary rather than the data, so an absent kind reads as none
    // rather than as a row that was never drawn.
    const results = gateResults([run("ungated")]);
    expect(results.rows.map((r) => r.gate)).toEqual([
      "enforced_allow", "enforced_deny", "enforced_unanswered", "observed", "ungated", "unreadable",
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

/** A window start read back in the process zone: its calendar date, hour and offset. */
function local(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    hours: d.getHours(),
    offset: d.getTimezoneOffset(),
  };
}

describe("the board's window", () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  it("since_is_the_local_midnight_29_days_back_across_both_daylight_saving_changes", () => {
    process.env.TZ = "Europe/Berlin";
    // Autumn: from 17 October in summer time, across the change of 25 October.
    const autumn = windowStart(new Date("2026-11-15T15:00:00+01:00"));
    expect(autumn).toBe("2026-10-16T22:00:00.000Z");
    expect(local(autumn)).toEqual({ date: "2026-10-17", hours: 0, offset: -120 });
    // Spring: from 22 March in winter time, across the change of 29 March.
    const spring = windowStart(new Date("2026-04-20T10:00:00+02:00"));
    expect(spring).toBe("2026-03-21T23:00:00.000Z");
    expect(local(spring)).toEqual({ date: "2026-03-22", hours: 0, offset: -60 });
    // Across a year's end, and across February with and without a leap day.
    expect(local(windowStart(new Date("2027-01-10T09:00:00+01:00")))).toEqual({ date: "2026-12-12", hours: 0, offset: -60 });
    expect(local(windowStart(new Date("2028-03-15T09:00:00+01:00"))).date).toBe("2028-02-15");
    expect(local(windowStart(new Date("2027-03-15T09:00:00+01:00"))).date).toBe("2027-02-14");
  });

  it("a_zone_whose_midnight_is_skipped_starts_the_window_at_that_days_first_instant", () => {
    // Santiago moves from -04:00 to -03:00 at midnight on 6 September 2026, so that day has
    // no 00:00 and begins at 01:00.
    process.env.TZ = "America/Santiago";
    const since = windowStart(new Date("2026-10-05T12:00:00-03:00"));
    expect(since).toBe("2026-09-06T04:00:00.000Z");
    expect(local(since)).toEqual({ date: "2026-09-06", hours: 1, offset: 180 });
    expect(local(new Date(Date.parse(since) - 1).toISOString()).date).toBe("2026-09-05");
  });
});

function counts(over: Partial<VerdictCounts> = {}): VerdictCounts {
  return { approve: 0, send_back: 0, reject: 0, unreadable: 0, unscoped: 0, ...over };
}

function cycles(over: Partial<CycleTimes> = {}): CycleTimes {
  return { done: 0, median_ms: null, unstarted: 0, unreadable: 0, unscoped: 0, ...over };
}

function waits(over: Partial<GateWaits> = {}): GateWaits {
  return { requests: 0, answered: 0, open: 0, negative: 0, median_ms: null, unreadable: 0, unscoped: 0, ...over };
}

describe("the board's figures", () => {
  it("verdict_outcomes_are_counts_of_decisions_with_their_sum_named_and_no_share_of_zero", () => {
    const drawn = boardFigures({ routine_outcomes: { ok: [] }, cycle_times: { ok: cycles() }, verdicts: { ok: counts({ approve: 16, send_back: 7, reject: 2 }) }, gate_waits: { ok: waits() } });
    expect(drawn.verdicts).toMatchObject({
      rows: [
        { label: "Approve", count: "16 of 25" },
        { label: "Send back", count: "7 of 25" },
        { label: "Reject", count: "2 of 25" },
      ],
      notes: [],
    });
    expect("sentence" in drawn.verdicts && drawn.verdicts.sentence).toMatch(/^25 verdicts recorded in the window\. These are decisions still stored/);

    // No verdict: no rows, so no "0 of 0"; and the exclusions are said even then.
    const none = boardFigures({ routine_outcomes: { ok: [] }, cycle_times: { ok: cycles() }, verdicts: { ok: counts({ unreadable: 1, unscoped: 3 }) }, gate_waits: { ok: waits() } });
    expect(none.verdicts).toMatchObject({
      sentence: "No verdict recorded in the window.",
      rows: [],
      notes: [
        "1 verdict on this board could not be read and is in no outcome.",
        "3 verdicts on Tasks that record no project are not counted, whenever they were given: they cannot be placed in a project.",
      ],
    });
    expect(JSON.stringify(none)).not.toMatch(/of 0|%/);
  });

  it("gate_waits_name_the_median_over_answered_of_requests_and_each_exclusion", () => {
    const drawn = boardFigures({ routine_outcomes: { ok: [] }, cycle_times: { ok: cycles() },
      verdicts: { ok: counts() },
      gate_waits: { ok: waits({ requests: 7, answered: 4, open: 1, negative: 2, median_ms: 161_000, unreadable: 1, unscoped: 2 }) },
    });
    expect(drawn.waits).toEqual({
      sentence: "Median wait 2m 41s, over 4 answered of 7 gate requests made in the window.",
      rows: [],
      notes: [
        "1 is still open.",
        "2 were answered before being requested and are in no median.",
        "1 gate on this board could not be read.",
        "2 gates record no project and are not counted, whenever they were requested: they cannot be placed in a project.",
      ],
    });

    const unanswered = boardFigures({ routine_outcomes: { ok: [] }, cycle_times: { ok: cycles() }, verdicts: { ok: counts() }, gate_waits: { ok: waits({ requests: 1, open: 1 }) } });
    expect(unanswered.waits).toMatchObject({
      sentence: "1 gate request made in the window, none with an answered wait, so there is no median.",
    });
    expect(boardFigures({ routine_outcomes: { ok: [] }, cycle_times: { ok: cycles() }, verdicts: { ok: counts() }, gate_waits: { ok: waits() } }).waits).toMatchObject({
      sentence: "No gate was requested in the window.",
    });
  });

  it("a_failed_member_draws_its_sentence_and_leaves_the_other_drawn", () => {
    const drawn = boardFigures({ routine_outcomes: { ok: [] }, cycle_times: { ok: cycles() },
      verdicts: { failed: "The board's verdicts could not be read." },
      gate_waits: { ok: waits({ requests: 1, answered: 1, median_ms: 999 }) },
    });
    expect(drawn.verdicts).toEqual({ failed: "The board's verdicts could not be read." });
    expect(drawn.waits).toMatchObject({ sentence: "Median wait 999 ms, over 1 answered of 1 gate request made in the window." });
  });
});

describe("how long Tasks took (spec 011 T006)", () => {
  it("is_a_median_from_first_start_to_first_finish_over_the_tasks_done_with_each_exclusion", () => {
    const drawn = boardFigures({
      verdicts: { ok: counts() },
      gate_waits: { ok: waits() },
      routine_outcomes: { ok: [] }, cycle_times: { ok: cycles({ done: 3, median_ms: 3 * 3_600_000 + 61_000, unstarted: 1, unreadable: 2, unscoped: 1 }) },
    });
    expect(drawn.cycles).toEqual({
      sentence: "Median 3h 1m 1s from first start to first finish, over 3 Tasks first done in the window. A Send back does not restart the clock.",
      rows: [],
      notes: [
        "1 was done without being started first and has no time.",
        "2 Tasks on this board have a move that could not be read.",
        "1 Task records no project and is not counted: it cannot be placed in a project.",
      ],
    });
    // Review round 1, finding 2: Tasks finished with none started first is not "none finished".
    const unstarted = boardFigures({ verdicts: { ok: counts() }, gate_waits: { ok: waits() }, routine_outcomes: { ok: [] }, cycle_times: { ok: cycles({ unstarted: 2 }) } });
    expect(unstarted.cycles).toMatchObject({
      sentence: "2 Tasks were first done in the window, none after being started, so there is no median.",
    });
    const none = boardFigures({ verdicts: { ok: counts() }, gate_waits: { ok: waits() }, routine_outcomes: { ok: [] }, cycle_times: { ok: cycles() } });
    expect(none.cycles).toMatchObject({ sentence: "No Task was first done in the window.", notes: [] });
    const failed = boardFigures({
      verdicts: { ok: counts() }, gate_waits: { ok: waits() },
      routine_outcomes: { ok: [] }, cycle_times: { failed: "The board's Task moves could not be read." },
    });
    expect(failed.cycles).toEqual({ failed: "The board's Task moves could not be read." });
  });
});

describe("what Usage cannot show", () => {
  it("makes_no_claim_that_nothing_from_an_earlier_launch_is_drawn", () => {
    // Review round 2 of 011: a stored Thread's newest report is drawn, and so are verdicts
    // from an earlier launch, so a blanket absence of earlier launches would be false.
    for (const row of NOT_DRAWN) expect(row.what).not.toMatch(/earlier launch/i);
  });

  it("says_approval_wait_is_not_recorded_because_no_answer_is_tied_to_when_it_was_asked", () => {
    expect(NOT_DRAWN).toContainEqual({
      what: "How long agents' requests for permission waited",
      why: "Approval wait is not recorded: no answer is tied to the moment its request was asked.",
    });
  });

  it("says_why_cost_and_tokens_per_day_are_not_drawn", () => {
    const days = NOT_DRAWN.find((row) => row.what === "Cost and tokens per day");
    expect(days?.why).toMatch(/running total or one turn's, so these reports cannot be reliably totalled by day/);
    // Verdict outcomes are drawn now, and only these two remain.
    expect(NOT_DRAWN.map((row) => row.what)).toEqual([
      "Cost and tokens per day",
      "How long agents' requests for permission waited",
    ]);
    // Neither reason is a missing command: no command could compute either from what is stored.
    for (const row of NOT_DRAWN) expect(row.why, row.what).not.toMatch(/no command/);
  });
});

it("a_routines_outcomes_are_counts_beside_its_name_and_none_is_a_sentence", () => {
  const rest = { verdicts: { ok: counts() }, gate_waits: { ok: waits() }, cycle_times: { ok: cycles() } };
  const one = { routine_id: "r1", name: "Nightly", fired: 2, missed: 4, unfinished: 1, launched: 5, held: 1, failed: 1, unread: 2, refused: 3, not_started: 1 };
  expect(boardFigures({ ...rest, routine_outcomes: { ok: [one] } }).routines).toEqual({
    sentence: "1 routine fired or missed a date in this window.",
    rows: [{ label: "Nightly", count: "2 fired, 4 missed; 5 launched, of them 1 held for you and 1 failed; 3 refused, 1 failed to start" }],
    notes: [
      "1 fire has no recorded end and is not counted as fired.",
      "2 launched Threads could not be read, so whether they are held or failed is not known.",
    ],
  });
  expect(boardFigures({ ...rest, routine_outcomes: { ok: [] } }).routines).toMatchObject({
    sentence: "No routine has fired in this window.",
    rows: [],
  });
  expect(boardFigures({ ...rest, routine_outcomes: { failed: "The routines' fires could not be read." } }).routines).toEqual({
    failed: "The routines' fires could not be read.",
  });
});
