/**
 * First run: three steps, skippable at every one of them, and never in the way.
 *
 * Spec 19.1 designs the flow and `spec_file.md`'s first acceptance criterion is what it
 * is for — *"a developer can open a project and begin real shell work within seconds"*.
 * Those two pull in opposite directions, and the resolution is structural rather than
 * careful: the pane is already open behind this. `App`'s startup effect restores the
 * session or opens a first pane in the same pass that asks whether this profile has seen
 * onboarding, so Escape does not have to *build* a terminal to land in one — it only has
 * to get out of the way of the one that is already there.
 *
 * ## An overlay, not a sixth surface
 *
 * The same argument the five zones make about universal search: this is something you do
 * over the workspace and leave. A surface would also make it a place you can navigate
 * *to*, and a first-run flow you can walk back into from the nav is not a first-run flow.
 *
 * ## Nothing is applied until Continue, and the screen says when that is
 *
 * Step 2 is a list of offers. Rendering it writes nothing, ticking a box writes nothing,
 * and moving between steps writes nothing: the only thing in the whole flow that changes
 * this machine is {@link useWorkspace.applyOnboardingChoices}, and it is handed the
 * explicit list of what was left ticked. So the moment is named on screen — see
 * {@link NOTHING_CHANGED_YET} — rather than left to be inferred from a button's label.
 *
 * What follows applying is a summary of where every write landed, and a row that failed
 * says so beside the ones that did not. A summary that listed only successes would be
 * the same defect as no summary at all.
 *
 * The other thing on these steps that changes something is step 3's disclosure picker,
 * which writes the level it names as it is pressed. It is last for that reason:
 * everything before it is reading, then one deliberate act of applying.
 *
 * ## The scrim does not close it
 *
 * Every other overlay in this workspace closes on a click outside, and this one must not.
 * Leaving records an answer under the store's `ONBOARDING_KEY` row, so a stray click would
 * spend the profile's one first run — and unlike a palette, there is no second way in except a
 * button in Settings the user does not know about yet. Escape and a labelled control are
 * the two ways out, which is one more than most dialogs here offer.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type * as api from "../lib/api";
import type { ImportedPalette } from "../design/theme-file";
import {
  ONBOARDING_STEPS,
  useWorkspace,
  type OnboardingSelection,
  type OnboardingStep,
  type SurveyState,
} from "../lib/store";
import {
  DISCLOSURE_LEVELS,
  DISCLOSURE_NAMES,
  DISCLOSURE_NOTES,
  DISCLOSURE_READS_TODAY,
} from "../lib/disclosure";
import { tierLabel } from "../lib/threadstate";

/** The mockup's own words for each step, unembellished. */
const TITLES: Record<OnboardingStep, string> = {
  1: "Where do you work today?",
  2: "Here is what Tervin found",
  3: "How much do you want to see?",
};

/**
 * What step 1 promises, narrowed to what the next screen actually offers.
 *
 * "Tervin brings your setup across" is the mockup's line and it is on screen verbatim,
 * one line above this. Left alone it reads as a machine-wide migration, which this is
 * not: some of what Tervin can *read* has nowhere here to go — see
 * {@link NOT_CARRIED_ACROSS} — and everything that does is offered one box at a time.
 */
export const IMPORT_SCOPE =
  "The next step lists what Tervin found on this machine, with a box beside each thing " +
  "it can bring across. Nothing here is changed until you have been through that list.";

/**
 * The mockup's line for step 2, with the moment it stops being true named.
 *
 * "Nothing has been changed yet" is a claim with an expiry, and a screen that made it
 * without saying when it expires is the reason people click through consent screens. The
 * second half is the only sentence on the step that says which control writes.
 */
export const NOTHING_CHANGED_YET =
  "Nothing has been changed yet. Uncheck anything you would rather keep separate — " +
  "nothing is written until you press Apply and continue.";

/**
 * What Tervin read and cannot carry across, said on the screen that shows it.
 *
 * Every one of these is on step 2 as an observation with no box beside it, and an
 * observation with no box is exactly the shape a reader fills in for themselves. Three
 * different reasons, none of them "not built yet":
 *
 * - the shell, the prompt and the SSH hosts are read where they live, every time they
 *   are used, so copying them into Tervin would create a second copy to go stale;
 * - VS Code's tab width has no setting here to go into — a terminal's tab stops belong
 *   to the programs running in it — and inventing one to hold an imported value would
 *   be a control that changes nothing;
 * - VS Code's keybindings file is read and named, never mapped, because a command id
 *   from another application does not name anything Tervin can do. The bindings
 *   themselves do not cross the IPC boundary at all — see `VsCodeFound` for why a field
 *   that nothing draws was deleted rather than left carried.
 */
export const NOT_CARRIED_ACROSS =
  "Some of what Tervin found stays where it is. Your shell, your prompt and your SSH " +
  "hosts are read from their own files whenever they are used, so there is nothing to " +
  "copy. VS Code's tab width has no setting here to go into, and its keybindings file " +
  "is named rather than mapped onto Tervin's keyboard.";

