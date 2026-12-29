/**
 * Under a Thread's header: the agent's own task list where it reports one, and the Thread as
 * Markdown on the clipboard or in a file the person chose (#987).
 */

import { useState } from "react";
import { save as chooseDestination } from "@tauri-apps/plugin-dialog";
import { Button } from "@/components/ui/button";
import * as api from "../lib/api";
import { copyText } from "../lib/cover";
import { plainText } from "../lib/plaintext";
import { describeError, type ThreadView } from "../lib/store";
import { agentTaskList, taskCount, type TaskState } from "../lib/tasklist";
import { t } from "../lib/strings";
import { dayLabel, formatClock } from "../lib/time";

const STATE_WORD: Record<Exclude<TaskState, null>, string> = {
  completed: "done",
  get in_progress() { return t("threadRecord.inProgress"); },
  get pending() { return t("threadRecord.toDo"); },
};

export function ThreadRecord({ thread }: { thread: ThreadView }) {
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = agentTaskList(thread);

  const run = async (act: () => Promise<string | null>) => {
    setBusy(true);
    setSaid(null);
    try {
      setSaid(await act());
    } catch (e) {
      setSaid(t("thread.export.failed", { reason: describeError(e) }));
    } finally {
      setBusy(false);
    }
  };
  const copy = () =>
    run(async () => {
      const { markdown, bytes } = await api.threadExport(thread.id, null);
      const wrote = await copyText(markdown ?? "");
      // The person's own no to copying a covered value, which needs no message.
      if (wrote === undefined) return null;
      return wrote ? t("thread.export.copied", { n: bytes }) : t("thread.export.refused");
    });
  const save = () =>
    run(async () => {
      const destination = await chooseDestination({
        defaultPath: "conversation.md",
        filters: [{ name: "Markdown", extensions: ["md"] }],
      });
      // Null is the dialog dismissed, which is not an error and gets no message.
      if (typeof destination !== "string") return null;
      const written = await api.threadExport(thread.id, destination);
      return t("thread.export.saved", { n: written.bytes, path: written.path ?? destination });
    });

  return (
    <div className="flex flex-none flex-wrap items-start gap-x-3 gap-y-1 border-b px-3 py-1 text-xs text-muted-foreground">
      {list && (
        <details className="min-w-0 flex-1 basis-60" data-testid="agent-tasks">
          <summary className="cursor-pointer text-foreground">
            {t("thread.tasks.line", { count: taskCount(list.tasks), at: `${dayLabel(list.at)} ${formatClock(list.at)}` })}
            {list.stale && (
              <span className="text-muted-foreground">
                {" "}
                {list.stale === "ended" ? t("thread.tasks.ended") : t("thread.tasks.prompted")}
              </span>
            )}
          </summary>
          <ul className="mt-1 max-h-48 overflow-auto">
            {list.tasks.map((task, i) => (
              <li key={i} className="flex min-w-0 gap-2">
                <span className="w-24 flex-none">{task.state ? STATE_WORD[task.state] : t("thread.tasks.unstated")}</span>
                <span className="min-w-0 break-words select-text">{plainText(task.text)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <span className="ml-auto flex flex-none gap-1">
        <Button variant="ghost" size="xs" disabled={busy} onClick={() => void copy()} title={t("thread.export.why")}>
          {t("thread.export.copy")}
        </Button>
        <Button variant="ghost" size="xs" disabled={busy} onClick={() => void save()} title={t("thread.export.why")}>
          {t("thread.export.save")}
        </Button>
      </span>
      {said && (
        <span role="status" className="basis-full break-words select-text" data-testid="thread-export-said">
          {said}
        </span>
      )}
    </div>
  );
}
