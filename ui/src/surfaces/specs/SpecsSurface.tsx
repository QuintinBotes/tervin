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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
 * is a line count rather than a taste: `RAW_PLAN` sets `text-sm`, whose line is 20px,
 * so 240 is twelve lines.
 * Twelve is what it takes to hold a plan's opening paragraph and the first two or three
 * of its numbered items at once, which is the unit a reader is actually reading: less than
 * that and deciding whether to approve means scrolling a box inside a region that also
 * scrolls, which is the shape the "make the edit screen full height please" report was
 * about one size down.
 */
const DOCUMENT_FLOOR = 240;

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

 * `text-sm` and not the terminal's own size. The detail block read that one, which is
 * the terminal's own size — `⌘=` moves it between 9 and 32 — so zooming a terminal pane
 * resized an agent's prose in a chrome panel. That coupling is right for captured output
 * (`BlocksPanel`) and for a command echoed back to you (`TerminalPane`); a plan is
 * neither. It is the same defect spec 20.10.4 took off the diff's sign column.
 *
 * Colour stays at the call site: in the list this is the plan itself and in the detail
 * column it is a reference beside the step, and a rule cannot carry a value that changes
 * with the role.
 */
const RAW_PLAN =
  "m-0 w-full rounded-md border bg-background p-3 font-mono text-sm break-words whitespace-pre-wrap select-text outline-none focus-visible:ring-2 focus-visible:ring-ring";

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
  authority: "tervin" | "tervin_policy" | "tervin_unconfirmed" | "provider_native" | "unknown";
  /** The Role whose tools refused it (spec 012), absent for a refusal by anything else. */
  role?: string;
  at: string;
}

/**
 * What Tervin could have done about a refusal, said as words rather than implied.
 *
 * The three arms are not three spellings of one fact. `tervin` and `tervin_policy` are
 * Tervin Rules answering a runtime that was blocked waiting for the answer — a real gate.
 * A refusal naming a Role was the Role's tools, decided before the rules were read, and is
 * said as refused rather than stopped: on Claude's hook it is recorded before Tervin knows
 * the answer was heard (spec 012, replan-us3.md).
 * `provider_native` is the runtime's own permission system, or one of the user's hooks,
 * deciding on its own; Tervin saw the decision and did not take it, and saying "stopped"
 * without saying by whom would be presenting an observation as a gate.
 *
 * The fourth arm exists because the wire is the host's and this is a string on it. An
 * authority this build does not know is reported as unknown rather than folded into the
 * nearest one — "not known" is an answer, and a guess here would attribute a decision.
 */
