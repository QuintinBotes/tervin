/**
 * Settings, Browser: what the window that keeps sign-ins has kept (#1038), and Forget everything.
 * The sites are drawn only while that window is open, because the list is inside the sealed file
 * and the host is told it by the window alone.
 */

import { useEffect, useState } from "react";
import { SettingsNote } from "../../design/tervin/Settings";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { Group, SettingRow, SettingsButton } from "./controls";

/** The window opens, seals and closes without this page being told, so it asks while it is drawn. */
const ASK_AGAIN_MS = 5000;

function line(status: api.BrowserProfileStatus): string {
  if (!status.there) return t("keptSignIns.settings.none");
  if (status.last_used_ms === null) return t("keptSignIns.settings.broken");
  return t("keptSignIns.settings.last", { when: new Date(status.last_used_ms).toLocaleString() });
}

export function BrowserSection() {
  const [status, setStatus] = useState<api.BrowserProfileStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [forgetting, setForgetting] = useState(false);
  // An older answer does not stand where the newest could not be had.
  const read = () =>
    api.browserProfileStatus().then(setStatus, (e) => {
      setStatus(null);
      setProblem(describeError(e));
    });
  useEffect(() => {
    void read();
    const again = setInterval(() => void read(), ASK_AGAIN_MS);
    return () => clearInterval(again);
  }, []);

  const forget = async () => {
    if (forgetting) return;
    setForgetting(true);
    setProblem(null);
    try {
      await api.browserProfileForget();
    } catch (e) {
      setProblem(describeError(e));
    }
    setSure(false);
    setForgetting(false);
    await read();
  };

  return (
    <Group label={t("keptSignIns.settings")} hint={t("keptSignIns.settings.hint")}>
      {status?.unavailable && <SettingsNote>{status.unavailable}</SettingsNote>}
      {status && (!status.unavailable || status.there) && (
        <SettingRow testId="kept-sign-ins-settings" label={t("keptSignIns.settings.kept")} why={line(status)}>
          {status.there && !sure && (
            <SettingsButton variant="ghost" size="inline" onClick={() => setSure(true)}>
              {t("keptSignIns.forget")}
            </SettingsButton>
          )}
        </SettingRow>
      )}
      {sure && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("keptSignIns.forget")}>
          <span className="text-xs">{t("keptSignIns.settings.sure")}</span>
          <SettingsButton variant="ghost" size="inline" onClick={() => setSure(false)}>
            {t("keptSignIns.settings.keep")}
          </SettingsButton>
          <SettingsButton variant="danger" size="inline" onClick={() => void forget()}>
            {t("keptSignIns.settings.yes")}
          </SettingsButton>
        </div>
      )}
      {status?.open && (
        <div className="text-xs" data-testid="kept-sign-ins-sites">
          {status.sites === null
            ? t("keptSignIns.settings.notYet")
            : status.sites.length === 0
              ? t("keptSignIns.settings.noSites")
              : t("keptSignIns.settings.sites", { sites: status.sites.join(", ") })}
        </div>
      )}
      {status?.there && !status.open && <SettingsNote>{t("keptSignIns.settings.closed")}</SettingsNote>}
      {problem && <p role="alert" className="m-0 text-xs text-destructive select-text">{problem}</p>}
    </Group>
  );
}
