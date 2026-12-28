import { useMemo } from "react";
import * as api from "../../lib/api";
import { placeOf, whose } from "../../lib/overlap";
import { useWorkspace } from "../../lib/store";
import { useHostRead } from "./useHostRead";
import { t } from "../../lib/strings";

/** "Codex on TERV-2, whose session can continue": what was seen of it, and no more. */
function changer(checkout: api.Checkout): string {
  if (checkout.root === null) return whose(checkout);
  return `${whose(checkout)}, ${checkout.live ? t("overlap.whoseSessionCanContinue") : t("overlap.notObservedRunningInThis")}`;
}

/** The Overlap section: one row per file more than one live checkout changed (spec 013 US1). */
export function useOverlap() {
  const report = useHostRead(api.overlapReport);
  const threads = useWorkspace((s) => s.threads);
  const setActiveThread = useWorkspace((s) => s.setActiveThread);
  const setSurface = useWorkspace((s) => s.setSurface);
  const found = report.value;
  const paths = useMemo(() => found?.rows.map((row) => row.path) ?? [], [found]);
  const at = found ? new Date(found.observed_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  return {
    paths,
    /** The files two Tasks both changed, by their keys. */
    shared: (a: string, b: string) => (found?.rows ?? [])
      .filter((row) => [a, b].every((key) => row.changed_in.some((c) => c.task_key === key)))
      .map((row) => row.path),
    again: report.again,
    problem: report.problem ? t("overlap.overlapCouldNotBeRead", { problem: report.problem }) : null,
    sentence: !found ? (report.problem ? null : t("overlap.readingWhichFilesChanged"))
      : found.rows.length === 0 && found.unread.length === 0 ? t("overlap.noFileIsChangedIn")
      : found.rows.length === 0 ? t("overlap.noFileIsChangedIn2", { at })
      : t("overlap.changedInMoreThanOne", { at }),
    unread: (found?.unread ?? []).map(({ checkout, why }) => t("overlap.notRead", { checkout: placeOf(checkout), why })),
    rows: (found?.rows ?? []).map((row) => ({
      path: row.path,
      by: t("overlap.changedBy", { changedIn: row.changed_in.map(changer).join(`${t("overlap.andBy")} `) }),
      // Only a Thread this window holds can be opened from here.
      open: row.changed_in.filter((c) => c.thread_id !== null && threads[c.thread_id]).map((c) => ({
        label: t("overlap.open", { taskKey: c.task_key ?? whose(c) }),
        onPress: () => { setActiveThread(c.thread_id); setSurface("terminal"); },
      })),
    })),
  };
}