function gateWords({ authority, role }: Refusal): string {
  if (role !== undefined) return t("specs.theRolesToolsRefusedIt", { role });
  switch (authority) {
    case "tervin":
      return t("specs.tervinRulesStoppedIt");
    case "tervin_policy":
      return t("specs.aStandingTervinRuleStopped");
    // Passed on to an agent that acts itself (ACP 2), so it is a refusal and not a stop.
    case "tervin_unconfirmed":
      return t("specs.refusalNotConfirmed");
    case "provider_native":
      return t("specs.theRuntimeStoppedItTervin");
    case "unknown":
      return t("specs.whoStoppedItWasNot");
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
  {
    at: string;
    draft: string | null;
    /** The file as `draft` began from, which a save names as what it replaces (#246). */
    draftBase: string | null;
    steps: Step[];
    tookSteps: boolean;
  }
>();

/**
 * The mounted surface, told when a plan's save has been written. The press's own closure
 * cannot stand in for it: the reader may have left and come back, or moved to another plan,
 * before the answer (#872).
 */
type SaveListener = (threadId: string, at: string, text: string) => void;
const saveListeners = new Set<SaveListener>();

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
const SURFACE = "tv flex min-h-0 min-w-0 flex-1 flex-col gap-4 p-4";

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
        role?: string;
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
          payload.authority === "tervin_unconfirmed" ||
          payload.authority === "provider_native"
            ? payload.authority
            : "unknown",
        role: typeof payload.role === "string" ? payload.role : undefined,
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
  const [draftBase, setDraftBase] = useState<string | null>(null);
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
      setDraftBase(kept.draftBase);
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
    revisions.set(thread.id, { at: proposed.at, draft, draftBase, steps, tookSteps });
  }, [thread, proposed, draft, draftBase, steps, tookSteps]);

  // A save this plan's box was submitted to has been written, by this mount or an earlier one.
  const threadId = thread?.id;
  const proposedAt = proposed?.at;
  useEffect(() => {
    const written: SaveListener = (id, at, text) => {
      // Another plan's box is not over the file this wrote.
      if (id !== threadId || at !== proposedAt) return;
      // The file now holds what the draft did, so the draft stands down and the
      // base moves. Without this the surface stays "edited" against an original
      // that nothing will read again, and *Save to the file* stays enabled over a
      // file that already matches.
      setFileText(text);
      // A draft typed during the save carries on over what the save wrote, not what it
      // replaced, or the next save would be refused as stale (#872).
      setDraftBase(text);
      setDraft((current) => (current === text ? null : current));
    };
    saveListeners.add(written);
    return () => void saveListeners.delete(written);
  }, [threadId, proposedAt]);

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

  // Taken when an edit begins and kept until it is saved or dropped: a file read again
  // later, on a remount or a Thread refresh, is not what this edit was made from (#246).
  useEffect(() => {
    if (draft === null) setDraftBase(null);
    else setDraftBase((taken) => taken ?? baseText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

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
    if (proposed?.path) parts.push(t("specs.planFile", { path: proposed.path }));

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
      <header className="flex flex-none flex-col gap-1">
        <span className="text-xs font-medium text-muted-foreground">{t("specs.specs")}</span>
        <h2 className="text-[15px] font-semibold">{header.title}</h2>
        <p
          data-surface-line=""
          data-testid="specs-line"
          className="max-w-[76ch] text-sm text-muted-foreground [text-wrap:pretty]"
        >
          {header.line}
        </p>
      </header>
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
      <div className={SURFACE}>
        {head}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="specs-plan-gate">
      {/* Centred as a block, because this is the whole of the plan gate rather than a
          panel's missing rows. */}
      <div className="flex flex-1 items-center justify-center">
        {/* What is absent and the way out, and nothing after it. The clause that used to
            follow — every step and the files it expects to touch, before anything is
            written — describes the surface a reader is already standing on and cannot
            act on until they have taken the route it interrupts. */}
        <div data-slot="empty" className="max-w-[62ch] p-6 text-sm text-muted-foreground">{t("specs.noThreadSelected")}{" "}<Shortcut action="surface.agents" otherwise={t("specs.theSurfaceSwitcherAbove")} />{" "}{t("specs.opensAgentsWhereAThread")}</div>
      </div>
        </section>
      </div>
    );
  }

  if (!proposed) {
    return (
      <div className={SURFACE}>
        {head}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="specs-plan-gate">
      <div className="flex flex-1 items-center justify-center">
        <div data-slot="empty" className="max-w-[62ch] p-6 text-sm text-muted-foreground">
        {/* Not "<title> has not proposed a plan": a title is derived from the first
            prompt, so it is arbitrary user text and reads as gibberish mid-sentence.
            The Thread is already named in the header above this panel. */}{t("specs.thisThreadHasNotProposed")}{thread.capabilities?.plan_mode.level === "supported" ? (
          <>
            {" "}
            {/* The condition and the refusal. How the runtime produces one — a call to
                `ExitPlanMode`, made only from a session that began in planning — is the
                mechanism behind both halves and is a sentence a reader skips: what they
                can act on is that starting a new Thread is the only route. */}{t("specs.thisRuntimeSupportsPlanMode")}{" "}<strong>{t("specs.started")}</strong>{" "}{t("specs.inItProposesAPlan")}{/* Offered only where the composer really draws the control — see
                `planLaunchMode`. Written out here rather than shared with the arm
                below, because `empty.dom.test.tsx` reads the routes an empty state
                offers out of this block's own source: a `<Shortcut>` behind a
                function is one that scan cannot see. */}
            {planLaunchMode && (
              <>
                {" "}
                <Shortcut action="thread.new" otherwise={t("specs.newThreadOnTheAgents")} />{" "}{t("specs.startsOneSet")}{" "}<strong>{t("specs.startMode", { label: planLaunchMode.label })}</strong>{" "}{t("specs.inTheComposerBeforeSending")}</>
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
                <Shortcut action="thread.new" otherwise={t("specs.newThreadOnTheAgents")} />{" "}{t("specs.startsAThreadThatCan")}{" "}<strong>{t("specs.startMode", { label: planLaunchMode.label })}</strong>{" "}{t("specs.inTheComposerBeforeSending")}</>
            )}
          </>
        ) : (
          <>{" "}{t("specs.thisRuntimeDoesNotReport")}{thread.capabilities?.plan_mode.level === "unsupported" &&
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
    <Button
      variant="outline"
      size="sm"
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
          .planSave(thread.id, planText, draftBase ?? baseText)
          .then((written) => {
            s.pushNotice(t("plan.save.done", { path: written }));
            // The kept revision moves too: it is what this plan is restored from if the
            // reader left it while the save ran.
            const kept = revisions.get(thread.id);
            if (kept && kept.at === proposed.at) {
              const draft = kept.draft === planText ? null : kept.draft;
              const draftBase = draft === null ? null : planText;
              revisions.set(thread.id, { ...kept, draft, draftBase });
            }
            for (const listener of saveListeners) listener(thread.id, proposed.at, planText);
          })
          .catch((e) => s.pushNotice(describeError(e)))
          .finally(() => setSavingPlan(false));
      }}
    >
      {savingPlan ? t("plan.save.busy") : t("plan.save")}
    </Button>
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
    <span className="min-w-0 text-xs text-muted-foreground">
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
    <div className="flex min-w-0 flex-none flex-wrap items-center gap-2">
      {proposed.path && (
        <Button
          variant="outline"
          size="sm"
          data-testid="plan-open-rendered"
          onClick={() => s.setMarkdownFile(proposed.path!)}
          title={t("plan.rendered.why")}
        >
          {t("plan.rendered")}
        </Button>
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
        <Button
          variant="outline"
          size="sm"
          data-testid="plan-open-pane"
          onClick={() => s.revealThreadPane(thread.id)}
          title={t("plan.pane.why")}
        >
          {t("plan.pane")}
        </Button>
      )}
      {/* Taking the steps out, offered only where the plan numbered its work. This is the
          reader's structure and the label says so — the agent wrote prose, and
          `lib/plansteps.ts` refuses to read headings as steps rather than inventing an
          order nobody stated. Where a plan numbered nothing, no control appears, which is
          the honest answer. */}
      {documentPlan && availableSteps.length > 0 && (
        <Button
          variant="outline"
          size="sm"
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
        </Button>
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
        <Button
          variant="outline"
          size="sm"
          data-testid="plan-back-to-document"
          title={t("plan.backToDocument.why")}
          onClick={() => {
            setSteps([]);
            setTookSteps(false);
          }}
        >
          {t("plan.backToDocument")}
        </Button>
      )}
      {saveState}
      {/* Provenance, which a narrow window used to drop.

          It was `!narrow &&` until the window minimum became the design's 1280 and the
          860px threshold behind that flag became unreachable. The argument it carried is
          worth keeping in view rather than losing with the branch: an absolute path is the
          longest string in the row and the least of what the row is about, so it is the
          first thing a genuinely tight row should give up. Nothing is that tight any more,
          and the ellipsis is what holds it if something ever is. */}
      {proposed.path && (
        <span
          className="min-w-0 overflow-hidden text-xs text-ellipsis whitespace-nowrap text-muted-foreground select-text"
          title={proposed.path}
        >
          {t("plan.onDisk")} <span className="font-mono">{proposed.path}</span>
        </span>
      )}
    </div>
  );

  return (
    // `flex-1` and the two `min-*: 0`, which is the shape every surface in this product is a
    // flex child of `<main>` with: without them the column sizes to its content and the
    // scroller below has nothing to clip against.
    <div className={SURFACE}>
      {head}
      {/* The plan gate, which is the half of this surface phase 3 migrated. Its own
          region rather than more rows under the files, because a reader scrolling the
          project's Specs must not move the decision out from under themselves. */}
      <section
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-4"
        data-testid="specs-plan-gate"
      >
        {/* The control row, which is the surface's own state before it is its controls: what
            the agent is doing, and when the plan on screen was proposed. Both are drawn
            beside the buttons rather than above them because they are the two facts that
            decide whether any of those buttons is worth pressing. */}
        <div className="flex min-w-0 flex-none flex-wrap items-center gap-4">
          <Badge variant="outline" data-testid="plan-thread-state" title={status.note ?? undefined}>
            {status.label}
            {!status.enforceable && t("plan.state.observedSuffix")}
          </Badge>
          <span className="text-xs text-muted-foreground tabular-nums">{revision}</span>
          {planControls}
        </div>

        {/*
          Two modes, and which one is on is decided by whether anything sits under the box.

          A document plan with nothing after it *is* this surface: one editable box, and the
          box scrolls rather than the page. So the region becomes a flex column with its
          overflow hidden, which is what gives the box a definite height to fill. Left as a
          scroller it had none, and the textarea collapsed to its first two lines.

          A refusal under it changes the answer rather than being squeezed by it: the
          region scrolls instead and the box stands at `DOCUMENT_FLOOR`, because the record
          must not push the plan off a screen whose job is the decision about the plan.
        */}
        <div
          className={`flex min-h-0 min-w-0 flex-1 flex-col gap-4 ${
            documentPlan && refusals.length === 0 ? "overflow-hidden" : "overflow-auto"
          }`}
        >
          {/* The agent wrote a plan; the parser only recognises bullets and numbered lines.
              Showing the text as written is strictly better than showing that the parse
              failed. */}
          {documentPlan && (
            <div
              className={`flex min-h-0 min-w-0 flex-col gap-2 ${
                refusals.length === 0 ? "flex-1" : "flex-none"
              }`}
            >
              {/* One sentence for the two facts a reader needs: why the step controls are
                  absent, and that the text below is the agent's own. */}
              <span className="flex-none text-xs text-muted-foreground">
                {t("plan.document.note")}
              </span>
              {/* The document, editable. It was a `<pre>`, which is the right shape for
                  something you may only read and the wrong one for a plan you are about to
                  send back. Editing does not touch the file: this is the text that will be
                  sent, and the file stays the agent's own record until somebody changes it. */}
              <textarea
                data-testid="plan-document"
                value={planText}
                onChange={(e) => setDraft(e.target.value)}
                spellCheck={false}
                // `resize-none` because the box is either the size of its region or standing
                // at a floor, and a drag handle only makes it smaller than the space it has.
                className={`${RAW_PLAN} resize-none ${
                  refusals.length === 0 ? "min-h-0 flex-1" : "flex-none"
                }`}
                style={refusals.length === 0 ? undefined : { minHeight: DOCUMENT_FLOOR }}
              />
            </div>
          )}

          {/* `role="list"` and not a listbox: there is no selection, and a listbox whose
              options are never selected announces a control that answers nothing. */}
          {steps.length > 0 && (
            <div
              ref={stepsRef}
              role="list"
              aria-label={t("plan.steps.label")}
              className="flex min-w-0 flex-none flex-col rounded-xl border bg-card"
            >
              {steps.map((step, i) => (
                <div
                  key={`${step.index}-${i}`}
                  role="listitem"
                  // Named so the pointer gesture can find which row it is over. The
                  // index as written, which is what `reorder` takes.
                  data-step={i}
                  // Pointer events rather than the HTML5 drag model: `dragDropEnabled` keeps
                  // `dragover` from ever reaching this window. `lib/reorder.ts` carries the
                  // argument.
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
                      // dims, and a second mark reads as two claims about one gesture.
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
                  className="flex min-w-0 cursor-grab touch-none items-start gap-3 border-b px-3 py-3 last:border-b-0"
                  style={{ opacity: step.skipped ? 0.5 : dragging === i ? 0.4 : 1 }}
                >
                  {/* The ordinal: a floor rather than a fixed width, and in the interface
                      face. Two digits, so a list of ten does not step a character to the
                      right at its tenth row. */}
                  <span
                    data-testid="plan-step-ordinal"
                    className="flex-none text-right text-xs text-muted-foreground tabular-nums"
                    style={{ minWidth: STEP_COLUMN }}
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex min-w-0 flex-wrap items-start gap-2">
                      <span
                        className={`min-w-0 flex-[1_1_190px] text-sm [text-wrap:pretty] ${
                          step.skipped ? "line-through" : ""
                        }`}
                      >
                        {step.description}
                      </span>
                      <span className="flex items-center gap-2">
                        {/* The word the line-through used to be told by alone. It is the
                            reader's own decision about this step and the only per-step state
                            anything reports: no runtime tells Tervin which step it is on, so
                            a `running` or a `done` here would be a state this surface
                            invented. */}
                        <span data-testid="plan-step-state" className="text-xs text-muted-foreground">
                          {step.skipped ? t("plan.step.skipped") : t("plan.step.included")}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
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
                        </Button>
                      </span>
                    </div>
                    {/* The files the agent said this step expects to touch, as text.
                        Deliberately not a route into Review: Review lists what a diff
                        *contains*, and this is a file an agent said it *expects* to touch,
                        so a link here would resolve for some and silently select nothing
                        for the rest. The path can be selected and copied instead. */}
                    {step.touches.length > 0 && (
                      <span className="flex flex-wrap gap-x-3.5 gap-y-1">
                        {step.touches.map((path) => (
                          <span
                            key={path}
                            className="min-w-0 font-mono text-xs text-muted-foreground select-text [overflow-wrap:anywhere]"
                          >
                            {path}
                          </span>
                        ))}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Only where there is something to drag. Drawn unconditionally it sat under a
              plan that had already said there were no steps to reorder: two sentences
              contradicting each other with the plan between them. */}
          {steps.length > 1 && (
            <div className="flex-none px-3 text-xs text-muted-foreground">{t("plan.dragHint")}</div>
          )}

          {/* The document, under the steps taken out of it. This is the only view of it once
              they are out, and it is editable: a read-only one meant the plan could not be
              edited from the moment a reader started working on it. `planText` and not
              `proposed.rawText`, so every edit and reorder is shown here. Editing is safe
              against the rewrite effect above, which runs when the *steps* move. */}
          {tookSteps && planText && (
            <div className="flex min-w-0 flex-none flex-col gap-2">
              <div className="text-xs font-medium text-muted-foreground">
                {planText === baseText ? t("plan.document.asWritten") : t("plan.document.asStands")}
              </div>
              <textarea
                data-testid="plan-step-document"
                value={planText}
                onChange={(e) => setDraft(e.target.value)}
                spellCheck={false}
                // A floor rather than a fill: this sits in a scrolling column under a list
                // whose length Tervin does not choose.
                className={`${RAW_PLAN} resize-none text-muted-foreground`}
                style={{ minHeight: DOCUMENT_FLOOR }}
              />
            </div>
          )}

          {/* The refusals, last, and kept. An action this agent asked for and did not get is
              the fact a reader deciding about the next one most needs, and the fact a record
              of what *ran* cannot hold. Drawn from `permission.denied` on the Thread's own
              append-only stream, so there is no version of this surface where a refusal is
              quietly not shown. Nothing is drawn where there are none. */}
          {refusals.length > 0 && (
            <div className="flex min-w-0 flex-none flex-col gap-2">
              {/* The region's name, and the qualification beside it rather than inside it:
                  a label names a region and a sentence qualifies it. */}
              <div className="flex items-baseline gap-2 px-3">
                <span className="text-xs font-medium text-muted-foreground">{t("specs.refused")}</span>
                <span className="text-xs text-muted-foreground">{t("plan.refused.staysOnRecord")}</span>
              </div>
              {/* What follows from a refusal, said once for the group. Both halves are
                  shown to be true rather than intended: a `permission.denied` is the answer
                  having reached the runtime, and `agent_runtime::handoff` puts every one of
                  these under "Refused actions" in the briefing. The Ledger is deliberately
                  not claimed: a refusal a person answered at the approval sheet writes an
                  audit row and no ledger run. A Role's refusal on Claude's hook is recorded
                  before Tervin knows it was heard, so with one here "was told" is not said. */}
              <span className="max-w-[76ch] px-3 text-xs text-muted-foreground [text-wrap:pretty]">
                {refusals.some((r) => r.role !== undefined)
                  ? t("specs.aRefusalTravelsInThe")
                  : t("specs.theAgentWasToldAnd")}
              </span>
              {refusals.map((refusal) => (
                <div
                  key={refusal.id}
                  data-testid="plan-refusal"
                  className="flex min-w-0 flex-col gap-1 rounded-xl border bg-card px-3 py-2.5"
                >
                  <div className="flex min-w-0 flex-wrap items-start gap-2">
                    <span
                      className="min-w-0 flex-[1_1_190px] font-mono text-sm [overflow-wrap:anywhere]"
                      title={refusal.action}
                    >
                      {refusal.action}
                    </span>
                    <span className="flex items-center gap-2 text-xs tabular-nums">
                      {/* Green is what this design reserves for "enforceably gated", and
                          that is exactly and only the two arms where Tervin Rules answered a
                          runtime that was blocked waiting for it. A runtime that refused
                          itself gets the word and no colour: the tint would be Tervin taking
                          credit for a gate it did not hold. */}
                      <span
                        data-testid="plan-refusal-state"
                        className={
                          refusal.role === undefined &&
                          (refusal.authority === "tervin" || refusal.authority === "tervin_policy")
                            ? "text-success"
                            : "text-muted-foreground"
                        }
                      >
                        {refusal.role === undefined && refusal.authority !== "tervin_unconfirmed"
                          ? "stopped"
                          : "refused"}
                      </span>
                      <span className="text-muted-foreground">
                        {new Date(refusal.at).toLocaleTimeString([], { hour12: false })}
                      </span>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                    <span>{refusal.asked}</span>
                    <span aria-hidden="true">·</span>
                    <span>{gateWords(refusal)}</span>
                  </div>
                  {/* The runtime's own words, where it gave any, rather than a sentence
                      Tervin wrote about them. Absent where the event carried none. */}
                  {refusal.reason ? (
                    <span className="max-w-[64ch] text-xs text-muted-foreground select-text [text-wrap:pretty]">
                      {refusal.reason}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-none flex-wrap items-center gap-2 border-t pt-4">
          {/* The plan is a decision point, so the decisions are the controls.

              Approve and Send are for a Thread that is still there to answer. On one that
              has ended they can never act, and a dim control that will never come alive is
              furniture with a tooltip; what is left is the control that works, which is
              running the plan in a new Thread. */}
          {thread.info?.running && (
            <>
              <Button
                disabled={busy || !awaitingDecision}
                onClick={() => void approve()}
                title={
                  awaitingDecision
                    ? t("plan.approve.why")
                    : t("plan.approve.notWaiting")
                }
              >
                {busy ? t("plan.sending") : t("plan.approve")}
              </Button>
              <Button
                variant="outline"
                disabled={busy || !edited}
                onClick={() => void sendRevision()}
                title={
                  edited
                    ? t("plan.sendRevision.why")
                    : t("plan.sendRevision.nothingEdited")
                }
              >
                {busy ? t("plan.sending") : t("plan.sendRevision")}
              </Button>
            </>
          )}
          {/* Running a plan later, which is the case every other control here refuses. The
              Thread that wrote it has ended, but the plan is a document and a new Thread
              can be given it.

              Through the composer rather than straight onto the wire, which is the handoff
              route and carries its guarantee: the text lands in the box, the composer
              switches to starting a new Thread, and nothing leaves until Send is pressed. */}
          <Button
            variant="outline"
            data-testid="plan-to-new-thread"
            disabled={busy || !planForNewThread.trim()}
            title={t("plan.newThread.why")}
            onClick={() => {
              s.prepareHandoff(planForNewThread);
              s.setSurface("agents");
              // The safety property and where the text went.
              s.pushNotice(t("plan.newThread.done"));
            }}
          >
            {t("plan.newThread")}
          </Button>
          {/* The reason the controls above can or cannot act, readable without a hover and
              on its own line so it wraps there instead of breaking a narrow column into one
              word per line. */}
          <span
            className="basis-full text-xs text-muted-foreground select-text [text-wrap:pretty]"
            data-testid="plan-guidance"
          >
            {guidance}
          </span>
        </div>
      </section>
    </div>
  );
}
