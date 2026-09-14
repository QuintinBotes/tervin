/**
 * The Specs surface: the plan gate.
 *
 * `components/PlanSurface.tsx` until phase 3 moved it here under ruling R8, which is a
 * migration and not a rewrite: what changed is the file's home, the name of its export,
 * and the two components it draws coming with it. Every behaviour below is the one the
 * Plan surface had, including the ones the comments argue for at length.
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
 *
 * ## One column, and what that cost
 *
 * The redesign draws this surface as a single column: the header, the plan, and the
 * refusals under it. It was a `TwoColumn`, and the supporting column held a selected
 * step's description, the files it expected to touch, and the document — so `selected`,
 * `role="option"` and the arrow keys existed to drive a pane that is gone.
 *
 * All three are now on the row itself, which is why the selection went with the column
 * rather than being carried over: a selection that changes nothing on screen is a state
 * with no reading, and the ARIA that announced it would be announcing that nothing had
 * happened. What the selection's own sweep fix was *about* — a state that reached a
 * screen reader as a border colour and nothing else — is carried forward on the row,
 * where a skipped step now says the word `skipped` beside the line-through it used to be
 * told by alone.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { deckGroup, threadStatus } from "../../lib/threadstate";
import { beginReorderDrag } from "../../lib/reorder";
import { Shortcut } from "../../components/Shortcut";
import { RunRow, SurfaceHeader } from "./Surface";
import { SpecFiles } from "./SpecFiles";
import { proposedPlan, specsHeader, useSpecs } from "./useSpecs";
import { applyStepsToMarkdown, stepsFromMarkdown } from "../../lib/plansteps";
import { containsPane } from "../../lib/panes";
import { t } from "../../lib/strings";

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
const STEP_COLUMN = 24;

/**
 * The shortest a plan's editable box is allowed to get, in pixels.
 *
 * Wherever the box cannot simply fill its region it stands at this instead, and the number
 * is a line count rather than a taste: `RAW_PLAN` sets `--text-body`, which is 13px, and
 * the body's leading of 1.45 makes a line 18.85px — so 240 is a hair under thirteen lines.
 * Thirteen is what it takes to hold a plan's opening paragraph and the first two or three
 * of its numbered items at once, which is the unit a reader is actually reading: less than
 * that and deciding whether to approve means scrolling a box inside a region that also
 * scrolls, which is the shape the "make the edit screen full height please" report was
 * about one size down.
 */
const DOCUMENT_FLOOR = 240;

/**
 * How far in a line that sits *beside* the step rows has to start to line up with them.
 *
 * `.run-row` is a flex row of a 2px seam and `.run-body`, and the body carries the
 * `--sp-7` inset — so the text of a step begins 18px from the row's leading edge and not
 * 16. The three lines this surface draws outside a row — the region label, the sentence
 * under it, and the drag hint — were written at `var(--sp-7)` and stood two pixels to the
 * left of every step title above them, which at 12.5px reads as a column that did not
 * quite land rather than as a deliberate outdent.
 *
 * A `calc` over the two rungs rather than an 18px literal, because the 2 is the seam's
 * width and the 16 is the row's inset: if either moves in `base.css` this follows it, and
 * a number written down here would not.
 */
const ROW_TEXT_INSET = "calc(var(--sp-7) + 2px)";

/**
 * The plan exactly as the agent wrote it, at the one treatment this surface gives it.
 *
 * Drawn twice — in the list when the parser recognised no steps, and in the detail
 * column beside a step it did — and the two had drifted into two different things. The
 * detail one was a slab at a *button's* corner on a block of text: the rung-by-proximity
 * mistake spec 20.10.3 corrected on `.permission-card`, and the product's other four
 * quoted blocks (`MarkdownView`, `SavedCommands`, the
 * Notebook) are all at the inner-card corner. The list one wore no class at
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
  borderRadius: "var(--radius-chip)",
  fontSize: "var(--text-body)",
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
};

/**
 * One action this Thread asked for and did not get, as the event stream recorded it.
 *
 * Reconstructed rather than stored, for the reason the plan itself is: `permission.denied`
 * is append-only, so a refusal cannot be edited out of the record after the fact and this
 * surface is reading the same rows the Ledger and the briefing read.
 */
interface Refusal {
  id: string;
  /** The action as the runtime named it. Sometimes a command, sometimes `Tool: detail`. */
  action: string;
  /** Who asked for it, as a plain name. Never a runtime id if the event carries better. */
  asked: string;
  /** The runtime's own words for why, where it gave any. */
  reason: string | null;
  /** Who took the decision, which is the difference between a gate and a sighting. */
  authority: "tervin" | "tervin_policy" | "provider_native" | "unknown";
  at: string;
}

/**
 * What Tervin could have done about a refusal, said as words rather than implied.
 *
 * The three arms are not three spellings of one fact. `tervin` and `tervin_policy` are
 * Tervin Rules answering a runtime that was blocked waiting for the answer — a real gate.
 * `provider_native` is the runtime's own permission system, or one of the user's hooks,
 * deciding on its own; Tervin saw the decision and did not take it, and saying "stopped"
 * without saying by whom would be presenting an observation as a gate.
 *
 * The fourth arm exists because the wire is the host's and this is a string on it. An
 * authority this build does not know is reported as unknown rather than folded into the
 * nearest one — "not known" is an answer, and a guess here would attribute a decision.
 */
function gateWords(authority: Refusal["authority"]): string {
  switch (authority) {
    case "tervin":
      return "Tervin Rules stopped it";
    case "tervin_policy":
      return "a standing Tervin rule stopped it, with nobody asked";
    case "provider_native":
      return "the runtime stopped it; Tervin only observed";
    case "unknown":
      return "who stopped it was not recorded";
  }
}

/**
 * What a reader has done to each Thread's plan, kept outside React.
 *
 * Switching surfaces unmounts this component, and the draft, the steps and the
 * taken-out flag were all `useState` — so adding a sixth task, going to Agents to run
 * it, and coming back showed the agent's original five with *Save to the file* disabled.
 * Reported as "I added a 6th task ... then clicked back to the plan and it lost step 6,
 * why is this happening, I thought we are persisting changes?".
 *
 * A module-level map rather than the workspace store, which is the idiom
 * `handlesByPane` in `TerminalPane.tsx` already uses for the one thing that has to
 * outlive a mount. Keyed by Thread and by the plan's own timestamp: a superseding plan
 * has a later one, so a revision of the plan before it is not restored over it.
 *
 * **This is a session's memory, not the record.** The file on disk is what outlives the
 * process, and *Save to the file* is still what writes it — deliberately, because that
 * overwrites what an agent wrote. What this fixes is a revision lost between two clicks.
 */
/**
 * Key prefix for which view a Thread's plan was last left in.
 *
 * In the settings store rather than in the module map beside it, because this is the one
 * piece of it that has to outlive the process: a restart used to reopen every plan on the
 * document with its steps to be taken out again.
 */
const PLAN_VIEW_KEY = "plan.view.";

const revisions = new Map<
  string,
  { at: string; draft: string | null; steps: Step[]; tookSteps: boolean }
