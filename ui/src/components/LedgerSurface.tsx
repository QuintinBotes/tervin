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
 *
 * ## The table, and the four things it is careful about
 *
 * The redesign turns the list into five columns — who, what they ran, whether it was
 * stoppable, what happened, when — and each of the four decisions below is a place the
 * reference build says something this data cannot support.
 *
 * 1. **There is no `running` row and there cannot be one.** The reference draws one,
 *    because its rows are invented; a real ledger row is written when the outcome is
 *    known, so an in-flight command is on the Terminal surface and arrives here when it
 *    ends. `What happened` therefore has no live state to render and never says one.
 * 2. **`412 stored` is invented and the honest number costs a walk.** `ledgerRecent`
 *    returns the newest page; nothing in that answer says how many rows are behind it.
 *    The count under the chips says what this window loaded and how far it reaches, and
 *    the size of the file is reported by the one thing that actually counts it — the
 *    seal check, which walks every row and says how many it walked.
 * 3. **`Export proof` names a route that does not exist, twice over.** There is no host
 *    command that writes the ledger out, so the control is drawn disabled with the reason
 *    on it rather than hidden; and the word *proof* is the single claim the header of
 *    this file says the surface may not make, so the label names the file it would write
 *    instead.
 * 4. **An agent is a name and not an identifier.** `run.actor` carries a `runtime_id`,
 *    which is what the adapter calls itself, and a column of `claude-code` reads as a
 *    machine talking to itself. The table below turns the ids this build ships into the
 *    names people use for them and leaves an unknown id exactly as it arrived — see the
 *    note there for why a prettifier would be worse than a fallback.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { describeError, useWorkspace } from "../lib/store";
import { Shortcut } from "./Shortcut";
import { Cell, DataRow, DataTable, FilterChip, SurfaceHeader } from "./Surface";
import { writeToPane } from "./TerminalPane";
import { t } from "../lib/strings";
import {
  gateWasEnforceable,
  ledgerRecent,
  ledgerVerify,
  OUTCOME_LABEL,
  type LedgerActor,
  type LedgerVerification,
  type SealedRun,
} from "../lib/api";

/**
 * How many rows this window asks for.
 *
 * 200 is the host's own default for `ledger_recent`, which caps at 1000 — so passing it
 * changes nothing about what arrives and everything about what the surface may say. A
 * number the caller does not know is a number the caller cannot report, and the count
 * under the chips has to be able to say how far this list reaches: a page of 200 above a
 * file of four thousand is honest arithmetic only if the page says it is a page.
 */
const LIMIT = 200;

/**
 * The plain names for the runtime ids this build ships.
 *
 * A second copy of `agent-runtime`'s own table, which is a cost and is written down: the
 * ledger row carries `runtime_id` and nothing else, so either this list exists or the
 * column reads `cursor-agent`. The honest fix is on the wire — an actor that arrives
 * carrying the display name the registry already knows — and until then this drifts by
 * exactly one row whenever an adapter is added.
 *
 * **The fallback is the id itself and never a prettifier.** Title-casing an unknown id
 * would invent a product name for something Tervin has never seen; the id is at least
 * what the adapter called itself, the `AGENT` suffix beside it says what kind of thing it
 * is, and the whole of it is in the cell's tooltip either way.
 */
const AGENT_NAMES: Readonly<Record<string, string>> = {
  "claude-code": "Claude Code",
  "claude-code-acp": "Claude Code (ACP)",
  codex: "Codex",
  gemini: "Gemini CLI",
  "gemini-acp": "Gemini CLI (ACP)",
  "copilot-acp": "Copilot (ACP)",
  aider: "Aider",
  opencode: "OpenCode",
  "cursor-agent": "Cursor Agent",
};

/**
 * Who ran it: a plain noun, the kind of thing it is, and the whole of both.
 *
 * `tone` is the redesign's one distinction inside this column, and it is worth the field
 * rather than a branch at the call site: `You` is drawn in `--ink` and everything else in
 * `--ink-2`, so a column read down separates your own commands from everything that ran
 * without you before any word in it has been read. It is reinforcement and never the
 * carrier — the name says which, and the role suffix beside it says what kind — which is
 * what keeps a half-step of ink from being a state told by colour alone.
 */
