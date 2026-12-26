/**
 * Shells that stay on a host (spec 057): the sheet that opens one, and the list of those kept.
 *
 * The sheet is the consent. Nothing is sent until its Open, and the host composes it again there
 * and refuses if anything on it changed, so what was read is what is sent. The list is this
 * machine's own rows: drawing it reaches no host, and each Reconnect is one press.
 */

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import * as api from "../lib/api";
import { heardAt } from "../lib/hostpane";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";

type Grid = { cols: number; rows: number };

const PRE = "max-h-60 overflow-auto rounded-md border p-2 font-mono whitespace-pre-wrap [overflow-wrap:anywhere] select-text";

export function KeptShellSheet({
  alias,
  grid,
  onClose,
  onOpened,
  onTried,
}: {
  alias: string;
  grid: () => Grid;
  onClose: () => void;
  onOpened: () => void;
  /** After every Open, answered or refused: one that Tervin heard no answer to is in the list. */
  onTried: () => void;
}) {
  const [folder, setFolder] = useState("");
  const [sheet, setSheet] = useState<api.RemoteShellSheet | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function show() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      setSheet(await api.remoteShellPreview(alias, folder));
    } catch (e) {
      setSheet(null);
      setProblem(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function open() {
    if (!sheet || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const { cols, rows } = grid();
      const back = await api.remoteShellOpen(sheet, cols, rows);
      const s = useWorkspace.getState();
      if (back.attached) s.attachTmuxAsTabs(back.attached, sheet.alias, true);
      if (back.heard !== "live") s.pushNotice(back.report);
      onOpened();
    } catch (e) {
      // Whatever refused it, what is on screen is no longer what a second press would do.
      setSheet(null);
      setProblem(describeError(e));
      setBusy(false);
    }
    onTried();
  }

  return (
    <section
      aria-label={t("keptShell.sheet", { host: alias })}
      className="flex min-w-0 flex-col gap-2 border-b px-4 py-3 text-xs"
      data-testid="kept-shell-sheet"
    >
      <span className="text-sm font-medium">{t("keptShell.sheet", { host: alias })}</span>
      <div className="flex min-w-0 items-center gap-2">
        <Input
          aria-label={t("keptShell.folder", { host: alias })}
          placeholder="/home/you/project"
          value={folder}
          autoFocus
          disabled={busy}
          onChange={(e) => {
            setFolder(e.target.value);
            setSheet(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void show();
            if (e.key === "Escape") onClose();
          }}
        />
        <Button variant="outline" disabled={busy} onClick={() => void show()}>
          {t("keptShell.show")}
        </Button>
        <Button variant="outline" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-pretty text-destructive [overflow-wrap:anywhere]">
          {problem}
        </p>
      )}
      {sheet && (
        <>
          {sheet.crosses.map((line) => (
            <p key={line} className="text-pretty">
              {line}
            </p>
          ))}
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 [&_dd]:font-mono [&_dd]:[overflow-wrap:anywhere] [&_dt]:text-muted-foreground">
            <dt>{t("keptShell.reaches")}</dt>
            <dd>{sheet.resolved}</dd>
            <dt>{t("keptShell.key")}</dt>
            <dd>{sheet.hostKeys.join("\n")}</dd>
            <dt>{t("keptShell.options")}</dt>
            <dd>{sheet.options}</dd>
            <dt>{t("keptShell.runs")}</dt>
            <dd>{sheet.commandLine}</dd>
          </dl>
          <span className="text-muted-foreground">{t("keptShell.script")}</span>
          <pre className={PRE} data-testid="kept-shell-script">
            {sheet.script}
          </pre>
          <span className="text-muted-foreground">{t("keptShell.attach")}</span>
          <pre className={PRE}>{sheet.attachLine}</pre>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="min-w-0 flex-1 text-pretty">{t("keptShell.agree", { host: alias })}</span>
            <Button disabled={busy} onClick={() => void open()}>
              {busy ? t("keptShell.opening") : t("keptShell.press", { host: alias })}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

/** What is known of one shell, from this machine's own record of it. */
function standing(shell: api.RemoteShell): string {
  if (shell.missingAt) {
    return t("keptShell.missing", { host: shell.alias, at: heardAt(shell.missingAt) });
  }
  return shell.lastHeardAt
    ? t("keptShell.heard", { at: heardAt(shell.lastHeardAt) })
    : t("keptShell.unconfirmed");
}

/** The kept shells, or nothing where there are none. `tried` changes after each press of Open. */
export function KeptShells({ grid, onShown, tried }: { grid: () => Grid; onShown: () => void; tried: number }) {
  const connections = useWorkspace((s) => s.tmuxConnections);
  const reaching = useWorkspace((s) => s.reachingShells);
  const panes = useWorkspace((s) => s.panes);
  const pushNotice = useWorkspace((s) => s.pushNotice);
  const [shells, setShells] = useState<api.RemoteShell[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [ending, setEnding] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const read = useCallback(
    () =>
      api.remoteShells().then(
        (rows) => {
          setShells(rows);
          setProblem(null);
        },
        (e) => setProblem(describeError(e)),
      ),
    [],
  );
  // Again when a connection starts or ends, which is what writes when a shell was last heard.
  useEffect(() => {
    void read();
  }, [read, connections, reaching, tried]);

  async function act(session: string, how: () => Promise<string | null>) {
    setBusy(session);
    setEnding(null);
    try {
      const said = await how();
      const s = useWorkspace.getState();
      for (const pane of Object.values(s.panes)) {
        if (pane.tmuxCc?.kept === session) s.removePane(pane.id);
      }
      if (said) pushNotice(said);
    } catch (e) {
      pushNotice(describeError(e));
    } finally {
      setBusy(null);
      void read();
    }
  }

  if (shells.length === 0 && !problem) return null;
  return (
    <section data-testid="kept-shells">
      <div className="flex flex-none flex-col items-start gap-0.5 border-b px-4 py-2">
        <span className="text-xs font-medium text-muted-foreground">{t("keptShell.label")}</span>
        <span className="text-xs text-pretty text-muted-foreground">{t("keptShell.hint")}</span>
      </div>
      {problem && <div className="px-4 py-1 text-xs text-foreground">{problem}</div>}
      {shells.map((shell) => {
        const live = Object.values(panes).some(
          (pane) => pane.tmuxCc?.kept === shell.session && !pane.supervisorLost,
        );
        const held = busy === shell.session || reaching.includes(shell.session);
        return (
          <div
            key={shell.session}
            className="flex min-w-0 flex-wrap items-center gap-2 border-b px-4 py-1.5"
            data-testid="kept-shell"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-sm">
                {shell.alias}: {shell.folder}
              </span>
              <span className="text-xs text-pretty text-muted-foreground">
                {live ? t("keptShell.connected") : standing(shell)}
              </span>
              <span className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere] select-text">
                {shell.session} {shell.hostKey}
              </span>
            </div>
            {!live && (
              <Button
                size="xs"
                variant="outline"
                disabled={held}
                onClick={() => {
                  const { cols, rows } = grid();
                  void useWorkspace
                    .getState()
                    .reconnectShell(shell.alias, shell.session, { cols, rows })
                    .then(onShown);
                }}
              >
                {t(reaching.includes(shell.session) ? "host.reconnecting" : "host.reconnect")}
              </Button>
            )}
            {ending === shell.session ? (
              <>
                <Button
                  size="xs"
                  variant="destructive"
                  onClick={() => void act(shell.session, () => api.remoteShellEnd(shell.session))}
                >
                  {t("keptShell.end.sure")}
                </Button>
                <Button size="xs" variant="outline" onClick={() => setEnding(null)}>
                  {t("keptShell.keep")}
                </Button>
              </>
            ) : (
              <Button
                size="xs"
                variant="ghost"
                disabled={held}
                onClick={() => setEnding(shell.session)}
              >
                {t("keptShell.end", { host: shell.alias })}
              </Button>
            )}
            {!live && (
              <Button
                size="xs"
                variant="ghost"
                title={t("keptShell.forget.why")}
                disabled={held}
                onClick={() =>
                  void act(shell.session, () => api.remoteShellForget(shell.session).then(() => null))
                }
              >
                {t("keptShell.forget")}
              </Button>
            )}
          </div>
        );
      })}
    </section>
  );
}
