/**
 * The approval sheet.
 *
 * Shows everything an approval must show: the exact action, where it will run,
 * why it is being asked about, its risk level and categories, its predicted side
 * effects, and — critically — whether a decision here can actually stop it.
 *
 * When `interceptable` is false the sheet says so in plain language and labels
 * the button "Acknowledge" rather than "Approve". Presenting an un-enforceable
 * observation as a gate would teach users to trust something that is not there,
 * which is worse than showing no gate at all.
 */

import { useEffect, useRef, useState } from "react";
// Named rather than a namespace, for the reason the store import beside it is: the
// two helpers and the label table are values this file renders, and a `* as api`
// here would be the only one in the components directory.
import { leavesTheWorktree, REACH_LABEL, wideningSentence } from "../lib/api";
import { answerStillReaches, canAnswerInInspector, useWorkspace } from "../lib/store";

/**
 * What the host answers with when a decision was not put through, and what to say.
 *
 * Slice 18.4b. With Touch ID required for High and Critical approvals, pressing Approve
 * can end in neither an approval nor a denial: nothing ran, nothing was recorded, and the
 * request is still waiting. The sheet stays on screen because it is still pending, so
 * without a sentence here the button would look as though it had simply done nothing.
 *
 * Two words rather than one, because the two need different things from the reader. A
 * cancelled prompt is finished with — press Approve again. A Mac that cannot ask at all
 * needs something changed before any high-risk approval will go through, and the row in
 * Settings is where what it reported is written down.
 *
 * The host's own sentence is deliberately not shown: it comes from macOS and is about the
 * sensor, and the decision the person is in the middle of is about the action. What they
 * need here is what happened to their decision. `commands.rs` logs the rest.
 */
const NOT_CONFIRMED: Record<string, string> = {
  unconfirmed:
    "Touch ID did not confirm this, so nothing was decided. The action has not run and the request is still waiting. Press Approve again to retry.",
  unavailable:
    "Tervin could not ask for a fingerprint, so nothing was decided. The action has not run and the request is still waiting. Settings → macOS → Security and system says what this Mac reported, and turning off “Require a fingerprint” there answers these in the sheet again.",
};

