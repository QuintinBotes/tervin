/**
 * The check lane on the open change set (spec 026 US3): Run Ponytail opens a sheet holding everything
 * a Claude Thread without edit or shell tools is sent, and Run sends exactly that. Its findings are
 * kept by the host and drawn under From reviewers; what became of the run is said here.
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { markOf, payloadOf } from "./useFindings";

interface Sheet { tree: string; task: string; payload: string; files: string[]; host: api.CheckSheet }
interface Said { running: boolean; line: string; text: string | null }

export function useCheck({ tree, task, files, checked }: {
  tree: string | null;
  /** The Task holding the open change set. Without one there is nowhere to keep a finding. */
  task: string | null;
  files: api.FileDiff[];
  /** Whether a check's finding is drawn on this change set. */
  checked: boolean;
}) {
  const [open, setOpen] = useState<Sheet | null>(null);
  /** By Task: a checkout path can be another Task's next. */
  const [said, setSaid] = useState<Record<string, Said>>({});
  const [asking, setAsking] = useState(false);
  const say = (key: string, line: string, running = false, text: string | null = null) =>
    setSaid((all) => ({ ...all, [key]: { running, line, text } }));

  useEffect(() => {
    const listening = api.onCheckEnded((ended) => say(ended.task_id, ended.said, false, ended.text)).catch(() => () => {});
    return () => void listening.then((stop) => stop());
  }, []);

  if (!tree || !task) return null;
  const now = said[task];
  const sheet = open?.tree === tree && open.task === task ? open : null;

  async function ask(tree: string, task: string) {
    setAsking(true);
    // Frozen at the press, as it is drawn: Run sends this text and not a later diff.
    const frozen = { tree, task, payload: payloadOf(files), files: files.map((f) => f.path) };
    try {
      const host = await api.checkSheet();
      setOpen({ ...frozen, host });
    } catch (e) {
      say(task, describeError(e));
    } finally {
      setAsking(false);
    }
  }

  function run(sent: Sheet) {
    setOpen(null);
    // Said before the launch answers, since the check can end first.
    say(sent.task, t("checks.running"), true);
    api.checkRun(sent.host, sent.tree, sent.payload, { task_id: sent.task, diff_mark: markOf(sent.payload) }).catch((e: unknown) => {
      // The agent started and only its record was not saved: it is running, and its end will be said.
      if ((e as { code?: string } | null)?.code === "launch_persistence") return say(sent.task, describeError(e), true);
      say(sent.task, t("checks.notStarted", { reason: describeError(e) }));
    });
  }

  return {
    // One at a time: each run is a paid one.
    run: sheet || now?.running || files.length === 0 ? null
      : { label: asking ? t("checks.asking") : t("checks.run"), onPress: () => { if (!asking) void ask(tree, task); } },
    said: now ?? null,
    empty: !now && !checked ? t("checks.empty") : null,
    sheet: sheet && {
      sentence: t("checks.sends", { profile: sheet.host.profile, count: sheet.files.length }),
      cwd: sheet.tree,
      files: sheet.files,
      sent: sheet.host.lead + sheet.payload,
      onRun: () => run(sheet),
      onCancel: () => setOpen(null),
    },
  };
}
