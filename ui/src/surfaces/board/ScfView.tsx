/**
 * Board, SCF (spec 042): what Swarm Code Factory's own command line answered, drawn as SCF's.
 *
 * Every row here is SCF's, under the line saying where and when it was read; none is a Task,
 * and none sits in a column. An approval opens under its row, where a person can answer it. A
 * field Tervin has no column for is kept behind a "raw" disclosure rather than dropped. A run is
 * opened by its id because `forge-cli` has no command that lists runs.
 */
import { useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { ScfApproval, ScfDeciding } from "./ScfApproval";
import { ScfRunner } from "./ScfRunner";

/** The columns each read draws; anything else in a row is raw. */
const COLUMNS: Record<api.ScfCommand, string[]> = {
  board: ["key", "status", "title"],
  approvals: ["id", "gate_type", "status"],
  specs: ["id", "title", "status"],
  runs: ["id", "status"],
};

function text(value: unknown): string {
  if (value === null || value === undefined) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

function ScfRow({ command, row }: { command: api.ScfCommand; row: Record<string, unknown> }) {
  const [open, setOpen] = useState(false);
  const approval = command === "approvals" && typeof row.id === "string" ? row.id : null;
  const columns = COLUMNS[command];
  const extra = Object.keys(row).some((key) => !columns.includes(key));
  return (
    <li className="flex min-w-0 flex-col gap-1 border-t py-2" data-testid="scf-row">
      <div className="flex flex-wrap items-center gap-3">
        {columns.map((column) => (
          <span key={column} className="font-mono text-sm" data-column={column}>
            {text(row[column])}
          </span>
        ))}
        <Badge variant="outline">{t("glyph.observed")}</Badge>
        {approval && (
          <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t("scf.approval.close") : t("scf.approval.open")}
          </Button>
        )}
      </div>
      {approval && open && <ScfApproval id={approval} />}
      {extra && (
        <details data-testid="scf-raw">
          <summary className="cursor-pointer text-xs text-muted-foreground">{t("scf.raw")}</summary>
          <pre className="overflow-x-auto text-xs select-text">{JSON.stringify(row, null, 2)}</pre>
        </details>
      )}
    </li>
  );
}

export function ScfView() {
  const [command, setCommand] = useState<api.ScfCommand>("board");
  const [argument, setArgument] = useState("");
  const [read, setRead] = useState<api.ScfRead | null>(null);
  /** The run id the shown read was for: Follow takes this, never the field as edited since. */
  const [readRun, setReadRun] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The tab now, for a read that lands after it changed. */
  const shown = useRef(command);
  const [following, setFollowing] = useState<string | null>(null);
  /** Counts the times a deciding token was held or forgotten, which closes what was read before. */
  const [token, setToken] = useState(0);
  const needs = command === "runs" ? t("scf.runId") : command === "specs" ? t("scf.project") : null;

  async function ask() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setRead(null);
    const asked = needs ? argument.trim() || null : null;
    try {
      const answer = await api.scfRead(command, asked);
      if (shown.current !== command) return;
      setRead(answer);
      setReadRun(command === "runs" ? asked : null);
    } catch (e) {
      setProblem(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function follow(runId: string) {
    setProblem(null);
    try {
      await api.scfFollow(runId);
      setFollowing(runId);
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  async function unfollow(runId: string) {
    await api.scfUnfollow(runId).catch(() => false);
    setFollowing(null);
  }

  return (
    <section className="flex min-w-0 flex-col gap-3 p-4" data-testid="scf-view">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void ask();
        }}
      >
        <Tabs value={command} onValueChange={(next) => { shown.current = next as api.ScfCommand; setCommand(shown.current); setRead(null); }}>
          <TabsList aria-label={t("scf.read.label")}>
            {(["board", "approvals", "specs", "runs"] as const).map((c) => (
              <TabsTrigger key={c} value={c}>{t(`scf.read.${c}`)}</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {needs && (
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {needs}
            <Input
              className="font-mono"
              data-testid="scf-argument"
              spellCheck={false}
              autoComplete="off"
              value={argument}
              onChange={(event) => setArgument(event.target.value)}
            />
          </label>
        )}
        <Button type="submit" size="sm" variant="outline" data-testid="scf-read" disabled={busy}>
          {busy ? t("scf.reading", { cli: "scf-cli" }) : t(`scf.read.${command}`)}
        </Button>
      </form>
      {command === "runs" && <p className="text-xs text-muted-foreground">{t("scf.noRunList")}</p>}
      {command === "approvals" && <ScfDeciding onChange={() => setToken((n) => n + 1)} />}
      {problem && <p role="alert" className="text-sm text-destructive select-text">{problem}</p>}
      {read && (
        <>
          <p className="text-xs text-muted-foreground" data-testid="scf-provenance">
            {t("scf.provenance", { server: read.observed_by, at: read.recorded_at, cli: read.cli })}
          </p>
          {read.rows.length === 0 ? (
            <p className="text-sm">{t("scf.none")}</p>
          ) : (
            <ul className="flex min-w-0 flex-col">
              {read.rows.map((row, i) => <ScfRow key={`${token}:${i}`} command={command} row={row} />)}
            </ul>
          )}
          {command === "runs" && readRun && (
            following === readRun ? (
              <div className="flex items-center gap-2 text-sm">
                {t("scf.following", { id: following })}
                <Button size="sm" variant="ghost" onClick={() => void unfollow(following)}>{t("scf.unfollow")}</Button>
              </div>
            ) : (
              <Button size="sm" variant="outline" data-testid="scf-follow" onClick={() => void follow(readRun)}>
                {t("scf.follow")}
              </Button>
            )
          )}
        </>
      )}
      {command === "runs" && <ScfRunner />}
    </section>
  );
}
