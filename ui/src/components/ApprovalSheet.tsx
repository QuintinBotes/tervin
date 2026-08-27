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
import {
  type BlastRadius,
  leavesTheWorktree,
  REACH_LABEL,
  riskTone,
  wideningSentence,
} from "../lib/api";
import { answerStillReaches, deferralTarget, useWorkspace } from "../lib/store";

/**
 * What the host answers with when a decision was not put through, and what to say.
 *
 * Slice 18.4b. With Touch ID required for High and Critical approvals, pressing Approve
 * can end in neither an approval nor a denial: nothing ran, nothing was recorded, and the
 * request is still waiting. The sheet stays on screen because it is still pending, so
 * without a sentence here the button would look as though it had simply done nothing.
 *
 * **Every non-decision word the host can send belongs here, not only the two Touch ID
 * ones.** A word with no entry reads as a decision that landed: `refused` is null, the
 * edit is cleared, and the sheet closes with the request still pending. `re_evaluate` is
 * the case that costs the most — `resolve_request` takes the request out of the pending
 * set, writes no audit row and releases no hold, so an agent's question is answered by
 * the sheet closing while the agent goes on waiting.
 *
 * Four words rather than one, because each needs something different from the reader. A
 * cancelled prompt is finished with — press Approve again. A Mac that cannot ask at all
 * needs something changed before any high-risk approval will go through, and the row in
 * Settings is where what it reported is written down. An edit was not run and nothing was
 * decided about the original either. An id the engine is not holding was answered
 * somewhere else.
 *
 * The host's own sentence is deliberately not shown: it comes from macOS and is about the
 * sensor, and the decision the person is in the middle of is about the action. What they
 * need here is what happened to their decision. `commands.rs` logs the rest.
 */
const NOT_CONFIRMED: Record<string, string> = {
  re_evaluate:
    "The edited command was not run. Nothing was decided about the original either, and the agent is still waiting.",
  unknown:
    "This request is no longer pending — something else answered it. Nothing was decided here.",
  unconfirmed:
    "Touch ID did not confirm this, so nothing was decided. The action has not run and the request is still waiting. Press Approve again to retry.",
  unavailable:
    "Tervin could not ask for a fingerprint, so nothing was decided. The action has not run and the request is still waiting. Settings → macOS → Security and system says what this Mac reported, and turning off “Require a fingerprint” there answers these in the sheet again.",
};

/**
 * What to call the surface a question is being moved to, in the middle of a sentence.
 *
 * Read by the button's label and by its tooltip, which are the same claim written twice:
 * a control that says "the inspector" over a handler that defers to the queue is the
 * tooltip-naming-a-different-action defect, and the only reliable way to keep the two
 * together is to give them one source for the word.
 */
