/**
 * **Needs your answer**: every decision waiting on you, in one accent-edged container.
 *
 * The approval sheet answers **one** request — `pendingApprovals[0]` — and until this
 * existed that was the whole of the queue: a second request was a thing you found out
 * about by answering the first. The Deck beside this lists *agents* and groups them by
 * state, which is a different question with a different answer, and the two counts come
 * apart in both directions: a Thread holding three requests is one agent and three
 * decisions, and a request with no Thread at all — a command you typed that a rule held,
 * a trigger's command — belongs to neither.
 *
 * ## What a row has to say, and why each of the four is here
 *
 * **Who asked**, as a plain noun. `You`, `Claude Code`, `trigger “build failed”` — never
 * the `claude-code` an audit row is keyed on. A person answering a question at speed is
 * being asked to recognise somebody, not to resolve an identifier.
 *
 * **How long it has been held.** A request Claude Code's hook asked about four minutes ago
 * is a different decision from one asked four seconds ago, and the difference is not
 * visible anywhere else on the row.
 *
 * **Whether Tervin could have stopped it at all.** `interceptable` false means the answer
 * is a record rather than a gate, and the row says *cannot be stopped* in the accent
 * rather than *can be stopped* in the green. The sheet has said this for a long time; a
 * queue that dropped it would be the honesty rule surviving in one surface and not the
 * other.
 *
 * **Where it is pointed.** The risk level is the same wherever `rm -rf` is aimed. A queue
 * that showed only the level would rank a command inside the copy of the repo an agent was
 * handed alongside the same command two directories up, and those are not the same
 * decision. Where the host named no paths at all the row says *that*, and never a count it
 * would have to invent.
 *
 * And one thing a row says only when it is true: **whether an answer still reaches it.**
 * Claude Code's hook gives about three and a half seconds; an ACP agent waits for as long
 * as you take. A queue is read at human speed, so a hook row is usually already past — and
 * offering Allow once on it as though it would let the action through is the exact untruth
 * `ArbiterDecision::Unanswered` was added to end, arriving one layer up. The row says so
 * and **keeps its buttons**: the decision is still recorded, still creates any grant asked
 * for, and still meets the agent's retry.
 *
 * ## Ordered by what they reach, and never by risk
 *
 * The band says so out loud, because a queue whose order a reader cannot predict is one
 * that moves a row out from under a pointer that was about to press *Don't run it*. The
 * key is the widest place any named path reaches, and the sort is stable — so a request
 * that arrives with the same reach as one already on screen goes under it rather than
 * over it, and the only row that ever jumps the queue is one that reaches further than
 * what is already there.
 *
 * Risk is shown on the row and is never the key. Two `critical` requests are the same
 * level whether one of them is aimed at `./build` and the other at `/`, which is the whole
 * argument for ranking on reach instead.
 *
 * ## One decision path
 *
 * Every button here calls `resolveApproval`, the same store action the sheet, the banner
 * and the menu bar extra reach. Three closures would mean three audit entries for one
 * decision, differing by however far each copy drifted — and the audit record is the thing
 * somebody goes back to when they want to know what they agreed to.
 */

