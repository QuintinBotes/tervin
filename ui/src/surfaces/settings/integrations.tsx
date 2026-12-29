/**
 * Settings, Advanced, Integrations (spec 015): one row per connector the host lists.
 *
 * Every word on a row is the host's: `Connected` only from a stored answer that succeeded,
 * a variable's state from the host's read of it, and nothing sent until Test connection is
 * pressed. The seven trackers sit under one Board sync row that always names all seven and
 * says which answered.
 */
import { useContext, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { SettingsNote } from "../../design/tervin/Settings";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { STRINGS, t } from "../../lib/strings";
import { NOTE } from "./bodyparts";
import { SettingRow } from "./controls";
import { NotificationContext } from "./notifications";
import { clock } from "./useSettings";

const TONES = { mut: "text-muted-foreground", ok: "text-success", bad: "text-destructive" };

// A set variable says nothing about whether the destination accepted a request.
function pillFor(test: api.IntegrationTest | null): { label: string; tone: keyof typeof TONES } {
  if (!test) return { label: t("integrations.notTested"), tone: "mut" };
  if (test.ok) return { label: t("integrations.connected"), tone: "ok" };
  // The host's words are English whatever the window is in.
  if (test.words.includes(STRINGS["integrations.gaveNoAnswer"])) return { label: t("integrations.noAnswer"), tone: "mut" };
  return { label: t("integrations.failed"), tone: "bad" };
}

function subFor(row: api.IntegrationRow): string {
  const test = row.last_test;
  const result = test ? `${test.words} · ${clock(test.at)}` : null;
  if (row.variable_set) {
    return result ?? t("integrations.untested", { variable: row.variable_words });
  }
  // The variable may have disappeared since the last test.
  const unset = row.kind === "slack" ? t("integrations.unsetSlack", { variable: row.variable_words }) : row.variable_words;
  return result ? `${unset} · ${result}` : unset;
}

function ConnectorRow({
  initial,
  onChange,
}: {
  initial: api.IntegrationRow;
  onChange?: (row: api.IntegrationRow) => void;
}) {
  const notifications = useContext(NotificationContext);
  const [row, setRow] = useState(initial);
  const [variable, setVariable] = useState(initial.variable);
  const [host, setHost] = useState(initial.host);
  const [pending, setPending] = useState<"save" | "test" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pill = pillFor(row.last_test);

  async function run(action: "save" | "test") {
    if (pending) return;
    setPending(action);
    setError(null);
    try {
      const answer =
        action === "save"
          ? await api.integrationSave(row.kind, variable, host)
          : await api.integrationTest(row.kind);
      setRow(answer);
      onChange?.(answer);
      if (answer.kind === "slack") notifications?.setSlack(answer);
      if (action === "save") {
        setVariable(answer.variable);
        setHost(answer.host);
      }
    } catch (e) {
      setError(describeError(e));
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1 border-t py-3" data-testid={`integration-row-${row.kind}`}>
      <div className="flex items-center justify-between gap-4">
        <span className="font-medium">{row.display}</span>
        <Badge
          variant="outline"
          className={cn("font-mono", TONES[pill.tone])}
          data-testid="integration-pill"
          data-tone={pill.tone}
        >
          {pill.label}
        </Badge>
      </div>
      <span className={cn(NOTE, "select-text")} title={row.last_test?.at}>{subFor(row)}</span>
      {row.proxy !== null && <span className={NOTE}>{row.proxy}</span>}
      <span className={NOTE} data-testid="integration-sends">
        {t("integrations.sends", { fields: row.sends.join(", ") })}
      </span>
      <form
        className="mt-1 flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void run("save");
        }}
      >
        <label className="flex min-w-0 flex-[1_1_16rem] flex-col gap-1">
          <span className={NOTE}>{t("integrations.variable", { name: row.display })}</span>
          <Input
            className="font-mono"
            data-testid="integration-variable"
            spellCheck={false}
            autoComplete="off"
            value={variable}
            readOnly={pending !== null}
            onChange={(event) => setVariable(event.target.value)}
          />
        </label>
        {host !== null && (
          <label className="flex min-w-0 flex-[1_1_12rem] flex-col gap-1">
            <span className={NOTE}>{t("integrations.host", { name: row.display })}</span>
            <Input
              className="font-mono"
              data-testid="integration-host"
              spellCheck={false}
              autoComplete="off"
              placeholder={row.host_example ?? undefined}
              value={host}
              readOnly={pending !== null}
              onChange={(event) => setHost(event.target.value)}
            />
          </label>
        )}
        <Button type="submit" variant="outline" size="sm" data-testid="integration-save" disabled={pending !== null}>
          {pending === "save" ? t("integrations.saving") : t("integrations.save")}
        </Button>
        {/* Test reads the saved variable and host, so an edited one is saved first. */}
        {variable !== row.variable && (
          <span className={NOTE}>{t("integrations.saveFirst", { variable })}</span>
        )}
        {host !== row.host && variable === row.variable && (
          <span className={NOTE}>{t("integrations.hostFirst", { name: row.display })}</span>
        )}
        {row.variable_set && row.host !== "" && host === row.host && variable === row.variable && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="integration-test"
            disabled={pending !== null}
            onClick={() => void run("test")}
          >
            {pending === "test" ? t("integrations.testing") : t("integrations.test", { hosts: row.hosts.join(", ") })}
          </Button>
        )}
      </form>
      {error && <span role="alert" className="text-xs text-destructive select-text">{error}</span>}
    </div>
  );
}

