/**
 * The Ledger: what actually ran on this machine, and whether anything was stopping it.
 *
 * The one surface that is about the past rather than about now. Every other surface shows
 * something live — a pane, a Thread, a diff — and this shows rows that will not change
 * again, because a ledger row is written once, when the outcome is known, and sealed.
 *
 * ## The two claims it may make, and the one it may not
 *
 * It may say **what ran**, and it may say **whether a gate was real**. Those are the two
 * things the row records and the two things nothing else in the product can answer after
 * the fact.
 *
 * It may **not** say the ledger is proof. The seal is tamper-*evident*: anything that can
 * write the database can recompute the whole chain, so an intact result means the file
 * has not been edited by something that did not know how — which is the realistic threat
 * to a local file, and is worth saying, and is not a signature. The wording here is
 * deliberate and `wording.test.ts` is the sort of check that should keep it honest if it
 * ever drifts.
 *
 * ## Why verification is a button and not a page load
 *
 * Checking the seal walks every row from the first, because the point of any row is that
 * it follows the one before it — there is no verifying a page. So the list loads cheaply
 * and the check is asked for. A surface that verified on every open would make an
 * ordinary glance cost the whole file, and would train people to avoid the surface.
 */

import { useCallback, useEffect, useState } from "react";
import { Shortcut } from "./Shortcut";
import {
  gateWasEnforceable,
  GATE_LABEL,
  ledgerRecent,
  ledgerVerify,
  OUTCOME_LABEL,
  type LedgerVerification,
  type SealedRun,
} from "../lib/api";

/** How an actor is named in a row. The host's vocabulary, not a second one. */
function actorLabel(run: SealedRun): string {
  switch (run.actor.kind) {
    case "human":
      // Not "you", and not a username. A person is the default actor, the ledger is read
      // on the machine it was written on, and a login name in every row would be personal
      // data in a file with no need of it.
      return "You";
    case "agent":
      return run.actor.runtime_id;
    case "trigger":
      return `trigger “${run.actor.name}”`;
    case "external":
      // Framed as the self-report it is: a socket cannot prove who connected to it.
      return `external tool “${run.actor.tool}”`;
  }
}

/**
 * How long a run took, at the resolution it was measured to.
 *
 * Returns null rather than "0s" when the two stamps are the same instant. That is the
 * refusal case — a decision, which took no time Tervin measured and during which nothing
 * ran — and a duration there would be a measurement of the gate rather than of the work.
 */
