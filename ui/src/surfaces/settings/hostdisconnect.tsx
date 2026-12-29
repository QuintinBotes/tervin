/**
 * Settings, Advanced, Hosts: what a Task's run on each host does while no one is attached
 * (spec 045, owner 2026-11-14 and 2026-11-15). One choice per ssh alias, "Wait" unless saved.
 * The standing deny-only policy is drawn as an absence with its reason, never as a control:
 * it would be a second rule evaluator on a machine Tervin does not control.
 *
 * The clauses say what `remote::disconnect_note` says, shortened to a settings row.
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { ChoiceRow, SettingRow } from "./controls";
import { t } from "../../lib/strings";

const CHOICES: { id: "wait" | "pause"; label: string }[] = [
  { id: "wait", get label() { return t("hostdisconnect.wait"); } },
  { id: "pause", get label() { return t("hostdisconnect.pauseTheRun"); } },
];

export function HostDisconnectSection() {
  const sshHosts = useWorkspace((s) => s.connections?.ssh_hosts);
  const aliases = (sshHosts ?? []).filter((h) => !h.is_pattern).map((h) => h.alias);
  const [saved, setSaved] = useState<Record<string, api.RemoteDisconnect>>({});
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!useWorkspace.getState().connections) void useWorkspace.getState().refreshConnections();
    api.remoteDisconnectSettings().then(setSaved, (e) => setProblem(describeError(e)));
  }, []);

  function choose(alias: string, setting: "wait" | "pause") {
    setProblem(null);
    api.remoteDisconnectSettingSave(alias, setting).then(
      () => setSaved((prev) => ({ ...prev, [alias]: setting })),
      (e) => setProblem(describeError(e)),
    );
  }

  return (
    <div data-testid="host-disconnect" className="flex flex-col gap-2">
      {aliases.map((alias) => {
        const value = saved[alias] === "pause" ? "pause" : "wait";
        return (
          <div key={alias} data-testid={`host-disconnect-${alias}`}>
            <SettingRow label={t("hostdisconnect.whileNoOneIsAttached", { alias })} why={
                value === "pause"
                  ? t("hostdisconnect.stopsTheAgentWithSigstop")
                  : t("hostdisconnect.tervinSetsNothingThereWhere")
              }>
              <ChoiceRow
                label={t("hostdisconnect.whileNoOneIsAttached", { alias })}
                value={value}
                options={CHOICES}
                onChange={(next) => choose(alias, next)}
              />
            </SettingRow>
          </div>
        );
      })}
      <p data-testid="host-disconnect-deny-only" className="text-xs text-muted-foreground">{t("hostdisconnect.aStandingDenyOnlyPolicy")}</p>
      {problem && (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}
