/**
 * Settings, Advanced, Integrations (spec 015): one row per connector the host lists.
 *
 * Every word on a row is the host's: `Connected` only from a stored answer that succeeded,
 * a variable's state from the host's read of it, and nothing sent until Test connection is
 * pressed. The seven trackers are named on one row and none is built in this tree, which is
 * what that row says.
 */
import { useContext, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { SettingsNote } from "../../design/tervin/Settings";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { NOTE } from "./bodyparts";
import { SettingRow } from "./controls";
import { NotificationContext } from "./notifications";
import { clock } from "./useSettings";

const TONES = { mut: "text-muted-foreground", ok: "text-success", bad: "text-destructive" };

// A set variable says nothing about whether the destination accepted a request.
function pillFor(test: api.IntegrationTest | null): { label: string; tone: keyof typeof TONES } {
  if (!test) return { label: t("integrations.notTested"), tone: "mut" };
  if (test.ok) return { label: t("integrations.connected"), tone: "ok" };
  if (test.words.includes("gave no answer")) return { label: t("integrations.noAnswer"), tone: "mut" };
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

function ConnectorRow({ initial }: { initial: api.IntegrationRow }) {
  const notifications = useContext(NotificationContext);
  const [row, setRow] = useState(initial);
  const [variable, setVariable] = useState(initial.variable);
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
          ? await api.integrationSave(row.kind, variable)
          : await api.integrationTest(row.kind);
      setRow(answer);
      if (answer.kind === "slack") notifications?.setSlack(answer);
      if (action === "save") setVariable(answer.variable);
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
        <Button type="submit" variant="outline" size="sm" data-testid="integration-save" disabled={pending !== null}>
          {pending === "save" ? t("integrations.saving") : t("integrations.save")}
        </Button>
        {row.variable_set && (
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
      {rows.map((row) => <ConnectorRow key={row.kind} initial={row} />)}
      <SettingRow
        testId="integration-row-board-sync"
        label={t("integrations.board")}
        why={t("integrations.board.line")}
      />
    </div>
  );
}
