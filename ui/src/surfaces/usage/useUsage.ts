/**
 * Usage (spec 011, after spec 048): what was recorded or reported about this window's agents
 * and this machine's ledger, and a plain list of what is not drawn yet.
 *
 * **Everything here is something the window already holds or one read that already crosses
 * IPC.** The `cost.updated` events each Thread holds, each read alone by `railCost` (the
 * palette's reader for "Cost reported in this window"), and the gate column of the newest runs
 * in the ledger (`ledger_recent`). What needs a command that does not exist yet is in
 * `NOT_DRAWN`, said on the surface rather than drawn as a blank where a figure would be.
 *
 * What was used by Task, branch and pull request is added up by the host (`usage_by_work`), which
 * holds every stored Thread and every link.
 *
 * A cost estimate applies the checked-in rates to one complete report. The window's sum
 * uses only money supplied by the runtimes.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { railCost, type RailCost } from "../../App";
import priceList from "../../../../crates/tervin-core/prices.toml?raw";
import * as api from "../../lib/api";
import { describeError, useWorkspace, type ThreadView } from "../../lib/store";
import { t } from "../../lib/strings";
import { runtimeName } from "../agents/useAgents";

/** One agent in this window that sent a usage report. */
export interface AgentRow {
  id: string;
  title: string;
  runtime: string;
  /** Every `cost.updated` among the Thread's events, money-only and token-only alike. */
  reports: string;
  /** When the newest of them arrived, by the runtime's own clock. */
  newest: string;
  /** The newest report that carried tokens, its fields summed, or the sentence for none. */
  tokens: string;
  /** When that report arrived, or null where no report carried tokens. */
  tokensAt: string | null;
  /** What `tokens` is made of, one field per line, for the cell's title. */
  breakdown: string | null;
  /** The newest reported money, a dated estimate, or the sentence for none. */
  cost: string;
  /** When the report behind the cost arrived. */
  costAt: string | null;
  /** Reported money alone contributes to the sum. */
  usd: number | null;
  /** The cost shown is an estimate from the checked-in rates, not reported money. */
  estimated: boolean;
}

/** A report's own time, as the runtime stamped it. */
function reportedAt(ts: string): string {
  const at = Date.parse(ts);
  return Number.isNaN(at) ? t("usage.at.untimed") : t("usage.at", { time: new Date(at).toLocaleTimeString() });
}

const priceDate = /^as_of = (\d{4}-\d{2}-\d{2})$/m.exec(priceList)?.[1];
const modelPrices = new Map(
  [...priceList.matchAll(/^"([^"]+)" = \[(\d+\.\d+), (\d+\.\d+), (\d+\.\d+)\]$/gm)]
    .map(([, model, input, cached, output]) =>
      [model, [Number(input), Number(cached), Number(output)] as const] as const),
);

function estimate(snapshot: unknown): string | null {
  if (!priceDate || !snapshot || typeof snapshot !== "object") return null;
  const { token_scope, model, input_tokens, cache_read_tokens, output_tokens, cache_write_tokens } =
    snapshot as Record<string, unknown>;
  if (token_scope !== "running_total" || typeof model !== "string") return null;
  const prices = modelPrices.get(model);
  // Codex has already removed cache reads from input. An absent bucket is unknown.
  const count = (value: unknown): value is number =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  if (!prices || !count(input_tokens) || !count(cache_read_tokens) || !count(output_tokens)
    || (cache_write_tokens != null && cache_write_tokens !== 0)) return null;
  const [input, cached, output] = prices;
  const usd = (input_tokens * input + cache_read_tokens * cached + output_tokens * output) / 1_000_000;
  return t("usage.cell.estimated", { usd: `$${usd.toFixed(2)}`, date: priceDate });
}

/**
 * A row per Thread that has sent a usage report, in the store's order.
 *
 * A Thread that reported nothing is not a row, because a row of zeroes is a measurement
 * nobody took: a Claude Code hook reports no usage, and that is not the same as none used.
 *
 * Tokens and money are each the newest report that carried them, and they need not be the same
 * report: a report can carry money and no token field, or the reverse, and taking both from the
 * newest report would say "none" of whichever it lacked. An estimate can only use the
 * newest report, since a later report may have lost single-model attribution.
 */