/** The seven trackers (#842): which answered and when, the rest named as not connected. */
function BoardSync({ initial }: { initial: api.IntegrationRow[] }) {
  const [rows, setRows] = useState(initial);
  const names = (of: api.IntegrationRow[]) => of.map((row) => row.display).join(", ");
  const answered = rows.filter((row) => row.connected && row.last_test);
  const rest = rows.filter((row) => !answered.includes(row));
  const line =
    answered.length === 0
      ? t("integrations.board.none", { trackers: names(rows) })
      : [
          ...answered.map((row) =>
            t("integrations.board.answered", { name: row.display, time: clock(row.last_test!.at) }),
          ),
          ...(rest.length > 0 ? [t("integrations.board.rest", { trackers: names(rest) })] : []),
        ].join(". ") + ".";
  return (
    <>
      <SettingRow
        testId="integration-row-board-sync"
        label={t("integrations.board")}
        why={`${line} ${t("integrations.board.scope")}`}
      />
      <div className="flex min-w-0 flex-col pl-4">
        {rows.map((row) => (
          <ConnectorRow
            key={row.kind}
            initial={row}
            onChange={(next) => setRows((now) => now.map((r) => (r.kind === next.kind ? next : r)))}
          />
        ))}
      </div>
    </>
  );
}

/**
 * Every MCP server named in a config file Tervin read, counted once by name, each with the
 * files that name it (FR-010). Never "local": a command is not read, so where a server runs
 * is unknown. A session's own report is added only while that session is running.
 */
function McpRow() {
  const [files, setFiles] = useState<api.McpConfigFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const threads = useWorkspace((s) => s.threads);
  useEffect(() => {
    void api.projectInstructions().then(
      (found) => setFiles(found.discovered.mcp),
      (e) => setError(describeError(e)),
    );
  }, []);

  const named = new Map<string, string[]>();
  for (const file of files ?? []) {
    for (const server of file.servers) named.set(server, [...(named.get(server) ?? []), file.path]);
  }
  const observed = Object.values(threads).flatMap((thread) =>
    thread.info?.running === true
      ? thread.info.metadata.mcp_servers.map((server) => t("integrations.mcp.session", {
          name: server.name,
          status: server.status,
          thread: thread.title,
        }))
      : [],
  );
  const line =
    error ??
    (files === null
      ? t("integrations.reading")
      : named.size === 0
        ? t("integrations.mcp.none")
        : [...named].map(([name, paths]) => `${name} (${paths.join(", ")})`).join("; "));
  return (
    <SettingRow
      testId="integration-row-mcp"
      label={t("integrations.mcp")}
      why={[line, ...observed].join(". ")}
    >
      {files !== null && named.size > 0 && (
        <span className={NOTE}>{t("integrations.mcp.count", { n: named.size })}</span>
      )}
    </SettingRow>
  );
}

/**
 * Spec 042: the SCF server and the variable its token is in. The host keeps the two strings and
 * refuses a token pasted into the name; the value is read only when a read or a follow runs.
 */
function ScfRow() {
  const mcpPath = useWorkspace((s) => s.agents?.mcp_path ?? "mcp.json");
  const [url, setUrl] = useState("");
  const [tokenEnv, setTokenEnv] = useState("SCF_TOKEN");
  const [saved, setSaved] = useState<api.ScfSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    api.scfSettingsGet().then((row) => {
      setSaved(row);
      setUrl(row?.url ?? "");
      setTokenEnv(row?.token_env ?? "SCF_TOKEN");
    }, (e) => setError(describeError(e)));
  }, []);

  async function save() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const row = await api.scfSettingsSave(url, tokenEnv);
      setSaved(row);
      setUrl(row.url ?? "");
      setTokenEnv(row.token_env ?? tokenEnv);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1 border-t py-3" data-testid="integration-row-scf">
      <span className="font-medium">{t("integrations.scf")}</span>
      <span className={NOTE}>{t("integrations.scf.sends")}</span>
      <form
        className="mt-1 flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label className="flex min-w-0 flex-[1_1_16rem] flex-col gap-1">
          <span className={NOTE}>{t("integrations.scf.url")}</span>
          <Input
            className="font-mono"
            data-testid="scf-url"
            type="url"
            spellCheck={false}
            autoComplete="off"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
        </label>
        <label className="flex min-w-0 flex-[1_1_12rem] flex-col gap-1">
          <span className={NOTE}>{t("integrations.scf.tokenEnv")}</span>
          <Input
            className="font-mono"
            data-testid="scf-token-env"
            spellCheck={false}
            autoComplete="off"
            value={tokenEnv}
            onChange={(event) => setTokenEnv(event.target.value)}
          />
        </label>
        <Button type="submit" variant="outline" size="sm" data-testid="scf-save" disabled={saving}>
          {saving ? t("integrations.saving") : t("integrations.save")}
        </Button>
      </form>
      <span className={NOTE}>{t("integrations.scf.tokenLine")}</span>
      <span className={NOTE}>{t("integrations.scf.mcp", { file: mcpPath })}</span>
      {saved?.url && <span className={cn(NOTE, "select-text")}>{saved.url}</span>}
      {error && <span role="alert" className="text-xs text-destructive select-text">{error}</span>}
    </div>
  );
}

export function IntegrationsPanel() {
  const [rows, setRows] = useState<api.IntegrationRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api.integrationList().then(setRows, (e) => setError(describeError(e)));
  }, []);

  if (error) return <SettingsNote>{error}</SettingsNote>;
  if (!rows) return <SettingsNote>{t("integrations.reading")}</SettingsNote>;
  return (
    <div className="flex min-w-0 flex-col">
      {rows.filter((row) => !row.tracker).map((row) => <ConnectorRow key={row.kind} initial={row} />)}
      <BoardSync initial={rows.filter((row) => row.tracker)} />
      <ScfRow />
      <McpRow />
    </div>
  );
}