function duration(run: SealedRun): string | null {
  const ms = Date.parse(run.ended_at) - Date.parse(run.started_at);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)}s`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
}

export function LedgerSurface({ narrow }: { narrow?: boolean }) {
  const [runs, setRuns] = useState<SealedRun[] | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  /** What the last check found, or null for a check nobody has asked for. */
  const [checked, setChecked] = useState<LedgerVerification | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let live = true;
    void ledgerRecent().then(
      (rows) => live && setRuns(rows),
      (e: unknown) => live && setUnread(String(e)),
    );
    return () => {
      live = false;
    };
  }, []);

  const check = useCallback(() => {
    setChecking(true);
    void ledgerVerify().then(
      (result) => {
        setChecked(result);
        setChecking(false);
      },
      (e: unknown) => {
        setUnread(String(e));
        setChecking(false);
      },
    );
  }, []);

  if (unread) {
    return (
      <div
        className="col grow meta tone-amber"
        data-testid="ledger-unread"
        style={{ padding: "var(--sp-4)", minWidth: 0, minHeight: 0 }}
      >
        The ledger could not be read, so nothing is listed here. This says nothing about
        what ran — only that this window could not ask. {unread}
      </div>
    );
  }

  return (
    // `grow` and the two `min-*: 0`, which is the pattern every other surface here uses
    // and this one shipped without. A surface is a flex child of `<main>`, so without it
    // the column sizes to its content: the list stopped where the rows ended and the
    // inspector sat beside a band of empty page rather than at the window's edge. The
    // minimums are what let the scroller below actually scroll — a flex item's default
    // `min-height: auto` refuses to shrink below its content, so `overflow` on a child
    // has nothing to clip against.
    <div
      className="col grow"
      style={{ gap: "var(--sp-4)", padding: "var(--sp-4)", minWidth: 0, minHeight: 0 }}
    >
      {/* No heading. The top bar's nav names every surface, and a surface that titled
          itself would say its own name twice on one screen — which is why no other
          surface in the workspace draws one either. `.section-title` belongs to the
          panels that have sections inside them. */}
      <div className="meta" style={{ maxWidth: "72ch" }}>
        Every command and every refusal, in the order it happened, sealed against the row
        before it. A row is written when its outcome is known and is never changed
        afterwards.
      </div>

      <div className="row" style={{ gap: "var(--sp-3)", alignItems: "center" }}>
        <button className="btn btn-xs" data-testid="ledger-check" onClick={check} disabled={checking}>
          {checking ? "Checking…" : "Check the seal"}
        </button>
        {/* Said whether or not anybody has checked, because the sentence is about what
            the seal *is* rather than about the result — and somebody reading a green
            "intact" without it would take it for a guarantee it is not. */}
        <span className="meta" style={{ maxWidth: "60ch" }} data-testid="ledger-caveat">
          Tamper-evident, not signed. Anything that can write this database can also
          recompute the chain.
        </span>
      </div>

      {checked?.result === "intact" && (
        <div className="meta" data-testid="ledger-intact">
          {checked.checked === 0
            ? "Nothing has run yet. An empty ledger is intact."
            : `${checked.checked} rows checked. Every seal agrees with the row before it.`}
        </div>
      )}
      {checked?.result === "broken" && (
        <div className="meta tone-amber" data-testid="ledger-broken">
          {/* One row, never a list. Every row after a break fails too — that is what a
              chain does — so a list would report one edit as hundreds of problems and
              bury the only one anybody can act on. */}
          Row {checked.at_seq} does not agree: {checked.detail} The {checked.checked} rows
          before it verify.
        </div>
      )}

      {runs === null && (
        <div className="meta" data-testid="ledger-reading">
          Reading the ledger…
        </div>
      )}

      {runs?.length === 0 && (
        <div className="empty" data-testid="ledger-empty">
          Nothing has run yet.{" "}
          {/* The route is a shell, because that is genuinely what fills this list: a row
              appears when a command finishes or a gate refuses one, and there is nothing
              on this surface to press that would put one here. Offering a control that
              lived here would be inventing a way in to a list that fills itself. */}
          <Shortcut action="pane.new" otherwise="New pane in the command palette" /> opens
          a shell; commands and refusals appear here as they finish.
        </div>
      )}

      {runs && runs.length > 0 && (
        <div className="field-list" data-testid="ledger-rows">
          {runs.map((run) => {
            const took = duration(run);
            return (
              <div key={run.id} data-testid="ledger-row" className="col" style={{ gap: "var(--sp-0)" }}>
                <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
                  <span className="mono selectable" style={{ flex: 1, minWidth: 0 }}>
                    {run.intent}
                  </span>
                  {/* The gate word carries the weight of the row, so it never renders as
                      a colour alone: "observed" and "allowed" are different claims and a
                      reader who only sees a tint has been told they have a gate they may
                      not have. */}
                  <span
                    className={gateWasEnforceable(run.gate) ? "meta" : "meta tone-amber"}
                    data-testid={`ledger-gate-${run.gate}`}
                  >
                    {GATE_LABEL[run.gate]}
                  </span>
                </div>
                <div className="meta">
                  {actorLabel(run)} · {OUTCOME_LABEL[run.outcome]}
                  {run.exit_code !== null && `, exit ${run.exit_code}`}
                  {took && ` · ${took}`}
                  {!narrow && run.cwd && ` · ${run.cwd}`}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