/**
 * The claim about the network, in the form a test proves.
 *
 * The mockup closes on "Nothing leaves this machine until you run an agent", and spec
 * 19.5 said onboarding may print it *only if a test enumerates every outbound call*.
 * `crates/tervin-app/tests/nothing_leaves_this_machine.rs` is that enumeration, and
 * writing it is what settled the wording — by showing the mockup's absolute to be false.
 * Three things reach the network with no turn involved: discovery asks each configured
 * model endpoint whether it is running, opening a saved SSH connection reaches that host,
 * and asking whether an SSH host is up opens a connection to it.
 *
 * What the enumeration does prove is the claim `README.md` and `SECURITY.md` already
 * make, and it is about **content rather than timing**: the turn on the wire is exactly
 * the prompt the user typed and the text of the `Attachment`s they chose, asserted byte
 * for byte against a real endpoint. So that is what this says. It is a stronger sentence
 * than the hedge it replaces and a narrower one than the mockup's — which is what having
 * evidence does to a claim.
 *
 * The exceptions are not left implicit: {@link PRIVACY_ENUMERATED} names all three on the
 * closing step, where the mockup's closing line was meant to go.
 */
export const PRIVACY_LINE =
  "Tervin sends nothing you did not attach. Your scrollback, your files and your " +
  "environment stay on this machine unless you attach them yourself — an agent turn " +
  "carries the prompt you typed and what you chose to put with it, and nothing else.";

/**
 * Where Tervin's own process reaches the network, on the step the flow closes on.
 *
 * Three places, which is the whole list, and each is named rather than summarised —
 * "and a few others" is how an enumeration stops being one. The last sentence is the
 * part that keeps this true next year: the Rust test fails on a fourth, so this
 * paragraph cannot quietly become a description of an older build.
 *
 * The agent sentence is here because it is the one a reader would otherwise supply
 * wrongly. Tervin spawns Claude Code, an ACP agent or Codex as a program of its own,
 * and that program talks to its own provider over its own connection — which is what
 * the mockup's "until you run an agent" was pointing at, and it is not something
 * Tervin's own enumeration can speak for.
 */
export const PRIVACY_ENUMERATED =
  "Tervin opens a network connection in three places, and all three are listed in " +
  "SECURITY.md: a model endpoint you configured, which is an address on this machine " +
  "unless you changed it; an SSH host when you open a saved connection, which is told " +
  "one thing, that the pane is Tervin; and that host again when you ask whether it is " +
  "reachable, which sends nothing at all. An agent you run is a separate program and " +
  "talks to its own provider. A test fails when a fourth place appears.";

/**
 * One thing on the checklist: something Tervin can bring across, and where it came from.
 *
 * The id is what the summary comes back keyed by, so it is built here and nowhere else.
 * `apply` is the whole of what accepting it does, which means a row cannot be drawn
 * without the write it stands for being decided in the same breath — there is no path
 * where a box exists on screen and nothing knows what ticking it would do.
 */
interface Offer {
  id: string;
  label: string;
  /** The evidence: the file it was read from, or the profile's own description. */
  detail?: string;
  apply: (into: OnboardingSelection) => void;
}

/**
 * Everything on this machine that Tervin can actually carry across.
 *
 * Only four kinds, and the shortness of the list is the honest part: an agent install,
 * the terminal font, an imported palette, a folder to remember. Everything else the
 * survey found is drawn as an observation with no box beside it — see
 * {@link NOT_CARRIED_ACROSS}, which says so in words on the same screen.
 */
function offersFrom(survey: api.OnboardingSurvey): Offer[] {
  const offers: Offer[] = [];

  for (const candidate of survey.profiles ?? []) {
    offers.push({
      id: `profile:${candidate.profile.id}`,
      label: candidate.profile.name,
      detail: candidate.source,
      // The profile exactly as it was offered. It carries the *name* of any credential
      // its alias set and never the value, and sending it back unchanged is what keeps
      // that true — see `api.OnboardingChoices`.
      apply: (into) => into.profiles.push(candidate.profile),
    });
  }

  const font = fontOffer(survey.vscode);
  if (font) offers.push(font);

  for (const palette of survey.palettes ?? []) {
    // A refused palette has no offer: there is nothing to import from it. It is still
    // drawn, with its reason, which is the rule `onboarding.rs` keeps refusals in the
    // response for.
    if (palette.outcome.state !== "read") continue;
    const imported: ImportedPalette = {
      // The application's own spelling, because it becomes the theme's name in the
      // picker and `iterm2` is not what anybody calls it.
      source: palette.display_name,
      path: palette.path,
      profile: palette.profile,
      colors: palette.outcome.colors,
    };
    offers.push({
      id: `palette:${palette.display_name}`,
      label: `${palette.display_name} palette`,
      detail: palette.path,
      apply: (into) => into.palettes.push(imported),
    });
  }

  for (const folder of survey.folders ?? []) {
    offers.push({
      id: `folder:${folder.path}`,
      label: folder.display,
      detail: folder.source,
      // The real path, never the abbreviated one on the label beside it: a `~` is for
      // reading and opens nothing.
      apply: (into) => into.folders.push(folder.path),
    });
  }

  return offers;
}