>();

/**
 * Forget every revision this session is holding.
 *
 * For tests, which mount this surface many times against the same Thread id and the same
 * plan timestamp — so without it, one case's edit is restored into the next one's fresh
 * mount, which is the map working exactly as intended and ruinous for a suite.
 */
export function forgetPlanRevisions(): void {
  revisions.clear();
}

/**
 * The surface's own frame, written once because three return paths draw it.
 *
 * Two regions in one column, and each owns its own scroll. A single scroller over both
 * would leave the plan region with no definite height, and the editable box inside it
 * resolves `flex: 1` against that height: with no height to resolve against it collapses
 * to its first two lines, which is the defect "make the edit screen full height please"
 * was reported against.
 */
const SURFACE: React.CSSProperties = {
  gap: "var(--sp-4)",
  padding: "var(--sp-4)",
  minWidth: 0,
  minHeight: 0,
};

export function SpecsSurface() {
  const s = useWorkspace();
  // The other half of this surface: the project's spec files and their review state.
  // Read here rather than inside `SpecFiles`, because the two early returns below
  // draw it too and a hook called after a conditional return is a different hook count.
  const specs = useSpecs();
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
          // The runtime's own plain name for itself, carried on the event that proposed
          // the plan. `display_name` is what the adapter declares — "Claude Code", not
          // `claude-code` — which is the copy rule about naming people and agents, held
          // at the one place the name enters this surface. A stored Thread reconstructed
          // without it falls back at the call site rather than here, because the profile
          // it falls back to is workspace state and this memo only reads the Thread.
          by: typeof event.agent?.display_name === "string" ? event.agent.display_name : null,
        };
      }
    }
    return null;
  }, [thread]);

  /**
   * Every action this Thread asked for and was refused, oldest first.
   *
   * A hook, and above every early return with the rest of them — see the note on the
   * rewrite effect below for what putting one after a conditional `return` costs.
   *
   * The whole stream rather than the refusals since the current plan: a plan is a
   * proposal about what to do next, and a wall the agent already walked into is exactly
   * what a reader deciding whether to approve it needs to know about. The record is not
   * scoped to the plan and this surface does not scope it either.
   */
  const refusals = useMemo<Refusal[]>(() => {
    if (!thread) return [];
    const out: Refusal[] = [];
    for (const event of thread.events) {
      if (event.payload.type !== "permission.denied") continue;
      const payload = event.payload as {
        action?: string;
        authority?: string;
        reason?: string | null;
      };
      // An action with no name is not drawn. The row's whole subject is what was asked
      // for, and a refusal row saying only that *something* was refused is a claim the
      // reader cannot check and cannot act on.
      if (typeof payload.action !== "string" || payload.action.trim() === "") continue;
      out.push({
        id: event.id,
        action: payload.action,
        // The event's own name for the runtime, which is a plain one — "Claude Code",
        // not `claude-code`. The profile is the fallback and the id is the last resort,
        // and a Thread reconstructed from disk can reach it.
        asked:
          event.agent?.display_name ??
          s.agents?.profiles.find((p) => p.id === thread.profileId)?.name ??
          thread.runtimeId,
        reason:
          typeof payload.reason === "string" && payload.reason.trim() !== ""
            ? payload.reason
            : null,
        authority:
          payload.authority === "tervin" ||
          payload.authority === "tervin_policy" ||
          payload.authority === "provider_native"
            ? payload.authority
            : "unknown",
        at: event.ts,
      });
    }
    return out;
  }, [thread, s.agents]);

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

  /**
   * Whether this Thread's pane is still one this window holds.
   *
   * `windowPaneId` and not `paneId`, which is the trap the Thread panel's own route fell
   * into and documents: `pane_id` is the id `pty_spawn` issued for the session, the tab
   * trees hold the ids `makePane` issued in this window, and a walk for the first finds
   * nothing for ever. Asked here rather than taken from `revealThreadPane`'s answer for
   * that function's stated reason — this is whether to *offer* the crossing, and the
   * store's is whether to perform it.
   */
  const planePaneId = thread?.windowPaneId ?? null;
  const paneReachable = Boolean(
    planePaneId &&
      s.tabs.some((candidate) => candidate.root && containsPane(candidate.root, planePaneId)),
  );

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
  /** What `proposed.path` holds on disk, which is what a saved revision is in. */
  const [fileText, setFileText] = useState<string | null>(null);
  /**
   * Whether this Thread's plan was left in the steps view, read back from the database.
   *
   * The revision map above survives a surface switch and nothing else: it is module
   * state, so a window restart — or, while this file is being edited, a hot reload —
   * empties it, and the surface opened on the document with the steps to be taken out
   * again. Asked for as "it should remember state, so if I have already extracted tasks
   * previously it should remember that and show me the tasks with the file rendered in
   * the middle".
   *
   * One boolean, not the steps. The order is already in the document, because a reorder
   * is written into it, and the document is now read from the file — so taking the steps
   * out again reproduces what was there. What is genuinely lost across a restart is which
   * ones were skipped, and that is a smaller thing than the view being wrong every time.
   */
  const [wasTakenOut, setWasTakenOut] = useState<boolean | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  // The list element, because the row under the pointer is found by asking these rows
  // for their boxes — `lib/reorder.ts` says why that is not `elementFromPoint`.
  const stepsRef = useRef<HTMLDivElement | null>(null);
  // The live gesture's cancellation. This list re-keys its rows as it reorders, so a row
  // really can be unmounted in the middle of its own drag.
  const cancelDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelDrag.current?.(), []);
  const [busy, setBusy] = useState(false);

  /**
   * The last document this surface generated from the steps.
   *
   * The one thing that tells "the steps were reordered, so the list was rewritten" apart
   * from "a person edited the document", which the two effects below would otherwise
   * mistake for each other.
   */
  const writtenFromSteps = useRef<string | null>(null);

  /**
   * The exact steps array that was derived *from the document*, held by identity.
   *
   * This is what stops the two effects below from feeding each other. Without it, typing
   * `6.` at the end of a list derived a sixth step, the rewrite wrote the list back out,
   * the rewrite was read as another edit, and the round trip ran again on every keystroke
   * — the reader saw `6. 6. 6.` growing along the line they were on and the caret thrown
   * to the end of the document, because `setDraft` replaces the whole value.
   *
   * **Identity rather than a boolean, and that is the whole of why this works.** A flag
   * consumed on first read is wrong under `React.StrictMode`, which double-invokes every
   * effect in a development build: the first invocation spent the flag and the second saw
   * it cleared and wrote anyway. Comparing the array a render was given against the array
   * this recorded gives the same answer however many times the effect runs, and a drag
   * still rewrites because `setSteps` builds a new array.
   */
  const stepsFromDocument = useRef<Step[] | null>(null);

  // Reset local edits whenever the agent proposes a new plan: keeping stale edits
  // over a superseded plan would show a plan nobody proposed.
  useEffect(() => {
    // A revision this session already made to *this* plan comes back rather than being
    // thrown away. `at` is the plan's identity: a superseding plan has a later one, so a
    // revision of the previous plan is not restored over it.
    const kept = thread ? revisions.get(thread.id) : undefined;
    if (kept && proposed && kept.at === proposed.at) {
      setSteps(kept.steps);
      setDraft(kept.draft);
      setTookSteps(kept.tookSteps);
      return;
    }

    setSteps(
      (proposed?.steps ?? []).map((step, index) => ({
        index,
        description: step.description,
        touches: step.touches ?? [],
        skipped: false,
      })),
    );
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

  // Which view this Thread's plan was left in, read once per Thread.
  useEffect(() => {
    if (!thread) {
      setWasTakenOut(null);
      return;
    }
    let live = true;
    void api
      .settingsGet(`${PLAN_VIEW_KEY}${thread.id}`)
      .then((value) => {
        if (live) setWasTakenOut(value === "steps");
      })
      // A read that could not be made is not a reason to lose the plan: the surface opens
      // on the document, which is where it opened before this was remembered at all.
      .catch(() => {
        if (live) setWasTakenOut(false);
      });
    return () => {
      live = false;
    };
  }, [thread]);

  // Recorded whenever the reader moves between the two, so the next launch opens where
  // they left it. Skipped while the answer is still in flight, or the first render would
  // write "document" over a "steps" that had not arrived yet.
  useEffect(() => {
    if (!thread || wasTakenOut === null) return;
    void api
      .settingsSet(`${PLAN_VIEW_KEY}${thread.id}`, tookSteps ? "steps" : "document")
      .catch(() => {});
  }, [thread, tookSteps, wasTakenOut]);

  // The file, read once per plan. Failures are silent on purpose: `plan_read` answers
  // `null` for a Thread whose plan named no file and for a file that is gone, and both
  // mean the same thing here — fall back to what the event carries, which is what this
  // surface did before the file was consulted at all.
  useEffect(() => {
    if (!thread || !proposed?.path) {
      setFileText(null);
      return;
    }
    let live = true;
    void api
      .planRead(thread.id)
      .then((text) => {
        if (live) setFileText(text);
      })
      .catch(() => {
        if (live) setFileText(null);
      });
    return () => {
      live = false;
    };
  }, [thread, proposed?.path, proposed?.at]);

  // And written back on every change, so the next mount has it. Cheap: three references
  // into a map, on a surface whose renders are already driven by a 1500ms poll.
  useEffect(() => {
    if (!thread || !proposed) return;
    revisions.set(thread.id, { at: proposed.at, draft, steps, tookSteps });
  }, [thread, proposed, draft, steps, tookSteps]);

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
  /**
   * The plan as it stands: the reader's edit, else the file, else the agent's text.
   *
   * The file sits between them because it is the only one of the three that survives the
   * process. `plan_save` writes it and appends no event, so `proposed.rawText` is the
   * agent's *first* proposal for ever — a plan revised, saved, and come back to after a
   * restart read as the original, with *Save to the file* disabled because the surface
   * and the file agreed about the wrong text.
   */
  const planText = draft ?? fileText ?? proposed?.rawText ?? "";
  /**
   * What "unchanged" means, which is the file where there is one.
   *
   * Every "is this edited yet" question compared against `proposed.rawText`, and that is
   * the agent's first proposal rather than what the file holds — so after a save the
   * surface still called itself edited and *Save to the file* stayed live over a file
   * that already matched.
   */
  const baseText = fileText ?? proposed?.rawText ?? "";

  // And taken out again on arrival, when that is where it was left and the document
  // numbers its work. Gated on `wasTakenOut === true` rather than on truthiness, because
  // `null` is "the answer has not come back yet" and acting on it would flip the view
  // under a reader a moment after they arrived.
  useEffect(() => {
    if (wasTakenOut !== true || tookSteps || !documentPlan) return;
    const available = stepsFromMarkdown(planText);
    if (available.length === 0) return;
    setSteps(
      available.map((description, index) => ({
        index,
        description,
        touches: [],
        skipped: false,
      })),
    );
    setTookSteps(true);
     
  }, [wasTakenOut, tookSteps, documentPlan, planText]);


  /**
   * What a new Thread would be asked to do.
   *
   * The plan file's path, the document itself, and — only when the reader has skipped
   * something — the ordering they chose, each said as what it is.
   *
   * It was the numbered steps *instead of* the document whenever any had been taken out,
   * which threw away the context, the constraints and the open questions and handed a
   * new Thread a to-do list with no plan behind it.
   */
  const planForNewThread = useMemo(() => {
    const running = steps.filter((step) => !step.skipped);
    const parts: string[] = [];

    // The file first, where the plan came from one. It is the thing a new Thread can
    // open, re-read as it works, and write back to — a copy pasted into a prompt is
    // none of those. `ExitPlanMode` plans carry no file and this is simply absent.
    if (proposed?.path) parts.push(`Plan file: ${proposed.path}`);

    // Then the document itself, which is what was missing. Handing over only the
    // extracted steps threw away everything a plan says that is not a numbered line —
    // the context, the constraints, the open questions, the reason step 4 comes after
    // step 3 — and those are most of why the plan was worth writing. Reported as "it
    // should also pass through the actual plan file NOT just the tasks".
    if (planText.trim()) parts.push(planText.trim());

    // And last, the reader's own ordering, but only when it says something the document
    // does not: steps taken out *and* some of them skipped. Repeating an unedited list
    // back under a document that already contains it is noise.
    //
    // The sentence in front of it is doing real work. The document above still contains
    // the skipped steps — it is the plan as written — so a bare numbered list under it
    // would be two orderings with nothing saying which one governs. This says which.
    if (running.length > 0 && running.length < steps.length) {
      parts.push(
        `Run only these steps, in this order. The plan above still contains the ones ` +
          `left out, which were skipped deliberately:\n` +
          running.map((step, i) => `${i + 1}. ${step.description}`).join("\n"),
      );
    }

    // Nothing at all is possible — a plan with no text and no file — and the button is
    // disabled on exactly that, which is what `.trim()` on this is asked.
    return parts.join("\n\n");
  }, [steps, planText, proposed?.path]);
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
    ? t("plan.revision", {
        at: new Date(proposed.at).toLocaleTimeString([], { hour12: false }),
      })
    : "";

  /**
   * Whose plan this is, as a plain noun.
   *
   * Three sources, worst last. The event's own `display_name` is the runtime declaring
   * what it is called; the profile is what the user called this account of it; the
   * runtime id is the identifier the copy rules say never to show, and it is here because
   * an empty name in a provenance line is worse than an ugly one — a Thread read back
   * from disk into a workspace whose agent list has not loaded reaches it.
   */
  const proposedBy =
    proposed?.by ??
    s.agents?.profiles.find((p) => p.id === thread?.profileId)?.name ??
    thread?.runtimeId ??
    t("plan.proposedBy.fallback");

  /**
   * The header and the spec files, which every one of this surface's three shapes draws.
   *
   * Built here rather than in each return path, which is this file's own rule about
   * `saveToFile` one screen down: one definition rendered three times cannot come apart
   * the way three copies can. Above the early returns because `proposedBy` is, and
   * because a reader with no Thread selected still has a project full of Specs to read.
   */
  const header = specsHeader(thread ?? null, proposedBy);
  const head = (
    <>
      <SurfaceHeader kicker="specs" title={header.title} line={header.line} />
      <SpecFiles
        specs={specs}
        // The Thread and the moment of the proposal, which is what identifies this plan
        // to the host: `plan.proposed` is append-only, so a revision is a new event and a
        // new plan rather than an edit of this one.
        proposed={
          thread && proposed ? proposedPlan(thread.id, proposed.at, steps) : null
        }
      />
    </>
  );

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
    // These steps were read out of the document, so writing them back would overwrite the
    // line being typed and put the caret at the end of it. Nothing is cleared here: the
    // comparison is idempotent, which is what a double-invoked effect needs.
    if (steps === stepsFromDocument.current) return;
    const source = draft ?? proposed?.rawText;
    if (!source) return;
    const rewritten = applyStepsToMarkdown(
      source,
      steps.filter((step) => !step.skipped).map((step) => step.description),
    );
    if (rewritten !== source) {
      // Recorded before it is written, so the effect below can tell this document apart
      // from one a person typed. Without that the two effects push against each other:
      // this one writes the steps into the text, that one reads the text back into the
      // steps, and a skipped step — absent from what this writes — makes them disagree
      // forever.
      writtenFromSteps.current = rewritten;
      setDraft(rewritten);
    }
    // `draft` is written here and read here, and adding it re-runs on its own write.
    // `proposed?.at` for the reason the reset above uses it: `proposed` is rebuilt on
    // every store update, and this effect must run when the *steps* move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steps, tookSteps, proposed?.at]);

  /**
   * And the other direction: a task typed into the document becomes a step.
   *
   * Asked for as "when a new task is created auto extract it to the steps". Without it,
   * adding a sixth numbered line while the steps are out left a document with six and a
   * list with five, and the only way to reconcile them was to go back to the document
   * and take the steps out again — losing every skip on the way.
   *
   * Guarded on `writtenFromSteps`, which is what stops the pair from oscillating: the
   * effect above writes only the *unskipped* steps into the list, so reading that text
   * straight back would delete every skipped step and then rewrite the document without
   * it, on every render. A document this surface generated is skipped here; one a person
   * typed is not.
   *
   * Skips survive by description. A step that is still in the document keeps whatever the
   * reader decided about it, and only genuinely new lines arrive included — which is the
   * behaviour asked for, since a task somebody has just written is one they mean to run.
   */
  useEffect(() => {
    if (!tookSteps) return;
    if (planText === writtenFromSteps.current) return;
    // Empty descriptions dropped: a half-typed `6.` is a numbered line with nothing after
    // it, and turning that into a step means a blank row appearing under the reader's
    // hands one character before they have written anything.
    const inDocument = stepsFromMarkdown(planText).filter((line) => line.trim() !== "");
    if (inDocument.length === 0) return;

    setSteps((current) => {
      const decided = new Map(current.map((step) => [step.description, step.skipped]));
      // Unchanged is not the same as equal-length: a rename keeps the count and has to
      // reach the list, and returning `current` on a real change would drop it.
      const next = inDocument.map((description, index) => ({
        index,
        description,
        touches: current.find((step) => step.description === description)?.touches ?? [],
        skipped: decided.get(description) ?? false,
      }));
      const same =
        next.length === current.length &&
        next.every(
          (step, i) =>
            step.description === current[i]!.description && step.skipped === current[i]!.skipped,
        );
      if (same) return current;
      // Recorded by identity, so the rewrite effect above can tell this array from one a
      // drag produced however many times either effect is invoked.
      stepsFromDocument.current = next;
      return next;
    });
    // `planText` is the input; `steps` is written here and reading it would re-run on
    // this effect's own write.
     
  }, [planText, tookSteps]);

  if (!thread) {
    return (
      <div className="col grow" style={SURFACE}>
        {head}
        <section className="col grow" data-testid="specs-plan-gate" style={{ minWidth: 0, minHeight: 0 }}>
      {/* Centred as a block, because this is the whole of the plan gate rather than a
          panel's missing rows. `.empty-surface` carries the argument. */}
      <div className="empty-surface">
        {/* What is absent and the way out, and nothing after it. The clause that used to
            follow — every step and the files it expects to touch, before anything is
            written — describes the surface a reader is already standing on and cannot
            act on until they have taken the route it interrupts. */}
        <div className="empty">
          No Thread selected.{" "}
          <Shortcut action="surface.agents" otherwise="The surface switcher above" /> opens
          Agents, where a Thread starts and its plan appears here.
        </div>
      </div>
        </section>
      </div>
    );
  }

  if (!proposed) {
    return (
      <div className="col grow" style={SURFACE}>
        {head}
        <section className="col grow" data-testid="specs-plan-gate" style={{ minWidth: 0, minHeight: 0 }}>
      <div className="empty-surface">
        <div className="empty">
        {/* Not "<title> has not proposed a plan": a title is derived from the first
            prompt, so it is arbitrary user text and reads as gibberish mid-sentence.
            The Thread is already named in the header above this panel. */}
        This Thread has not proposed a plan.
        {thread.capabilities?.plan_mode.level === "supported" ? (
          <>
            {" "}
            {/* The condition and the refusal. How the runtime produces one — a call to
                `ExitPlanMode`, made only from a session that began in planning — is the
                mechanism behind both halves and is a sentence a reader skips: what they
                can act on is that starting a new Thread is the only route. */}
            This runtime supports plan mode, but only a Thread <strong>started</strong> in
            it proposes a plan.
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
        </section>
      </div>
    );
  }

  /**
   * Writing the revision back to the agent's own file, in whichever view is on screen.
   *
   * One definition rendered twice rather than two copies, which is this repository's own
   * rule about `SURFACES` — two lists cannot disagree if there is one.
   *
   * It used to be drawn inside the `documentPlan` block, and `documentPlan` is
   * `!tookSteps`. So pressing *Take out its N steps* — the only route to a reorder —
   * deleted the only control that writes the file, and every reorder after that point
   * could not reach disk however many times it was made. Reported as "step reordering is
   * still NOT updating the real plan, it just updates it in the UI". The rewrite effect
   * above was working the whole time; there was nothing left to press.
   *
   * Still explicit rather than automatic, which the original comment is right about: this
   * overwrites what the agent wrote, and a save on every drag would be Tervin editing an
   * agent's record without being asked.
   */
  const saveToFile = proposed?.path ? (
    <button
      className="btn btn-xs"
      data-testid="plan-save-file"
      disabled={savingPlan || planText === baseText}
      title={
        planText === baseText
          ? t("plan.save.unchanged")
          : t("plan.save.why", { path: proposed.path })
      }
      onClick={() => {
        setSavingPlan(true);
        void api
          .planSave(thread.id, planText)
          .then((written) => {
            // The file now holds what the draft did, so the draft stands down and the
            // base moves. Without this the surface stays "edited" against an original
            // that nothing will read again, and *Save to the file* stays enabled over a
            // file that already matches.
            setFileText(planText);
            setDraft(null);
            s.pushNotice(t("plan.save.done", { path: written }));
          })
          .catch((e) => s.pushNotice(describeError(e)))
          .finally(() => setSavingPlan(false));
      }}
    >
      {savingPlan ? t("plan.save.busy") : t("plan.save")}
    </button>
  ) : null;

  /**
   * Why *Save to the file* is dim, beside it rather than only inside its `title`.
   *
   * DESIGN.md, Interaction: a browser is not obliged to open a tooltip over a `disabled`
   * element, and `INDICATION.md` §5 records that nobody has checked whether this webview
   * does. The steps view carried this sentence and the document view did not — and the
   * document view is the route the comment above calls the one that produces most plans.
   * One definition rendered in both, which is the rule `saveToFile` is already written to.
   */
  const saveState = proposed?.path ? (
    <span className="meta truncate">
      {planText === baseText ? t("plan.save.matches") : t("plan.save.notYet")}
    </span>
  ) : null;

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
    (draft !== null && draft !== baseText);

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

  // Why the two controls below can or cannot act. A document plan is revised by editing
  // its text — `edited` reads `draft !== baseText` as well as the step moves, so "Send
  // revised plan" enables for one — and every arm names a control on this screen rather
  // than a manual round trip through the file, which is what the reader would otherwise
  // be sent on while the button that does it sat enabled beside the sentence.
  const guidance = !thread.info?.running
    ? // Not "kept as a record", which was read as "and that is all you can do with it".
      // The Thread is gone and the plan is not: it is a document, and a new Thread can be
      // given it. Reported as "I still want to go back to a plan and execute it later".
      t("plan.guidance.ended")
    : awaitingDecision
      ? documentPlan
        ? t("plan.guidance.waiting.document")
        : t("plan.guidance.waiting.steps")
      : working
        ? t("plan.guidance.working")
        : documentPlan
          ? t("plan.guidance.idle.document")
          : t("plan.guidance.idle.steps");

  // The same value the Deck row, the Thread header and the status rail draw. A plan
  // is read while a decision is pending, so a stale chip here would be a stale answer
  // to the question the surface exists to ask.
  const status = threadStatus(thread, s.pendingApprovals);

  // The line under the title moved to `useSpecs.ts` with the rest of this surface's
  // words when phase 3 gave Specs a hook: `specsHeader` is where the three facts and the
  // absent-rather-than-assumed placement are argued now, and `design/prose.test.ts`
  // measures it there. What stays here is `proposedBy`, which the plan region reads too.

  /**
   * The controls that act on the plan document, in one row for both views.
   *
   * They were two rows — one inside the document block and one inside the steps block —
   * and the pair is what the sweep before this redesign had to patch twice: *Save to the
   * file* was defined once and rendered in both, and the sentence saying why it was dim
   * was written in only one of them. One row rendered once cannot come apart that way.
   */
  const planControls = (
    <div
      className="row"
      style={{ flex: "none", gap: "var(--sp-2)", flexWrap: "wrap", minWidth: 0 }}
    >
      {proposed.path && (
        <button
          className="btn btn-xs"
          data-testid="plan-open-rendered"
          onClick={() => s.setMarkdownFile(proposed.path!)}
          title={t("plan.rendered.why")}
        >
          {t("plan.rendered")}
        </button>
      )}
      {/* The crossing to where the work is actually happening.

          Offered for the Thread and never for a step, and that is a claim about the data
          rather than a layout choice: Tervin records which pane a Thread is running in
          and records nothing at all about which pane a *step* ran in — steps are a
          proposal, and nothing ever marks one as the thing currently executing. A control
          on each row would attribute a pane to a step on the strength of the step being
          on screen, which is the interface inventing an attribution the record does not
          hold.

          Drawn only where that pane is still in this window, for `revealThreadPane`'s own
          reason: a Thread read back from the database, or one whose pane has been closed,
          has no destination, and a control that went nowhere would be worse than its
          absence. */}
      {paneReachable && (
        <button
          className="btn btn-xs"
          data-testid="plan-open-pane"
          onClick={() => s.revealThreadPane(thread.id)}
          title={t("plan.pane.why")}
        >
          {t("plan.pane")}
        </button>
      )}
      {/* Taking the steps out, offered only where the plan numbered its work. This is the
          reader's structure and the label says so — the agent wrote prose, and
          `lib/plansteps.ts` refuses to read headings as steps rather than inventing an
          order nobody stated. Where a plan numbered nothing, no control appears, which is
          the honest answer. */}
      {documentPlan && availableSteps.length > 0 && (
        <button
          className="btn btn-xs"
          data-testid="plan-take-steps"
          title={t("plan.takeSteps.why", { n: availableSteps.length })}
          onClick={() => {
            setSteps(
              availableSteps.map((description, index) => ({
                index,
                description,
                touches: [],
                skipped: false,
              })),
            );
            setTookSteps(true);
          }}
        >
          {t("plan.takeSteps", { n: availableSteps.length })}
        </button>
      )}
      {/* Writing the revision back to the agent's own file.
          The surface's copy and the file were two documents the moment the first edit
          landed, and the file is the one that outlives the window — so a reorder that
          never reaches it is a reorder that is lost. Explicit rather than automatic: this
          overwrites what the agent wrote, and a save that happened on every keystroke
          would be Tervin editing an agent's record without being asked. */}
      {saveToFile}
      {/* The way back, which did not exist: taking the steps out set a flag nothing
          cleared, so the editable document disappeared for the rest of the session and the
          only view left was read-only. Reported as "when steps are extracted there is no
          way to go back and edit the file".

          The steps are cleared with it rather than left standing, and that is safe rather
          than lossy: every reorder has already been written into the draft by the effect
          above, so the document this returns to is the one the steps describe. */}
      {tookSteps && (
        <button
          className="btn btn-xs"
          data-testid="plan-back-to-document"
          title={t("plan.backToDocument.why")}
          onClick={() => {
            setSteps([]);
            setTookSteps(false);
          }}
        >
          {t("plan.backToDocument")}
        </button>
      )}
      {saveState}
      {/* Provenance, which a narrow window used to drop.

          It was `!narrow &&` until the window minimum became the design's 1280 and the
          860px threshold behind that flag became unreachable. The argument it carried is
          worth keeping in view rather than losing with the branch: an absolute path is the
          longest string in the row and the least of what the row is about, so it is the
          first thing a genuinely tight row should give up. Nothing is that tight any more,
          and `truncate` is what holds it if something ever is. */}
      {proposed.path && (
        <span className="meta truncate selectable" title={proposed.path}>
          {t("plan.onDisk")} <span className="mono">{proposed.path}</span>
        </span>
      )}
    </div>
  );

  return (
    // `grow` and the two `min-*: 0`, which is the shape every surface in this product is a
    // flex child of `<main>` with: without them the column sizes to its content and the
    // scroller below has nothing to clip against.
    <div className="col grow" style={SURFACE}>
      {head}
      {/* The plan gate, which is the half of this surface phase 3 migrated. Its own
          region rather than more rows under the files, because a reader scrolling the
          project's Specs must not move the decision out from under themselves. */}
      <section
        className="col grow"
        data-testid="specs-plan-gate"
        style={{ gap: "var(--sp-4)", minWidth: 0, minHeight: 0 }}
      >
      {/* The control row, which is the surface's own state before it is its controls: what
          the agent is doing, and when the plan on screen was proposed. Both are drawn
          beside the buttons rather than above them because they are the two facts that
          decide whether any of those buttons is worth pressing. */}
      <div
        className="row"
        style={{ flex: "none", gap: "var(--sp-4)", flexWrap: "wrap", minWidth: 0 }}
      >
        {/* Amber or teal, as this chip has always mapped it, and `base.css` defines no
            `chip-muted` — an idle Thread would otherwise lose its outline entirely.
            Preserved rather than revisited: narrowing five tones to two is a design
            decision, not a consequence of restructuring the surface around it. */}
        <span
          className={`chip chip-${status.tone === "amber" ? "amber" : "teal"}`}
          data-testid="plan-thread-state"
          title={status.note ?? undefined}
        >
          {status.label}
          {!status.enforceable && t("plan.state.observedSuffix")}
        </span>
        <span className="meta tabular">{revision}</span>
        {planControls}
      </div>

      {/*
        Two modes, and which one is on is decided by whether anything sits under the box.

        A document plan with nothing after it *is* this surface: one editable box, and the
        box scrolls rather than the page. So the region becomes a flex column with its
        overflow hidden, which is what gives the box a definite height to fill. Left as a
        scroller it had none — a `flex: 1` child inside `overflow: auto` resolves against
        content, so the textarea collapsed to its first two lines with the rest of the
        surface empty under it, which is what "make the edit screen full height please"
        was reported against.

        A refusal under it changes the answer rather than being squeezed by it. In the
        filling mode the box takes every pixel the block below does not, so a Thread with
        several refusals would shrink the editor towards nothing to keep them all on
        screen — the record pushing the plan off the surface, which is the wrong way round
        for a screen whose whole job is the decision about the plan. So the region scrolls
        instead and the box stands at `DOCUMENT_FLOOR`.
      */}
      <div
        className="col grow"
        style={
          documentPlan && refusals.length === 0
            ? { overflow: "hidden", minHeight: 0, gap: "var(--sp-4)" }
            : { overflow: "auto", minHeight: 0, gap: "var(--sp-4)" }
        }
      >
        {/* The agent wrote a plan; the parser only recognises bullets and numbered lines.
            When it recognises none, this used to render nothing at all — an empty column
            under a heading saying a plan had been proposed. Showing the text as written is
            strictly better than showing that the parse failed. */}
        {documentPlan && (
          <div
            className={refusals.length === 0 ? "col grow" : "col"}
            style={{ gap: "var(--sp-2)", minHeight: 0, flex: refusals.length === 0 ? 1 : "none" }}
          >
            {/* One sentence for the two facts a reader needs: why the step controls are
                absent, and that the text below is the agent's own. Why it is unrendered —
                the source is what was written — is the argument behind *Read it rendered*
                one row up rather than a second sentence here. */}
            <span className="meta" style={{ flex: "none" }}>
              {t("plan.document.note")}
            </span>
            {/* The document, editable. It was a `<pre>`, which is the right shape for
                something you may only read and the wrong one for a plan you are about to
                send back — reported as "I also cannot edit the plan from here". Editing
                does not touch the file: this is the text that will be sent, and the file
                stays the agent's own record until somebody changes it there. */}
            <textarea
              className="mono selectable"
              data-testid="plan-document"
              value={planText}
              onChange={(e) => setDraft(e.target.value)}
              spellCheck={false}
              // `resize: none` because the box is either the size of its region or standing
              // at a floor, and a drag handle in both cases only makes it smaller than the
              // space it has. `minHeight: 0` is what lets it shrink to fill rather than
              // pushing the controls off the bottom; the floor is for the mode where the
              // region scrolls and "fill" has no meaning — see the note on the region.
              style={{
                ...RAW_PLAN,
                width: "100%",
                flex: refusals.length === 0 ? 1 : "none",
                minHeight: refusals.length === 0 ? 0 : DOCUMENT_FLOOR,
                resize: "none",
              }}
            />
          </div>
        )}

        {/* `role="list"` rather than the `listbox` this carried while a supporting column
            was reading a selection off it. There is no selection now, and a listbox whose
            options are never selected announces a control that answers nothing. The label
            is the one `TwoColumn` used to supply. */}
        {steps.length > 0 && (
          <div
            ref={stepsRef}
            role="list"
            aria-label={t("plan.steps.label")}
            style={{ flex: "none", minWidth: 0 }}
          >
            {steps.map((step, i) => (
              <div
                key={`${step.index}-${i}`}
                role="listitem"
                // Named so the pointer gesture can find which row it is over. The
                // index as written, which is what `reorder` takes.
                data-step={i}
                // Pointer events rather than the HTML5 drag model. `dragDropEnabled` is
                // now true so that a file dragged from Finder arrives with a real path,
                // and with it on nothing in this window receives a `dragover` at all —
                // the row would be `draggable`, the handler would run, and no drag would
                // ever begin. That is the same symptom this block was once fixed for, in
                // a different cause, and it is invisible to every test here for the same
                // reason it was then: jsdom dispatches what it is told and has no drag
                // model at all. `lib/reorder.ts` carries the argument.
                onPointerDown={(e) => {
                  if (e.button !== 0 || e.ctrlKey) return;
                  cancelDrag.current?.();
                  cancelDrag.current = beginReorderDrag({
                    origin: { clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId },
                    handle: e.currentTarget,
                    container: stepsRef.current ?? e.currentTarget,
                    attribute: "data-step",
                    // A plan is a column, so the halves run top and bottom.
                    vertical: true,
                    onStart: () => setDragging(i),
                    // Nothing is drawn while the pointer moves: the dragged row already
                    // dims, and a second mark on a list this short reads as two claims
                    // about one gesture.
                    onOver: () => {},
                    onDrop: (point) => {
                      const to = Number.parseInt(point.id, 10);
                      // `i` rather than `dragging`, because this closure was made by the
                      // row that was pressed and is right even after a remount cleared
                      // the state.
                      if (Number.isInteger(to) && to !== i) reorder(i, to);
                      setDragging(null);
                    },
                    onCancel: () => setDragging(null),
                  });
                }}
                className="run-row"
                style={{
                  cursor: "grab",
                  // A hairline under each row, which is the redesign's separator for a
                  // list of things read down rather than chosen between. Inline because
                  // `.run-row` is drawn in three places in this product and only this one
                  // is a numbered list — see `needsOther`: a `.step-row` in `base.css`
                  // owning the hairline is the right home for it.
                  borderBottom: "1px solid var(--tervin-hairline)",
                  opacity: step.skipped ? 0.5 : dragging === i ? 0.4 : 1,
                }}
              >
                {/* Hairline, always, and never coloured by the step's state. The accent in
                    this design means "this needs you", and a plan's steps are a list a
                    reader is composing rather than a queue of requests — so the seam is
                    structure and the state beside it is a word. */}
                <span className="run-seam" aria-hidden="true" />
                {/* 14 above and 14 below, where `.run-body` gives 7 and 14.
                    The asymmetry in the class is right for the row it was written for: a
                    `RunRow` carries `.run-sub` under the command, so the extra space at
                    the bottom is the gap after a *pair* of lines. A plan step draws no
                    sub-line — no runtime tells Tervin which step it is on, so there is no
                    provenance row to hang — and 7/14 under one line reads as a list whose
                    every row has slipped upwards. The redesign draws this row at 14 both
                    ways and `--dc-5` is that number. */}
                <div
                  className="run-body"
                  style={{ padding: "var(--dc-5) var(--sp-7)" }}
                >
                  {/* The ordinal takes the glyph's column, which is what `.run-body`'s
                      first track is for: sized `auto`, so it measures whatever is put in
                      it rather than holding a number in a face Tervin does not choose.
                      Two digits, per the redesign — `01`, not `1` — so a list of ten does
                      not step a character to the right at its tenth row. */}
                  <span
                    className="meta dim tabular"
                    style={{ minWidth: STEP_COLUMN, flex: "none", textAlign: "right" }}
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div className="run-head">
                    {/* `--text-subsection` and not `--text-control`, which is a rung up
                        from the command in a `RunRow` and is meant to be: the redesign
                        draws a step's title at 14.5px against the 12.5px it gives a
                        command, because a step is a sentence a reader is deciding about
                        and a command is a string they are checking. 14 rather than 14.5
                        for `.run-meta`'s reason one component over — there is no 14.5
                        rung on this scale and a sixth size half a pixel from an existing
                        one is drift with a token name on it. */}
                    <span
                      style={{
                        flex: "1 1 190px",
                        minWidth: 0,
                        fontSize: "var(--text-subsection)",
                        textDecoration: step.skipped ? "line-through" : undefined,
                        textWrap: "pretty",
                      }}
                    >
                      {step.description}
                    </span>
                    <span className="run-state">
                      {/* The word the line-through used to be told by alone. It is the
                          reader's own decision about this step and the only per-step state
                          anything reports: `plan.proposed` carries a description and the
                          files a step expects to touch, and no runtime tells Tervin which
                          step it is on — so a `running` or a `done` here would be a state
                          this surface invented. */}
                      <span
                        className={step.skipped ? "run-word tone-ink2" : "run-word tone-muted"}
                      >
                        {step.skipped ? t("plan.step.skipped") : t("plan.step.included")}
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
                        {step.skipped ? t("plan.step.include") : t("plan.step.skip")}
                      </button>
                    </span>
                  </div>
                  {/* The files the agent said this step expects to touch, as text.
                      They were `.chip`s — outlined slabs at a control's corner — and a
                      chip is the shape this product gives a thing you press or a state
                      that is set. Neither is true here: the redesign draws these as bare
                      mono paths spaced apart, and that is the honest shape as well as the
                      one in the mockup.

                      Deliberately not a route into Review, which is what the reference
                      build makes them. Review lists what a diff *contains*, and this is a
                      file an agent said it *expects* to touch before it has written
                      anything — so a link here would resolve for some of them and silently
                      select nothing for the rest, which is the failure the diagnostics
                      dock spends three route words avoiding. `selectable` is what is
                      offered instead: the path can be copied, which is what a reader does
                      with it.

                      `--dc-5` between them is the redesign's 14px, which is wide enough
                      that two paths read as two things without a box around each. */}
                  {step.touches.length > 0 && (
                    <div className="run-detail">
                      <span
                        className="row"
                        style={{
                          gap: "var(--dc-5)",
                          flexWrap: "wrap",
                          marginTop: "var(--dc-1)",
                        }}
                      >
                        {step.touches.map((path) => (
                          <span
                            key={path}
                            className="mono selectable"
                            style={{
                              fontSize: "var(--text-meta)",
                              color: "var(--tervin-ink-2)",
                              minWidth: 0,
                              overflowWrap: "anywhere",
                            }}
                          >
                            {path}
                          </span>
                        ))}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Only where there is something to drag.
            Drawn unconditionally, it sat *under* a plan that had already said "this plan
            is not written as a list, so there are no steps to reorder" *above* it — two
            sentences contradicting each other with the plan between them, so which one you
            believed depended on how far you had scrolled. Reported that way: "I see
            instructions to redrag but what should I redrag?". A plan written as a document
            has no steps at all, and one step cannot be reordered against nothing. */}
        {steps.length > 1 && (
          <div className="meta" style={{ flex: "none", padding: `0 ${ROW_TEXT_INSET}` }}>
            {t("plan.dragHint")}
          </div>
        )}

        {/* The document, under the steps taken out of it.
            This is the only view of it once they are out — the editable box above is
            inside `documentPlan`, which is `!tookSteps` — so a read-only one here meant
            the plan could not be edited at all from the moment a reader started working
            on it. Reported in the same breath as the missing way back: "the middle pane is
            also not allowing edits". It was in a supporting column and that column is
            gone; it is under the list now, which is also where it is read.

            `planText`, not `proposed.rawText`. Rendering the agent's original here meant
            every edit and every reorder was invisible from the moment the reader started
            making them — reported as adding a sixth task, watching the button offer six
            steps, and then seeing the document come back with the original five. The label
            moves with it rather than staying "As the agent wrote it", which would then be
            a caption stating the one thing about this text that is no longer true.

            Editing here is safe against the rewrite effect above, which runs when the
            *steps* move rather than when this changes: prose edits survive, and the
            numbered list is re-derived from the steps if the steps are reordered
            afterwards, which is the whole point of the two being kept in agreement. */}
        {tookSteps && planText && (
          <div className="col" style={{ flex: "none", gap: "var(--sp-2)", minWidth: 0 }}>
            <div className="label">
              {planText === baseText ? t("plan.document.asWritten") : t("plan.document.asStands")}
            </div>
            <textarea
              className="mono selectable"
              data-testid="plan-step-document"
              value={planText}
              onChange={(e) => setDraft(e.target.value)}
              spellCheck={false}
              style={{
                ...RAW_PLAN,
                color: "var(--tervin-ink-2)",
                width: "100%",
                // A floor rather than a fill: this sits in a scrolling column under a list
                // whose length Tervin does not choose, and a `flex: 1` box there would be
                // as tall as its own content and no taller.
                minHeight: DOCUMENT_FLOOR,
                resize: "none",
              }}
            />
          </div>
        )}

        {/* The refusals, last, and kept.
            An action this agent asked for and did not get is the fact a reader deciding
            about the next one most needs, and it is the fact a record of what *ran* cannot
            hold. Drawn from `permission.denied` on the Thread's own append-only stream, so
            there is no version of this surface where a refusal is quietly not shown.

            Nothing is drawn where there are none. An absence of refusals is not a fact
            about this plan worth a paragraph — the Thread having been refused nothing is
            the ordinary case, and a heading over an empty region would read as a section
            that had failed to load. */}
        {refusals.length > 0 && (
          <div className="col" style={{ flex: "none", gap: "var(--sp-2)", minWidth: 0 }}>
            {/* The region's name, and the qualification beside it rather than inside it.
                The reference build writes one string — "refused · and it stays on the
                record" — and at 10.5px tracked and uppercased that measures 257px, which
                `design/columns.test.ts` fails against the 194px a panel header has at the
                narrowest this product lets a list column go. Its instruction is the split
                below: a label names a region and a sentence qualifies it, and a heading
                that has become a sentence is one the narrowest window cuts in half. */}
            <div
              className="row"
              style={{ gap: "var(--sp-2)", alignItems: "baseline", padding: `0 ${ROW_TEXT_INSET}` }}
            >
              {/* Muted, where the reference build draws this kicker in the accent.
                  Not an oversight and not a disagreement: teal as text is a closed list
                  of four call sites, enumerated in `design/components.test.ts` with the
                  note that a fifth is the point at which the gate word becomes a
                  component owning both arms rather than the list growing. This heading
                  would be that fifth, and it is a decision for whoever takes that step —
                  the block is already marked by being the last thing on the surface,
                  under its own rule, with the state word on every row inside it. */}
              <span className="label">refused</span>
              <span className="meta dim">{t("plan.refused.staysOnRecord")}</span>
            </div>
            {/* What follows from a refusal, said once for the group rather than once per
                row: it is the same two facts about every one of them, and repeated under
                each it reads as a disclaimer rather than as something to know.

                Both are shown to be true rather than intended. A `permission.denied` is
                the answer having reached the runtime, which is what "the agent was told"
                means here; and `agent_runtime::handoff` puts every one of these under a
                "Refused actions" heading in the briefing, which is the sentence's second
                half describing code.

                The Ledger is deliberately not claimed. A refusal a *rule* took is written
                to it by `record_refusal`; one a person answered at the approval sheet
                writes an audit row and no ledger run, so "this is in the Ledger" would be
                false about the commonest case. The gap is the host's — see `needsOther` —
                and a sentence here cannot close it. */}
            <span
              className="meta dim"
              style={{ padding: `0 ${ROW_TEXT_INSET}`, textWrap: "pretty", maxWidth: "76ch" }}
            >
              The agent was told, and a refusal travels in the briefing if this work
              moves to another runtime.
            </span>
            {refusals.map((refusal) => (
              <RunRow
                key={refusal.id}
                command={refusal.action}
                actor={refusal.asked}
                gate={gateWords(refusal.authority)}
                state="stopped"
                // Green is what this design reserves for "enforceably gated", and that is
                // exactly and only the two arms where Tervin Rules answered a runtime that
                // was blocked waiting for it. A runtime that refused itself gets the word
                // and no colour: the tint would be Tervin taking credit for a gate it did
                // not hold, which is the honesty rule's own example.
                stateTone={
                  refusal.authority === "tervin" || refusal.authority === "tervin_policy"
                    ? "green"
                    : "muted"
                }
                meta={new Date(refusal.at).toLocaleTimeString([], { hour12: false })}
              >
                {/* The runtime's own words, where it gave any, rather than a sentence
                    Tervin wrote about them. Absent where the event carried none, which is
                    a real shape rather than a missing string: a hook that blocks with no
                    stderr says nothing, and the row is then the action, the state and who
                    stopped it, which is all anybody knows. */}
                {refusal.reason ? (
                  <span
                    className="meta selectable"
                    style={{ textWrap: "pretty", maxWidth: "64ch" }}
                  >
                    {refusal.reason}
                  </span>
                ) : null}
              </RunRow>
            ))}
          </div>
        )}
      </div>

      <div
        className="row"
        style={{
          flex: "none",
          padding: "var(--sp-4) var(--sp-7) 0",
          borderTop: "1px solid var(--tervin-line)",
          gap: "var(--sp-2)",
          flexWrap: "wrap",
        }}
      >
        {/* The plan is a decision point, so the decisions are the controls. Previously the
            only button sent a *revision* and was disabled until something had been edited
            — so a plan you simply agreed with offered nothing to press, and the surface
            gave no clue what happened next. */}
        {/* Approve and Send are for a Thread that is still there to answer. On one that has
            ended they can never act — its process died with its window — and a dim control
            that will never come alive is furniture with a tooltip. Asked directly: "Send
            and approved buttons are still disabled in the plan screen why?". They are not
            drawn there; what is left is the control that works, which is running the plan
            in a new Thread. */}
        {thread.info?.running && (
          <>
            <button
              className="btn btn-primary"
              disabled={busy || !awaitingDecision}
              onClick={() => void approve()}
              title={
                awaitingDecision
                  ? t("plan.approve.why")
                  : t("plan.approve.notWaiting")
              }
            >
              {busy ? t("plan.sending") : t("plan.approve")}
            </button>
            <button
              className="btn"
              disabled={busy || !edited}
              onClick={() => void sendRevision()}
              title={
                edited
                  ? t("plan.sendRevision.why")
                  : t("plan.sendRevision.nothingEdited")
              }
            >
              {busy ? t("plan.sending") : t("plan.sendRevision")}
            </button>
          </>
        )}
        {/* Running a plan later, which is the case every other control here refuses. The
            Thread that wrote it has ended — its process was a child of a window that is
            gone — so nothing can be sent *to it*. That is not a reason the plan cannot be
            acted on: it is a document, and a new Thread can be given it.

            Through the composer rather than straight onto the wire, which is the handoff
            route and carries its guarantee: the text lands in the box, the composer
            switches to starting a new Thread, and nothing leaves until Send is pressed. So
            this is offered whatever the old Thread's state, including the ended one where
            it is the only thing on this surface that can act. */}
        <button
          className="btn"
          data-testid="plan-to-new-thread"
          disabled={busy || !planForNewThread.trim()}
          title={t("plan.newThread.why")}
          onClick={() => {
            s.prepareHandoff(planForNewThread);
            s.setSurface("agents");
            // The safety property and where the text went. The three steps it used to
            // walk through — read it, pick an agent, then send — are the composer the
            // reader is now looking at.
            s.pushNotice(t("plan.newThread.done"));
          }}
        >
          {t("plan.newThread")}
        </button>
        {/* The reason the two controls above can or cannot act, and it has to be readable
            without a hover.

            It shared the buttons' row under `.truncate`, so at any ordinary width it
            elided — "The agent has stopped and nothing here is gated. Revisi…" — and the
            half that was cut is the half that says what to do instead. The full sentence
            was in the `title`, which is the same mistake the inspector toggle made: a
            hover is asked of a reader who is trying to find out why a button is dead, not
            of one who has already decided to press it.

            `flexBasis: 100%` rather than dropping `grow`: the row wraps, so this takes its
            own line under the buttons and wraps there instead of breaking a column narrow
            enough to put one word per line — which is what the wording before it did, and
            is its own way of saying nothing. */}
        <span
          className="meta selectable"
          data-testid="plan-guidance"
          style={{ flexBasis: "100%", textWrap: "pretty" }}
        >
          {guidance}
        </span>
      </div>
      </section>
    </div>
  );
}
