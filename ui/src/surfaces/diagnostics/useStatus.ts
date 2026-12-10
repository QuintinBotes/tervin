import { useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";

/** Who holds this window's panes, in a word and a sentence, or null before the environment answers. */
export type DaemonState = { state: "connected" | "ownedHere" | "lost"; sentence: string } | null;

/**
 * The supervisor's three states, as `HealthDot` said them before spec 048 moved them here.
 *
 * `lost` is read first and whatever the kind, because it is the field that moves after the
 * snapshot was taken: the kind stays `daemon` when the connection goes, and a reader that
 * asked about the kind first would say "connected" over a daemon nothing can reach.
 */
export function daemonState(supervisor: api.SupervisorStatus | null): DaemonState {
  if (!supervisor) return null;
  if (supervisor.lost) return { state: "lost", sentence: t("diagnostics.daemon.lost", { reason: supervisor.lost }) };
  if (supervisor.kind === "daemon") {
    return { state: "connected", sentence: t("diagnostics.daemon.connected", { socket: supervisor.socket ?? "" }) };
  }
  return { state: "ownedHere", sentence: t("diagnostics.daemon.window", { reason: supervisor.reason ?? "" }) };
}

type Read<T> = { value: T } | { problem: string } | null;

/**
 * What Diagnostics says about Tervin itself: the daemon, the file index, the two tool
 * versions and the background work. Each is read once on arrival; the index again on a
 * rebuild, and the tasks live from the store, which `task://changed` keeps.
 */
export function useStatus() {
  const supervisor = useWorkspace((s) => s.environment?.supervisor ?? null);
  const tasks = useWorkspace((s) => s.tasks);
  const [index, setIndex] = useState<Read<api.IndexStatus>>(null);
  const [tools, setTools] = useState<Read<api.Toolchain>>(null);
  const [rebuilding, setRebuilding] = useState(false);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    void api.pathIndexStatus().then(
      (value) => live.current && setIndex({ value }),
      (error: unknown) => live.current && setIndex({ problem: describeError(error) }),
    );
    void api.toolchain().then(
      (value) => live.current && setTools({ value }),
      (error: unknown) => live.current && setTools({ problem: describeError(error) }),
    );
    return () => { live.current = false; };
  }, []);

  function rebuild(): void {
    setRebuilding(true);
    void api.pathIndexRebuild().then(
      (value) => live.current && setIndex({ value }),
      (error: unknown) => live.current && setIndex({ problem: describeError(error) }),
    ).finally(() => { if (live.current) setRebuilding(false); });
  }

  const running = tasks.filter((task) => task.state === "running").length;
  return {
    daemon: daemonState(supervisor),
    index: index === null ? { sentence: t("diagnostics.index.reading"), truncated: null }
      : "problem" in index ? { sentence: t("diagnostics.index.unread", { detail: index.problem }), truncated: null }
        : {
            sentence: t("diagnostics.index.held", {
              files: index.value.files, directories: index.value.directories,
              root: index.value.root, ms: index.value.duration_ms,
            }),
            truncated: index.value.truncated ? t("diagnostics.index.truncated") : null,
          },
    rebuilding, rebuild,
    tools: tools === null ? { sentence: t("diagnostics.tools.reading"), rows: [] }
      : "problem" in tools ? { sentence: t("diagnostics.tools.unread", { detail: tools.problem }), rows: [] }
        : { sentence: null, rows: (["node", "pnpm"] as const).map((name) => ({ name, version: tools.value[name] })) },
    // A count of what is running and no total: nothing knows how many tasks a session will start.
    running: running === 0 ? null : t("diagnostics.tasks.running", { n: running }),
    tasks: tasks.map((task) => ({
      id: task.id, title: task.title, state: task.state, detail: task.detail ?? null,
      progress: task.progress ? `${task.progress.done.toLocaleString()} ${task.progress.unit}` : null,
    })),
  };
}
