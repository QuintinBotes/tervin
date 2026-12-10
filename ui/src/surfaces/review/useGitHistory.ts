import { useMemo, useState } from "react";
import * as api from "../../lib/api";
import { laneRows } from "../../lib/graphLanes";
import { laneLabel } from "../../lib/overlap";
import { useWorkspace } from "../../lib/store";
import { useHostRead } from "./useHostRead";

/** Who a commit says made it, and the Run to open. Words for text anyone can type. */
function recorded(record: api.CommitRecord | null, showRun: (id: string) => void) {
  if (!record) return { words: "no Tervin record for this commit", run: null };
  const role = record.role_name ? `, whose Role is now ${record.role_name}` : "";
  const id = record.run_id;
  return {
    words: `${record.task_key}${role}, by ${record.runtime_id}, per the commit message`,
    run: id === null ? null : { label: `Latest Run of ${record.task_key}`, onPress: () => showRun(id) },
  };
}

function day(date: string): string {
  const at = new Date(date);
  return Number.isNaN(at.getTime()) ? "" : at.toLocaleDateString();
}

/** The commit graph: every commit behind the project and each live Task (spec 013 US3). */
export function useGraph() {
  const report = useHostRead(api.gitGraph);
  const showRun = useWorkspace((s) => s.showRun);
  const found = report.value;
  return {
    again: report.again,
    problem: report.problem ? `The history could not be read: ${report.problem}` : null,
    sentence: !found ? (report.problem ? null : "Reading the history.")
      : found.rows.length === 0 ? "There is no commit here yet."
      : found.capped ? `The newest ${found.rows.length} commits. git log has the rest.`
      : null,
    rows: useMemo(() => {
      const placed = laneRows(found?.rows ?? []);
      return (found?.rows ?? []).map((row, i) => ({
        sha: row.sha,
        short: row.sha.slice(0, 8),
        subject: row.subject,
        by: `${row.author}, ${day(row.date)}`,
        ...recorded(row.record, showRun),
        lanes: placed[i]!,
        // Every checkout that stands here.
        labels: found!.tips.filter((tip) => tip.sha === row.sha).map((tip) => laneLabel(tip.checkout)),
      }));
    }, [found, showRun]),
    // A branch whose tip is older than the newest commits drawn.
    beyond: (found?.tips ?? [])
      .filter((tip) => !found!.rows.some((row) => row.sha === tip.sha))
      .map((tip) => `${laneLabel(tip.checkout)} is at ${tip.sha.slice(0, 8)}, older than these.`),
  };
}

/** The checkouts a view can be pointed at, as the picker's rows. "" is the project's own. */
export function useCheckouts() {
  const { value } = useHostRead(api.gitCheckouts);
  return (value ?? []).map((checkout) => ({ id: checkout.root ?? "", label: laneLabel(checkout) }));
}

/** Blame of one file: each run of lines, the commit that last changed it, and its Run. */
export function useBlame() {
  const at = useWorkspace((s) => s.reviewAt);
  const showReview = useWorkspace((s) => s.showReview);
  const showRun = useWorkspace((s) => s.showRun);
  const { root, path } = at;
  const [typed, setTyped] = useState(path ?? "");
  // Opened on another file while mounted: the box follows.
  const [was, setWas] = useState(at);
  if (was !== at) {
    setWas(at);
    setTyped(path ?? "");
  }
  const report = useHostRead(useMemo(() => (path ? () => api.gitBlame(root, path) : null), [root, path]));
  const found = report.value;
  return {
    again: report.again,
    checkouts: useCheckouts(),
    root: root ?? "",
    onRoot: (id: string) => showReview("blame", { root: id || null, path }),
    typed,
    onTyped: setTyped,
    onRead: () => showReview("blame", { root, path: typed.trim() || null }),
    problem: report.problem,
    sentence: !path ? "Name a file by its path in the repository."
      : !found ? (report.problem ? null : `Reading ${path}.`)
      : found.binary ? `${path} is not text.`
      : found.rows.length === 0 ? `${path} is empty.`
      : `${path} as last committed here; a line changed since is not marked.${found.capped ? " Only its first 5,000 lines are read." : ""}`,
    rows: (found?.rows ?? []).map((row) => ({
      start: row.start,
      lines: row.lines,
      sha: row.commit.sha.slice(0, 8),
      subject: row.commit.subject,
      by: `${row.commit.author}, ${day(row.commit.date)}`,
      ...recorded(row.record, showRun),
    })),
  };
}
