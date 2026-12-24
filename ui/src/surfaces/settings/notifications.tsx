/**
 * Settings, Notifications: the Slack column of the matrix and the delivery log (spec 015).
 *
 * The desktop column is `macos.tsx`'s rows. A Slack cell is a switch only while a webhook
 * variable is set, and otherwise a word that opens Integrations. Email has no column: not
 * built (owner, 2026-12-10). A program's text never leaves this Mac, so its row has no cell.
 */
import { createContext, useContext, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { OnOff, SettingsNote } from "../../design/tervin/Settings";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { NOTE } from "./bodyparts";
import { Group, SettingRow } from "./controls";
import { clock } from "./useSettings";

const OFF: api.SlackCells = {
  approval: false,
  runFailed: false,
  gateRefused: false,
  threadEnd: false,
  longCommand: false,
  includeCommand: false,
};

const EVENTS = [
  { id: "approval", event: "approval", label: t("notifications.approval") },
  { id: "runFailed", event: "run_failed", label: t("notifications.runFailed") },
  { id: "gateRefused", event: "gate_refused", label: t("notifications.gateRefused") },
  { id: "threadEnd", event: "thread_end", label: t("notifications.threadEnd") },
  { id: "longCommand", event: "long_command", label: t("notifications.longCommand") },
  { id: "program", event: null, label: t("notifications.program") },
] as const;

// Both channels save the entire record. Separate snapshots would undo a change in the other column.
function usePreferences(read: boolean) {
  const [notifications, setNotifications] = useState<api.NotificationSettings | null>(null);
  const [slack, setSlack] = useState<api.IntegrationRow | null | undefined>();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (read) void api.notificationSettings().then(setNotifications, (e) => setError(describeError(e)));
  }, [read]);

  // The change is applied to what the host holds now: another window may have saved since
  // this one read, and a stale copy would undo it (a Slack cell switched off, say).
  async function save(change: (prefs: api.NotificationPrefs) => api.NotificationPrefs) {
    if (!notifications) return;
    setNotifications({ ...notifications, prefs: change(notifications.prefs) });
    try {
      const now = await api.notificationSettings();
      setNotifications(await api.notificationSettingsSave(change(now.prefs)));
    } catch (e) {
      setNotifications(notifications);
      useWorkspace.getState().pushNotice(describeError(e));
    }
  }

  return { notifications, save, error, slack, setSlack };
}

export const NotificationContext = createContext<ReturnType<typeof usePreferences> | null>(null);

export function useNotificationSettings(enabled = true) {
  const shared = useContext(NotificationContext);
  const local = usePreferences(enabled && !shared);
  return shared ?? local;
}

function DeliveryLog() {
  const [log, setLog] = useState<api.Delivery[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api.notificationList().then(setLog, (e) => setError(describeError(e)));
  }, []);

  if (error) return <SettingsNote>{error}</SettingsNote>;
  if (!log) return null;
  return (
    <Group label={t("notifications.log")}>
      <div data-testid="delivery-log" className="divide-y">
        {log.length === 0 && <span className={NOTE}>{t("notifications.log.empty")}</span>}
        {log.map((entry) => (
          <div key={entry.id} data-testid="delivery-row" data-ok={entry.ok} className="flex flex-col gap-1 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">
                {EVENTS.find((row) => row.event === entry.event)?.label ?? entry.event}
              </span>
              <span className={NOTE}>
                {entry.channel} · {entry.destination_host} ·{" "}
                <time dateTime={entry.posted_at} title={entry.posted_at}>{clock(entry.posted_at)}</time>
              </span>
            </div>
            <span className={entry.ok ? NOTE : "text-xs text-destructive"}>{entry.outcome}</span>
          </div>
        ))}
      </div>
    </Group>
  );
}

export function NotificationMatrix({ onOpenIntegrations }: { onOpenIntegrations: () => void }) {
  const { notifications, save, error, slack, setSlack } = useNotificationSettings();
  const [unread, setUnread] = useState<string | null>(null);
  useEffect(() => {
    void api.integrationList("slack").then(
      (rows) => setSlack(rows.find((row) => row.kind === "slack") ?? null),
      (e) => setUnread(describeError(e)),
    );
  }, [setSlack]);

  const cells = notifications?.prefs.slack ?? OFF;
  function setCell(id: keyof api.SlackCells, on: boolean) {
    void save((prefs) => ({ ...prefs, slack: { ...(prefs.slack ?? OFF), [id]: on } }));
  }

  return (
    <>
      {(error || unread) && <SettingsNote>{error ?? unread}</SettingsNote>}
      {notifications && slack !== undefined && (
        <Group label={t("notifications.slack")}>
          <div>
            {EVENTS.map(({ id, label }) => (
              <SettingRow key={id} testId={`matrix-row-${id}`} label={label}>
                <div data-testid={`slack-cell-${id}`}>
                  {id === "program" ? (
                    <span className={NOTE}>{t("notifications.program.local")}</span>
                  ) : !slack?.variable_set ? (
                    <Button variant="link" size="sm" onClick={onOpenIntegrations}>
                      {t("notifications.noWebhook")}
                    </Button>
                  ) : (
                    <OnOff label={label} checked={cells[id]} onChange={(on) => setCell(id, on)} />
                  )}
                </div>
              </SettingRow>
            ))}
            <SettingRow
              testId="slack-include-command"
              label={t("notifications.includeCommand")}
              why={t("notifications.includeCommand.line")}
            >
              <OnOff
                label={t("notifications.includeCommand")}
                checked={cells.includeCommand}
                onChange={(on) => setCell("includeCommand", on)}
              />
            </SettingRow>
            {slack && EVENTS.some(({ id }) => id !== "program" && cells[id]) && (
              <SettingsNote testId="slack-sends">
                {t("notifications.sends", { fields: slack.sends.join(", ") })}
              </SettingsNote>
            )}
          </div>
        </Group>
      )}
      <DeliveryLog />
    </>
  );
}
