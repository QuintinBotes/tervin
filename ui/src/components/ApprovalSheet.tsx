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
import { Pause, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
// Named rather than a namespace, for the reason the store import beside it is: the
// two helpers and the label table are values this file renders, and a `* as api`
// here would be the only one in the components directory.
import {
  type ApprovalRequest,
  attachesARead,
  ctlStatus,
  externalName,
  leavesTheWorktree,
  REACH_LABEL,
  wideningSentence,
} from "../lib/api";
import { EditImpact } from "@/design/tervin/EditImpact";
import { ScanNotice } from "@/design/tervin/ScanNotice";
import { answerStillReaches, deferralTarget, holdEndsIn, sheetRequest, useWorkspace } from "../lib/store";
import { unseenIn } from "../lib/steprunner";
import { t } from "../lib/strings";
import { withNodes } from "../lib/withnodes";
import { CommandStages } from "@/design/tervin/CommandStages";
import { EnglishOriginals } from "@/design/tervin/EnglishOriginals";
import { RaiseTokenLimit } from "@/design/tervin/TokenLimit";
import { visibleRuns } from "../lib/layouts";
import { Literal, Runs } from "@/design/tervin/Literal";

/** Who asked: an outside tool drawn as one, with the name it gave written out whole. */
function Asker({ actor }: { actor: string }) {
  const name = externalName(actor);
  if (name === undefined) return <>{actor}</>;
  return (
    <>
      {t("approval.external.who")}
      {name !== null && (
        <>
          {" \u201c"}
          <Literal text={name} mono={false} testId="approval-external-name" />
          {"\u201d"}
        </>
      )}
    </>
  );
}

/**
 * What the host answers with when a decision was not put through, and what to say.
 *
 * Slice 18.4b. With Touch ID required for High and Critical approvals, pressing Approve
 * can end in neither an approval nor a denial: nothing ran, nothing was recorded, and the
 * request is still waiting. The sheet stays on screen because it is still pending, so
 * without a sentence here the button would look as though it had simply done nothing.
 *
 * **Every word that leaves the request waiting belongs here, not only the two Touch ID
 * ones.** A word with no entry reads as a decision that landed, and the edit is cleared. A
 * word that ends the request (an edit, an answer given elsewhere, one the agent did not hear)
 * does not: the store takes the request off the window with the answer, so there is no sheet
 * left to say it on, and says it in the notice rail instead.
 *
 * Three words rather than one, because each needs something different from the reader. A
 * cancelled prompt is finished with — press the same answer again. A Mac that cannot ask
 * at all needs something changed before any high-risk approval will go through, and the
 * row in Settings is where what it reported is written down. An answer the request does not
 * take leaves the others to choose from.
 *
 * "The same answer", because there is no Approve on this sheet: the three controls that
 * grant read Allow once, Allow for this task and Allow for this workspace, and on an
 * observed action all three read Acknowledge. Naming a control that is not drawn is the
 * defect the disclosure further down was already fixed for.
 *
 * The host's own sentence is deliberately not shown: it comes from macOS and is about the
 * sensor, and the decision the person is in the middle of is about the action. What they
 * need here is what happened to their decision. `commands.rs` logs the rest.
 */
export const NOT_CONFIRMED: Record<string, string> = {
  get unconfirmed() { return t("approval.notConfirmed.unconfirmed"); },
  get unavailable() { return t("approval.notConfirmed.unavailable"); },
  get once_only() { return t("approval.notConfirmed.onceOnly"); },
  get not_now() { return t("approval.notConfirmed.notNow"); },
};

/**
 * What to call the surface a question is being moved to, in the middle of a sentence.
 *
 * Read by the button's label and by its tooltip, which are the same claim written twice:
 * a control that says "the inspector" over a handler that defers to the queue is the
 * tooltip-naming-a-different-action defect, and the only reliable way to keep the two
 * together is to give them one source for the word.
 */
/**
 * The definition list every fact on the sheet is drawn in: a word, then what it says.
 *
 * Broken anywhere: a worktree's path has no space in it, and one wider than the card gave the
 * card a scrollbar that moved the answers when it came.
 */
const FACTS =
  "grid grid-cols-[118px_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs [overflow-wrap:anywhere]";

const WHERE: Record<"inspector" | "queue", string> = {
  get inspector() { return t("approval.where.inspector"); },
  get queue() { return t("approval.where.queue"); },
};

export function ApprovalSheet() {
  const s = useWorkspace();
  // The first request no pane is drawing: one whose Thread runs in a pane is answered there.
  const request = sheetRequest(s) ?? undefined;
  // An edit belongs to the request it was typed on. Held by id, so a request answered
  // somewhere else (the banner, the menu) cannot leave its edit on the one behind it,
  // where it would offer to run an edit of a command nobody edited.
  const [editedFor, setEditedFor] = useState<{ id: string; text: string } | null>(null);
  const edited = editedFor !== null && editedFor.id === request?.id ? editedFor.text : null;
  const setEdited = (text: string | null) =>
    setEditedFor(text === null || !request ? null : { id: request.id, text });
  /** The request whose answer is out: the next one is on screen before it is back. */
  const [busyFor, setBusyFor] = useState<string | null>(null);
  const busy = busyFor !== null && busyFor === request?.id;
  /**
   * What the last press said, when what it said was that nothing was decided, and of which
   * request: the answer can come back after the sheet has moved on to the next one.
   */
  const [said, setSaid] = useState<{ id: string; text: string } | null>(null);
  const notConfirmed = said !== null && said.id === request?.id ? said.text : null;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  /**
   * Whether external control was read as on, so `tervin ctl answer` can refuse this too.
   * `null` until the host answers and when it cannot: the row then names this window only,
   * because a route claimed without reading the switch would be a guess.
   */
  const [socketAnswers, setSocketAnswers] = useState<boolean | null>(null);

  // Take the keyboard as soon as the sheet appears. This is the one dialog where
  // leaking focus is dangerous rather than annoying: with focus left in the pane
  // underneath, `Return` would run a command in the shell instead of answering the
  // question about running a command.
  //
  // Keyed on `request?.id`, not `request` itself, and the body reads only that same
  // id: `pendingApprovals[0]` is a fresh object most renders even when it is still the
  // same request, and re-focusing on every one of those would steal focus back out of
  // the textarea while the user is still typing an edit.
  useEffect(() => {
    if (request?.id != null) dialogRef.current?.focus();
  }, [request?.id]);

  // Read per request rather than once: the switch can be turned on while a request waits.
  // The socket is named only while one is bound: a switch left on over a failed bind is a
  // route `tervin ctl answer` cannot reach.
  useEffect(() => {
    if (request?.id == null) return;
    let current = true;
    ctlStatus().then(
      (status) => current && setSocketAnswers(status.enabled && status.listening),
      () => current && setSocketAnswers(null),
    );
    return () => {
      current = false;
    };
  }, [request?.id]);

  // Drawn again the moment the hold runs out, as the card in the pane is: nothing in the store
  // changes then, and the sheet would go on saying it is held.
  const [, redraw] = useState(0);
  const endsAt = request ? holdEndsIn(request, 0) : NaN;
  useEffect(() => {
    const left = endsAt - Date.now();
    if (!(left > 0)) return;
    const timer = setTimeout(() => redraw((n) => n + 1), left + 1);
    return () => clearTimeout(timer);
  }, [endsAt]);

  if (!request) return null;

  const risk = request.risk;
  /**
   * Where the command is pointed, when the host had anything to say about it.
   *
   * Empty for a tool call, which `reachSentence` tells apart by kind: the host only
   * computes a radius for an `ActionKind::Command`, because `blast_radius` reads a
   * command line and `Write {"file_path":"…"}` is not one. Running the splitter over a
   * JSON rendering would place whatever happened to look path-shaped inside it.
   */
  const blast = request.blast;
  /**
   * Whether answering can still reach the thing that asked.
   *
   * Read per render, and once more at the deadline, rather than on a ticker. A deadline here is Claude Code's hook
   * and is a few seconds wide: a countdown at one-second resolution would be a number
   * that is wrong as often as it is right, and a bar would be worse — `TaskProgress`
   * carries no total for exactly this reason. What a reader needs is the fact, not a
   * clock.
   */
  const reaches = answerStillReaches(request, Date.now());
  /** Whether a refusal pressed now stops the action: never past the deadline (`tooLate`, below). */
  const stops = request.interceptable && reaches && !request.unconfirmed;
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
  const attach = attachesARead(request);
  /** A once-only request's line, and every agent's: the host refuses an edit to either. */
  const lineIsFixed = request.once_only === true || request.thread_id != null;
  /** A line Tervin types at a shell on another machine, where it does not see what runs. */
  const typedOn = request.thread_id == null && request.host !== "local" ? request.host : "";
  // Bound outside the closure: a hoisted function body does not keep the
  // narrowing from the early return above.
  const requestId = request.id;

  // The decision itself goes through the store rather than straight to `rules_resolve`,
  // so there is one call site and one audit entry per decision however many renderings
  // of the request there are to answer from. What stays here is this rendering's own:
  // the edit in the textarea, and whether a decision is in flight. A refused decision
  // keeps the edit, because nothing was decided and it is still the answer the user
  // typed.
  const asked = request;
  async function resolve(outcome: Record<string, unknown> | "always deny") {
    setBusyFor(requestId);
    setSaid(null);
    const answered = await (outcome === "always deny"
      ? s.alwaysDeny(asked)
      : s.resolveApproval(requestId, outcome));
    // This press's own answer and not the store's last one, which another request's can have
    // replaced meanwhile. A decision the host declined to put through is a *successful* call
    // carrying a word — the sheet is the one surface that has to react to that word rather
    // than report it, because the person is standing in front of the button they just pressed.
    const refused = answered ? (NOT_CONFIRMED[answered.result] ?? null) : null;
    if (refused !== null) setSaid({ id: requestId, text: refused });
    // The edit survives a decision that was not taken. It is still the text the user
    // typed, and the request it belongs to is still on screen asking about it.
    // Only this request's: the next one's may be half typed by now.
    if (answered && !refused) setEditedFor((now) => (now?.id === requestId ? null : now));
    setBusyFor((now) => (now === requestId ? null : now));
  }

  return (
    <div
      ref={dialogRef}
      // The scrim and the card are this file's own elements rather than a Base UI Dialog,
      // which would portal the sheet, take Escape and an outside press as a dismissal, and
      // move focus on its own terms. This sheet cannot be dismissed, and it takes the
      // keyboard itself on every new request id; both are the behaviour that keeps Return
      // from reaching the shell underneath.
      className="tv fixed inset-0 z-[100] grid place-items-center bg-scrim p-6 outline-none"
      role="dialog"
      aria-modal="true"
      // What is being asked and why, read on arrival rather than found by walking the
      // sheet. The label is the sheet's own heading ("Action observed" when Tervin could
      // not have stopped this, which is the one word a screen reader user must not have
      // to hunt for) and the description is the reason the request carries.
      aria-labelledby="approval-heading"
      aria-describedby="approval-reason"
      data-testid="approval-sheet"
      // Focusable so the sheet itself can hold the keyboard; never in the tab order, so
      // Tab still walks the real controls. Containing Tab is `lib/focustrap.ts`, on
      // `App`'s window listener, which covers every dialog at once.
      tabIndex={-1}
    >
      {/*
        The inline approval card (`design/tervin/ApprovalCard.tsx`) inside a dialog: the
        2px attention frame and the attention head are the design's one mark for *this
        is waiting on you*, and the two renderings of one request wear it the same way.
        The card does not scroll as one piece: the body between the head and the decisions
        is the scroll box, so the answers never move off a long request.
      */}
      <div
        data-testid="approval-sheet-card"
        className="flex max-h-[80vh] w-[620px] max-w-full flex-col overflow-hidden rounded-lg border-2 border-attention bg-popover text-sm text-popover-foreground shadow-lg"
      >
        <div className="flex flex-none flex-wrap items-center gap-x-2 gap-y-1 bg-attention px-3.5 py-2 font-semibold text-attention-foreground">
          <Pause aria-hidden className="size-4" />
          <strong id="approval-heading" className="min-w-0 flex-1 text-[15px] font-semibold">
            {request.interceptable
              ? t("approval.heading.required")
              : t("approval.heading.observed")}
          </strong>
          <span className="font-medium select-text">
            <Asker actor={request.actor} />
          </span>
          {s.pendingApprovals.length > 1 && (
            <span className="font-medium tabular-nums">
              {t("approval.position", { n: s.pendingApprovals.length })}
            </span>
          )}
        </div>

        <EnglishOriginals />
        <div className="flex min-h-0 flex-col gap-3 overflow-auto p-3.5">
          {/*
            The two words a reader takes in before the command: the risk level and the
            gate. Each is a word with a glyph, never a colour alone. The gate word is the
            only green on the sheet and means what green means everywhere in this design,
            *enforceably gated*; "cannot be stopped" carries a warning glyph instead.
          */}
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" data-testid="approval-risk">
              {t("approval.risk", { level: risk.level })}
            </Badge>
            <Badge
              variant="outline"
              className={stops ? "text-success" : undefined}
              data-testid="approval-gate"
            >
              {stops
                ? t("gate.stoppable")
                : request.unconfirmed
                  ? t("gate.unconfirmed")
                  : t("gate.unstoppable")}
            </Badge>
          </div>
          {/* One sentence, and which one is the whole difference the sheet exists to show.
              Neither is a hedge: a stoppable request really is held, and an
              observation really cannot be taken back. */}
          <p className="text-xs text-muted-foreground [text-wrap:pretty]">
            {stops
              ? t("approval.held")
              : request.interceptable
                ? reaches
                  ? t("gate.unconfirmed.why")
                  : t("approval.heldPast")
                : t("approval.observed")}
          </p>

          {/*
            The exact action, on the terminal well's own material, because a command quoted
            inside a card is terminal text. The caption's two halves are the label and the
            claim beside it: this box is *editable*, so what runs is what is in it when a
            decision is taken, and the string is the runtime's own, so a variable is shown
            as the variable and never as its contents.

            Still a textarea, and deliberately. `steprunner.ts` honours an edited command
            (it re-gates the new line and loops), so this is a live capability for a
            workflow or notebook step. It is read-only for an agent's request, whose runtime
            cannot be handed another command: the host refuses that edit (#153) and answers
            `once_only`, which `NOT_CONFIRMED` above reads, and nothing is decided.
          */}
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <label
                className="flex-none text-xs font-medium text-muted-foreground"
                htmlFor="approval-action"
              >
                {typedOn ? t("approval.typedOn.label", { host: typedOn }) : t("approval.action.label")}
              </label>
              <span className="text-xs text-muted-foreground [text-wrap:pretty]">
                {typedOn ? t("approval.typedOn.claim") : t("approval.action.claim")}
              </span>
            </div>
            {/* A textarea does not grow with what it holds, so a hidden copy in the same grid
                cell gives it the height of every wrapped row, at any width. The sheet scrolls. */}
            <div
              data-line={command}
              className="grid font-mono text-sm after:invisible after:border after:px-3 after:py-2.5 after:whitespace-pre-wrap after:content-[attr(data-line)_'_'] after:[grid-area:1/1] after:[overflow-wrap:anywhere]"
            >
              <textarea
                id="approval-action"
                data-testid="approval-action"
                className="w-full resize-none rounded-md border border-terminal-border bg-terminal px-3 py-2.5 font-mono text-sm text-terminal-foreground outline-none select-text [grid-area:1/1] [overflow-wrap:anywhere] focus-visible:ring-3 focus-visible:ring-ring/50"
                value={command}
                // An agent runs its own command, so an edited one could not be sent back:
                // read-only for every agent's request (one with a Thread), as the host
                // refuses the edit (#153). A step's line stays editable.
                readOnly={lineIsFixed}
                onChange={(e) => setEdited(e.target.value)}
                rows={2}
              />
            </div>
            {/* A box draws a zero-width or reordering character as nothing, so a line with
                one is written out again with each such character named. */}
            {visibleRuns(command, true).some((run) => typeof run !== "string") && (
              <div className="text-xs" data-testid="approval-action-written-out">
                <span className="text-muted-foreground">{t("approval.action.writtenOut")} </span>
                <Literal text={command} preserveNewlines />
              </div>
            )}
          </div>

          <CommandStages stages={request.stages} agent={request.actor} />

          {/* Characters that draw nothing make the line above read as another one (#530). */}
          {unseenIn(command).length > 0 && (
            <Notice testId="approval-unseen" role="alert">{t("approvalSheet.thisLineHoldsCharactersThat", { unseenIn: unseenIn(command).join(", ") })}</Notice>
          )}

          {/*
            The four facts: who asked, what it reaches, whether it can be stopped, and what
            is true afterwards. Every one is read off the request, and the reach row is the
            one that can answer "Tervin could not tell", which is a real state and not a gap.
          */}
          <dl className={FACTS}>
            <div className="contents">
              <dt className="text-muted-foreground">{t("approvalSheet.whoAsked")}</dt>
              <dd className="select-text" data-testid="approval-who">
                <Asker actor={request.actor} />
                {externalName(request.actor) !== undefined && (
                  <div className="text-muted-foreground" data-testid="approval-external-claim">
                    {t("approval.external.claim")}
                  </div>
                )}
              </dd>
            </div>
            <div className="contents">
              <dt className="text-muted-foreground">{t("approvalSheet.itReaches")}</dt>
              <dd className="select-text" data-testid="approval-reaches">
                {reachSentence(request)}
              </dd>
            </div>
            <div className="contents">
              <dt className="text-muted-foreground">{t("approvalSheet.stoppable")}</dt>
              <dd className={stops ? "text-success" : undefined}>
                {t(stops ? "approvalSheet.stoppable.yes" : request.unconfirmed ? "gate.unconfirmed" : "approvalSheet.stoppable.no")}
              </dd>
            </div>
            <div className="contents">
              <dt className="text-muted-foreground">{t("approval.answerable.label")}</dt>
              <dd data-testid="approval-answerable">
                {socketAnswers
                  ? t("approval.answerable.socket")
                  : t("approval.answerable.window")}
              </dd>
            </div>
            <div className="contents">
              <dt className="text-muted-foreground">{t("approvalSheet.afterwards")}</dt>
              <dd>{t("approvalSheet.tervinCannotUndoItYour")}</dd>
            </div>
          </dl>

          <EditImpact request={request} />

          {/*
            Where it will run, each with a word in front of it. A tooltip is not a label:
            these strings decide whether an approval is about *this* machine and *this*
            directory, and a path with no word in front of it is a path somebody reads as
            the project they are in, which is exactly the mistake a gate exists to prevent.
          */}
          <dl className={FACTS}>
            <div className="contents">
              <dt className="text-muted-foreground">{t("approvalSheet.workingDirectory")}</dt>
              <dd className="font-mono select-text">{request.cwd}</dd>
            </div>
            <div className="contents">
              <dt className="text-muted-foreground">{t("approvalSheet.host")}</dt>
              <dd className="font-mono select-text">{request.host || t("host.unknown")}</dd>
            </div>
          </dl>

          <Section title={t("approval.section.why")}>
            <div id="approval-reason" className="select-text">
              {request.reason}
            </div>
            {/* The request's own reason is drawn above, and Tervin Rules' first finding is
                frequently the same string, so the section printed one sentence twice. */}
            {risk.reasons
              .filter((r) => r !== request.reason)
              .map((r) => (
                <div key={r} className="text-xs text-muted-foreground">
                  · <Runs text={r} />
                </div>
              ))}
          </Section>

          {risk.categories.length > 0 && (
            <Section title={t("approval.section.affects")}>
              <div className="flex flex-wrap gap-1">
                {risk.categories.map((c) => (
                  <Badge key={c} variant="outline">
                    {c.replace(/_/g, " ")}
                  </Badge>
                ))}
              </div>
            </Section>
          )}

          {risk.side_effects.length > 0 && (
            <Section title={t("approval.section.sideEffects")}>
              {risk.side_effects.map((r) => (
                <div key={r} className="text-xs text-muted-foreground select-text">→ {r}</div>
              ))}
            </Section>
          )}

          {/*
            Where the command is pointed, which the risk level cannot say. `rm -rf` in the
            worktree an agent was handed and the same line two directories up score
            identically, and they are not the same question.

            The widenings come *first* and are not conditional on there being any paths:
            they are the reasons the list below is a floor rather than a ceiling. A radius
            with widenings and no paths still draws, because "Tervin could not tell where
            this points" is the most important thing on the sheet when it is true.

            No counts anywhere: `BlastRadius` carries no number, because a file count
            Tervin cannot support from a string is false precision.
          */}
          {blast && (blast.named.length > 0 || blast.widenings.length > 0) && (
            <Section title={t("approval.section.pointed")}>
              {/* Only when it is true: a line that appears on every approval is a line
                  nobody reads by the third one. */}
              {leavesTheWorktree(blast) && (
                <div
                  className="flex items-start gap-1.5 text-xs"
                  data-testid="approval-leaves-worktree"
                >
                  <TriangleAlert aria-hidden className="mt-px size-3.5 flex-none" />
                  {t("approval.leavesWorktree")}
                </div>
              )}
              {blast.widenings.map((w, i) => (
                <div
                  key={`${w.kind}-${i}`}
                  className="text-xs text-muted-foreground"
                  data-testid={`approval-widening-${w.kind}`}
                >
                  {wideningSentence(w)}
                </div>
              ))}
              {blast.named.length > 0 && (
                <dl
                  className={`${FACTS} ${blast.widenings.length > 0 ? "mt-2" : ""}`}
                  data-testid="approval-blast-paths"
                >
                  {blast.named.map((path, i) => (
                    <div key={`${path.resolved}-${i}`} className="contents">
                      {/* As written, because that is the line the person is reading; the
                          resolved form is the second line of the `dd`. */}
                      <dt className="font-mono text-muted-foreground select-text">{path.text}</dt>
                      <dd className="select-text">
                        {/* Outside the worktree is a warning, said with a glyph and the
                            reach's own words; inside is drawn quietly. */}
                        {path.reach === "inside_worktree" ? (
                          <span className="text-muted-foreground">{REACH_LABEL[path.reach]}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1" data-reach="outside">
                            <TriangleAlert aria-hidden className="size-3.5 flex-none" />
                            {REACH_LABEL[path.reach]}
                          </span>
                        )}
                        <div className="font-mono text-muted-foreground select-text">
                          {path.resolved}
                        </div>
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </Section>
          )}

          <ScanNotice request={request} />

          <RaiseTokenLimit request={request} />

          {/* Answering will be recorded and will not reach the attempt that has already
              gone. Not a countdown and not a disabled button: the decision is still worth
              taking (it is recorded, a standing grant is created if one was asked for, and
              the agent's retry meets it), so the row states what the answer will and will
              not do and leaves the buttons alone. */}
          {!reaches && (
            <p className="max-w-[76ch] text-xs" data-testid="approval-too-late">
              <strong>{t("approval.tooLate.lead")}</strong> {t("approval.tooLate.rest")}
            </p>
          )}

          {/* The honesty disclosure. Every clause is a claim and every clause stays. */}
          {!request.interceptable && (
            <Notice>
              <strong>{t("approval.cannotStop.lead")}</strong> {t("approval.cannotStop.rest")}
            </Notice>
          )}

          {risk.matched_rule && (
            <p className="text-xs text-muted-foreground">
              {t("approval.matchedRule", { rule: risk.matched_rule })}
            </p>
          )}

          {/* Nothing was decided, and the button is about to look as though it did nothing
              at all. `alert` rather than `status`: focus stays on the button that was
              pressed and this is inserted above the footer, so without a live region a
              screen-reader user would not hear that the action has not run. */}
          {notConfirmed && (
            <Notice testId="approval-not-confirmed" role="alert">
              {notConfirmed}
            </Notice>
          )}
        </div>

        {/*
          The decisions, outside the scroll box so they never move off a long request. The
          refusal comes first and is the one primary: refusing is the *safe* answer here, so
          the keyboard reaches it before any grant. Every grant word branches on
          `interceptable`: a standing "Allow" over an action Tervin has said it cannot block
          is the untruth this file exists to refuse.
        */}
        <div className="flex flex-none flex-wrap items-center gap-2 border-t px-3.5 py-3">
          {/* "Don't run it" says what the press writes; "Record a refusal" is its twin for
              an action Tervin only watched go past, because a promise not to run something
              that has already run is the untruth this file exists to refuse. */}
          <Button
            size="lg"
            className="px-4"
            data-testid="approval-deny"
            disabled={busy}
            onClick={() => void resolve({ outcome: "deny", reason: "Denied by the user." })}
          >
            {attach
              ? t("approval.refuseAttach")
              : request.interceptable
                ? t("approval.dontRun")
                : t("approval.recordRefusal")}
          </Button>
          {/* Only where a refusal refuses: a rule cannot stop what Tervin only watches. And
              not over an edit, because the rule is for the line that was asked about. */}
          {request.interceptable && !request.unconfirmed && command === request.action && (
            <Button
              size="lg"
              variant="outline"
              className="px-4"
              data-testid="approval-always-deny"
              title={t("approval.alwaysDeny.why")}
              disabled={busy}
              onClick={() => void resolve("always deny")}
            >
              {t("approval.alwaysDeny")}
            </Button>
          )}

          {/*
            Not a decision: the request stays pending, the action stays blocked, and the
            agent goes on waiting. It moves the question to the other surface that can
            answer it, because this sheet covers the window and two answering surfaces
            cannot both be on screen. Closing the inspector, or walking off Agents, brings
            the sheet straight back, because its visibility is derived rather than stored.

            The label, the tooltip, the test id and the writes are all chosen off the one
            answer `deferralTarget` gave, so they cannot disagree about where the question
            went. Absent, rather than disabled, when the request has nowhere to go.
          */}
          {moveTo && (
            <Button
              variant="ghost"
              size="lg"
              data-testid={moveTo === "queue" ? "approval-to-queue" : "approval-to-inspector"}
              disabled={busy}
              title={
                request.unconfirmed
                  ? t("approval.defer.waits", { where: WHERE[moveTo] })
                  : request.interceptable
                  ? t("approval.defer.held", { where: WHERE[moveTo] })
                  : t("approval.defer.observed", { where: WHERE[moveTo] })
              }
              onClick={() => {
                // One write for the queue, because `setInspectorOpen` persists: opening a
                // column that is not drawn on Agents would record a preference the user
                // never expressed. `inspectorSubjectId` holds the panel on a deferred
                // request's Thread, so nothing here pins it.
                if (moveTo === "inspector") s.setInspectorOpen(true);
                s.deferApproval(requestId);
              }}
            >
              {t("approval.defer.label", { where: WHERE[moveTo] })}
            </Button>
          )}
          {/* Six controls go dead at once while a decision is on its way to the rules
              engine, and a silent disabled control is an instant reject. `status` and not
              `alert`: this is progress rather than an outcome. */}
          {busy && (
            <span
              className="text-xs text-muted-foreground"
              role="status"
              data-testid="approval-deciding"
            >
              {t("approval.deciding")}
            </span>
          )}

          <span className="flex-1" />

          {edited !== null && edited !== request.action && !lineIsFixed ? (
            <Button
              size="lg"
              variant="outline"
              className="px-4"
              disabled={busy}
              // What the press really reaches, said before it is pressed: only a step's
              // request is editable, and `steprunner.ts` puts the edit back through the gate.
              title={t("approval.edit.why")}
              onClick={() => void resolve({ outcome: "edit_and_run", command: edited })}
            >
              {t("approval.edit.label")}
            </Button>
          ) : (
            <>
              <Button
                size="lg"
                variant="outline"
                className="px-4"
                data-testid="approval-allow-once"
                disabled={busy}
                onClick={() => void resolve({ outcome: "approve", scope: { scope: "once" } })}
              >
                {attach
                  ? t("approval.attachOnce")
                  : request.interceptable
                    ? t("approval.allowOnce")
                    : t("approval.acknowledge")}
              </Button>
              {request.available_scopes.some((sc) => sc.scope === "task") && (
                <Button
                  size="lg"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    const scope = request.available_scopes.find((sc) => sc.scope === "task");
                    void resolve({ outcome: "approve", scope });
                  }}
                >
                  {request.interceptable
                    ? t("approval.allowTask")
                    : t("approval.acknowledgeTask")}
                </Button>
              )}
              {request.available_scopes.some((sc) => sc.scope === "workspace") && (
                <Button
                  size="lg"
                  variant="outline"
                  data-testid="approval-approve-workspace"
                  disabled={busy}
                  title={t("approval.workspace.why")}
                  onClick={() =>
                    void resolve({ outcome: "approve", scope: { scope: "workspace" } })
                  }
                >
                  {request.interceptable
                    ? t("approval.allowWorkspace")
                    : t("approval.acknowledgeWorkspace")}
                </Button>
              )}
            </>
          )}

          {request.once_only === true && (
            <span className="text-xs text-muted-foreground" data-testid="approval-once-only">
              {typedOn
                ? t("approval.typedOn.onceOnly", { host: typedOn })
                : externalName(request.actor) !== undefined
                  ? t("approval.external.onceOnly")
                  : t("approval.onceOnly")}
            </span>
          )}
        </div>

        {/*
          The last line on the sheet. Both halves are load-bearing: a decision here is a row
          somebody can read afterwards with a name on it, and a grant covers the identical
          action only, so allowing it does not widen to the program. The `rm -rf /` is deliberately the most
          alarming line anybody could imagine granting, because that is the fear the
          sentence is answering.
        */}
        <p className="flex-none px-3.5 pb-3 text-xs text-muted-foreground [text-wrap:pretty]">
          {/* Filled in, not left standing: `EnglishOriginals` finds the sentence by its whole text. */}
          {withNodes(t("approvalSheet.yourDecisionIsLogged", { asked: "rm -rf ./build", other: "rm -rf /" }), {
            "rm -rf ./build": <code className="font-mono whitespace-nowrap">rm -rf ./build</code>,
            "rm -rf /": <code className="font-mono whitespace-nowrap">rm -rf /</code>,
          })}
        </p>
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
 * - **Not a command.** The host computes a radius only for an `ActionKind::Command`, because
 *   `blast_radius` reads a command line and `Write {"file_path":"…"}` is not one. So this
 *   is "not a command line", not "reaches nothing" — an absence nothing measured. It is
 *   read off `kind`, because for anything else the host sends an empty radius.
 * - **Widenings and no named path.** A line made entirely of substitutions. Tervin could
 *   not tell where it points, which is the most important thing on the sheet when it is
 *   true and the thing a summary is most tempted to round off to "nothing".
 *
 * No counts anywhere and none available to add: `BlastRadius` carries no number, because
 * a file count Tervin cannot support from a string is the false precision that makes
 * somebody stop reading. `leavesTheWorktree` is the same predicate the amber line below
 * uses, so the summary and the detail cannot disagree.
 */
export function reachSentence({ kind, blast }: Pick<ApprovalRequest, "kind" | "blast">): string {
  if (blast === undefined || kind !== "command") {
    return t("approvalSheet.tervinDidNotWorkThis");
  }
  if (blast.named.length === 0) {
    return blast.widenings.length > 0
      ? t("approvalSheet.tervinCouldNotTellThe")
      : t("approvalSheet.nothingThisBuildCouldName");
  }
  // No "they are listed below" on either arm: the section that lists them is the next
  // thing on the sheet, and a pointer at something already in view is furniture.
  return leavesTheWorktree(blast)
    ? t("approvalSheet.pathsOutsideTheCopyOf")
    : t("approvalSheet.pathsInsideTheCopyOf");
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="text-xs font-medium text-muted-foreground">{title}</div>
      {children}
    </div>
  );
}

/** A statement about the request that is not a decision: the warning glyph and its words. */
function Notice({
  children,
  testId,
  role,
}: {
  children: React.ReactNode;
  testId?: string;
  role?: "alert";
}) {
  return (
    <div
      data-testid={testId}
      role={role}
      className="flex items-start gap-2 rounded-lg border p-3 text-xs select-text"
    >
      <TriangleAlert aria-hidden className="mt-px size-3.5 flex-none" />
      <div>{children}</div>
    </div>
  );
}
