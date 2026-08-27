/**
 * First run: one dialog, four rows, and a count derived from them.
 *
 * Spec 19.1 designed this as a three-step wizard and spec 21.7 replaced the form while
 * keeping every sentence: *"a wizard implies an order that these steps do not have"*.
 * You can install the shell hook before or after choosing a project and neither blocks
 * the other, so a sequence forced somebody who wanted one of the four through all of
 * them and implied a dependency that does not exist. Four independent rows in one 620px
 * dialog is the same information without the false order.
 *
 * `spec_file.md`'s first acceptance criterion is what this is measured against — *"a
 * developer can open a project and begin real shell work within seconds"* — and the
 * resolution is structural rather than careful: the pane is already open behind this.
 * `App`'s startup effect restores the session or opens a first pane in the same pass
 * that asks whether this profile has seen onboarding, so Escape does not have to
 * *build* a terminal to land in one; it only has to get out of the way of the one that
 * is already there.
 *
 * ## The count is derived and there is no bar
 *
 * `n of 4 done` is counted off {@link setupRows} at render and stored nowhere. A
 * progress bar would imply both an ordering and a knowable duration and these rows have
 * neither — the same rule as everywhere else in Paper Chrome: nothing spins with no
 * known end. Each row's `done` is a claim about this machine rather than about what the
 * user has clicked, so a hook installed from Settings a moment ago is already counted.
 *
 * ## An overlay, not a sixth surface
 *
 * The same argument the five zones make about universal search: this is something you
 * do over the workspace and leave. A surface would also make it a place you can
 * navigate *to*, and a first-run flow you can walk back into from the nav is not a
 * first-run flow.
 *
 * ## Nothing is applied until Apply, and the screen says when that is
 *
 * The fourth row is a list of offers. Rendering it writes nothing and ticking a box
 * writes nothing: the only thing in the whole dialog that changes this machine is
 * {@link useWorkspace.applyOnboardingChoices}, handed the explicit list of what was left
 * ticked. So the moment is named on screen — see {@link NOTHING_CHANGED_YET} — rather
 * than left to be inferred from a button's label. What follows applying is a summary of
 * where every write landed, and a row that failed says so beside the ones that did not.
 *
 * The one other control that writes is the shell row's install, and it is the row's own
 * named action rather than something the dialog does on the way past.
 *
 * ## The disclosure level is not a row
 *
 * It is a preference rather than a setup step and it is the one thing in spec 19's step
 * 3 with a safe default: it ships as Standard, it lives in Settings, and this dialog's
 * closing line points at it. Spec 19.4's constraint is untouched — Expert removes
 * explanation and never a safety confirmation — and `disclosure.safety.dom.test.tsx`
 * is what holds it, statically, over every confirmation in the product.
 *
 * ## The scrim does not close it
 *
 * Every other overlay in this workspace closes on a click outside, and this one must
 * not. Leaving records an answer under the store's `ONBOARDING_KEY` row, so a stray
 * click would spend the profile's one first run — and unlike a palette, there is no
 * second way in except a control in Settings and a palette row the user does not know
 * about yet. Escape and two labelled controls are the ways out.
 */

import { useEffect, useMemo, useRef, useState } from "react";
// A value import rather than the type-only one this file used to carry: the shell row
// installs the hook itself, which is the first call this component makes.
import * as api from "../lib/api";
import type { ImportedPalette } from "../design/theme-file";
import {
  describeError,
  useWorkspace,
  type OnboardingSelection,
  type SurveyState,
} from "../lib/store";
import { DISCLOSURE_NAMES, DISCLOSURE_READS_TODAY } from "../lib/disclosure";
import { tierLabel } from "../lib/threadstate";

/** The dialog's own title, which is what it is for rather than which step it is on. */
const TITLE = "Set up Tervin";

/**
 * What the row promises, narrowed to what it actually offers.
 *
 * "Bring your setup across" is the row's name and it reads as a machine-wide migration
 * left alone, which this is not: some of what Tervin can *read* has nowhere here to go —
 * see {@link NOT_CARRIED_ACROSS} — and everything that does is offered one box at a time.
 *
 * **Four words of this changed and the claim did not.** It opened "The next step lists",
 * which was true of the wizard and became false the moment the four steps became four
 * rows with no order between them: a sentence pointing at a step, in a dialog with no
 * steps, sends a reader looking for a screen that is not coming.
 *
 * Its second sentence — "Nothing here is changed until you have been through that list"
 * — is gone, and it is the one cut on this screen worth arguing about. It was the consent
 * claim, and the consent claim is still made: {@link NOTHING_CHANGED_YET} is the next
 * line under this one wherever there are boxes to tick, and it says the same thing with
 * the control that ends it named. Two sentences making one promise is the shape that
 * lets a reader skip both. Where this line is drawn *without* that one — a survey that
 * has not come back — there is nothing on screen to tick and no Apply to press, so there
 * is no consent to take yet.
 */