export function agentRows(threads: ThreadView[]): AgentRow[] {
  const rows: AgentRow[] = [];
  for (const thread of threads) {
    const reports = thread.events.filter((event) => event.payload.type === "cost.updated");
    const newest = reports.at(-1);
    if (!newest) continue;
    let tokens: { reading: RailCost; ts: string } | null = null;
    let money: { usd: number; ts: string } | null = null;
    for (let i = reports.length - 1; i >= 0 && !(tokens && money); i--) {
      const report = reports[i]!;
      // One report read alone, so the field rules stay `railCost`'s.
      const reading = railCost({ ...thread, events: [report] });
      if (!tokens && reading?.tokens != null) tokens = { reading, ts: report.ts };
      if (!money && reading?.usd != null) money = { usd: reading.usd, ts: report.ts };
    }
    const estimated = money ? null : estimate(newest.payload.snapshot);
    rows.push({
      id: thread.id,
      title: thread.title,
      runtime: runtimeName(thread),
      reports: t("usage.reports", { n: reports.length }),
      newest: t("usage.reports.newest", { at: reportedAt(newest.ts) }),
      tokens: tokens ? tokens.reading.tokens!.toLocaleString() : t("usage.cell.noTokens"),
      tokensAt: tokens ? reportedAt(tokens.ts) : null,
      breakdown: tokens && tokens.reading.breakdown.length > 0 ? tokens.reading.breakdown.join("\n") : null,
      // Two decimals, the resolution money is read at.
      cost: money ? `$${money.usd.toFixed(2)}` : estimated ?? t("usage.cell.noCost"),
      costAt: money ? reportedAt(money.ts) : estimated ? reportedAt(newest.ts) : null,
      usd: money?.usd ?? null,
      estimated: estimated !== null,
    });
  }
  return rows;
}

/** The money the rows reported, summed, and who did not report any. */
export function costSentence(rows: AgentRow[]): string {
  const priced = rows.filter((row) => row.usd !== null);
  if (priced.length === 0) return t("usage.cost.none");
  const usd = `$${priced.reduce((sum, row) => sum + row.usd!, 0).toFixed(2)}`;
  return priced.length === rows.length
    ? t("usage.cost.all", { usd, agents: rows.length })
    : t("usage.cost.some", { usd, priced: priced.length, agents: rows.length });
}

/**
 * How many runs one ledger read asks for.
 *
 * Two hundred, which is `ledger_recent`'s own default and the Ledger view's page: enough to say
 * something about a working week, small enough that the read is not felt. A full page is said
 * to be the newest runs only, never the whole ledger.
 */
export const LEDGER_PAGE = 200;

/** The five gate words, in the host's order: decided, then held, then watched, then not asked. */
const GATES: api.LedgerGate[] = ["enforced_allow", "enforced_deny", "enforced_unanswered", "observed", "ungated", "unreadable"];

/**
 * The gate column of the runs read, counted, each row naming the runs it is of.
 *
 * Every word is a row, zero included: the set is the vocabulary and not the data, and a kind
 * that is absent reads as none rather than as a row nobody drew.
 */
export function gateResults(runs: api.SealedRun[]) {
  const n = runs.length;
  return {
    which: n >= LEDGER_PAGE ? t("usage.gates.newest", { n }) : t("usage.gates.all", { n }),
    rows: GATES.map((gate) => ({
      gate,
      label: api.GATE_LABEL[gate],
      count: t("usage.gates.count", { count: runs.filter((r) => r.gate === gate).length, n }),
    })),
  };
}

/**
 * The first instant of the local day 29 days before `now`: the last 30 local days, today
 * included so far, which is the window `insights_series` is asked for.
 *
 * The window computes it because the host does not know the window's zone. The `Date`
 * constructor carries a day below one into the month before, and reads a local midnight a
 * zone skips as the first instant of that day (ECMA-262's rule for a gap), so neither needs a
 * case here. UTC on the wire, which is one RFC 3339 spelling of that instant.
 */
export function windowStart(now: Date): string {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29).toISOString();
}

/** A wait in the units a person reads one in, truncated to the second above a second. */
function waitText(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = Math.floor(ms / 1000);
  const parts = [[Math.floor(s / 3600), "h"], [Math.floor(s / 60) % 60, "m"], [s % 60, "s"]] as const;
  return parts.filter(([n]) => n > 0).map(([n, unit]) => `${n}${unit}`).join(" ");
}

/** One of the board's figures as drawn, or the host's sentence for why it is missing. */
export type BoardFigure = { sentence: string; rows: { label: string; count: string }[]; notes: string[] } | { failed: string };

/**
 * The board's verdict outcomes and gate waits, as Usage draws them.
 *
 * Each outcome names its denominator, the verdicts in the window; with none there is no row,
 * so no share of zero is drawn. Every exclusion the host counted is a sentence, so a count
 * never looks like the whole of what is stored.
 */
