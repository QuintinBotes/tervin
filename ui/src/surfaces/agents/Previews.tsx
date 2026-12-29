/**
 * The previews the person opened from the palette, and who is driving each (spec 044 T008,
 * the window's side of T019). A row offers Stop while a Thread drives it and the grant sheet
 * while none does; the sheet is the only way a session starts, and it is drawn here in the
 * main window, never near the page (security design D7).
 */

import { useState } from "react";
import { Button } from "../../components/ui/button";
import { GroupHeading } from "../../design/tervin/Agents";
import { PreviewGrantSheet } from "../../design/tervin/PreviewGrantSheet";
import { openPageInSplit } from "../../lib/filepane";
import { useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { runtimeName } from "./useAgents";
import { useDrive } from "./useDrive";

export function Previews() {
  const { rows, grant, stop, error, clearError } = useDrive();
  const threads = useWorkspace((s) => s.threads);
  const [asking, setAsking] = useState<number | null>(null);
  const preview = rows.find((row) => row.id === asking && !row.driving);
  if (rows.length === 0) {
    return error ? <p role="alert" className="m-0 text-sm text-destructive">{error}</p> : null;
  }

  function showSheet(id: number | null) {
    clearError();
    setAsking(id);
  }

  return (
    <>
      <GroupHeading label={t("previews.previews")} count={rows.length} />
      <section aria-label={t("previews.previews")} className="flex flex-col rounded-xl border bg-card text-card-foreground">
        {rows.map(({ id, opened, driving, last }) => (
          <div
            key={id}
            role="group"
            aria-label={opened}
            className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-3.5 py-3 first:border-t-0"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 [overflow-wrap:anywhere]">
              <span className="font-mono text-sm">{opened}</span>
              <span className="text-xs text-muted-foreground">
                {driving ? t("previews.isDrivingThisPage", { name: driving.name }) : t("previews.noAgentIsDrivingThis")}
              </span>
              {driving && last && <span className="text-xs text-muted-foreground">{t("previews.lastAction", { last })}</span>}
            </div>
            {driving ? (
              <Button
                variant="outline"
                size="sm"
                title={t("previews.stopDrivingAndCloseThis")}
                onClick={() => void stop(id)}
              >{t("previews.stop")}</Button>
            ) : (
              <>
                <Button variant="outline" size="sm" title={t("previews.split.why")} onClick={() => openPageInSplit(opened, false)}>
                  {t("previews.split")}
                </Button>
                <Button variant="outline" size="sm" onClick={() => showSheet(id)}>{t("previews.letAnAgentDrive")}</Button>
              </>
            )}
          </div>
        ))}
        {!preview && error && (
          <p role="alert" className="m-0 px-3.5 pb-3 text-sm text-destructive">{error}</p>
        )}
      </section>
      {preview && (
        <PreviewGrantSheet
          address={preview.address}
          opened={preview.opened}
          threads={Object.values(threads)
            .filter((thread) => thread.info?.running && thread.paneId == null)
            .map((thread) => ({
              id: thread.id,
              name: `${runtimeName(thread)} · Thread ${thread.id.slice(0, 8)}`,
            }))}
          error={error}
          onStart={(threadId) => grant(preview.id, threadId)}
          onClose={() => showSheet(null)}
        />
      )}
    </>
  );
}
