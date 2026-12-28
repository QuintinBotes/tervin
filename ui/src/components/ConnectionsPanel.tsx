/**
 * Connections: everything a pane can be attached to.
 *
 * **The overlay is the switcher and the tab is the editor.** One list, two ways in, and
 * the division is written here and in `surfaces/settings/` in the same words because two
 * panels over one list is how one of them ends up stale. You pick a host from the
 * ⇧⌘O overlay in the middle of work; you add, rename and forget one in Settings → Hosts,
 * which renders this component with `editing`. Nothing is copied between them: the saved
 * connections are one list behind `connection_profiles.rs`, so a name given in Settings
 * is in the overlay on the next open without a restart.
 *
 * `editing` changes two things and no controls. It draws the division above the lists so
 * a reader knows where the other half is, and it makes anything that opens a pane close
 * Settings first — a pane created behind a modal dialog is the app doing something and
 * not showing it.
 *
 * The SSH list is read from the user's own `~/.ssh/config` rather than being a
 * second list to maintain. Tervin then launches the user's own `ssh`, so their
 * agent forwarding, jump hosts, credential helpers and `Match` rules all behave
 * exactly as they already do — see `session-manager` for why that is a deliberate
 * choice rather than a shortcut.
 *
 * Every row shows the command it will run before it runs. A connection is an
 * outward action, and "what is about to happen" should never be a surprise.
 *
 * Saved connections are the one list here that is Tervin's own. A name, a kind and
 * — where Tervin is the one choosing it — a directory; no host, no user, no port
 * and nothing secret. What is deliberately absent is written down in
 * `session_manager::ConnectionProfile`, because a field added here later would look
 * like an oversight rather than a decision.
 *
 * Launch configurations sit here for the same reason the saved connections do: this is
 * already the surface for "things you saved that open into panes". A second panel for
 * the plural of the same idea would be a second place to look.
 */

import { Fragment, useEffect, useMemo, useState } from "react";
// Aliased, the way every other caller of this dialog aliases it — and here it also has
// to be: `open` is already this file's name for opening a connection into a pane.
import * as api from "../lib/api";
import {
  currentProjectFirst,
  fromWorkspace,
  projectName,
  unavailableProfiles,
  type LaunchConfiguration,
} from "../lib/layouts";
import type { SavedPane } from "../lib/session";
import { asksFirst, byWindow, finished, otherWindows, questionsOf, type TemplateDraft } from "../lib/templates";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { TemplateEditor } from "./TabTemplates";
import { HostCopySheet } from "./HostCopy";
import { KeptShells, KeptShellSheet } from "./KeptShells";
import { HostTmuxAttached, HostTmuxSessions, NewTmuxSession } from "./TmuxSessions";
import { paneGrid } from "./TerminalPane";
import { Shortcut } from "./Shortcut";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** A line of caution in a group, in the ink and with its words: never colour alone. */
const WARN = "px-4 py-1 text-xs text-foreground";
/** A line of explanation in a group. */
const NOTE = "px-4 py-1 text-xs text-pretty text-muted-foreground";
/** An editor strip above a list: the fields it holds and the rule under it. */
const EDITOR = "flex min-w-0 flex-col gap-2 border-b px-4 py-2";
/** One line of text that gives way to the controls beside it rather than wrapping. */
const CLIP = "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap";

/** A connection being named, before it is saved. */
interface Naming {
  /** The id of the profile being edited, or a fresh one for a new connection. */
  id: string;
  kind: api.SessionKind;
  label: string;
  /**
   * Whether a directory reaches this kind of session.
   *
   * Observed rather than assumed: the backend is asked to resolve the connection
   * *with* a directory, and this is whether the directory came back in the command
   * it built. An `ssh` session starts where the remote login shell puts you, so
   * offering the field there would be a control that does nothing.
   */
  honoursCwd: boolean;
  cwd: string;
  /** The command it will run, shown while it is being named. */
  preview: string;
}