/** The font VS Code is set to, when it is set to one Tervin can use. */
function fontOffer(vscode: api.VsCodeFound | undefined): Offer | null {
  if (!vscode) return null;
  const patch: NonNullable<OnboardingSelection["appearance"]> = {};
  if (vscode.font_family) patch.fontFamily = vscode.font_family;
  if (vscode.font_size !== undefined) patch.fontSize = vscode.font_size;
  // A VS Code that set neither is a VS Code with nothing to offer, and a box beside an
  // empty value is a control that does nothing.
  if (patch.fontFamily === undefined && patch.fontSize === undefined) return null;

  return {
    id: "appearance:font",
    label: "Terminal font",
    detail: [patch.fontFamily, patch.fontSize !== undefined ? `${patch.fontSize}` : null]
      .filter(Boolean)
      .join(" at "),
    apply: (into) => {
      into.appearance = patch;
    },
  };
}

/** What the user left ticked, in the shape the two writers take it in. */
function selectionFrom(offers: Offer[], declined: ReadonlySet<string>): OnboardingSelection {
  const selection: OnboardingSelection = {
    profiles: [],
    folders: [],
    appearance: null,
    palettes: [],
  };
  for (const offer of offers) {
    if (!declined.has(offer.id)) offer.apply(selection);
  }
  return selection;
}

