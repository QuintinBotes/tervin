/**
 * What other agents wrote for this one, above its message box and never in it (#1034).
 *
 * Nothing is sent but by the Send drawn here, which hands the host an id: the host writes the words
 * that tell the agent who wrote it, so no window can leave them out.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "./ui/button";
import { Literal } from "../design/tervin/Literal";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";

/** How long after the messages moved a press is taken for one aimed at what was there before. */
const SETTLES_MS = 600;

export function AgentLetters({ threadId }: { threadId: string | null }) {
  const threads = useWorkspace((s) => s.threads);
  const setActiveThread = useWorkspace((s) => s.setActiveThread);
  const queued = useWorkspace((s) => (threadId ? (s.queuedPrompts[threadId]?.length ?? 0) > 0 : false));
  const pushNotice = useWorkspace((s) => s.pushNotice);
  const [letters, setLetters] = useState<api.AgentLetter[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const drawn = useRef("");
  const moved = useRef(0);

  // Choosing another Thread changes what is drawn here as an arrival does.
  useEffect(() => {
    moved.current = performance.now();
  }, [threadId]);

  const refresh = useCallback(async () => {
    try {
      const now = await api.agentLetters();
      const ids = now.map((l) => l.id).join(" ");
      if (ids !== drawn.current) moved.current = performance.now();
      drawn.current = ids;
      setLetters(now);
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

  async function act(request: () => Promise<string[] | boolean>) {
    // The second click of a double one, or one that a new message slid under, is not for this one.
    if (performance.now() - moved.current < SETTLES_MS) return;
    setBusy(true);
    setError(null);
    try {
      const said = await request();
      if (Array.isArray(said)) said.forEach((notice) => pushNotice(notice));
    } catch (reason) {
      setError(describeError(reason));
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  // One for a Thread this window does not list has no message box here, so it can only be discarded.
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
          <div className="max-h-40 overflow-y-auto text-sm select-text [overflow-wrap:anywhere]">
            <Literal text={letter.text} mono={false} preserveNewlines />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 text-xs text-muted-foreground">
              {letter.thread_id !== threadId
                ? t("letters.elsewhere", { to: letter.to })
                : queued
                  ? t("letters.queued")
                  : t(letter.unsure ? "letters.unsure" : "letters.note")}
            </span>
            <Button
              variant="ghost"
              size="xs"
              disabled={busy || letter.sending}
              onClick={() => void act(() => api.agentLetterDiscard(letter.id))}
            >
              {t("letters.discard")}
            </Button>
            {letter.thread_id === threadId && (
              <Button
                variant="outline"
                size="xs"
                disabled={busy || queued || letter.sending}
                onClick={() => void act(() => api.agentLetterSend(letter.id))}
              >
                {letter.sending ? t("letters.sending") : t("letters.send")}
              </Button>
            )}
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