export function boardFigures(series: api.InsightsSeries): { verdicts: BoardFigure; waits: BoardFigure; cycles: BoardFigure; routines: BoardFigure } {
  const said = (n: number, key: Parameters<typeof t>[0]) => (n > 0 ? [t(key, { n })] : []);
  const verdicts = (counts: api.VerdictCounts): BoardFigure => {
    const n = counts.approve + counts.send_back + counts.reject;
    const outcomes = [
      [t("usage.verdicts.approve"), counts.approve],
      [t("usage.verdicts.sendBack"), counts.send_back],
      [t("usage.verdicts.reject"), counts.reject],
    ] as const;
    return {
      sentence: n === 0 ? t("usage.verdicts.none") : t("usage.verdicts.total", { n }),
      rows: n === 0 ? [] : outcomes.map(([label, count]) => ({ label, count: t("usage.gates.count", { count, n }) })),
      notes: [...said(counts.unreadable, "usage.verdicts.unreadable"), ...said(counts.unscoped, "usage.verdicts.unscoped")],
    };
  };
  const waits = (w: api.GateWaits): BoardFigure => ({
    sentence:
      w.requests === 0 ? t("usage.waits.none")
        : w.median_ms === null ? t("usage.waits.noMedian", { requests: w.requests })
          : t("usage.waits.median", { wait: waitText(w.median_ms), answered: w.answered, requests: w.requests }),
    rows: [],
    notes: [
      ...said(w.open, "usage.waits.open"),
      ...said(w.negative, "usage.waits.negative"),
      ...said(w.unreadable, "usage.waits.unreadable"),
      ...said(w.unscoped, "usage.waits.unscoped"),
    ],
  });
  const cycles = (c: api.CycleTimes): BoardFigure => ({
    sentence:
      c.median_ms !== null ? t("usage.cycles.median", { time: waitText(c.median_ms), n: c.done })
        : c.unstarted > 0 ? t("usage.cycles.noMedian", { n: c.unstarted })
          : t("usage.cycles.none"),
    rows: [],
    notes: [
      ...said(c.unstarted, "usage.cycles.unstarted"),
      ...said(c.unreadable, "usage.cycles.unreadable"),
      ...said(c.unscoped, "usage.cycles.unscoped"),
    ],
  });
  const routines = (all: api.RoutineOutcomes[]): BoardFigure => ({
    sentence: all.length === 0 ? t("usage.routines.none") : t("usage.routines.some", { n: all.length }),
    rows: all.map(({ name, fired, missed, launched, held, failed, refused, not_started }) => ({
      label: name,
      count: t("usage.routines.count", { fired, missed, launched, held, failed, refused, notStarted: not_started }),
    })),
    notes: [
      ...said(all.reduce((n, one) => n + one.unfinished, 0), "usage.routines.unfinished"),
      ...said(all.reduce((n, one) => n + one.unread, 0), "usage.routines.unread"),
    ],
  });
  return {
    verdicts: "ok" in series.verdicts ? verdicts(series.verdicts.ok) : { failed: series.verdicts.failed },
    waits: "ok" in series.gate_waits ? waits(series.gate_waits.ok) : { failed: series.gate_waits.failed },
    cycles: "ok" in series.cycle_times ? cycles(series.cycle_times.ok) : { failed: series.cycle_times.failed },
    routines: "ok" in series.routine_outcomes ? routines(series.routine_outcomes.ok) : { failed: series.routine_outcomes.failed },
  };
}

const WORK = () => [
  ["tasks", t("usage.work.tasks")],
  ["branches", t("usage.work.branches")],
  ["pull_requests", t("usage.work.pullRequests")],
] as const;

/** A total and who it is from: never a zero for a figure nobody reported. */
function workCell({ total, reported, partial }: api.WorkFigure, n: number, none: string, format: (total: number) => string) {
  if (total === null) return { value: none, note: null };
  const note = reported < n
    ? partial > 0 ? t("usage.work.somePartial", { reported, n, partial }) : t("usage.work.some", { reported, n })
    : partial > 0 ? t("usage.work.partial", { partial }) : t("usage.work.all", { n });
  return { value: format(total), note };
}

function workRow(row: api.WorkUsage, linked: boolean) {
  const n = row.conversations;
  const titles = row.titles.join(", ");
  const more = n - row.titles.length;
  return {
    key: linked ? `linked ${row.name} ${row.detail ?? ""}` : "not linked",
    name: linked ? row.name : t("usage.work.notLinked"),
    detail: linked ? row.detail : more > 0 ? t("usage.work.more", { titles, n: more }) : titles,
    conversations: n.toLocaleString(),
    tokens: workCell(row.tokens, n, t("usage.cell.noTokens"), (total) => total.toLocaleString()),
    cost: workCell(row.cost_usd, n, t("usage.cell.noCost"), (total) => `$${total.toFixed(2)}`),
  };
}

