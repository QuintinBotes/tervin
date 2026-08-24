/**
 * The Plan surface.
 *
 * A plan is the one moment where a user can change what an agent is about to do
 * while it is still cheap — before any file is written. So it is a real surface
 * with its own column, not a paragraph inside a chat log.
 *
 * The plan shown here is reconstructed from the Thread's own `plan.proposed`
 * events rather than stored separately. That matters: the event stream is
 * append-only and provider-neutral, so the plan a user sees is exactly what the
 * runtime said, and a superseded plan is a new event rather than an edit of an
 * old one. Reviewing a plan that had been quietly rewritten would be worse than
 * having no plan view.
 *
 * Steps can be reordered, edited and skipped locally. Those edits are *proposals
 * back to the agent* — Tervin cannot make a runtime follow a reordered plan, so
 * the panel says so rather than implying it has taken control.
 */

import { useEffect, useMemo, useState } from "react";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { deckGroup, threadStatus } from "../lib/threadstate";
import { TwoColumn } from "../App";
import { Shortcut } from "./Shortcut";
import { applyStepsToMarkdown, stepsFromMarkdown } from "../lib/plansteps";

interface Step {
  /** Index in the plan as the agent stated it. */
  index: number;
  description: string;
  touches: string[];
  skipped: boolean;
}

/**
 * The step ordinal's column: a floor rather than a fixed width, and in the interface
 * face rather than the terminal's.
 *
 * It was `width: 18` on a `.mono` span, which is two things spec 20.10.3 refuses in one
 * declaration. `.mono` is `--font-mono` — the *terminal's* face, which a user picks in
 * Settings — so no measurement of a bundled file says whether the number fits; and a
 * fixed width with no `overflow` rule does not clip, it paints the overflow across
 * whatever is beside it. Three digits in the widest face the picker offers is over 24px,
 * so a plan with a hundred steps drew its ordinal into the row's own left border.
 *
 * A floor cannot clip, which is why this is `minWidth` and not `width`: a four-digit
 * ordinal widens its row instead of overrunning it. What the number buys is alignment —
 * every ordinal Tervin can draw for a plan a person would review fits inside it, so the
 * descriptions all start on one edge. `design/columns.test.ts` measures three digits at
 * `--text-meta` in the bundled Plex Sans against it.
 */
const STEP_COLUMN = 22;

/**
 * The plan exactly as the agent wrote it, at the one treatment this surface gives it.
 *
 * Drawn twice — in the list when the parser recognised no steps, and in the detail
 * column beside a step it did — and the two had drifted into two different things. The
 * detail one was a slab at `--radius-control`, which is a *button's* corner on a block
 * of text: the rung-by-proximity mistake spec 20.10.3 corrected on `.permission-card`,
 * and the product's other four quoted blocks (`MarkdownView`, `SavedCommands`, the
 * Notebook) are all at `--radius-md`, the inner-card rung. The list one wore no class at
 * all, so it inherited nothing: a bare `<pre>` matches the `monospace` generic exactly,
 * which makes a WebView fall back to *its* default fixed font at *its* default fixed
 * size rather than to anything in this design system. It was the only `<pre>` in the
 * product without `.mono` on it, and the one string in this surface drawn in a face
 * nobody chose.
 *
 * `--text-body` and not `--font-mono-size`. The detail block read the latter, which is
 * the terminal's own size — `⌘=` moves it between 9 and 32 — so zooming a terminal pane
 * resized an agent's prose in a chrome panel. That coupling is right for captured output
 * (`BlocksPanel`) and for a command echoed back to you (`TerminalPane`); a plan is
 * neither. It is the same defect spec 20.10.4 took off the diff's sign column.
 *
 * Colour stays at the call site: in the list this is the plan itself and in the detail
 * column it is a reference beside the step, and a rule cannot carry a value that changes
 * with the role.
 */
const RAW_PLAN: React.CSSProperties = {
  margin: 0,
  padding: "var(--sp-4)",
  background: "var(--tervin-bg)",
  border: "1px solid var(--tervin-line)",
  borderRadius: "var(--radius-md)",
  fontSize: "var(--text-body)",
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
};

