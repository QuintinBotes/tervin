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
 * **No rate, no projection, no share of nothing.** A figure is one report as the runtime sent
 * it (ruling R8); a count of runs names the runs it is of; money is only what a runtime priced.
 * Every word is decided here.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { railCost, type RailCost } from "../../App";
import * as api from "../../lib/api";
import { describeError, STORED_THREAD_EVENTS, useWorkspace, type ThreadView } from "../../lib/store";
import { t } from "../../lib/strings";
import { runtimeName } from "../agents/useAgents";

/** One agent in this window that sent a usage report. */
export interface AgentRow {
  id: string;
  title: string;
  runtime: string;
  /** Every `cost.updated` among the Thread's events, money-only and token-only alike. */
  reports: string;
  /** When the newest of them arrived, by the runtime's own clock; the last loaded at the cap. */
  newest: string;
  /** Said when the Thread's timeline was read back only as far as the loader's cap. */
  partial: string | null;
  /** The newest report that carried tokens, its fields summed, or the sentence for none. */
  tokens: string;
  /** When that report arrived, or null where no report carried tokens. */
  tokensAt: string | null;
  /** What `tokens` is made of, one field per line, for the cell's title. */
  breakdown: string | null;
  /** The newest report that carried money, or the sentence for none; never `$0.00` for none. */
  cost: string;
  /** When that report arrived, or null where no report carried money. */
  costAt: string | null;
  usd: number | null;
}

/** A report's own time, as the runtime stamped it. */
function reportedAt(ts: string): string {
  const at = Date.parse(ts);
  return Number.isNaN(at) ? t("usage.at.untimed") : t("usage.at", { time: new Date(at).toLocaleTimeString() });
}

/**
 * A row per Thread that has sent a usage report, in the store's order.
 *
 * A Thread that reported nothing is not a row, because a row of zeroes is a measurement
 * nobody took: a Claude Code hook reports no usage, and that is not the same as none used.
 *
 * Tokens and money are each the newest report that carried them, and they need not be the same
 * report: a report can carry money and no token field, or the reverse, and taking both from the
 * newest report would say "none" of whichever it lacked. Nothing is added up or differenced
 * across reports, because a stored report does not say whether it is one turn or a running total
 * (spec 011 review round 3; issue #194).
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
    rows.push({
      id: thread.id,
      title: thread.title,
      runtime: runtimeName(thread),
      reports: t("usage.reports", { n: reports.length }),
      // At the loader's cap the newest stored report may be one that was not read, so the last
      // one read is not called the newest.
      newest: t(thread.readToCap ? "usage.reports.lastLoaded" : "usage.reports.newest", { at: reportedAt(newest.ts) }),
      partial: thread.readToCap ? t("usage.partial", { n: STORED_THREAD_EVENTS.toLocaleString() }) : null,
      tokens: tokens ? tokens.reading.tokens!.toLocaleString() : t("usage.cell.noTokens"),
      tokensAt: tokens ? reportedAt(tokens.ts) : null,
      breakdown: tokens && tokens.reading.breakdown.length > 0 ? tokens.reading.breakdown.join("\n") : null,
      // Two decimals, the resolution money is read at.
      cost: money ? `$${money.usd.toFixed(2)}` : t("usage.cell.noCost"),
      costAt: money ? reportedAt(money.ts) : null,
      usd: money?.usd ?? null,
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
const GATES: api.LedgerGate[] = ["enforced_allow", "enforced_deny", "enforced_unanswered", "observed", "ungated"];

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

/** One of the board's two figures as drawn, or the host's sentence for why it is missing. */
export type BoardFigure = { sentence: string; rows: { label: string; count: string }[]; notes: string[] } | { failed: string };

/**
 * The board's verdict outcomes and gate waits, as Usage draws them.
 *
 * Each outcome names its denominator, the verdicts in the window; with none there is no row,
 * so no share of zero is drawn. Every exclusion the host counted is a sentence, so a count
 * never looks like the whole of what is stored.
 */
export function boardFigures(series: api.InsightsSeries): { verdicts: BoardFigure; waits: BoardFigure } {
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
  return {
    verdicts: "ok" in series.verdicts ? verdicts(series.verdicts.ok) : { failed: series.verdicts.failed },
    waits: "ok" in series.gate_waits ? waits(series.gate_waits.ok) : { failed: series.gate_waits.failed },
  };
}

/** What Usage does not draw, and why no command could compute it from what is stored. */
export const NOT_DRAWN: { what: string; why: string }[] = [
  { what: t("usage.notDrawn.days"), why: t("usage.notDrawn.days.why") },
  { what: t("usage.notDrawn.waits"), why: t("usage.notDrawn.waits.why") },
];

type Ledger = { runs: api.SealedRun[] } | { problem: string } | null;
type Board = { series: api.InsightsSeries } | { problem: string } | null;

export function useUsage() {
  const threads = useWorkspace((s) => s.threads);
  const project = useWorkspace((s) => s.environment?.project_root ?? null);
  // Bumped before the host is asked to switch, so it moves while the root above still names
  // the project being left (`useBoard` carries the argument).
  const switches = useWorkspace((s) => s.projectSwitches);
  const [ledger, setLedger] = useState<Ledger>(null);
  const [board, setBoard] = useState<Board>(null);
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
    notDrawn: NOT_DRAWN,
  };
}
