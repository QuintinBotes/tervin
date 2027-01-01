/**
 * A pane that shows an agent's conversation: the same header as a terminal's, and under it the panel
 * the Agents surface draws for that Thread, with its box, its Interrupt and its approvals (#1029).
 *
 * It only shows. The agent is the host's, so closing the pane, moving it or quitting out of a layout
 * decides nothing about it, and opening one starts nothing. It holds no process of its own, so
 * nothing that writes to a pane can find a shell here, and it is not `Pane.threadId`, which is the
 * agent seen running in a pane's own terminal.
 */

import { Activity, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { QuestionCard } from "../design/tervin/Agents";
import { PaneApproval } from "../design/tervin/ApprovalCard";
import { PaneHeader } from "../design/tervin/PaneHeader";
import { keyboardIsHeld } from "../lib/panemove";
import { describeError, historyRead, overlayOpen, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { questionRow } from "../surfaces/agents/useAgents";
import { usePaneHead } from "./panehead";
import { ThreadPanel } from "./ThreadPanel";

/** How often a prompt held for this Thread is looked at while the pane is out of sight, as its box does. */
const HELD_MS = 1500;

export function ThreadPane({
  paneId,
  threadId,
  active,
  shown,
  onFocus,
}: {
  paneId: string;
  threadId: string;
  active: boolean;
  shown: boolean;
  onFocus: () => void;
}) {
  const thread = useWorkspace((s) => s.threads[threadId]);
  const loaded = useWorkspace((s) => s.threadsLoaded);
  const kept = useWorkspace((s) => s.panes[paneId]?.title ?? "");
  const holds = useWorkspace((s) => (s.queuedPrompts[threadId]?.length ?? 0) > 0);
  const profiles = useWorkspace((s) => s.agents?.profiles);
  const mine = useWorkspace((s) => active && shown && !overlayOpen(s));
  const box = useRef<HTMLDivElement | null>(null);
  /** Its history: being read, read, or why it could not be. */
  const [read, setRead] = useState<boolean | string>(false);

  const load = useCallback(() => {
    setRead(false);
    const { threads, openStoredThread } = useWorkspace.getState();
    // One this window heard from the start has everything already.
    const row = threads[threadId];
    if (row && historyRead(row)) return setRead(true);
    void openStoredThread(threadId, false).then(
      () => setRead(true),
      (e) => setRead(describeError(e)),
    );
  }, [threadId]);
  // After the list of Threads is in: a row made before it would hide what the list knows of it.
  useEffect(() => {
    if (loaded !== "pending") load();
  }, [loaded, load]);

  // The pane goes by the Thread's name, which can change, and keeps the last one it had.
  const title = thread?.title;
  useEffect(() => {
    if (!title) return;
    useWorkspace.setState((s) => {
      const pane = s.panes[paneId];
      return pane && pane.title !== title ? { panes: { ...s.panes, [paneId]: { ...pane, title } } } : {};
    });
  }, [paneId, title]);

  // Out of sight the box asks nothing, and a prompt held for the end of the turn still has to go.
  useEffect(() => {
    if (shown || !holds) return;
    const timer = setInterval(() => void useWorkspace.getState().refreshThreadInfo(threadId), HELD_MS);
    return () => clearInterval(timer);
  }, [shown, holds, threadId]);

  const focus = useCallback(() => {
    const pane = box.current;
    (pane?.querySelector<HTMLElement>("[data-testid=thread-composer]") ?? pane)?.focus();
  }, []);
  // The keyboard comes with the pane, as it does to a file's.
  useEffect(() => {
    if (mine && !keyboardIsHeld() && !box.current?.contains(document.activeElement)) focus();
  }, [mine, focus]);
  // Its box is there once the Thread has been read, and takes over from the pane around it.
  const here = thread !== undefined;
  useEffect(() => {
    if (mine && here && document.activeElement === box.current) focus();
  }, [mine, here, focus]);

  const head = usePaneHead(paneId, active, focus);
  const question = thread && questionRow(thread, profiles ?? []);

  return (
    <div
      ref={box}
      tabIndex={-1}
      data-testid="thread-pane"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background text-sm text-foreground outline-none"
      onMouseDown={onFocus}
      // As a file's pane: the keyboard can come here with no press.
      onFocus={() => {
        if (!active) onFocus();
      }}
    >
      <PaneHeader
        {...head}
        where={title ?? kept}
        whereTitle={title ?? kept}
        branch={null}
        waiting={false}
        agent={null}
        broadcast={false}
        programStatus={null}
      />
      <Activity mode={shown ? "visible" : "hidden"}>
        {typeof read === "string" && (
          <p className="m-0 flex flex-wrap items-center gap-2 border-b px-3 py-2 select-text" role="alert">
            {t("threadPane.unread", { reason: read })}
            <Button variant="outline" size="xs" onClick={load}>
              {t("threadPane.again")}
            </Button>
          </p>
        )}
        {thread ? (
          // Scrolls where an approval below leaves less than the panel needs: its reply box drew over the card.
          <div className="min-h-0 flex-1 overflow-y-auto" data-testid="thread-pane-panel">
            <ThreadPanel paneThread={threadId} />
          </div>
        ) : (
          typeof read !== "string" && (
            <p className="m-0 max-w-[62ch] p-6 text-muted-foreground" role="status">
              {read ? t("threadPane.missing") : t("threadPane.reading")}
            </p>
          )
        )}
        {question && question.asked.length > 0 && (
          <div className="max-h-[60%] flex-none overflow-auto p-2">
            {/* The timeline above has its words. */}
            <QuestionCard question={{ ...question, message: null, answer: null }} />
          </div>
        )}
        <PaneApproval paneId={paneId} />
      </Activity>
    </div>
  );
}
