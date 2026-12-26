import { useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";

const sentences = (look: api.MergeSetLook, at: string) => [
  ...(look.dependencies.length === 0 ? [t("mergeSet.dependency.none")]
    : look.dependencies.map((d) => t("mergeSet.dependency", { key: d.key, on: d.waits_on }))),
  ...(look.shared.length === 0 ? [t("mergeSet.shared.none")]
    : look.shared.map((file) => t("mergeSet.shared", { keys: file.keys.join(", "), path: file.path }))),
  look.conflict === null ? t("mergeSet.trial", { at, target: look.target })
    : t("mergeSet.trial.conflict", { at, key: look.conflict.key, files: look.conflict.files.join(", "),
      after: [look.target, ...look.conflict.after].join(", ") }),
  ...(look.uncommitted.length === 0 ? [] : [t("mergeSet.uncommitted", { keys: look.uncommitted.join(", ") })]),
];

/**
 * Tasks the queue merges all together or not at all (#829). A person chooses them, and a set can
 * be made only of the Tasks just looked at: what was seen is never about another choice.
 */
export function useMergeSets(reviews: api.GateReview[], sets: api.MergeSet[], again: () => void) {
  const project = useWorkspace((s) => `${s.projectSwitches}`);
  const [picked, setPicked] = useState<string[]>([]);
  const [seen, setSeen] = useState<{ project: string; ids: string; reviews: unknown; at: string; look: api.MergeSetLook } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const taken = new Set(sets.flatMap((set) => set.tasks.map((task) => task.task_id)));
  const free = reviews.filter((row) => !taken.has(row.task.id));
  const chosen = free.map((row) => row.task.id).filter((id) => picked.includes(id));
  // A refresh of Review can bring other commits, so what was seen before it is not shown after it.
  const current = seen !== null && seen.project === project && seen.ids === chosen.join() && seen.reviews === reviews
    ? seen : null;

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(describeError(error));
    }
    setBusy(false);
  }
  const change = (work: () => Promise<void>) => void run(async () => {
    setSeen(null);
    try {
      await work();
    } finally {
      again();
    }
  });
  return {
    offered: free.length > 1,
    busy,
    problem,
    sets: sets.map((set) => ({
      id: set.id,
      label: `${t("mergeSet.break")}: ${set.tasks.map((task) => task.key).join(", ")}`,
      tasks: set.tasks.map((task) => ({
        id: task.task_id,
        text: t(task.approved ? "mergeSet.approved" : task.status === null ? "mergeSet.deleted"
          : task.status === "in_review" ? "mergeSet.unapproved" : "mergeSet.left", { key: task.key }),
      })),
      onBreak: () => change(() => api.mergeSetBreak(set.id)),
    })),
    rows: free.map((row) => ({
      id: row.task.id,
      title: `${row.task.key}: ${row.task.title}`,
      checked: chosen.includes(row.task.id),
      onToggle: () => setPicked(chosen.includes(row.task.id) ? chosen.filter((id) => id !== row.task.id)
        : [...chosen, row.task.id]),
    })),
    onLook: busy || chosen.length < 2 ? null : () => void run(async () => {
      setSeen(null);
      const look = await api.mergeSetLook(chosen);
      const at = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setSeen({ project, ids: chosen.join(), reviews, at, look });
    }),
    seen: current && sentences(current.look, current.at),
    onMake: () => change(async () => {
      await api.mergeSetMake(chosen);
      setPicked([]);
    }),
  };
}