export function PlanSurface({ narrow }: { narrow: boolean }) {
  const s = useWorkspace();
  const thread = s.activeThreadId ? s.threads[s.activeThreadId] : null;

  // The latest plan the agent proposed. Append-only history means "latest" is the
  // last event, never a mutated record.
  const proposed = useMemo(() => {
    if (!thread) return null;
    for (let i = thread.events.length - 1; i >= 0; i--) {
      const event = thread.events[i]!;
      if (event.payload.type === "plan.proposed") {
        const payload = event.payload as {
          steps?: { description: string; touches?: string[] }[];
          raw_text?: string | null;
        };
        // The file it was written to, where there is one. The plans-directory route
        // links the event to the file it observed being written — so the plan on this
        // surface and the document on disk are the same thing, and the surface can
        // hand a reader to it rather than leaving prose it cannot render or edit.
        // `ExitPlanMode` carries no file, and this is null there.
        const file = event.links.find(
          (link) => (link as { target?: string }).target === "file",
        ) as { path?: string } | undefined;
        return {
          at: event.ts,
          steps: payload.steps ?? [],
          rawText: payload.raw_text ?? null,
          path: typeof file?.path === "string" ? file.path : null,
        };
      }
    }
    return null;
  }, [thread]);

  /**
   * The launch mode that starts a Thread in planning, if this runtime declares one.
   *
   * Read from the adapter's own launch options — the very list `LaunchPickers` builds
   * the Start mode select from — so this surface can only name a control the composer
   * actually draws. `plan_mode` is the wrong thing to read for that: it says what the
   * runtime can do, not whether anything can ask it to. Codex is where the two come
   * apart, and it is why this exists.
   *
   * `value === "plan"` is the string the adapter passes to the runtime verbatim. A
   * runtime spelling it otherwise declares no plan mode here and the offer is withheld,
   * which is the safe direction: withholding a route costs a reader one search, and
   * offering one costs them a hunt for a control that is not on screen.
   */
  const planLaunchMode =
    (thread ? s.agents?.launch_options[thread.runtimeId]?.modes : undefined)?.find(
      (mode) => mode.value === "plan",
    ) ?? null;

  const [steps, setSteps] = useState<Step[]>([]);
  /**
   * The reader's own edit of a document plan, and whether they have taken steps out.
   *
   * Both start empty and stay empty until asked for, which is the whole of the
   * distinction the adapter's refusal is about: the agent wrote prose, and any structure
   * over it is the reader's. `draft` is `null` until the text is touched, so an untouched
   * plan is shown as written rather than as a copy of itself.
   */
  const [draft, setDraft] = useState<string | null>(null);
  const [tookSteps, setTookSteps] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [selected, setSelected] = useState(0);
  const [dragging, setDragging] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  // Reset local edits whenever the agent proposes a new plan: keeping stale edits
  // over a superseded plan would show a plan nobody proposed.
  useEffect(() => {
    setSteps(
      (proposed?.steps ?? []).map((step, index) => ({
        index,
        description: step.description,
        touches: step.touches ?? [],
        skipped: false,
      })),
    );
    setSelected(0);
    // A new plan supersedes the reader's edit of the old one, for the reason the steps
    // are reset: keeping it would show one plan's revision over another plan's text.
    setDraft(null);
    setTookSteps(false);
    // Keyed on *which plan*, never on `proposed`'s object identity.
    //
    // `proposed` is a `useMemo` over `thread`, and `thread` is a fresh object on every
    // store update — a 1500ms `threadInfo` poll is enough. So this ran perhaps once a
    // second and threw away the reader's work each time: extract the steps, reorder one,
    // and the surface was back to an unextracted document. Reported as "it's like a
    // weird reset". The timestamp is the plan's own identity: a superseding plan has a
    // later one, and a re-render has the same one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposed?.at]);

  /**
   * Whether this plan is a document rather than a list of steps.
   *
   * The two routes a plan arrives by produce different shapes and the surface has to
   * stop pretending otherwise. `ExitPlanMode` carries steps. A plan the agent *writes*
   * — into the runtime's plans directory, which is the route that works from a Thread
   * not started in plan mode — is markdown, and `plan.proposed` deliberately carries no
   * steps for it, because splitting the prose would attribute a structure the agent did
   * not state. Every step affordance is furniture over that one, and each one drawn
   * anyway is a control that cannot act.
   */
  const documentPlan = Boolean(proposed && !tookSteps && proposed.rawText);
  /** The plan as it stands: the agent's text, or the reader's edit of it. */
  const planText = draft ?? proposed?.rawText ?? "";

  /**
   * What a new Thread would be asked to do.
   *
   * The document where there is one, and the reader's own ordering where they took steps
   * out — skipped steps left out, because skipping one and then handing over the full
   * list is the surface disagreeing with itself.
   */
  const planForNewThread =
    steps.length > 0
      ? steps
          .filter((step) => !step.skipped)
          .map((step, i) => `${i + 1}. ${step.description}`)
          .join("\n")
      : planText;
  /**
   * Steps a reader *could* take out of this document, if it numbered its work.
   *
   * Offered rather than applied. Empty for a plan written as prose, and that is the
   * common answer — `lib/plansteps.ts` refuses to read headings as steps, because
   * "Context" and "Open question" are not things to do in order.
   */
  const availableSteps = useMemo(
    () => (documentPlan ? stepsFromMarkdown(planText) : []),
    [documentPlan, planText],
  );

  const revision = proposed
    ? `proposed ${new Date(proposed.at).toLocaleTimeString([], { hour12: false })}`
    : "";

  // **Above every early return, because this is a hook.**
  //
  // It sat below them and crashed the workspace on the first render that took one:
  // "Rendered more hooks than during the previous render". React counts hooks by call
  // order, so a `useEffect` after a conditional `return` is a different count on the
  // renders that return early — and this surface returns early twice, for no Thread and
  // for no plan.
  //
  // What it does: keep the document and the steps taken out of it saying the same thing.
  // They must not drift — the document is what "Run it in a new Thread" hands over, so a
  // list left in the old order would decide what actually ran. Only where the steps came
  // *from* a document; a plan that arrived as steps from `ExitPlanMode` has no prose to
  // keep in step with.
  useEffect(() => {
    if (!tookSteps || steps.length === 0) return;
    const source = draft ?? proposed?.rawText;
    if (!source) return;
    const rewritten = applyStepsToMarkdown(
      source,
      steps.filter((step) => !step.skipped).map((step) => step.description),
    );
    if (rewritten !== source) setDraft(rewritten);
    // `draft` is written here and read here, and adding it re-runs on its own write.
    // `proposed?.at` for the reason the reset above uses it: `proposed` is rebuilt on
    // every store update, and this effect must run when the *steps* move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steps, tookSteps, proposed?.at]);

  if (!thread) {
    return (
      // Centred as a block, because this is the whole of the surface rather than a
      // panel's missing rows. `.empty-surface` carries the argument.
      <div className="empty-surface">
        <div className="empty">
          No Thread selected.{" "}
          <Shortcut action="surface.agents" otherwise="The surface switcher above" /> opens
          Agents, where a Thread starts; when the agent proposes a plan it appears here,
          with every step and the files it expects to touch, before anything is written.
        </div>
      </div>
    );
  }

  if (!proposed) {
    return (
      <div className="empty-surface">
        <div className="empty">
        {/* Not "<title> has not proposed a plan": a title is derived from the first
            prompt, so it is arbitrary user text and reads as gibberish mid-sentence.
            The Thread is already named in the header above this panel. */}
        This Thread has not proposed a plan.
        {thread.capabilities?.plan_mode.level === "supported" ? (
          <>
            {" "}
            This runtime supports plan mode, but a plan only appears if the Thread
            was <strong>started</strong> in it: an agent proposes one by calling
            `ExitPlanMode`, and it only does that when planning was the mode it
            began with. Switching mode now will not produce one.
            {/* Offered only where the composer really draws the control — see
                `planLaunchMode`. Written out here rather than shared with the arm
                below, because `empty.dom.test.tsx` reads the routes an empty state
                offers out of this block's own source: a `<Shortcut>` behind a
                function is one that scan cannot see. */}
            {planLaunchMode && (
              <>
                {" "}
                <Shortcut action="thread.new" otherwise="New Thread on the Agents surface" />{" "}
                starts one; set <strong>Start mode: {planLaunchMode.label}</strong> in
                the composer before sending it.
              </>
            )}
          </>
        ) : thread.capabilities?.plan_mode.level === "partial" ? (
          /* The arm that stops this surface lying about a conditional capability.
             `Partial` used to fall through to "does not report plans", which is
             false for a runtime with two working routes and a condition on each —
             and the condition is exactly what a reader waiting for a plan needs.
             So the note is printed verbatim, which is what `Partial` means, and the
             one route a user can act on now is offered under it — where there is
             one, which `planLaunchMode` and not this level decides. */
          <>
            {" "}
            {thread.capabilities.plan_mode.note}
            {planLaunchMode && (
              <>
                {" "}
                <Shortcut action="thread.new" otherwise="New Thread on the Agents surface" />{" "}
                starts a Thread that can propose one directly; set{" "}
                <strong>Start mode: {planLaunchMode.label}</strong> in the composer
                before sending it.
              </>
            )}
          </>
        ) : (
          <>
            {" "}
            This runtime does not report plans
            {thread.capabilities?.plan_mode.level === "unsupported" &&
            "reason" in thread.capabilities.plan_mode
              ? `: ${thread.capabilities.plan_mode.reason}`
              : "."}
          </>
        )}
      </div>
      </div>
    );
  }

  /** Move a step, which is a proposal back to the agent rather than a command. */
  function reorder(from: number, to: number) {
    if (from === to) return;
    setSteps((current) => {
      const next = [...current];
      const [moved] = next.splice(from, 1);
      if (moved) next.splice(to, 0, moved);
      return next;
    });
  }

  /**
   * Keep the document and the steps taken out of it saying the same thing.
   *
   * They must not drift. Reorder three steps, look back at the document, and a list in
   * the old order is the surface disagreeing with itself — and the document is what
   * "Run it in a new Thread" hands over, so the disagreement would decide what ran.
   *
   * Only where the steps came *from* a document. A plan that arrived as steps from
   * `ExitPlanMode` has no prose to keep in step with.
   */
  const edited =
    steps.some((step, i) => step.index !== i) ||
    steps.some((step) => step.skipped) ||
    // A document plan is revised by editing its text, not only by moving steps. Without
    // this, `Send revised plan` could never enable for one — which is what made the
    // whole surface read-only for the route that produces most plans.
    (draft !== null && draft !== proposed?.rawText);

  // Bound outside the closure: a hoisted function body does not keep the
  // narrowing from the early returns above.
  const live = thread;

  async function sendRevision() {
    if (!live.info?.running) return;
    setBusy(true);
    try {
      // A document plan's revision is the document. Renumbering prose into a list would
      // send back something the reader never wrote, and the whole point of the edit is
      // that the text is theirs.
      if (documentPlan) {
        await api.threadSend(
          live.id,
          `Revised plan. Please follow this:\n\n${planText.trim()}`,
          [],
        );
        return;
      }
      const body = steps
        .filter((step) => !step.skipped)
        .map((step, i) => `${i + 1}. ${step.description}`)
        .join("\n");
      const skipped = steps.filter((step) => step.skipped).map((step) => step.description);

      await api.threadSend(
        live.id,
        [
          "Revised plan. Please follow this order:",
          body,
          skipped.length > 0 ? `\nSkip: ${skipped.join("; ")}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        [],
      );
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  /**
   * Tell the agent to proceed as planned.
   *
   * Plan mode stops the agent and waits, and until now nothing in this surface
   * said so or offered a way to release it. The only control sent a *revision* and
   * was disabled until a step had been edited, so agreeing with a plan left you
   * with no button at all and no indication that the Thread was blocked on you.
   *
   * Sent as a turn rather than as a protocol approval, because that is what the
   * runtime is actually waiting for and it keeps the record honest: the transcript
   * shows what was said, not an approval Tervin invented.
   */
  async function approve() {
    const live = s.activeThreadId ? s.threads[s.activeThreadId] : null;
    if (!live?.info?.running) return;
    setBusy(true);
    try {
      await api.threadSend(live.id, "Approved. Go ahead with this plan.", []);
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  /**
   * Whether the agent has actually stopped and is waiting on this plan.
   *
   * `running` is not the question. A Thread that proposed a plan and then carried
   * on editing is running *and* past the decision, so "Approve and continue" sent
   * a turn into a live run and appeared to do nothing — which is exactly what was
   * reported. Plan mode stops the agent, and that stop is the state to test.
   */
  const awaitingDecision =
    thread.info?.running === true && thread.state === "waiting_for_permission";

  /**
   * Whether the agent is doing anything, read off the same grouping every other
   * surface reads it off.
   *
   * `running` cannot answer it. Claude Code's session is one long-lived process, so
   * `running` stays true between turns and an idle Thread looked busy. It became the
   * common case with the plan-file route: that plan arrives under `Planning`, the turn
   * then ends at `Completed`, and the surface told every reader of every such plan that
   * "the agent has moved on and is working" while the agent sat waiting for them to
   * read it. `deckGroup` is where "is working" is decided for the Deck's headings and
   * the top bar's counts, and a fourth answer here is how those three disagree.
   */
  const working = deckGroup(thread.state) === "working";

  // Why the two controls below can or cannot act. Both arms that mention revising say
  // "the steps", and a plan written as a document has none — `edited` only becomes true
  // when a step is moved or skipped, so on those plans "Send revised plan" can never
  // enable and a sentence offering it is describing a control that is not there.
  const guidance = !thread.info?.running
    ? // Not "kept as a record", which was read as "and that is all you can do with it".
      // The Thread is gone and the plan is not: it is a document, and a new Thread can be
      // given it. Reported as "I still want to go back to a plan and execute it later".
      "This Thread has ended, so nothing can be sent back to it. The plan can still be run — edit it here and start a new Thread with it."
    : awaitingDecision
      ? documentPlan
        ? "The agent is waiting. Approve it, or edit the file above and tell the agent to re-read it."
        : "The agent is waiting. Approve, revise the steps, or hand off from the Thread header."
      : working
        ? "The agent has moved on from this plan and is working. Nothing to approve."
        : documentPlan
          ? "The agent has stopped and nothing here is gated. This plan is a document, so there are no steps to revise — edit the file above instead."
          : "The agent has stopped and nothing here is gated. Revising the steps sends them back as a prompt.";

  const active = steps[selected];
  // The same value the Deck row, the Thread header and the status rail draw. A plan
  // is read while a decision is pending, so a stale chip here would be a stale answer
  // to the question the surface exists to ask.
  const status = threadStatus(thread, s.pendingApprovals);

  return (
    <TwoColumn
      narrow={narrow}
      listLabel="Steps"
      leftWidth={s.listColumnWidth}
      onResize={s.setListColumnWidth}
      left={
        <div className="col" style={{ minHeight: 0, width: "100%" }}>
          <div className="panel-header">
            <span className="truncate grow" style={{ fontSize: "var(--text-control)" }}>
              {thread.title}
            </span>
            <span className="meta tabular">{revision}</span>
            {/* Amber or teal, as this chip has always mapped it, and `base.css`
                defines no `chip-muted` — an idle Thread would otherwise lose its
                outline entirely. Preserved rather than revisited: narrowing five
                tones to two is a design decision, not a consequence of moving the
                derivation out of the shell. */}
            <span
              className={`chip chip-${status.tone === "amber" ? "amber" : "teal"}`}
              data-testid="plan-thread-state"
              title={status.note ?? undefined}
            >
              {status.label}
              {!status.enforceable && " · observed"}
            </span>
          </div>

          <div
            className="grow"
            style={
              documentPlan
                ? // A document plan *is* this column: one editable box, and the box
                  // scrolls rather than the panel. So the panel becomes a flex column
                  // with its overflow hidden, which is what gives the box a definite
                  // height to fill. Left as a scroller it had none — a `flex: 1` child
                  // inside `overflow: auto` resolves against content, so the textarea
                  // collapsed to its first two lines with the rest of the panel empty
                  // under it.
                  {
                    overflow: "hidden",
                    minHeight: 0,
                    display: "flex",
                    flexDirection: "column",
                  }
                : { overflow: "auto", minHeight: 0 }
            }
          >
            {/* The agent wrote a plan; the parser only recognises bullets and
                numbered lines. When it recognises none, the panel used to render
                nothing at all — an empty column under a heading saying a plan had
                been proposed. Showing the text as written is strictly better than
                showing that the parse failed. */}
            {documentPlan && (
              // Fills the column. The document *is* the surface for this kind of plan —
              // there are no step rows under it and the step column beside it has nothing
              // to show — so a box with a fixed height left the rest of the panel empty
              // and made a long plan a keyhole. `minHeight: 0` because a flex child will
              // not shrink below its content without it, which is what lets the textarea
              // scroll instead of pushing the buttons off the bottom.
              <div
                className="col grow"
                style={{ gap: "var(--sp-2)", padding: "var(--sp-3)", minHeight: 0 }}
              >
                <span className="meta">
                  This plan is a document rather than a list of steps, so there is
                  nothing here to reorder or skip. It is shown below as the agent wrote
                  it — markdown, unrendered, because the source is what was written.
                </span>
                {/* The two things a reader wants next, and neither was reachable: the
                    prose was drawn as source with no way to read it laid out, and both
                    decision buttons are for step plans — `edited` only ever becomes true
                    when a step is moved or skipped, so "Send revised plan" could never
                    enable for a plan with no steps. Reported as both: "this is rendered
                    as a markdown" and "I also cannot edit the plan from here".

                    A plan written to disk *is* a file, so the routes are the file's.
                    Rendering reuses the viewer the product already has rather than a
                    second renderer on this surface, and editing is the file being
                    edited — which is also what the agent will re-read. */}
                <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
                  {proposed.path && (
                    <button
                      className="btn btn-xs"
                      data-testid="plan-open-rendered"
                      onClick={() => s.setMarkdownFile(proposed.path!)}
                      title="Read it laid out, in Tervin's markdown view"
                    >
                      Read it rendered
                    </button>
                  )}
                  {/* Taking the steps out, offered only where the plan numbered its work.
                      This is the reader's structure and the label says so — the agent
                      wrote prose, and `lib/plansteps.ts` refuses to read headings as
                      steps rather than inventing an order nobody stated. Where a plan
                      numbered nothing, no control appears, which is the honest answer. */}
                  {availableSteps.length > 0 && (
                    <button
                      className="btn btn-xs"
                      data-testid="plan-take-steps"
                      title={`Turn the ${availableSteps.length} numbered items into steps you can reorder and skip. They become your revision, not the agent's plan.`}
                      onClick={() => {
                        setSteps(
                          availableSteps.map((description, index) => ({
                            index,
                            description,
                            touches: [],
                            skipped: false,
                          })),
                        );
                        setSelected(0);
                        setTookSteps(true);
                      }}
                    >
                      Take out its {availableSteps.length} steps
                    </button>
                  )}
                  {/* Writing the revision back to the agent's own file.
                      The surface's copy and the file were two documents the moment the
                      first edit landed, and the file is the one that outlives the
                      window — so a reorder that never reaches it is a reorder that is
                      lost. Explicit rather than automatic: this overwrites what the
                      agent wrote, and a save that happened on every keystroke would be
                      Tervin editing an agent's record without being asked. */}
                  {proposed.path && (
                    <button
                      className="btn btn-xs"
                      data-testid="plan-save-file"
                      disabled={savingPlan || planText === proposed.rawText}
                      title={
                        planText === proposed.rawText
                          ? "Nothing has been changed yet"
                          : `Write this back to ${proposed.path}, replacing what the agent wrote`
                      }
                      onClick={() => {
                        setSavingPlan(true);
                        void api
                          .planSave(thread.id, planText)
                          .then((written) => s.pushNotice(`Plan saved to ${written}.`))
                          .catch((e) => s.pushNotice(describeError(e)))
                          .finally(() => setSavingPlan(false));
                      }}
                    >
                      {savingPlan ? "Saving…" : "Save to the file"}
                    </button>
                  )}
                  {proposed.path && (
                    <span className="meta truncate grow selectable" title={proposed.path}>
                      On disk at <span className="mono">{proposed.path}</span>
                    </span>
                  )}
                </div>
                {/* The document, editable. It was a `<pre>`, which is the right shape for
                    something you may only read and the wrong one for a plan you are about
                    to send back — reported as "I also cannot edit the plan from here".
                    Editing does not touch the file: this is the text that will be sent,
                    and the file stays the agent's own record until somebody changes it
                    there. */}
                <textarea
                  className="mono selectable"
                  data-testid="plan-document"
                  value={planText}
                  onChange={(e) => setDraft(e.target.value)}
                  spellCheck={false}
                  // `resize: none` because the box is now the size of its column and a
                  // drag handle would only make it smaller than the space it has.
                  style={{
                    ...RAW_PLAN,
                    width: "100%",
                    flex: 1,
                    minHeight: 0,
                    resize: "none",
                  }}
                />

              </div>
            )}
            {steps.map((step, i) => (
              <div
                key={`${step.index}-${i}`}
                draggable
                onDragStart={(e) => {
                  // **WebKit does not start a drag without this.** The HTML5 drag model
                  // says a `dragstart` that sets no data on the `DataTransfer` may be
                  // cancelled, and WebKit takes that literally where Chrome does not — so
                  // the row was `draggable`, the handler ran, and no drag ever began.
                  // Reported as "reordering steps is not doing anything, order remains
                  // the same", and invisible to every test in this repository: jsdom
                  // dispatches whatever it is told to and has no drag model at all.
                  //
                  // The index is the payload because it is what a drop needs. `dragging`
                  // carries it within this component; the transfer is what makes the
                  // gesture real to the engine.
                  e.dataTransfer.setData("text/plain", String(i));
                  e.dataTransfer.effectAllowed = "move";
                  setDragging(i);
                }}
                onDragEnd={() => setDragging(null)}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  // `dragging` first, because it is this component's own state and is
                  // right whenever the drag started here. The transfer is the fallback
                  // for a drag whose start was handled by a remount — the row's key
                  // changes as the list reorders, so a fast second drag can arrive with
                  // the state already cleared.
                  const from =
                    dragging ?? Number.parseInt(e.dataTransfer.getData("text/plain"), 10);
                  if (Number.isInteger(from)) reorder(from, i);
                  setDragging(null);
                }}
                onClick={() => setSelected(i)}
                aria-selected={i === selected}
                className="list-row"
                style={{
                  alignItems: "flex-start",
                  cursor: "grab",
                  opacity: step.skipped ? 0.5 : dragging === i ? 0.4 : 1,
                }}
              >
                <span
                  className="meta dim tabular"
                  style={{ minWidth: STEP_COLUMN, flex: "none", textAlign: "right" }}
                >
                  {i + 1}
                </span>
                {/* The row is `flex-start`, so the marker is nudged onto the middle of
                    the description's first line rather than its own: a 12.5px line box
                    at the body's 1.45 is 18.1px, and a 6px dot centres 6.05px down. */}
                <span
                  className={`dot ${step.skipped ? "dot-muted" : "dot-teal"}`}
                  style={{ marginTop: "var(--sp-2)" }}
                />
                {/* --sp-1 rather than the scale's bottom rung: what is stacked here is a
                    line of text over a row of 20px chips, not a label over its value. */}
                <span className="col grow" style={{ gap: "var(--sp-1)" }}>
                  <span
                    style={{
                      fontSize: "var(--text-control)",
                      textDecoration: step.skipped ? "line-through" : undefined,
                      textWrap: "pretty",
                    }}
                  >
                    {step.description}
                  </span>
                  {step.touches.length > 0 && (
                    <span className="row" style={{ gap: "var(--sp-1)", flexWrap: "wrap" }}>
                      {step.touches.map((path) => (
                        <span key={path} className="chip mono">
                          {path}
                        </span>
                      ))}
                    </span>
                  )}
                </span>
                <button
                  className="btn btn-xs btn-ghost"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSteps((current) =>
                      current.map((other, j) =>
                        j === i ? { ...other, skipped: !other.skipped } : other,
                      ),
                    );
                  }}
                >
                  {step.skipped ? "Include" : "Skip"}
                </button>
              </div>
            ))}

            {/* Only where there is something to drag.
                Drawn unconditionally, it sat *under* a plan that had already said
                "this plan is not written as a list, so there are no steps to reorder"
                *above* it — two sentences contradicting each other with the plan
                between them, so which one you believed depended on how far you had
                scrolled. Reported that way: "I see instructions to redrag but what
                should I redrag?". A plan written as a document has no steps at all,
                and one step cannot be reordered against nothing. */}
            {steps.length > 1 && (
              <div className="meta" style={{ padding: "var(--sp-4) var(--sp-6)" }}>
                Drag a step to reorder.
              </div>
            )}
          </div>

          <div
            className="row"
            style={{
              flex: "none",
              padding: "var(--sp-4) var(--sp-6)",
              borderTop: "1px solid var(--tervin-line)",
              gap: "var(--sp-2)",
              flexWrap: "wrap",
            }}
          >
            {/* The plan is a decision point, so the decisions are the controls.
                Previously the only button sent a *revision* and was disabled until
                something had been edited — so a plan you simply agreed with offered
                nothing to press, and the surface gave no clue what happened next. */}
            {/* Approve and Send are for a Thread that is still there to answer. On one
                that has ended they can never act — its process died with its window —
                and a dim control that will never come alive is furniture with a tooltip.
                Asked directly: "Send and approved buttons are still disabled in the plan
                screen why?". They are not drawn there; what is left is the control that
                works, which is running the plan in a new Thread. */}
            {thread.info?.running && (
              <>
                <button
                  className="btn btn-primary"
              disabled={busy || !awaitingDecision}
              onClick={() => void approve()}
              title={
                awaitingDecision
                  ? "Tell the agent to go ahead with this plan"
                  : "The agent is not waiting on a decision right now"
              }
            >
              {busy ? "Sending…" : "Approve and continue"}
            </button>
            <button
              className="btn"
              disabled={busy || !edited || !thread.info?.running}
              onClick={() => void sendRevision()}
              title={
                edited
                  ? "Send the reordered plan back to the agent"
                  : "Reorder, edit or skip a step first"
              }
            >
                  {busy ? "Sending…" : "Send revised plan"}
                </button>
              </>
            )}
            {/* The reason the two controls above can or cannot act, and it has to be
                readable without a hover.

                It shared the buttons' row under `.truncate`, so at any ordinary width it
                elided — "The agent has stopped and nothing here is gated. Revisi…" — and
                the half that was cut is the half that says what to do instead. The full
                sentence was in the `title`, which is the same mistake the inspector
                toggle made: a hover is asked of a reader who is trying to find out why a
                button is dead, not of one who has already decided to press it.

                `flexBasis: 100%` rather than dropping `grow`: the row wraps, so this
                takes its own line under the buttons and wraps there instead of breaking
                a column narrow enough to put one word per line — which is what the
                wording before it did, and is its own way of saying nothing. */}
            {/* Running a plan later, which is the case every other control here refuses.
                The Thread that wrote it has ended — its process was a child of a window
                that is gone — so nothing can be sent *to it*. That is not a reason the
                plan cannot be acted on: it is a document, and a new Thread can be given
                it.

                Through the composer rather than straight onto the wire, which is the
                handoff route and carries its guarantee: the text lands in the box, the
                composer switches to starting a new Thread, and nothing leaves until Send
                is pressed. So this is offered whatever the old Thread's state, including
                the ended one where it is the only thing on this surface that can act. */}
            <button
              className="btn"
              data-testid="plan-to-new-thread"
              disabled={busy || !planForNewThread.trim()}
              title="Put this plan in the composer as a new Thread's prompt. Nothing is sent until you press Send."
              onClick={() => {
                s.prepareHandoff(planForNewThread);
                s.setSurface("agents");
                s.pushNotice(
                  "The plan is in the composer, which now starts a new Thread: read it, " +
                    "pick an agent, then send. Nothing has been sent yet.",
                );
              }}
            >
              Run it in a new Thread
            </button>
            <span
              className="meta selectable"
              data-testid="plan-guidance"
              style={{ flexBasis: "100%", textWrap: "pretty" }}
            >
              {guidance}
            </span>
          </div>
        </div>
      }
      right={
        <div className="col" style={{ minHeight: 0, width: "100%" }}>
          <div className="panel-header">
            <span className="label">Step</span>
            <span className="meta truncate grow">
              {active
                ? active.description
                : documentPlan
                  ? "This plan has no steps"
                  : "No step selected"}
            </span>
          </div>

          <div className="grow" style={{ overflow: "auto", minHeight: 0, padding: "var(--sp-6)" }}>
            {!active ? (
              // "Select a step" is an instruction, and where a plan is a document
              // there is nothing to select — so it asks for something that cannot be
              // done and reads as a control that is broken. Which of the two is true
              // is a fact about the plan, not about what has been clicked.
              <div className="meta">
                {documentPlan
                  ? "The agent wrote this plan as a document rather than as a list of steps, so there is nothing to select here. The whole of it is in the column on the left."
                  : "Select a step to see what it says."}
              </div>
            ) : (
              <>
                <p
                  className="selectable"
                  style={{ margin: 0, fontSize: "var(--text-body)", textWrap: "pretty" }}
                >
                  {active.description}
                </p>

                {active.touches.length > 0 && (
                  <div style={{ marginTop: "var(--sp-6)" }}>
                    <div className="label" style={{ marginBottom: "var(--sp-2)" }}>
                      Expected to touch
                    </div>
                    {active.touches.map((path) => (
                      <div key={path} className="mono meta selectable">
                        {path}
                      </div>
                    ))}
                  </div>
                )}

                {proposed.rawText && (
                  <div style={{ marginTop: "var(--sp-6)" }}>
                    <div className="label" style={{ marginBottom: "var(--sp-2)" }}>
                      As the agent wrote it
                    </div>
                    {/* Secondary here: the step beside it is what is being read, and
                        this is the sentence it was parsed out of. */}
                    <pre
                      className="mono selectable"
                      style={{ ...RAW_PLAN, color: "var(--tervin-ink-2)" }}
                    >
                      {proposed.rawText}
                    </pre>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      }
    />
  );
}