export function Onboarding() {
  const s = useWorkspace();
  const step = s.onboardingStep;
  const survey = s.onboardingSurvey;
  const forward = useRef<HTMLButtonElement | null>(null);

  // What was *unticked*, rather than what was ticked. Everything found is offered by
  // default — the mockup's line is "uncheck anything you would rather keep separate" —
  // and a set of acceptances would have to be seeded when the survey arrives, which is
  // one render after this state exists. Held here rather than in the step so that going
  // back from step 3 does not silently re-tick what somebody unticked.
  const [declined, setDeclined] = useState<ReadonlySet<string>>(new Set());
  const offers = useMemo(
    () => (survey.state === "read" ? offersFrom(survey.survey) : []),
    [survey],
  );

  // Asked once, when step 2 first comes up. Not at mount: it spawns a probe per agent
  // adapter, and a user who skips at step 1 should not have paid for a subprocess.
  // Re-entering the flow from Settings re-uses the answer for the same reason.
  useEffect(() => {
    if (step === 2 && survey.state === "unread") void s.runOnboardingSurvey();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, survey.state]);

  // Takes the keyboard on open, like every other overlay here: `overlayOpen` has
  // already stopped the pane underneath from resolving keys, and without this Tab
  // would start from the top of a document that is behind a scrim. The forward
  // control rather than the skip, because Return is the answer people press and it
  // should move the flow on rather than end it.
  useEffect(() => {
    if (step !== null) forward.current?.focus();
  }, [step]);

  if (step === null) return null;

  return (
    <div
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="Set up Tervin"
      data-testid="onboarding"
      // No `onClick` closing it. See the note at the top of this file: leaving spends
      // the profile's one first run, and a scrim swallows clicks aimed at nothing.
      style={{ display: "grid", placeItems: "start center", paddingTop: "8vh", zIndex: 170 }}
    >
      <div
        className="overlay-surface col"
        style={{ width: "min(720px, 94vw)", maxHeight: "80vh" }}
      >
        <div className="panel-header">
          <span className="label">Set up Tervin</span>
          <span className="meta grow" data-testid="onboarding-progress">
            Step {step} of {ONBOARDING_STEPS}
          </span>
          <button
            className="btn btn-xs btn-ghost"
            data-testid="onboarding-skip"
            // Named for what it does rather than "Close": this control ends the flow
            // and records that it ended, and a user pressing it deserves to know that
            // from the label rather than from the absence of it next launch.
            title="Leave setup. It will not open again; Settings → Appearance can run it."
            onClick={() => s.dismissOnboarding()}
          >
            Skip setup
          </button>
        </div>

        <div className="col grow" style={{ overflow: "auto", minHeight: 0, padding: "var(--sp-6)", gap: "var(--sp-4)" }}>
          <div>
            {/* The section rung. It was the same 14/600 pair Settings drew its two
                section headings at, and it moves with them: spec 20.10.6 owns that
                decision and `design/overlays.test.ts` records that this call site was
                waiting on it. There is no `Field` under a step, so this was never the
                inversion Settings had — it is the same role, and a role written twice
                is a role that drifts. */}
            <div className="section-title">{TITLES[step]}</div>
            {step === 1 && (
              <div className="meta" style={{ maxWidth: "68ch", marginTop: "var(--sp-0)" }}>
                Tervin brings your setup across. This takes about a minute.
              </div>
            )}
          </div>

          {step === 1 && <StepOne />}
          {step === 2 && (
            <StepTwo
              survey={survey}
              offers={offers}
              declined={declined}
              applied={s.onboardingApplied}
              applyError={s.onboardingApplyError}
              onToggle={(id, accept) =>
                setDeclined((current) => {
                  const next = new Set(current);
                  if (accept) next.delete(id);
                  else next.add(id);
                  return next;
                })
              }
              onRetry={() => void s.runOnboardingSurvey()}
            />
          )}
          {step === 3 && <StepThree applied={s.onboardingApplied} />}
        </div>

        <div
          className="row"
          style={{
            gap: "var(--sp-2)",
            padding: "var(--sp-4) var(--sp-6)",
            borderTop: "1px solid var(--tervin-hairline)",
          }}
        >
          {/* The privacy sentence sits on the footer of every step rather than only on
              the last one. It is the claim the whole flow rests on, and a reader who
              leaves at step 1 is exactly the reader who has not been told it yet. */}
          <span className="meta grow" data-testid="onboarding-privacy" style={{ textWrap: "pretty" }}>
            {PRIVACY_LINE}
          </span>
          {step > 1 && (
            <button
              className="btn"
              data-testid="onboarding-back"
              onClick={() => s.setOnboardingStep((step - 1) as OnboardingStep)}
            >
              Back
            </button>
          )}
          {/* The applying control exists only where there is something to apply. A
              survey still running has no list yet, and a machine with nothing on it
              never will — in both cases the honest forward control is the one that
              moves the step, and a button labelled "Apply" that applied nothing would
              be a lie told by a label. */}
          {step === 2 && s.onboardingApplied === null && offers.length > 0 ? (
            <button
              ref={forward}
              className="btn btn-primary"
              data-testid="onboarding-apply"
              // The one control in the flow that writes, and it says so. Disabled only
              // while its own writes are in flight, with the label saying which —
              // a control that greys out and explains nothing is the defect this
              // codebase's own indication table exists to catch.
              disabled={s.onboardingApplying}
              title={
                s.onboardingApplying
                  ? "Writing the items you left ticked."
                  : "Apply the ticked items, then continue. This is the first thing in setup that changes anything."
              }
              onClick={() => {
                void (async () => {
                  await s.applyOnboardingChoices(selectionFrom(offers, declined));
                  // Only when it happened. A host that refused the call has changed
                  // nothing, and the screen that says so is the one whose button can
                  // try again.
                  if (useWorkspace.getState().onboardingApplied !== null) {
                    s.setOnboardingStep(3);
                  }
                })();
              }}
            >
              {s.onboardingApplying ? "Applying…" : "Apply and continue"}
            </button>
          ) : step < ONBOARDING_STEPS ? (
            <button
              ref={forward}
              className="btn btn-primary"
              data-testid="onboarding-next"
              // Live while the survey runs. What is behind it is a step, not a result,
              // and disabling the only way forward because a probe is slow would make
              // the flow feel stuck at the one point it has nothing to say yet.
              onClick={() => s.setOnboardingStep((step + 1) as OnboardingStep)}
            >
              Continue
            </button>
          ) : (
            <button
              ref={forward}
              className="btn btn-primary"
              data-testid="onboarding-done"
              onClick={() => s.completeOnboarding()}
            >
              Start working
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Step 1 — where the work is, and what this flow will and will not do.
 *
 * The project root is a real answer to the step's own question: it is the directory
 * Tervin has open right now, indexed and watched, and it is the one thing on this screen
 * that is already true. Absent until the environment read lands, and said as absent
 * rather than drawn as an empty path.
 */
function StepOne() {
  const s = useWorkspace();
  const root = s.environment?.project_root;

  return (
    <div className="col" style={{ gap: "var(--sp-4)" }}>
      <div className="meta" data-testid="onboarding-import-note" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        {IMPORT_SCOPE}
      </div>

      <Section
        label="Open now"
        // The step's own question, answered where it is asked. There is deliberately no
        // folder picker on this screen: one already exists in the command palette, and a
        // second route into `chooseProject` from inside an overlay would report its
        // failures onto the notice rail that this overlay is drawn on top of — an
        // indication nobody could read, which is worse than the extra keystroke.
        note="A different one is opened from the command palette, under Open a different project."
      >
        {root ? (
          <div className="mono selectable" data-testid="onboarding-project-root">
            {root}
          </div>
        ) : (
          <div className="meta">
            Tervin has not been able to read which directory it opened. The next step
            says what it could read.
          </div>
        )}
      </Section>
    </div>
  );
}

/**
 * Step 2 — what was found, what can be brought across, and afterwards what was.
 *
 * Two screens in one step. Before applying it is a checklist: everything Tervin can
 * carry across has a box, ticked, and everything else is an observation with none.
 * After applying it is the summary — see {@link AppliedSummary} — because a report of
 * what was written and a list of offers are different things and only one of them can
 * be true at a time.
 *
 * Every quantity here is the length of a list that is on the same screen. `onboarding.rs`
 * is built so that is the only thing it can be — nothing in the response is a count — and
 * this component keeps that property on the near side of the boundary: "six folders" has
 * to be six paths a reader can check, or it is a number they have to take on trust.
 *
 * A source that is not on this machine is absent from the response and draws nothing.
 * There is deliberately no empty row anywhere below: "VS Code: none" would be a claim
 * about a machine, and the survey does not make it.
 */
function StepTwo({
  survey,
  offers,
  declined,
  applied,
  applyError,
  onToggle,
  onRetry,
}: {
  survey: SurveyState;
  offers: Offer[];
  declined: ReadonlySet<string>;
  applied: api.AppliedItem[] | null;
  applyError: string | null;
  onToggle: (id: string, accept: boolean) => void;
  onRetry: () => void;
}) {
  if (applied !== null) return <AppliedSummary items={applied} />;

  if (survey.state === "unread" || survey.state === "running") {
    return (
      <div className="meta" data-testid="onboarding-survey-running">
        Looking at this machine. Tervin asks each agent it knows about whether it is
        installed, which runs a program per agent, so this is the slow step.
      </div>
    );
  }

  if (survey.state === "failed") {
    return (
      <div className="col" style={{ gap: "var(--sp-3)" }}>
        <div className="tone-amber" data-testid="onboarding-survey-failed" style={{ textWrap: "pretty" }}>
          Tervin could not look at this machine: {survey.reason}. Nothing was found and
          nothing is claimed — this is not the same as a machine with nothing on it.
        </div>
        <div>
          <button className="btn" data-testid="onboarding-survey-retry" onClick={onRetry}>
            Look again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="col" style={{ gap: "var(--sp-4)" }}>
      {applyError && (
        <div className="tone-amber" data-testid="onboarding-apply-failed" style={{ textWrap: "pretty" }}>
          Nothing was applied: {applyError}. This machine is exactly as it was, and the
          list below is still a list of offers.
        </div>
      )}
      <SurveyFindings survey={survey.survey} offers={offers} declined={declined} onToggle={onToggle} />
    </div>
  );
}

/**
 * What applying did, line by line, with the failures beside the successes.
 *
 * A row that failed is drawn, never dropped. A summary that listed only what worked is
 * the same defect as no summary at all — worse, because it reads as complete.
 */
function AppliedSummary({ items }: { items: api.AppliedItem[] }) {
  if (items.length === 0) {
    return (
      <div className="meta" data-testid="onboarding-applied-none" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        Nothing was applied, because nothing was left ticked. This machine is exactly as
        it was.
      </div>
    );
  }

  return (
    <div className="col" style={{ gap: "var(--sp-3)" }} data-testid="onboarding-applied">
      <div className="meta" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        What was changed, and where. Everything else Tervin found is still where it was.
      </div>
      {items.map((item) => (
        <div key={item.id} className="col" data-testid={`onboarding-applied-${item.id}`} style={{ gap: "var(--sp-0)" }}>
          <div className="row" style={{ gap: "var(--sp-3)" }}>
            <span>{item.label}</span>
            {item.detail && (
              <span className="meta truncate" title={item.detail}>
                {item.detail}
              </span>
            )}
          </div>
          {item.outcome.state === "wrote" ? (
            <div className="meta" style={{ textWrap: "pretty" }}>
              Written to <span className="mono selectable">{item.outcome.path}</span>
            </div>
          ) : (
            <div className="meta tone-amber" style={{ textWrap: "pretty" }}>
              {item.outcome.reason}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** A tickable offer: the thing, the evidence for it, and nothing else. */
function Choice({
  offer,
  declined,
  onToggle,
  children,
}: {
  offer: Offer | undefined;
  declined: ReadonlySet<string>;
  onToggle: (id: string, accept: boolean) => void;
  children?: React.ReactNode;
}) {
  // An offer this build did not produce draws nothing rather than an unticked row: a box
  // beside something that would not be applied is the silent dead control DESIGN.md
  // rejects.
  if (!offer) return null;
  const accepted = !declined.has(offer.id);

  return (
    <div className="col" style={{ gap: "var(--sp-0)" }}>
      <label className="row" style={{ gap: "var(--sp-2)", cursor: "pointer" }}>
        <input
          type="checkbox"
          checked={accepted}
          data-testid={`onboarding-choice-${offer.id}`}
          onChange={(e) => onToggle(offer.id, e.target.checked)}
        />
        <span>{offer.label}</span>
        {offer.detail && (
          <span className="meta mono truncate" title={offer.detail}>
            {offer.detail}
          </span>
        )}
      </label>
      {children}
    </div>
  );
}

function SurveyFindings({
  survey,
  offers,
  declined,
  onToggle,
}: {
  survey: api.OnboardingSurvey;
  offers: Offer[];
  declined: ReadonlySet<string>;
  onToggle: (id: string, accept: boolean) => void;
}) {
  const byId = new Map(offers.map((offer) => [offer.id, offer]));
  const empty =
    !survey.profiles &&
    !survey.agents &&
    !survey.shell &&
    !survey.prompt &&
    !survey.ssh &&
    !survey.multiplexers &&
    !survey.project &&
    !survey.vscode &&
    !survey.palettes &&
    !survey.folders;

  return (
    <div className="col" style={{ gap: "var(--sp-4)" }}>
      <div className="meta" data-testid="onboarding-consent-note" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        {NOTHING_CHANGED_YET}
      </div>

      {empty && (
        <div className="meta" data-testid="onboarding-survey-empty">
          Tervin found none of the things it knows how to look for: no agent installs, no
          shell it could question, no SSH configuration, no VS Code, no terminal with a
          palette in a file. That is what it looked for, not everything that is here.
        </div>
      )}

      {survey.project && (
        <Section label="Project">
          <div className="mono selectable">{survey.project.root}</div>
          {survey.project.truncated && (
            <div className="meta">
              The walk stopped at its limit, so the index holds part of this tree rather
              than all of it.
            </div>
          )}
        </Section>
      )}

      {survey.shell && (
        <Section label="Shell">
          <div className="mono selectable">{survey.shell.program ?? survey.shell.shell ?? "unknown"}</div>
          {/* The `--version` line verbatim. Absent when the shell did not answer, and
              then nothing is drawn: a version guessed from the binary's name is the
              kind of small invention this whole survey is shaped against. */}
          {survey.shell.version && <div className="meta">{survey.shell.version}</div>}
          {survey.shell.integration && (
            <div className="meta">
              {survey.shell.integration.installed
                ? `Tervin's hook is in ${survey.shell.integration.rc_path ?? "your startup file"}.`
                : "Tervin's hook is not installed. Settings → Shell integration installs it, and Blocks are limited until it is."}
            </div>
          )}
          {survey.shell.installed && survey.shell.installed.length > 0 && (
            <List
              items={survey.shell.installed.map((profile) => ({
                key: profile.id,
                primary: profile.name,
                secondary: profile.program,
              }))}
            />
          )}
        </Section>
      )}

      {survey.prompt && survey.prompt.length > 0 && (
        <Section label="Prompt">
          {/* Rendered exactly as the rc file spells it, with the file beside it. The
              prompt is what the ANSI palette draws, which is why this is here at all. */}
          <List
            items={survey.prompt.map((finding, i) => ({
              key: `${finding.kind}-${finding.name}-${i}`,
              primary: finding.name,
              // Which of the two this is, drawn rather than left to be inferred:
              // "Oh My Zsh" and "powerlevel10k" on adjacent rows with only a file
              // beside them is a list you have to already understand to read.
              secondary: `${finding.kind} · ${finding.source}`,
            }))}
          />
        </Section>
      )}

      {survey.profiles && survey.profiles.length > 0 && (
        <Section
          label="Agent installs"
          note="Kept apart, one profile each. Two installs on one machine are usually two accounts, and each profile carries its own configuration directory so an account cannot answer for the other."
        >
          {survey.profiles.map((candidate) => (
            <Choice
              key={candidate.profile.id}
              offer={byId.get(`profile:${candidate.profile.id}`)}
              declined={declined}
              onToggle={onToggle}
            />
          ))}
        </Section>
      )}

      {survey.agents && survey.agents.length > 0 && (
        <Section label="Agents on this machine">
          <List
            items={survey.agents.map((agent) => {
              // The probe's own words for an open question, which the row above already
              // carries. Held here so the notes under it do not say it a second time.
              const reason =
                agent.presence.state === "installed" ? null : agent.presence.reason;
              return {
                key: agent.runtime_id,
                primary: agent.display_name,
                // What a probe concluded, never flattened into "found". An agent whose
                // search could not reach a conclusion says whose question is open.
                secondary:
                  agent.presence.state === "installed"
                    ? [tierLabel(agent.tier), agent.presence.version, agent.presence.path]
                        .filter(Boolean)
                        .join(" · ")
                    : `${tierLabel(agent.tier)} · ${reason}`,
                // Everything else the probe wanted the user to know, verbatim and in its
                // own order. Codex's is what makes this load-bearing — "Tervin reads
                // Codex but cannot gate it: `codex exec` has no approval request to
                // answer" — and a first-run screen that listed the agent with a tier
                // badge and left that sentence off would be claiming a gate Tervin does
                // not have, on the one screen a reader has nothing to check it against.
                notes: agent.notes?.filter((note) => note !== reason),
              };
            })}
          />
        </Section>
      )}

      {survey.ssh && survey.ssh.hosts.length > 0 && (
        <Section
          label="SSH hosts"
          // No box, and the note says why rather than leaving a reader to notice. There
          // is nothing here to import: Tervin opens this file when a connection is made,
          // so a copy of these hosts would be a second list to go out of date.
          note="Read from the configuration file when you open a connection, and not contacted. There is nothing to bring across — Tervin uses the file itself."
        >
          <div className="meta mono selectable">{survey.ssh.config_path}</div>
          <List
            items={survey.ssh.hosts.map((host) => ({
              key: `${host.alias}-${host.target}`,
              primary: host.alias,
              // The file that declared it, and only when that is not the file named
              // above this list. Every host in a config with no `Include` carries the
              // same path, and repeating it once per row says nothing; a host that came
              // from somewhere else is the case the field exists for.
              secondary: [
                host.target,
                host.source_file === survey.ssh?.config_path ? null : host.source_file,
              ]
                .filter(Boolean)
                .join(" · "),
            }))}
          />
          {survey.ssh.warnings?.map((warning) => (
            <div key={warning} className="meta tone-amber" style={{ textWrap: "pretty" }}>
              {warning}
            </div>
          ))}
        </Section>
      )}

      {survey.multiplexers && survey.multiplexers.length > 0 && (
        <Section label="Sessions you can attach to">
          <List
            items={survey.multiplexers.map((session) => ({
              key: `${session.program}-${session.name}`,
              primary: `${session.program} · ${session.name}`,
              secondary: [session.detail, session.attached ? "attached" : null]
                .filter(Boolean)
                .join(" · "),
            }))}
          />
        </Section>
      )}

      {survey.vscode && (
        <Section label="VS Code">
          {survey.vscode.settings_path && (
            <div className="meta mono selectable">{survey.vscode.settings_path}</div>
          )}
          {/* One box for the font, because Tervin has one font and one size and a
              reader who wants the family without the size is choosing between two
              halves of the same setting. The values are on the row. */}
          <Choice offer={byId.get("appearance:font")} declined={declined} onToggle={onToggle} />
          {survey.vscode.tab_size !== undefined && (
            <div className="meta" style={{ textWrap: "pretty" }}>
              Tab width is {survey.vscode.tab_size} in VS Code. There is no box beside it
              because Tervin has no tab-width setting to put it in: a terminal's tab stops
              belong to the programs running in it.
            </div>
          )}
          {/* The file, not a count of what is in it. A number here would be a quantity
              with no list beside it — the one shape this screen does not draw — and the
              bindings themselves are VS Code's business until something maps them. */}
          {survey.vscode.keybindings_path && (
            <div className="meta">
              Custom keybindings read from{" "}
              <span className="mono selectable">{survey.vscode.keybindings_path}</span>.
              Nothing has been mapped onto Tervin's keyboard.
            </div>
          )}
          {survey.vscode.notes?.map((note) => (
            <div key={note} className="meta tone-amber" style={{ textWrap: "pretty" }}>
              {note}
            </div>
          ))}
        </Section>
      )}

      {survey.palettes && survey.palettes.length > 0 && (
        <Section
          label="Terminal colours"
          note="The sixteen ANSI colours are what a prompt framework draws itself out of, so a terminal whose file Tervin will not read is listed here with the reason rather than left out."
        >
          {survey.palettes.map((palette) => (
            <Palette
              key={`${palette.source}-${palette.path}`}
              palette={palette}
              offer={byId.get(`palette:${palette.display_name}`)}
              declined={declined}
              onToggle={onToggle}
            />
          ))}
        </Section>
      )}

      {survey.folders && survey.folders.length > 0 && (
        <Section
          label="Folders you have worked in"
          note="Read from the project list an agent keeps beside its own configuration. Each one is a directory that is there right now; accepting it adds it to the jump list and opens nothing."
        >
          {survey.folders.map((folder) => (
            <Choice
              key={folder.path}
              offer={byId.get(`folder:${folder.path}`)}
              declined={declined}
              onToggle={onToggle}
            />
          ))}
        </Section>
      )}

      <div className="meta" data-testid="onboarding-not-carried" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        {NOT_CARRIED_ACROSS}
      </div>
    </div>
  );
}

/**
 * One terminal's palette: sixteen swatches, or the sentence saying why there are not.
 *
 * A refused entry is drawn rather than dropped, which is the rule `onboarding.rs` keeps
 * refusals in the response for: a list of four terminals that silently skips the fifth
 * reads as one that checked it and found nothing. It has no box, because there is
 * nothing behind it to accept — the sixteen colours were not read.
 *
 * A palette that *was* read is registered as a theme and is not applied by accepting
 * it: `themeId` is untouched, and the picker in Settings is where a choice makes it
 * real. The note under the imported theme says which parts of it are the user's.
 */
function Palette({
  palette,
  offer,
  declined,
  onToggle,
}: {
  palette: api.PaletteImport;
  offer: Offer | undefined;
  declined: ReadonlySet<string>;
  onToggle: (id: string, accept: boolean) => void;
}) {
  if (palette.outcome.state !== "read") {
    return (
      <div className="col" style={{ gap: 4 }}>
        <div className="row" style={{ gap: "var(--sp-2)" }}>
          <span>{palette.display_name}</span>
          <span className="meta mono truncate" title={palette.path}>
            {palette.profile ? `${palette.profile} · ${palette.path}` : palette.path}
          </span>
        </div>
        <div
          className="meta tone-amber"
          data-testid={`onboarding-palette-refused-${palette.source}`}
          style={{ textWrap: "pretty" }}
        >
          {palette.outcome.reason}
        </div>
      </div>
    );
  }

  const { colors, notes } = palette.outcome;
  return (
    <Choice offer={offer} declined={declined} onToggle={onToggle}>
      <div className="row" style={{ gap: "var(--sp-0)" }} data-testid={`onboarding-palette-${palette.source}`}>
        {colors.map((color, i) => (
          <span
            key={`${color}-${i}`}
            // The colour itself is the whole content, so it carries its own text
            // alternative: a swatch with no name is a decoration, and this one is
            // evidence.
            title={color}
            aria-label={color}
            style={{
              width: 14,
              height: 14,
              background: color,
              border: "1px solid var(--tervin-hairline)",
            }}
          />
        ))}
      </div>
      {notes?.map((note) => (
        <div key={note} className="meta" style={{ textWrap: "pretty" }}>
          {note}
        </div>
      ))}
    </Choice>
  );
}

/**
 * Step 3 — the one question on this screen whose answer is written down.
 *
 * The same three levels Settings offers, from the same vocabulary, so the picker here
 * and the picker there cannot come to describe a level differently. It also carries
 * `DISCLOSURE_READS_TODAY`, which is what actually reads the level today — a first-run
 * screen is the worst possible place to describe behaviour the product does not have,
 * because it is read once, by somebody with nothing to check it against.
 *
 * The summary of what applying did is drawn here as well as on the step it happened on,
 * because this is the screen a user lands on after pressing the button and the one they
 * leave from. A report of what was written to somebody's machine that they have to press
 * Back to see is a report nobody reads.
 */
function StepThree({ applied }: { applied: api.AppliedItem[] | null }) {
  const s = useWorkspace();

  return (
    <div className="col" style={{ gap: "var(--sp-3)" }}>
      {applied !== null && (
        <div
          className="col"
          style={{
            gap: "var(--sp-3)",
            paddingBottom: "var(--sp-3)",
            borderBottom: "1px solid var(--tervin-hairline)",
          }}
        >
          <AppliedSummary items={applied} />
        </div>
      )}

      <div className="meta" style={{ maxWidth: "68ch" }}>
        You can change this later in Settings — it only affects how much Tervin explains.
      </div>

      <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
        {DISCLOSURE_LEVELS.map((level) => (
          <button
            key={level}
            className="btn"
            data-testid={`onboarding-disclosure-${level}`}
            aria-pressed={s.disclosure === level}
            title={DISCLOSURE_NOTES[level]}
            onClick={() => s.setDisclosure(level)}
            style={{
              borderColor: s.disclosure === level ? "var(--tervin-accent)" : undefined,
              color: s.disclosure === level ? "var(--tervin-accent)" : undefined,
            }}
          >
            {DISCLOSURE_NAMES[level]}
          </button>
        ))}
      </div>

      <div className="meta" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        {DISCLOSURE_NOTES[s.disclosure]}
      </div>
      <div
        className="meta"
        data-testid="onboarding-reads-today"
        style={{ maxWidth: "68ch", textWrap: "pretty" }}
      >
        {DISCLOSURE_READS_TODAY}
      </div>

      {/* The closing disclosure, on the step the flow closes on. The footer carries the
          claim on every step; this is where its three exceptions are named, because a
          claim whose exceptions live somewhere else is a claim with a footnote nobody
          reads. */}
      <div
        className="meta"
        data-testid="onboarding-privacy-enumerated"
        style={{
          maxWidth: "68ch",
          textWrap: "pretty",
          paddingTop: "var(--sp-3)",
          borderTop: "1px solid var(--tervin-hairline)",
        }}
      >
        {PRIVACY_ENUMERATED}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ helpers

function Section({
  label,
  note,
  children,
}: {
  label: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="col" style={{ gap: "var(--sp-2)" }}>
      <div>
        <div className="label">{label}</div>
        {note && (
          <div className="meta" style={{ maxWidth: "68ch", marginTop: 2, textWrap: "pretty" }}>
            {note}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

/**
 * A finding and the evidence for it, in the two columns every section here uses.
 *
 * `notes` is a third line rather than more of the second, because what goes in it is a
 * sentence rather than a value: a probe's own account of what it could not establish,
 * which is too long for a `mono` column and is the half a reader most needs to see.
 */
function List({
  items,
}: {
  items: { key: string; primary: string; secondary?: string; notes?: string[] }[];
}) {
  return (
    <div className="col" style={{ gap: "var(--sp-0)" }}>
      {items.map((item) => (
        <div key={item.key} className="col" style={{ gap: 1 }}>
          <div className="row" style={{ gap: "var(--sp-3)" }}>
            <span>{item.primary}</span>
            {item.secondary && (
              <span className="meta mono truncate" title={item.secondary}>
                {item.secondary}
              </span>
            )}
          </div>
          {item.notes?.map((note) => (
            <div key={note} className="meta" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
              {note}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
