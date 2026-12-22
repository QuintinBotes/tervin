import { useEffect, useMemo, useRef } from "react";
import { checkpointBlocks, type CheckpointRow } from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { checkpointName } from "../../design/tervin/CommandCard";
import { useHostRead } from "../review/useHostRead";

/** Each clause is one fact, and the second is exactly one of the three that can be known. */
function facts(row: CheckpointRow): string {
  const tests = row.tests
    && [`${row.tests.passed} passed`, row.tests.failed > 0 && `${row.tests.failed} failed`].filter(Boolean).join(", ");
  const files = row.clean ? "Worktree clean at this point"
    : row.unchanged ? "Unchanged since the checkpoint before"
    : row.changed && `${row.changed.replace(/\([+-]\)/g, "")} since the checkpoint before`;
  return [tests, files].filter(Boolean).map((clause) => `${clause}.`).join(" ");
}

function ended(row: CheckpointRow): string {
  return new Date(Date.parse(row.started_at) + (row.duration_ms ?? 0)).toLocaleTimeString();
}

/** The checkpoints taken after one Thread's commands (spec 017 US2), oldest first. */
export function useRunCheckpoints(thread: string | null) {
  const read = useHostRead(useMemo(() => (thread ? () => checkpointBlocks(thread) : null), [thread]));
  const showReview = useWorkspace((s) => s.showReview);
  // What this window heard since: a new checkpoint is a new row to read, and one that could not
  // be taken is on no disk, so it is drawn from the event alone.
  const all = useWorkspace((s) => s.blockCheckpoints);
  const heard = Object.values(all).filter((c) => c.thread_id === thread);
  const count = heard.length;
  const seen = useRef({ thread, count });
  const { again } = read;
  useEffect(() => {
    const was = seen.current;
    seen.current = { thread, count };
    if (was.thread === thread && was.count !== count) again();
  }, [thread, count, again]);

  if (!thread) return null;
  const root = read.value?.root ?? null;
  const rows = [
    ...(read.value?.rows ?? []).map((row) => ({
      id: row.block_id, tag: checkpointName(row.sha), command: row.command, sub: facts(row), at: ended(row),
    })),
    ...heard.filter((c) => c.refusal !== null).map((c) => ({
      id: c.block_id, tag: null, command: c.command, sub: c.refusal!, at: "",
    })),
  ];
  return {
    title: `Checkpoints on run_${thread.replace(/^[a-z]+_/, "").slice(0, 8)}`,
    problem: read.problem,
    rows,
    sentence: !read.value ? (read.problem ? null : "Reading the checkpoints.")
      : rows.length > 0 ? null
      : root ? "No checkpoints yet. One is taken after each command that finishes in this Thread's copy of the repo."
      : "Tervin holds no checkpoint of this Thread's commands. They are taken only for an agent with a copy of the repo of its own, and go when that copy is removed.",
    open: root ? () => showReview("checkpoints", { root, path: null }) : null,
  };
}
