import { useMemo } from "react";
import * as api from "../../lib/api";
import { placeOf, whose } from "../../lib/overlap";
import { useWorkspace } from "../../lib/store";
import { useHostRead } from "./useHostRead";

/** "Codex on TERV-2, whose session can continue": what was seen of it, and no more. */
function changer(checkout: api.Checkout): string {
  if (checkout.root === null) return whose(checkout);
  return `${whose(checkout)}, ${checkout.live ? "whose session can continue" : "not observed running in this window"}`;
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
    problem: report.problem ? `Overlap could not be read: ${report.problem}` : null,
    sentence: !found ? (report.problem ? null : "Reading which files changed.")
      : found.rows.length === 0 && found.unread.length === 0 ? "No file is changed in more than one live checkout."
      : found.rows.length === 0 ? `No file is changed in more than one of the checkouts git could read at ${at}.`
      : `Changed in more than one live checkout, per git at ${at}. Whichever merges second has to take in the first.`,
    unread: (found?.unread ?? []).map(({ checkout, why }) => `Not read: ${placeOf(checkout)}. ${why}`),
    rows: (found?.rows ?? []).map((row) => ({
      path: row.path,
      by: `Changed by ${row.changed_in.map(changer).join("; and by ")}.`,
      // Only a Thread this window holds can be opened from here.
      open: row.changed_in.filter((c) => c.thread_id !== null && threads[c.thread_id]).map((c) => ({
        label: `Open ${c.task_key ?? whose(c)}`,
        onPress: () => { setActiveThread(c.thread_id); setSurface("terminal"); },
      })),
    })),
  };
}
