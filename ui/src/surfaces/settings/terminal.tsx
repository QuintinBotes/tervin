/**
 * The shell integration hook and the terminal profiles: what happens in a pane before
 * anything you type reaches a program, and the saved ways of opening one.
 *
 * Both are drawn under Advanced. The hook decides whether what you type becomes a Block at
 * all, and a profile is a saved shell, a directory and an environment; neither is one of
 * the design's eight sections and neither may go missing, so they keep a home.
 */

import { useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { PALETTES, paletteExists } from "../../design/themes";
import {
  Group,
  NAME_COLUMN,
  RADIO_DETAIL_INDENT,
  SHELL_COLUMN,
  SettingRow,
  SwitchRow,
} from "./controls";

export function ShellSection() {
  const s = useWorkspace();
  const env = s.environment;
  const [busy, setBusy] = useState<string | null>(null);
  // Separate from `busy`, which names the shell an install or a remove is running for.
  // Rereading the aliases is not per shell: it asks the login shell, whichever that is.
  const [reloading, setReloading] = useState(false);
  // Off until the database says otherwise, and off if it cannot be read at all. This
  // decides whether Tervin executes programs, so every path that does not end in a
  // stored "true" has to end here.
  const [helpParsing, setHelpParsing] = useState(false);

  useEffect(() => {
    void api
      .settingsGet(api.HELP_PARSING_KEY)
      .then((stored) => setHelpParsing(stored === "true"))
      .catch(() => setHelpParsing(false));
  }, []);

  async function setHelpParsingTo(on: boolean) {
    setHelpParsing(on);
    try {
      await api.settingsSet(api.HELP_PARSING_KEY, on ? "true" : "false");
    } catch (e) {
      // Put back rather than left showing the new state. The backend reads the stored
      // value on every completion, so a switch that stayed on after the write failed
      // would be describing a permission that was never granted.
      setHelpParsing(!on);
      s.pushNotice(describeError(e));
    }
  }

  async function install(shell: string) {
    setBusy(shell);
    try {
      await api.shellIntegrationInstall(shell);
      await s.refreshEnvironment();
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      <Group
        label={t("settings.label.shellIntegration")}
        // The write claim stays whole (one fenced line, backed up first) because it is
        // the fact somebody is deciding on. The nushell exception left it: that shell
        // loads whole files from its own autoload directory, so nothing the user owns is
        // edited, and the row for it already says exactly that in the tooltip on the path
        // it proposes. Stating it twice is two wordings of one guarantee.
        hint={t("settings.shellIntegration.hint")}
      >
        {/* One list, not a run of rows: the completion row below reads down the same two
            columns as the shells above it, a dot, a name and a sentence, and is the same
            table's last row rather than a paragraph after it.

            Drawn only once the environment has been read. A framed list with nothing in
            it is a 2px box, which on first paint would be a frame around an absence
            rather than an empty state saying what would go in it. */}
        {env && (
          <div className="field-list">
            {(env?.integration ?? []).map((status) => (
              <div
                key={status.shell}
                className="row"
                style={{
                  padding: "var(--sp-2)",
                  gap: "var(--sp-2)",
                }}
              >
                {/* Whether the hook is in that shell's rc file. The button at the end
                    of the row says Install or Remove and so implies it, but a listener
                    reaching the end of a row to learn what its first column meant is
                    the arrangement this is against, and the path beside the dot is a
                    file either way. */}
                <span
                  className={`dot ${status.installed ? "dot-green" : "dot-muted"}`}
                  role="img"
                  aria-label={status.installed ? "installed" : "not installed"}
                />
                <span style={{ width: SHELL_COLUMN }}>{status.shell}</span>
                <code
                  className="mono meta truncate grow selectable"
                  // For nushell the proposed string is a destination, not a line, so
                  // the tooltip has to say which: a path shown where a line belongs
                  // reads as a line the user is about to have added to a file.
                  title={
                    status.mechanism === "vendor_autoload"
                      ? `Tervin writes this file. Nothing you own is edited: ${status.proposed_line}`
                      : status.proposed_line
                  }
                >
                  {status.installed ? status.rc_path : status.proposed_line}
                </code>
                {/* Both buttons say what they are doing while they are doing it. Each
                    writes to a file the user owns and then re-reads the whole environment,
                    which is a subprocess and two round trips, long enough that a button
                    that only went dim read as a click that had not registered, and long
                    enough for a second click at a half-written rc file. */}
                {status.installed ? (
                  <button
                    className="btn"
                    data-testid={`shell-remove-${status.shell}`}
                    disabled={busy === status.shell}
                    onClick={() => {
                      setBusy(status.shell);
                      void api
                        .shellIntegrationUninstall(status.shell)
                        .then(() => s.refreshEnvironment())
                        .catch((e) => s.pushNotice(describeError(e)))
                        .finally(() => setBusy(null));
                    }}
                  >
                    {busy === status.shell ? "Removing…" : "Remove"}
                  </button>
                ) : (
                  <button
                    className="btn btn-primary"
                    data-testid={`shell-install-${status.shell}`}
                    disabled={busy === status.shell}
                    onClick={() => void install(status.shell)}
                  >
                    {busy === status.shell ? "Installing…" : "Install"}
                  </button>
                )}
              </div>
            ))}
            {/* The completion degradation is NOT here. It moved to Bridge, which is where
                spec 21.8 puts a capability shortfall, and it moved rather than being copied:
                two sections stating the same degradation is how one of them goes stale.
                `settings.bridge.dom.test.tsx` renders both sections and counts the sentence,
                so a well-meant second row here fails a test rather than shipping. */}
          </div>
        )}
      </Group>

      {/* Who owns the pseudo-terminals, stated because the answer changes what closing
          this window costs. A row rather than a control: nothing here is settable from
          Settings. A daemon is started with `tervin daemon start`, and the app uses one
          if it is listening when Tervin launches.

          Both halves are drawn from what the backend observed. The daemon line names the
          socket a handshake actually completed on; the window line carries the backend's
          own reason, because "this window" alone cannot tell a Tervin that never looked
          for a daemon from one that found a daemon it could not speak to.

          A third state, and it is the one this row must not round off: a daemon that was
          reached and has since gone. The kind is still `daemon`, a daemon owns those
          panes and this window does not, so showing the socket alone would be claiming
          a connection that has ended. The reason replaces it and the dot stops being
          green. */}
      <Group
        label={t("settings.label.paneSupervisor")}
        // Five sentences down to two, and everything kept is an invariant rather than a
        // description of one. What a restore replays, the line each pane draws above it,
        // and `tervin daemon status` are all things the panes and the CLI say for
        // themselves at the moment they mean something. What could not go: that a daemon
        // is what keeps panes alive past a window that crashes, that Tervin never starts
        // one, that the restore is decided per pane on that pane's own evidence, and that
        // a pane whose supervisor went is never reported as exited. The last is the one a
        // trim takes first and the one a pane saying a build ended when it did not is the
        // cost of losing.
        //
        // The 2026-08 sweep tried to take the first of those and put it back: what a
        // daemon *buys* is the half a reader weighs against starting one by hand, and
        // `states_both_what_a_daemon_survives_and_what_it_does_not` names it as one of
        // two halves that travel together. Fewer characters is not a reason to leave a
        // row saying only what Tervin will not do.
        hint={t("settings.supervisor.hint")}
      >
        {/* A list of one, and framed like the rest: this row draws the same dot and the
            same name column as the shell rows one field up, deliberately, and a frame on
            one of the two would put their columns a pixel and an inset apart. */}
        {env?.supervisor && (
          <div className="field-list">
            <div
              className="row"
              data-testid="pane-supervisor"
              style={{ padding: "var(--sp-2)", gap: "var(--sp-2)", alignItems: "baseline" }}
            >
              {/* Three tones and each has its word in the two columns beside it: the
                  name column separates "Daemon" from "This window", and a supervisor
                  that went says `unreachable:` in the line after the socket. The dot is
                  the colour on those rather than the only place they are said. */}
              <span
                className={`dot ${
                  env.supervisor.kind === "daemon" && !env.supervisor.lost
                    ? "dot-green"
                    : env.supervisor.lost
                      ? "dot-amber"
                      : "dot-muted"
                }`}
                aria-hidden="true"
              />
              <span style={{ width: SHELL_COLUMN, flex: "none" }}>
                {env.supervisor.kind === "daemon" ? "Daemon" : "This window"}
              </span>
              <span className="meta grow selectable">
                {env.supervisor.kind !== "daemon"
                  ? env.supervisor.reason
                  : env.supervisor.lost
                    ? `${env.supervisor.socket}, unreachable: ${env.supervisor.lost}`
                    : env.supervisor.socket}
              </span>
            </div>
          </div>
        )}
      </Group>

      <Group
        label={t("settings.label.aliasesAndFunctions")}
        // The worked example, `deploy='kubectl apply --context prod'` being harmless until
        // it is expanded, is the argument for reading them at all, and the table under
        // this row is that argument made concrete in the reader's own aliases. What has
        // to stay on screen is the order: expanded first, classified after.
        hint={t("settings.aliases.hint")}
      >
        <div className="row" style={{ gap: "var(--sp-2)", marginBottom: "var(--sp-2)" }}>
          <span className="meta tabular">
            {Object.keys(env?.aliases.aliases ?? {}).length} aliases ·{" "}
            {(env?.aliases.functions ?? []).length} functions
          </span>
          <div className="grow" />
          <button
            className="btn"
            disabled={reloading}
            // A subprocess and two round trips, the same cost the Install and Remove
            // buttons above carry a changing label for. And no `.catch` at all until now:
            // a refused `aliases_reload` became an unhandled rejection, the counts line
            // beside it did not move, and the button read as dead.
            onClick={() => {
              setReloading(true);
              void api
                .aliasesReload()
                .then(() => s.refreshEnvironment())
                .catch((e) => s.pushNotice(describeError(e)))
                .finally(() => setReloading(false));
            }}
          >
            {reloading ? "Reading your shell…" : "Reload from shell"}
          </button>
        </div>
        {(env?.aliases.notes ?? []).map((note) => (
          <div key={note} className="meta tone-amber" style={{ marginBottom: "var(--sp-1)" }}>
            {note}
          </div>
        ))}
        {/* "No aliases" and "could not check" are the same empty list otherwise, and
            they are not the same thing, because this is how a second agent account gets
            discovered. */}
        {env?.aliases && !env.aliases.enumerated && (
          <div className="meta tone-amber" style={{ marginBottom: "var(--sp-1)" }}>
            Tervin could not read your aliases, so any agent accounts defined by one were
            not offered. This is not the same as having none.
          </div>
        )}
        {env?.aliases?.enumerated &&
          Object.keys(env.aliases.aliases).length === 0 && (
            <div className="meta" style={{ marginBottom: "var(--sp-1)" }}>
              Your shell reported no aliases.
            </div>
          )}
        <div className="field-log" style={{ maxHeight: 220 }}>
          {Object.entries(env?.aliases.aliases ?? {}).map(([name, expansion]) => (
            <div key={name} className="row" style={{ gap: "var(--sp-2)" }}>
              {/* Truncated, because an alias is named by the user: a 40-character name
                  used to draw straight across the expansion beside it, which is the
                  column this table exists to show. */}
              <code
                className="mono truncate"
                title={name}
                style={{ width: NAME_COLUMN, flex: "none", fontSize: "var(--text-meta)" }}
              >
                {name}
              </code>
              <code className="mono meta truncate grow selectable">{expansion}</code>
            </div>
          ))}
        </div>
      </Group>

      {/* The hint states the cost rather than the feature, which is the whole reason
          this row exists as a row: completion normally asks the user's shell, and this
          is the one thing in it that runs their programs. */}
      <Group
        label={t("settings.label.flagCompletionFromHelp")}
        // The third sentence, "Tervin does not do that unless you turn it on", restated
        // the second in the other direction. One statement of the cost is the row's whole
        // job; the bounds under the switch are what the cost is bounded by.
        hint={t("settings.helpCompletion.hint")}
      >
        <SwitchRow
          on={helpParsing}
          onChange={(on) => void setHelpParsingTo(on)}
          label={t("settings.label.runHelp")}
        />
        <div className="meta" style={{ maxWidth: "68ch", marginTop: "var(--sp-1)" }}>
          {/* Every clause here is a bound on what turning the switch on lets Tervin run,
              so a trim may take words and never one of the six: the first word only,
              `--help` alone, shell-first, no paths, the timeout and byte cap, and the
              attribution. Dropping any of them narrows what was promised. */}
          When it is on: only the first word of the line, only with --help and no other
          argument, only when your shell had nothing to offer, never for a path like
          ./configure. It gets one second and 128 KB each from stdout and stderr, then
          stops. An answer from a program says so, and names it.
        </div>
      </Group>
    </div>
  );
}

/** A draft of one terminal profile, as the form holds it: every field a string. */
interface ProfileDraft {
  /** The id being edited, or null while adding a new one. */
  editing: string | null;
  name: string;
  program: string;
  /** One per line, so nothing here has to guess at shell quoting. */
  args: string;
  cwd: string;
  /** `KEY=value` per line. */
  env: string;
  themeId: string;
  fontFamily: string;
  /** Empty means "the workspace size"; a number is the override. */
  fontSize: string;
}

const EMPTY_DRAFT: ProfileDraft = {
  editing: null,
  name: "",
  program: "",
  args: "",
  cwd: "",
  env: "",
  themeId: "",
  fontFamily: "",
  fontSize: "",
};

/** A stored profile as the form shows it. */
function draftOf(profile: api.TerminalProfile): ProfileDraft {
  return {
    editing: profile.id,
    name: profile.name,
    program: profile.program ?? "",
    args: (profile.args ?? []).join("\n"),
    cwd: profile.cwd ?? "",
    env: Object.entries(profile.env ?? {})
      .map(([k, v]) => `${k}=${v}`)
      .join("\n"),
    themeId: profile.theme_id ?? "",
    fontFamily: profile.font_family ?? "",
    fontSize: profile.font_size ? String(profile.font_size) : "",
  };
}

/**
 * An id from a name: `Work · zsh` becomes `work-zsh`.
 *
 * Generated once, when a profile is first saved, and never again: the id is what a
 * saved session and the config file refer to a profile by, so a rename that changed it
 * would orphan every pane opened from it. A name with nothing id-shaped in it (all
 * punctuation, or another script) falls back to a timestamp rather than to an empty
 * string, which the host would refuse.
 */
function idFromName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || `profile-${Date.now()}`;
}

/**
 * The form's fields as a profile, or the reason it is not one yet.
 *
 * Only what the form itself can see is checked here: an empty name, an environment
 * line with no `=`. Everything else is the host's call, because the host is what
 * writes the file and what a hand-edited file is checked against; duplicating those
 * rules here would leave two answers to disagree.
 */
function profileFromDraft(draft: ProfileDraft): { profile: api.TerminalProfile } | { problem: string } {
  const name = draft.name.trim();
  if (!name) return { problem: t("settings.profile.needsName") };

  const env: Record<string, string> = {};
  for (const line of draft.env.split("\n")) {
    const text = line.trim();
    if (!text || text.startsWith("#")) continue;
    const at = text.indexOf("=");
    if (at <= 0) {
      return {
        problem: `\`${text}\` is not an environment variable. Each line is NAME=value.`,
      };
    }
    env[text.slice(0, at).trim()] = text.slice(at + 1);
  }

  const size = draft.fontSize.trim() ? Number(draft.fontSize) : null;
  return {
    profile: {
      id: draft.editing ?? idFromName(name),
      name,
      program: draft.program.trim() || null,
      args: draft.args
        .split("\n")
        .map((a) => a.trim())
        .filter(Boolean),
      cwd: draft.cwd.trim() || null,
      env,
      theme_id: draft.themeId || null,
      font_family: draft.fontFamily.trim() || null,
      font_size: size,
    },
  };
}

/** What a profile opens, in one line, for a row that has no room for a form. */
function describeProfile(profile: api.TerminalProfile): string {
  const command = profile.program
    ? [profile.program, ...(profile.args ?? [])].join(" ")
    : t("settings.profile.loginShell");
  const parts = [command];
  if (profile.cwd) parts.push(`in ${profile.cwd}`);
  const vars = Object.keys(profile.env ?? {});
  if (vars.length > 0) parts.push(vars.join(" "));
  return parts.join(" · ");
}

/**
 * Terminal profiles: named terminals, distinct from the agent profiles below.
 *
 * The section says what a profile can and cannot reach in as many words. The appearance
 * fields colour the terminal grid, which is what a profile is for; they do not restyle
 * the window around it, because the chrome is drawn from CSS custom properties on the
 * document root and there is one of those per window rather than one per pane. Saying
 * so here is cheaper than a user discovering it by setting a light theme on one profile
 * and finding the tab strip unchanged.
 */
export function TerminalProfilesSection() {
  const s = useWorkspace();
  const config = s.terminalProfiles;
  const profiles = config?.profiles ?? [];
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const choices = [...PALETTES, ...s.customPalettes];
  /** Set when the read below came back with nothing, so "loading" cannot be shown for ever. */
  const [unreadable, setUnreadable] = useState(false);
  const asked = useRef(false);

  // Startup already reads this; the retry is for the run where that read failed. Guarded
  // by a ref rather than by state because StrictMode runs effect → cleanup → effect
  // inside one commit, and a state flag still reads its old value there.
  useEffect(() => {
    if (config !== null || asked.current) return;
    asked.current = true;
    void useWorkspace
      .getState()
      .refreshTerminalProfiles()
      .then((ok) => setUnreadable(!ok));
  }, [config]);

  async function write(next: api.TerminalProfile[], defaultProfile: string | null) {
    setProblem(null);
    const path = await s.saveTerminalProfiles(next, defaultProfile);
    return path !== null;
  }

  async function save() {
    if (!draft) return;
    const result = profileFromDraft(draft);
    if ("problem" in result) {
      setProblem(result.problem);
      return;
    }
    const profile = result.profile;
    // A *new* profile whose name slugs to an id something already holds. Falling through
    // would take the replace branch below: the existing profile's program, directory and
    // environment overwritten, the row count unchanged, and nothing said. The host
    // refuses two profiles with one id for the reason it gives, that an id is what a pane and
    // a saved session refer to a profile by, and this is that rule reaching the form
    // before anything is written, since the file being sent holds only one of the two.
    const taken = draft.editing ? undefined : profiles.find((p) => p.id === profile.id);
    if (taken) {
      setProblem(
        `“${taken.name}” already uses the id \`${profile.id}\`, which is what a pane and a ` +
          `saved session refer to a profile by. Give this one a different name.`,
      );
      return;
    }
    const next = profiles.some((p) => p.id === profile.id)
      ? profiles.map((p) => (p.id === profile.id ? profile : p))
      : [...profiles, profile];
    if (await write(next, config?.default_profile ?? null)) setDraft(null);
  }

  async function remove(id: string) {
    await write(
      profiles.filter((p) => p.id !== id),
      // A default that named this profile goes with it, rather than being written back
      // and refused by the host for naming a profile that is no longer there.
      config?.default_profile === id ? null : (config?.default_profile ?? null),
    );
  }

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      <Group
        label={t("settings.label.terminalProfiles")}
        // The middle sentence, that these are not the agent profiles two sections down,
        // which decide which account runs, is why the rail says "Terminal profiles" in
        // full and never "Profiles". The name is the disambiguation; saying it again
        // under the name is the row explaining its own label. The scope clause stays,
        // because a picker that painted the whole window would be a different setting.
        hint={t("settings.terminalProfiles.hint")}
      >
        {config === null && (
          <div className="meta" style={{ padding: "var(--sp-2)" }}>
            {unreadable
              ? t("settings.profile.unreadable")
              : "Reading terminals.toml…"}
          </div>
        )}

        {config !== null && (
          <div className="field-list">
            <label
              className="row"
              style={{ gap: "var(--sp-2)", padding: "var(--sp-2)" }}
            >
              <input
                type="radio"
                name="default-terminal-profile"
                data-testid="terminal-default-none"
                checked={!config.default_profile}
                onChange={() => void write(profiles, null)}
              />
              <span className="meta">
                No default: new panes open your login shell.
              </span>
            </label>

            {profiles.map((p) => (
              <div
                key={p.id}
                data-testid={`terminal-profile-${p.id}`}
                style={{ padding: "var(--sp-2)" }}
              >
                <div className="row" style={{ gap: "var(--sp-2)" }}>
                  <input
                    type="radio"
                    name="default-terminal-profile"
                    aria-label={`Use ${p.name} for new panes`}
                    checked={config?.default_profile === p.id}
                    onChange={() => void write(profiles, p.id)}
                  />
                  <span style={{ width: NAME_COLUMN }} className="truncate">{p.name}</span>
                  <code className="mono meta truncate grow">{describeProfile(p)}</code>
                  <button
                    className="btn btn-xs"
                    data-testid={`terminal-profile-open-${p.id}`}
                    onClick={() => {
                      // The Terminal surface, because the pane this just opened is on it
                      // and Settings is a surface rather than a layer over one.
                      void s.launchTerminalProfile(p.id);
                      s.setSurface("terminal");
                    }}
                  >
                    Open
                  </button>
                  <button className="btn btn-xs" onClick={() => setDraft(draftOf(p))}>
                    Edit
                  </button>
                  <button className="btn btn-xs" onClick={() => void remove(p.id)}>
                    Delete
                  </button>
                </div>
                {/* The one indent in this panel that is not a sum, and the reason is that
                    nothing here can compute it: this row is led by a native radio, whose box
                    the user agent draws. `--field-detail-indent` is the derived form and it
                    is used on the two rows led by a `.dot`, where the terms exist. Nobody
                    has measured this one. */}
                {(p.theme_id || p.font_family || p.font_size) && (
                  <div className="meta" style={{ paddingLeft: RADIO_DETAIL_INDENT, marginTop: "var(--sp-0)" }}>
                    {[
                      p.theme_id ? `theme ${p.theme_id}` : null,
                      p.font_family,
                      p.font_size ? `${p.font_size}px` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                )}
                {/* A theme this machine does not have: written elsewhere, or deleted since.
                    Said rather than silently substituted: the pane will look like every
                    other pane, and without this the profile would appear to be doing
                    something it is not. */}
                {p.theme_id && !paletteExists(p.theme_id) && (
                  <div className="meta" style={{ paddingLeft: RADIO_DETAIL_INDENT, marginTop: "var(--sp-0)" }}>
                    Palette <code className="mono">{p.theme_id}</code> is not installed here,
                    so panes from this profile use the workspace palette.
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="row" style={{ gap: "var(--sp-2)", marginTop: "var(--sp-2)" }}>
          <button
            className="btn"
            data-testid="terminal-profile-new"
            onClick={() => {
              setProblem(null);
              setDraft({ ...EMPTY_DRAFT });
            }}
          >
            New profile
          </button>
          <span className="meta">
            Kept in <code className="mono">{config?.path ?? "terminals.toml"}</code>. Edits to
            that file are picked up while Tervin runs; one that does not parse is reported and
            the profiles already loaded stay in use.
          </span>
        </div>
      </Group>

      {draft && (
        <Group
          label={draft.editing ? `Editing ${draft.name || draft.editing}` : "New terminal profile"}
          // Why arguments need a program, which is that Tervin gives the login shell its own so
          // anything typed here would reach nothing, is the mechanism behind the limit.
          // The limit is the half worth having on screen.
          hint={t("settings.terminalProfileForm.hint")}
        >
          <div className="col" style={{ gap: "var(--sp-3)", maxWidth: "68ch" }}>
            <label className="col" style={{ gap: "var(--sp-0)" }}>
              <span className="meta">Name</span>
              <input
                value={draft.name}
                data-testid="terminal-profile-name"
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                spellCheck={false}
              />
            </label>
            <label className="col" style={{ gap: "var(--sp-0)" }}>
              <span className="meta">Program</span>
              <input
                value={draft.program}
                data-testid="terminal-profile-program"
                placeholder={t("settings.placeholder.yourLoginShell")}
                onChange={(e) => setDraft({ ...draft, program: e.target.value })}
                spellCheck={false}
                className="mono"
              />
            </label>
            <label className="col" style={{ gap: "var(--sp-0)" }}>
              <span className="meta">Arguments · one per line, so quoting never comes into it</span>
              <textarea
                value={draft.args}
                data-testid="terminal-profile-args"
                rows={2}
                onChange={(e) => setDraft({ ...draft, args: e.target.value })}
                spellCheck={false}
                className="mono"
              />
            </label>
            <label className="col" style={{ gap: "var(--sp-0)" }}>
              <span className="meta">Directory · where the pane starts, unless it was opened from somewhere</span>
              <input
                value={draft.cwd}
                data-testid="terminal-profile-cwd"
                placeholder={t("settings.placeholder.work")}
                onChange={(e) => setDraft({ ...draft, cwd: e.target.value })}
                spellCheck={false}
                className="mono"
              />
            </label>
            <label className="col" style={{ gap: "var(--sp-0)" }}>
              <span className="meta">
                Environment · NAME=value per line, added to what Tervin inherited. Nothing here
                removes a variable, and an empty value sets an empty one.
              </span>
              <textarea
                value={draft.env}
                data-testid="terminal-profile-env"
                rows={3}
                onChange={(e) => setDraft({ ...draft, env: e.target.value })}
                spellCheck={false}
                className="mono"
              />
            </label>
            <div className="row" style={{ gap: "var(--sp-4)", flexWrap: "wrap", alignItems: "flex-end" }}>
              <label className="col" style={{ gap: "var(--sp-0)" }}>
                <span className="meta">Terminal palette</span>
                <select
                  value={draft.themeId}
                  data-testid="terminal-profile-theme"
                  onChange={(e) => setDraft({ ...draft, themeId: e.target.value })}
                >
                  <option value="">Workspace palette</option>
                  {choices.map((p) => (
                    // The background each was drawn for, in the label rather than the
                    // list being filtered by it. A palette inked for a light page is a
                    // legitimate thing to want on the well, because quiet output is
                    // somebody's preference, and a filter would make that impossible while a tag
                    // only makes it visible.
                    <option key={p.id} value={p.id}>
                      {p.name} · drawn for {p.drawnFor}
                    </option>
                  ))}
                </select>
              </label>
              <label className="col" style={{ gap: "var(--sp-0)" }}>
                <span className="meta">Font</span>
                <input
                  value={draft.fontFamily}
                  data-testid="terminal-profile-font"
                  placeholder={t("settings.placeholder.workspaceFont")}
                  onChange={(e) => setDraft({ ...draft, fontFamily: e.target.value })}
                  spellCheck={false}
                />
              </label>
              <label className="col" style={{ gap: "var(--sp-0)" }}>
                <span className="meta">Size</span>
                <input
                  type="number"
                  min={9}
                  max={24}
                  value={draft.fontSize}
                  data-testid="terminal-profile-size"
                  placeholder={t("settings.placeholder.workspace")}
                  style={{ width: 96 }}
                  onChange={(e) => setDraft({ ...draft, fontSize: e.target.value })}
                />
              </label>
            </div>
            {/* The form's own refusal and the host's arrive in the same place: one is
                about a line that is not NAME=value, the other about arguments with
                nothing to pass them to, and a user does not care which side said it. */}
            {problem && (
              <div className="row" data-testid="terminal-profile-problem" style={{ gap: "var(--sp-2)" }}>
                <span className="dot dot-amber" aria-hidden="true" />
                <span className="grow selectable">{problem}</span>
              </div>
            )}
            <div className="row" style={{ gap: "var(--sp-2)" }}>
              <button className="btn btn-primary" data-testid="terminal-profile-save" onClick={() => void save()}>
                Save profile
              </button>
              <button className="btn" onClick={() => setDraft(null)}>
                Cancel
              </button>
            </div>
          </div>
        </Group>
      )}
    </div>
  );
}

/**
 * Run discovery again, and say what changed.
 *
 * The notice names counts rather than a bare "done", because the useful fact is whether
 * the answer moved: pressing this and being told nothing is a worse outcome than pressing
 * it and being told the same three endpoints still do not answer. `found` counts the
 * endpoints that replied; `total` is every endpoint and binary the walk considered.
 */
export function LookAgain() {
  const s = useWorkspace();
  const [busy, setBusy] = useState(false);

  return (
    <SettingRow label={t("settings.label.lookAgain")} why={t("settings.lookAgain.why")}>
      <button
        className="btn btn-xs"
        data-testid="agents-look-again"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void s
            .refreshAgents()
            .then(() => {
              // Read after the refresh rather than from the closure: `discovery` in this
              // component's scope is the value from the render that queued the press.
              const found = useWorkspace.getState().agentsDiscovery?.discovered ?? [];
              const answered = found.filter((d) => d.available);
              s.pushNotice(
                answered.length === 0
                  ? t("settings.lookAgain.foundNone", { total: String(found.length) })
                  : t("settings.lookAgain.found", {
                      found: String(answered.length),
                      total: String(found.length),
                      names: answered.map((d) => d.runtime_id).join(", "),
                    }),
              );
            })
            .finally(() => setBusy(false));
        }}
      >
        {busy ? t("settings.lookAgain.busy") : t("settings.label.lookAgain")}
      </button>
    </SettingRow>
  );
}
