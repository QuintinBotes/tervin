/**
 * What other agents wrote for this one, above its message box and never in it (#1034).
 *
 * Nothing is sent but by the Send drawn here, which hands the host an id: the host writes the words
 * that tell the agent who wrote it, so no window can leave them out.
 */

import { useCallback, useEffect, useState } from "react";
import { Button } from "./ui/button";
import { Literal } from "../design/tervin/Literal";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";

export function AgentLetters({ threadId }: { threadId: string | null }) {
  const threads = useWorkspace((s) => s.threads);
  const setActiveThread = useWorkspace((s) => s.setActiveThread);
  const [letters, setLetters] = useState<api.AgentLetter[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setLetters(await api.agentLetters());
    } catch (reason) {
      setError(describeError(reason));
    }
  }, []);

  useEffect(() => {
    // Read once more when listening: one left before then sends nothing again.
    const listening = api.on(api.AGENT_LETTERS_EVENT, () => void refresh()).then((unlisten) => {
      void refresh();
      return unlisten;
    });
    return () => void listening.then((unlisten) => unlisten());
  }, [refresh]);

  async function act(id: number, request: () => Promise<unknown>) {
    setBusy(id);
    setError(null);
    try {
      await request();
    } catch (reason) {
      setError(describeError(reason));
    } finally {
      await refresh();
      setBusy(null);
    }
  }

  // One for a Thread this window does not list has no composer to wait at, so it is drawn here.
  const here = letters.filter((l) => l.thread_id === threadId || !threads[l.thread_id]);
  const others = [...new Set(letters.filter((l) => !here.includes(l)).map((l) => l.thread_id))];
  if (letters.length === 0 && !error) return null;

  return (
    <section
      aria-label={t("letters.label")}
      className="flex max-h-72 flex-none flex-col gap-2 overflow-y-auto border-t bg-card p-2 text-card-foreground"
    >
      {here.map((letter) => (
        <div key={letter.id} role="group" aria-label={letter.author} className="flex flex-col gap-2 rounded-lg border p-2.5">
          <span className="text-xs font-medium [overflow-wrap:anywhere]">
            {t("letters.from", { author: letter.author })}
          </span>
          {letter.thread_id !== threadId && (
            <span className="text-xs text-muted-foreground">{t("letters.elsewhere", { thread: letter.thread_id })}</span>
          )}
          <div className="max-h-40 overflow-y-auto text-sm select-text [overflow-wrap:anywhere]">
            <Literal text={letter.text} mono={false} preserveNewlines />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 text-xs text-muted-foreground">{t("letters.note")}</span>
            <Button
              variant="ghost"
              size="xs"
              disabled={busy !== null}
              onClick={(e) => {
                if (e.detail <= 1) void act(letter.id, () => api.agentLetterDiscard(letter.id));
              }}
            >
              {t("letters.discard")}
            </Button>
            {/* The second click of a double one would land on the next message, unread. */}
            <Button
              variant="outline"
              size="xs"
              disabled={busy !== null}
              onClick={(e) => {
                if (e.detail <= 1) void act(letter.id, () => api.agentLetterSend(letter.id));
              }}
            >
              {busy === letter.id ? t("letters.sending") : t("letters.send")}
            </Button>
          </div>
        </div>
      ))}
      {others.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {t("letters.others")}
          {others.map((id) => (
            <Button key={id} variant="outline" size="xs" onClick={() => setActiveThread(id)}>
              {`${threads[id]!.displayName ?? threads[id]!.runtimeId} · Thread ${id.slice(0, 8)}`}
            </Button>
          ))}
        </div>
      )}
      {error && <p role="alert" className="m-0 text-sm text-destructive">{error}</p>}
    </section>
  );
}
