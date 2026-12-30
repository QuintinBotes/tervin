import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { useHostRead } from "./useHostRead";

/** How `QueueStep::check` in `warden.rs` begins its line, which no project's check has to. */
const WARDEN_STEP = "node scripts/warden.mjs --suite vitest,cargo,convert,ingest ";

/** Warden's own decision and reason, and under it the execution and the exits Tervin observed. */
function warden(check: api.TaskGate) {
  const [ran, ...rest] = check.output.split("\n\n");
  return {
    text: t("mergeQueue.warden", { said: check.said }),
    sub: ran ? t("mergeQueue.warden.ran", { ran }) : t("mergeQueue.warden.not"),
    output: rest.join("\n\n"),
  };
}

/**
 * The merge queue section (spec 013 US2): what waits, behind what, and why one stopped.
 *
 * `reviews` is what an Approve changes, so a new answer of it is when the queue is read again;
 * `shared` names the files two Tasks both changed.
 */
export function useMergeQueue(reviews: unknown, shared: (a: string, b: string) => string[]) {
  const read = useHostRead(api.mergeQueueList);
  const pushNotice = useWorkspace((state) => state.pushNotice);
  const [starting, setStarting] = useState(false);
  const { again } = read;
  useEffect(() => { again(); }, [again, reviews]);
  useEffect(() => {
    const stop = api.on(api.MERGE_EVENT, again);
    return () => { void stop.then((done) => done()); };
  }, [again]);

  const rows = read.value?.rows ?? [];
  const checks = read.value?.checks ?? 0;
  async function next() {
    setStarting(true);
    try {
      await api.mergeQueueNext();
    } catch (error) {
      pushNotice(describeError(error));
    }
    setStarting(false);
    again();
  }
  const sub = (row: api.MergeQueueRow, at: number) => {
    if (row.waits) {
      const missing = read.value?.sets.find((set) => set.id === row.set)?.tasks.filter((task) => !task.approved) ?? [];
      return `${t("mergeQueue.waits", { keys: missing.map((task) => task.key).join(", ") })} ${row.reason ?? ""}`.trim();
    }
    if (row.state === "merging") return t("mergeQueue.now", { target: row.target });
    if (row.state === "stopped") return row.reason;
    const ahead = rows[at - 1];
    if (!ahead) return t("mergeQueue.first", { target: row.target });
    if (row.set !== null && ahead.set === row.set) return t("mergeQueue.with", { key: ahead.key });
    const [path, ...more] = shared(ahead.key, row.key);
    return !path ? t("mergeQueue.behind", { key: ahead.key })
      : more.length === 0 ? t("mergeQueue.behind.paths", { key: ahead.key, path })
      : t("mergeQueue.behind.more", { key: ahead.key, path, n: more.length });
  };
  return {
    again,
    sets: read.value?.sets ?? [],
    problem: read.problem && t("mergeQueue.unread", { why: read.problem }),
    sentence: read.problem ? null : !read.value ? t("mergeQueue.reading") : rows.length === 0 ? t("mergeQueue.empty")
      : t("mergeQueue.how", { checks: checks === 0 ? t("mergeQueue.checks.none") : checks === 1
        ? t("mergeQueue.checks.one") : t("mergeQueue.checks.many", { n: checks }) }),
    rows: rows.map((row, at) => ({
      id: row.task_id,
      position: at + 1,
      title: `${row.key}: ${row.title}`,
      state: row.state,
      sub: row.lane ? t("mergeQueue.lane", { lane: row.lane, then: sub(row, at) ?? "" }).trim() : sub(row, at),
      voice: row.voice && t("mergeQueue.voice", { words: row.voice }),
      breaker: row.breaker && t("mergeQueue.breaker", { words: row.breaker }),
      checks: row.checks.map((check) => ({
        key: check.position,
        failed: check.result !== "pass",
        ...(check.command.startsWith(WARDEN_STEP) ? warden(check) : {
          text: t("mergeQueue.check", { name: check.name, said: check.said }),
          sub: null,
          output: check.result === "pass" ? "" : check.output,
        }),
      })),
      override: row.state !== "stopped" || at !== 0 || row.waits ? null
        : row.set !== null ? t("mergeQueue.stopped.set") : checks > 0 ? t(row.candidate ? "mergeQueue.stopped.candidate" : "mergeQueue.stopped.override") : null,
    })),
    next: rows.length > 0 ? {
      disabled: starting || rows[0]!.state === "merging" || rows[0]!.waits,
      onPress: () => { void next(); },
    } : null,
  };
}
