/**
 * Usage (spec 011, after spec 048): what was recorded or reported about this window's agents
 * and this machine's ledger, and a plain list of what is not drawn yet.
 *
 * **Everything here is something the window already holds or one read that already crosses
 * IPC.** The newest `cost.updated` each Thread sent (`railCost`, the same reader as the
 * palette's "Cost reported in this window"), the per-turn counts the store keeps
 * (`costPoints`), and the gate column of the newest runs in the ledger (`ledger_recent`).
 * Per-day series, verdict outcomes and approval waits need a command that does not exist yet,
 * and `NOT_DRAWN` says so on the surface rather than drawing a blank where a figure would be.
 *
 * **No rate, no projection, no share of nothing.** Tokens are per turn, the unit a runtime
 * reports (ruling R8); a count of runs names the runs it is of; money is only what a runtime
 * priced. Every word is decided here.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { railCost } from "../../App";
import * as api from "../../lib/api";
import { COST_SERIES_POINTS, describeError, useWorkspace, type CostPoint, type ThreadView } from "../../lib/store";
import { t } from "../../lib/strings";
import { runtimeName } from "../agents/useAgents";

/** One agent in this window that reported tokens or money. */
export interface AgentRow {
  id: string;
  title: string;
  runtime: string;
  /** The newest snapshot's token fields summed, or the sentence for none. */
  tokens: string;
  /** What the total is made of, one field per line, for the cell's title. */
  breakdown: string | null;
  turns: string;
  /**
   * When the newest report arrived, by the runtime's own time, or null with no report seen.
   * No token figure is derived here: a stored report does not say whether it is one turn or a
   * running total (spec 011 review round 3; issue #194), so a difference of two could be wrong.
   */
  lastTurn: string | null;
  cost: string;
  usd: number | null;
}

/**
 * A row per Thread that has reported something, in the store's order.
 *
 * A Thread that reported nothing is not a row, because a row of zeroes is a measurement
 * nobody took: a Claude Code hook reports no usage, and that is not the same as none used.
 */
export function agentRows(threads: ThreadView[], points: Record<string, CostPoint[]>): AgentRow[] {
  const rows: AgentRow[] = [];
  for (const thread of threads) {
    const cost = railCost(thread);
    const turns = points[thread.id] ?? [];
    if (!cost && turns.length === 0) continue;
    const last = turns.at(-1);
    rows.push({
      id: thread.id,
      title: thread.title,
      runtime: runtimeName(thread),
      tokens: cost?.tokens == null ? t("usage.cell.noTokens") : cost.tokens.toLocaleString(),
      breakdown: cost && cost.breakdown.length > 0 ? cost.breakdown.join("\n") : null,
      turns:
        turns.length === 0 ? t("usage.turns.none")
          // At the bound the oldest have been dropped, so the count is a floor and says so.
          : turns.length >= COST_SERIES_POINTS ? t("usage.turns.kept", { n: COST_SERIES_POINTS })
            : t("usage.turns", { n: turns.length }),
      lastTurn: !last ? null
        : Number.isNaN(last.at) ? t("usage.lastTurn.untimed")
          : t("usage.lastTurn", { time: new Date(last.at).toLocaleTimeString() }),
      // Two decimals, the resolution money is read at; never `$0.00` for a runtime that priced nothing.
      cost: cost?.usd == null ? t("usage.cell.noCost") : `$${cost.usd.toFixed(2)}`,
      usd: cost?.usd ?? null,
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

/** What Usage does not draw, and the missing read that is why. */
export const NOT_DRAWN: { what: string; why: string }[] = [
  { what: t("usage.notDrawn.days"), why: t("usage.notDrawn.days.why") },
  { what: t("usage.notDrawn.verdicts"), why: t("usage.notDrawn.verdicts.why") },
  { what: t("usage.notDrawn.waits"), why: t("usage.notDrawn.waits.why") },
];

type Ledger = { runs: api.SealedRun[] } | { problem: string } | null;

export function useUsage() {
  const threads = useWorkspace((s) => s.threads);
  const costPoints = useWorkspace((s) => s.costPoints);
  const [ledger, setLedger] = useState<Ledger>(null);
  // An answer for a surface that has gone, or for a read that a newer one replaced, is dropped.
  const generation = useRef(0);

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

  const agents = agentRows(Object.values(threads), costPoints);
  return {
    agents,
    cost: agents.length === 0 ? null : costSentence(agents),
    ledger: ledger === null ? { state: "reading" as const }
      : "problem" in ledger ? { state: "unread" as const, problem: ledger.problem }
        : ledger.runs.length === 0 ? { state: "empty" as const }
          : { state: "read" as const, ...gateResults(ledger.runs) },
    readAgain: read,
    notDrawn: NOT_DRAWN,
  };
}
