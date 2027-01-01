/**
 * Which agent profiles go on when Tervin closes (#911): one switch each, off, with what it means
 * and what it risks beside it rather than behind a link.
 */

import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { NOTE } from "./bodyparts";
import { Group, SwitchRow } from "./controls";
import { t } from "../../lib/strings";

/** Save what the section drew, changed. One refused is shown, with the profiles as they are now. */
export function saveProfiles(was: api.AgentsOverview, profiles: api.AgentProfile[], defaultProfile: string | null) {
  const { refreshAgents, pushNotice } = useWorkspace.getState();
  void api
    .agentsSaveProfiles(was, profiles, defaultProfile)
    .catch((e) => pushNotice(describeError(e)))
    .then(() => refreshAgents());
}

export function KeepRunningGroup() {
  const agents = useWorkspace((s) => s.agents);
  const discovery = useWorkspace((s) => s.agentsDiscovery);
  if (!agents || !discovery) return null;

  // By what the runtime declares and never by its name. One already on is always drawn, so that
  // it can be turned off.
  const usable = new Set(
    discovery.discovered
      .filter((d) => d.capabilities.hold?.level === "supported" || d.capabilities.hold?.level === "partial")
      .map((d) => d.runtime_id),
  );
  const profiles = agents.profiles.filter((p) => p.keep_on_quit || usable.has(p.runtime_id));

  const keep = (profile: api.AgentProfile, on: boolean) =>
    saveProfiles(
      agents,
      agents.profiles.map((p) => (p === profile ? { ...p, keep_on_quit: on } : p)),
      agents.default_profile,
    );

  return (
    <Group label={t("settings.label.keepRunning")} hint={t("settings.keepRunning.hint")}>
      <div className="flex min-w-0 flex-col gap-3" data-testid="keep-running">
        <p className="m-0 text-sm">{t("settings.keepRunning.asks")}</p>
        <p className="m-0 text-sm">{t("settings.keepRunning.claude")}</p>
        <p className="m-0 text-sm">{t("settings.keepRunning.risk")}</p>
        {profiles.map((p, at) => {
          const label = t("settings.keepRunning.switch", { name: p.name });
          const on = p.keep_on_quit === true;
          return p.secret_addresses?.length && !on ? (
            <SwitchRow key={`${p.id}-${at}`} on={false} onChange={() => {}} label={label} disabled disabledReason={t("settings.keepRunning.secret")} />
          ) : (
            <SwitchRow key={`${p.id}-${at}`} on={on} onChange={(next) => keep(p, next)} label={label} />
          );
        })}
        {profiles.length === 0 && <p className={`m-0 ${NOTE}`}>{t("settings.keepRunning.none")}</p>}
        <p className={`m-0 ${NOTE}`}>{t("settings.keepRunning.limits")}</p>
      </div>
    </Group>
  );
}
