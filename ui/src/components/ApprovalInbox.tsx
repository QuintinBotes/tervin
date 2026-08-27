/**
 * Every decision waiting on you, in one place, in the order they were asked.
 *
 * The approval sheet answers **one** request — `pendingApprovals[0]` — and until this
 * existed that was the whole of the queue: a second request was a thing you found out
 * about by answering the first. The Deck beside this lists *agents* and groups them by
 * state, which is a different question with a different answer, and the two counts come
 * apart in both directions: a Thread holding three requests is one agent and three
 * decisions, and a request with no Thread at all — a command you typed that a rule held,
 * a trigger's command — belongs to neither.
 *
 * ## What a row has to say, and why each of the three is here
 *
 * **Where it is pointed.** The risk level is the same wherever `rm -rf` is aimed. A queue
 * that showed only the level would rank a command inside the worktree an agent was handed
 * alongside the same command two directories up, and those are not the same decision.
 *
 * **Whether an answer still reaches it.** Claude Code's hook gives about three and a half
 * seconds; an ACP agent waits for as long as you take. A queue is read at human speed, so
 * a hook row is usually already past — and offering Approve on it as though it would stop
 * the action is the exact untruth `ArbiterDecision::Unanswered` was added to end, arriving
 * one layer up. The row says so and **keeps its buttons**: the decision is still recorded,
 * still creates any grant asked for, and still meets the agent's retry.
 *
 * **Whether Tervin could have stopped it at all.** `interceptable` false means the answer
 * is an acknowledgement. The sheet has said this for a long time; a queue that dropped it
 * would be the honesty rule surviving in one surface and not the other.
 *
 * ## Oldest first, and never re-sorted by risk
 *
 * A queue that reordered itself as requests arrived would move the row out from under a
 * pointer that was about to press Approve. Risk is shown on the row and never used to
 * rank it — the order is the order they were asked, which is the one a person can hold in
 * their head while working down a list.
 *
 * ## One decision path
 *
 * Every button here calls `resolveApproval`, the same store action the sheet, the banner
 * and the menu bar extra reach. Three closures would mean three audit entries for one
 * decision, differing by however far each copy drifted — and the audit record is the thing
 * somebody goes back to when they want to know what they agreed to.
 */

import { leavesTheWorktree, REACH_LABEL, type ApprovalRequest } from "../lib/api";
import { answerStillReaches, pendingDecisions, useWorkspace } from "../lib/store";

/** The worst place this request names, when it names anywhere. */
function widestReach(request: ApprovalRequest): string | null {
  const named = request.blast?.named ?? [];
  if (named.length === 0) return null;
  // The host orders `Reach` least alarming to most and serialises it as a word, so the
  // order cannot be read off the string. A fixed list here is the same order, written
  // once — and `every_reach_the_host_can_send_has_a_phrase_on_this_side` keeps the two
  // vocabularies from drifting apart.
  const order = ["inside_worktree", "inside_project", "inside_home", "elsewhere", "system_root"];
  let worst = named[0]!.reach;
  for (const path of named) {
    if (order.indexOf(path.reach) > order.indexOf(worst)) worst = path.reach;
  }
  return REACH_LABEL[worst];
}

export function ApprovalInbox() {
  const s = useWorkspace();
  const waiting = pendingDecisions(s);
  const now = Date.now();

  // Nothing at all rather than an empty heading. A section that is usually empty is a
  // section people stop looking at, and this one has to be read the one time it is not.
  if (waiting.length === 0) return null;

  return (
    <section
      className="col"
      style={{ gap: "var(--sp-2)" }}
      aria-label="Decisions waiting on you"
      data-testid="approval-inbox"
    >
      <h2 className="meta" style={{ margin: 0 }} data-testid="approval-inbox-count">
        {waiting.length === 1
          ? "1 decision waiting on you"
          : `${waiting.length} decisions waiting on you`}
      </h2>

      <div className="field-list">
        {waiting.map((request) => {
          const reaches = answerStillReaches(request, now);
          const reach = widestReach(request);
          const leaves = leavesTheWorktree(request.blast);
          return (
            <div
              key={request.id}
              className="col"
              style={{ gap: "var(--sp-0)" }}
              data-testid="approval-inbox-row"
            >
              <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
                <span className="mono selectable" style={{ flex: 1, minWidth: 0 }}>
                  {request.action}
                </span>
                <span className={`chip tone-${request.risk.level}`}>{request.risk.level}</span>
              </div>

              <div className="meta">
                {request.actor}
                {/* Where it is pointed, when the host had anything to say. Absent for a
                    tool call rather than blank: `blast_radius` reads a command line, and a
                    JSON rendering of a tool call is not one. */}
                {reach && (
                  <>
                    {" · "}
                    <span className={leaves ? "tone-amber" : undefined}>{reach}</span>
                  </>
                )}
              </div>

              {!request.interceptable && (
                <div className="meta tone-amber" data-testid="approval-inbox-observed">
                  Tervin could not have stopped this. Answering records what you decided.
                </div>
              )}

              {!reaches && (
                <div className="meta tone-amber" data-testid="approval-inbox-too-late">
                  The agent has stopped waiting for this one. Answering still records your
                  decision and creates any grant you choose.
                </div>
              )}

              <div className="row" style={{ gap: "var(--sp-2)", marginTop: "var(--sp-0)" }}>
                {/* "Acknowledge" where a decision could not have stopped anything, which
                    is the word the sheet and the menu bar extra both use — chosen off the
                    same field rather than as a second opinion about when a gate is real. */}
                <button
                  className="btn btn-xs"
                  data-testid="approval-inbox-approve"
                  onClick={() =>
                    void s.resolveApproval(request.id, {
                      outcome: "approve",
                      scope: { scope: "once" },
                    })
                  }
                >
                  {request.interceptable ? "Approve once" : "Acknowledge"}
                </button>
                <button
                  className="btn btn-xs"
                  data-testid="approval-inbox-deny"
                  onClick={() =>
                    void s.resolveApproval(request.id, {
                      outcome: "deny",
                      reason: "Denied by the user.",
                    })
                  }
                >
                  Deny
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
