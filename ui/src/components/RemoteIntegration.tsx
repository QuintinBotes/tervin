/**
 * Offering to install the shell hook on the other side of a pane, with consent.
 *
 * The pane has already said what it can see: `ssh build-server` is running, bytes came
 * back from inside it, and no prompt mark came with them, so no Blocks are forming here.
 * This is the offer to fix that on the far side, and it is the whole of what `SECURITY.md`
 * allows — the script runs on the connection the user already opened, in the pane they are
 * looking at, after they have read it.
 *
 * ## Nothing is sent before it has been read
 *
 * The script is rendered in full, above the buttons, and it is the same string the Install
 * button sends: `remote_integration_plan` returns both, and Rust asserts one decodes to
 * the other. That is deliberately not "the fields are shown and the script is generated
 * from them" — two renderings of an install are two chances to describe different ones.
 *
 * ## Install submits, it does not type
 *
 * The directory picker and the saved-command sheet both fill the pane and leave the
 * newline to the user, and that is right for a line somebody can read at their prompt.
 * This is four kilobytes carried as one encoded command; nobody can read it there, and
 * leaving it sitting on a remote prompt is a worse position than not offering at all. So
 * the sheet is where consent is given — the script above the buttons is the thing being
 * consented to — and pressing Install runs it.
 *
 * ## Which shell is a question, not an observation
 *
 * The script writes to one shell's startup file. `docker exec -it api bash` states which
 * shell that is, so it is preselected; `ssh build-server` does not, and nothing here can
 * see the far side to find out. In that case the sheet asks, says it is asking because
 * Tervin does not know, and Install stays disabled with that reason next to it.
 *
 * ## The second offer, which is much smaller
 *
 * A `subshell` offer is a different thing wearing the same sheet, and the difference is
 * worth reading before either. Typing `zsh` at a pane's prompt starts a shell on *this*
 * machine that did not read the hook — `injection.rs` puts `ZDOTDIR` back to the user's
 * own value on purpose, so a plugin manager sees their directory rather than Tervin's —
 * and the whole repair is one line reading a file that is already on this disk. Nothing
 * is installed, no file is written, and nothing is remembered when it is accepted,
 * because there is nothing to undo: the hook lives in that shell process and ends with
 * it. Which shells need this at all is an observation rather than an assumption, made
 * against real second shells in `crates/shell-integration/tests/real_shells.rs` and
 * recorded in `Shell::hook_reaches_a_nested_shell`.
 */

import { useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import {
  describeError,
  useWorkspace,
  type RemoteIntegrationOffer,
} from "../lib/store";

/**
 * The shells Tervin ships a hook for, in the names the backend takes.
 *
 * Written out rather than read from `environment()`, which answers about *this*
 * machine: whether zsh is installed here says nothing about the host on the other end
 * of an `ssh`, and offering only the shells that happen to be local would hide the
 * install for a host that runs something else.
 */
const SHELLS: [string, string][] = [
  ["zsh", "zsh"],
  ["bash", "bash"],
  ["fish", "fish"],
  ["nushell", "nushell"],
  ["power_shell", "PowerShell"],
];

/**
 * The shell a command line named, if Tervin has a hook for it.
 *
 * Null covers two different situations and the caller has to keep them apart. A command
 * line that named nothing — `ssh build-server` — leaves the far side's shell genuinely
 * unknown, and the sheet asks. A command line that named `sh`, `dash`, `ash` or `ksh`
 * named a shell Tervin ships no hook for, and there `TerminalPane` raises no offer at
 * all: installing zsh's hook would not make that prompt report, so an offer would be a
 * capability claimed from a control rather than from anything that works.
 */
export function supportedShell(named: string | null): string | null {
  if (!named) return null;
  const map: Record<string, string> = {
    zsh: "zsh",
    bash: "bash",
    fish: "fish",
    nu: "nushell",
    nushell: "nushell",
    pwsh: "power_shell",
    powershell: "power_shell",
  };
  return map[named] ?? null;
}

/**
 * The shell a nested command line named, if one line can hand it the hook.
 *
 * Narrower than {@link supportedShell} by exactly one entry, and the backend is the
 * authority on which: `remote_integration_plan` answers `local_loader: null` for a
 * shell that takes no line, and nushell is the only one. `source` resolves while
 * nushell parses, so a line naming a file is a startup error rather than a no-op the
 * moment that file moves — which is why nushell's hook is a whole file in a directory
 * it reads by itself, and why there is no line here to offer.
 *
 * Nothing is lost by the omission. A second nushell draws its own OSC 133, so Blocks
 * keep forming in there; what it loses is the exact submitted command text, and a
 * pane in that state never reaches `unreported` to ask about it in the first place.
 *
 * This exists so a sheet with nothing in it never opens. The Install control checks
 * the backend's own answer as well, because that is the one that decides.
 */
export function loadableShell(named: string | null): string | null {
  const shell = supportedShell(named);
  return shell === "nushell" ? null : shell;
}

/** The noun for what is on the other side, so the copy is about the right thing. */
function destinationNoun(kind: RemoteIntegrationOffer["kind"]): string {
  if (kind === "ssh") return "host";
  return kind === "container" ? "container" : "shell";
}

interface Props {
  /** The store's id for the pane that raised the question. */
  paneId: string;
  /**
   * Type these bytes into that pane.
   *
   * A prop rather than a call into `TerminalPane`, which imports this file: the pane
   * that owns the terminal is the one that can write to it, and passing the capability
   * down keeps the two modules pointing one way.
   */
  onSubmit: (text: string) => void;
}

export function RemoteIntegration({ paneId, onSubmit }: Props) {
  const offer = useWorkspace((s) => s.remoteIntegrationOffer);
  const answerOffer = useWorkspace((s) => s.answerRemoteIntegration);
  const pushNotice = useWorkspace((s) => s.pushNotice);
  const [shell, setShell] = useState<string | null>(null);
  const [plan, setPlan] = useState<api.RemoteIntegrationPlan | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const mine = offer && offer.paneId === paneId ? offer : null;
  const named = mine ? supportedShell(mine.shell) : null;

  // Take the keyboard the moment the sheet appears, for the reason `ApprovalSheet`
  // does: `overlayOpen` stops Tervin's own chords reaching the terminal, but focus
  // left in the pane underneath means every other key is still being typed at a
  // prompt on another machine while a question about that machine is on screen.
  useEffect(() => {
    if (mine) dialogRef.current?.focus();
  }, [mine?.paneId, mine?.target]);

  // The command line's own answer, taken once per question rather than held as derived
  // state: a second offer in the same pane is a different question, and the shell picked
  // for the last one is not an answer to it.
  useEffect(() => {
    setShell(named);
    setPlan(null);
    setFailure(null);
  }, [mine?.target, mine?.kind, named]);

  useEffect(() => {
    if (!mine || !shell) return;
    // Cleared before the new one is asked for, so the script on screen is never one
    // shell's while another is selected — the button below would then send an install
    // for a shell nobody was reading about.
    setPlan(null);
    let current = true;
    api
      // The destination decides which startup file the script writes: a container's
      // bash reads `.bashrc` and an `ssh` bash reads none of it. A local second shell
      // installs nothing at all, so it asks for no destination.
      .remoteIntegrationPlan(shell, mine.kind === "subshell" ? null : mine.kind)
      .then((p) => {
        if (current) setPlan(p);
      })
      .catch((e) => {
        if (current) setFailure(describeError(e));
      });
    // Answers for a shell nobody is looking at any more are dropped rather than
    // rendered under the name of the one that is.
    return () => {
      current = false;
    };
  }, [mine, shell]);

  if (!mine) return null;

  const where = destinationNoun(mine.kind);
  // A second shell on this machine, which is a different offer wearing this sheet:
  // nothing is installed, no file is written, and the whole of it is one line.
  const local = mine.kind === "subshell";
  const resolved =
    mine.kind === "ssh" && mine.configuredTarget
      ? ` \`~/.ssh/config\` resolves ${mine.target} to ${mine.configuredTarget}.`
      : "";
  // What the button would send, whichever offer this is. Null means there is nothing
  // to send, which is a disabled control with a reason rather than one that does
  // nothing — `local_loader` is the backend's own answer, and it is null exactly for
  // a shell that takes no line.
  const sending = !plan
    ? null
    : local
      ? plan.local_loader && `${plan.local_loader}\n`
      : plan.install_text;

  function submit() {
    // Both must have arrived: the sheet cannot send what it has not shown.
    if (!sending || !shell || !mine) return;
    onSubmit(sending);
    if (local) {
      answerOffer("loaded", shell);
      // Nothing about Settings here, and that is the honest difference: no answer was
      // recorded and no file was written, so there is nothing listed anywhere to undo.
      pushNotice(
        `Tervin's shell hook was loaded into the ${mine.target} at this pane's prompt. It lasts as long as that shell does; nothing was installed and no file was changed.`,
      );
      return;
    }
    answerOffer("installed", shell);
    // Said afterwards because the sheet is gone and the pane is now showing the
    // script's own output, which is the answer to "did it work". What Tervin did is
    // submit bytes at a prompt: whether the far side ran them, and whether it worked,
    // are facts about a machine this process has never contacted, and the pane is
    // where both are visible.
    //
    // What it must not say is that Blocks now form. They do not, and they will not in
    // this session: the shell at that prompt read its startup files before the script
    // ran, and the loader it wrote stays inert until a connection carries the marker.
    // The requirement comes from the plan rather than from here, so this notice and
    // the sheet that was consented to say the same thing.
    pushNotice(
      `The install script was submitted at this pane's prompt on ${mine.target}. What it said is in the pane. ${plan?.marker_requirement ?? ""} This pane will go on saying Blocks are not forming until then. Settings → Shell integration lists this ${where}, with Forget and Uninstall.`,
    );
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={
        local
          ? `Load Tervin's shell hook into the ${mine.target} running in this pane`
          : `Install Tervin's shell hook on ${mine.target}`
      }
      data-testid="remote-integration-sheet"
      // Focusable so the sheet itself holds the keyboard; never in the tab order, so
      // Tab still walks the real controls.
      tabIndex={-1}
      style={{
        position: "fixed",
        inset: 0,
        background: "color-mix(in srgb, var(--tervin-bg) 72%, transparent)",
        display: "grid",
        placeItems: "center",
        padding: "var(--sp-6)",
        zIndex: 100,
      }}
    >
      <div
        className="col"
        style={{
          width: "min(680px, 100%)",
          maxHeight: "84vh",
          background: "var(--tervin-raised)",
          border: "1px solid var(--tervin-line)",
          borderRadius: "var(--radius-lg)",
          overflow: "hidden",
        }}
      >
        <div
          className="row"
          style={{
            flex: "none",
            padding: "var(--sp-3) var(--sp-4)",
            borderBottom: "1px solid var(--tervin-line)",
            gap: "var(--sp-2)",
          }}
        >
          <strong style={{ fontSize: "var(--text-title)" }}>
            {local
              ? `Load Tervin's shell hook into this ${mine.target}?`
              : `Install Tervin's shell hook on ${mine.target}?`}
          </strong>
          <div className="grow" />
          <span className="chip">{where}</span>
        </div>

        <div className="col grow" style={{ padding: "var(--sp-4)", gap: "var(--sp-3)", overflow: "auto" }}>
          {/* The evidence, in the pane's own words. Not "this host has no shell
              integration", which is a conclusion about a filesystem nothing has read. */}
          <div className="selectable" style={{ fontSize: "var(--text-body)" }}>
            <code className="mono">{mine.command}</code> is running in this pane and no
            prompt marks have arrived from inside it, so no Blocks are forming here.
            {resolved}
            {local && (
              <>
                {" "}
                Tervin's hook is already on this machine — that second shell simply did not
                read it.
              </>
            )}
          </div>

          {/* Asked only when nothing has answered it. A second shell was started by a
              command line that named it, and a picker there would invite someone to
              overrule an observation with a guess. */}
          {!local && (
            <div className="col" style={{ gap: "var(--sp-1)" }}>
              <span className="meta">Which shell does that prompt run?</span>
              <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
                {SHELLS.map(([value, label]) => (
                  <button
                    key={value}
                    className="btn"
                    data-testid={`remote-shell-${value}`}
                    onClick={() => setShell(value)}
                    style={{
                      borderColor: shell === value ? "var(--tervin-accent)" : undefined,
                      color: shell === value ? "var(--tervin-accent)" : undefined,
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="meta" data-testid="remote-shell-reason">
                {named
                  ? `The command line names ${mine.shell}, so that is what is selected. Change it if the prompt is something else.`
                  : `Nothing has told Tervin which shell that ${where} runs, and it cannot look. This is your answer, not an observation: the script writes to the startup file of the shell you pick.`}
              </span>
            </div>
          )}

          {/* The one shell in the list that nobody has watched this work for. Said
              where the choice is made rather than in a document: the tests in
              `crates/shell-integration/tests/remote_install.rs` run the generated
              script against a real zsh, bash, fish and nushell, and no machine that
              has run them has had `pwsh` on it. */}
          {!local && shell === "power_shell" && (
            <div className="meta tone-amber selectable" data-testid="remote-shell-unobserved">
              Tervin has never watched this one work. The PowerShell script is generated
              by the same code as the others and has been run by nobody: no machine that
              has run Tervin's tests had `pwsh` installed. What is below is what it would
              do.
            </div>
          )}

          {failure && (
            <div className="meta tone-red selectable" data-testid="remote-plan-failed">
              The {local ? "line" : "install text"} could not be produced, so there is
              nothing to show and nothing to send: {failure}
            </div>
          )}

          {plan && (
            <>
              <div className="col" style={{ gap: 2 }}>
                <span className="meta">
                  {local ? "Where the hook already is" : `What it writes on ${mine.target}`}
                </span>
                <code className="mono selectable" style={{ fontSize: "var(--text-meta)" }}>
                  {local ? plan.local_script_path : plan.script_path}
                </code>
                {!local && (
                  <code className="mono selectable" style={{ fontSize: "var(--text-meta)" }}>
                    {plan.rc_path}
                  </code>
                )}
                <span className="meta">
                  {local
                    ? "Nothing is installed and no file is written. The line below reads that file into the shell at this pane's prompt, and it lasts exactly as long as that shell does."
                    : `One fenced block in that startup file and nothing else, with a copy of it taken first. Nothing else on that ${where} is read, changed, or sent anywhere.`}
                </span>
              </div>

              {/* What the install on its own will not do, stated before it is agreed
                  to rather than after. Writing the file is not the capability: the
                  loader it writes returns on its first line unless the connection
                  carried `LC_TERVIN`, and the shell at this prompt read its startup
                  files before any of this. Both are easy to assume otherwise, and an
                  install that "worked" and a prompt that never reports look the same
                  from here. The sentence is generated beside the loader it describes
                  — `RemotePlan::marker_requirement` — so it cannot drift from it. */}
              {!local && (
                <div
                  className="meta tone-amber selectable"
                  data-testid="remote-marker-requirement"
                >
                  {plan.marker_requirement}
                </div>
              )}

              <div className="col" style={{ gap: "var(--sp-1)" }}>
                <span className="meta">
                  {local
                    ? "The whole line, as it will run"
                    : "The whole script, as it will run"}
                </span>
                <pre
                  className="mono selectable"
                  data-testid="remote-install-script"
                  style={{
                    margin: 0,
                    padding: "var(--sp-2)",
                    maxHeight: "34vh",
                    overflow: "auto",
                    background: "var(--tervin-bg)",
                    border: "1px solid var(--tervin-line)",
                    borderRadius: "var(--radius-md)",
                    whiteSpace: "pre",
                    fontSize: "var(--text-meta)",
                  }}
                >
                  {local ? plan.local_loader : plan.install_script}
                </pre>
              </div>

              {/* How it gets there, stated because the pane will show something that does
                  not look like the script above. */}
              <span className="meta selectable">
                {local ? (
                  <>
                    That line is submitted at this pane's prompt and nothing else is sent.
                    It goes no further than this machine: the file it names is the one
                    Tervin already wrote for its own panes, and the shell it is typed into
                    is a process this pane started.
                  </>
                ) : (
                  <>
                    Install runs that script in this pane, on the connection you already
                    have. Tervin opens no second connection and asks for no password. It
                    goes in as one line — the script above, base64-encoded, piped to{" "}
                    <code>sh</code> — so that no shell between here and that {where} can
                    read part of it as syntax of its own.
                  </>
                )}
              </span>
            </>
          )}
        </div>

        <div
          className="row"
          style={{
            flex: "none",
            padding: "var(--sp-3) var(--sp-4)",
            borderTop: "1px solid var(--tervin-line)",
            gap: "var(--sp-2)",
            flexWrap: "wrap",
          }}
        >
          <button
            className="btn"
            data-testid="remote-never"
            title={`Remembered for ${mine.target}. Settings → Shell integration undoes it.`}
            onClick={() => answerOffer("declined", null)}
          >
            Never for this {where}
          </button>
          <div className="grow" />
          <button className="btn" data-testid="remote-later" onClick={() => answerOffer("later", null)}>
            Not now
          </button>
          <button
            className="btn btn-primary"
            data-testid="remote-install"
            disabled={!sending}
            // A disabled control says why it is disabled. Three different states,
            // none of them silent: the text has not arrived, no shell has been
            // chosen, or this shell has no line to be handed.
            title={
              sending
                ? local
                  ? `Runs that line at this pane's prompt, in the ${mine.target} that is there now`
                  : `Runs the script above on ${mine.target}, in this pane`
                : !shell
                  ? "Pick the shell above first: the script writes to that shell's startup file"
                  : plan
                    ? `Tervin has no one-line way to load its hook into ${mine.shell}: its \`source\` resolves while the shell parses, so the hook is a whole file in a directory it reads at startup instead`
                    : local
                      ? "Waiting for the line"
                      : "Waiting for the install text"
            }
            onClick={submit}
          >
            {local ? "Load the hook here" : "Install"}
          </button>
        </div>
      </div>
    </div>
  );
}