/** The three groupings of one set of conversations, each ending with what is not linked. */
export function workUsage(usage: api.UsageByWork) {
  const said = (n: number, key: Parameters<typeof t>[0]) => (n > 0 ? [t(key, { n })] : []);
  return {
    groups: WORK().map(([id, label]) => {
      const { linked, not_linked } = usage[id];
      return {
        id,
        label,
        rows: [...linked.map((row) => workRow(row, true)), ...(not_linked ? [workRow(not_linked, false)] : [])],
      };
    }).filter((group) => group.rows.length > 0),
    notes: [
      ...said(usage.unplaced, "usage.work.unplaced"),
      ...said(usage.shared, "usage.work.shared"),
      ...said(usage.forked, "usage.work.forked"),
      ...said(usage.unreadable, "usage.work.unreadable"),
      ...said(usage.unreadable_links, "usage.work.unreadableLinks"),
    ],
  };
}

/** What Usage does not draw, and why no command could compute it from what is stored. */
export const NOT_DRAWN: { what: string; why: string }[] = [
  { get what() { return t("usage.notDrawn.days"); }, get why() { return t("usage.notDrawn.days.why"); } },
  { get what() { return t("usage.notDrawn.waits"); }, get why() { return t("usage.notDrawn.waits.why"); } },
];

type Ledger = { runs: api.SealedRun[] } | { problem: string } | null;
type Board = { series: api.InsightsSeries } | { problem: string } | null;
type Work = { usage: api.UsageByWork } | { problem: string } | null;

export function useUsage() {
  const threads = useWorkspace((s) => s.threads);
  const project = useWorkspace((s) => s.environment?.project_root ?? null);
  // Bumped before the host is asked to switch, so it moves while the root above still names
  // the project being left (`useBoard` carries the argument).
  const switches = useWorkspace((s) => s.projectSwitches);
  const [ledger, setLedger] = useState<Ledger>(null);
  const [board, setBoard] = useState<Board>(null);
  const [work, setWork] = useState<Work>(null);
  // An answer for a surface that has gone, or for a read that a newer one replaced, is dropped.
  const generation = useRef(0);
  const boardRead = useRef(0);

  // The board's figures are the project's they were read for, so they go during render when
  // the project changes: no frame draws the project left beside the one arrived at.
  const here = `${switches}\u0000${project ?? ""}`;
  const [drawnAt, setDrawnAt] = useState(here);
  if (here !== drawnAt) {
    setDrawnAt(here);
    setBoard(null);
    setWork(null);
  }

  useEffect(() => {
    // Both say when to read and neither what: the host scopes the read to its own project.
    void project;
    void switches;
    const mine = ++boardRead.current;
    void api.insightsSeries(windowStart(new Date())).then(
      (series) => mine === boardRead.current && setBoard({ series }),
      (error: unknown) => mine === boardRead.current && setBoard({ problem: describeError(error) }),
    );
    void api.usageByWork().then(
      (usage) => mine === boardRead.current && setWork({ usage }),
      (error: unknown) => mine === boardRead.current && setWork({ problem: describeError(error) }),
    );
    const current = boardRead;
    return () => { current.current++; };
  }, [project, switches]);

  const read = useCallback(() => {
    const mine = ++generation.current;
    setLedger(null);
    void api.ledgerRecent(LEDGER_PAGE).then(
      (runs) => mine === generation.current && setLedger({ runs }),
      (error: unknown) => mine === generation.current && setLedger({ problem: describeError(error) }),
    );
  }, []);

  useEffect(() => {
    read();
    const current = generation;
    return () => { current.current++; };
  }, [read]);

  const agents = agentRows(Object.values(threads));
  return {
    agents,
    cost: agents.length === 0 ? null : costSentence(agents),
    ledger: ledger === null ? { state: "reading" as const }
      : "problem" in ledger ? { state: "unread" as const, problem: ledger.problem }
        : ledger.runs.length === 0 ? { state: "empty" as const }
          : { state: "read" as const, ...gateResults(ledger.runs) },
    readAgain: read,
    board: board === null ? { state: "reading" as const }
      : "problem" in board ? { state: "unread" as const, problem: board.problem }
        : { state: "read" as const, ...boardFigures(board.series) },
    work: work === null ? { state: "reading" as const }
      : "problem" in work ? { state: "unread" as const, problem: work.problem }
        : { state: "read" as const, ...workUsage(work.usage) },
    notDrawn: NOT_DRAWN,
  };
}