export const IMPORT_SCOPE =
  "What Tervin found on this machine, with a box beside each thing it can bring across.";

/**
 * The mockup's consent line, with the moment it stops being true named.
 *
 * "Nothing has been changed yet" is a claim with an expiry, and a screen that made it
 * without saying when it expires is the reason people click through consent screens.
 * The second half is the only sentence in the dialog that says which control writes,
 * and it names that control by its label — which is why the label is still "Apply and
 * continue" now that there is no step to continue to: the sentence is the one this
 * repository's tests hold in place, and the row it continues into is the summary.
 */
export const NOTHING_CHANGED_YET =
  "Nothing has been changed yet. Uncheck anything you would rather keep separate — " +
  "nothing is written until you press Apply and continue.";

/**
 * What Tervin read and cannot carry across, said on the row that shows it.
 *
 * Every one of these is in the fourth row as an observation with no box beside it, and
 * an observation with no box is exactly the shape a reader fills in for themselves.
 * Three different reasons, none of them "not built yet":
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
 *
 * Only the first of those three is in the sentence now. The other two are stated on the
 * rows they are about — the tab width beside the number Tervin read, the keybindings
 * beside the file it read them from — and a paragraph that said them again a screen
 * lower was one machine described twice. The shell and the prompt keep their clause
 * here because neither has a row of its own: the Prompt section draws what it found and
 * has nothing to say about why there is no box beside it.
 *
 * "Some of what Tervin found stays where it is" opened it and no longer does. It was a
 * heading for the sentence behind it, and the sentence behind it names the three things
 * and says what happens to them — which is the same claim, arrived at with the evidence
 * attached rather than announced first.
 */
export const NOT_CARRIED_ACROSS =
  "Your shell, your prompt and your SSH hosts are read from their own files whenever " +
  "they are used, so there is nothing to copy.";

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
 * The exceptions are not left implicit: {@link PRIVACY_ENUMERATED} names all four at
 * the foot of the dialog, where the mockup's closing line was meant to go.
 *
 * Three sentences became two and no fact left. The middle one said that the scrollback,
 * the files and the environment stay here *unless you attach them yourself*, which is
 * the first sentence's own condition read back — so the three nouns moved into the
 * first, where they are what "you did not attach" is about, and the clause that repeated
 * the condition went. Shortening this any further would take out one of the three, and
 * a privacy line that named two of them would be read as a list.
 */
export const PRIVACY_LINE =
  "Tervin sends nothing you did not attach — not your scrollback, not your files, not " +
  "your environment. An agent turn carries the prompt you typed and what you chose to " +
  "put with it, and nothing else.";

/**
 * Where Tervin's own process reaches the network, at the foot of the dialog.
 *
 * Four places, which is the whole list, and each is named rather than summarised —
 * "and a few others" is how an enumeration stops being one. The last sentence is the
 * part that keeps this true next year: the Rust test fails on a fifth, so this
 * paragraph cannot quietly become a description of an older build.
 *
 * The fourth place carries its condition in the same breath, because it is the one
 * destination in the list Tervin chose rather than the user: the update check ships
 * off, and no request goes to GitHub until it is turned on in Settings. Stating the
 * place without the gate would read as a call that simply happens, which is exactly
 * the claim `no_request_leaves_before_consent` exists to disprove.
 *
 * The agent sentence is here because it is the one a reader would otherwise supply
 * wrongly. Tervin spawns Claude Code, an ACP agent or Codex as a program of its own,
 * and that program talks to its own provider over its own connection — which is what
 * the mockup's "until you run an agent" was pointing at, and it is not something
 * Tervin's own enumeration can speak for.
 */
export const PRIVACY_ENUMERATED =
  "Tervin opens a network connection in four places, all listed in SECURITY.md: a " +
  "model endpoint you configured, which is an address on this machine unless you " +
  "changed it; an SSH host when you open a saved connection, told one thing — that " +
  "the pane is Tervin; that host again when you ask whether it is reachable, which " +
  "sends nothing; and GitHub's releases API when you ask for an update check, which " +
  "ships off and asks nothing until you turn it on in Settings. An agent you run is a " +
  "separate program and talks to its own provider. A test fails when a fifth place " +
  "appears.";

