/**
 * Which version of the Agent Client Protocol each ACP profile is asked for (spec 033 US3).
 *
 * Version 2 changes what an approval is worth, so asking for it takes a sheet that says so. Going
 * back to version 1 gives nothing away and takes one press.
 */

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { CLIP, ITEM, LIST, NOTE } from "./bodyparts";
import { Group } from "./controls";

const day = (stamp: string) => new Date(stamp).toLocaleDateString();

/** What was seen at the version asked for now, and only that. */
function seen(row: api.AcpProfile): string {
  if (!row.last_session_at) return t("settings.acpVersion.none", { version: row.version });
  return t(row.first_answer_at ? "settings.acpVersion.answered" : "settings.acpVersion.opened", {
    version: row.version,
    date: day(row.last_session_at),
    answered: row.first_answer_at ? day(row.first_answer_at) : "",
  });
}

function ask(profile: api.AgentProfile, version: 1 | 2) {
  const { refreshAgents, pushNotice } = useWorkspace.getState();
  void api
    .agentAcpVersion(profile, version)
    .catch((e) => pushNotice(describeError(e)))
    .then(() => refreshAgents());
}

export function AcpVersionGroup() {
  const agents = useWorkspace((s) => s.agents);
  const [confirming, setConfirming] = useState<api.AgentProfile | null>(null);
  const rows = agents?.acp ?? [];
  if (!agents || rows.length === 0) return null;

  return (
    <Group label={t("settings.label.acpVersion")} hint={t("settings.acpVersion.hint")}>
      <div className={LIST} data-testid="acp-versions">
        {rows.map((row) => {
          const profile = agents.profiles.find((p) => p.id === row.profile_id);
          if (!profile) return null;
          const other = row.version === 1 ? 2 : 1;
          return (
            <div key={row.profile_id} className={ITEM} data-testid="acp-version-row">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className={CLIP} title={profile.name}>{profile.name}</span>
                <span className={NOTE}>{seen(row)}</span>
              </span>
              <Badge variant="outline">
                {row.last_session_at ? t("agents.observed2") : t("settings.acpVersion.unverified")}
              </Badge>
              <Button
                size="sm"
                variant="outline"
                aria-label={t("settings.acpVersion.requestFor", { version: other, name: profile.name })}
                onClick={() => (other === 2 ? setConfirming(profile) : ask(profile, 1))}
              >
                {t("settings.acpVersion.request", { version: other })}
              </Button>
            </div>
          );
        })}
      </div>
      {confirming && (
        <Dialog open onOpenChange={(open) => { if (!open) setConfirming(null); }}>
          <DialogContent
            aria-modal="true"
            showCloseButton={false}
            data-testid="acp-version-sheet"
            className="max-h-[85vh] w-[620px] max-w-[92vw] overflow-y-auto sm:max-w-[92vw]"
          >
            <DialogHeader>
              <DialogTitle>
                {t("settings.acpVersion.requestFor", { version: 2, name: confirming.name })}
              </DialogTitle>
              <DialogDescription>{t("settings.acpVersion.covers")}</DialogDescription>
            </DialogHeader>
            <div className="flex min-w-0 flex-col gap-2 text-sm select-text">
              <p className="m-0">{t("settings.acpVersion.differs")}</p>
              <p className="m-0">{t("settings.acpVersion.once")}</p>
              <p className="m-0">{t("settings.acpVersion.unasked")}</p>
              <p className="m-0">{t("settings.acpVersion.otherwise")}</p>
              <p className="m-0 text-muted-foreground">{t("settings.acpVersion.limits")}</p>
              <p className="m-0 text-muted-foreground">{t("settings.acpVersion.program")}</p>
              <code className="font-mono text-xs [overflow-wrap:anywhere]">
                {rows.find((row) => row.profile_id === confirming.id)?.program}
              </code>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setConfirming(null)}>
                {t("settings.acpVersion.keep")}
              </Button>
              <Button onClick={() => { ask(confirming, 2); setConfirming(null); }}>
                {t("settings.acpVersion.request", { version: 2 })}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Group>
  );
}
