/** The one Thread that sees every agent and proposes, and the press that makes it that (#1034). */

import { useCallback, useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import { AssistantSheet } from "../../design/tervin/AssistantSheet";
import * as api from "../../lib/api";
import { describeError, useWorkspace, type ThreadView } from "../../lib/store";
import { t } from "../../lib/strings";
import { runtimeName } from "./useAgents";

const named = (thread: ThreadView) => `${runtimeName(thread)} · Thread ${thread.id.slice(0, 8)}`;

export function Assistant() {
  const threads = useWorkspace((s) => s.threads);
  const [current, setCurrent] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = Object.values(threads).filter((thread) => thread.info?.running && thread.paneId == null);
  // The grant goes with its Thread, so it is read again when one starts or ends.
  const live = running.map((thread) => thread.id).sort().join(" ");

  const refresh = useCallback(async () => {
    try {
      setCurrent(await api.assistantStatus());
    } catch (reason) {
      setError(describeError(reason));
    }
  }, []);
  useEffect(() => void refresh(), [refresh, live]);
  useEffect(() => {
    const listening = api.on(api.ASSISTANT_EVENT, () => void refresh());
    return () => void listening.then((unlisten) => unlisten());
  }, [refresh]);

  async function start(threadId: string) {
    setError(null);
    try {
      await api.assistantStart(threadId);
    } catch (reason) {
      setError(describeError(reason));
      return false;
    }
    await refresh();
    // In its composer and unsent, and never in the place of what the person wrote there.
    const now = useWorkspace.getState();
    if (now.composerDrafts[threadId]?.trim()) now.pushNotice(t("assistant.unsent"));
    else now.setComposerDraft(threadId, t("assistant.prompt"));
    now.setActiveThread(threadId);
    return true;
  }

  async function stop(threadId: string) {
    setError(null);
    try {
      await api.assistantStop(threadId);
    } catch (reason) {
      setError(describeError(reason));
    }
    await refresh();
  }

  const held = current ? threads[current] : undefined;
  return (
    <>
      <h2 className="m-0 mt-2.5 text-sm font-semibold">{t("assistant.label")}</h2>
      <section aria-label={t("assistant.label")} className="flex flex-col rounded-xl border bg-card text-card-foreground">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3.5 py-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 [overflow-wrap:anywhere]">
            {current ? (
              <span className="text-sm">
                {t("assistant.is", { name: held ? named(held) : `Thread ${current.slice(0, 8)}` })}
              </span>
            ) : (
              <>
                <span className="text-sm">{t("assistant.none")}</span>
                <span className="text-xs text-muted-foreground">{t("assistant.what")}</span>
              </>
            )}
          </div>
          {current ? (
            <Button variant="outline" size="sm" onClick={() => void stop(current)}>{t("assistant.stop")}</Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setError(null);
                setChoosing(true);
              }}
            >
              {t("assistant.choose")}
            </Button>
          )}
        </div>
        {!choosing && error && <p role="alert" className="m-0 px-3.5 pb-3 text-sm text-destructive">{error}</p>}
      </section>
      {choosing && (
        <AssistantSheet
          threads={running.map((thread) => ({ id: thread.id, name: named(thread) }))}
          error={error}
          onStart={start}
          onClose={() => {
            setError(null);
            setChoosing(false);
          }}
        />
      )}
    </>
  );
}