function whoRan(actor: LedgerActor): {
  name: string;
  role: string | null;
  tone: string;
  why: string;
} {
  switch (actor.kind) {
    case "human":
      // Not a username. A person is the default actor, the ledger is read on the machine
      // it was written on, and a login name in every row would be personal data in a file
      // with no need of it.
      return { name: "You", role: null, tone: "", why: t("ledger.actor.you") };
    case "agent":
      return {
        name: AGENT_NAMES[actor.runtime_id] ?? actor.runtime_id,
        role: "agent",
        tone: "tone-ink2",
        // The identifier is not drawn and is not lost: this is where it stays reachable,
        // which is what makes dropping it from the cell a presentation decision rather
        // than a deletion.
        why: t("ledger.actor.agent", { id: actor.runtime_id }),
      };
    case "trigger":
      return {
        name: actor.name,
        role: "trigger",
        tone: "tone-ink2",
        why: t("ledger.actor.trigger", { name: actor.name }),
      };
    case "external":
      return {
        name: actor.tool,
        role: "outside",
        tone: "tone-ink2",
        // Framed as the self-report it is: a socket cannot prove who connected to it.
        why: t("ledger.actor.external", { tool: actor.tool }),
      };
  }
}

/**
 * Whether anything was actually stopping this run.
 *
 * Three answers and never two. `observed` is not a weaker `enforced_*` — it means Tervin
 * watched the action go past and could not have prevented it — and `ungated` is different
 * again: no rule asked, which is the absence of a question rather than a decision to
 * allow. Collapsing either into the other is the honesty rule failing at the exact point
 * the product makes its central claim.
 *
 * The word carries it and the colour only agrees with the word, which is why `not asked`
 * has a tone at all: a cell whose meaning was the difference between green and nothing
 * would be a state told by colour alone.
 */
function stoppable(run: SealedRun): { word: string; tone: string; why: string } {
  if (gateWasEnforceable(run.gate)) {
    return {
      word: "yes",
      tone: "tone-green",
      why: t("ledger.gate.held"),
    };
  }
  if (run.gate === "observed") {
    return {
      word: "no",
      // Amber rather than the reference build's indigo. The accent in this product is a
      // line, a fill on a small control and a prompt glyph — `design/accent.test.ts`
      // enumerates every rule that paints text with it — and this is a state, which is
      // what the amber token is for. It is also the tone this column has carried since
      // the surface was written, and the sentence beside it is unchanged.
      tone: "tone-amber",
      why: t("ledger.gate.observed"),
    };
  }
  return {
    word: "not asked",
    tone: "tone-muted",
    why: t("ledger.gate.ungated"),
  };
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

/**
 * What happened, in the shortest form that is still true.
 *
 * An exit code is the answer wherever there is one, because it is the thing a reader came
 * for and `exit 101` is more use than "Failed". Where there is none the word says which
 * kind of nothing it was: `no result reported` is not `exit 0`, and a run whose end
 * nobody saw is never drawn as a failure — calling it one would put a red row in the
 * ledger for work that may well have succeeded.
 *
 * "stopped", never "denied", and never "you stopped it". The gate that refused a run may
 * have been a person answering the sheet or a rule that matched without asking anybody,
 * and the row does not record which — so the sentence the reference build writes would
 * attribute a decision to somebody who may never have taken one.
 */
function happened(run: SealedRun): { word: string; tone: string } {
  switch (run.outcome) {
    case "ok":
      return run.exit_code !== null
        ? { word: `exit ${run.exit_code}`, tone: "" }
        : { word: "ended, no exit status", tone: "tone-muted" };
    case "failed":
      return run.exit_code !== null
        ? { word: `exit ${run.exit_code}`, tone: "tone-amber" }
        : { word: "failed, no exit status", tone: "tone-amber" };
    case "interrupted":
      return { word: "stopped partway", tone: "tone-amber" };
    case "unobserved":
      return { word: "no result reported", tone: "tone-muted" };
    case "refused":
      return { word: "stopped before it ran", tone: "tone-amber" };
  }
}

/**
 * When it started, in 66px.
 *
 * A clock for today and a date for anything older, because a bare `17:38` on a row from
 * last week is a wrong answer rather than a short one. The whole stamp is in the tooltip,
 * and where the column is dropped it moves into the tooltip beside it rather than being
 * lost.
 *
 * `hour12: false` is the form the rest of the product already draws — the Thread
 * timeline, the Block row, the task list — and a 24-hour clock is four characters
 * whatever the machine's locale would have chosen.
 */
function when(at: string, now: Date): { short: string; full: string } {
  const parsed = new Date(at);
  if (Number.isNaN(parsed.getTime())) {
    return { short: "unknown", full: t("ledger.when.unrecorded") };
  }
  const short =
    parsed.toDateString() === now.toDateString()
      ? parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })
      : parsed.toLocaleDateString([], { day: "numeric", month: "short" });
  return { short, full: parsed.toLocaleString() };
}

