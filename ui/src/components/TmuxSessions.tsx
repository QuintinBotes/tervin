/**
 * Two ways to a tmux session that Connections does not already list (#967): one started on this
 * Mac, and those on a host in the ssh config.
 *
 * Both open as tabs kept in step with tmux. A host is asked which sessions it has when its button
 * is pressed and at no other time.
 */

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import * as api from "../lib/api";
import { describeError, newPaneCwd, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";

type Grid = () => { cols: number; rows: number };

interface Props {
  grid: Grid;
  /** After the session's tabs were drawn. */
  onOpened: () => void;
}

/** Attach and draw. The refusal, or null. */
async function open(
  session: string,
  grid: Grid,
  where: { host?: string; createIn?: string },
): Promise<string | null> {
  try {
    const { cols, rows } = grid();
    const attached = await api.tmuxCcAttach(session, cols, rows, where);
    useWorkspace.getState().attachTmuxAsTabs(attached, where.host);
    return null;
  } catch (e) {
    return describeError(e);
  }
}

export function NewTmuxSession({ grid, onOpened }: Props) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function start() {
    if (busy) return;
    setBusy(true);
    const refused = await open(name.trim(), grid, { createIn: newPaneCwd(useWorkspace.getState()) });
    setBusy(false);
    setProblem(refused);
    if (refused) return;
    setName("");
    onOpened();
  }

  return (
    <div className="flex min-w-0 flex-col gap-1 px-4 py-1.5 text-xs" data-testid="tmux-new">
      <div className="flex min-w-0 items-center gap-2">
        <Input
          aria-label={t("tmux.new.name")}
          placeholder={t("tmux.new.placeholder")}
          value={name}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void start();
          }}
        />
        <Button variant="outline" title={t("tmux.new.why")} disabled={busy} onClick={() => void start()}>
          {t("tmux.new")}
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-pretty text-destructive [overflow-wrap:anywhere]">
          {problem}
        </p>
      )}
    </div>
  );
}

/** The connections that follow a session on a host, each with the way to let go of it. */
export function HostTmuxAttached() {
  const connections = useWorkspace((s) => s.tmuxConnections);
  const panes = useWorkspace((s) => s.panes);
  const held = Object.entries(connections).filter(
    ([id, one]) =>
      one.host &&
      Object.values(panes).some((pane) => pane.tmuxCc?.connectionId === id && pane.tmuxCc.tmuxId),
  );
  return held.map(([id, { session, host }]) => (
    <div key={id} className="flex min-w-0 items-center gap-2 px-4 py-1.5 text-xs" data-testid="tmux-host-attached">
      <span className="min-w-0 flex-1 truncate">{t("tmux.host.live", { session, host: host! })}</span>
      <Button
        size="xs"
        variant="ghost"
        title={t("connections.title.detach")}
        onClick={() =>
          void api
            .tmuxCcDetach(id)
            .catch((e: unknown) => useWorkspace.getState().pushNotice(describeError(e)))
        }
      >
        Detach
      </Button>
    </div>
  ));
}

export function HostTmuxSessions({
  alias,
  grid,
  onOpened,
  onClose,
}: Props & { alias: string; onClose: () => void }) {
  const connections = useWorkspace((s) => s.tmuxConnections);
  const live = (session: string) =>
    Object.values(connections).some((one) => one.host === alias && one.session === session);
  const [sessions, setSessions] = useState<api.TmuxHostSession[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function ask() {
    setBusy(true);
    setProblem(null);
    // An earlier answer is not this one's, whatever it turns out to be.
    setSessions(null);
    try {
      setSessions(await api.tmuxHostSessions(alias));
    } catch (e) {
      setProblem(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function attach(session: string) {
    setBusy(true);
    const refused = await open(session, grid, { host: alias });
    setBusy(false);
    setProblem(refused);
    if (!refused) onOpened();
  }

  return (
    <section
      aria-label={t("tmux.host", { host: alias })}
      className="flex min-w-0 flex-col gap-1 border-b px-4 py-2 text-xs"
      data-testid="tmux-host-sessions"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 text-pretty">{t("tmux.host.why", { host: alias })}</span>
        <Button size="xs" variant="outline" disabled={busy} onClick={() => void ask()}>
          {busy ? t("tmux.host.asking") : t("tmux.host.ask", { host: alias })}
        </Button>
        <Button size="xs" variant="ghost" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-pretty text-destructive [overflow-wrap:anywhere]">
          {problem}
        </p>
      )}
      {sessions?.length === 0 && <p>{t("tmux.host.none", { host: alias })}</p>}
      {sessions?.map((session) => (
        <div key={session.name} className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-mono">{session.name}</span>
          <span className="text-muted-foreground">
            {t("tmux.host.windows", { n: session.windows })}
            {session.attached && ` · ${t("tmux.host.attached")}`}
            {session.ours && ` · ${t("tmux.host.ours")}`}
          </span>
          {!session.ours && !live(session.name) && (
            <Button
              size="xs"
              variant="ghost"
              title={t("connections.title.attachAsTabs")}
              disabled={busy}
              onClick={() => void attach(session.name)}
            >
              Attach as tabs
            </Button>
          )}
        </div>
      ))}
    </section>
  );
}
