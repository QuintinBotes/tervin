/**
 * Settings, Agent tools, under the `stack` plugin row (spec 026 US4, T035).
 *
 * Every line here is a stack script's own, drawn as its report: `stack-graph status` for the
 * code graph, `stack-partner check` for the partners, and `stack-doctor` on its button only,
 * because it starts a login shell. A doctor line that names a command is offered as Fill a
 * pane, which types it and never runs it.
 */
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SettingsNote } from "@/design/tervin/Settings";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { paneWriteRefusal, writeToPane } from "../../components/TerminalPane";

/** The command a doctor line names, after `: run ` or as its last clause. */
export function namedCommand(text: string): string | null {
  const run = /: run (.+)$/.exec(text);
  if (run) return run[1]!.trim();
  const last = text.slice(text.lastIndexOf(": ") + 2);
  return /^(?:[A-Z_]+=\S+ )*(?:claude|node|uv|brew|git|bin\/)\S*( |$)/.test(last) ? last.trim() : null;
}

export function StackSection({ paneId: given }: { paneId?: string | null } = {}) {
  const [status, setStatus] = useState<api.StackStatus | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const [doctor, setDoctor] = useState<api.StackDoctorView | null>(null);
  const [doctoring, setDoctoring] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const active = useWorkspace((s) => s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId ?? null);
  const paneId = given === undefined ? active : given;

  useEffect(() => {
    let live = true;
    void api.stackStatus().then((s) => { if (live) setStatus(s); }, (e) => { if (live) setUnread(describeError(e)); });
    return () => { live = false; };
  }, []);

  async function runDoctor() {
    setDoctoring(true);
    setNotice(null);
    try {
      setDoctor(await api.stackDoctor());
    } catch (e) {
      setNotice(describeError(e));
    } finally {
      setDoctoring(false);
    }
  }

  function fill(command: string) {
    if (!paneId) return;
    const wrote = writeToPane(paneId, command);
    setNotice(wrote === "written" ? null : paneWriteRefusal(wrote, t("app.notice.noShellForText")));
  }

  if (unread) return <SettingsNote>{unread}</SettingsNote>;
  if (!status) return <SettingsNote>{t("settings.stack.reading")}</SettingsNote>;
  const observed = new Map(status.observed);
  return (
    <div data-testid="stack-section" className="flex min-w-0 flex-col gap-3 pb-3 text-xs [overflow-wrap:anywhere] select-text">
      {status.note && <p className="m-0 text-muted-foreground">{status.note}</p>}
      <div className="flex flex-col gap-0.5">
        <span className="font-medium text-muted-foreground">{t("settings.stack.graph")}</span>
        {status.graph.lines.map((line) => <span key={line} className="font-mono">{line}</span>)}
        {status.graph.note && <span className="text-muted-foreground">{status.graph.note}</span>}
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="font-medium text-muted-foreground">{t("settings.stack.tools")}</span>
        {status.tools.map((tool) => (
          <span key={tool.name} data-testid="stack-tool" data-state={tool.state}>
            <span className="font-mono">{tool.name}</span>
            {tool.version ? ` · ${tool.version}` : ""}
            {tool.path ? ` · ${tool.path}` : ""}
            {tool.note ? ` · ${tool.note}` : ""}
          </span>
        ))}
      </div>
      {status.install && (
        <div data-testid="stack-health" className="flex flex-col gap-1">
          <span className="font-medium text-muted-foreground">{t("settings.stack.health")}</span>
          <span>{t("settings.stack.doctorNote")}</span>
          <div>
            <Button variant="outline" size="sm" disabled={doctoring} onClick={() => void runDoctor()}>
              {t("settings.stack.doctor")}
            </Button>
          </div>
          {doctoring && <span role="status">{t("settings.stack.doctoring")}</span>}
          {doctor && <>
            <span className="text-muted-foreground">{t("settings.stack.per", { version: doctor.version ?? "?" })}</span>
            {doctor.note && <span data-testid="stack-doctor-note">{doctor.note}</span>}
            {doctor.lines.length === 0 && (
              <span data-testid="stack-doctor-exit" className="text-muted-foreground">
                {doctor.exit === null ? t("settings.stack.noExit") : t("settings.stack.exit", { code: doctor.exit })}
              </span>
            )}
            {doctor.lines.map((line, at) => {
              // A line that is ok names what was found, not what to run.
              const command = line.prefix === "ok" ? null : namedCommand(line.text);
              const last = at === doctor.lines.length - 1;
              return (
                <span key={at} className="flex flex-wrap items-center gap-2">
                  <span data-testid="stack-doctor-line" data-prefix={line.prefix}
                    className={line.prefix === "heading" ? "font-medium" : "font-normal"}>
                    {line.text}
                  </span>
                  {command && paneId && (
                    <Button variant="ghost" size="xs" onClick={() => fill(command)}>{t("settings.stack.fill")}</Button>
                  )}
                  {last && (
                    <span data-testid="stack-doctor-exit" className="text-muted-foreground">
                      {doctor.exit === null ? t("settings.stack.noExit") : t("settings.stack.exit", { code: doctor.exit })}
                    </span>
                  )}
                </span>
              );
            })}
          </>}
        </div>
      )}
      {status.install && (
        <div data-testid="stack-partners" className="flex flex-col gap-0.5">
          <span className="font-medium text-muted-foreground">{t("settings.stack.partners")}</span>
          {status.partners.map((partner) => (
            <span key={partner.line} data-testid="stack-partner-line" className="font-mono">{partner.line}</span>
          ))}
          {status.partners.filter((p) => p.prefix === "ok").map((p) => {
            const name = p.line.slice(4).split(" ")[0]!;
            const day = observed.get(name);
            return day
              ? <span key={name}>{name} {t("settings.stack.observedOn", { day })}</span>
              : <span key={name} data-testid="stack-partner-partial"><Badge variant="outline">{t("stack.partial")}</Badge> {name}: {t("settings.stack.partial")}</span>;
          })}
          {!observed.has("muse") && <span>{t("settings.stack.muse")}</span>}
          <span className="text-muted-foreground">{status.partners_from}</span>
        </div>
      )}
      {notice && <SettingsNote>{notice}</SettingsNote>}
    </div>
  );
}