const WHERE: Record<"inspector" | "queue", string> = {
  inspector: "the inspector",
  queue: "the queue",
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
  const tone = riskTone(risk.level);
  /**
   * Where the request goes if the user moves it out of here, when anywhere will take it.
   *
   * Read once and used three times — whether the button is drawn, what it says, and what
   * pressing it does — because those three drifting apart is the defect: a button
   * labelled for the inspector that puts the request in the queue is a control that
   * names an action other than the one it takes.
   */
  const moveTo = deferralTarget(s, request);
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
          // The one overlay in the product that moves its edge, and it is now the accent
          // rather than the risk level's colour. Two reasons, and the second is the
          // stronger. An accent edge is this design's one meaning for that colour —
          // *this needs you* — and it is the same edge a focused pane wears, so the card
          // reads as the thing holding the keyboard. And the level was drawn in the edge
          // *and* in the chip below, so moving it costs nothing: the word, its tone and
          // the dot are all still there, per the state-word rule.
          //
          // 1.5px because it is the sheet: the pinned 1px is what every other card
          // wears, and the half-pixel is what separates a dialog you may dismiss from
          // one that is holding an action still. `.overlay-surface` keeps the corner,
          // the fill and the shadow; only these two declarations are the sheet's.
          borderColor: "var(--tervin-accent)",
          borderWidth: 1.5,
          maxHeight: "80vh",
          // Overrides `.overlay-surface`'s `hidden`: this sheet has no inner scroll
          // container, so the card itself is what scrolls when a request carries a long
          // command and every reason behind it. `border-radius` still clips a scroll
          // box, so the corner is unaffected.
          overflow: "auto",
        }}
      >
        {/*
          The kicker row: the two words a reader has to take in before the command, and
          who is asking. The two words are `.label` rather than chips because both are
          terms from Tervin's own vocabulary — a risk level and a gate — and the mono face
          is what separates machine vocabulary from prose at a glance. The actor is not
          one of them: "Claude Code" is a name, so it stays in the sentence face.

          The gate word is the only green in the sheet, and it means what green means
          everywhere in this design: *enforceably gated*. "Cannot be stopped" takes the
          accent instead, because that is the half the reader has to act on.
        */}
        <div
          className="row"
          style={{
            flex: "none",
            padding: "var(--sp-7) var(--sp-8) var(--sp-3)",
            gap: "var(--sp-4)",
            alignItems: "baseline",
            flexWrap: "wrap",
          }}
        >
          <span className={`dot dot-${tone}`} />
          {/* The level, still in its own tone. Amber and red are a third and fourth hue
              in a design that rations colour to two, and they stay: `design/contrast.test.ts`
              measures both, four levels cannot be told apart in one accent, and the word
              is beside the colour either way. */}
          <span className={`label tone-${tone}`} data-testid="approval-risk">
            {risk.level} risk
          </span>
          <span
            className="label"
            data-testid="approval-gate"
            style={{
              color: request.interceptable ? "var(--tervin-green)" : "var(--tervin-accent)",
            }}
          >
            {request.interceptable ? "can be stopped" : "cannot be stopped"}
          </span>
          <div className="grow" />
          <span className="meta selectable">{request.actor}</span>
          {s.pendingApprovals.length > 1 && (
            <span className="meta tabular">1 of {s.pendingApprovals.length}</span>
          )}
        </div>

        <div style={{ padding: "0 var(--sp-8) var(--sp-7)" }}>
          {/* The title and the one line under it. `.title` rather than a size written
              here: `design/overlays.test.ts` pins every dialog heading to that role, and
              the reason is that the three confirmations used to draw theirs at 14px in
              the user agent's synthetic bold. */}
          <strong id="approval-heading" className="title">
            {request.interceptable ? "Approval required" : "Action observed"}
          </strong>
          {/* One sentence, and which one is the whole difference the sheet exists to
              make visible. Neither is a hedge: a stoppable request really is held, and an
              observation really cannot be taken back. */}
          <div className="meta" style={{ marginTop: "var(--sp-1)", textWrap: "pretty" }}>
            {request.interceptable
              ? "It is held on your answer. Refusing actually refuses."
              : "Tervin could not have stopped this, and answering does not undo it."}
          </div>

          {/*
            The exact action, on the well's own material — `.command-echo`, which is the
            redesign's `--dark` block and already the one place in this product a command
            is quoted inside a card. The label above it is the redesign's, word for word,
            and it is doing real work: this box is *editable*, so what runs is what is in
            it when a decision is taken rather than what the request arrived carrying.

            Still a textarea, and deliberately. `steprunner.ts` honours an edited command —
            it re-gates the new line and loops — so this is a live capability for a
            workflow or notebook step. It is *not* live for an agent runtime, where the
            host answers `re_evaluate` and wakes nothing, and that is why `NOT_CONFIRMED`
            above has an entry for the word: the sheet says the edit was not run rather
            than closing as though it had been.
          */}
          {/*
            The redesign's caption is one string — "the line that will run, as it will
            run" — and it is drawn here as two. `.label` is the section-label role and
            `design/columns.test.ts` caps it at what the narrowest panel header can hold,
            about twenty-seven characters; the whole caption measures 271px against a
            194px ceiling, and that test's own advice is to name the region in the label
            and put the qualification in the explanation beside it. Which is the right
            reading anyway: "as it will run" is a *claim*, and the claim is worth stating
            outright — the string is the runtime's own, so a variable is shown as the
            variable and never as its contents. `ContextInspector` holds the same rule
            over the same component and its comment carries the argument.
          */}
          <div
            className="row"
            style={{
              marginTop: "var(--sp-5)",
              marginBottom: "var(--sp-2)",
              gap: "var(--sp-3)",
              alignItems: "baseline",
            }}
          >
            <label className="label" htmlFor="approval-action" style={{ flex: "none" }}>
              the line that will run
            </label>
            {/* "as it will run" is the claim; "nothing here is expanded, so" was the
                working-out in front of it. What a reader has to know is what they are
                looking at, not how it got that way. */}
            <span className="meta" style={{ textWrap: "pretty" }}>
              as it will run — a variable shows as the variable, never its value
            </span>
          </div>
          <textarea
            id="approval-action"
            data-testid="approval-action"
            className="command-echo mono selectable"
            value={command}
            onChange={(e) => setEdited(e.target.value)}
            rows={Math.min(6, command.split("\n").length + 1)}
            // The one thing the call site overrides, and the component's own doc invites
            // it: `.command-echo` draws at the meta rung, which is right for a command
            // quoted *beside* something and too small for the one string a decision is
            // about. The redesign draws it at 13, which is `--text-body`.
            style={{ width: "100%", resize: "vertical", fontSize: "var(--text-body)" }}
          />

          {/*
            The four facts, in the redesign's order: who asked, what it reaches, whether
            it can be stopped, and what is true afterwards. Every one of them is read off
            the request — none is a sentence written for a screenshot — and the reach row
            is the one that can answer "Tervin could not tell", which is a real state and
            not a gap.
          */}
          <dl className="fact-list" style={{ marginTop: "var(--sp-5) " }}>
            <div>
              <dt>Who asked</dt>
              <dd className="selectable">{request.actor}</dd>
            </div>
            <div>
              <dt>It reaches</dt>
              <dd className="selectable" data-testid="approval-reaches">
                {reachSentence(blast)}
              </dd>
            </div>
            <div>
              <dt>Stoppable</dt>
              <dd
                style={{
                  color: request.interceptable
                    ? "var(--tervin-green)"
                    : "var(--tervin-accent)",
                }}
              >
                {request.interceptable ? "yes" : "no"}
              </dd>
            </div>
            <div>
              <dt>Afterwards</dt>
              <dd>
                Tervin cannot undo it, and it becomes one sealed row in the Ledger either
                way.
              </dd>
            </div>
          </dl>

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
            {/* "Requested by" is gone from here and nowhere else: it is the redesign's
                "Who asked", one list up and beside the three facts it is read with. Two
                rows carrying the same actor was the drift the four-fact block replaced. */}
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
                  {/* "Its own copy of the repo", not "worktree". A worktree is git's
                      word for the mechanism; what a reader needs is what it is *for*,
                      which is that this Thread was given a copy to work in and the line
                      is pointed outside it. `REACH_LABEL` in `lib/api.ts` still spells it
                      the other way on the rows below — that table is not this file's. */}
                  This reaches outside the copy of the repo this Thread was given.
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
              {/* Both halves of what an answer still does are here; what went was the
                  arithmetic in front of them — a gate that allows a few seconds, and
                  seconds that have passed — and a pointer at the Ledger that the sheet's
                  own last line already makes. */}
              <strong>The agent has stopped waiting for this one.</strong> Answering still
              records your decision and creates any grant you choose, but cannot stop the
              action that was already let go.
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
                {/* Every clause here is a claim and every clause stays. Two words moved:
                    "block" is "stop", which is the word the chip above and the Stoppable
                    row already use, and the sentence no longer names a "Deny" button —
                    on an observed action the control beside it reads "Record a refusal",
                    so it was pointing at a control that is not on this sheet. */}
                <div className="meta selectable">
                  <strong>Tervin cannot stop this action.</strong> The agent's own runtime
                  runs it and decides its own permissions. Tervin classified it and
                  recorded it, and can stop the whole Thread — but refusing here does not
                  stop this one. This is not a sandbox.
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
              // `alert` rather than `status`: this reports that a decision the user took
              // was not taken, and the request is still waiting. Focus stays on the
              // button that was pressed and this box is inserted above the footer, so
              // without a live region a screen-reader user hears nothing at all — and
              // what they would be missing is the sentence saying the action has not
              // run.
              role="alert"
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
            the hand-off below, which is deliberately not one — it is the control that
            says nothing has been decided, and sizing it with the answers would put it in
            the row of things that end this question. */}
        <div
          className="row"
          style={{
            // The body's own 20px inset, so the buttons start on the same x as the
            // command they are about. The hairline above them stays where the reference
            // build has none: this sheet carries the evidence the reference build leaves
            // out — the categories, the side effects, every path the line names — and
            // without a rule the decisions read as one more section of it.
            padding: "var(--sp-4) var(--sp-8)",
            borderTop: "1px solid var(--tervin-line)",
            gap: "var(--sp-3)",
            flexWrap: "wrap",
          }}
        >
          {/*
            The refusal, first and primary — the redesign's arrangement, and the one
            button on the sheet the accent belongs to. It was `.btn-danger`, which is a
            red for a destructive control, and refusing is the *safe* answer here: the
            red was pointed at the thing that stops the action rather than at the thing
            that lets it through. Exactly one primary per view, which is why "Allow once"
            beside it is now a plain button.

            "Don't run it" says what the press writes rather than naming the outcome
            enum, and "Record a refusal" is its twin for an action Tervin only watched go
            past — a promise not to run something that has already run is the untruth
            this file exists to refuse. Both words are `ApprovalInbox`'s, chosen off the
            same `interceptable` field rather than as a second opinion about it.
          */}
          <button
            className="btn btn-lg btn-primary"
            data-testid="approval-deny"
            disabled={busy}
            onClick={() => void resolve({ outcome: "deny", reason: "Denied by the user." })}
          >
            {request.interceptable ? "Don't run it" : "Record a refusal"}
          </button>

          {/*
            Not a decision, and the title says so: the request stays pending, the action
            stays blocked, and the agent goes on waiting. It moves the question to the
            other surface that can answer it, which is the only way that surface can be a
            control somebody can reach — this sheet covers the window, so two answering
            surfaces cannot both be on screen. Closing the inspector, or walking off
            Agents, brings the sheet straight back, because its visibility is derived
            rather than stored.

            Two destinations, named by `deferralTarget` rather than decided here: the
            inspector's thread card, or the queue above the Deck on Agents. Every word
            below is chosen off that one answer, so the label, the sentence and the writes
            cannot disagree about where the question went.

            Absent, rather than shown disabled, when the request has nowhere to go — a
            window too narrow to draw either surface, or a request belonging to no Thread
            on a surface where the queue is not drawn.
          */}
          {moveTo && (
            <button
              className="btn btn-ghost"
              // The testid names the destination for the same reason the label does: a
              // test that presses `approval-to-inspector` must not be able to pass
              // against a button that hands the request to the queue instead.
              data-testid={moveTo === "queue" ? "approval-to-queue" : "approval-to-inspector"}
              disabled={busy}
              title={
                request.interceptable
                  ? `Nothing is decided. The request stays pending and the action stays blocked; you answer it in ${WHERE[moveTo]} instead of here.`
                  : `Nothing is decided. The request stays pending and moves to ${WHERE[moveTo]} — Tervin could not have stopped this action either way.`
              }
              onClick={() => {
                // Two writes for the inspector, and deliberately not a third. The
                // request's Thread may not be the one in focus, and a card that followed
                // the focus away would take the question with it — but the fix for that
                // is in `inspectorSubjectId`, which holds the panel on a deferred
                // request's Thread for as long as it is pending. This used to press Pin
                // on the user's behalf, which outlived the request by the rest of the
                // session.
                //
                // One write for the queue, because `setInspectorOpen` persists: opening a
                // column that is not drawn on Agents would record a preference the user
                // never expressed, and they would meet it on the next surface they walked
                // to.
                if (moveTo === "inspector") s.setInspectorOpen(true);
                s.deferApproval(requestId);
              }}
            >
              Answer in {WHERE[moveTo]}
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
            // `status` and not `alert`: this is progress rather than an outcome, so it
            // waits for a pause in speech instead of interrupting one. Announced at all
            // because six controls go dead at once while it shows and this is the only
            // thing that says why.
            <span className="meta" role="status" data-testid="approval-deciding">
              Recording your decision…
            </span>
          )}

          <div className="grow" />

          {edited !== null && edited !== request.action ? (
            <button
              className="btn btn-lg"
              disabled={busy}
              // What the press really reaches, said before it is pressed rather than only
              // afterwards. `steprunner.ts` honours an edit — it re-gates the new line and
              // loops — and an agent's runtime cannot be handed a different command at all,
              // so the host answers `re_evaluate` and wakes nothing. `NOT_CONFIRMED` says
              // that after the fact; this says it while there is still a choice.
              title="The edited line is re-checked against Tervin Rules. A workflow or notebook step then runs it. An agent's own runtime has no way to be handed a different command, and the sheet will say the edit was not run."
              onClick={() => void resolve({ outcome: "edit_and_run", command: edited })}
            >
              Run edited command
            </button>
          ) : (
            <>
              {/* "Allow once" rather than "Approve once", and a plain button rather than
                  the primary: the refusal is the primary now. The word matches
                  `ApprovalInbox`, which draws the same decision on the Agents surface —
                  three renderings of one request that disagreed about what to call the
                  answer would be three vocabularies. */}
              <button
                className="btn btn-lg"
                data-testid="approval-allow-once"
                disabled={busy}
                onClick={() => void resolve({ outcome: "approve", scope: { scope: "once" } })}
              >
                {request.interceptable ? "Allow once" : "Acknowledge"}
              </button>
              {request.available_scopes.some((sc) => sc.scope === "task") && (
                <button
                  className="btn btn-lg"
                  disabled={busy}
                  onClick={() => {
                    const scope = request.available_scopes.find((sc) => sc.scope === "task");
                    void resolve({ outcome: "approve", scope });
                  }}
                >
                  {request.interceptable ? "Allow for this task" : "Acknowledge for this task"}
                </button>
              )}
              <button
                className="btn btn-lg"
                data-testid="approval-approve-workspace"
                disabled={busy}
                title="Applies to this exact action only, not to similar ones"
                onClick={() => void resolve({ outcome: "approve", scope: { scope: "workspace" } })}
              >
                {/* The widest grant on the sheet, and the last of the three to branch on
                    `interceptable`. A standing "Allow" over an action Tervin has
                    already said it cannot block is the untruth this file exists to
                    refuse, written on the button that repeats it. */}
                {request.interceptable
                  ? "Allow for this workspace"
                  : "Acknowledge for this workspace"}
              </button>
            </>
          )}
        </div>

        {/*
          The last line on the sheet, and it is the redesign's word for word. Both halves
          are load-bearing. The first is what a decision *is* here — not a dialog that
          goes away, a row somebody can read afterwards with a name on it. The second is
          the thing people get wrong about a standing grant: a rule matched this path, so
          allowing it does not widen to the program. The `rm -rf /` in it is deliberately
          the most alarming line anybody could imagine granting, because that is the fear
          the sentence is answering.

          Outside the decisions row rather than inside it, so it is not one more thing in
          a row of controls.
        */}
        <div
          className="meta"
          style={{
            flex: "none",
            padding: "0 var(--sp-8) var(--sp-7)",
            textWrap: "pretty",
          }}
        >
          Whatever you choose becomes one row in the Ledger with your name on it. Allowing
          this never allows <code className="mono">rm -rf /</code> — the rule matched this
          path, not the program.
        </div>
      </div>
    </div>
  );
}

