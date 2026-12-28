/**
 * Sidecars (spec 041): the programs this project's `.tervin/sidecars.toml` asks Tervin to keep
 * running, under Settings, Advanced.
 *
 * Every row is `sidecar_list`, read when the group opens and after each press. Start is offered
 * only when nothing stands in its way, and sends back exactly what the row showed (project,
 * digest, file hashes), so a press starts the bytes it was about or nothing. Every condition that
 * does not hold is named on the row rather than drawn as a greyed control. The log is the
 * sidecar's own words, drawn as text.
 */

import { useCallback, useEffect, useState } from "react";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { SidecarContributions } from "../../components/ContributionsPanel";
import { SettingsButton } from "./controls";

export function SidecarsSection() {
  const [listed, setListed] = useState<api.SidecarList | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [logs, setLogs] = useState<Record<string, string | null>>({});

  const read = useCallback(() => {
    api.sidecarList().then(
      (l) => {
        setListed(l);
        setFailed(null);
      },
      (e: unknown) => setFailed(describeError(e)),
    );
  }, []);
  useEffect(() => {
    read();
    // A sidecar's life moves on its own (it exits, fails, waits on the sheet); read it again.
    const again = setInterval(read, 2000);
    return () => clearInterval(again);
  }, [read]);

  if (failed) return <p className="text-sm">{t("sidecars.unread", { why: failed })}</p>;
  if (!listed) return null;

  const start = (row: api.SidecarRow) =>
    api.sidecarStart(listed, row).then(
      (started) => {
        setSaid(started.state === "held" ? t("sidecars.held", { name: row.name }) : null);
        read();
      },
      (e: unknown) => {
        setSaid(describeError(e));
        read();
      },
    );
  const stop = (row: api.SidecarRow) => api.sidecarStop(row.name).then(read, read);
  const log = (row: api.SidecarRow) =>
    api.sidecarLog(row.name).then(
      (text) => setLogs((l) => ({ ...l, [row.name]: text })),
      (e: unknown) => setLogs((l) => ({ ...l, [row.name]: describeError(e) })),
    );

  return (
    <div className="flex flex-col gap-3 text-sm" data-testid="sidecars-section">
      <p>{listed.capability}</p>
      <p>{listed.not_covered}</p>
      {listed.problem && <p data-testid="sidecars-problem">{listed.problem}</p>}
      {!listed.problem && listed.rows.length === 0 && <p>{t("sidecars.none", { project: listed.shown })}</p>}
      {said && <p role="status">{said}</p>}
      {listed.rows.map((row) => (
        <div key={row.name} className="flex flex-col gap-1 border-t pt-2" data-testid={`sidecar-${row.name}`}>
          <div className="flex items-center gap-2">
            <span className="font-medium">{row.name}</span>
            <span>{row.note}</span>
          </div>
          <code className="break-all">{row.command}</code>
          {row.cwd && <span>{t("sidecars.cwd", { cwd: row.cwd })}</span>}
          {row.files.map((f) => (
            <span key={f.path}>{t("sidecars.file", { path: f.path, sha: f.sha256.slice(0, 16) })}</span>
          ))}
          {row.unmet.map((u) => (
            <span key={u}>{u}</span>
          ))}
          <div className="flex gap-2">
            {row.running ? (
              <SettingsButton variant="ghost" size="inline" label={t("sidecars.stop2", { name: row.name })} onClick={() => void stop(row)}>
                {t("sidecars.stop")}
              </SettingsButton>
            ) : (
              row.unmet.length === 0 && (
                <SettingsButton variant="primary" size="inline" label={t("sidecars.start2", { name: row.name })} onClick={() => void start(row)}>
                  {t("sidecars.start")}
                </SettingsButton>
              )
            )}
            <SettingsButton variant="ghost" size="inline" label={t("sidecars.logOf", { name: row.name })} onClick={() => void log(row)}>
              {t("sidecars.log")}
            </SettingsButton>
          </div>
          {row.name in logs && (
            <div>
              <span>{t("sidecars.log.whose", { name: row.name })}</span>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap" data-testid={`sidecar-log-${row.name}`}>
                {logs[row.name] ?? t("sidecars.log.none")}
              </pre>
            </div>
          )}
        </div>
      ))}
      <SidecarContributions />
    </div>
  );
}