import { leavesTheWorktree, REACH_LABEL, riskTone, type ApprovalRequest } from "../lib/api";
import { answerStillReaches, pendingDecisions, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { Shortcut } from "./Shortcut";

/**
 * The reaches the host can name, least alarming first.
 *
 * The host orders `Reach` this way and serialises it as a word, so the order cannot be
 * read off the string — and `every_reach_the_host_can_send_has_a_phrase_on_this_side`
 * keeps this list and `REACH_LABEL` from drifting apart. Written once here and read by
 * both the row's phrase and the queue's sort key, because two copies of an order are two
 * claims about which of two commands is worse.
 */
const REACH_ORDER = [
  "inside_worktree",
  "inside_project",
  "inside_home",
  "elsewhere",
  "system_root",
] as const;

/** The worst place this request names, when it names anywhere. */
function widestReach(request: ApprovalRequest): string | null {
  const named = request.blast?.named ?? [];
  if (named.length === 0) return null;
  let worst = named[0]!.reach;
  for (const path of named) {
    if (REACH_ORDER.indexOf(path.reach) > REACH_ORDER.indexOf(worst)) worst = path.reach;
  }
  return REACH_LABEL[worst];
}

/**
 * The queue's sort key: how far the widest named path goes.
 *
 * A request whose reach the host could not determine sorts **above** every request whose
 * reach it could, and that is the honest direction rather than the tidy one. `blast_radius`
 * reads a command line for paths; a tool call's JSON rendering is not one, and neither is a
 * command whose arguments name nothing on disk. Putting those at the bottom would place
 * them exactly where the narrowest requests go — which is a claim that they are narrow, and
 * nothing looked. At the top they are read, and the row underneath says in words that
 * nothing is known about where they point.
 */
function reachRank(request: ApprovalRequest): number {
  const named = request.blast?.named ?? [];
  if (named.length === 0) return REACH_ORDER.length;
  let worst = 0;
  for (const path of named) worst = Math.max(worst, REACH_ORDER.indexOf(path.reach));
  return worst;
}

/**
 * How long this request has been held, at the resolution a queue is read at.
 *
 * Coarser than the Deck's clock on purpose, and this is the one duration in the product
 * that drops its seconds: `14m 07s` beside a decision somebody is about to take reads as a
 * measurement of the request, when what the reader is doing is deciding whether the agent
 * has given up. Seconds survive under a minute, where they are the whole of the answer.
 *
 * Null rather than `0s` when the stamp does not parse. A held time is the row's evidence
 * that a person is late, and `NaNm` is worse than saying nothing.
 */
function heldFor(request: ApprovalRequest, now: number): string | null {
  const at = Date.parse(request.created_at);
  if (!Number.isFinite(at)) return null;
  // Clamped at zero: the stamp is the host's and the clock is the browser's, and the two
  // can disagree by a few milliseconds at the instant a request arrives.
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/**
 * Who asked, as a noun rather than as an identifier.
 *
 * `ActionContext` in `policy.rs` writes four kinds of actor: the literal `user`, a
 * runtime id, and two already-rendered phrases — `trigger “build failed”` and
 * `external tool “tervin ctl”` — which arrive as prose and are passed straight through.
 * The two that are not prose are the two this has to answer for.
 *
 * A profile the user named wins, because that is the name they gave this agent and the
 * name every other surface draws it under. Failing that the runtime id is *rendered*
 * rather than replaced: `claude-code` becomes `Claude Code`, which is a presentation of
 * the id and not a second name for it. An id nobody recognises therefore still arrives
 * legibly rather than as a blank, which is the case a lookup table would have got wrong.
 */
function whoAsked(actor: string, profiles: { name: string; runtime_id: string }[]): string {
  if (actor === "user") return "You";
  // The two prose actors are rendered by the host inside a fixed frame precisely so this
  // side cannot re-attribute them. They contain a space; a runtime id never does.
  if (actor.includes(" ")) return actor;
  const profile = profiles.find((p) => p.runtime_id === actor);
  if (profile) return profile.name;
  return actor
    .split(/[-_]/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function ApprovalInbox() {
  const s = useWorkspace();
  const now = Date.now();
  // Sorted on a copy: `pendingDecisions` hands back the store's own array, and sorting it
  // in place would reorder the list `approvalSheetOpen` reads `[0]` out of — which is the
  // request the sheet answers. The queue's order is a way of drawing this list, never a
  // change to which request is next.
  const waiting = [...pendingDecisions(s)].sort((a, b) => reachRank(b) - reachRank(a));
  const profiles = s.agents?.profiles ?? [];
  // The one request the sheet can be re-opened on. `approvalSheetOpen` derives its
  // visibility from `pendingApprovals[0]` and from nothing else, so Detail is a route for
  // that request and a dead end for every other one — and a dead end is drawn as a dead
  // end here rather than as a button that closes nothing.
  const inTheSheet = s.pendingApprovals[0]?.id ?? null;

  return (
    // Drawn whether or not anything is waiting, which is a change: this used to render
    // nothing at all on the argument that a section which is usually empty is one people
    // stop looking at. On the surface a reader opens *to answer things* the opposite
    // holds — an accent-edged box that is sometimes absent makes the surface change shape
    // under them, and "nothing is waiting on you" is the answer they came for. Everywhere
    // else in the product the count is still absent rather than zeroed: the dock badge and
    // the header's waiting pill both draw nothing at zero.
    <section
      className="col"
      aria-label={t("inbox.label")}
      data-testid="approval-inbox"
      style={{
        flex: "none",
        // No margin of its own any more. This used to sit inside the Agents surface's
        // supporting column, which had no gap between its children, so the box had to
        // hold itself off the walls. The surface is one column now and sets the rhythm
        // between its zones, and a margin here would be added to that gap rather than
        // replacing it.
        // The accent edge, at the alpha `.notice-strip` already carries. A mix rather than
        // a token because there is no accent-line token to reach for, and a second hex
        // would have to be kept in step with the accent by hand under every chrome.
        border: "1px solid color-mix(in srgb, var(--tervin-accent) 30%, transparent)",
        // `--radius-panel` at 8, where the reference build draws 12. The argument is the
        // one `.data-table` settled in `base.css`: the larger corner is what *floats over*
        // the app and 8 is what is part of it, and this zone is part of the Agents
        // surface rather than a card laid on top of it. The accent edge is what separates
        // it from the list below, not the corner.
        borderRadius: "var(--radius-panel)",
        overflow: "hidden",
      }}
    >
      <div
        className="row"
        style={{
          gap: "var(--sp-4)",
          padding: "var(--dc-4) var(--sp-7)",
          borderBottom: "1px solid var(--tervin-hairline)",
          // The one tinted panel in the product. It is the wash the accent edge above is
          // an outline of, at the alpha the reference build pins.
          background: "color-mix(in srgb, var(--tervin-accent) 9%, transparent)",
        }}
      >
        <span className="label tone-teal">{t("inbox.kicker")}</span>
        {/* The count, and it is deliberately here rather than only in the surface title
            above. The title counts *agents* — the number the dock badge and the header
            pill carry — and this counts *decisions*, which is the whole reason this
            component exists: one Thread holding three requests is one agent and three
            questions. A heading, so a rotor lands on it; the reference band draws only
            the kicker and the note, and this is the one thing added to it. */}
        {waiting.length > 0 && (
          <h2 className="meta" style={{ margin: 0 }} data-testid="approval-inbox-count">
            {t("inbox.count", { n: waiting.length })}
          </h2>
        )}
        <span className="grow" />
        {/* Said out loud because the order is not the one a queue usually has. A reader
            who cannot predict where the next row lands stops trusting the list. Drawn
            only over rows: an ordering rule above an empty queue orders nothing. */}
        {waiting.length > 0 && <span className="meta truncate">{t("inbox.order")}</span>}
      </div>

      {waiting.length === 0 ? (
        <div className="empty">
          <div className="empty-lead">Nothing is waiting on you.</div>
          <div className="empty-way">
            Your answers are in the Ledger:{" "}
            <Shortcut action="surface.ledger" otherwise="the Ledger in the dock" />.
          </div>
        </div>
      ) : (
        waiting.map((request) => {
          const reaches = answerStillReaches(request, now);
          const reach = widestReach(request);
          const leaves = leavesTheWorktree(request.blast);
          const held = heldFor(request, now);
          const stoppable = request.interceptable;
          return (
            <div
              key={request.id}
              className="row"
              data-testid="approval-inbox-row"
              style={{
                gap: "var(--dc-5)",
                padding: "var(--sp-5) var(--sp-7)",
                borderBottom: "1px solid var(--tervin-hairline)",
                alignItems: "center",
                // Wraps rather than squeezes: the three buttons are the half of the row
                // that must not shrink, and the left column carries a command line whose
                // length is nobody's to bound.
                flexWrap: "wrap",
              }}
            >
              <div className="col" style={{ flex: 1, minWidth: 230, gap: "var(--sp-0)" }}>
                <div
                  className="row"
                  style={{ gap: "var(--sp-4)", alignItems: "baseline", flexWrap: "wrap" }}
                >
                  <span className="truncate">
                    {whoAsked(request.actor, profiles)}
                  </span>
                  {held && <span className="meta dim">{t("inbox.held", { age: held })}</span>}
                  {/* The gate word, and the one place on this row where the colour is
                      load-bearing rather than decorative: green is a gate that holds and
                      the accent is a question you can answer but not enforce. The word
                      carries the state on its own, which is what makes the colour
                      reinforcement, and the sentence saying what Tervin will actually do
                      is the `title` — and, when it cannot stop the action, a whole line of
                      its own below. */}
                  <span
                    className={`label ${stoppable ? "tone-green" : "tone-teal"}`}
                    data-testid="approval-inbox-gate"
                    title={
                      stoppable ? t("inbox.gate.stoppable.why") : t("inbox.gate.unstoppable.why")
                    }
                  >
                    {stoppable ? t("gate.stoppable") : t("gate.unstoppable")}
                  </span>
                  {/* `riskTone`, not the level itself: `tone-high` and `tone-critical`
                      are in no stylesheet, so this drew every row in the default muted
                      and a critical request looked like a low one. The word was always
                      right — what was missing is the reinforcement a queue read at speed
                      under a clock depends on.

                      Kept, where the reference row carries only who / held / gate. The
                      level is the classifier's own answer and it is the only thing on the
                      row that is about the *command* rather than about the gate around
                      it; dropping it would leave the queue unable to tell a `low` apart
                      from a `critical` without opening the sheet. */}
                  <span className={`chip tone-${riskTone(request.risk.level)}`}>
                    {request.risk.level}
                  </span>
                </div>

                {/* The line that would run, as it would run. Ellipsised because a command
                    line has no length Tervin gets to assume, with the whole of it in the
                    `title` and selectable so it can be read somewhere else. */}
                <div
                  className="mono selectable truncate"
                  data-testid="approval-inbox-action"
                  title={request.action}
                  style={{ fontSize: "var(--text-body)" }}
                >
                  {request.action}
                </div>

                {/* What it reaches, in the host's own phrase — never a file count, which
                    nothing here measures. `named.length` is how many paths the classifier
                    found on the command line, which is not how many files they contain,
                    and the two are told apart in the wording. */}
                <div
                  className="meta truncate"
                  title={
                    reach
                      ? (request.blast?.named ?? []).map((p) => p.text).join("\n")
                      : t("inbox.reach.none.why")
                  }
                >
                  {reach ? (
                    <>
                      {t("inbox.reach.named", { n: (request.blast?.named ?? []).length })}{" "}
                      {/* The testid is on the phrase rather than on the line, because
                          "the reach is marked" is a claim about this span: the row
                          already carries a second thing drawn in a state colour — the
                          risk chip above — and an unscoped query would be answered by
                          whichever came first.

                          Marked, not merely printed: a reader scanning a queue sees the
                          tone before they read the phrase. Amber and not one of the two
                          hues the redesign rations, because leaving the copy of the repo
                          an agent was handed is neither "this needs you" nor "gated" — it
                          is the product's existing risk vocabulary and the contrast tests
                          are behind it. */}
                      <span
                        data-testid="approval-inbox-reach"
                        className={leaves ? "tone-amber" : undefined}
                      >
                        {reach}
                      </span>
                    </>
                  ) : (
                    <span data-testid="approval-inbox-reach-unknown">
                      {t("inbox.reach.none")}
                    </span>
                  )}
                </div>

                {/* Both of these are the honesty rule on screen rather than prose about
                    it, so both keep every fact they carried and lost only the second
                    full stop: what Tervin could not do, and what answering still does.
                    A row that said the first without the second would read as "so do not
                    bother", and the answer is still recorded and still binding. */}
                {!stoppable && (
                  <div className="meta tone-amber" data-testid="approval-inbox-observed">
                    {t("inbox.observed")}
                  </div>
                )}

                {!reaches && (
                  <div className="meta tone-amber" data-testid="approval-inbox-too-late">
                    {t("inbox.tooLate")}
                  </div>
                )}
              </div>

              <div className="row" style={{ flex: "none", gap: "var(--dc-2)" }}>
                {/* The whole fact list, in the sheet. Offered only for the request the
                    sheet can actually show: `approvalSheetOpen` reads `pendingApprovals[0]`
                    and nothing else, so on any other row this would close nothing and open
                    nothing. Disabled with the reason rather than hidden — a control that
                    disappears teaches the reader that the route does not exist. */}
                <button
                  className="btn btn-ghost"
                  data-testid="approval-inbox-detail"
                  disabled={request.id !== inTheSheet}
                  // The disabled arm keeps the reason and keeps a way out — that is rule
                  // one, and a disabled control saying only "no" is what it forbids. What
                  // went is the second route ("decide the earlier one and this row becomes
                  // the sheet's"), which is what happens anyway and is not an instruction
                  // anyone needed.
                  //
                  // The enabled arm opened "Open the full sheet:" and now starts at the
                  // list. The button beside it says Detail, so the preamble was the label
                  // read back to the reader; what it is worth saying is what the sheet
                  // holds that the row does not. The disabled arm lost "and that is not
                  // this one" for the same reason — the sentence has already said which
                  // request the sheet answers, and it is not this one or the button would
                  // not be dead.
                  title={
                    request.id === inTheSheet ? t("inbox.detail.why") : t("inbox.detail.elsewhere")
                  }
                  onClick={() => s.deferApproval(null)}
                >
                  {t("inbox.detail")}
                </button>
                {/* "Acknowledge" where a decision could not have stopped anything, which
                    is the word the sheet and the menu bar extra both use — chosen off the
                    same field rather than as a second opinion about when a gate is real.
                    Its twin has to move with it: "Don't run it" over an action Tervin
                    already watched go past is a promise about the future of something
                    that is in the past. */}
                <button
                  className="btn"
                  data-testid="approval-inbox-approve"
                  onClick={() =>
                    void s.resolveApproval(request.id, {
                      outcome: "approve",
                      scope: { scope: "once" },
                    })
                  }
                >
                  {stoppable ? t("approval.allowOnce") : t("approval.acknowledge")}
                </button>
                <button
                  className="btn btn-primary"
                  data-testid="approval-inbox-deny"
                  onClick={() =>
                    void s.resolveApproval(request.id, {
                      outcome: "deny",
                      reason: "Denied by the user.",
                    })
                  }
                >
                  {stoppable ? t("approval.dontRun") : t("approval.recordRefusal")}
                </button>
              </div>
            </div>
          );
        })
      )}
    </section>
  );
}