/**
 * "It reaches", in one line, out of the radius the host computed.
 *
 * The rows under "Where this is pointed" are the whole answer and this is the part a
 * reader takes in before them — so it is written from the same object rather than
 * summarised by eye, and every arm of it is a fact the host stated.
 *
 * Four answers, and the first two are the ones that matter:
 *
 * - **Absent.** The host computes a radius only for an `ActionKind::Command`, because
 *   `blast_radius` reads a command line and `Write {"file_path":"…"}` is not one. So this
 *   is "not a command line", not "reaches nothing" — an absence nothing measured.
 * - **Widenings and no named path.** A line made entirely of substitutions. Tervin could
 *   not tell where it points, which is the most important thing on the sheet when it is
 *   true and the thing a summary is most tempted to round off to "nothing".
 *
 * No counts anywhere and none available to add: `BlastRadius` carries no number, because
 * a file count Tervin cannot support from a string is the false precision that makes
 * somebody stop reading. `leavesTheWorktree` is the same predicate the amber line below
 * uses, so the summary and the detail cannot disagree.
 */
function reachSentence(blast: BlastRadius | undefined): string {
  if (blast === undefined) {
    return "Tervin did not work this out — a radius is read off a command line, and this request is not one.";
  }
  if (blast.named.length === 0) {
    return blast.widenings.length > 0
      ? "Tervin could not tell. The line is made of substitutions, so where it points is decided when it runs."
      : "Nothing this build could name in the line.";
  }
  // No "they are listed below" on either arm: the section that lists them is the next
  // thing on the sheet, and a pointer at something already in view is furniture.
  return leavesTheWorktree(blast)
    ? "Paths outside the copy of the repo this Thread was given."
    : "Paths inside the copy of the repo this Thread was given.";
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