/**
 * The dialog's width, in pixels, as the v3 build draws it.
 *
 * Narrower than the 720 the wizard used, and the reason is the content rather than
 * taste: a wizard step was one subject at a time and could use the width, while four
 * rows stacked in one card are read down a column — and 620 keeps the sentences under
 * them inside the measure the rest of the product sets at `68ch`.
 */
export const DIALOG_WIDTH = 620;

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
 * {@link NOT_CARRIED_ACROSS}, which says so in words in the same row.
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

// ------------------------------------------------------------------ the four rows

/**
 * One of the four rows: what it is about, where it stands, and whether that is settled.
 *
 * `word` is a state word and never an icon — `docs/DESIGN.md` rejects a tick standing in
 * for one — and it is literally true of the machine rather than of the flow: a row whose
 * survey has not come back says it is reading, which is a different claim from "none".
 *
 * `done` is what {@link doneCount} counts, and it is a fact rather than a click: it says
 * the thing the row is about is true here. Nothing records that a row was visited, so
 * re-running setup after installing the hook from Settings opens on a row already done.
 */
export interface SetupRow {
  id: "shell" | "project" | "agents" | "import";
  label: string;
  word: string;
  done: boolean;
}

/** Everything the four rows are derived from, in one argument so the rule is one call. */
export interface SetupInput {
  survey: SurveyState;
  environment: api.ShellEnvironment | null;
  /** What applying returned, or null while the fourth row is still a list of offers. */
  applied: api.AppliedItem[] | null;
  /** How many things the survey found that Tervin can actually carry across. */
  offers: number;
}

/** The survey's findings, or null in the three states where there are none to read. */
function found(survey: SurveyState): api.OnboardingSurvey | null {
  return survey.state === "read" ? survey.survey : null;
}

/**
 * The state word for a row whose subject the survey has not reported on.
 *
 * Three of the four rows need this and each of the three would otherwise invent its own
 * wording for the same three facts. "Not read" rather than "none": a survey that has not
 * answered is not evidence that a machine has nothing on it, which is the distinction
 * the whole `SurveyState` type exists to keep.
 */
function unreadWord(survey: SurveyState): string {
  return survey.state === "running" || survey.state === "unread"
    ? "reading this machine"
    : "not read";
}

/**
 * Which shell's hook the first row is about, and where that hook stands.
 *
 * The status comes from the live environment in preference to the survey, and that is
 * the difference between a row that updates and one that does not: `refreshEnvironment`
 * re-reads `integration` after an install, while the survey is a snapshot that costs a
 * probe per agent adapter to take again. The survey is the fallback for the name, and
 * for a workspace whose environment read failed.
 *
 * A shell with no `IntegrationStatus` at all gets no install control. Tervin would be
 * offering to append a line it has not been told the text of, to a file it has not been
 * told the name of, on the strength of a `$SHELL` it parsed itself.
 */
export function shellSubject(input: SetupInput): {
  shell: api.IntegrationStatus["shell"] | null;
  status: api.IntegrationStatus | null;
} {
  const survey = found(input.survey);
  const named = survey?.shell?.shell ?? shellNamed(input.environment?.shell);
  if (!named) return { shell: null, status: null };
  const live = (input.environment?.integration ?? []).find((s) => s.shell === named);
  return { shell: named, status: live ?? survey?.shell?.integration ?? null };
}

/**
 * The shell `$SHELL` names, as the status list spells it.
 *
 * `environment.shell` is a path to a program and `IntegrationStatus["shell"]` is the
 * shell's own name, and for two of the five they differ: the binary is `nu` and `pwsh`
 * where the status says `nushell` and `power_shell`. This is `Shell::detect` in
 * `crates/shell-integration/src/lib.rs:121-127` read back on this side, and it is a
 * table rather than a guess for that reason — every arm below is an arm there.
 *
 * A program that matches none of them is `null` rather than passed through: the row's
 * whole job is to say which shell it is talking about, and a name Rust would not
 * recognise is one nothing here can install a hook for.
 */
function shellNamed(path: string | null | undefined): api.IntegrationStatus["shell"] | null {
  if (!path) return null;
  const program = (path.split("/").filter(Boolean).pop() ?? "").toLowerCase();
  switch (program) {
    case "zsh":
      return "zsh";
    case "bash":
    case "sh":
      return "bash";
    case "fish":
      return "fish";
    case "pwsh":
    case "powershell":
      return "power_shell";
    case "nu":
    case "nushell":
      return "nushell";
    default:
      return null;
  }
}

/** Where the project row's path comes from: the survey, then what the app has open. */
export function projectRoot(input: SetupInput): string | null {
  const root = found(input.survey)?.project?.root ?? input.environment?.project_root;
  return root ? root : null;
}