export function ConnectionsPanel({ editing = false }: { editing?: boolean } = {}) {
  const s = useWorkspace();
  const [preview, setPreview] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  // Tervin's own list, which unlike everything else here is stored rather than
  // discovered. Null until the first read answers.
  const [saved, setSaved] = useState<api.SavedConnections | null>(null);
  const [savedError, setSavedError] = useState<string | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  // Per host, and only when asked. A config can name a hundred machines across several
  // networks; probing them all on open would be a port scan of the user's own
  // infrastructure — slow, noisy in someone's logs, and a conversation with their
  // security team.
  const [reach, setReach] = useState<Record<string, api.Reachability>>({});
  const [checking, setChecking] = useState<string | null>(null);
  // Unlike a probe, this touches nothing on the network: it asks the local agent one
  // question. So it runs when the panel opens, and the answer is worth having before a
  // connection stops to ask for a passphrase.
  const [keys, setKeys] = useState<Record<string, api.KeyStatus>>({});
  // What the explorer can claim about SFTP, in the backend's own words. Null until the
  // declaration arrives; a failed read leaves the base hint alone, because the only way
  // this read fails is IPC itself being broken, which every list here already shows.
  const [sftp, setSftp] = useState<api.CapabilityLevel | null>(null);
  // The machines Blocks have actually been recorded on — History's own vocabulary. Read
  // so the history link on a host row is drawn only where clicking it lands on rows;
  // a link that opened History filtered to a host with nothing under it would read as
  // History being broken rather than as this host being unvisited.
  const [blockHosts, setBlockHosts] = useState<string[]>([]);
  // Each managed forward connection's process, by alias, as the host last observed it.
  // Never assumed: rows are drawn from this answer alone, so a chip cannot outlive the
  // process it describes by more than one poll.
  const [forwardRuns, setForwardRuns] = useState<Record<string, api.ForwardRun>>({});
  // The host whose sheet for a shell that stays is open, and how often Open was pressed.
  const [keeping, setKeeping] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [tried, setTried] = useState(0);
  // Null until a press, and the reason where there is no list.
  const [tailnet, setTailnet] = useState<Awaited<ReturnType<typeof api.tailscaleMachines>> | string | null>(null);
  const [askingTailnet, setAskingTailnet] = useState(false);
  const [copying, setCopying] = useState<string | null>(null);

  async function refreshForwards() {
    try {
      const rows = await api.sshForwardsStatus();
      setForwardRuns(Object.fromEntries(rows.map((run) => [run.alias, run])));
    } catch {
      // The registry is in-process, so a failed read is IPC itself being broken —
      // the state every other group on this panel is already failing loudly in.
    }
  }

  useEffect(() => {
    api.sftpCapability().then(setSftp).catch(() => {});
    // Empty on a fresh profile, which is ordinary and simply draws no links.
    api.blockHostsAll().then(setBlockHosts).catch(() => {});
    void refreshForwards();
     
  }, []);

  // Poll only while a connection is running: an exit must appear without a click.
  // Two seconds because the poll is one try_wait per child — far below anything that
  // could cost — and fast enough that a tunnel that died is amber before the user has
  // typed the command that needed it.
  useEffect(() => {
    if (!Object.values(forwardRuns).some((run) => run.state.state === "running")) return;
    const handle = setInterval(() => void refreshForwards(), 2000);
    return () => clearInterval(handle);
  }, [forwardRuns]);

  async function startForwards(alias: string) {
    try {
      const run = await api.sshForwardStart(alias);
      setForwardRuns((prev) => ({ ...prev, [alias]: run }));
    } catch (e) {
      s.pushNotice(describeError(e));
    }
  }

  async function stopForwards(alias: string) {
    try {
      await api.sshForwardStop(alias);
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      // Whatever the stop said, the rows are re-read rather than edited in place:
      // the registry is the one holder of the truth about these children.
      void refreshForwards();
    }
  }

  /**
   * Land on History filtered to this host's own commands.
   *
   * Whichever surface this panel is layered over gets out of the way first: History
   * is behind both the Settings dialog and the ⇧⌘O overlay, and navigating under a
   * modal would be the app doing something and not showing it.
   */
  function openHostHistory(recordedName: string) {
    s.setHistoryHost(recordedName);
    s.setSurface("history");
    s.setConnections(false);
  }

  async function check(alias: string) {
    setChecking(alias);
    try {
      const found = await api.sshProbe(alias);
      setReach((prev) => ({ ...prev, [alias]: found }));
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      setChecking(null);
    }
  }

  async function askTailscale() {
    setAskingTailnet(true);
    setTailnet(await api.tailscaleMachines().catch(describeError));
    setAskingTailnet(false);
  }

  useEffect(() => {
    api
      .sshKeyStatus()
      .then((rows) => setKeys(Object.fromEntries(rows)))
      // A machine with no agent is ordinary, not an error worth a notice.
      .catch(() => {});
  }, []);

  useEffect(() => {
    api
      .connectionProfiles()
      .then(setSaved)
      // Unlike the agent, this failing is not ordinary: the user saved these and
      // would otherwise notice only that they are missing. Shown in the group it
      // belongs to rather than as a workspace notice, because it is a fact about
      // this list and not about the session.
      .catch((e) => setSavedError(describeError(e)));
  }, []);

  useEffect(() => {
    if (!s.connections) void s.refreshConnections();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const c = s.connections;

  /** Show what will run, before it runs. */
  async function showPreview(key: string, kind: api.SessionKind) {
    if (preview[key]) return;
    try {
      const spec = await api.connectionLaunchSpec(kind);
      setPreview((p) => ({
        ...p,
        [key]: [spec.program, ...spec.args].join(" "),
      }));
    } catch {
      // A preview is a nicety; failing to build one must not block connecting.
    }
  }

  /** How many panes the workspace holds right now. */
  const paneCount = () => Object.keys(useWorkspace.getState().panes).length;

  /**
   * Get out of the way of a pane this panel just made.
   *
   * Only in the Settings tab, and only when a pane actually appeared. Settings is a
   * modal dialog over the workspace, so a connection opened from it lands behind the
   * thing that opened it — and every route in here answers a failure with a notice and
   * no pane, so the count is compared rather than the call trusted: closing Settings
   * over a connection that did not open would take away the surface holding the
   * explanation.
   *
   * The overlay deliberately does not do this. It is the switcher, it is where somebody
   * opens several panes in a row, and closing it after each would take the list away
   * mid-task.
   */
  function revealPane(before: number) {
    if (editing && paneCount() > before) s.setSurface("terminal");
  }

  // Resolved and opened by the store, so this panel and the palette — which lists the
  // same SSH aliases — cannot build two different sessions out of one of them. The busy
  // flag stays here because it is this panel's rows that are disabled while it runs; a
  // refusal is already a notice by the time this returns.
  async function open(kind: api.SessionKind, title: string) {
    setBusy(true);
    const before = paneCount();
    try {
      await s.openConnection(kind, title);
    } finally {
      setBusy(false);
    }
    revealPane(before);
  }

  /**
   * The size stated to tmux: the active pane's real grid when one exists — the
   * closest measurement this window has of what it is about to draw into. 80×24 is
   * the fallback because it is tmux's own sizing when no client states anything, so
   * a window with no pane yet changes nothing rather than inventing a size.
   */
  function drawnGrid(): { cols: number; rows: number } {
    const state = useWorkspace.getState();
    const activePane = state.tabs.find((t) => t.id === state.activeTabId)?.activePaneId;
    return (activePane && paneGrid(activePane)) || { cols: 80, rows: 24 };
  }

  /** Attach a tmux session in control mode: a tab per window, a split per pane. */
  async function attachAsTabs(session: string) {
    setBusy(true);
    const before = paneCount();
    try {
      const grid = drawnGrid();
      const attached = await api.tmuxCcAttach(session, grid.cols, grid.rows);
      s.attachTmuxAsTabs(attached);
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      setBusy(false);
    }
    revealPane(before);
  }

  /**
   * Begin naming a connection.
   *
   * The launch spec is fetched with a directory in it, because that is how the form
   * learns whether this kind of session has one to set — see `Naming.honoursCwd`.
   * The same call produces the preview, so the form shows the command before the
   * name is even typed.
   */
  async function startNaming(kind: api.SessionKind, suggestion: string, id?: string) {
    const probe = s.environment?.project_root ?? ".";
    try {
      const spec = await api.connectionLaunchSpec(kind, probe);
      const honoursCwd = spec.cwd === probe;
      setNaming({
        id: id ?? crypto.randomUUID(),
        kind,
        label: suggestion,
        honoursCwd,
        cwd: honoursCwd ? probe : "",
        preview: [spec.program, ...spec.args].join(" "),
      });
    } catch (e) {
      s.pushNotice(describeError(e));
    }
  }

  async function saveNaming() {
    if (!naming) return;
    try {
      // A blank name and a directory the session would ignore are both refused by
      // the backend, with the reason. Answered there rather than by a disabled
      // button, so the refusal is a sentence instead of a control that does nothing.
      const next = await api.connectionProfileSave({
        id: naming.id,
        label: naming.label.trim(),
        kind: naming.kind,
        cwd: naming.honoursCwd && naming.cwd.trim() ? naming.cwd.trim() : null,
      });
      setSaved(next);
      setNaming(null);
    } catch (e) {
      s.pushNotice(describeError(e));
    }
  }

  async function forget(id: string) {
    try {
      setSaved(await api.connectionProfileDelete(id));
    } catch (e) {
      s.pushNotice(describeError(e));
    }
  }

  // The arrangements are Tervin's own and are already loaded, so they are drawn whether
  // or not the scan of the machine has come back. Putting them behind it would hide a
  // list that has nothing to do with what was found.
  const arrangements = <LaunchConfigurations onOpened={revealPane} paneCount={paneCount} />;

  /**
   * The division, stated where it can be read rather than only in the two doc comments.
   *
   * Drawn in the tab and not in the overlay: the overlay is what the sentence points at,
   * and a panel telling you about itself is a sentence nobody needs. The chord is the
   * user's own through `Shortcut`, so a rebound ⇧⌘O prints as whatever it was rebound to.
   */
  const division = editing && (
    <div className="px-4 pt-2">
      <dl className="grid grid-cols-[118px_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs" data-testid="hosts-division">
        <div className="col-span-2 grid grid-cols-subgrid">
          <dt className="text-muted-foreground">Here</dt>
          <dd>Add a connection, rename it, forget it. This is the editor.</dd>
        </div>
        <div className="col-span-2 grid grid-cols-subgrid">
          <dt className="text-muted-foreground">While working</dt>
          <dd>
            <Shortcut action="connections.open" otherwise={t("connections.shortcut.palette")} />{" "}
            opens the same lists to pick from. There is one of each list, so anything
            changed here is there without a restart.
          </dd>
        </div>
      </dl>
    </div>
  );

  if (!c) {
    return (
      <div className="flex min-h-0 min-w-0 flex-col">
        {division}
        {arrangements}
        <div data-slot="empty" className="max-w-[62ch] p-6 text-sm text-muted-foreground">Looking for shells, hosts, sessions and devices…</div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      {division}
      {arrangements}
      <Group
        label={t("connections.label.savedConnections")}
        hint={t("connections.saved.hint")}
      >
        {savedError && (
          <div className={WARN}>
            {savedError}
          </div>
        )}
        {/* Verbatim from the backend: a row it could not read is named, kept, and
            not offered — saying nothing would make the list quietly incomplete. */}
        {saved?.unreadable.map((warning) => (
          <div key={warning} className={WARN}>
            {warning}
          </div>
        ))}
        {naming && (
          <NameEditor
            naming={naming}
            onChange={setNaming}
            onSave={() => void saveNaming()}
            onCancel={() => setNaming(null)}
          />
        )}
        {saved?.profiles.map((entry) => (
          <Row
            key={entry.profile.id}
            title={entry.profile.label}
            detail={entry.spec.description}
            // Resolved by the backend on every read, so the row cannot preview one
            // command and open another.
            preview={[entry.spec.program, ...entry.spec.args].join(" ")}
            // `disabled` on each, because `Row` no longer wraps these in the button
            // they used to inherit it from — and the panel-wide dim while a connection
            // opens is what INDICATION.md §4 records for every row here.
            trailing={
              <>
                <Button
                  size="xs" variant="ghost"
                  title={t("connections.title.rename")}
                  disabled={busy}
                  onClick={() =>
                    void startNaming(entry.profile.kind, entry.profile.label, entry.profile.id)
                  }
                >
                  Rename
                </Button>
                <Button
                  size="xs" variant="ghost"
                  title={t("connections.title.forgetConnection")}
                  disabled={busy}
                  onClick={() => void forget(entry.profile.id)}
                >
                  Forget
                </Button>
              </>
            }
            // Through the store, so this row and the palette row for the same saved
            // connection cannot open it two different ways.
            onOpen={() => {
              const before = paneCount();
              s.launchConnectionProfile(entry);
              revealPane(before);
            }}
            disabled={busy}
          />
        ))}
        {saved && saved.profiles.length === 0 && !naming && (
          <div data-slot="empty-row" className="px-4 py-1 text-xs text-muted-foreground" data-testid="connections-saved-empty">
            None yet. <strong>name</strong> on any connection below saves it here under a
            name of your own.
          </div>
        )}
      </Group>

      <Group
        label={t("connections.label.shells")}
        hint={t("connections.shells.hint")}
      >
        {c.shells.map((shell) => (
          <Row
            key={shell.program}
            title={shell.name}
            detail={shell.program}
            trailing={<IntegrationChip integration={shell.integration} />}
            preview={preview[`shell:${shell.id}`]}
            onHover={() => void showPreview(`shell:${shell.id}`, { kind: "shell", profile_id: shell.id })}
            onOpen={() => void open({ kind: "shell", profile_id: shell.id }, shell.name)}
            onName={() => void startNaming({ kind: "shell", profile_id: shell.id }, shell.name)}
            disabled={busy}
          />
        ))}
        {/* A machine with no shell on it is not a state anybody expects to see, which is
            exactly why the band under this heading was empty rather than explained: the
            scan returning nothing looks identical to the scan not having run. Rescan is
            the control, and it is at the foot of this panel.

            Both halves an empty state owes and no third: what is absent, and the way out.
            What went is the consequence — the panes Tervin does open are failing for the
            same reason — which is a diagnosis of something happening elsewhere on screen
            rather than a thing to do about this list. */}
        {c.shells.length === 0 && (
          <div data-slot="empty-row" className="px-4 py-1 text-xs text-muted-foreground" data-testid="connections-shells-empty">
            No shell was found on this machine. <strong>Rescan</strong> below looks again;
            if it still finds none, Tervin has nothing to open a pane with.
          </div>
        )}
      </Group>

      <Group
        label={t("connections.label.sshHosts")}
        // One sentence in both states now. The empty branch used to read "No hosts found
        // in ~/.ssh/config" — a heading reporting a list's emptiness, above a band with
        // nothing in it, which left the group saying the same thing twice once the list
        // learned to say it itself. The hint is what the group is; the row below is what
        // to do about it being empty. The SFTP sentence is appended in the backend's own
        // words — a `CapabilityLevel::Partial` whose note cannot be dropped without the
        // type noticing — because the explorer showing no remote files is otherwise an
        // absence a reader has to guess about.
        hint={`Read from ~/.ssh/config. Tervin launches your own ssh, so jump hosts and agent forwarding work as configured.${
          sftp?.level === "partial" ? ` ${sftp.note}` : ""
        }`}
      >
        {c.ssh_warnings.map((warning) => (
          <div key={warning} className={WARN}>
            {warning}
          </div>
        ))}
        {(c.mosh?.level === "partial" || c.mosh?.level === "unsupported") && c.ssh_hosts.length > 0 && (
          <div className={NOTE}>{c.mosh.level === "partial" ? c.mosh.note : c.mosh.reason}</div>
        )}
        {c.ssh_hosts.map((host) => {
          const forwards = declaredForwards(host);
          const recordedName = recordedHostFor(host, blockHosts);
          return (
            <Fragment key={host.alias}>
              <Row
                title={host.alias}
                detail={sshDetail(host)}
                trailing={
                  <>
                    {host.proxy_jump && (
                      <Badge variant="outline" title={`Jumps via ${host.proxy_jump}`}>
                        via {host.proxy_jump}
                      </Badge>
                    )}
                    {host.identity_file && (
                      <Badge variant="outline" title={`Uses ${host.identity_file}`}>
                        key
                      </Badge>
                    )}
                    <KeyChip state={keys[host.alias]} />
                    <ReachabilityChip alias={host.alias} state={reach[host.alias]} />
                    {recordedName && (
                      <Button
                        size="xs" variant="ghost"
                        title={`Commands recorded on ${recordedName}, in History`}
                        disabled={busy}
                        onClick={() => openHostHistory(recordedName)}
                      >
                        history
                      </Button>
                    )}
                    {c.mosh?.level === "partial" && !host.proxy_jump && !host.proxy_command && (
                      <Button
                        size="xs" variant="ghost"
                        title={`Runs: mosh ${host.alias}`}
                        disabled={busy}
                        onClick={() => void open({ kind: "mosh", alias: host.alias }, host.alias)}
                      >
                        {t("connections.mosh")}
                      </Button>
                    )}
                    <Button
                      size="xs" variant="ghost"
                      title={t("hostCopy.open.why")}
                      onClick={() => setCopying(copying === host.alias ? null : host.alias)}
                    >
                      {t("hostCopy.open")}
                    </Button>
                    <Button
                      size="xs" variant="ghost"
                      title={t("keptShell.open.why")}
                      disabled={busy}
                      onClick={() => setKeeping(host.alias)}
                    >
                      {t("keptShell.open")}
                    </Button>
                    <Button
                      size="xs" variant="ghost"
                      title={t("tmux.host.button.why")}
                      disabled={busy}
                      onClick={() => setAsking(asking === host.alias ? null : host.alias)}
                    >
                      {t("tmux.host.button")}
                    </Button>
                    {/* Two reasons to be dim and they are not the same one: this host is
                        being probed, or a connection is opening somewhere in the panel.
                        The label carries the first; the second is the row's condition
                        and used to arrive through the button this one sat inside. */}
                    <Button
                      size="xs" variant="ghost"
                      title={t("connections.title.check")}
                      disabled={busy || checking === host.alias}
                      onClick={() => void check(host.alias)}
                    >
                      {checking === host.alias ? "checking…" : "check"}
                    </Button>
                  </>
                }
                preview={preview[`ssh:${host.alias}`]}
                onHover={() => void showPreview(`ssh:${host.alias}`, { kind: "ssh", alias: host.alias })}
                onOpen={() => void open({ kind: "ssh", alias: host.alias }, host.alias)}
                onName={() => void startNaming({ kind: "ssh", alias: host.alias }, host.alias)}
                disabled={busy}
              />
              {copying === host.alias && (
                <HostCopySheet
                  alias={host.alias}
                  onClose={() => setCopying(null)}
                  onOpened={() => {
                    setCopying(null);
                    if (editing) s.setSurface("terminal");
                  }}
                />
              )}
              {keeping === host.alias && (
                <KeptShellSheet
                  alias={host.alias}
                  grid={drawnGrid}
                  onClose={() => setKeeping(null)}
                  onTried={() => setTried((n) => n + 1)}
                  onOpened={() => {
                    setKeeping(null);
                    if (editing) s.setSurface("terminal");
                  }}
                />
              )}
              {asking === host.alias && (
                <HostTmuxSessions
                  alias={host.alias}
                  grid={drawnGrid}
                  onClose={() => setAsking(null)}
                  onOpened={() => {
                    setAsking(null);
                    if (editing) s.setSurface("terminal");
                  }}
                />
              )}
              {forwards.length > 0 && (
                <HostForwards
                  alias={host.alias}
                  forwards={forwards}
                  run={forwardRuns[host.alias]}
                  busy={busy}
                  onStart={() => void startForwards(host.alias)}
                  onStop={() => void stopForwards(host.alias)}
                />
              )}
            </Fragment>
          );
        })}
        {/* No chord and no button, and that is the honest answer rather than a missing
            one: a host is a stanza somebody writes in a file Tervin never edits. So the
            sentence names the file and the shape of an entry, which is what a reader can
            act on, and Rescan at the foot of the panel picks it up. */}
        {c.ssh_hosts.length === 0 && (
          <div data-slot="empty-row" className="px-4 py-1 text-xs text-muted-foreground" data-testid="connections-ssh-empty">
            No hosts in ~/.ssh/config. A <code>Host name</code> stanza with a{" "}
            <code>HostName</code> under it appears here; Tervin reads that file and never
            writes it, so add one there and <strong>Rescan</strong> below.
          </div>
        )}
      </Group>

      <Group label={t("tailscale.label")} hint={t("tailscale.hint")}>
        {typeof tailnet === "string" && (
          <div role="alert" className={WARN}>
            {tailnet}
          </div>
        )}
        {tailnet && typeof tailnet !== "string" && (
          <>
            {tailnet.machines.map(({ address, ip, online }) => (
              <Row
                key={address}
                title={address}
                detail={t(online === null ? "tailscale.unsaid" : online ? "tailscale.online" : "tailscale.offline")}
                trailing={
                  ip && (
                    <Button
                      size="xs" variant="ghost"
                      title={t("tailscale.byAddress.why", { ip })}
                      disabled={busy}
                      onClick={() => void open({ kind: "ssh", alias: ip }, address)}
                    >
                      {t("tailscale.byAddress")}
                    </Button>
                  )
                }
                onOpen={() => void open({ kind: "ssh", alias: address }, address)}
                onName={() => void startNaming({ kind: "ssh", alias: address }, address)}
                disabled={busy}
              />
            ))}
            {tailnet.machines.length + tailnet.unreadable === 0 && <div className={NOTE}>{t("tailscale.none")}</div>}
            {tailnet.unreadable > 0 && (
              <div className={WARN}>{t("tailscale.unreadable", { n: tailnet.unreadable })}</div>
            )}
          </>
        )}
        <div className="px-4 py-2">
          <Button variant="outline" disabled={askingTailnet} onClick={() => void askTailscale()}>
            {t(askingTailnet ? "tailscale.asking" : "tailscale.ask")}
          </Button>
        </div>
      </Group>

      <KeptShells
        grid={drawnGrid}
        tried={tried}
        onShown={() => {
          if (editing) s.setSurface("terminal");
        }}
      />

      {/* The group is drawn for a session to attach to, and also for a reason there is
          none. `unsupported` is the answer where tmux did not resolve — and the same
          resolution decides whether `list-sessions` was ever run, so that answer always
          arrives with an empty tmux list. Gating the group on the list alone is what
          made the sentence below unreachable: the machine it was written for is exactly
          the machine with no rows to hang it on. */}
      {(c.multiplexers.length > 0 ||
        c.tmux_control_mode?.level === "unsupported" ||
        c.tmux_control_mode?.level === "partial") && (
        <Group
          label={t("connections.label.tmux")}
          hint={t("connections.multiplexers.hint")}
        >
          {/* The scope of "Attach as tabs", in the backend's own words and shown in
              full: the note is what the tests exercised, and summarising it into a
              promise is exactly what the honesty rule forbids. */}
          {c.tmux_control_mode?.level === "partial" && (
            <div className={NOTE} data-testid="tmux-cc-note">
              {c.tmux_control_mode.note}
            </div>
          )}
          {/* And the other half of the same sentence: why there is no button, and — on
              the machine whose login shell would not answer — why the list above it may
              be short. Not conditioned on a tmux row, because there can never be one
              here; conditioning it on that is how a stated absence became a silent one
              for every user who has this state. */}
          {c.tmux_control_mode?.level === "unsupported" && (
            <div className={NOTE} data-testid="tmux-cc-note">
              {c.tmux_control_mode.reason}
            </div>
          )}
          {c.tmux_control_mode?.level === "partial" && (
            <NewTmuxSession
              grid={drawnGrid}
              onOpened={() => {
                void s.refreshConnections();
                if (editing) s.setSurface("terminal");
              }}
            />
          )}
          <HostTmuxAttached />
          {c.multiplexers.map((session) => {
            const live = Object.entries(s.tmuxConnections).find(
              ([, held]) => held.session === session.name && !held.host,
            );
            return (
              <Row
                key={`${session.program}:${session.name}`}
                title={session.name}
                detail={`${session.program}${session.detail ? ` · ${session.detail}` : ""}`}
                trailing={
                  <>
                    {session.attached ? <Badge variant="outline">attached</Badge> : undefined}
                    {session.program === "tmux" &&
                      c.tmux_control_mode?.level === "partial" &&
                      !live && (
                        <Button
                          size="xs" variant="ghost"
                          data-testid={`tmux-cc-attach-${session.name}`}
                          title={t("connections.title.attachAsTabs")}
                          disabled={busy}
                          onClick={() => void attachAsTabs(session.name)}
                        >
                          Attach as tabs
                        </Button>
                      )}
                    {session.program === "tmux" && live && (
                      <Button
                        size="xs" variant="ghost"
                        data-testid={`tmux-cc-detach-${session.name}`}
                        title={t("connections.title.detach")}
                        disabled={busy}
                        onClick={() =>
                          void api
                            .tmuxCcDetach(live[0])
                            .catch((err) => s.pushNotice(describeError(err)))
                        }
                      >
                        Detach
                      </Button>
                    )}
                  </>
                }
                preview={preview[`mux:${session.program}:${session.name}`]}
                onHover={() =>
                  void showPreview(`mux:${session.program}:${session.name}`, {
                    kind: "multiplexer",
                    program: session.program,
                    session: session.name,
                  })
                }
                onOpen={() =>
                  void open(
                    { kind: "multiplexer", program: session.program, session: session.name },
                    session.name,
                  )
                }
                onName={() =>
                  void startNaming(
                    { kind: "multiplexer", program: session.program, session: session.name },
                    session.name,
                  )
                }
                disabled={busy}
              />
            );
          })}
        </Group>
      )}

      {c.wsl.length > 0 && (
        <Group label={t("connections.label.wsl")} hint={t("connections.wsl.hint")}>
          {c.wsl.map((distro) => (
            <Row
              key={distro.name}
              title={distro.name}
              detail={distro.is_default ? "default distribution" : ""}
              preview={preview[`wsl:${distro.name}`]}
              onHover={() =>
                void showPreview(`wsl:${distro.name}`, {
                  kind: "wsl",
                  distribution: distro.name,
                })
              }
              onOpen={() => void open({ kind: "wsl", distribution: distro.name }, distro.name)}
              onName={() => void startNaming({ kind: "wsl", distribution: distro.name }, distro.name)}
              disabled={busy}
            />
          ))}
        </Group>
      )}

      <div className="flex min-w-0 items-center gap-2 px-4 py-3">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">
          Secrets are never shown. Tervin records which identity file a host names,
          never its contents.
        </span>
        <Button variant="outline" onClick={() => void s.refreshConnections()}>
          Rescan
        </Button>
      </div>
    </div>
  );
}

/**
 * Saved pane arrangements: name one, open one, forget one.
 *
 * The whole list is Tervin's own — no discovery, no network — so it is drawn before the
 * scan of the machine has answered and its failures belong to it rather than to the
 * workspace.
 *
 * A configuration is opened *beside* whatever is already open. That is the difference
 * between this and session restore, and it is why the button says Launch rather than
 * Restore: nothing here replaces the tabs someone is working in.
 *
 * The two callbacks are the panel's, not this component's business: an arrangement opens
 * panes, and in the Settings tab the dialog gets out of their way. Passed rather than
 * re-derived so the rule for "did a pane appear" is written once.
 */
function LaunchConfigurations({
  onOpened,
  paneCount,
}: {
  onOpened: (before: number) => void;
  paneCount: () => number;
}) {
  const s = useWorkspace();
  const [naming, setNaming] = useState<ArrangementDraft | null>(null);
  useEffect(() => {
    if (!s.layouts) void s.refreshLayouts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The panes that would be saved, as `buildSnapshot` decides them — so the form asks
  // for a command per pane that will actually be in the document, and never for one
  // against a pane that is about to be left out.
  //
  // Built from the three named fields rather than passing `s` itself: `fromWorkspace`
  // only wants a `SnapshotSource`, and handing it the whole store would make the memo
  // depend on the whole store too, recomputing the draft on every field anything else
  // in the workspace touches.
  const draft = useMemo(
    () =>
      fromWorkspace(
        { tabs: s.tabs, panes: s.panes, activeTabId: s.activeTabId },
        {
          id: "draft",
          name: "",
          savedAt: "",
        },
      ),
    // Every field `buildSnapshot` reads. `activeTabId` is in here because it decides the
    // tab a launch lands on, and a draft that had gone stale on it would say one thing in
    // the form and save another.
    [s.tabs, s.panes, s.activeTabId],
  );

  const profileIds = s.terminalProfiles?.profiles.map((p) => p.id) ?? null;
  const layouts = s.layouts;

  async function save() {
    if (!naming) return;
    try {
      const extras = await finished(naming.template, Object.values(naming.commands));
      if (await s.saveLayout(naming.name, naming.commands, undefined, extras)) setNaming(null);
    } catch (e) {
      s.pushNotice(describeError(e));
    }
  }

  /** List the other windows' panes, each with its field. What is typed meanwhile is kept. */
  async function everyWindow(on: boolean) {
    const set = (everyWindow: boolean, others?: SavedPane[]) =>
      setNaming((was) => was && { ...was, template: { ...was.template, everyWindow }, others: others ?? was.others });
    set(on, on ? undefined : []);
    if (!on) return;
    try {
      set(true, (await otherWindows()).flatMap((held) => held.panes));
    } catch (e) {
      set(false, []);
      s.pushNotice(describeError(e));
    }
  }

  return (
    <Group
      label={t("connections.label.launchConfigurations")}
      hint={t("connections.layouts.hint")}
    >
      {layouts?.unreadable.map((problem) => (
        <div key={problem} className={WARN}>
          {problem}
        </div>
      ))}

      {naming && (
        <ArrangementEditor
          panes={[...draft.panes, ...naming.others]}
          naming={naming}
          onChange={setNaming}
          onSave={() => void save()}
          onCancel={() => setNaming(null)}
          onEveryWindow={(on) => void everyWindow(on)}
        />
      )}

      {/* The project the window is in first, each row naming its own (spec 051, US7). */}
      {currentProjectFirst(layouts?.configurations ?? [], s.environment?.project_root ?? null).map((config) => (
        <ArrangementRow
          key={config.id}
          config={config}
          profileIds={profileIds}
          onOpen={() => {
            const before = paneCount();
            s.openLayout(config);
            onOpened(before);
          }}
          onForget={() => void s.forgetLayout(config.id)}
        />
      ))}

      {layouts && layouts.configurations.length === 0 && !naming && (
        <div data-slot="empty-row" className="px-4 py-1 text-xs text-muted-foreground" data-testid="connections-layouts-empty">
          {/* The control this names is the one below, and it is not always there — the
              row under this draws a sentence instead when nothing open can be reopened.
              An empty state pointing at a button that is not on screen is the dead end
              this rule exists to remove, so it asks the same question the row does. */}
          {draft.panes.length === 0 ? (
            "None yet. An arrangement is the tabs and panes you are in, saved under a name, and nothing open here can be reopened."
          ) : (
            <>
              None yet. <strong>Save this arrangement</strong> below records the tabs and
              panes you are in, and it opens the same way next time.
            </>
          )}
        </div>
      )}

      {/* No button at all when there is nothing to save, and the reason in its place. A
          disabled control with the explanation hidden behind a hover is the silent dead
          end DESIGN.md rejects. */}
      {!naming && (
        <div className="flex min-w-0 items-center gap-2 px-4 py-2">
          {draft.panes.length === 0 ? (
            <span className="min-w-0 flex-1 text-xs text-pretty text-muted-foreground">
              Nothing open here can be reopened, so there is nothing to save. A pane running
              an agent is not restartable; its Thread is in History.
            </span>
          ) : (
            <>
              <span className="min-w-0 flex-1 text-xs text-muted-foreground">
                {describeArrangement(draft.tabs.length, draft.panes.length)} can be saved.
              </span>
              <Button variant="outline" onClick={() => setNaming({ name: "", commands: {}, template: { kinds: {}, everyWindow: false }, others: [] })}>
                Save this arrangement
              </Button>
            </>
          )}
        </div>
      )}
    </Group>
  );
}

/** What the form holds until Save. */
interface ArrangementDraft {
  name: string;
  commands: Record<string, string>;
  /** Every other window, and the questions that make it a template (#982). */
  template: TemplateDraft;
  /** The other windows' panes as the form lists them. Saving asks for them again. */
  others: SavedPane[];
}

/**
 * One saved arrangement.
 *
 * A div rather than the `Row` above, for two reasons that are both about honesty. The
 * commands are *typed*, so a row that said "Runs:" would be describing something else.
 * And opening one is a considered action rather than a click anywhere on the row — a
 * launch adds tabs, which is not something to do by brushing past it.
 */
function ArrangementRow({
  config,
  profileIds,
  onOpen,
  onForget,
}: {
  config: LaunchConfiguration;
  profileIds: string[] | null;
  onOpen: () => void;
  onForget: () => void;
}) {
  const commands = config.panes.map((p) => p.command).filter((c): c is string => Boolean(c));
  // Said before the launch rather than after it: what this names and this machine no
  // longer has is the one thing about a saved arrangement that can go stale on its own.
  const missing = unavailableProfiles(config, profileIds);
  const windows = byWindow(config).length;
  const asks = asksFirst(config);

  return (
    <div className="flex min-w-0 flex-col items-stretch gap-0.5 border-b px-4 py-1.5" data-testid="connection-row">
      <div className="flex min-w-0 items-center gap-2">
        <span className={cn(CLIP, "flex-1 text-sm")}>{config.name}</span>
        <Button size="xs" variant="outline" title={t("connections.title.launchArrangement")} onClick={onOpen}>
          Launch
        </Button>
        <Button
          size="xs" variant="ghost"
          title={t("connections.title.forgetArrangement")}
          onClick={onForget}
        >
          Forget
        </Button>
      </div>
      <span className={cn(CLIP, "text-left font-mono text-xs text-muted-foreground")}>
        {config.projectRoot && `${projectName(config.projectRoot)} · `}
        {describeArrangement(config.tabs.length, config.panes.length)}
        {windows > 1 && ` · ${t("template.windows", { n: windows })}`}
        {asks && ` · ${t("template.asks", { names: questionsOf(config).map((q) => q.name).join(", ") })}`}
        {commands.length > 0 && ` · ${asks ? "runs" : "types"} ${commands.join(" · ")}`}
      </span>
      {missing.map((sentence) => (
        <span key={sentence} className="text-xs text-pretty text-foreground">
          {sentence}
        </span>
      ))}
    </div>
  );
}

/**
 * Naming an arrangement, and giving each pane an optional command.
 *
 * Every pane is listed whether or not it gets a command, because the form is also the
 * only place that says what is about to be saved. A pane the user did not expect to see
 * here is the thing worth noticing before the name is typed.
 */
function ArrangementEditor({
  panes,
  naming,
  onChange,
  onSave,
  onCancel,
  onEveryWindow,
}: {
  panes: SavedPane[];
  naming: ArrangementDraft;
  onChange: (naming: ArrangementDraft) => void;
  onSave: () => void;
  onCancel: () => void;
  onEveryWindow: (on: boolean) => void;
}) {
  return (
    <div className={EDITOR}>
      <div className="flex min-w-0 items-center gap-2">
        <Input
          aria-label={t("connections.field.arrangementName")}
          placeholder={t("connections.placeholder.name")}
          value={naming.name}
          autoFocus
          onChange={(e) => onChange({ ...naming, name: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") onSave();
            if (e.key === "Escape") onCancel();
          }}
        />
        <Button variant="default" onClick={onSave}>
          Save
        </Button>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>

      {panes.map((pane) => (
        // A file is listed and takes no command.
        <div key={pane.id} className="flex min-w-0 flex-col gap-0.5">
          <span className={cn(CLIP, "text-xs text-muted-foreground")}>
            {pane.title}
            {pane.cwd && ` · ${pane.cwd}`}
          </span>
          {!pane.content && (
            <Input
              aria-label={`Command for ${pane.title}`}
              placeholder={t("connections.placeholder.commandToTypeHere")}
              value={naming.commands[pane.id] ?? ""}
              onChange={(e) =>
                onChange({ ...naming, commands: { ...naming.commands, [pane.id]: e.target.value } })
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") onSave();
                if (e.key === "Escape") onCancel();
              }}
            />
          )}
        </div>
      ))}

      <TemplateEditor
        commands={naming.commands}
        value={naming.template}
        onChange={(template) => onChange({ ...naming, template })}
        onEveryWindow={onEveryWindow}
      >
        <span className="text-xs text-pretty text-muted-foreground">
          A command saved here is typed onto that pane's prompt when the arrangement opens,
          with the cursor after it. Tervin does not send it.
        </span>
      </TemplateEditor>
    </div>
  );
}

/** "3 panes in 2 tabs" — the size of an arrangement, said the same way everywhere. */
function describeArrangement(tabs: number, panes: number): string {
  const p = `${panes} ${panes === 1 ? "pane" : "panes"}`;
  const t = `${tabs} ${tabs === 1 ? "tab" : "tabs"}`;
  return `${p} in ${t}`;
}

function Group({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="flex flex-none flex-col items-start gap-0.5 border-b px-4 py-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <span className="text-xs text-pretty text-muted-foreground">
          {hint}
        </span>
      </div>
      {children}
    </section>
  );
}

function Row({
  title,
  detail,
  trailing,
  preview,
  onHover,
  onOpen,
  onName,
  disabled,
}: {
  title: string;
  detail: string;
  trailing?: React.ReactNode;
  preview?: string;
  onHover?: () => void;
  onOpen: () => void;
  /** Offered where a connection can be given a name of the user's own. */
  onName?: () => void;
  disabled?: boolean;
}) {
  // Two controls side by side in a plain row rather than one control wrapping the
  // other, which is `DebugSurface.tsx`'s phrasing for the same fix. A `<button>` may not
  // contain interactive content: every caller fills `trailing` with buttons, and a
  // button's descendants are flattened into its accessible name — so `name`, `check`,
  // `rename`, `forget`, `history`, `Attach as tabs` and `Detach` were announced as part
  // of the row's label rather than as controls a screen reader could reach, and
  // `disabled` on the outer button made every one of them unclickable by inheritance.
  //
  // That inheritance is the part that had to be replaced rather than simply dropped.
  // `docs/INDICATION.md` §4 records "a connection is opening → the rows go dim" for this
  // whole panel, so each control now carries `disabled` itself. The chips no longer dim
  // with them, and that is the right side of the line: a chip is a fact about the host,
  // not a control, and it stays legible while something else is opening.
  //
  // `onMouseEnter` moves to the wrapper and `onFocus` stays on the open button, so the
  // guarantee that the preview is read before the row can be opened is unchanged.
  return (
    <div
      className="flex min-w-0 items-center gap-2 border-b px-4 py-1.5"
      data-testid="connection-row"
      onMouseEnter={onHover}
    >
      <button
        className="flex min-w-0 flex-1 flex-col items-stretch gap-0.5 rounded-md text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
        onFocus={onHover}
        onClick={onOpen}
        disabled={disabled}
        // The command that will run, so nothing is a surprise.
        title={preview ? `Runs: ${preview}` : undefined}
      >
        <span className={cn(CLIP, "text-sm")}>{title}</span>
        <span
          className={cn(CLIP, "font-mono text-xs text-muted-foreground")}
          data-testid="connection-preview"
        >
          {preview ?? detail}
        </span>
      </button>
      {trailing}
      {onName && (
        <Button
          size="xs" variant="ghost"
          title={t("connections.title.name")}
          disabled={disabled}
          onClick={onName}
        >
          name
        </Button>
      )}
    </div>
  );
}

/**
 * Naming a connection.
 *
 * The command is shown while the name is being typed, for the same reason every
 * other row here shows one: what is about to be saved should not be a surprise.
 *
 * The directory field appears only for the kinds that have one — which is decided
 * by asking the backend to resolve the connection with a directory and seeing
 * whether it came back, not by a list of kinds kept here. When it does not appear,
 * the reason is written where the field would have been: an absence with no
 * explanation reads as a missing feature.
 */
function NameEditor({
  naming,
  onChange,
  onSave,
  onCancel,
}: {
  naming: Naming;
  onChange: (naming: Naming) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className={EDITOR}>
      <div className="flex min-w-0 items-center gap-2">
        <Input
          aria-label={t("connections.field.connectionName")}
          placeholder={t("connections.placeholder.name")}
          value={naming.label}
          autoFocus
          onChange={(e) => onChange({ ...naming, label: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") onSave();
            if (e.key === "Escape") onCancel();
          }}
        />
        <Button variant="default" onClick={onSave}>
          Save
        </Button>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>

      {naming.honoursCwd ? (
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-xs text-muted-foreground">Starts in</span>
          <Input
            aria-label={t("connections.field.workingDirectory")}
            value={naming.cwd}
            onChange={(e) => onChange({ ...naming, cwd: e.target.value })}
          />
        </div>
      ) : (
        <span className="text-xs text-pretty text-muted-foreground">
          This session starts wherever the other end puts you, so Tervin does not set a
          directory for it.
        </span>
      )}

      <span className={cn(CLIP, "font-mono text-xs text-muted-foreground")} title={`Runs: ${naming.preview}`}>
        Runs: {naming.preview}
      </span>
    </div>
  );
}

/** One forward declaration, labelled with the config's own keyword. */
interface DeclaredForward {
  keyword: "LocalForward" | "RemoteForward" | "DynamicForward";
  spec: string;
}

/**
 * The forwards a stanza declares, in the order and words the config uses.
 *
 * The keywords are ssh_config's rather than friendlier labels, because the line
 * shown here is the line the user (or their ops team) wrote, and a paraphrase is
 * one more thing to resolve against the file when a port is not answering.
 */
function declaredForwards(host: api.SshHostInfo): DeclaredForward[] {
  return [
    ...(host.local_forwards ?? []).map((spec): DeclaredForward => ({ keyword: "LocalForward", spec })),
    ...(host.remote_forwards ?? []).map((spec): DeclaredForward => ({ keyword: "RemoteForward", spec })),
    ...(host.dynamic_forwards ?? []).map((spec): DeclaredForward => ({ keyword: "DynamicForward", spec })),
  ];
}

/**
 * The name Blocks were recorded under for this stanza, when there are any.
 *
 * A Block's host is whatever OSC 7 reported from the far side, so it is matched
 * against both names the stanza has — the alias and the `HostName` — and matched
 * exactly: a fuzzier join would file one machine's commands under another. The
 * history link is drawn only when this answers, on `KeyChip`'s principle — a
 * control appears when it has something to show, and a link that landed on a
 * host-filtered list with nothing under it would read as History being broken
 * rather than as this host being unvisited.
 */
function recordedHostFor(host: api.SshHostInfo, recorded: string[]): string | null {
  return recorded.find((name) => name === host.alias || name === host.hostname) ?? null;
}

/**
 * A stanza's declared forwards, and the connection that carries them.
 *
 * One control for the stanza rather than one per line, because that is the
 * capability ssh actually offers from config: `ssh -N <alias>` opens every
 * declared forward on one connection, and per-line switches would claim a
 * selectivity the invocation does not have.
 *
 * The state line is the process's, never the tunnel's, and it is drawn from the
 * last status answer alone: "running" is the backend's `try_wait` having said
 * nothing at that moment, and an exit is shown in ssh's own words. The
 * `ExitOnForwardFailure` in the invocation is what lets "running" mean the
 * forwards came up rather than merely that a process exists.
 *
 * `busy` is the panel's own flag and not this row's: these two buttons go dim while a
 * *connection* is opening somewhere else in the panel, exactly as every other row does,
 * and neither changes its label for it. `docs/INDICATION.md` §5 records that rather than
 * treating it as a gap — the pair is listed there in its own row so the inventory's count
 * and the grep's agree.
 */
function HostForwards({
  alias,
  forwards,
  run,
  busy,
  onStart,
  onStop,
}: {
  alias: string;
  forwards: DeclaredForward[];
  run: api.ForwardRun | undefined;
  busy: boolean;
  onStart: () => void;
  onStop: () => void;
}) {
  const state = run?.state;
  return (
    <div
      className="flex min-w-0 flex-col items-stretch gap-1 border-b px-4 pt-1 pb-2"
      data-testid={`forwards-${alias}`}
    >
      {forwards.map((forward) => (
        <span key={`${forward.keyword} ${forward.spec}`} className="text-left font-mono text-xs text-muted-foreground">
          {forward.keyword} {forward.spec}
        </span>
      ))}
      {state?.state === "exited" && (
        // ssh's own words, verbatim: "Permission denied (publickey)." is actionable
        // where a paraphrase chosen here would not be.
        <span className="text-xs text-pretty text-foreground">
          ssh {state.detail}
        </span>
      )}
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 text-left text-xs text-pretty text-muted-foreground">
          {state?.state === "running"
            ? `ssh is running (pid ${state.pid}). Stop kills that process; the forwards go with it.`
            : t("connections.forwards.idle")}
        </span>
        {state?.state === "running" ? (
          <Button
            size="xs" variant="outline"
            title={`Stops the ssh process carrying ${alias}'s forwards`}
            onClick={onStop}
            disabled={busy}
          >
            Stop
          </Button>
        ) : (
          <Button
            size="xs" variant="outline"
            title={`Runs: ssh -N -o ExitOnForwardFailure=yes ${alias}`}
            onClick={onStart}
            disabled={busy}
          >
            Start forwards
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * The machine an alias reaches, in one line: `user@hostname:port`.
 *
 * Exported for the palette, which lists the same hosts. Two lists describing one host
 * differently — the panel saying `deploy@10.0.0.4:2222` and a palette row saying
 * something else assembled from the same fields — is a difference a reader has to
 * resolve, and there is nothing here for them to resolve it against.
 */
export function sshDetail(host: api.SshHostInfo): string {
  const target = host.hostname ?? host.alias;
  const user = host.user ? `${host.user}@` : "";
  const port = host.port && host.port !== 22 ? `:${host.port}` : "";
  return `${user}${target}${port}`;
}

/**
 * What a probe found, in as many words as it actually justifies.
 *
 * A connect time is labelled as a connect time. SSH exposes no round-trip time, so the one
 * thing this must never do is render a TCP measurement as latency — a number with the wrong
 * name is worse than no number, because it will be trusted.
 */
function ReachabilityChip({
  alias,
  state,
}: {
  alias: string;
  state: api.Reachability | undefined;
}) {
  if (!state) return null;

  switch (state.state) {
    case "multiplexed":
      // The only state Tervin knows rather than infers: `ssh -O check` asked the running
      // master. So it carries no number — one would imply a measurement that never happened.
      return (
        <Badge variant="outline" className="text-success" title={`A multiplexed connection to ${alias} is already open`}>
          connected
        </Badge>
      );
    case "open":
      return (
        <Badge variant="outline"
          className="text-success tabular-nums"
          title={t("connections.title.connectTime")}
        >
          {state.connect_ms} ms to connect
        </Badge>
      );
    case "refused":
      // Meaningfully different from silence: something answered.
      return (
        <Badge variant="outline"  title={t("connections.title.refused")}>
          refused
        </Badge>
      );
    case "timeout":
      return (
        <Badge variant="outline"
          title={t("connections.title.noAnswer")}
        >
          no answer
        </Badge>
      );
    case "unresolved":
      return (
        <Badge variant="outline" className="text-destructive" title={t("connections.title.unresolved")}>
          unknown name
        </Badge>
      );
    case "skipped":
      // The honest case, and the one a naive implementation gets wrong: a host behind a
      // jump may only be routable from the jump host, so a failed direct connection would
      // report "unreachable" about a host that works.
      return (
        <Badge variant="outline"  title={state.reason}>
          not checkable
        </Badge>
      );
  }
}

/**
 * What Tervin reports from a shell.
 *
 * The note comes from the backend and is shown as written, rather than being mapped back
 * onto a sentence chosen here. That mapping is what the old boolean did: nushell reported
 * prompt boundaries, exit status and working directory, and the panel said "no Blocks"
 * about it, because a bool had nowhere for the rest of the sentence to go.
 *
 * A fully observed shell gets no chip, on the same principle as `KeyChip`: labelling every
 * working row "fine" is what hides the one that is not.
 */
function IntegrationChip({ integration }: { integration: api.ShellIntegration }) {
  switch (integration.level) {
    case "observed":
      return null;
    case "partial":
      return (
        <Badge variant="outline"  title={integration.note}>
          some Blocks
        </Badge>
      );
    // Deliberately not "some Blocks", and deliberately not silence. Tervin does
    // not know whether Blocks form in this shell — nothing has ever started it —
    // and a row that says nothing is a row that says everything is fine.
    case "unverified":
      return (
        <Badge variant="outline"  title={integration.note}>
          Blocks unverified
        </Badge>
      );
    case "no_integration":
      return (
        <Badge variant="outline"  title={integration.note}>
          no Blocks
        </Badge>
      );
  }
}

/**
 * Whether this host's key is in the agent.
 *
 * Only shown when it says something useful. A loaded key is the normal case and needs no
 * chip: a row decorated with "fine" for every host is noise that hides the one that is not.
 */
function KeyChip({ state }: { state: api.KeyStatus | undefined }) {
  if (!state) return null;

  switch (state.status) {
    case "not_loaded":
      // The whole point of the feature: this connection is about to stop and ask.
      return (
        <Badge variant="outline"
          title={`${state.path} is not in the agent, so connecting will ask for its passphrase. Add it with: ssh-add --apple-use-keychain ${state.path}`}
        >
          key not loaded
        </Badge>
      );
    case "cannot_fingerprint":
      // Deliberately not "not loaded": the key may well be in the agent, and saying it is
      // not would send someone looking for a problem that is not there.
      return (
        <Badge variant="outline"  title={`${state.path}: ${state.reason}`}>
          key not checkable
        </Badge>
      );
    // A loaded key, a host that names none, and an agent that could not be reached are all
    // states where a chip would add nothing a person can act on.
    case "loaded":
    case "no_identity_named":
    case "unknown":
      return null;
  }
}