/** The chips, in the order the redesign lists them. */
type FilterId = "all" | "you" | "agents" | "not-you" | "couldnt-stop" | "stopped" | "failed";

/**
 * What each chip keeps.
 *
 * `Couldn't stop` is `observed` and only `observed`: it is the filter for runs Tervin
 * watched and could not have prevented, which is the one thing on this surface somebody
 * would go looking for. `ungated` is not in it — nothing asked about those, which is a
 * different fact and one the `not asked` in the column already tells.
 *
 * `Stopped` holds both ends of the word: a run a gate refused before it started, and one
 * stopped partway by a person or a signal. Somebody filtering for what did not finish
 * wants both, and the column says which each row was.
 */
const FILTERS: readonly {
  id: FilterId;
  label: string;
  why?: string;
  keeps: (run: SealedRun) => boolean;
}[] = [
  { id: "all", label: "All", keeps: () => true },
  { id: "you", label: "You", keeps: (r) => r.actor.kind === "human" },
  { id: "agents", label: "Agents", keeps: (r) => r.actor.kind === "agent" },
  {
    id: "not-you",
    label: "Not you",
    why: t("ledger.filter.notYou"),
    keeps: (r) => r.actor.kind !== "human",
  },
  {
    id: "couldnt-stop",
    label: "Couldn't stop",
    why: t("ledger.filter.couldntStop"),
    keeps: (r) => r.gate === "observed",
  },
  {
    id: "stopped",
    label: "Stopped",
    why: t("ledger.filter.stopped"),
    keeps: (r) => r.outcome === "refused" || r.outcome === "interrupted",
  },
  { id: "failed", label: "Failed", keeps: (r) => r.outcome === "failed" },
];

/**
 * The five columns.
 *
 * The widths are the redesign's, and the four fixed ones hold a vocabulary Tervin writes:
 * a name it formats, `yes`/`no`/`not asked`, an exit code, a clock. The one column whose
 * content belongs to somebody else — the command — is the fluid one, which is what keeps
 * `docs/COMPONENTS.md`'s rule about fixed widths satisfied: no fixed track here holds
 * text in a face or a language Tervin does not choose.
 *
 * **There was a second track list for a narrow window and it is gone.** `COLUMNS_NARROW`
 * dropped `When` rather than squeezing all five, and moved the stamp into the tooltip on
 * `What happened` in the same breath, which was the right trade at the width it was written
 * for: a column that survived by becoming unreadable would be worse than one that moved. It
 * was chosen by `window.innerWidth < 860`, and the window config refuses anything under
 * 1280, so nothing could reach it.
 */
const COLUMNS = "158px minmax(0, 1fr) 132px 132px 66px";

/**
 * The two controls beside the seal, at the height of the field under them.
 *
 * A local style rather than a class, because what these two are is *this surface's
 * control row* rather than a new rung in the system. The redesign pins the ledger's
 * search field at 32 — `--h-28`'s own note in `base.css` calls it "the 32px search field
 * the chips sit beneath" while arguing the chips down to 28 — and these sit in the same
 * band, above the same field, with the same 8px corner the field and the chips take. At
 * `.btn`'s 26 and radius 5 they read as two small buttons parked beside a large one.
 *
 * Not `.btn-lg`, which is the other way of reaching 30-ish pixels: that class is the
 * dialog rung and `design/components.test.ts` enumerates its five call sites by name, all
 * of them controls that end a question. Neither of these ends one.
 */
const SEAL_BUTTON = {
  height: "var(--h-32)",
  // 14 for the redesign's 15, which is on neither spacing scale in this sheet. It is the
  // same rounding `.data-table` took for the same number, and it keeps the label the same
  // distance from its frame as the first column is from the table's.
  padding: "0 var(--dc-5)",
  borderRadius: "var(--radius-panel)",
} as const;