/**
 * The four rows, in the order they are drawn, derived and never stored.
 *
 * Written as one function over one input rather than four expressions inside the
 * component, because `n of 4 done` has to be counted off exactly what is on screen: a
 * count computed separately from the rows is a count that can disagree with them.
 */
export function setupRows(input: SetupInput): SetupRow[] {
  const survey = found(input.survey);

  const { status } = shellSubject(input);
  const shell: SetupRow = {
    id: "shell",
    label: "Shell integration",
    word: status ? (status.installed ? "installed" : "not installed") : unreadWord(input.survey),
    done: status?.installed === true,
  };

  const root = projectRoot(input);
  const project: SetupRow = {
    id: "project",
    label: "Project",
    word: root ? "open" : unreadWord(input.survey),
    done: root !== null,
  };

  // An agent with an `unknown` presence was looked for and not settled, which is not the
  // same as one that is not here — `AgentPresence` has no "absent" member for exactly
  // that reason. So the word counts installs and the rows underneath carry the probe's
  // own sentence about each open question.
  const agents = survey?.agents ?? [];
  const installed = agents.filter((a) => a.presence.state === "installed").length;
  const agentRow: SetupRow = {
    id: "agents",
    label: "Agents on this machine",
    word: survey
      ? installed > 0
        ? `${installed} found`
        : agents.length > 0
          ? "none confirmed"
          : "none found"
      : unreadWord(input.survey),
    done: installed > 0,
  };

  // Done when the question has been answered, which includes a machine with nothing to
  // answer it about: a row that could never be completed would leave `3 of 4` on screen
  // for good, which is a count claiming there is something left to do when there is not.
  // The word says which of the two it was rather than letting them read the same.
  const applied = input.applied;
  const importRow: SetupRow = {
    id: "import",
    label: "Bring your setup across",
    word: applied
      ? applied.length > 0
        ? "applied"
        : "nothing was ticked"
      : survey
        ? input.offers > 0
          ? `${input.offers} to bring across`
          : "nothing found to bring across"
        : unreadWord(input.survey),
    done: applied !== null || (survey !== null && input.offers === 0),
  };

  return [shell, project, agentRow, importRow];
}

/** The count in the header: rows in the done state, counted at render and stored nowhere. */
export function doneCount(rows: SetupRow[]): string {
  return `${rows.filter((row) => row.done).length} of ${rows.length} done`;
}

// ------------------------------------------------------------------ the dialog