export function ApprovalSheet() {
  const s = useWorkspace();
  const request = s.pendingApprovals[0];
  const [edited, setEdited] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** What the last press said, when what it said was that nothing was decided. */
  const [notConfirmed, setNotConfirmed] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  // Take the keyboard as soon as the sheet appears. This is the one dialog where
  // leaking focus is dangerous rather than annoying: with focus left in the pane
  // underneath, `Return` would run a command in the shell instead of answering the
  // question about running a command.
  useEffect(() => {
    if (request) dialogRef.current?.focus();
    // Cleared with the request rather than left behind: a sentence about a fingerprint
    // that was not confirmed belongs to the decision it was asked for, and carrying it
    // onto the next request would be reporting a refusal that never happened.
    setNotConfirmed(null);
  }, [request?.id]);

  if (!request) return null;

  /**
   * Keep Tab inside the sheet.
   *
   * The same argument as taking focus on open, one keystroke later: `aria-modal` tells
   * a screen reader the rest of the window is inert, and nothing makes that true for
   * the keyboard. Without this, Tab off the last button lands in the terminal
   * underneath — the sheet still covers the window, so from then on the keyboard is
   * somewhere the user cannot see, answering to a shell rather than to the question on
   * screen. It wraps in both directions, so the sheet's controls are a ring: the
   * textarea, then the decisions in the order they read.
   *
   * `preventDefault` only for a keystroke this actually redirects, which is the same
   * rule `runAction` follows for the terminal: a Tab from the middle of the ring is the
   * browser's to move.
   */
  function containTab(e: React.KeyboardEvent) {
    if (e.key !== "Tab") return;
    const sheet = dialogRef.current;
    if (!sheet) return;
    // Disabled controls are out of the tab order, which matters here: every decision
    // goes disabled together while one is being recorded, and a ring that still
    // contained them would park the keyboard on a control that cannot be pressed.
    const focusable = Array.from(
      sheet.querySelectorAll<HTMLElement>("button, textarea, input, select, [tabindex]"),
    ).filter((el) => !el.hasAttribute("disabled") && el.tabIndex >= 0);
    if (focusable.length === 0) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const active = document.activeElement;
    // The sheet itself holds focus until the first Tab, because that is what the effect
    // above put it on. From there Tab enters the ring at whichever end it is walking to.
    if (e.shiftKey && (active === first || active === sheet)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || active === sheet)) {
      e.preventDefault();
      first.focus();
    }
  }

  const risk = request.risk;
  /**
   * Where the command is pointed, when the host had anything to say about it.
   *
   * Absent for a tool call rather than empty, and the difference matters: the host only
   * computes a radius for an `ActionKind::Command`, because `blast_radius` reads a
   * command line and `Write {"file_path":"…"}` is not one. Running the splitter over a
   * JSON rendering would place whatever happened to look path-shaped inside it.
   */
  const blast = request.blast;
  /**
   * Whether answering can still reach the thing that asked.
   *
   * Read once per render rather than on a ticker. A deadline here is Claude Code's hook
   * and is a few seconds wide: a countdown at one-second resolution would be a number
   * that is wrong as often as it is right, and a bar would be worse — `TaskProgress`
   * carries no total for exactly this reason. What a reader needs is the fact, not a
   * clock.
   */
  const reaches = answerStillReaches(request, Date.now());
  const tone = risk.level === "critical" ? "red" : risk.level === "low" ? "muted" : "amber";
  const command = edited ?? request.action;
  // Bound outside the closure: a hoisted function body does not keep the
  // narrowing from the early return above.
  const requestId = request.id;

  // The decision itself goes through the store rather than straight to `rules_resolve`,
  // so there is one call site and one audit entry per decision however many renderings
  // of the request there are to answer from. What stays here is this rendering's own:
  // the edit in the textarea, and whether a decision is in flight. A refused decision
  // keeps the edit, because nothing was decided and it is still the answer the user
  // typed.
  async function resolve(outcome: Record<string, unknown>) {
    setBusy(true);
    setNotConfirmed(null);
    const answered = await s.resolveApproval(requestId, outcome);
    // Read out of the store rather than out of `answered`, which only says whether the
    // call itself completed. A decision the host declined to put through is a *successful*
    // call carrying a word — the sheet is the one surface that has to react to that word
    // rather than report it, because the person is standing in front of the button they
    // just pressed.
    const answer = useWorkspace.getState().lastApprovalAnswer;
    const refused =
      answer?.requestId === requestId ? (NOT_CONFIRMED[answer.result] ?? null) : null;
    setNotConfirmed(refused);
    // The edit survives a decision that was not taken. It is still the text the user
    // typed, and the request it belongs to is still on screen asking about it.
    if (answered && !refused) setEdited(null);
    setBusy(false);
  }

  return (
    <div
      ref={dialogRef}
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      // What is being asked and why, read on arrival rather than found by walking the
      // sheet. The label is the sheet's own heading — "Action observed" when Tervin
      // could not have stopped this, which is the one word a screen reader user must
      // not have to hunt for — and the description is the reason the request carries.
      aria-labelledby="approval-heading"
      aria-describedby="approval-reason"
      data-testid="approval-sheet"
      // Focusable so the sheet itself can hold the keyboard; never in the tab
      // order, so Tab still walks the real controls.
      tabIndex={-1}
      onKeyDown={containTab}
      style={{ display: "grid", placeItems: "center", padding: "var(--sp-6)", zIndex: 100 }}
    >
      <div
        className="overlay-surface col"
        style={{
          width: "min(620px, 100%)",
          // The one overlay in the product that moves its edge, and only its edge: the
          // risk level is what a reader has to take in before the command, so the card
          // is outlined in the state colour rather than carrying a badge for it. `.chip`
          // and `.dot` below say the same thing in a word, per the state-word rule —
          // this is reinforcement, not the only place the level is written.
          borderColor: tone === "muted" ? undefined : `var(--tervin-${tone})`,
          maxHeight: "80vh",
          // Overrides `.overlay-surface`'s `hidden`: this sheet has no inner scroll
          // container, so the card itself is what scrolls when a request carries a long
          // command and every reason behind it. `border-radius` still clips a scroll
          // box, so the corner is unaffected.
          overflow: "auto",
        }}
      >
        <div
          className="row"
          style={{
            padding: "var(--sp-3) var(--sp-4)",
            borderBottom: "1px solid var(--tervin-line)",
            gap: "var(--sp-2)",
          }}
        >
          <span className={`dot dot-${tone}`} />
          <strong id="approval-heading" className="title">
            {request.interceptable ? "Approval required" : "Action observed"}
          </strong>
          <div className="grow" />
          <span className={`chip tone-${tone}`}>{risk.level} risk</span>
          {s.pendingApprovals.length > 1 && (
            <span className="meta tabular">1 of {s.pendingApprovals.length}</span>
          )}
        </div>

        <div style={{ padding: "var(--sp-4)" }}>
          {/* The exact action, editable before running. */}
          <label className="meta" htmlFor="approval-action">
            {request.kind === "command" ? "Command" : request.kind.replace(/_/g, " ")}
          </label>
          <textarea
            id="approval-action"
            data-testid="approval-action"
            className="mono selectable"
            value={command}
            onChange={(e) => setEdited(e.target.value)}
            rows={Math.min(6, command.split("\n").length + 1)}
            style={{ width: "100%", marginTop: "var(--sp-1)", resize: "vertical" }}
          />

          {/*
            Where it will run, and who asked. A `.fact-list` — spec 20.9's two-column
            definition row at the one pinned key width — rather than the three bare
            spans this was, which carried their labels only in a `title`.

            A tooltip is not a label. `docs/INDICATION.md` §5 already records that
            nobody has checked whether the shipped webview opens one at all, and these
            three strings are the ones that decide whether an approval is about *this*
            machine and *this* directory. A path with no word in front of it is a path
            somebody reads as the project they are in, which is exactly the mistake a
            gate exists to prevent.
          */}
          <dl className="fact-list" style={{ marginTop: "var(--sp-3)" }}>
            <div>
              <dt>Working directory</dt>
              <dd className="mono selectable">{request.cwd}</dd>
            </div>
            <div>
              <dt>Host</dt>
              <dd className="mono selectable">{request.host}</dd>
            </div>
            <div>
              <dt>Requested by</dt>
              <dd className="selectable">{request.actor}</dd>
            </div>
          </dl>

          {/* Why it is being asked about. */}
          <Section title="Why you are being asked">
            <div id="approval-reason" className="selectable">
              {request.reason}
            </div>
            {risk.reasons.map((r) => (
              <div key={r} className="meta">· {r}</div>
            ))}
          </Section>

          {risk.categories.length > 0 && (
            <Section title="What it affects">
              <div className="row" style={{ gap: "var(--sp-1)", flexWrap: "wrap" }}>
                {risk.categories.map((c) => (
                  <span key={c} className={`chip tone-${tone}`}>
                    {c.replace(/_/g, " ")}
                  </span>
                ))}
              </div>
            </Section>
          )}

          {risk.side_effects.length > 0 && (
            <Section title="Expected side effects">
              {risk.side_effects.map((r) => (
                <div key={r} className="meta selectable">→ {r}</div>
              ))}
            </Section>
          )}

          {/*
            Where the command is pointed, which the risk level cannot say. `rm -rf` in
            the worktree an agent was handed and the same line two directories up score
            identically, and they are not the same question.

            The widenings come *first* and are not conditional on there being any paths.
            That order is the honest one: they are the reasons the list below is a floor
            rather than a ceiling, and a reader who takes in three rows and then finds
            out the line also contained a glob has already decided. A radius with
            widenings and no paths — a line made entirely of substitutions — still draws,
            because "Tervin could not tell where this points" is the most important thing
            on the sheet when it is true.

            No counts anywhere, and none available to add: `BlastRadius` carries no
            number, because a file count Tervin cannot support from a string is exactly
            the false precision that makes somebody stop reading.
          */}
          {blast && (blast.named.length > 0 || blast.widenings.length > 0) && (
            <Section title="Where this is pointed">
              {/* One sentence, above everything, and only when it is true. This is the
                  whole finding in the form somebody can act on without reading the rows
                  — and it is deliberately not drawn for a command that stayed inside the
                  worktree, because a line that appears on every approval is a line
                  nobody reads by the third one. */}
              {leavesTheWorktree(blast) && (
                <div className="meta tone-amber" data-testid="approval-leaves-worktree">
                  This reaches outside the worktree this Thread was given.
                </div>
              )}
              {blast.widenings.map((w, i) => (
                <div
                  key={`${w.kind}-${i}`}
                  className="meta"
                  data-testid={`approval-widening-${w.kind}`}
                >
                  {wideningSentence(w)}
                </div>
              ))}
              {blast.named.length > 0 && (
                <dl
                  className="fact-list"
                  style={{ marginTop: blast.widenings.length > 0 ? "var(--sp-2)" : 0 }}
                  data-testid="approval-blast-paths"
                >
                  {blast.named.map((path, i) => (
                    <div key={`${path.resolved}-${i}`}>
                      {/* As written, because that is the line the person is reading.
                          The resolved form is the `dd`'s second line: `../thr2` and
                          where `../thr2` actually is are two different things to know,
                          and showing only the second answers a question nobody asked. */}
                      <dt className="mono selectable">{path.text}</dt>
                      <dd className="selectable">
                        <span
                          className={
                            path.reach === "inside_worktree" ? "meta" : "meta tone-amber"
                          }
                        >
                          {REACH_LABEL[path.reach]}
                        </span>
                        <div className="meta mono selectable">{path.resolved}</div>
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </Section>
          )}

          {/* Answering will be recorded and will not reach the attempt that has already
              gone. Above the `interceptable` disclosure because the two are different
              facts about the same request and this one is the more immediate: that one
              says Tervin never could have stopped this, and this says Tervin could and
              has now let go.

              Not a countdown and not a disabled button. The decision is still worth
              taking — it is recorded, a standing grant is created if one was asked for,
              and the agent's retry meets it — so the row states what the answer will and
              will not do and leaves the buttons alone. */}
          {!reaches && (
            <div
              className="meta tone-amber"
              data-testid="approval-too-late"
              style={{ marginTop: "var(--sp-3)", maxWidth: "76ch" }}
            >
              <strong>The agent has stopped waiting for this one.</strong> Its gate allows
              a few seconds and they have passed, so answering now records your decision
              and creates any grant you choose — but it cannot stop the action that was
              already let go. If it mattered, the Ledger says what happened to it.
            </div>
          )}

          {/* The honesty disclosure. */}
          {!request.interceptable && (
            <div
              style={{
                marginTop: "var(--sp-3)",
                padding: "var(--sp-3)",
                border: "1px solid var(--tervin-amber)",
                borderRadius: "var(--radius-sm)",
              }}
            >
              <div className="row" style={{ gap: "var(--sp-2)", alignItems: "flex-start" }}>
                <span className="dot dot-amber" style={{ marginTop: 5 }} />
                <div className="meta selectable">
                  <strong>Tervin cannot block this action.</strong> It is run by the
                  agent's own runtime, which decides its own permissions. Tervin
                  classified it and recorded it, and can stop the whole Thread — but
                  choosing "Deny" here does not prevent this particular action. This
                  is not a sandbox.
                </div>
              </div>
            </div>
          )}

          {risk.matched_rule && (
            <div className="meta" style={{ marginTop: "var(--sp-2)" }}>
              Matched rule: {risk.matched_rule}
            </div>
          )}

          {/* Nothing was decided, and the button is about to look as though it did
              nothing at all. In the body rather than beside the buttons because it is a
              statement about the request — the action has not run and this is still being
              asked — and because the decisions row is already six controls wide. */}
          {notConfirmed && (
            <div
              data-testid="approval-not-confirmed"
              style={{
                marginTop: "var(--sp-3)",
                padding: "var(--sp-3)",
                border: "1px solid var(--tervin-amber)",
                borderRadius: "var(--radius-sm)",
              }}
            >
              <div className="row" style={{ gap: "var(--sp-2)", alignItems: "flex-start" }}>
                <span className="dot dot-amber" style={{ marginTop: 5 }} />
                <div className="meta selectable">{notConfirmed}</div>
              </div>
            </div>
          )}
        </div>

        {/* Decisions, at spec 20.9's dialog-footer rung: 30px and radius 6, the only
            place in the product either applies. `.btn-lg` on the decisions and not on
            "Answer in the inspector" below, which is deliberately not one — it is the
            control that says nothing has been decided, and sizing it with the answers
            would put it in the row of things that end this question. */}
        <div
          className="row"
          style={{
            padding: "var(--sp-3) var(--sp-4)",
            borderTop: "1px solid var(--tervin-line)",
            gap: "var(--sp-2)",
            flexWrap: "wrap",
          }}
        >
          <button
            className="btn btn-lg btn-danger"
            disabled={busy}
            onClick={() => void resolve({ outcome: "deny", reason: "Denied by the user." })}
          >
            Deny
          </button>

          {/*
            Not a decision, and the title says so: the request stays pending, the action
            stays blocked, and the agent goes on waiting. It moves the question into the
            inspector's thread card, which is the only way that card can be a control
            somebody can reach — this sheet covers the window, so two answering surfaces
            cannot both be on screen. Closing the inspector brings the sheet straight
            back, because its visibility is derived rather than stored.

            Absent, rather than shown disabled, when the request has nowhere to go: a
            request belonging to no Thread, or one whose Thread the workspace has never
            seen, has no card to be moved into.
          */}
          {canAnswerInInspector(s, request) && (
            <button
              className="btn btn-ghost"
              data-testid="approval-to-inspector"
              disabled={busy}
              title="Nothing is decided. The request stays pending and the action stays blocked; you answer it in the inspector instead of here."
              onClick={() => {
                // Two writes, and deliberately not a third. The request's Thread may not
                // be the one in focus, and a card that followed the focus away would take
                // the question with it — but the fix for that is in `inspectorSubjectId`,
                // which holds the panel on a deferred request's Thread for as long as it
                // is pending. This used to press Pin on the user's behalf, which outlived
                // the request by the rest of the session.
                s.setInspectorOpen(true);
                s.deferApproval(requestId);
              }}
            >
              Answer in the inspector
            </button>
          )}

          {/* Six controls go dead at once while a decision is on its way to the rules
              engine, and "Silent disabled controls" is an instant reject. Without this
              the sheet is indistinguishable from one that has stopped responding — at
              the moment a person is waiting to learn whether an action they were asked
              about is going ahead. The wording is what is actually happening: the
              decision is being written to the audit log and the pending set re-read,
              which is a round trip, not a spinner. */}
          {busy && (
            <span className="meta" data-testid="approval-deciding">
              Recording your decision…
            </span>
          )}

          <div className="grow" />

          {edited !== null && edited !== request.action ? (
            <button
              className="btn btn-lg btn-primary"
              disabled={busy}
              title="The edited command is re-checked against Tervin Rules before it runs"
              onClick={() => void resolve({ outcome: "edit_and_run", command: edited })}
            >
              Run edited command
            </button>
          ) : (
            <>
              {request.available_scopes.some((sc) => sc.scope === "task") && (
                <button
                  className="btn btn-lg"
                  disabled={busy}
                  onClick={() => {
                    const scope = request.available_scopes.find((sc) => sc.scope === "task");
                    void resolve({ outcome: "approve", scope });
                  }}
                >
                  {request.interceptable ? "Approve for this task" : "Acknowledge for this task"}
                </button>
              )}
              <button
                className="btn btn-lg"
                data-testid="approval-approve-workspace"
                disabled={busy}
                title="Applies to this exact action only, not to similar ones"
                onClick={() => void resolve({ outcome: "approve", scope: { scope: "workspace" } })}
              >
                Approve for this workspace
              </button>
              <button
                className="btn btn-lg btn-primary"
                disabled={busy}
                onClick={() => void resolve({ outcome: "approve", scope: { scope: "once" } })}
              >
                {request.interceptable ? "Approve once" : "Acknowledge"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginTop: "var(--sp-3)" }}>
      <div className="meta" style={{ marginBottom: "var(--sp-1)", color: "var(--tervin-muted)" }}>
        {title}
      </div>
      {children}
    </div>
  );
}