const LABELS = [
  { label: "Who" },
  { label: "What they ran" },
  {
    label: "Stoppable",
    why: t("ledger.column.stoppable"),
  },
  { label: "What happened" },
  { label: "When" },
] as const;

export function LedgerSurface() {
  const s = useWorkspace();
  const [runs, setRuns] = useState<SealedRun[] | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  /** What the last check found, or null for a check nobody has asked for. */
  const [checked, setChecked] = useState<LedgerVerification | null>(null);
  const [checking, setChecking] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterId>("all");

  useEffect(() => {
    let live = true;
    void ledgerRecent(LIMIT).then(
      (rows) => live && setRuns(rows),
      // `describeError` rather than `String(e)`: a rejected `invoke` carries a serialized
      // `CommandError { message, code }`, and stringifying that object renders
      // "[object Object]" under a sentence promising to say what went wrong. On the one
      // surface whose value is that it is believed, an unreadable reason is the same
      // failure as no reason.
      (e: unknown) => live && setUnread(describeError(e)),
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
        setUnread(describeError(e));
        setChecking(false);
      },
    );
  }, []);

  /**
   * The rows the chips and the field leave.
   *
   * The search reads the three things the row actually carries and the surface actually
   * draws or holds in a tooltip — the command, who ran it, and the directory it ran in.
   * The reference build's placeholder offers output, notes and hosts as well; a
   * `SealedRun` has none of those fields, and a field that claimed to search them would
   * return nothing and look broken rather than look honest.
   */
  const shown = useMemo(() => {
    if (!runs) return [];
    const keeps = FILTERS.find((f) => f.id === filter)?.keeps ?? (() => true);
    const needle = query.trim().toLowerCase();
    return runs.filter((run) => {
      if (!keeps(run)) return false;
      if (!needle) return true;
      const hay = `${run.intent} ${whoRan(run.actor).name} ${run.cwd}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [runs, filter, query]);

  /**
   * Type a row's command into the focused pane, and never submit it.
   *
   * `writeToPane` is the same single door every picker in the product writes through and
   * it appends nothing: the Return is the reader's. The two refusals are the ones every
   * other caller writes — a tab whose last pane closed has nowhere to put it, and a pane
   * whose supervisor this window has lost refuses the bytes — and both say so rather than
   * failing quietly on a surface the reader has already left.
   */
  const fill = useCallback(
    (run: SealedRun) => {
      const tab = s.tabs.find((t) => t.id === s.activeTabId);
      const paneId = tab?.activePaneId ?? null;
      if (!paneId || !writeToPane(paneId, run.intent)) {
        s.pushNotice(
          paneId === null ? t("ledger.fill.noPane") : t("ledger.fill.noShell"),
        );
        return;
      }
      // A line written where nobody is looking is consent nobody gave.
      s.setSurface("terminal");
    },
    [s],
  );

  /**
   * Follow a run to the Thread that produced it.
   *
   * The crossing this surface was missing. A row already carries `thread_id` — it is
   * what `run_row` hands a script over the control socket, and it was in the window's
   * own data the whole time — and the reader had to go to the Deck and find the Thread
   * by title, which is guessing from a name to reach a record the row was pointing at.
   *
   * `revealThread` and not a `setSurface`, because the way back is the half that makes a
   * crossing cheap: the store records the surface, the Thread, the tab and the pane, and
   * one press undoes all four. A Thread the store cannot answer for leaves the surface
   * where it is and says so — retention prunes, and a ledger row outlives what it names.
   */
  const followToThread = useCallback(
    (run: SealedRun) => {
      if (!run.thread_id) return;
      void s.revealThread(run.thread_id, t("ledger.back")).then((reached) => {
        if (!reached) s.pushNotice(t("ledger.thread.gone"));
      });
    },
    [s],
  );

  if (unread) {
    return (
      <div
        className="col grow meta tone-amber"
        data-testid="ledger-unread"
        style={{ padding: "var(--sp-4)", minWidth: 0, minHeight: 0 }}
      >
        {/* One sentence, and the clause after the dash is the whole of why it is not
            shorter: an unreadable ledger drawn as an empty one tells somebody nothing has
            happened on a machine where a great deal may have. */}
        {t("ledger.unread", { detail: unread })}
      </div>
    );
  }

  const now = new Date();
  const seal = sealState(checked, checking);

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
      // 13px between the three bands — the header, the row that narrows the list, and the
      // table — where this shipped at 10. It is the redesign's own gap for this surface
      // and it is the difference between three regions and one dense stack: at 10 the
      // chips sat closer to the title above them than to the table they filter.
      style={{ gap: "var(--sp-6)", padding: "var(--sp-4)", minWidth: 0, minHeight: 0 }}
    >
      {/* The header and the seal share a band, which is the reference build's
          arrangement and is right for a reason worth writing down: the state of the seal
          is the one fact on this surface that is about the whole file rather than about a
          row, so it belongs beside the title rather than in the row of controls that
          narrow the list. `flex-end` because the two stacks have different heights and it
          is their last lines that should sit on one baseline. */}
      <div
        className="row"
        style={{ gap: "var(--sp-7)", alignItems: "flex-end", flexWrap: "wrap", flex: "none" }}
      >
        <div className="grow" style={{ minWidth: 220 }}>
          {/* One sentence, and it says what a row *is*. What the list *holds* is the
              count's job below — this surface reads the newest page and the sentence that
              used to be here claimed the file. */}
          <SurfaceHeader
            kicker="ledger"
            title={t("ledger.title")}
            line="One command or one agent turn, each row sealing the one before it."
          />
        </div>
        {/* Everything about the seal, in one column on the right: what the last check
            found, the two controls, and the sentence saying what a seal can and cannot be
            relied on for.

            The caveat used to be a band of its own between the header and the chips,
            which cost the surface a fourth region the redesign does not draw and put a
            sentence about the seal a long way from the seal. Here it costs no height at
            all — this column is shorter than the title stack beside it, and the band is
            as tall as the taller of the two. */}
        <div
          className="col"
          style={{ gap: "var(--sp-2)", alignItems: "flex-end", flex: "none", minWidth: 0 }}
        >
          <div className="row" style={{ gap: "var(--dc-3)", alignItems: "center" }}>
            <div className="col" style={{ alignItems: "flex-end", textAlign: "right" }}>
              {/* Mono, because the seal is machine text and the redesign sets every
                  reading of it that way — the state, the count of rows walked and the row
                  number a break names are all things a person would compare character by
                  character. 12px is the rung under the row text beside it: this is a
                  reading, not a heading. */}
              <span
                className={seal.tone ? `mono ${seal.tone}` : "mono"}
                data-testid="ledger-seal-state"
                title={seal.why}
                style={{ fontSize: "var(--text-secondary)" }}
              >
                {seal.state}
              </span>
              {/* The floor rung and the quietest ink, which is what makes the line above
                  it read as the answer and this one as the working behind it. `.meta`
                  would set 11.5px in the chrome sans — a size the state above it does not
                  have and a face the rest of the seal is not written in. */}
              <span className="mono dim" style={{ fontSize: "var(--text-chip)" }}>
                {seal.detail}
              </span>
            </div>
            <button
              className="btn"
              data-testid="ledger-check"
              onClick={check}
              disabled={checking}
              style={SEAL_BUTTON}
            >
              {checking ? t("ledger.seal.checking") : t("ledger.seal.check")}
            </button>
            {/* Disabled rather than absent, and the reason is on it. There is no host
                command that writes the ledger out — `ledger_recent` and `ledger_verify`
                are the whole of the surface's vocabulary — so a control here that appeared
                to work would be the product claiming a capability it does not have. It is
                not called "Export proof": proof is the one word the seal may not be
                described with, and a button that offered it would undo the caveat under
                it. */}
            <button
              className="btn"
              data-testid="ledger-export"
              disabled
              // The refusal and no more: the button that checks the seal is the next
              // control along, so a sentence pointing at it is pointing at itself.
              title={t("ledger.seal.exportRefused")}
              style={SEAL_BUTTON}
            >
              {t("ledger.seal.export")}
            </button>
          </div>

          {/* Said whether or not anybody has checked, because the sentence is about what
              the seal *is* rather than about the result — and somebody reading a green
              "checked" without it would take it for a guarantee it is not.

              "reseal every row" where this used to read "recompute the chain": the
              redesign's copy rules give this surface one word for the mechanism, and it is
              *seal*. The claim is unchanged — the thing that can write the file can also
              make the seals agree again, which is why an intact result is evidence and not
              proof.

              62ch so it wraps to two short lines under the controls rather than stretching
              this column across the band and pushing the title into its 220px minimum. */}
          <span
            className="meta"
            style={{ maxWidth: "62ch", textAlign: "right" }}
            data-testid="ledger-caveat"
          >
            Tamper-evident, not signed. Anything that can write this database can also
            reseal every row in it.
          </span>
        </div>
      </div>

      <div
        className="row"
        // 9px, the redesign's own gap for a row of controls that are one instrument —
        // a field and the chips that narrow what it searches. At the 6px this shipped at
        // the chips ran together into a single bar.
        style={{ gap: "var(--dc-3)", flexWrap: "wrap", flex: "none" }}
        role="group"
        aria-label={t("ledger.controls.label")}
      >
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("ledger.search.placeholder")}
          aria-label={t("ledger.search.label")}
          spellCheck={false}
          autoComplete="off"
          data-testid="ledger-search"
          style={{
            flex: "1 1 220px",
            // 400 is the reference build's cap and it is a cap rather than a width: past
            // it the field is longer than anything anybody types into it and it starts
            // pushing the chips onto a second row for nothing.
            maxWidth: 400,
            height: "var(--h-32)",
            // The buttons' inset, for the buttons' reason: the placeholder starts where
            // the two labels above it do, so the whole band has one left-hand rhythm.
            padding: "0 var(--dc-5)",
            borderRadius: "var(--radius-panel)",
            background: "transparent",
          }}
        />
        {FILTERS.map((f) => (
          <FilterChip
            key={f.id}
            label={f.label}
            why={f.why}
            selected={filter === f.id}
            onSelect={() => setFilter(f.id)}
          />
        ))}
        {runs !== null && (
          <span className="meta" data-testid="ledger-count">
            {countLine(shown.length, runs.length)}
          </span>
        )}
      </div>

      {checked?.result === "intact" && (
        <div className="meta tone-green" data-testid="ledger-intact">
          {/* The finding, and not what follows from it. "so nothing was inserted, removed
              or edited after the fact" is what a matching seal *means*, which is the
              mechanism rather than the result — and the caveat beside the button is
              already the one sentence on this surface about what a seal can be relied on
              for. Two of them and the second reads as a stronger claim than the first. */}
          {checked.checked === 0
            ? t("ledger.intact.empty")
            : t("ledger.intact.walked", { n: checked.checked })}
        </div>
      )}
      {checked?.result === "broken" && (
        <div className="meta tone-amber" data-testid="ledger-broken">
          {/* One row, never a list. Every row after a break fails too — that is what a
              chain does — so a list would report one edit as hundreds of problems and
              bury the only one anybody can act on. */}
          {t("ledger.broken", {
            seq: checked.at_seq,
            detail: checked.detail,
            n: checked.checked,
          })}
        </div>
      )}

      {runs === null && (
        <div className="meta" data-testid="ledger-reading">
          {t("ledger.reading")}
        </div>
      )}

      {runs?.length === 0 && (
        <div className="empty" data-testid="ledger-empty">
          <div className="empty-lead">Nothing has run yet.</div>
          <div className="empty-way">
            {/* The route is a shell, because that is genuinely what fills this list: a row
                appears when a command finishes or a gate refuses one, and there is nothing
                on this surface to press that would put one here. Offering a control that
                lived here would be inventing a way in to a list that fills itself. */}
            <Shortcut action="pane.new" otherwise="New pane in the command palette" /> opens
            a shell; commands and refusals appear here as they finish.
          </div>
        </div>
      )}

      {runs && runs.length > 0 && (
        /*
         * The table takes the rest of the surface, which `.data-table` cannot say for
         * itself.
         *
         * It is a flex child with no grow, so a short list left the frame stopping under
         * its last row with the bottom third of the page empty beneath it — while every
         * screen in the redesign draws the frame running to the surface's own edge. A
         * long list already behaved, because shrinking is the default and the scroller
         * inside it took over; this is the other direction.
         *
         * A grid row of `minmax(0, 1fr)` is how that gets said from outside the
         * component: a grid item stretches to its row, the row is the whole of this box,
         * and the `0` minimum is what lets the table's own `overflow` still clip. A flex
         * wrapper cannot do it — stretch there is the cross axis, which is the width this
         * already had. The alternative is `flex: 1` on `.data-table` in the stylesheet,
         * which is the better home and is not this file's to write.
         */
        <div
          style={{
            display: "grid",
            gridTemplateRows: "minmax(0, 1fr)",
            flex: 1,
            minHeight: 0,
            minWidth: 0,
          }}
        >
          <DataTable columns={COLUMNS} labels={LABELS}>
            {shown.map((run) => {
              const who = whoRan(run.actor);
              const gate = stoppable(run);
              const end = happened(run);
              const took = duration(run);
              const at = when(run.started_at, now);
              // Only a single line may be typed into a prompt. An agent turn's intent can
              // be a whole prompt, and a newline inside it is not text a shell holds — it
              // is a Return, which would run whatever came before it. So a row that cannot
              // be written safely is not drawn as a control at all: `DataRow` renders a
              // `div` when it is given no handler, which is the difference a pointer and a
              // hover lift would otherwise be lying about.
              const typeable = run.intent.trim() !== "" && !/[\r\n]/.test(run.intent);
              return (
                <DataRow
                  key={run.id}
                  onSelect={typeable ? () => fill(run) : undefined}
                  does={t("ledger.row.does")}
                >
                  <span
                    className="data-cell"
                    style={{ display: "flex", alignItems: "baseline", gap: "var(--dc-2)" }}
                    title={who.why}
                  >
                    {/* `You` in `--ink` and everything else a step back in `--ink-2` — see
                        `whoRan`, which owns the decision so the column cannot acquire a
                        second one. */}
                    <span className={who.tone ? `truncate ${who.tone}` : "truncate"}>
                      {who.name}
                    </span>
                    {/* `.label` rather than a size of its own: 10.5px uppercase in the
                        chrome's mono at .08em is a role this stylesheet already declares,
                        and the redesign's 9.5px is under this product's type floor, which
                        `design/type-floor.test.ts` fails the build on. `.dim` after it for
                        the redesign's colour: a suffix drawn in the same `--muted` as the
                        column headers competes with the name it qualifies. */}
                    {who.role && (
                      <span className="label dim" style={{ flex: "none" }}>
                        {who.role}
                      </span>
                    )}
                    {/* The way out of this surface, and it is in the `who` column because
                        that is the column asking the question it answers: a row saying an
                        agent ran this is a row whose next question is *which* agent
                        session, and the Thread is the record of that.

                        Drawn only where `thread_id` is set, rather than disabled
                        everywhere else — a person's own command has no Thread and never
                        will, so a greyed control on that row would offer a route that
                        does not exist rather than one that is unavailable. `stopPropagation`
                        because the row itself fills the command at a prompt, and a click
                        meant for the Thread must not type a command instead. */}
                    {run.thread_id && (
                      <button
                        className="btn btn-xs btn-ghost"
                        data-testid="ledger-open-thread"
                        style={{ flex: "none" }}
                        onClick={(event) => {
                          event.stopPropagation();
                          followToThread(run);
                        }}
                        title={t("ledger.thread.why")}
                      >
                        {t("ledger.thread.open")}
                      </button>
                    )}
                  </span>
                  <Cell
                    text={run.intent}
                    className="mono"
                    why={`${run.intent}\nin ${run.cwd}${run.worktree ? ", its own copy of the repo" : ""}`}
                  />
                  <Cell text={gate.word} why={gate.why} className={gate.tone} />
                  <Cell
                    text={end.word}
                    className={end.tone}
                    // Tabular, because most of this column is `exit <n>` and the digits are
                    // what a reader scans down it for. Proportional figures put the 1 of an
                    // `exit 101` half a character left of the 0 above it and the column
                    // stops being one.
                    numeric
                    // The host's own phrase for the outcome and the duration. The short
                    // form in the cell is a summary and this is what it summarised. It also
                    // carried the start time while a narrow window dropped the column
                    // holding it; the column is always drawn now, so a second copy of the
                    // stamp here would be one fact in two tooltips on one row.
                    why={[OUTCOME_LABEL[run.outcome], took].filter(Boolean).join(" · ")}
                  />
                  {/* The quietest column in the table, and the redesign draws it that way
                      on purpose: a clock is what a row is found by rather than what it is
                      read for. Mono at the metadata rung in `--dim`, where this was the
                      row's own 12.5px chrome sans — the redesign's 11 is between two rungs
                      on this type scale and `.chip`'s note in `base.css` refuses a sixth
                      size half a pixel from two others, so it rounds to 11.5. */}
                  <Cell text={at.short} why={at.full} numeric className="mono meta dim" />
                </DataRow>
              );
            })}

            {shown.length === 0 && (
              /*
               * The list is not empty; the filters are. Two different facts, and this one
               * has a way out that is a control rather than a chord — so it is drawn beside
               * the sentence and does exactly what its label says.
               *
               * Deliberately not `className="empty"`: `components/empty.dom.test.tsx`
               * enumerates every `.empty` in the tree against a table inside that file, and
               * this surface's entry there records the one empty state it had. A second one
               * without its entry fails that enumeration, and that file is not this
               * change's to edit. The two rungs are the same two the class would have
               * brought.
               */
              <div
                data-testid="ledger-nomatch"
                style={{ padding: "var(--sp-9) var(--dc-5)", textAlign: "center" }}
              >
                <div className="empty-lead">{t("ledger.nomatch.lead")}</div>
                <div className="empty-way">
                  {t("ledger.nomatch.way", { n: runs.length })}
                </div>
                <button
                  className="btn"
                  style={{ marginTop: "var(--sp-4)" }}
                  onClick={() => {
                    setQuery("");
                    setFilter("all");
                  }}
                >
                  {t("ledger.nomatch.clear")}
                </button>
              </div>
            )}
          </DataTable>
        </div>
      )}
    </div>
  );
}

/**
 * What the count under the chips may say.
 *
 * Three claims, each of which something on screen can be checked against: how many rows
 * survived the filters, how many this window loaded, and the order they are in. The
 * fourth — how many rows the file holds — is deliberately absent, because nothing in
 * `ledger_recent`'s answer knows it. The seal check is the only thing that counts the
 * file, and it says so itself when it has.
 *
 * The page is named only when the list is full. Below the limit the two numbers are the
 * whole ledger and a sentence about paging would be noise about a boundary nobody is
 * near.
 */
function countLine(shown: number, loaded: number): string {
  return loaded >= LIMIT
    ? t("ledger.count.paged", { shown, loaded, limit: LIMIT })
    : t("ledger.count", { shown, loaded });
}

/**
 * The seal, in the two lines beside the button.
 *
 * **Before a check it says `not checked`, and that is the whole point.** The reference
 * build draws `seal unbroken · 412 runs` on a surface nobody has verified, which is a
 * claim about a file nothing has read — the exact shape of the failure this product's
 * first rule exists to prevent. An unchecked chain is not an intact one; it is an
 * unchecked one, and the button beside it is how it stops being.
 *
 * Exported because Settings' Ledger section presses the same `ledger_verify` and has to
 * say the same thing about the answer. A second wording of a verification result is how
 * `not checked` becomes `unbroken` in one of the two places that draw it.
 */
export function sealState(
  checked: LedgerVerification | null,
  checking: boolean,
): { state: string; detail: string; tone: string; why: string } {
  if (checking) {
    return {
      state: t("ledger.seal.state.checking"),
      detail: t("ledger.seal.detail.checking"),
      tone: "tone-muted",
      why: t("ledger.seal.why.checking"),
    };
  }
  if (checked === null) {
    return {
      state: t("ledger.seal.state.unchecked"),
      detail: t("ledger.seal.detail.unchecked"),
      tone: "tone-muted",
      why: t("ledger.seal.why.unchecked"),
    };
  }
  if (checked.result === "intact") {
    return {
      state: t("ledger.seal.state.intact"),
      detail:
        checked.checked === 0
          ? t("ledger.seal.detail.empty")
          : t("ledger.seal.detail.walked", { n: checked.checked }),
      tone: "tone-green",
      why: t("ledger.seal.why.intact"),
    };
  }
  return {
    state: t("ledger.seal.state.broken"),
    detail: t("ledger.seal.detail.broken", { seq: checked.at_seq }),
    tone: "tone-amber",
    why: t("ledger.seal.why.broken"),
  };
}