export function Onboarding() {
  const s = useWorkspace();
  const survey = s.onboardingSurvey;
  const card = useRef<HTMLDivElement | null>(null);

  // What was *unticked*, rather than what was ticked, and held in the store rather than
  // here. This component unmounts whenever the dialog steps aside for an approval sheet,
  // and a refusal that died with it would come back ticked — see
  // `WorkspaceState.onboardingDeclined`.
  const declined = useMemo(() => new Set(s.onboardingDeclined), [s.onboardingDeclined]);
  const offers = useMemo(
    () => (survey.state === "read" ? offersFrom(survey.survey) : []),
    [survey],
  );

  const input: SetupInput = {
    survey,
    environment: s.environment,
    applied: s.onboardingApplied,
    offers: offers.length,
  };
  const rows = setupRows(input);
  const byId = new Map(rows.map((row) => [row.id, row]));

  // Asked once, on open. Three of the four rows are built out of it, so unlike the
  // wizard — where step 1 was drawn before the probe was paid for — there is no row
  // here worth drawing without it. Re-entering from Settings re-uses the answer, which
  // is what keeps a second run from spawning a second subprocess per agent adapter.
  useEffect(() => {
    if (survey.state === "unread") void s.runOnboardingSurvey();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [survey.state]);

  // Takes the keyboard on open, like every other overlay here: `overlayOpen` has already
  // stopped the pane underneath from resolving keys, and without this Tab would start
  // from the top of a document that is behind a scrim. The card rather than a control,
  // which is `SettingsPanel`'s idiom and matters more here: the only primary control in
  // this dialog ends setup, and focusing it would make Return — the key people press at
  // a dialog — the one that leaves.
  useEffect(() => {
    card.current?.focus();
  }, []);

  return (
    <div
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label={TITLE}
      data-testid="onboarding"
      // No `onClick` closing it. See the note at the top of this file: leaving spends
      // the profile's one first run, and a scrim swallows clicks aimed at nothing.
      style={{ display: "grid", placeItems: "start center", paddingTop: "8vh", zIndex: 170 }}
    >
      <div
        ref={card}
        tabIndex={-1}
        className="overlay-surface col"
        style={{ width: `min(${DIALOG_WIDTH}px, 94vw)`, maxHeight: "80vh" }}
      >
        <div className="panel-header">
          <span className="label">{TITLE}</span>
          {/* Counted off the rows that are on screen, at render. There is no bar: a bar
              implies an order and a knowable duration, and these four rows have
              neither. */}
          <span className="meta grow" data-testid="onboarding-progress">
            {doneCount(rows)}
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

        <div
          className="col grow"
          style={{
            overflow: "auto",
            minHeight: 0,
            padding: "var(--sp-6)",
            gap: "var(--sp-5)",
          }}
        >
          <SurveyProgress survey={survey} onRetry={() => void s.runOnboardingSurvey()} />

          <Row row={byId.get("shell")!}>
            <ShellRow input={input} />
          </Row>

          <Row row={byId.get("project")!}>
            <ProjectRow input={input} />
          </Row>

          <Row row={byId.get("agents")!}>
            <AgentsRow survey={survey} />
          </Row>

          <Row row={byId.get("import")!}>
            <ImportRow
              survey={survey}
              offers={offers}
              declined={declined}
              applied={s.onboardingApplied}
              applying={s.onboardingApplying}
              applyError={s.onboardingApplyError}
              onToggle={(id, accept) => s.setOnboardingOffer(id, accept)}
              onApply={() => void s.applyOnboardingChoices(selectionFrom(offers, declined))}
            />
          </Row>

          {/* The level, which is deliberately not a fifth row: it is a preference with a
              safe default rather than a setup step, and it is already answered. What is
              on screen is where it lives and what reads it, so a reader who wants it
              knows where to go and is not told the product does more with it than it
              does. */}
          <div className="col" style={{ gap: "var(--sp-2)" }}>
            {/* No third clause about what the level affects: `DISCLOSURE_READS_TODAY`
                is the next line on screen and answers that in full, including the half
                this one could not say — that no level removes a safety confirmation. */}
            <div className="meta" data-testid="onboarding-disclosure-note" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
              Tervin explains at the {DISCLOSURE_NAMES[s.disclosure]} level. Settings →
              Appearance is where that changes.
            </div>
            <div
              className="meta"
              data-testid="onboarding-reads-today"
              style={{ maxWidth: "68ch", textWrap: "pretty" }}
            >
              {DISCLOSURE_READS_TODAY}
            </div>
          </div>

          {/* The closing disclosure. The footer carries the claim; this is where its
              three exceptions are named, because a claim whose exceptions live somewhere
              else is a claim with a footnote nobody reads. */}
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

        <div
          className="row"
          style={{
            gap: "var(--sp-2)",
            padding: "var(--sp-4) var(--sp-6)",
            borderTop: "1px solid var(--tervin-hairline)",
          }}
        >
          {/* The privacy sentence is on the footer rather than at the foot of the scroll,
              because it is the claim the whole dialog rests on and a reader who leaves
              without scrolling is exactly the reader who has not been told it yet. */}
          <span className="meta grow" data-testid="onboarding-privacy" style={{ textWrap: "pretty" }}>
            {PRIVACY_LINE}
          </span>
          <button
            className="btn btn-primary"
            data-testid="onboarding-done"
            title="Close setup. Anything left undone is reachable from Settings."
            onClick={() => s.completeOnboarding()}
          >
            Start working
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * One row: its name, its state word, and whatever evidence it has under them.
 *
 * A word and never a tick. `docs/DESIGN.md` rejects an icon standing in for a state, and
 * on this screen it would be the whole content of the row — four green ticks say nothing
 * about which shell, which directory or which agent.
 */
function Row({ row, children }: { row: SetupRow; children: React.ReactNode }) {
  return (
    <div
      className="col"
      data-testid={`onboarding-row-${row.id}`}
      data-done={row.done ? "true" : "false"}
      style={{ gap: "var(--sp-2)" }}
    >
      <div
        className="row"
        style={{ gap: "var(--sp-3)", justifyContent: "space-between" }}
      >
        {/* The bare class and no `grow` beside it: `design/components.test.ts` reads the
            section rung's call sites out of the source by the exact attribute, and a
            second word in it takes this file off that list without anything changing on
            screen. The row's own layout pushes the word right. */}
        <div className="section-title">{row.label}</div>
        <span data-testid={`onboarding-state-${row.id}`}>{row.word}</span>
      </div>
      {children}
    </div>
  );
}

/**
 * The one thing the whole dialog is waiting on, said once rather than four times.
 *
 * Three rows read the survey, so a failure that appeared on each of them would read as
 * three failures. The retry is here for the same reason: a failed probe is not a
 * verdict, and one control asking again feeds all three.
 */
function SurveyProgress({ survey, onRetry }: { survey: SurveyState; onRetry: () => void }) {
  if (survey.state === "unread" || survey.state === "running") {
    return (
      // One sentence. What is kept out of it is the shape of the answer — that the rows
      // fill in as it goes — which the rows demonstrate a second later; what is kept in
      // is that this runs a program per agent, because that is something happening on
      // somebody's machine rather than a description of a delay.
      <div className="meta" data-testid="onboarding-survey-running" style={{ textWrap: "pretty" }}>
        Looking at this machine: Tervin runs a program per agent it knows about to ask
        whether that agent is installed.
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

  return null;
}

/**
 * Row one — the hook, and the one control that installs it.
 *
 * The install is the row's own action and it reports its own failures, because the
 * notice rail is drawn *under* this overlay: a sentence pushed there while the dialog is
 * up is one nobody can read, which is the same reason `runOnboardingSurvey` keeps its
 * failure in the state rather than on the rail.
 */
function ShellRow({ input }: { input: SetupInput }) {
  const s = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const { shell, status } = shellSubject(input);

  if (!shell) {
    return (
      <div className="meta" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        Tervin could not read which shell you run, so it has nothing to say about the
        hook. Settings → Shell integration lists every shell it knows about.
      </div>
    );
  }

  if (!status) {
    return (
      <div className="col" style={{ gap: "var(--sp-0)" }}>
        <div className="mono selectable">{shell}</div>
        {/* No install control, and the sentence says why rather than leaving a reader to
            notice its absence. Tervin knows the name of the shell and not the file it
            would edit or the line it would add, and a button that guessed either would
            be appending to somebody's startup file on an inference. */}
        <div className="meta" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
          Tervin could not read whether its hook is installed for {shell}, so it is not
          offering to install one. Settings → Shell integration shows the file and the
          exact line before anything is written.
        </div>
      </div>
    );
  }

  return (
    <div className="col" style={{ gap: "var(--sp-2)" }}>
      <div className="row" style={{ gap: "var(--sp-3)" }}>
        <span style={{ minWidth: 64 }}>{shell}</span>
        <code
          className="mono meta truncate grow selectable"
          data-testid="onboarding-shell-path"
          // For nushell the proposed string is a destination, not a line, so the tooltip
          // has to say which — a path shown where a line belongs reads as a line the
          // user is about to have added to a file.
          title={
            status.mechanism === "vendor_autoload"
              ? `Tervin writes this file. Nothing you own is edited: ${status.proposed_line}`
              : status.proposed_line
          }
        >
          {status.installed ? status.rc_path : status.proposed_line}
        </code>
        {!status.installed && (
          <button
            className="btn"
            data-testid="onboarding-shell-install"
            // Says what it is doing while it is doing it. The call writes to a file the
            // user owns and then re-reads the whole environment, which is a subprocess
            // and two round trips — long enough that a button which only went dim reads
            // as a click that did not register, and long enough for a second click at a
            // half-written rc file.
            disabled={busy}
            // Two different installs behind one label, and the tooltip says which:
            // nushell loads whole files out of its own autoload directory, so nothing
            // the user owns is edited at all. A button promising a backup of a file it
            // is not going to touch would be describing somebody else's install.
            title={
              status.mechanism === "vendor_autoload"
                ? `Write Tervin's hook into ${shell}'s own autoload directory. Nothing you own is edited.`
                : "Append Tervin's hook to your startup file. Tervin backs the file up first."
            }
            onClick={() => {
              setBusy(true);
              setFailed(null);
              void api
                .shellIntegrationInstall(shell)
                // The state word above is read off the environment, so the row only
                // says "installed" once the host has been asked again.
                .then(() => s.refreshEnvironment())
                .catch((e) => setFailed(describeError(e)))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? "Installing…" : "Install"}
          </button>
        )}
      </div>
      {/* "Optional" already says Tervin works without it, so the sentence that said so
          is gone from both arms. What each arm keeps is the last clause, which is the
          one thing the Install button beside it will do to a file somebody owns.

          "carrying" became a colon and "With it," went. Neither carried a fact: the
          first is the list's own punctuation and the second is what "Optional" in front
          of it already means. */}
      <div className="meta" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        {status.installed
          ? "Every command becomes a Block: its exact text, exit status, duration and working directory."
          : status.mechanism === "vendor_autoload"
            ? "Optional. Every command becomes a Block: its exact text, exit status, duration and working directory. This shell loads whole files from its own autoload directory, so nothing you own is edited."
            : "Optional. Every command becomes a Block: its exact text, exit status, duration and working directory. One fenced line is appended and the file is backed up first."}
      </div>
      {failed && (
        <div className="meta tone-amber" data-testid="onboarding-shell-failed" style={{ textWrap: "pretty" }}>
          The hook was not installed: {failed}.{" "}
          {status.mechanism === "vendor_autoload"
            ? "Nothing of yours was edited either way."
            : "Your startup file is as it was."}
        </div>
      )}
    </div>
  );
}

/**
 * Row two — the directory Tervin has open, in full.
 *
 * There is deliberately no folder picker here: one already exists in the command
 * palette, and a second route into `chooseProject` from inside an overlay would report
 * its failures onto the notice rail that this overlay is drawn on top of — an indication
 * nobody could read, which is worse than the extra keystroke. The absence is stated
 * rather than left to be noticed.
 */
function ProjectRow({ input }: { input: SetupInput }) {
  const root = projectRoot(input);
  const project = found(input.survey)?.project;

  if (!root) {
    return (
      <div className="meta" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        Tervin could not read which directory it opened. The command palette opens one,
        under Open a different project.
      </div>
    );
  }

  return (
    <div className="col" style={{ gap: "var(--sp-0)" }}>
      <div className="mono selectable" data-testid="onboarding-project-root">
        {root}
      </div>
      {project?.truncated && (
        <div className="meta" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
          The walk stopped at its limit, so the index holds part of this tree rather than
          all of it.
        </div>
      )}
      {/* The row has no control of its own, so the route stays: this is the way out
          rather than a description of the path above it. */}
      <div className="meta" data-testid="onboarding-project-note" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        A different one: the command palette, under Open a different project.
      </div>
    </div>
  );
}

/**
 * Row three — what a probe concluded about each agent, with its own sentences kept.
 *
 * No control, and the row says so. Tervin does not install agents and a button here
 * would be either a link to somebody else's download page or a control that does
 * nothing; what it can do is name what it found, at which tier, and repeat every note
 * the probe attached.
 */
function AgentsRow({ survey }: { survey: SurveyState }) {
  const agents = survey.state === "read" ? (survey.survey.agents ?? []) : [];

  if (agents.length === 0) {
    // Nothing at all while the survey is out. The sentence here said the rows were
    // whatever the survey reports, which is the survey's own line at the top of the
    // dialog said a second time — and the row's state word already reads "reading this
    // machine". An absence that three places describe is one nobody reads twice.
    if (survey.state !== "read") return null;
    return (
      <div className="meta" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        Tervin found no agent it knows how to run. It works as a terminal without one;
        Settings → Agents is where an install it could not see is pointed at.
      </div>
    );
  }

  return (
    <div className="col" style={{ gap: "var(--sp-2)" }}>
      <List
        items={agents.map((agent) => {
          // The probe's own words for an open question, which the row above already
          // carries. Held here so the notes under it do not say it a second time.
          const reason = agent.presence.state === "installed" ? null : agent.presence.reason;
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
            // Everything else the probe wanted the user to know, verbatim and in its own
            // order. Codex's is what makes this load-bearing — "Tervin reads Codex but
            // cannot gate it: `codex exec` has no approval request to answer" — and a
            // first-run screen that listed the agent with a tier badge and left that
            // sentence off would be claiming a gate Tervin does not have, on the one
            // screen a reader has nothing to check it against.
            notes: agent.notes?.filter((note) => note !== reason),
          };
        })}
      />
      <div className="meta" data-testid="onboarding-agents-note" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        Tervin does not install agents; it runs the ones already on this machine, at the
        tier each supports.
      </div>
    </div>
  );
}

/**
 * Row four — the checklist, and afterwards the report of what it wrote.
 *
 * Two states in one row. Before applying it is a list of offers: everything Tervin can
 * carry across has a box, ticked, and everything else is an observation with none. After
 * applying it is the summary — see {@link AppliedSummary} — because a report of what was
 * written and a list of offers are different things and only one of them can be true at
 * a time.
 *
 * Every quantity here is the length of a list on the same screen. `onboarding.rs` is
 * built so that is the only thing it can be — nothing in the response is a count — and
 * this component keeps that property on the near side of the boundary: "six folders" has
 * to be six paths a reader can check, or it is a number they have to take on trust.
 */
function ImportRow({
  survey,
  offers,
  declined,
  applied,
  applying,
  applyError,
  onToggle,
  onApply,
}: {
  survey: SurveyState;
  offers: Offer[];
  declined: ReadonlySet<string>;
  applied: api.AppliedItem[] | null;
  applying: boolean;
  applyError: string | null;
  onToggle: (id: string, accept: boolean) => void;
  onApply: () => void;
}) {
  if (applied !== null) return <AppliedSummary items={applied} />;
  if (survey.state !== "read") {
    return (
      <div className="meta" data-testid="onboarding-import-note" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        {IMPORT_SCOPE}
      </div>
    );
  }

  return (
    <div className="col" style={{ gap: "var(--sp-4)" }}>
      {applyError && (
        // The reason and what is true of the machine after it. What went is "and the
        // list below is still a list of offers", which described what the reader can
        // see under this sentence.
        <div className="tone-amber" data-testid="onboarding-apply-failed" style={{ textWrap: "pretty" }}>
          Nothing was applied: {applyError}. This machine is exactly as it was.
        </div>
      )}
      <SurveyFindings
        survey={survey.survey}
        offers={offers}
        declined={declined}
        onToggle={onToggle}
      />
      {/* The applying control exists only where there is something to apply. A machine
          with nothing on it never will have, and a button labelled "Apply" that applied
          nothing would be a lie told by a label. */}
      {offers.length > 0 && (
        <div>
          <button
            className="btn btn-primary"
            data-testid="onboarding-apply"
            // The one control in this dialog that writes to files outside Tervin's own
            // settings, and it says so. Disabled only while its own writes are in
            // flight, with the label saying which — a control that greys out and
            // explains nothing is the defect this codebase's own indication table
            // exists to catch.
            disabled={applying}
            // "This is the first thing in setup that changes anything" is gone from the
            // idle arm, and it is not a fact this screen has lost: `NOTHING_CHANGED_YET`
            // says it three lines above, on screen, naming this button by its label. A
            // tooltip is the wrong home for a consent claim anyway — it is not reached by
            // keyboard or by touch — and a second copy of one is how the on-screen
            // original comes to look optional.
            title={
              applying ? "Writing the items you left ticked." : "Apply the ticked items."
            }
            onClick={onApply}
          >
            {applying ? "Applying…" : "Apply and continue"}
          </button>
        </div>
      )}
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
      // "This machine is exactly as it was" is gone from this arm and kept in the
      // failure one. Here it is the first sentence over again — nothing was applied
      // *because nothing was asked for* is already the whole state of the machine. After
      // a failure it is not: a write that threw could have half happened, and that it
      // did not is a fact the reader has no other way to get.
      <div className="meta" data-testid="onboarding-applied-none" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        Nothing was applied, because nothing was left ticked.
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

/**
 * What the survey found that this row can act on, plus what it read and will not copy.
 *
 * The shell, the project and the agents are deliberately absent: each of those has a row
 * of its own above, and drawing them here as well would be one machine described twice
 * with two chances to disagree.
 *
 * A source that is not on this machine is absent from the response and draws nothing.
 * There is deliberately no empty section anywhere below: "VS Code: none" would be a
 * claim about a machine, and the survey does not make it.
 */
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
    !survey.prompt &&
    !survey.ssh &&
    !survey.multiplexers &&
    !survey.vscode &&
    !survey.palettes &&
    !survey.folders;

  return (
    <div className="col" style={{ gap: "var(--sp-4)" }}>
      <div className="meta" data-testid="onboarding-import-note" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        {IMPORT_SCOPE}
      </div>
      <div className="meta" data-testid="onboarding-consent-note" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        {NOTHING_CHANGED_YET}
      </div>

      {empty && (
        <div className="meta" data-testid="onboarding-survey-empty" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
          Tervin found none of the things it knows how to bring across: no agent
          installs, no SSH configuration, no VS Code, no terminal with a palette in a
          file. That is what it looked for, not everything that is here.
        </div>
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
        // Why two installs are usually two accounts, and what a configuration directory
        // is for, are the argument behind the note rather than the note: one profile
        // each, and the consequence a reader needs, is the whole of it.
        <Section
          label="Agent installs"
          note="Kept apart, one profile each, so an account cannot answer for the other."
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
            // The refusal and its reason both stay; what went is the sentence pointing at
            // the missing box, which the reader can see is missing.
            <div className="meta" style={{ textWrap: "pretty" }}>
              Tab width is {survey.vscode.tab_size} in VS Code. Tervin has no tab-width
              setting to put it in: a terminal's tab stops belong to the programs running
              in it.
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
        // No note. It explained why a refused terminal is listed with its reason instead
        // of being dropped — and every refused terminal below carries that reason on its
        // own row, where the question is actually asked.
        <Section label="Terminal colours">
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
          note="Read from the project list an agent keeps beside its own configuration. Accepting one adds it to the jump list and opens nothing."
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
